// The dialogue index: an outline of the game's own conversations, one file per story, that the runtime writes next to
// game-index.json from the player's own game (StoryMods/dialogue-index-<story>.json; runtime/DialogueIndex.cs). The
// editor reads it to show a game conversation as a script, to attach edits to its lines, to check that the game has
// not changed them since, and to play the edited conversation. It stays on the player's computer and in this browser.
import type { FlowGraph, FlowNode } from './compile.ts';
import { fpNode, fpNodeFits } from './fingerprint.ts';

/** A node of the outline. Keys are short: the files hold about 100,000 nodes per story. */
export interface DxNode {
  id: string;
  /** line, if (condition), do (instruction), hub, jump, link (connector), box (dialogue or fragment) */
  k: 'line' | 'if' | 'do' | 'hub' | 'jump' | 'link' | 'box';
  /** The container, when it is not the conversation's dialogue itself. */
  p?: string;
  s?: string; r?: 1; t?: string; m?: string; sd?: string;
  x?: string; j?: string; n?: string;
  o: string[][];
  st?: 1; ex?: 1;
  /** Canvas position of a player's line (the game orders a menu by it). */
  pos?: [number, number];
  /** Fingerprint (lib/fingerprint.ts). */
  f: string;
}
/** A conversation of the index. The story's epilogue is "$epilogue:<pack>" (kind "epilogue"), and from dialogue format 10
 *  (Story Kit 0.3.0) its prologue "$prologue:<pack>" (kind "prologue"); an older index has no prologue. */
export interface DxConversation {
  name: string; kind: 'conversation' | 'narration' | 'epilogue' | 'prologue'; title: string; subtitle: string; token: string; dialogue: string; root: string;
}
export interface DxEntity { file: string; name: string; fields: Record<string, unknown> }
export interface DxFile {
  stamp: string; format: number; pack: string; players: string[];
  conversations: DxConversation[];
  dialogues: { root: string; nodes: DxNode[] }[];
  entities: DxEntity[];
}

export const DX_PREFIX = 'dialogue-index-';
/** The dialogue index format (the "|index N" its stamp ends with) that first lists the prologues. */
export const PROLOGUES_FORMAT = 10;
/** The name of a story's prologue in the dialogue index and in conversation edits. */
export const prologueName = (pack: string) => `$prologue:${pack}`;

/** The pictures the game's prologues and epilogues show (PrologueImage("Prologue/pe_city")), from the dialogue indexes
 *  given, sorted; "" (no picture) is left out. */
export function gamePictures(dxs: (DxFile | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const dx of dxs) for (const d of dx?.dialogues ?? []) for (const n of d.nodes) {
    if (!n.x || !n.x.includes('PrologueImage')) continue;
    for (const m of n.x.matchAll(/PrologueImage\(\s*"([^"]+)"/g)) out.add(m[1]);
  }
  return [...out].sort((a, b) => a.localeCompare(b));
}

/** The dialogue indexes the editor has, by story (filled by the Setup page and at start; not reactive, see dxState). */
export const dxFiles: Record<string, DxFile> = {};
export const isDialogueIndex = (name: string) => name.startsWith(DX_PREFIX) && name.endsWith('.json');

export function checkDx(v: any): DxFile {
  if (!v || typeof v !== 'object' || typeof v.pack !== 'string' || !Array.isArray(v.conversations) || !Array.isArray(v.dialogues))
    throw new Error('That file isn’t a dialogue index. Pick the files called dialogue-index-….json in the StoryMods folder.');
  if (!Array.isArray(v.entities)) v.entities = [];
  if (!Array.isArray(v.players)) v.players = [];
  return v as DxFile;
}

/** Nodes of a conversation's dialogue by id (cached per file). */
const nodeCache = new WeakMap<DxFile, Map<string, Map<string, DxNode>>>();
export function dxNodes(dx: DxFile, root: string): Map<string, DxNode> {
  let byRoot = nodeCache.get(dx);
  if (!byRoot) nodeCache.set(dx, byRoot = new Map());
  let m = byRoot.get(root);
  if (!m) {
    m = new Map((dx.dialogues.find(d => d.root === root)?.nodes ?? []).map(n => [n.id, n]));
    byRoot.set(root, m);
  }
  return m;
}
export const dxConversation = (dx: DxFile | null | undefined, name: string) => dx?.conversations.find(c => c.name === name);
export const dxEntity = (dx: DxFile | null | undefined, file: string, name: string) => dx?.entities.find(e => e.file === file && e.name === name);

const TYPE: Record<DxNode['k'], string> = {
  line: 'FlowDialogueFragment', if: 'FlowCondition', do: 'FlowInstruction', hub: 'FlowHub', jump: 'FlowJump', link: 'FlowConnector', box: 'FlowFragment',
};

/** Whether an edit's fingerprint still fits a node of the index: the index's own, the form with the stage directions
 *  (dialogue format 11), or the older one without (an edit written against an index before format 11). */
export function dxFits(n: DxNode | undefined, want: string): boolean {
  if (!n || !want) return false;
  return n.f === want || fpNodeFits(want, TYPE[n.k], n.s, n.t, n.m, n.x, n.sd);
}
/** A node's fingerprint with its stage directions (dialogue format 11), whatever index format it was read from: what
 *  an edit of the stage directions carries, so the runtime can tell whether the game changed them. */
export const dxFp = (n: DxNode) => fpNode(TYPE[n.k], n.s, n.t, n.m, n.x, n.sd);
/** The dialogue index format whose fingerprints include a line's stage directions. */
export const STAGE_FORMAT = 11;

/** A conversation as a flow graph for the preview and for applying edits: the dialogue and every node inside it. */
export function dxGraph(dx: DxFile, conv: DxConversation): FlowGraph {
  const nodes: Record<string, FlowNode> = {};
  nodes[conv.root] = { Id: conv.root, type: 'FlowDialogue', Parent: '', IsStartNode: false, IsExitNode: false, OutputPins: [{ NextNodeIds: [] }], Position: { x: 0, y: 0 } };
  for (const n of dxNodes(dx, conv.root).values()) {
    nodes[n.id] = {
      Id: n.id, type: TYPE[n.k], Parent: n.p ?? conv.root, IsStartNode: !!n.st, IsExitNode: !!n.ex,
      OutputPins: n.o.map(ids => ({ NextNodeIds: [...ids] })), Position: { x: n.pos?.[0] ?? 0, y: n.pos?.[1] ?? 0 },
      ...(n.k === 'line' ? { Text: n.t ?? '', MenuText: n.m ?? '', Speaker: n.s ?? '', StageDirections: n.sd ?? '' } : {}),
      ...(n.k === 'if' || n.k === 'do' ? { Expression: n.x ?? '' } : {}),
      ...(n.k === 'jump' ? { Target: n.j ?? '' } : {}),
      ...(n.n ? { DisplayName: n.n } : {}),
      f: n.f,
    } as FlowNode;
  }
  return { dialogueId: conv.root, start: conv.root, nodes, players: dx.players };
}

/** Nodes of a container, as the game lists its children. */
export function childrenOf(g: FlowGraph, parent: string): FlowNode[] {
  return Object.values(g.nodes).filter(n => n.Parent === parent && n.Id !== parent);
}

/**
 * Where the game can start a container (FlowRunner.FindStartNodes): every node marked as a start, by canvas position
 * (top to bottom, then left to right); with none marked, one node: the leftmost of those no sibling links to (or of
 * all, when each is linked to). The index gives a position only to the player's lines, so starts without one keep the
 * order the game lists them in.
 */
export function startsOf(g: FlowGraph, container: string): string[] {
  const kids = childrenOf(g, container);
  const placed = (l: FlowNode[]) => l.every(n => n.Position && (n.Position.x || n.Position.y));
  const marked = kids.filter(n => n.IsStartNode);
  if (marked.length) return (placed(marked) ? marked.sort((a, b) => a.Position.y - b.Position.y || a.Position.x - b.Position.x) : marked).map(n => n.Id);
  const linked = new Set(kids.flatMap(n => n.OutputPins.flatMap(p => p.NextNodeIds)));
  let free = kids.filter(n => !linked.has(n.Id));
  if (!free.length) free = kids;
  return (placed(free) ? free.sort((a, b) => a.Position.x - b.Position.x) : free).slice(0, 1).map(n => n.Id);
}
/** The first place a container can start at, whatever the rules there say. */
export const startOf = (g: FlowGraph, container: string): string | undefined => startsOf(g, container)[0];

/** The nodes that hold a link to `id` (beside it), with the pin. */
export function holdersOf(g: FlowGraph, id: string): { id: string; pin: number }[] {
  const parent = g.nodes[id]?.Parent;
  const out: { id: string; pin: number }[] = [];
  for (const n of Object.values(g.nodes)) {
    if (n.Parent !== parent) continue;
    n.OutputPins.forEach((p, i) => { if (p.NextNodeIds.includes(id)) out.push({ id: n.Id, pin: i }); });
  }
  return out;
}

// ---- Kept in this browser (IndexedDB, next to the game index). Not reactive: the files are large. ----

function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open('modkit-dialogue', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('dx');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db();
  return new Promise<T>((res, rej) => {
    const t = d.transaction('dx', mode);
    const req = f(t.objectStore('dx'));
    t.oncomplete = () => res(req.result as T);
    t.onabort = t.onerror = () => rej(t.error ?? req.error);
  }).finally(() => d.close());
}
export const saveDx = (dx: DxFile) => tx('readwrite', s => s.put(dx, dx.pack));
export const loadAllDx = () => tx<DxFile[]>('readonly', s => s.getAll()).then(l => (l ?? []).filter(x => x && typeof x.pack === 'string'));
