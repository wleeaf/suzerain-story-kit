// The game index the runtime writes to StoryMods/game-index.json from the player's own game.

export interface IndexEntity {
  id: string; name: string; title?: string; packs?: string[]; path?: string; wip?: boolean;
  characterTitle?: string; portrait?: string; player?: boolean; token?: string; dialogue?: string;
  /** Index format 4: a councillor's character (DecreeApprovalCharacterData), a stat's value (HUDStatData), a
   *  newspaper's logo (NewsCategoryData), a decree's panel (DecreeData). Older indexes lack them. */
  character?: string; statVariable?: string; logo?: string; panel?: string;
  /** Index format 6: a map place's kind (MapTokenData: City, Country, Event, Location); a place status's icon and colour
   *  (TokenStatusEffectData); a codex entry's topic and category; a story's epilogue dialogue (StoryPackDetails); a
   *  summary's segments (SummaryData); what a conditional instruction recomputes: how often it runs ("fragment",
   *  "step", "turn", "once", or "" when only called by another), the numbers it sets to a fixed value, the
   *  instructions it calls, and its priority (when not 0). */
  kind?: string; image?: string; color?: string; topic?: string; category?: string; epilogue?: string; segments?: string[];
  every?: string; resets?: string[]; calls?: string[]; priority?: number;
  /** Index format 8: a conditional instruction's rows, each its rule (c) and its changes (i). Older indexes lack them. */
  rows?: { c: string; i: string }[];
  /** Index format 9: a resource line's own rule (HUDPeriodicStatModifierData, "" when it has none); the rows of a
   *  summary segment (SummarySegmentData) or of a compass title (CompassTitleData), each its rule (c) and text (t). */
  rule?: string; lines?: { c: string; t: string }[];
  /** Not the game's: one of the mod's own (a character of the mod, listed with the game's by compile.ts withModCharacters). */
  mine?: boolean;
}
export interface GameIndex {
  stamp: string; gameVersion: string; format: number;
  variables: { name: string; type: string; enum: string; value: string; description: string }[];
  enums: { id: string; name: string; values: string[]; description: string }[];
  storypacks: { NameInDatabase: string; DisplayName: string; RootContainer: string; VariableSets: string[]; EntityPathPrefix: string }[];
  gameflow: { id: string; StoryPack: string; Turns: { TransitionTitle: string; Steps: { Fragments: string[]; OnStepStartInstruction: string }[];
    /** The turn's rule and start instruction (types/turncode.ts); an index that lacks them can't change them. */
    Condition?: string; OnTurnStartInstruction?: string }[] }[];
  flowRoots: { id: string; name: string }[];
  entities: Record<string, IndexEntity[]>;
  luaFunctions: { name: string; params: { name: string; type: string }[]; returns: string }[];
  /** Index format 7: the music tracks and sound effects the game's own scenes play (PlayMusic intros and loops,
   *  PlaySoundEffect), from every story's dialogue; older indexes lack it. */
  audio?: { music: string[]; sounds: string[] };
}

/** Whether two stamps (a game index's, a dialogue index's) come from the same game, database and runtime: each index
 *  carries its own format at the end ("|index 8"), raised on its own. */
export const sameGame = (a: string | undefined, b: string | undefined) => (a ?? '').replace(/\|index \d+$/, '') === (b ?? '').replace(/\|index \d+$/, '');
/** The format an index's stamp ends with ("|index 8" → 8); 0 when it has none. */
export const stampFormat = (stamp: string | undefined) => Number(/\|index (\d+)$/.exec(stamp ?? '')?.[1] ?? 0);
/** The dialogue index format that first lists the texts of the game's panels, map and top bar (Story Kit 0.2.0). */
export const PANEL_TEXTS_FORMAT = 9;
export function charactersOf(ix: GameIndex, pack: string): IndexEntity[] {
  return (ix.entities.CharacterData ?? []).filter(c => !c.packs || c.packs.length === 0 || c.packs.includes(pack));
}

export function playerOf(ix: GameIndex, pack: string): IndexEntity | undefined {
  const ps = charactersOf(ix, pack).filter(c => c.player);
  return ps.find(c => !/italic/i.test(c.name) && c.name !== 'Player') ?? ps.find(c => !/italic/i.test(c.name)) ?? ps[0];
}

/** The player character whose lines are actions, shown in italics (Player_Romus_Italic): the italic twin of playerOf. */
export function actionPlayerOf(ix: GameIndex, pack: string): IndexEntity | undefined {
  const main = playerOf(ix, pack);
  const ps = charactersOf(ix, pack).filter(c => c.player && /italic/i.test(c.name));
  return ps.find(c => main && c.name.startsWith(main.name)) ?? ps[0];
}

/**
 * The stories a mod can add to: the index's story packs that have content in the player's game (a flow folder, a turn
 * schedule, or any record of the story). The game lists a story pack it hasn't released yet (Galmland in 4.0) with
 * none of those; it is left out. `keep` (the mod's own story) is listed whatever it holds.
 */
export function storyPacks(ix: GameIndex | null | undefined, keep?: string): GameIndex['storypacks'] {
  if (!ix) return [];
  const withRecords = new Set<string>();
  for (const list of Object.values(ix.entities ?? {})) for (const e of list ?? []) for (const p of e.packs ?? []) withRecords.add(p);
  return ix.storypacks.filter(p => p.NameInDatabase === keep || withRecords.has(p.NameInDatabase)
    || ix.flowRoots.some(r => r.id === p.RootContainer)
    || ix.gameflow.some(g => g.StoryPack === p.NameInDatabase && g.Turns.length > 0));
}

/** The stories of the game in 4.0, for their names before the game index is connected. */
const KNOWN_STORIES: Record<string, string> = { StoryPack_Main: 'Sordland', StoryPack_Rizia: 'Rizia', StoryPack_Stories_NeutralLens: 'The Neutral Lens' };
/** A story's name as the game shows it: the index's, or a known story's, or the pack's name in words. */
export function storyName(ix: GameIndex | null | undefined, pack: string): string {
  return ix?.storypacks.find(p => p.NameInDatabase === pack)?.DisplayName ?? KNOWN_STORIES[pack] ?? pack.replace(/^StoryPack_/, '').replace(/_/g, ' ');
}

export function packDef(ix: GameIndex, pack: string) {
  return ix.storypacks.find(p => p.NameInDatabase === pack);
}

/** The flow folder a pack's dialogues live under (its RootContainer), with its display name. */
export function packRoot(ix: GameIndex, pack: string): { id: string; name: string } | undefined {
  const def = packDef(ix, pack);
  return def && ix.flowRoots.find(r => r.id === def.RootContainer);
}

export const FRAGMENT_TYPES = ['ConversationData', 'DecisionData', 'BillData', 'NarrationData', 'WarFragmentData'];

/** Story fragments of a pack, in turn order where the schedule lists them. */
export function scheduleOf(ix: GameIndex, pack: string) {
  return ix.gameflow.find(g => g.StoryPack === pack);
}

/**
 * Fills the lists an index written by an older runtime may lack (luaFunctions, flowRoots, gameflow, ...), in place,
 * so the editor reads a partial index instead of crashing on it.
 */
export function normalizeIndex(ix: GameIndex): GameIndex {
  const a = ix as any;
  for (const k of ['variables', 'enums', 'storypacks', 'gameflow', 'flowRoots', 'luaFunctions']) if (!Array.isArray(a[k])) a[k] = [];
  if (!a.entities || typeof a.entities !== 'object') a.entities = {};
  for (const p of ix.storypacks) if (!Array.isArray(p.VariableSets)) p.VariableSets = [];
  for (const g of ix.gameflow) {
    if (!Array.isArray(g.Turns)) g.Turns = [];
    for (const t of g.Turns) {
      if (!Array.isArray(t.Steps)) t.Steps = [];
      for (const s of t.Steps) if (!Array.isArray(s.Fragments)) s.Fragments = [];
    }
  }
  for (const f of ix.luaFunctions) if (!Array.isArray(f.params)) f.params = [];
  return ix;
}
