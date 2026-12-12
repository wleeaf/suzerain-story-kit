<script lang="ts">
  // The script of a conversation: lines, choices, "only if" branches, memory changes and an ending.
  import BlockList from './BlockList.svelte';
  import RuleEditor from './RuleEditor.svelte';
  import ChangeEditor from './ChangeEditor.svelte';
  import Typeahead from './Typeahead.svelte';
  import { type Block, newLine, newChoice, newIf, newSet, newEnd, newOption } from '../lib/model.ts';
  import { app } from '../lib/state.svelte.ts';
  import { flip } from 'svelte/animate';
  import { ms } from '../lib/motion.ts';

  let { blocks = $bindable(), depth = 0, inherit = '' }: { blocks: Block[]; depth?: number; inherit?: string } = $props();

  const speakers = $derived.by(() => {
    const ix = app.index;
    if (!ix) return [];
    const pack = app.mod.pack;
    const rank = (c: any) => (c.packs?.includes(pack) ? 0 : c.name === 'Narrator' ? 1 : 2);
    const all = ix.entities.CharacterData ?? [];
    const me = all.filter(c => c.player && c.packs?.includes(pack) && !/italic/i.test(c.name))
      .map(c => ({ value: c.name, label: 'You (the player character)', detail: 'The person the player plays' }));
    return [...me, ...[...all].filter(c => !c.player)
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
      .map(c => ({ value: c.name, label: c.title && c.title !== c.name ? c.title : c.name,
        detail: [c.characterTitle && c.characterTitle !== '-' ? c.characterTitle : '', rank(c) === 2 ? `from ${c.packs?.map(p => p.replace('StoryPack_', '')).join(', ')}` : ''].filter(Boolean).join(' · ') }))];
  });

  /** The speaker of the last line above position i (new lines start with it). */
  function speakerBefore(i: number): string {
    for (let j = i - 1; j >= 0; j--) { const b = blocks[j]; if (b.t === 'line' && b.speaker) return b.speaker; }
    return inherit;
  }

  function add(kind: string) {
    const at = blocks.length;
    const b = kind === 'line' ? newLine(speakerBefore(at)) : kind === 'choice' ? newChoice() : kind === 'if' ? newIf() : kind === 'set' ? newSet() : newEnd();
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
  const NAMES: Record<string, string> = { line: 'Line', choice: 'Choice', if: 'Only if', set: 'Change memory', end: 'End' };

  // Presentation only: a coloured initial for each speaker, so lines are easy to tell apart at a glance.
  const HUES = ['#9a2a1e', '#24425f', '#2c6a43', '#a26f1c', '#5d3a6b', '#2f6670', '#7a4a2a', '#4b5a1e'];
  function initials(n: string) {
    const w = n.replace(/[_.]/g, ' ').split(/\s+/).filter(x => /^[A-Za-z]/.test(x));
    return w.length ? (w[0][0] + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase() : '?';
  }
  function hue(n: string) { let h = 0; for (const c of n) h = (h * 31 + c.charCodeAt(0)) >>> 0; return HUES[h % HUES.length]; }
</script>

{#snippet icon(kind: string)}
  <svg viewBox="0 0 20 20" aria-hidden="true">
    {#if kind === 'line'}<path d="M3.5 4.5h13a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H9l-4 3v-3H3.5a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
    {:else if kind === 'choice'}<path d="M4 10h4.5M8.5 10l4-4.5h4M8.5 10l4 4.5h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /><circle cx="3.5" cy="10" r="1.5" fill="currentColor" />
    {:else if kind === 'if'}<path d="M10 2.5 17.5 10 10 17.5 2.5 10z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" /><path d="M8.3 8.2a1.8 1.8 0 1 1 2.4 1.7c-.5.2-.7.6-.7 1.1v.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" /><circle cx="10" cy="13.4" r=".9" fill="currentColor" />
    {:else if kind === 'set'}<path d="M13.5 3.5l3 3-9 9H4.5v-3z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" /><path d="M11.5 5.5l3 3" stroke="currentColor" stroke-width="1.6" />
    {:else}<rect x="4.5" y="4.5" width="11" height="11" rx="1.5" fill="currentColor" />{/if}
  </svg>
{/snippet}

<div class="list" class:nested={depth > 0}>
  {#if depth === 0 && blocks.length === 0}
    <div class="empty">
      <span class="quill" aria-hidden="true">{@render icon('line')}</span>
      <p>The page is blank. Start with a line or a choice below.</p>
    </div>
  {/if}
  {#each blocks as b, i (b.id)}
    <div class="block k-{b.t}" animate:flip={{ duration: ms(240) }}>
      <div class="head">
        <span class="tag"><span class="tico">{@render icon(b.t)}</span>{NAMES[b.t]}</span>
        <span class="tools">
          <button class="ghost small" title="Move up" aria-label="Move up" onclick={() => move(i, -1)} disabled={i === 0}>↑</button>
          <button class="ghost small" title="Move down" aria-label="Move down" onclick={() => move(i, 1)} disabled={i === blocks.length - 1}>↓</button>
          <button class="ghost small del" title="Delete" onclick={() => remove(i)}>Delete</button>
        </span>
      </div>

      {#if b.t === 'line'}
        <div class="line">
          <div class="who">
            <span class="ava" class:narr={b.speaker === 'Narrator'} style="--c: {hue(b.speaker || '?')}" aria-hidden="true">{b.speaker ? (b.speaker === 'Narrator' ? '¶' : initials(b.speaker)) : '?'}</span>
            <div class="pick"><Typeahead bind:value={b.speaker} options={speakers} placeholder="Who speaks?" /></div>
          </div>
          <div class="bubble"><textarea class="say" bind:value={b.text} rows={Math.max(2, Math.ceil(b.text.length / 64))} placeholder="What do they say?"></textarea></div>
        </div>

      {:else if b.t === 'choice'}
        <label class="check repeat"><input type="checkbox" bind:checked={b.repeat} /> Come back to this menu after each answer (a question menu)</label>
        <div class="options">
          {#each b.options as o, oi (o.id)}
            <div class="option">
              <div class="opt-head">
                <span class="num">{oi + 1}</span>
                <input class="menu" bind:value={o.menu} placeholder="What the player can choose" />
                {#if o.once}<span class="pill">only once</span>{/if}
                {#if b.repeat && o.leave}<span class="pill red">leaves</span>{/if}
                <button class="ghost small x" title="Delete this option" aria-label="Delete this option" onclick={() => b.options.splice(oi, 1)}>✕</button>
              </div>
              <details class="more" open={!!(o.text || o.cond || o.effects)}>
                <summary>More options</summary>
                <div class="more-body">
                  <label class="field"><span>Your character says</span>
                    <textarea bind:value={o.text} rows="2" placeholder="Leave empty to use the option text"></textarea></label>
                  <div class="field"><span>Show this option only if</span><RuleEditor bind:value={o.cond} empty="Always shown" /></div>
                  <div class="field"><span>When picked, change memory</span><ChangeEditor bind:value={o.effects} /></div>
                  <label class="check"><input type="checkbox" bind:checked={o.once} /> Only once: hide it after it has been picked</label>
                  {#if b.repeat}<label class="check"><input type="checkbox" bind:checked={o.leave} /> Leaves the menu and goes on with the conversation</label>{/if}
                </div>
              </details>
              <div class="then picked">If picked:</div>
              <div class="branch b-opt"><BlockList bind:blocks={o.body} depth={depth + 1} inherit={speakerBefore(i)} /></div>
            </div>
          {/each}
        </div>
        <button class="small addopt" onclick={() => b.options.push(newOption())}>+ Add an option</button>
        <p class="note">{b.repeat ? 'After each answer, the player comes back to this menu. An option that leaves goes on to the steps below.' : 'After any option, the conversation goes on with the steps below this choice.'}</p>

      {:else if b.t === 'if'}
        <div class="test"><RuleEditor bind:value={b.cond} empty="Add a test: the steps below play only when it is true" /></div>
        <div class="then yes">Then:</div>
        <div class="branch b-yes"><BlockList bind:blocks={b.then} depth={depth + 1} inherit={speakerBefore(i)} /></div>
        <div class="then no">Otherwise:</div>
        <div class="branch b-no"><BlockList bind:blocks={b.else} depth={depth + 1} inherit={speakerBefore(i)} /></div>

      {:else if b.t === 'set'}
        <ChangeEditor bind:value={b.code} />

      {:else}
        <p class="note">The conversation ends here, even if more steps follow below.</p>
      {/if}
    </div>
  {/each}

  <div class="add" class:inner={depth > 0}>
    <button class="small a-line" onclick={() => add('line')}><span class="ai">{@render icon('line')}</span>+ Add a line</button>
    <button class="small a-choice" onclick={() => add('choice')}><span class="ai">{@render icon('choice')}</span>+ Add a choice</button>
    <button class="ghost small a-if" onclick={() => add('if')}><span class="ai">{@render icon('if')}</span>+ Only if…</button>
    <button class="ghost small a-set" onclick={() => add('set')}><span class="ai">{@render icon('set')}</span>+ Change memory</button>
    {#if depth > 0}<button class="ghost small a-end" onclick={() => add('end')}><span class="ai">{@render icon('end')}</span>+ End here</button>{/if}
  </div>
</div>

<style>
  .list { display: flex; flex-direction: column; gap: .7rem; }
  .nested { gap: .55rem; }

  /* each kind of block has its own ink */
  .block { --k: #6b6152; --k-soft: #efe8da; --k-line: #d9ccb3; }
  .k-choice { --k: var(--navy); --k-soft: #e3eaf1; --k-line: #b9c9d9; }
  .k-if { --k: var(--amber); --k-soft: #f7ecd5; --k-line: #e3cc9c; }
  .k-set { --k: var(--good); --k-soft: #e2efe4; --k-line: #b5d3bd; }
  .k-end { --k: var(--red); --k-soft: #f5e0d9; --k-line: #e4b9ad; }

  .block {
    position: relative; background: #fffcf5; border: 1px solid var(--line); border-left: 4px solid var(--k); border-radius: 10px;
    padding: .6rem .95rem .95rem; box-shadow: var(--shadow); transition: box-shadow .2s, border-color .2s;
    animation: block-in .32s var(--ease) backwards;
  }
  @keyframes block-in { from { opacity: 0; transform: translateY(6px); } }
  .block:hover { box-shadow: var(--shadow-lift); }
  .block:focus-within { border-color: var(--k-line); border-left-color: var(--k); }
  .nested .block { box-shadow: 0 1px 2px #3a2a1414; }
  .k-end { padding-bottom: .6rem; background: linear-gradient(90deg, #fbeee9, #fffcf5 60%); }

  .head { display: flex; justify-content: space-between; align-items: center; margin-bottom: .5rem; min-height: 1.8rem; }
  .tag { display: inline-flex; align-items: center; gap: .45rem; font-family: var(--mono); font-size: .68rem; font-weight: 600; letter-spacing: .14em; text-transform: uppercase; color: var(--k); }
  .tico { display: grid; place-items: center; width: 1.45rem; height: 1.45rem; border-radius: 6px; background: var(--k-soft); border: 1px solid var(--k-line); }
  .tico svg { width: .9rem; height: .9rem; }
  .tools { display: flex; gap: .05rem; opacity: .35; transition: opacity .15s; }
  .block:hover > .head .tools, .block:focus-within > .head .tools { opacity: 1; }
  .tools button { padding: .18rem .5rem; font-size: .8rem; }
  .tools .del:hover:not(:disabled) { color: var(--bad); background: var(--bad-soft); }

  /* a line: who, and what they say */
  .line { display: flex; flex-wrap: wrap; gap: .7rem; align-items: flex-start; }
  .who { flex: 0 1 13.5rem; min-width: 10rem; display: grid; grid-template-columns: 2.35rem 1fr; gap: .5rem; align-items: start; }
  .pick { min-width: 0; }
  .ava {
    width: 2.35rem; height: 2.35rem; border-radius: 50%; display: grid; place-items: center; margin-top: .05rem;
    background: radial-gradient(circle at 35% 30%, color-mix(in srgb, var(--c) 75%, white), var(--c)); color: #fff8ec;
    font-family: var(--display); font-weight: 600; font-size: .85rem; letter-spacing: .02em; box-shadow: inset 0 1px 0 #ffffff40, 0 2px 4px -1px #0004;
  }
  .ava.narr { background: var(--sheet-3); color: var(--muted); border: 1.5px dashed #bfae8c; box-shadow: none; font-size: 1.05rem; }
  .bubble { position: relative; flex: 999 1 15rem; min-width: 0; }
  .bubble::before {
    content: ""; position: absolute; left: -6px; top: .95rem; width: 10px; height: 10px; background: #fffdf8; border-left: 1px solid var(--line-2); border-bottom: 1px solid var(--line-2);
    transform: rotate(45deg); z-index: 1; transition: border-color .15s, background-color .15s;
  }
  .bubble:focus-within::before { border-color: var(--focus); background: #fff; }
  .say { font-family: var(--serif); font-size: 1.07rem; line-height: 1.5; padding: .55rem .8rem; }

  /* a choice: options like a ballot */
  .check { display: flex; gap: .55rem; align-items: center; font-size: .9rem; margin: .2rem 0 .55rem; cursor: pointer; color: var(--ink-2); }
  .check:hover { color: var(--ink); }
  .repeat { display: inline-flex; padding: .35rem .7rem .35rem .55rem; border-radius: 8px; background: var(--k-soft); border: 1px solid var(--k-line); }
  .options { display: flex; flex-direction: column; gap: .55rem; margin: .35rem 0 .6rem; }
  .option { border: 1px solid var(--k-line); background: linear-gradient(180deg, #f6f8fa, #fbfaf6 3rem); border-radius: 9px; padding: .6rem .7rem .7rem; }
  .opt-head { display: flex; gap: .5rem; align-items: center; }
  .num { flex: none; display: grid; place-items: center; width: 1.65rem; height: 1.65rem; border-radius: 50%; background: var(--navy); color: #eef3f8; font-family: var(--display); font-weight: 600; font-size: .85rem; }
  .menu { font-family: var(--serif); font-size: 1.04rem; flex: 1; min-width: 0; }
  .x { padding: .35rem .5rem; color: var(--muted); }
  .x:hover:not(:disabled) { color: var(--bad); background: var(--bad-soft); }
  .more { margin: .4rem 0 0 2.15rem; }
  .more summary { color: var(--navy); font-size: .84rem; font-weight: 600; padding: .2rem .45rem; margin-left: -.45rem; border-radius: 6px; display: inline-flex; align-items: center; transition: background-color .15s; }
  .more summary:hover { background: #24425f14; }
  .more-body { margin-top: .35rem; background: #fffdf8; border: 1px solid var(--line); border-radius: 9px; padding: .8rem .9rem .35rem; animation: open .22s var(--ease); }
  @keyframes open { from { opacity: 0; transform: translateY(-4px); } }
  .addopt { margin-top: .1rem; color: var(--navy); border-style: dashed; border-color: var(--k-line); background: #f6f8fa; }
  .addopt:hover:not(:disabled) { border-color: var(--navy); color: var(--navy-2); }

  /* branches */
  .then {
    display: inline-flex; align-items: center; gap: .4rem; font-family: var(--mono); font-size: .66rem; font-weight: 600; letter-spacing: .14em; text-transform: uppercase;
    margin: .7rem 0 .35rem; padding: .16rem .55rem; border-radius: 4px; color: var(--muted); background: var(--sheet-3); border: 1px solid var(--line);
  }
  .then::before { content: "↳"; font-family: var(--sans); letter-spacing: 0; font-size: .85rem; }
  .picked { margin-left: 2.15rem; color: var(--navy); background: #e8eef4; border-color: #c9d6e3; }
  .yes { color: var(--good); background: var(--good-soft); border-color: #bcd8c2; }
  .no { color: #8c3b2e; background: #f6e5e0; border-color: #e7c3ba; }
  .branch { position: relative; padding-left: 1.15rem; margin-left: .55rem; border-left: 2px solid var(--rail, var(--line-2)); }
  .branch::after { content: ""; position: absolute; left: -5px; bottom: -3px; width: 8px; height: 8px; border-radius: 50%; background: var(--rail, var(--line-2)); }
  .b-opt { --rail: #a9bdd1; margin-left: 2.7rem; }
  .b-yes { --rail: #9cc5a9; }
  .b-no { --rail: #ddb0a6; }
  .test { background: var(--k-soft); border: 1px solid var(--k-line); border-radius: 9px; padding: .65rem .75rem; }

  .note { color: var(--muted); font-size: .85rem; margin: .5rem 0 0; font-style: italic; }
  .k-end .note { margin: 0; color: #7a3a2e; }

  /* the add tray */
  .add {
    display: flex; flex-wrap: wrap; gap: .4rem; padding: .7rem; border: 1.5px dashed #cdbd9c; border-radius: 12px; background: #f8f2e5a0;
    transition: border-color .2s, background-color .2s;
  }
  .add:hover, .add:focus-within { border-color: #b39a6c; background: #fbf6eb; }
  .add button { gap: .4rem; }
  .ai { display: grid; place-items: center; width: 1.25rem; height: 1.25rem; border-radius: 5px; color: var(--c); background: color-mix(in srgb, var(--c) 12%, transparent); transition: transform .2s var(--ease); }
  .ai svg { width: .8rem; height: .8rem; }
  .add button:hover .ai { transform: scale(1.12) rotate(-6deg); }
  .a-line { --c: #4a4336; } .a-choice { --c: var(--navy); } .a-if { --c: var(--amber); } .a-set { --c: var(--good); } .a-end { --c: var(--red); }
  .a-line, .a-choice { font-weight: 620; }
  .add.inner { padding: .35rem; border-width: 1px; background: transparent; gap: .2rem; border-color: #dccfb4; }
  .add.inner button { font-size: .8rem; padding: .25rem .55rem; }
  .add.inner:not(:hover):not(:focus-within) button:not(.a-line):not(.a-choice) { opacity: .7; }

  .empty { display: flex; align-items: center; gap: .9rem; padding: 1.1rem 1.2rem; border-radius: 12px; background: #fffcf5; border: 1px solid var(--line); box-shadow: var(--shadow); }
  .empty p { margin: 0; font-family: var(--serif); font-style: italic; font-size: 1.08rem; color: var(--ink-2); }
  .quill { display: grid; place-items: center; width: 2.6rem; height: 2.6rem; border-radius: 50%; background: var(--sheet-3); color: var(--muted); flex: none; }
  .quill svg { width: 1.3rem; height: 1.3rem; }

  textarea { font-size: 1rem; }
  @media (max-width: 600px) { .b-opt, .picked, .more { margin-left: 0; } .branch { padding-left: .7rem; margin-left: .2rem; } }
</style>
