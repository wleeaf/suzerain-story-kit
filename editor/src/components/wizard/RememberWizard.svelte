<script lang="ts">
  // "Remember a choice and react to it later": which choice, what the story remembers, how it reacts (a news article
  // or a conversation), and when. Makes the memory item, adds it to the choice, and makes the reaction, shown only if
  // the player made that choice; the reaction opens in the editor.
  import WizardDialog from './WizardDialog.svelte';
  import Choose from './parts/Choose.svelte';
  import People from './parts/People.svelte';
  import Lines from './parts/Lines.svelte';
  import When from './parts/When.svelte';
  import Summary from './parts/Summary.svelte';
  import Typeahead from '../Typeahead.svelte';
  import { app, rxFor } from '../../lib/state.svelte.ts';
  import { playerOf, storyName } from '../../lib/gameindex.ts';
  import { sources } from '../../lib/types/schema.ts';
  import { speakerOptions, speakerLabel } from '../../lib/convtable.ts';
  import { momentOf, turnsOf } from '../../lib/wizards/common.ts';
  import { decisionOptions, rulesOf } from '../../lib/wizards/gamerule.ts';
  import { closeWizard } from '../../lib/workbench.svelte.ts';
  import { finishWizard } from '../../lib/wizards/run.svelte.ts';
  import { choicesOf, newRememberAnswers, rememberName, rememberWizard } from '../../lib/wizards/remember.ts';

  let step = $state(0);
  const a = $state(newRememberAnswers());
  const story = $derived(storyName(app.index, app.mod.pack));
  const rx = $derived(rxFor(app.mod.pack));
  const mine = $derived({ conversation: choicesOf(app.mod, 'conversation'), decision: choicesOf(app.mod, 'decision') });
  const SOURCES = $derived([
    { value: 'conversation', label: 'An answer in one of my conversations', hint: 'One of the answers the player can pick.', off: mine.conversation.length ? null : 'Your mod has no conversation with answers yet.' },
    { value: 'decision', label: 'An option of one of my decisions', hint: 'One of the options on a decision of your mod.', off: mine.decision.length ? null : 'Your mod has no decision yet.' },
    { value: 'game', label: 'An option of one of the game’s decisions', hint: `One of ${story}’s own decisions.`, off: rx ? null : 'The game’s decisions come from your game. Connect it under Set up (step 3).' },
  ]);
  // the first source the mod can offer
  $effect(() => { if (SOURCES.find(s => s.value === a.source)?.off) { const ok = SOURCES.find(s => !s.off); if (ok) a.source = ok.value as typeof a.source; } });
  const gameDecisions = $derived.by(() => { void rx; return rulesOf(app.index, app.mod, 'decision'); });
  const gameOptions = $derived(a.gameDecision ? (void rx, decisionOptions(app.mod.pack, a.gameDecision)) : []);
  const picked = $derived(a.source === 'game' ? gameOptions.find(o => o.value === a.gameOption)?.label ?? '' : (mine[a.source as 'conversation' | 'decision'] ?? []).find(o => o.value === a.choice)?.label ?? '');
  const name = $derived(rememberName(app.mod, a.words));
  const papers = $derived(sources.newspapers(app.index, app.mod));
  $effect(() => { if (!a.news.newspaper && papers.length) a.news.newspaper = papers[0].value; });
  const REACTIONS = $derived([
    { value: 'news', label: 'A news article', hint: 'It comes out in a newspaper once the player made that choice.', off: papers.length || !app.index ? null : `${story} has no newspapers.` },
    { value: 'conversation', label: 'A conversation', hint: 'It comes up on a turn you pick, only if the player made that choice.' },
  ]);
  $effect(() => { if (a.reaction === 'news' && REACTIONS[0].off) a.reaction = 'conversation'; });
  const turns = $derived(turnsOf(app.index, app.mod.pack));
  const player = $derived(app.index ? playerOf(app.index, app.mod.pack)?.name ?? '' : '');
  const options = $derived(speakerOptions(app.index, app.mod));
  const speakers = $derived([...a.conversation.people.map(p => ({ value: p, label: speakerLabel(options, p) })), { value: player, label: 'You (the player)' }]);
  $effect(() => { if (step === 3 && a.reaction === 'conversation' && !a.conversation.lines.length) a.conversation.lines = [{ speaker: a.conversation.people[0] ?? player, text: '' }]; });
  const moment = $derived(a.turn ? momentOf(app.index, app.mod.pack, a.turn, a.part) : null);
  // the first line goes to the first person picked, until it is written
  $effect(() => { const l = a.conversation.lines[0], who = a.conversation.people[0]; if (l && !l.text.trim() && who && l.speaker === player) l.speaker = who; });
  const can = $derived([
    a.source === 'game' ? !!a.gameDecision && a.gameOption !== '' : !!a.choice,
    !!a.words.trim(), true,
    a.reaction === 'news' ? !!a.news.newspaper && !!a.news.headline.trim() && !!a.news.text.trim() : !!a.conversation.title.trim() && a.conversation.lines.some(l => l.text.trim()),
    true][step]);
  const STEPS = ['Which choice', 'What the story remembers', 'How the story reacts', 'The reaction', 'Check and add'];
  const SUBS = ['The choice the story should remember.', 'A few words. The story keeps it as a yes or no, yes once the player made that choice.',
    'Later, something answers that choice, only if the player made it.', '', 'This is what will be added to your mod. Undo takes it all back in one go.'];
</script>

<WizardDialog title="Remember a choice" steps={STEPS} answers={a} start={newRememberAnswers()} bind:step canNext={can} finishLabel="Add it" onclose={closeWizard}
  onfinish={() => finishWizard(rememberWizard(app.index, $state.snapshot(a)))} subtitle={n => (n === 3 ? (a.reaction === 'news' ? 'The newspaper, the headline and the article.' : 'Who talks, and what they say first.') : SUBS[n])}>
  {#snippet children(n)}
    {#if n === 0}
      <Choose bind:value={a.source} options={SOURCES} label="Where the choice is" />
      {#if a.source === 'game'}
        <div class="field"><span>Which decision?</span><Typeahead bind:value={() => a.gameDecision, v => { a.gameDecision = v; a.gameOption = ''; }} options={gameDecisions} placeholder="Search the game’s decisions" /></div>
        {#if gameOptions.length}
          <label class="field"><span>Which option?</span><select bind:value={a.gameOption}><option value="" disabled>Pick an option</option>{#each gameOptions as o}<option value={o.value}>{o.label}</option>{/each}</select></label>
        {/if}
      {:else}
        <div class="field"><span>Which {a.source === 'conversation' ? 'answer' : 'option'}?</span>
          <Typeahead bind:value={a.choice} options={mine[a.source]} placeholder="Search by its words" /></div>
      {/if}
    {:else if n === 1}
      <label class="field"><span>The story remembers that the player…</span><input bind:value={a.words} placeholder="e.g. Sold the royal yacht" />
        <small>It is kept as “{name.slice(name.indexOf('.') + 1)}” in your story memory. Rules anywhere in your mod can ask for it.</small></label>
    {:else if n === 2}
      <Choose bind:value={a.reaction} options={REACTIONS} label="How the story reacts" />
      {#if a.reaction === 'news'}
        {#if turns.length}<label class="field"><span>Not before turn</span>
          <select bind:value={a.turn}><option value={0}>Any turn (right away)</option>{#each turns as t}<option value={t.no}>Turn {t.no}{t.title ? `: ${t.title}` : ''}</option>{/each}</select></label>{/if}
      {:else}
        <When bind:turn={a.turn} bind:part={a.part} bind:token={a.conversation.token} word="The conversation" />
      {/if}
    {:else if n === 3}
      {#if a.reaction === 'news'}
        <label class="field"><span>Newspaper</span><select bind:value={a.news.newspaper}>{#each papers as p}<option value={p.value}>{p.label}</option>{/each}</select></label>
        <label class="field"><span>Headline</span><input bind:value={a.news.headline} placeholder="e.g. Royal Yacht Sold at Auction" /></label>
        <label class="field"><span>Article</span><textarea rows="5" bind:value={a.news.text} placeholder="Write it as the paper would print it"></textarea></label>
      {:else}
        <label class="field"><span>Title of the conversation</span><input bind:value={a.conversation.title} placeholder="e.g. The Yacht’s Buyer" /></label>
        <People bind:people={a.conversation.people} max={3} />
        <Lines bind:lines={a.conversation.lines} {speakers} max={4} />
      {/if}
    {:else}
      <Summary rows={[
        ['The choice', picked],
        ['Remembered as', name.slice(name.indexOf('.') + 1)],
        ['Reaction', a.reaction === 'news' ? `News: ${a.news.headline.trim()}` : `Conversation: ${a.conversation.title.trim()}`],
        ['When', a.reaction === 'news' ? (a.turn > 1 ? `From turn ${a.turn}, once the choice is made` : 'Once the choice is made') : moment ? `Turn ${moment.turn}, with “${moment.title}”, if the choice was made` : 'Not placed yet: choose when in the editor'],
      ]} next="The reaction opens in the editor. The choice now sets the memory item too; you can see it in its changes." />
    {/if}
  {/snippet}
</WizardDialog>
