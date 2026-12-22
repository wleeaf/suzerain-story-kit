<script lang="ts">
  // A game conversation edit in the Workbench, laid out like a conversation (ConversationEditor): the title, then the
  // game's script as a numbered table. Click a row of the game's, and the inspector at the right offers what to do with
  // it; each edit is a row under the line it is attached to ("E1", "E2"), and the lines an edit adds sit under that,
  // in the same line table as a conversation's (LineTable), edited in the same inspector. The game's text is never
  // copied into the mod: each edit remembers the line it is attached to (and is flagged here when the game changed it).
  // Its lines and answers are dragged like a conversation's (lib/drag.svelte.ts): the script then shows them where they go
  // ("moved"), and the edit is the line and the line it goes beside (lib/moves.ts).
  // "After your edits" shows the script as the game will run it. On a narrow screen the inspector opens under the row.
  import { tick, untrack } from 'svelte';
  import LineTable from './LineTable.svelte';
  import Inspector from './Inspector.svelte';
  import DragLayer from './DragLayer.svelte';
  import RuleEditor from '../RuleEditor.svelte';
  import ChangeEditor from '../ChangeEditor.svelte';
  import Typeahead from '../Typeahead.svelte';
  import FormField from '../FormField.svelte';
  import KeyField from '../KeyField.svelte';
  import PreviewPanel from '../PreviewPanel.svelte';
  import Problems from '../Problems.svelte';
  import { modCharacters } from '../../lib/ids.ts';
  import { app, build, dxFor } from '../../lib/state.svelte.ts';
  import { graphOf } from '../../lib/sync.svelte.ts';
  import { type Block, type GameLines, type Item, eachBlock, newLine, newSection, uniqueKey } from '../../lib/model.ts';
  import { renameElement } from '../../lib/refs.ts';
  import { typeById } from '../../lib/types/index.ts';
  import { dxConversation, dxFits, dxFp, dxGraph, dxNodes, PROLOGUES_FORMAT } from '../../lib/dialogue.ts';
  import { stampFormat } from '../../lib/gameindex.ts';
  import { scriptRows, type Row } from '../../lib/script.ts';
  import { canMove, endOf, flowKey, hiddenElse, moveLine, movePlaces, tryMove, withMoves, type MovePlace } from '../../lib/moves.ts';
  import { drag, focusRow, startDrag, type Gap } from '../../lib/drag.svelte.ts';
  import { describeCondition, describeChanges, ACTIONS, CUES } from '../../lib/rules.ts';
  import { friendly } from '../../lib/vars.svelte.ts';
  import { menusOf, stageCalls } from '../../lib/edits.ts';
  import { actionsFor, editLabel, kindOfNode, newEdit, STAGE_OPS, type ConvEdit, type ConvEditOp } from '../../lib/types/convedit.ts';
  import { buttonRepeats, readsAs, startWords, wordsIn, writeWords } from '../../lib/editwords.ts';
  import { changeText, locate, ruleText, speakerOptions, type Found, type Sel } from '../../lib/convtable.ts';

  let { item = $bindable() }: { item: Item } = $props();
  const uid = $props.id();
  const ty = $derived(typeById(item.type)!);
  const edits = $derived(item.edits as ConvEdit[]);

  // --- the title (the internal name follows it, as in every form: ItemForm) ---
  let about = $state(false);
  let typing: Item | null = null;
  function setTitle(t: string) { item.title = t; typing = item; }
  function titleDone() {
    const it = typing;
    typing = null;
    if (!it || it.autoKey === false) return;
    renameElement(app.mod, it, uniqueKey(app.mod, it.title, ty.keyWord, it));
  }

  // --- the game's conversation and its script ---
  const storyName = $derived(app.index?.storypacks.find(p => p.NameInDatabase === app.mod.pack)?.DisplayName ?? 'the story');
  const dx = $derived(dxFor(app.mod.pack));
  const conv = $derived(dxConversation(dx, item.conversation));
  const KIND_NAME: Record<string, string> = { narration: 'Narration', epilogue: 'The story’s epilogue', prologue: 'The story’s prologue' };
  const convOptions = $derived((dx?.conversations ?? []).filter(c => c.root).map(c => ({ value: c.name, label: c.title || c.name,
    detail: c.kind === 'prologue' || c.kind === 'epilogue' ? KIND_NAME[c.kind] : `${KIND_NAME[c.kind] ?? 'Conversation'} · ${c.name}${c.subtitle ? ' · ' + c.subtitle : ''}` })));
  /** An index written before Story Kit 0.3.0 doesn't list the prologues. */
  const noPrologues = $derived(!!dx && stampFormat(dx.stamp) < PROLOGUES_FORMAT && !dx.conversations.some(c => c.kind === 'prologue'));
  let view = $state<'game' | 'after'>('game');
  /** The game's conversation as the game has it, and with the lines the writer moved where they go: the script shown. */
  const ownGraph = $derived(dx && conv?.root ? dxGraph(dx, conv) : null);
  const gameGraph = $derived(ownGraph ? withMoves(ownGraph, edits).g : null);
  const afterGraph = $derived(graphOf(`edit:${item.key}`) ?? null);
  const graph = $derived(view === 'after' && afterGraph ? afterGraph : gameGraph);
  const rows = $derived(graph ? scriptRows(graph, 20000, true) : []);
  let count = $state(250);
  let find = $state('');
  const matching = $derived.by(() => {
    const q = find.trim().toLowerCase();
    const all = rows.map((r, i) => ({ r, i }));
    if (!q) return all;
    // the writer's own words too: the row of the line they are at
    const mine = view === 'game' ? new Set(edits.filter(e => wordsIn(e).toLowerCase().includes(q)).map(e => e.anchor)) : new Set<string>();
    return all.filter(({ r }) => (r.text ?? '').toLowerCase().includes(q) || (r.menu ?? '').toLowerCase().includes(q) || mine.has(r.id));
  });
  const visible = $derived(matching.slice(0, count));
  const names = $derived(new Map([...(app.index?.entities.CharacterData ?? []), ...modCharacters(app.mod)].map(c => [c.id, c.player ? 'You' : (c.title || c.name)])));
  const nodes = $derived(dx && conv?.root ? dxNodes(dx, conv.root) : null);
  /** The edits attached to each node of the game, with their numbers. */
  const editsAt = $derived.by(() => {
    const m = new Map<string, { e: ConvEdit; n: number }[]>();
    edits.forEach((e, i) => m.set(e.anchor, [...(m.get(e.anchor) ?? []), { e, n: i + 1 }]));
    return m;
  });
  /** Row index of a node, and the number of the first line at or after it ("continues at line 12"). */
  const rowIndex = $derived(new Map(rows.map((r, i) => [r.id, i] as [string, number]).filter(([id]) => !!id)));
  function lineNo(id?: string): number | undefined {
    const i = id ? rowIndex.get(id) : undefined;
    if (i === undefined) return undefined;
    for (let j = i; j < rows.length; j++) if (rows[j].no) return rows[j].no;
  }

  // --- what is selected: a row of the game's, an edit, or a step an edit adds (`sel`, as in a conversation) ---
  let selRow = $state('');
  let selEdit = $state('');
  const sel = $state<Sel>({ id: '', opt: '', focus: 0 });
  $effect(() => { if (sel.id) untrack(() => { selRow = ''; selEdit = ''; }); });
  function selectRow(id: string) { selRow = id; selEdit = ''; sel.id = ''; sel.opt = ''; }
  function selectEdit(id: string) { selEdit = id; selRow = ''; sel.id = ''; sel.opt = ''; }
  const WITH_BODY: ConvEditOp[] = ['after', 'before', 'scene', 'option', 'menuoption'];
  const optionOp = (e: ConvEdit) => e.op === 'option' || e.op === 'menuoption';
  const bodyOf = (e: ConvEdit): Block[] => (optionOp(e) ? e.option.body : e.body);
  /** The selected step and its edit; its number reads "E2.3". */
  const step = $derived.by((): { e: ConvEdit; f: Found } | null => {
    if (!sel.id) return null;
    for (let i = 0; i < edits.length; i++) {
      const e = edits[i];
      if (!WITH_BODY.includes(e.op)) continue;
      const f = locate(bodyOf(e), e.sections, sel.id, sel.opt);
      if (f) return { e, f: { ...f, num: `E${i + 1}.${f.num}` } };
    }
    return null;
  });
  $effect(() => { if (sel.id && !step) untrack(() => { sel.id = ''; sel.opt = ''; }); });
  const edit = $derived(selEdit ? edits.find(e => e.id === selEdit) : undefined);
  const editNo = $derived(edit ? edits.indexOf(edit) + 1 : 0);
  const row = $derived(selRow ? rows.find(r => r.id === selRow) : undefined);
  const anySel = $derived(!!(sel.id || selRow || selEdit));

  /** The right column: the inspector ("sel") or the preview and problems ("try"); a selection opens the inspector. */
  let side = $state<'sel' | 'try'>('sel');
  $effect(() => { if (anySel) untrack(() => (side = 'sel')); });
  let tab = $state<'script' | 'more'>('script');
  const speakers = $derived(speakerOptions(app.index, app.mod));
  const errors = $derived((build.out?.problems ?? []).filter(p => p.level === 'error' && p.item === item.id).length);

  const mq = typeof matchMedia === 'function' ? matchMedia('(min-width: 1100px)') : null;
  let wide = $state(mq?.matches ?? true);
  $effect(() => {
    if (!mq) return;
    const on = (e: MediaQueryListEvent) => (wide = e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  });

  // --- picking a line of the game's: for an edit's "continue to", "also after", or a "Continue at" step ---
  /** `anchor`: the node it is for. `anywhere`: any node of the conversation (a jump's new target), not only one beside it.
   *  `done` may say why the line picked won't do. */
  let picking = $state<{ anchor: string; hint: string; done: (id: string, expect: string) => string | void; anywhere?: boolean } | null>(null);
  let note = $state('');
  function pick(e: ConvEdit, hint: string, done: (id: string, expect: string) => void, anywhere = false) {
    picking = { anchor: e.anchor, hint, done, anywhere }; view = 'game'; note = '';
  }
  /** "Continue at" a line of the game, for the steps an edit adds. */
  const gameLines = (e: ConvEdit): GameLines => ({
    pick: done => pick(e, 'Click the line of the game the steps should continue at.', done),
    label: id => nodes?.get(id)?.k === 'if' ? `what follows “Only if ${short(rule(nodes.get(id)!.x ?? ''))}” (line ${lineNo(id) ?? '?'})` : `Line ${lineNo(id) ?? '?'}: “${short(nodes?.get(id)?.m || nodes?.get(id)?.t)}”`,
  });
  /** Whether only options follow a row (so an option can be added to the menu after it); a hub between them is passed. */
  const menuAfter = (r: Row) => {
    let i = rows.indexOf(r) + 1;
    while (rows[i]?.kind === 'hub' && rows[i].depth === r.depth) i++;
    return rows[i]?.kind === 'menu' && rows[i].depth === r.depth;
  };
  /** The edits offered for a row of the game's, with their labels. */
  function actsOf(r: Row): [ConvEditOp, string][] {
    const n = nodes?.get(r.id);
    if (!n) return [];
    if (r.kind === 'line' || r.kind === 'option') return actionsFor(r.kind, menuAfter(r), 1, !!r.stage).map(op => [op, editLabel(op, r.kind as 'line')]);
    const k = kindOfNode(n);
    return actionsFor(k, menuAfter(r), n.o[0]?.length ?? 0).map(op => [op, editLabel(op, k ?? 'step')]);
  }
  /** A node of the game in a few words, for a way on to pick or a jump's target. */
  function nodeLabel(id: string): string {
    const n = nodes?.get(id);
    if (!n) return `a node no longer in the game (${id})`;
    const at = lineNo(id);
    switch (n.k) {
      case 'line': return `Line ${at ?? '?'}: “${short(n.r ? n.m || n.t : n.t || n.m)}”`;
      case 'if': return `Only if ${short(rule(n.x ?? ''))}${at ? ` (before line ${at})` : ''}`;
      case 'do': return `Changes: ${short(changes(n.x ?? ''))}${at ? ` (before line ${at})` : ''}`;
      case 'hub': case 'link': return `A ${n.k === 'hub' ? 'hub' : 'link'}${n.n ? ` “${n.n}”` : ''}${at ? ` (before line ${at})` : ''}`;
      case 'jump': return `A jump${at ? ` (before line ${at})` : ''}`;
      default: return `The part “${n.n || id}”${at ? ` (line ${at} on)` : ''}`;
    }
  }
  /** The ways on of an edit's node, on the pin it names. */
  const waysOf = (e: ConvEdit) => nodes?.get(e.anchor)?.o[e.anchorKind === 'condition' ? e.pin : 0] ?? [];

  /** Words of a line, searched in every conversation of the story: for a writer who remembers a line but not its scene. */
  let lineQuery = $state('');
  const lineHits = $derived.by(() => {
    const q = lineQuery.trim().toLowerCase();
    if (!dx || q.length < 3) return [];
    const byRoot = new Map(dx.conversations.filter(c => c.root).map(c => [c.root, c]));
    const out: { conv: string; title: string; id: string; text: string }[] = [];
    for (const d of dx.dialogues) {
      const c = byRoot.get(d.root);
      if (!c) continue;
      for (const n of d.nodes) {
        if (n.k !== 'line') continue;
        const t = n.t || n.m || '';
        if (!t.toLowerCase().includes(q) && !(n.m ?? '').toLowerCase().includes(q)) continue;
        out.push({ conv: c.name, title: c.title || c.name, id: n.id, text: short(t) });
        if (out.length >= 30) return out;
      }
    }
    return out;
  });
  function openLine(h: { conv: string; id: string }) {
    if (h.conv !== item.conversation && !setConversation(h.conv)) return;
    lineQuery = '';
    queueMicrotask(() => showLine(h.id));
  }
  function setConversation(name: string): boolean {
    if (name === item.conversation) return true;
    if (item.edits.length && !confirm('Pick another conversation? Your edits are attached to lines of this one and are removed.')) return false;
    item.conversation = name;
    item.edits = [];
    selectRow(''); count = 250;
    if (item.autoKey !== false && dxConversation(dx, name)) item.title = `Changes to ${dxConversation(dx, name)!.title || name}`;
    return true;
  }

  function clickRow(r: Row) {
    if (!r.id) return;
    if (picking) {
      const a = gameGraph?.nodes[picking.anchor], t = gameGraph?.nodes[r.id];
      if (!a || !t || !nodes?.get(r.id)) { note = 'Pick a line of the game’s own script.'; return; }
      if (!picking.anywhere && a.Parent !== t.Parent) { note = 'That line is in another part of the conversation. Pick a line in the same part as the one you edit.'; return; }
      if (r.id === picking.anchor) { note = 'Pick another line than the one you edit.'; return; }
      note = picking.done(r.id, nodes.get(r.id)!.f) ?? '';
      if (!note) picking = null;
      return;
    }
    // in the script after the edits: a row an edit added opens that edit; a row of the game's, the game's script there
    if (view === 'after') {
      if (r.edit !== undefined && edits[r.edit]) { selectEdit(edits[r.edit].id); return; }
      if (nodes?.get(r.id)) showLine(r.id);
      return;
    }
    if (nodes?.get(r.id)) selectRow(r.id);
  }
  /** What an action clicked does: a line's new words and "Take it out" are one edit each, shown in the row itself. */
  function doIt(op: ConvEditOp, r: Row) {
    if (op === 'text') rewrite(r); else if (op === 'hide') takeOut(r); else if (op === 'move') pickMove(r); else act(op, r);
  }
  function act(op: ConvEditOp, r: Row) {
    const n = nodes?.get(r.id);
    if (!n) return;
    // An edit of the stage directions carries the fingerprint with them (dialogue format 11), even from an older index.
    const e = newEdit(op, r.id, STAGE_OPS.includes(op) ? dxFp(n) : n.f, kindOfNode(n));
    // new lines start with whoever says the line they are attached to (the player's answer: no one yet)
    if (e.body[0]?.t === 'line') e.body[0].speaker = n.k === 'line' && !n.r ? (app.index?.entities.CharacterData ?? []).find(c => c.id === n.s)?.name ?? '' : '';
    // Changing a line's stage directions starts from the game's; taking one out starts with the only one there is.
    if (op === 'stage') e.code = stageCalls(n.sd).map(c => c + ';').join('\n');
    if (op === 'unstage') { const calls = stageCalls(n.sd); e.from = calls.length === 1 ? calls[0] : ''; }
    // Changing the game's rule or changes starts from what the game has; a jump or a single way on is the one changed.
    if (op === 'code') { if (n.k === 'if') e.rule = n.x ?? ''; else e.code = n.x ?? ''; }
    if (op === 'retarget' || op === 'unlink') e.from = n.k === 'jump' ? n.j ?? '' : (n.o[0]?.length === 1 ? n.o[0][0] : '');
    item.edits.push(e);
    // lines to add: the first one takes the cursor; any other edit opens in the inspector
    const added = (item.edits as ConvEdit[]).at(-1)!;
    if ((op === 'after' || op === 'before' || op === 'scene') && added.body[0]) {
      sel.id = added.body[0].id; sel.opt = ''; sel.focus++;
      // the new line's row (in a table made just now) takes the cursor
      const first = added.body[0].id;
      tick().then(() => document.querySelector<HTMLTextAreaElement>(`[data-row="${first}"] .w`)?.focus());
    }
    else {
      selectEdit(added.id);
      // a new option: its button text takes the cursor
      if (optionOp(added)) tick().then(() => document.getElementById(`button-${added.id}`)?.focus({ preventScroll: true }));
    }
    queueMicrotask(() => document.getElementById(`edit-${added.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }
  function remove(e: ConvEdit) {
    if (!confirm('Remove this edit?')) return;
    const i = item.edits.indexOf(e);
    if (i >= 0) item.edits.splice(i, 1);
    if (selEdit === e.id) selectRow(e.anchor && nodes?.get(e.anchor) ? e.anchor : '');
  }
  function showLine(id: string) {
    view = 'game'; find = '';
    const i = rows.findIndex(r => r.id === id);
    if (i >= count) count = i + 50;
    selectRow(id);
    queueMicrotask(() => document.getElementById(`row-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }
  /** A line played in the preview, found in the list: the game's line, or the edit that added it. */
  function findPlayed(id: string) {
    const ei = graphOf(`edit:${item.key}`)?.edited?.[id]?.[0];
    if (nodes?.get(id)) { showLine(id); side = 'sel'; return; }
    const e = ei !== undefined ? edits[ei] : undefined;
    if (e) { view = 'game'; find = ''; selectEdit(e.id); side = 'sel'; queueMicrotask(() => document.getElementById(`edit-${e.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })); }
  }
  function showEdit(e: ConvEdit) {
    view = 'game'; find = '';
    const i = rows.findIndex(r => r.id === e.anchor);
    if (i >= count) count = i + 50;
    selectEdit(e.id);
    queueMicrotask(() => (document.getElementById(`edit-${e.id}`) ?? document.getElementById(`row-${e.anchor}`))?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }
  // --- editing a line of the game in its row: its words, taking it out ---
  /** The edit that gives a line of the game new words (always, with no rule), or that takes it out (always). */
  const wordsOf = (id: string) => editsAt.get(id)?.find(h => h.e.op === 'text' && !h.e.rule.trim())?.e;
  const goneOf = (id: string) => editsAt.get(id)?.find(h => h.e.op === 'hide' && !h.e.rule.trim())?.e;
  const movesOf = (id: string) => (editsAt.get(id) ?? []).filter(h => h.e.op === 'move').map(h => h.e);
  /** Edits shown in their line's row instead of a row of their own. */
  const inRow = (e: ConvEdit) => e.op === 'move' || ((e.op === 'text' || e.op === 'hide') && !e.rule.trim());
  /** What can be done with a row now: its words aren't changed, nor it taken out, twice. */
  const actsLeft = (r: Row) => actsOf(r).filter(([op]) => !(op === 'text' && wordsOf(r.id)) && !(op === 'hide' && goneOf(r.id)));
  /** The actions offered right under a selected row: the common ones; the rest are under "More". */
  const QUICK: ConvEditOp[] = ['text', 'after', 'before', 'menuoption', 'option', 'move', 'hide'];
  const QUICK_LABEL: Partial<Record<ConvEditOp, string>> = { text: 'Change the words', after: 'Add lines after', before: 'Add lines before', menuoption: 'Add an option to the menu below', option: 'Add an option beside this one', hide: 'Take it out', move: 'Move it…' };
  const quickOf = (r: Row) => actsLeft(r).filter(([op]) => QUICK.includes(op) && (r.kind === 'line' || r.kind === 'option' || op !== 'text'));
  /** New words for a line: they start as the game's, to change in the row. */
  function rewrite(r: Row) {
    if (!wordsOf(r.id)) {
      act('text', r);
      Object.assign((item.edits as ConvEdit[]).at(-1)!, startWords(nodes?.get(r.id)));
    }
    selectRow(r.id);
    focusWords(r.id);
  }
  function takeOut(r: Row) { if (!goneOf(r.id)) act('hide', r); selectRow(r.id); }
  // --- moving a line of the game: dragged to its place, or the line it goes after picked with a click ---
  const only = $derived(typeof item.only === 'string' ? item.only.trim() : '');
  function moveTo(id: string, p: MovePlace) {
    if (!ownGraph) return;
    item.edits = moveLine(ownGraph, edits, id, p);
    selectRow(id);
    if (view === 'game') focusRow(id);
  }
  function putBack(id: string) { item.edits = edits.filter(e => !(e.op === 'move' && e.anchor === id)); }
  /** The reasons a line can't go to a place, as a writer reads them (the runtime's name the nodes). */
  const whyNot = (t: string) => t.replace(/ \((?:0x[0-9A-Fa-f]+|[^()\s]*\/\d)\)/g, '').replace('is not in the same part of the conversation', 'is in another part of the conversation');
  function pickMove(r: Row) {
    const option = r.kind === 'option';
    picking = { anchor: r.id, anywhere: true, hint: option ? 'Click the answer it should come after.' : 'Click the line it should play after.', done: id => {
      const p: MovePlace = { to: id, place: 'after', pin: 0, depth: 0, where: '' };
      const why = tryMove(gameGraph!, r.id, p, only);
      if (why) return why === 'home' ? 'It already plays right after that line. Pick another, or Cancel.' : `${whyNot(why)[0].toUpperCase()}${whyNot(why).slice(1)}. Pick another line.`;
      moveTo(r.id, p);
    } };
    view = 'game'; note = '';
  }
  /** A press on a row of the script: it may be the start of a drag. */
  function pressRow(ev: PointerEvent) {
    const at = (ev.target as HTMLElement).closest<HTMLElement>('[data-row]');
    if (!table || !at?.dataset.gi || view !== 'game' || picking || find.trim() || !gameGraph) return;
    startDrag<MovePlace>(ev, table, row => {
      const i = Number(row.dataset.gi), r = rows[i], g = gameGraph!;
      if (!r || !canMove(r)) return null;
      const option = r.kind === 'option', key = flowKey(g), known = new Map<string, string>();
      return {
        label: r.kind === 'line' || option ? quote(short(r.menu || r.text)) : r.kind === 'do' ? 'Changes' : 'Part',
        // an answer takes what follows it along; a line goes alone
        moving: new Set(option ? Array.from({ length: endOf(rows, i) - i }, (_, k) => `gi:${i + k}`) : [`gi:${i}`]), depth: r.depth, slots: !option,
        gaps: () => gapsOf(option),
        test: p => {
          const k = `${p.to} ${p.place} ${p.pin}`;
          if (!known.has(k)) known.set(k, whyNot(tryMove(g, r.id, p, only, key)));
          return known.get(k)!;
        },
        drop: p => moveTo(r.id, p),
      };
    });
  }
  /** The places between the rows shown (the edits of a line are between it and the next: a line dropped there plays after
   *  what they add, so its place shows under them). */
  function gapsOf(option: boolean): Gap<MovePlace>[] {
    const box = table!.getBoundingClientRect(), out: Gap<MovePlace>[] = [];
    const els = new Map([...table!.querySelectorAll<HTMLElement>('[data-gi]')].map(el => [el.dataset.gi!, el.getBoundingClientRect()]));
    let places: MovePlace[] = [], prev: DOMRect | undefined;
    const close = (next?: DOMRect) => {
      if (places.length && (prev || next)) {
        const top = (prev?.bottom ?? next!.top) + scrollY, bottom = (next?.top ?? prev!.bottom) + scrollY;
        out.push({ top, bottom, at: bottom, left: box.left, right: box.right, places });
      }
      places = [];
    };
    const items = movePlaces(rows, gameGraph!, option);
    for (const [k, it] of items.entries()) {
      if (!('row' in it)) { places.push(it); continue; }
      const el = els.get(it.row);
      if (!el) { if (it.row.startsWith('else:')) continue; close(); prev = undefined; continue; }   // (rows further down aren't shown yet)
      close(el);
      prev = el;
      // an "Otherwise" with nothing in it takes a line dropped on it, however far in or out the pointer is
      if (it.row.startsWith('else:')) out.push({ top: el.top + scrollY, bottom: el.bottom + scrollY, at: el.bottom + scrollY, left: box.left, right: box.right, places: [items[k + 1] as MovePlace] });
    }
    close();
    return out;
  }
  /** On a narrow screen, the full list of what can be done with the selected row, under its common edits. */
  let more = $state(false);
  $effect(() => { void selRow; untrack(() => (more = false)); });
  function focusWords(id: string) {
    queueMicrotask(() => { const t = document.querySelector<HTMLTextAreaElement>(`#words-${CSS.escape(id)}`); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } });
  }
  /** Escape in a row's words is done with them, as in the lines an edit adds. */
  function wordKeys(ev: KeyboardEvent) {
    if (ev.key !== 'Escape' || ev.isComposing) return;
    ev.preventDefault();
    if (selRow) document.getElementById(`row-${selRow}`)?.focus();
  }
  function undo(e: ConvEdit) {
    const i = item.edits.indexOf(e);
    if (i >= 0) item.edits.splice(i, 1);
  }
  /** An edit as it reads once made. */
  const DONE: Partial<Record<ConvEditOp, string>> = { after: 'Your lines after it', before: 'Your lines before it', option: 'Your new option', menuoption: 'Your new option in the menu below',
    only: 'Shown only if', text: 'Your words', changes: 'Your changes after it', hide: 'Taken out', move: 'Moved', goto: 'Goes on elsewhere', scene: 'Your scene after it' };
  /** An edit in the lists: what was done to the line (a move is made by dragging, not in a form). */
  const madeLabel = (e: ConvEdit) => (e.op === 'move' ? 'Moved' : editLabel(e.op, e.anchorKind));
  const doneLabel = (e: ConvEdit) => DONE[e.op] ?? editLabel(e.op, e.anchorKind);
  /** A "→ Part 4" (or "line 12") row clicked: that place in the script. */
  function goTo(r: Row) {
    if (!r.target) return;
    const el = document.getElementById(r.part ? `part-${r.target}` : `row-${r.target}`) ?? document.getElementById(`row-${r.target}`);
    if (!el) { const i = rows.findIndex(x => x.id === r.target || (x.kind === 'part' && x.target === r.target)); if (i >= count) { count = i + 50; queueMicrotask(() => goTo(r)); } return; }
    scrollTo({ top: el.getBoundingClientRect().top + scrollY - innerHeight / 4, behavior: 'smooth' });
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1600);
  }

  /** Is the game's line still as it was when the edit was written? */
  const status = (e: ConvEdit) => {
    const n = nodes?.get(e.anchor);
    return !nodes ? 'unknown' : !n ? 'gone' : !dxFits(n, e.expect) ? 'changed' : e.target && !dxFits(nodes.get(e.target), e.targetExpect) ? 'target'
      : e.also.some(a => !dxFits(nodes.get(a.id), a.expect)) ? 'also'
      : e.op === 'unstage' && e.from && !stageCalls(n.sd).some(c => c.replace(/\s+/g, '') === e.from.replace(/\s+/g, '')) ? 'nostage'
      : e.from && (e.op === 'retarget' || e.op === 'unlink') && (n.k === 'jump' ? n.j !== e.from : !waysOf(e).includes(e.from)) ? 'from' : 'ok';
  };
  function stillFits(e: ConvEdit) {
    const n = nodes?.get(e.anchor);
    if (n) e.expect = STAGE_OPS.includes(e.op) ? dxFp(n) : n.f;
    if (e.target && nodes?.get(e.target)) e.targetExpect = nodes.get(e.target)!.f;
    for (const a of e.also) if (nodes?.get(a.id)) a.expect = nodes.get(a.id)!.f;
  }
  const rule = (src: string) => describeCondition(src, friendly);
  const changes = (src: string) => {
    const r = describeChanges(src, c => c.act ? `${ACTIONS.find(a => a.id === c.act)?.label ?? CUES.find(a => a.id === c.act)?.label ?? c.act}${c.v ? ` “${c.v}”` : ''}` : `${friendly(c.v)} ${c.op === 'set' ? '→' : c.op === 'add' ? '+' : '−'} ${c.val.replace(/^"|"$/g, '')}`, friendly);
    if (!r) return src.trim().replace(/\s*\n\s*/g, ' ');
    return r.join('; ');
  };
  const short = (t?: string) => { const s = (t ?? '').replace(/\s+/g, ' ').trim(); return s.length > 80 ? s.slice(0, 78) + '…' : s; };
  /** The game writes spoken lines with their quotation marks; descriptions have none. */
  const quoted = (t?: string) => /^\s*["“”«'‘]/.test(t ?? '');
  const quote = (t: string) => (quoted(t) ? t : `“${t}”`);
  const anchorText = (e: ConvEdit) => { const n = nodes?.get(e.anchor); return !n ? 'a line that is no longer in the game' : n.k === 'line' ? quote(short(n.m || n.t)) : nodeLabel(e.anchor); };
  const steps = (n: number) => `${n} step${n === 1 ? '' : 's'}`;
  /** An edit in a few words, for its row. */
  function summary(e: ConvEdit): string {
    switch (e.op) {
      case 'after': case 'before': case 'scene': return `${steps(e.body.length)}${e.then === 'end' ? ', then the conversation ends' : e.then === 'goto' ? ', then it continues elsewhere' : ''}`;
      case 'option': case 'menuoption': return e.option.menu.trim() ? quote(e.option.menu.trim()) : 'No button text yet';
      case 'text': return e.text.trim() ? short(e.text) : 'No text yet';
      case 'only': return ruleText(e.rule) || 'No rule yet';
      case 'hide': return e.rule.trim() ? `while ${ruleText(e.rule)}` : 'Always';
      case 'changes': case 'alsodo': return changeText(e.code) || 'Nothing changes yet';
      case 'code': return e.anchorKind === 'condition' ? ruleText(e.rule) || 'No rule' : changeText(e.code) || 'No changes';
      case 'alsoif': case 'either': return ruleText(e.rule) || 'No rule yet';
      case 'move': return e.target ? `${e.place} ${nodeLabel(e.target).replace(/^[AL]/, c => c.toLowerCase())}` : 'No place picked yet';
      case 'goto': return e.target ? `at line ${lineNo(e.target) ?? '?'}` : 'No line picked yet';
      case 'retarget': case 'link': return e.target ? `to ${nodeLabel(e.target)}` : 'Nothing picked yet';
      case 'unlink': return e.from ? nodeLabel(e.from) : 'No way on picked yet';
      case 'stage': case 'alsostage': return changeText(e.code) || 'None';
      case 'unstage': return e.from || 'Nothing picked yet';
      default: return '';
    }
  }
  /** How many "Continue at" steps lead to each section of an edit. */
  function usesOf(e: ConvEdit) {
    const m = new Map<string, number>();
    eachBlock([e.body, e.option.body, ...e.sections.map(s => s.body)], b => { if (b.t === 'goto') m.set(b.to, (m.get(b.to) ?? 0) + 1); });
    return m;
  }
  function addSection(e: ConvEdit) {
    let n = e.sections.length + 1;
    while (e.sections.some(s => s.name === `Section ${n}`)) n++;
    e.sections.push(newSection(`Section ${n}`, [newLine()]));
  }
  function removeSection(e: ConvEdit, i: number) {
    const s = e.sections[i];
    const n = usesOf(e).get(s.id) ?? 0;
    if (!confirm(n ? `${n} step${n === 1 ? ' continues' : 's continue'} at “${s.name}”. Delete the section anyway? ${n === 1 ? 'That step' : 'Those steps'} will need another section.` : `Delete the section “${s.name}”?`)) return;
    e.sections.splice(i, 1);
  }

  // the arrow keys move through every row of the table (the game's, the edits', the steps they add)
  let table = $state<HTMLDivElement>();
  /** The tests whose "Otherwise" shows only while a line is dragged, by the row it stands before. */
  const slots = $derived(drag.slots && drag.table === table && gameGraph ? hiddenElse(rows, gameGraph) : null);
  function key(ev: KeyboardEvent) {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const at = ev.target as HTMLElement;
    // (a line being written is a row too, but not a button: Enter goes back into its words)
    if (!at?.matches?.('[data-row]')) return;
    if (ev.key === 'Enter' && !at.matches('button')) { const w = at.querySelector<HTMLTextAreaElement>('.w'); if (w) { ev.preventDefault(); w.focus(); } return; }
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
    ev.preventDefault();
    const all = [...(table?.querySelectorAll<HTMLElement>('[data-row]:not(:disabled)') ?? [])];
    const next = all[all.indexOf(at) + (ev.key === 'ArrowDown' ? 1 : -1)];
    if (!next) return;
    next.focus();
    // While a line is being picked, and in the script after the edits, a click does something (picks it, opens the
    // edit): the keys only move there, and Enter clicks.
    if (picking || view === 'after') return;
    const id = next.dataset.row!;
    if (id.startsWith('edit:')) selectEdit(id.slice(5));
    else if (nodes?.get(id)) selectRow(id);
    else { [sel.id, sel.opt = ''] = id.split(':'); }
    side = 'sel';
    // (a line an edit adds becomes the row it is written in: a new element, which takes the focus)
    tick().then(() => { if (document.activeElement !== next || !next.isConnected) table?.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`)?.focus(); });
  }
  const depthOf = (r: Row) => Math.min(r.depth, 6);
  /** In the script after the edits: the first row each edit added (a narrow screen opens the edit under it). */
  const firstOf = $derived.by(() => {
    const m = new Map<number, number>();
    if (view === 'after') rows.forEach((r, i) => { if (r.edit !== undefined && !m.has(r.edit)) m.set(r.edit, i); });
    return m;
  });
  const others = $derived(ty.parts.flatMap(p => p.fields).filter(f => f.kind !== 'convedits'));
</script>

<!-- the inspector of whatever is selected -->
{#snippet inspector()}
  {#if step}
    <Inspector f={step.f} {sel} sections={step.e.sections} {speakers} game={gameLines(step.e)} inline={!wide} />
  {:else if edit}
    {@render editForm(edit, editNo)}
  {:else if row}
    {@render rowPanel(row)}
  {/if}
{/snippet}

{#snippet stepInline()}{#if step}<Inspector f={step.f} {sel} sections={step.e.sections} {speakers} game={gameLines(step.e)} inline />{/if}{/snippet}

<!-- a row of the game's: what it is, what can be done with it, the edits already attached -->
{#snippet rowPanel(r: Row)}
  {@const here = editsAt.get(r.id) ?? []}
  <div class="insp" class:inline={!wide}>
    <div class="ih"><b>{r.kind === 'line' ? 'Line' : r.kind === 'option' ? 'Answer' : r.kind === 'if' ? 'Only if' : r.kind === 'do' ? 'Changes' : r.kind === 'hub' ? 'Hub' : r.kind === 'goto' ? 'Jump' : r.kind === 'scene' ? 'Part' : r.kind === 'end' ? 'End' : 'Step'}</b>
      <span class="num">{r.no ? `line ${r.no}` : lineNo(r.id) ? `before line ${lineNo(r.id)}` : ''}</span><span class="game">the game’s</span></div>
    {#if r.kind === 'line' || r.kind === 'option'}
      <p class="said"><b>{r.kind === 'option' ? 'You' : names.get(r.speaker ?? '') ?? 'Someone'}:</b> {#if r.menu}<span class="btn-text">[{r.menu}]</span> {/if}{r.text}</p>
      {#if r.stage}<p class="hint">Stage directions: {stageCalls(r.stage).join(' · ')}. They run when the line shows (who joins and leaves, music, sounds, achievements).</p>{/if}
    {:else}
      <p class="said">{r.kind === 'if' ? `Only if ${rule(r.code ?? '')}` : r.kind === 'do' ? changes(r.code ?? '') : nodeLabel(r.id)}</p>
    {/if}
    <div class="acts" role="group" aria-label="What to do with it">
      <span class="cap">What to do with it</span>
      {#each actsLeft(r) as [op, label] (op)}<button class="act" onclick={() => doIt(op, r)}>{label}</button>{/each}
    </div>
    {#if r.kind === 'line' && !menuAfter(r)}<p class="hint">To give the player a new option in one of the game’s menus, click one of its options, or the line just before it. To start a new choice here, use <b>Add lines after</b>, then <b>+ Choice</b>.</p>{/if}
    {#if here.length}
      <div class="here"><span class="cap">Your edits here</span>
        {#each here as { e, n } (e.id)}<button class="act" onclick={() => selectEdit(e.id)}>E{n} · {madeLabel(e)}</button>{/each}</div>
    {/if}
  </div>
{/snippet}

<!-- an edit: its fields; the steps it adds are in the table -->
{#snippet editForm(e: ConvEdit, n: number)}
  {@const st = status(e)}
  <div class="insp" class:inline={!wide}>
    <div class="ih"><b>{madeLabel(e)}</b><span class="num">E{n}</span>
      <span class="tools">{#if nodes?.get(e.anchor)}<button class="tb" onclick={() => showLine(e.anchor)}>The line</button>{/if}<button class="tb del" onclick={() => remove(e)}>Delete</button></span></div>
    <p class="at">At {anchorText(e)}</p>
    {#if st === 'changed' || st === 'target' || st === 'also'}
      <div class="callout bad small">The game changed {st === 'target' ? 'the line it continues to' : st === 'also' ? 'a line whose menu the option joins' : 'this line'} since you wrote the edit, so the game would skip it. Read it again in the script. <button class="small" onclick={() => stillFits(e)}>It still fits</button></div>
    {:else if st === 'from'}
      <div class="callout bad small">The game no longer leads from here to {nodeLabel(e.from)}, so the game would skip this edit. Pick the way on again below.</div>
    {:else if st === 'nostage'}
      <div class="callout bad small">The line no longer has the stage direction {e.from}, so the game would skip this edit. Pick it again below.</div>
    {:else if st === 'gone'}
      <div class="callout bad small">This line is no longer in the game. Delete the edit, or attach a new one to another line.</div>
    {/if}

    {#if (e.op === 'after' || e.op === 'changes' || e.op === 'menuoption' || e.op === 'retarget' || e.op === 'link' || e.op === 'unlink') && e.anchorKind === 'condition'}
      <label class="f"><span>Where</span><select bind:value={e.pin} onchange={() => { if (e.op !== 'link') e.from = waysOf(e).length === 1 ? waysOf(e)[0] : ''; }}><option value={0}>where the condition holds</option><option value={1}>where it doesn’t hold</option></select></label>
    {/if}
    {#if e.op === 'code' || e.op === 'alsoif' || e.op === 'either'}
      {#if e.anchorKind === 'condition'}
        <div class="f"><span>{e.op === 'code' ? 'The rule' : e.op === 'alsoif' ? 'Also only if' : 'Or if'}</span><RuleEditor bind:value={e.rule} empty="Pick a rule" />
          <small>{e.op === 'code' ? 'It replaces the game’s rule.' : e.op === 'alsoif' ? `The game’s rule (“${short(rule(nodes?.get(e.anchor)?.x ?? ''))}”) must hold, and this one too.` : `It holds when the game’s rule (“${short(rule(nodes?.get(e.anchor)?.x ?? ''))}”) does, or when this one does.`}</small></div>
      {:else}
        <div class="f"><span>Changes</span><ChangeEditor bind:value={e.code} empty="Pick a change" /><small>They replace the game’s changes here.</small></div>
      {/if}
    {:else if e.op === 'alsodo'}
      <div class="f"><span>Also do</span><ChangeEditor bind:value={e.code} empty="Pick a change" /><small>Run right after the game’s changes here ({short(changes(nodes?.get(e.anchor)?.x ?? ''))}).</small></div>
    {:else if e.op === 'remove'}
      {#if e.anchorKind === 'condition'}
        <label class="f"><span>From now on</span><select bind:value={e.pin}><option value={0}>always go on as if the rule held</option><option value={1}>always go on as if it didn’t</option></select>
          <small>The game’s rule (“{short(rule(nodes?.get(e.anchor)?.x ?? ''))}”) is no longer checked.</small></label>
      {:else}<p class="hint">The game’s changes here ({short(changes(nodes?.get(e.anchor)?.x ?? ''))}) no longer happen; the conversation goes on as before.</p>{/if}
    {:else if e.op === 'stage' || e.op === 'alsostage'}
      {@const now = stageCalls(nodes?.get(e.anchor)?.sd)}
      <div class="f"><span>{e.op === 'stage' ? 'Stage directions' : 'Also, when it shows'}</span><ChangeEditor bind:value={e.code} empty={e.op === 'stage' ? 'None' : 'Pick a stage direction'} />
        <small>{e.op === 'stage' ? 'They replace the line’s stage directions' : 'Run when the line shows, after the line’s own stage directions'}{now.length ? ` (the game has: ${now.join(' · ')})` : ' (the game has none)'}. Only calls belong here: who joins or leaves (AddConversant, RemoveConversant), music, sounds, achievements. {e.op === 'stage' ? 'Leave it empty to take them all out.' : ''}</small></div>
    {:else if e.op === 'unstage'}
      {@const now = stageCalls(nodes?.get(e.anchor)?.sd)}
      <label class="f"><span>Take out</span><select bind:value={e.from}><option value="">Pick one</option>{#each now as c (c)}<option value={c}>{c}</option>{/each}</select>
        <small>The line’s other stage directions stay.</small></label>
    {:else if e.op === 'retarget' || e.op === 'link' || e.op === 'unlink'}
      {#if e.anchorKind === 'jump'}
        <div class="f"><span>Jumps now to</span><p class="target">{e.from ? nodeLabel(e.from) : 'nowhere'}</p></div>
      {:else if e.op !== 'link'}
        <label class="f"><span>Way on</span><select bind:value={e.from}><option value="">Pick one</option>{#each waysOf(e) as w (w)}<option value={w}>{nodeLabel(w)}</option>{/each}</select>
          <small>{e.op === 'unlink' ? 'This way on is taken out; the others stay.' : 'This way on goes to the line you pick instead.'}</small></label>
      {/if}
      {#if e.op !== 'unlink'}
        <div class="f"><span>{e.anchorKind === 'jump' ? 'Jump to' : e.op === 'link' ? 'Also leads to' : 'Leads to instead'}</span><p class="target">{e.target ? nodeLabel(e.target) : 'Nothing picked'}</p>
          <button class="small pickb" onclick={() => pick(e, e.anchorKind === 'jump' ? 'Click the place in the conversation the jump should go to.' : 'Click the line (or other step) it should lead to.', (id, f) => { e.target = id; e.targetExpect = f; }, e.anchorKind === 'jump')}>{e.anchorKind === 'jump' ? 'Pick the place' : 'Pick the line'}</button></div>
      {/if}
    {:else if e.op === 'option' || e.op === 'menuoption'}
      {#if e.op === 'menuoption'}
        <div class="f"><span>Also after</span>
          {#each e.also as a, ai (a.id)}<p class="target">Line {lineNo(a.id) ?? '?'}: “{short(nodes?.get(a.id)?.m || nodes?.get(a.id)?.t)}” <button class="tb x" aria-label="Remove" title="Remove" onclick={() => e.also.splice(ai, 1)}>×</button></p>{/each}
          <button class="small pickb" onclick={() => pick(e, 'Click another line whose menu gets the same option.', (id, f) => { if (id !== e.anchor && !e.also.some(a => a.id === id)) e.also.push({ id, expect: f }); })}>Add another line</button>
          <small>The option is added to the menu after each of these lines as well (one option, written once).</small></div>
      {:else if gameGraph && menusOf(gameGraph, e.anchor).length > 1}
        {@const ms = menusOf(gameGraph, e.anchor)}
        <p class="hint">This answer is in {ms.length} of the game’s menus, one for each way the conversation can get here (after {ms.map(m => `line ${lineNo(m.id) ?? '?'}`).join(' and ')}). The new option is added to all of them.</p>
      {/if}
      <label class="f"><span>Button text</span><input id="button-{e.id}" bind:value={e.option.menu} placeholder="What the option says on its button" /></label>
      <div class="f"><span>When picked, change memory</span><ChangeEditor bind:value={e.option.effects} empty="Nothing changes" /></div>
      <details class="more-options" open={untrack(() => !!(e.option.text || e.option.cond || e.option.once))}>
        <summary>More options</summary>
        <label class="f"><span>You then say</span><input bind:value={e.option.text} placeholder="Optional; the button text when empty" /></label>
        <div class="f"><span>Only if</span><RuleEditor bind:value={e.option.cond} empty="Always offered" /></div>
        <label class="chk"><input type="checkbox" bind:checked={() => !!e.option.once, v => (e.option.once = v)} /> Only once: hide it after it has been picked</label>
      </details>
    {:else if e.op === 'only'}
      <div class="f"><span>Show only if</span><RuleEditor bind:value={e.rule} empty="Pick a rule" />
        <small>{e.anchorKind === 'option' ? 'Otherwise the option isn’t offered.' : 'Otherwise the conversation skips the line and goes on.'}</small></div>
    {:else if e.op === 'hide'}
      <div class="f"><span>Hide only if</span><RuleEditor bind:value={e.rule} empty="Always hidden" />
        <small>{e.anchorKind === 'option' ? 'A hidden option isn’t offered.' : 'A hidden line is skipped; the conversation goes on after it.'}</small></div>
    {:else if e.op === 'text'}
      <label class="f"><span>{e.anchorKind === 'option' ? 'You then say' : 'New text'}</span><textarea rows="3" bind:value={() => e.text, v => writeWords(e, v, nodes?.get(e.anchor))} placeholder="Your text for the line"></textarea>
        <small>The game has {anchorText(e)} Write the whole line as it should read, with the quotation marks if it is spoken.</small></label>
      {#if e.anchorKind === 'option'}<label class="f"><span>Button text</span><input bind:value={e.menu} placeholder={nodes?.get(e.anchor)?.m || 'Optional: a new text for its button'} />{#if buttonRepeats(nodes?.get(e.anchor))}<small>The game’s button says the same as the line, so yours changes with your words until you write another here.</small>{/if}</label>{/if}
      <div class="f"><span>Only if</span><RuleEditor bind:value={e.rule} empty="Always" /><small>Otherwise the game’s own text is used.</small></div>
    {:else if e.op === 'changes'}
      <div class="f"><span>Changes</span><ChangeEditor bind:value={e.code} empty="Pick a change" /><small>Run right after this line.</small></div>
    {:else if e.op === 'move'}
      <div class="f"><span>It plays</span><select bind:value={e.place} aria-label="Before or after"><option value="after">after</option><option value="before">before</option></select>
        <p class="target">{e.target ? nodeLabel(e.target) : 'No place picked'}</p>
        {#if e.place !== 'before' && nodes?.get(e.target)?.k === 'if'}<select bind:value={e.pin} aria-label="Which way of the condition"><option value={0}>where the condition holds</option><option value={1}>where it doesn’t hold</option></select>{/if}
        <small>Drag the line in the script to put it somewhere else. {e.anchorKind === 'option' ? 'What follows the answer goes with it.' : 'What came before it goes on at what came after it.'}</small></div>
      <button class="small pickb" onclick={() => putBack(e.anchor)}>Back to where the game has it</button>
    {:else if e.op === 'goto'}
      <div class="f"><span>Continue at</span><p class="target">{e.target ? `Line ${lineNo(e.target) ?? '?'}: “${short(nodes?.get(e.target)?.t)}”` : 'No line picked'}</p>
        <button class="small pickb" onclick={() => pick(e, 'Click the line the conversation should continue at.', (id, f) => { e.target = id; e.targetExpect = f; })}>Pick the line</button></div>
      <div class="f"><span>Only if</span><RuleEditor bind:value={e.rule} empty="Always" /><small>Otherwise the conversation goes on as the game has it.</small></div>
    {/if}

    {#if WITH_BODY.includes(e.op)}
      <p class="hint">{optionOp(e) ? 'What follows when it is picked is' : 'Its lines are'} in the game’s script, under the line, marked +. Click one there to edit it.</p>
      <label class="f"><span>Then</span>
        <select bind:value={e.then}>{#if e.op !== 'menuoption'}<option value="same">{e.op === 'before' ? 'go on at this line of the game' : 'go on as the game does'}</option>{/if}<option value="end">end the conversation</option>{#if e.op !== 'before'}<option value="goto">continue at another line</option>{/if}</select></label>
      {#if e.then === 'goto'}
        <div class="f"><p class="target">{e.target ? `Line ${lineNo(e.target) ?? '?'}: “${short(nodes?.get(e.target)?.t)}”` : 'No line picked'}</p>
          <button class="small pickb" onclick={() => pick(e, 'Click the line the conversation should continue at.', (id, f) => { e.target = id; e.targetExpect = f; })}>Pick the line</button></div>
      {/if}
      <div class="f"><button class="small pickb" onclick={() => addSection(e)}>+ Add a shared section</button>
        <small>A part that several “Continue at” steps of this edit go on to, written once. It shows in the table under the edit’s lines.</small></div>
    {/if}
  </div>
{/snippet}

{#snippet tryIt()}
  {#if build.out?.graphs[`edit:${item.key}`]}<div class="pvbox"><PreviewPanel convKey={`edit:${item.key}`} onpick={findPlayed} /></div>
  {:else}<p class="none">{dx ? 'Pick a conversation to play it here, with your edits.' : 'Connect the dialogue index (Set up, step 3), then pick a conversation to play it here, with your edits.'}</p>{/if}
  <h4>Problems in these edits</h4>
  <Problems item={item.id} compact />
{/snippet}

<!-- under a selected row of the game's: its words to change right there, and the common edits -->
{#snippet quick(r: Row, words: ConvEdit | undefined, gone: ConvEdit | undefined)}
  <div class="quick" style="--d: {depthOf(r)}">
    {#if words}
      <label class="words"><span>Your words for this {r.kind === 'option' ? 'answer' : 'line'} (the game’s are crossed out above)</span>
        <textarea id="words-{r.id}" rows={Math.max(2, Math.ceil(words.text.length / 80))} bind:value={() => words.text, v => writeWords(words, v, nodes?.get(r.id))} onkeydown={wordKeys} placeholder="The line as it should read"></textarea></label>
      {#if r.kind === 'option' && nodes?.get(r.id)?.m?.trim()}
        <label class="words"><span>Its button{buttonRepeats(nodes?.get(r.id)) ? ' (the game’s says the same as the line, so it changes with your words)' : ''}</span>
          <input bind:value={words.menu} onkeydown={wordKeys} placeholder="The game’s: {nodes?.get(r.id)?.m?.trim()}" /></label>
      {/if}
    {/if}
    <div class="qacts" role="group" aria-label="What to do with it">
      {#if words}<button class="small" onclick={() => undo(words)}>Back to the game’s words</button>{/if}
      {#if gone}<button class="small" onclick={() => undo(gone)}>Put it back</button>{/if}
      {#if movesOf(r.id).length}<button class="small" onclick={() => { putBack(r.id); focusRow(r.id); }}>Back to where the game has it</button>{/if}
      {#each quickOf(r) as [op] (op)}
        <button class="small" onclick={() => doIt(op, r)}>{QUICK_LABEL[op]}</button>
      {/each}
      <button class="small ghost" aria-expanded={wide ? undefined : more} onclick={() => (wide ? (side = 'sel') : (more = !more))}>{!wide && more ? 'Less' : 'More…'}</button>
    </div>
  </div>
{/snippet}

<!-- the rows an edit puts under its line: the edit itself (unless it shows in the line's row), then the steps it adds and its shared sections -->
{#snippet editRows(e: ConvEdit, n: number, d: number)}
  {@const st = status(e)}
  {#if !inRow(e)}
  <button class="l erow" class:sel={selEdit === e.id} id="edit-{e.id}" data-row="edit:{e.id}" style="--d: {d}" onclick={() => selectEdit(e.id)} aria-pressed={selEdit === e.id}>
    <span class="no">E{n}</span><span class="kind">{doneLabel(e)}</span>
    <span class="tx">{summary(e)}{#if st !== 'ok' && st !== 'unknown'}<small class="flag">needs a look</small>{/if}</span>
  </button>
  {/if}
  <!-- (an edit shown in its line's row has no row of its own, but its form opens there too) -->
  {#if !wide && selEdit === e.id}<div class="inl" id={inRow(e) ? `edit-${e.id}` : undefined}>{@render editForm(e, n)}</div>{/if}
  {#if WITH_BODY.includes(e.op)}
    {#if optionOp(e)}
      <LineTable bind:blocks={e.option.body} depth={d + 1} prefix="E{n}." {sel} {speakers} sections={e.sections} game={gameLines(e)} inline={wide ? undefined : stepInline} mark="+" />
    {:else}
      <LineTable bind:blocks={e.body} depth={d + 1} prefix="E{n}." {sel} {speakers} sections={e.sections} game={gameLines(e)} inline={wide ? undefined : stepInline} mark="+" />
    {/if}
    {#each e.sections as s, si (s.id)}
      {@const u = usesOf(e).get(s.id) ?? 0}
      <div class="sechead" style="--d: {d + 1}">
        <span class="no">E{n}.S{si + 1}</span>
        <input bind:value={s.name} aria-label="Name of section {si + 1} of edit {n}" placeholder="Name of the section" />
        <small>{u === 0 ? 'nothing continues here' : `${u} step${u === 1 ? '' : 's'} continue${u === 1 ? 's' : ''} here`}</small>
        <button class="tb x" title="Delete this section" aria-label="Delete section {si + 1} of edit {n}" onclick={() => removeSection(e, si)}>×</button>
      </div>
      <LineTable bind:blocks={s.body} depth={d + 1} prefix="E{n}.S{si + 1}." {sel} {speakers} sections={e.sections} game={gameLines(e)} inline={wide ? undefined : stepInline} mark="+" />
    {/each}
  {/if}
{/snippet}

<article class="conv" class:wide>
  <header class="dochead">
    <p class="kind">Game conversation edit{conv ? ` · ${conv.title || conv.name}` : ''}<button class="qmark" type="button" aria-expanded={about} aria-label="About this form" title="About this form" onclick={() => (about = !about)}>?</button></p>
    {#if about}<p class="help">{ty.help}</p>{/if}
    <label class="vh" for="{uid}-title">{ty.title.label}</label>
    <input id="{uid}-title" class="title" value={item.title} oninput={e => setTitle((e.target as HTMLInputElement).value)} onchange={titleDone} placeholder={ty.title.placeholder} />
    <div class="tabs" role="tablist" aria-label="Parts of the edit">
      <button role="tab" aria-selected={tab === 'script'} class:on={tab === 'script'} onclick={() => (tab = 'script')}>Script and edits{edits.length ? ` · ${edits.length}` : ''}</button>
      <button role="tab" aria-selected={tab === 'more'} class:on={tab === 'more'} onclick={() => (tab = 'more')}>More options</button>
      {#if !wide}<a class="jump" href="#{uid}-try" onclick={e => { e.preventDefault(); document.getElementById(`${uid}-try`)?.scrollIntoView({ block: 'start' }); }}>Try it{errors ? ` · ${errors} problem${errors === 1 ? '' : 's'}` : ''}</a>{/if}
    </div>
  </header>

  <div class="work">
    <!-- a row clicked shows its inspector, even when it was already selected and "Try it" was open -->
    <div class="center" role="presentation" onclickcapture={e => { if ((e.target as HTMLElement)?.closest?.('[data-row]')) side = 'sel'; }}>
      {#if tab === 'script'}
        {#if !dx}
          <div class="pane"><div class="callout warn"><b>The dialogue index isn’t connected.</b> The editor needs it to show the game’s conversations. Start the game once with the runtime, then connect it on the <a href="#/setup">Set up</a> page (step 3).</div></div>
        {:else}
          <div class="settings">
            <div class="set">
              <span class="cap">Conversation</span>
              <Typeahead bind:value={() => item.conversation, v => { setConversation(v); }} options={convOptions} placeholder="Search the game’s conversations by title or name" />
              <small>{conv ? `${conv.kind === 'narration' ? 'A narration' : conv.kind === 'prologue' ? 'The prologue' : conv.kind === 'epilogue' ? 'The epilogue' : 'A conversation'} of the game, ${rows.filter(r => r.no).length} lines and options.` : 'Pick the conversation to edit, by its title as the map shows it.'}{#if noPrologues} The prologue isn’t listed: your dialogue index was written by an older Story Kit. Start the game once with Story Kit 0.3.0, then connect the index again on the <a href="#/setup">Set up</a> page.{/if}</small>
            </div>
            <div class="set">
              <label class="cap" for="{uid}-line">Or find a line</label>
              <input id="{uid}-line" type="search" bind:value={lineQuery} placeholder="Words from the line, e.g. a word in a sentence you remember" />
              <small>Remember a line but not its conversation? Type a few of its words: every conversation of {storyName} is searched.</small>
              {#if lineQuery.trim().length >= 3}
                <div class="hitbox">
                  {#if lineHits.length}
                    <ul class="hits" aria-label="Lines found">
                      {#each lineHits as h (h.id)}<li><button class="hit" onclick={() => openLine(h)}><b>{h.title}</b><span>{quote(h.text)}</span></button></li>{/each}
                    </ul>
                    {#if lineHits.length >= 30}<small>The first 30 lines found. Type more words to narrow it down.</small>{/if}
                  {:else}<p class="none">No line of {storyName} has these words. Check the spelling, or try fewer words.</p>{/if}
                </div>
              {/if}
            </div>
          </div>

          {#if conv && graph}
            <div class="bar">
              <div class="seg" role="group" aria-label="Script">
                <button class:on={view === 'game'} aria-pressed={view === 'game'} onclick={() => (view = 'game')}>The game’s script</button>
                <button class:on={view === 'after'} aria-pressed={view === 'after'} disabled={!afterGraph} onclick={() => (view = 'after')}>After your edits</button>
              </div>
              <label class="find"><span class="vh">Find a line</span><input type="search" bind:value={find} placeholder="Find a line…" /></label>
            </div>
            {#if picking}
              <div class="pickbar" role="status">{note || picking.hint} <button class="small" onclick={() => { picking = null; note = ''; }}>Cancel</button></div>
            {:else if view === 'after'}
              <p class="viewnote">The script as the game will run it with your edits. Click a row an edit added to open that edit.</p>
            {/if}

            <div class="tbl" class:picking={!!picking} bind:this={table} onkeydown={key} onpointerdown={pressRow} role="presentation" aria-label="Script of {conv.title}">
              {#each visible as { r, i } (i)}
                {@const here = view === 'game' && r.id ? editsAt.get(r.id) : undefined}
                {@const game = view === 'game' ? !!(r.id && nodes?.get(r.id)) : !!r.id && (r.edit !== undefined || !!nodes?.get(r.id))}
                {@const d = depthOf(r)}
                {@const words = view === 'game' && r.id ? wordsOf(r.id) : undefined}
                {@const now = words ? readsAs(words, nodes?.get(r.id)) : undefined}
                {@const gone = view === 'game' && r.id ? goneOf(r.id) : undefined}
                {#snippet movedTag()}{#if view === 'game' && here?.some(h => h.e.op === 'move')}<small class="tag moved">moved</small>{/if}{/snippet}
                {#snippet cells()}
                  <span class="no">{r.no ?? ''}</span>
                  {#if r.kind === 'line'}
                    <span class="sp">{names.get(r.speaker ?? '') ?? '—'}</span>
                    <span class="tx">{#if now}<span class="new">{now.text}</span>{#if now.oldText !== undefined}<s class="old">{now.oldText}</s>{/if}{:else}{r.text}{/if}{#if r.stage}<small class="tag">({r.stage})</small>{/if}{#if r.exit}<small class="tag">ends</small>{/if}{#if gone}<small class="tag out">taken out</small>{/if}{@render movedTag()}</span>
                  {:else if r.kind === 'option'}
                    <span class="sp opt">You</span>
                    <span class="tx">{#if now}<span class="new">{#if now.button}<span class="btn-text">[{now.button}]</span> {/if}{now.text}</span>{#if now.oldButton || now.oldText !== undefined}<s class="old">{now.oldButton ? `[${now.oldButton}] ` : ''}{now.oldText ?? ''}</s>{/if}{:else}{#if r.menu}<span class="btn-text">[{r.menu}]</span> {/if}{r.text}{/if}{#if r.exit}<small class="tag">ends</small>{/if}{#if gone}<small class="tag out">taken out</small>{/if}{@render movedTag()}</span>
                  {:else}
                    <span class="kind k-{r.kind}">{r.kind === 'menu' ? 'The player chooses' : r.kind === 'if' ? 'Only if' : r.kind === 'else' ? 'Otherwise' : r.kind === 'do' ? 'Change' : r.kind === 'end' ? 'End' : r.kind === 'hub' ? (r.id && nodes?.get(r.id)?.k === 'link' ? 'Link' : 'Hub') : r.kind === 'scene' ? 'Scene' : r.kind === 'goto' ? (r.id ? 'Jump' : '') : ''}</span>
                    <span class="tx soft">{#if r.kind === 'if'}{rule(r.code ?? '')}{:else if r.kind === 'do'}{changes(r.code ?? '')}{:else if r.kind === 'end'}The conversation ends.{:else if r.kind === 'hub'}{r.text ? `“${r.text}”` : ''}{(r.ways ?? 0) > 1 ? `${r.text ? ', ' : ''}${r.ways} ways on` : ''}{:else if r.kind === 'scene'}{r.text ?? ''}{:else if r.kind === 'goto'}<span class="go">→ {r.part ? `Part ${r.part}` : lineNo(r.target) ? `the same as line ${lineNo(r.target)}` : r.target && nodes?.get(r.target) ? nodeLabel(r.target) : 'further up'}</span>{:else if r.kind === 'more'}The script goes on.{/if}</span>
                  {/if}
                  {#if view === 'after' && r.edits}<span class="mk">{r.edits.map(i => `E${i + 1}`).join(' ')}</span>{:else if here}<span class="mk">{here.map(h => `E${h.n}`).join(' ')}</span>{/if}
                {/snippet}
                {#each slots?.get(i) ?? [] as t (t)}<div class="l still slot" data-gi="else:{t}" style="--d: {depthOf(rows[t])}"><span class="no"></span><span class="kind k-else">Otherwise</span><span class="tx soft">nothing yet</span></div>{/each}
                {#if r.kind === 'part'}
                  <div class="parthead" data-gi={i} id="part-{r.target}"><span class="no"></span><b>Part {r.part}</b></div>
                {:else if game}
                  <button class="l g k-{r.kind}" class:sel={(view === 'game' && (selRow === r.id || (!!edit && inRow(edit) && edit.anchor === r.id))) || (view === 'after' && r.edit !== undefined && edits[r.edit]?.id === selEdit)} class:edited={!!here || r.edit !== undefined} class:gone={!!gone} class:moving={drag.moving.has(`gi:${i}`)} class:can={view === 'game' && !find.trim() && canMove(r)} data-gi={i}
                    id={view === 'game' ? `row-${r.id}` : undefined} data-row={r.id} style="--d: {d}" onclick={() => clickRow(r)} aria-pressed={selRow === r.id}>{@render cells()}</button>
                {:else if r.kind === 'goto' && r.target}
                  <button class="l g k-goto jumpto" class:moving={drag.moving.has(`gi:${i}`)} data-gi={i} style="--d: {d}" onclick={() => goTo(r)} title="Show it">{@render cells()}</button>
                {:else}
                  <div class="l g k-{r.kind} still" class:moving={drag.moving.has(`gi:${i}`)} data-gi={i} style="--d: {d}">{@render cells()}</div>
                {/if}
                {#if wide && view === 'game' && r.id && selRow === r.id && !picking}{@render quick(r, words, gone)}{/if}
                {#if !wide && view === 'game' && r.id && selRow === r.id && !picking}<div class="inl">{@render quick(r, words, gone)}{#if more}{@render rowPanel(r)}{/if}</div>{/if}
                {#if !wide && view === 'after' && edit && r.edit === editNo - 1 && firstOf.get(r.edit) === i}<div class="inl">{@render editForm(edit, editNo)}</div>{/if}
                {#if here}{#each here as { e, n } (e.id)}{@render editRows(e, n, d)}{/each}{/if}
              {/each}
              {#each visible.length === rows.length ? slots?.get(rows.length) ?? [] : [] as t (t)}<div class="l still slot" data-gi="else:{t}" style="--d: {depthOf(rows[t])}"><span class="no"></span><span class="kind k-else">Otherwise</span><span class="tx soft">nothing yet</span></div>{/each}
            </div>
            {#if drag.on && drag.table === table}<DragLayer />{/if}
            {#if find.trim() && !matching.length}<p class="none nofind">No line here has these words. To search every conversation, use “Or find a line” above.</p>{/if}
            {#if matching.length > count}<div class="morebar"><button class="small" onclick={() => (count += 250)}>{find.trim() ? `Show more matching rows (${matching.length - count} left)` : `Show more of the script (${rows.length - count} rows left)`}</button></div>{/if}
          {/if}
        {/if}

        <section class="list" aria-label="Your edits">
          <h3 class="part">Your edits</h3>
          {#if edits.length === 0}<p class="none">None yet. Click a line of the script, then what to do with it.</p>{/if}
          {#each edits as e, i (e.id)}
            {@const st = status(e)}
            <button class="erow-l" class:sel={selEdit === e.id} onclick={() => showEdit(e)}>
              <span class="no">E{i + 1}</span><span class="lab">{madeLabel(e)}</span><span class="at">{e.op === 'move' ? `${anchorText(e)}, now ${summary(e)}` : `at ${anchorText(e)}`}</span>
              {#if st !== 'ok' && st !== 'unknown'}<small class="flag">needs a look</small>{/if}
            </button>
            {#if !wide && selEdit === e.id && !(view === 'game' && rowIndex.has(e.anchor)) && !(view === 'after' && firstOf.has(i))}<div class="inl">{@render editForm(e, i + 1)}</div>{/if}
          {/each}
        </section>
      {:else}
        <div class="pane">
          <div class="srows">{#each others as f (f.key)}<FormField field={f} bind:item top />{/each}</div>
          <KeyField el={item}
            hint="The game uses this name to find the {ty.label}. It follows the title until you change it here, and it must be unique. Everything in your mod that names it follows when it changes." />
        </div>
      {/if}

      {#if !wide}
        <section class="trynarrow" id="{uid}-try" aria-label="Try it">
          <h3 class="part">Try it</h3>
          {@render tryIt()}
        </section>
      {/if}
    </div>

    {#if wide}
      <aside class="right" aria-label={side === 'sel' ? 'Inspector' : 'Try it'}>
        <div class="seg" role="tablist" aria-label="Right column">
          <button role="tab" aria-selected={side === 'sel'} class:on={side === 'sel'} onclick={() => (side = 'sel')}>Selected</button>
          <button role="tab" aria-selected={side === 'try'} class:on={side === 'try'} onclick={() => (side = 'try')}>Try it{errors ? ` · ${errors}` : ''}</button>
        </div>
        {#if side === 'sel'}
          {#if picking}<p class="pickside">{note || picking.hint}</p>
          {:else if anySel}{@render inspector()}
          {:else}<p class="none">Click a line of the game’s script to see what you can do with it, or one of your edits (E1, E2…) to change it. <b>↑</b> and <b>↓</b> move through the rows.</p>{/if}
        {/if}
        <!-- kept while "Selected" shows, so a play goes on where it was after a played line is looked up -->
        <div class="trykeep" class:off={side !== 'try'}>{@render tryIt()}</div>
      </aside>
    {/if}
  </div>
</article>

<style>
  .trykeep { display: contents; }
  .trykeep.off { display: none; }
  .dochead { padding: 16px 24px 0; border-bottom: 1px solid var(--line); }
  .kind { margin: 0 0 2px; color: var(--muted); display: flex; align-items: center; }
  .help { color: var(--text-2); margin: 4px 0 8px; max-width: 46rem; padding: .5rem .75rem; border-left: 2px solid var(--accent); background: var(--surface-2); }
  .title { border-color: transparent; background: transparent; padding: 2px 6px; margin-left: -7px; width: calc(100% + 7px); font-size: 1.33rem; font-weight: 600; min-height: 0; }
  .title:hover:not(:focus) { border-color: var(--line); }
  .tabs { display: flex; align-items: flex-end; gap: 18px; margin-top: 8px; }
  .tabs button { all: unset; cursor: pointer; padding: 6px 0 8px; color: var(--muted); border-bottom: 2px solid transparent; }
  .tabs button:hover { color: var(--text); }
  .tabs button.on { color: var(--text); border-color: var(--accent); font-weight: 500; }
  .tabs button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .jump { margin-left: auto; padding: 6px 0 8px; font-size: .93rem; }

  .work { display: grid; grid-template-columns: minmax(0, 1fr); }
  .wide .work { grid-template-columns: minmax(0, 1fr) 360px; }
  .center { min-width: 0; padding-bottom: 48px; }
  .pane { max-width: 54rem; padding: 18px 24px; }
  .settings { display: flex; flex-wrap: wrap; gap: 10px 24px; padding: 12px 24px 10px 56px; border-bottom: 1px solid var(--line-2); }
  .set { display: grid; grid-template-columns: 9rem minmax(0, 1fr); align-items: center; gap: 2px 12px; flex: 1 1 100%; min-width: 0; max-width: 54rem; }
  .set .cap { color: var(--muted); }
  .set small, .hitbox { grid-column: 2; color: var(--muted); font-size: .9rem; }
  .hits { list-style: none; margin: 4px 0 0; padding: 0; max-height: 16rem; overflow: auto; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); }
  .hits li + li { border-top: 1px solid var(--line-2); }
  .hit { all: unset; box-sizing: border-box; cursor: pointer; display: flex; flex-direction: column; gap: 1px; width: 100%; padding: 6px 10px; }
  .hit:hover, .hit:focus-visible { background: var(--hover); }
  .hit b { font-weight: 500; color: var(--text); }
  .hit span { color: var(--text-2); }
  .bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 24px 6px 56px; }
  .seg { display: flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; flex: none; }
  .seg button { min-height: 0; height: 26px; border: none; border-radius: 0; background: var(--bg); color: var(--muted); font-weight: 400; padding: 0 12px; }
  .seg button + button { border-left: 1px solid var(--line); }
  .seg button.on { background: var(--surface); color: var(--text); font-weight: 500; }
  .right .seg button { flex: 1; }
  .find input { min-width: 14rem; }
  .pickbar { position: sticky; top: calc(var(--topbar) + var(--guide, 0px)); z-index: 3; display: flex; align-items: center; gap: 10px; margin: 0; padding: 8px 24px 8px 56px; background: var(--accent-soft); border-top: 1px solid var(--accent-line); border-bottom: 1px solid var(--accent-line); color: var(--text); font-weight: 500; }
  .viewnote { margin: 0; padding: 2px 24px 6px 56px; color: var(--muted); }

  /* the table: the game's rows, as a conversation's (LineTable), with the edits under their lines */
  .tbl { display: flex; flex-direction: column; padding: 4px 0 10px; }
  .l {
    all: unset; box-sizing: border-box; display: grid; grid-template-columns: 56px minmax(0, calc(150px + var(--d) * 18px)) minmax(0, 1fr) auto; align-items: baseline;
    padding: 5px 24px 5px 0; border-left: 2px solid transparent; line-height: 1.45;
  }
  button.l { cursor: pointer; }
  button.l:hover { background: var(--hover); }
  .l:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  .l.sel { background: var(--accent-soft); border-left-color: var(--accent); }
  .picking button.l.g { cursor: crosshair; }
  .picking button.l.g:hover { background: var(--hl-on); }
  .l.moving { opacity: .4; }
  .slot { opacity: .75; }
  /* a row that can be dragged: the number column is its handle, as in a conversation's table */
  .can .no { position: relative; cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; align-self: stretch; min-height: 1.45em; }
  .can .no::before { content: ''; position: absolute; left: 8px; top: .3em; width: 8px; height: 13px; opacity: 0;
    background: radial-gradient(circle, var(--muted) 1.2px, transparent 1.5px) 0 0 / 4px 4.4px; }
  .can:hover .no::before, .can.sel .no::before { opacity: 1; }
  @media (pointer: coarse) { .can .no::before { opacity: .7; left: 4px; } }
  .picking .can .no { cursor: crosshair; }
  .tag.moved { color: var(--accent-2); display: inline-block; }
  .l.edited:not(.sel) { border-left-color: var(--accent-line); }
  .no { text-align: right; padding-right: 14px; color: var(--faint); font-size: .88rem; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sp, .kind { padding-left: calc(var(--d) * 18px); padding-right: 12px; font-weight: 500; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sp.opt { padding-left: calc(var(--d) * 18px + 16px); color: var(--muted); }
  .kind { color: var(--muted); font-weight: 400; }
  .k-if .kind, .kind.k-if, .kind.k-else { color: var(--k-if); }
  .kind.k-end { color: var(--bad); }
  .tx { min-width: 0; overflow-wrap: anywhere; white-space: pre-line; color: var(--text); }
  .tx.soft { color: var(--muted); }
  .still .tx, .still .kind { color: var(--faint); }
  .btn-text { color: var(--text-2); margin-right: 0.35em; }
  .tag { margin-left: 8px; color: var(--muted); font-size: .85rem; }
  .mk { padding-left: 12px; color: var(--accent-2); font-size: .85rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
  /* an edit's row: its number E1 in the accent, under its line, one step in */
  .erow .no { color: var(--accent-2); }
  .erow .kind { padding-left: calc(var(--d) * 18px + 16px); color: var(--accent-2); font-weight: 500; white-space: normal; }
  .erow .tx { color: var(--text-2); }
  .flag { margin-left: 8px; color: var(--bad); font-size: .85rem; font-weight: 500; }
  .sechead { display: flex; align-items: center; gap: 10px; padding: 8px 24px 2px 0; }
  .sechead .no { width: 56px; flex: none; }
  .sechead input { max-width: 16rem; font-weight: 500; margin-left: calc(var(--d) * 18px); }
  .sechead small { color: var(--muted); }
  .inl { margin: 0 12px 8px 12px; border: 1px solid var(--line); border-top: 2px solid var(--accent); border-radius: 0 0 6px 6px; background: var(--surface); }
  .nofind { padding: 6px 24px 10px 56px; margin: 0; }
  .morebar { padding: 4px 24px 8px 56px; }
  /* a part of the script: a heading over a run that plays straight through */
  .parthead { display: grid; grid-template-columns: 56px 1fr; align-items: baseline; padding: 14px 24px 4px 0; margin-top: 6px; border-top: 1px solid var(--line); transition: background .4s; }
  .parthead b { font-weight: 600; color: var(--text-2); }
  :global(.parthead.flash), :global(.l.flash) { background: var(--accent-soft); }
  .go { color: var(--accent-2); }
  button.jumpto:hover .go { text-decoration: underline; text-underline-offset: 2px; }
  .new { display: block; color: var(--text); }
  .old { display: block; color: var(--faint); font-size: .93rem; }
  .l.gone .tx, .l.gone .sp { text-decoration: line-through; text-decoration-color: var(--faint); color: var(--muted); }
  .tag.out { color: var(--bad); text-decoration: none; display: inline-block; }
  /* the common edits, right under the selected row */
  .quick { display: flex; flex-direction: column; gap: 6px; padding: 4px 24px 10px calc(56px + var(--d) * 18px); background: var(--accent-soft); border-left: 2px solid var(--accent); }
  .words { display: flex; flex-direction: column; gap: 3px; }
  .words span { color: var(--muted); font-size: .9rem; }
  .words textarea, .words input { width: 100%; box-sizing: border-box; font: inherit; line-height: 1.45; background: var(--bg); }
  .qacts { display: flex; flex-wrap: wrap; gap: 6px; }
  .qacts .ghost { background: transparent; border-color: transparent; color: var(--muted); }
  .inl .quick { background: transparent; border-left: none; padding: 12px 12px 0; }

  /* every edit, also those whose line is gone */
  .list { border-top: 1px solid var(--line); margin-top: 8px; padding: 6px 0 0; }
  .list .part { margin: 10px 24px 6px 56px; font-size: 1rem; }
  .list .none { margin: 0 24px 0 56px; }
  .erow-l { all: unset; box-sizing: border-box; cursor: pointer; display: grid; grid-template-columns: 56px auto minmax(0, 1fr) auto; gap: 0 10px; align-items: baseline; width: 100%; padding: 5px 24px 5px 0; border-left: 2px solid transparent; }
  .erow-l:hover { background: var(--hover); }
  .erow-l:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  .erow-l.sel { background: var(--accent-soft); border-left-color: var(--accent); }
  .erow-l .no { color: var(--accent-2); padding-right: 4px; }
  .erow-l .lab { font-weight: 500; }
  .erow-l .at { color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  /* the inspector (the right column, or under the row) */
  .right { position: sticky; top: calc(var(--topbar) + var(--guide, 0px)); align-self: start; height: calc(100vh - var(--topbar) - var(--guide, 0px) - var(--statusbar)); overflow: auto; overscroll-behavior: contain;
           border-left: 1px solid var(--line); padding: 12px 16px 24px; display: flex; flex-direction: column; gap: 10px; }
  .insp { display: flex; flex-direction: column; gap: 12px; }
  .insp.inline { padding: 12px; }
  .ih { display: flex; align-items: center; gap: 8px; }
  .ih b { font-weight: 600; }
  .num { color: var(--muted); font-variant-numeric: tabular-nums; }
  .game { color: var(--faint); font-size: .9rem; }
  .tools { margin-left: auto; display: flex; gap: 2px; }
  .tb { min-height: 0; height: 24px; padding: 0 7px; border: none; background: transparent; color: var(--muted); font-weight: 400; border-radius: 5px; }
  .tb:hover:not(:disabled) { background: var(--hover); color: var(--text); }
  .tb.del:hover:not(:disabled), .tb.x:hover:not(:disabled) { background: var(--bad-soft); color: var(--bad); }
  .said { margin: 0; padding: 8px 10px; border-left: 2px solid var(--line); background: var(--surface-2); color: var(--text); white-space: pre-line; overflow-wrap: anywhere; }
  .at { margin: -6px 0 0; color: var(--muted); overflow-wrap: anywhere; }
  .acts, .here { display: flex; flex-direction: column; align-items: stretch; gap: 1px; }
  .cap { color: var(--muted); font-size: .9rem; margin-bottom: 3px; }
  .act { all: unset; box-sizing: border-box; cursor: pointer; padding: 4px 8px; border-radius: 5px; color: var(--text); }
  .act:hover { background: var(--hover); }
  .act:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  .here .act { color: var(--accent-2); }
  .f { display: flex; flex-direction: column; gap: 4px; margin: 0; min-width: 0; }
  .f > span { color: var(--muted); font-size: .9rem; }
  .f > small, .hint { color: var(--muted); font-size: .9rem; margin: 0; }
  .target { margin: 0; color: var(--text-2); overflow-wrap: anywhere; }
  .pickb { align-self: flex-start; }
  .chk { display: flex; gap: 8px; align-items: flex-start; color: var(--text-2); cursor: pointer; }
  .chk input { margin-top: 2px; }
  .insp :global(details.more-options) { margin-top: 0; }
  .insp :global(details.more-options[open]) { display: flex; flex-direction: column; gap: 12px; padding-bottom: 4px; }
  .callout.small { padding: .45rem .6rem; font-size: .9rem; margin: 0; }
  .none { color: var(--muted); margin: 6px 0; }
  .pickside { margin: 6px 0; color: var(--text); font-weight: 500; }
  .pvbox { display: flex; flex-direction: column; flex: none; height: min(30rem, 62vh); }
  .right h4, .trynarrow h4 { margin: 10px 0 0; font-size: 1rem; font-weight: 600; }
  .trynarrow { padding: 24px 16px 0; border-top: 1px solid var(--line); margin-top: 24px; }

  @media (max-width: 700px) {
    .dochead { padding: 12px 14px 0; }
    .settings { padding: 10px 12px 8px; }
    .set { grid-template-columns: minmax(0, 1fr); }
    .set small, .hitbox { grid-column: 1; }
    .bar, .viewnote, .morebar { padding-left: 12px; padding-right: 12px; }
    .pickbar { padding-left: 12px; padding-right: 12px; flex-wrap: wrap; }
    .find input { min-width: 0; width: 100%; }
    .find { flex: 1 1 100%; }
    .pane { padding: 14px 12px; }
    .l { grid-template-columns: 40px minmax(0, 1fr) auto; padding-right: 12px; }
    .no { padding-right: 10px; }
    .can .no::before { left: 1px; }
    .sp, .kind { padding-left: calc(var(--d) * 12px); }
    .sp.opt, .erow .kind { padding-left: calc(var(--d) * 12px + 12px); }
    .tx { grid-column: 2; padding-left: calc(var(--d) * 12px); }
    .mk { grid-row: 1; grid-column: 3; }
    .sechead { padding-right: 12px; }
    .sechead .no { width: 40px; }
    .sechead input { margin-left: calc(var(--d) * 12px); min-width: 0; }
    .sechead small { display: none; }
    .inl { margin: 0 6px 8px; }
    .parthead { grid-template-columns: 40px 1fr; }
    .list .part, .list .none { margin-left: 12px; }
    .erow-l { grid-template-columns: 40px minmax(0, 1fr) auto; padding-right: 12px; }
    .erow-l .at { grid-column: 2; }
    .tabs { gap: 14px; overflow-x: auto; }
    .tabs button { white-space: nowrap; }
  }
</style>
