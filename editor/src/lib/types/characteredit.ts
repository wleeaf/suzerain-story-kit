// A game character edit: one of the game's own people (CharacterData, any story) with a new name as shown, role,
// colour or portrait. A thin face over the records block (types/recordedit.ts, through types/gamerec.ts): each field
// changed is a "$patch" with "$expect" (the fingerprint of the game's value when the character was picked), so a game
// update that changes it makes the runtime skip that change and say so. The portrait is one of the mod's pictures
// (served by the runtime's image bridge as "mod:<id>/<name>") or another of the game's portraits.
import { rxEntry, rxFiles, rxOf } from '../records.ts';
import type { RecChange } from './recordedit.ts';
import { compileChanges, noteRecord, recOf, setChange, stale } from './gamerec.ts';
import { PORTRAIT_FIT } from './character.ts';
import type { ContentType, Source } from './schema.ts';

const FILE = 'CharacterData', P = 'CharacterProperties';
const F = { name: `${P}.CharacterName`, role: `${P}.CharacterTitle`, colour: `${P}.ColourHexCode`, portrait: `${P}.PortraitImagePath` };
const WORD: Record<string, string> = { [F.name]: 'name', [F.role]: 'role', [F.colour]: 'colour', [F.portrait]: 'portrait' };

/** The game's people of the story, by the name they are shown with (the player and stage-direction voices left out). */
const people: Source = (_ix, mod) => (rxEntry(rxOf(mod.pack), FILE)?.records ?? [])
  .filter(r => !r.IsWIP && !r[P]?.IsPlayer && !/italic/i.test(String(r.NameInDatabase)))
  .map(r => ({ value: String(r.NameInDatabase), label: String(r[P]?.CharacterName || r.NameInDatabase), detail: [r[P]?.CharacterTitle, r.NameInDatabase].filter(x => x && x !== '-').join(' · ') }));

/** The game's portraits (every story's), to give a character another's face. */
export const gamePortraits: Source = () => {
  const seen = new Map<string, string>();
  for (const rx of Object.values(rxFiles)) for (const r of rxEntry(rx, FILE)?.records ?? []) {
    const p = String(r[P]?.PortraitImagePath ?? '');
    if (p && !seen.has(p)) seen.set(p, String(r[P]?.CharacterName || r.NameInDatabase));
  }
  return [...seen].sort((a, b) => a[1].localeCompare(b[1])).map(([v, who]) => ({ value: v, label: who, detail: v }));
};

const hex = (s: string) => { const c = s.trim(); return c ? (c.startsWith('#') ? c : '#' + c).toUpperCase() : ''; };

export const characteredit: ContentType = {
  id: 'characteredit', label: 'game character edit', plural: 'Game character edits', icon: 'Ç', formNo: '5C', formName: 'Amendment to a personnel file',
  help: 'Change one of the game’s own people, in any story: the name shown above their lines, the role under it, their colour or their portrait. Leave a field empty to keep the game’s. Your mod holds only your changes; if a game update changes what you changed, the game skips that change and the load report says so.',
  title: { label: 'Name of this change', hint: 'For you and the load report only.', placeholder: 'e.g. Hugo grows older', fresh: 'Changes to a game character' },
  keyWord: 'CharacterEdit',
  parts: [
    { title: 'The character', fields: [
      { key: 'record', kind: 'recpick', files: [FILE], source: people, label: 'Character of the game', hint: 'Search by name or role.', placeholder: 'Pick a character' },
      { key: 'original', kind: 'recshow', label: 'As the game has them', hint: 'From your game. It is not copied into your mod.',
        at: it => it.record ? { file: FILE, name: it.record, paths: [F.name, F.role, F.colour, F.portrait] } : null },
    ] },
    { title: 'What changes', fields: [
      { key: 'newName', kind: 'text', label: 'Name', hint: 'As the game shows it above their lines and among the people present. Their lines stay theirs.', placeholder: 'Empty: keep the game’s' },
      { key: 'newRole', kind: 'text', label: 'Role', hint: 'The line under their name: a job, a party, a title.', placeholder: 'Empty: keep the game’s' },
      { key: 'newColour', kind: 'text', swatch: true, label: 'Colour', hint: 'Their name’s colour above their lines, as #rrggbb.', placeholder: 'Empty: keep the game’s' },
      { key: 'portrait', kind: 'image', fit: PORTRAIT_FIT, label: 'New portrait', hint: 'One of your pictures: square, 278×278 pixels, like the game’s. Shown beside their lines, among the people present and on the councillors’ reactions.', empty: 'Keep the game’s' },
      { key: 'gamePortrait', kind: 'pick', source: gamePortraits, label: 'Or another of the game’s portraits', hint: 'Someone else’s face from the game, if you upload none.', placeholder: 'Empty: keep the game’s' },
    ] },
  ],
  defaults: () => ({ record: '', expects: {} as Record<string, string>, newName: '', newRole: '', newColour: '', portrait: '', gamePortrait: '' }),
  migrate: it => { if (!it.expects || typeof it.expects !== 'object' || Array.isArray(it.expects)) it.expects = {}; },
  picked: (it, _key, pack) => { const e: Record<string, string> = {}; if (it.record) noteRecord(e, pack, FILE, it.record); it.expects = e; },
  summary: it => !it.record ? 'no character picked'
    : [it.record, ...(['newName', 'newRole', 'newColour'] as const).filter(k => String(it[k] ?? '').trim()).map(k => ({ newName: 'name', newRole: 'role', newColour: 'colour' })[k]), it.portrait || it.gamePortrait ? 'portrait' : ''].filter(Boolean).join(' · '),

  where: it => ({ where: it.record ? `Wherever ${it.record} appears: conversations, the decree panel’s reactions, the codex` : 'No character picked' }),

  check(it, ctx) {
    if (!it.record) { ctx.err('Pick the character of the game to change.'); return; }
    const c = String(it.newColour ?? '').trim();
    if (c && !/^#?[0-9A-Fa-f]{6}$/.test(c)) ctx.err(`The colour “${c}” isn’t a colour like #7A2E2E.`);
    if (it.portrait && it.gamePortrait) ctx.warn('It has a picture of yours and one of the game’s; yours is used.');
    if (![it.newName, it.newRole, it.newColour, it.portrait, it.gamePortrait].some(x => String(x ?? '').trim())) ctx.warn('It changes nothing yet. Fill in what changes.');
    if (String(it.newName ?? '').trim() && String(it.newName).trim() !== String(it.newName)) ctx.warn('The name starts or ends with a space.');
    if (!rxOf(ctx.pack)) { ctx.warn(`Connect the records index of ${ctx.storyName} (Set up, step 3) to check this change against your game.`); return; }
    if (!recOf(ctx.pack, FILE, it.record)) { ctx.err(`Your game has no character “${it.record}” in ${ctx.storyName}.`); return; }
    if (it.gamePortrait && !gamePortraits(null, ctx.mod).some(o => o.value === it.gamePortrait)) ctx.warn(`No character of the game has the portrait “${it.gamePortrait}”; the game may show an empty frame.`);
    const moved = stale(it, ctx.pack, usedPaths(it));
    if (moved.length) ctx.err(`The game changed this character since you wrote your change (${moved.map(p => WORD[p] ?? p).join(', ')}), so the game will skip that part. Read it again; if your change still fits, click “It still fits”.`);
  },

  compile(it, ctx) {
    if (!it.record) return;
    const name = it.record as string;
    const ch: RecChange[] = [];
    const set = (path: string, v: unknown) => ch.push(setChange(ctx, it, FILE, name, path, v));
    if (String(it.newName ?? '').trim()) set(F.name, String(it.newName).trim());
    if (String(it.newRole ?? '').trim()) set(F.role, String(it.newRole).trim());
    if (String(it.newColour ?? '').trim()) set(F.colour, hex(String(it.newColour)));
    const pic = it.portrait ? ctx.image(it.portrait, 'The new portrait') : String(it.gamePortrait ?? '').trim();
    if (pic) set(F.portrait, pic);
    compileChanges(ctx, it.key, FILE, name, ch);
  },
};

/** The character's fields an edit changes (whose fingerprints matter). */
function usedPaths(it: any): [string, string, string][] {
  const out: string[] = [];
  if (String(it.newName ?? '').trim()) out.push(F.name);
  if (String(it.newRole ?? '').trim()) out.push(F.role);
  if (String(it.newColour ?? '').trim()) out.push(F.colour);
  if (it.portrait || String(it.gamePortrait ?? '').trim()) out.push(F.portrait);
  return out.map(p => [FILE, it.record, p]);
}
