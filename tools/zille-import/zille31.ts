// The Zille War 3.1 as data: runs the mod's registration (Core.OnInitializeMelon and every module it starts) in the
// C# interpreter with stand-ins for the dialogue builder (Talk), SMK's variable registry and the vanilla edit helpers,
// and returns what they registered: conversations as node graphs, variables, vanilla edits, plus every statement that
// needed the live game and was skipped.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { parseFile, skipped as parseSkipped, type ClassDecl } from './cs.ts';
import { Interp, Rec, Unsup, type Intercepts, Tuple, EnumVal } from './interp.ts';

export const ROMUS = 'Player_Romus', ROMUS_ACTION = 'Player_Romus_Italic', NARRATOR = 'Narrator', TECHNICAL = 'Paskal Beniwoll';

/** Where an SMK selector points: a node of ours by name, a vanilla entry (by 3.1 entry id or articy id), a conversation's start. */
export type Sel = { sel: 'name'; name: string } | { sel: 'entry'; id: number; conv: string | null } | { sel: 'articy'; id: string } | { sel: 'start'; conv: string };
/** How a node hangs off vanilla: ConditionGated (a branch taken when its condition holds) or Split (inserted after). */
export interface Hook { at: Sel; mode: string; priority: string }
export interface TNode {
  name: string; kind: 'line' | 'choice' | 'logic' | 'end';
  speaker: string; text: string; menu: string; cond: string; script: string; sequence: string;
  next: Sel[]; hooks: Hook[]; conv: string; file: string; line: number;
}
export interface TalkConv { conv: string; nodes: TNode[]; file: string; line: number }
export interface VanillaOp { op: string; args: any[]; file: string; line: number; method: string }
export interface Zille31 {
  talks: TalkConv[];
  variables: string[];
  vanilla: VanillaOp[];
  skips: Interp['skips'];
  parseSkips: typeof parseSkipped;
  files: Record<string, string>;
  decls: ClassDecl[];
  interp: Interp;
  /** Talk call sites in the source (Line, Choice, Logic, End, Variant), per file, for coverage. */
  callSites: Record<string, number>;
}

/** Reads and runs the mod at `dir` (its ZilleWar/*.cs). */
export function load31(dir: string): Zille31 {
  const files: Record<string, string> = {};
  for (const f of readdirSync(dir).filter(f => f.endsWith('.cs')).sort()) files[f] = readFileSync(`${dir}/${f}`, 'utf8');
  // Smolak's ceasefire: the towns held, joined by hand there; as Front.Join does, which the port knows (line breaks kept)
  const byHand = /\(heldTowns\.Count == 1 \? heldTowns\[0\] : string\.Join\(", ", heldTowns\.Take\(heldTowns\.Count - 1\)\) \+(\s*)" and " \+ heldTowns\[\^1\]\)/;
  files['SupplyNews.cs'] = (files['SupplyNews.cs'] ?? '').replace(byHand, 'Front.Join($1heldTowns)').replace('string.Join(" and ", occupied)', 'Front.Join(occupied)');
  const decls: ClassDecl[] = [];
  for (const [f, src] of Object.entries(files)) decls.push(...parseFile(src, f));
  const out: Zille31 = { talks: [], variables: [], vanilla: [], skips: [], parseSkips: parseSkipped, files, decls, interp: null as any, callSites: {} };
  for (const [f, src] of Object.entries(files)) {
    const n = (src.match(/\.(Line|Choice|Logic|End|Variant)\(/g) ?? []).length + (src.match(/\bSwap\(t,/g) ?? []).length;
    if (n) out.callSites[f] = n;
  }
  const rec = (op: string) => (a: any[], _k: Record<string, any>, it: Interp) => { const f = frame(); out.vanilla.push({ op, args: a, file: f.file, line: f.line, method: it.where.method }); return null; };
  const intercepts: Intercepts = {
    'Core.Step': (a, _k, it) => {
      try { it.apply(a[1], [], {}, true); } catch (e) { if (e instanceof Unsup) it.skip(0, `${a[0]}: ${e.what}`); else throw e; }
      return null;
    },
    'Variables.Register': a => { out.variables.push(String(a[0])); return null; },
    'ConversationRegistry.RegisterConversation': () => null,
    'LuaFix.Rewrite': a => a[0],
    'LuaLint.Record': () => null,
    'LuaLint.RecordExpresso': () => null,
  };
  for (const name of ['AppendScript', 'Require', 'Gate', 'GateInstruction', 'HideNews', 'HideReport', 'Expose', 'ExposePlain', 'AddExposedToConverter',
    'UnhiddenEnableVariable', 'PatchDialogue', 'RaiseChoicesOverLines', 'Audit', 'Entry'])
    intercepts[`Vanilla.${name}`] = rec(name);
  for (const m of ['Msg', 'Warning', 'Error']) intercepts[`Log.${m}`] = () => null;
  // SMK's dialogue objects, as plain records. Field names follow SMK's ConversationNode.
  const node = (_a: any[], k: Record<string, any>) => {
    const r = new Rec('ConversationNode', [], k);
    const f = frame();
    Object.assign(r.props, { Name: k.name ?? '', Text: k.text ?? null, MenuText: k.menuText ?? null, LuaScript: k.luaScript ?? null, LuaCondition: k.luaCondition ?? null,
      Sequence: k.sequence ?? null, NextNodes: k.nextNodes ?? [], Hooks: k.hooks ?? [], Speaker: k.speakerSelector?.name ?? null, __file: f.file, __line: f.line });
    return r;
  };
  const injection = (a: any[]) => {
    const conv = String(a[0]);
    const nodes: Rec[] = [];
    const f = frame();
    const r = new Rec('ConversationInjection', a, {}, {
      Nodes: nodes,
      __methods: {
        AddNode: (x: any[]) => { nodes.push(x[0]); return null; },
        Register: () => { out.talks.push({ conv, nodes: nodes.map(n => toNode(n, conv)), file: f.file, line: f.line }); return null; },
      },
    });
    return r;
  };
  const it = new Interp(decls, intercepts, {
    ConversationNode: node,
    ConversationInjection: injection,
    CharacterNameSelector: a => ({ name: a[0] }),
    ConversationNodeModdedNameSelector: a => ({ sel: 'name', name: a[0] }),
    EntrySelector: a => ({ sel: 'entry', id: a[0], conv: a[1] ?? null }),
    ConversationNodeArticyIDSelector: a => ({ sel: 'articy', id: a[0] }),
    ConversationStartNodeSelector: a => ({ sel: 'start', conv: a[0] }),
    ConversationNodeHook: a => new Rec('ConversationNodeHook', a, {}, { Selector: a[0], Mode: a[1] ?? new EnumVal('ConversationNodeHook.HookMode', 'ConditionGated'), Priority: a[2] ?? new EnumVal('ConversationNodeHook.HookPriority', 'Normal') }),
  }, files);
  const frames: { file: string; line: number }[] = [];
  const frame = () => { for (let i = frames.length - 1; i >= 0; i--) if (frames[i].file !== 'Talk.cs') return frames[i]; return frames.at(-1) ?? { file: '', line: 0 }; };
  const origExec = it.exec.bind(it);
  it.exec = (st, env, self, cls, res) => {
    frames.push({ file: it.where.file, line: it.lineOf.get(it.where.file)?.(st.pos) ?? 0 });
    try { return origExec(st, env, self, cls, res); } finally { frames.pop(); }
  };
  out.interp = it;
  // The map data the mod reads at start (UserData/ZilleWar/map/zille_tiles.json), as ZilleData.LoadSpec would set it.
  const specPath = `${dir}/../assets/UserData/ZilleWar/map/zille_tiles.json`;
  if (existsSync(specPath)) {
    const spec = JSON.parse(readFileSync(specPath, 'utf8'));
    // Every property the C# class declares, read from the JSON key of the same name (snake_case), as System.Text.Json fills it.
    const pascal = (o: any, type: string) => {
      const props = it.classes.get(type)?.decl.members.filter(m => m.kind === 'prop') ?? [];
      const flat = (k: string) => k.replace(/_/g, '').toLowerCase();
      const byKey = new Map(Object.entries(o).map(([k, v]) => [flat(k), v]));
      return new Rec(type, [], {}, Object.fromEntries(props.map(m => [m.name, byKey.has(flat(m.name)) ? byKey.get(flat(m.name)) : m.type === 'bool' ? false : m.type?.startsWith('List<') ? [] : null])));
    };
    const tiles = spec.tiles.map((t: any) => pascal({ ...t, neighbors: [...(t.neighbors ?? [])] }, 'TileSpec'));
    const towns = spec.towns.map((t: any) => pascal(t, 'TownSpec'));
    it.statics.set('ZilleData.Tiles', { v: tiles, state: 'done' });
    it.statics.set('ZilleData.Towns', { v: towns, state: 'done' });
    it.statics.set('ZilleData.ByName', { v: new Map(tiles.map((t: Rec) => [t.props.Name, t])), state: 'done' });
    intercepts['ZilleData.LoadSpec'] = () => true;
  }
  // Core.OnInitializeMelon runs every module's registration (each Step isolated like the mod does).
  const core = it.classes.get('Core')!;
  const init = core.members.get('OnInitializeMelon')![0];
  it.invoke(init, core, null, [], {}, true);
  out.skips = it.skips;
  return out;
}

function toNode(n: Rec, conv: string): TNode {
  const p = n.props;
  const speaker: string = p.Speaker ?? '';
  const script: string = p.LuaScript ?? '';
  const hasText = !!(p.Text && String(p.Text).length);
  const kind: TNode['kind'] = speaker === ROMUS || speaker === ROMUS_ACTION ? 'choice'
    : !hasText && /^\s*End\(\);?\s*$/.test(script) ? 'end' : !hasText ? 'logic' : 'line';
  const seq: string = p.Sequence ?? '';
  return {
    name: p.Name, kind, speaker, text: p.Text ?? '', menu: p.MenuText ?? '', cond: p.LuaCondition ?? '', script,
    sequence: kind === 'logic' || kind === 'end' ? seq.replace(/;?\s*Continue\(\)\s*$/, '').replace(/^Continue\(\)$/, '') : seq,
    next: (p.NextNodes ?? []).filter((x: any) => x), hooks: (p.Hooks ?? []).map((h: Rec) => ({ at: h.props.Selector, mode: String(h.props.Mode), priority: String(h.props.Priority) })),
    conv, file: p.__file, line: p.__line,
  };
}

export { Tuple, EnumVal };
