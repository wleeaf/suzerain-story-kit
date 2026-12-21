<script lang="ts">
  // "Rewrite something in the game": what kind of text, which one, the new words (instead of the game's, or after
  // them), and when: always, or only while the story remembers something. Makes a game text edit and opens it.
  import WizardDialog from './WizardDialog.svelte';
  import Choose from './parts/Choose.svelte';
  import Summary from './parts/Summary.svelte';
  import AsTheGame from './parts/AsTheGame.svelte';
  import Typeahead from '../Typeahead.svelte';
  import VarPicker from '../VarPicker.svelte';
  import { app, dxFor, rxFor } from '../../lib/state.svelte.ts';
  import { storyName } from '../../lib/gameindex.ts';
  import { friendly } from '../../lib/vars.svelte.ts';
  import { gameRecord } from '../../lib/types/schema.ts';
  import { alwaysOnly, fieldLabel, fieldText } from '../../lib/types/textedit.ts';
  import { closeWizard } from '../../lib/workbench.svelte.ts';
  import { finishWizard } from '../../lib/wizards/run.svelte.ts';
  import { TEXT_KINDS, firstPart, newRewriteAnswers, partsOf, rewriteWizard, textsOf } from '../../lib/wizards/rewrite.ts';

  let step = $state(0);
  const a = $state(newRewriteAnswers());
  let when = $state<'always' | 'while'>('always');
  const dx = $derived(dxFor(app.mod.pack));
  const story = $derived(storyName(app.index, app.mod.pack));
  const texts = $derived.by(() => { void rxFor(app.mod.pack); return textsOf(app.index, app.mod, a.kind); });
  const kinds = $derived(TEXT_KINDS.map(k => {
    const rx = rxFor(app.mod.pack);
    const none = dx && !textsOf(app.index, app.mod, k.id).length;
    return { value: k.id, label: k.label, hint: k.hint, off: !none ? null : rx ? `${story} has none.` : 'Connect your game’s records index on the Set up page (step 3) to list them.' };
  }));
  const rec = $derived(gameRecord(dx, a.target));
  const parts = $derived(partsOf(dx, a.target));
  const game = $derived(String(fieldText(rec?.fields, a.field) ?? ''));
  const forGood = $derived(!!a.target && alwaysOnly(a.target));
  const picked = $derived(texts.find(t => t.value === a.target));
  function pick(v: string) {
    if (v === a.target) return;
    a.target = v; a.field = firstPart(dx, v);
  }
  const memory = $derived(when === 'while' && !forGood ? a.whileYes : '');
  const can = $derived([!kinds.find(k => k.value === a.kind)?.off, !!rec, !!a.field && !!a.text.trim(), forGood || when === 'always' || !!a.whileYes, true][step]);
  const STEPS = ['What to rewrite', 'Find it', 'Your words', 'When', 'Check and change'];
  const SUBS = ['Pick the kind of text. You can change any of the game’s texts.', 'Search by a few words of its title.',
    'Write your words. The game’s own stay in the game: your mod only holds yours.', 'Your words can show always, or only once something has happened.',
    'This is what will be added to your mod. Undo takes it back.'];
</script>

<WizardDialog title="Rewrite something in the game" steps={STEPS} answers={a} start={newRewriteAnswers()} bind:step canNext={can} finishLabel="Make the change" onclose={closeWizard}
  onfinish={() => finishWizard(rewriteWizard(dx, { ...$state.snapshot(a), whileYes: memory }))} subtitle={n => SUBS[n]}>
  {#snippet children(n)}
    {#if n === 0}
      {#if !dx}<div class="callout warn">The game’s texts come from your game. Connect it under <a href="#/setup">Set up</a> (step 3) to search them.</div>{/if}
      <Choose bind:value={() => a.kind, v => { if (v !== a.kind) { a.kind = v; a.target = ''; a.field = ''; } }} options={kinds} label="What to rewrite" />
    {:else if n === 1}
      <div class="field"><span>Which one?</span>
        <Typeahead value={a.target} options={texts} placeholder="Search by its title" onpick={o => pick(o.value)}
          empty={dx ? `${story} has none of these.` : 'Connect your game under Set up to search its texts.'} />
      </div>
      {#if rec && a.field}<AsTheGame label={`${fieldLabel(a.field)}, as the game has it`} text={game} />{/if}
    {:else if n === 2}
      {#if parts.length > 1}
        <label class="field"><span>Which part?</span>
          <select bind:value={a.field}>{#each parts as p}<option value={p.value}>{p.label}</option>{/each}</select></label>
      {/if}
      <AsTheGame label={`${fieldLabel(a.field)}, as the game has it`} text={game} />
      <Choose bind:value={a.mode} label="Replace or add" options={[
        { value: 'replace', label: 'Use my words instead', hint: 'The game shows yours in place of its own.' },
        { value: 'append', label: 'Add my words at the end', hint: 'The game’s words stay, and yours follow them.' }]} />
      <label class="field"><span>Your words</span><textarea rows="5" bind:value={a.text} placeholder={a.mode === 'append' ? 'What comes after the game’s words' : 'Your new words'}></textarea>
        <small>A blank line starts a new paragraph.</small></label>
    {:else if n === 3}
      {#if forGood}
        <p class="hint">The game reads these words straight from its files, so your words replace them for good: they can’t wait for something to happen.</p>
      {:else}
        <Choose bind:value={when} label="When" options={[
          { value: 'always', label: 'Always', hint: 'From the start of the story.' },
          { value: 'while', label: 'Only while the story remembers something', hint: 'For example, once the player made a choice. Otherwise the game’s own words show.' }]} />
        {#if when === 'while'}
          <div class="field"><span>What the story remembers</span>
            <VarPicker bind:value={a.whileYes} type="Boolean" placeholder="Pick a yes/no thing the story remembers" />
            <small>Your words show while it is yes.</small></div>
        {/if}
      {/if}
    {:else}
      <Summary rows={[
        ['Text', picked ? `${picked.label}` : a.target],
        ['Part', fieldLabel(a.field)],
        ['Change', a.mode === 'append' ? 'Your words added at the end' : 'Your words instead of the game’s'],
        ['Your words', a.text.trim()],
        ['When', memory ? `While the story remembers “${friendly(memory)}”` : 'Always'],
      ]} next="It opens in the editor, where you can also hide the text, or write it the day the game shows it." />
    {/if}
  {/snippet}
</WizardDialog>
