<script lang="ts">
  // The frame of every wizard: a page of its own in the editor's page area (the page it was opened from waits, hidden,
  // until it closes), with its title, the steps on the left (done, this one, to come), the step's questions on the
  // right, and Back / Next (Finish on the last step) in a bar that stays at the bottom of the window. It knows nothing about what a wizard
  // makes: the wizard gives its steps, says whether the step's answers are enough to go on, draws each step
  // (`children`, given the step's number) and does the work in `onfinish`. A step already done can be opened again
  // from the list. Escape, Cancel or the close button calls `onclose`,
  // after asking when something was entered (`answers` against `start`, the answers a new one of these starts with), and so
  // does leaving for another page or wizard.
  //
  //   <WizardDialog title="New conversation" steps={['What it’s about', 'Who and when', 'Check and add']}
  //     answers={a} start={newConversationAnswers()} bind:step canNext={!!title} onclose={closeWizard} onfinish={make}>
  //     {#snippet children(n)}{#if n === 0}…{:else if n === 1}…{/if}{/snippet}
  //   </WizardDialog>
  import { tick, type Snippet } from 'svelte';
  import { ui } from '../../lib/workbench.svelte.ts';
  import { leaving, mayLeave } from '../../lib/router.svelte.ts';
  import { entered } from '../../lib/wizards/common.ts';

  let { title, steps, step = $bindable(0), canNext = true, finishLabel = 'Finish', subtitle = undefined, answers = undefined, start = undefined, filled = [], onclose, onfinish, children }: {
    title: string;
    /** the names of the steps, in order */
    steps: string[];
    step?: number;
    /** whether the answers of this step are enough to go on */
    canNext?: boolean;
    finishLabel?: string;
    /** a line under the step's heading (by step), if the wizard wants one */
    subtitle?: (step: number) => string;
    /** the wizard's answers, and the ones it opened with: closing asks first when they differ */
    answers?: object;
    start?: object;
    /** answers this wizard fills in by itself, beside the usual ones (wizards/common.ts entered) */
    filled?: string[];
    onclose: () => void;
    onfinish: () => void;
    children: Snippet<[number]>;
  } = $props();

  let body = $state<HTMLDivElement>();
  const last = $derived(step >= steps.length - 1);
  function next() { if (!canNext) return; if (last) onfinish(); else step++; }
  function back() { if (step > 0) step--; }
  $effect(() => {
    const ask = () => !answers || !start || !entered($state.snapshot(answers), start, filled)
      || confirm(`Close “${title}”? What you entered here isn’t in your mod yet, and is lost.`);
    leaving.ask = ask;
    return () => { if (leaving.ask === ask) leaving.ask = null; };
  });
  function leave() { if (mayLeave()) onclose(); }
  // each step starts with its first box focused (or the one the step marks: the words of a line, not who says it)
  $effect(() => {
    void step;
    tick().then(() => (body?.querySelector<HTMLElement>('[data-first]') ?? body?.querySelector<HTMLElement>('input:not([type=hidden]), textarea, select, button'))?.focus());
  });
  function key(e: KeyboardEvent) {
    if (e.key === 'Escape' && !e.defaultPrevented) {
      e.preventDefault();
      // Escape closes what is over the wizard first (the sidebar drawer, the mod menu), then the wizard
      if (ui.drawer || ui.modMenu) { ui.drawer = false; ui.modMenu = false; return; }
      if (!ui.search) leave();
    }
    // Ctrl+Enter goes on from anywhere in the step
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); next(); }
  }
  const uid = $props.id();
</script>

<svelte:window onkeydown={key} />
<section class="wz" aria-labelledby="{uid}-t">
  <div class="dh">
    <div><p class="kind">Step-by-step</p><h1 id="{uid}-t">{title}</h1></div>
    <button class="ghost small" onclick={leave} title="Close without adding anything (Esc)">
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>Close</button>
  </div>
  <div class="cols">
    <ol class="steps" aria-label="Steps">
      {#each steps as s, i}
        <li class:done={i < step} class:cur={i === step} aria-current={i === step ? 'step' : undefined}>
          {#if i < step}<button onclick={() => (step = i)}><i aria-hidden="true">✓</i>{s}</button>
          {:else}<span><i aria-hidden="true">{i + 1}</i>{s}</span>{/if}
        </li>
      {/each}
    </ol>
    <div class="dbody" bind:this={body}>
      <h2>{steps[step]}</h2>
      {#if subtitle?.(step)}<p class="sub">{subtitle(step)}</p>{/if}
      {@render children(step)}
    </div>
  </div>
  <div class="df">
    <span class="prog"><span class="bar" style="--p: {((step + 1) / steps.length) * 100}%" aria-hidden="true"></span>Step {step + 1} of {steps.length}</span>
    <div class="r">
      {#if step > 0}<button onclick={back}>Back</button>{:else}<button onclick={leave}>Cancel</button>{/if}
      <button class="primary" onclick={next} disabled={!canNext}>{last ? finishLabel : 'Next'}</button>
    </div>
  </div>
</section>

<style>
  /* a page like the editor's other pages: in the page area beside the sidebar, scrolling with the document; the bar
     with Back / Next stays at the bottom of the window, over the status bar */
  .wz { min-height: calc(100vh - var(--topbar) - var(--statusbar)); display: flex; flex-direction: column; background: var(--surface); }
  .dh { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; padding: 1.6rem 2.2rem 1.1rem; border-bottom: 1px solid var(--line); }
  .kind { margin: 0 0 .5rem; font-size: .85rem; font-weight: 600; color: var(--muted); }
  .dh h1 { margin: 0; }
  .dh button { flex: none; display: inline-flex; align-items: center; gap: 6px; }
  .dh svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; }
  .cols { flex: 1; display: grid; grid-template-columns: 220px minmax(0, 46rem); gap: 0 2.4rem; padding: 1.4rem 2.2rem 2rem; align-items: start; align-content: start; }
  .steps { position: sticky; top: calc(var(--topbar) + 1rem); padding: 0; margin: 0; list-style: none; }
  .steps li > * { all: unset; box-sizing: border-box; display: flex; gap: 9px; align-items: center; width: 100%; padding: 6px 8px; border-radius: 5px; color: var(--muted); }
  .steps li button { cursor: pointer; }
  .steps li button:hover { background: var(--hover); color: var(--text); }
  .steps li button:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  .steps i { font-style: normal; flex: none; width: 18px; height: 18px; border-radius: 50%; border: 1px solid var(--field-line); display: grid; place-items: center; font-size: .8rem; }
  .steps li.done i { background: var(--text-2); border-color: var(--text-2); color: var(--surface); }
  .steps li.cur > * { background: var(--hover); color: var(--text); font-weight: 500; }
  .steps li.cur i { border-color: var(--accent); color: var(--accent); }
  .dbody { min-width: 0; }
  .dbody h2 { font-size: 1.2rem; margin: 0 0 2px; }
  .sub { color: var(--muted); margin: 0 0 16px; }
  .df { position: sticky; bottom: var(--statusbar); z-index: 5; display: flex; align-items: center; gap: 8px; padding: 10px 2.2rem; background: var(--surface); border-top: 1px solid var(--line); }
  .prog { color: var(--muted); font-size: .9rem; display: flex; align-items: center; gap: 10px; }
  .bar { width: 120px; height: 3px; background: var(--line); border-radius: 2px; position: relative; overflow: hidden; }
  .bar::after { content: ""; position: absolute; inset: 0 auto 0 0; width: var(--p); background: var(--accent); }
  .r { margin-left: auto; display: flex; gap: 6px; }
  @media (max-width: 1100px) { .dh, .cols, .df { padding-left: 1.5rem; padding-right: 1.5rem; } .cols { grid-template-columns: 190px minmax(0, 1fr); gap: 0 1.6rem; } }
  @media (max-width: 700px) {
    .dh { padding: 1rem .9rem .8rem; }
    .cols { grid-template-columns: minmax(0, 1fr); padding: 0 .9rem 1.5rem; }
    .steps { position: static; display: flex; gap: 4px; margin: 0 -.9rem 1rem; padding: 6px .9rem; border-bottom: 1px solid var(--line); overflow-x: auto; }
    .steps li > * { white-space: nowrap; padding: 4px 6px; }
    .steps li:not(.cur) > * { font-size: 0; gap: 0; }
    .steps li:not(.cur) i { font-size: .8rem; }
    .df { padding: 8px .9rem; }
    .bar { display: none; }
  }
</style>
