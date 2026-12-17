<script lang="ts">
  // The frame of every wizard: a dialog over the editor with the steps on the left (done, this one, to come), the step's
  // questions on the right, and Back / Next (Finish on the last step) under them. It knows nothing about what a wizard
  // makes: the wizard gives its steps, says whether the step's answers are enough to go on, draws each step
  // (`children`, given the step's number) and does the work in `onfinish`. A step already done can be opened again
  // from the list. Escape or the close button asks `onclose`.
  //
  //   <WizardDialog title="New conversation" steps={['What it’s about', 'Who and when', 'Check and add']}
  //     bind:step canNext={!!title} onclose={closeWizard} onfinish={make}>
  //     {#snippet children(n)}{#if n === 0}…{:else if n === 1}…{/if}{/snippet}
  //   </WizardDialog>
  import { tick, type Snippet } from 'svelte';

  let { title, steps, step = $bindable(0), canNext = true, finishLabel = 'Finish', subtitle = undefined, onclose, onfinish, children }: {
    title: string;
    /** the names of the steps, in order */
    steps: string[];
    step?: number;
    /** whether the answers of this step are enough to go on */
    canNext?: boolean;
    finishLabel?: string;
    /** a line under the step's heading (by step), if the wizard wants one */
    subtitle?: (step: number) => string;
    onclose: () => void;
    onfinish: () => void;
    children: Snippet<[number]>;
  } = $props();

  let body = $state<HTMLDivElement>();
  const last = $derived(step >= steps.length - 1);
  function next() { if (!canNext) return; if (last) onfinish(); else step++; }
  function back() { if (step > 0) step--; }
  // each step starts with its first box focused
  $effect(() => {
    void step;
    tick().then(() => body?.querySelector<HTMLElement>('input:not([type=hidden]), textarea, select, button')?.focus());
  });
  function key(e: KeyboardEvent) {
    if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); onclose(); }
    // Ctrl+Enter goes on from anywhere in the step
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); next(); }
  }
  const uid = $props.id();
</script>

<div class="wz-shade" role="presentation" onkeydown={key}>
  <div class="dlg" role="dialog" aria-modal="true" aria-labelledby="{uid}-t">
    <div class="dh"><b id="{uid}-t">{title}</b>
      <button class="ib" onclick={onclose} aria-label="Close" title="Close (Esc)">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg></button></div>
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
    <div class="df">
      <span class="prog"><span class="bar" style="--p: {((step + 1) / steps.length) * 100}%" aria-hidden="true"></span>Step {step + 1} of {steps.length}</span>
      <div class="r">
        {#if step > 0}<button onclick={back}>Back</button>{:else}<button onclick={onclose}>Cancel</button>{/if}
        <button class="primary" onclick={next} disabled={!canNext}>{last ? finishLabel : 'Next'}</button>
      </div>
    </div>
  </div>
</div>

<style>
  /* over the page, under the top bar and the status bar, beside the sidebar: the editor stays in sight around it */
  .wz-shade { position: fixed; top: var(--topbar); bottom: var(--statusbar); left: 236px; right: 0; z-index: 75; background: var(--shade); display: grid; place-items: center; padding: 1rem; overflow: auto; }
  .dlg { width: min(680px, 100%); max-height: 100%; background: var(--surface); border: 1px solid var(--line); border-radius: 9px; box-shadow: var(--pop-shadow);
         display: grid; grid-template-columns: 188px minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr) auto; overflow: hidden; }
  .dh { grid-column: 1 / -1; display: flex; justify-content: space-between; align-items: center; padding: 10px 12px 10px 18px; border-bottom: 1px solid var(--line); }
  .dh b { font-weight: 600; font-size: 1.04rem; }
  .ib { width: 28px; height: 28px; min-height: 0; padding: 0; display: grid; place-items: center; border: none; background: transparent; color: var(--muted); border-radius: 6px; }
  .ib:hover:not(:disabled) { background: var(--hover); color: var(--text); }
  .ib svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; }
  .steps { background: var(--bg); padding: 14px 10px; margin: 0; border-right: 1px solid var(--line); list-style: none; overflow: auto; }
  .steps li > * { all: unset; box-sizing: border-box; display: flex; gap: 9px; align-items: center; width: 100%; padding: 6px 8px; border-radius: 5px; color: var(--muted); }
  .steps li button { cursor: pointer; }
  .steps li button:hover { background: var(--hover); color: var(--text); }
  .steps li button:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  .steps i { font-style: normal; flex: none; width: 18px; height: 18px; border-radius: 50%; border: 1px solid var(--field-line); display: grid; place-items: center; font-size: .8rem; }
  .steps li.done i { background: var(--text-2); border-color: var(--text-2); color: var(--surface); }
  .steps li.cur > * { background: var(--surface); color: var(--text); font-weight: 500; }
  .steps li.cur i { border-color: var(--accent); color: var(--accent); }
  .dbody { padding: 18px 22px 12px; overflow: auto; min-height: 14rem; }
  .dbody h2 { font-size: 1.2rem; margin: 0 0 2px; }
  .sub { color: var(--muted); margin: 0 0 16px; }
  .df { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; padding: 10px 14px 10px 18px; border-top: 1px solid var(--line); }
  .prog { color: var(--muted); font-size: .9rem; display: flex; align-items: center; gap: 10px; }
  .bar { width: 120px; height: 3px; background: var(--line); border-radius: 2px; position: relative; overflow: hidden; }
  .bar::after { content: ""; position: absolute; inset: 0 auto 0 0; width: var(--p); background: var(--accent); }
  .r { margin-left: auto; display: flex; gap: 6px; }
  @media (max-width: 900px) { .wz-shade { left: 0; } }
  @media (max-width: 600px) {
    .wz-shade { padding: .5rem; place-items: stretch; }
    .dlg { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto minmax(0, 1fr) auto; }
    .steps { display: flex; gap: 4px; padding: 6px 8px; border-right: none; border-bottom: 1px solid var(--line); overflow-x: auto; }
    .steps li > * { white-space: nowrap; padding: 4px 6px; }
    .steps li:not(.cur) > * { font-size: 0; gap: 0; }
    .steps li:not(.cur) i { font-size: .8rem; }
    .bar { display: none; }
  }
</style>
