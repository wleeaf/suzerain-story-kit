<script lang="ts">
  // An internal name box. The name changes once the writer is done typing it (the change event), and only to a name
  // that can be used; everything in the mod that names the element follows then (lib/refs.ts). Until then the box
  // shows what is typed and why it can't be used yet.
  import { app } from '../lib/state.svelte.ts';
  import { keyProblem, renameElement } from '../lib/refs.ts';

  let { el, hint, renamed }: { el: { key: string }; hint: string; renamed?: () => void } = $props();
  /** What is being typed (null: the element's own name). */
  let draft: string | null = $state(null);
  const bad = $derived(draft === null ? '' : keyProblem(app.mod, el, draft));
  function done() {
    if (draft === null || bad) return;
    if (draft !== el.key) { renameElement(app.mod, el, draft); renamed?.(); }
    draft = null;
  }
</script>

<label class="box keybox"><span>Internal name</span>
  <input value={draft ?? el.key} spellcheck="false" oninput={e => (draft = (e.target as HTMLInputElement).value)} onchange={done} />
  {#if bad}<small class="bad">{bad} It stays “{el.key}” until then.</small>
  {:else}<small>{hint}</small>{/if}</label>

<style>
  small.bad { color: var(--bad); }
</style>
