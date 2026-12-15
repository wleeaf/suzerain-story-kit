<script module lang="ts">
  // Pick a memory item or one of the game's values. The story's key numbers (the turn, Authority, Budget, …) come first,
  // then the writer's own memory, then every game value. In a rule (`decrees`), "Decree signed: …" entries too.
  //
  // The lists are made once for all the pickers on the page (a form can have hundreds, and the game has 17,000
  // values), and again only when what they are made from changes.
  import Typeahead, { type Option } from './Typeahead.svelte';
  import { app } from '../lib/state.svelte.ts';
  import { friendly, myVariables, storyVariables, warFacts } from '../lib/vars.svelte.ts';
  import { ofStory } from '../lib/types/schema.ts';
  import { charactersOf } from '../lib/gameindex.ts';
  import { RECORD_OF, gameValueInfo, nameTokens, peopleTokens, type ValueContext } from '../lib/pick.ts';
  import { turnVariable } from '../lib/types/routine.ts';
  import { SIGNED, signedName, signedVariable, storyDecrees } from '../lib/signed.ts';

  const KIND: Record<string, string> = { Boolean: 'yes/no', Integer: 'number', String: 'text' };
  type Typed = Option & { type: string };
  /** The Value facet: what kind of value it holds. */
  const valueGroup = (type: string) => KIND[type] ?? type;
  /** "RiziaDLC.RD_RNCDecreesPassed" -> "RD RNC Decrees Passed": a game value's name in words (acronyms kept). */
  const pretty = (name: string) => friendly(name).replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2');
  const COMMON = /\.(RoyalDecrees_Passed|LeaningValue_\w+|Country_PublicOpinion)$/;
  class Lists {
    /** What the game's value names point to: its characters, places and records (for groups and descriptions). */
    ctx = $derived.by((): ValueContext => {
      const ix = app.index, pack = app.mod.pack;
      const also = new Map<string, string[]>();
      for (const c of ofStory(ix, 'DecreeApprovalCharacterData', pack)) if (c.character) also.set(c.character, nameTokens(c.name.replace(/^DecreeApproval_/, '')));
      const people = peopleTokens(charactersOf(ix ?? { entities: {} } as any, pack).filter(c => !c.player && c.title).map(c => ({ title: c.title!, also: also.get(c.title!.replace(/\s*\(.*?\)\s*/g, ' ').trim()) })));
      const places = peopleTokens(ofStory(ix, 'MapTokenData', pack).filter(t => t.kind === 'City' || t.kind === 'Country')
        .map(t => { const key = t.name.split('_').at(-1) ?? t.name; return { title: t.kind === 'City' && t.title ? t.title : key.replace(/([a-z])([A-Z])/g, '$1 $2'), also: nameTokens(key) }; }));
      const titles = new Map<string, Map<string, string>>();
      for (const [file] of Object.values(RECORD_OF)) if (!titles.has(file)) titles.set(file, new Map((ix?.entities[file] ?? []).filter(e => e.title).map(e => [e.name, e.title!])));
      return { people, places, titles };
    });
    story = $derived(app.index?.storypacks.find(p => p.NameInDatabase === app.mod.pack)?.DisplayName ?? 'This story');
    /** The numbers a player sees: the turn, and the stats at the top of the screen. */
    key = $derived.by(() => {
      const out: Typed[] = [];
      const turn = turnVariable(app.index, app.mod.pack);
      const groups = { Kind: ['Key numbers'], From: [this.story], Value: ['number'] };
      if (turn) out.push({ value: turn, label: 'Turn number', detail: `The turn the story is in: 1, 2, 3 …`, type: 'Integer', groups, common: true });
      const known = new Set(storyVariables().map(v => v.name));
      for (const s of ofStory(app.index, 'HUDStatData', app.mod.pack))
        if (s.statVariable && s.title && known.has(s.statVariable) && !out.some(o => o.value === s.statVariable))
          out.push({ value: s.statVariable, label: s.title, detail: `${s.title}, shown at the top of the screen`, type: 'Integer', groups, common: true });
      return out;
    });
    facts = $derived(warFacts().map(f => ({ value: f.name, label: f.label, detail: `${f.description} · war fact · ${KIND[f.type] ?? f.type}`, type: f.type,
      groups: { Kind: ['War facts'], From: [f.game ? this.story : 'Your mod'], Value: [valueGroup(f.type)] } })));
    mine = $derived(app.mod.variables.map(v => ({ value: v.name, label: friendly(v.name), detail: `${v.description ? v.description + ' · ' : ''}your memory · ${KIND[v.type] ?? v.type}`, type: v.type,
      groups: { Kind: ['Your memory'], From: ['Your mod'], Value: [valueGroup(v.type)] }, common: true })));
    signed = $derived.by(() => {
      const mine = myVariables();
      return storyDecrees().filter(d => !mine.has(signedName(d.name))).map(d => ({ value: SIGNED + d.name, label: `Decree signed: ${d.title}`, code: d.name, detail: `Yes once the player has signed this decree. Picking it adds a memory item and a small game decree edit that remember it.`, type: 'Boolean',
        groups: { Kind: ['Decrees signed'], From: [this.story], Value: ['yes/no'] } }));
    });
    game = $derived.by(() => {
      const skip = new Set([...this.facts.map(f => f.value), ...this.key.map(k => k.value)]);
      const ctx = this.ctx, story = this.story;
      const out: Typed[] = [], relations: Typed[] = [];
      const roots = app.index?.storypacks.find(p => p.NameInDatabase === app.mod.pack)?.VariableSets ?? [];
      const isShared = (name: string) => !roots.some(r => name.startsWith(r));
      for (const v of storyVariables()) {
        if (skip.has(v.name)) continue;
        const { groups, describe, person } = gameValueInfo(v.name, v.type, v.description, ctx);
        groups.From = [isShared(v.name) ? 'Shared by every story' : story];
        groups.Value = [valueGroup(v.type)];
        const o: Typed = { value: v.name, label: person ? `Relationship with ${person}` : pretty(v.name), code: v.name,
          detail: `${describe ? describe + ' · ' : ''}${groups.From[0] === story ? story : 'shared'} · ${KIND[v.type] ?? v.type}`, type: v.type, groups, common: !!person || COMMON.test(v.name) };
        (person ? relations : out).push(o);
      }
      return [...relations, ...out];
    });
    /** The whole list for a kind of value ('' for any), with or without the decrees. */
    of(type: string, decrees: boolean): Typed[] {
      const ok = (o: Typed) => !type || o.type === type;
      return [...(type && type !== 'Integer' ? [] : this.key), ...this.facts.filter(ok), ...this.mine.filter(ok), ...(decrees && ok({ type: 'Boolean' } as Typed) ? this.signed : []), ...this.game.filter(ok)];
    }
    any = $derived(this.of('', false));
    anyRule = $derived(this.of('', true));
    boolean = $derived(this.of('Boolean', false));
    booleanRule = $derived(this.of('Boolean', true));
    integer = $derived(this.of('Integer', false));
    integerRule = $derived(this.of('Integer', true));
    string = $derived(this.of('String', false));
    stringRule = $derived(this.of('String', true));
    list(type: string | undefined, decrees: boolean): Typed[] {
      switch (type ?? '') {
        case '': return decrees ? this.anyRule : this.any;
        case 'Boolean': return decrees ? this.booleanRule : this.boolean;
        case 'Integer': return decrees ? this.integerRule : this.integer;
        case 'String': return decrees ? this.stringRule : this.string;
        default: return this.of(type!, decrees);
      }
    }
  }
  const lists = new Lists();
</script>

<script lang="ts">
  let { value = $bindable(''), placeholder = 'Pick a memory item or game value', type, decrees = false }: {
    value?: string; placeholder?: string; /** Only memory items and values of this kind ("Boolean", ...). */ type?: string;
    /** Offer "Decree signed: …" for each of the game's decrees (for rules). */ decrees?: boolean;
  } = $props();
  const options = $derived(lists.list(type, decrees));
</script>
<Typeahead bind:value={() => value, v => { value = v.startsWith(SIGNED) ? signedVariable(v.slice(SIGNED.length)) : v; }} {options} {placeholder} />
