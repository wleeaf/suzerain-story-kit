// A character of the mod (the game's CharacterData): a person with a name, a role under it, a colour and a portrait,
// who can speak lines in the mod's conversations and in its edits of the game's, join and leave the people present
// (AddConversant), and be named wherever a change takes a character. The portrait is an uploaded picture, served to
// the game by the runtime's image bridge ("mod:<id>/<name>"). Optionally on the political compass at the story's end.
import { ofStory, type ContentType } from './schema.ts';

/** The game's portraits are square, 278 pixels a side. */
export const PORTRAIT_FIT = { w: 278, h: 278, what: 'a portrait' };

/** Whether one of the mod's codex entries is about the character (its title or a keyword is their name): the game then
 *  links their name to it (CharacterProperties.NoCodexEntry false), as it does for its own people. */
export const hasCodex = (mod: { items: { type: string; title: string; [k: string]: any }[] }, name: string) =>
  !!name.trim() && mod.items.some(i => i.type === 'codex' && (i.title.trim() === name.trim()
    || String(i.keywords ?? '').split(',').map(k => k.trim()).includes(name.trim())));

export const character: ContentType = {
  id: 'character', label: 'character', plural: 'Characters', icon: 'C', formNo: '2C', formName: 'Personnel file',
  help: 'A new person of the story: their name, the role shown under it, a colour and a portrait. Once made, they can speak lines in your conversations and in your edits of the game’s, join and leave the people present, and be picked wherever a change names a character. Write a codex entry with their name as its title and their name links to it, as the game’s own people do.',
  title: { label: 'Name', hint: 'As the game shows it above their lines and in the list of people present.', placeholder: 'e.g. Lena Voss', fresh: 'New character' },
  keyWord: 'Character',
  parts: [
    { title: 'Who they are', fields: [
      { key: 'role', kind: 'text', label: 'Role', hint: 'The line under their name: a job, a party, a title.', placeholder: 'e.g. Union Organiser' },
      { key: 'colour', kind: 'text', swatch: true, label: 'Colour', hint: 'Their name’s colour above their lines, as #rrggbb. The game gives each party or group one.', placeholder: '#7A2E2E' },
      { key: 'portrait', kind: 'image', fit: PORTRAIT_FIT, label: 'Portrait', hint: 'Square, 278×278 pixels, like the game’s: head and shoulders on a plain background. Shown beside their lines and among the people present.' },
    ] },
    { title: 'On the political compass', advanced: true, fields: [
      { key: 'compass', kind: 'yesno', label: 'On the compass', hint: 'The chart at the end of the story that places the player among the story’s politicians.' },
      { key: 'compassX', kind: 'number', min: -10, max: 10, label: 'Left to right', hint: '-10 (left) to 10 (right).', show: it => !!it.compass },
      { key: 'compassY', kind: 'number', min: -10, max: 10, label: 'Bottom to top', hint: '-10 (bottom) to 10 (top).', show: it => !!it.compass },
    ] },
  ],
  defaults: () => ({ role: '', colour: '#7A2E2E', portrait: '', compass: false, compassX: 0, compassY: 0 }),
  summary: it => [it.role || 'no role', it.portrait ? 'portrait' : 'no portrait'].join(' · '),

  check(it, ctx) {
    if (!it.portrait) ctx.warn('They have no portrait: the game shows an empty frame beside their lines. Upload one under “Who they are”.');
    if (it.colour && !/^#?[0-9A-Fa-f]{6}$/.test(String(it.colour).trim())) ctx.err(`The colour “${it.colour}” isn’t a colour like #7A2E2E.`);
    const game = (ctx.ix.entities.CharacterData ?? []).find(c => !c.mine && c.title === it.title.trim() || c.name === it.title.trim());
    if (game) ctx.warn(`The game already has a character called “${it.title.trim()}”. Players may mix them up.`);
    if (it.compass && !ofStory(ctx.ix, 'CompassCharacterGroupData', ctx.pack).length) ctx.err(`${ctx.storyName} has no political compass to put them on.`);
  },

  compile(it, ctx) {
    const colour = String(it.colour ?? '').trim();
    ctx.add('CharacterData', ctx.entity(it.key, {
      CharacterProperties: {
        IsPlayer: false, NoCodexEntry: !hasCodex(ctx.mod, it.title),
        CharacterName: it.title.trim(), ColourHexCode: colour ? (colour.startsWith('#') ? colour : '#' + colour).toUpperCase() : '#000000',
        CharacterTitle: it.role.trim() || '-', PortraitImagePath: ctx.image(it.portrait, 'The portrait'),
      },
    }, `${ctx.prefix}/Characters/${ctx.mod.name}`));
    if (it.compass) {
      const group = ofStory(ctx.ix, 'CompassCharacterGroupData', ctx.pack)[0];
      if (!group) return;
      const name = `${it.key}_Compass`;
      ctx.claim(name);
      ctx.add('CompassCharacterData', ctx.entity(name, {
        CompassCharacterProperties: { GridX: Math.round(Number(it.compassX) || 0), GridY: Math.round(Number(it.compassY) || 0), Character: it.key },
      }, `${ctx.prefix}/Compass/Compass Characters/${ctx.mod.name}`));
      ctx.append('CompassCharacterGroupData', group.name, 'CompassCharacterGroupProperties', 'Characters', [name]);
    }
  },
};
