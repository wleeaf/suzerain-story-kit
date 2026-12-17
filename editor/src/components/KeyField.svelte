<script lang="ts">
  // An internal name box. The name changes once the writer is done typing it (the change event), and only to a name
  // that can be used; everything in the mod that names the element follows then (lib/refs.ts). Until then the box
  // shows what is typed and why it can't be used yet.
  import { app } from '../lib/state.svelte.ts';
  import { keyProblem, renameElement } from '../lib/refs.ts';

  let { el, hint }: { el: { key: string; autoKey?: boolean }; hint: string } = $props();
  /** What is being typed (null: the element's own name), and the element it is typed for: kept as typing goes, since
   *  the change event can come as the page changes, when the props can no longer be read. */
  let draft: string | null = $state(null);
  let target: { key: string; autoKey?: boolean } | null = null;
  const bad = $derived(draft === null ? '' : keyProblem(app.mod, el, draft));
  function done() {
    const t = target, d = draft;
    if (!t || d === null || keyProblem(app.mod, t, d)) return;
    // a name the writer typed no longer follows the title
    if (d !== t.key) { renameElement(app.mod, t, d); if ('autoKey' in t) t.autoKey = false; }
    draft = null; target = null;
  }
</script>

<label class="box keybox"><span>Internal name</span>
  <input value={draft ?? el.key} spellcheck="false" oninput={e => { draft = (e.target as HTMLInputElement).value; target = el; }} onchange={done} />
  {#if bad}<small class="bad">{bad} It stays “{el.key}” until then.</small>
  {:else}<small>{hint}</small>{/if}</label>

<style>
  small.bad { color: var(--bad); }
</style>
