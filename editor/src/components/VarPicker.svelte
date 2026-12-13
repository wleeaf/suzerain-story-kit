<script lang="ts">
  // Pick a memory item or one of the game's values. The writer's own memory comes first.
  import Typeahead from './Typeahead.svelte';
  import { app } from '../lib/state.svelte.ts';
  import { friendly, storyVariables, warFacts } from '../lib/vars.svelte.ts';
  let { value = $bindable(''), placeholder = 'Pick a memory item or game value', type }: {
    value?: string; placeholder?: string; /** Only memory items and values of this kind ("Boolean", ...). */ type?: string;
  } = $props();
  const KIND: Record<string, string> = { Boolean: 'yes/no', Integer: 'number', String: 'text' };
  const facts = $derived(warFacts().filter(f => !type || f.type === type));
  const factNames = $derived(new Set(facts.map(f => f.name)));
  const options = $derived([
    ...facts.map(f => ({ value: f.name, label: f.label, detail: `War fact · ${KIND[f.type] ?? f.type} · ${f.description}` })),
    ...app.mod.variables.filter(v => !type || v.type === type).map(v => ({ value: v.name, label: friendly(v.name), detail: `Your memory · ${KIND[v.type] ?? v.type}${v.description ? ' · ' + v.description : ''}` })),
    ...storyVariables().filter(v => (!type || v.type === type) && !factNames.has(v.name)).map(v => ({ value: v.name, label: friendly(v.name), detail: `Game · ${v.name.split('.')[0]} · ${KIND[v.type] ?? v.type}${v.description ? ' · ' + v.description : ''}` })),
  ]);
</script>
<Typeahead bind:value {options} {placeholder} />
