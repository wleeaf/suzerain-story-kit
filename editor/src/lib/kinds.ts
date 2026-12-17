// The kinds of a conversation (Conversation.type, the game's TypeString): they set its icon and colour on the map.
// Each story has its own: Sordland and Rizia sort their conversations by field of government; The Neutral Lens by
// Work, Personal and Broadcast (counted from its 60 conversations in 4.0: 44 Work, 11 Personal, 5 Broadcast).
//
// One kind is not a TypeString: a narration event (NARRATION). The Neutral Lens tells some scenes (a walk outside, a
// broadcast) in a full-height black panel with a heading and no portraits: the game's NarrationData, which opens a
// dialogue like a conversation does. A conversation of this kind compiles to NarrationData instead of ConversationData.

/** The kind of a conversation compiled as a narration event (NarrationData), not a TypeString. */
export const NARRATION = 'Narration';
export const isNarration = (c: { type?: string }) => c.type === NARRATION;

/** The story pack whose own kinds are Work, Personal and Broadcast, and which has narration events. */
export const TNL = 'StoryPack_Stories_NeutralLens';

const BASE: [string, string][] = [
  ['Personal', 'Personal'], ['Administration', 'Government business'], ['ForeignPolicyAndTrade', 'Foreign policy and trade'],
  ['SecurityAndOrder', 'Security and order'], ['EconomyAndTax', 'Economy and taxes'],
  ['PublicServicesAndWelfare', 'Public services and welfare'], ['InfrastructureAndTransportation', 'Infrastructure and transport'],
];
const BY_PACK: Record<string, [string, string][]> = {
  [TNL]: [['Work', 'Work'], ['Personal', 'Personal'], ['Broadcast', 'Broadcast'], [NARRATION, 'Narration event (full screen, no portraits)']],
};

/** The kinds a story offers, [value, label]: its own, else the base game's. */
export function conversationKinds(pack: string): [string, string][] {
  return BY_PACK[pack] ?? BASE;
}

/** Whether a story has narration events. */
export const hasNarration = (pack: string) => conversationKinds(pack).some(([v]) => v === NARRATION);

/** The kind a new conversation of a story starts with. */
export function defaultKind(pack: string): string {
  return BY_PACK[pack]?.[0][0] ?? 'Administration';
}

/** A kind's name for people; an unknown kind (one from another story, say) by its own name. */
export function kindLabel(pack: string, type: string): string {
  return [...conversationKinds(pack), ...BASE].find(([v]) => v === type)?.[1] ?? type;
}

/** A narration event's heading as the game writes it on a line ("Place|Second line"), from its two parts. */
export const joinHeading = (place: string, second: string) => {
  const p = place.trim(), s = second.trim();
  return p || s ? `${p}|${s}` : '';
};
export const splitHeading = (h: string | undefined): [string, string] => {
  const t = (h ?? '').replace(/\r/g, '');
  const i = t.indexOf('|');
  return i < 0 ? [t, ''] : [t.slice(0, i), t.slice(i + 1)];
};
