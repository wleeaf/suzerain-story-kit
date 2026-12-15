<script lang="ts" module>
  // Which families of the sidebar the writer opened or closed, kept while the page is open (until another mod opens).
  const toggled: Record<string, boolean> = $state({});
  const forgetToggles = () => { for (const k of Object.keys(toggled)) delete toggled[k]; };
</script>

<script lang="ts">
  import { app, build, dxFor } from '../lib/state.svelte.ts';
  import { route, go } from '../lib/router.svelte.ts';
  import { newConversation, keyFor, newMod, migrateMod, usedKeys, renameMod, folderIsAuto, folderFor, folderTies } from '../lib/model.ts';
  import { TYPES, FAMILIES, familyOf, typeById, newItem, searchText, type ContentType, type Family } from '../lib/types/index.ts';
  import ConversationEditor from '../components/ConversationEditor.svelte';
  import ItemForm from '../components/ItemForm.svelte';
  import ItemPreview from '../components/ItemPreview.svelte';
  import PreviewPanel from '../components/PreviewPanel.svelte';
  import Problems from '../components/Problems.svelte';
  import Memory from '../components/Memory.svelte';
  import DocHead from '../components/DocHead.svelte';
  import WarWizard from '../components/WarWizard.svelte';
  import NarrativeWarWizard from '../components/NarrativeWarWizard.svelte';
  import { download } from '../lib/exporter.ts';
  import { modZipNow } from '../lib/sync.svelte.ts';
  import type { Mod } from '../lib/model.ts';

  // #/write, #/write/<n> (a conversation), #/write/item/<id> (any other content), #/write/memory
  const sub = $derived(route.path.split('/').filter(Boolean)[1] ?? '');
  const itemId = $derived(sub === 'item' ? route.path.split('/').filter(Boolean)[2] ?? '' : '');
  const index = $derived(/^\d+$/.test(sub) ? Number(sub) : -1);
  const conv = $derived(index >= 0 ? app.mod.conversations[index] : undefined);
  const itemIndex = $derived(itemId ? app.mod.items.findIndex(i => i.id === itemId) : -1);
  const item = $derived(itemIndex >= 0 ? app.mod.items[itemIndex] : undefined);
  const problemCount = (i?: number) => (build.out?.problems ?? []).filter(p => (i === undefined || p.conv === i) && p.level === 'error').length;
  const itemProblems = (id: string) => (build.out?.problems ?? []).filter(p => p.item === id && p.level === 'error').length;
  const ofType = (ty: ContentType) => app.mod.items.filter(i => i.type === ty.id);
  const total = $derived(app.mod.conversations.length + app.mod.items.length);

  // The sidebar groups the kinds of content into families. A family the mod uses is open, the others closed (their
  // summary names what is inside); the writer can open or close any, and the family of what is open opens itself.
  const famTypes = (f: Family) => f.types.map(t => typeById(t)!).filter(Boolean);
  const famCount = (f: Family) => (f.conversations ? app.mod.conversations.length : 0) + app.mod.items.filter(i => f.types.includes(i.type)).length;
  const famKinds = (f: Family) => [...(f.conversations ? ['Conversations'] : []), ...famTypes(f).map(t => t.plural)].map((k, i) => i ? k.toLowerCase() : k).join(', ');
  const famOpen = (f: Family) => toggled[f.id] ?? (famCount(f) > 0 || (f.id === 'story' && total === 0));
  const currentFamily = $derived(conv ? 'story' : item ? familyOf(item.type)?.id : sub === 'war' ? 'war' : sub === 'narrativewar' ? 'story' : undefined);
  $effect(() => { if (currentFamily) toggled[currentFamily] = true; });

  function addItem(ty: ContentType) {
    const it = newItem(app.mod, ty);
    const f = familyOf(ty.id); if (f) toggled[f.id] = true;
    app.mod.items.push(it);
    go(`/write/item/${it.id}`);
    focusForm();
  }
  /** After a new item or conversation opens, the cursor goes to its first box (its title), for keyboard users too; the
   *  title it was given is selected, so typing replaces it. */
  function focusForm() {
    setTimeout(() => {
      const el = sheet?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input:not([type=search]), textarea');
      el?.focus({ preventScroll: true }); el?.select();
    }, 60);
  }
  function removeItem(id: string) {
    const it = app.mod.items.find(i => i.id === id);
    if (!it || !confirm(`Delete “${it.title || 'Untitled'}”? This can’t be undone.`)) return;
    app.mod.items.splice(app.mod.items.indexOf(it), 1);
    if (itemId === id) goNow('/write');
  }

  // Find: titles and every text of conversations and items.
  let query = $state('');
  const found = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const convs = app.mod.conversations.map((c, i) => ({ href: `#/write/${i}`, title: c.title, mark: 'C', on: index === i, text: JSON.stringify(c).toLowerCase() }));
    const items = app.mod.items.map(i => ({ href: `#/write/item/${i.id}`, title: i.title, mark: typeById(i.type)?.icon ?? '?', on: itemId === i.id, text: searchText(i) }));
    return [...convs, ...items].filter(x => x.text.includes(q));
  });

  function addConversation() {
    const c = newConversation(keyFor(app.mod, 'New conversation'));
    let n = 2;
    while (app.mod.conversations.some(o => o.title === c.title) || usedKeys(app.mod).has(c.key)) { c.title = `New conversation ${n}`; c.key = keyFor(app.mod, c.title); n++; }
    app.mod.conversations.push(c);
    toggled.story = true;
    go(`/write/${app.mod.conversations.length - 1}`);
    focusForm();
  }
  /** Change the route now, so the editor never shows a conversation under another one's number, even for a moment. */
  function goNow(path: string, replace = false) {
    if (replace) history.replaceState(history.state, '', '#' + path); else go(path);
    route.path = path;
  }
  function remove(i: number) {
    if (!confirm(`Delete “${app.mod.conversations[i].title || 'Untitled'}”? This can’t be undone.`)) return;
    const open = index;
    app.mod.conversations.splice(i, 1);
    // the open conversation stays open, one number up if it came after the deleted one
    if (open === i) goNow('/write');
    else if (open > i) goNow(`/write/${open - 1}`, true);
  }
  // A number that isn't (or is no longer) a conversation, or an unknown page, shows the overview under its own address.
  $effect(() => { if (sub && sub !== 'memory' && sub !== 'war' && sub !== 'narrativewar' && !conv && !item) goNow('/write', true); });
  const isProject = (m: any) => m && m.format === 1 && Array.isArray(m.conversations) && Array.isArray(m.variables ?? []) && Array.isArray(m.items ?? [])
    && ['id', 'name', 'version', 'description', 'pack', 'idSeed'].every(k => m[k] === undefined || typeof m[k] === 'string')
    && m.conversations.every((c: any) => c && typeof c.key === 'string' && Array.isArray(c.body))
    && (m.variables ?? []).every((v: any) => v && typeof v.name === 'string');
  async function openProject(e: Event) {
    const input = e.target as HTMLInputElement, f = input.files?.[0];
    input.value = ''; // so the same file can be chosen again
    if (!f) return;
    try {
      const m = JSON.parse(await f.text());
      if (!isProject(m)) throw new Error();
      if ((app.mod.conversations.length || app.mod.items.length) && !confirm('Open this project? It replaces the mod you are editing now.')) return;
      app.mod = migrateMod({ ...newMod(typeof m.pack === 'string' ? m.pack : undefined), ...m, variables: m.variables ?? [] }); forgetToggles(); goNow('/write');
    } catch { alert('That file isn’t a Story Kit project. Pick the file called project.modkit.json from inside a mod folder.'); }
  }
  // The folder name: lowercase letters, digits and dashes, never empty.
  const folderId = (v: string) => v.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  function fresh() {
    if (!confirm('Start a new, empty mod? The one you are editing now is replaced. Download it first if you want to keep it.')) return;
    app.mod = newMod(app.mod.pack); forgetToggles(); goNow('/write');
    window.scrollTo(0, 0);
  }
  const packs = $derived(app.index?.storypacks ?? []);
  /** Why the folder name stays as it is although the name changed: what is named after it. Renaming those everywhere
   *  could break rules and saves, so the folder keeps its name and the writer decides. */
  const folderStuck = $derived.by(() => {
    if (!folderIsAuto(app.mod) || app.mod.id === (folderFor(app.mod.name) || 'my-mod')) return '';
    const t = folderTies(app.mod);
    const n = t.memory.length;
    const what = [n === 1 ? `a memory item (${t.memory[0]})` : n ? `${n} memory items (${t.memory[0]} and ${n - 1} more)` : '',
      t.pictures === 1 ? 'a picture' : t.pictures ? `${t.pictures} pictures` : ''].filter(Boolean).join(' and ');
    return what ? `Your mod already has ${what} named after the folder “${app.mod.id}”, so the folder keeps its name and nothing breaks. You can still type another folder name here; then check Part C for problems.` : '';
  });
  /** The common things a new writer comes to make, each with what starts it and the lesson that shows how. */
  const STARTS: { what: string; how: string; lesson: string; start: () => void }[] = [
    { what: 'A scene: someone visits, the player answers', how: 'A new conversation with lines and a choice; each answer can change a value.', lesson: 'first', start: () => addConversation() },
    { what: 'A news article', how: 'In one of the story’s newspapers, on a turn or after something happened.', lesson: 'news', start: () => addItem(typeById('news')!) },
    { what: 'A decision on the map', how: 'A card with a few options, each with its own rule and changes.', lesson: 'decision', start: () => addItem(typeById('decision')!) },
    { what: 'Change a line of a game conversation, or add an answer to it', how: 'Pick the conversation, click its line, choose what to do.', lesson: 'convedit', start: () => addItem(typeById('convedit')!) },
    { what: 'Rewrite one of the game’s texts', how: 'The title or text of a news article, report, decision and more.', lesson: 'textedit', start: () => addItem(typeById('textedit')!) },
    { what: 'Change one of the game’s decrees', how: 'Its wording, cost, rules, what signing it does, the councillors’ reactions.', lesson: 'decreeedit', start: () => addItem(typeById('decreeedit')!) },
  ];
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
  let sheet: HTMLElement | undefined = $state();
</script>

<div class="ws" class:with-side={!!conv || !!item}>
  <aside class="rail">
    <div class="card-rail">
      <button class="skip" onclick={() => sheet?.focus()}>Skip to the form</button>
      <p class="cardhead" aria-hidden="true"><span>Register</span><span>No. {String(total).padStart(3, '0')}</span></p>
      <a class="modcard" class:on={sub === ''} href="#/write">
        <span class="mc"><small>File</small><b>{app.mod.name || 'My mod'}</b><small class="ov">Overview</small></span>
      </a>
      <label class="find"><span class="vh">Find in your mod</span><input type="search" bind:value={query} placeholder="Find in your mod…" /></label>
      {#if query.trim()}
        <div class="label">Found</div>
        {#each found as f}
          <a class="nav" class:on={f.on} href={f.href} title={f.title || 'Untitled'}><span class="no" aria-hidden="true">{f.mark}</span><span class="t">{f.title || 'Untitled'}</span></a>
        {:else}<p class="nores">Nothing in your mod matches “{query.trim()}”.</p>{/each}
      {:else}
      {#each FAMILIES as f (f.id)}
        {@const n = famCount(f)}
        <details class="fam" open={famOpen(f)}>
          <summary onclick={e => { e.preventDefault(); toggled[f.id] = !famOpen(f); }}><span class="fn">{f.name}</span>{#if n}<small class="cnt" aria-label="{n} in your mod">{n}</small>{/if}<span class="kinds">{famKinds(f)}</span></summary>
          {#if f.conversations}
            <div class="label">Conversations</div>
            <div class="convlist">
              {#each app.mod.conversations as c, i}
                <div class="item" class:on={index === i}>
                  <a class="nav" href="#/write/{i}" title={c.title || 'Untitled'}>
                    <span class="no" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                    <span class="t">{c.title || 'Untitled'}</span>
                    {#if problemCount(i)}<span class="bad" title="Has problems">●</span>{/if}
                  </a>
                  <button class="ghost small x" title="Delete" aria-label="Delete {c.title || 'Untitled'}" onclick={() => remove(i)}>✕</button>
                </div>
              {/each}
            </div>
            <button class="small new" onclick={addConversation}>+ New conversation</button>
          {/if}
          {#each famTypes(f) as ty (ty.id)}
            <div class="label">{ty.plural}</div>
            <div class="convlist">
              {#each ofType(ty) as it, k (it.id)}
                <div class="item" class:on={itemId === it.id}>
                  <a class="nav" href="#/write/item/{it.id}" title={it.title || 'Untitled'}>
                    <span class="no" aria-hidden="true">{ty.icon}{k + 1}</span>
                    <span class="t">{it.title || 'Untitled'}</span>
                    {#if itemProblems(it.id)}<span class="bad" title="Has problems">●</span>{/if}
                  </a>
                  <button class="ghost small x" title="Delete" aria-label="Delete {it.title || 'Untitled'}" onclick={() => removeItem(it.id)}>✕</button>
                </div>
              {/each}
            </div>
            <button class="small new" onclick={() => addItem(ty)}>+ New {ty.label}</button>
            {#if ty.id === 'warop'}<a class="small new btn" class:on={sub === 'war'} href="#/write/war">+ New war (wizard)</a>{/if}
            {#if ty.id === 'decision'}<a class="small new btn" class:on={sub === 'narrativewar'} href="#/write/narrativewar">+ New war told in decisions</a>{/if}
          {/each}
        </details>
      {/each}
      {/if}
      <div class="label">Your mod</div>
      <a class="nav" class:on={sub === 'memory'} href="#/write/memory">
        <span class="no" aria-hidden="true">M</span><span class="t">Story memory</span><small class="cnt">{app.mod.variables.length}</small></a>
      <a class="nav" href="#/test"><span class="no" aria-hidden="true">→</span><span class="t">Download mod →</span></a>
      <a class="nav" href="#/learn"><span class="no" aria-hidden="true">→</span><span class="t">Lessons →</span></a>
    </div>
  </aside>

  <main class="sheet" bind:this={sheet} tabindex="-1">
    {#key sub + itemId}
    <div class="pane">
    {#if sub === 'memory'}
      <Memory />
    {:else if sub === 'war'}
      <WarWizard />
    {:else if sub === 'narrativewar'}
      <NarrativeWarWizard />
    {:else if conv}
      <ConversationEditor bind:conv={app.mod.conversations[index]} />
    {:else if item}
      <ItemForm bind:item={app.mod.items[itemIndex]} />
    {:else}
      <section class="overview">
        <DocHead no="3" label="Register of the mod" />
        <p class="eyebrow">Overview</p>
        <h1>Your mod</h1>
        <p class="lead">Name your mod and choose which story it adds to. Then write conversations, decisions, decrees, news and more.</p>
        {#if !app.index}
          <div class="callout warn"><b>Your game isn’t connected yet.</b> The editor needs it to know the characters, places and turns. <a href="#/setup">Finish setting up</a>.</div>
        {/if}
        <details class="starts" open={total === 0}>
          <summary>What do you want to make?</summary>
          <ul>
            {#each STARTS as s}
              <li><button class="ghost start" onclick={s.start}><b>{s.what}</b><span>{s.how}</span></button><a class="lesson" href="#/learn/{s.lesson}">How, step by step</a></li>
            {/each}
          </ul>
          <p class="hint">Everything else the kit can make is in the list on the left, from bills to endings and wars, in groups: Story, Government, Press, Map, War, Game edits and Advanced; each kind has a lesson under <a href="#/learn">Learn</a>. When you are done, download the mod at the bottom of this page (Part D).</p>
        </details>
        <h2 class="part"><span class="pn">Part A</span>Particulars</h2>
        <div class="boxes form">
          <label class="box"><span>1. Name</span><input bind:value={() => app.mod.name, v => renameMod(app.mod, v)} placeholder="e.g. Hugo’s Secrets" /><small>Shown in the game’s mod list and the load report.</small></label>
          <label class="box"><span>2. Story</span>
            <select bind:value={app.mod.pack} disabled={!packs.length}>
              {#each packs as p}<option value={p.NameInDatabase}>{p.DisplayName}</option>{/each}
              {#if !packs.length}<option value={app.mod.pack}>{app.mod.pack.replace('StoryPack_', '')}</option>{/if}
            </select><small>Your conversations happen in this story. The lessons use Rizia.</small></label>
          <label class="box"><span>3. Folder name</span><input bind:value={() => app.mod.id, v => (app.mod.id = folderId(v))} onchange={() => { app.mod.id = app.mod.id.replace(/^-+|-+$/g, '') || 'my-mod'; }} spellcheck="false" /><small>The name of your mod’s folder in StoryMods. Lowercase letters, digits and dashes.{#if folderIsAuto(app.mod) && !folderStuck}{' '}It follows the name until you type one here.{/if}</small>
            {#if folderStuck}<small class="note" role="note"><b>No longer follows the name.</b> {folderStuck}</small>{/if}</label>
          <label class="box"><span>4. Version</span><input bind:value={app.mod.version} /><small>Raise it when you share an update, e.g. 0.2.0.</small></label>
          <label class="box wide"><span>5. Description</span><textarea bind:value={app.mod.description} rows="3" placeholder="What your mod adds, in a sentence or two"></textarea></label>
        </div>

        <h2 class="part"><span class="pn">Part B</span>Contents</h2>
        {#if total === 0}
          <div class="callout tip"><b>Nothing written yet.</b> Pick one of the things under “What do you want to make?” above, click <b>+ New …</b> on the left, or follow <a href="#/learn/first">the first lesson</a>, which writes a conversation with you.</div>
        {:else}
          {#if app.mod.conversations.length}
            <h3 class="group">Conversations</h3>
            <ul class="convs">
              {#each app.mod.conversations as c, i}
                <li><a href="#/write/{i}"><span class="num">{String(i + 1).padStart(2, '0')}</span><span class="ct">{c.title || 'Untitled'}</span> <span class="muted">· {c.body.length} step{c.body.length === 1 ? '' : 's'}{c.placement?.fragment ? '' : ' · not placed yet'}</span><span class="go" aria-hidden="true">→</span></a></li>
              {/each}
            </ul>
          {/if}
          {#each TYPES as ty (ty.id)}
            {#if ofType(ty).length}
              <h3 class="group">{ty.plural}</h3>
              <ul class="convs">
                {#each ofType(ty) as it, k (it.id)}
                  <li><a href="#/write/item/{it.id}"><span class="num">{ty.icon}{k + 1}</span><span class="ct">{it.title || 'Untitled'}</span> <span class="muted">· {ty.summary?.(it, app.index, app.mod) ?? ty.label}</span><span class="go" aria-hidden="true">→</span></a></li>
                {/each}
              </ul>
            {/if}
          {/each}
        {/if}

        <h2 class="part"><span class="pn">Part C</span>Problems</h2>
        <Problems />

        <h2 class="part"><span class="pn">Part D</span>Download</h2>
        <p>Download your mod as a zip to put it in the game. Unzip it into the <code>StoryMods</code> folder in the game folder, so that <code>StoryMods/{app.mod.id}/mod.json</code> exists, and start the game. <a href="#/test">Test in game</a> shows each step, where to find what you made, and how to read the game’s load report if something doesn’t show up.</p>
        <div class="row">
          <button class="primary" onclick={downloadNow} disabled={!build.out || zipping}>Download {app.mod.id}-{app.mod.version}.zip</button>
          <a class="btn" href="#/test">How to install and test it</a>
        </div>
        {#if !build.out}<p class="hint">{app.index ? 'Preparing your mod…' : 'Connect your game first (Set up, step 3): the editor needs it to build the mod.'}</p>{/if}
        <p>Your work also saves in this browser by itself. The zip holds a project file, <code>project.modkit.json</code>, that you can open here again on any computer.</p>
        <div class="row">
          <label class="btn">Open a project file…<input type="file" accept=".json" class="vh" onchange={openProject} /></label>
          <button class="ghost" onclick={fresh}>Start a new mod</button>
        </div>
      </section>
    {/if}
    </div>
    {/key}
  </main>

  {#if item && item.type === 'convedit'}
    <aside class="side">
      <h4><span>Try it</span><small aria-hidden="true">The game’s conversation with your edits</small></h4>
      {#if build.out?.graphs[`edit:${item.key}`]}<PreviewPanel convKey={`edit:${item.key}`} />
      {:else}<p class="side-none">{dxFor(app.mod.pack) ? 'Pick a conversation to play it here, with your edits.' : 'Connect the dialogue index (Set up, step 3), then pick a conversation to play it here.'}</p>{/if}
      <h4><span>Problems in these edits</span></h4>
      <div class="probs"><Problems item={item.id} compact /></div>
    </aside>
  {:else if item}
    <aside class="side">
      <h4><span>Preview</span><small aria-hidden="true">As the game shows it, roughly</small></h4>
      <ItemPreview {item} />
      <h4><span>Problems in this {typeById(item.type)?.label ?? 'item'}</span></h4>
      <div class="probs"><Problems item={item.id} compact /></div>
    </aside>
  {:else if conv}
    <aside class="side">
      <h4><span>Try it</span><small aria-hidden="true">Teleprinter · plays as the game does</small></h4>
      <PreviewPanel convKey={conv.key} />
      <h4><span>Problems in this conversation</span></h4>
      <div class="probs"><Problems only={index} compact /></div>
    </aside>
  {/if}
</div>

<style>
  .ws { --top: calc(var(--bar) + 6px); display: grid; grid-template-columns: 16rem minmax(0, 1fr); min-height: calc(100vh - var(--top)); }
  .ws.with-side { grid-template-columns: 15.5rem minmax(0, 1fr) 24rem; }

  /* the left rail: a register card */
  .rail { position: sticky; top: var(--top); height: calc(100vh - var(--top)); padding: .9rem .2rem 1rem .7rem; overflow: hidden; display: flex; }
  .card-rail {
    flex: 1; min-width: 0; overflow: auto; display: flex; flex-direction: column; gap: 0; padding: .6rem .6rem 1.2rem;
    background-color: var(--c-card); background-image: var(--grain), linear-gradient(#0000 0 2.15rem, #c9463f 2.15rem calc(2.15rem + 1px), #0000 0),
      repeating-linear-gradient(#0000 0 calc(1.9rem - 1px), #6f9fc233 calc(1.9rem - 1px) 1.9rem);
    background-position: 0 0, 0 0, 0 .6rem; background-attachment: local; /* the ruling scrolls with the card */
    box-shadow: 0 1px 2px #0004, 0 14px 26px -14px #0008; border-radius: 2px;
  }
  .cardhead { display: flex; justify-content: space-between; margin: 0 .2rem .9rem; font: 700 .7rem/1.35rem var(--caps); letter-spacing: .2em; text-transform: uppercase; color: var(--form); }
  .modcard { display: block; padding: .45rem .55rem .5rem; text-decoration: none; color: var(--text); border: 1px solid var(--rule); background: #ffffff80; transition: background-color .15s, box-shadow .15s; }
  .modcard:hover { background: #fffffff0; color: var(--text); text-decoration: none; }
  .modcard.on { box-shadow: inset 4px 0 0 var(--form); background: #fff; }
  .mc { display: flex; flex-direction: column; min-width: 0; }
  .mc small { font: 600 .64rem/1.2 var(--caps); letter-spacing: .16em; text-transform: uppercase; color: var(--form); }
  .mc b { font: 700 1.04rem/1.3 var(--type); color: var(--typed); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mc .ov { margin-top: .1rem; }
  .label { font: 700 .7rem/1 var(--caps); letter-spacing: .2em; text-transform: uppercase; color: var(--form); margin: 1.3rem .3rem .4rem; display: flex; align-items: center; gap: .5rem; }
  .label::after { content: ""; flex: 1; height: 1px; background: var(--rule); }
  .convlist { display: flex; flex-direction: column; }
  /* families: folders in the register, each with a tab of its own */
  .fam { margin: .9rem 0 0; }
  .fam + .fam { margin-top: .35rem; }
  .fam > summary {
    display: flex; flex-wrap: wrap; align-items: center; gap: 0 .45rem; padding: .4rem .35rem .4rem .3rem; border-top: 2px solid var(--form);
    font: 800 .92rem/1.1 var(--display); letter-spacing: .08em; text-transform: uppercase; color: var(--typed); transition: background-color .15s;
  }
  .fam > summary:hover { background: #ffffff9c; }
  .fam > summary:focus-visible { outline: 2px solid var(--form); outline-offset: 1px; }
  .fam .fn { flex: 1; }
  .fam .kinds { flex-basis: 100%; padding: .2rem 0 0 1.05rem; font: italic 400 .78rem/1.3 var(--type); letter-spacing: 0; text-transform: none; color: var(--muted); }
  .fam[open] .kinds { display: none; }
  .fam[open] { padding-bottom: .5rem; }
  .fam .label { margin-top: .85rem; }
  .fam .new { display: flex; width: 100%; }
  .fam .label:first-of-type { margin-top: .5rem; }
  .nav {
    display: flex; align-items: center; gap: .5rem; padding: .38rem .4rem; color: var(--text); text-decoration: none; min-width: 0; font: 400 .95rem/1.25 var(--type);
    transition: background-color .15s, color .15s;
  }
  .no { flex: none; min-width: 1.4rem; font: 700 .72rem/1 var(--caps); letter-spacing: .04em; color: var(--form); }
  .item .nav { flex: 1; }
  .t { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cnt { font: 700 .74rem/1 var(--type); color: var(--form); border: 1px solid var(--rule); padding: .1rem .3rem; }
  .nav:hover, .item:hover { background: #ffffff9c; color: var(--typed); text-decoration: none; }
  .item { position: relative; display: flex; align-items: center; transition: background-color .15s; }
  /* the open one is marked with a highlighter */
  .item.on, .nav.on { background: linear-gradient(100deg, #0000 0 .2rem, #f6e04fd9 .3rem calc(100% - .3rem), #0000 100%); }
  .item.on .nav, .nav.on { font-weight: 700; color: var(--typed); }
  .item.on::before, .nav.on::before { content: "▶"; position: absolute; left: -.85rem; font-size: .62rem; color: var(--red); }
  .nav.on { position: relative; }
  .item.on .nav:hover { background: transparent; }
  .item .x { opacity: 0; padding: .15rem .4rem; color: var(--muted); font-family: var(--body); }
  .item:hover .x, .item .x:focus-visible { opacity: .8; }
  .item .x:hover:not(:disabled) { opacity: 1; color: var(--bad); background: var(--bad-soft); text-decoration: none; }
  .bad { color: var(--bad); font-size: .7rem; }
  .new { margin: .35rem 0 0; justify-content: center; border-style: dashed; font-size: .86rem; padding: .2rem .5rem; }
  .find { display: block; margin: .9rem 0 0; }
  .box .note { display: block; margin-top: .4rem; padding: .35rem .5rem; border-left: 3px solid var(--warn); background: #fff6d8; color: var(--text); }
  .find input { font-size: .9rem; padding: .35rem .5rem; background: #ffffffc0; }
  .nores { margin: .3rem .4rem; color: var(--muted); font: italic 400 .88rem/1.35 var(--type); }
  h3.group { margin: 1.3rem 0 .5rem; font: 700 .8rem/1 var(--caps); letter-spacing: .16em; text-transform: uppercase; color: var(--form); }
  .new:hover:not(:disabled) { border-style: solid; }

  /* the white original in the middle */
  .sheet {
    position: relative; min-width: 0; padding: 1.4rem 2.6rem 7rem 4.6rem; margin: .9rem .2rem 0 .5rem;
    background-color: var(--c-white); background-image: var(--fibre), var(--grain);
    box-shadow: var(--sheet-shadow), 4px 5px 0 0 var(--c-yellow), 8px 10px 0 0 var(--c-pink);
  }
  .sheet::after {
    content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3rem; pointer-events: none;
    background:
      radial-gradient(circle, var(--desk-2) 0 .44rem, #00000059 .47rem, #0000 .6rem) center 3.4rem / 1.3rem 1.3rem no-repeat,
      radial-gradient(circle, var(--desk-2) 0 .44rem, #00000059 .47rem, #0000 .6rem) center 30rem / 1.3rem 1.3rem no-repeat,
      radial-gradient(circle, var(--desk-2) 0 .44rem, #00000059 .47rem, #0000 .6rem) center 56.6rem / 1.3rem 1.3rem no-repeat,
      radial-gradient(circle, var(--rule) 0 1.1px, #0000 1.6px) right center / 2px 7px repeat-y;
  }
  .pane { animation: pane-in .3s var(--ease) backwards; }
  @keyframes pane-in { from { opacity: 0; } }
  .overview { max-width: 50rem; margin: 0 auto; }
  .skip { position: absolute; left: -999rem; z-index: 5; }
  .skip:focus { position: static; margin-bottom: .5rem; }
  .sheet:focus { outline: none; }
  .starts { border: 1px solid var(--rule); background: #ffffff80; padding: .2rem .9rem .6rem; margin-bottom: 1rem; }
  .starts summary { cursor: pointer; padding: .5rem 0; font: 700 .86rem/1.2 var(--caps); letter-spacing: .14em; text-transform: uppercase; color: var(--form); }
  .starts ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: .45rem; }
  .starts li { display: flex; flex-direction: column; border: 1px dashed var(--form); background: #fffdf6; }
  .start { flex: 1; display: flex; flex-direction: column; align-items: flex-start; gap: .2rem; text-align: left; white-space: normal; padding: .55rem .7rem .3rem; text-transform: none; letter-spacing: 0; }
  .start b { font: 700 1rem/1.25 var(--type); color: var(--typed); }
  .start span { font: 400 .86rem/1.35 var(--body); color: var(--text-2); }
  .lesson { align-self: flex-start; margin: 0 .7rem .45rem; font-size: .84rem; }
  @media (max-width: 760px) { .starts ul { grid-template-columns: 1fr; } }
  .eyebrow { font: 700 .74rem/1 var(--caps); letter-spacing: .2em; text-transform: uppercase; color: var(--red); margin: .2rem 0 .5rem; }
  h2.part { display: flex; align-items: baseline; gap: .8rem; border-bottom: 2px solid var(--form); padding-bottom: .35rem; margin: 2.4rem 0 1rem; font-size: 1.6rem; }
  .pn { font: 700 .78rem/1 var(--caps); letter-spacing: .16em; color: var(--c-white); background: var(--form); padding: .28rem .45rem .22rem; translate: 0 -.2rem; }
  .form { margin-top: .6rem; }
  .wide { grid-column: 1 / -1; }
  .convs { list-style: none; padding: 0; margin: 0; border: 1px solid var(--rule); }
  .convs li + li { border-top: 1px solid var(--rule-2); }
  .convs a { display: flex; align-items: baseline; gap: .8rem; padding: .7rem .9rem; color: var(--text); text-decoration: none; transition: background-color .15s; }
  .convs a:hover { background: #16625b0d; }
  .convs a:hover .ct { text-decoration: underline; }
  .num { font: 800 1.2rem/1 var(--stencil); color: var(--form); }
  .ct { font: 700 1.05rem/1.3 var(--type); color: var(--typed); }
  .convs .muted { flex: 1; font-size: .9rem; }
  .convs .go { color: var(--form); opacity: 0; transition: opacity .2s, transform .2s var(--ease); }
  .convs a:hover .go { opacity: 1; transform: translateX(3px); }

  /* the teleprinter on the right, on the desk */
  .side { position: sticky; top: var(--top); height: calc(100vh - var(--top)); overflow: auto; padding: .9rem 1rem 1.2rem .9rem; display: flex; flex-direction: column; gap: .5rem; }
  h4 { margin: 0 .1rem; display: flex; align-items: baseline; justify-content: space-between; gap: .6rem; color: var(--desk-text); }
  h4 span { font: 800 1.05rem/1 var(--display); text-transform: uppercase; letter-spacing: .06em; }
  h4 small { font: 600 .66rem/1 var(--caps); letter-spacing: .14em; text-transform: uppercase; color: var(--desk-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .side h4:not(:first-child) { margin-top: .9rem; }
  .probs { flex: none; }
  .side-none { margin: .3rem .2rem; color: var(--desk-muted, #888); font-size: .9rem; }

  @media (max-width: 1400px) {
    .ws { grid-template-columns: 14rem minmax(0, 1fr); }
    .ws.with-side { grid-template-columns: 13.5rem minmax(0, 1fr) 21.5rem; }
    .sheet { padding: 1.3rem 1.8rem 7rem 4.2rem; }
  }
  @media (max-width: 1240px) {
    .ws { grid-template-columns: 12.5rem minmax(0, 1fr); }
    .ws.with-side { grid-template-columns: 12rem minmax(0, 1fr) 19.5rem; }
    .sheet { padding: 1.2rem 1.3rem 6rem 3.9rem; }
    .side { padding: .8rem .7rem 1.2rem .6rem; }
  }
  @media (max-width: 1000px) {
    .ws.with-side { grid-template-columns: 12rem minmax(0, 1fr); }
    .side { grid-column: 2; position: static; height: auto; padding: 1.4rem 1rem 3rem; }
  }
  @media (max-width: 900px) {
    .ws, .ws.with-side { grid-template-columns: 1fr; }
    .rail { position: static; height: auto; padding: .7rem .6rem 0; }
    .card-rail { max-height: 22rem; }
    .side { grid-column: 1; padding: 1.2rem .7rem 2rem; }
    .sheet { margin: .9rem .5rem 0 .35rem; padding: 1.1rem 1rem 4rem 3.3rem; }
    .sheet::after { width: 2.5rem; }
  }
  @media (max-width: 520px) {
    .sheet { padding: 1rem .8rem 3.5rem 2.5rem; }
    .sheet::after { width: 2rem; background-size: 1.1rem 1.1rem, 1.1rem 1.1rem, 1.1rem 1.1rem, 2px 7px; }
  }
</style>
