// 3.1's gates on the game's scenes and instructions (Vanilla.Gate, Vanilla.GateInstruction) as the kit's game scene
// gates and game instruction gates. 3.1 added an expresso rule to a story fragment's condition, and to the rows of a
// conditional instruction whose instruction contains a text (or every row), with "(its rule) && (the rule)"; the kit's
// gates compile to the runtime's "$andRule", which does the same when the database loads.
//
// 3.1 called some of them from OnStep handlers (LateState.OnStep), which the interpreter doesn't run as the mod
// starts; those methods are run here once, with the recorder in place, so every gate of the source is seen.
import type { Zille31, VanillaOp } from './zille31.ts';
import { newItem, typeById } from '../../editor/src/lib/types/index.ts';
import { gameScene } from '../../editor/src/lib/types/gate.ts';
import { allOf } from '../../editor/src/lib/types/schema.ts';
import type { Mod } from '../../editor/src/lib/model.ts';

export interface GateCtx {
  z: Zille31;
  mod: Mod;
  ix: any;
  report: { converted: { what: string; from: string; to: string; route: 'automatic' | 'hand-mapped' }[]; notConverted: { what: string; where?: string; why: string }[] };
  /** City flags and other names 3.1 used that the port renames. */
  rewrite: (rule: string) => string;
  /** The war was declared (the memory item). */
  declared: string;
}

const readable = (name: string) => name.replace(/^Turn0?(\d+)_/, 'Turn $1 ').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
const plainRule = (rule: string, declared: string) => rule.trim() === `${declared} == false` ? 'not in a war game' : 'only while a rule holds';

/** The OnStep handlers of 3.1 that declare gates; run once if the recorder hasn't seen their gates. */
const ON_STEP = [['LateState', 'OnStep']];

export function portGates(c: GateCtx): { scenes: number; instructions: number; ops: number } {
  const { z, mod, ix, report } = c;
  const seen = (v: VanillaOp) => v.op === 'Gate' || v.op === 'GateInstruction';
  for (const [cls, m] of ON_STEP) {
    if (z.vanilla.some(v => seen(v) && String(v.method).includes(m) && v.file.startsWith(cls))) continue;
    const before = z.vanilla.length;
    try { z.interp.runStatic(cls, m, []); }
    catch (e: any) { report.notConverted.push({ what: `the gates 3.1 set in ${cls}.${m}`, why: `the interpreter could not run it: ${e?.message ?? e}` }); }
    // Only its gates are new here; whatever else the handler records, earlier slices have ported already.
    const added = z.vanilla.splice(before);
    z.vanilla.push(...added.filter(seen));
  }
  const ops = z.vanilla.filter(seen);
  const dedupe = new Set<string>();
  const unique = ops.filter(v => { const k = JSON.stringify([v.op, v.args]); if (dedupe.has(k)) return false; dedupe.add(k); return true; });

  // One item per scene, and per instruction and text: 3.1's rules on one target join with "and", as 3.1 joined them.
  const scenes = new Map<string, { rules: string[]; from: string[] }>();
  const insts = new Map<string, { ci: string; mentions: string; rules: string[]; from: string[] }>();
  for (const v of unique) {
    const where = `${v.file}:${v.line}`;
    if (v.op === 'Gate') {
      const [name, rule] = [String(v.args[0]), c.rewrite(String(v.args[1] ?? ''))];
      if (!gameScene(ix, mod.pack, name)) { report.notConverted.push({ what: `a game scene gated by a rule: ${name}`, where, why: 'there is no such scene in this game' }); continue; }
      const s = scenes.get(name) ?? { rules: [], from: [] };
      if (!s.rules.includes(rule)) s.rules.push(rule);
      s.from.push(where); scenes.set(name, s);
    } else {
      const [ci, contains, rule] = [String(v.args[0]), v.args[1] == null ? '' : String(v.args[1]), c.rewrite(String(v.args[2] ?? ''))];
      const e = (ix.entities.ConditionalInstructionData ?? []).find((x: any) => x.name === ci);
      if (!e) { report.notConverted.push({ what: `a game instruction gated by a rule: ${ci}`, where, why: 'there is no such conditional instruction in this game' }); continue; }
      if (e.rows && contains && !e.rows.some((r: any) => r.i.includes(contains))) { report.notConverted.push({ what: `a game instruction gated by a rule: ${ci} (rows with “${contains}”)`, where, why: 'no row of the instruction mentions it in this game' }); continue; }
      const k = `${ci}\0${contains}`;
      const s = insts.get(k) ?? { ci, mentions: contains, rules: [], from: [] };
      if (!s.rules.includes(rule)) s.rules.push(rule);
      s.from.push(where); insts.set(k, s);
    }
  }
  const made: string[] = [];
  for (const [name, s] of scenes) {
    const rule = allOf(...s.rules);
    const it = Object.assign(newItem(mod, typeById('scenegate')!, `${readable(name)}: ${plainRule(rule, c.declared)}`), { scene: name, rule });
    mod.items.push(it); made.push(it.key);
  }
  for (const s of insts.values()) {
    const rule = allOf(...s.rules);
    const what = s.mentions ? s.mentions.replace(/\s*=\s*true$/, '').replace(/^\w+\./, '') : 'every row';
    const it = Object.assign(newItem(mod, typeById('instgate')!, `${readable(s.ci)}, ${readable(what)}: ${plainRule(rule, c.declared)}`), { instruction: s.ci, mentions: s.mentions, rule });
    mod.items.push(it); made.push(it.key);
  }
  if (made.length) report.converted.push({
    what: `3.1's gates on the game's scenes (${scenes.size} scenes, from ${unique.filter(v => v.op === 'Gate').length} gates) and instructions (${insts.size}, from ${unique.filter(v => v.op === 'GateInstruction').length} gates)`,
    from: [...new Set(unique.map(v => v.file))].sort().join(', '), to: `game scene gates and game instruction gates: ${made.join(', ')}`, route: 'automatic',
  });
  return { scenes: scenes.size, instructions: insts.size, ops: unique.length };
}
