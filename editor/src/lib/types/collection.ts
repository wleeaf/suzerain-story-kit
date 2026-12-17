// A keepsake of the mod (the game's CollectionItemData): a picture and a text the player collects, listed in the
// collection panel with the date it was found. A change gives it ("Give a keepsake", EnableCollectionItem).
import { keyBody, modSet } from '../model.ts';
import { flagName, type ContentType } from './schema.ts';

export function collectionVars(it: any, mod: any) {
  const body = keyBody(mod, it.key), set = modSet(mod);
  return { unlocked: flagName(set, 'Keepsake', body), date: flagName(set, 'Keepsake', `${body}_Date`) };
}
/** The story's details record (StoryPackDetails_Main for StoryPack_Main): what a keepsake belongs to. */
export const detailsOf = (pack: string) => pack.replace(/^StoryPack_/, 'StoryPackDetails_');

export const collection: ContentType = {
  id: 'collection', label: 'keepsake', plural: 'Keepsakes', icon: '◈', formNo: '4K', formName: 'Inventory card',
  help: 'A keepsake is an object the player collects, like Sordland’s FC Anrica trophy: a picture and a text in the collection panel, with the date it was found. A change gives it (“Give a keepsake”).',
  title: { label: 'Name', hint: 'Under its picture in the collection.', placeholder: 'e.g. The Dockers’ Pin', fresh: 'New keepsake' },
  keyWord: 'Keepsake',
  parts: [
    { title: 'The keepsake', fields: [
      { key: 'picture', kind: 'image', label: 'Picture', hint: 'The object on a clear background, about square. The collection shows it in its list and, cut out to its shape, in its large view.' },
      { key: 'group', kind: 'text', label: 'Group', hint: 'The heading it is listed under, like the game’s “Investment”.', placeholder: 'e.g. Gifts' },
      { key: 'description', kind: 'longtext', rows: 4, label: 'Text', hint: 'What it is and why the player has it.', placeholder: 'e.g. A tin pin the dockers gave you…' },
    ] },
  ],
  defaults: () => ({ picture: '', group: '', description: '' }),
  memory: (it, mod) => {
    const v = collectionVars(it, mod);
    return [{ name: v.unlocked, type: 'Boolean' as const, value: 'False', description: `Made by the editor: the keepsake “${it.title}” was given.` },
      { name: v.date, type: 'String' as const, value: '', description: `Made by the editor: when the keepsake “${it.title}” was given (the game keeps it).` }];
  },
  summary: it => it.group || 'no group',
  check(it, ctx) {
    if (!it.picture) ctx.err('It has no picture. Upload one under “The keepsake”.');
    if (!it.description.trim()) ctx.warn('It has no text.');
    if (!ctx.opened.has(it.key)) ctx.warn('No change gives it. Use “Give a keepsake” in a change.');
  },
  compile(it, ctx) {
    ctx.use('panels');
    const v = collectionVars(it, ctx.mod);
    ctx.add('CollectionItemData', ctx.entity(it.key, { CollectionItemProperties: {
      Title: it.title, GroupName: it.group, ImagePath: ctx.image(it.picture, 'The picture'), IsShowing: false, Description: it.description,
      AchievementId: '', AssignedStoryPack: detailsOf(ctx.pack), IsUnlockedVariable: v.unlocked, IsNotificationActive: false, ObtainedDateVariable: v.date } },
      `${ctx.prefix}/Collection Items/${ctx.mod.name}`));
  },
};
