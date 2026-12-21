<script lang="ts">
  // "When and where" for a story fragment (a conversation, a decision): the moment in the turn schedule it comes up,
  // its place on the map and the rule that must hold. Shared by every form that places something in the story.
  import type { Snippet } from 'svelte';
  import RuleEditor from './RuleEditor.svelte';
  import Typeahead from './Typeahead.svelte';
  import { app } from '../lib/state.svelte.ts';
  import { scheduleOf } from '../lib/gameindex.ts';
  import { hasOrder, newOrder, type Anchor, type Order } from '../lib/model.ts';
  import { typeById } from '../lib/types/index.ts';
  import { sources } from '../lib/types/schema.ts';
  import { TNL } from '../lib/kinds.ts';
  import { modTurnSteps, parseTurnAnchor } from '../lib/types/turn.ts';
  /** A place of each story's map, for the picker's example. */
  const EXAMPLE_PLACE: Record<string, string> = { StoryPack_Rizia: 'Porte Drazon', StoryPack_Main: 'Lachaven', [TNL]: 'Old Town' };

  let { placement = $bindable(), token = $bindable(), condition = $bindable(), order = $bindable(), canOrder = false, self, n = 1, word = 'conversation', openedBy = '', extra }: {
    placement: Anchor | null; token: string; condition: string;
    /** Its order within its step (kit/SceneOrder.json); left out where it can't have one. */
    order?: Order | null;
    /** Shows the "in its step" rows (for conversations and placeable items). */
    canOrder?: boolean;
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
    for (const c of app.mod.conversations) {
      if (c.key !== self && c.placement?.fragment) out.push({ value: c.key, label: c.title, detail: 'Your conversation' });
      for (const r of c.repeats ?? []) if (r.key !== self && r.placement?.fragment) out.push({ value: r.key, label: r.title, detail: 'Your conversation' });
    }
    for (const i of app.mod.items) if (i.key !== self && typeById(i.type)?.placeable && i.placement?.fragment) out.push({ value: i.key, label: i.title, detail: `Your ${typeById(i.type)!.label}` });
    // The steps of the mod's new turns (types/turn.ts): "at the same time as" one is in that step.
    for (const t of modTurnSteps(app.mod)) out.push({ value: t.value, label: t.label, detail: t.detail });
    return out;
  });
  const when = $derived(placement?.fragment ? events.find(e => e.value === placement!.fragment)?.detail : undefined);
  /** The scenes of the same step first (when it is placed "at the same time as" a game scene), then every other. */
  const sameStep = $derived.by(() => {
    const step = placement?.mode === 'with' ? when : undefined;
    const mine = (o: { value: string }) => o.value === placement?.fragment;
    const near = step ? events.filter(e => e.detail === step || mine(e) || (e.detail.startsWith('Your') && placedWith(e.value))) : [];
    return [...near, ...events.filter(e => !near.includes(e))];
  });
  function placedWith(key: string) {
    const a = app.mod.conversations.find(c => c.key === key)?.placement ?? app.mod.conversations.flatMap(c => c.repeats ?? []).find(r => r.key === key)?.placement ?? app.mod.items.find(i => i.key === key)?.placement;
    return !!a && a.mode === 'with' && a.fragment === placement?.fragment;
  }
  const ordered = $derived(hasOrder(order));
  /** A list of scene names edited as rows: the last, empty row adds one; emptying a row takes it out. */
  function setAt(list: string[], i: number, v: string) {
    if (i >= list.length) { if (v.trim()) list.push(v); }
    else if (!v.trim()) list.splice(i, 1);
    else list[i] = v;
  }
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
      {#if when && placement?.mode !== 'with'}<small>Your {word} gets a new step of its own, {placement?.mode === 'before' ? 'just before' : 'just after'} that one.</small>
      {:else if placement?.mode === 'with' && parseTurnAnchor(placement.fragment)}<small>In that step of your new turn.</small>{/if}
    </div>
  </div>
  <div class="srow">
    <span class="slab"><i aria-hidden="true">{n + 1}.</i>On the map at</span>
    <div class="sctl"><div class="grow"><Typeahead bind:value={token} options={places} placeholder="Pick a place, e.g. {EXAMPLE_PLACE[app.mod.pack] ?? places[0]?.label ?? 'a city'}" /></div>
      <small>{app.mod.pack === TNL ? 'A place, a country or an event of the map.' : 'A city, country or event of the map. Buildings are in their city'}{app.mod.pack === 'StoryPack_Rizia' ? ': the palace, Palas Rezna, is in Porte Drazon.' : app.mod.pack === TNL ? '' : '.'}</small></div>
  </div>
  {@render extra?.(n + 2)}
  <details class="cond">
    <summary><i aria-hidden="true">{n + (extra ? 3 : 2)}.</i>Only available if… {condition ? '(has a rule)' : ''}</summary>
    <div class="inner">
      <p class="hint">If this rule is false when its step comes, the {word} doesn’t appear at all.</p>
      <RuleEditor bind:value={condition} empty="Always available" />
    </div>
  </details>
  {#if canOrder}
    <details class="cond" open={ordered} ontoggle={e => { if (e.currentTarget.open && !order) order = newOrder(); }}>
      <summary><i aria-hidden="true">{n + (extra ? 4 : 3)}.</i>In its step… {ordered ? '(has an order)' : ''}</summary>
      <div class="inner">
        <p class="hint">A step can hold several scenes, and the player opens them in any order. Here the {word} can wait for another scene, make another scene wait for it, or keep the player from the war table until it is done. The turn never ends before it is done: as with the game’s own scenes, the end-turn button waits until every scene of your mod that has come up is done.</p>
        {#if order}
          {@const o = order}
          {#each [['after', 'Opens only after', 'Optional: a scene of the same step', 'and after'], ['before', 'Comes before', 'Optional: a scene that waits for this one', 'and before']] as [k, label, hint, more]}
            {@const list = o[k as 'after' | 'before']}
            <div class="srow">
              <span class="slab">{label}</span>
              <div class="sctl names">
                {#each [...list, ''] as name, i (i)}
                  <div class="grow"><Typeahead bind:value={() => name, v => setAt(list, i, v)} options={sameStep.filter(e => e.value !== self)} placeholder={i === 0 ? hint : `Optional: ${more} another scene`} /></div>
                {/each}
              </div>
            </div>
          {/each}
          <label class="chk"><input type="checkbox" bind:checked={order.blocksWar} /> The war table waits until it is done</label>
        {/if}
      </div>
    </details>
  {/if}
</div>

<style>
  .cond > summary { display: flex; align-items: center; padding: .7rem .7rem; font: 700 .82rem/1.2 var(--caps); color: var(--form); transition: background-color .15s; }
  .cond > summary i { font-style: normal; margin-right: .35rem; }
  .cond > summary:hover { background: color-mix(in srgb, var(--accent) 6%, transparent); }
  .cond .inner { padding: .2rem .9rem .9rem; border-top: 1px dashed var(--rule-2); animation: open .25s var(--ease); }
  @keyframes open { from { opacity: 0; transform: translateY(-4px); } }
  .chk { display: flex; gap: .5rem; align-items: center; margin: .45rem 0 0; font-size: .92rem; }
  .hint { color: var(--muted); font-size: .88rem; margin: .1rem 0 .4rem; }
  .names { flex-flow: column nowrap; align-items: stretch; gap: .35rem; }
</style>
