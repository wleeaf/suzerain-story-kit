// An ending: what the story's end looks like when a rule holds. Three parts, each optional:
//   - a last scene: one of the mod's conversations, placed in the story's last step with the ending's rule (compile.ts);
//   - epilogue lines and pictures: an edit of the story's epilogue conversation ("$epilogue:<pack>" in the dialogue
//     index and in data/_ConversationEdits.json), before the game's own epilogue or instead of it;
//   - summary lines: SummarySegmentData records added to the story's SummaryData, shown on the summary page.
import { applyEdits, type EditOp } from '../edits.ts';
import { dxConversation, dxGraph, dxNodes } from '../dialogue.ts';
import type { Block } from '../model.ts';
import { allOf, ofStory, type ContentType, type Ctx } from './schema.ts';

export const EPILOGUE_MODES: [string, string][] = [['before', 'Before the game’s own epilogue'], ['instead', 'Instead of the game’s own epilogue']];
export const newSlide = () => ({ picture: '', year: '', place: '', text: '', answer: '' });
/** The epilogue has no Continue button: a line with no answer to click flashes past at once. */
export const DEFAULT_ANSWER = 'Continue.';
export const newSummaryLine = () => ({ text: '', rule: '' });
/** The epilogue's slides fill the screen. */
const SLIDE_FIT = { w: 1920, h: 1080, what: 'the screen' };
export const epilogueName = (pack: string) => `$epilogue:${pack}`;

export const ending: ContentType = {
  id: 'ending', label: 'ending', plural: 'Endings', icon: 'E', formNo: '4E', formName: 'Closing record',
  help: 'An ending changes how the story ends when its rule is true: a last scene of your own, lines and pictures in the epilogue the narrator reads after the last turn, and lines on the summary page that follows. Write a rule from the memory items your choices set, so only the right ending shows.',
  title: { label: 'Name of the ending', hint: 'For you and the load report; the player doesn’t see it.', placeholder: 'e.g. The Bridge Builder', fresh: 'New ending' },
  keyWord: 'Ending',
  parts: [
    { title: 'When this ending happens', fields: [
      { key: 'rule', kind: 'rule', label: 'This ending happens if', hint: 'Checked at the end of the story. Use memory items that your choices set.', empty: 'Always (every playthrough)' },
    ] },
    { title: 'Last scene', fields: [
      { key: 'scene', kind: 'pick', source: (_ix, mod) => mod.conversations.map(c => ({ value: c.key, label: c.title || c.key, detail: c.placement?.fragment ? 'Your conversation (already placed)' : 'Your conversation' })),
        label: 'Last scene', hint: 'One of your conversations. It comes up in the story’s last step, with the game’s own closing scenes, only in this ending. Leave its “When and where” empty.', placeholder: 'Optional: pick a conversation' },
    ] },
    { title: 'Epilogue', fields: [
      { key: 'epilogueMode', kind: 'select', options: EPILOGUE_MODES, label: 'Your epilogue comes', hint: '“Instead” skips the game’s whole epilogue in this ending.' },
      { key: 'slides', kind: 'list', label: 'Epilogue lines', hint: 'The narrator reads them in order, over a picture of your choice.', addLabel: '+ Add a line', itemLabel: 'Line', make: newSlide,
        fields: [
          { key: 'picture', kind: 'image', fit: SLIDE_FIT, label: 'Picture', hint: 'Fills the screen behind the line (16:9). Leave it empty to keep the picture shown before.' },
          { key: 'year', kind: 'text', label: 'Year', hint: 'Shown large above the text, as the game’s epilogue does. Leave it and the place empty for no heading.', placeholder: 'e.g. 1958' },
          { key: 'place', kind: 'text', label: 'Place', hint: 'Shown beside the year.', placeholder: 'e.g. Havas' },
          { key: 'text', kind: 'longtext', rows: 3, label: 'Text', hint: 'What the narrator says.', placeholder: 'e.g. The bridge at Havas still stands.' },
          { key: 'answer', kind: 'text', label: 'The player goes on with', hint: `The epilogue has no Continue button: the player clicks an answer, as in the game’s own epilogue. Leave it empty for “${DEFAULT_ANSWER}”`, placeholder: 'e.g. You smiled at the thought.' },
        ] },
    ] },
    { title: 'Summary', fields: [
      { key: 'summary', kind: 'list', label: 'Summary lines', hint: 'The summary page after the epilogue lists what became of the country. Each line shows if the ending happens (and its own rule, if any).', addLabel: '+ Add a summary line', itemLabel: 'Line', make: newSummaryLine,
        fields: [
          { key: 'text', kind: 'longtext', rows: 2, label: 'Text', hint: 'One line of the summary.', placeholder: 'e.g. 12,000 carts crossed the Havas bridge every year.' },
          { key: 'rule', kind: 'rule', label: 'Only if', hint: 'An extra rule for this line.', empty: 'Whenever the ending happens' },
        ] },
    ] },
  ],
  defaults: () => ({ rule: '', scene: '', epilogueMode: 'before', slides: [newSlide()], summary: [] as any[] }),
  summary: it => [it.scene ? 'a last scene' : '', it.slides.length ? `${it.slides.length} epilogue line${it.slides.length === 1 ? '' : 's'}` : '', it.summary.length ? `${it.summary.length} summary line${it.summary.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ') || 'empty',

  check(it, ctx) {
    ctx.checkExpr('The rule of the ending', it.rule, 'condition');
    if (!it.rule.trim()) ctx.warn('It has no rule, so it happens in every playthrough. Add one under “When this ending happens”.');
    if (!it.scene && !it.slides.length && !it.summary.length) ctx.warn('It has no last scene, epilogue lines or summary lines, so it changes nothing.');
    if (it.scene) {
      const c = ctx.mod.conversations.find(x => x.key === it.scene);
      if (!c) ctx.err(`Its last scene “${it.scene}” isn’t one of your conversations. Pick again.`);
      else if (c.placement?.fragment) ctx.warn(`Its last scene “${c.title}” is also placed by its own “When and where”, so it comes up there, not at the end. Clear its “When and where”.`);
      if (ctx.mod.items.some(o => o !== it && o.type === 'ending' && o.scene === it.scene)) ctx.err('Another ending has the same last scene. Each ending needs its own.');
    }
    if (!EPILOGUE_MODES.some(([v]) => v === it.epilogueMode)) ctx.err('Pick where your epilogue comes.');
    it.slides.forEach((s: any, i: number) => { if (!s.text.trim()) ctx.warn(`Epilogue line ${i + 1} has no text.`); });
    it.summary.forEach((s: any, i: number) => {
      if (!s.text.trim()) ctx.err(`Summary line ${i + 1} has no text.`);
      ctx.checkExpr(`The rule of summary line ${i + 1}`, s.rule, 'condition');
    });
    if (it.summary.length && !ofStory(ctx.ix, 'SummaryData', ctx.pack).length) ctx.err(`${ctx.storyName} has no summary page in your game data, so summary lines can’t be added.`);
  },

  compile(it, ctx) {
    // Summary lines: one segment each, added to the story's summary.
    const summary = ofStory(ctx.ix, 'SummaryData', ctx.pack)[0]?.name;
    const segs = it.summary.map((s: any, i: number) => {
      const key = `${it.key}_Summary${i + 1}`;
      ctx.claim(key);
      ctx.add('SummarySegmentData', ctx.entity(key, {
        SummarySegmentProperties: { SegmentConditions: [{ Text: s.text, Condition: allOf(it.rule, s.rule) || 'true' }], DefaultSegmentText: '' },
      }, `${ctx.prefix}/Summary/${ctx.mod.name}`));
      return key;
    });
    if (segs.length && summary) ctx.append('SummaryData', summary, 'SummaryProperties', 'Segments', segs);
    if (it.slides.length) epilogueEdit(it, ctx);
  },
};

/** The epilogue lines, as an edit of the story's epilogue: after its first node, a rule that leads into the lines and
 *  then back to the game's epilogue (or to its end, "instead"). */
function epilogueEdit(it: any, ctx: Ctx) {
  const name = epilogueName(ctx.pack);
  if (!ctx.dx) { ctx.err(`Connect the dialogue index of ${ctx.storyName} (Set up, step 4): the epilogue lines are added to the game’s epilogue, which the editor reads from it.`); return; }
  const conv = dxConversation(ctx.dx, name);
  if (!conv?.root) { ctx.err(`Your dialogue index has no epilogue for ${ctx.storyName}. Run the game once with the newest runtime, then connect the index again.`); return; }
  const nodes = [...dxNodes(ctx.dx, conv.root).values()];
  const start = nodes.find(n => n.st && !n.p);
  const exit = nodes.find(n => n.ex && !n.p && n.k === 'do' && /End\(\)/.test(n.x ?? ''));
  if (!start) { ctx.err('The game’s epilogue has no start the editor can find.'); return; }
  const instead = it.epilogueMode === 'instead';
  if (instead && !exit) { ctx.err('The game’s epilogue has no end the editor can find, so it can’t be skipped. Choose “Before the game’s own epilogue”.'); return; }
  const narrator = (ctx.ix.entities.CharacterData ?? []).find(c => c.name === 'Narrator');
  if (!narrator) ctx.err('The game has no narrator character to read the epilogue lines.');
  const P = `ending/${it.key}`;
  const made: any[] = [];
  const mk = (type: string, nid: string, pins: string[][], extra: any, depth: number) => {
    made.push({ $type: type, Id: nid, Position: { x: depth * 320, y: made.length * 40 }, OutputPins: pins.map(p => ({ NextNodeIds: p })), ...extra });
    return nid;
  };
  const blocks: Block[] = it.slides.flatMap((s: any, i: number) => [
    ...(s.picture ? [{ t: 'set', id: `pic${i}`, code: `PrologueImage("${ctx.image(s.picture, `The picture of epilogue line ${i + 1}`)}");` } as Block] : []),
    { t: 'line', id: `line${i}`, speaker: 'Narrator', text: s.text, menu: (s.year ?? '').trim() || (s.place ?? '').trim() ? `${(s.year ?? '').trim()}|${(s.place ?? '').trim()}` : '' } as Block,
    { t: 'choice', id: `go${i}`, options: [{ id: `go${i}a`, menu: (s.answer ?? '').trim() || DEFAULT_ANSWER, text: '', cond: '', effects: '', body: [] }] } as Block,
  ]);
  const seq = ctx.blocks(it.key, mk, () => '$next');
  const lines = seq(blocks, [instead ? '$to' : '$next'], 1, P);
  const rule = it.rule.trim() || 'true';
  const entry = mk('FlowCondition', ctx.id(P + '/if'), [lines, ['$next']], { DisplayName: rule.slice(0, 40), Expression: rule }, 0);
  const op: EditOp = { id: `${it.key}/epilogue`, op: instead ? 'redirect' : 'insertAfter', conversation: name, anchor: start.id, expect: start.f, entry, nodes: made };
  if (instead) op.to = { id: exit!.id, expect: exit!.f };
  ctx.add('_ConversationEdits', op);
  // Applied here as the runtime will, so a problem shows in the editor already.
  const [r] = applyEdits(dxGraph(ctx.dx, conv), [op], { player: ctx.player?.id ?? '', action: ctx.actor?.id, check: sp => ctx.speakerProblem(sp) });
  if (r && !r.applied) ctx.err(`The epilogue lines can’t be added: ${r.reason}.`);
}
