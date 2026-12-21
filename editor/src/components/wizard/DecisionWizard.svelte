<script lang="ts">
  // "A new decision whose choices change the numbers": what is decided, the choices with what each raises or lowers,
  // and when and where it comes up. Makes a decision and opens it in the editor.
  import WizardDialog from './WizardDialog.svelte';
  import StatRows from './parts/StatRows.svelte';
  import When from './parts/When.svelte';
  import Summary from './parts/Summary.svelte';
  import { app } from '../../lib/state.svelte.ts';
  import { sources } from '../../lib/types/schema.ts';
  import { changesOf, momentOf } from '../../lib/wizards/common.ts';
  import { changeText } from '../../lib/convtable.ts';
  import { closeWizard } from '../../lib/workbench.svelte.ts';
  import { finishWizard } from '../../lib/wizards/run.svelte.ts';
  import { decisionWizard, newDecisionAnswers } from '../../lib/wizards/decision.ts';

  let step = $state(0);
  const a = $state(newDecisionAnswers());
  const filled = $derived(a.choices.filter(c => c.text.trim()));
  const can = $derived([!!a.title.trim(), filled.length >= 1, true, true][step]);
  const moment = $derived(a.turn ? momentOf(app.index, app.mod.pack, a.turn, a.part) : null);
  const place = $derived(sources.places(app.index, app.mod).find(p => p.value === a.token)?.label ?? a.token);
  const STEPS = ['What is decided', 'The choices', 'When and where', 'Check and add'];
  const SUBS = ['A card on the map: a title and a few sentences on what is going on.', 'Each choice can raise or lower some of the story’s numbers. Two to four choices work best.',
    'Pick a turn and the editor finds a moment in it. You can fine-tune it in the editor.', 'This is what will be added to your mod. Undo takes it all back in one go.'];
</script>

<WizardDialog title="New decision" steps={STEPS} answers={a} start={newDecisionAnswers()} bind:step canNext={can} finishLabel="Add the decision" onclose={closeWizard}
  onfinish={() => finishWizard(decisionWizard(app.index, $state.snapshot(a)))} subtitle={n => SUBS[n]}>
  {#snippet children(n)}
    {#if n === 0}
      <label class="field"><span>Title</span><input bind:value={a.title} placeholder="e.g. A Bridge for Havas" /></label>
      <label class="field"><span>What is going on</span><textarea rows="4" bind:value={a.description} placeholder="The engineers of Havas ask for a bridge over the river."></textarea></label>
    {:else if n === 1}
      <ol class="choices">
        {#each a.choices as c, i}
          <li>
            <div class="head"><label class="field grow"><span>Choice {String.fromCharCode(65 + i)}</span><input bind:value={c.text} placeholder={i === 0 ? 'e.g. Fund the bridge' : 'e.g. Not now'} /></label>
              {#if a.choices.length > 1}<button class="small ghost" onclick={() => a.choices.splice(i, 1)}>Remove</button>{/if}</div>
            <StatRows bind:rows={c.rows} max={4} />
          </li>
        {/each}
      </ol>
      {#if a.choices.length < 4}<button class="small" onclick={() => a.choices.push({ text: '', rows: [] })}>+ Another choice</button>{/if}
    {:else if n === 2}
      <When bind:turn={a.turn} bind:part={a.part} bind:token={a.token} word="The decision" />
    {:else}
      <Summary rows={[
        ['Title', a.title.trim()],
        ...filled.map((c, i) => [`Choice ${String.fromCharCode(65 + i)}`, `${c.text.trim()}${changesOf(c.rows) ? `\n${changeText(changesOf(c.rows))}` : ''}`] as [string, string]),
        ['When', moment ? `Turn ${moment.turn}, with “${moment.title}”` : 'Not placed yet: choose when in the editor'],
        ['Where', place || 'No place on the map yet'],
      ]} next="It opens in the editor, where you can give a choice a rule, or more changes." />
    {/if}
  {/snippet}
</WizardDialog>

<style>
  .choices { list-style: none; margin: 0 0 10px; padding: 0; }
  .choices li { padding: 4px 0 8px; border-bottom: 1px solid var(--line-2); margin-bottom: 8px; }
  .head { display: flex; gap: 8px; align-items: flex-end; }
  .head .grow { flex: 1; min-width: 0; }
  .head button { margin-bottom: .9rem; }
</style>
