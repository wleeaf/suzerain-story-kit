// A 3.1 dialogue graph (nodes with links, as Talk built them) as the kit's block tree (lines, ifs, choices, question
// menus, changes, ends). The 3.1 rules (Pixel Crushers): from a node, the first child spoken by a non-player whose
// condition holds is taken; when none holds, the player's children whose conditions hold are offered as a menu; with
// neither, the conversation ends. Branches meet again at the node every path from the branch passes through (its
// immediate post-dominator). A node reached from several places before that (or a link back to an earlier point that is
// not a question menu) becomes a shared section, written once, that each of those places continues at. A menu that
// options lead back to becomes a question menu. Links into the game's own conversations are written as "Continue at" a
// game line when the caller can resolve them (edits of a game conversation), and reported otherwise.
import { type Block, type ChoiceOption, type Section, uid } from '../../editor/src/lib/model.ts';
import { luaCondition, luaScript, sequenceCues } from './lua.ts';
import { ROMUS, ROMUS_ACTION, type Sel, type TNode } from './zille31.ts';

export interface StructResult { body: Block[]; sections: Section[]; problems: string[]; copies: number; actions: number;
  /** Sequencer cues turned into changes (music), and those that need none in 4.0 (a wait for Continue). */
  cues: number; cuesDropped: number }
/** Resolves a link into the game's own conversation to a line of it (id and fingerprint), 'end' for its end, or null. */
export type GameLink = (s: Sel) => { id: string; expect: string } | 'end' | null;

const EXIT = '$exit';

/** `endAtExit`: a node with no link at all ends the conversation with an explicit "end" (in an edit of a game
 *  conversation, running off the end of the added lines would go on with the game's continuation instead). */
export function structure(nodes: TNode[], start: string, vars: Map<string, string>, gameLink?: GameLink, opts: { endAtExit?: boolean } = {}): StructResult {
  const byName = new Map(nodes.map(n => [n.name, n]));
  const problems: string[] = [];
  const note = (n: TNode | undefined, what: string) => problems.push(n ? `${n.name} (${n.file}:${n.line}): ${what}` : what);
  const succ = (n: TNode): string[] => {
    if (n.kind === 'end') return [EXIT];
    const out = n.next.map(s => s.sel === 'name' && byName.has(s.name) ? s.name : EXIT);
    return out.length ? out : [EXIT];
  };

  // ---- post-dominators over the reachable graph ----
  const reach: string[] = [];
  const seen = new Set<string>();
  const walk = (k: string) => { if (seen.has(k) || k === EXIT) return; seen.add(k); reach.push(k); for (const s of succ(byName.get(k)!)) walk(s); };
  walk(start);
  const pdom = new Map<string, Set<string>>();
  const all = new Set([...reach, EXIT]);
  for (const k of reach) pdom.set(k, new Set(all));
  pdom.set(EXIT, new Set([EXIT]));
  for (let changed = true; changed;) {
    changed = false;
    for (const k of [...reach].reverse()) {
      const ss = succ(byName.get(k)!);
      let inter: Set<string> | null = null;
      for (const s of ss) { const p = pdom.get(s)!; inter = inter ? new Set([...inter].filter(x => p.has(x))) : new Set(p); }
      inter!.add(k);
      if (inter!.size !== pdom.get(k)!.size) { pdom.set(k, inter!); changed = true; }
    }
  }
  /** The nearest node every path from k passes through (not k itself). */
  const ipdom = (k: string): string => {
    const cands = [...pdom.get(k)!].filter(x => x !== k);
    // the immediate one is post-dominated by all the others
    return cands.find(c => cands.every(o => o === c || pdom.get(c)!.has(o))) ?? EXIT;
  };

  const conv = (s: string) => { const r = luaCondition(s, vars); for (const p of r.problems) problems.push(p); return r.code; };
  const fx = (s: string) => { const r = luaScript(s, vars); for (const p of r.problems) problems.push(p); return r.code; };
  let actions = 0, cues = 0, cuesDropped = 0;
  /** A node's sequence as changes (its music cue), its other commands reported. */
  const seqFx = (n: TNode): string => {
    if (!n.sequence.trim()) return '';
    const r = sequenceCues(n.sequence);
    for (const p of r.problems) note(n, p);
    if (r.code) cues++;
    cuesDropped += r.dropped.length;
    return r.code;
  };
  const joinCode = (...xs: string[]) => xs.filter(x => x.trim()).join('\n');
  const isPlayer = (n: TNode) => n.kind === 'choice' || n.speaker === ROMUS || n.speaker === ROMUS_ACTION;
  // Nodes written once as a shared section. Found by writing the conversation out: a node met a second time joins the
  // set, and the conversation is written again until no node is met twice. Sections are written only for the nodes
  // shared when a pass starts (`settled`); one found during a pass was already written out where it was first met.
  const shared = new Set<string>();
  let settled = new Set<string>(), emitted = new Set<string>(), sectionIds = new Map<string, string>(), queue: string[] = [], again = false;
  const goto = (k: string): Block => {
    if (!sectionIds.has(k)) { sectionIds.set(k, uid()); queue.push(k); }
    return { t: 'goto', id: uid(), to: sectionIds.get(k)! };
  };

  /** Blocks for the path from node k until one of `stops`; `loops` are menus the path may return to. */
  const emit = (k: string, stops: Set<string>, loops: Set<string>, depth: number): Block[] => {
    if (k === EXIT || stops.has(k)) return [];
    if (settled.has(k)) return [goto(k)];
    if (shared.has(k)) return [{ t: 'goto', id: uid(), to: '' }];
    // A link back to an earlier point that is not a question menu, or a node already written: a shared section. Its
    // section is written in the next pass (in this one it was already written out where it was first met).
    if (loops.has(k) || emitted.has(k)) { shared.add(k); again = true; return [{ t: 'goto', id: uid(), to: '' }]; }
    emitted.add(k);
    return node(k, stops, loops, depth);
  };
  const node = (k: string, stops: Set<string>, loops: Set<string>, depth: number): Block[] => {
    const n = byName.get(k)!;
    if (depth > 200) { note(n, 'the conversation nests too deep to write as blocks'); return [{ t: 'end', id: uid() }]; }
    // A player's line reached directly (a section, or a join, that starts with it) is a menu of that one option.
    if (isPlayer(n)) return [menuBlock(n, [n], stops, loops, false, depth)];
    const out: Block[] = [];
    const script = n.kind === 'end' ? n.script.replace(/\bEnd\(\);?/, '') : n.script;
    // The cue plays as the line comes up (3.1 ran a node's sequence as its line showed): changes just before it.
    const code = joinCode(seqFx(n), fx(script));
    if (code) out.push({ t: 'set', id: uid(), code });
    if (n.kind === 'end') { out.push({ t: 'end', id: uid() }); return out; }
    if (n.kind === 'line') out.push({ t: 'line', id: uid(), speaker: n.speaker, text: n.text });
    out.push(...children(n, stops, loops, depth));
    return out;
  };

  /** What follows node n: its children by the 3.1 rules, then whatever comes after their join. */
  const children = (n: TNode, stops: Set<string>, loops: Set<string>, depth: number): Block[] => {
    const kids = n.next.filter(s => s.sel === 'name' && byName.has(s.name)).map(s => byName.get((s as any).name)!);
    // Links into the game's own conversation: "Continue at" the game line when it resolves (an edit), else reported.
    const outside = n.next.filter(s => !(s.sel === 'name' && byName.has(s.name)) && gameLink?.(s) !== 'end');
    // only links to the game conversation's end: the conversation ends
    if (!outside.length && kids.length === 0 && n.next.length) return [{ t: 'end', id: uid() }];
    if (outside.length && kids.length === 0) {
      const links = outside.map(s => { const l = gameLink?.(s); return { s, line: l && l !== 'end' ? l : null }; });
      for (const l of links) if (!l.line) note(n, `links into the game's own content (${selText(l.s)}), which blocks cannot do`);
      // several lines of the game (a menu of its options, most often): "Continue at" all of them
      const lines = links.flatMap(l => l.line ? [l.line] : []);
      const [first, ...more] = lines;
      return first ? [{ t: 'goto', id: uid(), to: first.id, expect: first.expect, ...(more.length ? { more } : {}) }] : [{ t: 'end', id: uid() }];
    }
    // Links into the game beside our own nodes: the game's options join a menu of ours, or the game's line is what
    // follows when none of our lines' rules holds. Anything else can't be said in blocks.
    let gameOpts: { id: string; expect: string }[] = [], gameElse: Block[] = [];
    if (outside.length) {
      const lines = outside.map(s => { const l = gameLink?.(s); return l && l !== 'end' ? l : null; });
      const kidsPlayers = kids.every(isPlayer), kidsRuled = kids.every(c => !isPlayer(c) && c.cond.trim());
      if (lines.every(l => l) && kidsPlayers) gameOpts = lines as { id: string; expect: string }[];
      else if (lines.every(l => l) && kidsRuled) { const [f, ...more] = lines as { id: string; expect: string }[]; gameElse = [{ t: 'goto', id: uid(), to: f.id, expect: f.expect, ...(more.length ? { more } : {}) }]; }
      else for (const s of outside) note(n, `links into the game's own content (${selText(s)}) beside its own nodes, which blocks cannot do`);
    }
    if (kids.length === 0) return opts.endAtExit && outside.length === 0 ? [{ t: 'end', id: uid() }] : [];
    // Where the branches meet. A player's line that is itself the meeting point is an option of the menu here, so the
    // branches meet after it instead (else it would be written twice: as the option and after the menu).
    let join = ipdom(n.name);
    while (join !== EXIT && kids.some(c => c.name === join && isPlayer(c))) join = ipdom(join);
    // A menu node the options come back to: a question menu that ends where the leaving options meet.
    const backTo = kids.filter(isPlayer).some(c => reaches(c.name, n.name, new Set([join])));
    const inner = new Set([...stops, join]);
    const innerLoops = backTo ? new Set([...loops, n.name]) : loops;
    const npcs = kids.filter(c => !isPlayer(c)), players = kids.filter(isPlayer);
    let menu: Block[] = [];
    if (players.length) { const mb = menuBlock(n, players, inner, innerLoops, backTo, depth); if (gameOpts.length && mb.t === 'choice') mb.game = gameOpts; menu = [mb]; }
    else if (npcs.every(c => c.cond.trim())) menu = gameElse;
    // first valid non-player child, else the menu
    let chain: Block[] = menu;
    let unconditional: TNode | undefined;
    for (const c of npcs) if (!c.cond.trim()) { unconditional = c; break; }
    const conds = unconditional ? npcs.slice(0, npcs.indexOf(unconditional)) : npcs;
    if (unconditional) {
      if (npcs.indexOf(unconditional) < npcs.length - 1) note(n, 'children after one without a rule can never be taken (left out)');
      if (players.length) note(n, 'player options beside a line without a rule are never offered (left out)');
      chain = emit(unconditional.name, inner, innerLoops, depth + 1);
    }
    for (const c of [...conds].reverse()) {
      const body = emit(c.name, inner, innerLoops, depth + 1);
      const cond = conv(c.cond);
      chain = [{ t: 'if', id: uid(), cond, then: body, else: chain }];
    }
    const out = [...chain];
    if (join !== EXIT && !stops.has(join)) out.push(...emit(join, stops, loops, depth + 1));
    return out;
  };

  const menuBlock = (n: TNode, players: TNode[], stops: Set<string>, loops: Set<string>, repeat: boolean, depth: number): Block => {
    const options: ChoiceOption[] = players.map(p => {
      if (p.speaker === ROMUS_ACTION) actions++;
      const leave = !reaches(p.name, n.name, stops);
      const body: Block[] = [];
      // the option's own children (its node is the option)
      const kidsBlocks = children({ ...p, next: p.next }, repeat ? new Set([...stops, n.name]) : stops, loops, depth + 1);
      body.push(...kidsBlocks);
      const opt: ChoiceOption = { id: uid(), menu: p.menu || p.text, text: p.menu ? p.text : p.text, cond: conv(p.cond), effects: joinCode(fx(p.script), seqFx(p)), body };
      if (repeat) opt.leave = leave;
      if (p.speaker === ROMUS_ACTION) (opt as any).action = true;
      return opt;
    });
    const b: Block = { t: 'choice', id: uid(), options };
    if (repeat) (b as any).repeat = true;
    return b;
  };

  /** Whether a path from k comes back to target without passing a stop. */
  const reaches = (k: string, target: string, stops: Set<string>): boolean => {
    const seen = new Set<string>();
    const go = (x: string): boolean => {
      if (x === target) return true;
      if (x === EXIT || stops.has(x) || seen.has(x)) return false;
      seen.add(x);
      return succ(byName.get(x)!).some(go);
    };
    return succ(byName.get(k)!).some(go);
  };

  // Write the conversation out, then each section; again while a node was met twice (it is a section now).
  let body: Block[] = [], sections: Section[] = [];
  for (let pass = 0; pass <= byName.size + 1; pass++) {
    settled = new Set(shared); emitted = new Set(); sectionIds = new Map(); queue = []; again = false;
    problems.length = 0; actions = 0; cues = 0; cuesDropped = 0;
    body = emit(start, new Set(), new Set(), 0);
    sections = [];
    for (let i = 0; i < queue.length; i++) {
      const k = queue[i];
      emitted.add(k);
      sections.push({ id: sectionIds.get(k)!, name: '', body: node(k, new Set(), new Set(), 0) });
      (sections.at(-1) as any).node = k;
    }
    if (!again) break;
  }
  // Section names a writer can read: the 3.1 node's own name ("ZilleWar.AN.Hegel1" → "Hegel1"), kept unique.
  const used = new Set<string>();
  for (const sec of sections) {
    const k = (sec as any).node as string;
    delete (sec as any).node;
    const base = k.split('.').at(-1)!.replace(/_/g, ' ');
    let name = base, n = 2;
    while (used.has(name)) name = `${base} ${n++}`;
    used.add(name);
    sec.name = name;
  }
  return { body, sections, problems: [...new Set(problems)], copies: shared.size, actions, cues, cuesDropped };
}

export function selText(s: Sel): string {
  return s.sel === 'name' ? s.name : s.sel === 'entry' ? `entry ${s.id}${s.conv ? ' of ' + s.conv : ''}` : s.sel === 'articy' ? `node ${s.id}` : `the start of ${s.conv}`;
}
