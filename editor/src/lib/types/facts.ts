// Facts: yes/no memory items the game keeps up to date from rules ("the war is on" = declared, and not yet won, lost or
// called off). One conditional instruction checked after every scene and every step sets each fact from its rule, in
// the order listed, so a fact may read the facts above it. A fact can instead be held at yes (or no) while its rule
// holds and left alone otherwise, for a value something else also sets (a game value, say).
import { modSet } from '../model.ts';
import { type ContentType } from './schema.ts';

export const FACT_MODES: [string, string][] = [
  ['mirror', 'yes while the rule holds, no otherwise'],
  ['yes', 'held at yes while the rule holds'],
  ['no', 'held at no while the rule holds'],
];
export const newFact = () => ({ flag: '', mode: 'mirror', rule: '' });

export const facts: ContentType = {
  id: 'facts', label: 'set of facts', plural: 'Facts', icon: 'T', formNo: '4V', formName: 'Standing facts',
  help: 'Facts are yes/no memory items the game keeps up to date: after every scene and every step, each one is set from its rule. Name a state once (“the war is on”) and test it everywhere. A fact can also be held at yes or no while its rule holds and left alone otherwise.',
  title: { label: 'Name of this set', hint: 'For you; the player doesn’t see it.', placeholder: 'e.g. The state of the war', fresh: 'New set of facts' },
  keyWord: 'Facts',
  parts: [
    { title: 'Facts', fields: [
      { key: 'facts', kind: 'list', label: 'Facts', hint: 'Checked in this order after every scene and step: a fact can read the ones above it.', addLabel: '+ Add a fact', itemLabel: 'Fact', make: newFact,
        fields: [
          { key: 'flag', kind: 'memory', varType: 'Boolean', label: 'Memory item', hint: 'The yes/no memory item this fact keeps.',
            make: mod => { let n = 1; while (mod.variables.some(v => v.name === `${modSet(mod)}.Fact_${n}`)) n++; return { name: `${modSet(mod)}.Fact_${n}`, description: 'A fact, kept up to date from its rule.' }; } },
          { key: 'mode', kind: 'select', options: FACT_MODES, label: 'It is', hint: 'How the rule sets it.' },
          { key: 'rule', kind: 'rule', label: 'Rule', hint: 'When the fact is true.', empty: 'Pick a rule' },
        ] },
    ] },
  ],
  defaults: () => ({ facts: [] as any[] }),
  summary: it => `${it.facts.length} fact${it.facts.length === 1 ? '' : 's'}`,

  check(it, ctx) {
    if (!it.facts.length) ctx.warn('It has no facts yet. Add one.');
    const seen = new Set<string>();
    it.facts.forEach((f: any, i: number) => {
      const name = String(f.flag ?? '').trim();
      if (!name) { ctx.err(`Fact ${i + 1} has no memory item. Pick the yes/no item it keeps.`); return; }
      const v = ctx.mod.variables.find(x => x.name === name) ?? ctx.ix.variables.find(x => x.name === name);
      if (!v) ctx.err(`Fact ${i + 1} keeps “${name}”, which is neither in the game nor in your story memory.`);
      else if (v.type !== 'Boolean') ctx.err(`Fact ${i + 1} keeps “${name}”, which is a ${v.type === 'Integer' ? 'number' : 'text'}. Pick a yes/no memory item.`);
      if (seen.has(name)) ctx.warn(`“${name}” is kept by two facts; the later one wins.`);
      seen.add(name);
      if (!FACT_MODES.some(([m]) => m === f.mode)) ctx.err(`Fact ${i + 1} is set in a way this editor doesn’t know. Pick one from the list.`);
      if (!String(f.rule ?? '').trim()) ctx.err(`Fact ${i + 1} has no rule. Add the rule that makes it true.`);
      ctx.checkExpr(`The rule of fact ${i + 1}`, f.rule, 'condition');
    });
  },

  compile(it, ctx) {
    const rows: { Condition: string; Instruction: string }[] = [];
    for (const f of it.facts) {
      const name = String(f.flag ?? '').trim(), rule = String(f.rule ?? '').trim();
      if (!name || !rule) continue;
      if (f.mode !== 'no') rows.push({ Condition: rule, Instruction: `${name} = true;` });
      if (f.mode !== 'yes') rows.push({ Condition: f.mode === 'no' ? rule : `!(${rule})`, Instruction: `${name} = false;` });
    }
    if (!rows.length) return;
    ctx.add('ConditionalInstructionData', ctx.entity(it.key, {
      ConditionalInstructionProperties: {
        IsDone: false, Priority: 0, IsOneTime: false, CheckPerStep: true, CheckPerTurn: false, CheckOnStepNo: -1, CheckOnTurnNo: -1,
        CheckPerStoryFragment: true, ConditionalInstructions: rows,
      },
    }, `${ctx.prefix}/Conditional Instructions/${ctx.mod.name}`));
  },
};
