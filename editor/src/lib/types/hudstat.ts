// A stat of the mod on the game's top bar: an amount (the game's HUDStatData, like Budget), a word for a level (its
// HUDTextStatData, like The Neutral Lens's Ratings: Abysmal … Booming), or a meter beside the player's portrait with
// tiers (its HUDPortraitStatData, like The Neutral Lens's Stress). Its value is a memory item of the mod, changed by
// the mod's changes like any other. An amount or words are on the top bar from the start (a slot added to the story's
// HUDPanelData), or once a change shows it ("AddHUDSlot"); "RemoveHUDSlot" takes it away again. The game keeps the slots
// in that record only, not in saves: a yes/no memory item of the stat (its value's name and "_OnTopBar") holds whether
// it is shown, and Story Kit 0.3.0 sets it when a slot is added or removed and puts the slots back from it when a save
// is loaded (runtime HudSlotsKit). The top bar
// (HUDPanel) only makes amounts and words; the meter is the bottom-left panel's, which shows the one portrait stat of
// the story (Sordland and Rizia have none, The Neutral Lens has Stress).
import { keyBody, modSet, type VarType } from '../model.ts';
import { flagName, ofStory, type ContentType, type Ctx } from './schema.ts';

export const STAT_KINDS: [string, string][] = [['amount', 'An amount (like Budget)'], ['words', 'A word for a level (like Ratings)'], ['meter', 'A meter by the player’s portrait, with tiers (like Stress)']];
export const STAT_SHOWN: [string, string][] = [['start', 'From the start of the story'], ['change', 'Once a change shows it (“Show a top-bar stat”)']];
/** The icons the game's own top-bar stats use. */
export const STAT_ICONS: [string, string][] = [
  ['Icons/ui_icon_category_economy', 'Money'], ['Icons/ui_icon_wallet', 'Wallet'], ['Icons/ui_icon_crown', 'Crown'], ['Icons/ui_icon_category_energy', 'Energy'],
  ['Icons/ui_icon_stress', 'Stress'], ['Icons/ui_icon_connections_cabinet', 'People'], ['Icons/ui_icon_rifle', 'Rifle'], ['Icons/ui_icon_tank', 'Tank'],
  ['Icons/ui_icon_truck', 'Truck'], ['Icons/ui_icon_battleship', 'Battleship'], ['Icons/ui_icon_submarine', 'Submarine'], ['Icons/ui_icon_airsupport', 'Planes'], ['Icons/ui_icon_bomb', 'Bomb'],
];
const WORDS: [string, string, string][] = [['veryBad', 'VeryBadText', '-2'], ['bad', 'BadText', '-1'], ['neutral', 'NeutralText', '0'], ['good', 'GoodText', '1'], ['veryGood', 'VeryGoodText', '2']];
const isKind = (k: string) => (it: any) => it.kind === k;

/** The memory items of a stat: its value, and what its kind needs. */
export function statVars(it: any, mod: { id: string; name: string; variables: any[] } & Record<string, any>) {
  const body = keyBody(mod as any, it.key), set = modSet(mod as any);
  const n = (k: string) => flagName(set, 'Stat', `${body}${k}`);
  return { value: n(''), onTopBar: n('_OnTopBar'), max: n('_Max'), min: n('_Min'), total: n('_ModifiersTotal'), tier: n('_Tier'), tierStart: (i: number) => n(`_Tier${i + 1}_From`) };
}

/** The story's top bar (HUDPanelData). */
const hudOf = (ctx: Ctx) => ofStory(ctx.ix, 'HUDPanelData', ctx.pack)[0];

export const hudstat: ContentType = {
  id: 'hudstat', label: 'top-bar stat', plural: 'Top-bar stats', icon: '▤', formNo: '4H', formName: 'Instrument panel',
  help: 'A new stat on the game’s top bar: an amount like Budget, a word for a level like The Neutral Lens’s Ratings, or a meter by the player’s portrait like Stress. Its value is a memory item your changes and rules use like any other. An amount or a word is shown from the start, or once a change shows it; a meter is beside the player’s portrait.',
  title: { label: 'Name', hint: 'As the top bar shows it.', placeholder: 'e.g. Union Strength', fresh: 'New top-bar stat' },
  keyWord: 'HUDStat',
  parts: [
    { title: 'The stat', fields: [
      { key: 'kind', kind: 'select', options: STAT_KINDS, label: 'What it shows', hint: 'An amount, a word for a level, or a meter with tiers.' },
      { key: 'start', kind: 'number', label: 'Starting value', hint: 'Its value when the story begins.', show: it => it.kind !== 'words' },
      { key: 'start', kind: 'number', min: -2, max: 2, label: 'Starting level', hint: '-2 (the lowest word) to 2 (the highest).', show: isKind('words') },
      { key: 'min', kind: 'number', label: 'Lowest', hint: 'It never goes below this.', show: it => it.kind !== 'words' },
      { key: 'max', kind: 'number', label: 'Highest', hint: 'It never goes above this.', show: it => it.kind !== 'words' },
      { key: 'icon', kind: 'select', options: STAT_ICONS, label: 'Icon', hint: 'One of the game’s icons, beside it on the top bar.' },
      { key: 'picture', kind: 'image', label: 'Your own icon', hint: 'A small square picture, white on a clear background like the game’s. Used instead of the icon above.', empty: 'The icon above' },
      { key: 'coloured', kind: 'yesno', label: 'Coloured value', hint: 'The number turns red when it is below zero, as Sordland’s budget does.', show: isKind('amount') },
    ] },
    { title: 'Its words', fields: [
      { key: 'veryBad', kind: 'text', label: 'Level -2', hint: 'The lowest.', placeholder: 'e.g. Broken', show: isKind('words') },
      { key: 'bad', kind: 'text', label: 'Level -1', hint: '', placeholder: 'e.g. Weak', show: isKind('words') },
      { key: 'neutral', kind: 'text', label: 'Level 0', hint: '', placeholder: 'e.g. Steady', show: isKind('words') },
      { key: 'good', kind: 'text', label: 'Level 1', hint: '', placeholder: 'e.g. Growing', show: isKind('words') },
      { key: 'veryGood', kind: 'text', label: 'Level 2', hint: 'The highest.', placeholder: 'e.g. Unstoppable', show: isKind('words') },
    ] },
    { title: 'Its tiers', fields: [
      { key: 'lowerBetter', kind: 'yesno', label: 'Lower is better', hint: 'Like stress: the meter is good while low.', show: isKind('meter') },
      { key: 'tiers', kind: 'list', label: 'Tiers', hint: 'Each tier begins at a value; its changes run when the stat enters it (a new portrait with “Change portrait”, say).', show: isKind('meter'),
        addLabel: 'Add a tier', itemLabel: 'Tier', min: 1, make: () => ({ from: 0, changes: '' }), fields: [
          { key: 'from', kind: 'number', label: 'From', hint: 'The tier begins at this value.' },
          { key: 'changes', kind: 'changes', label: 'When it is reached', hint: 'Run when the stat enters this tier.', empty: 'No changes' },
        ] },
    ] },
    { title: 'On the top bar', fields: [
      { key: 'shown', kind: 'select', options: STAT_SHOWN, label: 'Shown', hint: 'From the start, or once a change shows it (“Show a top-bar stat”); “Hide a top-bar stat” takes it away again.', show: it => it.kind !== 'meter' },
    ] },
  ],
  defaults: () => ({ kind: 'amount', start: 0, min: 0, max: 100, icon: STAT_ICONS[0][0], picture: '', coloured: false,
    veryBad: '', bad: '', neutral: '', good: '', veryGood: '', lowerBetter: false, tiers: [{ from: 0, changes: '' }], shown: 'start' }),
  memory: (it, mod) => {
    const v = statVars(it, mod), what = `the top-bar stat “${it.title}”`;
    const num = (name: string, value: any, d: string) => ({ name, type: 'Integer' as VarType, value: String(Math.round(Number(value) || 0)), description: `Made by the editor: ${d}` });
    const out = [num(v.value, it.kind === 'words' ? Math.max(-2, Math.min(2, Number(it.start) || 0)) : it.start, `the value of ${what}.`)];
    if (it.kind !== 'words') out.push(num(v.max, it.max, `the highest value of ${what}.`), num(v.min, it.min, `the lowest value of ${what}.`));
    // Whether it is on the top bar, kept in saves (the Story Kit sets it as slots are added and removed, and puts the
    // slot back from it when a save is loaded).
    if (it.kind !== 'meter') out.push({ name: v.onTopBar, type: 'Boolean' as VarType, value: it.shown === 'change' ? 'False' : 'True', description: `Made by the editor: ${what} is on the top bar (the Story Kit keeps it in saves).` });
    if (it.kind === 'amount') out.push(num(v.total, 0, `the sum of ${what}’s resource lines (the game keeps it).`));
    if (it.kind === 'meter') {
      out.push(num(v.tier, 0, `the tier ${what} is in (the game keeps it).`));
      (it.tiers ?? []).forEach((t: any, i: number) => out.push(num(v.tierStart(i), t.from, `where tier ${i + 1} of ${what} begins.`)));
    }
    return out;
  },
  summary: (it, _ix, mod) => `${STAT_KINDS.find(k => k[0] === it.kind)?.[1].replace(/ \(.*\)$/, '') ?? it.kind} · ${statVars(it, mod).value}${it.shown === 'change' ? ' · shown by a change' : ''}`,
  opens: () => [],

  check(it, ctx) {
    if (!STAT_KINDS.some(([k]) => k === it.kind)) ctx.err('Pick what it shows.');
    if (!hudOf(ctx)) ctx.err(`${ctx.storyName} has no top bar in your game data.`);
    if (it.kind !== 'words') {
      const lo = Number(it.min), hi = Number(it.max), s = Number(it.start);
      if (![lo, hi, s].every(Number.isInteger)) ctx.err('Its starting value, lowest and highest must be whole numbers.');
      else if (lo >= hi) ctx.err('Its lowest value must be below its highest.');
      else if (s < lo || s > hi) ctx.warn(`It starts at ${s}, outside ${lo} to ${hi}.`);
    }
    if (it.kind === 'words') for (const [k, , n] of WORDS) if (!String(it[k] ?? '').trim()) ctx.err(`Level ${n} has no word. Write one under “Its words”.`);
    if (it.kind === 'meter') {
      const tiers = it.tiers ?? [];
      if (!tiers.length) ctx.err('A meter needs at least one tier.');
      tiers.forEach((t: any, i: number) => {
        if (!Number.isInteger(Number(t.from))) ctx.err(`Tier ${i + 1} begins at “${t.from}”, which isn’t a whole number.`);
        else if (i > 0 && Number(t.from) <= Number(tiers[i - 1].from)) ctx.err(`Tier ${i + 1} must begin above tier ${i}.`);
        ctx.checkExpr(`The changes of tier ${i + 1}`, t.changes, 'instruction');
      });
    }
    if (it.kind === 'meter') {
      // One meter a story: the bottom-left panel shows the story's portrait stat.
      if (ctx.mod.items.some(o => o.type === 'hudstat' && o.kind === 'meter' && o.key !== it.key && ctx.mod.items.indexOf(o) < ctx.mod.items.indexOf(it)))
        ctx.err('Your story already has a meter: the game shows one meter by the portrait.');
      const game = ofStory(ctx.ix, 'HUDPortraitStatData', ctx.pack)[0];
      if (game) ctx.warn(`${ctx.storyName} has its own meter by the portrait (${game.title ?? game.name}); the game shows only one.`);
    } else if (it.shown === 'change') {
      if (!ctx.opened.has(it.key)) ctx.warn('It is shown once a change shows it, but no change does. Use “Show a top-bar stat” in a change, or show it from the start.');
    }
  },

  compile(it, ctx) {
    ctx.use('hudstat');
    const v = statVars(it, ctx.mod);
    const image = it.picture ? ctx.image(it.picture, 'The icon') : it.icon || STAT_ICONS[0][0];
    const path = `${ctx.prefix}/HUD Panel/${ctx.mod.name}`;
    if (it.kind === 'amount')
      ctx.add('HUDStatData', ctx.entity(it.key, { HUDStatProperties: {
        Title: it.title, MaxValue: v.max, MinValue: v.min, ImagePath: image, Modifiers: [], HasMaxValue: true, HasMinValue: true,
        StatVariable: v.value, IsStatValueColored: !!it.coloured, ModifiersTotalVariable: v.total } }, path));
    else if (it.kind === 'words') {
      // The game works the level out with an instruction of the stat's before showing it: here it keeps it in -2..2.
      const calc = `${it.key}_Level`;
      ctx.claim(calc);
      ctx.add('ConditionalInstructionData', ctx.entity(calc, { ConditionalInstructionProperties: {
        IsDone: false, Priority: 0, IsOneTime: false, CheckPerStep: false, CheckPerTurn: false, CheckOnStepNo: -1, CheckOnTurnNo: -1, CheckPerStoryFragment: false,
        ConditionalInstructions: [{ Condition: `${v.value} > 2`, Instruction: `${v.value} = 2` }, { Condition: `${v.value} < -2`, Instruction: `${v.value} = -2` }] } },
        `${ctx.prefix}/Conditional Instructions/${ctx.mod.name}`));
      ctx.add('HUDTextStatData', ctx.entity(it.key, { HUDTextStatProperties: {
        Title: it.title, ...Object.fromEntries(WORDS.map(([k, f]) => [f, String(it[k] ?? '').trim()])), StatIntVariable: v.value, CalculationConditionalInstruction: calc } }, path));
    } else
      ctx.add('HUDPortraitStatData', ctx.entity(it.key, { HUDPortraitStatProperties: {
        Tiers: (it.tiers ?? []).map((t: any, i: number) => ({ StartValue: v.tierStart(i), Instruction: String(t.changes ?? '').trim() })),
        Title: it.title, MaxValue: v.max, MinValue: v.min, ImagePath: image, StatVariable: v.value, TierVariable: v.tier, IsLowerValueBetter: !!it.lowerBetter } }, path));
    const hud = hudOf(ctx);
    if (hud && it.kind !== 'meter' && it.shown !== 'change') ctx.append('HUDPanelData', hud.name, 'HUDPanelProperties', 'HUDSlots', [it.key]);
  },
};
