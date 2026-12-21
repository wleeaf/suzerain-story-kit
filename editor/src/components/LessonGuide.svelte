<script lang="ts">
  // The lesson the writer follows, one step at a time, in a bar that stays at the top of Write while they work.
  import { app, markLesson } from '../lib/state.svelte.ts';
  import { LESSONS, md, lessonSteps } from '../lib/lessons.ts';
  import { guide, setStep, follow, stopFollowing } from '../lib/guide.svelte.ts';

  const i = $derived(LESSONS.findIndex(l => l.id === guide.id));
  const lesson = $derived(i >= 0 ? LESSONS[i] : undefined);
  const steps = $derived(lesson ? lessonSteps(lesson, app.setup.os) : []);
  const at = $derived(Math.min(guide.step, Math.max(0, steps.length - 1)));
  const step = $derived(steps[at]);
  const next = $derived(i >= 0 ? LESSONS[i + 1] : undefined);
  let folded = $state(false);
  // what else stays at the top while the page scrolls (the right column, "pick a line") stays under the bar
  let height = $state(0);
  $effect(() => {
    document.documentElement.style.setProperty('--guide', `${lesson ? height : 0}px`);
    return () => document.documentElement.style.removeProperty('--guide');
  });
  function done() {
    if (!lesson) return;
    markLesson(lesson.id);
    if (next) follow(next.id); else stopFollowing();
  }
</script>

{#if lesson}
  <section class="guide" bind:offsetHeight={height} aria-label="The lesson you are following">
    <div class="gh">
      <span class="gl">Lesson {i + 1} · <a href="#/learn/{lesson.id}">{lesson.title}</a></span>
      {#if steps.length}<span class="gn">Step {at + 1} of {steps.length}{step?.head ? ` · ${step.head}` : ''}</span>{/if}
      <span class="gb">
        {#if !folded}
          <button class="small" onclick={() => setStep(at - 1)} disabled={at === 0}>← Back</button>
          {#if at < steps.length - 1}<button class="primary small" onclick={() => setStep(at + 1)}>Next step →</button>
          {:else}<button class="primary small" onclick={done} title={next ? `Next lesson: ${next.title}` : undefined}>{next ? 'Done · next lesson →' : 'Done'}</button>{/if}
        {/if}
        <button class="ghost small" onclick={() => (folded = !folded)} aria-expanded={!folded}>{folded ? 'Show' : 'Fold'}</button>
        <button class="ghost small" onclick={stopFollowing} title="Stop following this lesson">Close</button>
      </span>
    </div>
    {#if !folded}
      {#if step}
        <p class="gt">{@html md(step.text, app.mod)}</p>
        {#if step.see}<p class="gsee"><b>You should see:</b> {@html md(step.see, app.mod)}</p>{/if}
      {:else}
        <p class="gt">{lesson.summary} There is nothing to click here: <a href="#/learn/{lesson.id}">read the lesson</a>.</p>
      {/if}
    {/if}
  </section>
{/if}

<style>
  :global(.guide code.line), :global(code.line) { display: block; margin: .3rem 0; padding: .35rem .6rem; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface-2); white-space: pre-wrap; overflow-wrap: anywhere; }
  .guide { position: sticky; top: var(--topbar); z-index: 15; max-width: 56rem; margin: 0 auto 1.4rem; padding: .5rem .9rem .6rem; background: var(--surface); border: 1px solid var(--accent-line); border-left: 4px solid var(--accent); border-radius: 0 0 8px 8px; box-shadow: 0 4px 14px #0001; }
  .gh { display: flex; align-items: center; flex-wrap: wrap; gap: .2rem .8rem; }
  .gl { font-weight: 650; font-size: .92rem; }
  .gn { font-size: .85rem; color: var(--muted); }
  .gb { margin-left: auto; display: flex; gap: .3rem; }
  .gt { margin: .35rem 0 0; font-size: 1rem; line-height: 1.5; }
  .gsee { margin: .3rem 0 0; padding: .25rem .6rem; font-size: .88rem; line-height: 1.45; border-left: 3px solid var(--good); background: var(--good-soft); border-radius: 4px; }
</style>
