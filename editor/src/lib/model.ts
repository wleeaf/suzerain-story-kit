// The authoring model: what a writer edits. Compiled into the game's own database records by compile.ts.

export type VarType = 'Boolean' | 'Integer' | 'String';

export interface Variable {
  name: string;          // "Set.Name"
  type: VarType;
  value: string;         // default, as the game writes it: "False", "0", ""
  description: string;
}

export type Block =
  | { t: 'line'; id: string; speaker: string; text: string; stage?: string }
  | { t: 'choice'; id: string; options: ChoiceOption[]; repeat?: boolean }
  | { t: 'if'; id: string; cond: string; then: Block[]; else: Block[] }
  | { t: 'set'; id: string; code: string }
  | { t: 'end'; id: string };

export interface ChoiceOption {
  id: string;
  menu: string;          // button text
  text: string;          // what the player character then says (optional)
  cond: string;          // shown only when true (optional)
  effects: string;       // run when chosen (optional)
  once?: boolean;        // hidden after it has been picked once
  leave?: boolean;       // in a repeating menu: goes on with the story instead of back to the menu
  body: Block[];
}

export type Anchor = { mode: 'with' | 'before' | 'after'; fragment: string };

export interface Conversation {
  key: string;           // NameInDatabase, unique in the game
  autoKey?: boolean;     // false once the writer edits the internal name; until then it follows the title
  title: string;
  subtitle: string;
  type: string;          // TypeString: Administration, Personal, ...
  token: string;         // map token the conversation sits on
  placement: Anchor | null;
  condition: string;     // story fragment condition (optional)
  onBegin: string;
  onEnd: string;
  body: Block[];
}

export interface Mod {
  format: 1;
  id: string;
  name: string;
  version: string;
  description: string;
  pack: string;          // StoryPack_Rizia, StoryPack_Main, ...
  idSeed: string;        // 4 hex digits that start every generated node id
  variables: Variable[];
  conversations: Conversation[];
}

/** The variable set a mod's own variables live in, from its id: "hugo-visits" -> "HugoVisits". */
export function modSet(mod: { id: string }): string {
  const s = mod.id.replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ?? '').toUpperCase()).replace(/^./, c => c.toUpperCase());
  return /^[A-Za-z_]/.test(s) ? s : 'Mod' + s;
}

let counter = 0;
export function uid(): string {
  counter = (counter + 1) % 0xffff;
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + counter.toString(36);
}

export function newMod(pack = 'StoryPack_Rizia'): Mod {
  const seed = Math.floor(Math.random() * 0xffff).toString(16).toUpperCase().padStart(4, '0');
  return {
    format: 1, id: 'my-mod', name: 'My mod', version: '0.1.0', description: '', pack, idSeed: seed,
    variables: [], conversations: [],
  };
}

/** An internal name from a title: "An Evening Visit" in mod "hugo-visits" -> "HugoVisits_AnEveningVisit". */
export function keyFor(mod: { id: string }, title: string): string {
  const words = title.normalize('NFKD').replace(/[^A-Za-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  const body = words.map(w => w[0].toUpperCase() + w.slice(1)).join('') || 'Conversation';
  return `${modSet(mod)}_${body}`.slice(0, 80);
}

export function newConversation(key: string): Conversation {
  return {
    key, autoKey: true, title: 'New conversation', subtitle: '', type: 'Administration', token: '', placement: null,
    condition: '', onBegin: '', onEnd: '',
    body: [{ t: 'line', id: uid(), speaker: '', text: '' }],
  };
}

export const newLine = (speaker = ''): Block => ({ t: 'line', id: uid(), speaker, text: '' });
export const newChoice = (): Block => ({ t: 'choice', id: uid(), options: [newOption(), newOption()] });
export const newOption = (): ChoiceOption => ({ id: uid(), menu: '', text: '', cond: '', effects: '', body: [] });
export const newIf = (): Block => ({ t: 'if', id: uid(), cond: '', then: [], else: [] });
export const newSet = (): Block => ({ t: 'set', id: uid(), code: '' });
export const newEnd = (): Block => ({ t: 'end', id: uid() });
