// The lowest Story Kit a mod needs. A built mod records it in mod.json ("requiresKit"), worked out from the features it
// uses; a Story Kit older than that (from 0.2.0 on) skips the mod and tells the player to update (runtime
// StoryMod.Discover and the main menu's line, MenuMarkerText). A mod without the field needs nothing, so mods built
// before it existed load as before. Kits before 0.2.0 don't read the field at all: they load every mod, without the
// features they lack.
//
// When a runtime release adds something the editor can write (a new kind of record the runtime has to build, a new op
// or kit file), add the feature here with the version that first has it, so mods that use it say so.
import type { Mod } from './model.ts';
import type { Compiled } from './compile.ts';
import { isNarration } from './kinds.ts';
import { PANEL_FILES } from './types/textedit.ts';
import { SEVERAL_MENUS, IN_PLACE_USE, PROLOGUE_USE, STAGE_USE, WAY_ON_USE, MOVE_USE } from './types/convedit.ts';
import { RECORD_OPS } from './types/recordedit.ts';
import { TURN_CODE_USE } from './types/turncode.ts';
import { GAME_WAR_USE } from './types/gamewar.ts';
import { AUDIO_USE } from './audio.ts';
import { CODE_KIT } from './code.ts';

/** The Story Kit (ModKit Runtime) this editor goes with: runtime/Plugin.cs Version. */
export const KIT_VERSION = '0.7.0';
/** The Story Kit the player's game runs, from an index's stamp ("…|runtime 0.1.0|index 9"); '' when it doesn't say. */
export const stampKit = (stamp: string | undefined) => /\|runtime (\d+\.\d+\.\d+)/.exec(stamp ?? '')?.[1] ?? '';
/** The game's Story Kit when it is older than this editor's, so the writer should update it; '' otherwise. */
export const oldKit = (stamp: string | undefined) => { const v = stampKit(stamp); return v && compareVersions(v, KIT_VERSION) < 0 ? v : ''; };
/** The first Story Kit; a mod using nothing newer needs this one. */
export const FIRST_KIT = '0.1.0';
/** Where players get the kit and its install steps: this site is for making mods (README, release notes and zip READMEs say the same). */
export const NEXUS_KIT = 'https://www.nexusmods.com/suzerain/mods/22';

export interface KitFeature {
  /** The first Story Kit with it. */
  version: string;
  /** What it is, in plain words, for the editor's note on the mod's page. */
  what: string;
  uses: (mod: Mod, out: Compiled) => boolean;
}

/** Features newer than the first Story Kit. Tests may add to it. */
export const KIT_FEATURES: KitFeature[] = [
  // Proven in the game with 0.2.0 (and its playtest opens them); never tried on 0.1.0.
  { version: '0.2.0', what: 'narration events', uses: mod => mod.conversations.some(isNarration) },
  // The dialogue index of 0.2.0 lists these texts, so writers can pick them; the merge itself is the first kit's.
  { version: '0.2.0', what: 'rewritten texts of the game’s panels, map and top bar',
    uses: mod => mod.items.some(i => i.type === 'textedit' && PANEL_FILES.includes(String(i.target ?? '').split('/')[0])) },
  // 0.1.0 adds an option put beside an answer to the first menu listing that answer only (runtime 0c500c3).
  { version: '0.2.0', what: 'options added beside an answer that is in more than one menu',
    uses: (_mod, out) => !!out.uses?.includes(SEVERAL_MENUS) },
  // The merge operators of 0.3.0 (runtime/JsonMerge.cs): a field inside a list, an element taken out of a list, a new
  // record copied from the game's ("$set", "$removeFrom", dotted "$append"/"$insert", "$clone").
  { version: '0.3.0', what: 'changes to the game’s records that need Story Kit 0.3.0 (a field inside a list, something taken out of a list, a new record made from one of the game’s)',
    uses: (_mod, out) => !!out.uses?.includes(RECORD_OPS) },
  // 0.3.0 runtime: conversation edits that change the game's own instructions, conditions, jumps and links (setCode,
  // relink), and edits of a story's prologue ("$prologue:<pack>").
  { version: '0.3.0', what: 'changed or removed changes, rules, jumps and links of the game’s conversations',
    uses: (_mod, out) => !!out.uses?.includes(IN_PLACE_USE) },
  { version: '0.3.0', what: 'edits of a story’s prologue', uses: (_mod, out) => !!out.uses?.includes(PROLOGUE_USE) },
  // 0.3.0 runtime: setCode on a line's StageDirections (ConversationEdits.SetStage), and the dialogue index format 11
  // whose fingerprints include them.
  { version: '0.3.0', what: 'changed stage directions of the game’s lines (who joins, music, sounds)', uses: (_mod, out) => !!out.uses?.includes(STAGE_USE) },
  // Runtime 0.3.0: "$turns" (GameFlowOps) and the chapter cards it shows (ChapterCards).
  { version: '0.3.0', what: 'new turns and chapter cards', uses: (_mod, out) => !!out.uses?.includes('turns') },
  // Runtime 0.3.0: "code" operations of "$steps" (GameFlowOps.DoCode).
  { version: '0.3.0', what: 'changed code of the game’s turns and steps', uses: (_mod, out) => !!out.uses?.includes(TURN_CODE_USE) },
  // Runtime 0.3.0: a kit WarOperation named after a game operation rebalances it (WarOpSpec.OverGame); older kits skip it.
  { version: '0.3.0', what: 'rebalanced war operations of the game', uses: (_mod, out) => !!out.uses?.includes(GAME_WAR_USE) },
  { version: '0.3.0', what: 'new characters', uses: mod => mod.items.some(i => i.type === 'character') },
  // 0.3.0 also keeps a stat's slot in saves (runtime HudSlots, from the stat's _OnTopBar memory item).
  { version: '0.3.0', what: 'new top-bar stats', uses: (_mod, out) => !!out.uses?.includes('hudstat') },
  { version: '0.3.0', what: 'new graphs, reminder and assignment panels, keepsakes, codex topics and tooltips', uses: (_mod, out) => !!out.uses?.includes('panels') },
  // Runtime 0.3.0 (Localisation.cs): lang/<Language>.json, read by the merge and shown through the game's Localize.
  { version: '0.3.0', what: 'translations into the game’s other languages', uses: (_mod, out) => !!out.lang && Object.keys(out.lang).length > 0 },
  // Runtime 0.3.0 (AudioBridge): audio/*.ogg and *.wav played by "mod:<id>/<name>"; older kits leave such a name silent.
  { version: '0.3.0', what: 'its own music and sounds', uses: (_mod, out) => !!out.uses?.includes(AUDIO_USE) || Object.keys(out.audio ?? {}).length > 0 },
  // Runtime 0.4.0 (CodeMods, CodeCompiler): code/**/*.cs compiled in the game, the Story Kit API 1. Older kits ignore
  // the code folder, so a mod with code needs this one.
  { version: CODE_KIT, what: 'C# code', uses: mod => (mod.code?.length ?? 0) > 0 },
  // Runtime 0.6.2 (WarStage): a story whose scene has no war table gets Rizia's when a mod war is in it; older kits
  // leave such a war without a map.
  { version: '0.6.2', what: 'a war on the war map outside Rizia', uses: mod => mod.pack !== 'StoryPack_Rizia' && mod.items.some(i => i.type === 'warop') },
  // Runtime 0.6.3 (ConversationEdits): an added scene may wait on a rule, and "$next" beside "$to" is where the line went.
  { version: '0.6.3', what: 'scenes, or lines that go on somewhere else, that play only while a rule holds, in the game’s conversations',
    uses: (_mod, out) => !!out.uses?.includes(WAY_ON_USE) },
  // Runtime 0.7.0 (ConversationEdits.Move): the "move" op.
  { version: '0.7.0', what: 'moved lines and answers of the game’s conversations', uses: (_mod, out) => !!out.uses?.includes(MOVE_USE) },
];

/**
 * A version's numbers ("0.2.0" → [0, 2, 0]); null when it isn't one. A suffix ("-beta") is ignored. Reads as the
 * runtime's KitVersion.Parse does: a "v" or "V" before it, ASCII digits only, and a part too big for an int isn't one.
 */
export function parseVersion(v: string): number[] | null {
  const m = /^\s*[vV]?([0-9]+)(?:\.([0-9]+))?(?:\.([0-9]+))?(?:[-+].*)?\s*$/.exec(v ?? '');
  if (!m) return null;
  const n = [m[1], m[2] ?? '0', m[3] ?? '0'].map(Number);
  return n.every(x => x <= 2147483647) ? n : null;
}
/** Compares two versions: negative when a is older than b. Versions that aren't versions count as the oldest. */
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a) ?? [-1, 0, 0], y = parseVersion(b) ?? [-1, 0, 0];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** The lowest Story Kit a mod needs, and the features that need more than the first. */
export function requiredKit(mod: Mod, out: Compiled): { version: string; because: KitFeature[] } {
  const because = KIT_FEATURES.filter(f => { try { return f.uses(mod, out); } catch { return false; } });
  const version = because.reduce((v, f) => compareVersions(f.version, v) > 0 ? f.version : v, FIRST_KIT);
  return { version, because: because.filter(f => f.version === version) };
}
