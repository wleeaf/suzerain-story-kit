// A routine: changes the game makes by itself, with no scene to carry them. "Once, the first time the rule holds"
// (Valgsland breaks off talks the step the war is declared) or "once every turn, while the rule holds" (the blockade
// costs the enemy one strength each turn it lasts) or "every time it is checked, while the rule holds" (a value kept
// at -1 while a bargain holds, -2 otherwise). One conditional instruction checked after every scene and step,
// guarded by a memory item of its own: a yes/no "done" for once, the turn it last ran for every turn, none for every
// check. The runtime also checks the mod's instructions when a turn begins (after the turn number is set), so a
// routine of every turn runs at the start of the turn, before the turn's first scene.
//
// A routine of every check runs again and again while its rule holds: its changes must either make the rule false
// (a "done" of its own) or set values that stay the same when it runs again ("X = -1", not "X -= 1").
import { keyBody, modSet, type Mod } from '../model.ts';
import { flagName, type ContentType } from './schema.ts';
import type { GameIndex } from '../gameindex.ts';

export const WHEN: [string, string][] = [['once', 'once, the first time the rule holds'], ['turn', 'once every turn, while the rule holds'], ['step', 'after every scene and step, while the rule holds']];
/** Changes that add to a value ("X += 1", "X -= 1"): run again at every check, they would add again. */
const ADDS = /^\s*[\w.]+\s*(\+=|-=)/m;
/** The changes set (=) a memory item the rule reads: they can end the rule, so they don't run again and again. */
function endsOwnRule(rule: string, changes: string): boolean {
  const read = new Set((rule.replace(/"[^"]*"/g, '""').match(/[A-Za-z_][\w]*\.[A-Za-z_][\w]*/g) ?? []));
  return [...changes.matchAll(/^\s*([\w.]+)\s*=(?!=)/gm)].some(m => read.has(m[1]));
}

/** The story's turn number (the Setup value set's CurrentTurn: RiziaDLCSetup.CurrentTurn), if it has one. */
export function turnVariable(ix: GameIndex | null, pack: string): string | undefined {
  const sets = ix?.storypacks.find(p => p.NameInDatabase === pack)?.VariableSets ?? [];
  return ix?.variables.find(v => v.name.endsWith('.CurrentTurn') && sets.includes(v.name.split('.')[0]))?.name;
}
const doneVar = (mod: Mod, key: string) => flagName(modSet(mod), 'Done', keyBody(mod, key));
const turnVar = (mod: Mod, key: string) => flagName(modSet(mod), 'LastTurn', keyBody(mod, key));

export const routine: ContentType = {
  id: 'routine', label: 'routine', plural: 'Routines', icon: '↻', formNo: '4U', formName: 'Routine order',
  help: 'Changes the game makes by itself, with no scene to carry them: once, the first time a rule holds (“the step the war is declared, Valgsland recalls its ambassador”), once every turn while a rule holds (“every turn the blockade lasts, the enemy loses one strength”), or after every scene and step while a rule holds (“while the bargain holds, the embargo costs 1, not 2”). A routine of every turn runs when the turn begins, before its first scene.',
  title: { label: 'Name of the routine', hint: 'For you; the player doesn’t see it.', placeholder: 'e.g. The blockade bites each turn', fresh: 'New routine' },
  keyWord: 'Routine',
  parts: [
    { title: 'The routine', fields: [
      { key: 'when', kind: 'select', options: WHEN, label: 'It runs', hint: 'Once, once every turn, or every time it is checked: when a turn begins and after every scene and step. One that runs every time must set values, not add to them, or end its own rule.' },
      { key: 'rule', kind: 'rule', label: 'While', hint: 'It runs only while this rule is true.', empty: 'Always' },
      { key: 'changes', kind: 'changes', label: 'Changes', hint: 'What it changes each time it runs.', empty: 'Nothing changes' },
    ] },
  ],
  defaults: () => ({ when: 'once', rule: '', changes: '' }),
  memory: (it, mod) => it.when === 'turn'
    ? [{ name: turnVar(mod, it.key), type: 'Integer', value: '0', description: `Made by the editor: the turn the routine “${it.title}” last ran.` }]
    : it.when === 'step' ? []
    : [{ name: doneVar(mod, it.key), type: 'Boolean', value: 'False', description: `Made by the editor: the routine “${it.title}” has run.` }],
  summary: it => `${it.when === 'turn' ? 'every turn' : it.when === 'step' ? 'every scene and step' : 'once'}${it.rule.trim() ? ', while a rule holds' : ''}`,

  check(it, ctx) {
    if (!WHEN.some(([v]) => v === it.when)) ctx.err('Pick when it runs: once, once every turn, or after every scene and step.');
    if (it.when === 'step' && ADDS.test(it.changes) && !endsOwnRule(it.rule, it.changes)) ctx.warn('It runs after every scene and step while its rule holds, and its changes add to a value (+= or -=): it adds again each time. Set the value (=), or make the changes end the rule.');
    if (!it.changes.trim()) ctx.warn('It changes nothing yet. Add a change.');
    if (it.when === 'turn' && !turnVariable(ctx.ix, ctx.pack)) ctx.err(`${ctx.storyName} keeps no turn number, so a routine can’t run every turn. Make it run once.`);
    if (it.when === 'once' && !it.rule.trim()) ctx.warn('With no rule it runs once, at the very start of the story.');
    ctx.checkExpr('The rule', it.rule, 'condition');
    ctx.checkExpr('The changes', it.changes, 'instruction');
  },

  compile(it, ctx) {
    const rule = it.rule.trim();
    const changes = it.changes.trim();
    let cond: string, mark: string;
    if (it.when === 'step') {
      cond = rule || 'true';
      mark = '';
    } else if (it.when === 'turn') {
      const turn = turnVariable(ctx.ix, ctx.pack);
      if (!turn) return;
      const last = turnVar(ctx.mod, it.key);
      cond = `${last} < ${turn}${rule ? ` && (${rule})` : ''}`;
      mark = `${last} = ${turn};`;
    } else {
      const done = doneVar(ctx.mod, it.key);
      cond = `${done} == false${rule ? ` && (${rule})` : ''}`;
      mark = `${done} = true;`;
    }
    // Marked first, so a change that names the guard can't make it run twice. Checked after every scene and step
    // (and by the runtime when a turn begins); not one-time, which the game would mark done on its first check.
    ctx.add('ConditionalInstructionData', ctx.entity(it.key, {
      ConditionalInstructionProperties: {
        IsDone: false, Priority: 0, IsOneTime: false, CheckPerStep: true, CheckPerTurn: false, CheckOnStepNo: -1, CheckOnTurnNo: -1, CheckPerStoryFragment: true,
        ConditionalInstructions: [{ Condition: cond, Instruction: mark ? `${mark}\n${changes}` : changes }],
      },
    }, `${ctx.prefix}/Conditional Instructions/${ctx.mod.name}`));
  },
};
