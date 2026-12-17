// A game bill edit: changes to one of the game's own bills (BillData; Sordland and Rizia have them), with the parts of
// the bill form: its words, what signing and vetoing it do, when the veto is locked, and when it comes up. A thin face
// over the records block (types/recordedit.ts, through types/gamerec.ts): every replaced field is a "$patch" with
// "$expect" (the fingerprint of the game's value when the bill was picked); changes added after the game's own are
// "$appendText", rules added to the game's are "$andRule" or "(<game's>) || (<yours>)". A game update that changes what
// an edit changed makes the runtime skip that change and say so.
import { rxOf, valueAt } from '../records.ts';
import type { RecChange } from './recordedit.ts';
import { checkFragment, compileChanges, doChange, fragmentChanges, fragmentDefaults, fragmentGameText, fragmentPart, fragmentPaths, fragmentUsed, joinChanges, noteRecord, plainPath, recOf, ruleChange, setChange, stale, wordsDefaults, wordsPart } from './gamerec.ts';
import type { ContentType } from './schema.ts';

const FILE = 'BillData', P = 'BillProperties';

export const billedit: ContentType = {
  id: 'billedit', label: 'game bill edit', plural: 'Game bill edits', icon: 'Ƀ', formNo: '5L', formName: 'Amendment to a bill',
  help: 'Change one of the game’s own bills: its words, what signing it and vetoing it do, and when the veto is locked. Leave a field empty to keep the game’s. Your mod holds only your changes; if a game update changes what you changed, the game skips that change and the load report says so.',
  title: { label: 'Name of this change', hint: 'For you and the load report only.', placeholder: 'e.g. Signing the finance bill angers the unions', fresh: 'Changes to a game bill' },
  keyWord: 'BillEdit',
  parts: [
    { title: 'The bill', fields: [
      { key: 'record', kind: 'recpick', files: [FILE], label: 'Bill of the game', hint: 'Search by title or internal name.', placeholder: 'Pick a bill' },
      { key: 'original', kind: 'recshow', label: 'As the game has it', hint: 'From your game. It is not copied into your mod.',
        at: it => it.record ? { file: FILE, name: it.record, paths: [`${P}.Title`, `${P}.Description`, `${P}.HubTitle`, `${P}.HubDescription`, `${P}.SignVariables`, `${P}.VetoVariables`, `${P}.IsVetoDisabledCondition`, ...fragmentPaths] } : null },
    ] },
    wordsPart({ title: 'Shown at the top of the bill.', description: 'What the law says and who wants it.' }),
    { title: 'Sign or veto', fields: [
      { key: 'onSign', kind: 'changes', label: 'Also when signed', hint: 'Runs after the game’s own changes when the player signs it. It may hold an “if”.', empty: 'Nothing more' },
      { key: 'newOnSign', kind: 'changes', label: 'When signed, instead of the game’s', hint: 'Replaces what signing it does.', empty: 'Keep the game’s' },
      { key: 'onVeto', kind: 'changes', label: 'Also when vetoed', hint: 'Runs after the game’s own changes when the player vetoes it. It may hold an “if”.', empty: 'Nothing more' },
      { key: 'newOnVeto', kind: 'changes', label: 'When vetoed, instead of the game’s', hint: 'Replaces what vetoing it does.', empty: 'Keep the game’s' },
      { key: 'noVetoOr', kind: 'rule', label: 'Also no veto while', hint: 'The veto is locked while the game’s own rule holds or this one does.', empty: 'No other rule' },
      { key: 'noVetoAnd', kind: 'rule', label: 'Veto locked only while also', hint: 'Added to the game’s rule: the veto is locked only while both hold.', empty: 'No extra rule' },
      { key: 'newNoVeto', kind: 'rule', label: 'No veto while, instead of the game’s rule', hint: 'Replaces the game’s rule. Write “false” to always allow the veto.', empty: 'Keep the game’s rule' },
    ] },
    fragmentPart('bill', 'After signing or vetoing, also'),
  ],
  defaults: () => ({ record: '', expects: {} as Record<string, string>, ...wordsDefaults(), onSign: '', newOnSign: '', onVeto: '', newOnVeto: '', noVetoOr: '', noVetoAnd: '', newNoVeto: '', ...fragmentDefaults() }),
  migrate: it => { if (!it.expects || typeof it.expects !== 'object' || Array.isArray(it.expects)) it.expects = {}; },
  picked: (it, _key, pack) => { const e: Record<string, string> = {}; if (it.record) noteRecord(e, pack, FILE, it.record); it.expects = e; },
  summary: it => !it.record ? 'no bill picked' : [it.record,
    it.onSign.trim() || it.newOnSign.trim() ? 'signing changed' : '', it.onVeto.trim() || it.newOnVeto.trim() ? 'veto changed' : '',
    it.noVetoOr.trim() || it.noVetoAnd.trim() || it.newNoVeto.trim() ? 'veto lock changed' : ''].filter(Boolean).join(' · '),
  gameText: (it, key) => fragmentGameText(it, key, FILE, P),
  textLead: (_it, key) => key === 'appendDescription' ? '\n\n' : '',

  check(it, ctx) {
    if (!it.record) { ctx.err('Pick the bill of the game to change.'); return; }
    ctx.checkExpr('The “also when signed” changes', it.onSign, 'instruction');
    ctx.checkExpr('The “when signed, instead” changes', it.newOnSign, 'instruction');
    ctx.checkExpr('The “also when vetoed” changes', it.onVeto, 'instruction');
    ctx.checkExpr('The “when vetoed, instead” changes', it.newOnVeto, 'instruction');
    ctx.checkExpr('The “also no veto while” rule', it.noVetoOr, 'condition');
    ctx.checkExpr('The “veto locked only while also” rule', it.noVetoAnd, 'condition');
    ctx.checkExpr('The rule that replaces the game’s “no veto while”', it.newNoVeto, 'condition');
    checkFragment(it, ctx);
    if (!rxOf(ctx.pack)) { ctx.warn(`Connect the records index of ${ctx.storyName} (Set up, step 3) to check this change against your game.`); return; }
    const rec = recOf(ctx.pack, FILE, it.record);
    if (!rec) { ctx.err(`Your game has no bill “${it.record}” in ${ctx.storyName}.`); return; }
    const lock = String(valueAt(rec, `${P}.IsVetoDisabledCondition`) ?? '').trim();
    if (!it.newNoVeto.trim() && it.noVetoAnd.trim() && (!lock || lock === 'false'))
      ctx.warn('The game never locks this bill’s veto, so “veto locked only while also” changes nothing. Use “also no veto while”.');
    const moved = stale(it, ctx.pack, usedPaths(it));
    if (moved.length) ctx.err(`The game changed this bill since you wrote your change (${moved.map(p => plainPath(p)).join(', ')}), so the game will skip that part. Read it again; if your change still fits, click “It still fits”.`);
  },

  compile(it, ctx) {
    if (!it.record) return;
    const name = it.record as string;
    const ch: RecChange[] = [];
    fragmentChanges(ctx, it, FILE, P, ch);
    for (const [also, instead, field] of [['onSign', 'newOnSign', 'SignVariables'], ['onVeto', 'newOnVeto', 'VetoVariables']] as const) {
      const a = String(it[also] ?? '').trim(), n = String(it[instead] ?? '').trim();
      if (n) ch.push(setChange(ctx, it, FILE, name, `${P}.${field}`, a ? joinChanges(n, a) : n));
      else if (a) ch.push(doChange(ctx, it, FILE, name, `${P}.${field}`, a));
    }
    const lock = `${P}.IsVetoDisabledCondition`;
    const instead = it.newNoVeto.trim(), or = it.noVetoOr.trim(), and = it.noVetoAnd.trim();
    if (instead) ch.push(setChange(ctx, it, FILE, name, lock, `${and ? '(' : ''}${or ? `(${instead}) || (${or})` : instead}${and ? `) && (${and})` : ''}`));
    else {
      if (or) ch.push(ruleChange(ctx, it, FILE, name, lock, or, 'or'));
      if (and) ch.push(ruleChange(ctx, it, FILE, name, lock, and, 'and'));
    }
    compileChanges(ctx, it.key, FILE, name, ch);
  },
};

/** The bill's fields an edit replaces (whose fingerprints matter). */
function usedPaths(it: any): [string, string, string][] {
  const out = fragmentUsed(it, P);
  if (it.newOnSign?.trim()) out.push(`${P}.SignVariables`);
  if (it.newOnVeto?.trim()) out.push(`${P}.VetoVariables`);
  if (it.newNoVeto?.trim() || it.noVetoOr?.trim()) out.push(`${P}.IsVetoDisabledCondition`);
  return out.map(p => [FILE, it.record, p]);
}
