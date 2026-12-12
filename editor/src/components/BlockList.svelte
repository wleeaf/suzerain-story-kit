<script lang="ts">
  // The script of a conversation: lines, choices, branches, variable changes, an end. Nested blocks recurse.
  import BlockList from './BlockList.svelte';
  import ExprInput from './ExprInput.svelte';
  import Typeahead from './Typeahead.svelte';
  import { type Block, newLine, newChoice, newIf, newSet, newEnd, newOption } from '../lib/model.ts';
  import { app } from '../lib/state.svelte.ts';

  let { blocks = $bindable(), depth = 0, inherit = '' }: { blocks: Block[]; depth?: number; inherit?: string } = $props();

  const speakers = $derived.by(() => {
    const ix = app.index;
    if (!ix) return [];
    const pack = app.mod.pack;
    const all = ix.entities.CharacterData ?? [];
    const rank = (c: any) => (c.packs?.includes(pack) ? 0 : c.name === 'Narrator' ? 1 : 2);
    return [...all].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
      .map(c => ({ value: c.name, label: c.title && c.title !== c.name ? `${c.title}` : c.name, detail: [c.characterTitle !== '-' ? c.characterTitle : '', c.packs?.join(', ')].filter(Boolean).join(' · ') }));
  });
  /** The speaker of the last line before position i in this list, else the one above it (new lines start with it). */
  function speakerBefore(i: number): string {
    for (let j = i - 1; j >= 0; j--) { const b = blocks[j]; if (b.t === 'line' && b.speaker && b.speaker !== playerName) return b.speaker; }
    return inherit;
  }
  const playerName = $derived(app.index ? (app.index.entities.CharacterData ?? []).find(c => c.player && c.packs?.includes(app.mod.pack) && !/italic/i.test(c.name))?.name : undefined);
  const lastSpeaker = $derived(speakerBefore(blocks.length));

  function add(kind: string, at = blocks.length) {
    const b = kind === 'line' ? newLine(lastSpeaker) : kind === 'choice' ? newChoice() : kind === 'if' ? newIf() : kind === 'set' ? newSet() : newEnd();
    blocks.splice(at, 0, b);
  }
  function move(i: number, d: number) {
    const j = i + d;
    if (j < 0 || j >= blocks.length) return;
    [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
  }
  const remove = (i: number) => blocks.splice(i, 1);
</script>

<div class="list" class:nested={depth > 0}>
  {#each blocks as b, i (b.id)}
    <div class="block k-{b.t}">
      <div class="tools">
        <button title="Move up" onclick={() => move(i, -1)} disabled={i === 0}>↑</button>
        <button title="Move down" onclick={() => move(i, 1)} disabled={i === blocks.length - 1}>↓</button>
        <button title="Delete" class="del" onclick={() => remove(i)}>✕</button>
      </div>
      {#if b.t === 'line'}
        <div class="line">
          <div class="who"><Typeahead bind:value={b.speaker} options={speakers} placeholder="Speaker" /></div>
          <textarea class="say" bind:value={b.text} rows={Math.max(2, Math.ceil(b.text.length / 70))} placeholder="What they say"></textarea>
        </div>
      {:else if b.t === 'choice'}
        <div class="label">The player chooses
          <label class="inline"><input type="checkbox" bind:checked={b.repeat} /> come back to this menu after each answer</label></div>
        {#each b.options as o, oi (o.id)}
          <div class="option">
            <div class="row">
              <input class="menu" bind:value={o.menu} placeholder="Button text" />
              <button title="Delete option" class="del" onclick={() => b.options.splice(oi, 1)}>✕</button>
            </div>
            {#if b.repeat}<div class="tags">{#if o.leave}<span>leaves</span>{/if}{#if o.once}<span>once</span>{/if}</div>{/if}
            <details open={!!(o.text || o.cond || o.effects)}>
              <summary>Spoken text, condition, effects</summary>
              <label>The player character then says <small>(empty: the button text)</small>
                <textarea bind:value={o.text} rows="2"></textarea></label>
              <label>Show only if <ExprInput bind:value={o.cond} kind="condition" /></label>
              <label>When chosen <ExprInput bind:value={o.effects} kind="instruction" /></label>
              <label class="inline"><input type="checkbox" bind:checked={o.once} /> only once (hidden after it is picked)</label>
              {#if b.repeat}<label class="inline"><input type="checkbox" bind:checked={o.leave} /> leaves the menu</label>{/if}
            </details>
            <BlockList bind:blocks={o.body} depth={depth + 1} inherit={speakerBefore(i)} />
          </div>
        {/each}
        <button class="small" onclick={() => b.options.push(newOption())}>+ Option</button>
        <div class="note">{b.repeat ? 'Answers come back to this menu; an option that leaves goes on with what follows below.' : 'After a choice, the story goes on with what follows below.'}</div>
      {:else if b.t === 'if'}
        <label class="label">If <ExprInput bind:value={b.cond} kind="condition" placeholder="e.g. RiziaDLC.Resources_Budget >= 3" /></label>
        <BlockList bind:blocks={b.then} depth={depth + 1} inherit={speakerBefore(i)} />
        <div class="label">Otherwise</div>
        <BlockList bind:blocks={b.else} depth={depth + 1} inherit={speakerBefore(i)} />
      {:else if b.t === 'set'}
        <label class="label">Change <ExprInput bind:value={b.code} kind="instruction" placeholder="e.g. MyMod.MetHugo = true;" /></label>
      {:else}
        <div class="label">End the conversation</div>
      {/if}
    </div>
  {/each}
  <div class="add">
    <button onclick={() => add('line')}>+ Line</button>
    <button onclick={() => add('choice')}>+ Choice</button>
    <button onclick={() => add('if')}>+ If</button>
    <button onclick={() => add('set')}>+ Change</button>
    <button onclick={() => add('end')}>+ End</button>
  </div>
</div>

<style>
  .list { display: flex; flex-direction: column; gap: .5rem; }
  .nested { border-left: 2px solid var(--line); padding-left: .75rem; margin: .4rem 0 .2rem; }
  .block { position: relative; background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: .6rem 4.6rem .6rem .7rem; }
  .block.k-choice { border-color: var(--accent-dim); }
  .block.k-if { border-color: #8a6d2b; }
  .block.k-end { padding-top: .4rem; padding-bottom: .4rem; }
  .tools { position: absolute; right: .4rem; top: .4rem; display: flex; gap: 2px; opacity: .45; }
  .block:hover > .tools { opacity: 1; }
  .tools button, .del { padding: .1rem .35rem; font-size: .75rem; }
  .line { display: grid; grid-template-columns: 13rem 1fr; gap: .6rem; align-items: start; }
  .say { font-family: var(--serif); font-size: 1rem; line-height: 1.4; resize: vertical; }
  .label { display: block; font-size: .8rem; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; margin-bottom: .3rem; }
  label { display: block; font-size: .85rem; color: var(--muted); margin: .3rem 0; }
  .option { border: 1px dashed var(--line); border-radius: 6px; padding: .5rem; margin-bottom: .5rem; }
  .row { display: flex; gap: .4rem; }
  .menu { flex: 1; font-family: var(--serif); font-size: 1rem; }
  details summary { cursor: pointer; color: var(--muted); font-size: .8rem; margin: .3rem 0; }
  .inline { display: inline-flex; align-items: center; gap: .35rem; text-transform: none; letter-spacing: 0; margin-left: .8rem; font-size: .8rem; color: var(--muted); }
  label.inline { margin: .2rem .8rem .2rem 0; }
  .tags span { font-size: .7rem; border: 1px solid var(--line); border-radius: 8px; padding: 0 .4rem; margin-right: .3rem; color: var(--muted); }
  .note { color: var(--muted); font-size: .75rem; margin-top: .3rem; }
  .add { display: flex; flex-wrap: wrap; gap: .3rem; }
  .add button, .small { font-size: .8rem; padding: .2rem .55rem; background: transparent; border: 1px dashed var(--line); color: var(--muted); }
  .add button:hover, .small:hover { color: var(--fg); border-color: var(--accent); }
  textarea { width: 100%; box-sizing: border-box; }
  @media (max-width: 900px) { .line { grid-template-columns: 1fr; } }
</style>
