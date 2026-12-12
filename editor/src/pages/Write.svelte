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

<div class="ws" class:with-side={!!conv}>
  <aside class="rail">
    <a class="modcard" class:on={sub === ''} href="#/write">
      <span class="ico" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M2.5 5.2c0-.9.7-1.6 1.6-1.6h3.6l1.7 1.9h6.5c.9 0 1.6.7 1.6 1.6v7.7c0 .9-.7 1.6-1.6 1.6H4.1c-.9 0-1.6-.7-1.6-1.6z" fill="currentColor" /></svg></span>
      <span class="mc"><b>{app.mod.name || 'My mod'}</b><small>Overview</small></span>
    </a>
    <div class="label">Conversations</div>
    <div class="convlist">
      {#each app.mod.conversations as c, i}
        <div class="item" class:on={index === i}>
          <a class="nav" href="#/write/{i}" title={c.title || 'Untitled'}>
            <svg class="doc" viewBox="0 0 16 18" aria-hidden="true"><path d="M3 1.5h6.5L13 5v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V2.5a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="1.3" /><path d="M5 8h6M5 10.8h6M5 13.6h4" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" /></svg>
            <span class="t">{c.title || 'Untitled'}</span>
            {#if problemCount(i)}<span class="bad" title="Has problems">●</span>{/if}
          </a>
          <button class="ghost small x" title="Delete" aria-label="Delete {c.title || 'Untitled'}" onclick={() => remove(i)}>✕</button>
        </div>
      {/each}
    </div>
    <button class="small new" onclick={addConversation}>+ New conversation</button>
    <div class="label">Your mod</div>
    <a class="nav" class:on={sub === 'memory'} href="#/write/memory">
      <svg class="doc" viewBox="0 0 18 18" aria-hidden="true"><rect x="2" y="3" width="14" height="5" rx="1" fill="none" stroke="currentColor" stroke-width="1.3" /><rect x="2" y="10" width="14" height="5" rx="1" fill="none" stroke="currentColor" stroke-width="1.3" /><path d="M7.5 5.5h3M7.5 12.5h3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" /></svg>
      <span class="t">Story memory</span><small class="cnt">{app.mod.variables.length}</small></a>
    <a class="nav" href="#/test">
      <svg class="doc" viewBox="0 0 18 18" aria-hidden="true"><path d="M4 2.5l11 6.5-11 6.5z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" /></svg>
      <span class="t">Test in game →</span></a>
    <a class="nav" href="#/learn">
      <svg class="doc" viewBox="0 0 18 18" aria-hidden="true"><path d="M2 4c2.5-1 4.5-1 7 .6 2.5-1.6 4.5-1.6 7-.6v10.5c-2.5-1-4.5-1-7 .6-2.5-1.6-4.5-1.6-7-.6zM9 4.6v10.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" /></svg>
      <span class="t">Lessons →</span></a>
  </aside>

  <main>
    {#key sub}
    <div class="pane">
    {#if sub === 'memory'}
      <Memory />
    {:else if conv}
      <ConversationEditor bind:conv={app.mod.conversations[index]} />
    {:else}
      <section class="overview">
        <p class="eyebrow">Overview</p>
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
          <label class="field"><span>Folder name</span><input class="mono" bind:value={app.mod.id} spellcheck="false" /><small>The name of your mod’s folder in StoryMods. Lowercase letters, digits and dashes.</small></label>
          <label class="field"><span>Version</span><input class="mono" bind:value={app.mod.version} /><small>Raise it when you share an update, e.g. 0.2.0.</small></label>
          <label class="field wide"><span>Description</span><textarea bind:value={app.mod.description} rows="3" placeholder="What your mod adds, in a sentence or two"></textarea></label>
        </div>

        <h2>Conversations</h2>
        {#if app.mod.conversations.length === 0}
          <div class="empty">
            <svg viewBox="0 0 120 80" aria-hidden="true"><rect x="22" y="14" width="64" height="54" rx="3" fill="#e6dbc4" transform="rotate(-6 54 41)" /><rect x="32" y="10" width="64" height="56" rx="3" fill="#fffcf5" stroke="#cbbb9c" /><path d="M42 24h40M42 32h44M42 40h30" stroke="#cbbb9c" stroke-width="3" stroke-linecap="round" /><circle cx="84" cy="54" r="10" fill="none" stroke="#9a2a1e" stroke-width="2" stroke-dasharray="3 3" /><path d="M84 49v10M79 54h10" stroke="#9a2a1e" stroke-width="2" stroke-linecap="round" /></svg>
            <div class="callout tip"><b>No conversations yet.</b> Click <b>New conversation</b> on the left, or follow <a href="#/learn/first">the first lesson</a>, which writes one with you.</div>
          </div>
        {:else}
          <ul class="convs">
            {#each app.mod.conversations as c, i}
              <li><a href="#/write/{i}"><span class="num">{String(i + 1).padStart(2, '0')}</span><span class="ct">{c.title || 'Untitled'}</span> <span class="muted">· {c.body.length} step{c.body.length === 1 ? '' : 's'}{c.placement?.fragment ? '' : ' · not placed yet'}</span><span class="go" aria-hidden="true">→</span></a></li>
            {/each}
          </ul>
        {/if}

        <h2>Problems</h2>
        <Problems />

        <h2>Files</h2>
        <p>Your work saves in this browser automatically. To keep a copy, or to move to another computer, download it from <a href="#/test">Test in game</a>: the zip contains a project file you can open here again.</p>
        <div class="row">
          <label class="btn">Open a project file…<input type="file" accept=".json" class="vh" onchange={openProject} /></label>
          <button class="ghost" onclick={fresh}>Start a new mod</button>
        </div>
      </section>
    {/if}
    </div>
    {/key}
  </main>

  {#if conv}
    <aside class="side">
      <h4>Try it</h4>
      <PreviewPanel convKey={conv.key} />
      <h4>Problems in this conversation</h4>
      <div class="probs"><Problems only={index} /></div>
    </aside>
  {/if}
</div>

<style>
  .ws { display: grid; grid-template-columns: 16.5rem minmax(0, 1fr); min-height: calc(100vh - var(--bar)); }
  .ws.with-side { grid-template-columns: 16.5rem minmax(0, 1fr) 26rem; }

  /* the left rail: the desk drawer */
  .rail {
    position: sticky; top: var(--bar); height: calc(100vh - var(--bar)); overflow: auto; padding: 1.1rem .8rem 2rem; display: flex; flex-direction: column; gap: .12rem;
    background: linear-gradient(180deg, #161a21, #11141a); border-right: 1px solid #000; box-shadow: inset -1px 0 0 #ffffff0a; color: var(--desk-text);
  }
  .modcard {
    display: flex; align-items: center; gap: .7rem; padding: .7rem .75rem; border-radius: 10px; text-decoration: none; color: var(--desk-text);
    background: linear-gradient(135deg, #232a34, #1a1f27); border: 1px solid #c9a45c40; transition: border-color .2s, background-color .2s, transform .2s var(--ease);
  }
  .modcard:hover { border-color: #c9a45c99; color: #fff; text-decoration: none; }
  .modcard.on { border-color: var(--brass); box-shadow: 0 0 0 3px #c9a45c22; }
  .modcard .ico { flex: none; width: 2.1rem; height: 2.1rem; border-radius: 8px; display: grid; place-items: center; background: linear-gradient(160deg, #d9b77a, #a57f3e); color: #5a3f13; box-shadow: inset 0 1px 0 #ffffff66; }
  .modcard .ico svg { width: 1.15rem; height: 1.15rem; opacity: .75; }
  .mc { display: flex; flex-direction: column; min-width: 0; }
  .mc b { font-family: var(--display); font-weight: 600; font-size: 1.05rem; line-height: 1.2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mc small { font-family: var(--mono); font-size: .62rem; letter-spacing: .14em; text-transform: uppercase; color: var(--brass); }
  .label { font-family: var(--mono); font-size: .64rem; font-weight: 600; letter-spacing: .18em; text-transform: uppercase; color: #857e70; margin: 1.4rem .6rem .45rem; display: flex; align-items: center; gap: .6rem; }
  .label::after { content: ""; flex: 1; height: 1px; background: #ffffff12; }
  .convlist { display: flex; flex-direction: column; gap: .12rem; }
  .nav {
    display: flex; align-items: center; gap: .6rem; padding: .5rem .65rem; border-radius: 8px; color: #cfc7b6; text-decoration: none; min-width: 0; font-size: .93rem;
    transition: background-color .15s, color .15s;
  }
  .doc { flex: none; width: 1rem; height: 1rem; opacity: .55; transition: opacity .15s; }
  .item .nav { flex: 1; }
  .t { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cnt { font-family: var(--mono); font-size: .7rem; color: #9d9686; background: #ffffff0f; border-radius: 99px; padding: 0 .45rem; }
  .nav:hover, .item:hover { background: #ffffff0b; color: #fff; text-decoration: none; }
  .nav:hover .doc { opacity: .9; }
  .item { position: relative; display: flex; align-items: center; border-radius: 8px; transition: background-color .15s; }
  .item.on, .nav.on { background: linear-gradient(90deg, #f6efe0, #ece2cd); color: var(--ink); box-shadow: 0 6px 14px -8px #000; }
  .item.on .nav, .nav.on { color: var(--ink); font-weight: 600; }
  .item.on .doc, .nav.on .doc { opacity: .8; color: var(--red); }
  .item.on::before { content: ""; position: absolute; left: -.8rem; top: 20%; bottom: 20%; width: 3px; border-radius: 0 3px 3px 0; background: var(--brass); }
  .item.on .nav:hover { background: transparent; }
  .item .x { opacity: 0; padding: .2rem .45rem; margin-right: .2rem; color: inherit; }
  .item:hover .x, .item .x:focus-visible { opacity: .65; }
  .item .x:hover { opacity: 1; background: #9a2a1e22; color: #e0574a; }
  .item.on .x:hover { color: var(--red); }
  .bad { color: #e0574a; font-size: .65rem; }
  .new {
    margin: .45rem .1rem 0; justify-content: center; background: transparent; color: var(--brass-2); border: 1px dashed #c9a45c77; box-shadow: none; padding: .5rem;
  }
  .new:hover:not(:disabled) { background: #c9a45c1a; border-style: solid; border-color: var(--brass); color: #fff; box-shadow: none; }

  /* the paper in the middle */
  main { min-width: 0; padding: 2rem 2.4rem 7rem; background: var(--paper) var(--grain); box-shadow: inset 0 10px 18px -12px #0006; }
  .pane { animation: route-in .35s var(--ease) backwards; }
  .overview { max-width: 50rem; margin: 0 auto; }
  .eyebrow { font-family: var(--mono); font-size: .7rem; font-weight: 600; letter-spacing: .18em; text-transform: uppercase; color: var(--red); margin: .4rem 0 .3rem; }
  .form { display: grid; grid-template-columns: 1fr 1fr; gap: 0 1.1rem; margin-top: 1.4rem; padding: 1.5rem 1.6rem .6rem; }
  .wide { grid-column: 1 / -1; }
  .mono { font-family: var(--mono); font-size: .92rem; }
  .convs { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: .4rem; }
  .convs a { display: flex; align-items: baseline; gap: .7rem; padding: .75rem 1rem; border-radius: 9px; background: #fffcf5; border: 1px solid var(--line); color: var(--ink); text-decoration: none;
             box-shadow: var(--shadow); transition: transform .2s var(--ease), box-shadow .2s, border-color .2s; }
  .convs a:hover { transform: translateX(4px); box-shadow: var(--shadow-lift); border-color: var(--line-2); }
  .num { font-family: var(--mono); font-size: .75rem; color: var(--red); font-weight: 600; }
  .ct { font-family: var(--display); font-weight: 600; font-size: 1.08rem; }
  .convs .muted { flex: 1; font-size: .88rem; }
  .convs .go { color: var(--red); opacity: 0; transition: opacity .2s; }
  .convs a:hover .go { opacity: 1; }
  .empty { display: grid; grid-template-columns: 7.5rem 1fr; gap: 1.2rem; align-items: center; }
  .empty svg { width: 100%; }

  /* the preview on the right: back on the desk */
  .side {
    position: sticky; top: var(--bar); height: calc(100vh - var(--bar)); overflow: auto; padding: 1.1rem 1rem 1.6rem; display: flex; flex-direction: column; gap: .5rem;
    background: linear-gradient(180deg, #161a21, #101318); border-left: 1px solid #000; box-shadow: inset 1px 0 0 #ffffff0a;
  }
  h4 { margin: .1rem .15rem .15rem; font-family: var(--mono); font-size: .64rem; font-weight: 600; letter-spacing: .18em; text-transform: uppercase; color: var(--brass); display: flex; align-items: center; gap: .6rem; }
  h4::after { content: ""; flex: 1; height: 1px; background: #c9a45c2e; }
  .side h4:not(:first-child) { margin-top: 1rem; }
  .probs { background: var(--sheet) var(--grain); border-radius: 10px; padding: .7rem; color: var(--ink); }

  @media (max-width: 1400px) {
    .ws { grid-template-columns: 14rem minmax(0, 1fr); }
    .ws.with-side { grid-template-columns: 14rem minmax(0, 1fr) 23rem; }
    main { padding: 1.8rem 1.8rem 7rem; }
  }
  @media (max-width: 1240px) {
    .ws { grid-template-columns: 12.5rem minmax(0, 1fr); }
    .ws.with-side { grid-template-columns: 12.5rem minmax(0, 1fr) 20rem; }
    main { padding: 1.6rem 1.3rem 6rem; }
    .side { padding: 1rem .8rem 1.4rem; }
  }
  @media (max-width: 1000px) {
    .ws.with-side { grid-template-columns: 12.5rem minmax(0, 1fr); }
    .side { grid-column: 2; position: static; height: auto; border-left: none; border-top: 1px solid #000; padding: 1.4rem 1.3rem 3rem; }
  }
  @media (max-width: 900px) {
    .ws, .ws.with-side { grid-template-columns: 1fr; }
    .rail { position: static; height: auto; padding-bottom: 1rem; }
    .side { grid-column: 1; padding: 1.2rem 1rem 2rem; }
    main { padding: 1.4rem 1rem 4rem; }
    .form { grid-template-columns: 1fr; }
    .empty { grid-template-columns: 1fr; } .empty svg { width: 7rem; }
  }
</style>
