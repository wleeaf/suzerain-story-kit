// A game conversation edit: changes to one of the game's own conversations, attached to its lines. Each edit becomes
// one op of data/_ConversationEdits.json, which the runtime applies to the game's flow graph as the game has it when it
// loads (runtime/ConversationEdits.cs, lib/edits.ts). An edit stores the line's id and fingerprint, never its text.
import { type Block, type ChoiceOption, type Section, newOption, uid } from '../model.ts';
import type { FlowGraph, FlowNode } from '../compile.ts';
import { dxConversation, dxGraph, dxNodes, type DxFile } from '../dialogue.ts';
import { applyEdits, stageAfter, stageCalls, type EditOp } from '../edits.ts';
import type { ContentType, Ctx } from './schema.ts';

export type ConvEditOp = 'after' | 'before' | 'option' | 'menuoption' | 'only' | 'text' | 'changes' | 'hide' | 'goto' | 'scene'
  // Story Kit 0.3.0: the game's own instructions, conditions, jumps, hubs and links.
  | 'code' | 'alsodo' | 'alsoif' | 'either' | 'remove' | 'retarget' | 'link' | 'unlink'
  // Story Kit 0.3.0: a line's stage directions (who joins and leaves, music, sounds, achievements when it shows).
  | 'stage' | 'alsostage' | 'unstage'
  // Story Kit 0.7.0: a line, an answer, changes or a part plays somewhere else (lib/moves.ts).
  | 'move';
export interface ConvEdit {
  id: string;
  op: ConvEditOp;
  /** The game node it is attached to, and that node's fingerprint when the edit was written. */
  anchor: string;
  expect: string;
  /** What the anchor is: a line, a player's option (a line in a menu), a condition of the game's ("only if"), a step
   *  (changes the game makes), a hub or link that passes the flow on, a jump, or a part (a fragment or dialogue inside
   *  the conversation). Edits written before Story Kit 0.3.0 call hubs and jumps steps too; "other" is anything else. */
  anchorKind: 'line' | 'option' | 'condition' | 'step' | 'hub' | 'jump' | 'box' | 'other';
  /** On a condition: lines or changes added where it holds (0) or where it doesn't (1). */
  pin: number;
  /** "Show only if", "Hide only if", "Replace only if", "Continue there only if" (empty: always). */
  rule: string;
  /** Lines to add (after, scene). */
  body: Block[];
  /** The option to add. */
  option: ChoiceOption;
  /** Replacement text (and button text for an option). */
  text: string;
  menu: string;
  /** Changes to add (and a line's new stage directions: "stage", "alsostage"). */
  code: string;
  /** After the added lines or option: go on as before, end the conversation, or continue at another line. */
  then: 'same' | 'end' | 'goto';
  target: string;
  targetExpect: string;
  /** Shared sections of the added lines or option ("Continue at"). */
  sections: Section[];
  /** "Add an option to the menu after this": more lines whose menus get the same option. */
  also: { id: string; expect: string }[];
  /** Change where it leads, remove a branch: the link changed (a jump's target when the edit was written); the stage
   *  direction taken out ("unstage"). */
  from: string;
  /** "Move": after or before the node `target` (on a condition, `pin`). */
  place: 'after' | 'before';
}

/** Compiled.uses: an option added beside an answer that is in more than one of the game's menus (lib/kitversion.ts). */
export const SEVERAL_MENUS = 'option-in-several-menus';
/** Compiled.uses: an edit that changes the game's own instructions, conditions or links in place (Story Kit 0.3.0). */
export const IN_PLACE_USE = 'flow-in-place';
/** Compiled.uses: a scene, or lines that go on at a picked line, that wait on a rule (Story Kit 0.6.3). Older kits refuse
 * such a scene, and go on at the picked line while the rule doesn't hold too. */
export const WAY_ON_USE = 'rule-with-way-on';
/** Compiled.uses: an edit of a story's prologue (Story Kit 0.3.0 lists them). */
export const PROLOGUE_USE = 'prologue-edit';
/** Compiled.uses: an edit of a line's stage directions (Story Kit 0.3.0, setCode on StageDirections). */
export const STAGE_USE = 'stage-directions';
/** Compiled.uses: a line of the game moved (Story Kit 0.7.0). */
export const MOVE_USE = 'moved-lines';
/** A stage direction is a call: AddConversant("Name"), PlayMusic("Track", "Track_Loop"), UnlockAchievement("Id")… */
export const isStageCall = (c: string) => /^[A-Za-z_][\w.]*\s*\([\s\S]*\)$/.test(c.trim());

export const EDIT_LABELS: Record<ConvEditOp, string> = {
  after: 'Add lines after', before: 'Add lines before', option: 'Add an option beside this one', menuoption: 'Add an option to the menu below', only: 'Show only if…', text: 'Change the words',
  changes: 'Add changes', hide: 'Take it out', goto: 'Continue to…', scene: 'Add a scene after this',
  code: 'Change it', alsodo: 'Also do…', alsoif: 'Also only if…', either: 'Or if…', remove: 'Remove it',
  retarget: 'Change where it leads', link: 'Add a way on', unlink: 'Remove a way on',
  move: 'Move it…',
  stage: 'Change the stage directions', alsostage: 'Add stage directions', unstage: 'Remove a stage direction',
};
/** The labels of the edits as they read on a node of each kind (an instruction's "Change it" is "Change the changes"). */
export function editLabel(op: ConvEditOp, kind: ConvEdit['anchorKind']): string {
  if (op === 'code') return kind === 'condition' ? 'Change the rule' : 'Change the changes';
  if (op === 'remove') return kind === 'condition' ? 'Remove the condition' : 'Remove the changes';
  if (op === 'retarget' && kind === 'jump') return 'Jump somewhere else';
  if (op === 'hide' && kind === 'box') return 'Skip this part';
  if (op === 'only' && kind === 'box') return 'Play only if…';
  return EDIT_LABELS[op];
}
/** The edits that change the game's own nodes in place (setCode, relink): Story Kit 0.3.0. */
export const IN_PLACE: ConvEditOp[] = ['code', 'alsodo', 'alsoif', 'either', 'remove', 'retarget', 'link', 'unlink'];
/** The edits of a line's stage directions. */
export const STAGE_OPS: ConvEditOp[] = ['stage', 'alsostage', 'unstage'];
/** The actions offered for a node of the game, by its kind (`links`: how many ways on it has, for a hub or a part;
 *  `stage`: whether a line has stage directions). */
export function actionsFor(kind: ConvEdit['anchorKind'], menuAfter = false, links = 1, stage = false): ConvEditOp[] {
  const sd: ConvEditOp[] = stage ? ['stage', 'alsostage', 'unstage'] : ['alsostage'];
  const ops: ConvEditOp[] = kind === 'option' ? ['after', 'option', 'only', 'text', 'changes', 'hide', 'move', 'goto', 'scene', ...sd]
    : kind === 'line' ? ['after', 'before', 'only', 'text', 'changes', 'hide', 'move', 'goto', 'scene', ...sd]
    : kind === 'condition' ? ['code', 'alsoif', 'either', 'remove', 'after', 'before', 'changes']
    : kind === 'step' ? ['code', 'alsodo', 'remove', 'after', 'before', 'only', 'hide', 'move', 'goto']
    : kind === 'hub' ? ['retarget', 'link', ...(links > 1 ? ['unlink' as const] : []), 'after', 'before', 'changes', 'only', 'hide']
    : kind === 'jump' ? ['retarget', 'before']
    : kind === 'box' ? ['only', 'hide', 'move', 'after', 'before', 'changes', 'retarget'] : [];
  if (menuAfter && ops.length) ops.splice(kind === 'option' ? 2 : 1, 0, 'menuoption');
  return ops;
}

export function newEdit(op: ConvEditOp, anchor: string, expect: string, anchorKind: ConvEdit['anchorKind']): ConvEdit {
  return {
    id: uid(), op, anchor, expect, anchorKind, pin: 0, rule: '', body: op === 'after' || op === 'before' || op === 'scene' ? [{ t: 'line', id: uid(), speaker: '', text: '' }] : [],
    option: newOption(), text: '', menu: '', code: '', then: op === 'menuoption' ? 'end' : 'same', target: '', targetExpect: '',
    sections: [], also: [], from: '', place: 'after',
  };
}

/** Fills the fields an edit saved by an older editor lacks. */
export function fillEdit(e: any) {
  const d = newEdit('after', '', '', 'line');
  for (const [k, v] of Object.entries(d)) if (e[k] === undefined || typeof e[k] !== typeof v || Array.isArray(v) !== Array.isArray(e[k])) e[k] = k === 'id' ? uid() : structuredClone(v);
  if (!e.option || typeof e.option !== 'object') e.option = newOption();
  for (const k of ['menu', 'text', 'cond', 'effects']) if (typeof e.option[k] !== 'string') e.option[k] = '';
  if (!Array.isArray(e.option.body)) e.option.body = [];
  if (typeof e.option.id !== 'string') e.option.id = uid();
  e.sections = e.sections.filter((x: any) => x && typeof x === 'object');
  for (const x of e.sections) { if (typeof x.id !== 'string') x.id = uid(); if (typeof x.name !== 'string') x.name = 'Section'; if (!Array.isArray(x.body)) x.body = []; }
  e.also = e.also.filter((x: any) => x && typeof x.id === 'string').map((x: any) => ({ id: x.id, expect: typeof x.expect === 'string' ? x.expect : '' }));
}

/** The kind of a game node for edits. */
export function kindOf(dx: DxFile | null, root: string, id: string): ConvEdit['anchorKind'] {
  const n = dx ? dxNodes(dx, root).get(id) : undefined;
  return n ? kindOfNode(n) : 'other';
}
export function kindOfNode(n: { k: string; r?: 1 }): ConvEdit['anchorKind'] {
  return n.k === 'line' ? (n.r ? 'option' : 'line') : n.k === 'if' ? 'condition' : n.k === 'do' ? 'step'
    : n.k === 'hub' || n.k === 'link' ? 'hub' : n.k === 'jump' ? 'jump' : n.k === 'box' ? 'box' : 'other';
}
/** Can lines and changes go after a node of this kind (a jump has no way on of its own)? */
const flowsOn = (k: ConvEdit['anchorKind']) => k !== 'other' && k !== 'jump';

/** Compiles an item's edits into ops (and checks them). Returns the ops, in order. */
export function compileEdits(item: any, ctx: Ctx, report = true): EditOp[] {
  const ops: EditOp[] = [];
  const conv = item.conversation as string;
  // "These edits apply only while": every edit of the item is guarded by the rule, so while it doesn't hold the
  // conversation plays as the game wrote it (a war mod's lines stay out of a peace game).
  const only = typeof item.only === 'string' ? item.only.trim() : '';
  const both = (a: string, b: string) => !a ? b : !b ? a : `(${a}) && (${b})`;
  (item.edits as ConvEdit[]).forEach((e, i) => {
    const where = `Edit ${i + 1} (${EDIT_LABELS[e.op]?.replace('…', '') ?? e.op})`;
    const err = (t: string) => report && ctx.err(`${where}: ${t}`);
    const P = `edit/${item.key}/${e.id}`;
    const nodes: any[] = [];
    let parent: string | undefined;
    const lanes = new Map<number, number>();
    const mk = (type: string, nid: string, pins: string[][], extra: any, depth: number): string => {
      const lane = lanes.get(depth) ?? 0; lanes.set(depth, lane + 1);
      nodes.push({ $type: type, Id: nid, ...(parent ? { Parent: parent } : {}), Position: { x: depth * 320, y: lane * 220 }, OutputPins: pins.map(p => ({ NextNodeIds: p })), ...extra });
      return nid;
    };
    let endId = '';
    const end = () => endId || (endId = mk('FlowInstruction', ctx.id(P + '/end'), [[]], { DisplayName: 'End();', Expression: 'End();\n', IsExitNode: true }, 60));
    const op: EditOp = { id: `${item.key}/${i + 1}`, op: 'insertAfter', conversation: conv, anchor: e.anchor, expect: e.expect };
    // What follows the added lines: the game's own continuation ($next), the end, or the line picked ($to). An option
    // added to the menu after a line has no continuation of its own: it ends, or goes on at the line picked.
    // Added before a node: what runs off the end goes on at the node itself.
    const goesTo = e.then === 'goto' && ['after', 'option', 'scene', 'menuoption'].includes(e.op);
    const next = () => (goesTo ? ['$to'] : e.op === 'menuoption' || e.then === 'end' ? [end()] : e.op === 'before' ? ['$anchor'] : ['$next']);
    // Lines of the game the added steps continue at ("Continue at" a line): checked by the runtime like the anchor.
    const links = new Map<string, string>();
    const game = (nid: string, expect: string) => {
      if (!expect) return `it continues at a line of the game (${nid}) without its fingerprint. Pick the line again.`;
      if (links.has(nid) && links.get(nid) !== expect) return `it continues at the line ${nid} with two different fingerprints. Pick the line again.`;
      links.set(nid, expect);
      return null;
    };
    const seq = ctx.blocks(item.key, mk, end, { sections: e.sections, path: P, end: () => (e.op === 'scene' ? (e.then === 'end' ? [end()] : []) : next()), game });
    if (goesTo) {
      if (!e.target) err('it continues at another line, but none is picked. Click “Pick the line”.');
      op.to = { id: e.target, expect: e.targetExpect };
    }
    const entryOf = (entries: string[], path: string) => entries.length === 1 ? entries[0] : mk('FlowHub', ctx.id(path), [entries], { DisplayName: 'Start' }, 0);
    const lineOnly = () => { if (e.anchorKind !== 'line' && e.anchorKind !== 'option') err('it can only be attached to a line or an option.'); };
    /** Lines and changes go after a line, an option, a condition (where it holds or where it doesn't) or a step. */
    const flowOnly = () => { if (!flowsOn(e.anchorKind)) err(e.anchorKind === 'jump' ? 'nothing follows a jump of the game; add the lines before it, or make it jump somewhere else.' : 'it can only be attached to a node of the game’s conversation.'); };
    const pinOf = () => e.anchorKind === 'condition' && e.pin === 1 ? 1 : 0;
    /** The entry, behind the item's "only while" rule: while it doesn't hold, the game's own continuation plays. */
    const guard = (entry: string, otherwise = '$next') => only ? mk('FlowCondition', ctx.id(P + '/only'), [[entry], [otherwise]], { DisplayName: only.slice(0, 40), Expression: only }, 0) : entry;
    switch (e.op) {
      case 'after': {
        flowOnly();
        if (e.body.length === 0) err('it adds no lines. Add a line, or remove the edit.');
        op.op = 'insertAfter';
        if (pinOf()) op.pin = 1;
        op.entry = guard(entryOf(seq(e.body, next(), 1, P), P + '/start'));
        break;
      }
      case 'before': {
        // The game's links to the anchor go to the added lines, which then go on at the anchor.
        if (e.anchorKind === 'option' || e.anchorKind === 'other') err('lines can be added before a node of the game, not before an option.');
        if (e.body.length === 0) err('it adds no lines. Add a line, or remove the edit.');
        op.op = 'gate';
        op.entry = guard(entryOf(seq(e.body, next(), 1, P), P + '/start'), '$anchor');
        break;
      }
      case 'scene': {
        lineOnly();
        if (e.body.length === 0) err('the scene is empty. Add a line, or remove the edit.');
        op.op = 'addScene';
        const scene = ctx.id(P + '/scene');
        parent = scene;
        const entries = seq(e.body, e.then === 'end' ? [end()] : [], 1, P);
        const start = entryOf(entries, P + '/start');
        const first = nodes.find(n => n.Id === start);
        if (first) first.IsStartNode = true;
        parent = undefined;
        mk('FlowFragment', scene, [goesTo ? ['$to'] : ['$next']], { DisplayName: `${item.title || 'Mod'}: scene ${i + 1}` }, 0);
        op.entry = guard(scene);
        break;
      }
      case 'menuoption':
      case 'option': {
        if (e.op === 'option' && e.anchorKind !== 'option') err('options can only be added beside another option of a menu.');
        if (e.op === 'menuoption') flowOnly();
        op.op = 'addOption';
        if (e.op === 'menuoption') {
          op.after = true;
          if (pinOf()) op.pin = 1;
          if (e.also.length) op.also = e.also.map(a => ({ id: a.id, expect: a.expect }));
        }
        const option = only ? { ...e.option, cond: both(only, e.option.cond.trim()) } : e.option;
        const entries = seq([{ t: 'choice', id: 'c', options: [option] }], next(), 1, P);
        const opt = nodes.find(n => n.Id === ctx.id(`${P}/c/${e.option.id}`));
        if (opt) { opt.Speaker = e.option.action ? '$action' : '$player'; opt.$option = true; }
        op.entry = entries[0];
        break;
      }
      case 'only':
      case 'hide': {
        if (!['line', 'option', 'step', 'hub', 'box'].includes(e.anchorKind)) err('it can only be attached to a line, an option, changes, a hub or a part of the game.');
        if (e.op === 'only' && !e.rule.trim()) err('it has no rule. Say when the line shows.');
        ctx.checkExpr(`${where}: the rule`, e.rule, 'condition');
        op.op = e.op === 'only' ? 'gate' : 'hide';
        const r = e.rule.trim();
        const expr = e.op === 'only' ? (only ? `!(${only}) || (${r})` : r)
          : only ? (r ? `!(${only}) || !(${r})` : `!(${only})`) : r ? `!(${r})` : 'false';
        op.entry = mk('FlowCondition', ctx.id(P + '/if'), [['$anchor'], e.anchorKind === 'option' ? [] : ['$next']], { DisplayName: expr.slice(0, 40), Expression: expr }, 0);
        break;
      }
      case 'text': {
        lineOnly();
        if (!e.text.trim() && !e.menu.trim()) err('it has no new text.');
        if (e.menu.trim() && e.anchorKind !== 'option') err('only an option has a button text.');
        op.op = 'replaceText';
        const rule = both(only, e.rule.trim());
        if (rule) {
          ctx.checkExpr(`${where}: the rule`, e.rule, 'condition');
          const copy = ctx.id(P + '/text');
          nodes.push({ $type: 'FlowDialogueFragment', $copyOf: '$anchor', Id: copy, ...(e.text.trim() ? { Text: e.text } : {}), ...(e.menu.trim() ? { MenuText: e.menu } : {}), OutputPins: [{ NextNodeIds: ['$next'] }] });
          op.entry = mk('FlowCondition', ctx.id(P + '/if'), [[copy], ['$anchor']], { DisplayName: rule.slice(0, 40), Expression: rule }, 0);
        } else {
          if (e.text.trim()) op.text = e.text;
          if (e.menu.trim()) op.menuText = e.menu;
        }
        break;
      }
      case 'changes': {
        flowOnly();
        if (pinOf()) op.pin = 1;
        if (!e.code.trim()) err('it has no changes.');
        ctx.checkExpr(`${where}: the changes`, e.code, 'instruction');
        op.op = 'addChanges';
        op.entry = guard(mk('FlowInstruction', ctx.id(P + '/do'), [['$next']], { DisplayName: e.code.trim().slice(0, 40), Expression: e.code.trim() }, 0));
        break;
      }
      case 'goto': {
        if (!['line', 'option', 'step', 'hub', 'box'].includes(e.anchorKind)) err('it can only be attached to a line, an option, changes, a hub or a part of the game.');
        if (!e.target) err('no line to continue at is picked. Click “Pick the line”.');
        op.op = 'redirect';
        op.to = { id: e.target, expect: e.targetExpect };
        const rule = both(only, e.rule.trim());
        if (rule) {
          ctx.checkExpr(`${where}: the rule`, e.rule, 'condition');
          op.entry = mk('FlowCondition', ctx.id(P + '/if'), [['$to'], ['$next']], { DisplayName: rule.slice(0, 40), Expression: rule }, 0);
        }
        break;
      }
      case 'code': case 'alsodo': case 'alsoif': case 'either': case 'remove': {
        // The game's own instruction or condition, changed in place (setCode); "only while" goes into the code itself.
        const cond = e.anchorKind === 'condition';
        if (!cond && e.anchorKind !== 'step') err('it can only be attached to changes or a condition of the game.');
        if ((e.op === 'alsodo' && cond) || ((e.op === 'alsoif' || e.op === 'either') && !cond)) err(cond ? 'a condition gets a rule, not changes.' : 'changes get more changes, not a rule.');
        op.op = 'setCode';
        const src = e.op === 'remove' ? (cond ? (e.pin === 1 ? 'false' : 'true') : '') : cond ? e.rule.trim() : e.code.trim();
        if (e.op !== 'remove' && !src) err(cond ? 'it has no rule.' : e.op === 'code' ? 'it has no changes. To take the game’s changes out, use “Remove the changes”.' : 'it has no changes.');
        if (src) ctx.checkExpr(`${where}: the ${cond ? 'rule' : 'changes'}`, src, cond ? 'condition' : 'instruction');
        op.expression = src;
        op.mode = e.op === 'alsodo' ? 'append' : e.op === 'alsoif' ? 'and' : e.op === 'either' ? 'or' : 'set';
        if (only) op.only = only;
        break;
      }
      case 'stage': case 'alsostage': case 'unstage': {
        // A line's stage directions, changed in place (setCode on StageDirections). They are calls the game runs when
        // the line shows, not Lua with rules: "only while" shows a copy of the line with the new ones instead.
        lineOnly();
        const mode = e.op === 'stage' ? 'set' : e.op === 'alsostage' ? 'append' : 'remove';
        const calls = e.op === 'unstage' ? (e.from ? [e.from] : []) : stageCalls(e.code);
        if (e.op === 'unstage' && !e.from) err('no stage direction is picked. Pick the one to take out.');
        if (e.op === 'alsostage' && !calls.length) err('it adds no stage directions.');
        for (const c of calls) if (!isStageCall(c))
          err(`“${c.length > 60 ? c.slice(0, 58) + '…' : c}” isn’t a call. Stage directions are calls such as AddConversant("Name") or PlayMusic("Track", "Track_Loop"); a change of memory belongs in “Add changes”.`);
        if (e.op !== 'unstage' && calls.length) ctx.checkExpr(`${where}: the stage directions`, calls.map(c => c + ';').join('\n'), 'instruction');
        const expression = calls.join('; ');
        if (only) {
          const root = ctx.dx ? dxConversation(ctx.dx, conv)?.root : undefined;
          const n = root ? dxNodes(ctx.dx!, root).get(e.anchor) : undefined;
          if (!n) err('it waits on “These edits apply only while”, which needs the line’s stage directions from the dialogue index. Connect the index (Set up, step 3).');
          else {
            let sd = '';
            try { sd = stageAfter(n.sd ?? '', mode, expression); } catch (x: any) { err(`${x.message}.`); }
            op.op = 'replaceText';
            const copy = ctx.id(P + '/stage');
            nodes.push({ $type: 'FlowDialogueFragment', $copyOf: '$anchor', Id: copy, StageDirections: sd, OutputPins: [{ NextNodeIds: ['$next'] }] });
            op.entry = mk('FlowCondition', ctx.id(P + '/if'), [[copy], ['$anchor']], { DisplayName: only.slice(0, 40), Expression: only }, 0);
          }
        } else {
          op.op = 'setCode';
          op.field = 'StageDirections';
          op.mode = mode;
          op.expression = expression;
        }
        ctx.use(STAGE_USE);
        break;
      }
      case 'move': {
        if (!['line', 'option', 'step', 'box'].includes(e.anchorKind)) err('only a line, an answer, changes or a part of the game can move.');
        if (!e.target) err('no place is picked. Delete the edit, then drag the line to its place, or use “Move it…”.');
        ops.push(moveOp(e, conv, only, k => ctx.id(`${P}/${['old', 'new', 'then'][k]}`), `${item.key}/${i + 1}`));
        ctx.use(MOVE_USE);
        return;
      }
      case 'retarget': case 'link': case 'unlink': {
        // Where the game's node leads, changed in place (relink). With "only while", a new condition takes the link's
        // place, so the game's own link stays where the rule doesn't hold.
        op.op = 'relink';
        if (only) { op.only = only; op.entry = ctx.id(P + '/only'); }
        const jump = e.anchorKind === 'jump';
        if (e.op !== 'link') { if (!e.from) err(jump ? 'it doesn’t know where the jump goes now. Remove the edit and add it again.' : 'no way on is picked. Pick the one to change or remove.'); op.from = e.from; }
        if (e.op !== 'unlink') {
          if (!e.target) err(jump ? 'no place to jump to is picked. Click “Pick the place”.' : 'no line to lead to is picked. Click “Pick the line”.');
          op.to = { id: e.target, expect: e.targetExpect };
        }
        if (e.op === 'retarget' && e.target && e.target === e.from) err('it leads where it already does.');
        if (e.anchorKind === 'condition' && e.pin === 1) op.pin = 1;
        break;
      }
      default:
        err('it is a kind of edit this editor doesn’t know.');
        return;
    }
    if (!e.anchor) err('it isn’t attached to a line.');
    if (IN_PLACE.includes(e.op)) ctx.use(IN_PLACE_USE);
    for (const sec of seq.unused?.() ?? []) report && ctx.warn(`${where}: no step continues at the section “${sec.name}”, so it never plays.`);
    if (links.size) op.links = [...links].map(([id, expect]) => ({ id, expect }));
    if (nodes.length) op.nodes = nodes;
    // No step runs off the end of the added lines (each ends the conversation or goes elsewhere): the picked line isn't
    // used, and a "to" no node links to is how older edits say that "$next" is that line.
    if (goesTo && op.to?.id && !nodes.some(n => n.OutputPins.some((p: any) => p.NextNodeIds.includes('$to')))) delete op.to;
    const goes = (to: string) => nodes.some(n => n.OutputPins.some((p: any) => p.NextNodeIds.includes(to)));
    if (op.op === 'addScene' && nodes.find(n => n.Id === op.entry)?.$type === 'FlowCondition' || op.to && op.op !== 'redirect' && goes('$to') && goes('$next')) ctx.use(WAY_ON_USE);
    ops.push(op);
  });
  return bypassLast(beforeLast(movesFirst(ops), item.edits as ConvEdit[], t => { if (report) ctx.warn(t); }), op => item.edits[editIndex(op)]?.op === 'before');
}

/** The edit's place in its item (op ids are "<item key>/<edit number>"). */
export const editIndex = (op: EditOp) => Number(op.id.slice(op.id.lastIndexOf('/') + 1)) - 1;
/**
 * Moves come before the other edits of a conversation: they say where the game's lines are, and the others are made at
 * the lines, wherever they are. (Lines added after a moved line go with it; a line that shows only if a rule holds
 * takes the rule along.) Only the changed links of the game are made before them, since they name the game's own.
 */
export function movesFirst(ops: EditOp[]): EditOp[] {
  const moved = new Set(ops.filter(o => o.op === 'move').map(o => o.conversation));
  if (!moved.size) return ops;
  const rank = (o: EditOp) => (!moved.has(o.conversation) ? 0 : o.op === 'relink' ? 0 : o.op === 'move' ? 1 : 2);
  return ops.map((o, i) => ({ o, i })).sort((a, b) => rank(a.o) - rank(b.o) || a.i - b.i).map(x => x.o);
}
/** A move as the op the runtime reads. */
export const moveOp = (e: Pick<ConvEdit, 'id' | 'anchor' | 'expect' | 'target' | 'targetExpect' | 'place' | 'pin'>, conversation: string, only: string, ids: (k: number) => string, id = e.id): EditOp => ({
  id, op: 'move', conversation, anchor: e.anchor, expect: e.expect, place: e.place === 'before' ? 'before' : 'after', to: { id: e.target, expect: e.targetExpect },
  ...(e.pin && e.place !== 'before' ? { pin: 1 } : {}), ids: [0, 1, 2].map(ids), ...(only ? { only } : {}),
});
/** Ops that send the game's links to an anchor to their own nodes (the runtime's store.Relink). */
const RELINKS = new Set(['gate', 'hide', 'replaceText']);
/** Whether an op's new nodes, or its "to", lead to a node. */
const leadsTo = (op: EditOp, id: string) => op.to?.id === id || (op.nodes ?? []).some((n: any) => (n.OutputPins ?? []).some((p: any) => (p.NextNodeIds ?? []).includes(id)));

/**
 * "Add lines before this" sends every link to the line through the added lines. The runtime applies edits in order and
 * moves only the links there are when it applies one, so another edit of the item that goes on at that line ("Continue
 * at") and comes later would skip the added lines (a conversation that ended where its added lines should have played,
 * The Zille War 2.0.1). Each such "before" edit is applied after the last edit that goes on at its line. It stays where it
 * is if an edit that also takes the line's links (lines before it, show only if, hide, replace with a rule) comes
 * between: their order decides which plays first, so the writer is told instead.
 */
export function beforeLast(ops: EditOp[], edits: ConvEdit[], warn: (t: string) => void): EditOp[] {
  const out = [...ops];
  for (const op of ops) {
    const i = editIndex(op);
    if (op.op !== 'gate' || edits[i]?.op !== 'before') continue;
    const from = out.indexOf(op);
    let last = -1;
    for (let j = from + 1; j < out.length; j++) if (leadsTo(out[j], op.anchor)) last = j;
    if (last < 0) continue;
    const between = out.slice(from + 1, last).find(o => o.anchor === op.anchor && RELINKS.has(o.op));
    if (between) {
      warn(`Edit ${editIndex(out[last]) + 1} goes on at the line that edit ${i + 1} adds lines before, but edit ${editIndex(between) + 1} of the same line comes between them, so the added lines don’t play on that way. Move edit ${i + 1} below edit ${editIndex(out[last]) + 1}.`);
      continue;
    }
    out.splice(from, 1);
    out.splice(last, 0, op);
  }
  return out;
}

/** Ops that change what follows their anchor. */
const WAYS_ON = new Set(['insertAfter', 'addScene', 'addChanges', 'redirect', 'relink']);

/**
 * "Take it out" and "show only if" pass a line by, and new words with a rule show a copy of it: each goes on at what
 * followed the line when the runtime applied it. Lines, changes or options put after the line by a later edit would
 * not play on that way (added lines after a line taken out never played), nor lines a later edit adds before it. So
 * these edits are applied after the last edit that changes the line's way on, or adds lines before it. Among themselves
 * they keep the order the writer gave them, which decides whose rule comes first. It runs over an item's edits, and over
 * the mod's (compile.ts): two items may edit the same line.
 */
export function bypassLast(ops: EditOp[], addsBefore: (op: EditOp) => boolean): EditOp[] {
  const has = (op: EditOp, key: 'copy' | 'next') => (op.nodes ?? []).some((n: any) => key === 'copy' ? n.$copyOf === '$anchor' : (n.OutputPins ?? []).some((p: any) => (p.NextNodeIds ?? []).includes('$next')));
  const passes = (op: EditOp) => RELINKS.has(op.op) && has(op, 'next');
  let out = ops;
  for (const id of new Set(ops.filter(passes).map(o => o.anchor))) {
    const mine = out.filter(o => o.anchor === id && passes(o));
    const copies = mine.some(o => has(o, 'copy'));
    const first = (o: EditOp) => o.also?.some(a => a.id === id) || (o.anchor === id && (WAYS_ON.has(o.op) || (o.op === 'addOption' && !!o.after)
      || (o.op === 'gate' && addsBefore(o))
      // (a copy of the line starts as the line is by then: its button, its stage directions)
      || (copies && (o.op === 'setCode' || (o.op === 'replaceText' && !o.nodes?.length)))));
    const last = out.findLastIndex(first);
    const early = mine.filter(o => out.indexOf(o) < last);
    if (!early.length) continue;
    out = [...out.slice(0, last + 1).filter(o => !early.includes(o)), ...early, ...out.slice(last + 1)];
  }
  return out;
}

/** The edits (their numbers) that changed or are attached to each node of the edited conversation, the one that made
 *  the node what it reads (its words, its code, where it leads) first. */
export function creditEdits(ops: EditOp[], results: { applied: boolean; nodes: string[] }[]): Record<string, number[]> {
  const inPlace = (o: EditOp) => o.op === 'replaceText' && !o.nodes?.length ? 0 : o.op === 'setCode' || o.op === 'relink' ? 1 : 2;
  const by: Record<string, { i: number; w: number }[]> = {};
  results.forEach((r, k) => {
    if (!r.applied) return;
    const i = editIndex(ops[k]);
    for (const id of r.nodes) (by[id] ??= []).push({ i, w: 0 });
    (by[ops[k].anchor] ??= []).push({ i, w: inPlace(ops[k]) });
  });
  return Object.fromEntries(Object.entries(by).map(([id, l]) => [id, l.sort((a, b) => a.w - b.w || a.i - b.i).map(x => x.i)]));
}

export const convedit: ContentType = {
  id: 'convedit', label: 'game conversation edit', plural: 'Game conversation edits', icon: 'Ǝ', formNo: '5C', formName: 'Amendment to a conversation',
  help: 'Change one of the game’s own conversations: add lines, options and scenes, show or hide lines, replace what they say. The game’s text is never copied into your mod; each edit remembers the line it is attached to, and the game skips the edit (and says so) if an update changes that line.',
  title: { label: 'Name of these changes', hint: 'For you and the load report only.', placeholder: 'e.g. Hugo remembers the bridge', fresh: 'Changes to a game conversation' },
  keyWord: 'Edit',
  parts: [
    { title: 'The conversation and your edits', fields: [
      { key: 'edits', kind: 'convedits', label: 'Your edits', hint: 'Click a line of the conversation, then what to do with it.' },
      { key: 'only', kind: 'rule', label: 'These edits apply only while', hint: 'Every edit above waits on this rule: while it doesn’t hold, the conversation plays as the game wrote it. A war mod keeps its lines out of a peace game this way.', empty: 'Always' },
    ] },
  ],
  defaults: () => ({ conversation: '', edits: [] as ConvEdit[], only: '' }),
  summary: it => `${it.conversation || 'no conversation picked'} · ${it.edits.length} edit${it.edits.length === 1 ? '' : 's'}${(it.only ?? '').trim() ? ' · only while a rule holds' : ''}`,

  migrate: it => { it.edits = (Array.isArray(it.edits) ? it.edits : []).filter((e: any) => e && typeof e === 'object'); it.edits.forEach(fillEdit); if (typeof it.only !== 'string') it.only = ''; },

  check(it, ctx) {
    if (!it.conversation) { ctx.err('Pick the game conversation to edit.'); return; }
    if (!ctx.dx) { ctx.warn(`Connect the dialogue index of ${ctx.storyName} (Set up, step 3) to check these edits against your game.`); return; }
    const conv = dxConversation(ctx.dx, it.conversation);
    if (!conv) ctx.err(`${ctx.storyName} has no conversation “${it.conversation}” in your game.`);
    else if (!conv.root) ctx.err(`The game has no script for “${conv.title || it.conversation}”.`);
    if (it.edits.length === 0) ctx.warn('It has no edits yet. Click a line of the conversation to add one.');
    ctx.checkExpr('These edits apply only while', it.only ?? '', 'condition');
  },

  compile(it, ctx) {
    if (typeof it.conversation === 'string' && it.conversation.startsWith('$prologue:')) ctx.use(PROLOGUE_USE);
    // An edit already reported as unfinished ("it has no new text") isn't reported again as one the game won't apply.
    const unfinished = new Set<number>();
    const ops = compileEdits(it, { ...ctx, err: (t: string) => { const m = /^Edit (\d+) /.exec(t); if (m) unfinished.add(Number(m[1]) - 1); ctx.err(t); } });
    for (const op of ops) ctx.add('_ConversationEdits', op);
    // Run the edits on the game's conversation, as the runtime will: what doesn't fit is a problem here already.
    const conv = ctx.dx && dxConversation(ctx.dx, it.conversation);
    // An option added beside an answer joins every menu that lists it since Story Kit 0.2.0 (0.1.0 adds it to the first
    // only): without the game's conversation to count the menus, any such option may need 0.2.0.
    if (!ctx.dx || !conv?.root) { if (ops.some(o => o.op === 'addOption' && !o.after)) ctx.use(SEVERAL_MENUS); return; }
    const { g, results } = editsRun(ctx, conv, ops);
    if (results.some((r, k) => r.applied && ops[k].op === 'addOption' && !ops[k].after && (r.menus?.length ?? 0) > 1)) ctx.use(SEVERAL_MENUS);
    // The ops may not be in the edits' order (beforeLast, bypassLast): each result is its op's edit's.
    const at = ops.map(editIndex);
    results.forEach((r, k) => {
      const i = at[k];
      if (r.applied || unfinished.has(i)) return;
      const e = (it.edits as ConvEdit[])[i];
      const changed = /the game changed/.test(r.reason);
      ctx.err(`Edit ${i + 1} (${EDIT_LABELS[e.op]?.replace('…', '') ?? e.op}) won’t be applied: ${r.reason}.${changed ? ' Look at the line again; if your edit still fits, click “It still fits”.' : ''}`);
    });
    // The edited conversation, for the preview and the "after your edits" script.
    g.edited = creditEdits(ops, results);
    ctx.graph(`edit:${it.key}`, g);
  },
};

export type { FlowNode };

/** The game's conversation with an item's edits applied, kept for the same dialogue index, game index and ops: the
 *  editor checks the whole mod after every change, and a big mod edits a hundred game conversations. The graph is
 *  shared by the compiles that ask again; nothing changes it after. */
type EditsRun = { g: FlowGraph; results: ReturnType<typeof applyEdits> };
const runs = new WeakMap<object, WeakMap<object, Map<string, EditsRun>>>();
function editsRun(ctx: Ctx, conv: NonNullable<ReturnType<typeof dxConversation>>, ops: EditOp[]): EditsRun {
  const byIx = runs.get(ctx.dx!) ?? new WeakMap<object, Map<string, EditsRun>>();
  runs.set(ctx.dx!, byIx);
  const kept = byIx.get(ctx.ix) ?? new Map<string, EditsRun>();
  byIx.set(ctx.ix, kept);
  const key = JSON.stringify([ctx.pack, ctx.player?.id ?? '', ctx.actor?.id ?? '', conv.name, ops]);
  let r = kept.get(key);
  if (!r) {
    const g = dxGraph(ctx.dx!, conv);
    r = { g, results: applyEdits(g, ops, { player: ctx.player?.id ?? '', action: ctx.actor?.id, check: sp => ctx.speakerProblem(sp) }) };
    if (kept.size > 2000) kept.clear();
    kept.set(key, r);
  }
  return r;
}
