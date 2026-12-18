// "Change a game conversation" and the conversation path of "Add an option to a game menu or panel": one edit of one of
// the game's conversations, attached to the line or answer the writer picked, made exactly as the conversation edit
// form makes it (components/ConvEditView.svelte: picking the conversation names the item, a line's action makes the
// edit with the line's fingerprint), then filled in with the wizard's answers.
import { newLine, type Block, type Item, type Mod } from '../model.ts';
import { dxConversation, dxFp, dxNodes, type DxFile, type DxNode } from '../dialogue.ts';
import { stageCalls } from '../edits.ts';
import { kindOfNode, newEdit, STAGE_OPS, type ConvEdit, type ConvEditOp } from '../types/convedit.ts';
import { addItemOf, routeOf, scriptOf, type LineAnswer } from './common.ts';
import type { GameIndex } from '../gameindex.ts';

/** What the wizard can do with a line or an answer of the game, in plain words. */
export type GameConvAction = 'text' | 'after' | 'option' | 'menuoption' | 'only' | 'hide';
export const ACTION_WORDS: Record<GameConvAction, [string, string]> = {
  text: ['Replace its words', 'The player reads your words instead of the game’s.'],
  after: ['Add lines after it', 'Your lines play right after it; then the conversation goes on as before.'],
  option: ['Add another answer next to it', 'The player can pick your answer in the same menu.'],
  menuoption: ['Add an answer to the menu after it', 'The menu that follows gets one more answer.'],
  only: ['Show it only sometimes', 'It shows only while what you pick holds; otherwise the conversation goes on without it.'],
  hide: ['Hide it', 'It is left out (always, or while what you pick holds).'],
};

export interface GameConvAnswers {
  /** The conversation's name in the game (or "$prologue:<story>", "$epilogue:<story>"). */
  conversation: string;
  /** The line or answer picked. */
  anchor: string;
  action: GameConvAction;
  /** "Replace its words": the new words; for an answer, its new button text (empty: keep the game's). */
  text: string;
  menu: string;
  /** "Add lines after it". */
  lines: LineAnswer[];
  /** A new answer: its button, the reply it gets and who replies, what it changes, and the rule that offers it. */
  answer: { menu: string; reply: string; replySpeaker: string; effects: string; cond: string };
  /** "Show it only sometimes" / "Hide it": the rule ('' hides it always). */
  rule: string;
}
export const newGameConvAnswers = (): GameConvAnswers => ({
  conversation: '', anchor: '', action: 'text', text: '', menu: '', lines: [],
  answer: { menu: '', reply: '', replySpeaker: '', effects: '', cond: '' }, rule: '',
});

/** A node of the game's conversation, by id. */
export function gameNode(dx: DxFile | null, conversation: string, id: string): DxNode | undefined {
  const c = dxConversation(dx, conversation);
  return dx && c?.root ? dxNodes(dx, c.root).get(id) : undefined;
}

/** Whether only answers follow a line (through the hubs and rules in front of them): a menu, which can get one more. */
export function menuFollows(dx: DxFile | null, conversation: string, id: string): boolean {
  const c = dxConversation(dx, conversation);
  if (!dx || !c?.root) return false;
  const nodes = dxNodes(dx, c.root);
  const outs = (n: DxNode | undefined) => n?.o[0] ?? [];
  let next = outs(nodes.get(id));
  for (let i = 0; i < 4 && next.length === 1 && nodes.get(next[0])?.k === 'hub'; i++) next = outs(nodes.get(next[0]));
  const isAnswer = (x: string) => { const n = nodes.get(x); return !!n && (n.k === 'line' && !!n.r || n.k === 'if' && outs(n).some(y => nodes.get(y)?.r)); };
  return next.length > 0 && next.every(isAnswer);
}

/** What the wizard offers for a line or an answer of the game. */
export function actionsOf(dx: DxFile | null, conversation: string, id: string): GameConvAction[] {
  const n = gameNode(dx, conversation, id);
  if (!n || n.k !== 'line') return [];
  const answer = !!n.r;
  return ['text', 'after', ...(answer ? ['option' as const] : menuFollows(dx, conversation, id) ? ['menuoption' as const] : []), 'only', 'hide'];
}

/** The edit the form makes when a line's action is clicked (ConvEditView act()), before anything is filled in. */
export function formEdit(n: DxNode, op: ConvEditOp): ConvEdit {
  const e = newEdit(op, n.id, STAGE_OPS.includes(op) ? dxFp(n) : n.f, kindOfNode(n));
  if (e.body[0]?.t === 'line') e.body[0].speaker = '';
  if (op === 'stage') e.code = stageCalls(n.sd).map(c => c + ';').join('\n');
  if (op === 'unstage') { const calls = stageCalls(n.sd); e.from = calls.length === 1 ? calls[0] : ''; }
  if (op === 'code') { if (n.k === 'if') e.rule = n.x ?? ''; else e.code = n.x ?? ''; }
  if (op === 'retarget' || op === 'unlink') e.from = n.k === 'jump' ? n.j ?? '' : (n.o[0]?.length === 1 ? n.o[0][0] : '');
  return e;
}

/** The title the form gives an edit of a conversation when the conversation is picked. */
export const editTitle = (dx: DxFile | null, conversation: string) => `Changes to ${dxConversation(dx, conversation)?.title || conversation}`;

/** The edit, filled in with the wizard's answers. */
export function gameConvEdit(dx: DxFile | null, a: GameConvAnswers): ConvEdit {
  const n = gameNode(dx, a.conversation, a.anchor);
  if (!n) throw new Error('That line is no longer in the game’s conversation.');
  const e = formEdit(n, a.action);
  if (a.action === 'text') { e.text = a.text.trim(); if (n.r) e.menu = a.menu.trim(); }
  else if (a.action === 'after') e.body = scriptOf([], a.lines);
  else if (a.action === 'only' || a.action === 'hide') e.rule = a.rule.trim();
  else {
    const reply: Block[] = a.answer.reply.trim() ? [Object.assign(newLine(a.answer.replySpeaker), { text: a.answer.reply.trim() })] : [];
    Object.assign(e.option, { menu: a.answer.menu.trim(), cond: a.answer.cond.trim(), effects: a.answer.effects.trim(), body: reply });
  }
  return e;
}

/** The edit, added to the mod's edit of that conversation (the editor shows a conversation's edits together, E1, E2…),
 *  or a new conversation edit item with the one edit. */
export function makeGameConv(mod: Mod, dx: DxFile | null, a: GameConvAnswers): Item {
  const had = mod.items.find(i => i.type === 'convedit' && i.conversation === a.conversation && !i.only);
  if (had) { had.edits.push(gameConvEdit(dx, a)); return had; }
  return addItemOf(mod, 'convedit', editTitle(dx, a.conversation), { conversation: a.conversation, edits: [gameConvEdit(dx, a)], only: '' });
}
export const gameConvWizard = (dx: DxFile | null, a: GameConvAnswers) => (mod: Mod) => routeOf(mod, makeGameConv(mod, dx, a));

const KIND_NAME: Record<string, string> = { narration: 'Narration', epilogue: 'The story’s epilogue', prologue: 'The story’s prologue' };
/** The story's conversations to pick from, as the conversation edit form lists them. */
export function conversationsOf(dx: DxFile | null): { value: string; label: string; detail: string }[] {
  return (dx?.conversations ?? []).filter(c => c.root).map(c => ({ value: c.name, label: c.title || c.name,
    detail: c.kind === 'prologue' || c.kind === 'epilogue' ? KIND_NAME[c.kind] : `${KIND_NAME[c.kind] ?? 'Conversation'}${c.subtitle ? ' · ' + c.subtitle : ''}` }));
}

/** The characters who speak in one of the game's conversations (not the player), by their name in the game. */
export function speakersIn(dx: DxFile | null, ix: GameIndex | null, conversation: string): { value: string; label: string }[] {
  const c = dxConversation(dx, conversation);
  if (!dx || !c?.root) return [];
  const byId = new Map((ix?.entities.CharacterData ?? []).map(x => [x.id, x]));
  const out = new Map<string, string>();
  for (const n of dxNodes(dx, c.root).values()) {
    if (n.k !== 'line' || n.r || !n.s) continue;
    const ch = byId.get(n.s);
    if (ch && !ch.player && !out.has(ch.name)) out.set(ch.name, ch.title || ch.name);
  }
  return [...out].map(([value, label]) => ({ value, label }));
}
