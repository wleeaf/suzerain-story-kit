<script lang="ts">
  // The example wizard, behind the wizards flag (lib/workbench.svelte.ts wizardsOn): a new conversation in three steps,
  // to show how a wizard uses the frame (WizardDialog). The real wizards come later and replace it.
  import WizardDialog from './WizardDialog.svelte';
  import { app } from '../../lib/state.svelte.ts';
  import { go } from '../../lib/router.svelte.ts';
  import { newConversation, newLine, uniqueKey } from '../../lib/model.ts';
  import { defaultKind } from '../../lib/kinds.ts';
  import { closeWizard } from '../../lib/workbench.svelte.ts';

  let step = $state(0);
  let title = $state(''), subtitle = $state(''), speaker = $state(''), words = $state('');
  const can = $derived(step === 0 ? !!title.trim() : step === 1 ? !!words.trim() : true);
  function make() {
    const c = newConversation(uniqueKey(app.mod, title.trim(), 'Conversation'), defaultKind(app.mod.pack));
    c.title = title.trim();
    c.subtitle = subtitle.trim();
    const l = newLine(speaker.trim());
    if (l.t === 'line') l.text = words.trim();
    c.body = [l];
    app.mod.conversations.push(c);
    closeWizard();
    go(`/write/${app.mod.conversations.length - 1}`);
  }
</script>

<WizardDialog title="New conversation (example wizard)" steps={['What it’s about', 'The first line', 'Check and add']} bind:step canNext={can}
  finishLabel="Add the conversation" onclose={closeWizard} onfinish={make}
  subtitle={n => ['Players see the title and the subtitle on the map.', 'Who speaks first, and what they say. You can add more lines afterwards.', 'This is what will be added to your mod.'][n]}>
  {#snippet children(n)}
    {#if n === 0}
      <label class="field"><span>Title</span><input bind:value={title} placeholder="e.g. The Treasury’s Warning" /></label>
      <label class="field"><span>Subtitle</span><input bind:value={subtitle} placeholder="e.g. Presidential Palace" /></label>
    {:else if n === 1}
      <label class="field"><span>Who speaks</span><input bind:value={speaker} placeholder="A character’s name, or leave empty" /></label>
      <label class="field"><span>What they say</span><textarea bind:value={words} rows="3"></textarea></label>
    {:else}
      <dl class="sum">
        <dt>Title</dt><dd>{title}</dd>
        {#if subtitle.trim()}<dt>Subtitle</dt><dd>{subtitle}</dd>{/if}
        <dt>First line</dt><dd>{speaker.trim() ? `${speaker.trim()}: ` : ''}{words}</dd>
      </dl>
      <p class="hint">It opens in the editor, where you place it on a turn and add more lines and choices.</p>
    {/if}
  {/snippet}
</WizardDialog>

<style>
  .sum { display: grid; grid-template-columns: auto 1fr; gap: 6px 16px; margin: 0 0 12px; }
  .sum dt { color: var(--muted); }
  .sum dd { margin: 0; }
</style>
