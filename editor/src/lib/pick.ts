// Finding things in a picker's list without knowing their names (Typeahead, VarPicker). A list of thousands (the game's
// 17,000 values, its characters, places, conversations) is browsed by groups and searched by plain words: every word
// typed must be found in the option's name, internal name, description or groups, in any order.

export interface PickOption {
  value: string; label?: string; detail?: string;
  /** shown in small print instead of the value */
  code?: string;
  /** Where it is found when browsing: a facet ("Kind", "Character", "Turn") and its group or groups in it. */
  groups?: Record<string, string | string[]>;
  /** One of the commonly used ones, offered first while the box is empty. */
  common?: boolean;
}

/** A group of a facet, and how many options it holds. */
export interface Group { facet: string; name: string; count: number }
export interface Facet { name: string; groups: Group[] }

/** "Relations_HugoToras2" -> "relations hugo toras 2": the words of an internal name. */
export function nameWords(s: string): string {
  return s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2').replace(/(\d)([A-Za-z])/g, '$1 $2')
    .replace(/[_.\-/›·,:;()]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"');

const groupList = (v: string | string[] | undefined): string[] => v === undefined ? [] : Array.isArray(v) ? v : [v];

interface Prepared {
  /** each option's name text (label, value, code, the words of the value) and everything else it can be found by */
  name: string[]; rest: string[];
  /** the options' groups: the given ones, or ones worked out from their descriptions when none has any */
  groups: Record<string, string[]>[];
  facets: Facet[];
}
const prepared = new WeakMap<PickOption[], Prepared>();

/**
 * Groups for a list that brings none: the first part of each option's description ("Turn 3, step 2" -> "Turn 3",
 * "Tokens › Cities", "Conversation"), when that splits a long list into a handful of real groups.
 */
export function autoGroups(options: PickOption[]): Record<string, string[]>[] | null {
  if (options.length < 40 || options.some(o => o.groups)) return null;
  const keys = options.map(o => (o.detail ?? '').split(' · ')[0].replace(/,\s*step \d+$/i, '').trim());
  const counts = new Map<string, number>();
  for (const k of keys) if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  const most = Math.max(0, ...counts.values());
  if (counts.size < 2 || counts.size > 40 || most > options.length * 0.9 || [...counts.values()].filter(n => n > 1).length < 2) return null;
  return keys.map((k): Record<string, string[]> => (k ? { Group: [k] } : {}));
}

/** Groups that lead their facet, in this order. */
const LEAD = ['This story', 'Key numbers', 'Your memory', 'Authority, Budget, Energy', 'Relationships', 'Decrees signed', 'War facts', 'Personality and leaning'];

/** Natural order for groups that are steps in time ("Prologue", "Turn 2", "Turn 10", "Epilogue"); others by size. */
function timeRank(name: string): number | null {
  if (/^prologue/i.test(name)) return 0;
  if (/^epilogue|^ending/i.test(name)) return 1000;
  const m = /^(?:turn|chapter)\s+(\d+)/i.exec(name);
  return m ? Number(m[1]) : null;
}

export function prepare(options: PickOption[]): Prepared {
  let p = prepared.get(options);
  if (p) return p;
  const auto = autoGroups(options);
  const groups = options.map((o, i) => {
    if (auto) return auto[i];
    const g: Record<string, string[]> = {};
    for (const [f, v] of Object.entries(o.groups ?? {})) { const l = groupList(v).filter(Boolean); if (l.length) g[f] = l; }
    return g;
  });
  const name = options.map(o => fold(`${o.label ?? ''} ${o.value} ${o.code ?? ''} ${nameWords(o.code ?? o.value)}`));
  const rest = options.map((o, i) => fold(`${o.detail ?? ''} ${Object.values(groups[i]).flat().join(' ')}`));
  const counts = new Map<string, Map<string, number>>();
  const seen = new Set<string>();
  options.forEach((o, i) => {
    if (seen.has(o.value)) return;
    seen.add(o.value);
    for (const [f, l] of Object.entries(groups[i])) {
      let m = counts.get(f);
      if (!m) counts.set(f, (m = new Map()));
      for (const g of new Set(l)) m.set(g, (m.get(g) ?? 0) + 1);
    }
  });
  const facets: Facet[] = [];
  for (const [f, m] of counts) {
    if (m.size < 2) continue; // one group is no way to browse
    const gs = [...m].map(([name, count]) => ({ facet: f, name, count }));
    const timedN = gs.filter(g => timeRank(g.name) !== null).length;
    const timed = timedN * 2 >= gs.length && gs.every(g => timeRank(g.name) !== null || g.count <= 2);
    // the kinds a writer reaches for most come first, whatever their size; "Other" last
    const lead = (g: Group) => { const i = LEAD.indexOf(g.name); return i >= 0 ? i - LEAD.length : g.name === 'Other' ? 1 : 0; };
    gs.sort(timed ? (a, b) => (timeRank(a.name) ?? 500) - (timeRank(b.name) ?? 500) || a.name.localeCompare(b.name, 'en', { numeric: true })
                  : (a, b) => lead(a) - lead(b) || b.count - a.count || a.name.localeCompare(b.name, 'en', { numeric: true }));
    facets.push({ name: f, groups: gs });
  }
  p = { name, rest, groups, facets };
  prepared.set(options, p);
  return p;
}

/** The facets of a list, each with its groups (largest first, or in time order); facets with a single group are left out. */
export const facetsOf = (options: PickOption[]): Facet[] => prepare(options).facets;

export interface Scope { facet: string; group: string }

/**
 * The options that match a search, in a group or in the whole list: every word typed must be found, in any order, in
 * the option's name, its internal name (split into words: "relations hugo" finds Relations_Hugo), its description or
 * its groups. Names that start with what is typed come first, then the ones whose names hold every word, then the
 * ones found by their description. Each value is listed once.
 */
export function searchOptions(options: PickOption[], query: string, scope?: Scope | null): PickOption[] {
  const p = prepare(options);
  const q = fold(query.trim());
  const words = q.split(/\s+/).filter(Boolean);
  const seen = new Set<string>();
  // 0: the name starts with what is typed; 1: the name holds it as a phrase; 2: the name holds every word; 3: found by
  // its description or groups. In each, the commonly used ones first.
  const tiers: PickOption[][][] = [0, 1, 2, 3].map(() => [[], []]);
  options.forEach((o, i) => {
    if (seen.has(o.value)) return;
    if (scope && !(p.groups[i][scope.facet] ?? []).includes(scope.group)) return;
    if (!words.length) { seen.add(o.value); tiers[1][o.common ? 0 : 1].push(o); return; }
    const n = p.name[i];
    let inName = true;
    for (const w of words) if (!n.includes(w)) { inName = false; if (!p.rest[i].includes(w)) return; }
    seen.add(o.value);
    const lab = fold(o.label ?? o.value);
    const tier = !inName ? 3 : lab.startsWith(q) || fold(o.value).startsWith(q) ? 0 : ` ${nameWords(o.label ?? o.value)}`.includes(' ' + words.join(' ')) ? 1 : 2;
    tiers[tier][o.common ? 0 : 1].push(o);
  });
  return tiers.flat(2);
}

/** The groups whose names hold every word typed ("hugo" -> Character: Hugo Toras), for a search to offer them too. */
export function groupsMatching(options: PickOption[], query: string, most = 6): Group[] {
  const words = fold(query.trim()).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out: Group[] = [];
  for (const f of facetsOf(options)) for (const g of f.groups) {
    const n = fold(`${g.name} ${nameWords(g.name)}`);
    if (words.every(w => n.includes(w))) out.push(g);
  }
  return out.sort((a, b) => b.count - a.count).slice(0, most);
}

/** The commonly used options, each once, in the list's order. */
export function commonOf(options: PickOption[]): PickOption[] {
  const seen = new Set<string>();
  return options.filter(o => o.common && !seen.has(o.value) && !!seen.add(o.value));
}

// ---------- the game's values, by what their internal names say ----------

/** The kinds of the game's values, by the first word of their names (RiziaDLC.News_Turn03_… is a newspaper article's). */
const KINDS: [RegExp, string][] = [
  [/^(news|newspaper)$/, 'Newspaper articles'],
  [/^journal$/, 'Journal entries'],
  [/^(reports?|countryreports?|factionreports?|feedback)$/, 'Reports'],
  [/^codex$/, 'Codex entries'],
  [/^(policy|enable|disable)$/, 'Policies'],
  [/^(royaldecrees|rd|decree|decrees|bill|bills|presidentialpower)$/, 'Decrees and bills'],
  [/^decision$/, 'Decisions'],
  [/^situation$/, 'Situations'],
  [/^(relations?|trust|romance)$/, 'Relationships'],
  [/^(resources|authority|budget|energy|governmentbudget|personalwealth)$/, 'Authority, Budget, Energy'],
  [/^(war|army|military|operation)$/, 'War and army'],
  [/^(diplomacy|countryrelation|arbitration)$/, 'Diplomacy'],
  [/^(country|unrest|economy|economyaction|faction)$/, 'The country'],
  [/^(personalvalue|leaningvalue|leaning|identity|stress)$/, 'Personality and leaning'],
  [/^(epilogue|ending|endings)$/, 'Endings'],
  [/^(turn\d+|prologue|d\d+)$/, 'Choices in a turn'],
  [/^(collectionitem|maplayer|title|ui)$/, 'Map, titles and collection'],
];
export function valueKind(short: string): string {
  const first = (short.split(/[_.]/)[0] ?? '').toLowerCase();
  for (const [re, k] of KINDS) if (re.test(first)) return k;
  if (/_modifier_/i.test(short)) return 'Authority, Budget, Energy';
  return 'Other';
}

/** The turn a value's name mentions ("Turn05_…", "News_Turn9_…"), or the prologue or the epilogue. */
export function valueTurn(short: string): string | undefined {
  const m = /(?:^|_)Turn_?0*(\d{1,2})(?=_|$|[A-Z])/.exec(short);
  if (m) return `Turn ${Number(m[1])}`;
  if (/(?:^|_)Prologue/i.test(short)) return 'Prologue';
  if (/(?:^|_)(Epilogue|Ending)/i.test(short)) return 'Epilogue';
  return undefined;
}

/** The words of an internal name as written: "Relations_Lucita_Romance" -> Relations, Lucita, Romance; "TrustedHugo" -> Trusted, Hugo. */
export const nameTokens = (s: string) => s.split(/[_.\d]+|(?<=[a-z])(?=[A-Z])/).filter(Boolean);

/** What the game's records are named after: News_X is the newspaper article X, Reports_X the report X, … */
export const RECORD_OF: Record<string, [file: string, what: string]> = {
  News: ['NewsData', 'newspaper article'], Reports: ['ReportData', 'report'], Report: ['ReportData', 'report'],
  Codex: ['CodexEntryData', 'codex entry'], Policy: ['PolicyData', 'policy'], Situation: ['SituationData', 'situation'],
  Decision: ['DecisionData', 'decision'],
};

export interface ValueContext {
  /** a first name, nickname or rare family name as it appears in internal names -> the character's full name */
  people: Map<string, string>;
  /** a place's one-word name -> its full name */
  places: Map<string, string>;
  /** a game file -> its records' titles by name */
  titles: Map<string, Map<string, string>>;
}

/** Browsing groups and a plain description for one of the game's values, from its internal name. */
export function gameValueInfo(name: string, type: string, description: string, ctx: ValueContext): { groups: Record<string, string[]>; describe: string; person?: string } {
  const short = name.includes('.') ? name.slice(name.indexOf('.') + 1) : name;
  const kind = valueKind(short);
  const tokens = nameTokens(short);
  const people = [...new Set(tokens.map(t => ctx.people.get(t)).filter((x): x is string => !!x))];
  const places = [...new Set(tokens.map(t => ctx.places.get(t)).filter((x): x is string => !!x))];
  const turn = valueTurn(short);
  const groups: Record<string, string[]> = { Kind: [kind] };
  if (people.length) groups.Character = people;
  if (places.length) groups.Place = places;
  if (turn) groups.Turn = [turn];
  let describe = description;
  if (!describe) {
    const first = short.split('_')[0];
    const rec = RECORD_OF[first];
    const title = rec && ctx.titles.get(rec[0])?.get(short.slice(first.length + 1));
    if (title) describe = type === 'Boolean' ? `Yes when the ${rec[1]} “${title}” is on` : `About the ${rec[1]} “${title}”`;
    else if (/^Relations?_/.test(short) && people.length && type === 'Integer') describe = `How much ${people[0]} likes and trusts you`;
    else if (/_Modifier_/.test(short)) describe = `A line of the ${short.split('_')[0]} total: ${short.split('_Modifier_')[1].replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2')}`;
  }
  return { groups, describe, person: /^Relations?_/.test(short) && type === 'Integer' ? people[0] : undefined };
}

/** Words of characters' names that point to them in internal names: first names and nicknames always, family names
 *  only when one character of the list has them. Short or common words (Boy, King, …) are left out. */
export function peopleTokens(people: { title: string; also?: string[] }[]): Map<string, string> {
  const SKIP = new Set(['The', 'Boy', 'Girl', 'King', 'Queen', 'Player', 'Narrator', 'Man', 'Woman', 'Old', 'Young', 'Von', 'Van', 'Del', 'Dog', 'Fort', 'Free', 'Republic', 'Kingdom', 'Grand', 'Duchy', 'City', 'Cities']);
  const out = new Map<string, string>(), family = new Map<string, Set<string>>();
  const ok = (w: string) => /^[A-Z][a-z]{2,}$/.test(w) && !SKIP.has(w);
  for (const p of people) {
    const shown = p.title.replace(/\s*\(.*?\)\s*/g, ' ').trim();
    const nick = [...shown.matchAll(/["“]([^"”]+)["”]/g)].map(m => m[1]);
    const words = shown.replace(/["“][^"”]+["”]/g, ' ').split(/[\s\-.]+/).filter(ok);
    // other names it goes by: a nickname in quotes, or a word of another record's name that isn't in the title (Rusty)
    const own = new Set(shown.split(/[\s\-."“”]+/));
    for (const a of [...nick, ...(p.also ?? []).filter(w => !own.has(w))]) if (ok(a) && !out.has(a)) out.set(a, shown);
    if (!words.length) continue;
    if (!out.has(words[0])) out.set(words[0], shown);
    for (const w of words.slice(1)) { const s = family.get(w) ?? new Set(); s.add(shown); family.set(w, s); }
  }
  for (const [w, s] of family) if (s.size === 1 && !out.has(w)) out.set(w, [...s][0]);
  return out;
}
