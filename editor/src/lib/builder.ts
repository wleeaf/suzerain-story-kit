// The editor's own copy of the project, kept up to date from the changes the page sends, and what is built from it: the
// checks, the compiled mod, the saved text. It runs in a worker (build.worker.ts), so a big project (the Zille War is
// 76 MB) never stops the page; it needs no browser, so the tests use it as it is.
//
// The page sends the project in parts: its own fields, the memory list and the pictures whole, and the conversations
// and items one by one (each with a number of its own, `uid`), with the order of each list. A part that changes is sent
// again, alone. Every part is frozen here: nothing changes it after, so what is worked out from it (its text, below; the
// texts it opens, compile.ts) is kept until it is replaced.
import { modTexts, type ModText } from './translations.ts';
import { compile, type Compiled, type FlowGraph } from './compile.ts';
import type { Mod } from './model.ts';
import type { GameIndex } from './gameindex.ts';
import type { DxFile } from './dialogue.ts';
import type { WarIndex } from './warindex.ts';
import { modFileNames, modFiles } from './exporter.ts';
import { withoutFiles } from './audio.ts';

/** The lists sent one element at a time. */
export const LISTS = ['conversations', 'items'] as const;
export type ListKey = typeof LISTS[number];

export type ModMessage =
  /** The project's own fields (all but the lists and the fields sent whole), and the order of every field. */
  | { t: 'top'; value: Record<string, unknown>; keys: string[] }
  /** A field sent whole, apart from the others (the memory list, the pictures). */
  | { t: 'whole'; key: string; value: unknown }
  /** The lists of a project just opened, all at once, with the numbers of their elements. For the sync between tabs
   *  (tabsync.ts): which project it is, its elements' ids across tabs, its clock when saved, and whether it is a new
   *  one this tab opened or started (`fresh`; the other tabs then load it). */
  | { t: 'load'; lists: Partial<Record<ListKey, unknown[]>>; uids: Partial<Record<ListKey, number[]>>; proj?: string; gids?: Partial<Record<ListKey, string[]>> | null; clock?: number; fresh?: boolean }
  /** One element of a list. */
  | { t: 'el'; key: ListKey; uid: number; value: unknown }
  /** The elements of a list, in order. */
  | { t: 'list'; key: ListKey; uids: number[] };

/** What the page shows of a build: the problems, which graphs there are (each with a number that changes when it does),
 *  and the memory items the mod makes (for the preview's starting values). */
export interface BuildView {
  problems: Compiled['problems'];
  errors: string[];
  warnings: string[];
  graphs: Record<string, number>;
  variables: any[];
  /** The lowest Story Kit the mod needs, and what of the mod needs it. */
  requires?: { version: string; because: string[] };
  /** The texts of the built mod a player reads, for the Translations page (lib/translations.ts). */
  texts?: ModText[];
}

export function deepFreeze<T>(x: T): T {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); for (const v of Object.values(x)) deepFreeze(v); }
  return x;
}

export class Builder {
  ix: GameIndex | null = null;
  dx: Record<string, DxFile> = {};
  war: WarIndex | null = null;
  private top: Record<string, unknown> | null = null;
  private whole = new Map<string, unknown>();
  private keys: string[] = [];
  private order: Record<ListKey, number[]> = { conversations: [], items: [] };
  private els: Record<ListKey, Map<number, unknown>> = { conversations: new Map(), items: new Map() };
  private mod: Mod | null = null;
  private last: Compiled | null = null;
  private lastMod: Mod | null = null;
  /** Each part's JSON text, kept while the part is unchanged (parts are frozen and replaced, never changed). Only the
   *  parts' own texts are kept, not those of everything inside them: that would keep the project's text many times. */
  private texts = new WeakMap<object, string>();
  private parts = new WeakSet<object>();
  private part<T>(v: T): T { deepFreeze(v); if (v && typeof v === 'object') this.parts.add(v as object); return v; }
  private graphIds = new WeakMap<FlowGraph, number>();
  private nextGraph = 1;

  /** Takes a change of the project. */
  apply(m: ModMessage) {
    if (m.t === 'top') { this.top = deepFreeze(m.value); this.keys = m.keys; for (const v of Object.values(m.value)) this.part(v); }
    else if (m.t === 'whole') this.whole.set(m.key, this.part(m.value));
    else if (m.t === 'el') this.els[m.key].set(m.uid, this.part(m.value));
    else if (m.t === 'load') {
      for (const k of LISTS) {
        const list = m.lists[k], uids = m.uids[k];
        if (!list || !uids) continue;
        this.els[k].clear();
        list.forEach((v, i) => this.els[k].set(uids[i], this.part(v)));
        this.order[k] = uids;
      }
    }
    else {
      this.order[m.key] = m.uids;
      // forget the elements no list holds any more
      const live = new Set(m.uids);
      for (const u of this.els[m.key].keys()) if (!live.has(u)) this.els[m.key].delete(u);
    }
    this.mod = null;
  }

  /** The parts as last sent (for the sync between tabs, which compares a part sent again with them). */
  elOf(key: ListKey, uid: number): unknown { return this.els[key].get(uid); }
  orderOf(key: ListKey): number[] { return this.order[key]; }
  topOf(key: string): unknown { return this.top?.[key]; }
  wholeOf(key: string): unknown { return this.whole.get(key); }

  /** The project as the page has it, or null while a part of it is still on its way. */
  project(): Mod | null {
    if (this.mod) return this.mod;
    if (!this.top) return null;
    const lists: Partial<Record<ListKey, unknown[]>> = {};
    for (const k of LISTS) {
      const out: unknown[] = [];
      for (const u of this.order[k]) { const v = this.els[k].get(u); if (v === undefined) return null; out.push(v); }
      lists[k] = out;
    }
    const mod: Record<string, unknown> = {};
    for (const k of this.keys) mod[k] = (LISTS as readonly string[]).includes(k) ? lists[k as ListKey] : this.whole.has(k) ? this.whole.get(k) : this.top[k];
    this.mod = Object.freeze(mod) as unknown as Mod;
    return this.mod;
  }

  /** JSON.stringify of a value, with the text of each part kept (so only what changed is written again). */
  private json(v: unknown): string {
    if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
    const kept = this.texts.get(v as object);
    if (kept !== undefined) return kept;
    let s: string;
    if (Array.isArray(v)) s = '[' + v.map(x => (x === undefined || typeof x === 'function' ? 'null' : this.json(x))).join(',') + ']';
    else if (typeof (v as any).toJSON === 'function' || Object.getPrototypeOf(v) !== Object.prototype) s = JSON.stringify(v);
    else {
      const parts: string[] = [];
      for (const [k, x] of Object.entries(v)) if (x !== undefined && typeof x !== 'function') parts.push(JSON.stringify(k) + ':' + this.json(x));
      s = '{' + parts.join(',') + '}';
    }
    if (this.parts.has(v as object)) this.texts.set(v as object, s);
    return s;
  }
  /** The project as text, its pictures' files left out (they are saved apart): what compile copies, and what is saved.
   *  Equal to JSON.stringify of the same object. */
  textWithoutPictures(mod: Mod): string {
    if (this.textOf?.mod === mod) return this.textOf.text;
    const text = this.json(withoutFiles(mod));
    this.textOf = { mod, text };
    return text;
  }
  private textOf: { mod: Mod; text: string } | null = null;

  /** Compiles the project (the same as compile.ts would from the page's copy), or null while it isn't all here. */
  compile(): Compiled | null {
    const mod = this.project();
    if (!mod || !this.ix) return null;
    if (this.last && this.lastMod === mod) return this.last;
    // the last build is let go first: a big mod's build is a few hundred megabytes
    this.last = null; this.lastMod = null;
    this.last = compile(mod, this.ix, this.dx[mod.pack] ?? null, this.war, this.textWithoutPictures(mod));
    this.lastMod = mod;
    return this.last;
  }
  /** Forgets the last build (the indexes changed). */
  stale() { this.last = null; this.lastMod = null; }

  /** What the page shows of a build. */
  view(out: Compiled): BuildView {
    const graphs: Record<string, number> = {};
    for (const [k, g] of Object.entries(out.graphs)) {
      let n = this.graphIds.get(g);
      if (n === undefined) { n = this.nextGraph++; this.graphIds.set(g, n); }
      graphs[k] = n;
    }
    const mod = this.project();
    return { problems: out.problems, errors: out.errors, warnings: out.warnings, graphs, variables: out.files._Variables?.items ?? [], requires: out.requires,
      texts: mod ? modTexts(mod, out) : [] };
  }

  /** The names of the files another project builds to (one about to be opened), or null without the game index. */
  namesOf(mod: Mod): string[] | null {
    return this.ix ? modFileNames(compile(mod, this.ix, this.dx[mod.pack] ?? null, this.war)) : null;
  }

  /** The files of the mod folder. */
  files(): Record<string, string | Uint8Array> | null {
    const out = this.compile(), mod = this.project();
    return out && mod ? modFiles(mod, out) : null;
  }
}
