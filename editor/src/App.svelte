<script lang="ts">
  import { app, scheduleSave, loadIndex, loadHandle } from './lib/state.svelte.ts';
  import { compile, type Compiled } from './lib/compile.ts';
  import { newConversation, type Mod } from './lib/model.ts';
  import { downloadZip, writeToFolder } from './lib/exporter.ts';
  import type { GameIndex } from './lib/gameindex.ts';
  import ModSettings from './components/ModSettings.svelte';
  import Variables from './components/Variables.svelte';
  import ConversationEditor from './components/ConversationEditor.svelte';
  import PreviewPanel from './components/PreviewPanel.svelte';
  import Help from './components/Help.svelte';

  let folder = $state<FileSystemDirectoryHandle | null>(null);
  loadIndex().then(ix => { if (ix && !app.index) app.index = ix; }).catch(() => {});
  loadHandle().then(h => { if (h) folder = h; }).catch(() => {});

  // Save the mod as it changes, and compile it (lightly debounced) for problems and the preview.
  let compiled = $state<Compiled | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const snap = $state.snapshot(app.mod) as Mod;
    const ix = app.index;
    scheduleSave();
    clearTimeout(timer);
    timer = setTimeout(() => { compiled = ix ? compile(snap, $state.snapshot(ix) as GameIndex) : null; }, 250);
  });

  // The open conversation, by position (its key can be renamed while editing).
  let selIndex = $state(-1);
  const current = $derived(app.view === 'conversation' ? app.mod.conversations[selIndex] ?? null : null);

  function addConversation() {
    const base = app.mod.id.replace(/[^A-Za-z0-9]+/g, '_');
    let n = app.mod.conversations.length + 1, key = `${base}_Conversation${n}`;
    while (app.mod.conversations.some(c => c.key === key)) key = `${base}_Conversation${++n}`;
    app.mod.conversations.push(newConversation(key));
    selIndex = app.mod.conversations.length - 1; app.view = 'conversation';
  }
  function removeConversation(i: number) {
    if (!confirm(`Delete "${app.mod.conversations[i].title}"?`)) return;
    app.mod.conversations.splice(i, 1);
    selIndex = -1; app.view = 'mod';
  }
  function exportZip() {
    if (!compiled) return alert('Load the game index first.');
    if (compiled.errors.length && !confirm(`There are ${compiled.errors.length} problems; the game may reject parts of the mod. Download anyway?`)) return;
    downloadZip($state.snapshot(app.mod) as Mod, compiled);
  }
  async function saveToFolder() {
    if (!compiled) return;
    try {
      let dir = folder;
      if (!dir || (await (dir as any).requestPermission({ mode: 'readwrite' })) !== 'granted')
        dir = await (window as any).showDirectoryPicker({ id: 'storymods', mode: 'readwrite' });
      await writeToFolder(dir!, $state.snapshot(app.mod) as Mod, compiled);
      app.status = `Saved to StoryMods/${app.mod.id} — start the game to play it.`;
    } catch (e: any) { if (e.name !== 'AbortError') app.status = 'Could not save: ' + e.message; }
  }
</script>

<div class="shell">
  <aside>
    <div class="brand">Suzerain <b>Story Kit</b><small>fan-made · unofficial</small></div>
    <nav>
      <button class:on={app.view === 'mod'} onclick={() => (app.view = 'mod')}>⚙ {app.mod.name || 'Mod'}</button>
      <button class:on={app.view === 'variables'} onclick={() => (app.view = 'variables')}>𝑥 Variables <span>{app.mod.variables.length}</span></button>
      <div class="sect">Conversations</div>
      {#each app.mod.conversations as c, i (c)}
        <div class="item" class:on={app.view === 'conversation' && current === c}>
          <button onclick={() => { selIndex = i; app.view = 'conversation'; }}>
            {c.title || c.key}{#if !c.placement?.fragment}<i title="not placed in the story"> ·</i>{/if}
          </button>
          <button class="x" title="Delete" onclick={() => removeConversation(i)}>✕</button>
        </div>
      {/each}
      <button class="add" onclick={addConversation}>+ Conversation</button>
      <div class="sect"></div>
      <button class:on={app.view === 'help'} onclick={() => (app.view = 'help')}>? How it works</button>
    </nav>
    {#if !app.index}<div class="warn">No game index loaded. Open the Mod page.</div>{/if}
  </aside>

  <main>
    {#if app.view === 'mod'}
      <ModSettings onexport={exportZip} onsave={saveToFolder} canSave={!!compiled} />
    {:else if app.view === 'variables'}
      <Variables />
    {:else if app.view === 'help'}
      <Help />
    {:else if current}
      <ConversationEditor bind:conv={app.mod.conversations[selIndex]} />
    {/if}
  </main>

  <section class="side">
    {#if app.view === 'conversation' && current && compiled}
      <h4>Preview</h4>
      <PreviewPanel {compiled} convKey={current.key} />
    {/if}
    <h4>Problems {#if compiled}<span class:bad={compiled.errors.length}>{compiled.errors.length}</span> <span class="w">{compiled.warnings.length}</span>{/if}</h4>
    {#if !compiled}
      <p class="muted">Load the game index to check the mod.</p>
    {:else if !compiled.errors.length && !compiled.warnings.length}
      <p class="muted">None.</p>
    {:else}
      <ul class="problems">
        {#each compiled.errors as e}<li class="e">{e}</li>{/each}
        {#each compiled.warnings as w}<li class="w">{w}</li>{/each}
      </ul>
    {/if}
    {#if app.status}<p class="status">{app.status}</p>{/if}
  </section>
</div>

<style>
  .shell { display: grid; grid-template-columns: 15rem 1fr 24rem; height: 100vh; }
  aside { background: var(--panel); border-right: 1px solid var(--line); display: flex; flex-direction: column; overflow: auto; }
  .brand { padding: 1rem; font-size: 1.05rem; border-bottom: 1px solid var(--line); }
  .brand b { color: var(--accent); }
  .brand small { display: block; color: var(--muted); font-size: .7rem; margin-top: .15rem; }
  nav { display: flex; flex-direction: column; padding: .5rem; gap: 2px; }
  nav button { all: unset; cursor: pointer; padding: .35rem .5rem; border-radius: 5px; font-size: .9rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  nav button:hover { background: var(--hover); }
  nav .on, nav button.on { background: var(--hover); color: var(--accent); }
  nav span { color: var(--muted); font-size: .8rem; float: right; }
  .sect { color: var(--muted); font-size: .7rem; text-transform: uppercase; letter-spacing: .08em; margin: .8rem .5rem .2rem; }
  .item { display: flex; border-radius: 5px; }
  .item button:first-child { flex: 1; }
  .item .x { opacity: 0; font-size: .7rem; }
  .item:hover .x { opacity: .7; }
  .item i { color: var(--bad); font-style: normal; }
  .add { color: var(--muted); }
  .warn { margin: auto .8rem .8rem; font-size: .8rem; color: var(--bad); }
  main { overflow: auto; padding: 1.2rem 1.6rem 4rem; }
  .side { border-left: 1px solid var(--line); padding: .8rem; overflow: auto; display: flex; flex-direction: column; gap: .5rem; background: var(--panel); }
  h4 { margin: .4rem 0 .2rem; font-size: .75rem; text-transform: uppercase; letter-spacing: .08em; color: var(--muted); }
  h4 span { font-weight: 400; background: var(--card); border-radius: 8px; padding: 0 .4rem; }
  h4 span.bad { background: var(--bad); color: #fff; }
  .problems { margin: 0; padding-left: 1rem; font-size: .82rem; }
  .problems .e { color: var(--bad); }
  .problems .w { color: var(--warn); }
  .muted { color: var(--muted); font-size: .85rem; }
  .status { font-size: .85rem; color: var(--good); }
  @media (max-width: 1100px) { .shell { grid-template-columns: 12rem 1fr; } .side { grid-column: 1 / -1; } }
</style>
