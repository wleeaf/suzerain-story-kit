// A Rizia mod that edits the game's own content with every kind of edit: a game conversation (each edit op), game
// texts (replace and append, always and while a rule holds) and a game decree. Its anchors are picked from the
// dialogue index given, by structure, so no game text is written here. Used by core.test.ts and export-sample.ts.
import type { Mod } from '../src/lib/model.ts';
import type { DxFile, DxNode } from '../src/lib/dialogue.ts';
import { fpValue } from '../src/lib/fingerprint.ts';
import { newEdit, type ConvEdit } from '../src/lib/types/convedit.ts';
import { decreeExpects, gameReactions } from '../src/lib/types/decreeedit.ts';

export const SAMPLE_CONVERSATION = 'Turn04_P_EstelaUpdate';

export function sampleEdits(dx: DxFile): Mod {
  const conv = dx.conversations.find(c => c.name === SAMPLE_CONVERSATION)!;
  const nodes = new Map(dx.dialogues.find(d => d.root === conv.root)!.nodes.map(n => [n.id, n]));
  const byId = [...nodes.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  const next = (n: DxNode) => nodes.get(n.o[0]?.[0] ?? '');
  // Lines of the conversation itself (not in a sub-part), by others than the player, followed by one other line.
  const lines = byId.filter(n => n.k === 'line' && !n.p && !n.r && !n.ex && n.o.length === 1 && n.o[0].length === 1 && next(n)?.k === 'line' && !next(n)!.r);
  // Options whose menu is a line: each picked from a different menu.
  const holders = new Map<string, string>();
  for (const n of byId) if (n.k === 'line' && !n.r) for (const id of n.o[0] ?? []) if (nodes.get(id)?.r) holders.set(id, n.id);
  const menus = new Set<string>(), options: DxNode[] = [];
  for (const n of byId) if (n.r && !n.p && holders.has(n.id) && !menus.has(holders.get(n.id)!)) { menus.add(holders.get(n.id)!); options.push(n); }
  const used = new Set<string>();
  const take = (list: DxNode[], from: number) => { const n = list.slice(from).find(x => !used.has(x.id) && !used.has(next(x)?.id ?? ''))!; used.add(n.id); return n; };

  const edit = (op: ConvEdit['op'], n: DxNode, more: Partial<ConvEdit> = {}): ConvEdit => ({ ...newEdit(op, n.id, n.f, n.r ? 'option' : 'line'), ...more });
  const la = take(lines, 0), ls = take(lines, 8), lg = take(lines, 16), lt = take(lines, 24), lr = take(lines, 32), lc = take(lines, 40), lgo = take(lines, 48);
  const target = next(next(lgo)!)!;
  const oa = options[0], oh = options[1];
  const edits: ConvEdit[] = [
    edit('after', la, { id: 'e-after', body: [
      { t: 'line', id: 'a1', speaker: 'Estela Toras', text: 'One more thing, before you go.' },
      { t: 'set', id: 'a2', code: 'EditMod.Heard = true;' },
    ] }),
    edit('scene', ls, { id: 'e-scene', body: [
      { t: 'line', id: 's1', speaker: 'Narrator', text: 'A bell rang somewhere in the palace.' },
      { t: 'choice', id: 's2', options: [
        { id: 'so1', menu: 'Listen.', text: '', cond: '', effects: 'EditMod.Count += 1;', body: [{ t: 'line', id: 's3', speaker: 'Narrator', text: 'It rang twice.' }] },
        { id: 'so2', menu: 'Walk on.', text: '', cond: '', effects: '', body: [] },
      ] },
    ] }),
    edit('option', oa, { id: 'e-option', option: { id: 'op1', menu: 'Ask about the bridge.', text: 'What about the bridge?', cond: 'EditMod.Heard == true', effects: 'EditMod.Count += 1;', once: true,
      body: [{ t: 'line', id: 'o1', speaker: 'Estela Toras', text: 'Ask the engineers, not me.' }] } }),
    edit('only', lg, { id: 'e-only', rule: 'EditMod.Heard == false' }),
    edit('text', lt, { id: 'e-text', text: 'A line the mod rewrote.' }),
    edit('text', lr, { id: 'e-textif', text: 'A line the mod rewrote while a rule holds.', rule: 'EditMod.Count >= 1' }),
    edit('changes', lc, { id: 'e-changes', code: 'EditMod.Count += 2;' }),
    edit('hide', oh, { id: 'e-hide', rule: 'RiziaDLC.Resources_Budget >= 99' }),
    edit('goto', lgo, { id: 'e-goto', rule: 'EditMod.Count >= 3', target: target.id, targetExpect: target.f }),
  ];

  // Game texts: the first of each kind with a plain text (no placeholders).
  const plain = (file: string, field: string) => dx.entities.find(e => e.file === file && typeof e.fields[field] === 'string' && (e.fields[field] as string).trim() && !(e.fields[field] as string).includes('{'))!;
  const expects = (e: { fields: Record<string, unknown> }) => Object.fromEntries(Object.entries(e.fields).map(([k, v]) => [k, fpValue(v)]));
  const news = plain('NewsData', 'NewsProperties.Description'), report = plain('ReportData', 'ReportProperties.Description');
  const codex = plain('CodexEntryData', 'CodexEntryProperties.Description'), decision = plain('DecisionData', 'DecisionProperties.Title');
  const text = (id: string, key: string, e: typeof news, field: string, mode: string, when: string, t: string, rule = '') =>
    ({ id, type: 'textedit', key, autoKey: false, title: key, target: `${e.file}/${e.name}`, field, mode, when, rule, text: t, expects: expects(e) });

  const decree = dx.entities.find(e => e.file === 'DecreeData' && e.name === 'Economy_ConstructHavasConsumerIndustry') ?? dx.entities.find(e => e.file === 'DecreeData')!;
  const reactions = gameReactions(dx, `DecreeData/${decree.name}`);
  const unshared = reactions.find(r => !r.shared)!, shared = reactions.find(r => r.shared);

  return {
    format: 1, id: 'edit-mod', name: 'Edit Mod', version: '0.1.0', description: 'Edits the game’s own content.', pack: 'StoryPack_Rizia', idSeed: 'E417',
    variables: [
      { name: 'EditMod.Heard', type: 'Boolean', value: 'False', description: 'Heard the extra line.' },
      { name: 'EditMod.Count', type: 'Integer', value: '0', description: 'A counter.' },
    ],
    conversations: [],
    items: [
      { id: 'c1', type: 'convedit', key: 'EditMod_EstelaChanges', autoKey: false, title: 'Changes to Estela’s update', conversation: conv.name, edits },
      text('t1', 'EditMod_NewsAddition', news, 'NewsProperties.Description', 'append', 'rule', 'Late editions add that the crowd sang the old anthem as the soldiers passed. (The mod adds this paragraph while its rule holds.)', 'EditMod.Count >= 2'),
      text('t2', 'EditMod_ReportAddition', report, 'ReportProperties.Description', 'append', 'rule', 'The mod adds this while a rule holds.', 'EditMod.Heard == true'),
      text('t3', 'EditMod_CodexWhileRule', codex, 'CodexEntryProperties.Description', 'replace', 'rule', 'The codex says this while a rule holds.', 'EditMod.Count >= 2'),
      text('t4', 'EditMod_DecisionTitle', decision, 'DecisionProperties.Title', 'append', 'always', '(amended)'),
      {
        id: 'r1', type: 'decreeedit', key: 'EditMod_HavasIndustry', autoKey: false, title: 'Havas industry costs more', decree: `DecreeData/${decree.name}`,
        expects: decreeExpects(dx, `DecreeData/${decree.name}`),
        newTitle: 'Construct the Havas Works', newDescription: '', newCost: '-3 Authority\n-2 Budget', category: '', alsoIf: 'EditMod.Heard == true',
        fromTurn: null, fromStep: null, blocked: [{ rule: 'EditMod.Count >= 5', message: 'The engineers are busy' }],
        onEnact: 'EditMod.Count += 1;',
        reactions: [
          { councillor: unshared.councillor, approval: 1, rule: 'EditMod.Heard == true', otherwise: -1 },
          ...(shared ? [{ councillor: shared.councillor, approval: -1, rule: '', otherwise: 0 }] : []),
        ],
      },
    ],
  };
}
