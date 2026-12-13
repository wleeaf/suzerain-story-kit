// A new place on the national map (the game's MapTokenData, plus kit/MapPlace.json). The game's places are objects
// in its map scene, so a new one is a copy of a game place: its model and the map it stands on, moved east and north
// by map units. Decisions and reports placed at it open from it like from any place; changes show and hide it.
import { type ContentType, sources } from './schema.ts';

export const PLACE_KINDS: [string, string][] = [['Event', 'An event (a marker)'], ['City', 'A city'], ['Location', 'A location'], ['Country', 'A country']];

export const mapplace: ContentType = {
  id: 'mapplace', label: 'map place', plural: 'Map places', icon: 'M', formNo: '4M', formName: 'Survey notice',
  help: 'A map place is a marker on the national map. Clicking it shows what is placed there (your decisions and reports) and, under “Information”, its picture and description. It is a copy of one of the game’s places, so it looks like that place; it stands where you move it.',
  title: { label: 'Name on the map', hint: 'The name shown on the map and at the top of its information.', placeholder: 'e.g. The Old Bridge', fresh: 'New map place' },
  keyWord: 'Place',
  parts: [
    { title: 'Where it stands', fields: [
      { key: 'base', kind: 'pick', source: sources.gamePlaces, label: 'Looks like', hint: 'The game’s place it copies: it gets that place’s marker and stands on the same map. A city for a city, an event for an event.', placeholder: 'Pick a place, e.g. Havas' },
      { key: 'east', kind: 'number', min: -5, max: 5, label: 'East of it', hint: 'How far east of that place, in map units (minus for west). Neighbouring cities are only about 0.05 to 0.1 apart, so 0.03 is a short step.' },
      { key: 'north', kind: 'number', min: -5, max: 5, label: 'North of it', hint: 'How far north (minus for south).' },
    ] },
    { title: 'What it shows', fields: [
      { key: 'kind', kind: 'select', options: PLACE_KINDS, label: 'Kind', hint: 'How the game lists it. Its button reads “Open Event Information” for an event, “Open City Information” for a city, and so on.' },
      { key: 'subtitle', kind: 'text', label: 'Subtitle', hint: 'One line under its name, e.g. the region.', placeholder: 'e.g. Havas Province' },
      { key: 'picture', kind: 'image', label: 'Picture', hint: 'Shown in its information. The game’s pictures there are square.' },
      { key: 'description', kind: 'longtext', rows: 4, label: 'Description', hint: 'Its information text. A blank line starts a new paragraph.', placeholder: 'What the player reads about it' },
      { key: 'shown', kind: 'yesno', label: 'On the map at start', hint: 'No: it appears when a change shows it (“Show map place”).' },
    ] },
  ],
  defaults: () => ({ base: '', east: 0, north: 0, kind: 'Event', subtitle: '', picture: '', description: '', shown: true }),
  summary: (it, ix, mod) => {
    const base = sources.gamePlaces(ix, mod).find(p => p.value === it.base)?.label ?? 'no place';
    return `near ${base}${it.shown ? '' : ' · hidden at start'}`;
  },
  check(it, ctx) {
    if (!it.base) ctx.err('Pick the game’s place it copies under “Where it stands”.');
    else if (!sources.gamePlaces(ctx.ix, ctx.mod).some(p => p.value === it.base)) ctx.err(`“${it.base}” isn’t a place on ${ctx.storyName}’s map. Pick another.`);
    if (!it.east && !it.north) ctx.warn('It stands right on top of the place it copies. Move it east or north.');
    else if (Math.hypot(Number(it.east) || 0, Number(it.north) || 0) > 1) ctx.warn('It stands far from the place it copies (neighbouring cities are only about 0.05 to 0.1 apart), and may be off the map.');
    if (!it.shown && !ctx.opened.has(it.key)) ctx.warn('It is hidden at start and no change shows it, so it never appears. Use “Show map place” in a change.');
  },
  compile(it, ctx) {
    ctx.add('MapTokenData', ctx.entity(it.key, {
      Tags: { Tags: '' },
      MapTokenProperties: { Type: it.kind || 'Event', Title: it.title, Subtitle: it.subtitle, ImagePath: ctx.image(it.picture, 'The picture'), SoundEffect: '', IsTokenEnabled: !!it.shown },
      DescriptionProperties: { Description: it.description },
    }, `${ctx.prefix}/Tokens/${ctx.mod.name}`));
    // kind: the game takes the copy for this kind of place, so its button reads "Open Event Information", not the base's kind.
    ctx.kit('MapPlace', { name: it.key, base: it.base, east: Number(it.east) || 0, north: Number(it.north) || 0, kind: it.kind || 'Event' });
  },
};
