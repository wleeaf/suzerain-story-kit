// The main menu look: a picture of the mod's in place of the SUZERAIN logo, and a title block under the logo (a title
// between two fine gold rules and a subtitle), as 3.1's Zille War badge was. The menu is a Unity scene, not a database
// record, so this is a kit type (kit/MainMenuLook.json); the runtime puts it on the menu's maroon band whenever the menu
// shows (MainMenuLook.cs). The menu has one logo: when several mods have a look, the last mod in load order wins.
import type { ContentType, Ctx } from './schema.ts';
import type { ModImage } from '../model.ts';
import { fromBase64, pngHasClear } from '../images.ts';

/** The menu's maroon band, its logo's place in it (both in the menu's units: pixels at 1920×1080) and the game's own
 *  logo picture, as the runtime measured them in game. */
export const MENU_BAND = { w: 648, h: 160 };
export const MENU_LOGO = { w: 402, h: 78 };
export const GAME_LOGO = { w: 650, h: 126 };
export const MAX_TITLE = 40, MAX_SUBTITLE = 60;

/** Where the block's lines and the logo go in the band, y up from its bottom (the runtime's MainMenuLookKit.BlockFor
 *  and LogoPlace, for a band of the game's height). */
export function menuLayout(title: boolean, subtitle: boolean) {
  const { h: bandH } = MENU_BAND;
  const pad = 6, titleH = title ? 28 : 0, subH = subtitle ? 20 : 0;
  const block = title || subtitle ? pad + subH + (subtitle ? 3 : 0) + titleH + (title ? 4 : 0) : 0;
  const titleY = pad + (subtitle ? subH + 3 : 0) + titleH / 2, subY = pad + subH / 2 + (subtitle ? 3 : 0);
  // the logo is centred in the band; it moves up only as far as the block needs
  let logoMin = (bandH - MENU_LOGO.h) / 2, scale = 1;
  if (block) {
    const lo = block + 4, hi = bandH - 6;
    if (MENU_LOGO.h > hi - lo) { scale = (hi - lo) / MENU_LOGO.h; logoMin = lo; }
    else logoMin = Math.min(Math.max(logoMin, lo), hi - MENU_LOGO.h);
  }
  return { block, titleY, subY, logo: { w: MENU_LOGO.w * scale, h: MENU_LOGO.h * scale, min: logoMin } };
}

/** What may be wrong with a logo picture: too small for its place, of another shape, or with no clear parts. */
export function logoProblems(img: ModImage): string[] {
  const out: string[] = [];
  const name = `The logo picture “${img.name}”`;
  if (img.w < MENU_LOGO.w && img.h < MENU_LOGO.h)
    out.push(`${name} is ${img.w}×${img.h}; the logo’s place on the menu is ${MENU_LOGO.w}×${MENU_LOGO.h} at 1920×1080, so it will look soft. Upload one about ${GAME_LOGO.w}×${GAME_LOGO.h} (the game’s own logo).`);
  const want = MENU_LOGO.w / MENU_LOGO.h, have = img.w / img.h;
  if (have < want / 1.6) out.push(`${name} is ${img.w}×${img.h}, much taller for its width than the logo’s place (about ${Math.round(want)} to 1), so it is shown smaller to fit it. A wide picture fills the place best.`);
  else if (have > want * 1.6) out.push(`${name} is ${img.w}×${img.h}, much wider than the logo’s place (about ${Math.round(want)} to 1), so it is shown thinner to fit it.`);
  if (img.data) {
    // the header and the chunks before the pixels are in the first few KB of the file
    const head = fromBase64(img.data.slice(0, 64 * 1024 - (64 * 1024) % 4));
    if (pngHasClear(head) === false) out.push(`${name} has no clear (transparent) parts, so its background covers the menu’s maroon band as a box. Save it with a transparent background.`);
  }
  return out;
}

export const menulook: ContentType = {
  id: 'menulook', label: 'main menu look', plural: 'Main menu look', icon: '♛', formNo: '6D', formName: 'Frontispiece',
  help: 'How the game’s main menu shows your mod: a picture of yours in place of the SUZERAIN logo, and a title under it in the game’s own letters and gold, between two fine gold rules, with a line beneath. Shown whenever the main menu is. The menu has one logo: when several mods have a look, it shows the look of the last mod in the load order.',
  title: { label: 'Name, for you', hint: 'Only shown in this editor.', placeholder: 'e.g. The menu', fresh: 'Main menu look' },
  keyWord: 'MainMenuLook',
  parts: [
    { title: 'The logo', fields: [
      { key: 'logo', kind: 'image', empty: 'The game’s own logo', label: 'Logo picture',
        hint: `A PNG with a transparent background, in place of the SUZERAIN logo. The game’s own is ${GAME_LOGO.w}×${GAME_LOGO.h} pixels: a picture of about that size and shape fills the place best. Another shape is kept as it is, made smaller to fit.` },
    ] },
    { title: 'The title under it', fields: [
      { key: 'heading', kind: 'text', label: 'Title', placeholder: 'e.g. THE HAVAS BRIDGE', hint: `In the game’s gold and the menu’s heading letters, widely spaced. Capitals read best. At most ${MAX_TITLE} characters; a long one is made smaller to fit the band.` },
      { key: 'subtitle', kind: 'text', label: 'Line beneath', placeholder: 'e.g. A story of the Rizia campaign', hint: `Small, in italics, under the title. Leave it empty for none. At most ${MAX_SUBTITLE} characters.` },
      { key: 'rules', kind: 'yesno', label: 'Gold rules beside the title', hint: 'Two fine gold lines, one each side of the title, like the game’s own separators.' },
    ] },
  ],
  defaults: () => ({ logo: '', heading: '', subtitle: '', rules: true }),
  summary: it => [it.logo ? 'a logo of its own' : '', String(it.heading ?? '').trim() ? `“${String(it.heading).trim()}”` : ''].filter(Boolean).join(' and ') || 'nothing yet',

  check(it, ctx: Ctx) {
    const title = String(it.heading ?? '').trim(), sub = String(it.subtitle ?? '').trim();
    if (!it.logo && !title && !sub) ctx.warn('It has no logo, title or line beneath, so it changes nothing.');
    if (/[\r\n]/.test(title)) ctx.err('The title runs over more than one line; it takes one.');
    if (/[\r\n]/.test(sub)) ctx.err('The line beneath runs over more than one line; it takes one.');
    if (title.length > MAX_TITLE) ctx.err(`The title is ${title.length} characters long; it may be at most ${MAX_TITLE}.`);
    else if (title.length > 26) ctx.warn(`The title is ${title.length} characters long; the game makes it smaller to fit the band. A shorter one reads better.`);
    if (sub.length > MAX_SUBTITLE) ctx.err(`The line beneath is ${sub.length} characters long; it may be at most ${MAX_SUBTITLE}.`);
    const img = it.logo ? ctx.picture(it.logo) : undefined;
    if (img) for (const p of logoProblems(img)) ctx.warn(p);
    const looks = ctx.mod.items.filter(o => o.type === 'menulook');
    if (looks.length > 1 && looks.at(-1) !== it) ctx.warn('Your mod has another main menu look after this one; the menu shows one look, the last in your list.');
  },

  compile(it, ctx) {
    const title = String(it.heading ?? '').trim(), subtitle = String(it.subtitle ?? '').trim();
    const logo = ctx.image(it.logo, 'The logo');
    if (!logo && !title && !subtitle) return;
    const x: Record<string, any> = { name: it.key };
    if (logo) x.logo = logo;
    if (title) x.title = title;
    if (subtitle) x.subtitle = subtitle;
    x.rules = it.rules !== false;
    ctx.kit('MainMenuLook', x);
  },
};
