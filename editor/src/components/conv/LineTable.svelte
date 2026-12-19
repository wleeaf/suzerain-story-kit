<script lang="ts">
  // A conversation's script as a numbered table: one row per line (who speaks, what they say), a choice and its answers
  // (with what each answer changes), "only if" tests and their branches, changes, "continue at" and endings. Steps inside
  // an answer or a branch sit under it, indented. Clicking a row selects it; the inspector edits it (on a narrow screen
  // it opens under the row: `inline`). The arrow keys move through the rows. Each list ends with a row to add steps;
  // inside an answer or a branch, that row shows while it (or something in it) is selected. With a step copied or cut in
  // the inspector, it can be pasted there too.
  import Self from './LineTable.svelte';
  import type { Snippet } from 'svelte';
  import { type Block, type GameLines, type Section, newLine, newChoice, newIf, newSet, newEnd, newGoto } from '../../lib/model.ts';
  import { LETTER, changeText, flat, holds, ruleText, speakerBefore, speakerLabel, stepLabel, type Sel, type SpeakerOption } from '../../lib/convtable.ts';
  import { clip, take } from '../../lib/clip.svelte.ts';
  import { splitHeading } from '../../lib/kinds.ts';

  let { blocks = $bindable(), depth = 0, prefix = '', inherit = '', active = true, sel, speakers, sections, headings = undefined, inline = undefined, empty = '', game = undefined }: {
    blocks: Block[]; depth?: number; prefix?: string; inherit?: string;
    /** whether this list's add row shows (a nested list: while its answer or branch is selected) */
    active?: boolean;
    sel: Sel; speakers: SpeakerOption[]; sections: Section[];
    /** a narration event's script: the event's heading (lines may have their own) */
    headings?: string;
    /** the inspector, drawn under the selected row (narrow screens) */
    inline?: Snippet;
    /** what an empty top-level list says */
    empty?: string;
    /** the steps an edit adds to one of the game's conversations: "Continue at" can name a line of the game */
    game?: GameLines;
  } = $props();

  function pick(id: string, opt = '') { sel.id = id; sel.opt = opt; }
  function add(kind: Block['t']) {
    const b = kind === 'line' ? newLine(speakerBefore(blocks, blocks.length, inherit)) : kind === 'choice' ? newChoice() : kind === 'if' ? newIf()
      : kind === 'set' ? newSet() : kind === 'goto' ? newGoto(sections[0]?.id ?? '') : newEnd();
    blocks.push(b);
    sel.id = b.id; sel.opt = ''; sel.focus++;
  }
  /** The step copied or cut (in the inspector), at the end of this list. */
  function paste() {
    const b = take();
    if (!b) return;
    blocks.push(b);
    sel.id = b.id; sel.opt = '';
  }
  const sectionName = (id: string) => sections.find(s => s.id === id)?.name || (id ? 'A section that is gone' : 'No section picked');
  const optActive = (bid: string, oid: string, body: Block[]) => (sel.id === bid && sel.opt === oid) || holds(body, sel.id);
  const ifActive = (b: Extract<Block, { t: 'if' }>) => sel.id === b.id || holds(b.then, sel.id) || holds(b.else, sel.id);

  // the arrow keys move the selection through the rows (the whole table, from its top list)
  let root = $state<HTMLDivElement>();
  function key(e: KeyboardEvent) {
    if (depth > 0 || e.altKey || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    if (!(e.target as HTMLElement)?.matches?.('[data-row]')) return;
    e.preventDefault();
    const rows = flat(blocks);
    const at = rows.findIndex(r => r.id === sel.id && r.opt === sel.opt);
    const next = rows[Math.max(0, Math.min(rows.length - 1, at < 0 ? 0 : at + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (!next) return;
    pick(next.id, next.opt);
    queueMicrotask(() => root?.querySelector<HTMLElement>(`[data-row="${next.id}${next.opt ? ':' + next.opt : ''}"]`)?.focus());
  }
</script>

<div class="tbl" class:top={depth === 0} bind:this={root} onkeydown={key} role="presentation" style="--d: {depth}">
  {#if depth === 0 && blocks.length === 0}<p class="empty">{empty || 'No lines yet. Add a line or a choice.'}</p>{/if}
  {#each blocks as b, i (b.id)}
    {@const num = `${prefix}${i + 1}`}
    <button class="l k-{b.t}" class:sel={sel.id === b.id && !sel.opt} data-row={b.id} onclick={() => pick(b.id)} aria-pressed={sel.id === b.id && !sel.opt}>
      <span class="no" title={num}>{num}</span>
      {#if b.t === 'line'}
        {@const own = headings !== undefined && b.menu ? splitHeading(b.menu).filter(Boolean).join(' · ') : ''}
        <span class="sp">{speakerLabel(speakers, b.speaker) || '—'}</span>
        <span class="tx">{#if own}<small class="hd">{own}</small>{/if}{#if b.text.trim()}{b.text}{:else}<i class="ph">Nothing written yet</i>{/if}</span>
      {:else if b.t === 'choice'}
        <span class="kind">Choice</span><span class="tx soft">{b.repeat ? 'Question menu, ' : ''}{b.options.length} option{b.options.length === 1 ? '' : 's'}{(b.game ?? []).length ? `, and ${b.game!.length} of the game’s` : ''}</span>
      {:else if b.t === 'if'}
        <span class="kind">Only if</span><span class="tx">{ruleText(b.cond) || 'No test yet: the steps under it always play'}</span>
      {:else if b.t === 'set'}
        <span class="kind">Change</span><span class="tx">{changeText(b.code) || 'Nothing changes yet'}</span>
      {:else if b.t === 'goto'}
        <span class="kind">Continue at</span><span class="tx">{b.expect !== undefined ? `${game?.label(b.to) ?? 'A line of the game'}${(b.more ?? []).length ? `, and ${b.more!.length} more` : ''}` : sectionName(b.to)}</span>
      {:else}
        <span class="kind end">End</span><span class="tx soft">The conversation ends here</span>
      {/if}
    </button>
    {#if inline && sel.id === b.id && !sel.opt}<div class="inl">{@render inline()}</div>{/if}

    {#if b.t === 'choice'}
      {#each b.options as o, k (o.id)}
        {@const on = optActive(b.id, o.id, o.body)}
        <button class="l opt" class:sel={sel.id === b.id && sel.opt === o.id} data-row="{b.id}:{o.id}" onclick={() => pick(b.id, o.id)} aria-pressed={sel.id === b.id && sel.opt === o.id}>
          <span class="no"></span><span class="sp">{LETTER(k)}</span>
          <span class="tx">{#if o.menu.trim()}{o.menu}{:else}<i class="ph">Option not written yet</i>{/if}{#if o.cond.trim()}<small class="tag">only if {ruleText(o.cond)}</small>{/if}{#if o.once}<small class="tag">only once</small>{/if}{#if b.repeat && o.leave}<small class="tag">leaves</small>{/if}</span>
          <span class="fx">{changeText(o.effects)}</span>
        </button>
        {#if inline && sel.id === b.id && sel.opt === o.id}<div class="inl">{@render inline()}</div>{/if}
        {#if o.body.length || on}
          <Self bind:blocks={o.body} depth={depth + 1} prefix="{num}{LETTER(k)}." inherit={speakerBefore(blocks, i, inherit)} active={on} {sel} {speakers} {sections} {headings} {inline} {game} />
        {/if}
      {/each}
    {:else if b.t === 'if'}
      {@const on = ifActive(b)}
      <div class="lab" style="--d: {depth}">Then</div>
      <Self bind:blocks={b.then} depth={depth + 1} prefix="{num}a." inherit={speakerBefore(blocks, i, inherit)} active={on} {sel} {speakers} {sections} {headings} {inline} {game} />
      {#if b.else.length || on}
        <div class="lab" style="--d: {depth}">Otherwise</div>
        <Self bind:blocks={b.else} depth={depth + 1} prefix="{num}b." inherit={speakerBefore(blocks, i, inherit)} active={on} {sel} {speakers} {sections} {headings} {inline} {game} />
      {/if}
    {/if}
  {/each}
  {#if active}
    <div class="addrow" class:inner={depth > 0} role="group" aria-label={depth ? 'Add a step here' : 'Add a step'}>
      <button onclick={() => add('line')}>+ Line</button>
      <button onclick={() => add('choice')}>+ Choice</button>
      <button onclick={() => add('if')}>+ Only if</button>
      <button onclick={() => add('set')}>+ Change memory</button>
      {#if sections.length || depth === 0 || game}<button onclick={() => add('goto')}>+ Continue at</button>{/if}
      {#if depth > 0}<button onclick={() => add('end')}>+ End here</button>{/if}
      {#if clip.b}<button class="paste" onclick={paste}>Paste {stepLabel(clip.b)}</button>{/if}
    </div>
  {/if}
</div>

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
  .no { text-align: right; padding-right: 14px; color: var(--faint); font-size: .88rem; font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sp, .kind { padding-left: calc(var(--d) * 18px); padding-right: 12px; font-weight: 500; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .kind { color: var(--accent-2); }
  .k-if .kind { color: var(--k-if); }
  .k-set .kind, .k-goto .kind { color: var(--text-2); }
  .kind.end { color: var(--bad); }
  .tx { color: var(--text); min-width: 0; overflow-wrap: anywhere; white-space: pre-line; }
  .tx.soft, .ph { color: var(--muted); }
  .ph { font-style: normal; }
  .hd { display: block; font-size: .85rem; color: var(--muted); text-transform: uppercase; letter-spacing: .03em; }
  .l.opt { grid-template-columns: 56px minmax(0, calc(150px + var(--d) * 18px)) minmax(0, 1fr) auto; }
  .opt .sp { padding-left: calc(var(--d) * 18px + 16px); color: var(--muted); }
  .fx { color: var(--muted); font-size: .93rem; padding-left: 16px; text-align: right; max-width: 18rem; }
  .tag { margin-left: 8px; font-size: .85rem; color: var(--muted); white-space: nowrap; }
  .lab { padding: 3px 24px 3px calc(56px + var(--d) * 18px + 16px); font-size: .88rem; font-weight: 500; color: var(--k-if); }
  .addrow { display: flex; flex-wrap: wrap; gap: 2px; padding: 8px 24px 4px calc(56px + var(--d) * 18px - 8px); }
  .addrow.inner { padding: 2px 24px 6px calc(56px + var(--d) * 18px + 8px); }
  .addrow button { min-height: 0; height: 26px; padding: 0 8px; border: none; background: transparent; color: var(--muted); font-weight: 400; border-radius: 5px; }
  .addrow button:hover:not(:disabled) { background: var(--hover); color: var(--text); }
  .addrow button.paste { color: var(--accent-2); }
  .inl { margin: 0 12px 8px 12px; border: 1px solid var(--line); border-top: 2px solid var(--accent); border-radius: 0 0 6px 6px; background: var(--surface); }
  @media (max-width: 700px) {
    .l, .l.opt { grid-template-columns: 40px minmax(0, 1fr); padding-right: 12px; }
    .no { padding-right: 10px; }
    .sp, .kind { padding-left: calc(var(--d) * 12px); }
    .opt .sp { padding-left: calc(var(--d) * 12px + 12px); }
    .tx, .fx { grid-column: 2; padding-left: calc(var(--d) * 12px); }
    .opt .tx, .opt .fx { padding-left: calc(var(--d) * 12px + 12px); }
    .fx { text-align: left; max-width: none; }
    .lab { padding-left: calc(40px + var(--d) * 12px + 12px); }
    .addrow { padding: 8px 12px 4px calc(40px + var(--d) * 12px - 8px); }
    .addrow.inner { padding-left: calc(40px + var(--d) * 12px); }
    .inl { margin: 0 6px 8px; }
  }
</style>
