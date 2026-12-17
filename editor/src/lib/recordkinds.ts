// What a mod's item counts as when a change row, a picker or a check names it. Most items count as their own type (a
// "decision" item is a decision). A new record made with "New record" (types/recordedit.ts, mode "new") is a record of
// the database file its template comes from: a copy of a game journal entry is a journal entry, of a game character a
// character, and it is offered and accepted wherever a mod item of that kind is ("Add journal entry", "Joins the
// conversation", a speaker, …).
//
// FILE_TYPE is the one map from a database file to the type of the mod's items that make records of it. A file with no
// type of its own (a tutorial panel, a map segment) counts as "record:<file>", which the kinds of luafns.ts accept
// through their files (typesOfFiles).

/** The database file → the type of the mod's items that make a record of that file. */
export const FILE_TYPE: Record<string, string> = {
  JournalEntryData: 'journal',
  DecisionData: 'decision',
  CharacterData: 'character',
  CollectionItemData: 'collection',
  NewsData: 'news',
  ReportData: 'report',
  BillData: 'bill',
  DecreeData: 'decree',
  CodexEntryData: 'codex',
  MapTokenData: 'mapplace',
  TokenStatusEffectData: 'mapstatus',
  PagedDecisionPanelData: 'choicepanel',
  AssignmentPanelData: 'assignment',
  ConditionalInstructionData: 'routine',
  HUDStatData: 'hudstat',
  HUDTextStatData: 'hudstat',
  WarObjectiveData: 'objective',
  ConnectionData: 'cabinet',
  ConnectionPositionData: 'govpost',
  TutorialPanelData: 'helppanel',
};

interface ItemLike { type: string; mode?: unknown; file?: unknown }

/** The database file of a new record made from a game record, or undefined for any other item. */
export const newRecordFile = (i: ItemLike): string | undefined =>
  i.type === 'recordedit' && i.mode === 'new' && typeof i.file === 'string' && i.file ? i.file : undefined;

/** The type a file's records count as. */
export const fileType = (file: string) => FILE_TYPE[file] ?? `record:${file}`;

/** The type an item counts as: its own, or for a new record, the type of its file's records. */
export function itemType(i: ItemLike): string {
  const f = newRecordFile(i);
  return f ? fileType(f) : i.type;
}

/** The types of the mod's items that make records of these files. */
export const typesOfFiles = (files: string[]) => [...new Set(files.map(fileType))];

/** Whether an item counts as one of these types, or makes a record of one of these files. */
export const itemIs = (i: ItemLike, types: string[], files: string[] = []) =>
  types.includes(itemType(i)) || typesOfFiles(files).includes(itemType(i));
