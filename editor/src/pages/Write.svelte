<script lang="ts">
  import { app, build } from '../lib/state.svelte.ts';
  import { route, go } from '../lib/router.svelte.ts';
  import { newConversation, keyFor, newMod } from '../lib/model.ts';
  import ConversationEditor from '../components/ConversationEditor.svelte';
  import PreviewPanel from '../components/PreviewPanel.svelte';
  import Problems from '../components/Problems.svelte';
  import Memory from '../components/Memory.svelte';

  const sub = $derived(route.path.split('/').filter(Boolean)[1] ?? '');
  const index = $derived(/^\d+$/.test(sub) ? Number(sub) : -1);
  const conv = $derived(index >= 0 ? app.mod.conversations[index] : undefined);
  const problemCount = (i?: number) => (build.out?.problems ?? []).filter(p => (i === undefined || p.conv === i) && p.level === 'error').length;

  function addConversation() {
    const c = newConversation(keyFor(app.mod, 'New conversation'));
    let n = 2;
    while (app.mod.conversations.some(o => o.key === c.key)) { c.title = `New conversation ${n}`; c.key = keyFor(app.mod, c.title); n++; }
    app.mod.conversations.push(c);
    go(`/write/${app.mod.conversations.length - 1}`);
  }
  function remove(i: number) {
    if (!confirm(`Delete “${app.mod.conversations[i].title}”? This can’t be undone.`)) return;
    app.mod.conversations.splice(i, 1);
    go('/write');
  }
  async function openProject(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      const m = JSON.parse(await f.text());
      if (m.format !== 1 || !Array.isArray(m.conversations)) throw new Error();
      if (app.mod.conversations.length && !confirm('Open this project? It replaces the mod you are editing now.')) return;
      app.mod = m; go('/write');
    } catch { alert('That file isn’t a Story Kit project. Pick the file called project.modkit.json from inside a mod folder.'); }
  }
  function fresh() {
    if (!confirm('Start a new, empty mod? The one you are editing now is replaced. Download it first if you want to keep it.')) return;
    app.mod = newMod(app.mod.pack); go('/write');
  }
  const packs = $derived(app.index?.storypacks ?? []);
</script>

<div class="ws">
  <aside>
    <a class="nav" class:on={sub === ''} href="#/write">
      <b>{app.mod.name || 'My mod'}</b><small>Overview</small>
    </a>
    <div class="label">Conversations</div>
    {#each app.mod.conversations as c, i}
      <div class="item" class:on={index === i}>
        <a class="nav" href="#/write/{i}">
          <span>{c.title || 'Untitled'}</span>
          {#if problemCount(i)}<span class="bad" title="Has problems">●</span>{/if}
        </a>
        <button class="ghost small x" title="Delete" onclick={() => remove(i)}>✕</button>
      </div>
    {/each}
    <button class="small new" onclick={addConversation}>+ New conversation</button>
    <div class="label">Your mod</div>
    <a class="nav" class:on={sub === 'memory'} href="#/write/memory"><span>Story memory</span><small>{app.mod.variables.length}</small></a>
    <a class="nav" href="#/test"><span>Test in game →</span></a>
    <a class="nav" href="#/learn"><span>Lessons →</span></a>
  </aside>

  <main>
    {#if sub === 'memory'}
      <Memory />
    {:else if conv}
      <ConversationEditor bind:conv={app.mod.conversations[index]} />
    {:else}
      <section class="overview">
        <h1>Your mod</h1>
        <p class="lead">Name your mod and choose which story it adds to. Then write conversations.</p>
        {#if !app.index}
          <div class="callout warn"><b>Your game isn’t connected yet.</b> The editor needs it to know the characters, places and turns. <a href="#/setup">Finish setting up</a>.</div>
        {/if}
        <div class="card form">
          <label class="field"><span>Name</span><input bind:value={app.mod.name} placeholder="e.g. Hugo’s Secrets" /><small>Shown in the game’s mod list and the load report.</small></label>
          <label class="field"><span>Story</span>
            <select bind:value={app.mod.pack} disabled={!packs.length}>
              {#each packs as p}<option value={p.NameInDatabase}>{p.DisplayName}</option>{/each}
              {#if !packs.length}<option value={app.mod.pack}>{app.mod.pack.replace('StoryPack_', '')}</option>{/if}
            </select><small>Your conversations happen in this story. The lessons use Rizia.</small></label>
          <label class="field"><span>Folder name</span><input bind:value={app.mod.id} spellcheck="false" /><small>The name of your mod’s folder in StoryMods. Lowercase letters, digits and dashes.</small></label>
          <label class="field"><span>Version</span><input bind:value={app.mod.version} /><small>Raise it when you share an update, e.g. 0.2.0.</small></label>
          <label class="field wide"><span>Description</span><textarea bind:value={app.mod.description} rows="3" placeholder="What your mod adds, in a sentence or two"></textarea></label>
        </div>

        <h2>Conversations</h2>
        {#if app.mod.conversations.length === 0}
          <div class="callout tip"><b>No conversations yet.</b> Click <b>New conversation</b> on the left, or follow <a href="#/learn/first">the first lesson</a>, which writes one with you.</div>
        {:else}
          <ul class="convs">
            {#each app.mod.conversations as c, i}
              <li><a href="#/write/{i}">{c.title || 'Untitled'}</a> <span class="muted">· {c.body.length} step{c.body.length === 1 ? '' : 's'}{c.placement?.fragment ? '' : ' · not placed yet'}</span></li>
            {/each}
          </ul>
        {/if}

        <h2>Problems</h2>
        <Problems />

        <h2>Files</h2>
        <p>Your work saves in this browser automatically. To keep a copy, or to move to another computer, download it from <a href="#/test">Test in game</a>: the zip contains a project file you can open here again.</p>
        <div class="row">
          <label class="btn">Open a project file…<input type="file" accept=".json" hidden onchange={openProject} /></label>
          <button class="ghost" onclick={fresh}>Start a new mod</button>
        </div>
      </section>
    {/if}
  </main>

  {#if conv}
    <aside class="side">
      <h4>Try it</h4>
      <PreviewPanel convKey={conv.key} />
      <h4>Problems in this conversation</h4>
      <Problems only={index} />
    </aside>
  {/if}
</div>

<style>
  .ws { display: grid; grid-template-columns: 15.5rem minmax(0, 1fr) auto; min-height: calc(100vh - 3.6rem); }
  aside { background: var(--sheet); border-right: 1px solid var(--line); padding: 1rem .7rem; display: flex; flex-direction: column; gap: .15rem; }
  .nav { display: flex; justify-content: space-between; align-items: baseline; gap: .4rem; padding: .45rem .6rem; border-radius: 7px; color: var(--ink); text-decoration: none; min-width: 0; }
  .item .nav { flex: 1; }
  .nav span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nav b { font-family: var(--serif); font-size: 1.05rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nav small { color: var(--muted); }
  .nav:hover, .item:hover { background: var(--hover); }
  .nav.on, .item.on { background: var(--red-soft); }
  .item.on .nav, .nav.on { color: var(--red); }
  .item { display: flex; align-items: center; border-radius: 7px; }
  .item .x { opacity: 0; padding: .2rem .4rem; }
  .item:hover .x { opacity: .6; }
  .bad { color: var(--bad); font-size: .7rem; }
  .label { font-size: .72rem; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); margin: 1.1rem .6rem .3rem; }
  .new { margin: .3rem .3rem 0; justify-content: center; }
  main { padding: 1.8rem 2.2rem 6rem; min-width: 0; }
  .overview { max-width: 46rem; }
  .form { display: grid; grid-template-columns: 1fr 1fr; gap: 0 1rem; }
  .wide { grid-column: 1 / -1; }
  .convs { padding-left: 1.1rem; }
  .convs li { margin: .25rem 0; }
  .side { width: 25rem; border-right: none; border-left: 1px solid var(--line); position: sticky; top: 3.6rem; height: calc(100vh - 3.6rem); overflow: auto; gap: .4rem; }
  h4 { margin: .2rem 0 .2rem; font-size: .72rem; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
  .side h4:not(:first-child) { margin-top: 1rem; }
  @media (max-width: 1250px) { .ws { grid-template-columns: 13rem minmax(0, 1fr); } .side { grid-column: 2; width: auto; position: static; height: auto; border-left: none; border-top: 1px solid var(--line); } }
</style>
