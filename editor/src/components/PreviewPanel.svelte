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
    <button class="primary" onclick={start} disabled={!graph}>{waiting === 'idle' ? '▶ Play' : '↺ Play again'}</button>
    {#if reads.length}<button class="ghost" onclick={() => (showVars = !showVars)}>Starting values</button>{/if}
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

  <div class="screen" bind:this={box}>
    {#if !graph || blocked}
      <p class="sys">Fix the red problems below to play this conversation.</p>
    {:else if waiting === 'idle'}
      <p class="sys">Press Play to read the conversation as the player will.</p>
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
        {#each s.changes as c}<p class="sys">✎ {friendly(c.split(':')[0])}: {c.split(':').slice(1).join(':').replace(/true/g, 'yes').replace(/false/g, 'no')}</p>{/each}
      {:else if s.k === 'call'}
        <p class="sys">⚙ {s.text}</p>
      {:else if s.k === 'end'}
        <p class="sys end">— The conversation ends —</p>
      {:else}
        <p class="err">{s.message}</p>
      {/if}
    {/each}
    {#if waiting === 'continue'}<button class="cont" onclick={next}>Continue…</button>{/if}
  </div>
</div>

<style>
  .pv { display: flex; flex-direction: column; gap: .5rem; min-height: 0; flex: 1; }
  .bar { display: flex; gap: .4rem; }
  .screen { background: #0d0d0d; color: #e9e4da; border-radius: var(--radius); padding: 1rem 1.1rem; min-height: 16rem; overflow: auto; flex: 1;
            font-family: var(--serif); box-shadow: inset 0 0 0 1px #000; }
  .line { margin: 0 0 .9rem; }
  .who { color: #d7a75f; text-transform: uppercase; font-size: .82rem; letter-spacing: .04em; margin-bottom: .15rem; }
  .text { font-size: 1rem; line-height: 1.5; padding-left: .7rem; }
  .text.narr { font-style: italic; color: #cfc8bb; padding-left: 0; }
  .choices { margin: .3rem 0 .9rem 1.1rem; padding: 0; color: #8fb8c4; }
  .choices button { all: unset; cursor: pointer; color: #8fb8c4; font-family: var(--serif); line-height: 1.5; padding: .1rem 0; }
  .choices button:hover:not(:disabled) { color: #fff; text-decoration: underline; }
  .choices button:disabled { cursor: default; }
  .sys { color: #8d877c; font-family: var(--sans); font-size: .82rem; margin: 0 0 .6rem; }
  .end { text-align: center; margin-top: .4rem; }
  .err { color: #f08b80; font-family: var(--sans); font-size: .88rem; }
  .cont { all: unset; cursor: pointer; color: #e2c48c; font-weight: 600; }
  .cont:hover { text-decoration: underline; }
  .vars { background: var(--sheet); border: 1px solid var(--line); border-radius: 8px; padding: .6rem .7rem; display: grid; gap: .35rem; font-size: .88rem; }
  .vars p { margin: 0 0 .2rem; color: var(--muted); }
  .vars label { display: grid; grid-template-columns: 1fr 7rem; gap: .5rem; align-items: center; }
  .vars span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .vars input, .vars select { padding: .3rem .45rem; }
</style>
