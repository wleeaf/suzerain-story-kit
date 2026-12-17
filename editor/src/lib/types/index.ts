// The registry of content types, in the order the editor lists them.
import { itemMigrators, uid, uniqueKey, type Item, type Mod } from '../model.ts';
import type { ContentType, Field } from './schema.ts';
import { decision } from './decision.ts';
import { decree } from './decree.ts';
import { news } from './news.ts';
import { report } from './report.ts';
import { situation } from './situation.ts';
import { resource } from './resource.ts';
import { convedit } from './convedit.ts';
import { textedit } from './textedit.ts';
import { decreeedit } from './decreeedit.ts';
import { warop } from './warop.ts';
import { gamewar } from './gamewar.ts';
import { objective } from './objective.ts';
import { unittype } from './unittype.ts';
import { newspaper } from './newspaper.ts';
import { mapplace } from './mapplace.ts';
import { warmap } from './warmap.ts';
import { bill } from './bill.ts';
import { mapstatus } from './mapstatus.ts';
import { choicepanel } from './choicepanel.ts';
import { ending } from './ending.ts';
import { relation } from './relation.ts';
import { codex } from './codex.ts';
import { lasting } from './lasting.ts';
import { facts } from './facts.ts';
import { routine } from './routine.ts';
import { mappaint } from './mappaint.ts';
import { scenegate, instgate } from './gate.ts';
import { rowsedit } from './rowsedit.ts';
import { credits } from './credits.ts';
import { saveimport } from './saveimport.ts';
import { menulook } from './menulook.ts';
import { recordedit } from './recordedit.ts';
import { character } from './character.ts';
import { turn } from './turn.ts';
import { turncode } from './turncode.ts';
import { varstart } from './varstart.ts';
import { hudstat } from './hudstat.ts';
import { graph } from './graph.ts';
import { reminder } from './reminder.ts';
import { assignment } from './assignment.ts';
import { collection } from './collection.ts';
import { codextopic } from './codextopic.ts';
import { tooltip } from './tooltip.ts';
import { journal } from './journal.ts';
import { decisionedit } from './decisionedit.ts';
import { billedit } from './billedit.ts';
import { choicepaneledit } from './choicepaneledit.ts';
import { routineedit } from './routineedit.ts';
import { characteredit } from './characteredit.ts';
import { mapplaceedit } from './mapplaceedit.ts';
import { storyflags } from './storyflags.ts';
import { cabinet, govpost } from './cabinet.ts';
import { helppanel } from './helppanel.ts';

export const TYPES: ContentType[] = [decision, character, turn, hudstat, graph, reminder, assignment, collection, codextopic, tooltip, helppanel, journal, bill, choicepanel, decree, news, newspaper, report, codex, mapplace, mapstatus, mappaint, situation, resource, cabinet, govpost, lasting, facts, routine, relation, ending, rowsedit, credits, menulook, storyflags, saveimport, warop, gamewar, warmap, objective, unittype, convedit, textedit, decreeedit, decisionedit, billedit, choicepaneledit, routineedit, characteredit, mapplaceedit, recordedit, turncode, varstart, scenegate, instgate];
export const typeById = (id: string) => TYPES.find(t => t.id === id);

/** The families the Write sidebar groups the types into, each type in one; `conversations`: the family that also lists
 *  the mod's conversations. */
export interface Family { id: string; name: string; types: string[]; conversations?: boolean }
export const FAMILIES: Family[] = [
  { id: 'story', name: 'Story', conversations: true, types: ['character', 'turn', 'decision', 'choicepanel', 'assignment', 'report', 'codex', 'codextopic', 'journal', 'tooltip', 'helppanel', 'collection', 'ending', 'credits', 'menulook', 'storyflags'] },
  { id: 'government', name: 'Government', types: ['bill', 'decree', 'situation', 'resource', 'cabinet', 'govpost', 'hudstat', 'graph', 'reminder', 'lasting', 'relation'] },
  { id: 'press', name: 'Press', types: ['newspaper', 'news'] },
  { id: 'map', name: 'Map', types: ['mapplace', 'mapstatus', 'mappaint'] },
  { id: 'war', name: 'War', types: ['warop', 'gamewar', 'warmap', 'objective', 'unittype'] },
  { id: 'gameedits', name: 'Game edits', types: ['convedit', 'textedit', 'decisionedit', 'billedit', 'choicepaneledit', 'decreeedit', 'routineedit', 'characteredit', 'mapplaceedit', 'rowsedit', 'recordedit', 'turncode', 'varstart'] },
  { id: 'advanced', name: 'Advanced', types: ['facts', 'routine', 'scenegate', 'instgate', 'saveimport'] },
];
export const familyOf = (typeId: string) => FAMILIES.find(f => f.types.includes(typeId));

/** A new item of a type, with its defaults and a unique internal name. */
export function newItem(mod: Mod, ty: ContentType, title = ty.title.fresh): Item {
  let t = title, n = 2;
  while (mod.items.some(i => i.type === ty.id && i.title === t) || mod.conversations.some(c => c.title === t)) t = `${title} ${n++}`;
  return { id: uid(), type: ty.id, key: uniqueKey(mod, t, ty.keyWord), autoKey: true, title: t, ...ty.defaults() };
}

/** Fills the fields a saved item lacks (added since, or emptied by hand) with its type's defaults, in place. */
function fill(item: any, fields: Field[], defaults: Record<string, any>) {
  for (const [k, d] of Object.entries(defaults)) {
    const v = item[k];
    if (v === undefined || (typeof d === 'string' && typeof v !== 'string') || (Array.isArray(d) && !Array.isArray(v))) item[k] = structuredClone(d);
  }
  for (const f of fields) if (f.kind === 'list' && Array.isArray(item[f.key])) {
    const sub = f.make();
    for (const row of item[f.key]) if (row && typeof row === 'object') fill(row, f.fields, sub);
    item[f.key] = item[f.key].filter((r: any) => r && typeof r === 'object');
  }
}
for (const ty of TYPES) itemMigrators[ty.id] = it => { fill(it, ty.parts.flatMap(p => p.fields), ty.defaults()); ty.migrate?.(it); };

/** The words of an item a search can find: its title, its internal name and every text it holds. */
export function searchText(item: Item): string {
  const out: string[] = [];
  const walk = (v: unknown) => { if (typeof v === 'string') out.push(v); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
  walk(item);
  return out.join(' \n').toLowerCase();
}

export type { ContentType, Field } from './schema.ts';
