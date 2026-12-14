// A lasting change: "this number is N higher while a rule holds". The game works some numbers out again and again
// (Suzerain 4.0 resets a house's opinion, the economy, living standards, ... to a base value after every scene or
// step and adds up its causes again: Calculation_* conditional instructions with buckets of rows). A plain change of
// such a number is gone at the next recount, so a lasting change of one is compiled as one more row in the recount's
// last bucket ("$append"), and counts as long as its rule holds. Any other number is changed once when the rule
// becomes true and changed back when it stops being true (a conditional instruction with a yes/no item).
// A lasting change can also hold a recounted number at a value ("military spending is −3 while …"): a row that sets
// it, after the game's own rows, so it wins while its rule holds. Only a recounted number can be held this way; any
// other number keeps what a change sets it to (a fact sets a memory item from rules).
// For a change every turn (a line under a resource on the HUD) see the resource line.
import type { GameIndex, IndexEntity } from '../gameindex.ts';
import { keyBody, modSet, type Mod } from '../model.ts';
import { flagName, ofStory, type ContentType, type Source } from './schema.ts';

/** Numbers a lasting change can change: the story's HUD stats first, then every number memory item of the story and the mod. */
export const numbers: Source = (ix, mod) => {
  const sets = new Set(ix?.storypacks.find(p => p.NameInDatabase === mod.pack)?.VariableSets ?? []);
  const stats = new Map(ofStory(ix, 'HUDStatData', mod.pack).filter(s => s.statVariable).map(s => [s.statVariable!, s.title ?? s.name]));
  const game = (ix?.variables ?? []).filter(v => (v.type === 'Integer' || v.type === 'Float') && sets.has(v.name.split('.')[0]));
  const out = [
    ...[...stats].map(([v, t]) => ({ value: v, label: t, detail: `Resource · ${v}` })),
    ...mod.variables.filter(v => v.type === 'Integer').map(v => ({ value: v.name, label: v.name.split('.').slice(1).join('.'), detail: v.description || 'Your memory item' })),
    ...game.filter(v => !stats.has(v.name)).map(v => ({ value: v.name, label: v.name.split('.').slice(1).join('.').replace(/_/g, ' '), detail: v.description || v.name })),
  ];
  return out;
};

/** The game's recount of a number, if it has one: the recurring conditional instruction that resets it, and the
 *  bucket a new row goes into (the last one it calls; itself when it calls none). Needs index format 6. */
export function recountOf(ix: GameIndex | null, pack: string, v: string): { calc: IndexEntity; bucket: string } | null {
  const calcs = ofStory(ix, 'ConditionalInstructionData', pack).filter(e => e.resets?.includes(v) && e.every && e.every !== 'once');
  const calc = calcs[0];
  if (!calc) return null;
  return { calc, bucket: calc.calls?.at(-1) ?? calc.name };
}

export const LASTING_MODES: [string, string][] = [['add', 'Raised or lowered by'], ['set', 'Held at']];

export const lasting: ContentType = {
  id: 'lasting', label: 'lasting change', plural: 'Lasting changes', icon: 'L', formNo: '4K', formName: 'Standing order',
  help: 'A lasting change keeps a number higher or lower for as long as a rule holds: “House Azaro likes you 2 more while the bridge stands.” The game works many numbers out again after every scene from all their causes; an ordinary change of such a number is lost at the next count, but a lasting change becomes one of its causes. For a resource that changes every turn (−1 budget per turn), use a resource line instead.',
  title: { label: 'Name of the change', hint: 'For you; the player doesn’t see it.', placeholder: 'e.g. The bridge pleases House Azaro', fresh: 'New lasting change' },
  keyWord: 'Lasting',
  parts: [
    { title: 'The change', fields: [
      { key: 'value', kind: 'pick', source: numbers, label: 'Number', hint: 'A resource or any number memory item of the story or of your mod.', placeholder: 'Pick a number, e.g. House Azaro' },
      { key: 'mode', kind: 'select', options: LASTING_MODES, label: 'How', hint: 'Raised or lowered by an amount, or held at a value (only for a number the game works out again).' },
      { key: 'amount', kind: 'number', min: -100, max: 100, label: 'By, or at', hint: 'Raised or lowered: plus to raise it, minus to lower it. Held: the value it is held at.' },
      { key: 'rule', kind: 'rule', label: 'While', hint: 'It counts while this rule is true, and stops counting when it isn’t.', empty: 'Always' },
    ] },
  ],
  defaults: () => ({ value: '', mode: 'add', amount: 1, rule: '' }),
  migrate: it => { if (it.mode !== 'set') it.mode = 'add'; },
  memory: (it, mod) => [{ name: flagName(modSet(mod), 'Lasting', keyBody(mod, it.key)), type: 'Boolean', value: 'False', description: `Made by the editor: the lasting change “${it.title}” counts now.` }],
  summary: (it, ix, mod) => {
    const n = Number(it.amount) || 0;
    const name = numbers(ix, mod).find(o => o.value === it.value)?.label ?? (it.value || 'no number');
    const how = it.mode === 'set' ? ` held at ${n < 0 ? '−' : ''}${Math.abs(n)}` : ` ${n >= 0 ? '+' : '−'}${Math.abs(n)}`;
    return `${name}${how}${it.rule.trim() ? ' while a rule holds' : ''}${recountOf(ix, mod.pack, it.value) ? ' · in the game’s recount' : ''}`;
  },

  check(it, ctx) {
    if (!it.value) { ctx.err('Pick the number it changes.'); return; }
    const v = ctx.mod.variables.find(x => x.name === it.value) ?? ctx.ix.variables.find(x => x.name === it.value);
    if (!v) ctx.err(`“${it.value}” is neither in the game nor in your story memory.`);
    else if (v.type !== 'Integer' && v.type !== 'Float') ctx.err(`“${it.value}” isn’t a number.`);
    if (it.mode === 'set') {
      if (!Number.isInteger(Number(it.amount)) || it.amount === '' || it.amount === null) ctx.err('“Held at” must be a whole number, like 0 or -3.');
      if (ctx.ix.format >= 6 && !recountOf(ctx.ix, ctx.pack, it.value)) ctx.err(`The game doesn’t work “${it.value}” out again, so it can’t be held at a value. Change it by an amount, or set it in a change or a fact.`);
    } else if (!Number(it.amount)) ctx.warn('It changes the number by 0, so it does nothing.');
    ctx.checkExpr('The “while” rule', it.rule, 'condition');
    ctx.checkExpr('The number', `${it.value} == 0`, 'condition');   // another story's value
    if (ctx.ix.format < 6) ctx.warn('Your game index is older than this editor, so it can’t tell whether the game recounts this number. Run the game once with the newest runtime, then connect it again.');
  },

  compile(it, ctx) {
    if (!it.value) return;
    const n = Number(it.amount) || 0;
    const held = it.mode === 'set';
    const change = held ? `${it.value} = ${n};` : `${it.value} ${n >= 0 ? '+=' : '-='} ${Math.abs(n)};`;
    const rule = it.rule.trim();
    const recount = recountOf(ctx.ix, ctx.pack, it.value);
    if (held && !recount) return;
    if (recount) {
      // One more cause in the game's recount: a row of its last bucket, counted each time while the rule holds.
      ctx.append('ConditionalInstructionData', recount.bucket, 'ConditionalInstructionProperties', 'ConditionalInstructions', [{ Condition: rule || 'true', Instruction: change }]);
      return;
    }
    // Not recounted: changed when the rule becomes true, changed back when it stops being true.
    const on = flagName(ctx.set, 'Lasting', keyBody(ctx.mod, it.key));
    const back = `${it.value} ${n >= 0 ? '-=' : '+='} ${Math.abs(n)};`;
    const name = `${it.key}_Apply`;
    ctx.claim(name);
    ctx.add('ConditionalInstructionData', ctx.entity(name, {
      ConditionalInstructionProperties: {
        IsDone: false, Priority: 0, IsOneTime: false, CheckPerStep: true, CheckPerTurn: false, CheckOnStepNo: -1, CheckOnTurnNo: -1, CheckPerStoryFragment: true,
        ConditionalInstructions: rule
          ? [{ Condition: `${on} == false && (${rule})`, Instruction: `${change}\n${on} = true;` }, { Condition: `${on} == true && !(${rule})`, Instruction: `${back}\n${on} = false;` }]
          : [{ Condition: `${on} == false`, Instruction: `${change}\n${on} = true;` }],
      },
    }, `${ctx.prefix}/Conditional Instructions/${ctx.mod.name}`));
  },
};

export type { Mod };
