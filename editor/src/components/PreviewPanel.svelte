<script lang="ts">
  // Plays the conversation the way the game does, in a panel that looks like the game's. With `onpick`, a line that
  // was played (or a choice that was taken) can be clicked to find it in the form beside it (the game conversation edit).
  import { modCharacters } from '../lib/ids.ts';
  import { Preview, GamePreview, type Step } from '../lib/preview.ts';
  import { app, build } from '../lib/state.svelte.ts';
  import { graphOf } from '../lib/sync.svelte.ts';
  import { parseDefault, type Value } from '../lib/expr.ts';
  import { friendly } from '../lib/vars.svelte.ts';
  import { ms } from '../lib/motion.ts';
  import Typed from './Typed.svelte';
  import { NARRATION } from '../lib/kinds.ts';

  let { convKey, onpick }: { convKey: string; onpick?: (id: string) => void } = $props();
  let log = $state<Step[]>([]);
  let p: Preview | GamePreview | null = null;
  let waiting = $state<'continue' | 'choice' | 'done' | 'idle'>('idle');
  let overrides = $state<Record<string, string | number | null>>({});
  const numeric = (t: string) => t === 'Integer' || t === 'Float' || t === 'Number';
  let showVars = $state(false);
  let box: HTMLDivElement;

  const names = $derived(new Map([...(app.index?.entities.CharacterData ?? []), ...modCharacters(app.mod)].map(c => [c.id, c.player ? 'YOU' : (c.title || c.name)])));
  // the italic player characters: what they "say" is an action
  const actors = $derived(new Set((app.index?.entities.CharacterData ?? []).filter(c => c.player && /italic/i.test(c.name)).map(c => c.id)));
  // the player characters: only their lines are the player's choices (a narration event's lines carry its heading)
  const players = $derived(new Set((app.index?.entities.CharacterData ?? []).filter(c => c.player).map(c => c.id)));
  const graph = $derived(graphOf(convKey));
  /** What it is, in the messages: a narration event of the mod, or a conversation. */
  const what = $derived(app.mod.conversations.find(c => c.key === convKey)?.type === NARRATION ? 'narration event' : 'conversation');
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
    p = g.players ? new GamePreview(g, defaults, id => names.get(id) ?? '?', ov, isAction) : new Preview(g, defaults, id => names.get(id) ?? '?', ov, isAction, players.size ? id => players.has(id) : undefined);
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
      {#if !app.index}
        <p class="sys warn"><span class="glyph" aria-hidden="true">!</span>Connect your game (in Set up) to play this {what}.</p>
      {:else if !graph || blocked}
        <p class="sys warn"><span class="glyph" aria-hidden="true">!</span>Fix the red problems below to play this {what}.</p>
      {:else if waiting === 'idle'}
        <p class="sys"><span class="glyph" aria-hidden="true">▶</span>Press Play to read the {what} as the player will.</p>
      {/if}
      {#key run}
      {#each log as s, i}
        {#if s.k === 'line'}
          {#snippet said()}
            {#if s.speaker !== 'Narrator'}<span class="tx-who"><Typed text={`${s.speaker}:`} delay={delays[i] ?? 0} /></span>{/if}
            <span class:tx-narr={s.speaker === 'Narrator'} class="tx-text"><Typed text={s.text} delay={(delays[i] ?? 0) + (s.speaker !== 'Narrator' ? ms(60 + s.speaker.length * CHAR) : 0)} /></span>
          {/snippet}
          {#if onpick && s.id}
            <button class="tx-line pick" title="Show this line in the list" onclick={() => onpick(s.id!)}>{@render said()}</button>
          {:else}<div class="tx-line">{@render said()}</div>{/if}
        {:else if s.k === 'choices'}
          {@const live = waiting === 'choice' && s === lastChoices}
          <ol class="choices tx-ballot" class:decided={!live} style="--d: {delays[i] ?? 0}ms" onanimationend={focusPrinted}>
            {#each s.options as o}
              <li class:picked={!live}><button disabled={!live && !onpick} title={live ? undefined : 'Show this choice in the list'} onclick={() => (live ? choose(o.id) : onpick?.(o.id))}>{#if o.action}<em>{o.menu}</em>{:else}{o.menu}{/if}</button></li>
            {/each}
          </ol>
        {:else if s.k === 'set'}
          {#each s.changes as c}<p class="mem" style="--d: {delays[i] ?? 0}ms">+++ {friendly(c.split(':')[0])}: {c.split(':').slice(1).join(':').replace(/true/g, 'yes').replace(/false/g, 'no')}</p>{/each}
        {:else if s.k === 'call'}
          <p class="mem" style="--d: {delays[i] ?? 0}ms">+++ {s.text}</p>
        {:else if s.k === 'end'}
          <p class="end" style="--d: {delays[i] ?? 0}ms">— The {what} ends —</p>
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
      <p class="vh-cap">Starting values</p>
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
    <div class="keys">
      <button class="key play" onclick={start} disabled={!graph || blocked}>{waiting === 'idle' ? '▶ Play' : '↺ Play again'}</button>
      {#if reads.length}<button class="key vbtn" class:on={showVars} aria-pressed={showVars} onclick={() => (showVars = !showVars)}>Starting values</button>{/if}
      <span class="lamp" class:live={waiting === 'continue' || waiting === 'choice'} class:done={waiting === 'done'}><i aria-hidden="true"></i>{waiting === 'idle' ? 'Ready' : waiting === 'done' ? 'Finished' : 'Playing'}</span>
    </div>
  </div>
</div>

<style>
  /* fills its box (a fixed height beside a conversation) and never grows past it: the transcript (.feed) scrolls instead,
     so a long scene can't push the buttons over what comes after the box */
  .pv { display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .feed { flex: 1; min-height: 14rem; overflow: auto; display: flex; flex-direction: column; }
  .strip { margin-top: auto; width: 100%; min-height: 12rem; font-size: .95rem; border-radius: 8px 8px 0 0; border-bottom: none; }
  .strip.idle { display: flex; flex-direction: column; }
  .sys { display: flex; gap: .6rem; align-items: flex-start; margin: .2rem 0 0; font: 400 .92rem/1.45 var(--body); color: var(--telex-ink-2); }
  .glyph { flex: none; display: grid; place-items: center; width: 1.2rem; height: 1.45rem; font: 700 .8rem/1 var(--body); color: var(--accent); }
  .sys.warn { color: var(--bad); }
  .sys.warn .glyph { color: var(--bad); }

  .choices { animation: print .01s var(--d, 0ms) backwards; }
  .choices li { padding-top: .12rem; padding-bottom: .12rem; }
  .choices li::before { top: .5rem; }
  .choices li::after { top: .32rem; }
  .choices button { all: unset; display: block; cursor: pointer; font: 400 .95rem/1.45 var(--script); color: var(--telex-ink); padding: .18rem .4rem; margin-left: -.4rem; border-radius: 4px; }
  .choices button:hover:not(:disabled), .choices button:focus-visible { background: var(--accent-soft); }
  .choices button:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
  .choices button:disabled { cursor: default; }
  /* a played line that can be found in the list */
  .pick { all: unset; box-sizing: border-box; display: block; width: calc(100% + .8rem); margin-left: -.4rem; padding: 0 .4rem; border-radius: 4px; cursor: pointer; }
  .pick:hover, .pick:focus-visible { background: var(--accent-soft); }
  .pick:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
  .tx-line > span { display: block; }
  .choices.decided li::before { content: "✓"; display: grid; place-items: center; font: 700 .8rem/1 var(--body); color: var(--accent); }
  @keyframes print { from { visibility: hidden; } }
  .mem { margin: 0 0 .5rem; font: 600 .82rem/1.4 var(--body); color: var(--good); animation: print .01s var(--d, 0ms) backwards; }
  .end { text-align: center; margin: .9rem 0 0; font: 600 .85rem/1.3 var(--body); color: var(--telex-dim); animation: print .01s var(--d, 0ms) backwards; }
  .err { color: var(--bad); font: 600 .9rem/1.4 var(--body); animation: print .01s var(--d, 0ms) backwards; }
  .cont { margin: .2rem 0 0; animation: print .01s var(--d, 0ms) backwards; }

  /* the controls under the preview */
  .machine { flex: none; padding: .6rem .7rem; border: 1px solid var(--line); border-radius: 0 0 8px 8px; background: var(--surface-2); }
  .keys { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
  .play { background: var(--accent); color: var(--on-fill); border-color: var(--accent); }
  .play:hover:not(:disabled) { background: var(--accent-2); color: var(--on-fill); border-color: var(--accent-2); }
  .vbtn.on { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-2); }
  .lamp { margin-left: auto; display: inline-flex; align-items: center; gap: .4rem; font-size: .82rem; font-weight: 600; color: var(--muted); }
  .lamp i { width: .6rem; height: .6rem; border-radius: 50%; background: var(--line); }
  .lamp.live i { background: var(--live); }
  .lamp.done i { background: var(--good); }

  .vars { flex: none; margin: .5rem 0; background: var(--surface); border: 1px solid var(--line); border-radius: 8px; padding: .7rem .8rem .8rem; display: grid; gap: .35rem; font-size: .9rem; color: var(--text); max-height: 40vh; overflow: auto; }
  .vh-cap { margin: 0; font-weight: 650; border-bottom: 1px solid var(--line-2); padding-bottom: .35rem; }
  .vars p { margin: 0 0 .2rem; color: var(--text-2); }
  .vars label { display: grid; grid-template-columns: 1fr 7rem; gap: .5rem; align-items: center; border-bottom: 1px solid var(--line-2); padding-bottom: .3rem; }
  .vars span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  .vars input, .vars select { padding: .25rem .4rem; font-size: .92rem; min-height: 2rem; }
  .vars select { padding-right: 1.6rem; }
</style>
