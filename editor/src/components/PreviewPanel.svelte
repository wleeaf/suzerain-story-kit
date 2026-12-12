<script lang="ts">
  // Plays the conversation the way the game does, in a panel that looks like the game's.
  import { Preview, type Step } from '../lib/preview.ts';
  import { app, build } from '../lib/state.svelte.ts';
  import { parseDefault, type Value } from '../lib/expr.ts';
  import { friendly } from '../lib/vars.svelte.ts';

  let { convKey }: { convKey: string } = $props();
  let log = $state<Step[]>([]);
  let p: Preview | null = null;
  let waiting = $state<'continue' | 'choice' | 'done' | 'idle'>('idle');
  let overrides = $state<Record<string, string>>({});
  let showVars = $state(false);
  let box: HTMLDivElement;

  const names = $derived(new Map((app.index?.entities.CharacterData ?? []).map(c => [c.id, c.player ? 'YOU' : (c.title || c.name)])));
  const graph = $derived(build.out?.graphs[convKey]);
  const blocked = $derived((build.out?.problems ?? []).some(p => p.level === 'error' && p.conv === app.mod.conversations.findIndex(c => c.key === convKey)));
  const reads = $derived.by(() => {
    const s = new Set<string>();
    for (const n of Object.values(graph?.nodes ?? {})) for (const m of (n.Expression ?? '').matchAll(/[A-Za-z_]\w*\.[A-Za-z_]\w*/g)) s.add(m[0]);
    return [...s].sort();
  });
  const defaults = $derived([...(build.out?.files._Variables?.items ?? []), ...(app.index?.variables ?? []).filter(v => reads.includes(v.name))]);
  const typeOf = (n: string) => defaults.find(d => d.name === n)?.type ?? 'String';

  function start() {
    if (!graph) return;
    const ov: Record<string, Value> = {};
    for (const [k, v] of Object.entries(overrides)) if (v !== '') ov[k] = parseDefault(typeOf(k), v);
    p = new Preview(structuredClone($state.snapshot(graph)) as any, defaults, id => names.get(id) ?? '?', ov);
    log = [];
    push(p.advance());
  }
  function push(steps: Step[]) {
    log = [...log, ...steps];
    const last = steps.at(-1);
    waiting = !last || last.k === 'end' || last.k === 'error' ? 'done' : last.k === 'choices' ? 'choice' : 'continue';
    queueMicrotask(() => box?.scrollTo({ top: box.scrollHeight, behavior: 'smooth' }));
  }
  const next = () => p && push(p.advance());
  function choose(id: string) {
    if (!p) return;
    log = log.map(s => (s.k === 'choices' && s === log.findLast(x => x.k === 'choices') ? { ...s, options: s.options.filter(o => o.id === id) } : s));
    push(p.choose(id));
  }
  $effect(() => { void convKey; log = []; waiting = 'idle'; });
  const lastChoices = $derived(log.findLast(s => s.k === 'choices'));
</script>

<div class="pv">
  <div class="bar">
    <button class="primary play" onclick={start} disabled={!graph}>{waiting === 'idle' ? '▶ Play' : '↺ Play again'}</button>
    {#if reads.length}<button class="ghost vbtn" class:on={showVars} aria-pressed={showVars} onclick={() => (showVars = !showVars)}>Starting values</button>{/if}
  </div>
  {#if showVars}
    <div class="vars">
      <p>Choose what memory holds when you press Play. Empty means the normal starting value.</p>
      {#each reads as r}
        <label><span title={r}>{friendly(r)}</span>
          {#if typeOf(r) === 'Boolean'}
            <select bind:value={overrides[r]}><option value="">normal</option><option value="True">yes</option><option value="False">no</option></select>
          {:else}
            <input placeholder={defaults.find(d => d.name === r)?.value ?? ''} bind:value={overrides[r]} />
          {/if}
        </label>
      {/each}
    </div>
  {/if}

  <div class="frame">
    <div class="cap" aria-hidden="true"><i class:live={waiting === 'continue' || waiting === 'choice'}></i><span>{waiting === 'idle' ? 'Ready' : waiting === 'done' ? 'Finished' : 'Playing'}</span></div>
    <div class="screen" bind:this={box}>
      {#if !graph || blocked}
        <div class="idle"><span class="glyph warn" aria-hidden="true">!</span><p class="sys">Fix the red problems below to play this conversation.</p></div>
      {:else if waiting === 'idle'}
        <div class="idle"><span class="glyph" aria-hidden="true">▶</span><p class="sys">Press Play to read the conversation as the player will.</p></div>
      {/if}
      {#each log as s}
        {#if s.k === 'line'}
          <div class="line">
            {#if s.speaker !== 'Narrator'}<div class="who">{s.speaker}:</div>{/if}
            <div class:narr={s.speaker === 'Narrator'} class="text">{s.text}</div>
          </div>
        {:else if s.k === 'choices'}
          <ol class="choices">
            {#each s.options as o}
              <li><button disabled={waiting !== 'choice' || s !== lastChoices} onclick={() => choose(o.id)}>{o.menu}</button></li>
            {/each}
          </ol>
        {:else if s.k === 'set'}
          {#each s.changes as c}<p class="sys mem">✎ {friendly(c.split(':')[0])}: {c.split(':').slice(1).join(':').replace(/true/g, 'yes').replace(/false/g, 'no')}</p>{/each}
        {:else if s.k === 'call'}
          <p class="sys mem">⚙ {s.text}</p>
        {:else if s.k === 'end'}
          <p class="sys end">— The conversation ends —</p>
        {:else}
          <p class="err">{s.message}</p>
        {/if}
      {/each}
      {#if waiting === 'continue'}<button class="cont" onclick={next}>Continue…</button>{/if}
    </div>
  </div>
</div>

<style>
  .pv { display: flex; flex-direction: column; gap: .6rem; min-height: 0; flex: 1; }
  .bar { display: flex; gap: .4rem; align-items: center; }
  .play { padding: .55rem 1.2rem; }
  .vbtn { color: #d8cfbd; border: 1px solid #ffffff1f; }
  .vbtn:hover:not(:disabled) { color: #fff; background: #ffffff12; }
  .vbtn.on { color: var(--brass-2); border-color: #c9a45c77; background: #c9a45c1a; }

  .frame {
    position: relative; flex: 1; min-height: 18rem; display: flex; flex-direction: column; border-radius: 12px; overflow: hidden;
    background: radial-gradient(ellipse 120% 70% at 30% 0%, #24272d, #0b0c0f 70%);
    box-shadow: 0 0 0 1px #000, 0 0 0 4px #2a2620, 0 0 0 5px #c9a45c50, 0 20px 40px -20px #000;
  }
  .frame::after { content: ""; position: absolute; inset: 0; pointer-events: none; background: linear-gradient(180deg, #ffffff08, transparent 25%), radial-gradient(ellipse at 50% 120%, #00000080, transparent 60%); }
  .cap { display: flex; align-items: center; gap: .5rem; padding: .45rem .8rem; border-bottom: 1px solid #ffffff12; background: #ffffff06; font-family: var(--mono); font-size: .6rem; letter-spacing: .18em; text-transform: uppercase; color: #8a8273; }
  .cap i { width: .45rem; height: .45rem; border-radius: 50%; background: #3b3a37; transition: background-color .3s, box-shadow .3s; }
  .cap i.live { background: #e0574a; box-shadow: 0 0 8px #e0574aaa; }
  .screen { flex: 1; min-height: 0; overflow: auto; padding: 1.1rem 1.2rem 1.4rem; color: #ebe4d6; font-family: var(--serif); scrollbar-color: #ffffff30 transparent; }
  .idle { height: 100%; min-height: 13rem; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: .8rem; text-align: center; padding: 1rem; }
  .glyph { display: grid; place-items: center; width: 3.2rem; height: 3.2rem; border-radius: 50%; border: 1px solid #c9a45c66; color: var(--brass-2); font-size: 1.1rem; padding-left: .15rem;
           background: radial-gradient(circle, #c9a45c1f, transparent 70%); animation: glow 3s ease-in-out infinite; }
  .glyph.warn { color: #f08b80; border-color: #f08b8066; background: radial-gradient(circle, #f08b801a, transparent 70%); padding-left: 0; font-family: var(--display); font-weight: 700; }
  @keyframes glow { 50% { box-shadow: 0 0 18px #c9a45c33; } }
  .idle .sys { max-width: 15rem; margin: 0; font-size: .85rem; }
  .line { margin: 0 0 1rem; animation: type-in .35s var(--ease) backwards; }
  @keyframes type-in { from { opacity: 0; transform: translateY(4px); } }
  .who { color: #dcae62; text-transform: uppercase; font-family: var(--sans); font-weight: 650; font-size: .72rem; letter-spacing: .1em; margin-bottom: .2rem; }
  .text { font-size: 1.03rem; line-height: 1.55; padding-left: .75rem; }
  .text.narr { font-style: italic; color: #cbc3b4; padding-left: 0; }
  .choices { margin: .3rem 0 1rem; padding: 0 0 0 1.2rem; color: #6d8e98; animation: type-in .35s var(--ease) backwards; }
  .choices li { padding-left: .2rem; }
  .choices li::marker { font-family: var(--sans); font-size: .85em; }
  .choices button { all: unset; display: block; cursor: pointer; color: #93bfcb; font-family: var(--serif); line-height: 1.45; padding: .28rem .5rem; margin-left: -.5rem; border-radius: 6px; transition: background-color .15s, color .15s; }
  .choices button:hover:not(:disabled), .choices button:focus-visible { color: #fff; background: #93bfcb1f; }
  .choices button:focus-visible { outline: 2px solid var(--brass-2); outline-offset: 1px; }
  .choices button:disabled { cursor: default; }
  .sys { color: #8d877c; font-family: var(--sans); font-size: .82rem; margin: 0 0 .6rem; }
  .mem { display: inline-block; font-family: var(--mono); font-size: .74rem; color: #a9d2b5; background: #6fd3940f; border: 1px solid #6fd39433; border-radius: 5px; padding: .15rem .5rem; margin-right: .3rem; }
  .end { text-align: center; margin-top: .6rem; font-family: var(--mono); font-size: .7rem; letter-spacing: .16em; text-transform: uppercase; color: #a39a88; }
  .err { color: #f08b80; font-family: var(--sans); font-size: .88rem; }
  .cont { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: .4rem; color: #e6c784; font-family: var(--sans); font-weight: 600; font-size: .9rem; padding: .3rem .6rem; margin-left: -.6rem; border-radius: 6px; transition: background-color .15s; animation: nudge 1.8s ease-in-out infinite; }
  .cont:hover, .cont:focus-visible { background: #e6c7841a; }
  .cont:focus-visible { outline: 2px solid var(--brass-2); }
  @keyframes nudge { 50% { transform: translateX(3px); } }
  .vars { background: var(--sheet) var(--grain); border: 1px solid var(--line); border-radius: 10px; padding: .75rem .8rem; display: grid; gap: .4rem; font-size: .88rem; color: var(--ink); animation: type-in .25s var(--ease); }
  .vars p { margin: 0 0 .2rem; color: var(--muted); }
  .vars label { display: grid; grid-template-columns: 1fr 7rem; gap: .5rem; align-items: center; }
  .vars span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 560; }
  .vars input, .vars select { padding: .3rem .45rem; }
  .vars select { padding-right: 1.8rem; }
</style>
