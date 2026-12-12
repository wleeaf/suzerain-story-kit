<script lang="ts">
  // Plays the selected conversation with the game's flow rules, from its compiled form.
  import { Preview, type Step } from '../lib/preview.ts';
  import type { Compiled } from '../lib/compile.ts';
  import { app } from '../lib/state.svelte.ts';
  import { parseDefault, type Value } from '../lib/expr.ts';

  let { compiled, convKey }: { compiled: Compiled; convKey: string } = $props();
  let log = $state<Step[]>([]);
  let p: Preview | null = null;
  let waiting = $state<'continue' | 'choice' | 'done' | 'idle'>('idle');
  let overrides = $state<Record<string, string>>({});
  let showVars = $state(false);

  const names = $derived(new Map((app.index?.entities.CharacterData ?? []).map(c => [c.id, c.player ? 'You' : c.title || c.name])));
  const graph = $derived(compiled.graphs[convKey]);
  const reads = $derived.by(() => {
    const s = new Set<string>();
    for (const n of Object.values(graph?.nodes ?? {})) for (const m of (n.Expression ?? '').matchAll(/[A-Za-z_]\w*\.[A-Za-z_]\w*/g)) s.add(m[0]);
    return [...s].sort();
  });
  // The mod's variables as compiled (including flags the editor adds), then the game's that this conversation reads.
  const defaults = $derived([...(compiled.files._Variables?.items ?? []), ...(app.index?.variables ?? []).filter(v => reads.includes(v.name))]);

  function start() {
    if (!graph) return;
    const ov: Record<string, Value> = {};
    for (const [k, v] of Object.entries(overrides)) {
      if (v === '') continue;
      const d = defaults.find(x => x.name === k);
      ov[k] = parseDefault(d?.type ?? 'String', v);
    }
    p = new Preview(structuredClone($state.snapshot(graph)) as any, defaults, id => names.get(id) ?? '?', ov);
    log = [];
    push(p.advance());
  }
  function push(steps: Step[]) {
    log = [...log, ...steps];
    const last = steps.at(-1);
    waiting = !last || last.k === 'end' || last.k === 'error' ? 'done' : last.k === 'choices' ? 'choice' : 'continue';
  }
  const next = () => p && push(p.advance());
  const choose = (id: string) => { if (!p) return; log = log.map(s => (s.k === 'choices' ? { ...s, options: s.options.filter(o => o.id === id) } : s)); push(p.choose(id)); };
  $effect(() => { void convKey; log = []; waiting = 'idle'; });
</script>

<div class="pv">
  <div class="bar">
    <button class="primary" onclick={start} disabled={!graph}>{waiting === 'idle' ? '▶ Play' : '↺ Restart'}</button>
    {#if reads.length}<button onclick={() => (showVars = !showVars)}>Variables ({reads.length})</button>{/if}
  </div>
  {#if showVars}
    <div class="vars">
      <small>Start values for this run (empty: the default)</small>
      {#each reads as r}
        <label><code>{r}</code><input placeholder={defaults.find(d => d.name === r)?.value ?? '?'} bind:value={overrides[r]} /></label>
      {/each}
    </div>
  {/if}
  {#if !graph}<p class="muted">Fix the problems listed below to preview.</p>{/if}
  <div class="log">
    {#each log as s}
      {#if s.k === 'line'}
        <p class="line"><b>{s.speaker}</b>{#if s.stage}<i> ({s.stage})</i>{/if}<br />{s.text}</p>
      {:else if s.k === 'choices'}
        <div class="choices">
          {#each s.options as o, i}<button disabled={waiting !== 'choice'} onclick={() => choose(o.id)}>{i + 1}. {o.menu}</button>{/each}
        </div>
      {:else if s.k === 'set'}
        {#each s.changes as c}<p class="sys">⚙ {c}</p>{/each}
      {:else if s.k === 'call'}
        <p class="sys">⚙ {s.text}</p>
      {:else if s.k === 'end'}
        <p class="sys end">— end of conversation ({s.reason}) —</p>
      {:else}
        <p class="err">{s.message}</p>
      {/if}
    {/each}
    {#if waiting === 'continue'}<button class="cont" onclick={next}>Continue ▸</button>{/if}
  </div>
</div>

<style>
  .pv { display: flex; flex-direction: column; gap: .5rem; min-height: 0; }
  .bar { display: flex; gap: .4rem; }
  .log { overflow: auto; display: flex; flex-direction: column; gap: .4rem; padding-right: .3rem; }
  .line { margin: 0; font-family: var(--serif); font-size: 1rem; line-height: 1.45; }
  .line b { font-family: var(--sans); font-size: .75rem; text-transform: uppercase; letter-spacing: .06em; color: var(--accent); }
  .choices { display: flex; flex-direction: column; gap: .3rem; }
  .choices button { text-align: left; font-family: var(--serif); font-size: .95rem; }
  .sys { margin: 0; color: var(--muted); font-size: .8rem; font-family: var(--mono); }
  .end { text-align: center; margin-top: .5rem; }
  .err { color: var(--bad); margin: 0; }
  .cont { align-self: flex-start; }
  .vars { display: grid; gap: .25rem; background: var(--card); padding: .5rem; border-radius: 6px; }
  .vars label { display: grid; grid-template-columns: 1fr 6rem; gap: .4rem; align-items: center; font-size: .8rem; }
  .muted { color: var(--muted); }
</style>
