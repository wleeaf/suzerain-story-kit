<script lang="ts">
  import BlockList from './BlockList.svelte';
  import SectionList from './SectionList.svelte';
  import ChangeEditor from './ChangeEditor.svelte';
  import WhenWhere from './WhenWhere.svelte';
  import { type Conversation, newRepeat, uniqueKey } from '../lib/model.ts';
  import { renameElement } from '../lib/refs.ts';
  import KeyField from './KeyField.svelte';
  import { app } from '../lib/state.svelte.ts';
  import DocHead from './DocHead.svelte';
  import { gameAudio } from '../lib/rules.ts';
  import { dxFor } from '../lib/state.svelte.ts';
  import { MUSIC_KEEP, MUSIC_SILENCE, MUSIC_USUAL, conversationTrack, trackName, usualMusic } from '../lib/music.ts';
  import { audioOptions } from '../lib/audio.ts';
  import { conversationKinds, isNarration, joinHeading, kindLabel, splitHeading } from '../lib/kinds.ts';

  let { conv = $bindable() }: { conv: Conversation } = $props();

  // The story's kinds; a kind the story doesn't list (one picked under another story) stays offered, by its name.
  const KINDS = $derived.by(() => {
    const ks = conversationKinds(app.mod.pack);
    return ks.some(([v]) => v === conv.type) ? ks : [...ks, [conv.type, kindLabel(app.mod.pack, conv.type)] as [string, string]];
  });
  const narration = $derived(isNarration(conv));
  const head = $derived(splitHeading(conv.heading));
  // The internal name follows the title, kept unique (two conversations, or a conversation and a decision, may share a
  // title), once the writer is done typing it; everything that names the conversation follows too (lib/refs.ts).
  // (The conversation is kept as the title is typed: the change event can come as the page changes, when the props can
  // no longer be read.)
  let typing: Conversation | null = null;
  function setTitle(t: string) { conv.title = t; typing = conv; }
  function titleDone() {
    const c = typing;
    typing = null;
    if (!c || c.autoKey === false) return;
    renameElement(app.mod, c, uniqueKey(app.mod, c.title, 'Conversation', c));
  }
  let advanced = $state(false);
  /** Another time it comes up: its own internal name, numbered after the conversation's. */
  function addRepeat() {
    conv.repeats ??= [];
    let n = conv.repeats.length + 2, key = `${conv.key}_${n}`;
    while (app.mod.conversations.some(c => c.key === key || (c.repeats ?? []).some(r => r.key === key)) || app.mod.items.some(i => i.key === key)) key = `${conv.key}_${++n}`;
    conv.repeats.push(newRepeat(key, conv));
  }
  const uid = $props.id();

  // Music: the tracks the game's own scenes play (named by their intro; each has a "_Loop"), this story's first.
  const tracks = $derived(gameAudio((app.index as any)?.audio, [dxFor(app.mod.pack)].filter(Boolean) as any[]).music.filter(t => !t.endsWith('_Loop')));
  const usual = $derived(usualMusic(app.mod.pack, conv.type));
  const prefix = $derived(usual?.match(/^[A-Z]+_/)?.[0] ?? '');
  const ownTracks = $derived(tracks.filter(t => prefix && t.startsWith(prefix)));
  const otherTracks = $derived(tracks.filter(t => !ownTracks.includes(t)));
  /** The mod's own music (Music and sounds), listed first. */
  const myTracks = $derived(audioOptions(app.mod, 'music'));
  const playing = $derived(conversationTrack(conv.music ?? MUSIC_KEEP, app.mod.pack, conv.type));
</script>

<article class="conv">
  <DocHead label={narration ? 'Narration event' : 'Conversation'} />
  <header class="head boxes">
    <label class="box titlebox"><span>1. Title of the {narration ? 'narration event' : 'conversation'}</span>
      <input class="title" value={conv.title} oninput={e => setTitle((e.target as HTMLInputElement).value)} onchange={titleDone} placeholder="Title of the {narration ? 'narration event' : 'conversation'}" aria-label="Title" /></label>
    <label class="box"><span>2. Subtitle · shown under the title</span>
      <input class="subtitle" bind:value={conv.subtitle} placeholder="A short line under the title, e.g. a place: {narration ? 'Streets of Konstantium' : 'Palas Rezna'}" aria-label="Subtitle" /></label>
  </header>
  {#if narration}
    <aside class="narr" aria-label="About narration events">
      <p><b>A narration event plays in a full-height black panel, with no portraits.</b> Its lines read as prose: write them
        for the Narrator, the way a book tells a scene (“The studio lights hummed overhead…”), and put anyone else’s words
        inside the prose. The player answers with choices, as in a conversation.</p>
      <div class="hrow">
        <label class="box"><span>Heading · place</span>
          <input value={head[0]} oninput={e => (conv.heading = joinHeading((e.target as HTMLInputElement).value, head[1]))} placeholder="e.g. Geopolitico" /></label>
        <label class="box"><span>Heading · second line</span>
          <input value={head[1]} oninput={e => (conv.heading = joinHeading(head[0], (e.target as HTMLInputElement).value))} placeholder="e.g. Coverage Room" /></label>
      </div>
      <small class="muted">Shown in capitals at the top of the panel, over the Narrator’s lines. A line can have its own when the scene moves.</small>
    </aside>
  {/if}

  <section class="where">
    <h3 class="part"><span class="pn" aria-hidden="true">Part A</span>When and where</h3>
    <WhenWhere bind:placement={conv.placement} bind:token={conv.token} bind:condition={conv.condition} bind:order={conv.order} canOrder self={conv.key} n={3}>
      {#snippet extra(n)}
        <div class="srow">
          <span class="slab" id="{uid}-kind"><i aria-hidden="true">{n}.</i>Kind</span>
          <div class="sctl">
            <select class="kind" aria-labelledby="{uid}-kind" bind:value={conv.type}>{#each KINDS as [v, l]}<option value={v}>{l}</option>{/each}</select>
            <small class="muted">{narration ? 'A narration event opens in the black narration panel instead of a conversation.' : 'Sets the icon and the colour on the map.'}</small>
          </div>
        </div>
      {/snippet}
    </WhenWhere>
  </section>

  <section class="again">
    <h3 class="sub">It comes up again</h3>
    <p class="hint">The same lines can come up more than once, like a council that meets every war turn. Each time has its own title, moment, map place and rule; rules in the lines can tell the times apart.</p>
    {#each conv.repeats ?? [] as r, i (i)}
      <div class="rep">
        <div class="rephead"><b>Time {i + 2}</b>
          <button class="ghost small x" title="Remove" aria-label="Remove time {i + 2}" onclick={() => conv.repeats!.splice(i, 1)}>✕</button></div>
        <label class="box"><span>Title</span><input bind:value={r.title} placeholder="Title shown that time" /></label>
        <label class="box"><span>Subtitle</span><input bind:value={r.subtitle} placeholder="A short line under the title" /></label>
        <WhenWhere bind:placement={r.placement} bind:token={r.token} bind:condition={r.condition} self={r.key} n={1} />
        <KeyField el={r} hint="The game uses this name for this time. It must be unique." />
      </div>
    {/each}
    <button class="small add" onclick={addRepeat}>+ It comes up another time</button>
  </section>

  <div class="script">
    <h3 class="part"><span class="pn" aria-hidden="true">Part B</span>What happens</h3>
    <p class="hint top">Steps play from top to bottom. Use <b>Play</b> on the right to try it.</p>
  </div>
  <div class="music">
    <label class="box"><span>Music</span>
      <select bind:value={() => conv.music ?? MUSIC_KEEP, v => (conv.music = v)} aria-label="Music">
        <option value={MUSIC_USUAL}>{usual ? `Usual for its kind: ${trackName(usual)}` : 'Usual for its kind (none known for this story)'}</option>
        <option value={MUSIC_KEEP}>None of its own: the map’s music goes on</option>
        <option value={MUSIC_SILENCE}>Silence</option>
        {#if conv.music && ![MUSIC_USUAL, MUSIC_KEEP, MUSIC_SILENCE].includes(conv.music) && !tracks.includes(conv.music) && !myTracks.some(t => t.value === conv.music)}
          <option value={conv.music}>{trackName(conv.music)} ({conv.music})</option>
        {/if}
        {#if myTracks.length}<optgroup label="Your music">{#each myTracks as t}<option value={t.value}>{t.label} ({(t.detail ?? '').replace(/^Your track · /, '')})</option>{/each}</optgroup>{/if}
        {#if ownTracks.length}<optgroup label="This story’s tracks">{#each ownTracks as t}<option value={t}>{trackName(t)} ({t})</option>{/each}</optgroup>{/if}
        {#if otherTracks.length}<optgroup label={ownTracks.length ? 'Other stories’ tracks' : 'The game’s tracks'}>{#each otherTracks as t}<option value={t}>{trackName(t)} ({t})</option>{/each}</optgroup>{/if}
      </select>
      <small>{playing === 'stop' ? `The music fades out when the ${narration ? 'narration event' : 'conversation'} opens.`
        : playing ? `Plays “${trackName(playing)}” (${playing}) from the first line, looping, until other music plays. The game’s own conversations each start with a track like this.`
        : 'It plays no music of its own: the map’s music goes on, as before it opened.'}</small>
    </label>
  </div>
  <BlockList bind:blocks={conv.body} sections={conv.sections} headings={narration ? (conv.heading ?? '') : undefined} />
  <SectionList bind:sections={conv.sections} lists={[conv.body]} headings={narration ? (conv.heading ?? '') : undefined} />

  <details class="adv" bind:open={advanced}>
    <summary><span class="pn" aria-hidden="true">Part C</span>Advanced</summary>
    <div class="inner">
      <div class="field"><span>When it starts, change memory</span><ChangeEditor bind:value={conv.onBegin} /></div>
      <div class="field"><span>When it ends, change memory</span><ChangeEditor bind:value={conv.onEnd} /></div>
      <KeyField el={conv}
        hint="The game uses this name to find the {narration ? 'narration event' : 'conversation'}. It follows the title until you change it here, and it must be unique. Everything in your mod that names it follows when it changes." />
    </div>
  </details>
</article>

<style>
  .conv { max-width: 56rem; margin: 0 auto; }
  .head { grid-template-columns: 1fr; margin-bottom: 2rem; }
  .title { font-size: 1.3rem; font-weight: 650; min-height: 2.8rem; }

  .where { margin: 0 0 1.2rem; }
  .narr { margin: -1rem 0 1.8rem; padding: .8rem 1rem; border-left: 4px solid var(--text); background: var(--line-2); border-radius: var(--radius); }
  .narr p { margin: 0 0 .7rem; font-size: .92rem; }
  .narr .hrow { display: grid; grid-template-columns: 1fr 1fr; gap: .6rem; margin-bottom: .3rem; }
  .again { margin: 0 0 2.2rem; }
  .again .sub { font-size: 1.05rem; font-weight: 650; margin: 0 0 .3rem; }
  .rep { border-left: 4px solid var(--k-choice); padding: .4rem 0 .4rem .6rem; margin: .6rem 0; display: flex; flex-direction: column; gap: .4rem; }
  .rephead { display: flex; justify-content: space-between; align-items: center; }
  .add { border-style: dashed; }
  .hint { color: var(--muted); font-size: .88rem; margin: .1rem 0 .4rem; }
  details > summary { display: flex; align-items: center; }
  .inner { animation: open .25s var(--ease); }
  @keyframes open { from { opacity: 0; transform: translateY(-4px); } }
  .script .hint.top { margin: -.4rem 0 1.1rem; }
  .music { margin: -.3rem 0 1.4rem; max-width: 34rem; }
  .music select { width: 100%; }
  .adv { margin-top: 2.6rem; }
  .adv > summary { gap: .6rem; padding: .3rem 0 .45rem; border-bottom: 1px solid var(--line); font-size: 1.2rem; font-weight: 700; color: var(--text); }
  .adv > summary:hover { color: var(--accent-2); }
  .adv .inner { padding: 1.1rem 0 .3rem; }
  .adv .field { margin-bottom: 1.3rem; }
</style>
