<script lang="ts">
  import { app, build } from '../lib/state.svelte.ts';
  import { route, go } from '../lib/router.svelte.ts';
  import { newConversation, keyFor, newMod, migrateMod } from '../lib/model.ts';
  import ConversationEditor from '../components/ConversationEditor.svelte';
  import PreviewPanel from '../components/PreviewPanel.svelte';
  import Problems from '../components/Problems.svelte';
  import Memory from '../components/Memory.svelte';
  import DocHead from '../components/DocHead.svelte';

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
  $effect(() => { if (sub && sub !== 'memory' && !conv) goNow('/write', true); });
  const isProject = (m: any) => m && m.format === 1 && Array.isArray(m.conversations) && Array.isArray(m.variables ?? [])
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
      if (app.mod.conversations.length && !confirm('Open this project? It replaces the mod you are editing now.')) return;
      app.mod = migrateMod({ ...newMod(typeof m.pack === 'string' ? m.pack : undefined), ...m, variables: m.variables ?? [] }); goNow('/write');
    } catch { alert('That file isn’t a Story Kit project. Pick the file called project.modkit.json from inside a mod folder.'); }
  }
  // The folder name: lowercase letters, digits and dashes, never empty.
  const folderId = (v: string) => v.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  function fresh() {
    if (!confirm('Start a new, empty mod? The one you are editing now is replaced. Download it first if you want to keep it.')) return;
    app.mod = newMod(app.mod.pack); goNow('/write');
  }
  const packs = $derived(app.index?.storypacks ?? []);
</script>

<div class="ws" class:with-side={!!conv}>
  <aside class="rail">
    <div class="card-rail">
      <p class="cardhead" aria-hidden="true"><span>Register</span><span>No. {String(app.mod.conversations.length).padStart(3, '0')}</span></p>
      <a class="modcard" class:on={sub === ''} href="#/write">
        <span class="mc"><small>File</small><b>{app.mod.name || 'My mod'}</b><small class="ov">Overview</small></span>
      </a>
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
      <div class="label">Your mod</div>
      <a class="nav" class:on={sub === 'memory'} href="#/write/memory">
        <span class="no" aria-hidden="true">M</span><span class="t">Story memory</span><small class="cnt">{app.mod.variables.length}</small></a>
      <a class="nav" href="#/test"><span class="no" aria-hidden="true">→</span><span class="t">Test in game →</span></a>
      <a class="nav" href="#/learn"><span class="no" aria-hidden="true">→</span><span class="t">Lessons →</span></a>
    </div>
  </aside>

  <main class="sheet">
    {#key sub}
    <div class="pane">
    {#if sub === 'memory'}
      <Memory />
    {:else if conv}
      <ConversationEditor bind:conv={app.mod.conversations[index]} />
    {:else}
      <section class="overview">
        <DocHead no="3" label="Register of the mod" />
        <p class="eyebrow">Overview</p>
        <h1>Your mod</h1>
        <p class="lead">Name your mod and choose which story it adds to. Then write conversations.</p>
        {#if !app.index}
          <div class="callout warn"><b>Your game isn’t connected yet.</b> The editor needs it to know the characters, places and turns. <a href="#/setup">Finish setting up</a>.</div>
        {/if}
        <h2 class="part"><span class="pn">Part A</span>Particulars</h2>
        <div class="boxes form">
          <label class="box"><span>1. Name</span><input bind:value={app.mod.name} placeholder="e.g. Hugo’s Secrets" /><small>Shown in the game’s mod list and the load report.</small></label>
          <label class="box"><span>2. Story</span>
            <select bind:value={app.mod.pack} disabled={!packs.length}>
              {#each packs as p}<option value={p.NameInDatabase}>{p.DisplayName}</option>{/each}
              {#if !packs.length}<option value={app.mod.pack}>{app.mod.pack.replace('StoryPack_', '')}</option>{/if}
            </select><small>Your conversations happen in this story. The lessons use Rizia.</small></label>
          <label class="box"><span>3. Folder name</span><input bind:value={() => app.mod.id, v => (app.mod.id = folderId(v))} onchange={() => { app.mod.id = app.mod.id.replace(/^-+|-+$/g, '') || 'my-mod'; }} spellcheck="false" /><small>The name of your mod’s folder in StoryMods. Lowercase letters, digits and dashes.</small></label>
          <label class="box"><span>4. Version</span><input bind:value={app.mod.version} /><small>Raise it when you share an update, e.g. 0.2.0.</small></label>
          <label class="box wide"><span>5. Description</span><textarea bind:value={app.mod.description} rows="3" placeholder="What your mod adds, in a sentence or two"></textarea></label>
        </div>

        <h2 class="part"><span class="pn">Part B</span>Conversations</h2>
        {#if app.mod.conversations.length === 0}
          <div class="callout tip"><b>No conversations yet.</b> Click <b>New conversation</b> on the left, or follow <a href="#/learn/first">the first lesson</a>, which writes one with you.</div>
        {:else}
          <ul class="convs">
            {#each app.mod.conversations as c, i}
              <li><a href="#/write/{i}"><span class="num">{String(i + 1).padStart(2, '0')}</span><span class="ct">{c.title || 'Untitled'}</span> <span class="muted">· {c.body.length} step{c.body.length === 1 ? '' : 's'}{c.placement?.fragment ? '' : ' · not placed yet'}</span><span class="go" aria-hidden="true">→</span></a></li>
            {/each}
          </ul>
        {/if}

        <h2 class="part"><span class="pn">Part C</span>Problems</h2>
        <Problems />

        <h2 class="part"><span class="pn">Part D</span>Files</h2>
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
    background-position: 0 0, 0 0, 0 .6rem;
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
  .new { margin: .5rem 0 0; justify-content: center; border-style: dashed; }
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
