<script lang="ts">
  // "A new character who talks to the player": who they are (name, role, colour, portrait), when and where they come,
  // what they say and how the player can answer. Makes the character and the conversation, and opens the conversation.
  import WizardDialog from './WizardDialog.svelte';
  import Picture from './parts/Picture.svelte';
  import When from './parts/When.svelte';
  import Lines from './parts/Lines.svelte';
  import Answers from './parts/Answers.svelte';
  import Summary from './parts/Summary.svelte';
  import { app } from '../../lib/state.svelte.ts';
  import { playerOf } from '../../lib/gameindex.ts';
  import { closeWizard } from '../../lib/workbench.svelte.ts';
  import { finishWizard } from '../../lib/wizards/run.svelte.ts';
  import { momentOf } from '../../lib/wizards/common.ts';
  import { characterWizard, newCharacterAnswers, THEM } from '../../lib/wizards/conversation.ts';
  import { PORTRAIT_FIT } from '../../lib/types/character.ts';
  import { sources } from '../../lib/types/schema.ts';

  let step = $state(0);
  const a = $state(newCharacterAnswers());
  const player = $derived(app.index ? playerOf(app.index, app.mod.pack)?.name ?? '' : '');
  const name = $derived(a.name.trim() || 'They');
  const speakers = $derived([{ value: THEM, label: name }, { value: player, label: 'You (the player)' }]);
  $effect(() => { if (step === 3 && !a.lines.length) a.lines = [{ speaker: THEM, text: '' }, { speaker: player, text: '' }]; });
  const colourOk = $derived(/^#?[0-9A-Fa-f]{6}$/.test(a.colour.trim()));
  const can = $derived([!!a.name.trim() && colourOk, true, true, a.lines.some(l => l.text.trim()), a.answers.every(x => x.menu.trim()), true][step]);
  const moment = $derived(a.turn ? momentOf(app.index, app.mod.pack, a.turn, a.part) : null);
  const place = $derived(sources.places(app.index, app.mod).find(p => p.value === a.token)?.label ?? a.token);
  const STEPS = ['Who they are', 'Their portrait', 'When they come', 'What they say', 'How the player answers', 'Check and add'];
  const SUBS = ['Their name shows above their lines, the role under it.', 'Square, like the game’s portraits. You can add one later.',
    'The turn they talk to the player, and where on the map.', 'A few lines to start with. You can write the rest in the editor.',
    'Optional. Each answer can get its own reply.', 'This is what will be added to your mod. Undo takes it all back in one go.'];
</script>

<WizardDialog title="New character" steps={STEPS} answers={a} start={newCharacterAnswers()} bind:step canNext={can} finishLabel="Add them" onclose={closeWizard}
  onfinish={() => finishWizard(characterWizard(app.index, $state.snapshot(a)))} subtitle={n => SUBS[n]}>
  {#snippet children(n)}
    {#if n === 0}
      <label class="field"><span>Name</span><input bind:value={a.name} placeholder="e.g. Lena Voss" /></label>
      <label class="field"><span>Role</span><input bind:value={a.role} placeholder="e.g. Union Organiser" /><small>A job, a party or a title.</small></label>
      <div class="field"><span id="colour-l">Colour of their name</span>
        <div class="col"><input type="color" aria-labelledby="colour-l" value={colourOk ? (a.colour.startsWith('#') ? a.colour : '#' + a.colour) : '#7a2e2e'} oninput={e => (a.colour = e.currentTarget.value.toUpperCase())} />
          <input aria-labelledby="colour-l" bind:value={a.colour} placeholder="#7A2E2E" /></div>
        {#if !colourOk}<small class="bad">Write a colour like #7A2E2E.</small>{:else}<small>The game gives each party or group its own.</small>{/if}
      </div>
    {:else if n === 1}
      <Picture bind:value={a.portrait} fit={PORTRAIT_FIT} label="Portrait" empty="No portrait yet" />
    {:else if n === 2}
      <When bind:turn={a.turn} bind:part={a.part} bind:token={a.token} word="Their conversation" />
    {:else if n === 3}
      <label class="field"><span>Title of the conversation</span><input bind:value={a.title} placeholder="A word with {name}" /><small>Shown on the map. Optional.</small></label>
      <Lines bind:lines={a.lines} {speakers} />
    {:else if n === 4}
      <Answers bind:answers={a.answers} {speakers} />
    {:else}
      <Summary rows={[
        ['Character', `${a.name.trim()}${a.role.trim() ? `, ${a.role.trim()}` : ''}`],
        ['Portrait', a.portrait.upload ? a.portrait.upload.fileName : a.portrait.name || 'None yet'],
        ['Conversation', a.title.trim() || `A word with ${a.name.trim()}`],
        ['When', moment ? `Turn ${moment.turn}, with “${moment.title}”` : 'Not placed yet: choose when in the editor'],
        ['Where', place || 'No place on the map yet'],
        ['Lines', `${a.lines.filter(l => l.text.trim()).length}`],
        ['Answers', a.answers.map(x => x.menu.trim()).join(' / ') || 'None'],
      ]} next="The conversation opens in the editor. The character is listed under Story › Characters, and can speak in your other conversations too." />
    {/if}
  {/snippet}
</WizardDialog>

<style>
  .col { display: flex; gap: 8px; align-items: center; }
  .col input[type=color] { width: 2.4rem; height: 2rem; padding: 2px; }
  .col input:not([type=color]) { width: 8rem; }
  small.bad { color: var(--bad); }
</style>
