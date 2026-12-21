<script lang="ts">
  import { callLabel } from '../../lib/convtable.ts';
  // "Change a game conversation": find one of the game's conversations, click a line or an answer in it, say what to do
  // with it and write it. It becomes one edit of a game conversation edit, which opens in the editor.
  import WizardDialog from './WizardDialog.svelte';
  import Choose from './parts/Choose.svelte';
  import Lines from './parts/Lines.svelte';
  import Remembers from './parts/Remembers.svelte';
  import GameScript from './parts/GameScript.svelte';
  import Summary from './parts/Summary.svelte';
  import Typeahead from '../Typeahead.svelte';
  import { app, dxFor } from '../../lib/state.svelte.ts';
  import { playerOf } from '../../lib/gameindex.ts';
  import { dxConversation } from '../../lib/dialogue.ts';
  import { describeCondition } from '../../lib/rules.ts';
  import { friendly } from '../../lib/vars.svelte.ts';
  import { closeWizard } from '../../lib/workbench.svelte.ts';
  import { finishWizard } from '../../lib/wizards/run.svelte.ts';
  import { ACTION_WORDS, actionsOf, conversationsOf, gameConvWizard, gameNode, newGameConvAnswers, speakersIn } from '../../lib/wizards/gameconv.ts';
  import { buttonRepeats, writeWords } from '../../lib/editwords.ts';

  let step = $state(0);
  const a = $state(newGameConvAnswers());
  let hideAlways = $state(true);
  const dx = $derived(dxFor(app.mod.pack));
  const convs = $derived(conversationsOf(dx));
  const conv = $derived(dxConversation(dx, a.conversation));
  const n = $derived(gameNode(dx, a.conversation, a.anchor));
  const answer = $derived(!!n?.r);
  const actions = $derived(actionsOf(dx, a.conversation, a.anchor));
  const player = $derived(app.index ? playerOf(app.index, app.mod.pack)?.name ?? '' : '');
  const people = $derived(speakersIn(dx, app.index, a.conversation));
  const speakers = $derived([...people, ...(player ? [{ value: player, label: 'You (the player)' }] : [])]);
  const byId = $derived(new Map((app.index?.entities.CharacterData ?? []).map(c => [c.id, c])));
  const whoSays = $derived(n ? (n.r ? 'You' : (byId.get(n.s ?? '')?.title || byId.get(n.s ?? '')?.name || 'Someone')) : '');

  // Another conversation: the line is picked again. Another line: what can be done with it is asked again.
  let seen = '';
  $effect(() => { if (a.conversation !== seen) { seen = a.conversation; a.anchor = ''; } });
  $effect(() => { if (actions.length && !actions.includes(a.action)) a.action = actions[0]; });
  $effect(() => {
    if (step !== 3) return;
    if (a.action === 'after' && !a.lines.length) a.lines = [{ speaker: (n && !n.r && byId.get(n.s ?? '')?.name) || people[0]?.value || player, text: '' }];
    if ((a.action === 'option' || a.action === 'menuoption') && !speakers.some(s => s.value === a.answer.replySpeaker))
      a.answer.replySpeaker = people.find(p => p.value === byId.get(n?.s ?? '')?.name)?.value ?? people[0]?.value ?? player;
  });
  $effect(() => { if (a.action === 'hide' && hideAlways) a.rule = ''; });

  const wrote = $derived(({
    text: !!a.text.trim() || (answer && !!a.menu.trim()),
    after: a.lines.some(l => l.text.trim()),
    option: !!a.answer.menu.trim(), menuoption: !!a.answer.menu.trim(),
    only: !!a.rule.trim(), hide: hideAlways || !!a.rule.trim(),
  })[a.action]);
  const can = $derived([!!conv?.root, !!n && actions.length > 0, actions.includes(a.action), wrote, true][step]);
  // an answer by the words on its button, a line by what is said
  const said = (t?: string, m?: string) => (m?.trim() ? m : t ?? '');
  const STEPS = $derived(['Which conversation', 'Which line', 'What to do', a.action === 'only' || a.action === 'hide' ? 'When' : 'Write it', 'Check and add']);
  const SUBS = ['One of the game’s own conversations. Your mod keeps only your change, never the game’s words.',
    'Click the line or the player’s answer to change.', 'Pick one change. You can add more to the same conversation in the editor.',
    '', 'This is what will be added to your mod. Undo takes it all back in one go.'];
  const WRITE: Record<string, string> = {
    text: 'Leave a box empty to keep the game’s words there.', after: 'Your lines play after it, then the conversation goes on as the game wrote it.',
    option: 'The new answer sits in the same menu. Its reply plays when it’s picked; then the conversation goes on as after the answer you clicked.',
    menuoption: 'The menu after this line gets your answer. Its reply plays when it’s picked; then the conversation ends.',
    only: 'While it doesn’t hold, the conversation goes on as if the line weren’t there.', hide: 'The conversation goes on as if the line weren’t there.',
  };
  const what = $derived(a.action === 'text' ? `Says instead: “${a.text.trim() || n?.t}”${answer && a.menu.trim() ? ` (button: “${a.menu.trim()}”)` : ''}`
    : a.action === 'after' ? a.lines.filter(l => l.text.trim()).map(l => `${speakers.find(s => s.value === l.speaker)?.label ?? l.speaker}: “${l.text.trim()}”`).join(' / ')
    : a.action === 'option' || a.action === 'menuoption' ? `“${a.answer.menu.trim()}”${a.answer.reply.trim() ? ` and the reply “${a.answer.reply.trim()}”` : ''}`
    : a.rule.trim() ? `Only while ${describeCondition(a.rule, friendly, callLabel)}` : 'Always');
</script>

<WizardDialog title="Change a game conversation" steps={STEPS} answers={a} start={newGameConvAnswers()} bind:step canNext={can} finishLabel="Add the change" onclose={closeWizard}
  onfinish={() => finishWizard(gameConvWizard(dx, $state.snapshot(a)))} subtitle={k => (k === 3 ? WRITE[a.action] : SUBS[k])}>
  {#snippet children(k)}
    {#if !dx}
      <div class="callout warn"><b>Your game’s conversations aren’t connected yet.</b> Start the game once with Story Kit, then connect its dialogue index on the <a href="#/setup">Set up</a> page (step 3). This wizard lists the game’s conversations from it.</div>
    {:else if k === 0}
      <div class="field"><span>Conversation</span>
        <Typeahead bind:value={a.conversation} options={convs} placeholder="Search by its title, e.g. {convs[0]?.label ?? 'a meeting'}" empty="The game’s conversations aren’t listed for this story." />
        <small>{conv ? (conv.root ? '' : 'The game has no lines for this one. Pick another.') : `${convs.length} conversations${convs.some(c => c.value.startsWith('$prologue:')) ? ', the prologue and the epilogue included' : ''}.`}</small></div>
    {:else if k === 1}
      <GameScript {dx} conversation={a.conversation} bind:picked={a.anchor} can={r => !!actionsOf(dx, a.conversation, r.id ?? '').length} label="The conversation’s lines" />
      {#if n}<p class="picked"><b>{answer ? 'Your answer' : whoSays}:</b> {said(n.t, n.m)}</p>{/if}
    {:else if k === 2}
      <p class="picked"><b>{answer ? 'Your answer' : whoSays}:</b> {said(n?.t, n?.m)}</p>
      <Choose bind:value={a.action} label="What to do with it" options={actions.map(x => ({ value: x, label: ACTION_WORDS[x][0], hint: ACTION_WORDS[x][1] }))} />
    {:else if k === 3}
      {#if a.action === 'text'}
        {#if answer && n?.m?.trim()}<p class="picked"><b>The button says:</b> {n.m}<br /><b>Then you say:</b> {n.t}</p>
        {:else}<p class="picked"><b>The game has:</b> {n?.t}</p>{/if}
        <label class="field"><span>{answer ? 'What you say when you pick it' : `What ${whoSays} says instead`}</span><textarea rows="3" bind:value={() => a.text, v => writeWords(a, v, answer ? n : undefined)} placeholder={n?.t ?? ''}></textarea></label>
        {#if answer}<label class="field"><span>The button</span><input bind:value={a.menu} placeholder={n?.m || n?.t || ''} /><small>{buttonRepeats(n) ? 'The game’s button says the same as the answer, so yours follows your words until you write another here.' : 'The short text on the answer’s button.'}</small></label>{/if}
      {:else if a.action === 'after'}
        <Lines bind:lines={a.lines} {speakers} />
      {:else if a.action === 'option' || a.action === 'menuoption'}
        <label class="field"><span>The answer’s button</span><input bind:value={a.answer.menu} placeholder="e.g. Ask for more time." /></label>
        <div class="field"><span>The reply</span>
          <div class="reply"><select aria-label="Who replies" bind:value={a.answer.replySpeaker}>{#each speakers as s}<option value={s.value}>{s.label}</option>{/each}</select>
            <textarea rows="2" aria-label="What they reply" bind:value={a.answer.reply} placeholder="Optional. e.g. Take a day, then."></textarea></div></div>
        <Remembers bind:rule={a.answer.cond} label="Offer it only while the story remembers (optional)" />
      {:else if a.action === 'only'}
        <Remembers bind:rule={a.rule} label="Show it only while the story remembers" />
      {:else}
        <Choose bind:value={() => (hideAlways ? 'always' : 'when'), v => (hideAlways = v === 'always')} label="When to hide it"
          options={[{ value: 'always', label: 'Always' }, { value: 'when', label: 'Only while the story remembers something' }]} />
        {#if !hideAlways}<Remembers bind:rule={a.rule} label="Hide it while the story remembers" />{/if}
      {/if}
    {:else}
      <Summary rows={[
        ['Conversation', conv?.title || a.conversation],
        [answer ? 'Answer' : 'Line', `${answer ? '' : whoSays + ': '}${said(n?.t, n?.m)}`],
        ['Change', ACTION_WORDS[a.action][0]],
        [a.action === 'hide' || a.action === 'only' ? 'When' : a.action === 'after' ? 'Your lines' : a.action === 'text' ? 'New words' : 'Your answer', what],
      ]} next="It opens in the editor as a change to this conversation, where you can add more changes and preview the conversation." />
    {/if}
  {/snippet}
</WizardDialog>

<style>
  .picked { margin: 0 0 12px; padding: 8px 10px; border-left: 3px solid var(--accent); background: var(--surface-2); line-height: 1.45; }
  .reply { display: grid; gap: 6px; }
  .reply select { justify-self: start; }
  textarea { width: 100%; box-sizing: border-box; }
</style>
