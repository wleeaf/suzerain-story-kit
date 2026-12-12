<script lang="ts">
  import BlockList from './BlockList.svelte';
  import RuleEditor from './RuleEditor.svelte';
  import ChangeEditor from './ChangeEditor.svelte';
  import Typeahead from './Typeahead.svelte';
  import { type Conversation, keyFor } from '../lib/model.ts';
  import { app } from '../lib/state.svelte.ts';
  import { scheduleOf } from '../lib/gameindex.ts';

  let { conv = $bindable() }: { conv: Conversation } = $props();

  const KINDS: [string, string][] = [
    ['Personal', 'Personal'], ['Administration', 'Government business'], ['ForeignPolicyAndTrade', 'Foreign policy and trade'],
    ['SecurityAndOrder', 'Security and order'], ['EconomyAndTax', 'Economy and taxes'],
    ['PublicServicesAndWelfare', 'Public services and welfare'], ['InfrastructureAndTransportation', 'Infrastructure and transport'],
  ];
  const titles = $derived.by(() => {
    const m = new Map<string, string>();
    for (const list of Object.values(app.index?.entities ?? {})) for (const e of list) if (e.title) m.set(e.name, e.title);
    return m;
  });
  const places = $derived((app.index?.entities.MapTokenData ?? [])
    .filter(t => !t.packs || t.packs.includes(app.mod.pack))
    .map(t => ({ value: t.name, label: t.title ?? t.name, detail: t.path?.split('/').slice(1).join(' › ') })));
  const events = $derived.by(() => {
    const s = app.index && scheduleOf(app.index, app.mod.pack);
    const out: { value: string; label: string; detail: string }[] = [];
    s?.Turns.forEach((t, ti) => t.Steps.forEach((st, si) => st.Fragments.forEach(f =>
      out.push({ value: f, label: titles.get(f) ?? f.replace(/_/g, ' '), detail: `Turn ${ti + 1}, step ${si + 1}` }))));
    for (const c of app.mod.conversations) if (c !== conv && c.placement?.fragment) out.push({ value: c.key, label: c.title, detail: 'Your conversation' });
    return out;
  });
  const when = $derived(conv.placement?.fragment ? events.find(e => e.value === conv.placement!.fragment)?.detail : undefined);
  const placeName = $derived(places.find(p => p.value === conv.token)?.label);

  function setTitle(t: string) {
    conv.title = t;
    if (conv.autoKey !== false) conv.key = keyFor(app.mod, t);
  }
  let advanced = $state(false);
</script>

<article class="conv">
  <input class="title" value={conv.title} oninput={e => setTitle((e.target as HTMLInputElement).value)} placeholder="Title of the conversation" />
  <input class="subtitle" bind:value={conv.subtitle} placeholder="A short line under the title, e.g. a place: Palas Rezna" />

  <section class="card where">
    <h3>When and where</h3>
    <div class="sentence">
      <span>It opens</span>
      {#if conv.placement}
        <select bind:value={conv.placement.mode}>
          <option value="with">at the same time as</option><option value="before">right before</option><option value="after">right after</option>
        </select>
        <div class="grow"><Typeahead bind:value={conv.placement.fragment} options={events} placeholder="Pick one of the game’s events" /></div>
      {:else}
        <button class="primary small" onclick={() => (conv.placement = { mode: 'with', fragment: '' })}>Choose when</button>
      {/if}
    </div>
    {#if when && conv.placement?.mode !== 'with'}<p class="hint">Your conversation gets a new step of its own, {conv.placement?.mode === 'before' ? 'just before' : 'just after'} that one.</p>{/if}
    <div class="sentence">
      <span>On the map at</span>
      <div class="grow"><Typeahead bind:value={conv.token} options={places} placeholder="Pick a place, e.g. Porte Drazon" /></div>
    </div>
    <div class="sentence">
      <span>Kind</span>
      <select class="kind" bind:value={conv.type}>{#each KINDS as [v, l]}<option value={v}>{l}</option>{/each}</select>
      <small class="muted">Sets the icon and the colour on the map.</small>
    </div>
    <details>
      <summary>Only available if… {conv.condition ? '(has a rule)' : ''}</summary>
      <p class="hint">If this rule is false when its step comes, the conversation doesn’t appear at all.</p>
      <RuleEditor bind:value={conv.condition} empty="Always available" />
    </details>
  </section>

  <h3 class="script">What happens</h3>
  <p class="hint top">Steps play from top to bottom. Use <b>Play</b> on the right to try it.</p>
  <BlockList bind:blocks={conv.body} />

  <details class="adv" bind:open={advanced}>
    <summary>Advanced</summary>
    <div class="field"><span>When it starts, change memory</span><ChangeEditor bind:value={conv.onBegin} /></div>
    <div class="field"><span>When it ends, change memory</span><ChangeEditor bind:value={conv.onEnd} /></div>
    <label class="field"><span>Internal name</span>
      <input class="mono" value={conv.key} spellcheck="false" oninput={e => { conv.key = (e.target as HTMLInputElement).value; conv.autoKey = false; }} />
      <small>The game uses this name to find the conversation. It follows the title until you change it here, and it must be unique.</small></label>
  </details>
</article>

<style>
  .conv { max-width: 54rem; }
  .title { font-family: var(--serif); font-size: 1.9rem; font-weight: 600; border: none; background: transparent; padding: .2rem 0; border-bottom: 2px solid transparent; border-radius: 0; }
  .title:focus { outline: none; border-bottom-color: var(--red); }
  .subtitle { border: none; background: transparent; padding: .1rem 0 .6rem; color: var(--ink-2); border-radius: 0; }
  .subtitle:focus { outline: none; }
  .where { margin: .8rem 0 1.4rem; }
  .where h3 { margin-top: 0; }
  .sentence { display: flex; align-items: center; gap: .6rem; margin: .55rem 0; flex-wrap: wrap; }
  .sentence > span { min-width: 6.5rem; font-weight: 500; }
  .sentence select { width: auto; }
  .grow { flex: 1; min-width: 16rem; }
  .hint { color: var(--muted); font-size: .88rem; margin: .1rem 0 .4rem 7.1rem; }
  .hint.top { margin: 0 0 .7rem; }
  details { margin-top: .7rem; }
  summary { cursor: pointer; color: var(--navy); font-weight: 500; }
  details .hint { margin-left: 0; }
  .script { margin-top: 1.6rem; }
  .adv { margin-top: 2rem; border-top: 1px solid var(--line); padding-top: .8rem; }
  .adv[open] summary { margin-bottom: .8rem; }
  .mono { font-family: var(--mono); font-size: .9rem; }
</style>
