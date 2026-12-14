<script lang="ts">
  // Pick a memory item or one of the game's values. The story's key numbers (the turn, Authority, Budget, …) come first,
  // then the writer's own memory, then every game value. In a rule (`decrees`), "Decree signed: …" entries too.
  import Typeahead from './Typeahead.svelte';
  import { app } from '../lib/state.svelte.ts';
  import { friendly, storyVariables, warFacts } from '../lib/vars.svelte.ts';
  import { ofStory } from '../lib/types/schema.ts';
  import { turnVariable } from '../lib/types/routine.ts';
  import { SIGNED, signedName, signedVariable, storyDecrees } from '../lib/signed.ts';
  let { value = $bindable(''), placeholder = 'Pick a memory item or game value', type, decrees = false }: {
    value?: string; placeholder?: string; /** Only memory items and values of this kind ("Boolean", ...). */ type?: string;
    /** Offer "Decree signed: …" for each of the game's decrees (for rules). */ decrees?: boolean;
  } = $props();
  const KIND: Record<string, string> = { Boolean: 'yes/no', Integer: 'number', String: 'text' };
  const facts = $derived(warFacts().filter(f => !type || f.type === type));
  const factNames = $derived(new Set(facts.map(f => f.name)));
  /** The numbers a player sees: the turn, and the stats at the top of the screen. */
  const key = $derived.by(() => {
    if (type && type !== 'Integer') return [];
    const out: { value: string; label: string; detail: string }[] = [];
    const turn = turnVariable(app.index, app.mod.pack);
    if (turn) out.push({ value: turn, label: 'Turn number', detail: `Key number · the turn the story is in: 1, 2, 3 … · ${turn}` });
    const known = new Set(storyVariables().map(v => v.name));
    for (const s of ofStory(app.index, 'HUDStatData', app.mod.pack))
      if (s.statVariable && s.title && known.has(s.statVariable) && !out.some(o => o.value === s.statVariable))
        out.push({ value: s.statVariable, label: s.title, detail: `Key number · ${s.title}, shown at the top of the screen · ${s.statVariable}` });
    return out;
  });
  const keyNames = $derived(new Set(key.map(k => k.value)));
  const signed = $derived(decrees && (!type || type === 'Boolean')
    ? storyDecrees().filter(d => !app.mod.variables.some(v => v.name === signedName(d.name))).map(d => ({ value: SIGNED + d.name, label: `Decree signed: ${d.title}`, code: d.name, detail: `Yes once the player has signed this decree. Picking it adds a memory item and a small game decree edit that remember it.` }))
    : []);
  const options = $derived([
    ...key,
    ...facts.map(f => ({ value: f.name, label: f.label, detail: `War fact · ${KIND[f.type] ?? f.type} · ${f.description}` })),
    ...app.mod.variables.filter(v => !type || v.type === type).map(v => ({ value: v.name, label: friendly(v.name), detail: `Your memory · ${KIND[v.type] ?? v.type}${v.description ? ' · ' + v.description : ''}` })),
    ...signed,
    ...storyVariables().filter(v => (!type || v.type === type) && !factNames.has(v.name) && !keyNames.has(v.name)).map(v => ({ value: v.name, label: friendly(v.name), detail: `Game · ${v.name.split('.')[0]} · ${KIND[v.type] ?? v.type}${v.description ? ' · ' + v.description : ''}` })),
  ]);
</script>
<Typeahead bind:value={() => value, v => { value = v.startsWith(SIGNED) ? signedVariable(v.slice(SIGNED.length)) : v; }} {options} {placeholder} />
