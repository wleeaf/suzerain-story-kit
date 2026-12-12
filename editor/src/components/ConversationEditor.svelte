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
  <header class="head">
    <p class="eyebrow">Conversation</p>
    <input class="title" value={conv.title} oninput={e => setTitle((e.target as HTMLInputElement).value)} placeholder="Title of the conversation" aria-label="Title of the conversation" />
    <input class="subtitle" bind:value={conv.subtitle} placeholder="A short line under the title, e.g. a place: Palas Rezna" aria-label="Subtitle" />
  </header>

  <section class="card where">
    <h3><span class="ico" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M10 18s-6-5.4-6-10a6 6 0 0 1 12 0c0 4.6-6 10-6 10z" fill="none" stroke="currentColor" stroke-width="1.6" /><circle cx="10" cy="8" r="2.2" fill="currentColor" /></svg></span>When and where</h3>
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
    <details class="cond">
      <summary>Only available if… {conv.condition ? '(has a rule)' : ''}</summary>
      <div class="inner">
        <p class="hint">If this rule is false when its step comes, the conversation doesn’t appear at all.</p>
        <RuleEditor bind:value={conv.condition} empty="Always available" />
      </div>
    </details>
  </section>

  <div class="script">
    <h3><span class="ico" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M4 3.5h12M4 8h12M4 12.5h8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" /><path d="M14 12l3 2.5-3 2.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg></span>What happens</h3>
    <p class="hint top">Steps play from top to bottom. Use <b>Play</b> on the right to try it.</p>
  </div>
  <BlockList bind:blocks={conv.body} />

  <details class="adv" bind:open={advanced}>
    <summary>Advanced</summary>
    <div class="inner">
      <div class="field"><span>When it starts, change memory</span><ChangeEditor bind:value={conv.onBegin} /></div>
      <div class="field"><span>When it ends, change memory</span><ChangeEditor bind:value={conv.onEnd} /></div>
      <label class="field"><span>Internal name</span>
        <input class="mono" value={conv.key} spellcheck="false" oninput={e => { conv.key = (e.target as HTMLInputElement).value; conv.autoKey = false; }} />
        <small>The game uses this name to find the conversation. It follows the title until you change it here, and it must be unique.</small></label>
    </div>
  </details>
</article>

<style>
  .conv { max-width: 54rem; margin: 0 auto; }
  .eyebrow { font-family: var(--mono); font-size: .7rem; font-weight: 600; letter-spacing: .18em; text-transform: uppercase; color: var(--red); margin: .2rem 0 .1rem; }
  .title {
    font-family: var(--display); font-size: clamp(1.8rem, 3vw, 2.35rem); font-weight: 640; letter-spacing: -.015em; line-height: 1.15;
    border: none; background: transparent; box-shadow: none; padding: .15rem 0 .2rem; border-bottom: 2px solid transparent; border-radius: 0;
  }
  .title:hover:not(:focus) { border-bottom-color: #cbbb9c; border-bottom-style: dashed; }
  .title:focus { background: transparent; box-shadow: none; border-bottom-color: var(--red); }
  .subtitle { font-family: var(--serif); font-style: italic; font-size: 1.08rem; border: none; background: transparent; box-shadow: none; padding: .1rem 0 .3rem; color: var(--ink-2); border-radius: 0; border-bottom: 1px solid transparent; }
  .subtitle:hover:not(:focus) { border-bottom: 1px dashed #cbbb9c; }
  .subtitle:focus { background: transparent; box-shadow: none; border-bottom-color: var(--brass); }
  .head { padding-bottom: .4rem; margin-bottom: 1.2rem; border-bottom: 1px solid #d5c7a9; position: relative; }
  .head::after { content: ""; position: absolute; left: 0; right: 0; bottom: -4px; height: 1px; background: #d5c7a9; }

  h3 { display: flex; align-items: center; gap: .6rem; }
  .ico { display: grid; place-items: center; width: 1.9rem; height: 1.9rem; border-radius: 8px; background: var(--ink); color: var(--brass-2); flex: none; }
  .ico svg { width: 1.05rem; height: 1.05rem; }
  .where { margin: 0 0 1.8rem; padding: 1.2rem 1.4rem 1.1rem; }
  .where h3 { margin: 0 0 .9rem; }
  .sentence { display: flex; align-items: flex-start; gap: .6rem .7rem; margin: .65rem 0; flex-wrap: wrap; }
  .sentence > span { min-width: 7rem; font-weight: 600; font-size: .92rem; color: var(--ink-2); padding-top: .58rem; }
  .sentence select { width: auto; }
  .sentence > small { flex-basis: 100%; padding-left: 7.7rem; margin-top: -.3rem; }
  .grow { flex: 1; min-width: 15rem; }
  .hint { color: var(--muted); font-size: .86rem; margin: -.2rem 0 .5rem 7.7rem; }
  .hint.top { margin: 0 0 1rem; }
  details { margin-top: .9rem; }
  summary { color: var(--navy); font-weight: 600; font-size: .93rem; padding: .35rem .5rem; margin: 0 -.5rem; border-radius: 7px; display: inline-flex; align-items: center; transition: background-color .15s; }
  summary:hover { background: #24425f12; }
  .cond { border-top: 1px dashed var(--line-2); padding-top: .6rem; }
  .inner { padding: .6rem 0 .2rem; animation: open .25s var(--ease); }
  @keyframes open { from { opacity: 0; transform: translateY(-4px); } }
  details .hint { margin-left: 0; }
  .script { margin-top: .4rem; }
  .script h3 { margin: 0 0 .25rem; font-size: 1.35rem; }
  .script .hint.top { margin-left: 2.5rem; }
  .adv { margin-top: 2.4rem; border-top: 1px solid var(--line-2); padding-top: .9rem; }
  .adv .inner { background: #fffcf5; border: 1px solid var(--line); border-radius: 10px; padding: 1.1rem 1.2rem .3rem; margin-top: .6rem; }
  .mono { font-family: var(--mono); font-size: .88rem; }
  @media (max-width: 760px) { .hint { margin-left: 0; } .sentence > span { min-width: 100%; padding-top: 0; } .sentence > small { padding-left: 0; } .script .hint.top { margin-left: 0; } }
</style>
