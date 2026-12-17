// A small game of three stories for the wizard tests: turns with steps and scenes, characters (the players among them),
// map places, top-bar numbers, newspapers (none in The Neutral Lens), decisions, bills, decrees and a choice panel, and
// a dialogue index and records index for Rizia.
import { normalizeIndex, type GameIndex } from '../src/lib/gameindex.ts';
import { checkRx, type RxFile } from '../src/lib/records.ts';
import type { DxFile } from '../src/lib/dialogue.ts';
import { fpNode } from '../src/lib/fingerprint.ts';

export const SORD = 'StoryPack_Main', RIZIA = 'StoryPack_Rizia', TNL = 'StoryPack_Stories_NeutralLens';
const e = (name: string, packs: string[], more: Record<string, unknown> = {}) => ({ id: '0x' + name.length.toString(16) + name.replace(/\W/g, '').slice(0, 10), name, packs, ...more });
const turn = (title: string, steps: string[][]) => ({ TransitionTitle: title, Steps: steps.map(f => ({ Fragments: f, OnStepStartInstruction: '' })), Condition: '', OnTurnStartInstruction: '' });

export const ix: GameIndex = normalizeIndex({
  stamp: 'Suzerain 4.0|db 1|runtime 0.3.0|index 10', gameVersion: '4.0', format: 10,
  flowRoots: [{ id: '0xRS', name: 'Sordland' }, { id: '0xRR', name: 'Rizia' }, { id: '0xRT', name: 'NeutralLens' }],
  storypacks: [
    { NameInDatabase: SORD, DisplayName: 'Sordland', RootContainer: '0xRS', VariableSets: ['BaseGame', 'BaseGameSetup'], EntityPathPrefix: 'Sordland' },
    { NameInDatabase: RIZIA, DisplayName: 'Rizia', RootContainer: '0xRR', VariableSets: ['RiziaDLC', 'RiziaDLCSetup'], EntityPathPrefix: 'Rizia' },
    { NameInDatabase: TNL, DisplayName: 'The Neutral Lens', RootContainer: '0xRT', VariableSets: ['MediaStory', 'MediaStorySetup'], EntityPathPrefix: 'Stories/NeutralLens' },
  ],
  gameflow: [
    { id: '0xGS', StoryPack: SORD, Turns: [
      turn('Chapter I:<br>President Rayne', [['Turn01_Start_Inauguration'], ['Turn01_A_CabinetMeeting'], ['Turn01_Bill_CampaignFinance'], ['Turn01_Personal_Dinner']]),
      turn('A Few Days Later...', [['Turn02_Personal_FamilyDinner', 'Turn02_SnO_SecurityOverview'], ['Turn02_Decision_Bridge'], [], ['Turn02_A_Evening']]),
      turn('Trials of Democracy', [['Turn03_Personal_FrancTalk'], ['Turn03_A_Press']]),
    ] },
    { id: '0xGR', StoryPack: RIZIA, Turns: [
      turn('Chapter I:<br>King Romus', [['Turn01_Start_Coronation'], ['Turn01_A_TorasPoliticalOverview'], ['Turn01_Decision_CoronationCelebrations'], ['Turn01_EnT_CouncilBriefing']]),
      turn('The Golden Kingdom', [['Turn02_FPnT_DiplomacyBriefing'], ['Turn02_A_Visit'], ['Turn02_A_Night']]),
      turn('Ties Tattered', [['Turn03_SnO_ZilleIncidentBrief'], ['Turn03_A_Council']]),
    ] },
    { id: '0xGT', StoryPack: TNL, Turns: [
      turn('Chapter I:\nThe Neutral Lens', [['Turn01_Pilot'], ['Turn01_Work_Studio'], ['Turn01_Work_Late']]),
      turn('The First Season', [['Turn02_Event_CallWithParents'], ['Turn02_Work_Ratings']]),
    ] },
  ],
  variables: [
    { name: 'BaseGameSetup.CurrentTurn', type: 'Integer', value: '1' }, { name: 'RiziaDLCSetup.CurrentTurn', type: 'Integer', value: '1' }, { name: 'MediaStorySetup.CurrentTurn', type: 'Integer', value: '1' },
    { name: 'BaseGame.Economy', type: 'Integer', value: '0' }, { name: 'BaseGame.Bridge', type: 'Boolean', value: 'False' },
    { name: 'RiziaDLC.Resources_Budget', type: 'Integer', value: '5' }, { name: 'RiziaDLC.Resources_Authority', type: 'Integer', value: '4' }, { name: 'RiziaDLC.Resources_Energy', type: 'Integer', value: '3' },
    { name: 'RiziaDLC.Celebrated', type: 'Boolean', value: 'False' },
    { name: 'MediaStory.TV_Budget', type: 'Integer', value: '10' }, { name: 'MediaStory.Ilias_PersonalWealth', type: 'Integer', value: '2' },
  ].map(v => ({ enum: '', description: '', ...v })),
  entities: {
    CharacterData: [
      e('Anton Rayne', [SORD], { title: 'Anton Rayne', player: true }), e('Petr Vectern', [SORD], { title: 'Petr Vectern', characterTitle: 'Chief of Staff' }),
      e('Romus Toras', [RIZIA], { title: 'Romus Toras', player: true }), e('Player_Romus_Italic', [RIZIA], { title: 'Romus Toras', player: true }), e('Hugo Toras', [RIZIA], { title: 'Hugo Toras', characterTitle: 'Royal Advisor' }),
      e('Ilias Nikolov', [TNL], { title: 'Ilias Nikolov', player: true }), e('Rika Marin', [TNL], { title: 'Rika Marin', characterTitle: 'Producer' }),
      e('Narrator', [], { title: 'Narrator' }),
    ],
    MapTokenData: [e('Sordland_City_Lachaven', [SORD], { title: 'Lachaven', kind: 'City' }), e('Rizia_City_PorteDrazon', [RIZIA], { title: 'Porte Drazon', kind: 'City' }),
      e('Rizia_City_Havas', [RIZIA], { title: 'Havas', kind: 'City' }), e('NeutralLens_OldTown', [TNL], { title: 'Old Town', kind: 'Location' })],
    HUDStatData: [e('Rizia_HUDStat_Budget', [RIZIA], { title: 'Budget', statVariable: 'RiziaDLC.Resources_Budget' }), e('Rizia_HUDStat_Authority', [RIZIA], { title: 'Authority', statVariable: 'RiziaDLC.Resources_Authority' }),
      e('Rizia_War_HUDStat_Tank', [RIZIA], { title: 'Tanks', statVariable: 'RiziaDLC.Resources_Military_Tanks' }), e('NeutralLens_HUDStat_TVBudget', [TNL], { title: 'TV Budget', statVariable: 'MediaStory.TV_Budget' })],
    NewsCategoryData: [e('Newspaper_LachavenTimes', [SORD]), e('Newspaper_RoyalHerald', [RIZIA]), e('SharedNewspaper_Geopolitico', [SORD, RIZIA])],
    DecisionData: [e('Turn01_Decision_CoronationCelebrations', [RIZIA], { title: 'Coronation Celebrations' }), e('Turn02_Decision_Bridge', [SORD], { title: 'The Bridge' })],
    BillData: [e('Turn01_Bill_CampaignFinance', [SORD], { title: 'Campaign Finance Bill' })],
    ConversationData: [e('Turn01_A_TorasPoliticalOverview', [RIZIA], { title: 'Political Overview' }), e('Turn02_A_Visit', [RIZIA], { title: 'A Visit' }), e('Turn01_A_CabinetMeeting', [SORD], { title: 'Cabinet Meeting' })],
    PagedDecisionPanelData: [e('Panel_Executions', [RIZIA], { title: 'Executions' })],
  },
  luaFunctions: ['AddConversant', 'EnableNews', 'EnableDecision', 'EnableJournalEntry', 'PlaySoundEffect'].map(name => ({ name, params: [{ name: 'name', type: 'String' }], returns: 'Void' })),
} as any);

// --- Rizia's dialogue index: the political overview with a line, a menu of two answers, and a news article ---
const ROOT = '0xD0V', P = { sp: '0xHUGO' };
const node = (id: string, k: any, more: any, o: string[][]) => {
  const n: any = { id, k, o, ...more };
  n.f = fpNode(({ line: 'FlowDialogueFragment', if: 'FlowCondition', do: 'FlowInstruction', hub: 'FlowHub', jump: 'FlowJump', link: 'FlowConnector', box: 'FlowFragment' } as any)[k], n.s, n.t, n.m, n.x, n.sd);
  return n;
};
export const dxRizia: DxFile = {
  stamp: 'Suzerain 4.0|db 1|runtime 0.3.0|index 11', format: 11, pack: RIZIA, players: ['Romus Toras'],
  conversations: [{ name: 'Turn01_A_TorasPoliticalOverview', kind: 'conversation', title: 'Political Overview', subtitle: 'Palas Rezna', token: 'Rizia_City_PorteDrazon', dialogue: ROOT, root: ROOT }],
  dialogues: [{ root: ROOT, nodes: [
    node('0xL1', 'line', { s: P.sp, t: 'Your Majesty, the council awaits.' }, [['0xL2']]),
    node('0xL2', 'line', { s: P.sp, t: 'What shall I tell them?' }, [['0xO1', '0xO2']]),
    node('0xO1', 'line', { s: '0xROMUS', t: 'Tell them I am coming.', m: 'I am coming.', r: 1, pos: [0, 0] }, [['0xL3']]),
    node('0xO2', 'line', { s: '0xROMUS', t: 'Let them wait.', m: 'Let them wait.', r: 1, pos: [0, 100] }, [['0xL3']]),
    node('0xL3', 'line', { s: P.sp, t: 'As you wish.' }, [[]]),
  ] }],
  entities: [
    { file: 'NewsData', name: 'Turn01_News_Coronation', fields: { 'NewsProperties.Title': 'A King Is Crowned', 'NewsProperties.Description': 'Romus was crowned today.' } },
    { file: 'DecisionData', name: 'Turn01_Decision_CoronationCelebrations', fields: { 'DecisionProperties.Title': 'Coronation Celebrations', 'DecisionProperties.Description': 'How shall the crown celebrate?' } },
    { file: 'DecreeData', name: 'Decree_Rizia_Toll', fields: { 'DecreeProperties.Title': 'Toll the Bridges', 'DecreeProperties.Description': 'A toll on every bridge.', 'DecreeProperties.CostText': '-1 Authority', 'DecreeProperties.OnDecreeEnact': 'RiziaDLC.Resources_Budget += 1;' } },
  ],
};

// --- Rizia's records index: the coronation decision and the executions panel ---
const SFF = { StoryFragmentProperties: 'object', 'StoryFragmentProperties.IsDone': 'bool', 'StoryFragmentProperties.StoryFragmentCondition': 'rule', 'StoryFragmentProperties.OnStoryFragmentEndInstruction': 'lua', 'StoryFragmentProperties.OnStoryFragmentBeginInstruction': 'lua', StoryPacks: 'packs' };
const SF = { IsDone: false, StoryFragmentCondition: '', OnStoryFragmentEndInstruction: '', OnStoryFragmentBeginInstruction: '' };
export const DECISION = { Id: '0xD1', IsWIP: false, Notes: '', StoryPacks: [RIZIA], NameInDatabase: 'Turn01_Decision_CoronationCelebrations', TagsProperties: { Tags: '' },
  DecisionProperties: { Title: 'Coronation Celebrations', Description: 'How shall the crown celebrate?', HubTitle: 'Celebrations', HubDescription: 'The people wait.', Options: [
    { Text: 'A grand parade', Condition: '', Instruction: 'RiziaDLC.Resources_Budget -= 2;' },
    { Text: 'A modest feast', Condition: '', Instruction: 'RiziaDLC.Resources_Budget -= 1;' }] },
  AssignedTokenProperties: { AssignedToken: 'Rizia_City_PorteDrazon' }, StoryFragmentProperties: SF, Path: 'Rizia/Decisions' };
const PANEL = { Id: '0xP0', IsWIP: false, Notes: '', StoryPacks: [RIZIA], NameInDatabase: 'Panel_Executions', PagedDecisionPanelProperties: { Title: 'Executions', Pages: ['Page_Executions'] }, Path: 'Rizia/Panels' };
const PAGE = { Id: '0xG1', IsWIP: false, Notes: '', StoryPacks: [RIZIA], NameInDatabase: 'Page_Executions',
  MultipleChoicePageProperties: { Title: 'Who is executed?', Options: ['Opt_Exec_All', 'Opt_Exec_None'], Subtitle: 'Choose', MaximumChoiceCount: 1, MinimumChoiceCount: 1 }, Path: 'Rizia/Panels' };
const OPT = (n: string, t: string) => ({ Id: '0xO' + n, IsWIP: false, Notes: '', StoryPacks: [RIZIA], NameInDatabase: n,
  MultipleChoiceOptionProperties: { Title: t, Condition: '', Instruction: '', PanelBarIncrement: 0, PanelCounterIncrement: 0 }, Path: 'Rizia/Panels' });
const LINE = { Id: '0xM1', IsWIP: false, Notes: '', StoryPacks: [RIZIA], NameInDatabase: 'Rizia_Budget_Modifier_Taxes',
  HUDPeriodicStatModifierProperties: { Description: '{0} from taxes', Condition: '', Variable: 'RiziaDLC.Resources_Budget' }, Path: 'Rizia/HUD' };
export const rxRizia: RxFile = checkRx({
  stamp: 'Suzerain 4.0|db 1|runtime 0.3.0|index 1', format: 1, pack: RIZIA, enums: {},
  files: [
    { file: 'DecisionData', fields: { ...SFF, DecisionProperties: 'object', 'DecisionProperties.Title': 'text', 'DecisionProperties.Description': 'text', 'DecisionProperties.HubTitle': 'text', 'DecisionProperties.HubDescription': 'text', 'DecisionProperties.Options': 'list', 'DecisionProperties.Options.*': 'object', 'DecisionProperties.Options.*.Text': 'text', 'DecisionProperties.Options.*.Condition': 'rule', 'DecisionProperties.Options.*.Instruction': 'lua' }, records: [DECISION] },
    { file: 'PagedDecisionPanelData', fields: { PagedDecisionPanelProperties: 'object', 'PagedDecisionPanelProperties.Title': 'text', 'PagedDecisionPanelProperties.Pages': 'strings' }, records: [PANEL] },
    { file: 'MultipleChoicePageData', fields: { MultipleChoicePageProperties: 'object', 'MultipleChoicePageProperties.Title': 'text', 'MultipleChoicePageProperties.Options': 'refs:MultipleChoiceOptionData', 'MultipleChoicePageProperties.Subtitle': 'text', 'MultipleChoicePageProperties.MaximumChoiceCount': 'int', 'MultipleChoicePageProperties.MinimumChoiceCount': 'int' }, records: [PAGE] },
    { file: 'MultipleChoiceOptionData', fields: { MultipleChoiceOptionProperties: 'object', 'MultipleChoiceOptionProperties.Title': 'text', 'MultipleChoiceOptionProperties.Condition': 'rule', 'MultipleChoiceOptionProperties.Instruction': 'lua', 'MultipleChoiceOptionProperties.PanelBarIncrement': 'int', 'MultipleChoiceOptionProperties.PanelCounterIncrement': 'int' }, records: [OPT('Opt_Exec_All', 'Everyone'), OPT('Opt_Exec_None', 'Nobody')] },
    { file: 'HUDPeriodicStatModifierData', fields: { HUDPeriodicStatModifierProperties: 'object', 'HUDPeriodicStatModifierProperties.Description': 'text', 'HUDPeriodicStatModifierProperties.Condition': 'rule', 'HUDPeriodicStatModifierProperties.Variable': 'variable' }, records: [LINE] },
  ],
});

// --- Sordland's and The Neutral Lens's dialogue and records indexes (the game-menu wizards): a conversation with a menu,
// a decision and a choice panel each (a carousel page in The Neutral Lens) ---
function dxOf(pack: string, conv: string, title: string, root: string, speaker: string, player: string): DxFile {
  return {
    stamp: 'Suzerain 4.0|db 1|runtime 0.3.0|index 11', format: 11, pack, players: [player],
    conversations: [{ name: conv, kind: 'conversation', title, subtitle: '', token: '', dialogue: root, root }],
    dialogues: [{ root, nodes: [
      node(root + 'L1', 'line', { s: speaker, t: 'We need an answer today.' }, [[root + 'O1', root + 'O2']]),
      node(root + 'O1', 'line', { s: player, t: 'Yes.', m: 'Yes.', r: 1, pos: [0, 0] }, [[root + 'L2']]),
      node(root + 'O2', 'line', { s: player, t: 'No.', m: 'No.', r: 1, pos: [0, 100] }, [[root + 'L2']]),
      node(root + 'L2', 'line', { s: speaker, t: 'Very well.' }, [[]]),
    ] }],
    entities: [],
  };
}
export const dxSord = dxOf(SORD, 'Turn01_A_CabinetMeeting', 'Cabinet Meeting', '0xD0S', '0xPETR', '0xANTON');
export const dxTnl = dxOf(TNL, 'Turn01_Work_Studio', 'At the Studio', '0xD0T', '0xRIKA', '0xILIAS');
function rxOfStory(pack: string, decision: string, panel: string, page: string, carousel: boolean): RxFile {
  const pf = carousel ? 'CarouselChoicePageData' : 'MultipleChoicePageData', of = carousel ? 'CarouselChoiceOptionData' : 'MultipleChoiceOptionData';
  const pg = pf.replace(/Data$/, 'Properties'), og = of.replace(/Data$/, 'Properties');
  const opt = (n: string, t: string) => ({ Id: '0xO' + n, IsWIP: false, Notes: '', StoryPacks: [pack], NameInDatabase: n,
    [og]: { Title: t, Condition: '', ...(carousel ? { Description: t + ', in a few words.' } : {}), Instruction: '', PanelBarIncrement: 0, PanelCounterIncrement: 0 }, Path: 'P' });
  const optFields: Record<string, string> = { [og]: 'object', [`${og}.Title`]: 'text', [`${og}.Condition`]: 'rule', [`${og}.Instruction`]: 'lua', [`${og}.PanelBarIncrement`]: 'int', [`${og}.PanelCounterIncrement`]: 'int', ...(carousel ? { [`${og}.Description`]: 'text' } : {}) };
  return checkRx({
    stamp: 'Suzerain 4.0|db 1|runtime 0.3.0|index 1', format: 1, pack, enums: {},
    files: [
      { file: 'DecisionData', fields: rxRizia.files.find(f => f.file === 'DecisionData')!.fields,
        records: [{ ...structuredClone(DECISION), Id: '0xD' + pack.length, StoryPacks: [pack], NameInDatabase: decision, DecisionProperties: { ...structuredClone(DECISION.DecisionProperties), Title: 'A Question of ' + pack.slice(10) } }] },
      { file: 'PagedDecisionPanelData', fields: rxRizia.files.find(f => f.file === 'PagedDecisionPanelData')!.fields,
        records: [{ Id: '0xP' + pack.length, IsWIP: false, Notes: '', StoryPacks: [pack], NameInDatabase: panel, PagedDecisionPanelProperties: { Title: 'Choices of ' + pack.slice(10), Pages: [page] }, Path: 'P' }] },
      { file: pf, fields: { [pg]: 'object', [`${pg}.Title`]: 'text', [`${pg}.Options`]: `refs:${of}` },
        records: [{ Id: '0xG' + pack.length, IsWIP: false, Notes: '', StoryPacks: [pack], NameInDatabase: page, [pg]: { Title: 'Pick one', Options: [page + '_A', page + '_B'] }, Path: 'P' }] },
      { file: of, fields: optFields, records: [opt(page + '_A', 'The first'), opt(page + '_B', 'The second')] },
    ],
  });
}
export const rxSord = rxOfStory(SORD, 'Turn02_Decision_Bridge', 'Panel_Budget', 'Page_Budget_Military', false);
export const rxTnl = rxOfStory(TNL, 'Turn02_Decision_ContractorsSue', 'Panel_NeutralLens_PrologueSkip', 'Page_Prologue_Family', true);
