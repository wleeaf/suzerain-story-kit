<script lang="ts">
  // Pick a memory item or one of the game's values. The writer's own memory comes first.
  import Typeahead from './Typeahead.svelte';
  import { app } from '../lib/state.svelte.ts';
  import { friendly, storyVariables } from '../lib/vars.svelte.ts';
  let { value = $bindable(''), placeholder = 'Pick a memory item or game value', type }: {
    value?: string; placeholder?: string; /** Only memory items and values of this kind ("Boolean", ...). */ type?: string;
  } = $props();
  const KIND: Record<string, string> = { Boolean: 'yes/no', Integer: 'number', String: 'text' };
  const options = $derived([
    ...app.mod.variables.filter(v => !type || v.type === type).map(v => ({ value: v.name, label: friendly(v.name), detail: `Your memory · ${KIND[v.type] ?? v.type}${v.description ? ' · ' + v.description : ''}` })),
    ...storyVariables().filter(v => !type || v.type === type).map(v => ({ value: v.name, label: friendly(v.name), detail: `Game · ${v.name.split('.')[0]} · ${KIND[v.type] ?? v.type}${v.description ? ' · ' + v.description : ''}` })),
  ]);
</script>
<Typeahead bind:value {options} {placeholder} />
