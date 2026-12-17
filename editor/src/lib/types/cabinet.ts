// The government panel (ConnectionsPanelData: pages of posts, each held by a person or vacant). Two friendly forms over
// the records block ("$clone", types/recordedit.ts through types/gamerec.ts), so a new record is shaped exactly as
// the game's are, also after a game update adds fields:
//   a cabinet member: a new person of the panel (ConnectionData: name, title, picture, party), who can hold any post
//     ("Put someone in a position", AssignConnection), and may hold one of the game's posts from the start;
//   a government post: a new post on one of the panel's pages (ConnectionPositionData, put in the page's list of
//     posts), held from the start by one of the game's people or the mod's, or vacant.
// Both are offered wherever a change names a person or a post (lib/recordkinds.ts FILE_TYPE).
import { rxEntry, rxFiles, rxOf, valueAt, type RxFile } from '../records.ts';
import { kindOptions } from '../luafns.ts';
import type { RecChange } from './recordedit.ts';
import { compileChanges, recOf, setChange } from './gamerec.ts';
import type { ContentType, Ctx, Source } from './schema.ts';

const PERSON = 'ConnectionData', POST = 'ConnectionPositionData';
const CP = 'ConnectionProperties', PP = 'ConnectionPositionProperties';
/** The page files of the panel and the group each keeps its posts in. */
export const PAGE_FILES: Record<string, string> = { AdvisorsPageData: 'AdvisorsPageProperties', FactionsPageData: 'FactionsPageProperties', CompositionPageData: 'CompositionPageProperties' };

/** The first record of a file to copy: the story's own, else another story's (the database holds every story's). */
export function templateOf(pack: string, file: string): string {
  const pick = (rx: RxFile | null | undefined) => String((rxEntry(rx, file)?.records ?? []).find(r => !r.IsWIP)?.NameInDatabase ?? '');
  return pick(rxOf(pack)) || Object.values(rxFiles).map(pick).find(Boolean) || '';
}
/** The pages of the story's government panel, with the file each is in. */
export function pagesOf(pack: string): { name: string; file: string; label: string; posts: string[] }[] {
  const rx = rxOf(pack);
  return Object.entries(PAGE_FILES).flatMap(([file, g]) => (rxEntry(rx, file)?.records ?? []).filter(r => !r.IsWIP)
    .map(r => ({ name: String(r.NameInDatabase), file, label: String(r[g]?.Name || r.NameInDatabase), posts: (r[g]?.Positions ?? []) as string[] })));
}
const pages: Source = (_ix, mod) => pagesOf(mod.pack).map(p => ({ value: p.name, label: p.label, detail: `${p.posts.length} posts · ${p.name}` }));
/** The places on a page a new post can take ("1": first … "n+1": last). */
const placesOn: Source = (_ix, mod, it) => {
  const p = pagesOf(mod.pack).find(x => x.name === it?.page);
  if (!p) return [];
  const who = (post: string) => String(valueAt(recOf(mod.pack, POST, post), `${PP}.Name`) || post);
  return [...p.posts.map((post, i) => ({ value: String(i), label: `${i + 1}. Before ${who(post)}`, detail: post })), { value: String(p.posts.length), label: `${p.posts.length + 1}. Last`, detail: 'After every post of the page' }];
};
/** The game's posts of the story (to hold one from the start). */
const gamePosts: Source = (_ix, mod) => (rxEntry(rxOf(mod.pack), POST)?.records ?? []).filter(r => !r.IsWIP)
  .map(r => ({ value: String(r.NameInDatabase), label: String(r[PP]?.Name || r.NameInDatabase), detail: `${r.NameInDatabase}${r[PP]?.AssignedConnection ? ` · now ${r[PP].AssignedConnection}` : ' · vacant'}` }));
const people: Source = (ix, mod) => kindOptions('connection', { ix, mod });
/** The pictures of the game's people (codex portraits), to give a new person one of them. */
const gamePictures: Source = () => {
  const seen = new Map<string, string>();
  for (const rx of Object.values(rxFiles)) for (const r of rxEntry(rx, PERSON)?.records ?? []) {
    const p = String(r[CP]?.ImagePath ?? ''); if (p && !seen.has(p)) seen.set(p, String(r[CP]?.Name || r.NameInDatabase));
  }
  return [...seen].sort((a, b) => a[1].localeCompare(b[1])).map(([v, who]) => ({ value: v, label: who, detail: v }));
};
/** The game's routines that put someone in a post (AssignConnection(page, post, …)), which may replace who holds it. */
export function postRoutines(pack: string, post: string): string[] {
  const re = new RegExp(`AssignConnection\\(\\s*"[^"]*"\\s*,\\s*"${post.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`);
  return (rxEntry(rxOf(pack), 'ConditionalInstructionData')?.records ?? []).filter(r => !r.IsWIP && re.test(JSON.stringify(r))).map(r => String(r.NameInDatabase));
}
function checkTemplate(ctx: Ctx, file: string, what: string) {
  if (!templateOf(ctx.pack, file)) ctx.err(`The editor has no ${what} of the game to copy. Connect the records index (Set up, step 3).`);
}
function checkPostHolder(ctx: Ctx, post: string, who: string) {
  const r = postRoutines(ctx.pack, post);
  if (r.length) ctx.warn(`The game’s routines put people in “${post}” themselves (${r.slice(0, 3).join(', ')}${r.length > 3 ? ', …' : ''}), so ${who} may be replaced when they run.`);
}

export const cabinet: ContentType = {
  id: 'cabinet', label: 'cabinet member', plural: 'Cabinet members', icon: 'P', formNo: '4P', formName: 'Appointment',
  help: 'A new person of the government panel: their name, a line under it, a picture and a party. They can hold any post: from the start (below), or once a change puts them there (“Put someone in a position”). A new post of your own is a “government post”.',
  title: { label: 'Name', hint: 'As the government panel shows it.', placeholder: 'e.g. Lena Voss', fresh: 'New cabinet member' },
  keyWord: 'Connection',
  parts: [
    { title: 'Who they are', fields: [
      { key: 'role', kind: 'text', label: 'Line under the name', hint: 'Most of the game’s people have none: their post says what they do.', placeholder: 'Empty: none' },
      { key: 'picture', kind: 'image', label: 'Picture', hint: 'One of your pictures, as the panel shows a person. The game uses its codex portraits.', empty: 'None' },
      { key: 'gamePicture', kind: 'pick', source: gamePictures, label: 'Or a picture of the game’s', hint: 'Someone’s codex portrait, if you upload none.', placeholder: 'Empty: none' },
      { key: 'party', kind: 'text', label: 'Party or group', hint: 'Shown beside them; most of the game’s people have none.', placeholder: 'Empty: none' },
      { key: 'partyPicture', kind: 'image', label: 'Its emblem', hint: 'One of your pictures.', empty: 'None' },
    ] },
    { title: 'Their post', fields: [
      { key: 'startPost', kind: 'pick', source: gamePosts, label: 'Holds from the start', hint: 'One of the game’s posts, which they hold from the story’s start. Empty: none until a change puts them in one.', placeholder: 'Empty: no post yet' },
    ] },
  ],
  defaults: () => ({ role: '', picture: '', gamePicture: '', party: '', partyPicture: '', startPost: '' }),
  summary: it => [it.startPost ? `holds ${it.startPost}` : 'no post yet', it.picture || it.gamePicture ? 'picture' : 'no picture'].join(' · '),

  where: it => ({ where: it.startPost ? `The government panel (the button on the right of the map), in ${it.startPost}` : 'The government panel, once a change puts them in a post' }),

  check(it, ctx) {
    if (!it.title.trim()) ctx.err('They have no name.');
    if (!it.picture && !it.gamePicture) ctx.warn('They have no picture: the panel shows an empty frame.');
    if (it.picture && it.gamePicture) ctx.warn('They have a picture of yours and one of the game’s; yours is used.');
    if (!rxOf(ctx.pack)) { ctx.warn(`Connect the records index of ${ctx.storyName} (Set up, step 3) to check this against your game.`); }
    checkTemplate(ctx, PERSON, 'person of the government panel');
    if (it.startPost) {
      if (rxOf(ctx.pack) && !recOf(ctx.pack, POST, it.startPost)) ctx.err(`${ctx.storyName} has no post “${it.startPost}”. Pick another.`);
      else checkPostHolder(ctx, it.startPost, it.title.trim() || 'they');
    } else if (!ctx.opened.has(it.key) && !ctx.mod.items.some(i => i.type === 'govpost' && i.holder === it.key) && !JSON.stringify(ctx.mod).includes(`"${it.key}\\")`))
      ctx.warn('They hold no post, and no change or post of your mod names them, so the panel never shows them.');
  },

  compile(it, ctx) {
    const tmpl = templateOf(ctx.pack, PERSON);
    if (!tmpl) return;
    const pic = it.picture ? ctx.image(it.picture, 'The picture') : String(it.gamePicture ?? '');
    const ch: RecChange[] = [
      { op: 'set', path: `${CP}.Name`, value: it.title.trim() },
      { op: 'set', path: `${CP}.Title`, value: String(it.role ?? '').trim() },
      { op: 'set', path: `${CP}.ImagePath`, value: pic },
      { op: 'set', path: `${CP}.AffiliationName`, value: String(it.party ?? '').trim() },
      { op: 'set', path: `${CP}.AffiliationImagePath`, value: it.partyPicture ? ctx.image(it.partyPicture, 'The emblem') : '' },
    ];
    compileChanges(ctx, it.key, PERSON, tmpl, ch, 'new');
    if (it.startPost && recOf(ctx.pack, POST, it.startPost)) compileChanges(ctx, `${it.key}_Holds`, POST, it.startPost, [setChange(ctx, it, POST, it.startPost, `${PP}.AssignedConnection`, it.key)]);
  },
};

export const govpost: ContentType = {
  id: 'govpost', label: 'government post', plural: 'Government posts', icon: 'O', formNo: '4O', formName: 'Establishment of a post',
  help: 'A new post on a page of the government panel (a minister, a councillor, a seat), held by one of the game’s people or of yours, or vacant. A change can put someone else in it later (“Put someone in a position”).',
  title: { label: 'Name of the post', hint: 'As the government panel shows it, above the person who holds it.', placeholder: 'e.g. Minister of Bridges', fresh: 'New government post' },
  keyWord: 'Position',
  parts: [
    { title: 'Where it is', fields: [
      { key: 'page', kind: 'pick', source: pages, label: 'Page of the government panel', hint: 'The page it is listed on.', placeholder: 'Pick a page' },
      { key: 'place', kind: 'pick', source: placesOn, label: 'Place on the page', hint: 'Before one of the page’s posts, or last.', placeholder: 'Last' },
    ] },
    { title: 'Who holds it', fields: [
      { key: 'holder', kind: 'pick', source: people, label: 'Held from the start by', hint: 'One of your cabinet members or one of the game’s people. Empty: vacant.', placeholder: 'Vacant' },
      { key: 'hideVacant', kind: 'yesno', label: 'Hidden while vacant', hint: 'Yes: the page shows it only while someone holds it.' },
    ] },
  ],
  defaults: () => ({ page: '', place: '', holder: '', hideVacant: false }),
  summary: it => `${it.page || 'no page'} · ${it.holder ? `held by ${it.holder}` : 'vacant'}`,

  where: it => ({ where: `The government panel (the button on the right of the map)${it.page ? `, on ${it.page}` : ''}` }),

  check(it, ctx) {
    const list = pagesOf(ctx.pack);
    if (!it.page) ctx.err('Pick the page of the government panel it is on.');
    else if (rxOf(ctx.pack) && !list.some(p => p.name === it.page)) ctx.err(`${ctx.storyName}’s government panel has no page “${it.page}”. Pick another.`);
    if (rxOf(ctx.pack) && !list.length) ctx.err(`${ctx.storyName} has no government panel.`);
    const p = list.find(x => x.name === it.page);
    if (p && it.place !== '' && it.place != null && !(Number(it.place) >= 0 && Number(it.place) <= p.posts.length)) ctx.err(`The page has ${p.posts.length} posts; pick the place again.`);
    if (it.holder && !people(ctx.ix, ctx.mod).some(o => o.value === it.holder)) ctx.err(`“${it.holder}” is neither one of your cabinet members nor one of ${ctx.storyName}’s people.`);
    if (!it.holder && it.hideVacant && !JSON.stringify(ctx.mod.items.filter(i => i !== it)).includes(`"${it.key}\\"`) && !ctx.mod.conversations.some(c => JSON.stringify(c).includes(it.key)))
      ctx.warn('It is vacant and hidden while vacant, and no change of your mod puts anyone in it, so it never shows.');
    checkTemplate(ctx, POST, 'post');
  },

  compile(it, ctx) {
    const p = pagesOf(ctx.pack).find(x => x.name === it.page);
    // a copy of one of the page's own posts, else any of the game's
    const tmpl = p?.posts.find(x => recOf(ctx.pack, POST, x)) || templateOf(ctx.pack, POST);
    if (!tmpl || !it.page) return;
    compileChanges(ctx, it.key, POST, tmpl, [
      { op: 'set', path: `${PP}.Name`, value: it.title.trim() },
      { op: 'set', path: `${PP}.AssignedConnection`, value: String(it.holder ?? '') },
      { op: 'set', path: `${PP}.IsNotificationActive`, value: false },
      { op: 'set', path: `${PP}.HideOnEmptyConnection`, value: !!it.hideVacant },
    ], 'new');
    const file = p?.file ?? 'AdvisorsPageData', list = `${PAGE_FILES[file]}.Positions`;
    const at = it.place === '' || it.place == null || !p || Number(it.place) >= p.posts.length ? null : Number(it.place);
    compileChanges(ctx, `${it.key}_OnPage`, file, it.page, [at === null ? { op: 'append', path: list, values: [it.key] } : { op: 'insert', path: list, at, values: [it.key] }]);
  },
};
