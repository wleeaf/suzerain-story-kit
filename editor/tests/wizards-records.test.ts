// node --experimental-strip-types tests/wizards-records.test.ts — the wizards that change the game's own things
// (lib/wizards/rewrite.ts, gamerule.ts, economy.ts): what each makes from its answers compiles to the same mod as
// picking and filling in the forms by hand (a game text edit, a decree, decision or bill edit, game memory starts and
// resource lines), in each story it applies to; a story without the thing says so; and each run is one undo step.
import { fpValue } from '../src/lib/fingerprint.ts';
import { checkRx, rxFiles, type RxFile } from '../src/lib/records.ts';
import { dxFiles, type DxFile } from '../src/lib/dialogue.ts';
import { gameRecord } from '../src/lib/types/schema.ts';
import { decreeExpects } from '../src/lib/types/decreeedit.ts';
import { typeById } from '../src/lib/types/index.ts';
import type { Item, Mod } from '../src/lib/model.ts';
import { makeRewrite, newRewriteAnswers, textsOf, firstPart, partsOf, rewriteTitle } from '../src/lib/wizards/rewrite.ts';
import { makeGameRule, newGameRuleAnswers, rulesOf, storyHas, decisionOptions, changesFor, gameRuleTitle } from '../src/lib/wizards/gamerule.ts';
import { makeEconomy, newEconomyAnswers, lineStats, gameLines, reasonOf, startOf } from '../src/lib/wizards/economy.ts';
import { ix, dxRizia, SORD, RIZIA, TNL } from './wizard-fixture.ts';
import { ok, done, same, byHand, project, oneStep } from './wizard-helpers.ts';

// ---- More of the game: decrees in the game index; Sordland's bill and news; The Neutral Lens's codex and a line ----
(ix.entities as any).DecreeData = [{ id: '0xDC1', name: 'Decree_Rizia_Toll', packs: [RIZIA], title: 'Toll the Bridges' }];
const SF = { IsDone: false, StoryFragmentCondition: '', OnStoryFragmentEndInstruction: '', OnStoryFragmentBeginInstruction: '' };
const SFF = { StoryFragmentProperties: 'object', 'StoryFragmentProperties.IsDone': 'bool', 'StoryFragmentProperties.StoryFragmentCondition': 'rule', 'StoryFragmentProperties.OnStoryFragmentEndInstruction': 'lua', 'StoryFragmentProperties.OnStoryFragmentBeginInstruction': 'lua', StoryPacks: 'packs' };
const BILL = { Id: '0xB1', IsWIP: false, Notes: '', StoryPacks: [SORD], NameInDatabase: 'Turn01_Bill_CampaignFinance',
  BillProperties: { Title: 'Campaign Finance Bill', HubTitle: 'Finance', Description: 'Money in politics.', HubDescription: 'Sign it.', SignVariables: 'BaseGame.Bridge = true;', VetoVariables: 'BaseGame.Economy -= 1', IsVetoDisabledCondition: '' },
  TagsProperties: { Tags: '' }, AssignedTokenProperties: { AssignedToken: 'Sordland_City_Lachaven' }, StoryFragmentProperties: SF, Path: 'Sordland/Bills' };
const rxSord: RxFile = checkRx({ stamp: 'Suzerain 4.0|db 1|runtime 0.3.0|index 1', format: 1, pack: SORD, enums: {}, files: [
  { file: 'BillData', fields: { ...SFF, BillProperties: 'object', 'BillProperties.Title': 'text', 'BillProperties.HubTitle': 'text', 'BillProperties.Description': 'text', 'BillProperties.HubDescription': 'text', 'BillProperties.SignVariables': 'lua', 'BillProperties.VetoVariables': 'lua', 'BillProperties.IsVetoDisabledCondition': 'rule' }, records: [BILL] }] });
const LINE_TNL = { Id: '0xM9', IsWIP: false, Notes: '', StoryPacks: [TNL], NameInDatabase: 'NeutralLens_TVBudget_Modifier_Ads',
  HUDPeriodicStatModifierProperties: { Description: '{0} from advertisers', Condition: '', Variable: 'MediaStory.TV_Budget' }, Path: 'NeutralLens/HUD' };
const rxTnl: RxFile = checkRx({ stamp: 'Suzerain 4.0|db 1|runtime 0.3.0|index 1', format: 1, pack: TNL, enums: {}, files: [
  { file: 'HUDPeriodicStatModifierData', fields: { HUDPeriodicStatModifierProperties: 'object', 'HUDPeriodicStatModifierProperties.Description': 'text', 'HUDPeriodicStatModifierProperties.Condition': 'rule', 'HUDPeriodicStatModifierProperties.Variable': 'variable' }, records: [LINE_TNL] }] });
const dxOf = (pack: string, entities: DxFile['entities']): DxFile => ({ stamp: 'Suzerain 4.0|db 1|runtime 0.3.0|index 11', format: 11, pack, players: [], conversations: [], dialogues: [], entities });
const dxSord = dxOf(SORD, [{ file: 'NewsData', name: 'Turn01_News_Election', fields: { 'NewsProperties.Title': 'Rayne Wins', 'NewsProperties.Description': 'The election is over.' } }]);
const dxTnl = dxOf(TNL, [{ file: 'CodexEntryData', name: 'Codex_Rika', fields: { 'CodexEntryProperties.Title': 'Rika Marin', 'CodexEntryProperties.Description': 'A producer.' } }]);
rxFiles[SORD] = rxSord; rxFiles[TNL] = rxTnl;
dxFiles[SORD] = dxSord; dxFiles[TNL] = dxTnl;
const DX: Record<string, DxFile> = { [SORD]: dxSord, [RIZIA]: dxRizia, [TNL]: dxTnl };

/** A game text picked in a form's "gamepick" field, as components/FormField.svelte does it. */
function formPick(it: Item, key: string, ref: string, dx: DxFile) {
  it[key] = ref;
  const rec = gameRecord(dx, ref);
  it.expects = !rec ? {} : rec.file === 'DecreeData' ? decreeExpects(dx, ref) : Object.fromEntries(Object.entries(rec.fields).map(([k, v]) => [k, fpValue(v)]));
  if ('field' in it) it.field = '';
}
/** A record picked in a "recpick" field: the type notes what it expects. */
function formRecPick(it: Item, key: string, value: string, pack: string) { it[key] = value; typeById(it.type)?.picked?.(it, key, pack); }

// ---- Rewrite something in the game: a news article, a decision, a codex entry, in the three stories ----
{
  ok(textsOf(ix, project(RIZIA), 'news').some(o => o.value === 'NewsData/Turn01_News_Coronation'), 'the game’s news of the story are offered');
  ok(textsOf(ix, project(TNL), 'news').length === 0, 'a story without such texts offers none');
  ok(firstPart(dxRizia, 'NewsData/Turn01_News_Coronation') === 'NewsProperties.Description' && partsOf(dxRizia, 'NewsData/Turn01_News_Coronation').length === 2, 'a text’s parts: its title and its text (the text first)');
  for (const [pack, target, field, mode, memory] of [
    [RIZIA, 'NewsData/Turn01_News_Coronation', 'NewsProperties.Title', 'replace', ''],
    [SORD, 'NewsData/Turn01_News_Election', 'NewsProperties.Description', 'append', 'BaseGame.Bridge'],
    [TNL, 'CodexEntryData/Codex_Rika', 'CodexEntryProperties.Description', 'replace', ''],
    [RIZIA, 'DecisionData/Turn01_Decision_CoronationCelebrations', 'DecisionProperties.Description', 'append', 'RiziaDLC.Celebrated'],
  ] as const) {
    const a = { ...newRewriteAnswers(), target, field, mode, text: '  New words from the mod.  ', whileYes: memory };
    const w = project(pack);
    makeRewrite(w, DX[pack], a);
    const h = project(pack);
    const it = byHand(h, 'textedit', rewriteTitle(DX[pack], target), {});
    formPick(it, 'target', target, DX[pack]);
    Object.assign(it, { field, mode, text: 'New words from the mod.' });
    if (memory) Object.assign(it, { when: 'rule', rule: `${memory} == true` });
    same(w, h, `rewrite ${target} in ${pack}`);
  }
  ok(rewriteTitle(dxRizia, 'NewsData/Turn01_News_Coronation') === 'New words for “A King Is Crowned”', 'the change is named after the text');
  oneStep('rewrite', project(RIZIA), m => makeRewrite(m, dxRizia, { ...newRewriteAnswers(), target: 'NewsData/Turn01_News_Coronation', field: 'NewsProperties.Title', text: 'A New King' }));
}

// ---- Change how a decree, decision or bill works ----
{
  ok(rulesOf(ix, project(RIZIA), 'decree').some(o => o.value === 'DecreeData/Decree_Rizia_Toll'), 'the story’s decrees are offered');
  ok(rulesOf(ix, project(RIZIA), 'decision').some(o => o.value === 'Turn01_Decision_CoronationCelebrations'), 'and its decisions');
  ok(rulesOf(ix, project(SORD), 'bill').some(o => o.value === 'Turn01_Bill_CampaignFinance'), 'and Sordland’s bills');
  ok(!storyHas(ix, TNL, 'bill') && storyHas(ix, SORD, 'bill'), 'The Neutral Lens has no bills');
  ok(decisionOptions(RIZIA, 'Turn01_Decision_CoronationCelebrations').map(o => o.label).join('|') === '1. A grand parade|2. A modest feast', 'a decision’s options by their place');
  ok(changesFor('bill').map(c => c.id).join() === 'words,sign,veto', 'what can change in a bill');
  const stats = [{ v: 'RiziaDLC.Resources_Budget', op: 'add' as const, val: '2' }, { v: 'RiziaDLC.Resources_Authority', op: 'sub' as const, val: '1' }];
  const CH = 'RiziaDLC.Resources_Budget += 2;\nRiziaDLC.Resources_Authority -= 1;';
  const cases: [string, string, any, (it: Item) => void, Record<string, any>][] = [
    ['decree wording', RIZIA, { kind: 'decree', record: 'DecreeData/Decree_Rizia_Toll', change: 'words', newTitle: 'Toll the Old Bridges', appendDescription: 'Only the old ones.' },
      it => formPick(it, 'decree', 'DecreeData/Decree_Rizia_Toll', dxRizia), { newTitle: 'Toll the Old Bridges', appendDescription: 'Only the old ones.' }],
    ['decree enacted', RIZIA, { kind: 'decree', record: 'DecreeData/Decree_Rizia_Toll', change: 'enact', stats },
      it => formPick(it, 'decree', 'DecreeData/Decree_Rizia_Toll', dxRizia), { onEnact: CH }],
    ['decision option', RIZIA, { kind: 'decision', record: 'Turn01_Decision_CoronationCelebrations', change: 'option', option: '1', stats },
      it => formRecPick(it, 'record', 'Turn01_Decision_CoronationCelebrations', RIZIA), { options: [{ at: '1', action: 'change', text: '', newRule: '', alsoIf: '', orIf: '', newEffects: '', alsoDo: CH }] }],
    ['decision new option', RIZIA, { kind: 'decision', record: 'Turn01_Decision_CoronationCelebrations', change: 'add', optionText: ' No celebrations ', stats },
      it => formRecPick(it, 'record', 'Turn01_Decision_CoronationCelebrations', RIZIA), { added: [{ text: 'No celebrations', cond: '', effects: CH }] }],
    ['bill signed', SORD, { kind: 'bill', record: 'Turn01_Bill_CampaignFinance', change: 'sign', stats: [{ v: 'BaseGame.Economy', op: 'set', val: '3' }] },
      it => formRecPick(it, 'record', 'Turn01_Bill_CampaignFinance', SORD), { onSign: 'BaseGame.Economy = 3;' }],
    ['bill wording', SORD, { kind: 'bill', record: 'Turn01_Bill_CampaignFinance', change: 'words', newTitle: 'Clean Money Bill', appendDescription: '' },
      it => formRecPick(it, 'record', 'Turn01_Bill_CampaignFinance', SORD), { newTitle: 'Clean Money Bill' }],
  ];
  for (const [what, pack, ans, pick, fields] of cases) {
    const a = { ...newGameRuleAnswers(), ...ans };
    const w = project(pack);
    makeGameRule(w, DX[pack], a);
    const h = project(pack);
    const type = { decree: 'decreeedit', decision: 'decisionedit', bill: 'billedit' }[a.kind as string]!;
    const it = byHand(h, type, gameRuleTitle(DX[pack], pack, a), {});
    pick(it); Object.assign(it, fields);
    same(w, h, what);
  }
  ok(gameRuleTitle(dxRizia, RIZIA, { ...newGameRuleAnswers(), record: 'DecreeData/Decree_Rizia_Toll' }) === 'Changes to “Toll the Bridges”', 'the change is named after the decree');
  oneStep('decision new option', project(RIZIA), m => makeGameRule(m, dxRizia, { ...newGameRuleAnswers(), kind: 'decision', record: 'Turn01_Decision_CoronationCelebrations', change: 'add', optionText: 'Nothing', stats }));
}

// ---- Change the economy or the starting numbers ----
{
  ok(lineStats(ix, RIZIA).map(s => s.label).join() === 'Budget,Authority' && lineStats(ix, SORD).length === 0, 'the numbers a line can change (none in Sordland)');
  ok(gameLines(RIZIA)[0]?.label === '± from taxes' && gameLines(SORD).length === 0, 'the game’s incomes and costs, as the top bar words them');
  ok(reasonOf('from bridge tolls') === '{amount} per turn from bridge tolls' && reasonOf(' ') === '', 'the line under the number');
  ok(startOf(ix, 'RiziaDLC.Resources_Budget') === '5', 'a number’s start in the game');
  // starts, in each story
  for (const [pack, v, value, title] of [[RIZIA, 'RiziaDLC.Resources_Budget', '8', 'Start Budget at 8'], [SORD, 'BaseGame.Economy', '2', 'Start Economy at 2'], [TNL, 'MediaStory.TV_Budget', '15', 'Start TV Budget at 15']]) {
    const w = project(pack);
    const made = makeEconomy(w, ix, { ...newEconomyAnswers(), starts: [{ v, value }, { v: 'RiziaDLC.Resources_Energy', value: '' }] });
    ok(made.length === 1, `${pack}: one start for each number changed (an empty one is left out)`);
    const h = project(pack);
    byHand(h, 'varstart', title, { variable: v, value });
    same(w, h, `start ${v}`);
  }
  // an income every turn, while the story remembers something
  {
    const w = project(RIZIA);
    makeEconomy(w, ix, { ...newEconomyAnswers(), kind: 'line', stat: 'Rizia_HUDStat_Budget', amount: 2, why: 'bridge tolls', whileYes: 'RiziaDLC.Celebrated' });
    const h = project(RIZIA);
    byHand(h, 'resource', 'Bridge tolls', { kind: 'line', stat: 'Rizia_HUDStat_Budget', amountFrom: 'fixed', amount: 2, rule: 'RiziaDLC.Celebrated == true', reason: '{amount} per turn from bridge tolls' });
    same(w, h, 'an income every turn');
  }
  {
    const w = project(TNL);
    makeEconomy(w, ix, { ...newEconomyAnswers(), kind: 'line', stat: 'NeutralLens_HUDStat_TVBudget', amount: -1, why: '' });
    const h = project(TNL);
    byHand(h, 'resource', 'Cost of TV Budget', { kind: 'line', stat: 'NeutralLens_HUDStat_TVBudget', amountFrom: 'fixed', amount: -1, rule: '', reason: '' });
    same(w, h, 'a cost every turn in The Neutral Lens');
  }
  // another amount for one of the game's lines
  for (const [pack, line] of [[RIZIA, 'Rizia_Budget_Modifier_Taxes'], [TNL, 'NeutralLens_TVBudget_Modifier_Ads']]) {
    const w = project(pack);
    makeEconomy(w, ix, { ...newEconomyAnswers(), kind: 'amount', gameLine: line, amount: 3 });
    const h = project(pack);
    const label = gameLines(pack).find(l => l.value === line)!.label;
    const it = byHand(h, 'resource', `New amount for “${label}”`, { kind: 'amount' });
    formRecPick(it, 'amountLine', line, pack);
    Object.assign(it, { amountFrom: 'fixed', amount: 3 });
    same(w, h, `another amount for ${line}`);
  }
  oneStep('economy starts', project(RIZIA), m => makeEconomy(m, ix, { ...newEconomyAnswers(), starts: [{ v: 'RiziaDLC.Resources_Budget', value: '9' }, { v: 'RiziaDLC.Resources_Energy', value: '1' }] }));
}

done('wizards-records');
