// Gates: one of the game's scenes, or rows of one of the game's conditional instructions, that run only while a rule
// of the mod holds as well. The game's own rule is kept: the runtime's "$andRule" turns it into
// "(its rule) && (the mod's rule)" (or the mod's rule alone where the game has none) when the database is loaded, so
// the mod never copies the game's rule, and several mods' gates add up. Nothing else of the record changes.
//
//   Game scene gate: a conversation, decision, bill or war phase of the game (a story fragment) comes up only while
//   the rule holds; while it doesn't, the game passes it by as it passes any scene whose rule fails.
//   Game instruction gate: the rows of a conditional instruction of the game (every row, or the rows whose changes
//   mention a text, such as the report they publish) run only while the rule holds.
//
// A peace game keeps the game as written when the rule is "the war was declared is no" or holds in a peace game.
import { FRAGMENT_TYPES, type GameIndex } from '../gameindex.ts';
import type { Item, Mod } from '../model.ts';
import { ofStory, readable, type ContentType, type Source } from './schema.ts';

const SCENE_KIND: Record<string, string> = { ConversationData: 'Conversation', DecisionData: 'Decision', BillData: 'Bill', NarrationData: 'Narration', WarFragmentData: 'War phase' };
const SCENE_RULE = 'StoryFragmentProperties.StoryFragmentCondition';
const ROWS = 'ConditionalInstructionProperties.ConditionalInstructions.*.Condition';

/** The game record of a scene of the story: its file and entity. */
export function gameScene(ix: GameIndex | null, pack: string, name: string) {
  for (const file of FRAGMENT_TYPES) {
    const e = ofStory(ix, file, pack).find(x => x.name === name);
    if (e) return { file, e };
  }
  return null;
}
/** The turn and step the game's schedule lists a scene at ("turn 5, step 2"), or ''. */
function whenOf(ix: GameIndex | null, pack: string, name: string): string {
  const g = ix?.gameflow.find(x => x.StoryPack === pack);
  for (const [t, turn] of (g?.Turns ?? []).entries())
    for (const [s, step] of turn.Steps.entries()) if (step.Fragments.includes(name)) return `turn ${t + 1}, step ${s + 1}`;
  return '';
}
const scenes: Source = (ix, mod) => FRAGMENT_TYPES.flatMap(file => ofStory(ix, file, mod.pack).map(e => {
  const when = whenOf(ix, mod.pack, e.name);
  return { value: e.name, label: e.title || readable(e.name), detail: `${SCENE_KIND[file]}${when ? ` · ${when}` : ''} · ${e.name}` };
}));
const instructions: Source = (ix, mod) => ofStory(ix, 'ConditionalInstructionData', mod.pack)
  .map(e => ({ value: e.name, label: readable(e.name), detail: `${e.rows ? `${e.rows.length} row${e.rows.length === 1 ? '' : 's'}` : 'runs'}${e.every ? ` · every ${e.every}` : ''} · ${e.name}` }));

/** The rows of a game instruction the gate takes: all, or those whose changes contain the text. null when the game
 *  index doesn't list rows (written before format 8). */
export function gatedRows(ix: GameIndex | null, pack: string, it: Item): { rows: { c: string; i: string }[]; on: boolean[] } | null {
  const e = ofStory(ix, 'ConditionalInstructionData', pack).find(x => x.name === String(it.instruction ?? '').trim());
  if (!e?.rows) return null;
  const m = String(it.mentions ?? '').trim();
  return { rows: e.rows, on: e.rows.map(r => !m || r.i.includes(m)) };
}

const ruleCheck = (it: Item, ctx: Parameters<ContentType['check']>[1]) => {
  if (!String(it.rule ?? '').trim()) ctx.err('It has no rule, so it would change nothing. Add the rule under “Only while”.');
  ctx.checkExpr('The “only while” rule', it.rule, 'condition');
};
/** Another gate of this mod on the same record (and rows): fine, the rules add up, but worth saying. */
function twin(mod: Mod, it: Item, key: (x: Item) => string): Item | undefined {
  return mod.items.find(x => x !== it && x.type === it.type && key(x) === key(it));
}

export const scenegate: ContentType = {
  id: 'scenegate', label: 'game scene gate', plural: 'Game scene gates', icon: '⊘', formNo: '9G', formName: 'Standing restriction',
  help: 'A game scene gate keeps one of the game’s own conversations, decisions or bills from coming up unless a rule of yours holds as well. The game’s own rule for it stays: the scene comes up only when both hold. While yours doesn’t, the game passes the scene by, as it does any scene whose rule fails.',
  title: { label: 'Name, for you', hint: 'Only shown in this editor.', placeholder: 'e.g. No Wehlen talks in the war', fresh: 'New game scene gate' },
  keyWord: 'Gate',
  parts: [
    { title: 'The scene', fields: [
      { key: 'scene', kind: 'pick', source: scenes, label: 'Game scene', hint: 'One of the story’s conversations, decisions, bills or war phases.', placeholder: 'Pick a scene, e.g. Wehlen Negotiations' },
      { key: 'rule', kind: 'rule', label: 'Only while', hint: 'The scene comes up only while this rule holds, besides the game’s own rule. For a scene that must not happen in your mod’s story, “the war was declared is no”, say.', empty: 'Pick a rule' },
    ] },
  ],
  defaults: () => ({ scene: '', rule: '' }),
  summary: (it, ix, mod) => {
    const s = gameScene(ix, mod.pack, String(it.scene ?? ''));
    return it.scene ? `${s?.e.title || it.scene} only while a rule holds` : 'a game scene, not picked yet';
  },
  check(it, ctx) {
    const name = String(it.scene ?? '').trim();
    if (!name) ctx.err('Pick the game scene it gates.');
    else if (!gameScene(ctx.ix, ctx.pack, name)) {
      if (ctx.mod.conversations.some(c => c.key === name) || ctx.mod.items.some(i => i.key === name)) ctx.err(`“${name}” is one of your mod’s own scenes. Give it a rule of its own instead of a gate.`);
      else ctx.err(`“${name}” isn’t a scene of ${ctx.storyName}. Pick another.`);
    }
    ruleCheck(it, ctx);
    if (name && twin(ctx.mod, it, x => String(x.scene ?? '').trim())) ctx.warn(`Another gate of your mod also gates “${name}”. Both rules must hold; one gate with both rules reads more clearly.`);
  },
  compile(it, ctx) {
    const name = String(it.scene ?? '').trim(), rule = String(it.rule ?? '').trim();
    const s = gameScene(ctx.ix, ctx.pack, name);
    if (s && rule) ctx.add(s.file, { NameInDatabase: name, $patch: true, $andRule: { [SCENE_RULE]: rule } });
  },
};

export const instgate: ContentType = {
  id: 'instgate', label: 'game instruction gate', plural: 'Game instruction gates', icon: '⊝', formNo: '9H', formName: 'Standing restriction',
  help: 'A game instruction gate holds back changes the game makes by itself: the rows of one of its conditional instructions (the ones that publish a report on a set turn, give the King a trait, and the like) run only while a rule of yours holds as well. Their own rules stay. Pick the instruction, then which of its rows: all of them, or the ones whose changes mention a name, such as the report they publish.',
  title: { label: 'Name, for you', hint: 'Only shown in this editor.', placeholder: 'e.g. No occupation reports in the war', fresh: 'New game instruction gate' },
  keyWord: 'Gate',
  parts: [
    { title: 'The instruction', fields: [
      { key: 'instruction', kind: 'pick', source: instructions, label: 'Game instruction', hint: 'One of the story’s conditional instructions: changes the game makes when their rules hold.', placeholder: 'Pick an instruction, e.g. Narrative Support Zille Part1' },
      { key: 'mentions', kind: 'text', code: true, label: 'Only the rows that mention', hint: 'Leave empty to gate every row. Otherwise only the rows whose changes contain this text, such as the report or value they set.', placeholder: 'e.g. Reports_Turn04_Zille_LargeGatheringBan' },
      { key: 'rows', kind: 'preview', label: 'Rows it gates', hint: 'The instruction’s rows as your copy of the game has them; the marked ones wait on your rule.', empty: 'Pick an instruction. (Its rows are listed once the game index is from runtime 0.1 with index format 8 or later: start the game once more.)',
        rows: (it, ix, mod) => { const g = gatedRows(ix, mod.pack, it); return g ? g.rows.map((r, k) => ({ text: `${r.c || 'always'}  →  ${r.i}`, on: g.on[k] })) : []; } },
      { key: 'rule', kind: 'rule', label: 'Only while', hint: 'Those rows run only while this rule holds, besides their own rules.', empty: 'Pick a rule' },
    ] },
  ],
  defaults: () => ({ instruction: '', mentions: '', rule: '' }),
  summary: (it, ix, mod) => {
    if (!it.instruction) return 'a game instruction, not picked yet';
    const g = gatedRows(ix, mod.pack, it);
    const n = g ? g.on.filter(Boolean).length : 0;
    return `${g ? `${n} of ${g.rows.length} rows` : String(it.mentions ?? '').trim() ? 'some rows' : 'every row'} of ${readable(it.instruction)} only while a rule holds`;
  },
  check(it, ctx) {
    const name = String(it.instruction ?? '').trim(), m = String(it.mentions ?? '').trim();
    if (!name) ctx.err('Pick the game instruction it gates.');
    else if (!ofStory(ctx.ix, 'ConditionalInstructionData', ctx.pack).some(e => e.name === name)) {
      if (ctx.mod.items.some(i => i.key === name)) ctx.err(`“${name}” is one of your mod’s own instructions. Give it a rule of its own instead of a gate.`);
      else ctx.err(`“${name}” isn’t a conditional instruction of ${ctx.storyName}. Pick another.`);
    } else {
      const g = gatedRows(ctx.ix, ctx.pack, it);
      if (!g) ctx.warn('The game index is older than format 8, so the editor can’t check which rows this takes. Start the game once more and pick its files again under Set up, step 3.');
      else if (!g.rows.length) ctx.err(`“${name}” has no rows to gate.`);
      else if (m && !g.on.some(Boolean)) ctx.err(`No row of “${name}” mentions “${m}”, so the gate would take nothing. Check the spelling (it is case-sensitive).`);
    }
    ruleCheck(it, ctx);
    if (name && twin(ctx.mod, it, x => `${String(x.instruction ?? '').trim()}\0${String(x.mentions ?? '').trim()}`)) ctx.warn(`Another gate of your mod takes the same rows of “${name}”. Both rules must hold; one gate with both rules reads more clearly.`);
  },
  compile(it, ctx) {
    const name = String(it.instruction ?? '').trim(), m = String(it.mentions ?? '').trim(), rule = String(it.rule ?? '').trim();
    if (!name || !rule || !ofStory(ctx.ix, 'ConditionalInstructionData', ctx.pack).some(e => e.name === name)) return;
    ctx.add('ConditionalInstructionData', { NameInDatabase: name, $patch: true, $andRule: { [ROWS]: m ? { rule, where: { Instruction: m } } : rule } });
  },
};
