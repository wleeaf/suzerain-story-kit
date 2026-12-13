<script lang="ts">
  // "When and where" for a story fragment (a conversation, a decision): the moment in the turn schedule it comes up,
  // its place on the map and the rule that must hold. Shared by every form that places something in the story.
  import type { Snippet } from 'svelte';
  import RuleEditor from './RuleEditor.svelte';
  import Typeahead from './Typeahead.svelte';
  import { app } from '../lib/state.svelte.ts';
  import { scheduleOf } from '../lib/gameindex.ts';
  import type { Anchor } from '../lib/model.ts';
  import { typeById } from '../lib/types/index.ts';
  import { sources } from '../lib/types/schema.ts';

  let { placement = $bindable(), token = $bindable(), condition = $bindable(), self, n = 1, word = 'conversation', openedBy = '', extra }: {
    placement: Anchor | null; token: string; condition: string;
    /** The internal name of what is being placed, left out of the list of moments. */
    self: string;
    /** The number of the first row. */
    n?: number;
    word?: string;
    /** A line on how it can come up without being placed. */
    openedBy?: string;
    /** One more row after the map place (the conversation's kind), given its number. */
    extra?: Snippet<[number]>;
  } = $props();

  const titles = $derived.by(() => {
    const m = new Map<string, string>();
    for (const list of Object.values(app.index?.entities ?? {})) for (const e of list) if (e.title) m.set(e.name, e.title);
    return m;
  });
  const places = $derived(sources.places(app.index, app.mod));
  const events = $derived.by(() => {
    const s = app.index && scheduleOf(app.index, app.mod.pack);
    const out: { value: string; label: string; detail: string }[] = [];
    s?.Turns.forEach((t, ti) => t.Steps.forEach((st, si) => st.Fragments.forEach(f =>
      out.push({ value: f, label: titles.get(f) ?? f.replace(/_/g, ' '), detail: `Turn ${ti + 1}, step ${si + 1}` }))));
    for (const c of app.mod.conversations) if (c.key !== self && c.placement?.fragment) out.push({ value: c.key, label: c.title, detail: 'Your conversation' });
    for (const i of app.mod.items) if (i.key !== self && typeById(i.type)?.placeable && i.placement?.fragment) out.push({ value: i.key, label: i.title, detail: `Your ${typeById(i.type)!.label}` });
    return out;
  });
  const when = $derived(placement?.fragment ? events.find(e => e.value === placement!.fragment)?.detail : undefined);
  const uid = $props.id();
</script>

<div class="srows">
  <div class="srow">
    <span class="slab" id="{uid}-opens"><i aria-hidden="true">{n}.</i>It opens</span>
    <div class="sctl">
      {#if placement}
        <select class="mode" aria-labelledby="{uid}-opens" bind:value={placement.mode}>
          <option value="with">at the same time as</option><option value="before">right before</option><option value="after">right after</option>
        </select>
        <div class="grow"><Typeahead bind:value={placement.fragment} options={events} placeholder="Pick one of the game’s events" /></div>
        {#if openedBy}<button class="ghost small" onclick={() => (placement = null)}>Don’t place it</button>{/if}
      {:else}
        <button class="primary small" onclick={() => (placement = { mode: 'with', fragment: '' })}>Choose when</button>
        {#if openedBy}<small>{openedBy}</small>{/if}
      {/if}
      {#if when && placement?.mode !== 'with'}<small>Your {word} gets a new step of its own, {placement?.mode === 'before' ? 'just before' : 'just after'} that one.</small>{/if}
    </div>
  </div>
  <div class="srow">
    <span class="slab"><i aria-hidden="true">{n + 1}.</i>On the map at</span>
    <div class="sctl"><div class="grow"><Typeahead bind:value={token} options={places} placeholder="Pick a place, e.g. Porte Drazon" /></div></div>
  </div>
  {@render extra?.(n + 2)}
  <details class="cond">
    <summary><i aria-hidden="true">{n + (extra ? 3 : 2)}.</i>Only available if… {condition ? '(has a rule)' : ''}</summary>
    <div class="inner">
      <p class="hint">If this rule is false when its step comes, the {word} doesn’t appear at all.</p>
      <RuleEditor bind:value={condition} empty="Always available" />
    </div>
  </details>
</div>

<style>
  .cond > summary { display: flex; align-items: center; padding: .7rem .7rem; font: 700 .8rem/1.2 var(--caps); letter-spacing: .1em; text-transform: uppercase; color: var(--form); transition: background-color .15s; }
  .cond > summary i { font-style: normal; margin-right: .35rem; }
  .cond > summary:hover { background: #16625b0f; }
  .cond .inner { padding: .2rem .9rem .9rem; border-top: 1px dashed var(--rule-2); animation: open .25s var(--ease); }
  @keyframes open { from { opacity: 0; transform: translateY(-4px); } }
  .hint { color: var(--muted); font-size: .88rem; margin: .1rem 0 .4rem; }
</style>
