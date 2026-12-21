<script lang="ts">
  // "Add a new conversation": what it is about, who is in it, when and where, its first lines and the player's
  // answers. It opens in the editor, where more lines, choices and branches are written.
  import WizardDialog from './WizardDialog.svelte';
  import People from './parts/People.svelte';
  import When from './parts/When.svelte';
  import Lines from './parts/Lines.svelte';
  import Answers from './parts/Answers.svelte';
  import Summary from './parts/Summary.svelte';
  import { app } from '../../lib/state.svelte.ts';
  import { playerOf } from '../../lib/gameindex.ts';
  import { speakerOptions, speakerLabel } from '../../lib/convtable.ts';
  import { closeWizard } from '../../lib/workbench.svelte.ts';
  import { finishWizard } from '../../lib/wizards/run.svelte.ts';
  import { momentOf } from '../../lib/wizards/common.ts';
  import { conversationWizard, newConversationAnswers } from '../../lib/wizards/conversation.ts';
  import { sources } from '../../lib/types/schema.ts';

  let step = $state(0);
  const a = $state(newConversationAnswers());
  const player = $derived(app.index ? playerOf(app.index, app.mod.pack)?.name ?? '' : '');
  const options = $derived(speakerOptions(app.index, app.mod));
  const speakers = $derived([...a.people.map(p => ({ value: p, label: speakerLabel(options, p) })), { value: player, label: 'You (the player)' }]);
  // the first lines start as one from the first person in it and the player's answer
  $effect(() => { if (step === 3 && !a.lines.length) a.lines = [{ speaker: a.people[0] ?? player, text: '' }, { speaker: player, text: '' }]; });
  $effect(() => { if (step === 4) for (const x of a.answers) if (!speakers.some(s => s.value === x.replySpeaker)) x.replySpeaker = speakers[0].value; });
  const can = $derived([!!a.title.trim(), true, true, a.lines.some(l => l.text.trim()), a.answers.every(x => x.menu.trim()), true][step]);
  const moment = $derived(a.turn ? momentOf(app.index, app.mod.pack, a.turn, a.part) : null);
  const place = $derived(sources.places(app.index, app.mod).find(p => p.value === a.token)?.label ?? a.token);
  const STEPS = ['What it’s about', 'Who is in it', 'When and where', 'What they say', 'How the player answers', 'Check and add'];
  const SUBS = ['Players see the title on the map, with a second line under it.', 'Their portraits show beside the conversation. The player is always there.',
    'Pick a turn and the editor finds a moment in it. You can fine-tune it in the editor.', 'A few lines to start with. You can write the rest in the editor.',
    'Optional. Each answer can get its own reply.', 'This is what will be added to your mod. Undo takes it all back in one go.'];
</script>

<WizardDialog title="New conversation" steps={STEPS} answers={a} start={newConversationAnswers()} bind:step canNext={can} finishLabel="Add the conversation" onclose={closeWizard}
  onfinish={() => finishWizard(conversationWizard(app.index, $state.snapshot(a)))} subtitle={n => SUBS[n]}>
  {#snippet children(n)}
    {#if n === 0}
      <label class="field"><span>Title</span><input bind:value={a.title} placeholder="e.g. The Treasury’s Warning" /></label>
      <label class="field"><span>Second line</span><input bind:value={a.subtitle} placeholder="e.g. Presidential Palace" /><small>Optional. Usually where it takes place.</small></label>
    {:else if n === 1}
      <People bind:people={a.people} />
    {:else if n === 2}
      <When bind:turn={a.turn} bind:part={a.part} bind:token={a.token} word="The conversation" />
    {:else if n === 3}
      <Lines bind:lines={a.lines} {speakers} />
    {:else if n === 4}
      <Answers bind:answers={a.answers} {speakers} />
    {:else}
      <Summary rows={[
        ['Title', a.title.trim() + (a.subtitle.trim() ? ` · ${a.subtitle.trim()}` : '')],
        ['People', a.people.map(p => speakerLabel(options, p)).join(', ') || 'Only the player'],
        ['When', moment ? `Turn ${moment.turn}, with “${moment.title}”` : 'Not placed yet: choose when in the editor'],
        ['Where', place || 'No place on the map yet'],
        ['Lines', `${a.lines.filter(l => l.text.trim()).length}`],
        ['Answers', a.answers.map(x => x.menu.trim()).join(' / ') || 'None'],
      ]} next="It opens in the editor, where you can add lines, choices and what the story remembers." />
    {/if}
  {/snippet}
</WizardDialog>
