// Every Lua function the game has (the game index's luaFunctions, 147 in Suzerain 4.0), as the editor offers it:
//   - "row": an action (or a test) with its own plain name in the "+ Add an action" list;
//   - "generic": reachable through "Call a game function", by its plain name too;
//   - "stub": its body is empty in 4.0 (one shared 3-byte body): never offered, and a warning names what to use;
//   - "ui": the game's own screens call it (the prologue's end, the archetype pick …), not story data;
//   - "platform": Steam achievements, rich presence, analytics: not for mods;
//   - "quest": the Veins quest framework, which has no data in any story.
// Each parameter has a kind, which says what a picker offers (the game's characters, map places, statuses …, and the
// mod's own items of that kind) and how the value is written in Lua (in quotes, a number, true or false).
//
// The kind of each parameter is read off the game's own calls (every call in the three stories' data, with the
// records its values name), and off the game's code where the stories never call a function.
import { imageKey } from './images.ts';
import { audioOptions } from './audio.ts';
import { itemIs } from './recordkinds.ts';
import { modCharacters } from './ids.ts';
import type { GameIndex, IndexEntity } from './gameindex.ts';
import type { Mod } from './model.ts';

export type Lua = 's' | 'n' | 'b';
export interface Opt { value: string; label?: string; detail?: string }

/** What a parameter names. */
export type ParamKind =
  | 'character' | 'place' | 'city' | 'country' | 'status' | 'countryStatus' | 'progress'
  | 'connPage' | 'position' | 'connection' | 'compPage' | 'composition'
  | 'decree' | 'routine' | 'codex' | 'collection' | 'journal' | 'conversation' | 'narration' | 'bill' | 'warFragment'
  | 'assignmentPanel' | 'tutorialPanel' | 'decreePanel' | 'mapSegment' | 'hudSlot' | 'customization' | 'demographic'
  | 'relationship' | 'government' | 'tile' | 'warStatus' | 'unitType' | 'allegiance' | 'objective' | 'warCity'
  | 'mapMusic' | 'prologueImage' | 'variable' | 'story'
  | 'text' | 'number' | 'bool';

interface KindDef {
  lua: Lua;
  /** What it is called in a problem ("a character"). */
  noun: string;
  /** The game's records it names (entity files of the game index); a name in none of them, and not the mod's own
   *  item of `mod` types, is a red problem when `strict`. */
  files?: string[];
  mod?: string[];
  strict?: boolean;
}
export const KINDS: Record<ParamKind, KindDef> = {
  character: { lua: 's', noun: 'a character', files: ['CharacterData'], mod: ['character'], strict: true },
  place: { lua: 's', noun: 'a map place', files: ['MapTokenData'], mod: ['mapplace'], strict: true },
  city: { lua: 's', noun: 'a city on the map', files: ['MapTokenData'], mod: ['mapplace'], strict: true },
  country: { lua: 's', noun: 'a country on the map', files: ['MapTokenData'], mod: ['mapplace'], strict: true },
  status: { lua: 's', noun: 'a map place status', files: ['TokenStatusEffectData'], mod: ['mapstatus'], strict: true },
  countryStatus: { lua: 's', noun: 'a status of the player’s country', files: ['TokenStatusEffectData'], mod: ['mapstatus'], strict: true },
  progress: { lua: 's', noun: 'a status with a progress bar', files: ['TokenStatusEffectData'], mod: ['mapstatus'], strict: true },
  connPage: { lua: 's', noun: 'a page of the government panel', files: ['AdvisorsPageData', 'FactionsPageData', 'CompositionPageData'], strict: true },
  position: { lua: 's', noun: 'a position', files: ['ConnectionPositionData'], strict: true },
  connection: { lua: 's', noun: 'a person of the government panel', files: ['ConnectionData'], strict: true },
  compPage: { lua: 's', noun: 'a chamber page', files: ['CompositionPageData'], strict: true },
  composition: { lua: 's', noun: 'a chamber make-up', files: ['CompositionData'], strict: true },
  decree: { lua: 's', noun: 'a decree', files: ['DecreeData'], mod: ['decree'], strict: true },
  routine: { lua: 's', noun: 'a routine (conditional instruction)', files: ['ConditionalInstructionData'], mod: ['routine', 'facts', 'lasting'], strict: false },
  codex: { lua: 's', noun: 'a codex entry', files: ['CodexEntryData'], mod: ['codex'], strict: true },
  collection: { lua: 's', noun: 'a keepsake (collection item)', files: ['CollectionItemData'], mod: ['collection'], strict: true },
  journal: { lua: 's', noun: 'a journal entry', files: ['JournalEntryData'], mod: ['journal'], strict: true },
  conversation: { lua: 's', noun: 'a conversation', files: ['ConversationData'], strict: true },
  narration: { lua: 's', noun: 'a narration event', files: ['NarrationData'], strict: true },
  bill: { lua: 's', noun: 'a bill', files: ['BillData'], mod: ['bill'], strict: true },
  warFragment: { lua: 's', noun: 'a war phase', files: ['WarFragmentData'], strict: false },
  assignmentPanel: { lua: 's', noun: 'an assignment panel', files: ['AssignmentPanelData'], mod: ['assignment'], strict: true },
  tutorialPanel: { lua: 's', noun: 'a tutorial panel', files: ['TutorialPanelData'], strict: true },
  decreePanel: { lua: 's', noun: 'a one-time decree panel', files: ['OneTimeDecreesPanelData'], strict: true },
  mapSegment: { lua: 's', noun: 'a map segment', files: ['MapSegmentData'], strict: true },
  hudSlot: { lua: 's', noun: 'a top-bar stat', files: ['HUDStatData', 'HUDTextStatData', 'HUDPortraitStatData'], mod: ['hudstat'], strict: false },
  customization: { lua: 's', noun: 'a portrait part', files: ['CharacterCustomizationTypeData'], strict: true },
  demographic: { lua: 's', noun: 'a demographics table', files: ['CountryDetailsDemographicData'], strict: true },
  relationship: { lua: 's', noun: 'a relationship', strict: false },
  government: { lua: 's', noun: 'a form of government', strict: false },
  tile: { lua: 's', noun: 'a war map tile', strict: false },
  warStatus: { lua: 's', noun: 'a war unit effect', strict: false },
  unitType: { lua: 's', noun: 'a war unit type', strict: false },
  allegiance: { lua: 's', noun: 'a side', strict: false },
  objective: { lua: 's', noun: 'a war objective', mod: ['objective'], strict: false },
  warCity: { lua: 's', noun: 'a war map city', strict: false },
  mapMusic: { lua: 's', noun: 'map music', strict: false },
  prologueImage: { lua: 's', noun: 'a prologue picture', strict: false },
  variable: { lua: 's', noun: 'a memory item', strict: false },
  story: { lua: 's', noun: 'a story', strict: false },
  text: { lua: 's', noun: 'a text', strict: false },
  number: { lua: 'n', noun: 'a number', strict: false },
  bool: { lua: 'b', noun: 'yes or no', strict: false },
};

/** The relationships the map's info panel shows (UpdateCountryRelationship). */
export const RELATIONSHIPS: [string, string][] = [['Allied', 'Allied'], ['Friendly', 'Friendly'], ['Neutral', 'Neutral'], ['Unfriendly', 'Unfriendly'], ['Hostile', 'Hostile'], ['AtWar', 'At war']];
/** Forms of government the game's own data writes (free text: the info panel shows it as written). */
const GOVERNMENTS = ['Absolute Monarchy', 'Constitutional Monarchy', 'Theocratic Monarchy', 'Presidential Republic', 'Parliamentary Republic', 'Religious Republic', 'Theocratic Republic'];
/** The war unit effects the game's data puts on tiles (named in the war's Unity assets, so not in any index). */
const WAR_STATUSES = ['Bombed', 'DecreasedAttack', 'DecreasedDefence', 'DepletedOrganization', 'IncreasedDefence', 'MovementLocked'];
const MAP_MUSIC = ['S_Map_Music_Tense', 'R_Map_Music_Tense'];

export type FnClass = 'row' | 'generic' | 'stub' | 'ui' | 'platform' | 'quest';
export interface Param { kind: ParamKind; label: string }
export interface FnSpec {
  cls: FnClass;
  /** Its plain name: a row's label ("Joins the conversation"), a test's ("holds a position"). */
  label: string;
  group: string;
  hint: string;
  params: Param[];
  /** Returns a value (a test for a rule): its Lua type. */
  returns?: 'bool' | 'number';
  /** For a stub: what to use instead. */
  instead?: string;
  /** Why it isn't offered (ui, platform, quest). */
  why?: string;
}

const P = (kind: ParamKind, label?: string): Param => ({ kind, label: label ?? KIND_LABEL[kind] });
const KIND_LABEL: Record<ParamKind, string> = {
  character: 'Character', place: 'Map place', city: 'City', country: 'Country', status: 'Status', countryStatus: 'Country status',
  progress: 'Status with a bar', connPage: 'Page', position: 'Position', connection: 'Person', compPage: 'Chamber', composition: 'Make-up',
  decree: 'Decree', routine: 'Routine', codex: 'Codex entry', collection: 'Keepsake', journal: 'Journal entry', conversation: 'Conversation',
  narration: 'Narration event', bill: 'Bill', warFragment: 'War phase', assignmentPanel: 'Panel', tutorialPanel: 'Tutorial', decreePanel: 'Decree panel',
  mapSegment: 'Map segment', hudSlot: 'Top-bar stat', customization: 'Portrait part', demographic: 'Table', relationship: 'Relationship',
  government: 'Government', tile: 'Tile', warStatus: 'Effect', unitType: 'Unit type', allegiance: 'Side', objective: 'Objective', warCity: 'City',
  mapMusic: 'Track', prologueImage: 'Picture', variable: 'Memory item', story: 'Story', text: 'Text', number: 'Number', bool: 'Yes or no',
};

const G = { scenes: 'Scenes and panels', people: 'People and government', map: 'Map places and statuses', info: 'City and country info',
  sound: 'Music, sound and camera', top: 'Top bar', memory: 'Memory', prologue: 'Prologue and epilogue', war: 'War', other: 'Other' };
const AT_END = 'It happens when the current scene ends.';
const row = (label: string, group: string, hint: string, params: Param[] = [], more: Partial<FnSpec> = {}): FnSpec => ({ cls: 'row', label, group, hint, params, ...more });
const gen = (label: string, group: string, hint: string, params: Param[] = [], more: Partial<FnSpec> = {}): FnSpec => ({ cls: 'generic', label, group, hint, params, ...more });
const stub = (instead: string): FnSpec => ({ cls: 'stub', label: '', group: '', hint: '', params: [], instead });
const ui = (why: string, params: Param[] = []): FnSpec => ({ cls: 'ui', label: '', group: '', hint: '', params, why });
const platform = (why: string, params: Param[] = []): FnSpec => ({ cls: 'platform', label: '', group: '', hint: '', params, why });
const quest = (params: Param[] = [], returns?: 'bool' | 'number'): FnSpec => ({ cls: 'quest', label: '', group: '', hint: '', params, returns, why: 'The Veins quest framework: no story has quests, so there is nothing to test.' });

/**
 * The catalog. The functions the editor already had rows for (EnableNews …, PlayMusic …; rules.ts ACTIONS and CUES)
 * keep them: they are "row" here, and their rows are rules.ts's own.
 */
export const FNS: Record<string, FnSpec> = {
  // --- the editor's older rows (rules.ts ACTIONS and CUES) ---
  EnableNews: row('Publish news article', G.scenes, '', [P('text', 'News article')]),
  EnableReport: row('Show report', G.scenes, '', [P('text', 'Report')]),
  EnableDecision: row('Offer decision', G.scenes, '', [P('text', 'Decision')]),
  ForceStartDecision: row('Start decision at once', G.scenes, '', [P('text', 'Decision')]),
  EnableBill: row('Send bill', G.scenes, '', [P('bill')]),
  ShowPagedDecisionsPanel: row('Open choice panel', G.scenes, '', [P('text', 'Panel')]),
  EnableCodexEntry: row('Unlock codex entry', G.scenes, '', [P('codex')]),
  EnableToken: row('Show map place', G.map, '', [P('place')]),
  DisableToken: row('Hide map place', G.map, '', [P('place')]),
  StartObjective: row('Start war objective', G.war, '', [P('objective')]),
  PlayMusic: row('Play music', G.sound, '', [P('text', 'Intro'), P('text', 'Loop')]),
  PlaySoundEffect: row('Play sound', G.sound, '', [P('text', 'Sound')]),
  StopMusic: row('Stop the music', G.sound, ''),
  LookAt: row('Camera looks at', G.sound, '', [P('place')]),
  LookAtModeOff: row('Camera back to the map', G.sound, ''),

  // --- scenes and panels ---
  EnableConversation: row('Offer conversation', G.scenes, 'It is added to the current step, on its place on the map. Its own “only if” rule no longer applies.', [P('conversation')]),
  ForceStartConversation: row('Start conversation at once', G.scenes, 'It opens right away. Use it outside conversations (a conversation’s “when it ends”, a decree, a map event): inside a running conversation it cuts that one off, so use “Offer conversation” there.', [P('conversation')]),
  EnableNarration: row('Offer narration event', G.scenes, 'It is added to the current step, on its place on the map.', [P('narration')]),
  ForceStartBill: row('Start bill at once', G.scenes, 'It opens right away, without waiting for the player.', [P('bill')]),
  ShowAssignmentPanel: row('Open assignment panel', G.scenes, 'It opens at once (The Neutral Lens: Send Correspondents).', [P('assignmentPanel')]),
  ShowOneTimeDecreesPanel: row('Open decree panel', G.scenes, 'It opens at once (Sordland: Presidential Decrees).', [P('decreePanel')]),
  SetupAndShowTutorialPanel: row('Open tutorial panel', G.scenes, 'Its pages open at once, over whatever the player is doing.', [P('tutorialPanel')]),
  EnableJournalEntry: row('Add journal entry', G.scenes, 'It is written in the journal from now on.', [P('journal')]),
  EvaluateConditionalInstruction: row('Run a routine now', G.scenes, 'Its rows are checked now, and the first that holds runs.', [P('routine')]),
  ScheduleConditionalInstruction: gen('Run a routine later', G.scenes, 'Its rows are checked at that turn and step.', [P('routine'), P('number', 'Turn'), P('number', 'Step')]),
  EvaluateCurrentStep: gen('Check the current step again', G.scenes, 'The scenes of the current step are checked again (what is on the map, by their rules).'),
  EnableWarFragment: gen('Offer war phase', G.war, 'It is added to the current step, on its place on the map.', [P('warFragment')]),
  Wait: row('Wait', G.scenes, 'The scene waits this many seconds before it goes on.', [P('number', 'Seconds')]),

  // --- people and government ---
  AddConversant: row('Joins the conversation', G.people, 'Their portrait joins the column of who is present.', [P('character')]),
  RemoveConversant: row('Leaves the conversation', G.people, 'Their portrait leaves the column of who is present.', [P('character')]),
  UpdateCharacterTitle: row('Change a character’s title', G.people, 'The title under their name, from now on.', [P('character'), P('text', 'New title')]),
  UpdateCharacterName: row('Rename a character', G.people, 'The name shown for them, from now on.', [P('character'), P('text', 'New name')]),
  AssignConnection: row('Put someone in a position', G.people, 'On the government panel. Leave the person empty to make the post vacant.', [P('connPage'), P('position'), P('connection')]),
  IsConnectionAssigned: row('Holds a position', G.people, 'Whether this person holds this position.', [P('connPage'), P('position'), P('connection')], { returns: 'bool' }),
  AssignComposition: row('Change a chamber’s make-up', G.people, 'The picture of the seats on the government panel.', [P('compPage'), P('composition')]),
  EnactDecree: row('Enact decree', G.people, 'It is enacted at once, as if the player had signed it.', [P('decree')]),
  SetCustomization: row('Change a portrait part', G.people, 'Picks this part’s option by its number in the list (0 is the first): the game uses it for Ilias’s stress.', [P('customization'), P('number', 'Option number')]),
  EnableCollectionItem: row('Give a keepsake', G.people, 'It joins the collection of keepsakes.', [P('collection')]),
  DisableCollectionItem: row('Take a keepsake away', G.people, 'It leaves the collection of keepsakes.', [P('collection')]),
  IsCollectionItemShowing: row('Keepsake is in the collection', G.people, 'Whether the keepsake is in the collection now.', [P('collection')], { returns: 'bool' }),
  GetUnlockedCollectionItemsCount: gen('Keepsakes collected in a story', G.people, 'How many keepsakes of that story the player has.', [P('story')], { returns: 'number' }),

  // --- map places and statuses ---
  AddTokenStatus: row('Add a status to a map place', G.map, AT_END, [P('place'), P('status')]),
  AddTokenStatusImmediately: row('Add a status to a map place at once', G.map, 'It shows right away.', [P('place'), P('status')]),
  RemoveTokenStatus: row('Remove a status from a map place', G.map, AT_END, [P('place'), P('status')]),
  RemoveTokenStatusImmediately: row('Remove a status from a map place at once', G.map, 'It goes right away.', [P('place'), P('status')]),
  AddTokenStatusAllCities: row('Add a status to every city', G.map, AT_END, [P('status')]),
  RemoveTokenStatusAllCities: row('Remove a status from every city', G.map, AT_END, [P('status')]),
  RemoveTokenStatusAllCitiesImmediately: gen('Remove a status from every city at once', G.map, 'It goes right away.', [P('status')]),
  AddPlayerCountryStatus: row('Add a status to the player’s country', G.map, 'Shown on the country details page.', [P('countryStatus')]),
  RemovePlayerCountryStatus: row('Remove a status from the player’s country', G.map, 'From the country details page.', [P('countryStatus')]),
  IsStatusInToken: row('Map place has a status', G.map, 'Whether the place has the status now.', [P('place'), P('status')], { returns: 'bool' }),
  IsStatusInPlayerCountry: row('Player’s country has a status', G.map, 'Whether the country details page lists it now.', [P('countryStatus')], { returns: 'bool' }),
  ScheduleProgress: row('Start a progress bar', G.map, 'The status’s bar fills over this many turns.', [P('progress'), P('number', 'Turns')]),
  UpdateProgress: row('Set a progress bar', G.map, 'The status’s bar, in percent (0 to 100).', [P('progress'), P('number', 'Percent')]),
  DelayScheduledProgress: row('Delay a progress bar', G.map, 'Its end moves this many turns later.', [P('progress'), P('number', 'Turns')]),
  EnableMapSegment: gen('Show a map segment', G.map, 'A clickable region of the map.', [P('mapSegment')]),
  DisableMapSegment: gen('Hide a map segment', G.map, 'A clickable region of the map.', [P('mapSegment')]),

  // --- city and country info ---
  UpdateCityGdp: row('Change a city’s GDP', G.info, 'As the info panel shows it (in billions, e.g. 83.5).', [P('city'), P('text', 'GDP')]),
  UpdateCityPopulation: row('Change a city’s population', G.info, 'As the info panel shows it (in millions, e.g. 3.4).', [P('city'), P('text', 'Population')]),
  UpdateCitySubtitle: row('Change a city’s subtitle', G.info, 'The line under its name (e.g. its province).', [P('city'), P('text', 'Subtitle')]),
  UpdateCityTitle: row('Rename a city', G.info, 'Its name on the map and the info panel.', [P('city'), P('text', 'Name')]),
  UpdateCountryCapital: row('Change a country’s capital', G.info, 'On its info panel.', [P('country'), P('text', 'Capital')]),
  UpdateCountryGDPWorldRank: row('Change a country’s GDP rank', G.info, 'Its world rank on its info panel.', [P('country'), P('number', 'Rank')]),
  UpdateCountryGovernment: row('Change a country’s government', G.info, 'On its info panel.', [P('country'), P('government')]),
  UpdateCountryLanguage: row('Change a country’s language', G.info, 'On its info panel.', [P('country'), P('text', 'Language')]),
  UpdateCountryPopulation: row('Change a country’s population', G.info, 'In millions, on its info panel.', [P('country'), P('number', 'Millions')]),
  UpdateCountryPresident: row('Change a country’s leader', G.info, 'The leader line of its info panel, as written (e.g. “President Albero Revic”).', [P('country'), P('text', 'Leader')]),
  UpdateCountryRelationship: row('Change a country’s relationship', G.info, 'With the player’s country, on its info panel. (A “Foreign relation” keeps it by rules.)', [P('country'), P('relationship')]),
  UpdatePlayerCountryGovernment: row('Change the player’s government', G.info, 'On the country details page.', [P('government')]),
  UpdateDemographicsValue: row('Change a demographics figure', G.info, 'One line of a table on the country details page.', [P('demographic'), P('text', 'Line'), P('text', 'Value')]),

  // --- music, sound and camera ---
  PlayCustomMapMusic: row('Play map music', G.sound, 'The map plays this track instead of its own until the story changes it.', [P('mapMusic')]),
  DontPlayMapMusic: gen('Silence the map music', G.sound, 'The map plays no music of its own.'),
  DontPlayMapAmbience: gen('Silence the map ambience', G.sound, 'The map plays no background sounds.'),
  PlayCustomMapAmbience: gen('Play map ambience', G.sound, 'A background sound track for the map.', [P('text', 'Track')]),

  // --- top bar ---
  AddHUDSlot: gen('Show a top-bar stat', G.top, AT_END, [P('hudSlot')]),
  AddHUDSlotImmediately: gen('Show a top-bar stat at once', G.top, 'It shows right away.', [P('hudSlot')]),
  RemoveHUDSlot: gen('Hide a top-bar stat', G.top, AT_END, [P('hudSlot')]),
  RemoveHUDSlotImmediately: gen('Hide a top-bar stat at once', G.top, 'It goes right away.', [P('hudSlot')]),

  // --- memory ---
  Concat: gen('Add to a memory text', G.memory, 'The text is added at the end of the memory item’s text.', [P('variable'), P('text', 'Text to add')]),

  // --- prologue and epilogue ---
  PrologueImage: gen('Prologue picture', G.prologue, 'The picture behind the prologue’s or epilogue’s lines (empty: none).', [P('prologueImage')]),
  AdvanceTimeline: gen('Next timeline step', G.prologue, 'The prologue’s timeline moves on one step.'),

  // --- war (Rizia's war map; in a conversation over the war map) ---
  CompleteObjective: gen('Complete war objective', G.war, '', [P('objective')]),
  LockTile: gen('Lock a tile', G.war, 'Units can’t enter it.', [P('tile')]),
  UnlockTile: gen('Unlock a tile', G.war, '', [P('tile')]),
  ActionLockTile: gen('Lock a tile for actions', G.war, '', [P('tile')]),
  ActionUnlockTile: gen('Unlock a tile for actions', G.war, '', [P('tile')]),
  LookAtTile: gen('Camera looks at a tile', G.war, '', [P('tile')]),
  MoveWarToken: gen('Move a unit', G.war, '', [P('tile', 'From tile'), P('tile', 'To tile')]),
  DestroyWarToken: gen('Destroy the unit on a tile', G.war, '', [P('tile')]),
  DestroyEnemyWarToken: gen('Destroy the enemy unit on a tile', G.war, '', [P('tile')]),
  DestroyPlayerWarToken: gen('Destroy the player’s unit on a tile', G.war, '', [P('tile')]),
  SpawnWarToken: gen('Put a unit on a tile', G.war, '', [P('unitType'), P('tile'), P('allegiance')]),
  SpawnEnemyReinforcementTokenOnSupplyLine: gen('Enemy reinforcement on the supply line', G.war, '', [P('unitType')]),
  SpawnEnemyResistanceTokenAroundCity: gen('Enemy resistance around a city', G.war, '', [P('warCity')]),
  RemoveWarTokensOfType: gen('Remove every unit of a type', G.war, '', [P('unitType'), P('allegiance')]),
  AddWarTokenStatusEffect: gen('Add an effect to the unit on a tile', G.war, '', [P('tile'), P('warStatus')]),
  AddEnemyWarTokenStatusEffect: gen('Add an effect to the enemy unit on a tile', G.war, '', [P('tile'), P('warStatus')]),
  AddPlayerWarTokenStatusEffect: gen('Add an effect to the player’s unit on a tile', G.war, '', [P('tile'), P('warStatus')]),
  RemoveWarTokenStatusEffect: gen('Remove an effect from the unit on a tile', G.war, '', [P('tile'), P('warStatus')]),
  AddTokenToNavalAttackTargets: gen('Make a tile a naval attack target', G.war, '', [P('tile')]),
  BreakSupplyLine: gen('Cut a supply line', G.war, '', [P('tile')]),
  RestoreSupplyLine: gen('Restore a supply line', G.war, '', [P('tile')]),
  SetTileFortLevel: gen('Set a tile’s fortification', G.war, '', [P('tile'), P('number', 'Level')]),
  SetTileAntiAir: gen('Tile has anti-air', G.war, '', [P('tile'), P('bool', 'Has it')]),
  SetTileCoastalArtillery: gen('Tile has coastal artillery', G.war, '', [P('tile'), P('bool', 'Has it')]),
  SetTileEnemyAirfield: gen('Tile has an enemy airfield', G.war, '', [P('tile'), P('bool', 'Has it')]),
  EnableOperationEndTurn: gen('Allow ending the war turn', G.war, ''),
  DisableOperationEndTurn: gen('Forbid ending the war turn', G.war, ''),
  EnableOperationRestart: gen('Allow restarting the operation', G.war, ''),
  DisableOperationRestart: gen('Forbid restarting the operation', G.war, ''),
  EnableWarActionsPanel: gen('Show the war actions panel', G.war, ''),
  DisableWarActionsPanel: gen('Hide the war actions panel', G.war, ''),
  PauseEnemyActions: gen('Pause the enemy', G.war, 'Sets the game’s “enemy paused” flag.'),
  UnpauseEnemyActions: gen('Unpause the enemy', G.war, ''),

  // --- empty in 4.0 ---
  AddNews: stub('“Publish news article” (EnableNews)'),
  AddReport: stub('“Show report” (EnableReport)'),
  AddJournalEntry: stub('“Add journal entry” (EnableJournalEntry)'),
  FocusToken: stub('“Camera looks at” (LookAt)'),
  WaitForMessage: stub('“Wait” (Wait)'),
  WaitforMessage: stub('“Wait” (Wait)'),
  OpenAutocratEmergencyActPanel: stub('“Open choice panel” with Panel_EmergencyDecree (ShowPagedDecisionsPanel)'),
  OpenDictatorConstitutionalChangesPanel: stub('“Open choice panel” with Panel_DictatorConstitution (ShowPagedDecisionsPanel)'),
  OpenNationalisationPanel: stub('“Open choice panel” with Panel_Nationalization (ShowPagedDecisionsPanel)'),
  OpenPrivatisationPanel: stub('“Open choice panel” with Panel_Privatization (ShowPagedDecisionsPanel)'),
  OpenReformistConstitutionalChangesPanel: stub('“Open choice panel” with Panel_ReformistConstitution (ShowPagedDecisionsPanel)'),
  End: stub('an “End” block: a conversation ends where its lines run out, and the editor marks the end itself'),

  // --- the game's own screens ---
  OnPrologueFinish: ui('The prologue panel calls it when its last slide closes.'),
  OnEpilogueFinish: ui('The epilogue panel calls it when its last slide closes.'),
  ApplyArchetype: ui('The archetype pick (starting Rizia without a Sordland save) calls it.', [P('text', 'Archetype')]),
  SetTokenGameObjectStates: ui('The map calls it to redraw its places.'),
  OnNextStoryFragmentEnd: ui('The game calls it when a scene ends; calling it from a scene ends the step’s bookkeeping early.'),
  TutorialUIStep: ui('The war tutorial’s own screens step through it.', [P('number', 'Step')]),

  // --- platform ---
  UnlockAchievement: platform('Unlocks a Steam achievement: a mod must not hand out the game’s achievements.', [P('text', 'Achievement')]),
  UnlockSteamAchievement: platform('Unlocks a Steam achievement: a mod must not hand out the game’s achievements.', [P('text', 'Achievement')]),
  UnlockAffiliation: platform('Unlocks a profile affiliation (the game’s account features).', [P('text', 'Affiliation')]),
  UnlockProfilePicture: platform('Unlocks a profile picture (the game’s account features).', [P('text', 'Picture')]),
  SetRichPresence: platform('Steam’s “now playing” line.', [P('text', 'Action'), P('text', 'Place'), P('text', 'Detail')]),
  SetRichPresenceData: platform('Steam’s “now playing” line.', [P('text', 'Action'), P('text', 'Place'), P('text', 'Detail')]),
  AnalyticsEvent: platform('Sends the developers’ play statistics.', [P('text', 'Event')]),

  // --- the Veins quest framework ---
  CheckQuests: quest(),
  IsQuestActive: quest([P('text', 'Quest')], 'bool'),
  IsQuestComplete: quest([P('text', 'Quest')], 'bool'),
  IsQuestFailed: quest([P('text', 'Quest')], 'bool'),
  QuestStageCycles: quest([P('text', 'Quest'), P('text', 'Stage')], 'number'),
  QuestStageDone: quest([P('text', 'Quest'), P('text', 'Stage')], 'bool'),
  QuestStageIs: quest([P('text', 'Quest'), P('text', 'Stage')], 'bool'),
  QuestStagesDone: quest([P('text', 'Quest'), P('text', 'Stages')], 'number'),
};

/** The functions rules.ts has its own rows for (ACTIONS and CUES): their rows stay rules.ts's. */
export const OLD_ROWS = new Set(['EnableNews', 'EnableReport', 'EnableDecision', 'ForceStartDecision', 'EnableBill', 'ShowPagedDecisionsPanel', 'EnableCodexEntry',
  'EnableToken', 'DisableToken', 'StartObjective', 'PlayMusic', 'PlaySoundEffect', 'StopMusic', 'LookAt', 'LookAtModeOff']);

type LuaFn = GameIndex['luaFunctions'][number];
const fromType = (t: string): ParamKind => (t === 'Single' || t === 'Int32' || t === 'Double' ? 'number' : t === 'Boolean' ? 'bool' : 'text');
/** "UpdateCharacterTitle" -> "Update character title". */
export const words = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/^(.)(.*)$/, (_, a, b) => a + b.toLowerCase());

/**
 * A function's spec: the catalog's, or for one the catalog doesn't know (a later game version's), a generic one read
 * off the game index (its parameters by their Lua types). Null for a name that is neither.
 */
export function specOf(name: string, ix?: GameIndex | null): FnSpec | null {
  const s = FNS[name];
  if (s) return s;
  const f = ix?.luaFunctions.find(x => x.name === name);
  if (!f) return null;
  const returns = f.returns === 'Boolean' ? 'bool' : f.returns === 'Int32' || f.returns === 'Single' ? 'number' : undefined;
  return { cls: 'generic', label: words(name), group: G.other, hint: '', params: f.params.map(p => ({ kind: fromType(p.type), label: words(p.name) })), returns };
}
/** Whether the editor offers the function (as a row or through "Call a game function"). */
export const offered = (s: FnSpec | null): s is FnSpec => !!s && (s.cls === 'row' || s.cls === 'generic');

/** The functions to offer: the game index's (or the catalog's, before an index is connected), with their specs. */
export function offeredFns(ix: GameIndex | null | undefined, which: 'action' | 'test'): { name: string; spec: FnSpec }[] {
  const names = ix?.luaFunctions.length ? ix.luaFunctions.map(f => f.name) : Object.keys(FNS);
  return names.map(name => ({ name, spec: specOf(name, ix)! }))
    .filter(x => offered(x.spec) && (which === 'test' ? !!x.spec.returns : !x.spec.returns));
}
/** The new rows for the "+ Add an action" list, by group (the older rows are listed by rules.ts's own lists). */
export function rowsByGroup(which: 'action' | 'test'): [string, { name: string; spec: FnSpec }[]][] {
  const out = new Map<string, { name: string; spec: FnSpec }[]>();
  for (const [name, spec] of Object.entries(FNS)) {
    if (spec.cls !== 'row' || OLD_ROWS.has(name) || (which === 'test') !== !!spec.returns) continue;
    if (!out.has(spec.group)) out.set(spec.group, []);
    out.get(spec.group)!.push({ name, spec });
  }
  return [...out];
}

// --- values: as the rows keep them (plain text) and as Lua writes them ---

/** A value as Lua writes it for a parameter of this kind. */
export function luaValue(kind: ParamKind, v: string): string {
  const t = KINDS[kind].lua;
  if (t === 'n') { const n = Number(v); return v.trim() !== '' && isFinite(n) ? String(n) : '0'; }
  if (t === 'b') return v === 'true' ? 'true' : 'false';
  return JSON.stringify(v);
}
/** A call as Lua, from its rows' values. */
export function callLua(fn: string, args: string[], ix?: GameIndex | null): string {
  const s = specOf(fn, ix);
  return `${fn}(${args.map((a, i) => luaValue(s?.params[i]?.kind ?? 'text', a)).join(', ')})`;
}
/** A literal of the parsed tree as a row's value, if it is one of the Lua type the parameter needs. */
export function rowValue(kind: ParamKind, n: { n: string; v?: unknown; op?: string; a?: any }): string | null {
  const t = KINDS[kind].lua;
  if (n.n === 'un' && n.op === '-' && n.a?.n === 'lit' && typeof n.a.v === 'number') return t === 'n' ? String(-n.a.v) : null;
  if (n.n !== 'lit') return null;
  if (t === 's') return typeof n.v === 'string' ? n.v : null;
  if (t === 'n') return typeof n.v === 'number' ? String(n.v) : null;
  return typeof n.v === 'boolean' ? String(n.v) : null;
}

// --- what a picker offers ---

export interface PickCtx {
  ix: GameIndex | null;
  mod: Mod;
  /** The war index's tiles, unit types and objectives (Rizia), when connected. */
  war?: { map: { tiles: { name: string }[] }; unitTypes: { name: string; title?: string }[]; objectives: { name: string; title?: string; tile?: string }[] } | null;
  /** Prologue pictures the dialogue index's PrologueImage calls name. */
  prologueImages?: string[];
  /** For a page's positions and people: the values picked before this one in the same call. */
  before?: string[];
}

function ofPack(ix: GameIndex | null, file: string, pack: string): IndexEntity[] {
  return (ix?.entities[file] ?? []).filter(e => !e.wip && (!e.packs || e.packs.length === 0 || e.packs.includes(pack)));
}
const sub = (path?: string) => path?.split('/').slice(1).join(' › ') ?? '';
const game = (ix: GameIndex | null, files: string[], pack: string, detail?: (e: IndexEntity) => string): Opt[] =>
  files.flatMap(f => ofPack(ix, f, pack).map(e => ({ value: e.name, label: e.title && e.title !== e.name ? e.title : e.name, detail: detail?.(e) ?? sub(e.path) })));
/** The mod's own items of these types, and its new records made from game records of these files (lib/recordkinds.ts). */
const mine = (mod: Mod, types: string[], what: string, files: string[] = []): Opt[] =>
  mod.items.filter(i => itemIs(i, types, files)).map(i => ({ value: i.key, label: (i as any).title || i.key, detail: `Your ${what}` }));
const words2 = (list: string[], detail: string): Opt[] => list.map(v => ({ value: v, label: v, detail }));

/** The options of a parameter's picker (mod's own items first). Empty for a free number, text or yes/no. */
export function kindOptions(kind: ParamKind, c: PickCtx): Opt[] {
  const k = KINDS[kind];
  // A kind no type of the mod's items makes (a tutorial panel, a position …): the mod's new records of its files.
  const own = !k.mod && k.files && kind !== 'conversation' && kind !== 'narration' ? mine(c.mod, [], k.noun.replace(/^an? /, ''), k.files) : [];
  return own.length ? [...own, ...baseOptions(kind, c)] : baseOptions(kind, c);
}
function baseOptions(kind: ParamKind, c: PickCtx): Opt[] {
  const { ix, mod } = c, pack = mod.pack;
  const F = (k: ParamKind) => KINDS[k].files ?? [];
  const scenes = (file: string) => [
    ...mod.conversations.filter(cv => (file === 'NarrationData') === ((cv as any).type === 'Narration')).flatMap(cv => [cv.key, ...(cv.repeats ?? []).map(r => r.key)].map(k => ({ value: k, label: cv.title || k, detail: 'Your scene' }))),
    ...game(ix, [file], pack)];
  switch (kind) {
    // the mod's characters by the name the game shows (a cloned record's CharacterName), then the game's
    case 'character': return [...modCharacters(mod).map(e => ({ value: e.name, label: e.title || e.name, detail: 'Your character' })),
      ...ofPack(ix, 'CharacterData', pack).filter(e => !/italic/i.test(e.name) && e.name !== 'Player').map(e => ({ value: e.name, label: e.name, detail: e.characterTitle || sub(e.path) }))];
    case 'place': return [...mine(mod, ['mapplace'], 'map place', F('place')), ...game(ix, ['MapTokenData'], pack, e => [e.kind, sub(e.path)].filter(Boolean).join(' · '))];
    case 'city': return [...mine(mod, ['mapplace'], 'map place', F('place')), ...game(ix, ['MapTokenData'], pack).filter(o => kindOf(ix, o.value) !== 'Country' && kindOf(ix, o.value) !== 'Event')];
    case 'country': return [...mine(mod, ['mapplace'], 'map place', F('place')), ...game(ix, ['MapTokenData'], pack).filter(o => kindOf(ix, o.value) === 'Country')];
    case 'status': case 'progress': {
      const all = [...mine(mod, ['mapstatus'], 'status', F('status')), ...game(ix, ['TokenStatusEffectData'], pack)];
      return kind === 'progress' ? [...all.filter(o => /Progress/i.test(o.value)), ...all.filter(o => !/Progress/i.test(o.value))] : all;
    }
    case 'countryStatus': {
      const all = [...mine(mod, ['mapstatus'], 'status', F('status')), ...game(ix, ['TokenStatusEffectData'], pack)];
      return [...all.filter(o => /^Country_/.test(o.value)), ...all.filter(o => !/^Country_/.test(o.value))];
    }
    case 'connPage': return game(ix, ['AdvisorsPageData', 'FactionsPageData', 'CompositionPageData'], pack, e => e.title ? `${e.title} · ${sub(e.path)}` : sub(e.path));
    case 'compPage': return game(ix, ['CompositionPageData'], pack);
    case 'position': case 'connection': case 'composition': {
      const file = kind === 'position' ? 'ConnectionPositionData' : kind === 'connection' ? 'ConnectionData' : 'CompositionData';
      const all = game(ix, [file], pack);
      // the page's own first: its records live under the page's folder
      const page = c.before?.[0] ? [...(ix?.entities.AdvisorsPageData ?? []), ...(ix?.entities.FactionsPageData ?? []), ...(ix?.entities.CompositionPageData ?? [])].find(e => e.name === c.before![0]) : undefined;
      const under = (o: Opt) => !!page?.path && (ix?.entities[file] ?? []).some(e => e.name === o.value && e.path?.startsWith(page.path!));
      const sorted = page ? [...all.filter(under), ...all.filter(o => !under(o))] : all;
      return kind === 'connection' ? [{ value: '', label: '(nobody: the post is vacant)', detail: 'Empty' }, ...sorted] : sorted;
    }
    case 'decree': return [...mine(mod, ['decree'], 'decree', F('decree')), ...game(ix, ['DecreeData'], pack)];
    case 'routine': return [...mine(mod, ['routine', 'facts', 'lasting'], 'routine', F('routine')), ...game(ix, ['ConditionalInstructionData'], pack)];
    case 'codex': return [...mine(mod, ['codex'], 'codex entry', F('codex')), ...game(ix, ['CodexEntryData'], pack)];
    case 'collection': return [...mine(mod, ['collection'], 'keepsake', F('collection')), ...game(ix, ['CollectionItemData'], pack)];
    case 'journal': return [...mine(mod, ['journal'], 'journal entry', F('journal')), ...game(ix, ['JournalEntryData'], pack)];
    case 'conversation': return scenes('ConversationData');
    case 'narration': return scenes('NarrationData');
    case 'bill': return [...mine(mod, ['bill'], 'bill', F('bill')), ...game(ix, ['BillData'], pack)];
    case 'warFragment': return game(ix, ['WarFragmentData'], pack);
    case 'assignmentPanel': return [...mine(mod, ['assignment'], 'assignment panel', F('assignmentPanel')), ...game(ix, ['AssignmentPanelData'], pack)];
    case 'tutorialPanel': return game(ix, ['TutorialPanelData'], pack);
    case 'decreePanel': return game(ix, ['OneTimeDecreesPanelData'], pack);
    case 'mapSegment': return game(ix, ['MapSegmentData'], pack);
    case 'hudSlot': return [...mine(mod, ['hudstat'], 'top-bar stat', F('hudSlot')).filter(o => mod.items.find(i => i.key === o.value)?.kind !== 'meter'), ...game(ix, ['HUDStatData', 'HUDTextStatData'], pack)];
    case 'customization': return game(ix, ['CharacterCustomizationTypeData'], pack);
    case 'demographic': return game(ix, ['CountryDetailsDemographicData'], pack);
    case 'relationship': return RELATIONSHIPS.map(([v, l]) => ({ value: v, label: l }));
    case 'government': return words2(GOVERNMENTS, 'As the game writes it');
    case 'tile': return (c.war?.map.tiles ?? []).map(t => ({ value: t.name, label: `Tile ${t.name}` }));
    case 'warStatus': return words2(WAR_STATUSES, 'An effect the game’s war uses');
    case 'unitType': return (c.war?.unitTypes ?? []).filter(u => !u.name.startsWith('City_')).map(u => ({ value: u.name, label: u.title || u.name, detail: u.name }));
    case 'warCity': return (c.war?.unitTypes ?? []).filter(u => u.name.startsWith('City_')).map(u => ({ value: u.name.slice(5), label: u.name.slice(5), detail: 'A city on the war map' }));
    case 'allegiance': return [{ value: 'Player', label: 'The player' }, { value: 'Enemy', label: 'The enemy' }];
    case 'objective': return [...mine(mod, ['objective'], 'objective', F('objective')), ...(c.war?.objectives ?? []).map(o => ({ value: o.name, label: o.title || o.name, detail: o.tile ? `Tile ${o.tile}` : '' }))];
    case 'mapMusic': return [...audioOptions(c.mod, 'music'), ...words2(MAP_MUSIC, 'Map music the game plays')];
    case 'prologueImage': return [{ value: '', label: '(no picture)' },
      ...(c.mod.images ?? []).map(i => ({ value: imageKey(c.mod, i.name), label: i.name, detail: 'Your picture' })),
      ...words2(c.prologueImages ?? [], 'A prologue picture')];
    case 'story': return (ix?.storypacks ?? []).map(p => ({ value: p.NameInDatabase, label: p.DisplayName }));
    default: return [];
  }
}
function kindOf(ix: GameIndex | null, name: string): string | undefined {
  return ix?.entities.MapTokenData?.find(e => e.name === name)?.kind;
}

// --- checks ---

/** What checks of calls need, made once per project. */
export interface CallLookups {
  /** A game record of one of these files with this name. */
  gameHas: (files: string[], name: string) => IndexEntity | undefined;
  /** The mod's own item with this key, and the type it counts as (lib/recordkinds.ts itemType: a new record made from a
   *  game journal entry counts as "journal"). */
  modItem: (key: string) => { type: string; title?: string } | undefined;
  /** The mod's own scene keys (conversations and narration events, every time). */
  scenes: Map<string, 'ConversationData' | 'NarrationData'>;
  pack: string;
  war?: PickCtx['war'];
  /** The mod's id and its uploaded pictures' names (a picture value "mod:<id>/<name>"). */
  pictures?: { mod: string; names: Set<string> };
}
export interface CallProblem { level: 'err' | 'warn'; text: string }

/** Problems with one call of a function: a stub, a function not for mods, wrong counts and types, a name the game and
 *  the mod don't have. `args` are the parsed arguments (null where one isn't a plain value). */
export function checkCall(fn: string, args: ({ n: string; v?: unknown; op?: string; a?: any } | null)[], kind: 'condition' | 'instruction', ix: GameIndex | null, look: CallLookups | null): CallProblem[] {
  const out: CallProblem[] = [];
  const s = specOf(fn, ix);
  if (!s) return out;   // unknown functions are reported by the caller
  if (s.cls === 'stub') {
    out.push({ level: 'warn', text: fn === 'End'
      ? `End() does nothing in Suzerain 4.0. To end the conversation, use ${s.instead}.`
      : `${fn}() does nothing in Suzerain 4.0 (it is an empty leftover of 3.x). Use ${s.instead} instead.` });
    return out;
  }
  if (s.cls === 'platform') out.push({ level: 'warn', text: `${fn}(): ${s.why} Leave it out of a mod.` });
  if (s.cls === 'quest') out.push({ level: 'warn', text: `${fn}(): ${s.why}` });
  if (s.cls === 'ui') out.push({ level: 'warn', text: `${fn}() is for the game’s own screens: ${s.why}` });
  if (kind === 'condition' && !s.returns) out.push({ level: 'err', text: `${fn}() changes something and gives no value, so it can't be a test. Put it in changes.` });
  if (kind === 'instruction' && s.returns) out.push({ level: 'warn', text: `${fn}() only gives a value (${s.label ? `“${s.label}”` : 'a test'}), and here it changes nothing. Use it in a rule.` });
  if (args.length !== s.params.length) {
    out.push({ level: 'err', text: `${fn}() needs ${s.params.length || 'no'} value${s.params.length === 1 ? '' : 's'}${s.params.length ? ` (${s.params.map(p => p.label.toLowerCase()).join(', ')})` : ''}, but gets ${args.length}.` });
    return out;
  }
  s.params.forEach((p, i) => {
    const a = args[i];
    if (!a || (a.n !== 'lit' && !(a.n === 'un' && a.op === '-'))) return;   // a value worked out at run time: not checked
    const v = rowValue(p.kind, a);
    if (v === null) {
      const want = KINDS[p.kind].lua === 's' ? 'a text in quotes' : KINDS[p.kind].lua === 'n' ? 'a number' : 'true or false';
      const got = a.n === 'lit' ? (typeof a.v === 'string' ? `the text “${a.v}”` : String(a.v)) : 'a number';
      out.push({ level: 'err', text: `${fn}(): the ${p.label.toLowerCase()} must be ${want}, but it is ${got}.` });
      return;
    }
    if (!look) return;
    const k = KINDS[p.kind];
    if (p.kind === 'connection' && v === '') return;   // vacant
    if (k.files || k.mod) {
      const m = look.modItem(v);
      const g = k.files ? look.gameHas(k.files, v) : undefined;
      const scene = p.kind === 'conversation' || p.kind === 'narration' ? look.scenes.get(v) : undefined;
      if (scene && scene !== k.files![0]) { out.push({ level: 'err', text: `${fn}(): “${v}” is ${scene === 'NarrationData' ? 'a narration event' : 'a conversation'}, not ${k.noun}.` }); return; }
      if (m && k.mod && !itemIs(m, k.mod, k.files)) { out.push({ level: 'err', text: `${fn}(): “${m.title || v}” is not ${k.noun}.` }); return; }
      if (!m && !g && !scene && k.strict) { out.push({ level: 'err', text: `${fn}(): “${v}” is not ${k.noun} of the game or of your mod.` }); return; }
      if (g?.packs?.length && !g.packs.includes(look.pack) && !m && !scene) out.push({ level: 'warn', text: `${fn}(): “${g.title ?? v}” belongs to another story.` });
      if (g && (p.kind === 'city' || p.kind === 'country') && g.kind && (p.kind === 'country') !== (g.kind === 'Country'))
        out.push({ level: 'warn', text: `${fn}(): “${g.title ?? v}” is ${g.kind === 'Country' ? 'a country' : `an ${g.kind.toLowerCase()} place`}, not ${k.noun}.` });
    }
    // A mod picture is "mod:<mod id>/<name>" (lib/images.ts); the runtime serves the mod's uploaded PNG.
    if (p.kind === 'prologueImage' && look.pictures && v.startsWith('mod:')) {
      const [id, ...rest] = v.slice(4).split('/');
      if (id !== look.pictures.mod) out.push({ level: 'warn', text: `${fn}(): “${v}” is a picture of another mod, which shows only while that mod is on.` });
      else if (!look.pictures.names.has(rest.join('/'))) out.push({ level: 'err', text: `${fn}(): the picture “${rest.join('/')}” isn’t uploaded in your mod. Upload it, or pick another.` });
    }
    if (p.kind === 'relationship' && !RELATIONSHIPS.some(([r]) => r === v)) out.push({ level: 'err', text: `${fn}(): “${v}” is not a relationship the game knows (${RELATIONSHIPS.map(r => r[0]).join(', ')}).` });
    if (p.kind === 'tile' && look.war && !look.war.map.tiles.some(t => t.name === v)) out.push({ level: 'warn', text: `${fn}(): the war map has no tile “${v}”.` });
    if (p.kind === 'unitType' && look.war && !look.war.unitTypes.some(t => t.name === v)) out.push({ level: 'warn', text: `${fn}(): the war has no unit type “${v}”.` });
    if (p.kind === 'allegiance' && v !== 'Player' && v !== 'Enemy') out.push({ level: 'err', text: `${fn}(): the side must be Player or Enemy.` });
  });
  return out;
}

/** The functions that open or show one of the mod's items (for the "nothing opens it" checks): name → which argument. */
export const OPENS: Record<string, number> = {
  EnableConversation: 0, ForceStartConversation: 0, EnableNarration: 0, ForceStartBill: 0, EnableJournalEntry: 0,
  EvaluateConditionalInstruction: 0, ScheduleConditionalInstruction: 0, EnableWarFragment: 0, ShowAssignmentPanel: 0,
  SetupAndShowTutorialPanel: 0, ShowOneTimeDecreesPanel: 0, EnableCollectionItem: 0,
};

/** A call row in a few words, for summaries: “Hugo Toras joins the conversation”. */
export function describeCall(fn: string, args: string[], ix?: GameIndex | null, label: (kind: ParamKind, v: string) => string = (_k, v) => v): string {
  const s = specOf(fn, ix);
  if (!s) return `${fn}(${args.join(', ')})`;
  const a = args.map((v, i) => { const k = s.params[i]?.kind ?? 'text'; return KINDS[k].lua === 's' ? (v === '' && k === 'connection' ? 'nobody' : v === '' && k === 'prologueImage' ? 'none'
    : k === 'prologueImage' && v.startsWith('mod:') ? `your “${v.slice(v.indexOf('/') + 1)}”` : `“${label(k, v)}”`) : v === 'true' ? 'yes' : v === 'false' ? 'no' : v; });
  // A person by the name the game shows (a mod character's own name, not its internal key), without quotes.
  if (fn === 'AddConversant') return `${label('character', args[0] ?? '')} joins the conversation`;
  if (fn === 'RemoveConversant') return `${label('character', args[0] ?? '')} leaves the conversation`;
  return a.length ? `${s.label || words(fn)}: ${a.join(', ')}` : s.label || words(fn);
}
