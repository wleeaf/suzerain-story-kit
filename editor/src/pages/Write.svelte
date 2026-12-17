<script lang="ts">
  import { app, build, dxFor } from '../lib/state.svelte.ts';
  import { route } from '../lib/router.svelte.ts';
  import { newMod, renameMod, folderIsAuto, folderFor, folderTies } from '../lib/model.ts';
  import { TYPES, typeById, type ContentType } from '../lib/types/index.ts';
  import { forgetToggles, goNow, addItem, addConversation, panel, setPanel } from '../lib/write.svelte.ts';
  import { hasNarration, isNarration } from '../lib/kinds.ts';
  import { storyName, storyPacks } from '../lib/gameindex.ts';
  import { ofStory } from '../lib/types/schema.ts';
  import { FIRST_KIT, compareVersions } from '../lib/kitversion.ts';
  import ConversationEditor from '../components/ConversationEditor.svelte';
  import ItemForm from '../components/ItemForm.svelte';
  import ItemPreview from '../components/ItemPreview.svelte';
  import PreviewPanel from '../components/PreviewPanel.svelte';
  import Problems from '../components/Problems.svelte';
  import OpenMod from '../components/OpenMod.svelte';
  import Memory from '../components/Memory.svelte';
  import Translations from '../components/Translations.svelte';
  import AudioLibrary from '../components/AudioLibrary.svelte';
  import WarWizard from '../components/WarWizard.svelte';
  import NarrativeWarWizard from '../components/NarrativeWarWizard.svelte';
  import { download } from '../lib/exporter.ts';
  import { osPath } from '../lib/paths.ts';
  import { modZipNow } from '../lib/sync.svelte.ts';
  import type { Mod } from '../lib/model.ts';
  import LessonGuide from '../components/LessonGuide.svelte';
  import { follow } from '../lib/guide.svelte.ts';

  // #/write, #/write/<n> (a conversation), #/write/item/<id> (any other content), #/write/memory, #/write/translations,
  // #/write/audio
  const sub = $derived(route.path.split('/').filter(Boolean)[1] ?? '');
  const itemId = $derived(sub === 'item' ? route.path.split('/').filter(Boolean)[2] ?? '' : '');
  const index = $derived(/^\d+$/.test(sub) ? Number(sub) : -1);
  const conv = $derived(index >= 0 ? app.mod.conversations[index] : undefined);
  const itemIndex = $derived(itemId ? app.mod.items.findIndex(i => i.id === itemId) : -1);
  const item = $derived(itemIndex >= 0 ? app.mod.items[itemIndex] : undefined);
  const ofType = (ty: ContentType) => app.mod.items.filter(i => i.type === ty.id);
  const total = $derived(app.mod.conversations.length + app.mod.items.length);
  // A number that isn't (or is no longer) a conversation, or an unknown page, shows the overview under its own address.
  $effect(() => { if (sub && sub !== 'memory' && sub !== 'translations' && sub !== 'audio' && sub !== 'war' && sub !== 'narrativewar' && !conv && !item) goNow('/write', true); });
  // The folder name: lowercase letters, digits and dashes, never empty.
  const folderId = (v: string) => v.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  function fresh() {
    if (!confirm('Start a new, empty mod? The one you are editing now is replaced. Download it first if you want to keep it.')) return;
    app.mod = newMod(app.mod.pack); forgetToggles(); goNow('/write');
    window.scrollTo(0, 0);
  }
  const packs = $derived(storyPacks(app.index, app.mod.pack));
  /** Why the folder name stays as it is although the name changed: what is named after it. Renaming those everywhere
   *  could break rules and saves, so the folder keeps its name and the writer decides. */
  const folderStuck = $derived.by(() => {
    if (!folderIsAuto(app.mod) || app.mod.id === (folderFor(app.mod.name) || 'my-mod')) return '';
    const t = folderTies(app.mod);
    const n = t.memory.length;
    const what = [n === 1 ? `a memory item (${t.memory[0]})` : n ? `${n} memory items (${t.memory[0]} and ${n - 1} more)` : '',
      t.pictures === 1 ? 'a picture' : t.pictures ? `${t.pictures} pictures` : '',
      t.audio === 1 ? 'a music or sound file' : t.audio ? `${t.audio} music and sound files` : ''].filter(Boolean).join(' and ');
    return what ? `Your mod already has ${what} named after the folder “${app.mod.id}”, so the folder keeps its name and nothing breaks. You can still type another folder name here; then check Part C for problems.` : '';
  });
  /** The common things a new writer comes to make, each with what starts it and the lesson that shows how. */
  const ALL_STARTS: { what: string; how: string; lesson: string; start: () => void; needs?: string[] }[] = $derived([
    { what: 'A scene: someone visits, the player answers', how: 'A new conversation with lines and a choice; each answer can change a value.', lesson: 'first', start: () => addConversation() },
    ...(hasNarration(app.mod.pack) ? [{ what: 'A narration event: a scene told as prose, full screen', how: 'Like a broadcast or “A Walk Outside”: the Narrator’s lines under a heading, no portraits, with the player’s choices.', lesson: 'first', start: () => addConversation(true) }] : []),
    { what: 'A news article', how: 'In one of the story’s newspapers, on a turn or after something happened.', lesson: 'news', start: () => addItem(typeById('news')!), needs: ['NewsCategoryData'] },
    { what: 'A decision on the map', how: 'A card with a few options, each with its own rule and changes.', lesson: 'decision', start: () => addItem(typeById('decision')!), needs: ['DecisionData'] },
    { what: 'Change a line of a game conversation, or add an answer to it', how: 'Pick the conversation, click its line, choose what to do.', lesson: 'convedit', start: () => addItem(typeById('convedit')!) },
    { what: 'Rewrite one of the game’s texts', how: 'The title or text of a news article, report, decision and more.', lesson: 'textedit', start: () => addItem(typeById('textedit')!) },
    { what: 'Change one of the game’s decrees', how: 'Its wording, cost, rules, what signing it does, the councillors’ reactions.', lesson: 'decreeedit', start: () => addItem(typeById('decreeedit')!), needs: ['DecreeData'] },
  ]);
  /** Only what the story has: a story without newspapers or decrees in the game index (The Neutral Lens) isn't offered
   *  news articles or decree changes. Without the index, everything is offered. */
  const STARTS = $derived(ALL_STARTS.filter(s => !s.needs || !app.index || s.needs.some(f => ofStory(app.index, f, app.mod.pack).length > 0)));
  // A new writer with an empty mod gets a simple first screen: name it, add a first conversation. Once the mod has
  // something in it, or the writer asks for the whole page once, the full overview shows (kept in this browser).
  const FULL_KEY = 'modkit.fullOverview';
  let fullAsked = $state((() => { try { return localStorage.getItem(FULL_KEY) === '1'; } catch { return false; } })());
  function showFull(v: boolean) {
    fullAsked = v;
    try { if (v) localStorage.setItem(FULL_KEY, '1'); else localStorage.removeItem(FULL_KEY); } catch { /* not kept: fine */ }
  }
  const simple = $derived(total === 0 && !fullAsked);
  const errorCount = $derived((build.out?.problems ?? []).filter(p => p.level === 'error').length);
  let zipping = $state(false);
  async function downloadNow() {
    if (!build.out) return;
    if (errorCount && !confirm(`Your mod still has ${errorCount} problem${errorCount === 1 ? '' : 's'} marked red. The game may skip those parts. Download anyway?`)) return;
    zipping = true;
    try { const z = await modZipNow(app.mod.id); if (z) download(`${app.mod.id}-${app.mod.version}.zip`, z); }
    catch (e: any) { alert('The zip couldn’t be made: ' + e.message); }
    finally { zipping = false; }
  }
</script>

{#snippet nameBox()}
  <label class="box"><span>Name</span><input bind:value={() => app.mod.name, v => renameMod(app.mod, v)} placeholder="e.g. Hugo’s Secrets" /><small>Shown in the game’s mod list and the load report.{#if simple}{' '}Its folder in <code>StoryMods</code>: <code>{app.mod.id}</code>.{/if}</small></label>
{/snippet}
{#snippet storyBox()}
  <label class="box"><span>Story</span>
    <select bind:value={app.mod.pack} disabled={!packs.length}>
      {#each packs as p}<option value={p.NameInDatabase}>{p.DisplayName}</option>{/each}
      {#if !packs.length}<option value={app.mod.pack}>{storyName(app.index, app.mod.pack)}</option>{/if}
    </select><small>Your conversations happen in this story. The lessons use Rizia.{#if !packs.length} Connect the game to choose another.{/if}</small></label>
{/snippet}

<div class="ws" class:with-side={(!!conv || !!item) && panel.open}>
  <div class="sheet" id="write-main" tabindex="-1">
    <LessonGuide />
    {#key sub + itemId}
    <div class="pane">
    {#if sub === 'memory'}
      <Memory />
    {:else if sub === 'translations'}
      <Translations />
    {:else if sub === 'audio'}
      <AudioLibrary />
    {:else if sub === 'war'}
      <WarWizard />
    {:else if sub === 'narrativewar'}
      <NarrativeWarWizard />
    {:else if conv}
      <ConversationEditor bind:conv={app.mod.conversations[index]} />
    {:else if item}
      <ItemForm bind:item={app.mod.items[itemIndex]} />
    {:else if simple}
      <section class="overview first">
        <h1>Start your mod</h1>
        <p class="lead">Two steps to begin. Everything else can wait.</p>
        {#if !app.index}
          <div class="callout warn"><b>First, set up.</b> The editor needs your game connected to know its characters, places and turns. <a href="#/setup">Go to Set up</a>; it takes about ten minutes, once.</div>
        {/if}
        <ol class="fs">
          <li>
            <h2><span class="fsn" aria-hidden="true">1</span>Name your mod</h2>
            <div class="boxes form">{@render nameBox()}{@render storyBox()}</div>
          </li>
          <li>
            <h2><span class="fsn" aria-hidden="true">2</span>Add your first conversation</h2>
            <p>A scene on the map: a character speaks, the player picks an answer, and the answer can change the story.</p>
            <button class="primary big" onclick={() => addConversation()}>+ Add your first conversation</button>
            <p class="hint">New to this? <button class="linkish" onclick={() => follow('first')}>Follow the lesson step by step</button>: its steps stay at the top of this page while you work.</p>
          </li>
        </ol>
        <p class="else">Something else in mind? <button class="linkish" onclick={() => showFull(true)}>Show the whole page</button>, with every kind of content and the download.</p>
        <OpenMod />
      </section>
    {:else}
      <section class="overview">
        <h1>Your mod</h1>
        <p class="lead">Name your mod and choose which story it adds to. Then add conversations, news, decrees, decisions and more from the list on the left. When you are done, download it at the bottom of this page.</p>
        {#if !app.index}
          <div class="callout warn"><b>Your game isn’t connected yet.</b> The editor needs it to know the characters, places and turns. <a href="#/setup">Finish setting up</a> (step 3).</div>
        {/if}
        <details class="starts" open={total === 0}>
          <summary>What do you want to make?</summary>
          <ul>
            {#each STARTS as s}
              <li><button class="start" onclick={s.start}><b>{s.what}</b><span>{s.how}</span></button><a class="lesson" href="#/learn/{s.lesson}">How, step by step</a></li>
            {/each}
          </ul>
          <p class="hint">Everything else the kit can make is in the list on the left, in groups: Story, Government, Press, Map, War, Game edits and Advanced. Each kind has a lesson under <a href="#/learn">Learn</a>.</p>
        </details>

        <h2 class="part"><span class="pn">Part A</span>Name and story</h2>
        <div class="boxes form">
          {@render nameBox()}
          {@render storyBox()}
          <label class="box"><span>Folder name</span><input bind:value={() => app.mod.id, v => (app.mod.id = folderId(v))} onchange={() => { app.mod.id = app.mod.id.replace(/^-+|-+$/g, '') || 'my-mod'; }} spellcheck="false" /><small>Your mod’s folder in <code>StoryMods</code>. Lowercase letters, digits and dashes.{#if folderIsAuto(app.mod) && !folderStuck}{' '}It follows the name until you type one here.{/if}</small>
            {#if folderStuck}<small class="note" role="note"><b>No longer follows the name.</b> {folderStuck}</small>{/if}</label>
          <label class="box"><span>Version</span><input bind:value={app.mod.version} /><small>Raise it when you share an update, e.g. 0.2.0.</small></label>
          <label class="box wide"><span>Description</span><textarea bind:value={app.mod.description} rows="3" placeholder="What your mod adds, in a sentence or two"></textarea></label>
        </div>

        <h2 class="part"><span class="pn">Part B</span>Contents</h2>
        {#if total === 0}
          <div class="callout tip"><b>Nothing written yet.</b> <button class="linkish" onclick={() => showFull(false)}>Back to the simple start</button>. Pick one of the things under “What do you want to make?” above, click <b>+ New …</b> in the list on the left, or follow <a href="#/learn/first">the first lesson</a>, which writes a conversation with you.</div>
        {:else}
          {#if app.mod.conversations.length}
            <h3 class="group">Conversations</h3>
            <ul class="convs">
              {#each app.mod.conversations as c, i}
                <li><a href="#/write/{i}"><span class="ct">{c.title || 'Untitled'}</span><span class="muted">{c.body.length} step{c.body.length === 1 ? '' : 's'}{c.placement?.fragment ? '' : ' · not placed yet'}</span></a></li>
              {/each}
            </ul>
          {/if}
          {#each TYPES as ty (ty.id)}
            {#if ofType(ty).length}
              <h3 class="group">{ty.plural}</h3>
              <ul class="convs">
                {#each ofType(ty) as it (it.id)}
                  <li><a href="#/write/item/{it.id}"><span class="ct">{it.title || 'Untitled'}</span><span class="muted">{ty.summary?.(it, app.index, app.mod) ?? ty.label}</span></a></li>
                {/each}
              </ul>
            {/if}
          {/each}
        {/if}

        <h2 class="part"><span class="pn">Part C</span>Problems</h2>
        {#if build.error}
          <div class="callout bad" role="alert"><b>The editor couldn’t check your mod:</b> {build.error.replace(/\.$/, "")}. That is a bug in the editor; please report it with this message. Until a check succeeds, the problems below may be out of date. Changing back what you changed last may get it going again.</div>
        {/if}
        <Problems />

        <h2 class="part"><span class="pn">Part D</span>Download</h2>
        <p>Download your mod as a zip. To put it in the game, extract it into the <code>StoryMods</code> folder in the game folder, so that <code>{osPath(`StoryMods/${app.mod.id}/mod.json`)}</code> exists, and start the game. <a href="#/test">Test in game</a> shows each step, where to find what you made, and how to read the game’s load report if something doesn’t show up.</p>
        <div class="row">
          <button class="primary" onclick={downloadNow} disabled={!build.out || zipping}>Download {app.mod.id}-{app.mod.version}.zip</button>
          <a class="btn" href="#/test">How to install and test it</a>
        </div>
        {#if !build.out}<p class="hint">{!app.index ? 'Connect your game first (Set up, step 3): the editor needs it to build the mod.' : build.error ? 'Your mod can’t be built until the editor can check it (see Part C).' : 'Preparing your mod…'}</p>
        {:else if build.out.requires}
          {@const need = build.out.requires.version}
          <p class="hint">Players need the Story Kit {need} or newer{build.out.requires.because.length ? ` (for its ${build.out.requires.because.join(' and ')})` : ''}.{#if need !== FIRST_KIT}
            {' '}Story Kit {FIRST_KIT} doesn’t check this: it still loads the mod, without {build.out.requires.because.length > 1 ? 'these features' : 'this feature'}.{#if compareVersions(need, '0.2.0') > 0}{' '}Kits from 0.2.0 that are older than {need} tell players to update.{/if}{/if}</p>
        {/if}
        <p class="hint">Your work is kept only in this browser, so the zip you download is your backup: download it now and then. It holds the whole project, pictures too, and you can open it here again on any computer.</p>
        <OpenMod />
        <div class="row">
          <button class="ghost" onclick={fresh}>Start a new mod</button>
        </div>
      </section>
    {/if}
    </div>
    {/key}
  </div>

  {#if (conv || item) && !panel.open}
    <button class="reopen" onclick={() => setPanel(true)} aria-label="Show the preview and problems">Preview & problems</button>
  {/if}
  {#if (conv || item) && panel.open}
    <aside class="side" aria-label="Preview and problems">
      <div class="sidehead"><b>{item && item.type !== 'convedit' ? 'Preview' : 'Try it'}</b><button class="ghost small" onclick={() => setPanel(false)} title="Hide this panel for a wider form">Hide</button></div>
      {#if item && item.type === 'convedit'}
        <p class="sub">The game’s conversation with your edits.</p>
        {#if build.out?.graphs[`edit:${item.key}`]}<PreviewPanel convKey={`edit:${item.key}`} />
        {:else}<p class="side-none">{dxFor(app.mod.pack) ? 'Pick a conversation to play it here, with your edits.' : 'Connect the dialogue index (Set up, step 3), then pick a conversation to play it here.'}</p>{/if}
        <h4>Problems in these edits</h4>
        <Problems item={item.id} compact />
      {:else if item}
        <p class="sub">Roughly as the game shows it.</p>
        <ItemPreview {item} />
        <h4>Problems in this {typeById(item.type)?.label ?? 'item'}</h4>
        <Problems item={item.id} compact />
      {:else if conv}
        <p class="sub">Plays as the game does.</p>
        <PreviewPanel convKey={conv.key} />
        <h4>Problems in this {isNarration(conv) ? 'narration event' : 'conversation'}</h4>
        <Problems only={index} compact />
      {/if}
    </aside>
  {/if}
</div>

<style>
  .ws { display: grid; grid-template-columns: minmax(0, 1fr); min-height: 100vh; }
  .ws.with-side { grid-template-columns: minmax(0, 1fr) 23rem; }
  .sheet { min-width: 0; padding: 2rem 2.5rem 6rem; }
  .sheet:focus { outline: none; }
  .overview { max-width: 54rem; margin: 0 auto; }
  .fs { list-style: none; padding: 0; margin: 1.4rem 0 0; display: flex; flex-direction: column; gap: 1rem; }
  .fs > li { padding: 1rem 1.2rem 1.2rem; border: 1px solid var(--line); border-radius: 8px; background: var(--surface-2); }
  .fs h2 { display: flex; align-items: center; gap: .6rem; margin: 0 0 .6rem; font-size: 1.25rem; }
  .fsn { display: grid; place-items: center; flex: none; width: 1.9rem; height: 1.9rem; border-radius: 50%; background: var(--accent); color: var(--on-fill); font-size: .95rem; }
  .fs p { margin: 0 0 .8rem; }
  .fs .hint { margin: .8rem 0 0; }
  .else { margin-top: 1.4rem; color: var(--text-2); }
  .linkish { all: unset; cursor: pointer; color: var(--accent); text-decoration: underline; font-weight: 600; }
  .linkish:hover { color: var(--accent-2); }
  .linkish:focus-visible, .linkish:focus-within { outline: 2px solid var(--focus); outline-offset: 2px; }
  .starts { border: 1px solid var(--line); border-radius: 8px; padding: .2rem 1rem .8rem; margin: 1.2rem 0 1.8rem; background: var(--surface-2); }
  .starts summary { padding: .6rem 0; font-weight: 650; font-size: 1.02rem; display: flex; align-items: center; }
  .starts ul { list-style: none; margin: .2rem 0 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: .6rem; }
  .starts li { display: flex; flex-direction: column; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); }
  .starts li:hover { border-color: var(--accent); }
  .start { all: unset; box-sizing: border-box; flex: 1; display: flex; flex-direction: column; gap: .15rem; cursor: pointer; padding: .7rem .85rem .3rem; border-radius: 8px 8px 0 0; }
  .start:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .start b { font-weight: 650; color: var(--accent-2); }
  .start span { font-size: .9rem; color: var(--text-2); line-height: 1.4; }
  .lesson { align-self: flex-start; margin: 0 .85rem .6rem; font-size: .86rem; }
  .starts .hint { margin-top: .8rem; }
  h2.part { margin-top: 2.4rem; }
  .form { margin-top: .4rem; }
  .wide { grid-column: 1 / -1; }
  .box .note { display: block; margin-top: .4rem; padding: .4rem .6rem; border-left: 3px solid var(--warn-mark); background: var(--warn-soft); color: var(--text); border-radius: 4px; }
  h3.group { margin: 1.2rem 0 .4rem; font-size: .95rem; color: var(--text-2); }
  .convs { list-style: none; padding: 0; margin: 0; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
  .convs li + li { border-top: 1px solid var(--line-2); }
  .convs a { display: flex; align-items: baseline; gap: .8rem; padding: .6rem .9rem; color: var(--text); text-decoration: none; }
  .convs a:hover { background: var(--accent-soft); }
  .ct { font-weight: 600; color: var(--accent-2); }
  .convs .muted { flex: 1; font-size: .88rem; }

  /* the preview and problems, beside the form */
  .side { position: sticky; top: 0; height: 100vh; overflow: auto; overscroll-behavior: contain; padding: 1rem 1rem 2rem; display: flex; flex-direction: column; gap: .5rem; background: var(--bg); border-left: 1px solid var(--line); }
  .sidehead { display: flex; align-items: center; justify-content: space-between; gap: .5rem; }
  .sidehead b { font-size: 1.05rem; }
  .sub { margin: -.4rem 0 .2rem; font-size: .85rem; color: var(--muted); }
  h4 { margin: 1rem 0 0; font-size: .98rem; }
  .side-none { margin: .3rem 0; color: var(--muted); font-size: .9rem; }
  .reopen { position: fixed; right: 0; top: 50%; z-index: 20; writing-mode: vertical-rl; transform: translateY(-50%) rotate(180deg); border-radius: 0 var(--radius) var(--radius) 0;
            padding: .9rem .35rem; min-height: 0; font-size: .85rem; background: var(--surface); box-shadow: 0 2px 8px #0002; }

  @media (max-width: 1280px) {
    .ws.with-side { grid-template-columns: minmax(0, 1fr) 20rem; }
    .sheet { padding: 1.6rem 1.6rem 5rem; }
  }
  @media (max-width: 1100px) {
    .ws.with-side { grid-template-columns: minmax(0, 1fr); }
    .side { position: static; height: auto; border-left: none; border-top: 1px solid var(--line); padding: 1.4rem 1.2rem 3rem; }
  }
  @media (max-width: 760px) {
    .starts ul { grid-template-columns: 1fr; }
    .sheet { padding: 1.2rem 1rem 4rem; }
  }
</style>
