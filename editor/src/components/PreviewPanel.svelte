<script lang="ts">
  // Plays the conversation the way the game does, in a panel that looks like the game's.
  import { Preview, GamePreview, type Step } from '../lib/preview.ts';
  import { app, build } from '../lib/state.svelte.ts';
  import { graphOf } from '../lib/sync.svelte.ts';
  import { parseDefault, type Value } from '../lib/expr.ts';
  import { friendly } from '../lib/vars.svelte.ts';
  import { ms } from '../lib/motion.ts';
  import Typed from './Typed.svelte';

  let { convKey }: { convKey: string } = $props();
  let log = $state<Step[]>([]);
  let p: Preview | GamePreview | null = null;
  let waiting = $state<'continue' | 'choice' | 'done' | 'idle'>('idle');
  let overrides = $state<Record<string, string | number | null>>({});
  const numeric = (t: string) => t === 'Integer' || t === 'Float' || t === 'Number';
  let showVars = $state(false);
  let box: HTMLDivElement;

  const names = $derived(new Map((app.index?.entities.CharacterData ?? []).map(c => [c.id, c.player ? 'YOU' : (c.title || c.name)])));
  // the italic player characters: what they "say" is an action
  const actors = $derived(new Set((app.index?.entities.CharacterData ?? []).filter(c => c.player && /italic/i.test(c.name)).map(c => c.id)));
  const graph = $derived(graphOf(convKey));
  // A game conversation after a mod's edits always plays (an edit that doesn't fit is left out, as in the game).
  const blocked = $derived(!convKey.startsWith('edit:') && (build.out?.problems ?? []).some(p => p.level === 'error' && p.conv === app.mod.conversations.findIndex(c => c.key === convKey)));
  const reads = $derived.by(() => {
    const s = new Set<string>();
    for (const n of Object.values(graph?.nodes ?? {})) for (const m of (n.Expression ?? '').matchAll(/[A-Za-z_]\w*\.[A-Za-z_]\w*/g)) s.add(m[0]);
    return [...s].sort();
  });
  const defaults = $derived([...(build.out?.variables ?? []), ...(app.index?.variables ?? []).filter(v => reads.includes(v.name))]);
  const typeOf = (n: string) => defaults.find(d => d.name === n)?.type ?? 'String';

  // When each new strip entry starts typing (ms after it was printed), so lines come out one after another.
  let delays: number[] = $state([]);
  let run = $state(0); // each play prints on a fresh strip, so nothing from the last play shows early
  const CHAR = 9;
  const typeTime = (t: string) => Math.min(t.length * CHAR, 1100) + 140;
  function start() {
    if (!graph || blocked) return;
    const ov: Record<string, Value> = {};
    // empty means the normal starting value; a number field holds a number (or null when emptied)
    for (const [k, v] of Object.entries(overrides)) if (v !== '' && v !== null && !(numeric(typeOf(k)) && isNaN(Number(v)))) ov[k] = parseDefault(typeOf(k), String(v));
    const g = structuredClone($state.snapshot(graph)) as any;
    const isAction = (id: string) => actors.has(id);
    p = g.players ? new GamePreview(g, defaults, id => names.get(id) ?? '?', ov, isAction) : new Preview(g, defaults, id => names.get(id) ?? '?', ov, isAction);
    log = []; delays = []; run++;
    push(p.advance());
  }
  function push(steps: Step[]) {
    let at = 0;
    steps.forEach((st, j) => {
      delays[log.length + j] = ms(at);
      at += st.k === 'line' ? typeTime(st.text) + (st.speaker !== 'Narrator' ? 60 : 0) : 120;
    });
    delays[log.length + steps.length] = ms(at);
    log = [...log, ...steps];
    const last = steps.at(-1);
    waiting = !last || last.k === 'end' || last.k === 'error' ? 'done' : last.k === 'choices' ? 'choice' : 'continue';
    queueMicrotask(() => box?.scrollTo({ top: box.scrollHeight, behavior: ms(1) ? 'smooth' : 'auto' }));
  }
  // Keyboard players keep their place: the next Continue (or ballot) takes focus once it is printed.
  let refocus = false;
  const keepFocus = () => (refocus = !!box?.contains(document.activeElement));
  function focusPrinted(e: AnimationEvent) {
    if (!refocus || e.pseudoElement || e.target !== e.currentTarget) return;
    refocus = false;
    ((e.currentTarget as HTMLElement).matches('button') ? e.currentTarget as HTMLElement : (e.currentTarget as HTMLElement).querySelector<HTMLElement>('button:not(:disabled)'))?.focus();
  }
  const next = () => { if (!p) return; keepFocus(); push(p.advance()); };
  function choose(id: string) {
    if (!p) return;
    keepFocus();
    log = log.map(s => (s.k === 'choices' && s === log.findLast(x => x.k === 'choices') ? { ...s, options: s.options.filter(o => o.id === id) } : s));
    push(p.choose(id));
  }
  function reset() { p = null; log = []; delays = []; waiting = 'idle'; }
  $effect(() => { void convKey; reset(); });
  // A conversation with red problems can't be played; stop a play that was going on when one appeared.
  $effect(() => { if (blocked) reset(); });
  const lastChoices = $derived(log.findLast(s => s.k === 'choices'));
</script>

<div class="pv">
  <div class="feed" bind:this={box}>
    <div class="telex strip" class:idle={waiting === 'idle' || !graph || blocked}>
      <div class="tx-head" aria-hidden="true"><span>ZCZC {convKey.replace(/^[^_]*_/, "").slice(0, 10).toUpperCase()}</span><span>Try it</span></div>
      {#if !app.index}
        <p class="sys warn"><span class="glyph" aria-hidden="true">!</span>Connect your game (in Set up) to play this conversation.</p>
      {:else if !graph || blocked}
        <p class="sys warn"><span class="glyph" aria-hidden="true">!</span>Fix the red problems below to play this conversation.</p>
      {:else if waiting === 'idle'}
        <p class="sys"><span class="glyph" aria-hidden="true">▶</span>Press Play to read the conversation as the player will.</p>
      {/if}
      {#key run}
      {#each log as s, i}
        {#if s.k === 'line'}
          <div class="tx-line">
            {#if s.speaker !== 'Narrator'}<div class="tx-who"><Typed text={`${s.speaker}:`} delay={delays[i] ?? 0} /></div>{/if}
            <div class:tx-narr={s.speaker === 'Narrator'} class="tx-text"><Typed text={s.text} delay={(delays[i] ?? 0) + (s.speaker !== 'Narrator' ? ms(60 + s.speaker.length * CHAR) : 0)} /></div>
          </div>
        {:else if s.k === 'choices'}
          {@const live = waiting === 'choice' && s === lastChoices}
          <ol class="choices tx-ballot" class:decided={!live} style="--d: {delays[i] ?? 0}ms" onanimationend={focusPrinted}>
            {#each s.options as o}
              <li class:picked={!live}><button disabled={waiting !== 'choice' || s !== lastChoices} onclick={() => choose(o.id)}>{#if o.action}<em>{o.menu}</em>{:else}{o.menu}{/if}</button></li>
            {/each}
          </ol>
        {:else if s.k === 'set'}
          {#each s.changes as c}<p class="mem" style="--d: {delays[i] ?? 0}ms">+++ {friendly(c.split(':')[0])}: {c.split(':').slice(1).join(':').replace(/true/g, 'yes').replace(/false/g, 'no')}</p>{/each}
        {:else if s.k === 'call'}
          <p class="mem" style="--d: {delays[i] ?? 0}ms">+++ {s.text}</p>
        {:else if s.k === 'end'}
          <p class="end" style="--d: {delays[i] ?? 0}ms">— The conversation ends —<span aria-hidden="true">NNNN</span></p>
        {:else}
          <p class="err" style="--d: {delays[i] ?? 0}ms">{s.message}</p>
        {/if}
      {/each}
      {/key}
      <!-- a new button for each printing, so it only appears (and can only be pressed) once the lines above are typed -->
      {#if waiting === 'continue'}{#key `${run}/${log.length}`}<button class="cont" style="--d: {delays[log.length] ?? 0}ms" onclick={next} onanimationend={focusPrinted}>Continue…</button>{/key}{/if}
    </div>
  </div>

  {#if showVars && reads.length}
    <div class="vars">
      <p class="vh-cap" aria-hidden="true">Schedule of starting values</p>
      <p>Choose what memory holds when you press Play. Empty means the normal starting value.</p>
      {#each reads as r}
        <label><span title={r}>{friendly(r)}</span>
          {#if typeOf(r) === 'Boolean'}
            <select bind:value={overrides[r]}><option value="">normal</option><option value="True">yes</option><option value="False">no</option></select>
          {:else}
            <input type={numeric(typeOf(r)) ? 'number' : 'text'} placeholder={defaults.find(d => d.name === r)?.value ?? ''} bind:value={overrides[r]} />
          {/if}
        </label>
      {/each}
    </div>
  {/if}

  <div class="machine">
    <div class="platen" aria-hidden="true"><i></i></div>
    <div class="keys">
      <button class="key play" onclick={start} disabled={!graph || blocked}>{waiting === 'idle' ? '▶ Play' : '↺ Play again'}</button>
      {#if reads.length}<button class="key vbtn" class:on={showVars} aria-pressed={showVars} onclick={() => (showVars = !showVars)}>Starting values</button>{/if}
      <span class="lamp" class:live={waiting === 'continue' || waiting === 'choice'} class:done={waiting === 'done'}><i aria-hidden="true"></i>{waiting === 'idle' ? 'Ready' : waiting === 'done' ? 'Finished' : 'Playing'}</span>
    </div>
  </div>
</div>

<style>
  .pv { display: flex; flex-direction: column; flex: 1; } /* never squeezed under its paper and keys: the side panel scrolls instead */

  /* the paper comes up out of the machine; the newest line is always next to the platen */
  .feed { flex: 1; min-height: 16rem; overflow: auto; display: flex; flex-direction: column; padding: 0 .4rem; scrollbar-color: #ffffff40 transparent; }
  .strip {
    --hole: var(--desk); margin-top: auto; width: 100%; max-width: 21rem; align-self: center; min-height: 12rem; padding-bottom: 1.4rem;
    box-shadow: 0 0 0 1px #00000014; font-size: .95rem;
    -webkit-mask: conic-gradient(from 135deg at top, #0000, #000 1deg 89deg, #0000 90deg) top / 10px 8px repeat-x, linear-gradient(#000, #000) 0 7px / 100% 100% no-repeat;
    mask: conic-gradient(from 135deg at top, #0000, #000 1deg 89deg, #0000 90deg) top / 10px 8px repeat-x, linear-gradient(#000, #000) 0 7px / 100% 100% no-repeat;
  }
  .strip.idle { display: flex; flex-direction: column; }
  .sys { display: flex; gap: .6rem; align-items: flex-start; margin: .2rem 0 0; font: italic 400 .92rem/1.45 var(--type); color: #55534b; }
  .glyph { flex: none; display: grid; place-items: center; width: 1.6rem; height: 1.6rem; border: 1.5px solid currentColor; font: normal 700 .8rem/1 var(--type); color: var(--form); }
  .sys.warn { color: var(--bad); }
  .sys.warn .glyph { color: var(--bad); }

  .choices { animation: print .01s var(--d, 0ms) backwards; }
  .choices li { padding-top: .12rem; padding-bottom: .12rem; }
  .choices li::before { top: .5rem; }
  .choices li::after { top: .32rem; }
  .choices button {
    all: unset; display: block; cursor: pointer; font: 400 .95rem/1.45 var(--type); color: var(--typed); padding: .18rem .4rem; margin-left: -.4rem;
    transition: background-color .12s;
  }
  .choices button:hover:not(:disabled), .choices button:focus-visible { background: #f6e04f99; }
  .choices button:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
  .choices button:disabled { cursor: default; }
  .choices.decided li::before { content: "X"; display: grid; place-items: center; font: 700 .95rem/1 var(--type); color: var(--typed); }
  @keyframes print { from { visibility: hidden; } }
  .mem { margin: 0 0 .5rem; font: 700 .78rem/1.4 var(--type); letter-spacing: .04em; text-transform: uppercase; color: var(--good); animation: print .01s var(--d, 0ms) backwards; }
  .end { display: flex; flex-direction: column; align-items: center; gap: .3rem; text-align: center; margin: .9rem 0 0; font: 700 .8rem/1.3 var(--type); letter-spacing: .14em; text-transform: uppercase; color: #55534b; animation: print .01s var(--d, 0ms) backwards; }
  .end span { letter-spacing: .4em; }
  .err { color: var(--bad); font: 700 .9rem/1.4 var(--type); animation: print .01s var(--d, 0ms) backwards; }
  .cont {
    all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: .4rem; font: 700 .92rem/1 var(--type); color: var(--form-2);
    padding: .35rem .55rem; margin: .1rem 0 0 -.55rem; animation: print .01s var(--d, 0ms) backwards;
    text-decoration: underline; text-underline-offset: .25em; transition: background-color .12s;
  }
  .cont::after { content: ""; width: .55em; height: 1em; background: currentColor; opacity: .6; animation: blink 1s steps(2) infinite; }
  @keyframes blink { 50% { opacity: 0; } }
  .cont:hover, .cont:focus-visible { background: #f6e04f99; }
  .cont:focus-visible { outline: 2px solid var(--focus); }

  /* the teleprinter itself */
  .machine { position: relative; flex: none; margin: 0 -.1rem; padding: 0 .8rem .8rem; border-radius: 3px 3px 10px 10px;
    background: linear-gradient(#d9d8cb, #c3c2b3); box-shadow: inset 0 1px 0 #ffffff99, inset 0 -3px 0 #0000001f, 0 10px 18px -8px #0009; }
  .platen { height: 1.3rem; margin: 0 -.8rem .7rem; border-radius: 3px 3px 0 0; position: relative;
    background: linear-gradient(#3c3f3d, #111312 45%, #2a2d2b 80%, #4a4d4b); box-shadow: 0 2px 3px #0006; }
  .platen i { position: absolute; left: 50%; top: -.3rem; width: min(21.6rem, calc(100% - .4rem)); height: .5rem; translate: -50% 0; background: #1b1d1c; border-radius: 2px; box-shadow: inset 0 1px 2px #000; }
  .keys { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
  .key {
    font: 700 1rem/1 var(--caps); letter-spacing: .06em; text-transform: uppercase; padding: .55rem .9rem .5rem; border-radius: 6px;
    background: linear-gradient(#3a3e3b, #1d201e); color: #f3f1e6; border: 1px solid #0b0c0b; box-shadow: 0 3px 0 #0b0c0b, inset 0 1px 0 #ffffff2e;
  }
  .key:hover:not(:disabled) { background: linear-gradient(#454a47, #262a28); color: #fff; box-shadow: 0 3px 0 #0b0c0b, inset 0 1px 0 #ffffff40; text-decoration: none; }
  .key:active:not(:disabled) { transform: translateY(2px); box-shadow: 0 1px 0 #0b0c0b, inset 0 1px 0 #ffffff2e; background: linear-gradient(#2a2e2b, #1d201e); }
  .play { background: linear-gradient(#1d7a71, #0d4742); border-color: #062a27; box-shadow: 0 3px 0 #062a27, inset 0 1px 0 #ffffff40; }
  .play:hover:not(:disabled) { background: linear-gradient(#238a80, #105650); box-shadow: 0 3px 0 #062a27, inset 0 1px 0 #ffffff55; }
  .play:active:not(:disabled) { box-shadow: 0 1px 0 #062a27; background: linear-gradient(#105650, #0d4742); }
  .vbtn.on { background: linear-gradient(#f6e04f, #d9be26); color: #2a2400; border-color: #6d5d00; box-shadow: 0 1px 0 #6d5d00; transform: translateY(2px); }
  .lamp { margin-left: auto; display: inline-flex; align-items: center; gap: .4rem; font: 700 .74rem/1 var(--caps); letter-spacing: .16em; text-transform: uppercase; color: #4b4d45; }
  .lamp i { width: .7rem; height: .7rem; border-radius: 50%; background: radial-gradient(circle at 35% 35%, #8a8c84, #50524c); box-shadow: inset 0 1px 1px #0006, 0 0 0 2px #a9a99b; transition: background .3s, box-shadow .3s; }
  .lamp.live i { background: radial-gradient(circle at 35% 35%, #ffb3a8, #d9372b); box-shadow: 0 0 8px 1px #e0574aaa, 0 0 0 2px #a9a99b; }
  .lamp.done i { background: radial-gradient(circle at 35% 35%, #c9f5d4, #2f9a56); box-shadow: 0 0 6px #2f9a5699, 0 0 0 2px #a9a99b; }

  .vars { flex: none; margin: .5rem 0; background: var(--c-yellow) var(--grain); padding: .7rem .8rem .8rem; display: grid; gap: .35rem; font-size: .9rem; color: var(--text);
          box-shadow: 0 2px 6px #0004; animation: rise .25s var(--ease); max-height: 40vh; overflow: auto; }
  @keyframes rise { from { opacity: 0; transform: translateY(6px); } }
  .vh-cap { margin: 0; font: 700 .68rem/1 var(--caps); letter-spacing: .16em; text-transform: uppercase; color: var(--form); border-bottom: 1px solid var(--rule); padding-bottom: .35rem; }
  .vars p { margin: 0 0 .2rem; color: var(--text-2); }
  .vars label { display: grid; grid-template-columns: 1fr 7rem; gap: .5rem; align-items: center; border-bottom: 1px dashed var(--rule-2); padding-bottom: .3rem; }
  .vars span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  .vars input, .vars select { padding: .25rem .4rem; font-size: .92rem; }
  .vars select { padding-right: 1.6rem; }
</style>
