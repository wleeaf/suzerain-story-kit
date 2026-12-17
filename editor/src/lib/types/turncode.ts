// A change to the code of one of the game's own turns or steps ("code" operations of "$steps", runtime GameFlowOps
// DoCode, Story Kit 0.3.0): the changes the game makes when a turn begins (OnTurnStartInstruction), when one of its
// steps begins (OnStepStartInstruction), or the rule a turn waits on (its Condition: a turn whose rule fails is
// skipped). The mod holds only its own code and the fingerprint of the game's, taken from the game index when the mod
// is built: if a game update changes that code, the runtime leaves the change out and the load report says so.
import type { GameIndex } from '../gameindex.ts';
import { fpText } from '../fingerprint.ts';
import { cardWords } from './turn.ts';
import type { ContentType, Source } from './schema.ts';

export const TURN_CODE_WHAT: [string, string][] = [
  ['turnStart', 'The changes when the turn begins'],
  ['stepStart', 'The changes when one of its steps begins'],
  ['condition', 'The rule the turn waits on'],
];
export const TURN_CODE_MODES: [string, string][] = [
  ['append', 'Add to the game’s changes'], ['set', 'Replace the game’s (changes or rule)'], ['and', 'Also only if (a rule)'], ['or', 'Or if (a rule)'],
];
/** Compiled.uses: a change to the game's own turn or step code (Story Kit 0.3.0). */
export const TURN_CODE_USE = 'turn-code';

type Turn = GameIndex['gameflow'][number]['Turns'][number] & { Condition?: string; OnTurnStartInstruction?: string };
const turnOf = (ix: GameIndex | null, pack: string, no: number): Turn | undefined =>
  ix?.gameflow.find(f => f.StoryPack === pack)?.Turns[no - 1] as Turn | undefined;

const turns: Source = (ix, mod) => (ix?.gameflow.find(f => f.StoryPack === mod.pack)?.Turns ?? []).map((t, i) =>
  ({ value: String(i + 1), label: `Turn ${i + 1}${cardWords(t.TransitionTitle) ? `: ${cardWords(t.TransitionTitle)}` : ''}`, detail: `${t.Steps.length} steps` }));
const steps: Source = (ix, mod, item) => (turnOf(ix, mod.pack, Number(item?.turn))?.Steps ?? []).map((s, i) =>
  ({ value: String(i + 1), label: `Step ${i + 1}`, detail: s.Fragments.slice(0, 3).join(', ') + (s.Fragments.length > 3 ? ` and ${s.Fragments.length - 3} more` : '') + (s.OnStepStartInstruction?.trim() ? ' · has changes' : '') }));

/** The game's own code the item changes, as the game index has it (undefined when the index doesn't have it). */
export function gameTurnCode(ix: GameIndex | null, pack: string, it: Record<string, any>): string | undefined {
  const t = turnOf(ix, pack, Number(it.turn));
  if (!t) return undefined;
  if (it.what === 'stepStart') return t.Steps[Number(it.step) - 1]?.OnStepStartInstruction ?? undefined;
  const v = it.what === 'condition' ? t.Condition : t.OnTurnStartInstruction;
  return typeof v === 'string' ? v : undefined;
}

export const turncode: ContentType = {
  id: 'turncode', label: 'change to a game turn', plural: 'Changes to game turns', icon: '⟳', formNo: '5T', formName: 'Amendment to the schedule',
  help: 'Change what one of the game’s turns does by itself: the changes it makes when it begins or when one of its steps begins, or the rule it waits on (a turn whose rule fails is skipped). Your mod holds only your code: if a game update changes the game’s, the game leaves yours out and the load report says so.',
  title: { label: 'Name of the change', hint: 'For you and the load report only.', placeholder: 'e.g. Turn 3 starts with a strike', fresh: 'Change to a game turn' },
  keyWord: 'TurnCode',
  parts: [
    { title: 'Where', fields: [
      { key: 'turn', kind: 'pick', source: turns, label: 'The game’s turn', hint: 'One of the story’s own turns.', placeholder: 'Pick a turn of the game' },
      { key: 'what', kind: 'select', options: TURN_CODE_WHAT, label: 'What to change', hint: 'Changes run once, when the turn (or the step) begins; a turn waits on its rule.' },
      { key: 'step', kind: 'pick', source: steps, label: 'The step', hint: 'One of the turn’s own steps, as the game numbers them (steps mods add don’t count).', placeholder: 'Pick a step', show: it => it.what === 'stepStart' },
      { key: 'game', kind: 'preview', label: 'The game has', hint: 'From your game index, not copied into your mod.', empty: 'Nothing (or pick a turn first).',
        rows: (it, ix, mod) => { const v = gameTurnCode(ix, mod.pack, it); return v?.trim() ? v.trim().split('\n').map(text => ({ text })) : []; } },
    ] },
    { title: 'Your change', fields: [
      { key: 'mode', kind: 'select', options: TURN_CODE_MODES, label: 'How', hint: 'Changes are added to or replace the game’s; a rule replaces the game’s, or must hold too (also only if), or is enough by itself (or if).' },
      { key: 'code', kind: 'changes', label: 'Changes', hint: 'Run when the turn or step begins. Empty with “Replace” takes the game’s changes out.', empty: 'No changes', show: it => it.what !== 'condition' },
      { key: 'rule', kind: 'rule', label: 'Rule', hint: 'The turn plays only while it holds. Empty with “Replace”: the turn always plays.', empty: 'Always', show: it => it.what === 'condition' },
      { key: 'only', kind: 'rule', label: 'Only while', hint: 'Your change holds only while this rule does; otherwise the game’s own code runs.', empty: 'Always' },
    ] },
  ],
  defaults: () => ({ turn: '', what: 'turnStart', step: '', mode: 'append', code: '', rule: '', only: '' }),
  summary: it => `turn ${it.turn || '?'}${it.what === 'stepStart' ? ` step ${it.step || '?'}` : ''} · ${TURN_CODE_WHAT.find(([v]) => v === it.what)?.[1].toLowerCase() ?? '?'}`,

  check(it, ctx) {
    const flow = ctx.ix?.gameflow.find(f => f.StoryPack === ctx.pack);
    const no = Number(it.turn);
    if (!it.turn) ctx.err('Pick the game’s turn to change.');
    else if (!flow || !Number.isInteger(no) || no < 1 || no > flow.Turns.length) ctx.err(`${ctx.storyName} has no turn ${it.turn}.`);
    if (!TURN_CODE_WHAT.some(([v]) => v === it.what)) ctx.err('Pick what to change.');
    // Seen in the game (Sordland, Story Kit 0.3.0): a new game begins in the first step of turn 1 without running that
    // step's start; the turn's own start runs.
    if (it.what === 'stepStart' && no === 1 && Number(it.step) === 1)
      ctx.warn('A new game begins in this step without running its changes: put them in “The changes when the turn begins” instead.');
    const cond = it.what === 'condition';
    if (it.what === 'stepStart' && flow?.Turns[no - 1]) {
      const st = Number(it.step);
      if (!it.step) ctx.err('Pick the step.');
      else if (!Number.isInteger(st) || st < 1 || st > flow.Turns[no - 1].Steps.length) ctx.err(`Turn ${no} has no step ${it.step} (it has ${flow.Turns[no - 1].Steps.length}).`);
    }
    if (cond ? it.mode === 'append' : it.mode === 'and' || it.mode === 'or') ctx.err(cond ? 'A rule is replaced, or combined (also only if, or if); pick one of those.' : 'Changes are added to the game’s or replace them; pick one of those.');
    if (cond && it.mode !== 'set' && !it.rule.trim()) ctx.err('It has no rule.');
    if (!cond && it.mode === 'append' && !it.code.trim()) ctx.warn('It adds no changes yet.');
    if (it.turn && it.what && gameTurnCode(ctx.ix, ctx.pack, it) === undefined && !(it.what === 'stepStart' && !it.step))
      ctx.err('Your game index doesn’t have this code of the game’s turns yet (it is from an older Story Kit). Start the game once with Story Kit 0.3.0, then connect the index again.');
    if (cond) ctx.checkExpr('The rule', it.rule, 'condition'); else ctx.checkExpr('The changes', it.code, 'instruction');
    ctx.checkExpr('Only while', it.only, 'condition');
  },

  compile(it, ctx) {
    ctx.use(TURN_CODE_USE);
    const game = gameTurnCode(ctx.ix, ctx.pack, it);
    const no = Number(it.turn);
    if (game === undefined || !Number.isInteger(no)) return;
    const cond = it.what === 'condition';
    ctx.steps({
      code: it.what === 'condition' ? 'turnCondition' : it.what, turn: no, ...(it.what === 'stepStart' ? { step: Number(it.step) } : {}),
      mode: it.mode, expression: (cond ? it.rule : it.code).trim(), expect: fpText(game), ...(it.only.trim() ? { only: it.only.trim() } : {}),
    });
  },
};
