// "Add an option to a game menu or panel": one more answer in one of the game's conversation menus (a conversation
// edit, as "Change a game conversation" makes it), one more option on one of the game's decisions (a game decision
// edit with one new option), or on a page of one of its choice panels (a game choice panel edit with one new option).
// The decision and the panel are picked as their forms pick them (lib/wizards/common.ts pickRecord), so what the game
// had when they were picked is noted the same way.
import type { Item, Mod } from '../model.ts';
import type { DxFile } from '../dialogue.ts';
import type { GameIndex } from '../gameindex.ts';
import { rxEntry, rxOf } from '../records.ts';
import { typeById } from '../types/index.ts';
import type { Option } from '../types/schema.ts';
import { newAddedOption } from '../types/decisionedit.ts';
import { newPanelAdded } from '../types/choicepaneledit.ts';
import { recordsOf } from '../types/gamerec.ts';
import { addItemOf, changesOf, pickRecord, routeOf, type StatRow } from './common.ts';
import { gameNode, makeGameConv, newGameConvAnswers, type GameConvAnswers } from './gameconv.ts';

export type MenuTarget = 'conversation' | 'decision' | 'panel';

export interface MenuOptionAnswers {
  target: MenuTarget;
  /** A conversation's menu: the conversation and one of the menu's answers, or the line the menu follows. */
  conversation: string;
  anchor: string;
  /** A decision of the game, or a choice panel and one of its pages. */
  decision: string;
  panel: string;
  page: string;
  /** The new option. */
  text: string;
  description: string;
  reply: string;
  replySpeaker: string;
  cond: string;
  changes: StatRow[];
  bar: number;
  counter: number;
}
export const newMenuOptionAnswers = (): MenuOptionAnswers => ({
  target: 'conversation', conversation: '', anchor: '', decision: '', panel: '', page: '',
  text: '', description: '', reply: '', replySpeaker: '', cond: '', changes: [], bar: 0, counter: 0,
});

/** The story's decisions and choice panels, as the forms list them (from the records index). */
export const storyRecords = (ix: GameIndex | null, mod: Mod, file: string): Option[] => recordsOf(file)(ix, mod);

/** A panel's pages, as the choice panel edit's "Page" picker lists them. */
export function pagesOf(ix: GameIndex | null, mod: Mod, panel: string): Option[] {
  const f = typeById('choicepaneledit')!.parts.flatMap(p => p.fields).find(x => x.key === 'page');
  return f && f.kind === 'recpick' && f.source ? f.source(ix, mod, { panel } as unknown as Item) : [];
}
/** Whether a page shows each option with a description under it (a carousel). */
export const isCarousel = (mod: Mod, page: string) => !!rxEntry(rxOf(mod.pack), 'CarouselChoicePageData')?.records.some(r => r.NameInDatabase === page);

export function makeMenuOption(mod: Mod, ix: GameIndex | null, dx: DxFile | null, a: MenuOptionAnswers): Item {
  const effects = changesOf(a.changes);
  if (a.target === 'conversation') {
    // an answer picked: the new one sits beside it; a line with a menu after it: the new one joins that menu
    const action = gameNode(dx, a.conversation, a.anchor)?.r ? 'option' : 'menuoption';
    const g: GameConvAnswers = { ...newGameConvAnswers(), conversation: a.conversation, anchor: a.anchor, action,
      answer: { menu: a.text, reply: a.reply, replySpeaker: a.replySpeaker, effects, cond: a.cond } };
    return makeGameConv(mod, dx, g);
  }
  if (a.target === 'decision') {
    const ty = typeById('decisionedit')!;
    const it = { ...ty.defaults(), type: 'decisionedit' } as unknown as Item;
    pickRecord(it, 'record', a.decision, mod.pack);
    const title = storyRecords(ix, mod, 'DecisionData').find(o => o.value === a.decision)?.label ?? a.decision;
    return addItemOf(mod, 'decisionedit', `A new option for ${title}`, {
      record: it.record, expects: it.expects, added: [{ ...newAddedOption(), text: a.text.trim(), cond: a.cond.trim(), effects }],
    });
  }
  const it = { ...typeById('choicepaneledit')!.defaults(), type: 'choicepaneledit' } as unknown as Item;
  pickRecord(it, 'panel', a.panel, mod.pack);
  pickRecord(it, 'page', a.page, mod.pack);
  const title = storyRecords(ix, mod, 'PagedDecisionPanelData').find(o => o.value === a.panel)?.label ?? a.panel;
  return addItemOf(mod, 'choicepaneledit', `A new option for ${title}`, {
    panel: it.panel, page: it.page, pageFile: it.pageFile, template: it.template, expects: it.expects,
    added: [{ ...newPanelAdded(), title: a.text.trim(), description: isCarousel(mod, a.page) ? a.description.trim() : '', cond: a.cond.trim(), effects,
      bar: Math.round(Number(a.bar) || 0), counter: Math.round(Number(a.counter) || 0) }],
  });
}
export const menuOptionWizard = (ix: GameIndex | null, dx: DxFile | null, a: MenuOptionAnswers) => (mod: Mod) => routeOf(mod, makeMenuOption(mod, ix, dx, a));
