// A turn of the mod, or a new chapter card for one of the game's turns ("$turns" in the runtime's GameFlowOps).
//
// A new turn is a chapter that comes after one of the game's turns: its card (a title, a second line and a picture) is
// shown when it begins, the way the game shows a turn's, and its steps hold the scenes placed in it ("When and where"
// lists them). It runs as the last steps of the game turn it follows, so the game's turn number stays the game's:
// the game's own data checks the turn number against fixed numbers about a thousand times, and a real turn put in the
// middle would make every later turn's scenes, reports and resource lines come a turn early. A save made during it is
// a save of that game turn.
//
// A new card changes the title, the second line or the picture of one of the game's turns, and nothing else, so other
// mods' scenes in that turn are kept.
import type { GameIndex } from '../gameindex.ts';
import type { Mod } from '../model.ts';
import { type ContentType, type Source } from './schema.ts';

export const TURN_KINDS: [string, string][] = [['new', 'A new turn of your story'], ['card', 'A new card for one of the game’s turns']];
/** The chapter card covers the screen. */
export const CARD_FIT = { w: 1920, h: 1080, what: 'a chapter card' };
/** A placement's anchor in a step of a new turn of the mod: "$turn:<key>:<step>". */
export const TURN_ANCHOR = '$turn:';
export const turnAnchor = (key: string, step: number) => `${TURN_ANCHOR}${key}:${step}`;
export function parseTurnAnchor(a: string): { key: string; step: number } | null {
  const m = /^\$turn:([A-Za-z0-9_]+):(\d+)$/.exec(a ?? '');
  return m ? { key: m[1], step: Number(m[2]) } : null;
}

/** The game's turns of a story, with their chapter cards' titles in words. */
export function gameTurns(ix: GameIndex | null, pack: string): { no: number; title: string; steps: number }[] {
  const g = ix?.gameflow.find(f => f.StoryPack === pack);
  return (g?.Turns ?? []).map((t, i) => ({ no: i + 1, title: cardWords(t.TransitionTitle), steps: t.Steps.length }));
}
/** "Chapter I:<br>King Romus" → "Chapter I: King Romus". */
export const cardWords = (t: string | undefined) => String(t ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim();

const turns: Source = (ix, mod) => gameTurns(ix, mod.pack).map(t => ({ value: String(t.no), label: `Turn ${t.no}${t.title ? `: ${t.title}` : ''}`, detail: `${t.steps} steps` }));

/** The steps of the mod's new turns, for "When and where": each a moment a scene can be placed in. */
export function modTurnSteps(mod: Mod): { value: string; label: string; detail: string; key: string; step: number }[] {
  return mod.items.filter(i => i.type === 'turn' && i.kind === 'new').flatMap(i => {
    const n = Math.max(1, Math.min(10, Math.round(Number(i.steps) || 1)));
    return Array.from({ length: n }, (_, s) => ({ value: turnAnchor(i.key, s + 1), label: `${i.title || i.key}${n > 1 ? `, step ${s + 1}` : ''}`,
      detail: `Your new turn, after turn ${i.after || '?'}`, key: i.key, step: s + 1 }));
  });
}

/** The card's title as the game writes it: the second line after a <br>. */
const cardTitle = (title: string, subtitle: string) => [title.trim(), subtitle.trim()].filter(Boolean).join('<br>');

export const turn: ContentType = {
  id: 'turn', label: 'turn', plural: 'Turns', icon: 'T', formNo: '1T', formName: 'Chapter card',
  help: 'A new turn of your story comes after one of the game’s turns, opened by its own chapter card: a title, a second line and a picture across the screen, as the game shows at the start of its turns. Place your scenes in it under their “When and where”. It doesn’t change the game’s turn numbers, so the game’s own scenes keep their turns. Or give one of the game’s turns a new card.',
  title: { label: 'Title of the card', hint: 'The big line of the chapter card.', placeholder: 'e.g. Three Weeks Later', fresh: 'New turn' },
  keyWord: 'Turn',
  parts: [
    { title: 'The turn', fields: [
      { key: 'kind', kind: 'select', options: TURN_KINDS, label: 'What it is', hint: 'A turn of your own, or a new card for a turn of the game.' },
      { key: 'after', kind: 'pick', source: turns, label: 'The game’s turn', hint: 'A new turn comes after it, once every scene of that turn is done; a new card is shown at its start.', placeholder: 'Pick a turn of the game' },
      { key: 'steps', kind: 'number', min: 1, max: 10, label: 'Steps', hint: 'How many steps it has: scenes of one step come up together, the next step’s once they are done.', show: it => it.kind !== 'card' },
    ] },
    { title: 'The card', fields: [
      { key: 'keepTitle', kind: 'yesno', label: 'Keep the game’s title', hint: 'Only change the picture (and the second line if you write one).', show: it => it.kind === 'card' },
      { key: 'subtitle', kind: 'text', label: 'Second line', hint: 'Under the title, smaller. Optional.', placeholder: 'e.g. The Strike' },
      { key: 'picture', kind: 'image', fit: CARD_FIT, label: 'Picture', hint: 'Across the whole screen behind the title, 1920×1080 like the game’s.', empty: 'The game’s plain card' },
    ] },
    { title: 'When it begins', fields: [
      { key: 'onStart', kind: 'changes', label: 'Changes', hint: 'Run once, when the turn begins (before its scenes come up).', empty: 'No changes', show: it => it.kind !== 'card' },
    ] },
  ],
  defaults: () => ({ kind: 'new', after: '', steps: 1, keepTitle: false, subtitle: '', picture: '', onStart: '' }),
  summary: (it, _ix, mod) => {
    if (it.kind === 'card') return `card of turn ${it.after || '?'}`;
    const placed = [...mod.conversations.flatMap(c => [c.placement, ...(c.repeats ?? []).map(r => r.placement)]), ...mod.items.map(i => i.placement)]
      .filter(p => parseTurnAnchor(p?.fragment)?.key === it.key).length;
    return `after turn ${it.after || '?'} · ${placed} scene${placed === 1 ? '' : 's'}`;
  },

  check(it, ctx) {
    const all = gameTurns(ctx.ix, ctx.pack);
    const no = Number(it.after);
    if (!it.after) ctx.err(it.kind === 'card' ? 'Pick the game’s turn whose card it is.' : 'Pick the turn of the game it comes after.');
    else if (!Number.isInteger(no) || no < 1 || no > all.length) ctx.err(`${ctx.storyName} has no turn ${it.after} (it has turns 1 to ${all.length}).`);
    if (it.kind === 'card') {
      if (it.keepTitle && !it.subtitle.trim() && !it.picture) ctx.warn('It keeps the game’s title and changes nothing else.');
      if (no && ctx.mod.items.some(o => o !== it && o.type === 'turn' && o.kind === 'card' && Number(o.after) === no)) ctx.err(`Two cards of your mod are for turn ${no}. Keep one.`);
      return;
    }
    if (!TURN_KINDS.some(([v]) => v === it.kind)) ctx.err('Pick what it is.');
    const steps = Number(it.steps);
    if (!Number.isInteger(steps) || steps < 1 || steps > 10) ctx.err('A turn has 1 to 10 steps.');
    ctx.checkExpr('The changes when it begins', it.onStart, 'instruction');
    const placed = [...ctx.mod.conversations.flatMap(c => [c.placement, ...(c.repeats ?? []).map(r => r.placement)]), ...ctx.mod.items.map(i => i.placement)]
      .some(p => parseTurnAnchor(p?.fragment)?.key === it.key);
    if (!placed) ctx.warn('No scene is placed in it, so only its card shows. Place a scene in it under the scene’s “When and where”.');
  },

  compile(it, ctx) {
    ctx.use('turns');
    const no = Number(it.after);
    if (!Number.isInteger(no) || no < 1) return;
    const picture = it.picture ? ctx.image(it.picture, 'The picture') : '';
    if (it.kind === 'card') {
      const game = ctx.ix.gameflow.find(f => f.StoryPack === ctx.pack)?.Turns[no - 1];
      // Keeping the game's title: its first line, with the mod's second line under it.
      const own = String(game?.TransitionTitle ?? '').split(/<br\s*\/?>/i)[0];
      const op: any = { card: no };
      if (!it.keepTitle || it.subtitle.trim()) op.title = cardTitle(it.keepTitle ? own : it.title, it.subtitle);
      if (it.picture) op.image = picture;
      ctx.turns(op);
      return;
    }
    ctx.turns({ newTurn: it.key, after: no, title: cardTitle(it.title, it.subtitle), image: picture, onStart: it.onStart.trim(),
      steps: Math.max(1, Math.min(10, Math.round(Number(it.steps) || 1))) });
  },
};
