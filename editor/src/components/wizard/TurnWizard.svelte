<script lang="ts">
  // "A new turn with its chapter card": a turn of your own after one of the game's turns (or a new card for one of the
  // game's), its card's words and picture, and a conversation in it. Makes the turn (and the conversation) and opens
  // the turn in the editor.
  import WizardDialog from './WizardDialog.svelte';
  import Choose from './parts/Choose.svelte';
  import Picture from './parts/Picture.svelte';
  import People from './parts/People.svelte';
  import Lines from './parts/Lines.svelte';
  import Summary from './parts/Summary.svelte';
  import Typeahead from '../Typeahead.svelte';
  import { app } from '../../lib/state.svelte.ts';
  import { playerOf } from '../../lib/gameindex.ts';
  import { sources } from '../../lib/types/schema.ts';
  import { speakerOptions, speakerLabel } from '../../lib/convtable.ts';
  import { CARD_FIT } from '../../lib/types/turn.ts';
  import { turnsOf } from '../../lib/wizards/common.ts';
  import { closeWizard } from '../../lib/workbench.svelte.ts';
  import { finishWizard } from '../../lib/wizards/run.svelte.ts';
  import { newTurnAnswers, turnWizard } from '../../lib/wizards/turn.ts';

  let step = $state(0);
  const a = $state(newTurnAnswers());
  const turns = $derived(turnsOf(app.index, app.mod.pack));
  const game = $derived(turns.find(t => t.no === a.after));
  const card = $derived(a.kind === 'card');
  const player = $derived(app.index ? playerOf(app.index, app.mod.pack)?.name ?? '' : '');
  const options = $derived(speakerOptions(app.index, app.mod));
  const speakers = $derived([...a.scene.people.map(p => ({ value: p, label: speakerLabel(options, p) })), { value: player, label: 'You (the player)' }]);
  const places = $derived(sources.places(app.index, app.mod));
  let withScene = $state(true);
  $effect(() => { if (step === 3 && withScene && !a.scene.lines.length) a.scene.lines = [{ speaker: a.scene.people[0] ?? player, text: '' }]; });
  $effect(() => { if (!withScene) a.scene.title = ''; });
  // the first line goes to the first person picked, until it is written
  $effect(() => { const l = a.scene.lines[0], who = a.scene.people[0]; if (l && !l.text.trim() && who && l.speaker === player) l.speaker = who; });
  const KINDS = [
    { value: 'new', label: 'A new turn of my own', hint: 'It comes after one of the game’s turns, opened by its own card. The game’s turn numbers stay as they are.' },
    { value: 'card', label: 'A new card for one of the game’s turns', hint: 'Only the title, the second line or the picture of the game’s card change.' },
  ];
  const STEPS = $derived(card ? ['What kind of turn', 'Which turn', 'The card', 'Check and add'] : ['What kind of turn', 'After which turn', 'The card', 'What happens in it', 'Check and add']);
  const can = $derived(step === 1 ? a.after > 0 : step === 2 ? (card ? (!a.keepTitle ? !!a.title.trim() : true) : !!a.title.trim()) : step === 3 && !card && withScene ? !!a.scene.title.trim() : true);
  const SUBS = $derived(card
    ? ['A turn of your own, or a new look for one of the game’s.', 'The game’s turn whose card changes.', 'The card covers the screen when the turn begins.', 'This is what will be added to your mod. Undo takes it all back in one go.']
    : ['A turn of your own, or a new look for one of the game’s.', 'Your turn begins once every scene of that turn is done.', 'The card covers the screen when your turn begins: a title, a smaller line, a picture.',
       'A conversation in your turn. You can add more scenes in the editor.', 'This is what will be added to your mod. Undo takes it all back in one go.']);
  const last = $derived(STEPS.length - 1);
</script>

<WizardDialog title="New turn" steps={STEPS} answers={a} start={newTurnAnswers()} bind:step canNext={can} finishLabel={card ? 'Add the card' : 'Add the turn'} onclose={closeWizard}
  onfinish={() => finishWizard(turnWizard(app.index, $state.snapshot(a)))} subtitle={n => SUBS[n]}>
  {#snippet children(n)}
    {#if n === 0}
      <Choose bind:value={a.kind} options={KINDS} label="What kind of turn" />
    {:else if n === 1}
      {#if turns.length}
        <label class="field"><span>{card ? 'Which of the game’s turns?' : 'After which of the game’s turns?'}</span>
          <select bind:value={a.after}><option value={0} disabled>Pick a turn</option>{#each turns as t}<option value={t.no}>Turn {t.no}{t.title ? `: ${t.title}` : ''}</option>{/each}</select></label>
      {:else}<div class="callout warn">Your game isn’t connected yet, so the editor doesn’t know its turns. <a href="#/setup">Set up</a> connects it.</div>{/if}
    {:else if n === 2}
      {#if card}<label class="chk"><input type="checkbox" bind:checked={a.keepTitle} /> Keep the game’s title{game?.title ? ` (“${game.title}”)` : ''}</label>{/if}
      {#if !card || !a.keepTitle}<label class="field"><span>Title</span><input bind:value={a.title} placeholder="e.g. Three Weeks Later" /></label>{/if}
      <label class="field"><span>Second line</span><input bind:value={a.subtitle} placeholder="e.g. The Strike" /><small>Optional. Smaller, under the title.</small></label>
      <Picture bind:value={a.picture} fit={CARD_FIT} label="Picture" empty="The game’s plain card" />
    {:else if n === 3 && !card}
      <label class="chk"><input type="checkbox" bind:checked={withScene} /> Add a conversation to it now</label>
      {#if withScene}
        <label class="field"><span>Title of the conversation</span><input bind:value={a.scene.title} placeholder="e.g. The Strike Begins" /></label>
        <People bind:people={a.scene.people} max={3} />
        <Lines bind:lines={a.scene.lines} {speakers} max={4} />
        <div class="field"><span>Where on the map?</span><Typeahead bind:value={a.scene.token} options={places} placeholder="Pick a place" /></div>
      {:else}<p class="hint">Your turn will only show its card until you place a scene in it (in a scene’s “When and where”).</p>{/if}
    {:else if n === last}
      <Summary rows={[
        ['Kind', card ? 'A new card for a game turn' : 'A new turn of your own'],
        [card ? 'Turn' : 'After', game ? `Turn ${game.no}${game.title ? `: ${game.title}` : ''}` : ''],
        ['Card', `${card && a.keepTitle ? (game?.title ?? 'The game’s title') : a.title.trim()}${a.subtitle.trim() ? ` / ${a.subtitle.trim()}` : ''}`],
        ['Picture', a.picture.upload ? a.picture.upload.fileName : a.picture.name || 'The game’s plain card'],
        ...(!card ? [['Conversation', a.scene.title.trim() || 'None yet'] as [string, string]] : []),
      ]} next={card ? 'It opens in the editor.' : 'The turn opens in the editor. Its conversation is listed in Contents.'} />
    {/if}
  {/snippet}
</WizardDialog>

<style>
  .chk { display: flex; gap: .5rem; align-items: center; margin: 0 0 14px; }
</style>
