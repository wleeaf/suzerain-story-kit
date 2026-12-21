<script lang="ts">
  // "Change how a decree, decision or bill works": which kind, which one, what to change (its wording, what happens
  // when it is enacted, signed, vetoed or one of its options picked, or a new option), the change, and a check. Makes
  // a game decree, decision or bill edit and opens it, where its rules, reactions and the rest can be changed too.
  import WizardDialog from './WizardDialog.svelte';
  import Choose from './parts/Choose.svelte';
  import Summary from './parts/Summary.svelte';
  import AsTheGame from './parts/AsTheGame.svelte';
  import StatRows from './parts/StatRows.svelte';
  import Typeahead from '../Typeahead.svelte';
  import { app, dxFor, rxFor } from '../../lib/state.svelte.ts';
  import { storyName } from '../../lib/gameindex.ts';
  import { numberName } from '../../lib/wizards/economy.ts';
  import { closeWizard } from '../../lib/workbench.svelte.ts';
  import { finishWizard } from '../../lib/wizards/run.svelte.ts';
  import { changesOf } from '../../lib/wizards/common.ts';
  import { RULE_KINDS, changesFor, decisionOptions, gameRuleWizard, gameWords, newGameRuleAnswers, rulesOf, storyHas, type RuleKind } from '../../lib/wizards/gamerule.ts';

  let step = $state(0);
  const a = $state(newGameRuleAnswers());
  const dx = $derived(dxFor(app.mod.pack));
  const rx = $derived(rxFor(app.mod.pack));
  const story = $derived(storyName(app.index, app.mod.pack));
  const WORD: Record<RuleKind, string> = { decree: 'decree', decision: 'decision', bill: 'bill' };
  const kinds = $derived(RULE_KINDS.map(k => ({ value: k.id, label: k.label, hint: k.hint, off: storyHas(app.index, app.mod.pack, k.id) ? null : `${story} has no ${k.id}s.` })));
  const list = $derived.by(() => { void rx; void dx; return rulesOf(app.index, app.mod, a.kind); });
  const connected = $derived(a.kind === 'decree' ? !!dx : !!rx);
  const words = $derived(a.record ? gameWords(dx, app.mod.pack, a.kind, a.record) : null);
  const options = $derived(a.kind === 'decision' && a.record ? (void rx, decisionOptions(app.mod.pack, a.record)) : []);
  const changes = $derived(changesFor(a.kind));
  const stats = $derived(changesOf(a.stats));
  const change = $derived(changes.find(c => c.id === a.change));
  const name = $derived(list.find(o => o.value === a.record)?.label ?? '');
  function kind(v: string) { if (v === a.kind) return; a.kind = v as RuleKind; a.record = ''; a.change = 'words'; a.option = ''; }
  const can = $derived([
    !kinds.find(k => k.value === a.kind)?.off, !!a.record, !!change,
    a.change === 'words' ? !!(a.newTitle.trim() || a.appendDescription.trim()) : a.change === 'add' ? !!a.optionText.trim() : a.change === 'option' ? !!a.option && !!stats : !!stats,
    true][step]);
  const STEPS = ['Decree, decision or bill', 'Which one', 'What to change', 'Your change', 'Check and change'];
  const SUBS = ['Pick what you want to change.', 'Search by a few words of its name.', 'Pick one thing to change now. The editor can change the rest afterwards.',
    'The game’s own stays as it is; your mod only holds your change.', 'This is what will be added to your mod. Undo takes it back.'];
  const effect = (r: { v: string; op: string; val: string }) => `${numberName(app.index, app.mod.pack, r.v)} ${r.op === 'add' ? 'goes up by' : r.op === 'sub' ? 'goes down by' : 'becomes'} ${r.val}`;
</script>

<WizardDialog title="Change a decree, decision or bill" steps={STEPS} answers={a} start={newGameRuleAnswers()} bind:step canNext={can} finishLabel="Make the change" onclose={closeWizard}
  onfinish={() => finishWizard(gameRuleWizard(dx, $state.snapshot(a)))} subtitle={n => SUBS[n]}>
  {#snippet children(n)}
    {#if n === 0}
      <Choose bind:value={() => a.kind, kind} options={kinds} label="What to change" />
    {:else if n === 1}
      <div class="field"><span>Which {WORD[a.kind]}?</span>
        <Typeahead value={a.record} options={list} placeholder={connected ? 'Search by its name' : 'Connect your game under Set up first'} onpick={o => { a.record = o.value; a.option = ''; }}
          empty={connected ? `${story} has no ${WORD[a.kind]}s.` : `The game’s ${WORD[a.kind]}s come from your game. Connect it under Set up (step 3), then search here.`} />
      </div>
      {#if words}
        <AsTheGame label="Its title" text={words.title} />
        <AsTheGame label="What it says" text={words.description} />
      {/if}
    {:else if n === 2}
      <Choose bind:value={a.change} options={changes.map(c => ({ value: c.id, label: c.label, hint: c.hint }))} label="What to change" />
    {:else if n === 3}
      {#if a.change === 'words'}
        <label class="field"><span>New title</span><input bind:value={a.newTitle} placeholder={words?.title || 'Empty: keep the game’s'} /><small>Leave it empty to keep the game’s.</small></label>
        <AsTheGame label="What it says now" text={words?.description ?? ''} />
        <label class="field"><span>Add a paragraph</span><textarea rows="3" bind:value={a.appendDescription} placeholder="Empty: nothing added"></textarea>
          <small>Added after the game’s words, as a paragraph of its own.</small></label>
      {:else}
        {#if a.change === 'option'}
          <label class="field"><span>Which option?</span>
            <select bind:value={a.option}><option value="">Pick an option</option>{#each options as o}<option value={o.value}>{o.label}</option>{/each}</select></label>
        {:else if a.change === 'add'}
          <label class="field"><span>What the new option says</span><input bind:value={a.optionText} placeholder="e.g. Cancel the celebrations" /></label>
        {/if}
        <div class="field"><span>{a.change === 'add' ? 'When the player picks it' : a.change === 'option' ? 'When the player picks it, also' : `When the player ${a.change === 'enact' ? 'enacts' : a.change === 'sign' ? 'signs' : 'vetoes'} it, also`}</span></div>
        <StatRows bind:rows={a.stats} />
        {#if a.change !== 'add'}<p class="hint">These come after what the game already does.</p>{/if}
      {/if}
    {:else}
      <Summary rows={[
        [{ decree: 'Decree', decision: 'Decision', bill: 'Bill' }[a.kind], name],
        ['Change', change?.label ?? ''],
        ['New title', a.change === 'words' ? a.newTitle.trim() : ''],
        ['Paragraph added', a.change === 'words' ? a.appendDescription.trim() : ''],
        ['Option', a.change === 'option' ? options.find(o => o.value === a.option)?.label ?? '' : a.change === 'add' ? a.optionText.trim() : ''],
        ['Then', a.change === 'words' ? '' : a.stats.filter(r => r.v && String(r.val).trim()).map(effect).join('\n')],
      ]} next="It opens in the editor, where you can also change its rules and the rest." />
    {/if}
  {/snippet}
</WizardDialog>
