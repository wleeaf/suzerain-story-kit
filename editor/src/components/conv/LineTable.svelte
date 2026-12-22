<script lang="ts">
  // A conversation's script, read and written like a script: one row per line (who speaks, what they say), numbered
  // 1, 2, 3… in reading order; a choice and its answers (with what each answer changes); "only if" tests, a chain of
  // them shown as "Only if… / Or if… / Otherwise" at one depth instead of a staircase; changes in plain words;
  // "continue at" (a link to its section) and endings. Steps inside an answer or a branch sit under it, indented.
  //
  // Writing happens in the row: a selected line is its speaker and its words, right there (Enter starts the next line,
  // Shift+Enter a new paragraph, Backspace in an empty line deletes it, Esc is done); a selected answer is its button
  // text. The inspector (beside the table, or under the row on a narrow screen: `inline`) has the rest. The arrow keys
  // move through the rows. Steps are added where the add bar is: right under the selected row (for an answer or a test, at
  // the top of what follows it; for a whole choice or test, under it), and at the end of the script. With a step copied
  // or cut in the inspector, it can be pasted there too. A row is dragged to its new place (lib/drag.svelte.ts).
  import Self from './LineTable.svelte';
  import { tick, untrack } from 'svelte';
  import type { Snippet } from 'svelte';
  import Typeahead from '../Typeahead.svelte';
  import DragLayer from './DragLayer.svelte';
  import { type Block, type GameLines, type Section, newLine, newChoice, newIf, newSet, newEnd, newGoto, newOption } from '../../lib/model.ts';
  import { LETTER, chainOf, changeText, flat, holds, lineNumbers, ruleText, speakerBefore, speakerLabel, stepLabel, type Sel, type SpeakerOption } from '../../lib/convtable.ts';
  import { clip, take } from '../../lib/clip.svelte.ts';
  import { drag, press, register } from '../../lib/drag.svelte.ts';
  import { splitHeading } from '../../lib/kinds.ts';

  let { blocks = $bindable(), depth = 0, prefix = '', inherit = '', nested = false, sel, speakers, sections, headings = undefined, inline = undefined, empty = '', game = undefined, nums = undefined, mark = '', onjump = undefined }: {
    blocks: Block[]; depth?: number;
    /** kept for the callers; rows are numbered by `nums` (or `mark`) now */
    prefix?: string; inherit?: string;
    /** a list inside an answer or a branch (made by this component): its table is the one around it */
    nested?: boolean;
    sel: Sel; speakers: SpeakerOption[]; sections: Section[];
    /** a narration event's script: the event's heading (lines may have their own) */
    headings?: string;
    /** the inspector, drawn under the selected row (narrow screens) */
    inline?: Snippet;
    /** what an empty top-level list says */
    empty?: string;
    /** the steps an edit adds to one of the game's conversations: "Continue at" can name a line of the game */
    game?: GameLines;
    /** the number of each line in the whole conversation (made here for a list on its own) */
    nums?: Map<string, number>;
    /** shown instead of a number on every line (the lines an edit adds to a game conversation: "+") */
    mark?: string;
    /** a "Continue at" row's section clicked: show that section */
    onjump?: (section: string) => void;
  } = $props();

  const numbers = $derived(nums ?? (mark ? undefined : lineNumbers([blocks])));
  const noOf = (b: Block) => (b.t === 'line' ? (numbers?.get(b.id) ?? mark) : '');

  function pick(id: string, opt = '') { sel.id = id; sel.opt = opt; }
  /** The row's text field takes the cursor (a line's words, an answer's button text), at its end. */
  function write(id: string, opt = '') {
    tick().then(() => {
      const f = document.querySelector<HTMLTextAreaElement | HTMLInputElement>(`[data-row="${id}${opt ? ':' + opt : ''}"] .w`);
      if (!f) return;
      f.focus();
      f.setSelectionRange(f.value.length, f.value.length);
    });
  }
  /** A row clicked: selected, and a line or an answer ready to write in. */
  function open(b: Block, opt = '') {
    const again = sel.id === b.id && sel.opt === opt;
    pick(b.id, opt);
    if (!again && (b.t === 'line' || opt)) write(b.id, opt);
  }
  // a new line from the inspector or the add row ("sel.focus" counts them) takes the cursor in its row
  let seenFocus = untrack(() => sel.focus);
  $effect(() => {
    const want = sel.focus;
    if (want === seenFocus) return;
    seenFocus = want;
    const b = blocks.find(x => x.id === sel.id);
    if (b?.t === 'line' && !sel.opt) write(b.id);
  });

  /** Who says the next line: in a talk between two people, the other one; else the same speaker. */
  function nextSpeaker(list: Block[], i: number): string {
    const cur = list[i]?.t === 'line' ? (list[i] as Extract<Block, { t: 'line' }>).speaker : '';
    for (let j = i - 1; j >= 0; j--) {
      const b = list[j];
      if (b.t !== 'line' || !b.speaker) continue;
      if (b.speaker !== cur) return b.speaker === 'Narrator' || cur === 'Narrator' ? cur : b.speaker;
    }
    return cur || inherit;
  }
  /** A new step at a place of a list; `inh`: who spoke last before that list. */
  function add(kind: Block['t'], list: Block[], at: number, inh: string) {
    const b = kind === 'line' ? newLine(speakerBefore(list, at, inh)) : kind === 'choice' ? newChoice() : kind === 'if' ? newIf()
      : kind === 'set' ? newSet() : kind === 'goto' ? newGoto(sections[0]?.id ?? '') : newEnd();
    list.splice(at, 0, b);
    sel.id = b.id; sel.opt = ''; sel.focus++;
    if (kind === 'line') write(b.id);
  }
  /** The step copied or cut (in the inspector), put in at a place. */
  function paste(list: Block[], at: number) {
    const b = take();
    if (!b) return;
    list.splice(at, 0, b);
    sel.id = b.id; sel.opt = '';
  }
  /** A new option of a choice, its text ready to write. */
  function addOption(c: Extract<Block, { t: 'choice' }>, at: number) {
    const o = newOption();
    c.options.splice(at, 0, o);
    pick(c.id, o.id);
    write(c.id, o.id);
  }
  /** Whether the step itself is selected (for an "only if", any of its chain), so the add bar shows under all of it. */
  const picked = (b: Block) => !sel.opt && (b.t === 'if' ? chainOf(b).some(x => x.id === sel.id) : b.id === sel.id);
  const lastPicked = $derived(blocks.length > 0 && picked(blocks[blocks.length - 1]));
  const sectionName = (id: string) => sections.find(s => s.id === id)?.name || (id ? 'A section that is gone' : 'No section picked');
  const ifActive = (b: Extract<Block, { t: 'if' }>) => sel.id === b.id || holds(b.then, sel.id) || holds(b.else, sel.id);

  // writing in a line's row: Enter starts the next line, Backspace in an empty line deletes it, Esc is done
  function lineKeys(e: KeyboardEvent, i: number) {
    if (e.isComposing) return;
    const b = blocks[i];
    const f = e.target as HTMLTextAreaElement;
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const nb = newLine(nextSpeaker(blocks, i));
      blocks.splice(i + 1, 0, nb);
      pick(nb.id);
      write(nb.id);
    } else if (e.key === 'Backspace' && b.t === 'line' && !b.text && f.selectionStart === 0 && f.selectionEnd === 0 && blocks.length > 1) {
      e.preventDefault();
      blocks.splice(i, 1);
      const prev = blocks[i - 1] ?? blocks[i];
      pick(prev.id);
      if (prev.t === 'line') write(prev.id);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      (f.closest('[data-row]') as HTMLElement | null)?.focus();
    }
  }
  // writing an answer's button text in its row: Enter adds the next answer, Backspace in an empty one (with nothing
  // under it) deletes it
  function optKeys(e: KeyboardEvent, c: Extract<Block, { t: 'choice' }>, k: number) {
    if (e.isComposing) return;
    const o = c.options[k];
    const f = e.target as HTMLInputElement;
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      addOption(c, k + 1);
    } else if (e.key === 'Backspace' && !o.menu && !o.body.length && f.selectionStart === 0 && c.options.length > 1) {
      e.preventDefault();
      c.options.splice(k, 1);
      const prev = c.options[k - 1] ?? c.options[k];
      pick(c.id, prev.id);
      write(c.id, prev.id);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      (f.closest('[data-row]') as HTMLElement | null)?.focus();
    }
  }
  const rowsFor = (t: string) => Math.max(1, t.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 70)), 0));

  // the arrow keys move the selection through the rows (the whole table, from its top list); Enter on a row writes in it
  let root = $state<HTMLDivElement>();
  // the outermost table takes the drags of all its rows
  $effect(() => { if (root && !nested) return register(root, () => ({ blocks, sections, depth })); });
  function key(e: KeyboardEvent) {
    if (depth > 0) return;
    const t = e.target as HTMLElement;
    if (!t?.matches?.('[data-row]')) return;
    if (e.key === 'Enter' && !e.altKey && !e.ctrlKey && !e.metaKey && t.querySelector('.w')) { e.preventDefault(); write(sel.id, sel.opt); return; }
    if (e.altKey || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    const rows = flat(blocks);
    const at = rows.findIndex(r => r.id === sel.id && r.opt === sel.opt);
    const next = rows[Math.max(0, Math.min(rows.length - 1, at < 0 ? 0 : at + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (!next) return;
    pick(next.id, next.opt);
    tick().then(() => root?.querySelector<HTMLElement>(`[data-row="${next.id}${next.opt ? ':' + next.opt : ''}"]`)?.focus());
  }
</script>

<!-- adds a step at a place of a list, which is where the bar stands -->
{#snippet bar(list: Block[], at: number, d: number, inh: string, label = '', c?: Extract<Block, { t: 'choice' }>, k = 0)}
  <div class="addrow" class:inner={d > 0} style="--d: {d}" role="group" aria-label={label || 'Add right under this'}>
    {#if label && (label !== 'At the end' || sel.id)}<span class="lbl">{label}</span>{/if}
    <button onclick={() => add('line', list, at, inh)}>+ Line</button>
    <button onclick={() => add('choice', list, at, inh)}>+ Choice</button>
    <button onclick={() => add('if', list, at, inh)}>+ Only if</button>
    <button onclick={() => add('set', list, at, inh)}>+ Change memory</button>
    {#if sections.length || d === 0 || game}<button onclick={() => add('goto', list, at, inh)}>+ Continue at</button>{/if}
    {#if d > 0}<button onclick={() => add('end', list, at, inh)}>+ End here</button>{/if}
    {#if clip.b}<button class="paste" onclick={() => paste(list, at)}>Paste {stepLabel(clip.b)}</button>{/if}
    {#if c}<button class="another" onclick={() => addOption(c, k)}>+ Another option</button>{/if}
  </div>
{/snippet}

<!-- an "only if" (or an "or if" of its chain), its steps under it -->
{#snippet ifRow(x: Extract<Block, { t: 'if' }>, label: string)}
  <button class="l k-if" class:sel={sel.id === x.id && !sel.opt} class:moving={drag.moving.has(x.id)} data-row={x.id} onclick={() => open(x)} aria-pressed={sel.id === x.id && !sel.opt}>
    <span class="no" title="Drag to move"></span><span class="kind">{label}</span><span class="tx">{ruleText(x.cond) || 'No test yet: the steps under it always play'}</span>
  </button>
  {#if inline && sel.id === x.id && !sel.opt}<div class="inl">{@render inline()}</div>{/if}
{/snippet}

<div class="tbl" class:top={depth === 0} bind:this={root} onkeydown={key} onpointerdown={nested ? undefined : e => press(e, root!, sel)} role="presentation" style="--d: {depth}">
  {#if depth === 0 && blocks.length === 0}<p class="empty">{empty || 'No lines yet. Add a line or a choice.'}</p>{/if}
  {#each blocks as b, i (b.id)}
    {@const on = sel.id === b.id && !sel.opt}
    {#if b.t === 'line' && on}
      {@const own = headings !== undefined && b.menu ? splitHeading(b.menu).filter(Boolean).join(' · ') : ''}
      <div class="l k-line sel writing" class:moving={drag.moving.has(b.id)} data-row={b.id} tabindex="-1" role="group" aria-label="Line {noOf(b)}">
        <span class="no" title="Drag to move">{noOf(b)}</span>
        <span class="sp"><Typeahead bind:value={b.speaker} options={speakers} placeholder="Who speaks?" /></span>
        <span class="tx">
          {#if own}<small class="hd">{own}</small>{/if}
          <textarea class="w" bind:value={b.text} rows={rowsFor(b.text)} onkeydown={e => lineKeys(e, i)} aria-label="What {speakerLabel(speakers, b.speaker) || 'they'} {headings !== undefined ? 'tell' : 'say'}"
            placeholder={headings !== undefined ? 'What happens, told as prose' : 'What do they say?'}></textarea>
          <small class="keys">Enter: next line · Shift+Enter: new paragraph · Esc: done</small>
        </span>
      </div>
    {:else}
      <button class="l k-{b.t}" class:sel={on} class:chain={b.t === 'if'} class:moving={drag.moving.has(b.id)} data-row={b.id} onclick={() => open(b)} aria-pressed={on}>
        <span class="no" title="Drag to move">{noOf(b)}</span>
        {#if b.t === 'line'}
          {@const own = headings !== undefined && b.menu ? splitHeading(b.menu).filter(Boolean).join(' · ') : ''}
          <span class="sp">{speakerLabel(speakers, b.speaker) || '—'}</span>
          <span class="tx">{#if own}<small class="hd">{own}</small>{/if}{#if b.text.trim()}{b.text}{:else}<i class="ph">Nothing written yet</i>{/if}</span>
        {:else if b.t === 'choice'}
          <span class="kind">The player chooses</span><span class="tx soft">{b.repeat ? 'a question menu: ' : ''}{b.options.length} option{b.options.length === 1 ? '' : 's'}{(b.game ?? []).length ? `, and ${b.game!.length} of the game’s` : ''}</span>
        {:else if b.t === 'if'}
          <span class="kind">Only if</span><span class="tx">{ruleText(b.cond) || 'No test yet: the steps under it always play'}</span>
        {:else if b.t === 'set'}
          {@const ct = changeText(b.code)}
          <span class="kind">Change</span><span class="tx fxrow" title={ct}>{ct || 'Nothing changes yet'}</span>
        {:else if b.t === 'goto'}
          <span class="kind">Continue at</span>
          {#if b.expect === undefined && onjump && sections.some(s => s.id === b.to)}
            <span class="tx"><span class="link" role="link" tabindex="-1" onclick={e => { e.stopPropagation(); onjump(b.to); }} onkeydown={() => {}}>{sectionName(b.to)} ↓</span></span>
          {:else}
            <span class="tx">{b.expect !== undefined ? `${game?.label(b.to) ?? 'A line of the game'}${(b.more ?? []).length ? `, and ${b.more!.length} more` : ''}` : sectionName(b.to)}</span>
          {/if}
        {:else}
          <span class="kind end">End</span><span class="tx soft">The conversation ends here</span>
        {/if}
      </button>
    {/if}
    {#if on && b.t !== 'choice' && b.t !== 'if'}{@render bar(blocks, i + 1, depth, inherit)}{/if}
    {#if inline && on}<div class="inl">{@render inline()}</div>{/if}

    {#if b.t === 'choice'}
      {#each b.options as o, k (o.id)}
        {@const oon = sel.id === b.id && sel.opt === o.id}
        {@const fx = changeText(o.effects)}
        {#if oon}
          <div class="l opt sel writing" class:moving={drag.moving.has(`${b.id}:${o.id}`)} data-row="{b.id}:{o.id}" tabindex="-1" role="group" aria-label="Option {LETTER(k)}">
            <span class="no" title="Drag to move"></span><span class="sp">{LETTER(k)}</span>
            <span class="tx"><input class="w" bind:value={o.menu} onkeydown={e => optKeys(e, b, k)} placeholder="What the player can choose" aria-label="Option {LETTER(k)}: what the player can choose" />
              <small class="keys">Enter: another option · Esc: done</small></span>
            <span class="fx">{fx}</span>
          </div>
        {:else}
          <button class="l opt" class:moving={drag.moving.has(`${b.id}:${o.id}`)} data-row="{b.id}:{o.id}" onclick={() => open(b, o.id)} aria-pressed={false}>
            <span class="no" title="Drag to move"></span><span class="sp">{LETTER(k)}</span>
            <span class="tx">{#if o.menu.trim()}{o.menu}{:else}<i class="ph">Option not written yet</i>{/if}{#if o.cond.trim()}<small class="tag">only if {ruleText(o.cond)}</small>{/if}{#if o.once}<small class="tag">only once</small>{/if}{#if b.repeat && o.leave}<small class="tag">leaves</small>{/if}</span>
            <span class="fx" title={fx}>{fx}</span>
          </button>
        {/if}
        {#if oon}{@render bar(o.body, 0, depth + 1, speakerBefore(blocks, i, inherit), 'If picked, then', b, k + 1)}{/if}
        {#if inline && oon}<div class="inl">{@render inline()}</div>{/if}
        {#if o.body.length}
          <Self bind:blocks={o.body} depth={depth + 1} inherit={speakerBefore(blocks, i, inherit)} nested {sel} {speakers} {sections} {headings} {inline} {game} nums={numbers} {mark} {onjump} />
        {/if}
      {/each}
    {:else if b.t === 'if'}
      {@const chain = chainOf(b)}
      {@const last = chain[chain.length - 1]}
      {#each chain as x, ci (x.id)}
        {#if ci > 0}{@render ifRow(x, 'Or if')}{/if}
        {#if (sel.id === x.id && !sel.opt) || (!x.then.length && ifActive(x))}{@render bar(x.then, 0, depth + 1, speakerBefore(blocks, i, inherit), 'If it is true')}{/if}
        {#if x.then.length}
          <Self bind:blocks={x.then} depth={depth + 1} inherit={speakerBefore(blocks, i, inherit)} nested {sel} {speakers} {sections} {headings} {inline} {game} nums={numbers} {mark} {onjump} />
        {:else if !ifActive(x)}
          <p class="nothing" style="--d: {depth + 1}">Nothing happens</p>
        {/if}
      {/each}
      {#if last.else.length || ifActive(last)}
        <div class="lab" data-lab="else:{last.id}" style="--d: {depth}">Otherwise</div>
        {#if (sel.id === last.id && !sel.opt) || !last.else.length}{@render bar(last.else, 0, depth + 1, speakerBefore(blocks, i, inherit), 'If it isn’t')}{/if}
        <Self bind:blocks={last.else} depth={depth + 1} inherit={speakerBefore(blocks, i, inherit)} nested {sel} {speakers} {sections} {headings} {inline} {game} nums={numbers} {mark} {onjump} />
      {:else if drag.slots}
        <!-- only while a step is dragged, so it can go there -->
        <div class="lab slot" data-lab="else:{last.id}" style="--d: {depth}">Otherwise<small>nothing yet</small></div>
      {/if}
    {/if}
    {#if b.t === 'choice' && picked(b)}{@render bar(blocks, i + 1, depth, inherit, 'After the choice', b, b.options.length)}{:else if b.t === 'if' && picked(b)}{@render bar(blocks, i + 1, depth, inherit, 'After the test')}{/if}
  {/each}
  {#if !nested && !lastPicked}{@render bar(blocks, blocks.length, depth, inherit, 'At the end')}{/if}
</div>
{#if !nested && drag.on && drag.table === root}<DragLayer />{/if}

<style>
  .tbl { display: flex; flex-direction: column; }
  .tbl.top { padding: 6px 0 10px; }
  .empty { margin: 14px 24px 6px 56px; color: var(--muted); }
  .l {
    all: unset; box-sizing: border-box; display: grid; grid-template-columns: 56px minmax(0, calc(150px + var(--d) * 18px)) minmax(0, 1fr); align-items: baseline;
    padding: 6px 24px 6px 0; border-left: 2px solid transparent; cursor: pointer; line-height: 1.45;
  }
  .l:hover { background: var(--hover); }
  .l:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  .l.sel { background: var(--accent-soft); border-left-color: var(--accent); }
  .l.moving { opacity: .4; }
  /* the number column is the row's handle: its dots are faint until the pointer is on the row */
  .no { position: relative; cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; align-self: stretch; min-height: 1.45em; }
  .no::before { content: ''; position: absolute; left: 8px; top: .3em; width: 8px; height: 13px; opacity: .35;
    background: radial-gradient(circle, var(--muted) 1.2px, transparent 1.5px) 0 0 / 4px 4.4px; }
  .writing .no::before { top: calc(.3em + 7px); }
  .l:hover .no::before, .l.sel .no::before { opacity: 1; }
  @media (pointer: coarse) { .no::before { opacity: .7; left: 4px; } }
  .l.writing { cursor: default; align-items: start; padding-top: 4px; padding-bottom: 4px; }
  .l.writing:hover { background: var(--accent-soft); }
  .writing .no { padding-top: 7px; }
  .writing .sp { font-weight: 400; }
  .writing .tx { display: flex; flex-direction: column; gap: 2px; }
  .w { width: 100%; box-sizing: border-box; font: inherit; line-height: 1.45; resize: vertical; background: var(--bg); }
  textarea.w { min-height: 0; }
  .keys { color: var(--muted); font-size: .82rem; }
  @media (pointer: coarse) { .keys { display: none; } }
  .no { text-align: right; padding-right: 14px; color: var(--faint); font-size: .88rem; font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sp, .kind { padding-left: calc(var(--d) * 18px); padding-right: 12px; font-weight: 500; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .writing .sp { overflow: visible; white-space: normal; }
  .kind { color: var(--accent-2); }
  .k-if .kind { color: var(--k-if); }
  .k-set .kind, .k-goto .kind { color: var(--muted); font-weight: 400; }
  .k-set .tx { color: var(--text-2); font-size: .93rem; }
  .fxrow { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; white-space: normal; }
  .kind.end { color: var(--bad); }
  .tx { color: var(--text); min-width: 0; overflow-wrap: anywhere; white-space: pre-line; }
  .tx.soft, .ph { color: var(--muted); }
  .ph { font-style: normal; }
  .link { color: var(--accent-2); text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
  .hd { display: block; font-size: .85rem; color: var(--muted); text-transform: uppercase; letter-spacing: .03em; }
  .l.opt { grid-template-columns: 56px minmax(0, calc(150px + var(--d) * 18px)) minmax(0, 1fr) auto; }
  .opt .sp { padding-left: calc(var(--d) * 18px + 16px); color: var(--muted); }
  .fx { color: var(--muted); font-size: .93rem; padding-left: 16px; text-align: right; max-width: 18rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tag { margin-left: 8px; font-size: .85rem; color: var(--muted); white-space: normal; }
  .lab { padding: 3px 24px 3px calc(56px + var(--d) * 18px); font-weight: 500; color: var(--k-if); }
  .lab.slot { opacity: .75; } .lab.slot small { margin-left: 10px; color: var(--muted); font-weight: 400; font-size: .93rem; }
  .nothing { margin: 0; padding: 2px 24px 4px calc(56px + var(--d) * 18px + 150px); color: var(--muted); font-size: .93rem; }
  .addrow { display: flex; flex-wrap: wrap; gap: 2px; padding: 8px 24px 4px calc(56px + var(--d) * 18px - 8px); }
  .addrow.inner { padding: 2px 24px 6px calc(56px + var(--d) * 18px + 8px); }
  .addrow button { min-height: 0; height: 26px; padding: 0 8px; border: none; background: transparent; color: var(--muted); font-weight: 400; border-radius: 5px; }
  .addrow button:hover:not(:disabled) { background: var(--hover); color: var(--text); }
  .addrow .lbl { align-self: center; padding: 0 6px 0 8px; color: var(--text-2); font-size: .9rem; }
  .addrow button.paste { color: var(--accent-2); }
  .inl { margin: 0 12px 8px 12px; border: 1px solid var(--line); border-top: 2px solid var(--accent); border-radius: 0 0 6px 6px; background: var(--surface); }
  @media (max-width: 700px) {
    .l, .l.opt { grid-template-columns: 44px minmax(0, 1fr); padding-right: 12px; }
    .no { padding-right: 6px; }
    .no::before { left: 1px; }
    .sp, .kind { padding-left: calc(var(--d) * 12px); }
    .opt .sp { padding-left: calc(var(--d) * 12px + 12px); }
    .tx, .fx { grid-column: 2; padding-left: calc(var(--d) * 12px); }
    .opt .tx, .opt .fx { padding-left: calc(var(--d) * 12px + 12px); }
    .writing .sp { margin-bottom: 4px; }
    .fx { text-align: left; max-width: none; white-space: normal; }
    .lab { padding-left: calc(46px + var(--d) * 12px); }
    .nothing { padding-left: calc(46px + var(--d) * 12px + 12px); }
    .addrow { padding: 8px 12px 4px calc(46px + var(--d) * 12px - 8px); }
    .addrow.inner { padding-left: calc(46px + var(--d) * 12px); }
    .inl { margin: 0 6px 8px; }
  }
</style>
