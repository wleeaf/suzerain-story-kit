<script module lang="ts">
  /** The last "take the cursor" the inspectors answered (a new inspector must not take it for an old one). */
  let answered = 0;
</script>

<script lang="ts">
  // The inspector of the conversation table: edits the selected step (a line, a choice, an option of a choice, an
  // "only if", a change, a "continue at", an end), with its tools (move up and down, delete). Beside the table on a wide
  // screen, under the selected row on a narrow one.
  import { tick, untrack } from 'svelte';
  import Typeahead from '../Typeahead.svelte';
  import RuleEditor from '../RuleEditor.svelte';
  import ChangeEditor from '../ChangeEditor.svelte';
  import { type Block, type GameLines, type Section, newLine, newChoice, newIf, newSet, newEnd, newGoto, newOption, newSection } from '../../lib/model.ts';
  import { KIND_NAMES, LETTER, canMove, changeText, copyStep, moveOption, moveStep, speakerBefore, stepLabel, type Found, type Sel, type SpeakerOption } from '../../lib/convtable.ts';
  import { ALT, CMD, clearClip, clip, keep, mac, take } from '../../lib/clip.svelte.ts';
  import { joinHeading, splitHeading } from '../../lib/kinds.ts';

  let { f, sel, sections, speakers, headings = undefined, inline = false, game = undefined }: {
    f: Found; sel: Sel; sections: Section[]; speakers: SpeakerOption[]; headings?: string; inline?: boolean;
    /** in an edit of one of the game's conversations: its lines, to continue at and to join a menu */
    game?: GameLines;
  } = $props();

  const b = $derived(f.b);
  const o = $derived(f.option);
  const k = $derived(f.optionIndex ?? -1);
  /** The player character's name (a narration line by the player shows no heading). */
  const mine = $derived(speakers.find(s => s.label === 'You (the player character)')?.value ?? '');

  let box = $state<HTMLDivElement>();
  $effect(() => {
    const want = sel.focus;
    // a new line whose speaker is known (the one above it) starts with what they say; else the first field
    if (want > answered) { answered = want; tick().then(() => untrack(() => ((b.t === 'line' && b.speaker ? box?.querySelector<HTMLElement>('textarea') : null)
      ?? box?.querySelector<HTMLElement>('input:not([type=checkbox]), textarea, select'))?.focus())); }
  });

  /** The selected row in the table (a step, or an option of a choice). */
  const rowKey = () => (sel.opt ? `${sel.id}:${sel.opt}` : sel.id);
  /** After a step moved or came in: its row is scrolled into view, and given the keyboard when it had it. */
  function reveal(focus: boolean) {
    const want = rowKey();
    tick().then(() => {
      const row = document.querySelector<HTMLElement>(`[data-row="${want}"]`);
      row?.scrollIntoView({ block: 'nearest' });
      if (focus) row?.focus();
    });
  }
  function move(d: number, focus = false) {
    // moveStep reads the list and the place first: `f` is found again from the selection as the lists change
    const moved = o && b.t === 'choice' ? moveOption(b, k, d) : moveStep(f, d);
    if (moved) reveal(focus);
  }
  function remove(ask = true) {
    const big = (b.t === 'choice' && b.options.some(x => x.body.length || x.menu)) || (b.t === 'if' && (b.then.length || b.else.length));
    if (ask && big && !confirm('Delete this step and everything inside it? Undo brings it back.')) return;
    const list = f.list, i = f.i;
    list.splice(i, 1);
    const next = list[i] ?? list[i - 1];
    sel.id = next?.id ?? ''; sel.opt = '';
  }
  /** A copy of the step right under it, selected. */
  function duplicate() {
    const list = f.list, i = f.i, c = copyStep(b);
    list.splice(i + 1, 0, c);
    sel.id = c.id; sel.opt = '';
    reveal(false);
  }
  /** A new line right under the selected step (in an option: at the top of what follows it), the cursor in it. */
  function lineBelow() {
    const [list, at] = o ? [o.body, 0] : [f.list, f.i + 1];
    const nb = newLine(speakerBefore(list, at, o ? here : f.inherit));
    list.splice(at, 0, nb);
    sel.id = nb.id; sel.opt = ''; sel.focus++;
    reveal(false);
  }
  function cut() { keep(b, true); remove(false); }
  /** The step kept puts in at a place of a list (by default, under the selected step; in an option, at its end). */
  function paste(list?: Block[], at?: number, focus = false) {
    if (!list) { if (o) { list = o.body; at = o.body.length; } else { list = f.list; at = f.i + 1; } }
    const c = take();
    if (!c) return;
    list.splice(at ?? list.length, 0, c);
    sel.id = c.id; sel.opt = '';
    reveal(focus);
  }
  // the shortcuts on the selected row of the table: Alt+↑ and Alt+↓ move it, Ctrl+C, Ctrl+X and Ctrl+V copy, cut and
  // paste (under it), Delete deletes (two inspectors may be open: the first to answer takes the key)
  function keys(e: KeyboardEvent) {
    if (e.defaultPrevented || e.isComposing) return;
    // Ctrl+Enter in the inspector, or on the selected row: a new line right under the step (in an option: at its top)
    const inBox = !!box && box.contains(e.target as Node);
    if (e.key === 'Enter' && (mac ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey
        && (inBox || (e.target as HTMLElement | null)?.closest?.('[data-row]')?.getAttribute('data-row') === rowKey())) {
      e.preventDefault();
      lineBelow();
      return;
    }
    const row = (e.target as HTMLElement | null)?.closest?.('[data-row]');
    if (!row || row.getAttribute('data-row') !== rowKey()) return;
    const cmd = mac ? e.metaKey : e.ctrlKey, key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (e.altKey && !cmd && !e.shiftKey && (key === 'ArrowUp' || key === 'ArrowDown')) { e.preventDefault(); move(key === 'ArrowUp' ? -1 : 1, true); }
    else if (cmd && !e.altKey && !e.shiftKey && (key === 'c' || key === 'x' || key === 'v')) {
      if (!getSelection()?.isCollapsed) return;   // text selected on the page: the browser copies it
      if (key === 'v') { if (clip.b) { e.preventDefault(); paste(undefined, undefined, true); } return; }
      if (o) return;
      e.preventDefault();
      if (key === 'c') keep(b, false); else { cut(); reveal(true); }
    }
    else if (key === 'Delete' && !cmd && !e.altKey) {
      e.preventDefault();
      if (o) removeOption(k); else remove();
      reveal(true);
    }
  }
  function removeOption(at: number) {
    if (b.t !== 'choice') return;
    if (b.options[at].body.length && !confirm('Delete this option and everything inside it? Undo brings it back.')) return;
    b.options.splice(at, 1);
    sel.opt = '';
  }
  function addTo(list: Block[], kind: Block['t'], inherit: string) {
    const nb = kind === 'line' ? newLine(speakerBefore(list, list.length, inherit)) : kind === 'choice' ? newChoice() : kind === 'if' ? newIf()
      : kind === 'set' ? newSet() : kind === 'goto' ? newGoto(sections[0]?.id ?? '') : newEnd();
    list.push(nb);
    sel.id = nb.id; sel.opt = ''; sel.focus++;
  }
  /** "Continue at" a new section: it is added to the conversation's sections, named after its number. */
  function newSectionFor(g: Extract<Block, { t: 'goto' }>) {
    let n = sections.length + 1;
    while (sections.some(s => s.name === `Section ${n}`)) n++;
    const s = newSection(`Section ${n}`, [newLine(f.inherit)]);
    sections.push(s);
    g.to = s.id;
  }
  const here = $derived(speakerBefore(f.list, f.i + 1, f.inherit));
  /** "Continue at" a line of the game (picked in its script), and more of its lines beside it. */
  function pickGame(g: Extract<Block, { t: 'goto' }>) { game?.pick((id, expect) => { g.to = id; g.expect = expect; }); }
  function pickMore(g: Extract<Block, { t: 'goto' }>) { game?.pick((id, expect) => { if (id !== g.to && !(g.more ?? []).some(m => m.id === id)) g.more = [...(g.more ?? []), { id, expect }]; }); }
  /** An option of the game's that joins this menu. */
  function pickGameOption(c: Extract<Block, { t: 'choice' }>) { game?.pick((id, expect) => { if (!(c.game ?? []).some(m => m.id === id)) c.game = [...(c.game ?? []), { id, expect }]; }); }
</script>

{#snippet adds(list: Block[], label: string)}
  <div class="adds" role="group" aria-label={label}>
    <span>{label}</span>
    <button onclick={() => addTo(list, 'line', here)}>+ Line</button>
    <button onclick={() => addTo(list, 'choice', here)}>+ Choice</button>
    <button onclick={() => addTo(list, 'if', here)}>+ Only if</button>
    <button onclick={() => addTo(list, 'set', here)}>+ Change memory</button>
    <button onclick={() => addTo(list, 'end', here)}>+ End here</button>
    {#if clip.b}<button onclick={() => paste(list, list.length)}>Paste {stepLabel(clip.b)}</button>{/if}
  </div>
{/snippet}

<svelte:window onkeydown={keys} />

<div class="insp" class:inline bind:this={box}>
  {#if o && b.t === 'choice'}
    <div class="ih"><b>Option {LETTER(k)}</b><span class="num">choice {f.num}</span>
      <span class="tools"><button class="tb" onclick={() => (sel.opt = '')}>All options</button>
        <button class="tb del" title="Delete this option (Delete on its row)" onclick={() => removeOption(k)}>Delete</button></span></div>
    <div class="bar" role="toolbar" aria-label="This option">
      <button class="tb" title="Move this option up in the menu ({ALT}↑ on its row)" aria-label="Move up" onclick={() => move(-1)} disabled={k === 0}>↑ Up</button>
      <button class="tb" title="Move this option down in the menu ({ALT}↓ on its row)" aria-label="Move down" onclick={() => move(1)} disabled={k === b.options.length - 1}>↓ Down</button>
    </div>
    <label class="f"><span>What the player can choose</span><input bind:value={o.menu} placeholder="e.g. “Freeze the pensions for one year.”" /></label>
    <div class="f"><span>When picked, change memory</span><ChangeEditor bind:value={o.effects} /></div>
    <details class="more-options" open={untrack(() => !!(o.text || o.cond || o.action || o.once || o.leave))}>
      <summary>More options</summary>
      <label class="f"><span>Your character says</span><textarea bind:value={o.text} rows="2" placeholder="Leave empty to use the option text"></textarea></label>
      <div class="f"><span>Show this option only if</span><RuleEditor bind:value={o.cond} empty="Always shown" /></div>
      <label class="chk"><input type="checkbox" bind:checked={() => !!o.action, v => (o.action = v)} /> An action, not words: shown in italics, like “Say nothing.”</label>
      <label class="chk"><input type="checkbox" bind:checked={() => !!o.once, v => (o.once = v)} /> Only once: hide it after it has been picked</label>
      {#if b.repeat}<label class="chk"><input type="checkbox" bind:checked={() => !!o.leave, v => (o.leave = v)} /> Leaves the menu and goes on with the conversation</label>{/if}
    </details>
    {@render adds(o.body, 'If picked, then')}
    <p class="note">What follows this option is in the table, under it. {b.repeat ? 'After it, the player comes back to the menu.' : 'After it, the conversation goes on with the steps below the choice.'}</p>
  {:else}
    <div class="ih"><b>{KIND_NAMES[b.t]}</b><span class="num">{f.num}</span>
      <span class="tools"><button class="tb del" title="Delete this step (Delete on its row)" onclick={() => remove()}>Delete</button></span></div>
    <div class="bar" role="toolbar" aria-label="This step">
      <button class="tb" title={f.i === 0 && f.outer?.length ? `Move up, out of what holds it (${ALT}↑ on its row)` : `Move up (${ALT}↑ on its row)`} aria-label="Move up" onclick={() => move(-1)} disabled={!canMove(f, -1)}>↑ Up</button>
      <button class="tb" title={f.i === f.list.length - 1 && f.outer?.length ? `Move down, out of what holds it (${ALT}↓ on its row)` : `Move down (${ALT}↓ on its row)`} aria-label="Move down" onclick={() => move(1)} disabled={!canMove(f, 1)}>↓ Down</button>
      <button class="tb" title="Put a copy of this step under it" onclick={duplicate}>Duplicate</button>
      <button class="tb" title="Copy, to paste somewhere else ({CMD}C on its row)" onclick={() => keep(b, false)}>Copy</button>
      <button class="tb" title="Take it out, to paste where it should go ({CMD}X on its row)" onclick={cut}>Cut</button>
    </div>
    {#if clip.b}<p class="clip">Ready to paste: {stepLabel(clip.b)}. Use <b>Paste</b> where steps are added, or {CMD}V on a row to put it under that row. <button class="tb" onclick={clearClip}>Forget it</button></p>{/if}

    {#if b.t === 'line'}
      <div class="f"><span>Who speaks</span><Typeahead bind:value={b.speaker} options={speakers} placeholder="Who speaks?" /></div>
      <label class="f"><span>{headings !== undefined ? 'What happens, told as prose' : 'What they say'}</span>
        <textarea bind:value={b.text} rows={Math.max(3, Math.ceil(b.text.length / 42))} placeholder={headings !== undefined ? 'What happens, told as prose' : 'What do they say?'}></textarea>
        <small class="keys">{CMD}Enter: a new line under this one</small></label>
      {#if headings !== undefined && b.speaker !== mine}
        {@const [hp, hs] = splitHeading(b.menu ?? '')}
        {@const [dp, ds] = splitHeading(headings)}
        <div class="f"><span>Heading of this line</span>
          <div class="two">
            <input value={hp} oninput={e => (b.menu = joinHeading((e.target as HTMLInputElement).value, hs) || undefined)} placeholder={dp || 'Place'} aria-label="Heading: place" />
            <input value={hs} oninput={e => (b.menu = joinHeading(hp, (e.target as HTMLInputElement).value) || undefined)} placeholder={ds || 'Second line'} aria-label="Heading: second line" />
          </div>
          <small>Empty: the event’s heading. Set one when the scene moves somewhere else.</small></div>
      {/if}

    {:else if b.t === 'choice'}
      <label class="chk"><input type="checkbox" bind:checked={() => !!b.repeat, v => (b.repeat = v)} /> Come back to this menu after each answer (a question menu)</label>
      {#each b.options as opt, at (opt.id)}
        {@const fx = changeText(opt.effects)}
        <div class="optblk">
          <div class="oh"><span>Option {LETTER(at)}</span>
            <span><button class="tb" aria-label="Move option {LETTER(at)} up" title="Move this option up in the menu" disabled={at === 0} onclick={() => moveOption(b, at, -1)}>↑</button><button class="tb" aria-label="Move option {LETTER(at)} down" title="Move this option down in the menu" disabled={at === b.options.length - 1} onclick={() => moveOption(b, at, 1)}>↓</button><button class="tb" onclick={() => (sel.opt = opt.id)}>More</button><button class="tb x" aria-label="Delete option {LETTER(at)}" title="Delete this option" onclick={() => removeOption(at)}>×</button></span></div>
          <input bind:value={opt.menu} placeholder="What the player can choose" aria-label="Option {LETTER(at)}" />
          {#if fx}<p class="fxl">{fx}</p>{/if}
        </div>
      {/each}
      <button class="small addopt" onclick={() => b.options.push(newOption())}>+ Add an option</button>
      {#if game}
        {#each b.game ?? [] as g, gi (g.id)}<p class="gref">The game’s option: {game.label(g.id)} <button class="tb x" aria-label="Remove" title="Remove" onclick={() => b.game!.splice(gi, 1)}>×</button></p>{/each}
        <button class="small addopt" onclick={() => pickGameOption(b)}>+ An option of the game’s</button>
        {#if (b.game ?? []).length}<p class="note">The game’s options are offered after yours, with their own rules, and go on as the game has them.</p>{/if}
      {/if}
      <p class="note">{b.repeat ? 'After each answer, the player comes back to this menu. An option that leaves goes on to the steps below.' : 'After any option, the conversation goes on with the steps below this choice.'} Click an option, or <b>More</b>, for its changes and rules.</p>

    {:else if b.t === 'if'}
      <div class="f"><span>Test</span><RuleEditor bind:value={b.cond} empty="Add a test: the steps under “Then” play only when it is true" /></div>
      {@render adds(b.then, 'Then')}
      {@render adds(b.else, 'Otherwise')}
      <p class="note">The steps under “Then” play when the test is true, those under “Otherwise” when it isn’t. Both are in the table.</p>

    {:else if b.t === 'set'}
      <div class="f"><span>Change memory or game values</span><ChangeEditor bind:value={b.code} /></div>

    {:else if b.t === 'goto'}
      <label class="f"><span>Goes on at</span>
        <select value={b.to} onchange={e => { const v = (e.target as HTMLSelectElement).value; if (v === '$new') { newSectionFor(b); delete b.expect; } else if (v === '$game') pickGame(b); else { b.to = v; delete b.expect; } }}>
          <option value="" disabled>{game ? 'Pick a section or a line of the game…' : 'Pick a section…'}</option>
          {#each sections as s (s.id)}<option value={s.id}>{s.name || 'Unnamed section'}</option>{/each}
          {#if b.expect !== undefined}<option value={b.to}>{game?.label(b.to) ?? 'A line of the game'}</option>{/if}
          <option value="$new">+ A new section</option>
          {#if game}<option value="$game">A line of the game’s script…</option>{/if}
        </select></label>
      {#if b.expect !== undefined && game}
        {#each b.more ?? [] as m, mi (m.id)}<p class="gref">and {game.label(m.id)} <button class="tb x" aria-label="Remove" title="Remove" onclick={() => b.more!.splice(mi, 1)}>×</button></p>{/each}
        <button class="small addopt" onclick={() => pickMore(b)}>+ Another line of the game beside it</button>
      {/if}
      <p class="note">{b.expect !== undefined ? ((b.more ?? []).length ? 'The conversation goes on at these lines of the game, as the game itself would: a menu when they are options. It doesn’t come back here.' : 'The conversation goes on at that line of the game and doesn’t come back here.') : 'The conversation goes on in that section (written once, under the script) and doesn’t come back here.'}</p>

    {:else}
      <p class="note">The conversation ends here, even if more steps follow below.</p>
    {/if}
  {/if}
</div>

<style>
  .insp { display: flex; flex-direction: column; gap: 12px; }
  .insp.inline { padding: 12px; }
  .ih { display: flex; align-items: center; gap: 8px; margin-bottom: 2px; }
  .ih b { font-weight: 600; }
  .num { color: var(--muted); font-variant-numeric: tabular-nums; }
  .tools { margin-left: auto; display: flex; gap: 2px; }
  .bar { display: flex; flex-wrap: wrap; gap: 3px; margin-top: -6px; }
  .bar .tb { border: 1px solid var(--line); color: var(--text-2); padding: 0 6px; }
  .bar .tb:disabled { color: var(--faint); border-color: var(--line-2); }
  .clip { margin: -4px 0 0; font-size: .9rem; color: var(--muted); }
  .clip .tb { height: 22px; padding: 0 6px; text-decoration: underline; }
  .tb { min-height: 0; height: 24px; padding: 0 7px; border: none; background: transparent; color: var(--muted); font-weight: 400; border-radius: 5px; }
  .tb:hover:not(:disabled) { background: var(--hover); color: var(--text); }
  .tb.del:hover:not(:disabled), .tb.x:hover:not(:disabled) { background: var(--bad-soft); color: var(--bad); }
  .f { display: flex; flex-direction: column; gap: 4px; margin: 0; min-width: 0; }
  .f > span { color: var(--muted); font-size: .9rem; }
  .f > small { color: var(--muted); font-size: .9rem; }
  label.f > small { font-size: .85rem; }
  @media (pointer: coarse) { .keys { display: none; } }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .chk { display: flex; gap: 8px; align-items: flex-start; color: var(--text-2); cursor: pointer; line-height: 1.4; }
  .chk input { margin-top: 2px; }
  .optblk { border: 1px solid var(--line); border-radius: 6px; padding: 8px 10px 10px; display: flex; flex-direction: column; gap: 6px; }
  .oh { display: flex; justify-content: space-between; align-items: center; color: var(--muted); font-size: .9rem; }
  .fxl { margin: 0; font-size: .93rem; color: var(--text-2); }
  .note { margin: 0; color: var(--muted); font-size: .93rem; }
  .addopt { align-self: flex-start; }
  .gref { margin: 0; display: flex; align-items: baseline; gap: 6px; color: var(--text-2); }
  .adds { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; padding-top: 8px; border-top: 1px solid var(--line); }
  .adds span { color: var(--muted); font-size: .9rem; margin-right: 4px; flex-basis: 100%; }
  .adds button { min-height: 0; height: 26px; padding: 0 8px; border: none; background: transparent; color: var(--text-2); font-weight: 400; border-radius: 5px; }
  .adds button:hover:not(:disabled) { background: var(--hover); color: var(--text); }
  .insp :global(details.more-options) { margin-top: 0; }
  .insp :global(details.more-options[open]) { display: flex; flex-direction: column; gap: 12px; padding-bottom: 4px; }
  .insp :global(details.more-options > summary) { padding: 8px 0 0; }
</style>
