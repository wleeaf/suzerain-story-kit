// The records index: every record of every database file of the game, one file per story, that the runtime writes next to
// game-index.json from the player's own game (StoryMods/records-<story>.json; runtime/RecordsIndex.cs). The "Game
// record" type (types/recordedit.ts) reads it to show any record of the game with its fields, to fingerprint what a
// writer changes, and to clone a record as the template of a new one. It stays on the player's computer and in this
// browser; nothing of it is copied into a mod but fingerprints, names, and what the writer typed.
import { fpValue } from './fingerprint.ts';

/** A field's kind (RecordsIndex): object, list (of objects), strings, numbers, text, string, rule, lua, variable,
 *  variables, image, int, number, bool, packs, ref:File, refs:File, enum:Name, flow, color. */
export type FieldKind = string;
export interface RxFileEntry { file: string; fields: Record<string, FieldKind>; records: Record<string, any>[] }
export interface RxFile { stamp: string; format: number; pack: string; enums: Record<string, string[]>; files: RxFileEntry[] }

export const RX_PREFIX = 'records-';
export const isRecordsIndex = (name: string) => name.startsWith(RX_PREFIX) && name.endsWith('.json');

/** The records indexes the editor has, by story (filled by the Setup page, at start, and in the build worker; not
 *  reactive, see rxState in state.svelte.ts). */
export const rxFiles: Record<string, RxFile> = {};
export const rxOf = (pack: string): RxFile | null => rxFiles[pack] ?? null;

export function checkRx(v: any): RxFile {
  if (!v || typeof v !== 'object' || typeof v.pack !== 'string' || !Array.isArray(v.files) || typeof v.stamp !== 'string')
    throw new Error('That file isn’t a records index. Pick the files called records-….json in the StoryMods folder.');
  if (!v.enums || typeof v.enums !== 'object') v.enums = {};
  return v as RxFile;
}

const byName = new WeakMap<object[], Map<string, Record<string, any>>>();
export function rxEntry(rx: RxFile | null | undefined, file: string): RxFileEntry | undefined {
  return rx?.files.find(f => f.file === file);
}
/** A record of a file, by its internal name. */
export function rxRecord(rx: RxFile | null | undefined, file: string, name: string): Record<string, any> | undefined {
  const e = rxEntry(rx, file);
  if (!e) return undefined;
  let m = byName.get(e.records);
  if (!m) { m = new Map(e.records.map(r => [String(r.NameInDatabase ?? ''), r])); byName.set(e.records, m); }
  return m.get(name);
}

/** A path with its list places as "*" (the form the index's "fields" use). */
export const pattern = (path: string) => path.split('.').map(p => /^\d+$/.test(p) ? '*' : p).join('.');
/** The kind of a field at a path of a record of a file ('' when the index doesn't know it). */
export function kindOf(e: RxFileEntry | undefined, path: string): FieldKind {
  return e?.fields[pattern(path)] ?? '';
}
/** A value of a record at a dotted path (a number picks an element of a list). */
export function valueAt(rec: unknown, path: string): unknown {
  let cur: any = rec;
  for (const p of path.split('.')) {
    if (cur == null) return undefined;
    cur = Array.isArray(cur) ? (/^\d+$/.test(p) ? cur[Number(p)] : undefined) : typeof cur === 'object' ? cur[p] : undefined;
  }
  return cur;
}
/** The fingerprint of a record's value at a path, as the runtime's "$expect" reads it. */
export const fpAt = (rec: unknown, path: string) => fpValue(valueAt(rec, path) ?? null);
/** Whether a path goes through a list (an element picked by its place). */
export const throughList = (path: string) => path.split('.').some(p => /^\d+$/.test(p));
/** The path of the last list element on a path ("A.Options.2.Condition" → "A.Options.2"), or ''. */
export function elementPath(path: string): string {
  const parts = path.split('.');
  for (let i = parts.length - 1; i >= 0; i--) if (/^\d+$/.test(parts[i])) return parts.slice(0, i + 1).join('.');
  return '';
}

/** What the game's record files are called in plain words (the ones a writer meets most; others are spelled out). */
export const FILE_NAMES: Record<string, string> = {
  AdvisorsPageData: 'Advisors page', AnalyticsEventData: 'Analytics event', ArchetypeData: 'Archetype', AssignmentEntryData: 'Assignment desk',
  AssignmentPanelData: 'Assignment panel', BillData: 'Bill', CarouselChoiceOptionData: 'Choice page option', CarouselChoicePageData: 'Choice page',
  CharacterCustomizationOptionData: 'Portrait option', CharacterCustomizationPanelData: 'Portrait builder', CharacterCustomizationTypeData: 'Portrait part',
  CharacterData: 'Character', CharacterDetailsPanelData: 'Biography panel', CharacterDetailsSectionData: 'Biography section', CodexCategoryData: 'Codex category',
  CodexEntryData: 'Codex entry', CodexTopicData: 'Codex topic', CollectionItemData: 'Keepsake', CompassCharacterData: 'Compass character',
  CompassCharacterGroupData: 'Compass group', CompassConfigurationData: 'Compass settings', CompassData: 'Compass', CompassTitleData: 'Compass title',
  CompositionData: 'Composition', CompositionPageData: 'Composition page', ConditionalAchievementData: 'Achievement rule',
  ConditionalInstructionData: 'Conditional instruction', ConditionalTokenStatusEffectGroupData: 'Map status group', ConnectionData: 'Connection (person)',
  ConnectionPositionData: 'Connection post', ConnectionsPanelData: 'Connections panel', ConversationData: 'Conversation', CountryDetailsDemographicData: 'Demographic',
  CountryDetailsPanelData: 'Country details panel', DLCCollectionItemData: 'DLC keepsake', DecisionData: 'Decision', DecreeApprovalCharacterData: 'Councillor',
  DecreeApprovalData: 'Councillor reaction', DecreeData: 'Decree', FactionData: 'Faction', FactionsPageData: 'Factions page', GraphPanelData: 'Graph panel',
  HUDPanelData: 'Top bar', HUDPeriodicStatModifierData: 'Top-bar amount line', HUDPortraitStatData: 'Portrait meter', HUDStatData: 'Top-bar amount',
  HUDTextStatData: 'Top-bar rating', JournalEntryData: 'Journal entry', MapLayerData: 'Map layer', MapSegmentData: 'Map segment', MapTokenData: 'Map place',
  MultipleChoiceOptionData: 'Multiple-choice option', MultipleChoicePageData: 'Multiple-choice page', NarrationData: 'Narration event',
  NewsCategoryData: 'Newspaper', NewsData: 'News article', OneTimeDecreesPanelData: 'One-time decrees panel', OperationData: 'War operation',
  PagedDecisionPanelData: 'Paged choice panel', PolicyData: 'Policy', ReminderPanelData: 'Reminder panel', ReminderPanelSegmentData: 'Reminder row',
  ReportData: 'Report', ReusableDecreesPanelData: 'Decrees panel', SituationData: 'Situation', StoryPackDetails: 'Story details', SummaryData: 'Summary',
  SummarySegmentData: 'Summary segment', TimelineData: 'Timeline', TimelineElementData: 'Timeline entry', TokenStatusEffectData: 'Map place status',
  TooltipData: 'Tooltip', TutorialPageData: 'Help page', TutorialPanelData: 'Help panel', WarFragmentData: 'War phase', WarProductionPanelData: 'War production panel',
};
export const fileName = (file: string) => FILE_NAMES[file] ?? file.replace(/Data$/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2');

/** A record's title for lists: its title, name or text, shortened; '' when it has none. */
export function recordLabel(rec: Record<string, any> | undefined): string {
  if (!rec) return '';
  let found = '';
  const look = (o: any, keys: string[]) => { for (const k of keys) if (!found && typeof o?.[k] === 'string' && o[k].trim()) found = o[k]; };
  for (const [k, v] of Object.entries(rec)) if (k.endsWith('Properties') && v && typeof v === 'object') look(v, ['Title', 'CharacterName', 'Name', 'HubTitle']);
  for (const [k, v] of Object.entries(rec)) if (k.endsWith('Properties') && v && typeof v === 'object') look(v, ['Description', 'Text']);
  const one = found.replace(/\{[^}]*\}/g, '…').replace(/\s+/g, ' ').trim();
  return one.length > 70 ? one.slice(0, 68) + '…' : one;
}

/** A field's name in plain words: its last part, spaced ("IsVetoDisabledCondition" → "Is veto disabled condition"),
 *  with the element's place for list paths ("Options 3 › Condition"). */
export function fieldLabel(path: string): string {
  const words = (s: string) => s.replace(/Properties$/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');
  const parts = path.split('.');
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    if (i === 0 && parts.length > 1 && parts[0].endsWith('Properties')) continue;
    if (/^\d+$/.test(parts[i])) { out[out.length - 1] = `${out[out.length - 1] ?? ''} ${Number(parts[i]) + 1}`; continue; }
    out.push(words(parts[i]));
  }
  const s = out.join(' › ') || words(parts[0]);
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase().replace(/ › (.)/g, (_m, c) => ' › ' + c.toUpperCase());
}

/** The kinds a writer can change in place with a typed value. */
export const SCALAR = new Set(['text', 'string', 'rule', 'lua', 'variable', 'image', 'int', 'number', 'bool', 'flow', 'color']);
export const isScalar = (k: FieldKind) => SCALAR.has(k) || k.startsWith('ref:') || k.startsWith('enum:');
export const isList = (k: FieldKind) => k === 'list' || k === 'strings' || k === 'numbers' || k === 'variables' || k === 'packs' || k.startsWith('refs:');

/** The concrete fields of a record (list elements by place), with their kinds, in the record's order: what the record
 *  form lists. Groups (objects) are left out; their fields come with their full paths. */
export function fieldsOf(e: RxFileEntry | undefined, rec: Record<string, any> | undefined): { path: string; kind: FieldKind; value: unknown }[] {
  const out: { path: string; kind: FieldKind; value: unknown }[] = [];
  if (!rec) return out;
  const walk = (v: unknown, path: string) => {
    const k = path ? kindOf(e, path) || guessKind(v) : '';
    if (path && k !== 'object') out.push({ path, kind: k, value: v });
    if (k === 'list' && Array.isArray(v)) v.forEach((x, i) => { if (x && typeof x === 'object' && !Array.isArray(x)) for (const [kk, vv] of Object.entries(x)) walk(vv, `${path}.${i}.${kk}`); });
    else if ((k === 'object' || !path) && v && typeof v === 'object' && !Array.isArray(v)) for (const [kk, vv] of Object.entries(v)) walk(vv, path ? `${path}.${kk}` : kk);
  };
  walk(rec, '');
  return out;
}
function guessKind(v: unknown): FieldKind {
  if (typeof v === 'boolean') return 'bool';
  if (typeof v === 'number') return Number.isInteger(v) ? 'int' : 'number';
  if (Array.isArray(v)) return v.some(x => x && typeof x === 'object') ? 'list' : 'strings';
  if (v && typeof v === 'object') return 'object';
  return 'string';
}

/** A new element for a list of objects, shaped like the list's first one, with nothing of the game's in it: texts
 *  empty, numbers 0, yes/no no, lists empty. */
export function blankLike(v: unknown): unknown {
  if (typeof v === 'string') return '';
  if (typeof v === 'number') return 0;
  if (typeof v === 'boolean') return false;
  if (Array.isArray(v)) return [];
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, blankLike(x)]));
  return null;
}

/** The files a reference field names records of ("ref:A" or "refs:A, B": a field that may name either). */
export const refFiles = (k: FieldKind): string[] => k.startsWith('ref:') || k.startsWith('refs:') ? k.slice(k.indexOf(':') + 1).split(/,\s*/).filter(Boolean) : [];
/** Whether a story has a record of that name in any of the files. */
export const hasRecord = (rx: RxFile | null | undefined, files: string[], name: string) => files.some(f => !!rxRecord(rx, f, name));

/** The records of a story that name a record (through a ref or refs field): what may break when it is removed. */
export function referencesTo(rx: RxFile | null | undefined, file: string, name: string): { file: string; name: string; path: string }[] {
  const out: { file: string; name: string; path: string }[] = [];
  if (!rx) return out;
  for (const e of rx.files) {
    const paths = Object.entries(e.fields).filter(([, k]) => refFiles(k).includes(file)).map(([p]) => p);
    if (!paths.length) continue;
    for (const r of e.records) for (const p of paths) {
      const hit = (v: unknown, parts: string[]): boolean => {
        if (!parts.length) return v === name || (Array.isArray(v) && v.includes(name));
        if (v == null) return false;
        if (parts[0] === '*') return Array.isArray(v) && v.some(x => hit(x, parts.slice(1)));
        return typeof v === 'object' && hit((v as any)[parts[0]], parts.slice(1));
      };
      if (hit(r, p.split('.'))) { out.push({ file: e.file, name: String(r.NameInDatabase ?? ''), path: p }); break; }
    }
  }
  return out;
}

// ---- Kept in this browser (IndexedDB, next to the dialogue indexes). Not reactive: the files are large. ----

function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open('modkit-records', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('rx');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db();
  return new Promise<T>((res, rej) => {
    const t = d.transaction('rx', mode);
    const req = f(t.objectStore('rx'));
    t.oncomplete = () => res(req.result as T);
    t.onabort = t.onerror = () => rej(t.error ?? req.error);
  }).finally(() => d.close());
}
export const saveRx = (rx: RxFile) => tx('readwrite', s => s.put(rx, rx.pack));
export const loadAllRx = () => tx<RxFile[]>('readonly', s => s.getAll()).then(l => (l ?? []).filter(x => x && typeof x.pack === 'string'));
