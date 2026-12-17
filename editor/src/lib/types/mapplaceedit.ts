// A game map place edit: one of the game's own places on the map (MapTokenData, any story) with new words (name,
// subtitle, description), a new picture, and statuses shown while rules hold. A thin face over the records block
// (types/recordedit.ts, through types/gamerec.ts): each field changed is a "$patch" with "$expect" (the fingerprint of
// the game's value when the place was picked); a group of the game's conditional statuses taken off the place is a
// "$removeFrom" by name.
//
// Statuses while a rule holds use the game's own conditional status groups (ConditionalTokenStatusEffectGroupData, as
// Sordland's cities show "Polio pandemic" while its rule holds): one new group of the mod's, its rows "<status> while
// <rule>", added to the place's ConditionalStatusEffectGroups. The game checks the rules itself.
import { valueAt } from '../records.ts';
import { kindOptions } from '../luafns.ts';
import type { RecChange } from './recordedit.ts';
import { compileChanges, noteRecord, recOf, setChange, stale } from './gamerec.ts';
import { rxOf } from '../records.ts';
import type { ContentType, Source } from './schema.ts';

const FILE = 'MapTokenData', M = 'MapTokenProperties', GROUPS = 'StatusEffectsProperties.ConditionalStatusEffectGroups';
const F = { title: `${M}.Title`, subtitle: `${M}.Subtitle`, picture: `${M}.ImagePath`, description: 'DescriptionProperties.Description' };
const WORD: Record<string, string> = { [F.title]: 'name', [F.subtitle]: 'subtitle', [F.picture]: 'picture', [F.description]: 'description' };
const GROUP_FILE = 'ConditionalTokenStatusEffectGroupData';

export const newStatusRow = () => ({ status: '', rule: '' });
/** The statuses a row can show: the mod's and the game's (luafns' "status" kind). */
const statuses: Source = (ix, mod) => kindOptions('status', { ix, mod });
/** The game's conditional status groups on the picked place. */
const placeGroups = (pack: string, place: string) => ((valueAt(recOf(pack, FILE, place), GROUPS) as string[] | undefined) ?? []).filter(x => typeof x === 'string');
const groupsOf: Source = (_ix, mod, row, parent) => placeGroups(mod.pack, parent?.record ?? row?.record ?? '').map(g => {
  const rows = (valueAt(recOf(mod.pack, GROUP_FILE, g), 'ConditionalTokenStatusEffectGroupProperties.StatusEffectConditions') as any[] | undefined) ?? [];
  return { value: g, label: g.replace(/_/g, ' '), detail: rows.length ? rows.map(r => r.StatusEffect).join(', ') : 'no statuses' };
});

export const mapplaceedit: ContentType = {
  id: 'mapplaceedit', label: 'game map place edit', plural: 'Game map place edits', icon: 'Ṁ', formNo: '5M', formName: 'Amendment to a survey notice',
  help: 'Change one of the game’s own places on the map, in any story: its name, subtitle, picture or description, as its information shows them, and the statuses it shows while rules hold. Leave a field empty to keep the game’s. Your mod holds only your changes; if a game update changes what you changed, the game skips that change and the load report says so.',
  title: { label: 'Name of this change', hint: 'For you and the load report only.', placeholder: 'e.g. Holsord in ruins', fresh: 'Changes to a game map place' },
  keyWord: 'PlaceEdit',
  parts: [
    { title: 'The place', fields: [
      { key: 'record', kind: 'recpick', files: [FILE], label: 'Place of the game', hint: 'Search by name.', placeholder: 'Pick a place' },
      { key: 'original', kind: 'recshow', label: 'As the game has it', hint: 'From your game. It is not copied into your mod.',
        at: it => it.record ? { file: FILE, name: it.record, paths: [F.title, F.subtitle, F.picture, F.description, GROUPS], names: { Title: 'name', Subtitle: 'subtitle', Description: 'description', ConditionalStatusEffectGroups: 'status groups' } } : null },
    ] },
    { title: 'Its information', fields: [
      { key: 'newTitle', kind: 'text', label: 'Name', hint: 'On the map and at the top of its information.', placeholder: 'Empty: keep the game’s' },
      { key: 'newSubtitle', kind: 'text', label: 'Subtitle', hint: 'One line under its name, e.g. the region.', placeholder: 'Empty: keep the game’s' },
      { key: 'picture', kind: 'image', label: 'New picture', hint: 'One of your pictures, shown in its information. The game’s pictures there are square.', empty: 'Keep the game’s' },
      { key: 'newDescription', kind: 'longtext', rows: 4, label: 'Description', hint: 'Its information text. A blank line starts a new paragraph.', placeholder: 'Empty: keep the game’s' },
      { key: 'appendDescription', kind: 'longtext', rows: 3, label: 'Add a paragraph to the description', hint: 'Added after the game’s description (or your new one).', placeholder: 'Empty: nothing added' },
    ] },
    { title: 'Statuses while a rule holds', fields: [
      { key: 'statuses', kind: 'list', label: 'Shows a status while', hint: 'The game checks each rule itself and shows the status on the place while it holds, as it does for its own (Sordland’s cities during the polio pandemic).', addLabel: '+ Add a status', itemLabel: 'Status', make: newStatusRow,
        fields: [
          { key: 'status', kind: 'pick', source: statuses, label: 'Status', hint: 'One of yours (Map place statuses) or one of the game’s.', placeholder: 'Pick a status' },
          { key: 'rule', kind: 'rule', label: 'While', hint: 'Shown while this holds.', empty: 'Pick a rule' },
        ] },
      { key: 'dropGroups', kind: 'list', label: 'Take off the game’s statuses', hint: 'A group of the game’s conditional statuses on this place, no longer shown on it.', addLabel: '+ Take off a group', itemLabel: 'Group', make: () => ({ group: '' }),
        fields: [{ key: 'group', kind: 'pick', source: groupsOf, label: 'Group of the game', hint: 'With the statuses it shows.', placeholder: 'Pick a group' }] },
    ] },
  ],
  defaults: () => ({ record: '', expects: {} as Record<string, string>, newTitle: '', newSubtitle: '', picture: '', newDescription: '', appendDescription: '', statuses: [] as ReturnType<typeof newStatusRow>[], dropGroups: [] as { group: string }[] }),
  migrate: it => {
    if (!it.expects || typeof it.expects !== 'object' || Array.isArray(it.expects)) it.expects = {};
    if (!Array.isArray(it.statuses)) it.statuses = [];
    if (!Array.isArray(it.dropGroups)) it.dropGroups = [];
  },
  picked: (it, _key, pack) => { const e: Record<string, string> = {}; if (it.record) noteRecord(e, pack, FILE, it.record); it.expects = e; },
  summary: it => !it.record ? 'no place picked' : [it.record,
    ...(['newTitle', 'newSubtitle', 'newDescription'] as const).filter(k => String(it[k] ?? '').trim()).map(k => ({ newTitle: 'name', newSubtitle: 'subtitle', newDescription: 'description' })[k]),
    it.picture ? 'picture' : '', it.statuses.length ? `${it.statuses.length} status${it.statuses.length > 1 ? 'es' : ''}` : '', it.dropGroups.length ? `${it.dropGroups.length} taken off` : ''].filter(Boolean).join(' · '),

  where: it => ({ where: it.record ? `On the map: ${it.record} and its information panel` : 'No place picked' }),

  check(it, ctx) {
    if (!it.record) { ctx.err('Pick the place of the game to change.'); return; }
    const words = [it.newTitle, it.newSubtitle, it.picture, it.newDescription, it.appendDescription].some(x => String(x ?? '').trim());
    if (!words && !it.statuses.length && !it.dropGroups.length) ctx.warn('It changes nothing yet. Fill in what changes.');
    const known = new Set(statuses(ctx.ix, ctx.mod).map(o => o.value));
    (it.statuses as any[]).forEach((r, i) => {
      const n = `Status ${i + 1}`;
      if (!r.status) ctx.err(`${n} doesn’t say which status. Pick one.`);
      else if (!known.has(r.status)) ctx.err(`${n} is “${r.status}”, which is neither one of your statuses nor one of ${ctx.storyName}’s.`);
      if (!String(r.rule ?? '').trim()) ctx.err(`${n} has no rule, so the editor can’t tell when to show it. Add one (“true”: always).`);
      ctx.checkExpr(`The rule of ${n.toLowerCase()}`, r.rule, 'condition');
      const own = ctx.mod.items.find(x => x.key === r.status && x.type === 'mapstatus');
      if (own && own.show === 'start') ctx.warn(`${n} is your status “${own.title}”, which also shows on ${own.place || 'its own place'} from the start.`);
    });
    const drops = (it.dropGroups as any[]).map(d => d.group).filter(Boolean);
    if ((it.dropGroups as any[]).some(d => !d.group)) ctx.err('A group to take off isn’t picked. Pick it, or remove the row.');
    if (new Set(drops).size < drops.length) ctx.warn('A group is taken off twice.');
    if (!rxOf(ctx.pack)) { ctx.warn(`Connect the records index of ${ctx.storyName} (Set up, step 3) to check this change against your game.`); return; }
    if (!recOf(ctx.pack, FILE, it.record)) { ctx.err(`Your game has no place “${it.record}” in ${ctx.storyName}.`); return; }
    const has = placeGroups(ctx.pack, it.record);
    for (const g of drops) if (!has.includes(g)) ctx.err(`The place has no group “${g}” of the game (any more). Pick again.`);
    const moved = stale(it, ctx.pack, usedPaths(it));
    if (moved.length) ctx.err(`The game changed this place since you wrote your change (${moved.map(p => WORD[p] ?? p).join(', ')}), so the game will skip that part. Read it again; if your change still fits, click “It still fits”.`);
  },

  compile(it, ctx) {
    if (!it.record) return;
    const name = it.record as string;
    const ch: RecChange[] = [];
    const set = (path: string, v: unknown) => ch.push(setChange(ctx, it, FILE, name, path, v));
    if (String(it.newTitle ?? '').trim()) set(F.title, String(it.newTitle).trim());
    if (String(it.newSubtitle ?? '').trim()) set(F.subtitle, String(it.newSubtitle).trim());
    if (it.picture) set(F.picture, ctx.image(it.picture, 'The new picture'));
    const para = String(it.appendDescription ?? '').trim();
    if (String(it.newDescription ?? '').trim()) set(F.description, para ? `${String(it.newDescription).trimEnd()}\n\n${para}` : it.newDescription);
    else if (para) ch.push({ op: 'text', path: F.description, text: '\n\n' + para });
    for (const d of it.dropGroups as { group: string }[]) if (d.group) ch.push({ op: 'remove', path: GROUPS, value: d.group, label: d.group });
    const rows = (it.statuses as any[]).filter(r => r.status && String(r.rule ?? '').trim());
    if (rows.length) {
      const g = `${it.key}_Statuses`;
      ctx.claim(g);
      ctx.add(GROUP_FILE, ctx.entity(g, {
        ConditionalTokenStatusEffectGroupProperties: { StatusEffectConditions: rows.map(r => ({ Condition: String(r.rule).trim(), StatusEffect: r.status })) },
      }, `${ctx.prefix}/Tokens/Token Status Effects/Conditional Effects/${ctx.mod.name}`));
      ch.push({ op: 'append', path: GROUPS, values: [g] });
    }
    compileChanges(ctx, it.key, FILE, name, ch);
  },
};

/** The place's fields an edit replaces (whose fingerprints matter). */
function usedPaths(it: any): [string, string, string][] {
  const out: string[] = [];
  if (String(it.newTitle ?? '').trim()) out.push(F.title);
  if (String(it.newSubtitle ?? '').trim()) out.push(F.subtitle);
  if (it.picture) out.push(F.picture);
  if (String(it.newDescription ?? '').trim()) out.push(F.description);
  return out.map(p => [FILE, it.record, p]);
}
