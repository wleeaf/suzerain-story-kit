<script lang="ts">
  import { app } from '../lib/state.svelte.ts';
  import { LESSONS } from '../lib/lessons.ts';
  import Scene from '../components/Scene.svelte';
  import DocHead from '../components/DocHead.svelte';
  import Seal from '../components/Seal.svelte';
  import Stamp from '../components/Stamp.svelte';
  const ready = $derived(!!app.index);
  const lessonsLeft = $derived(LESSONS.filter(l => !app.lessonsDone.includes(l.id)).length);
  const convs = $derived(app.mod.conversations.length);
</script>

<div class="page cover">
  <div class="frame" aria-hidden="true"></div>
  <DocHead no="0" label="Application to add to the historical record" />

  <section class="hero">
    <div class="copy">
      <p class="kicker">An unofficial, free fan tool for Suzerain</p>
      <h1>Write your own <em><span>chapters</span></em> of Suzerain.</h1>
      <p class="lead">Add new conversations to the game: characters who speak, choices the player makes, and consequences the story remembers. No programming needed, and everything runs in your browser.</p>
      <div class="row cta">
        {#if ready}
          <a class="btn primary big" href="#/write">Continue writing <span class="arrow" aria-hidden="true">→</span></a>
          <a class="btn big" href="#/learn">Lessons</a>
        {:else}
          <a class="btn primary big" href="#/setup">Get started <span class="arrow" aria-hidden="true">→</span></a>
          <a class="btn big" href="#/learn/basics">How it works</a>
        {/if}
      </div>
    </div>

    <div class="exhibit" aria-hidden="true">
      <div class="seal"><Seal big size={300} /></div>
      <div class="strip">
        <span class="tape"></span>
        <Scene lines={[
          { who: 'Hugo Toras', text: '“Romus. A word, if you have a moment.”' },
          { choices: ['“Of course, Uncle.”', '“Not now.”'] },
        ]} />
      </div>
      <div class="received"><Stamp text="Received" date tone="violet" rot={-11} size={1.15} /></div>
    </div>
  </section>

  <section>
    <h2 class="part"><span class="pn">Part I</span>Three steps</h2>
    <div class="steps">
      <a class="box step" href="#/setup">
        <span class="cap">Box 1 · Yellow copy</span>
        <span class="num" aria-hidden="true">1</span>
        <h3>Set up</h3>
        <p>Install the Suzerain Story Kit in the game folder and connect this editor. About ten minutes, once.</p>
        <span class="foot"><span class="pill" class:good={ready}>{ready ? '✓ Done' : 'Start here'}</span><span class="go" aria-hidden="true">→</span></span>
        {#if ready}<span class="done"><Stamp text="Completed" tone="red" rot={-8} size={.85} /></span>{/if}
      </a>
      <a class="box step" href="#/learn">
        <span class="cap">Box 2 · Blue copy</span>
        <span class="num" aria-hidden="true">2</span>
        <h3>Learn</h3>
        <p>Short lessons that build real examples with you, from your first line to choices with consequences.</p>
        <span class="foot"><span class="pill" class:good={lessonsLeft === 0}>{lessonsLeft === 0 ? '✓ All read' : `${LESSONS.length} lessons`}</span><span class="go" aria-hidden="true">→</span></span>
        {#if lessonsLeft === 0}<span class="done"><Stamp text="Completed" tone="red" rot={-5} size={.85} /></span>{/if}
      </a>
      <a class="box step" href="#/write">
        <span class="cap">Box 3 · White original</span>
        <span class="num" aria-hidden="true">3</span>
        <h3>Write and play</h3>
        <p>Write your conversations, try them here, then put them in the game and play them.</p>
        <span class="foot"><span class="pill">{convs ? `${convs} conversation${convs === 1 ? '' : 's'}` : 'Your mod'}</span><span class="go" aria-hidden="true">→</span></span>
      </a>
    </div>
  </section>

  <section>
    <h2 class="part"><span class="pn">Part II</span>Good to know</h2>
    <div class="faq">
      <div><span class="q" aria-hidden="true">Note 1</span><h3>Is it safe for my game?</h3><p>Yes. Mods live in their own folder and nothing in the game’s files is changed. Delete the folder and the game is exactly as before.</p></div>
      <div><span class="q" aria-hidden="true">Note 2</span><h3>Does it share my work?</h3><p>No. Everything stays in this browser and on your computer until you decide to share your mod.</p></div>
      <div><span class="q" aria-hidden="true">Note 3</span><h3>Which version of the game?</h3><p>Suzerain 4.0 or newer, on Steam, with Sordland or Rizia.</p></div>
      <div><span class="q" aria-hidden="true">Note 4</span><h3>Is it official?</h3><p>No. It’s a fan project, not made or endorsed by Torpor Games.</p></div>
    </div>
  </section>
</div>

<style>
  .cover { max-width: 72rem; padding: 2.4rem 3.6rem 3.4rem 5.4rem; }
  /* a guilloche border, like the frame of a certificate */
  .frame {
    position: absolute; inset: .9rem .9rem .9rem 3.6rem; pointer-events: none; border: 1px solid var(--rule);
    background:
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='26' height='12'%3E%3Cg fill='none' stroke='%2316625b' stroke-width='.7' stroke-opacity='.75'%3E%3Cpath d='M0 6c6.5-7 6.5-7 13 0s6.5 7 13 0'/%3E%3Cpath d='M0 6c6.5 7 6.5 7 13 0s6.5-7 13 0'/%3E%3Cpath d='M-6.5 6c6.5-5 6.5-5 13 0s6.5 5 13 0 6.5-5 13 0'/%3E%3C/g%3E%3C/svg%3E") 0 3px / 26px 12px repeat-x,
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='26' height='12'%3E%3Cg fill='none' stroke='%2316625b' stroke-width='.7' stroke-opacity='.75'%3E%3Cpath d='M0 6c6.5-7 6.5-7 13 0s6.5 7 13 0'/%3E%3Cpath d='M0 6c6.5 7 6.5 7 13 0s6.5-7 13 0'/%3E%3Cpath d='M-6.5 6c6.5-5 6.5-5 13 0s6.5 5 13 0 6.5-5 13 0'/%3E%3C/g%3E%3C/svg%3E") 0 calc(100% - 3px) / 26px 12px repeat-x,
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='26'%3E%3Cg fill='none' stroke='%2316625b' stroke-width='.7' stroke-opacity='.75'%3E%3Cpath d='M6 0c-7 6.5-7 6.5 0 13s7 6.5 0 13'/%3E%3Cpath d='M6 0c7 6.5 7 6.5 0 13s-7 6.5 0 13'/%3E%3C/g%3E%3C/svg%3E") 3px 0 / 12px 26px repeat-y,
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='26'%3E%3Cg fill='none' stroke='%2316625b' stroke-width='.7' stroke-opacity='.75'%3E%3Cpath d='M6 0c-7 6.5-7 6.5 0 13s7 6.5 0 13'/%3E%3Cpath d='M6 0c7 6.5 7 6.5 0 13s-7 6.5 0 13'/%3E%3C/g%3E%3C/svg%3E") calc(100% - 3px) 0 / 12px 26px repeat-y;
  }
  .frame::after { content: ""; position: absolute; inset: 18px; border: 1px solid var(--rule-2); }
  .cover > :global(.formhead) { position: relative; }
  section { position: relative; }

  .hero { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 2.5rem; align-items: center; padding: .4rem 0 1.6rem; }
  .kicker { display: inline-block; font: 700 .82rem/1 var(--caps); letter-spacing: .2em; text-transform: uppercase; color: var(--form); margin: 0 0 1.1rem; padding: .35rem .6rem .3rem; border: 1px solid var(--rule); }
  h1 { font-size: clamp(3rem, 6.4vw, 5.6rem); line-height: .92; letter-spacing: .005em; margin-bottom: 1.4rem; color: var(--form-2); }
  /* the blank in the printed sentence, typed in */
  h1 em { font-style: normal; display: inline-block; position: relative; padding: 0 .12em; }
  h1 em::after { content: ""; position: absolute; left: 0; right: 0; bottom: .08em; height: 2px; background: var(--form); }
  h1 em span { font: 700 .64em/1 var(--type); text-transform: none; color: var(--typed); letter-spacing: -.01em; position: relative; top: -.04em; }
  .lead { font-size: 1.24rem; max-width: 35rem; }
  .cta { margin-top: 1.8rem; gap: .8rem; }
  .arrow { transition: transform .2s var(--ease); }
  .btn:hover .arrow { transform: translateX(4px); }

  .exhibit { position: relative; min-height: 26rem; }
  .seal { position: absolute; right: -1.2rem; top: -2.4rem; }
  .strip { position: relative; width: min(100%, 20.5rem); transform: rotate(-2.2deg); margin: 9.5rem 0 0 .4rem; animation: paste .7s .1s var(--ease) backwards; }
  @keyframes paste { from { opacity: 0; transform: translateY(14px) rotate(1deg); } }
  .strip :global(.scene) { margin: 0; }
  .tape { position: absolute; z-index: 2; left: 50%; top: -.7rem; width: 5.5rem; height: 1.5rem; translate: -50% 0; rotate: 3deg;
          background: #fff8d8b0; box-shadow: 0 1px 2px #0002; clip-path: polygon(3% 0, 97% 4%, 100% 50%, 96% 100%, 2% 95%, 0 50%); }
  .received { position: absolute; right: 1.2rem; bottom: 0; }

  h2.part { display: flex; align-items: baseline; gap: .9rem; border-bottom: 3px solid var(--form); padding-bottom: .4rem; margin: 2rem 0 0; }
  .pn { font: 700 .85rem/1 var(--caps); letter-spacing: .16em; color: var(--paper); background: var(--form); padding: .3rem .5rem .25rem; translate: 0 -.25rem; }

  .steps { display: grid; grid-template-columns: repeat(3, 1fr); border-left: 1px solid var(--rule); }
  .step { position: relative; display: flex; flex-direction: column; padding: 1.8rem 1.4rem 1.1rem; border-width: 0 1px 1px 0; color: var(--text); text-decoration: none; overflow: hidden; }
  .step:hover { color: var(--text); text-decoration: none; background: #ffffffa6; }
  .num { position: absolute; right: .9rem; top: .2rem; font: 800 4.4rem/1 var(--stencil); color: var(--form); opacity: .2; transition: opacity .2s, transform .3s var(--ease); }
  .step:hover .num { opacity: .45; transform: translateY(2px); }
  .step h3 { font: 800 1.85rem/1 var(--display); text-transform: uppercase; color: var(--form-2); margin: .5rem 0 .4rem; letter-spacing: .02em; }
  .step p { color: var(--text-2); flex: 1; margin: 0 0 1.1rem; max-width: 22rem; }
  .foot { display: flex; justify-content: space-between; align-items: center; }
  .go { font: 700 1.4rem/1 var(--caps); color: var(--form); transform: translateX(-6px); opacity: .25; transition: transform .25s var(--ease), opacity .25s; }
  .step:hover .go, .step:focus-visible .go { transform: none; opacity: 1; }
  .done { position: absolute; right: 1rem; bottom: 2.6rem; pointer-events: none; }

  .faq { display: grid; grid-template-columns: 1fr 1fr; gap: 0 2.6rem; }
  .faq > div { position: relative; border-bottom: 1px solid var(--rule-2); padding: 1rem 0 1rem 5rem; }
  .q { position: absolute; left: 0; top: 1.15rem; font: 700 .74rem/1 var(--caps); letter-spacing: .14em; text-transform: uppercase; color: var(--form); }
  .faq h3 { margin: 0 0 .25rem; font-size: 1.08rem; }
  .faq p { color: var(--text-2); margin: 0; }

  @media (max-width: 1000px) {
    .hero { grid-template-columns: 1fr; gap: 1rem; }
    .exhibit { min-height: 20rem; }
    .strip { margin-top: 3rem; }
  }
  @media (max-width: 900px) {
    .cover { padding: 2.4rem 2.5rem 2.8rem 5rem; }
    .frame { left: 3.2rem; inset-inline-end: .6rem; }
    .steps, .faq { grid-template-columns: 1fr; }
  }
  @media (max-width: 520px) {
    .cover { padding: 1.6rem 1.1rem 2.2rem 2.9rem; }
    .frame { display: none; }
    .seal { display: none; }
    .strip { margin: 1rem 0 0; }
    .exhibit { min-height: 0; }
    .received { position: static; margin-top: 1rem; }
    .faq > div { padding-left: 0; padding-top: 2.1rem; }
  }
</style>
