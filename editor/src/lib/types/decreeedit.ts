// A game decree edit: changes to one of the game's own decrees, with the parts of the decree form. Each changed
// field is a "$patch" with "$expect" (the fingerprint of the game's value when the edit was written), so a game update
// that changes the decree makes the runtime skip the change and say so. Additions need no fingerprint: more "when
// enacted" changes ("$appendText"), more reasons it can be blocked ("$append"), and councillors' reactions.
// Also: a rule that makes it available as well ("either": "(<game's rule>) || (<yours>)"), a paragraph added to its
// description ("$appendText"), "when enacted" changes that hold an "if" (a conditional instruction of the mod's own that
// the decree runs with EvaluateConditionalInstruction, as the game's own decrees do for theirs), and reactions in
// grades (several approvals, each with its rule, the first that holds wins: "+1 while energy is 7 or more, 0 …, −1 …").
// A new rule replaces the game's ("either" and "also" then apply to the new one); a changed block replaces the rule of
// one of the game's reasons it is blocked (picked by its rule): the decree's list of blocks is then written whole,
// from the game's as the dialogue index has it, with a fingerprint like any changed field.
import { changesHaveIf } from '../expr.ts';
import { fpText, fpValue } from '../fingerprint.ts';
import type { DxFile } from '../dialogue.ts';
import { decree, hiddenUntil, type Reaction } from './decree.ts';
import { DECREE_CATEGORIES, councillors, gameRecord, type ContentType, type Ctx, type Field, type Source } from './schema.ts';

const P = 'DecreeProperties';
const decreeField = (key: string) => decree.parts.flatMap(p => p.fields).find(f => f.key === key)!;
const nameOf = (ref: string) => ref.slice(ref.indexOf('/') + 1);
/** The key under which item.expects keeps the fingerprint of a councillor reaction record's conditions. */
export const approvalKey = (name: string) => `DecreeApprovalData/${name}#DecreeApprovalProperties.DecreeApprovalConditions`;

/** The fingerprints a decree edit notes when the decree is picked: every field, and each reaction record's rules. */
export function decreeExpects(dx: DxFile | null, ref: string): Record<string, string> {
  const rec = gameRecord(dx, ref);
  if (!rec) return {};
  const out: Record<string, string> = Object.fromEntries(Object.entries(rec.fields).map(([k, v]) => [k, fpValue(v)]));
  for (const a of (rec.fields[`${P}.DecreeApprovals`] as string[] | undefined) ?? []) {
    const ap = gameRecord(dx, `DecreeApprovalData/${a}`);
    if (ap) out[approvalKey(a)] = fpValue(ap.fields['DecreeApprovalProperties.DecreeApprovalConditions']);
  }
  return out;
}

/** The game's reaction records of a decree, by councillor; `shared` when other decrees use the same record. */
export function gameReactions(dx: DxFile | null, ref: string) {
  const rec = gameRecord(dx, ref);
  const list = (rec?.fields[`${P}.DecreeApprovals`] as string[] | undefined) ?? [];
  const users = new Map<string, number>();
  for (const e of dx?.entities ?? []) if (e.file === 'DecreeData') for (const a of (e.fields[`${P}.DecreeApprovals`] as string[] | undefined) ?? []) users.set(a, (users.get(a) ?? 0) + 1);
  return list.map(name => {
    const ap = gameRecord(dx, `DecreeApprovalData/${name}`);
    return { name, councillor: (ap?.fields['DecreeApprovalProperties.DecreeApprovalCharacter'] as string) ?? '', conditions: ap?.fields['DecreeApprovalProperties.DecreeApprovalConditions'] as any[] | undefined, shared: (users.get(name) ?? 0) > 1 };
  });
}

export interface Graded { councillor: string; rows: { approval: number; rule: string }[] }
export interface ChangedBlock { from: string; rule: string }
export const newGraded = (): Graded => ({ councillor: '', rows: [{ approval: 1, rule: '' }, { approval: -1, rule: '' }] });
const councillorList: Source = (ix, mod) => councillors(ix, mod.pack).map(c => ({ value: c.name, label: c.character, detail: c.name }));

const keep = (label: string, hint: string, key: string, kind: 'text' | 'longtext', rows?: number): Field =>
  kind === 'longtext' ? { key, kind, rows: rows ?? 3, label, hint, placeholder: 'Empty: keep the game’s' } : { key, kind, label, hint, placeholder: 'Empty: keep the game’s' };

export const decreeedit: ContentType = {
  id: 'decreeedit', label: 'game decree edit', plural: 'Game decree edits', icon: '§̶', formNo: '5R', formName: 'Amendment to a decree',
  help: 'Change one of the game’s own decrees: its name, text, cost, category, when it can be enacted, what enacting it does, and how the councillors react. Leave a field empty to keep the game’s. Your mod holds only your changes; if a game update changes what you changed, the game skips that change and says so.',
  title: { label: 'Name of this change', hint: 'For you and the load report only.', placeholder: 'e.g. The oilfield costs more', fresh: 'Changes to a game decree' },
  keyWord: 'DecreeEdit',
  parts: [
    { title: 'The decree', fields: [
      { key: 'decree', kind: 'gamepick', files: ['DecreeData'], label: 'Decree of the game', hint: 'Search by name.', placeholder: 'Pick a decree' },
      { key: 'original', kind: 'original', path: () => [`${P}.Title`, `${P}.Description`, `${P}.CostText`, `${P}.IsEnabled`, `${P}.OnDecreeEnact`].join('|'), label: 'As the game has it', hint: 'From your game. It is not copied into your mod.' },
    ] },
    { title: 'New wording', fields: [
      keep('Name', 'Shown on the decree card.', 'newTitle', 'text'),
      keep('Description', 'What the decree does, as the card tells it.', 'newDescription', 'longtext', 4),
      { key: 'appendDescription', kind: 'longtext', rows: 3, label: 'Add a paragraph to the description', hint: 'Added after the game’s description (or your new one), as a paragraph of its own.', placeholder: 'Empty: nothing added' },
      keep('Cost, as shown', 'Only shown on the card, one cost per line.', 'newCost', 'longtext', 3),
      { key: 'category', kind: 'select', options: [['', 'Keep the game’s'], ...DECREE_CATEGORIES], label: 'Category', hint: 'The tab of the decree panel it is listed under.' },
    ] },
    { title: 'When it can be enacted', fields: [
      { key: 'newRule', kind: 'rule', label: 'Available if, instead of the game’s rule', hint: 'Replaces the game’s own rule. The two rules below apply to this one.', empty: 'Keep the game’s rule' },
      { key: 'orIf', kind: 'rule', label: 'Also available if', hint: 'Listed while the game’s own rule holds or this one does. (A decree the game lists always stays listed.)', empty: 'No other rule' },
      { key: 'alsoIf', kind: 'rule', label: 'Also only available if', hint: 'Added to the game’s own rule: listed only while both hold.', empty: 'No extra rule' },
      { key: 'fromTurn', kind: 'number', blank: true, min: 1, label: 'Hidden until turn', hint: 'Empty: keep the game’s.', placeholder: 'Keep' },
      { key: 'fromStep', kind: 'number', blank: true, min: 1, label: 'Hidden until step', hint: 'Of that turn.', placeholder: 'Any', show: it => it.fromTurn != null },
      { ...decreeField('blocked'), label: 'Also blocked if', addLabel: '+ Add a reason it can be blocked' } as Field,
      { key: 'changedBlocks', kind: 'list', label: 'Change a reason it is blocked', hint: 'One of the game’s reasons, picked by its rule, with a new rule. The message stays.', addLabel: '+ Change a reason', itemLabel: 'Reason', make: () => ({ from: '', rule: '' }),
        fields: [
          { key: 'from', kind: 'text', code: true, label: 'The game’s rule', hint: 'As the game has it (see “As the game has it” above), e.g. RiziaDLC.Resources_Budget <= 3.', placeholder: 'e.g. RiziaDLC.Resources_Budget <= 3' },
          { key: 'rule', kind: 'rule', label: 'Blocked if, instead', hint: 'The new rule of this reason.', empty: 'Pick a rule' },
        ] },
    ] },
    { title: 'When enacted', fields: [
      { key: 'onEnact', kind: 'changes', label: 'Also when enacted', hint: 'Runs after the game’s own changes when the player enacts it. It may hold an “if”.', empty: 'Nothing more' },
    ] },
    { title: 'Councillors’ reactions', fields: [
      { key: 'reactions', kind: 'reactions', label: 'Change how a councillor reacts', hint: 'Only the councillors you change here; the others keep the game’s reaction.' },
      { key: 'graded', kind: 'list', label: 'Reactions in grades', hint: 'A councillor whose reaction depends on the story in more than two ways: the first grade whose rule holds is shown.', addLabel: '+ Add a councillor’s grades', itemLabel: 'Councillor', make: newGraded,
        fields: [
          { key: 'councillor', kind: 'pick', source: councillorList, label: 'Councillor', hint: 'Who reacts.', placeholder: 'Pick a councillor' },
          { key: 'rows', kind: 'list', label: 'Grades', hint: 'In order; the first whose rule holds.', addLabel: '+ Add a grade', itemLabel: 'Grade', make: () => ({ approval: 0, rule: '' }),
            fields: [
              { key: 'approval', kind: 'number', min: -2, max: 2, label: 'Reaction', hint: 'From −2 (strongly against) to +2 (strongly for).' },
              { key: 'rule', kind: 'rule', label: 'While', hint: 'The rule of this grade.', empty: 'Always' },
            ] },
        ] },
    ] },
  ],
  defaults: () => ({ decree: '', expects: {} as Record<string, string>, newTitle: '', newDescription: '', appendDescription: '', newCost: '', category: '', newRule: '', orIf: '', alsoIf: '', fromTurn: null, fromStep: null, blocked: [], changedBlocks: [] as ChangedBlock[], onEnact: '', reactions: [] as Reaction[], graded: [] as Graded[] }),
  migrate: it => {
    if (!it.expects || typeof it.expects !== 'object' || Array.isArray(it.expects)) it.expects = {};
    for (const k of ['appendDescription', 'orIf', 'newRule']) if (typeof it[k] !== 'string') it[k] = '';
    if (!Array.isArray(it.graded)) it.graded = [];
    if (!Array.isArray(it.changedBlocks)) it.changedBlocks = [];
  },
  summary: it => it.decree ? nameOf(it.decree) : 'no decree picked',
  // Wording with versions: a name, description or cost whose own text is left empty shows the game's while no version
  // holds ("the war's cost line, else the game's"); an added paragraph with versions is added only while one holds.
  gameText: (it, key) => {
    const field = ({ newTitle: 'Title', newDescription: 'Description', newCost: 'CostText' } as Record<string, string>)[key];
    if (!field || !it.decree) return null;
    const path = `${P}.${field}`;
    return { file: 'DecreeData', name: nameOf(it.decree), field: path, ...(it.expects?.[path] ? { expect: it.expects[path] as string } : {}) };
  },
  textLead: (_it, key) => key === 'appendDescription' ? '\n\n' : '',

  check(it, ctx) {
    if (!it.decree) { ctx.err('Pick the decree of the game to change.'); return; }
    if (it.category && !DECREE_CATEGORIES.some(([v]) => v === it.category)) ctx.err(`“${it.category}” isn’t a decree category the game knows.`);
    ctx.checkExpr('The “also only available if” rule', it.alsoIf, 'condition');
    ctx.checkExpr('The “also available if” rule', it.orIf ?? '', 'condition');
    ctx.checkExpr('The rule that replaces the game’s', it.newRule ?? '', 'condition');
    ((it.changedBlocks ?? []) as ChangedBlock[]).forEach((b, i) => {
      if (!String(b.from ?? '').trim()) ctx.err(`Changed reason ${i + 1} doesn’t say which of the game’s reasons it changes. Copy its rule from the game’s decree.`);
      if (!String(b.rule ?? '').trim()) ctx.err(`Changed reason ${i + 1} has no new rule.`);
      ctx.checkExpr(`The new rule of changed reason ${i + 1}`, b.rule, 'condition');
    });
    ctx.checkExpr('The “also when enacted” change', it.onEnact, 'instruction');
    it.blocked.forEach((b: any, i: number) => {
      if (!b.rule.trim()) ctx.err(`Block ${i + 1} has no rule. Remove it, or say when the decree is blocked.`);
      ctx.checkExpr(`The rule of block ${i + 1}`, b.rule, 'condition');
    });
    const known = councillors(ctx.ix, ctx.pack);
    for (const r of it.reactions as Reaction[]) {
      const who = known.find(c => c.name === r.councillor);
      if (!who) ctx.warn(`A reaction is for “${r.councillor}”, who isn’t a councillor in ${ctx.storyName}. It is left out.`);
      else ctx.checkExpr(`The rule on ${who.character}’s reaction`, r.rule, 'condition');
    }
    for (const [i, g] of ((it.graded ?? []) as Graded[]).entries()) {
      const who = known.find(c => c.name === g.councillor);
      if (!who) { ctx.err(`Graded reaction ${i + 1} is for “${g.councillor || 'nobody'}”, who isn’t a councillor in ${ctx.storyName}. Pick one.`); continue; }
      if ((it.reactions as Reaction[]).some(r => r.councillor === g.councillor)) ctx.err(`${who.character} has a reaction and grades; keep one of them.`);
      if (!g.rows?.length) ctx.err(`${who.character}’s grades are empty. Add a grade.`);
      g.rows?.forEach((r, j) => {
        if (!Number.isInteger(Number(r.approval)) || Math.abs(Number(r.approval)) > 2) ctx.err(`Grade ${j + 1} of ${who.character} must be a reaction from −2 to +2.`);
        ctx.checkExpr(`The rule of grade ${j + 1} of ${who.character}`, r.rule, 'condition');
      });
    }
    if (!ctx.dx) { ctx.warn(`Connect the dialogue index of ${ctx.storyName} (Set up, step 3) to check this change against your game.`); return; }
    const rec = gameRecord(ctx.dx, it.decree);
    if (!rec) { ctx.err(`Your game has no decree “${nameOf(it.decree)}” in ${ctx.storyName}.`); return; }
    const gameBlocks = (rec.fields[`${P}.ErrorValidationDatas`] as { ErrorCondition: string }[] | undefined) ?? [];
    ((it.changedBlocks ?? []) as ChangedBlock[]).forEach((b, i) => {
      if (String(b.from ?? '').trim() && !gameBlocks.some(g => String(g.ErrorCondition ?? '').trim() === String(b.from).trim()))
        ctx.err(`Changed reason ${i + 1}: the game’s decree has no reason it is blocked with the rule “${String(b.from).trim()}”. Copy the rule as the game has it.`);
    });
    for (const [k, field] of [['newTitle', 'Title'], ['newDescription', 'Description'], ['newCost', 'CostText']] as const) {
      const versions = (it.variants?.[k] ?? []).length > 0 || (it.assembly?.[k]?.parts ?? []).length > 0;
      const game = rec.fields[`${P}.${field}`];
      if (versions && !String(it[k] ?? '').trim() && typeof game === 'string' && /\{[^{}]*\}/.test(game))
        ctx.warn(`The game’s ${plain(`${P}.${field}`)} has a placeholder in braces; while none of your versions holds, the game shows it as it is, braces and all.`);
    }
    const now = decreeExpects(ctx.dx, it.decree);
    const changed = usedPaths(it).filter(p => it.expects[p] && now[p] !== it.expects[p]);
    if (changed.length) ctx.err(`The game changed this decree since you wrote your change (${changed.map(plain).join(', ')}), so the game will skip that part. Read it again; if your change still fits, click “It still fits”.`);
  },

  compile(it, ctx) {
    if (!it.decree) return;
    const name = nameOf(it.decree);
    const exp = (path: string) => it.expects?.[path] || (ctx.dx ? decreeExpects(ctx.dx, it.decree)[path] : '');
    const props: any = {}, expect: Record<string, string> = {};
    const set = (field: string, v: any) => {
      const path = `${P}.${field}`, f = exp(path);
      if (!f) ctx.err(`The editor can’t tell which version of the decree’s ${plain(path)} you changed. Connect the dialogue index and pick the decree again.`);
      props[field] = v; expect[path] = f;
    };
    if (it.newTitle.trim()) set('Title', it.newTitle.trim());
    const para = String(it.appendDescription ?? '').trim();
    // A paragraph with versions reaches this as one placeholder whose text brings its own separator (textLead).
    const sep = isSlot(para) ? '' : '\n\n';
    if (it.newDescription.trim()) set('Description', para ? `${it.newDescription.trimEnd()}${sep}${para}` : it.newDescription);
    if (it.newCost.trim()) set('CostText', it.newCost);
    if (it.category) set('DecreeCategoryString', it.category);
    if (it.fromTurn != null) { const h = hiddenUntil(it.fromTurn, it.fromStep); set('HiddenUntilTurnNo', h.HiddenUntilTurnNo); set('HiddenUntilStepNo', h.HiddenUntilStepNo); }
    const patch: any = { NameInDatabase: name, $patch: true };
    const rule = it.alsoIf.trim(), either = String(it.orIf ?? '').trim(), instead = String(it.newRule ?? '').trim();
    let ruleChanged = false;
    if (instead) {
      // the game's rule replaced: written whole, with "either" and "also" applied to the new one
      set('IsEnabled', `${rule ? '(' : ''}${either ? `(${instead}) || (${either})` : instead}${rule ? `) && (${rule})` : ''}`);
    } else if (rule || either) {
      const path = `${P}.IsEnabled`, f = exp(path);
      if (!f) ctx.err('The editor can’t tell the decree’s own rule. Connect the dialogue index and pick the decree again.');
      // The game's rule is kept: "(<game's rule>) || (<either>)" lists it while either holds, "… && (<also>)" only while
      // both do. A decree with no rule of its own is always listed: "either" changes nothing there, "also" is the rule.
      if (f === fpText('')) { if (rule) { props.IsEnabled = rule; ruleChanged = true; } }
      else {
        const pre = either && rule ? '((' : '(';
        const post = `${either ? `) || (${either})` : ''}${either && rule ? ')' : ''}${rule ? `${either ? '' : ')'} && (${rule})` : ''}`;
        patch.$prependText = { [path]: pre }; patch.$appendText = { [path]: post };
        ruleChanged = true;
      }
      if (ruleChanged) expect[path] = f;
    }
    const changedBlocks = ((it.changedBlocks ?? []) as ChangedBlock[]).filter(b => String(b.from ?? '').trim() && String(b.rule ?? '').trim());
    if (changedBlocks.length) {
      const game = (gameRecord(ctx.dx, it.decree)?.fields[`${P}.ErrorValidationDatas`] as { ErrorMessage: string; ErrorCondition: string }[] | undefined);
      if (!game) ctx.err('Connect the dialogue index (Set up, step 3) so the editor knows the reasons the decree is blocked.');
      else set('ErrorValidationDatas', game.map(g => {
        const b = changedBlocks.find(x => String(x.from).trim() === String(g.ErrorCondition ?? '').trim());
        return b ? { ...g, ErrorCondition: String(b.rule).trim() } : g;
      }));
    }
    if (Object.keys(props).length || ruleChanged) ctx.add('DecreeData', { ...patch, $expect: expect, ...(Object.keys(props).length ? { [P]: props } : {}) });
    if (para && !it.newDescription.trim()) ctx.add('DecreeData', { NameInDatabase: name, $patch: true, $appendText: { [`${P}.Description`]: sep + para } });
    const enact = it.onEnact.trim();
    if (enact && changesHaveIf(enact)) {
      // Changes with an "if" can't be added to the game's own text (which is not Lua): they go in a conditional
      // instruction of the mod's own, checked only when the decree runs it.
      const ci = `${it.key}_Enact`;
      ctx.add('ConditionalInstructionData', ctx.entity(ci, {
        ConditionalInstructionProperties: {
          IsDone: false, Priority: 0, IsOneTime: false, CheckPerStep: false, CheckPerTurn: false, CheckOnStepNo: -1, CheckOnTurnNo: -1,
          CheckPerStoryFragment: false, ConditionalInstructions: [{ Condition: 'true', Instruction: enact }],
        },
      }, `${ctx.prefix}/Conditional Instructions/${ctx.mod.name}`));
      ctx.add('DecreeData', { NameInDatabase: name, $patch: true, $appendText: { [`${P}.OnDecreeEnact`]: `\nEvaluateConditionalInstruction("${ci}");` } });
    } else if (enact) ctx.add('DecreeData', { NameInDatabase: name, $patch: true, $appendText: { [`${P}.OnDecreeEnact`]: '\n' + enact } });
    const rows = it.blocked.filter((b: any) => b.rule.trim()).map((b: any) => ({ ErrorMessage: b.message, ErrorCondition: b.rule.trim() }));
    if (rows.length) ctx.append('DecreeData', name, P, 'ErrorValidationDatas', rows);

    // Reactions: the game's record of that councillor is changed in place, unless other decrees share it; then (and
    // for a councillor the decree has no record for) a record of the mod's own is added to the decree's list.
    const known = councillors(ctx.ix, ctx.pack);
    const graded = ((it.graded ?? []) as Graded[]).filter(g => known.some(c => c.name === g.councillor) && g.rows?.length);
    const reactions = [
      ...(it.reactions as Reaction[]).filter(r => known.some(c => c.name === r.councillor)).map(r => ({ councillor: r.councillor, conds: r.rule.trim()
        ? [{ Approval: Number(r.approval) || 0, Condition: r.rule.trim() }, { Approval: Number(r.otherwise) || 0, Condition: `!(${r.rule.trim()})` }]
        : [{ Approval: Number(r.approval) || 0, Condition: '' }] })),
      ...graded.map(g => ({ councillor: g.councillor, conds: g.rows.map(r => ({ Approval: Number(r.approval) || 0, Condition: String(r.rule ?? '').trim() })) })),
    ];
    if (!reactions.length) return;
    if (!ctx.dx) { ctx.err('Connect the dialogue index (Set up, step 3) so the editor knows the decree’s reactions.'); return; }
    const game = gameReactions(ctx.dx, it.decree);
    let list = game.map(g => g.name), listChanged = false;
    for (const { councillor, conds } of reactions) {
      const r = { councillor };
      const g = game.find(x => x.councillor === r.councillor);
      if (g && !g.shared) {
        const k = approvalKey(g.name);
        ctx.add('DecreeApprovalData', { NameInDatabase: g.name, $patch: true, $expect: { 'DecreeApprovalProperties.DecreeApprovalConditions': it.expects?.[k] || fpValue(g.conditions) }, DecreeApprovalProperties: { DecreeApprovalConditions: conds } });
        continue;
      }
      const c = councillors(ctx.ix, ctx.pack).find(x => x.name === r.councillor)!;
      const own = `${r.councillor}_${it.key}`;
      ctx.add('DecreeApprovalData', ctx.entity(own, { DecreeApprovalProperties: { DecreeApprovalCharacter: r.councillor, DecreeApprovalConditions: conds } }, `${c.path || `${ctx.prefix}/Decree Approvals`}/${ctx.mod.name}`));
      if (g) { list = list.map(x => x === g.name ? own : x); listChanged = true; }
      else ctx.append('DecreeData', name, P, 'DecreeApprovals', [own]);
    }
    if (listChanged) {
      const path = `${P}.DecreeApprovals`;
      ctx.add('DecreeData', { NameInDatabase: name, $patch: true, $expect: { [path]: exp(path) }, [P]: { DecreeApprovals: list } });
    }
  },
};

/** A field the versions compiler made one placeholder ("{Set.Text_…}"). */
const isSlot = (s: string) => /^\{[A-Za-z_]\w*\.\w+\}$/.test(s);

/** The decree fields an edit replaces (whose fingerprints matter). */
function usedPaths(it: any): string[] {
  const out: string[] = [];
  const has = (k: string) => !!String(it[k] ?? '').trim() || (it.variants?.[k] ?? []).length > 0 || (it.assembly?.[k]?.parts ?? []).length > 0;
  if (has('newTitle')) out.push(`${P}.Title`);
  if (has('newDescription')) out.push(`${P}.Description`);
  if (String(it.orIf ?? '').trim() || String(it.newRule ?? '').trim()) out.push(`${P}.IsEnabled`);
  if ((it.changedBlocks ?? []).length) out.push(`${P}.ErrorValidationDatas`);
  if (has('newCost')) out.push(`${P}.CostText`);
  if (it.category) out.push(`${P}.DecreeCategoryString`);
  if (it.alsoIf.trim()) out.push(`${P}.IsEnabled`);
  if (it.fromTurn != null) out.push(`${P}.HiddenUntilTurnNo`);
  for (const r of [...(it.reactions ?? []), ...(it.graded ?? [])]) for (const [k] of Object.entries(it.expects ?? {})) if (k.startsWith(`DecreeApprovalData/${r.councillor}_`)) out.push(k);
  return out;
}
const plain = (path: string) => ({ Title: 'name', Description: 'description', CostText: 'cost', DecreeCategoryString: 'category', IsEnabled: 'rule', HiddenUntilTurnNo: 'turn', HiddenUntilStepNo: 'step', DecreeApprovals: 'councillors', ErrorValidationDatas: 'reasons it is blocked' } as Record<string, string>)[path.split('.').at(-1)!] ?? 'reactions';

export type { Ctx };
