<script lang="ts">
  // The script of a conversation: lines, choices, "only if" branches, memory changes and an ending.
  import BlockList from './BlockList.svelte';
  import RuleEditor from './RuleEditor.svelte';
  import ChangeEditor from './ChangeEditor.svelte';
  import Typeahead from './Typeahead.svelte';
  import { type Block, newLine, newChoice, newIf, newSet, newEnd, newOption } from '../lib/model.ts';
  import { app } from '../lib/state.svelte.ts';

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
</script>

<div class="list" class:nested={depth > 0}>
  {#each blocks as b, i (b.id)}
    <div class="block k-{b.t}">
      <div class="head">
        <span class="tag">{NAMES[b.t]}</span>
        <span class="tools">
          <button class="ghost small" title="Move up" onclick={() => move(i, -1)} disabled={i === 0}>↑</button>
          <button class="ghost small" title="Move down" onclick={() => move(i, 1)} disabled={i === blocks.length - 1}>↓</button>
          <button class="ghost small" title="Delete" onclick={() => remove(i)}>Delete</button>
        </span>
      </div>

      {#if b.t === 'line'}
        <div class="line">
          <div class="who"><Typeahead bind:value={b.speaker} options={speakers} placeholder="Who speaks?" /></div>
          <textarea class="say" bind:value={b.text} rows={Math.max(2, Math.ceil(b.text.length / 64))} placeholder="What do they say?"></textarea>
        </div>

      {:else if b.t === 'choice'}
        <label class="check"><input type="checkbox" bind:checked={b.repeat} /> Come back to this menu after each answer (a question menu)</label>
        {#each b.options as o, oi (o.id)}
          <div class="option">
            <div class="opt-head">
              <span class="num">{oi + 1}</span>
              <input class="menu" bind:value={o.menu} placeholder="What the player can choose" />
              {#if o.once}<span class="pill">only once</span>{/if}
              {#if b.repeat && o.leave}<span class="pill red">leaves</span>{/if}
              <button class="ghost small" title="Delete this option" onclick={() => b.options.splice(oi, 1)}>✕</button>
            </div>
            <details class="more" open={!!(o.text || o.cond || o.effects)}>
              <summary>More options</summary>
              <label class="field"><span>Your character says</span>
                <textarea bind:value={o.text} rows="2" placeholder="Leave empty to use the option text"></textarea></label>
              <div class="field"><span>Show this option only if</span><RuleEditor bind:value={o.cond} empty="Always shown" /></div>
              <div class="field"><span>When picked, change memory</span><ChangeEditor bind:value={o.effects} /></div>
              <label class="check"><input type="checkbox" bind:checked={o.once} /> Only once: hide it after it has been picked</label>
              {#if b.repeat}<label class="check"><input type="checkbox" bind:checked={o.leave} /> Leaves the menu and goes on with the conversation</label>{/if}
            </details>
            <div class="then">If picked:</div>
            <BlockList bind:blocks={o.body} depth={depth + 1} inherit={speakerBefore(i)} />
          </div>
        {/each}
        <button class="small" onclick={() => b.options.push(newOption())}>+ Add an option</button>
        <p class="note">{b.repeat ? 'After each answer, the player comes back to this menu. An option that leaves goes on to the steps below.' : 'After any option, the conversation goes on with the steps below this choice.'}</p>

      {:else if b.t === 'if'}
        <RuleEditor bind:value={b.cond} empty="Add a test: the steps below play only when it is true" />
        <div class="then">Then:</div>
        <BlockList bind:blocks={b.then} depth={depth + 1} inherit={speakerBefore(i)} />
        <div class="then">Otherwise:</div>
        <BlockList bind:blocks={b.else} depth={depth + 1} inherit={speakerBefore(i)} />

      {:else if b.t === 'set'}
        <ChangeEditor bind:value={b.code} />

      {:else}
        <p class="note">The conversation ends here, even if more steps follow below.</p>
      {/if}
    </div>
  {/each}

  <div class="add">
    <button class="small" onclick={() => add('line')}>+ Add a line</button>
    <button class="small" onclick={() => add('choice')}>+ Add a choice</button>
    <button class="ghost small" onclick={() => add('if')}>+ Only if…</button>
    <button class="ghost small" onclick={() => add('set')}>+ Change memory</button>
    {#if depth > 0}<button class="ghost small" onclick={() => add('end')}>+ End here</button>{/if}
  </div>
</div>

<style>
  .list { display: flex; flex-direction: column; gap: .6rem; }
  .nested { padding-left: .9rem; border-left: 3px solid var(--line); margin: .2rem 0 .4rem; }
  .block { background: var(--sheet); border: 1px solid var(--line); border-radius: var(--radius); padding: .55rem .8rem .8rem; }
  .block.k-choice { border-left: 4px solid var(--navy); }
  .block.k-if { border-left: 4px solid #a2782a; }
  .block.k-set { border-left: 4px solid var(--good); }
  .block.k-end { border-left: 4px solid var(--red); }
  .head { display: flex; justify-content: space-between; align-items: center; margin-bottom: .35rem; }
  .tag { font-size: .72rem; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
  .tools { display: flex; gap: .1rem; opacity: .5; transition: opacity .1s; }
  .block:hover > .head .tools, .block:focus-within > .head .tools { opacity: 1; }
  .tools button { padding: .15rem .45rem; font-size: .8rem; }
  .line { display: grid; grid-template-columns: 14rem 1fr; gap: .6rem; align-items: start; }
  .say { font-family: var(--serif); font-size: 1.05rem; }
  .option { border: 1px solid var(--line); background: var(--sheet-2); border-radius: 8px; padding: .55rem .65rem; margin: .5rem 0; }
  .opt-head { display: flex; gap: .45rem; align-items: center; }
  .num { font-family: var(--serif); font-weight: 600; color: var(--navy); width: 1.2rem; text-align: center; }
  .menu { font-family: var(--serif); font-size: 1.02rem; flex: 1; }
  .more { margin: .35rem 0 0 1.65rem; }
  .more summary { cursor: pointer; color: var(--navy); font-size: .88rem; font-weight: 500; margin-bottom: .4rem; }
  .more[open] { background: var(--sheet); border: 1px solid var(--line); border-radius: 8px; padding: .5rem .7rem .2rem; }
  .then { font-size: .8rem; font-weight: 600; color: var(--muted); margin: .5rem 0 .2rem 1.65rem; }
  .k-if > .then { margin-left: 0; }
  .option :global(.nested) { margin-left: 1.65rem; }
  .check { display: flex; gap: .5rem; align-items: center; font-size: .9rem; margin: .2rem 0 .5rem; cursor: pointer; }
  .note { color: var(--muted); font-size: .85rem; margin: .5rem 0 0; }
  .add { display: flex; flex-wrap: wrap; gap: .35rem; }
  textarea { font-size: 1rem; }
  @media (max-width: 900px) { .line { grid-template-columns: 1fr; } }
</style>
