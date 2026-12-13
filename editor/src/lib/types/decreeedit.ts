// A game decree edit: changes to one of the game's own decrees, with the parts of the decree form. Each changed
// field is a "$patch" with "$expect" (the fingerprint of the game's value when the edit was written), so a game update
// that changes the decree makes the runtime skip the change and say so. Additions need no fingerprint: more "when
// enacted" changes ("$appendText"), more reasons it can be blocked ("$append"), and councillors' reactions.
import { fpText, fpValue } from '../fingerprint.ts';
import type { DxFile } from '../dialogue.ts';
import { decree, hiddenUntil, type Reaction } from './decree.ts';
import { DECREE_CATEGORIES, councillors, gameRecord, type ContentType, type Ctx, type Field } from './schema.ts';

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
      keep('Cost, as shown', 'Only shown on the card, one cost per line.', 'newCost', 'longtext', 3),
      { key: 'category', kind: 'select', options: [['', 'Keep the game’s'], ...DECREE_CATEGORIES], label: 'Category', hint: 'The tab of the decree panel it is listed under.' },
    ] },
    { title: 'When it can be enacted', fields: [
      { key: 'alsoIf', kind: 'rule', label: 'Also only available if', hint: 'Added to the game’s own rule: listed only while both hold.', empty: 'No extra rule' },
      { key: 'fromTurn', kind: 'number', blank: true, min: 1, label: 'Hidden until turn', hint: 'Empty: keep the game’s.', placeholder: 'Keep' },
      { key: 'fromStep', kind: 'number', blank: true, min: 1, label: 'Hidden until step', hint: 'Of that turn.', placeholder: 'Any', show: it => it.fromTurn != null },
      { ...decreeField('blocked'), label: 'Also blocked if', addLabel: '+ Add a reason it can be blocked' } as Field,
    ] },
    { title: 'When enacted', fields: [
      { key: 'onEnact', kind: 'changes', label: 'Also when enacted', hint: 'Runs after the game’s own changes when the player enacts it.', empty: 'Nothing more' },
    ] },
    { title: 'Councillors’ reactions', fields: [
      { key: 'reactions', kind: 'reactions', label: 'Change how a councillor reacts', hint: 'Only the councillors you change here; the others keep the game’s reaction.' },
    ] },
  ],
  defaults: () => ({ decree: '', expects: {} as Record<string, string>, newTitle: '', newDescription: '', newCost: '', category: '', alsoIf: '', fromTurn: null, fromStep: null, blocked: [], onEnact: '', reactions: [] as Reaction[] }),
  migrate: it => { if (!it.expects || typeof it.expects !== 'object' || Array.isArray(it.expects)) it.expects = {}; },
  summary: it => it.decree ? nameOf(it.decree) : 'no decree picked',

  check(it, ctx) {
    if (!it.decree) { ctx.err('Pick the decree of the game to change.'); return; }
    if (it.category && !DECREE_CATEGORIES.some(([v]) => v === it.category)) ctx.err(`“${it.category}” isn’t a decree category the game knows.`);
    ctx.checkExpr('The “also only available if” rule', it.alsoIf, 'condition');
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
    if (!ctx.dx) { ctx.warn(`Connect the dialogue index of ${ctx.storyName} (Set up, step 4) to check this change against your game.`); return; }
    const rec = gameRecord(ctx.dx, it.decree);
    if (!rec) { ctx.err(`Your game has no decree “${nameOf(it.decree)}” in ${ctx.storyName}.`); return; }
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
    if (it.newDescription.trim()) set('Description', it.newDescription);
    if (it.newCost.trim()) set('CostText', it.newCost);
    if (it.category) set('DecreeCategoryString', it.category);
    if (it.fromTurn != null) { const h = hiddenUntil(it.fromTurn, it.fromStep); set('HiddenUntilTurnNo', h.HiddenUntilTurnNo); set('HiddenUntilStepNo', h.HiddenUntilStepNo); }
    const patch: any = { NameInDatabase: name, $patch: true };
    const rule = it.alsoIf.trim();
    if (rule) {
      const path = `${P}.IsEnabled`, f = exp(path);
      if (!f) ctx.err('The editor can’t tell the decree’s own rule. Connect the dialogue index and pick the decree again.');
      // The game's rule is kept, and must hold too: "(<game's rule>) && (<yours>)", or yours alone where it has none.
      if (f === fpText('')) props.IsEnabled = rule;
      else { patch.$prependText = { [path]: '(' }; patch.$appendText = { [path]: `) && (${rule})` }; }
      expect[path] = f;
    }
    if (Object.keys(props).length || rule) ctx.add('DecreeData', { ...patch, $expect: expect, ...(Object.keys(props).length ? { [P]: props } : {}) });
    if (it.onEnact.trim()) ctx.add('DecreeData', { NameInDatabase: name, $patch: true, $appendText: { [`${P}.OnDecreeEnact`]: '\n' + it.onEnact.trim() } });
    const rows = it.blocked.filter((b: any) => b.rule.trim()).map((b: any) => ({ ErrorMessage: b.message, ErrorCondition: b.rule.trim() }));
    if (rows.length) ctx.append('DecreeData', name, P, 'ErrorValidationDatas', rows);

    // Reactions: the game's record of that councillor is changed in place, unless other decrees share it; then (and
    // for a councillor the decree has no record for) a record of the mod's own is added to the decree's list.
    const reactions = (it.reactions as Reaction[]).filter(r => councillors(ctx.ix, ctx.pack).some(c => c.name === r.councillor));
    if (!reactions.length) return;
    if (!ctx.dx) { ctx.err('Connect the dialogue index (Set up, step 4) so the editor knows the decree’s reactions.'); return; }
    const game = gameReactions(ctx.dx, it.decree);
    let list = game.map(g => g.name), listChanged = false;
    for (const r of reactions) {
      const conds = r.rule.trim()
        ? [{ Approval: Number(r.approval) || 0, Condition: r.rule.trim() }, { Approval: Number(r.otherwise) || 0, Condition: `!(${r.rule.trim()})` }]
        : [{ Approval: Number(r.approval) || 0, Condition: '' }];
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

/** The decree fields an edit replaces (whose fingerprints matter). */
function usedPaths(it: any): string[] {
  const out: string[] = [];
  if (it.newTitle.trim()) out.push(`${P}.Title`);
  if (it.newDescription.trim()) out.push(`${P}.Description`);
  if (it.newCost.trim()) out.push(`${P}.CostText`);
  if (it.category) out.push(`${P}.DecreeCategoryString`);
  if (it.alsoIf.trim()) out.push(`${P}.IsEnabled`);
  if (it.fromTurn != null) out.push(`${P}.HiddenUntilTurnNo`);
  for (const r of it.reactions ?? []) for (const [k] of Object.entries(it.expects ?? {})) if (k.startsWith(`DecreeApprovalData/${r.councillor}_`)) out.push(k);
  return out;
}
const plain = (path: string) => ({ Title: 'name', Description: 'description', CostText: 'cost', DecreeCategoryString: 'category', IsEnabled: 'rule', HiddenUntilTurnNo: 'turn', HiddenUntilStepNo: 'step', DecreeApprovals: 'councillors' } as Record<string, string>)[path.split('.').at(-1)!] ?? 'reactions';

export type { Ctx };
