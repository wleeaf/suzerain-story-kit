// "Change the economy or the starting numbers": the story starts with other numbers (one game memory start each,
// types/varstart.ts), an income or a cost every turn (a resource line of the mod), or another amount for one of the
// game's own incomes and costs (a resource line of the game's, changed). Made and filled in as their forms do.
import type { GameIndex } from '../gameindex.ts';
import type { Item, Mod } from '../model.ts';
import { rxEntry, rxOf } from '../records.ts';
import { ofStory, readable, type Option } from '../types/schema.ts';
import { addEditOf, addItemOf, pickRecord, routeOf, whileYes } from './common.ts';

export type EconomyKind = 'start' | 'line' | 'amount';

/** A number the story starts with: the game's own (by name), and the new value ('' keeps the game's). */
export interface StartRow { v: string; value: string }

/** The story's top-bar numbers a line can change (by the stat's name, as the resource form picks them). */
export const lineStats = (ix: GameIndex | null, pack: string): Option[] => ofStory(ix, 'HUDStatData', pack).filter(s => !/_War_/.test(s.name))
  .map(s => ({ value: s.name, label: s.title ?? readable(s.name), detail: s.statVariable ?? '' }));

const LINE = 'HUDPeriodicStatModifierData';
/** The game's own incomes and costs of the story (from the records index), as the top bar words them. */
export function gameLines(pack: string): Option[] {
  return (rxEntry(rxOf(pack), LINE)?.records ?? []).filter(r => !r.IsWIP).map(r => {
    const n = String(r.NameInDatabase);
    const said = String(r.HUDPeriodicStatModifierProperties?.Description ?? '').replace('{0}', '').replace(/\s+/g, ' ').trim();
    return { value: n, label: said ? said[0].toUpperCase() + said.slice(1) : n, detail: n };
  });
}

/** A number's name in words ("RiziaDLC.Resources_Budget" → "Resources Budget"); its top-bar name if it has one. */
export function numberName(ix: GameIndex | null, pack: string, name: string): string {
  const stat = ofStory(ix, 'HUDStatData', pack).find(s => s.statVariable === name);
  if (stat?.title) return stat.title;
  const short = name.includes('.') ? name.slice(name.indexOf('.') + 1) : name;
  return short.replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
}

/** The game's start value of a number ('' when the game index doesn't list it). */
export const startOf = (ix: GameIndex | null, name: string) => ix?.variables.find(v => v.name === name)?.value ?? '';

export interface EconomyAnswers {
  kind: EconomyKind;
  starts: StartRow[];
  /** A line: the stat it changes, its amount each turn (negative: a cost), why, and while what holds. */
  stat: string;
  amount: number;
  why: string;
  whileYes: string;
  /** A game line whose amount changes. */
  gameLine: string;
}
export const newEconomyAnswers = (): EconomyAnswers => ({ kind: 'start', starts: [], stat: '', amount: 1, why: '', whileYes: '', gameLine: '' });

/** "Bridge tolls" → "{amount} per turn from bridge tolls" (the line under the number on the top bar). */
export function reasonOf(why: string): string {
  const w = why.trim().replace(/^from\s+/i, '');
  return w ? `{amount} per turn from ${w}` : '';
}

/** The starts that change something, each a game memory start. */
export const changedStarts = (a: EconomyAnswers) => a.starts.filter(s => s.v.trim() && String(s.value).trim() !== '');

export function makeEconomy(mod: Mod, ix: GameIndex | null, a: EconomyAnswers): Item[] {
  if (a.kind === 'start') return changedStarts(a).map(s =>
    addItemOf(mod, 'varstart', `Start ${numberName(ix, mod.pack, s.v)} at ${String(s.value).trim()}`, { variable: s.v.trim(), value: String(s.value).trim() }));
  if (a.kind === 'line') {
    const stat = lineStats(ix, mod.pack).find(s => s.value === a.stat)?.label ?? 'a number';
    const what = a.why.trim().replace(/^from\s+/i, '');
    return [addItemOf(mod, 'resource', what ? what[0].toUpperCase() + what.slice(1) : `${Number(a.amount) < 0 ? 'Cost' : 'Income'} of ${stat}`, {
      kind: 'line', stat: a.stat, amountFrom: 'fixed', amount: Number(a.amount) || 0, rule: whileYes(a.whileYes), reason: reasonOf(a.why),
    })];
  }
  const label = gameLines(mod.pack).find(l => l.value === a.gameLine)?.label ?? a.gameLine;
  return [addEditOf(mod, 'resource', `New amount for “${label}”`, it => { it.kind = 'amount'; pickRecord(it, 'amountLine', a.gameLine, mod.pack); },
    { amountFrom: 'fixed', amount: Number(a.amount) || 0 })];
}
/** Opens the first thing made (several starts are listed together in the sidebar). */
export const economyWizard = (ix: GameIndex | null, a: EconomyAnswers) => (mod: Mod) => { const made = makeEconomy(mod, ix, a); return made.length ? routeOf(mod, made[0]) : '/write'; };
