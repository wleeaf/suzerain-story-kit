// Slice 8 of the Zille War import: the war's lines inside the game's own conversations (F16, F27).
//
// 3.1 patched about a hundred of the game's conversations from C#, in four ways (Talk.cs, Vanilla.cs):
//   - a line of its own hung off a line of the game (a hook, "ConditionGated" at high priority): taken instead of the
//     game's continuation when its rule holds, then on through its own lines and back into the game's;
//   - an option of its own hung off a line of the game (the same hook at normal priority): one more option in the menu
//     after that line;
//   - a line of the game hidden while a rule holds (Vanilla.Require), most often beside a line of its own that takes
//     the hidden line's place (Talk.Variant);
//   - changes run after a line of the game (Vanilla.AppendScript).
// Each becomes an edit of a game conversation, one item per conversation, anchored on the 4.0 node that has the 3.1
// entry's articy id (refs.ts), with the node's fingerprint:
//   - a line hung off a line: "Add lines after this", an "if" for each line hung there, in 3.1's order (the first whose
//     rule holds is taken, as Pixel Crushers took the first valid high-priority link), with nothing in "otherwise", so
//     the game's own continuation follows when none holds;
//   - an option hung off a line: "Add an option to the menu after this" (with "also" for the other lines it hangs off);
//   - a variant that only says another thing in the same place (the same speaker, the same continuation, no changes of
//     its own): "Replace the text only if"; the line it replaces needs no rule of its own then;
//   - a line hidden while a rule holds: "Show only if";
//   - changes after a line: "Add changes".
// Every item carries the rule "These edits apply only while the war is declared", so a peace game plays the game's
// conversations as written. An edit the 4.0 conversation no longer fits (the compile check runs the edits on the game's
// graph, as the runtime will) is left out of the project and listed for hand mapping with the reason.
import type { Zille31, TNode, Sel, VanillaOp } from './zille31.ts';
import type { Db31, Refs } from './refs.ts';
import { structure, selText } from './structure.ts';
import { luaCondition, luaScript } from './lua.ts';
import { kindOfNode, newEdit, type ConvEdit } from '../../editor/src/lib/types/convedit.ts';
import { newItem, typeById } from '../../editor/src/lib/types/index.ts';
import { newMod, uid, type Block, type Item, type Mod, type Section } from '../../editor/src/lib/model.ts';
import { compile } from '../../editor/src/lib/compile.ts';

interface Note { what: string; where?: string; why: string }
export interface VanillaCtx {
  z: Zille31;
  mod: Mod;
  ix: any;
  dx: any;
  war: any;
  refs: Refs;
  db31: Db31;
  report: { converted: { what: string; from: string; to: string; route: 'automatic' | 'hand-mapped' }[]; notConverted: Note[]; handMapped: Note[]; problems: string[] };
  rename: Map<string, string>;
  /** The rule every item waits on (the war is declared). */
  only: string;
  /** Talks and vanilla ops another part of the importer ports (the AN). */
  skipTalk: (file: string, conv: string) => boolean;
  skipOp: (v: VanillaOp) => boolean;
}

interface DxNode { id: string; k: string; p?: string; s?: string; t?: string; m?: string; r?: 1; st?: 1; o: string[][]; f: string }
interface GameNode { id: string; f: string; k: string; r?: 1; s?: string; st?: 1; p: string; root: string; o: string[][]
  /** Where a 3.1 entry sits at this node: a condition of 4.0 was three entries on 3.1 (the test, and a child for each
   *  outcome, all with the condition's articy id): the test is "before" it, the children its pins. A conversation's
   *  start on 3.1 is "before" its first node on 4.0. */
  at?: 'before' | 0 | 1 }
/** What each emitted edit came from, for the counts and the hand-mapping list. */
interface Meta { kind: 'branch' | 'option' | 'text' | 'hide' | 'changes'; source: string; nodes: number; anchor?: GameNode; cut?: 'after' | 'before' }

export interface VanillaStats {
  conversations: number; items: number;
  source: { hooks: number; lineHooks: number; optionHooks: number; requires: number; appends: number; nodes: number };
  edits: Record<Meta['kind'], { written: number; applied: number }>;
  notApplied: { reason: string; n: number }[];
  unresolved: { reason: string; n: number }[];
}

export function portVanilla(c: VanillaCtx): VanillaStats {
  const { z, mod, dx, refs, report, rename } = c;
  // ---- the game's nodes (ids, fingerprints, containers: never their text)
  const nodes = new Map<string, GameNode>();
  for (const d of dx.dialogues) for (const n of d.nodes as DxNode[]) nodes.set(n.id, { id: n.id, f: n.f, k: n.k, r: n.r, s: n.s, st: n.st, p: n.p ?? d.root, root: d.root, o: n.o });
  const starts = new Map<string, GameNode>();
  for (const n of nodes.values()) if (n.st && !starts.has(n.p)) starts.set(n.p, n);
  const db = new Map(c.db31.conversations.map(x => [x.title, new Map(x.entries.map(e => [e.id, e]))]));
  const refByEntry = new Map(refs.entries.map(e => [`${e.conv}#${e.entry}`, e]));
  const unresolved = new Map<string, number>();
  const missed: string[] = [];
  const miss = (why: string, ex = '') => { unresolved.set(why, (unresolved.get(why) ?? 0) + 1); if (ex) missed.push(`${why}: ${ex}`); return null; };
  /** A 3.1 entry (or articy id) as the 4.0 node, or null with the reason counted. */
  const resolve = (s: Sel, conv: string): GameNode | null => {
    if (s.sel === 'articy') return nodes.get(s.id) ?? miss('an articy id not in the game');
    if (s.sel !== 'entry') return miss(`a ${s.sel} link`);
    const ref = refByEntry.get(`${s.conv ?? conv}#${s.id}`);
    if (!ref) return miss('a 3.1 entry the reference count did not see');
    if (ref.match === 'start' || (ref.match === 'pin' && ref.kind === 'start')) {
      const first = ref.node ? starts.get(ref.node) : undefined;
      return first ? { ...first, at: 'before' } : miss('the start of a conversation whose first node was not found', `${s.conv ?? conv}#${s.id} ${ref.node}`);
    }
    if (ref.match === 'pin') return miss('a 3.1 entry that is the end pin on 4.0', `${s.conv ?? conv}#${s.id}`);
    if (ref.match === 'none' || !ref.node) return miss('a 3.1 entry not found on 4.0');
    const g = nodes.get(ref.node);
    if (!g) return miss('a 3.1 entry not found on 4.0');
    // a jump goes elsewhere at once: what 3.1 hung off it comes before it
    if (g.k === 'jump') return { ...g, at: 'before' };
    if (g.k !== 'if') return g;
    // which of the condition's three 3.1 entries: a child of an entry with the same articy id is one of its outcomes
    const es = db.get(s.conv ?? conv);
    const e31 = es?.get(s.id);
    const parent = e31 && [...es!.values()].find(x => x.a === e31.a && x.o.includes(e31.id));
    if (!parent) return { ...g, at: 'before' };
    // 3.1 lists the outcomes in pin order: [where it holds ("<test>"), where it fails ("(<test>) == false")]. The test's
    // own words can't tell them apart: a test "X == false" holds in its first outcome (an earlier rule took every
    // outcome ending in "== false" for the second, and put the war's lines there on the wrong pin).
    const outcomes = parent.o.filter(o => es!.get(o)?.a === e31!.a);
    return { ...g, at: outcomes.indexOf(e31!.id) === 1 ? 1 : 0 };
  };
  /** A link of ours into the game: its line, or the conversation's end (the 3.1 end pin, which has no node on 4.0). */
  const gameLink = (conv: string) => (s: Sel) => {
    const ref = s.sel === 'entry' ? refByEntry.get(`${s.conv ?? conv}#${s.id}`) : undefined;
    if (ref?.match === 'pin' && ref.kind === 'end') return 'end' as const;
    const n = resolve(s, conv);
    return n ? { id: n.id, expect: n.f } : null;
  };
  const kindOf = (n: GameNode): ConvEdit['anchorKind'] => kindOfNode(n);
  /** An edit after (or before) the place a 3.1 entry stands for. */
  const place = (e: ConvEdit, g: GameNode) => { if (g.at === 1) e.pin = 1; return e; };
  const cond = (src: string, where: string) => { const r = luaCondition(src, rename); r.problems.forEach(p => report.notConverted.push({ what: 'a rule in a game conversation', where, why: p })); return r.code; };
  const script = (src: string, where: string) => { const r = luaScript(src, rename); r.problems.forEach(p => report.notConverted.push({ what: 'changes in a game conversation', where, why: p })); return r.code; };

  // ---- what 3.1 did to each game conversation
  interface Patch { conv: string; nodes: TNode[]; requires: VanillaOp[]; appends: VanillaOp[] }
  const patches = new Map<string, Patch>();
  const patch = (conv: string) => { if (!patches.has(conv)) patches.set(conv, { conv, nodes: [], requires: [], appends: [] }); return patches.get(conv)!; };
  for (const t of z.talks) if (!t.conv.startsWith('ZilleWar/') && !c.skipTalk(t.file, t.conv)) patch(t.conv).nodes.push(...t.nodes);
  for (const v of z.vanilla) {
    if (c.skipOp(v) || typeof v.args[0] !== 'string') continue;
    if (v.op === 'Require') patch(v.args[0]).requires.push(v);
    if (v.op === 'AppendScript') patch(v.args[0]).appends.push(v);
  }

  const stats: VanillaStats = {
    conversations: patches.size, items: 0,
    source: { hooks: 0, lineHooks: 0, optionHooks: 0, requires: 0, appends: 0, nodes: 0 },
    edits: { branch: { written: 0, applied: 0 }, option: { written: 0, applied: 0 }, text: { written: 0, applied: 0 }, hide: { written: 0, applied: 0 }, changes: { written: 0, applied: 0 } },
    notApplied: [], unresolved: [],
  };
  const notApplied = new Map<string, number>();
  const items: { item: Item; meta: Meta[] }[] = [];

  for (const p of [...patches.values()].sort((a, b) => a.conv.localeCompare(b.conv))) {
    stats.source.nodes += p.nodes.length;
    stats.source.requires += p.requires.length;
    stats.source.appends += p.appends.length;
    const byName = new Map(p.nodes.map(n => [n.name, n]));
    const link = gameLink(p.conv);
    // The 4.0 conversation: the one whose dialogue holds the nodes the patch is anchored on.
    const anchors: GameNode[] = [];
    for (const n of p.nodes) for (const h of n.hooks) { const g = resolve(h.at, p.conv); if (g) anchors.push(g); }
    for (const v of [...p.requires, ...p.appends]) { const g = resolve({ sel: 'entry', id: v.args[1], conv: p.conv }, p.conv); if (g) anchors.push(g); }
    const roots = new Map<string, number>();
    for (const a of anchors) roots.set(a.root, (roots.get(a.root) ?? 0) + 1);
    const root = [...roots].sort((a, b) => b[1] - a[1])[0]?.[0];
    const conv40 = root && (dx.conversations.find((x: any) => x.root === root && x.dialogue === p.conv) ?? dx.conversations.find((x: any) => x.root === root));
    if (!conv40) {
      report.notConverted.push({ what: `the war's lines in ${p.conv} (${p.nodes.length} nodes, ${p.requires.length} hidden lines, ${p.appends.length} changes)`, why: 'no line it is attached to was found on 4.0' });
      continue;
    }
    const short = p.conv.split('/').at(-1)!.replace(/[^A-Za-z0-9]+/g, ' ').trim();
    const item = Object.assign(newItem(mod, typeById('convedit')!, `The war in ${short}`), { conversation: conv40.name, only: c.only });
    item.key = `ZilleWar_V_${(p.conv.replace(/^Rizia\//, '').replace(/[^A-Za-z0-9]+/g, '_')).replace(/^_|_$/g, '')}`; item.autoKey = false;
    const edits: ConvEdit[] = [], meta: Meta[] = [];
    const push = (e: ConvEdit, m: Meta) => { m.anchor = nodes.get(e.anchor); edits.push(e); meta.push(m); stats.edits[m.kind].written++; };
    const where = (n: TNode | VanillaOp) => `${n.file}:${n.line}`;
    const outside = (g: GameNode) => g.root !== conv40.root;

    // ---- variants that only say another thing in the same place: "Replace the text only if"
    const reqAt = new Map<string, VanillaOp[]>();
    for (const v of p.requires) { const k = `${v.file}:${v.line}`; if (!reqAt.has(k)) reqAt.set(k, []); reqAt.get(k)!.push(v); }
    const usedReq = new Set<VanillaOp>(), asText = new Set<string>();
    const linkedFromOurs = new Set(p.nodes.flatMap(n => n.next.flatMap(s => s.sel === 'name' ? [s.name] : [])));
    for (const n of p.nodes) {
      if (!n.hooks.length || (n.kind !== 'line' && n.kind !== 'choice')) continue;
      const reqs = reqAt.get(where(n)) ?? [];
      if (reqs.length !== 1) continue;
      const v = reqs[0];
      const when = n.cond.trim();
      if (!when || v.args[2] !== `(${when}) ~= true`) continue;
      const g = resolve({ sel: 'entry', id: v.args[1], conv: p.conv }, p.conv);
      if (!g || g.k !== 'line' || outside(g)) continue;
      const isOption = n.kind === 'choice';
      if (isOption !== !!g.r || (!isOption && n.speaker !== g.s) || n.script.trim() || n.sequence.trim()) continue;
      // the same continuation: the game's own next nodes, all of them, and nothing of ours
      const next = n.next.map(s => s.sel === 'name' ? null : resolve(s, p.conv)?.id ?? null);
      const outs = new Set(g.o[0] ?? []);
      if (next.some(x => !x) || next.length !== outs.size || next.some(x => !outs.has(x!))) continue;
      const e = newEdit('text', g.id, g.f, kindOf(g));
      e.rule = cond(when, where(n));
      // an option: 3.1's button text (its menu text, else its line) and the line the King then says (3.1 had no separate
      // menu text for most, so the game showed and said the same words)
      if (isOption) { e.menu = n.menu || n.text; e.text = n.text; } else e.text = n.text;
      push(e, { kind: 'text', source: where(n), nodes: 1 });
      usedReq.add(v);
      asText.add(n.name);
    }

    // ---- changes after a line of the game
    for (const v of p.appends) {
      const g = resolve({ sel: 'entry', id: v.args[1], conv: p.conv }, p.conv);
      if (!g) { report.handMapped.push({ what: `changes after entry ${v.args[1]} of ${p.conv}`, where: where(v), why: 'the 3.1 entry was not found on 4.0' }); continue; }
      const code = script(String(v.args[2]), where(v));
      const e = g.at === 'before' ? newEdit('before', g.id, g.f, kindOf(g)) : place(newEdit('changes', g.id, g.f, kindOf(g)), g);
      if (e.op === 'before') e.body = [{ t: 'set', id: uid(), code }]; else e.code = code;
      push(e, { kind: 'changes', source: where(v), nodes: 0 });
    }

    // ---- lines and options hung off the game's lines
    const lineHooks = new Map<string, { g: GameNode; nodes: TNode[] }>();
    const optionHooks: { n: TNode; gs: GameNode[] }[] = [];
    for (const n of p.nodes) {
      if (!n.hooks.length || asText.has(n.name)) continue;
      stats.source.hooks += n.hooks.length;
      const gs: GameNode[] = [];
      for (const h of n.hooks) {
        const g = resolve(h.at, p.conv);
        if (!g) { report.handMapped.push({ what: `${n.name}, hung off ${selText(h.at)} of ${p.conv}`, where: where(n), why: 'the 3.1 entry it hangs off was not found on 4.0' }); continue; }
        if (outside(g)) { report.handMapped.push({ what: `${n.name}, hung off ${selText(h.at)}`, where: where(n), why: `the line is in another 4.0 conversation than ${conv40.name}` }); continue; }
        gs.push(g);
      }
      if (n.kind === 'choice') { stats.source.optionHooks += n.hooks.length; if (gs.length) optionHooks.push({ n, gs }); continue; }
      stats.source.lineHooks += n.hooks.length;
      for (const g of gs) {
        const k = `${g.id}|${g.at ?? ''}`;
        if (!lineHooks.has(k)) lineHooks.set(k, { g, nodes: [] });
        lineHooks.get(k)!.nodes.push(n);
      }
    }
    /** The lines from a node of ours on, with their shared sections; sections are named uniquely within one edit. */
    const branch = (start: string, names: Set<string>, secs: Section[]) => {
      const r = structure(p.nodes, start, rename, link, { endAtExit: true });
      r.problems.forEach(x => report.notConverted.push({ what: `a line of the war in ${p.conv}`, why: x }));
      for (const s of r.sections) { let name = s.name, i = 2; while (names.has(name)) name = `${s.name} (${i++})`; names.add(name); s.name = name; secs.push(s); }
      return r;
    };
    for (const { g, nodes: hung } of lineHooks.values()) {
      const e = g.at === 'before' ? newEdit('before', g.id, g.f, kindOf(g)) : place(newEdit('after', g.id, g.f, kindOf(g)), g);
      const names = new Set<string>(), secs: Section[] = [];
      // The first line whose rule holds is taken; one without a rule is always taken, and the ones after it never.
      let chain: Block[] = [];
      const first = hung.findIndex(n => !n.cond.trim());
      const list = first >= 0 ? hung.slice(0, first + 1) : hung;
      if (first >= 0 && first < hung.length - 1) report.notConverted.push({ what: `${hung.slice(first + 1).map(n => n.name).join(', ')}`, where: where(hung[first + 1]), why: `hung off the same line after ${hung[first].name}, which has no rule, so 3.1 never took them` });
      for (const n of [...list].reverse()) {
        const body = branch(n.name, names, secs).body;
        chain = n.cond.trim() ? [{ t: 'if', id: uid(), cond: cond(n.cond, where(n)), then: body, else: chain }] : body;
      }
      e.body = chain;
      e.sections = secs;
      push(e, { kind: 'branch', source: hung.map(where).join(', '), nodes: hung.length });
    }
    for (const { n, gs } of optionHooks) {
      // one edit per part of the conversation: "also" joins only menus beside the first
      const parts = new Map<string, GameNode[]>();
      for (const g of gs) { const k = `${g.p}|${g.at ?? ''}`; if (!parts.has(k)) parts.set(k, []); parts.get(k)!.push(g); }
      for (const list of parts.values()) {
        const names = new Set<string>(), secs: Section[] = [];
        const r = branch(n.name, names, secs);
        const opt = r.body[0]?.t === 'choice' ? r.body[0].options[0] : undefined;
        if (!opt) { report.problems.push(`${n.name} (${where(n)}): the option did not come out as an option`); continue; }
        const [a, ...more] = list;
        const e = place(newEdit('menuoption', a.id, a.f, kindOf(a)), a);
        e.also = more.map(m => ({ id: m.id, expect: m.f }));
        e.option = opt;
        e.sections = secs;
        e.then = 'end';
        push(e, { kind: 'option', source: where(n), nodes: 1 });
      }
    }

    // ---- lines of the game shown only while a rule holds (the variants' companions that are not text edits included)
    const req = new Map<string, { g: GameNode; rules: string[]; from: string[] }>();
    for (const v of p.requires) {
      if (usedReq.has(v)) continue;
      const g = resolve({ sel: 'entry', id: v.args[1], conv: p.conv }, p.conv);
      if (!g) { report.handMapped.push({ what: `the rule on entry ${v.args[1]} of ${p.conv}`, where: where(v), why: 'the 3.1 entry was not found on 4.0' }); continue; }
      if (outside(g)) { report.handMapped.push({ what: `the rule on entry ${v.args[1]} of ${p.conv}`, where: where(v), why: `the line is in another 4.0 conversation than ${conv40.name}` }); continue; }
      if (!req.has(g.id)) req.set(g.id, { g, rules: [], from: [] });
      const r = req.get(g.id)!;
      const rule = cond(String(v.args[2]), where(v));
      if (!r.rules.includes(rule)) r.rules.push(rule);
      r.from.push(where(v));
    }
    for (const { g, rules, from } of req.values()) {
      const rule = rules.length === 1 ? rules[0] : rules.map(r => `(${r})`).join(' && ');
      if (g.k === 'if') {
        // A rule on a condition: the path through it is cut while the rule doesn't hold (3.1 found no valid link and
        // ended the conversation). A line of ours that takes over there comes first (it is added around the cut).
        const e = g.at === 'before' ? newEdit('before', g.id, g.f, kindOf(g)) : place(newEdit('after', g.id, g.f, kindOf(g)), g);
        e.body = [{ t: 'if', id: uid(), cond: `!(${rule})`, then: [{ t: 'end', id: uid() }], else: [] }];
        push(e, { kind: 'hide', source: from.join(', '), nodes: 0, cut: g.at === 'before' ? 'before' : 'after' });
        continue;
      }
      const e = newEdit('only', g.id, g.f, kindOf(g));
      e.rule = rule;
      push(e, { kind: 'hide', source: from.join(', '), nodes: 0 });
    }
    void linkedFromOurs;
    // The order the runtime applies them in. An edit added after a node comes before the ones added there earlier, and
    // one added before a node after them. So: the cuts after conditions (the lines of ours that take over there go
    // round them); the added lines; the options (they join the menu the node leads to, before changes come between);
    // the changes (they run first, as 3.1 ran a line's script before its links); the text copies (they copy the
    // continuation as it is then, changes and added lines included); the rules; the cuts before conditions.
    const rank = (m: Meta) => m.cut === 'after' ? 0 : m.cut === 'before' ? 9 : { branch: 1, option: 2, changes: 3, text: 4, hide: 5 }[m.kind];
    const idx = edits.map((_, i) => i).sort((a, b) => rank(meta[a]) - rank(meta[b]) || a - b);
    item.edits = idx.map(i => edits[i]);
    items.push({ item, meta: idx.map(i => meta[i]) });
  }

  // ---- run the edits on the game's conversations, as the runtime will; leave out what doesn't fit
  const fails = /won’t be applied: (.*)$|(it can only be attached to a line or an option\.|options can only be added beside another option of a menu\.)/;
  for (let round = 0; round < 3; round++) {
    const trial = newMod(mod.story);
    Object.assign(trial, { id: mod.id, name: mod.name, idSeed: mod.idSeed });
    trial.items = items.map(x => x.item);
    const out = compile(trial, c.ix, c.dx, c.war);
    const bad = new Map<Item, Map<number, string>>();
    for (const pr of out.problems) {
      if (pr.level !== 'error') continue;
      const m = pr.text.match(/^Edit (\d+) \([^)]*\)(?:: | won’t)/);
      const f = pr.text.match(fails);
      if (!m || !f) continue;
      const it = items.find(x => x.item.key === pr.item || x.item.id === pr.item || x.item.title === pr.item)?.item;
      if (!it) continue;
      if (!bad.has(it)) bad.set(it, new Map());
      bad.get(it)!.set(Number(m[1]) - 1, (f[1] ?? f[2]).replace(/\s*Look at the line again.*$/, '').replace(/\(z[0-9A-Fa-f]+\)|\(0x[0-9A-F]+\)/g, '').replace(/\s+/g, ' ').trim());
    }
    if (!bad.size) break;
    for (const [it, m] of bad) {
      const x = items.find(y => y.item === it)!;
      const keep: number[] = [];
      it.edits.forEach((_: any, i: number) => { if (!m.has(i)) keep.push(i); });
      for (let [i, why] of m) {
        const mt = x.meta[i];
        const K: Record<string, string> = { if: 'a condition', do: 'an instruction', hub: 'a hub', jump: 'a jump', link: 'a connector', box: 'a container' };
        if (/attached to a line/.test(why) && mt.anchor) why = `the line it is attached to is ${K[mt.anchor.k] ?? mt.anchor.k} on 4.0`;
        notApplied.set(why, (notApplied.get(why) ?? 0) + 1);
        report.handMapped.push({ what: `${it.title}: ${mt.kind === 'branch' ? 'lines added' : mt.kind === 'option' ? 'an option added' : mt.kind === 'text' ? 'a text replaced' : mt.kind === 'hide' ? 'a line shown only while a rule holds' : 'changes added'}`, where: mt.source, why: `the 4.0 conversation doesn't take it as 3.1 wrote it: ${why}` });
      }
      it.edits = keep.map(i => it.edits[i]);
      x.meta = keep.map(i => x.meta[i]);
    }
  }
  for (const { item, meta } of items) {
    if (!item.edits.length) continue;
    mod.items.push(item);
    stats.items++;
    for (const m of meta) stats.edits[m.kind].applied++;
  }
  stats.notApplied = [...notApplied].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n);
  (stats as any).missed = [...new Set(missed)];
  stats.unresolved = [...unresolved].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n);
  const e = stats.edits;
  report.converted.push({
    what: `the war's lines in ${stats.items} game conversations (of ${stats.conversations} 3.1 patched): ${e.branch.applied} places where lines are added (of ${e.branch.written}), ${e.option.applied} options (of ${e.option.written}), ${e.text.applied} texts replaced (of ${e.text.written}), ${e.hide.applied} lines shown only while a rule holds (of ${e.hide.written}), ${e.changes.applied} changes (of ${e.changes.written})`,
    from: `${stats.source.nodes} nodes hung off the game's lines (${stats.source.lineHooks} line hooks, ${stats.source.optionHooks} option hooks), ${stats.source.requires} Vanilla.Require, ${stats.source.appends} Vanilla.AppendScript (EarlyT4-T7, LateT8-T10, Sweep*, Audit*, Finish*, Reactions*)`,
    to: `game conversation edits ZilleWar_V_*, each applying only while ${c.only}`, route: 'automatic',
  });
  return stats;
}
