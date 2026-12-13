// A newspaper of the mod (the game's NewsCategoryData): a new tab in the news panel, with its own masthead and tab
// buttons, all uploaded pictures. The mod's news articles can be printed in it.
import { type ContentType } from './schema.ts';

export const newspaper: ContentType = {
  id: 'newspaper', label: 'newspaper', plural: 'Newspapers', icon: 'P', formNo: '4G', formName: 'Masthead registration',
  help: 'A newspaper is a tab of the news panel. It has a masthead across the top of its page and a button in the row of newspapers; both are pictures you upload. Pick it as the newspaper of your news articles.',
  title: { label: 'Name', hint: 'The newspaper’s name, for you: the game shows the masthead picture, not this name.', placeholder: 'e.g. The Havas Courier', fresh: 'New newspaper' },
  keyWord: 'Newspaper',
  parts: [
    { title: 'Its pictures', fields: [
      { key: 'logo', kind: 'image', fit: { w: 1600, h: 285, what: 'the masthead' }, label: 'Masthead', hint: 'Across the top of the newspaper’s page. Black on a clear background, like the game’s.' },
      { key: 'button', kind: 'image', fit: { w: 220, h: 74, what: 'the newspaper’s button' }, label: 'Button', hint: 'Its button in the row of newspapers.' },
      { key: 'buttonSelected', kind: 'image', fit: { w: 220, h: 74, what: 'the newspaper’s button' }, label: 'Button, chosen', empty: 'Same as the button', hint: 'Its button while its page is open.' },
    ] },
    { title: 'When it is printed', fields: [
      { key: 'hiddenWhen', kind: 'rule', label: 'Not printed when', hint: 'While this rule holds, the newspaper’s tab is hidden. Empty: always printed.', empty: 'Always printed' },
    ] },
  ],
  defaults: () => ({ logo: '', button: '', buttonSelected: '', hiddenWhen: '' }),
  summary: (it, _ix, mod) => {
    const n = mod.items.filter(i => i.type === 'news' && i.newspaper === it.key).length;
    return `${n} article${n === 1 ? '' : 's'}${it.hiddenWhen.trim() ? ' · sometimes not printed' : ''}`;
  },
  check(it, ctx) {
    if (!it.logo) ctx.err('It has no masthead. Upload one under “Its pictures”.');
    if (!it.button) ctx.err('It has no button. Upload one under “Its pictures”.');
    ctx.checkExpr('The “not printed when” rule', it.hiddenWhen, 'condition');
    if (!ctx.mod.items.some(i => i.type === 'news' && i.newspaper === it.key)) ctx.warn('None of your news articles is printed in it, so its page stays empty.');
  },
  compile(it, ctx) {
    const logo = ctx.image(it.logo, 'The masthead'), button = ctx.image(it.button, 'The button');
    ctx.add('NewsCategoryData', ctx.entity(it.key, {
      NewsCategoryProperties: {
        ButtonImagePath: button, NewspaperLogoImagePath: logo,
        ButtonSelectedImagePath: it.buttonSelected ? ctx.image(it.buttonSelected, 'The chosen button') : button,
        IsNewspaperDisabledCondition: it.hiddenWhen.trim(),
      },
    }, `${ctx.prefix}/News Categories/${ctx.mod.name}`));
  },
};
