<script lang="ts">
  // "Change the economy or the starting numbers": start the story with other numbers, add an income or a cost every
  // turn, or give one of the game's own incomes or costs another amount. Makes game memory starts or a resource line
  // and opens the first.
  import WizardDialog from './WizardDialog.svelte';
  import Choose from './parts/Choose.svelte';
  import Summary from './parts/Summary.svelte';
  import Typeahead from '../Typeahead.svelte';
  import VarPicker from '../VarPicker.svelte';
  import { app, rxFor } from '../../lib/state.svelte.ts';
  import { storyName } from '../../lib/gameindex.ts';
  import { friendly } from '../../lib/vars.svelte.ts';
  import { closeWizard } from '../../lib/workbench.svelte.ts';
  import { finishWizard } from '../../lib/wizards/run.svelte.ts';
  import { statsOf } from '../../lib/wizards/common.ts';
  import { changedStarts, economyWizard, gameLines, lineStats, newEconomyAnswers, numberName, reasonOf, startOf, type EconomyKind } from '../../lib/wizards/economy.ts';
  import { recOf } from '../../lib/types/gamerec.ts';

  let step = $state(0);
  const a = $state(newEconomyAnswers());
  let sign = $state<'income' | 'cost'>('income'), size = $state(1), onlyWhile = $state(false);
  const story = $derived(storyName(app.index, app.mod.pack));
  const rx = $derived(rxFor(app.mod.pack));
  const stats = $derived(lineStats(app.index, app.mod.pack));
  const lines = $derived.by(() => { void rx; return gameLines(app.mod.pack); });
  const none = $derived(app.index && !stats.length ? `${story} has no numbers on the top bar that change each turn.` : null);
  const kinds = $derived([
    { value: 'start', label: 'Start the story with other numbers', hint: 'More budget, less authority, a different start for any number the story keeps.' },
    { value: 'line', label: 'Add an income or a cost every turn', hint: 'A number on the top bar goes up or down at the end of each turn.', off: none },
    { value: 'amount', label: 'Change one of the game’s incomes or costs', hint: 'Give one of the game’s own lines on the top bar another amount.',
      off: none ?? (!rx ? 'Connect your game under Set up first: the game’s incomes and costs come from it.' : !lines.length ? `${story} has none.` : null) },
  ]);
  const STEPS = $derived(['What to change', a.kind === 'start' ? 'The numbers' : a.kind === 'line' ? 'The income or cost' : 'Which one', 'Check and change']);
  const SUBS = $derived(['Pick one. You can come back for the others.',
    a.kind === 'start' ? 'Write the new start of each number you change. Leave the others empty.' : a.kind === 'line' ? 'It is listed under the number on the top bar, with the reason you give.' : 'Pick the line by what the top bar says, then its new amount.',
    'This is what will be added to your mod. Undo takes it all back in one go.']);
  // the starts begin with the top bar's numbers; a story without any starts with one row to pick a number
  $effect(() => {
    if (step !== 1 || a.kind !== 'start' || a.starts.length) return;
    const top = statsOf(app.index, app.mod.pack);
    a.starts = top.length ? top.map(s => ({ v: s.value, value: '' })) : [{ v: '', value: '' }];
  });
  const lineAmount = $derived((sign === 'cost' ? -1 : 1) * Math.abs(Number(size) || 0));
  const top = $derived(new Set(statsOf(app.index, app.mod.pack).map(s => s.value)));
  const amountVar = $derived(a.gameLine ? String(recOf(app.mod.pack, 'HUDPeriodicStatModifierData', a.gameLine)?.HUDPeriodicStatModifierProperties?.Variable ?? '') : '');
  const can = $derived([
    !kinds.find(k => k.value === a.kind)?.off,
    a.kind === 'start' ? changedStarts(a).length > 0 && changedStarts(a).every(s => /^-?\d+$/.test(String(s.value).trim()))
      : a.kind === 'line' ? !!a.stat && !!Number(size) && (!onlyWhile || !!a.whileYes) : !!a.gameLine,
    true][step]);
  const statName = (n: string) => stats.find(s => s.value === n)?.label ?? n;
</script>

<WizardDialog title="Change the economy" steps={STEPS} answers={a} start={newEconomyAnswers()} filled={['v']} bind:step canNext={can} finishLabel="Make the change" onclose={closeWizard}
  onfinish={() => finishWizard(economyWizard(app.index, { ...$state.snapshot(a), amount: a.kind === 'line' ? lineAmount : Number(a.amount) || 0, whileYes: onlyWhile ? a.whileYes : '' }))} subtitle={n => SUBS[n]}>
  {#snippet children(n)}
    {#if n === 0}
      <Choose bind:value={() => a.kind, v => (a.kind = v as EconomyKind)} options={kinds} label="What to change" />
    {:else if n === 1 && a.kind === 'start'}
      {#if !app.index}<div class="callout warn">The story’s numbers come from your game. Connect it under <a href="#/setup">Set up</a> to see them.</div>{/if}
      <ul class="starts">
        {#each a.starts as s, i}
          <li>
            {#if top.has(s.v)}<b>{numberName(app.index, app.mod.pack, s.v)}</b>
            {:else}<div class="pick"><VarPicker bind:value={s.v} type="Integer" placeholder="Pick a number the story keeps" /></div>{/if}
            <span class="now">{s.v ? `The game starts it at ${startOf(app.index, s.v) || '0'}` : ''}</span>
            <input type="text" inputmode="numeric" aria-label="New start of {s.v ? numberName(app.index, app.mod.pack, s.v) : 'this number'}" bind:value={s.value} placeholder="Keep" />
          </li>
        {/each}
      </ul>
      <button class="small" onclick={() => (a.starts = [...a.starts, { v: '', value: '' }])}>+ Another number</button>
      <p class="hint">A new game starts with these. A game loaded from a save keeps its own numbers.</p>
    {:else if n === 1 && a.kind === 'line'}
      <label class="field"><span>Which number?</span>
        <select bind:value={a.stat}><option value="">Pick a number</option>{#each stats as s}<option value={s.value}>{s.label}</option>{/each}</select></label>
      <div class="field"><span id="ec-each">Every turn it</span>
        <div class="row" role="group" aria-labelledby="ec-each">
          <select aria-label="Goes up or down" bind:value={sign}><option value="income">goes up by</option><option value="cost">goes down by</option></select>
          <input type="number" min="1" step="1" aria-label="By how much" bind:value={size} />
        </div></div>
      <label class="field"><span>Where it comes from</span><input bind:value={a.why} placeholder="e.g. bridge tolls" />
        <small>{a.why.trim() ? `The top bar shows: “${reasonOf(a.why).replace('{amount}', `${sign === 'cost' ? '−' : '+'}${Math.abs(Number(size) || 0)}`)}”.` : 'Shown under the number on the top bar.'}</small></label>
      <label class="chk"><input type="checkbox" bind:checked={onlyWhile} /> Only while the story remembers something</label>
      {#if onlyWhile}
        <div class="field"><VarPicker bind:value={a.whileYes} type="Boolean" placeholder="Pick a yes/no thing the story remembers" /><small>It counts in the turns while it is yes.</small></div>
      {/if}
    {:else if n === 1}
      <div class="field"><span>Which line?</span>
        <Typeahead value={a.gameLine} options={lines} placeholder="Search by what the top bar says" onpick={o => (a.gameLine = o.value)} /></div>
      {#if amountVar}<p class="hint">Now the game decides its amount: it starts at {startOf(app.index, amountVar) || '0'} and may change as the story goes.</p>{/if}
      <label class="field"><span>Its new amount each turn</span><input type="number" step="1" bind:value={a.amount} />
        <small>A negative number takes away. It stays at this amount, whatever the game does.</small></label>
    {:else}
      <Summary rows={a.kind === 'start'
        ? changedStarts(a).map(s => [numberName(app.index, app.mod.pack, s.v), `Starts at ${String(s.value).trim()} (the game: ${startOf(app.index, s.v) || '0'})`] as [string, string])
        : a.kind === 'line' ? [
          ['Number', statName(a.stat)],
          ['Every turn', `${sign === 'cost' ? 'Down' : 'Up'} by ${Math.abs(Number(size) || 0)}`],
          ['Shown as', reasonOf(a.why).replace('{amount}', `${sign === 'cost' ? '−' : '+'}${Math.abs(Number(size) || 0)}`)],
          ['Only while', onlyWhile && a.whileYes ? `The story remembers “${friendly(a.whileYes)}”` : 'Always'],
        ] : [
          ['Line', lines.find(l => l.value === a.gameLine)?.label ?? a.gameLine],
          ['New amount', `${a.amount} each turn`],
        ]} next={a.kind === 'start' && changedStarts(a).length > 1 ? 'Each number becomes a change of its own in the editor. The first one opens.' : 'It opens in the editor, where you can fine-tune it.'} />
    {/if}
  {/snippet}
</WizardDialog>

<style>
  .starts { list-style: none; margin: 0 0 10px; padding: 0; border-top: 1px solid var(--line); }
  .starts li { display: grid; grid-template-columns: minmax(0, 1fr) auto 6rem; gap: 10px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--line-2); }
  .starts b { font-weight: 500; }
  .pick { min-width: 0; }
  .now { color: var(--muted); font-size: .93rem; }
  .row { display: flex; gap: 8px; align-items: center; }
  .row select { width: auto; flex: 0 0 auto; }
  .row input { width: 6rem; flex: 0 0 auto; }
  .chk { display: flex; gap: .5rem; align-items: center; margin: 0 0 .6rem; }
  @media (max-width: 600px) { .starts li { grid-template-columns: minmax(0, 1fr) 5rem; } .now { grid-column: 1; grid-row: 2; } .starts li input { grid-row: 1 / 3; grid-column: 2; } }
</style>
