// Ids of what a mod adds, and the mod's characters among the game's: shared by the compiler and the editor's pages
// (which list the mod's characters as speakers without loading the compiler).
import type { GameIndex, IndexEntity } from './gameindex.ts';
import type { Mod } from './model.ts';
import { imageKey } from './images.ts';
import { newRecordFile } from './recordkinds.ts';
import { rxFiles, rxRecord } from './records.ts';

// Deterministic ids: "0x" + 4 hex digits of the mod's seed + 12 hex digits hashed from a stable path.
export function hash48(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).slice(0, 12).toUpperCase();
}

/** The id the record of a mod's item gets (Ctx.entity): what a line spoken by one of the mod's characters names. */
export const entityId = (mod: Pick<Mod, 'id' | 'idSeed'>, key: string) => '0x' + mod.idSeed + hash48(mod.id + '/entity/' + key);

/** The mod's characters (types/character.ts) as the game index lists the game's: they speak, join and leave like them.
 *  A new character made from one of the game's ("New record", types/recordedit.ts) is one too: its name, title and
 *  portrait are the ones it changes, else its template's (when a records index has it). */
export function modCharacters(mod: Pick<Mod, 'id' | 'idSeed' | 'pack' | 'items'>): IndexEntity[] {
  const made = (mod.items ?? []).filter(i => i.type === 'character' && i.key).map(i => ({
    id: entityId(mod, i.key), name: i.key, title: String(i.title ?? '').trim() || i.key, packs: [mod.pack], path: 'Your characters',
    characterTitle: String(i.role ?? '').trim() || '-', portrait: i.portrait ? imageKey(mod, i.portrait) : '', mine: true,
  }));
  const cloned = (mod.items ?? []).filter(i => newRecordFile(i) === 'CharacterData' && i.key).map(i => {
    const tmpl = Object.values(rxFiles).map(r => rxRecord(r, 'CharacterData', String(i.record ?? ''))).find(Boolean)?.CharacterProperties ?? {};
    const field = (f: string) => {
      const c = (Array.isArray(i.changes) ? i.changes : []).find((x: any) => x?.op === 'set' && x.path === `CharacterProperties.${f}`);
      return String(c ? c.value ?? '' : tmpl[f] ?? '').trim();
    };
    return { id: entityId(mod, i.key), name: i.key, title: field('CharacterName') || i.key, packs: [mod.pack], path: 'Your characters',
      characterTitle: field('CharacterTitle') || '-', portrait: field('PortraitImagePath'), mine: true };
  });
  return [...made, ...cloned];
}

/** The game index with the mod's characters among the game's (a copy; the index itself is left as it is). */
export function withModCharacters(ix: GameIndex, mod: Pick<Mod, 'id' | 'idSeed' | 'pack' | 'items'>): GameIndex {
  const mine = modCharacters(mod);
  if (!mine.length) return ix;
  return { ...ix, entities: { ...ix.entities, CharacterData: [...(ix.entities.CharacterData ?? []), ...mine] } };
}


/** A character as the game shows them: the mod's own (new, or cloned from a game record) by the name the player reads,
 *  anyone else by their name. */
export function characterShown(mod: Pick<Mod, 'id' | 'idSeed' | 'pack' | 'items'>, name: string): string {
  return modCharacters(mod).find(c => c.name === name)?.title || name;
}
