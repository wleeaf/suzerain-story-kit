<script lang="ts">
  // The councillors' reactions to a decree: one row per councillor of the story, each approving, neutral or
  // disapproving, optionally only while a rule holds (with what they think otherwise).
  import RuleEditor from './RuleEditor.svelte';
  import { app } from '../lib/state.svelte.ts';
  import { APPROVALS, councillors } from '../lib/types/schema.ts';
  import type { Reaction } from '../lib/types/decree.ts';

  let { reactions = $bindable() }: { reactions: Reaction[] } = $props();
  const people = $derived(councillors(app.index, app.mod.pack));
  const roles = $derived(new Map((app.index?.entities.CharacterData ?? []).map(c => [c.name, c.characterTitle ?? ''])));
  const rowOf = (name: string) => reactions.find(r => r.councillor === name);
  /** The row of a councillor, made when first changed (an untouched councillor is neutral). */
  function row(name: string): Reaction {
    let r = rowOf(name);
    if (!r) { reactions.push({ councillor: name, approval: 0, rule: '', otherwise: 0 }); r = reactions.at(-1)!; }
    return r;
  }
  let open = $state<Record<string, boolean>>({});
  const tone = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : 'flat');
</script>

{#if !app.index}
  <p class="none">Connect your game to see the councillors.</p>
{:else if people.length === 0}
  <p class="none">This story has no councillors who react to decrees.</p>
{:else}
  <ul class="council">
    {#each people as c (c.name)}
      {@const r = rowOf(c.name)}
      <li class={tone(r?.approval ?? 0)}>
        <div class="who"><b>{c.character}</b>{#if roles.get(c.character)}<small>{roles.get(c.character)}</small>{/if}</div>
        <select aria-label="How {c.character} reacts" value={String(r?.approval ?? 0)} onchange={e => (row(c.name).approval = Number((e.target as HTMLSelectElement).value))}>
          {#each APPROVALS as [v, l]}<option value={v}>{l}</option>{/each}
        </select>
        <button class="ghost small" aria-expanded={!!open[c.name] || !!r?.rule} onclick={() => (open[c.name] = !(open[c.name] || !!r?.rule))}>
          {r?.rule ? 'Only if… (has a rule)' : 'Only if…'}</button>
        {#if open[c.name] || r?.rule}
          <div class="cond">
            <RuleEditor bind:value={() => r?.rule ?? '', v => (row(c.name).rule = v)} empty="Always" />
            {#if r?.rule}
              <label class="other">Otherwise
                <select value={String(r.otherwise)} onchange={e => (row(c.name).otherwise = Number((e.target as HTMLSelectElement).value))}>
                  {#each APPROVALS as [v, l]}<option value={v}>{l.toLowerCase()}</option>{/each}
                </select></label>
            {/if}
          </div>
        {/if}
      </li>
    {/each}
  </ul>
{/if}

<style>
  .none { margin: 0; color: var(--muted); font: italic 400 .95rem/1.4 var(--type); }
  .council { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: 1fr; border-top: 1px dashed var(--rule-2); container-type: inline-size; }
  li { display: grid; grid-template-columns: minmax(9rem, 1fr) auto auto; align-items: center; gap: .4rem .6rem; padding: .4rem .3rem .4rem .7rem; border-bottom: 1px dashed var(--rule-2); border-left: 4px solid var(--rule-2); transition: background-color .15s; }
  li:hover, li:focus-within { background: #ffffffa8; }
  li.up { border-left-color: var(--good); }
  li.down { border-left-color: var(--bad); }
  .who { display: flex; flex-direction: column; min-width: 0; }
  .who b { font: 700 .98rem/1.25 var(--type); color: var(--typed); }
  .who small { color: var(--muted); font-size: .78rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  select { width: auto; }
  .cond { grid-column: 1 / -1; padding: .2rem 0 .3rem; display: flex; flex-direction: column; gap: .4rem; }
  .other { display: flex; align-items: center; gap: .5rem; font: 700 .78rem/1.2 var(--caps); letter-spacing: .08em; text-transform: uppercase; color: var(--form); }
  .other select { text-transform: none; letter-spacing: 0; }
  @container (max-width: 30rem) { li { grid-template-columns: 1fr auto; } li > button { grid-column: 1 / -1; justify-self: start; } }
</style>
