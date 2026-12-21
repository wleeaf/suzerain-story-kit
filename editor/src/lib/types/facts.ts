// Facts: memory items the game keeps up to date from rules ("the war is on" = declared, and not yet won, lost or
// called off). One conditional instruction checked after every scene and every step sets each fact, in the order
// listed, so a fact may read the facts above it.
//
// A yes/no fact is set from its rule (or held at yes or no while its rule holds and left alone otherwise, for a value
// something else also sets, a game value say). A text or number fact is built from rows of (value, rule):
//   - a list: the values of the rows whose rule holds, joined as people write them ("Zille, Auremina and Nanta"), or
//     empty when none holds (text facts);
//   - the first that holds: the value of the first row whose rule holds, else the "otherwise" value (text or number);
//   - a copy: the value of a sum or another memory item ("War_PlayerLosses - StartLosses"), while a rule holds.
// A list and a text "first" are written as Lua (the game runs an instruction naming Variable["…"] as it is); a row's
// value may show memory values ({Set.Name}), filled in when the fact is set.
import { modSet } from '../model.ts';
import { textLua } from '../textvariants.ts';
import { type ContentType } from './schema.ts';

export const FACT_MODES: [string, string][] = [
  ['mirror', 'yes while the rule holds, no otherwise'],
  ['yes', 'held at yes while the rule holds'],
  ['no', 'held at no while the rule holds'],
  ['list', 'a list of the values whose rule holds (text)'],
  ['first', 'the first value whose rule holds (text or number)'],
  ['copy', 'a copy of a value or sum, while the rule holds'],
];
const YESNO = new Set(['mirror', 'yes', 'no']);
export const newFact = () => ({ flag: '', mode: 'mirror', rule: '', rows: [] as { value: string; rule: string }[], otherwise: '', value: '', join: 'and' });
export const newFactRow = () => ({ value: '', rule: '' });

/** The memory kind a fact of this mode keeps (undefined: text or number). */
export function factType(mode: string): 'Boolean' | 'String' | 'Integer' | undefined {
  return YESNO.has(mode) ? 'Boolean' : mode === 'list' ? 'String' : undefined;
}

const luaStr = (s: string) => textLua(s);
const isNum = (s: string) => /^-?\d+$/.test(s.trim());

export const facts: ContentType = {
  id: 'facts', label: 'set of facts', plural: 'Facts', icon: 'T', formNo: '4V', formName: 'Standing facts',
  help: 'Facts are memory items the game keeps up to date: after every scene and every step, each one is set again. Name a state once (“the war is on”) and test it everywhere. A yes/no fact follows its rule. A text fact can list names (“Zille and Nanta”, the cities still held) or take the first value whose rule holds; a number fact can take the first number that fits, or copy a sum.',
  title: { label: 'Name of this set', hint: 'For you; the player doesn’t see it.', placeholder: 'e.g. The state of the war', fresh: 'New set of facts' },
  keyWord: 'Facts',
  parts: [
    { title: 'Facts', fields: [
      { key: 'facts', kind: 'list', label: 'Facts', hint: 'Checked in this order when a turn begins and after every scene and step: a fact can read the ones above it.', addLabel: '+ Add a fact', itemLabel: 'Fact', make: newFact,
        fields: [
          { key: 'mode', kind: 'select', options: FACT_MODES, label: 'It is', hint: 'What kind of fact it is, and how it is set.' },
          { key: 'flag', kind: 'memory', varType: (f: any) => factType(f.mode), label: 'Memory item', hint: 'The memory item this fact keeps.',
            make: (mod, f) => {
              const word = YESNO.has(f.mode) ? 'Fact' : 'FactText';
              let n = 1; while (mod.variables.some(v => v.name === `${modSet(mod)}.${word}_${n}`)) n++;
              return { name: `${modSet(mod)}.${word}_${n}`, description: 'A fact, kept up to date from its rules.' };
            } },
          { key: 'rule', kind: 'rule', label: 'Rule', hint: 'When the fact is true (for a copy: while it is copied; empty: always).', empty: 'Pick a rule', show: f => YESNO.has(f.mode) || f.mode === 'copy' },
          { key: 'value', kind: 'text', code: true, label: 'Copy of', hint: 'A memory item or a sum of them, e.g. ZilleWar.Losses - ZilleWar.LossesBefore.', placeholder: 'e.g. Set.Total - Set.Before', show: f => f.mode === 'copy' },
          { key: 'rows', kind: 'list', label: 'Values', hint: 'Each value with the rule that puts it in. A value may show memory values, like {Set.Name}.', addLabel: '+ Add a value', itemLabel: 'Value', make: newFactRow, show: f => f.mode === 'list' || f.mode === 'first',
            fields: [
              { key: 'value', kind: 'text', label: 'Value', hint: 'A name or a few words; a number for a number item.', placeholder: 'e.g. Zille' },
              { key: 'rule', kind: 'rule', label: 'When', hint: 'The rule that puts this value in.', empty: 'Pick a rule' },
            ] },
          { key: 'otherwise', kind: 'text', label: 'Otherwise', hint: 'The value when no rule holds (empty text, or 0 for a number, if left blank).', placeholder: 'e.g. none', show: f => f.mode === 'first' },
          { key: 'join', kind: 'text', label: 'Last two joined with', hint: 'The word before the last name: “Zille, Isor and Nanta”.', placeholder: 'and', show: f => f.mode === 'list' },
        ] },
    ] },
  ],
  defaults: () => ({ facts: [] as any[] }),
  migrate: it => {
    for (const f of it.facts ?? []) {
      if (!Array.isArray(f.rows)) f.rows = [];
      if (typeof f.otherwise !== 'string') f.otherwise = '';
      if (typeof f.value !== 'string') f.value = '';
      if (typeof f.join !== 'string') f.join = 'and';
    }
  },
  summary: it => `${it.facts.length} fact${it.facts.length === 1 ? '' : 's'}`,

  check(it, ctx) {
    if (!it.facts.length) ctx.warn('It has no facts yet. Add one.');
    const seen = new Map<string, string[]>();
    it.facts.forEach((f: any, i: number) => {
      const name = String(f.flag ?? '').trim();
      const n = `Fact ${i + 1}`;
      if (!FACT_MODES.some(([m]) => m === f.mode)) { ctx.err(`${n} is set in a way this editor doesn’t know. Pick one from the list.`); return; }
      const want = factType(f.mode);
      if (!name) { ctx.err(`${n} has no memory item. Pick the ${want === 'Boolean' ? 'yes/no' : want === 'String' ? 'text' : ''} item it keeps.`.replace('  ', ' ')); return; }
      const v = ctx.mod.variables.find(x => x.name === name) ?? ctx.ix.variables.find(x => x.name === name);
      const kind = (t: string) => t === 'Boolean' ? 'yes/no' : t === 'Integer' ? 'number' : 'text';
      if (!v) ctx.err(`${n} keeps “${name}”, which is neither in the game nor in your story memory.`);
      else if (want && v.type !== want) ctx.err(`${n} keeps “${name}”, which is a ${kind(v.type)}. This kind of fact needs a ${kind(want)} memory item.`);
      // "held at yes while A" and "held at no while B" keep one item together (on in one case, off in another, the
      // game's own otherwise); any other pair writes it twice
      const before = seen.get(name) ?? [];
      if (before.some(m => !((m === 'yes' && f.mode === 'no') || (m === 'no' && f.mode === 'yes')))) ctx.warn(`“${name}” is kept by two facts; the later one wins.`);
      seen.set(name, [...before, f.mode]);
      if (YESNO.has(f.mode)) {
        if (!String(f.rule ?? '').trim()) ctx.err(`${n} has no rule. Add the rule that makes it true.`);
        ctx.checkExpr(`The rule of fact ${i + 1}`, f.rule, 'condition');
      } else if (f.mode === 'copy') {
        if (!String(f.value ?? '').trim()) ctx.err(`${n} copies nothing. Say what it copies under “Copy of”.`);
        else ctx.checkExpr(`What fact ${i + 1} copies`, `${name || 'X.Y'} = ${f.value}`, 'instruction');
        ctx.checkExpr(`The rule of fact ${i + 1}`, f.rule, 'condition');
      } else {
        const rows = (f.rows ?? []) as { value: string; rule: string }[];
        if (!rows.length) ctx.err(`${n} has no values. Add the values it ${f.mode === 'list' ? 'lists' : 'picks from'}, each with its rule.`);
        rows.forEach((r, j) => {
          if (!String(r.rule ?? '').trim()) ctx.err(`Value ${j + 1} of fact ${i + 1} (“${r.value}”) has no rule.`);
          ctx.checkExpr(`The rule of value ${j + 1} of fact ${i + 1}`, r.rule, 'condition');
          if (v?.type === 'Integer' && !isNum(String(r.value ?? ''))) ctx.err(`Value ${j + 1} of fact ${i + 1} is “${r.value}”, but “${name}” is a number. Write a whole number.`);
          if (v?.type === 'Boolean') ctx.err(`${n} picks values, so it needs a text or number memory item, not the yes/no “${name}”.`);
        });
        if (f.mode === 'first' && v?.type === 'Integer' && String(f.otherwise ?? '').trim() && !isNum(f.otherwise)) ctx.err(`The “otherwise” value of fact ${i + 1} is “${f.otherwise}”, but “${name}” is a number.`);
      }
    });
  },

  compile(it, ctx) {
    const rows: { Condition: string; Instruction: string }[] = [];
    const typeOf = (name: string) => (ctx.mod.variables.find(x => x.name === name) ?? ctx.ix.variables.find(x => x.name === name))?.type;
    for (const f of it.facts) {
      const name = String(f.flag ?? '').trim(), rule = String(f.rule ?? '').trim();
      if (!name) continue;
      if (YESNO.has(f.mode)) {
        if (!rule) continue;
        if (f.mode !== 'no') rows.push({ Condition: rule, Instruction: `${name} = true;` });
        if (f.mode !== 'yes') rows.push({ Condition: f.mode === 'no' ? rule : `!(${rule})`, Instruction: `${name} = false;` });
        continue;
      }
      if (f.mode === 'copy') {
        if (String(f.value ?? '').trim()) rows.push({ Condition: rule || 'true', Instruction: `${name} = ${String(f.value).trim()};` });
        continue;
      }
      const list = ((f.rows ?? []) as { value: string; rule: string }[]).filter(r => String(r.rule ?? '').trim());
      if (!list.length) continue;
      const lua = (r: string) => ctx.luaRule(r);
      const slot = `Variable["${name}"]`;
      const num = typeOf(name) === 'Integer';
      const val = (s: string) => num ? String(Number(String(s).trim()) || 0) : luaStr(String(s ?? ''));
      const out: string[] = [];
      try {
        if (f.mode === 'list') {
          // Join as people write: "A", "A and B", "A, B and C".
          const and = ` ${String(f.join ?? '').trim() || 'and'} `;
          out.push('local s, last = "", ""');
          for (const r of list) out.push(`if ${lua(r.rule)} then if last ~= "" then if s ~= "" then s = s .. ", " end s = s .. last end last = ${val(r.value)} end`);
          out.push(`if s ~= "" then s = s .. ${luaStr(and)} .. last else s = last end`, `${slot} = s`);
        } else {
          list.forEach((r, j) => out.push(`${j === 0 ? 'if' : 'elseif'} ${lua(r.rule)} then ${slot} = ${val(r.value)}`));
          out.push(`else ${slot} = ${num ? String(Number(String(f.otherwise ?? '').trim()) || 0) : luaStr(String(f.otherwise ?? ''))} end`);
        }
      } catch (e) { ctx.err(`Fact ${it.facts.indexOf(f) + 1} has a rule that can’t be read: ${(e as Error).message}`); continue; }
      rows.push({ Condition: 'true', Instruction: out.join('\n') });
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
