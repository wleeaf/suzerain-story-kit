<script lang="ts">
  // "Add an option to a game menu or panel": one more answer in a menu of one of the game's conversations, one more
  // option on one of its decisions, or on a page of one of its choice panels (the budget, a constitution, a
  // negotiation). The option's words, when it's offered, and the numbers it changes; it opens in the editor.
  import WizardDialog from './WizardDialog.svelte';
  import Choose from './parts/Choose.svelte';
  import Remembers from './parts/Remembers.svelte';
  import StatRows from './parts/StatRows.svelte';
  import GameScript from './parts/GameScript.svelte';
  import Summary from './parts/Summary.svelte';
  import Typeahead from '../Typeahead.svelte';
  import NumberInput from '../NumberInput.svelte';
  import { app, dxFor, rxFor } from '../../lib/state.svelte.ts';
  import { playerOf } from '../../lib/gameindex.ts';
  import { dxConversation } from '../../lib/dialogue.ts';
  import { describeCondition } from '../../lib/rules.ts';
  import { friendly } from '../../lib/vars.svelte.ts';
  import { closeWizard } from '../../lib/workbench.svelte.ts';
  import { finishWizard } from '../../lib/wizards/run.svelte.ts';
  import { conversationsOf, gameNode, menuFollows, speakersIn } from '../../lib/wizards/gameconv.ts';
  import { isCarousel, menuOptionWizard, newMenuOptionAnswers, pagesOf, storyRecords, type MenuTarget } from '../../lib/wizards/menuoption.ts';

  let step = $state(0);
  const a = $state(newMenuOptionAnswers());
  const dx = $derived(dxFor(app.mod.pack));
  const rx = $derived(rxFor(app.mod.pack));
  const convs = $derived(conversationsOf(dx));
  const conv = $derived(dxConversation(dx, a.conversation));
  const decisions = $derived(rx ? storyRecords(app.index, app.mod, 'DecisionData') : []);
  const panels = $derived(rx ? storyRecords(app.index, app.mod, 'PagedDecisionPanelData') : []);
  const pages = $derived(a.panel ? pagesOf(app.index, app.mod, a.panel) : []);
  const carousel = $derived(a.target === 'panel' && !!a.page && isCarousel(app.mod, a.page));
  const n = $derived(gameNode(dx, a.conversation, a.anchor));
  const player = $derived(app.index ? playerOf(app.index, app.mod.pack)?.name ?? '' : '');
  const people = $derived(speakersIn(dx, app.index, a.conversation));
  const speakers = $derived([...people, ...(player ? [{ value: player, label: 'You (the player)' }] : [])]);

  const NOT_RX = 'Connect your game’s records index on the Set up page (step 3) to list them.';
  const TARGETS = $derived<{ value: MenuTarget; label: string; hint: string; off: string | null }[]>([
    { value: 'conversation', label: 'The answers in a conversation', hint: 'One more thing the player can say when a menu of answers comes up.',
      off: dx ? null : 'Connect your game’s dialogue index on the Set up page (step 3) to list its conversations.' },
    { value: 'decision', label: 'A decision', hint: 'One more option when one of the game’s decisions comes up.', off: !rx ? NOT_RX : decisions.length ? null : 'This story has no decisions in your game.' },
    { value: 'panel', label: 'A page of a choice panel', hint: 'One more option on a page of panels like the budget, a constitution or a negotiation.',
      off: !rx ? NOT_RX : panels.length ? null : 'This story has no choice panels in your game.' },
  ]);
  $effect(() => { const t = TARGETS.find(t => t.value === a.target); if (t?.off) a.target = TARGETS.find(t => !t.off)?.value ?? a.target; });
  // Another conversation or panel: what was picked in it is picked again.
  let seenConv = '', seenPanel = '';
  $effect(() => { if (a.conversation !== seenConv) { seenConv = a.conversation; a.anchor = ''; } });
  $effect(() => { if (a.panel !== seenPanel) { seenPanel = a.panel; a.page = pages.length === 1 ? pages[0].value : ''; } });
  $effect(() => { if (step === 2 && a.target === 'conversation' && !speakers.some(s => s.value === a.replySpeaker)) a.replySpeaker = people[0]?.value ?? player; });

  const canPick = (id: string, r: boolean) => r || menuFollows(dx, a.conversation, id);
  const picked = $derived(a.target === 'conversation' ? !!n && canPick(a.anchor, !!n.r)
    : a.target === 'decision' ? decisions.some(d => d.value === a.decision) : !!a.panel && pages.some(p => p.value === a.page));
  const can = $derived([!TARGETS.find(t => t.value === a.target)?.off, picked, !!a.text.trim(), a.changes.every(r => r.v.trim() || !String(r.val).trim()), true][step]);
  const where = $derived(a.target === 'conversation' ? `${conv?.title || a.conversation}${n ? `, ${n.r ? 'beside the answer' : 'in the menu after'} “${n.m || n.t}”` : ''}`
    : a.target === 'decision' ? decisions.find(d => d.value === a.decision)?.label ?? a.decision
    : `${panels.find(p => p.value === a.panel)?.label ?? a.panel}, ${pages.find(p => p.value === a.page)?.label ?? a.page}`);
  const changes = $derived(a.changes.filter(r => r.v.trim() && String(r.val).trim()).map(r => `${friendly(r.v)} ${r.op === 'add' ? 'goes up by' : r.op === 'sub' ? 'goes down by' : 'becomes'} ${r.val}`).join(', '));
  const STEPS = ['Where', 'Which one', 'The option', 'What it changes', 'Check and add'];
  const SUBS = ['Where the player finds your option.', '', 'What the player reads, and when it’s offered.',
    'Optional. The numbers it moves when the player picks it. Anything else can be added in the editor.', 'This is what will be added to your mod. Undo takes it all back in one go.'];
  const WHICH: Record<MenuTarget, string> = { conversation: 'Click one of the player’s answers (yours joins the same menu) or the line a menu follows.',
    decision: 'The decision gets your option after its own.', panel: 'Pick the panel, then the page your option goes on.' };
</script>

<WizardDialog title="Add an option to a game menu or panel" steps={STEPS} answers={a} start={newMenuOptionAnswers()} filled={['target', 'page']} bind:step canNext={can} finishLabel="Add the option" onclose={closeWizard}
  onfinish={() => finishWizard(menuOptionWizard(app.index, dx, $state.snapshot(a)))} subtitle={k => (k === 1 ? WHICH[a.target] : SUBS[k])}>
  {#snippet children(k)}
    {#if k === 0}
      <Choose bind:value={a.target} label="Where the option goes" options={TARGETS} />
    {:else if k === 1}
      {#if a.target === 'conversation' && dx}
        <div class="field"><span>Conversation</span>
          <Typeahead bind:value={a.conversation} options={convs} placeholder="Search by its title, e.g. {convs[0]?.label ?? 'a meeting'}" /></div>
        {#if conv?.root}
          <GameScript {dx} conversation={a.conversation} bind:picked={a.anchor} can={r => !!r.id && canPick(r.id, r.kind === 'option')} label="The conversation’s lines" />
          {#if n}<p class="picked"><b>{n.r ? 'Next to the answer' : 'In the menu after'}:</b> {n.m || n.t}</p>{/if}
        {:else if conv}<p class="hint">The game has no lines for this one. Pick another.</p>{/if}
      {:else if a.target === 'decision'}
        <div class="field"><span>Decision</span><Typeahead bind:value={a.decision} options={decisions} placeholder="Search by its title" /></div>
      {:else}
        <div class="field"><span>Choice panel</span><Typeahead bind:value={a.panel} options={panels} placeholder="Search by its title" /></div>
        {#if a.panel}
          <div class="field"><span>Page</span>
            {#if pages.length}<select bind:value={a.page}><option value="" disabled>Pick a page</option>{#each pages as p}<option value={p.value}>{p.label}</option>{/each}</select>
            {:else}<small>This panel has no pages in your game.</small>{/if}</div>
        {/if}
      {/if}
    {:else if k === 2}
      <label class="field"><span>{a.target === 'conversation' ? 'The answer’s button' : 'The option’s text'}</span>
        <input bind:value={a.text} placeholder={a.target === 'conversation' ? 'e.g. Ask the cabinet first.' : a.target === 'decision' ? 'e.g. Put it to a vote' : 'e.g. A smaller army budget'} /></label>
      {#if carousel}<label class="field"><span>Its description</span><textarea rows="2" bind:value={a.description} placeholder="A sentence or two under the title"></textarea><small>This page shows each option with a few words under it.</small></label>{/if}
      {#if a.target === 'conversation'}
        <div class="field"><span>The reply</span>
          <div class="reply"><select aria-label="Who replies" bind:value={a.replySpeaker}>{#each speakers as s}<option value={s.value}>{s.label}</option>{/each}</select>
            <textarea rows="2" aria-label="What they reply" bind:value={a.reply} placeholder="Optional. e.g. As you wish, Mr President."></textarea></div></div>
      {/if}
      <Remembers bind:rule={a.cond} label="Offer it only while the story remembers (optional)" />
    {:else if k === 3}
      <StatRows bind:rows={a.changes} />
      {#if a.target === 'panel'}
        <div class="moves">
          <label class="field"><span>Moves the panel’s bar by</span><NumberInput bind:value={a.bar} /></label>
          <label class="field"><span>Moves its counter by</span><NumberInput bind:value={a.counter} /></label>
        </div>
        <small class="hint">Some panels have a bar or a counter (a budget’s spending, say). Leave 0 where the page has none.</small>
      {/if}
    {:else}
      <Summary rows={[
        ['Where', where],
        ['Option', a.text.trim() + (carousel && a.description.trim() ? ` · ${a.description.trim()}` : '')],
        ['Reply', a.target === 'conversation' ? a.reply.trim() : ''],
        ['Offered', a.cond.trim() ? `Only while ${describeCondition(a.cond, friendly)}` : 'Always'],
        ['Changes', changes || 'Nothing yet'],
        ['Moves', a.target === 'panel' && (a.bar || a.counter) ? [a.bar ? `the bar by ${a.bar}` : '', a.counter ? `the counter by ${a.counter}` : ''].filter(Boolean).join(', ') : ''],
      ]} next="It opens in the editor, where you can change it or add more." />
    {/if}
  {/snippet}
</WizardDialog>

<style>
  .picked { margin: 0 0 12px; padding: 8px 10px; border-left: 3px solid var(--accent); background: var(--surface-2); line-height: 1.45; }
  .reply { display: grid; gap: 6px; }
  .reply select { justify-self: start; }
  textarea { width: 100%; box-sizing: border-box; }
  .moves { display: flex; flex-wrap: wrap; gap: 0 24px; margin: 12px 0 0; }
  .moves :global(input) { width: 6rem; }
</style>
