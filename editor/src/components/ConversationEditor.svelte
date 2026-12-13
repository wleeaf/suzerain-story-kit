<script lang="ts">
  import BlockList from './BlockList.svelte';
  import RuleEditor from './RuleEditor.svelte';
  import ChangeEditor from './ChangeEditor.svelte';
  import Typeahead from './Typeahead.svelte';
  import { type Conversation, keyFor } from '../lib/model.ts';
  import { app } from '../lib/state.svelte.ts';
  import { scheduleOf } from '../lib/gameindex.ts';
  import DocHead from './DocHead.svelte';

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
    if (conv.autoKey === false) return;
    // the internal name follows the title, kept unique (two conversations may share a title)
    const base = keyFor(app.mod, t);
    let key = base, n = 2;
    while (app.mod.conversations.some(o => o !== conv && o.key === key)) key = base + n++;
    conv.key = key;
  }
  let advanced = $state(false);
  const uid = $props.id();
</script>

<article class="conv">
  <DocHead no="3" label="Conversation record" />
  <header class="head boxes">
    <label class="box titlebox"><span>1. Title of the conversation</span>
      <input class="title" value={conv.title} oninput={e => setTitle((e.target as HTMLInputElement).value)} placeholder="Title of the conversation" aria-label="Title of the conversation" /></label>
    <label class="box"><span>2. Subtitle · shown under the title</span>
      <input class="subtitle" bind:value={conv.subtitle} placeholder="A short line under the title, e.g. a place: Palas Rezna" aria-label="Subtitle" /></label>
  </header>

  <section class="where">
    <h3 class="part"><span class="pn" aria-hidden="true">Part A</span>When and where</h3>
    <div class="grid">
      <div class="sentence">
        <span class="lab" id="{uid}-opens"><i aria-hidden="true">3.</i>It opens</span>
        <div class="ctl">
          {#if conv.placement}
            <select class="mode" aria-labelledby="{uid}-opens" bind:value={conv.placement.mode}>
              <option value="with">at the same time as</option><option value="before">right before</option><option value="after">right after</option>
            </select>
            <div class="grow"><Typeahead bind:value={conv.placement.fragment} options={events} placeholder="Pick one of the game’s events" /></div>
          {:else}
            <button class="primary small" onclick={() => (conv.placement = { mode: 'with', fragment: '' })}>Choose when</button>
          {/if}
          {#if when && conv.placement?.mode !== 'with'}<p class="hint full">Your conversation gets a new step of its own, {conv.placement?.mode === 'before' ? 'just before' : 'just after'} that one.</p>{/if}
        </div>
      </div>
      <div class="sentence">
        <span class="lab"><i aria-hidden="true">4.</i>On the map at</span>
        <div class="ctl"><div class="grow"><Typeahead bind:value={conv.token} options={places} placeholder="Pick a place, e.g. Porte Drazon" /></div></div>
      </div>
      <div class="sentence">
        <span class="lab" id="{uid}-kind"><i aria-hidden="true">5.</i>Kind</span>
        <div class="ctl">
          <select class="kind" aria-labelledby="{uid}-kind" bind:value={conv.type}>{#each KINDS as [v, l]}<option value={v}>{l}</option>{/each}</select>
          <small class="muted">Sets the icon and the colour on the map.</small>
        </div>
      </div>
      <details class="cond">
        <summary><i aria-hidden="true">6.</i>Only available if… {conv.condition ? '(has a rule)' : ''}</summary>
        <div class="inner">
          <p class="hint">If this rule is false when its step comes, the conversation doesn’t appear at all.</p>
          <RuleEditor bind:value={conv.condition} empty="Always available" />
        </div>
      </details>
    </div>
  </section>

  <div class="script">
    <h3 class="part"><span class="pn" aria-hidden="true">Part B</span>What happens</h3>
    <p class="hint top">Steps play from top to bottom. Use <b>Play</b> on the right to try it.</p>
  </div>
  <BlockList bind:blocks={conv.body} />

  <details class="adv" bind:open={advanced}>
    <summary><span class="pn" aria-hidden="true">Part C</span>Advanced</summary>
    <div class="inner">
      <div class="field"><span>When it starts, change memory</span><ChangeEditor bind:value={conv.onBegin} /></div>
      <div class="field"><span>When it ends, change memory</span><ChangeEditor bind:value={conv.onEnd} /></div>
      <label class="box"><span>Internal name</span>
        <input value={conv.key} spellcheck="false" oninput={e => { conv.key = (e.target as HTMLInputElement).value; conv.autoKey = false; }} />
        <small>The game uses this name to find the conversation. It follows the title until you change it here, and it must be unique.</small></label>
    </div>
  </details>
</article>

<style>
  .conv { max-width: 56rem; margin: 0 auto; }
  .head { grid-template-columns: 1fr; margin-bottom: 2rem; }
  .titlebox { padding-top: 1.45rem; }
  .title { font: 700 clamp(1.5rem, 2.6vw, 2.1rem)/1.2 var(--type) !important; letter-spacing: -.01em; }
  .subtitle { font-size: 1.02rem; }

  h3.part { display: flex; align-items: baseline; gap: .8rem; margin: 0 0 .9rem; padding-bottom: .35rem; border-bottom: 2px solid var(--form);
            font: 800 1.6rem/1 var(--display); text-transform: uppercase; letter-spacing: .02em; color: var(--form-2); }
  .pn { font: 700 .78rem/1 var(--caps); letter-spacing: .16em; color: var(--c-white); background: var(--form); padding: .28rem .45rem .22rem; translate: 0 -.2rem; text-transform: uppercase; }
  .where { margin: 0 0 2.2rem; }
  .grid { border: 1px solid var(--rule); background: #ffffff59; }
  .sentence { display: grid; grid-template-columns: 10rem minmax(0, 1fr); border-bottom: 1px solid var(--rule-2); }
  .lab { padding: .7rem .7rem; font: 700 .8rem/1.2 var(--caps); letter-spacing: .1em; text-transform: uppercase; color: var(--form); border-right: 1px solid var(--rule-2); background: #16625b08; }
  .lab i, summary i { font-style: normal; margin-right: .35rem; }
  .ctl { display: flex; align-items: flex-start; flex-wrap: wrap; gap: .5rem .6rem; padding: .45rem .6rem; min-width: 0; }
  .ctl select { width: auto; max-width: 100%; }
  .grow { flex: 1; min-width: 14rem; }
  .ctl > small { flex-basis: 100%; margin-top: -.1rem; }
  .hint { color: var(--muted); font-size: .88rem; margin: .1rem 0 .4rem; }
  .full { flex-basis: 100%; margin: 0; }
  details > summary { display: flex; align-items: center; }
  .cond > summary { padding: .7rem .7rem; font: 700 .8rem/1.2 var(--caps); letter-spacing: .1em; text-transform: uppercase; color: var(--form); transition: background-color .15s; }
  .cond > summary:hover { background: #16625b0f; }
  .cond .inner { padding: .2rem .9rem .9rem; border-top: 1px dashed var(--rule-2); }
  .inner { animation: open .25s var(--ease); }
  @keyframes open { from { opacity: 0; transform: translateY(-4px); } }
  .script .hint.top { margin: -.4rem 0 1.1rem; }
  .adv { margin-top: 2.6rem; }
  .adv > summary { gap: .8rem; padding: .2rem 0 .35rem; border-bottom: 2px solid var(--form); font: 800 1.6rem/1 var(--display); text-transform: uppercase; letter-spacing: .02em; color: var(--form-2); }
  .adv > summary:hover { color: var(--form); }
  .adv .inner { padding: 1.1rem 0 .3rem; }
  .adv .field { margin-bottom: 1.3rem; }
  @media (max-width: 760px) {
    .title { font-size: 1.35rem !important; }
    .sentence { grid-template-columns: 1fr; }
    .lab { border-right: none; border-bottom: 1px dashed var(--rule-2); padding: .45rem .6rem; }
    .grow { min-width: 0; flex-basis: 100%; }
  }
</style>
