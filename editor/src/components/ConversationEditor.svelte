<script lang="ts">
  import BlockList from './BlockList.svelte';
  import SectionList from './SectionList.svelte';
  import ChangeEditor from './ChangeEditor.svelte';
  import WhenWhere from './WhenWhere.svelte';
  import { type Conversation, uniqueKey } from '../lib/model.ts';
  import { app } from '../lib/state.svelte.ts';
  import DocHead from './DocHead.svelte';

  let { conv = $bindable() }: { conv: Conversation } = $props();

  const KINDS: [string, string][] = [
    ['Personal', 'Personal'], ['Administration', 'Government business'], ['ForeignPolicyAndTrade', 'Foreign policy and trade'],
    ['SecurityAndOrder', 'Security and order'], ['EconomyAndTax', 'Economy and taxes'],
    ['PublicServicesAndWelfare', 'Public services and welfare'], ['InfrastructureAndTransportation', 'Infrastructure and transport'],
  ];
  function setTitle(t: string) {
    conv.title = t;
    if (conv.autoKey === false) return;
    // the internal name follows the title, kept unique (two conversations, or a conversation and a decision, may share a title)
    conv.key = uniqueKey(app.mod, t, 'Conversation', conv);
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
    <WhenWhere bind:placement={conv.placement} bind:token={conv.token} bind:condition={conv.condition} bind:order={conv.order} canOrder self={conv.key} n={3}>
      {#snippet extra(n)}
        <div class="srow">
          <span class="slab" id="{uid}-kind"><i aria-hidden="true">{n}.</i>Kind</span>
          <div class="sctl">
            <select class="kind" aria-labelledby="{uid}-kind" bind:value={conv.type}>{#each KINDS as [v, l]}<option value={v}>{l}</option>{/each}</select>
            <small class="muted">Sets the icon and the colour on the map.</small>
          </div>
        </div>
      {/snippet}
    </WhenWhere>
  </section>

  <div class="script">
    <h3 class="part"><span class="pn" aria-hidden="true">Part B</span>What happens</h3>
    <p class="hint top">Steps play from top to bottom. Use <b>Play</b> on the right to try it.</p>
  </div>
  <BlockList bind:blocks={conv.body} sections={conv.sections} />
  <SectionList bind:sections={conv.sections} lists={[conv.body]} />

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

  .where { margin: 0 0 2.2rem; }
  .hint { color: var(--muted); font-size: .88rem; margin: .1rem 0 .4rem; }
  details > summary { display: flex; align-items: center; }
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
  }
</style>
