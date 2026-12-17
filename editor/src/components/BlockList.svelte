<script lang="ts">
  // The script of a conversation: lines, choices, "only if" branches, memory changes and an ending.
  import { modCharacters } from '../lib/ids.ts';
  import BlockList from './BlockList.svelte';
  import RuleEditor from './RuleEditor.svelte';
  import ChangeEditor from './ChangeEditor.svelte';
  import Typeahead from './Typeahead.svelte';
  import { type Block, type Section, type GameLines, newLine, newChoice, newIf, newSet, newEnd, newGoto, newOption, newSection } from '../lib/model.ts';
  import { app } from '../lib/state.svelte.ts';
  import { flip } from 'svelte/animate';
  import { untrack } from 'svelte';
  import { ms } from '../lib/motion.ts';
  import { joinHeading, splitHeading } from '../lib/kinds.ts';
  import { storyName } from '../lib/gameindex.ts';

  let { blocks = $bindable(), depth = 0, inherit = '', prefix = '', sections = undefined, game = undefined, headings = undefined }:
    { blocks: Block[]; depth?: number; inherit?: string; prefix?: string; sections?: Section[]; game?: GameLines;
      /** A narration event's script: each line may have a heading of its own (else the event's, given here). */
      headings?: string } = $props();
  /** "Continue at" a new section: it is added to the conversation's sections, named after its number. */
  function newSectionFor(b: Extract<Block, { t: 'goto' }>) {
    if (!sections) return;
    let n = sections.length + 1;
    while (sections.some(s => s.name === `Section ${n}`)) n++;
    const s = newSection(`Section ${n}`, [newLine(inherit)]);
    sections.push(s);
    b.to = s.id;
  }
  function pickGame(b: Extract<Block, { t: 'goto' }>) { game?.pick((id, expect) => { b.to = id; b.expect = expect; }); }
  /** Another line of the game beside the first ("Continue at" several: the game picks among them, a menu for options). */
  function pickMore(b: Extract<Block, { t: 'goto' }>) { game?.pick((id, expect) => { if (id !== b.to && !(b.more ?? []).some(m => m.id === id)) b.more = [...(b.more ?? []), { id, expect }]; }); }
  /** An option of the game that joins a menu of the edit. */
  function pickGameOption(b: Extract<Block, { t: 'choice' }>) { game?.pick((id, expect) => { if (!(b.game ?? []).some(m => m.id === id)) b.game = [...(b.game ?? []), { id, expect }]; }); }

  const speakers = $derived.by(() => {
    const ix = app.index;
    if (!ix) return [];
    const pack = app.mod.pack;
    const rank = (c: any) => (c.mine ? -1 : c.packs?.includes(pack) ? 0 : c.name === 'Narrator' ? 1 : 2);
    const all = [...(ix.entities.CharacterData ?? []), ...modCharacters(app.mod)];
    const story = 'This story';
    const storyOf = (c: any) => rank(c) === 2 ? (c.packs ?? []).map((p: string) => storyName(ix, p)) : [story];
    const me = all.filter(c => c.player && c.packs?.includes(pack) && !/italic/i.test(c.name))
      .map(c => ({ value: c.name, label: 'You (the player character)', detail: 'The person the player plays', common: true, groups: { Story: [story] } }));
    return [...me, ...[...all].filter(c => !c.player)
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
      .map(c => ({ value: c.name, label: c.title && c.title !== c.name ? c.title : c.name, common: rank(c) === 1 || rank(c) === -1, groups: { Story: storyOf(c) },
        detail: [c.mine ? 'Your character' : '', c.characterTitle && c.characterTitle !== '-' ? c.characterTitle : '', rank(c) === 2 ? `from ${storyOf(c).join(', ')}` : ''].filter(Boolean).join(' · ') }))];
  });

  /** The player character's name (a narration line by the player shows no heading). */
  const mine = $derived(speakers.find(s => s.label === 'You (the player character)')?.value ?? '');

  /** The speaker of the last line above position i (new lines start with it). */
  function speakerBefore(i: number): string {
    for (let j = i - 1; j >= 0; j--) { const b = blocks[j]; if (b.t === 'line' && b.speaker) return b.speaker; }
    return inherit;
  }

  function add(kind: string) {
    const at = blocks.length;
    const b = kind === 'line' ? newLine(speakerBefore(at)) : kind === 'choice' ? newChoice() : kind === 'if' ? newIf() : kind === 'set' ? newSet()
      : kind === 'goto' ? newGoto(sections?.[0]?.id ?? '') : newEnd();
    blocks.push(b);
  }
  function move(i: number, d: number) {
    const j = i + d;
    if (j < 0 || j >= blocks.length) return;
    [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
  }
  function remove(i: number) {
    const b = blocks[i];
    const big = (b.t === 'choice' && b.options.some(o => o.body.length || o.menu)) || (b.t === 'if' && (b.then.length || b.else.length));
    if (big && !confirm('Delete this step and everything inside it?')) return;
    blocks.splice(i, 1);
  }
  function removeOption(b: Extract<Block, { t: 'choice' }>, oi: number) {
    if (b.options[oi].body.length && !confirm('Delete this option and everything inside it?')) return;
    b.options.splice(oi, 1);
  }
  const NAMES: Record<string, string> = { line: 'Line', choice: 'Choice', if: 'Only if', set: 'Change memory', end: 'End', goto: 'Continue at' };

  // Presentation only: a coloured initial for each speaker, so lines are easy to tell apart at a glance.
  const HUES = ['#a3322a', '#2f4f9a', '#1f6b40', '#9a6408', '#5d3a8b', '#16625b', '#7a4a2a', '#4b5a1e'];
  const LETTER = (k: number) => String.fromCharCode(65 + (k % 26));
  /** Clause numbers: 1, 2 … at the top; 4A.1 inside option A of clause 4; 5a.1 / 5b.1 inside "then" and "otherwise". */
  const num = (i: number) => `${prefix}${i + 1}`;
  function initials(n: string) {
    const w = n.replace(/[_.]/g, ' ').split(/\s+/).filter(x => /^[A-Za-z]/.test(x));
    return w.length ? (w[0][0] + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase() : '?';
  }
  function hue(n: string) { let h = 0; for (const c of n) h = (h * 31 + c.charCodeAt(0)) >>> 0; return HUES[h % HUES.length]; }
</script>

{#snippet icon(kind: string)}
  <svg viewBox="0 0 20 20" aria-hidden="true">
    {#if kind === 'line'}<path d="M3.5 4.5h13a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H9l-4 3v-3H3.5a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" />
    {:else if kind === 'choice'}<rect x="2.5" y="3" width="5" height="5" fill="none" stroke="currentColor" stroke-width="1.6" /><rect x="2.5" y="12" width="5" height="5" fill="none" stroke="currentColor" stroke-width="1.6" /><path d="M3.6 13.2l2.8 2.6M6.4 13.2l-2.8 2.6" stroke="currentColor" stroke-width="1.4" /><path d="M10 5.5h7.5M10 14.5h7.5" stroke="currentColor" stroke-width="1.7" />
    {:else if kind === 'if'}<path d="M10 2.5 17.5 10 10 17.5 2.5 10z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" /><path d="M8.3 8.2a1.8 1.8 0 1 1 2.4 1.7c-.5.2-.7.6-.7 1.1v.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /><circle cx="10" cy="13.4" r=".95" fill="currentColor" />
    {:else if kind === 'set'}<path d="M13.5 3.5l3 3-9 9H4.5v-3z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" /><path d="M11.5 5.5l3 3" stroke="currentColor" stroke-width="1.7" />
    {:else if kind === 'goto'}<path d="M3 15.5V9a3.5 3.5 0 0 1 3.5-3.5h9" fill="none" stroke="currentColor" stroke-width="1.7" /><path d="M12.5 2.5l3.5 3-3.5 3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" />
    {:else}<rect x="4.5" y="4.5" width="11" height="11" fill="currentColor" />{/if}
  </svg>
{/snippet}

<div class="list" class:nested={depth > 0}>
  {#if depth === 0 && blocks.length === 0}
    <div class="empty">
      <span class="quill" aria-hidden="true">§</span>
      <p>The page is blank. Start with a line or a choice below.</p>
    </div>
  {/if}
  {#each blocks as b, i (b.id)}
    <div class="block k-{b.t}" animate:flip={{ duration: ms(240) }}>
      <div class="head">
        <span class="band">
          <span class="sec" aria-hidden="true">§ {num(i)}</span>
          <span class="tag"><span class="tico">{@render icon(b.t)}</span>{NAMES[b.t]}{#if b.t === 'choice' && b.options.length}<span class="opts" aria-hidden="true">: options {b.options.map((_, k) => LETTER(k)).join(', ')}</span>{/if}</span>
        </span>
        <span class="rule" aria-hidden="true"></span>
        <span class="tools">
          <button class="ghost small" title="Move up" aria-label="Move up" onclick={() => move(i, -1)} disabled={i === 0}>↑</button>
          <button class="ghost small" title="Move down" aria-label="Move down" onclick={() => move(i, 1)} disabled={i === blocks.length - 1}>↓</button>
          <button class="ghost small del" title="Delete" onclick={() => remove(i)}>Delete</button>
        </span>
      </div>

      {#if b.t === 'line'}
        <div class="line">
          <div class="who box">
            <span class="cap" aria-hidden="true">a · Speaker</span>
            <span class="ava" class:narr={b.speaker === 'Narrator'} style="--c: {hue(b.speaker || '?')}" aria-hidden="true">{b.speaker ? (b.speaker === 'Narrator' ? '¶' : initials(b.speaker)) : '?'}</span>
            <div class="pick"><Typeahead bind:value={b.speaker} options={speakers} placeholder="Who speaks?" /></div>
          </div>
          <div class="said box">
            <span class="cap" aria-hidden="true">b · Words spoken</span>
            <textarea class="say" bind:value={b.text} rows={Math.max(2, Math.ceil(b.text.length / 58))} placeholder={headings !== undefined ? 'What happens, told as prose' : 'What do they say?'}></textarea>
          </div>
          {#if headings !== undefined && b.speaker !== mine}
            {@const [hp, hs] = splitHeading(b.menu ?? '')}
            {@const [dp, ds] = splitHeading(headings)}
            <div class="heading box">
              <span class="cap" aria-hidden="true">c · Heading of this line</span>
              <input value={hp} oninput={e => (b.menu = joinHeading((e.target as HTMLInputElement).value, hs) || undefined)} placeholder={dp || 'Place'} aria-label="Heading: place" />
              <input value={hs} oninput={e => (b.menu = joinHeading(hp, (e.target as HTMLInputElement).value) || undefined)} placeholder={ds || 'Second line'} aria-label="Heading: second line" />
              <small class="muted">Empty: the event’s heading. Set one when the scene moves somewhere else.</small>
            </div>
          {/if}
        </div>

      {:else if b.t === 'choice'}
        <label class="check repeat"><input type="checkbox" bind:checked={() => !!b.repeat, v => (b.repeat = v)} /> Come back to this menu after each answer (a question menu)</label>
        <div class="options">
          {#each b.options as o, oi (o.id)}
            <div class="option">
              <div class="opt-head">
                <span class="num" aria-hidden="true">{LETTER(oi)}</span>
                <input class="menu" bind:value={o.menu} placeholder="What the player can choose" aria-label="Option {LETTER(oi)}" />
                {#if o.once}<span class="pill">only once</span>{/if}
                {#if o.action}<span class="pill">action</span>{/if}
                {#if b.repeat && o.leave}<span class="pill red">leaves</span>{/if}
                <button class="ghost small x" title="Delete this option" aria-label="Delete this option" onclick={() => removeOption(b, oi)}>✕</button>
              </div>
              <!-- open at first when something is set; after that the writer opens and closes it -->
              <details class="more" open={untrack(() => !!(o.text || o.cond || o.effects))}>
                <summary>More options</summary>
                <div class="more-body">
                  <label class="box"><span>Your character says</span>
                    <textarea bind:value={o.text} rows="2" placeholder="Leave empty to use the option text"></textarea></label>
                  <div class="field"><span>Show this option only if</span><RuleEditor bind:value={o.cond} empty="Always shown" /></div>
                  <div class="field"><span>When picked, change memory</span><ChangeEditor bind:value={o.effects} /></div>
                  <label class="check"><input type="checkbox" bind:checked={() => !!o.action, v => (o.action = v)} /> An action, not words: shown in italics, like “Say nothing.”</label>
                  <label class="check"><input type="checkbox" bind:checked={() => !!o.once, v => (o.once = v)} /> Only once: hide it after it has been picked</label>
                  {#if b.repeat}<label class="check"><input type="checkbox" bind:checked={() => !!o.leave, v => (o.leave = v)} /> Leaves the menu and goes on with the conversation</label>{/if}
                </div>
              </details>
              <div class="then picked"><span class="subno" aria-hidden="true">{num(i)}{LETTER(oi)}</span>If picked:</div>
              <div class="branch b-opt"><BlockList bind:blocks={o.body} depth={depth + 1} inherit={speakerBefore(i)} prefix="{num(i)}{LETTER(oi)}." {sections} {game} {headings} /></div>
            </div>
          {/each}
        </div>
        {#if game}
          <div class="gameopts">
            {#each b.game ?? [] as g, gi (g.id)}<span class="target">The game’s option: {game.label(g.id)} <button class="ghost small" aria-label="Remove" onclick={() => b.game!.splice(gi, 1)}>✕</button></span>{/each}
            <button class="ghost small" onclick={() => pickGameOption(b)}>+ An option of the game’s</button>
            {#if (b.game ?? []).length}<small class="note">The game’s options are offered after yours, with their own rules, and go on as the game has them.</small>{/if}
          </div>
        {/if}
        <button class="small addopt" onclick={() => b.options.push(newOption())}>+ Add an option</button>
        <p class="note">{b.repeat ? 'After each answer, the player comes back to this menu. An option that leaves goes on to the steps below.' : 'After any option, the conversation goes on with the steps below this choice.'}</p>

      {:else if b.t === 'if'}
        <div class="test"><span class="cap" aria-hidden="true">Test</span><RuleEditor bind:value={b.cond} empty="Add a test: the steps below play only when it is true" /></div>
        <div class="then yes"><span class="subno" aria-hidden="true">{num(i)}(a)</span>Then:</div>
        <div class="branch b-yes"><BlockList bind:blocks={b.then} depth={depth + 1} inherit={speakerBefore(i)} prefix="{num(i)}a." {sections} {game} {headings} /></div>
        <div class="then no"><span class="subno" aria-hidden="true">{num(i)}(b)</span>Otherwise:</div>
        <div class="branch b-no"><BlockList bind:blocks={b.else} depth={depth + 1} inherit={speakerBefore(i)} prefix="{num(i)}b." {sections} {game} {headings} /></div>

      {:else if b.t === 'set'}
        <ChangeEditor bind:value={b.code} />

      {:else if b.t === 'goto'}
        <div class="goto">
          <span class="cap" aria-hidden="true">Goes on at</span>
          <select aria-label="The section it continues at" value={b.to} onchange={e => { const v = (e.target as HTMLSelectElement).value; if (v === '$new') newSectionFor(b); else if (v === '$game') pickGame(b); else { b.to = v; delete b.expect; } }}>
            <option value="" disabled>Pick a section…</option>
            {#each sections ?? [] as s (s.id)}<option value={s.id}>{s.name || 'Unnamed section'}</option>{/each}
            {#if b.expect !== undefined}<option value={b.to}>{game?.label(b.to) ?? 'A line of the game'}</option>{/if}
            {#if sections}<option value="$new">+ A new section</option>{/if}
            {#if game}<option value="$game">A line of the game’s script…</option>{/if}
          </select>
        </div>
        {#if b.expect !== undefined && game}
          <div class="gameopts">
            {#each b.more ?? [] as m, mi (m.id)}<span class="target">and {game.label(m.id)} <button class="ghost small" aria-label="Remove" onclick={() => b.more!.splice(mi, 1)}>✕</button></span>{/each}
            <button class="ghost small" onclick={() => pickMore(b)}>+ Another line of the game beside it</button>
          </div>
        {/if}
        <p class="note">{b.expect !== undefined ? ((b.more ?? []).length ? 'The conversation goes on at these lines of the game, as the game itself would: a menu when they are options. It doesn’t come back here.' : 'The conversation goes on at that line of the game and doesn’t come back here.') : 'The conversation goes on in that section (written once, below the script) and doesn’t come back here.'}</p>

      {:else}
        <p class="note">The conversation ends here, even if more steps follow below.</p>
      {/if}
    </div>
  {/each}

  <div class="add" class:inner={depth > 0}>
    {#if depth === 0}<span class="addcap" aria-hidden="true">Add a clause</span>{/if}
    <button class="small a-line" onclick={() => add('line')}><span class="ai">{@render icon('line')}</span>+ Add a line</button>
    <button class="small a-choice" onclick={() => add('choice')}><span class="ai">{@render icon('choice')}</span>+ Add a choice</button>
    <button class="ghost small a-if" onclick={() => add('if')}><span class="ai">{@render icon('if')}</span>+ Only if…</button>
    <button class="ghost small a-set" onclick={() => add('set')}><span class="ai">{@render icon('set')}</span>+ Change memory</button>
    {#if sections || game}<button class="ghost small a-goto" onclick={() => add('goto')}><span class="ai">{@render icon('goto')}</span>+ Continue at…</button>{/if}
    {#if depth > 0}<button class="ghost small a-end" onclick={() => add('end')}><span class="ai">{@render icon('end')}</span>+ End here</button>{/if}
  </div>
</div>

<style>
  .list { display: flex; flex-direction: column; gap: .9rem; }
  .nested { gap: .7rem; }

  /* each clause type is printed in its own ink */
  .block { --k: var(--k-line); --k-soft: color-mix(in srgb, var(--k) 7%, transparent); }
  .k-choice { --k: var(--k-choice); }
  .k-if { --k: var(--k-if); }
  .k-set { --k: var(--k-set); }
  .k-end { --k: var(--k-end); }
  .k-goto { --k: var(--k-choice); }
  .gameopts { display: flex; flex-wrap: wrap; gap: .3rem .6rem; align-items: center; margin: .3rem 0; }
  .gameopts .target { font-family: var(--type); font-size: .85rem; }
  .goto { display: grid; grid-template-columns: auto minmax(0, 22rem); gap: .6rem; align-items: center; }
  .goto .cap { font: 700 .82rem/1 var(--caps); color: var(--k-choice); }

  .block {
    position: relative; background: color-mix(in srgb, var(--surface) 55%, transparent); border: 1px solid var(--rule); border-left: 3px solid var(--k);
    padding: 0 .85rem .85rem; transition: box-shadow .2s, border-color .2s, background-color .2s;
    animation: block-in .3s var(--ease) backwards;
  }
  @keyframes block-in { from { opacity: 0; transform: translateY(6px); } }
  .block:hover { background: color-mix(in srgb, var(--surface) 77%, transparent); }
  .block:focus-within { box-shadow: 0 0 0 1px var(--k), 0 10px 22px -16px #0006; background: color-mix(in srgb, var(--surface) 95%, transparent); }
  .nested .block { background: color-mix(in srgb, var(--surface) 66%, transparent); }

  /* the clause head: a coloured band with the clause number and type */
  .head { display: flex; align-items: stretch; gap: .6rem; margin: 0 -.85rem .75rem; min-height: 2rem; border-bottom: 1px solid var(--rule-2); }
  .band { display: inline-flex; align-items: stretch; background: var(--k); color: var(--on-fill); min-width: 0; overflow: hidden; }
  .sec { display: flex; align-items: center; padding: 0 .55rem 0 .5rem; font: 700 .9rem/1 var(--type); background: #00000026; white-space: nowrap; }
  .tag { display: inline-flex; align-items: center; gap: .4rem; padding: .1rem .7rem .05rem .5rem; font: 700 .86rem/1 var(--caps); white-space: nowrap; min-width: 0; overflow: hidden; }
  .opts { letter-spacing: .08em; opacity: .9; margin-left: -.4rem; }
  .tico { display: grid; place-items: center; }
  .tico svg { width: .95rem; height: .95rem; }
  .rule { flex: 1; }
  .tools { display: flex; align-items: center; gap: 0; opacity: .45; transition: opacity .15s; padding-right: .2rem; flex: none; }
  .block:hover > .head .tools, .block:focus-within > .head .tools { opacity: 1; }
  .tools button { padding: .15rem .45rem; font-size: .9rem; }
  .tools .del:hover:not(:disabled) { color: var(--bad); background: var(--bad-soft); }

  /* a line: two boxes, a speaker and the words spoken */
  .line { display: grid; grid-template-columns: minmax(11rem, 15rem) minmax(0, 1fr); }
  .line > .box { margin: 0 -1px 0 0; }
  .who { display: grid; grid-template-columns: 2.1rem minmax(0, 1fr); gap: .45rem; align-items: center; align-content: start; }
  .who .cap { grid-column: 1 / -1; }
  .line > .heading { grid-column: 1 / -1; display: grid; grid-template-columns: 1fr 1fr; gap: .4rem; margin-top: -1px; }
  .heading .cap, .heading small { grid-column: 1 / -1; }
  .pick { min-width: 0; }
  .pick :global(input) { border-color: transparent; background-color: transparent; padding-left: .1rem; font-weight: 700; }
  .pick :global(input:focus) { box-shadow: none; border-color: transparent; }
  .ava {
    --cc: color-mix(in srgb, var(--c), var(--text) var(--ink-lift)); /* a speaker's hue, lifted on a dark page */
    width: 2.1rem; height: 2.1rem; display: grid; place-items: center; margin-top: .05rem; border: 1.5px solid var(--cc); color: var(--cc); background: var(--surface);
    font: 800 .95rem/1 var(--caps); box-shadow: inset 0 0 0 2px var(--surface), inset 0 0 0 3px color-mix(in srgb, var(--cc) 35%, transparent);
  }
  .ava.narr { border-style: dashed; color: var(--muted); border-color: var(--muted); box-shadow: none; font-family: var(--body); }
  .say { font-size: 1.04rem; line-height: 1.55; border-color: transparent; background-color: transparent; padding: .1rem .15rem; }
  .say:focus { box-shadow: none; border-color: transparent; }

  /* a choice: options as a ballot */
  .check { display: flex; gap: .6rem; align-items: center; font-size: .94rem; margin: .2rem 0 .6rem; cursor: pointer; color: var(--text-2); }
  .check:hover { color: var(--text); }
  .repeat { display: inline-flex; padding: .35rem .7rem .35rem .5rem; border: 1px dashed var(--rule); background: color-mix(in srgb, var(--surface) 50%, transparent); }
  .options { display: flex; flex-direction: column; gap: .6rem; margin: .3rem 0 .6rem; }
  .option { border: 1px solid color-mix(in srgb, var(--k-choice) 35%, transparent); background: color-mix(in srgb, var(--k-choice) 4%, color-mix(in srgb, var(--surface) 69%, transparent)); padding: .55rem .65rem .65rem; }
  .opt-head { display: flex; gap: .5rem; align-items: center; }
  .num { flex: none; display: grid; place-items: center; width: 1.9rem; height: 1.9rem; border: 1.5px solid var(--k-choice); color: var(--k-choice); background: var(--surface); font: 800 1.05rem/1 var(--caps); }
  .menu { flex: 1; min-width: 0; border-width: 0 0 1.5px; border-color: color-mix(in srgb, var(--k-choice) 50%, transparent); background-color: transparent; font-weight: 700; }
  .menu:hover:not(:disabled) { background-color: color-mix(in srgb, var(--surface) 63%, transparent); }
  .x { padding: .3rem .5rem; color: var(--muted); }
  .x:hover:not(:disabled) { color: var(--bad); background: var(--bad-soft); text-decoration: none; }
  .more { margin: .45rem 0 0 2.4rem; }
  .more summary { display: inline-flex; align-items: center; color: var(--k-choice); font: 700 .92rem/1 var(--caps); padding: .3rem .45rem; margin-left: -.45rem; transition: background-color .15s; }
  .more summary:hover { background: color-mix(in srgb, var(--k-choice) 8%, transparent); }
  .more-body { margin-top: .4rem; background: color-mix(in srgb, var(--surface) 82%, transparent); border: 1px solid var(--rule-2); padding: .9rem .9rem .4rem; animation: open .22s var(--ease); display: flex; flex-direction: column; gap: .9rem; }
  .more-body > .box, .more-body > .field { margin: 0; }
  .more-body > .check { margin: 0; }
  @keyframes open { from { opacity: 0; transform: translateY(-4px); } }
  .addopt { margin-top: .1rem; color: var(--k-choice); border-color: color-mix(in srgb, var(--k-choice) 60%, transparent); border-style: dashed; }
  .addopt:hover:not(:disabled) { color: var(--k-choice); border-style: solid; }

  /* sub-clauses */
  .then { display: flex; align-items: center; gap: .5rem; margin: .75rem 0 .4rem; font: 700 .86rem/1 var(--caps); color: var(--text-2); }
  .subno { font: 700 .85rem/1 var(--type); letter-spacing: 0; text-transform: none; padding: .15rem .35rem; border: 1px solid currentColor; }
  .picked { margin-left: 2.4rem; color: var(--k-choice); }
  .yes { color: var(--good); }
  .no { color: var(--bad); }
  .branch { position: relative; padding-left: 1.1rem; margin-left: .5rem; border-left: 2px solid var(--rail, var(--rule)); }
  .branch::before { content: ""; position: absolute; left: -2px; top: 0; width: .6rem; border-top: 2px solid var(--rail, var(--rule)); }
  .branch::after { content: ""; position: absolute; left: -2px; bottom: 0; width: .6rem; border-bottom: 2px solid var(--rail, var(--rule)); }
  .b-opt { --rail: color-mix(in srgb, var(--k-choice) 45%, transparent); margin-left: 2.95rem; }
  .b-yes { --rail: color-mix(in srgb, var(--k-set) 45%, transparent); }
  .b-no { --rail: color-mix(in srgb, var(--k-end) 40%, transparent); }
  .test { position: relative; border: 1px solid color-mix(in srgb, var(--k-if) 50%, transparent); background: color-mix(in srgb, var(--warn-soft) 75%, transparent); padding: 1.4rem .7rem .6rem; }
  .test > .cap { position: absolute; left: .55rem; top: .35rem; font: 700 .82rem/1 var(--caps); color: var(--k-if); }

  .note { color: var(--muted); font-size: .9rem; margin: .5rem 0 0; font-style: italic; }
  .k-end .note { margin: 0; color: var(--k-end); font: italic 400 .98rem/1.4 var(--type); }
  .k-end { padding-bottom: .7rem; background: repeating-linear-gradient(-45deg, #0000 0 9px, color-mix(in srgb, var(--k-end) 4%, transparent) 9px 18px), color-mix(in srgb, var(--surface) 55%, transparent); }

  /* the add strip */
  .add {
    display: flex; flex-wrap: wrap; align-items: center; gap: .4rem; padding: .7rem .75rem; border: 1px dashed var(--rule); background: color-mix(in srgb, var(--surface) 40%, transparent);
    transition: border-color .2s, background-color .2s;
  }
  .add:hover, .add:focus-within { border-color: var(--form); background: color-mix(in srgb, var(--surface) 69%, transparent); }
  .addcap { font: 700 .82rem/1 var(--caps); color: var(--form); margin-right: .4rem; }
  .add button { gap: .4rem; }
  .ai { display: grid; place-items: center; width: 1.3rem; height: 1.3rem; color: var(--on-fill); background: var(--c); transition: transform .2s var(--ease); }
  .ai svg { width: .82rem; height: .82rem; }
  .add button:hover .ai { transform: rotate(-6deg) scale(1.08); }
  .a-line { --c: var(--k-line); } .a-goto { --c: var(--k-choice); } .a-choice { --c: var(--k-choice); } .a-if { --c: var(--k-if); } .a-set { --c: var(--k-set); } .a-end { --c: var(--k-end); }
  .add.inner { padding: .3rem; gap: .2rem; background: transparent; border-color: var(--rule-2); }
  .add.inner button { font-size: .9rem; padding: .2rem .5rem; }
  .add.inner:not(:hover):not(:focus-within) button:not(.a-line):not(.a-choice) { opacity: .75; }

  .empty { display: flex; align-items: center; gap: .9rem; padding: 1rem 1.1rem; border: 1px solid var(--rule); background: color-mix(in srgb, var(--surface) 55%, transparent); }
  .empty p { margin: 0; font: italic 400 1.05rem/1.4 var(--type); color: var(--text-2); }
  .quill { display: grid; place-items: center; width: 2.4rem; height: 2.4rem; border: 1.5px solid var(--form); color: var(--form); flex: none; font: 700 1.3rem/1 var(--type); }

  textarea { font-size: 1rem; }
  @media (max-width: 1240px) { .line { grid-template-columns: 1fr; } .line > .box { margin: 0 0 -1px; } }
  @media (max-width: 600px) {
    .b-opt, .picked, .more { margin-left: 0; } .branch { padding-left: .6rem; margin-left: .15rem; }
    .opts { display: none; }
    .head { gap: .3rem; }
    .tools button { padding: .15rem .35rem; }
  }
</style>
