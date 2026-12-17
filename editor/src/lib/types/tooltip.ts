// A tooltip of the mod (the game's TooltipData): a word of the prologue's and the epilogue's texts that shows a short
// explanation when the pointer is over it, like The Neutral Lens's “Adrium: your hometown”.
import { type ContentType } from './schema.ts';

export const tooltip: ContentType = {
  id: 'tooltip', label: 'tooltip', plural: 'Tooltips', icon: '?', formNo: '4Q', formName: 'Marginal note',
  help: 'A tooltip explains a word of the story’s prologue and epilogue texts: where the word appears, the player can point at it to read a short note, as with the game’s place names.',
  title: { label: 'The word', hint: 'Exactly as it is written in the text.', placeholder: 'e.g. Havas', fresh: 'New tooltip' },
  keyWord: 'Tooltip',
  parts: [
    { title: 'The note', fields: [
      { key: 'description', kind: 'longtext', rows: 3, label: 'Note', hint: 'A sentence or two.', placeholder: 'e.g. A port city on the north coast.' },
    ] },
  ],
  defaults: () => ({ description: '' }),
  summary: it => (it.description || '').slice(0, 60),
  check(it, ctx) {
    if (!it.description.trim()) ctx.err('It has no note.');
    const game = (ctx.ix.entities.TooltipData ?? []).find(t => t.title === it.title.trim() && (!t.packs?.length || t.packs.includes(ctx.pack)));
    if (game) ctx.warn(`The game already has a tooltip for “${it.title.trim()}”.`);
  },
  compile(it, ctx) {
    ctx.use('panels');
    ctx.add('TooltipData', ctx.entity(it.key, { TooltipProperties: { Title: it.title.trim(), Description: it.description } }, `${ctx.prefix}/Prologue Epilogue/Tooltips/${ctx.mod.name}`));
  },
};
