<script lang="ts">
  // A conversation (or narration event) in the Workbench: its title and subtitle at the top, then three tabs. "Lines"
  // is the script as a numbered table (components/conv/LineTable) with an inspector for the selected step at the right;
  // "When and where" places it in the game; "More options" holds what it changes when it starts and ends, and its
  // internal name. The right column shows the inspector when a step is selected, else "Try it" (the preview and the
  // problems). On a narrow screen the inspector opens under the selected row and "Try it" comes after the table.
  import ChangeEditor from './ChangeEditor.svelte';
  import WhenWhere from './WhenWhere.svelte';
  import KeyField from './KeyField.svelte';
  import PreviewPanel from './PreviewPanel.svelte';
  import Problems from './Problems.svelte';
  import LineTable from './conv/LineTable.svelte';
  import Inspector from './conv/Inspector.svelte';
  import { type Conversation, newRepeat, uniqueKey, newLine, newSection, eachBlock } from '../lib/model.ts';
  import { renameElement } from '../lib/refs.ts';
  import { app, build, dxFor } from '../lib/state.svelte.ts';
  import { gameAudio } from '../lib/rules.ts';
  import { MUSIC_KEEP, MUSIC_SILENCE, MUSIC_USUAL, conversationTrack, trackName, usualMusic } from '../lib/music.ts';
  import { audioOptions } from '../lib/audio.ts';
  import { conversationKinds, isNarration, joinHeading, kindLabel, splitHeading } from '../lib/kinds.ts';
  import { lineNumbers, locate, sectionOrder, speakerOptions, type Sel } from '../lib/convtable.ts';
  import { ALT } from '../lib/clip.svelte.ts';

  let { conv = $bindable(), index = -1 }: { conv: Conversation; index?: number } = $props();

  // The story's kinds; a kind the story doesn't list (one picked under another story) stays offered, by its name.
  const KINDS = $derived.by(() => {
    const ks = conversationKinds(app.mod.pack);
    return ks.some(([v]) => v === conv.type) ? ks : [...ks, [conv.type, kindLabel(app.mod.pack, conv.type)] as [string, string]];
  });
  const narration = $derived(isNarration(conv));
  const word = $derived(narration ? 'narration event' : 'conversation');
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

  // --- the tabs, the table's selection, the right column ---
  type Tab = 'lines' | 'when' | 'more';
  let tab = $state<Tab>('lines');
  const TABS: [Tab, string][] = [['lines', 'Lines'], ['when', 'When and where'], ['more', 'More options']];
  const sel = $state<Sel>({ id: '', opt: '', focus: 0 });
  const found = $derived(locate(conv.body, conv.sections, sel.id, sel.opt));
  // a step that is gone (deleted, undone) is no longer selected
  $effect(() => { if (sel.id && !found) { sel.id = ''; sel.opt = ''; } });
  /** The right column: the inspector ("sel") or the preview and problems ("try"); selecting a step opens the inspector. */
  let side = $state<'sel' | 'try'>('try');
  $effect(() => { if (sel.id) side = 'sel'; });
  const speakers = $derived(speakerOptions(app.index, app.mod));
  const headings = $derived(narration ? (conv.heading ?? '') : undefined);
  const errors = $derived((build.out?.problems ?? []).filter(p => p.level === 'error' && p.conv === index).length);

  // wide screens have the right column; narrow ones show the inspector in the table
  const mq = typeof matchMedia === 'function' ? matchMedia('(min-width: 1100px)') : null;
  let wide = $state(mq?.matches ?? true);
  $effect(() => {
    if (!mq) return;
    const on = (e: MediaQueryListEvent) => (wide = e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  });

  // --- shared sections ("Continue at"), each a table of its own under the script ---
  const uses = $derived.by(() => {
    const m = new Map<string, number>();
    eachBlock([conv.body, ...conv.sections.map(s => s.body)], b => { if (b.t === 'goto') m.set(b.to, (m.get(b.to) ?? 0) + 1); });
    return m;
  });
  /** The sections in the order a reader meets them, and every line's number over the script and them. */
  const order = $derived(sectionOrder(conv.body, conv.sections));
  const nums = $derived(lineNumbers([conv.body, ...order.map(i => conv.sections[i].body)]));
  /** A "Continue at" clicked: its section, scrolled to and marked for a moment. */
  let flash = $state('');
  function jump(id: string) {
    flash = id;
    const el = document.getElementById(`${uid}-sec-${id}`);
    // the window scrolls (scrollIntoView would also shift the page's fixed frame)
    if (el) scrollTo({ top: el.getBoundingClientRect().top + scrollY - innerHeight / 4, behavior: 'smooth' });
    setTimeout(() => { if (flash === id) flash = ''; }, 1600);
  }
  function addSection() {
    let n = conv.sections.length + 1;
    while (conv.sections.some(s => s.name === `Section ${n}`)) n++;
    conv.sections.push(newSection(`Section ${n}`, [newLine()]));
  }
  function removeSection(i: number) {
    const s = conv.sections[i];
    const n = uses.get(s.id) ?? 0;
    if (!confirm(n ? `${n} step${n === 1 ? ' continues' : 's continue'} at “${s.name}”. Delete the section anyway? ${n === 1 ? 'That step' : 'Those steps'} will need another section.` : `Delete the section “${s.name}”?`)) return;
    conv.sections.splice(i, 1);
  }
</script>

{#snippet inspector()}
  {#if found}<Inspector f={found} {sel} sections={conv.sections} {speakers} {headings} inline={!wide} />{/if}
{/snippet}

{#snippet tryIt()}
  <div class="pvbox"><PreviewPanel convKey={conv.key} /></div>
  <h4>Problems in this {word}</h4>
  <Problems only={index} compact />
{/snippet}

<article class="conv" class:wide>
  <header class="dochead">
    <p class="kind">{narration ? 'Narration event' : 'Conversation'} · {kindLabel(app.mod.pack, conv.type)}{conv.placement?.fragment ? '' : ' · not placed yet'}</p>
    <label class="vh" for="{uid}-title">Title of the {word}</label>
    <input id="{uid}-title" class="title" value={conv.title} oninput={e => setTitle((e.target as HTMLInputElement).value)} onchange={titleDone} placeholder="Title of the {word}" />
    <label class="vh" for="{uid}-sub">Subtitle, shown under the title</label>
    <input id="{uid}-sub" class="subtitle" bind:value={conv.subtitle} placeholder="Subtitle, shown under the title (e.g. a place: {narration ? 'Streets of Konstantium' : 'Palas Rezna'})" />
    <div class="tabs" role="tablist" aria-label="Parts of the {word}">
      {#each TABS as [t, label]}
        <button role="tab" aria-selected={tab === t} class:on={tab === t} onclick={() => (tab = t)}>{label}</button>
      {/each}
      {#if !wide}<a class="jump" href="#{uid}-try" onclick={e => { e.preventDefault(); document.getElementById(`${uid}-try`)?.scrollIntoView({ block: 'start' }); }}>Try it{errors ? ` · ${errors} problem${errors === 1 ? '' : 's'}` : ''}</a>{/if}
    </div>
  </header>

  <div class="work">
    <!-- a row clicked shows its inspector, even when it was already selected and "Try it" was open -->
    <div class="center" role="presentation" onclickcapture={e => { if ((e.target as HTMLElement)?.closest?.('[data-row]')) side = 'sel'; }}>
      {#if tab === 'lines'}
        <div class="settings">
          {#if narration}
            <div class="set">
              <span class="cap">Heading</span>
              <div class="hrow">
                <input value={head[0]} oninput={e => (conv.heading = joinHeading((e.target as HTMLInputElement).value, head[1]))} placeholder="Place, e.g. Geopolitico" aria-label="Heading: place" />
                <input value={head[1]} oninput={e => (conv.heading = joinHeading(head[0], (e.target as HTMLInputElement).value))} placeholder="Second line, e.g. Coverage Room" aria-label="Heading: second line" />
              </div>
              <small>A narration event plays in a black panel with no portraits, its heading in capitals over the Narrator’s lines. Write the lines as prose, the way a book tells a scene.</small>
            </div>
          {/if}
          <div class="set">
            <label class="cap" for="{uid}-music">Music</label>
            <select id="{uid}-music" bind:value={() => conv.music ?? MUSIC_KEEP, v => (conv.music = v)}>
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
            <small>{playing === 'stop' ? `The music fades out when the ${word} opens.`
              : playing ? `Plays “${trackName(playing)}” (${playing}) from the first line, looping, until other music plays.`
              : 'It plays no music of its own: the map’s music goes on, as before it opened.'}</small>
          </div>
        </div>
        <LineTable bind:blocks={conv.body} {sel} {speakers} sections={conv.sections} {headings} inline={wide ? undefined : inspector} {nums} onjump={jump} />

        <section class="secs" aria-label="Shared sections">
          {#each order.map(i => [conv.sections[i], i] as const) as [s, si] (s.id)}
            {@const n = uses.get(s.id) ?? 0}
            <div class="sechead" class:flash={flash === s.id} id="{uid}-sec-{s.id}">
              <span class="sno" aria-hidden="true">§</span>
              <input bind:value={s.name} aria-label="Name of the section" placeholder="Name of the section" />
              <small>{n === 0 ? 'Nothing continues here yet' : `${n} “Continue at” step${n === 1 ? '' : 's'} lead${n === 1 ? 's' : ''} here`}</small>
              <button class="tb" title="Delete this section" aria-label="Delete the section {s.name}" onclick={() => removeSection(si)}>×</button>
            </div>
            <LineTable bind:blocks={s.body} {sel} {speakers} sections={conv.sections} {headings} inline={wide ? undefined : inspector} empty="This section is empty." {nums} onjump={jump} />
          {/each}
          <div class="secadd">
            <button class="small" onclick={addSection}>+ Add a shared section</button>
            <small>A part that several “Continue at” steps go on to, written once. It plays to its end, then the {word} ends, unless it ends with a “Continue at” of its own.</small>
          </div>
        </section>
      {:else if tab === 'when'}
        <div class="pane">
          <WhenWhere bind:placement={conv.placement} bind:token={conv.token} bind:condition={conv.condition} bind:order={conv.order} canOrder self={conv.key} n={1}>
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

          <h3 class="part">It comes up again</h3>
          <p class="hint">The same lines can come up more than once, like a council that meets every war turn. Each time has its own title, moment, map place and rule; rules in the lines can tell the times apart.</p>
          {#each conv.repeats ?? [] as r, i (i)}
            <div class="rep">
              <div class="rephead"><b>Time {i + 2}</b>
                <button class="tb" title="Remove" aria-label="Remove time {i + 2}" onclick={() => conv.repeats!.splice(i, 1)}>×</button></div>
              <label class="box"><span>Title</span><input bind:value={r.title} placeholder="Title shown that time" /></label>
              <label class="box"><span>Subtitle</span><input bind:value={r.subtitle} placeholder="A short line under the title" /></label>
              <WhenWhere bind:placement={r.placement} bind:token={r.token} bind:condition={r.condition} self={r.key} n={1} />
              <KeyField el={r} hint="The game uses this name for this time. It must be unique." />
            </div>
          {/each}
          <button class="small" onclick={addRepeat}>+ It comes up another time</button>
        </div>
      {:else}
        <div class="pane">
          <div class="field"><span>When it starts, change memory</span><ChangeEditor bind:value={conv.onBegin} /></div>
          <div class="field"><span>When it ends, change memory</span><ChangeEditor bind:value={conv.onEnd} /></div>
          <KeyField el={conv}
            hint="The game uses this name to find the {word}. It follows the title until you change it here, and it must be unique. Everything in your mod that names it follows when it changes." />
        </div>
      {/if}

      {#if !wide}
        <section class="trynarrow" id="{uid}-try" aria-label="Try it">
          <h3 class="part">Try it</h3>
          {@render tryIt()}
        </section>
      {/if}
    </div>

    {#if wide}
      <aside class="right" aria-label={side === 'sel' && found ? 'Inspector' : 'Try it'}>
        <div class="seg" role="tablist" aria-label="Right column">
          <button role="tab" aria-selected={side === 'sel'} class:on={side === 'sel'} onclick={() => (side = 'sel')}>Selected</button>
          <button role="tab" aria-selected={side === 'try'} class:on={side === 'try'} onclick={() => (side = 'try')}>Try it{errors ? ` · ${errors}` : ''}</button>
        </div>
        {#if side === 'sel'}
          {#if found}{@render inspector()}
          {:else}<p class="none">Click a line in the script and write in it, right there. <b>Enter</b> starts the next line. Click a choice, a test or a change to set it up here.<br /><b>↑</b> and <b>↓</b> move through the rows; <b>{ALT}↑</b> and <b>{ALT}↓</b> move the selected step up and down. Or drag a row to where it should go.</p>{/if}
        {:else}
          {@render tryIt()}
        {/if}
      </aside>
    {/if}
  </div>
</article>

<style>
  .dochead { padding: 16px 24px 0; border-bottom: 1px solid var(--line); }
  .kind { margin: 0 0 2px; color: var(--muted); }
  .title { border-color: transparent; background: transparent; padding: 2px 6px; margin-left: -7px; width: calc(100% + 7px); font-size: 1.33rem; font-weight: 600; min-height: 0; }
  .subtitle { border-color: transparent; background: transparent; padding: 1px 6px; margin-left: -7px; width: calc(100% + 7px); color: var(--text-2); min-height: 0; }
  .title:hover:not(:focus), .subtitle:hover:not(:focus) { border-color: var(--line); }
  .tabs { display: flex; align-items: flex-end; gap: 18px; margin-top: 8px; }
  .tabs button { all: unset; cursor: pointer; padding: 6px 0 8px; color: var(--muted); border-bottom: 2px solid transparent; }
  .tabs button:hover { color: var(--text); }
  .tabs button.on { color: var(--text); border-color: var(--accent); font-weight: 500; }
  .tabs button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .jump { margin-left: auto; padding: 6px 0 8px; font-size: .93rem; }

  .work { display: grid; grid-template-columns: minmax(0, 1fr); }
  .wide .work { grid-template-columns: minmax(0, 1fr) 360px; }
  .center { min-width: 0; padding-bottom: 48px; }
  .settings { display: flex; flex-wrap: wrap; gap: 10px 24px; padding: 12px 24px 6px 56px; border-bottom: 1px solid var(--line-2); }
  .set { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 2px 12px; flex: 1 1 26rem; min-width: 0; }
  .set .cap { color: var(--muted); }
  .set select { max-width: 30rem; }
  .set small { grid-column: 2; color: var(--muted); font-size: .9rem; }
  .hrow { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .secs { padding: 4px 0 0; }
  .sechead { display: flex; align-items: center; gap: 10px; padding: 14px 24px 4px 14px; border-top: 1px solid var(--line); }
  .sno { width: 34px; text-align: right; color: var(--faint); font-variant-numeric: tabular-nums; flex: none; }
  .sechead input { max-width: 20rem; font-weight: 500; }
  .sechead { transition: background .4s; }
  .sechead.flash { background: var(--accent-soft); }
  .sechead small { color: var(--muted); }
  .secadd { display: flex; align-items: center; gap: 12px; padding: 14px 24px 0 56px; border-top: 1px solid var(--line-2); }
  .secadd small { color: var(--muted); font-size: .9rem; }
  .tb { min-height: 0; height: 24px; padding: 0 7px; border: none; background: transparent; color: var(--muted); border-radius: 5px; margin-left: auto; }
  .tb:hover:not(:disabled) { background: var(--bad-soft); color: var(--bad); }
  .pane { max-width: 54rem; padding: 18px 24px; }
  .pane .part { margin-top: 26px; }
  .rep { border-left: 2px solid var(--line); padding: 4px 0 4px 12px; margin: 10px 0; display: flex; flex-direction: column; gap: 8px; }
  .rephead { display: flex; justify-content: space-between; align-items: center; }
  .hint { color: var(--muted); margin: 0 0 8px; }
  .field { margin-bottom: 18px; }

  .right { position: sticky; top: calc(var(--topbar) + var(--guide, 0px)); align-self: start; height: calc(100vh - var(--topbar) - var(--guide, 0px) - var(--statusbar)); overflow: auto; overscroll-behavior: contain;
           border-left: 1px solid var(--line); padding: 12px 16px 24px; display: flex; flex-direction: column; gap: 10px; }
  .seg { display: flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; flex: none; }
  .seg button { flex: 1; min-height: 0; height: 26px; border: none; border-radius: 0; background: var(--bg); color: var(--muted); font-weight: 400; }
  .seg button + button { border-left: 1px solid var(--line); }
  .seg button.on { background: var(--surface); color: var(--text); font-weight: 500; }
  .none { color: var(--muted); margin: 6px 0; }
  /* the preview keeps a fixed height, its problems under it */
  .pvbox { display: flex; flex-direction: column; flex: none; height: min(30rem, 62vh); }
  .right h4, .trynarrow h4 { margin: 10px 0 0; font-size: 1rem; font-weight: 600; }
  .trynarrow { padding: 24px 16px 0; border-top: 1px solid var(--line); margin-top: 24px; }

  @media (max-width: 700px) {
    .dochead { padding: 12px 14px 0; }
    .settings { padding: 10px 12px 6px; }
    .set { grid-template-columns: minmax(0, 1fr); }
    .set small { grid-column: 1; }
    .secadd { padding-left: 12px; flex-direction: column; align-items: flex-start; }
    .sechead { padding-right: 12px; }
    .pane { padding: 14px 12px; }
    .tabs { gap: 14px; overflow-x: auto; }
    .tabs button { white-space: nowrap; }
  }
</style>
