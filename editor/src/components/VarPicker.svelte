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
  import { turnVariable } from '../lib/types/routine.ts';
  import { SIGNED, signedName, signedVariable, storyDecrees } from '../lib/signed.ts';

  const KIND: Record<string, string> = { Boolean: 'yes/no', Integer: 'number', String: 'text' };
  type Typed = Option & { type: string };
  class Lists {
    /** The numbers a player sees: the turn, and the stats at the top of the screen. */
    key = $derived.by(() => {
      const out: Typed[] = [];
      const turn = turnVariable(app.index, app.mod.pack);
      if (turn) out.push({ value: turn, label: 'Turn number', detail: `Key number · the turn the story is in: 1, 2, 3 … · ${turn}`, type: 'Integer' });
      const known = new Set(storyVariables().map(v => v.name));
      for (const s of ofStory(app.index, 'HUDStatData', app.mod.pack))
        if (s.statVariable && s.title && known.has(s.statVariable) && !out.some(o => o.value === s.statVariable))
          out.push({ value: s.statVariable, label: s.title, detail: `Key number · ${s.title}, shown at the top of the screen · ${s.statVariable}`, type: 'Integer' });
      return out;
    });
    facts = $derived(warFacts().map(f => ({ value: f.name, label: f.label, detail: `War fact · ${KIND[f.type] ?? f.type} · ${f.description}`, type: f.type })));
    mine = $derived(app.mod.variables.map(v => ({ value: v.name, label: friendly(v.name), detail: `Your memory · ${KIND[v.type] ?? v.type}${v.description ? ' · ' + v.description : ''}`, type: v.type })));
    signed = $derived.by(() => {
      const mine = myVariables();
      return storyDecrees().filter(d => !mine.has(signedName(d.name))).map(d => ({ value: SIGNED + d.name, label: `Decree signed: ${d.title}`, code: d.name, detail: `Yes once the player has signed this decree. Picking it adds a memory item and a small game decree edit that remember it.`, type: 'Boolean' }));
    });
    game = $derived.by(() => {
      const skip = new Set([...this.facts.map(f => f.value), ...this.key.map(k => k.value)]);
      return storyVariables().filter(v => !skip.has(v.name)).map(v => ({ value: v.name, label: friendly(v.name), detail: `Game · ${v.name.split('.')[0]} · ${KIND[v.type] ?? v.type}${v.description ? ' · ' + v.description : ''}`, type: v.type }));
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
