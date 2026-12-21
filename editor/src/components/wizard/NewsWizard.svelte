<script lang="ts">
  import { callLabel } from '../../lib/convtable.ts';
  // "Publish a news article": which newspaper, the headline and the article, a picture, and when it comes out. Makes a
  // news article and opens it in the editor.
  import WizardDialog from './WizardDialog.svelte';
  import Choose from './parts/Choose.svelte';
  import Picture from './parts/Picture.svelte';
  import Remembers from './parts/Remembers.svelte';
  import Summary from './parts/Summary.svelte';
  import { app } from '../../lib/state.svelte.ts';
  import { storyName } from '../../lib/gameindex.ts';
  import { sources } from '../../lib/types/schema.ts';
  import { turnsOf } from '../../lib/wizards/common.ts';
  import { friendly } from '../../lib/vars.svelte.ts';
  import { describeCondition } from '../../lib/rules.ts';
  import { closeWizard } from '../../lib/workbench.svelte.ts';
  import { finishWizard } from '../../lib/wizards/run.svelte.ts';
  import { newNewsAnswers, newsWizard } from '../../lib/wizards/news.ts';

  let step = $state(0);
  const a = $state(newNewsAnswers());
  const papers = $derived(sources.newspapers(app.index, app.mod).map(p => ({ value: p.value, label: p.label ?? p.value, hint: p.detail })));
  $effect(() => { if (!a.newspaper && papers.length) a.newspaper = papers[0].value; });
  const turns = $derived(turnsOf(app.index, app.mod.pack));
  const WHEN = [
    { value: 'turn', label: 'On a turn', hint: 'It comes out in the news of that turn.' },
    { value: 'remembered', label: 'After something happened', hint: 'Once the story remembers it (the player signed something, picked an answer…).' },
    { value: 'change', label: 'When one of my choices publishes it', hint: 'In a choice or decision of your mod, add “Publish news article” and pick this one.' },
  ];
  const can = $derived([!!a.newspaper, !!a.headline.trim() && !!a.text.trim(), true, a.when !== 'remembered' || !!a.remembered.trim(), true][step]);
  const paper = $derived(papers.find(p => p.value === a.newspaper)?.label ?? a.newspaper);
  const whenText = $derived(a.when === 'turn' ? (a.turn > 1 ? `On turn ${a.turn}` : 'At once, on the first turn')
    : a.when === 'remembered' ? `Once ${describeCondition(a.remembered, friendly, callLabel)}${a.turn > 1 ? `, from turn ${a.turn}` : ''}` : 'When one of your choices publishes it');
  const STEPS = ['Which newspaper', 'The article', 'A picture', 'When it comes out', 'Check and add'];
  const SUBS = [`The newspapers of ${storyName(app.index, app.mod.pack)}, and your own.`, 'Newspapers lead with a short headline. A blank line starts a new paragraph.',
    'Optional. Printed above the article, as wide as the page.', 'It shows at the top of its newspaper on the day it comes out.', 'This is what will be added to your mod. Undo takes it all back in one go.'];
</script>

<WizardDialog title="New news article" steps={STEPS} answers={a} start={newNewsAnswers()} bind:step canNext={can} finishLabel="Add the article" onclose={closeWizard}
  onfinish={() => finishWizard(newsWizard(app.index, $state.snapshot(a)))} subtitle={n => SUBS[n]}>
  {#snippet children(n)}
    {#if n === 0}
      {#if papers.length}<Choose bind:value={a.newspaper} options={papers} label="Newspaper" />
      {:else}<div class="callout warn">{app.index ? `${storyName(app.index, app.mod.pack)} has no newspapers.` : 'Your game isn’t connected yet, so the editor doesn’t know the newspapers. Set up connects it.'}</div>{/if}
    {:else if n === 1}
      <label class="field"><span>Headline</span><input bind:value={a.headline} placeholder="e.g. Treasury Empty, Says Royal Advisor" /></label>
      <label class="field"><span>Article</span><textarea rows="7" bind:value={a.text} placeholder="Write it as the paper would print it"></textarea></label>
    {:else if n === 2}
      <Picture bind:value={a.picture} label="Picture" empty="No picture" />
    {:else if n === 3}
      <Choose bind:value={a.when} options={WHEN} label="When it comes out" />
      {#if a.when === 'remembered'}<Remembers bind:rule={a.remembered} label="What happened" />{/if}
      {#if a.when !== 'change' && turns.length}
        <label class="field"><span>{a.when === 'turn' ? 'Which turn?' : 'Not before turn'}</span>
          <select bind:value={a.turn}>{#each turns as t}<option value={t.no}>Turn {t.no}{t.title ? `: ${t.title}` : ''}</option>{/each}</select></label>
      {/if}
    {:else}
      <Summary rows={[['Newspaper', paper], ['Headline', a.headline.trim()], ['Article', a.text.trim().length > 160 ? a.text.trim().slice(0, 157) + '…' : a.text.trim()],
        ['Picture', a.picture.upload ? a.picture.upload.fileName : a.picture.name || 'None'], ['Comes out', whenText]]}
        next="It opens in the editor, where you can change the rule that publishes it or give it versions." />
    {/if}
  {/snippet}
</WizardDialog>
