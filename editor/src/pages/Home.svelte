<script lang="ts">
  import { app } from '../lib/state.svelte.ts';
  import { LESSONS } from '../lib/lessons.ts';
  import Scene from '../components/Scene.svelte';
  import DocHead from '../components/DocHead.svelte';
  const ready = $derived(!!app.index);
  const lessonsLeft = $derived(LESSONS.filter(l => !app.lessonsDone.includes(l.id)).length);
</script>

<div class="home">
  <section class="hero">
    <svg class="map" viewBox="0 0 900 520" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <g fill="none" stroke="#c9a45c" stroke-linecap="round">
        <g stroke-opacity=".09" stroke-width="1">
          {#each [60, 130, 200, 270, 340, 410, 480] as y}<line x1="0" x2="900" y1={y} y2={y} stroke-dasharray="2 7" />{/each}
          {#each [90, 210, 330, 450, 570, 690, 810] as x}<line y1="0" y2="520" x1={x} x2={x} stroke-dasharray="2 7" />{/each}
        </g>
        <g stroke-opacity=".16" stroke-width="1.2">
          <path d="M520 120c70-40 190-30 250 30s40 170-40 210-190 40-240-20-40-180 30-220z" />
          <path d="M548 148c55-28 148-20 194 26s30 130-30 162-148 30-186-16-32-140 22-172z" />
          <path d="M576 178c40-18 104-12 136 20s20 90-22 112-104 20-130-12-22-98 16-120z" />
          <path d="M606 206c24-10 62-6 80 12s12 52-12 64-60 12-76-6-12-58 8-70z" />
          <path d="M120 380c40-50 140-60 200-20s70 110 10 140-170 20-210-20-40-60 0-100z" stroke-opacity=".1" />
          <path d="M160 392c30-34 100-40 140-12s46 74 6 94-116 14-144-14-28-42-2-68z" stroke-opacity=".1" />
        </g>
        <g stroke-opacity=".28" stroke-width="1.3">
          <circle cx="640" cy="240" r="4" /><circle cx="640" cy="240" r="11" stroke-dasharray="2 3" />
          <path d="M640 240 L760 150 L830 190" stroke-dasharray="5 5" />
          <circle cx="760" cy="150" r="3" /><circle cx="830" cy="190" r="3" />
        </g>
      </g>
    </svg>
    <div class="glow" aria-hidden="true"></div>

    <div class="copy">
      <p class="kicker"><span class="tick" aria-hidden="true"></span>An unofficial, free fan tool for Suzerain</p>
      <h1>Write your own <em>chapters</em> of Suzerain.</h1>
      <p class="lead">Add new conversations to the game: characters who speak, choices the player makes, and consequences the story remembers. No programming needed, and everything runs in your browser.</p>
      <div class="row cta">
        {#if ready}
          <a class="btn primary big" href="#/write">Continue writing <span class="arrow" aria-hidden="true">→</span></a>
          <a class="btn big outline" href="#/learn">Lessons</a>
        {:else}
          <a class="btn primary big" href="#/setup">Get started <span class="arrow" aria-hidden="true">→</span></a>
          <a class="btn big outline" href="#/learn/basics">How it works</a>
        {/if}
      </div>
    </div>

    <div class="desk">
      <div class="folder" aria-hidden="true">
        <span class="tab">Story mod</span>
        <div class="memo">
          <svg class="clip" viewBox="0 0 24 60"><path d="M8 52V12a6 6 0 0 1 12 0v38a9 9 0 0 1-18 0V18" fill="none" stroke="url(#clip-g)" stroke-width="2.4" stroke-linecap="round" /><defs><linearGradient id="clip-g" x1="0" x2="1"><stop offset="0" stop-color="#8d8a84" /><stop offset=".5" stop-color="#e9e6df" /><stop offset="1" stop-color="#8d8a84" /></linearGradient></defs></svg>
          <p class="mh">Memorandum</p>
          <p><span>To</span>The writer</p>
          <p><span>Re</span>A word with Hugo</p>
          <i style="width: 92%"></i><i style="width: 84%"></i><i style="width: 96%"></i><i style="width: 58%"></i>
          <span class="stamp">Draft</span>
        </div>
      </div>
      <div class="screen">
        <Scene lines={[
          { who: 'Hugo Toras', text: '“Romus. A word, if you have a moment.”' },
          { choices: ['“Of course, Uncle.”', '“Not now.”'] },
        ]} />
      </div>
    </div>
  </section>

  <div class="page sheet">
    <DocHead no="01" label="How it works" />
    <h2 class="first">Three steps</h2>
    <div class="steps">
      <a class="card stepcard" href="#/setup">
        <span class="n">1</span><h3>Set up</h3>
        <p>Install two small things in the game folder and connect this editor. About ten minutes, once.</p>
        <span class="foot"><span class="pill" class:good={ready}>{ready ? '✓ Done' : 'Start here'}</span><span class="go" aria-hidden="true">→</span></span>
      </a>
      <a class="card stepcard" href="#/learn">
        <span class="n">2</span><h3>Learn</h3>
        <p>Short lessons that build real examples with you, from your first line to choices with consequences.</p>
        <span class="foot"><span class="pill" class:good={lessonsLeft === 0}>{lessonsLeft === 0 ? '✓ All read' : `${LESSONS.length} lessons`}</span><span class="go" aria-hidden="true">→</span></span>
      </a>
      <a class="card stepcard" href="#/write">
        <span class="n">3</span><h3>Write and play</h3>
        <p>Write your conversations, try them here, then put them in the game and play them.</p>
        <span class="foot"><span class="pill">{app.mod.conversations.length ? `${app.mod.conversations.length} conversation${app.mod.conversations.length === 1 ? '' : 's'}` : 'Your mod'}</span><span class="go" aria-hidden="true">→</span></span>
      </a>
    </div>

    <h2>Good to know</h2>
    <div class="faq">
      <div><h3>Is it safe for my game?</h3><p>Yes. Mods live in their own folder and nothing in the game’s files is changed. Delete the folder and the game is exactly as before.</p></div>
      <div><h3>Does it share my work?</h3><p>No. Everything stays in this browser and on your computer until you decide to share your mod.</p></div>
      <div><h3>Which version of the game?</h3><p>Suzerain 4.0 or newer, on Steam, with Sordland or Rizia.</p></div>
      <div><h3>Is it official?</h3><p>No. It’s a fan project, not made or endorsed by Torpor Games.</p></div>
    </div>
  </div>
</div>

<style>
  .home { overflow-x: clip; }
  .hero {
    position: relative; isolation: isolate; max-width: 76rem; margin: 0 auto; padding: 4.5rem 2rem 4rem;
    display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 3rem; align-items: center; color: var(--desk-text);
  }
  .map { position: absolute; inset: 0; width: 100%; height: 100%; z-index: -2; mask-image: radial-gradient(ellipse 80% 90% at 60% 45%, #000 40%, transparent 85%); }
  .glow { position: absolute; z-index: -1; left: 50%; top: -6rem; width: 60rem; height: 34rem; translate: -50% 0; pointer-events: none;
          background: radial-gradient(ellipse at 50% 0%, #f3cf8a30, #f3cf8a0d 45%, transparent 70%); }
  .kicker { display: flex; align-items: center; gap: .7rem; font-family: var(--mono); text-transform: uppercase; letter-spacing: .18em; font-size: .72rem; font-weight: 600; color: var(--brass); margin: 0 0 1.3rem; }
  .tick { width: 2.2rem; height: 1px; background: linear-gradient(90deg, transparent, var(--brass)); }
  h1 { color: #f6efe0; font-size: clamp(2.6rem, 5.2vw, 4.3rem); line-height: 1.02; letter-spacing: -.028em; font-weight: 640; margin-bottom: 1.2rem; text-wrap: balance; }
  h1 em { font-style: italic; font-weight: 500; color: var(--brass-2); }
  .lead { color: #cfc6b3; font-size: 1.24rem; max-width: 34rem; }
  .cta { margin-top: 1.8rem; gap: .8rem; }
  .arrow { transition: transform .2s var(--ease); }
  .btn:hover .arrow { transform: translateX(3px); }
  .outline { background: #ffffff08; color: var(--desk-text); border-color: #c9a45c66; box-shadow: none; }
  .outline:hover { background: #c9a45c1a; color: #fff; border-color: var(--brass-2); box-shadow: 0 8px 20px -10px #000; }
  .outline:active { background: #c9a45c26; }

  .desk { position: relative; min-height: 22rem; display: grid; place-items: center; }
  .folder {
    position: absolute; top: -.5rem; left: 0; width: 76%; aspect-ratio: 1.3; transform: rotate(-6deg);
    background: linear-gradient(160deg, #d9b77a, #b48c4c); border-radius: 4px 10px 6px 6px; box-shadow: 0 30px 50px -20px #000, inset 0 1px 0 #ffffff55, inset 0 0 0 1px #00000026;
  }
  .folder .tab { position: absolute; top: -1.45rem; left: 1.2rem; padding: .3rem 1rem .5rem; border-radius: 7px 7px 0 0; background: #d3ae6e; box-shadow: inset 0 1px 0 #ffffff55;
                 font-family: var(--mono); font-size: .66rem; font-weight: 600; letter-spacing: .16em; text-transform: uppercase; color: #5a3f13; }
  .memo { position: absolute; inset: 1.3rem 1.6rem 2rem 1.2rem; background: #fbf6ea var(--grain); border-radius: 2px; transform: rotate(3.5deg);
          padding: 1.4rem 1.5rem; box-shadow: 0 10px 20px -10px #3a2a1499; color: #3a3226; font-family: var(--mono); font-size: .72rem; overflow: hidden; }
  .memo p { margin: 0 0 .25rem; }
  .memo p span { display: inline-block; width: 2.4rem; color: #9b8e74; text-transform: uppercase; letter-spacing: .1em; }
  .memo .mh { font-weight: 600; letter-spacing: .22em; text-transform: uppercase; border-bottom: 1px solid #cdbd9c; padding-bottom: .35rem; margin-bottom: .6rem; }
  .memo i { display: block; height: .42rem; margin-top: .62rem; border-radius: 2px; background: #d9ccb2; }
  .memo .stamp { position: absolute; right: 1.2rem; bottom: 1.1rem; font-size: 1rem; transform: rotate(-12deg); color: #a42b1f; }
  .clip { position: absolute; top: -.9rem; right: 2.2rem; width: 1rem; height: 2.6rem; transform: rotate(8deg); filter: drop-shadow(0 2px 1px #0005); }
  .screen { position: relative; width: min(100%, 27rem); margin: 9rem 0 0 auto; transform: rotate(1.2deg); animation: settle .9s .15s var(--ease) backwards; }
  @keyframes settle { from { opacity: 0; transform: translateY(18px) rotate(3deg); } }
  .screen :global(.scene) { margin: 0; }

  .sheet { max-width: 70rem; margin-top: 0; }
  .first { margin-top: 0; }
  .steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.1rem; counter-reset: s; }
  .stepcard { position: relative; text-decoration: none; color: var(--ink); display: flex; flex-direction: column; gap: .15rem; padding: 1.4rem 1.5rem 1.2rem; overflow: hidden;
              transition: transform .22s var(--ease), box-shadow .22s, border-color .22s; }
  .stepcard::after { content: ""; position: absolute; left: 0; right: 0; top: 0; height: 3px; background: linear-gradient(90deg, var(--red), var(--brass)); transform: scaleX(0); transform-origin: left; transition: transform .35s var(--ease); }
  .stepcard:hover { transform: translateY(-4px); box-shadow: var(--shadow-lift); border-color: var(--line-2); color: var(--ink); text-decoration: none; }
  .stepcard:hover::after { transform: scaleX(1); }
  .stepcard h3 { margin: .3rem 0 .2rem; font-size: 1.4rem; }
  .stepcard p { color: var(--ink-2); flex: 1; margin-bottom: 1rem; }
  .n { font-family: var(--display); font-size: 3.2rem; font-weight: 300; font-style: italic; color: var(--red); line-height: .9; }
  .foot { display: flex; justify-content: space-between; align-items: center; }
  .go { color: var(--red); font-size: 1.2rem; transform: translateX(-6px); opacity: 0; transition: transform .25s var(--ease), opacity .25s; }
  .stepcard:hover .go, .stepcard:focus-visible .go { transform: none; opacity: 1; }
  .faq { display: grid; grid-template-columns: 1fr 1fr; gap: 1.2rem 2.6rem; }
  .faq > div { border-top: 1px solid var(--line-2); padding-top: .9rem; }
  .faq h3 { font-size: 1.1rem; margin: 0 0 .3rem; }
  .faq p { color: var(--ink-2); margin: 0; }

  @media (max-width: 980px) {
    .hero { grid-template-columns: 1fr; padding: 3rem 1.4rem 2.5rem; gap: 1.5rem; }
    .desk { min-height: 0; }
    .folder { display: none; }
    .screen { margin: 0; transform: none; width: 100%; max-width: 32rem; }
    .steps, .faq { grid-template-columns: 1fr; }
  }
</style>
