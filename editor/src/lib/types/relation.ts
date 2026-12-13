// A foreign relation: how a country of the map feels about the player's country. The game works the level out after
// every scene from the country's standing (Relations_<Country>, from Diplomacy_<Country>_NegotiatingPower). This adds
// two conditional instructions checked after every scene:
//   <key>_Standing (priority 1, before the game's): a one-time shift of the standing, and a floor and a ceiling that
//     hold it while a rule is true;
//   <key>_Level (priority -1, after the game's): rows "while <rule>, the level is <level>" (UpdateCountryRelationship,
//     and the game's CountryRelation_<Country>_<Level> yes/no items kept in step).
import type { GameIndex } from '../gameindex.ts';
import { keyBody, modSet, type Mod } from '../model.ts';
import { flagName, ofStory, type ContentType, type Source } from './schema.ts';

export const LEVELS: [string, string][] = [['Allied', 'Allied'], ['Friendly', 'Friendly'], ['Neutral', 'Neutral'], ['Unfriendly', 'Unfriendly'], ['Hostile', 'Hostile'], ['AtWar', 'At war']];
export const newLevelRow = () => ({ rule: '', level: 'Friendly' });

/** The countries on a story's map (MapTokenData of kind Country; by name in an older index). */
export const countries: Source = (ix, mod) => ofStory(ix, 'MapTokenData', mod.pack)
  .filter(t => t.kind ? t.kind === 'Country' : /_Country_/.test(t.name))
  .map(t => ({ value: t.name, label: t.title ?? t.name, detail: 'Country' }));
/** "Rizia_Country_Wehlen" -> "Wehlen". */
export const countryWord = (token: string) => token.replace(/^.*_Country_/, '');
/** The game's standing value of a country in this story, if it has one. */
export function standingOf(ix: GameIndex | null, mod: Mod, token: string): string | undefined {
  const w = countryWord(token);
  const sets = ix?.storypacks.find(p => p.NameInDatabase === mod.pack)?.VariableSets ?? [];
  return ix?.variables.find(v => v.name.endsWith(`.Diplomacy_${w}_NegotiatingPower`) && sets.includes(v.name.split('.')[0]))?.name;
}

export const relation: ContentType = {
  id: 'relation', label: 'foreign relation', plural: 'Foreign relations', icon: 'F', formNo: '4F', formName: 'Diplomatic note',
  help: 'How a foreign country feels about you: allied, friendly, neutral, unfriendly or hostile. The game works it out after every scene from the country’s standing, a number your choices raise and lower. Here you can set the relation while a rule is true, shift the standing once, or keep it above or below a mark while a rule is true.',
  title: { label: 'Name of this note', hint: 'For you; the player doesn’t see it.', placeholder: 'e.g. Wehlen remembers the bridge', fresh: 'New foreign relation' },
  keyWord: 'Relation',
  parts: [
    { title: 'The country', fields: [
      { key: 'country', kind: 'pick', source: countries, label: 'Country', hint: 'A country on the map of this story.', placeholder: 'Pick a country, e.g. Wehlen' },
    ] },
    { title: 'Relation', fields: [
      { key: 'levels', kind: 'list', label: 'The relation is', hint: 'Checked after every scene, after the game’s own reckoning. When several rows are true, the last one wins. When none is, the game decides as usual.', addLabel: '+ Add a row', itemLabel: 'Row', make: newLevelRow,
        fields: [
          { key: 'level', kind: 'select', options: LEVELS, label: 'Relation', hint: 'What the map and the diplomacy panel show.' },
          { key: 'rule', kind: 'rule', label: 'While', hint: 'The relation holds while this rule is true.', empty: 'Pick a rule' },
        ] },
    ] },
    { title: 'Standing', fields: [
      { key: 'shift', kind: 'number', min: -20, max: 20, label: 'Shift the standing once by', hint: 'Plus for goodwill, minus for a grudge. 0 for no shift.' },
      { key: 'shiftRule', kind: 'rule', label: 'When', hint: 'The shift happens once, the first time this rule is true.', empty: 'At the start of the story' },
      { key: 'floor', kind: 'number', min: -20, max: 20, blank: true, label: 'Never below', hint: 'Keeps the standing at least this high while the rule below is true. Leave it empty for no floor.' },
      { key: 'floorRule', kind: 'rule', label: 'While (floor)', hint: 'Leave it empty to keep the floor all the time.', empty: 'Always' },
      { key: 'ceiling', kind: 'number', min: -20, max: 20, blank: true, label: 'Never above', hint: 'Keeps the standing at most this high while the rule below is true. Leave it empty for no ceiling.' },
      { key: 'ceilingRule', kind: 'rule', label: 'While (ceiling)', hint: 'Leave it empty to keep the ceiling all the time.', empty: 'Always' },
    ] },
  ],
  defaults: () => ({ country: '', levels: [] as any[], shift: 0, shiftRule: '', floor: null, floorRule: '', ceiling: null, ceilingRule: '' }),
  memory: (it, mod) => Number(it.shift) ? [{ name: flagName(modSet(mod), 'Shifted', keyBody(mod, it.key)), type: 'Boolean', value: 'False', description: `Made by the editor: “${it.title}” has shifted the standing.` }] : [],
  summary: (it, ix, mod) => {
    const c = countries(ix, mod).find(o => o.value === it.country)?.label ?? 'no country';
    const bits = [it.levels.length ? `${it.levels.length} relation row${it.levels.length === 1 ? '' : 's'}` : '', Number(it.shift) ? `shift ${it.shift > 0 ? '+' : ''}${it.shift}` : '',
      it.floor != null ? `floor ${it.floor}` : '', it.ceiling != null ? `ceiling ${it.ceiling}` : ''].filter(Boolean);
    return `${c}${bits.length ? ' · ' + bits.join(' · ') : ''}`;
  },

  check(it, ctx) {
    if (!it.country) { ctx.err('Pick the country.'); return; }
    if (!countries(ctx.ix, ctx.mod).some(o => o.value === it.country)) ctx.err(`“${it.country}” isn’t a country on ${ctx.storyName}’s map. Pick another.`);
    const standing = standingOf(ctx.ix, ctx.mod, it.country);
    const usesStanding = Number(it.shift) || it.floor != null || it.ceiling != null;
    if (usesStanding && !standing) ctx.err(`${ctx.storyName} keeps no standing for ${countryWord(it.country)}, so it can’t be shifted or held. Set the relation with rows instead.`);
    if (!it.levels.length && !usesStanding) ctx.warn('It changes nothing yet. Add a relation row, a shift, a floor or a ceiling.');
    it.levels.forEach((r: any, i: number) => {
      if (!LEVELS.some(([v]) => v === r.level)) ctx.err(`Row ${i + 1} has a relation the game doesn’t know. Pick one from the list.`);
      if (!r.rule.trim()) ctx.err(`Row ${i + 1} has no rule, so it would hold for ever. Add one.`);
      ctx.checkExpr(`The rule of row ${i + 1}`, r.rule, 'condition');
    });
    if (it.floor != null && it.ceiling != null && Number(it.floor) > Number(it.ceiling)) ctx.err('The floor is above the ceiling.');
    ctx.checkExpr('The rule of the shift', it.shiftRule, 'condition');
    ctx.checkExpr('The rule of the floor', it.floorRule, 'condition');
    ctx.checkExpr('The rule of the ceiling', it.ceilingRule, 'condition');
  },

  compile(it, ctx) {
    if (!it.country) return;
    const w = countryWord(it.country);
    const ci = (name: string, priority: number, rows: { Condition: string; Instruction: string }[]) => {
      ctx.claim(name);
      ctx.add('ConditionalInstructionData', ctx.entity(name, {
        ConditionalInstructionProperties: {
          IsDone: false, Priority: priority, IsOneTime: false, CheckPerStep: true, CheckPerTurn: false, CheckOnStepNo: -1, CheckOnTurnNo: -1,
          CheckPerStoryFragment: true, ConditionalInstructions: rows,
        },
      }, `${ctx.prefix}/Conditional Instructions/${ctx.mod.name}`));
    };
    const standing = standingOf(ctx.ix, ctx.mod, it.country);
    if (standing) {
      const rows: { Condition: string; Instruction: string }[] = [];
      const when = (r: string) => (r.trim() ? `(${r.trim()}) && ` : '');
      if (Number(it.shift)) {
        const done = flagName(ctx.set, 'Shifted', keyBody(ctx.mod, it.key));
        rows.push({ Condition: `${done} == false${it.shiftRule.trim() ? ` && (${it.shiftRule.trim()})` : ''}`, Instruction: `${standing} ${Number(it.shift) > 0 ? '+=' : '-='} ${Math.abs(Number(it.shift))};\n${done} = true;` });
      }
      if (it.floor != null) rows.push({ Condition: `${when(it.floorRule)}${standing} < ${Number(it.floor)}`, Instruction: `${standing} = ${Number(it.floor)};` });
      if (it.ceiling != null) rows.push({ Condition: `${when(it.ceilingRule)}${standing} > ${Number(it.ceiling)}`, Instruction: `${standing} = ${Number(it.ceiling)};` });
      if (rows.length) ci(`${it.key}_Standing`, 1, rows);
    }
    if (it.levels.length) {
      // The game's own yes/no items for each level of this country, kept in step where they exist.
      const flags = LEVELS.map(([l]) => ctx.ix.variables.find(v => v.name.endsWith(`.CountryRelation_${w}_${l}`))?.name).filter((n): n is string => !!n);
      ci(`${it.key}_Level`, -1, it.levels.filter((r: any) => r.rule.trim()).map((r: any) => ({
        Condition: r.rule.trim(),
        Instruction: [`UpdateCountryRelationship("${it.country}", "${r.level}");`, ...flags.map(f => `${f} = ${f.endsWith(`_${r.level}`)};`)].join('\n'),
      })));
    }
  },
};
