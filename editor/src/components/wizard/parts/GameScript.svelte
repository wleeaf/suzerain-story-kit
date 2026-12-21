<script lang="ts">
  import { callLabel } from '../../../lib/convtable.ts';
  // One of the game's conversations as a script to pick from: its lines and the player's answers in order, in parts
  // (lib/script.ts), with a box to find a line by its words. Clicking a line (or an answer)
  // picks it. `can` limits what can be picked (the answers of a menu, say); the rest is shown, dimmed.
  import { app } from '../../../lib/state.svelte.ts';
  import { dxConversation, dxGraph, type DxFile } from '../../../lib/dialogue.ts';
  import { scriptRows, type Row } from '../../../lib/script.ts';
  import { describeCondition } from '../../../lib/rules.ts';
  import { friendly } from '../../../lib/vars.svelte.ts';
  import { modCharacters } from '../../../lib/ids.ts';

  let { dx, conversation, picked = $bindable(), can = () => true, label = 'Script' }: {
    dx: DxFile; conversation: string; picked: string; can?: (r: Row) => boolean; label?: string;
  } = $props();
  const conv = $derived(dxConversation(dx, conversation));
  const rows = $derived(conv?.root ? scriptRows(dxGraph(dx, conv), 20000) : []);
  const names = $derived(new Map([...(app.index?.entities.CharacterData ?? []), ...modCharacters(app.mod)].map(c => [c.id, c.player ? 'You' : (c.title || c.name)])));
  let find = $state(''), count = $state(200);
  const shown = $derived.by(() => {
    const q = find.trim().toLowerCase();
    const all = rows.map((r, i) => ({ r, i }));
    return q ? all.filter(({ r }) => `${r.text ?? ''} ${r.menu ?? ''}`.toLowerCase().includes(q)) : all;
  });
  // an answer shows the words on its button; a line what is said
  const said = (r: Row) => (r.kind === 'option' && r.menu?.trim() ? r.menu : r.text ?? '');
</script>

<label class="find"><span class="sr">Find a line</span><input type="search" bind:value={find} placeholder="Find a line by its words" /></label>
<ol class="script" aria-label={label}>
  {#each shown.slice(0, count) as { r, i } (i)}
    <li style="--d:{Math.min(r.depth, 10)}">
      {#if (r.kind === 'line' || r.kind === 'option') && r.id}
        <button class="ln" class:on={picked === r.id} class:opt={r.kind === 'option'} disabled={!can(r)} aria-pressed={picked === r.id} onclick={() => (picked = r.id)}>
          <span class="no">{r.no}</span><span class="who">{r.kind === 'option' ? 'You' : names.get(r.speaker ?? '') ?? '—'}</span><span class="t">{said(r)}</span>
        </button>
      {:else if r.kind === 'menu'}<span class="meta">The player chooses:</span>
      {:else if r.kind === 'if'}<span class="meta">Only if {describeCondition(r.code ?? '', friendly, callLabel)}</span>
      {:else if r.kind === 'else'}<span class="meta">Otherwise</span>
      {:else if r.kind === 'end'}<span class="meta">The conversation ends.</span>
      {:else if r.kind === 'goto'}<span class="meta">{r.part ? `→ Part ${r.part}` : '→ the same answer as above'}</span>
      {:else if r.kind === 'part'}<span class="meta part">Part {r.part}</span>
      {/if}
    </li>
  {/each}
</ol>
{#if shown.length > count}<button class="small" onclick={() => (count += 200)}>Show more ({shown.length - count} left)</button>{/if}
{#if !rows.length}<p class="none">The game has no lines for this one.</p>{/if}

<style>
  .find { display: block; margin: 0 0 8px; }
  .find input { width: 100%; box-sizing: border-box; }
  .script { list-style: none; margin: 0 0 8px; padding: 4px 0; max-height: 19rem; overflow: auto; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); }
  .script li { padding-left: calc(var(--d) * 14px); }
  .ln { all: unset; box-sizing: border-box; display: grid; grid-template-columns: 2rem 6.5rem 1fr; gap: 8px; width: 100%; padding: 4px 8px; cursor: pointer; line-height: 1.4; }
  .ln:hover:not(:disabled) { background: var(--hover); }
  .ln:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  .ln:disabled { cursor: default; opacity: .5; }
  .ln.on, .ln.on:hover:not(:disabled) { background: var(--accent-soft); box-shadow: inset 3px 0 0 var(--accent); }
  .no { color: var(--faint); text-align: right; font-size: .85rem; padding-top: 1px; }
  .who { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .opt .who { color: var(--accent-2); }
  .t { min-width: 0; overflow-wrap: anywhere; }
  .meta { display: block; padding: 3px 8px 3px calc(2rem + 16px); color: var(--muted); font-size: .9rem; font-style: italic; }
  .meta.part { font-style: normal; font-weight: 600; color: var(--text-2); padding-top: 10px; border-top: 1px solid var(--line-2); margin-top: 4px; }
  .none { color: var(--muted); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  @media (max-width: 600px) { .ln { grid-template-columns: 1.6rem 1fr; } .ln .t { grid-column: 2; } .meta { padding-left: calc(1.6rem + 16px); } }
</style>
