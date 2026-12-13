// The game index the runtime writes to StoryMods/game-index.json from the player's own game.

export interface IndexEntity {
  id: string; name: string; title?: string; packs?: string[]; path?: string; wip?: boolean;
  characterTitle?: string; portrait?: string; player?: boolean; token?: string; dialogue?: string;
  /** Index format 4: a councillor's character (DecreeApprovalCharacterData), a stat's value (HUDStatData), a
   *  newspaper's logo (NewsCategoryData), a decree's panel (DecreeData). Older indexes lack them. */
  character?: string; statVariable?: string; logo?: string; panel?: string;
}
export interface GameIndex {
  stamp: string; gameVersion: string; format: number;
  variables: { name: string; type: string; enum: string; value: string; description: string }[];
  enums: { id: string; name: string; values: string[]; description: string }[];
  storypacks: { NameInDatabase: string; DisplayName: string; RootContainer: string; VariableSets: string[]; EntityPathPrefix: string }[];
  gameflow: { id: string; StoryPack: string; Turns: { TransitionTitle: string; Steps: { Fragments: string[]; OnStepStartInstruction: string }[] }[] }[];
  flowRoots: { id: string; name: string }[];
  entities: Record<string, IndexEntity[]>;
  luaFunctions: { name: string; params: { name: string; type: string }[]; returns: string }[];
}

export function charactersOf(ix: GameIndex, pack: string): IndexEntity[] {
  return (ix.entities.CharacterData ?? []).filter(c => !c.packs || c.packs.length === 0 || c.packs.includes(pack));
}

export function playerOf(ix: GameIndex, pack: string): IndexEntity | undefined {
  const ps = charactersOf(ix, pack).filter(c => c.player);
  return ps.find(c => !/italic/i.test(c.name) && c.name !== 'Player') ?? ps.find(c => !/italic/i.test(c.name)) ?? ps[0];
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
