<script lang="ts">
  import { app, setIndex, saveHandle, loadHandle } from '../lib/state.svelte.ts';
  import { newMod } from '../lib/model.ts';
  let { onexport, onsave, canSave }: { onexport: () => void; onsave: () => void; canSave: boolean } = $props();
  let err = $state('');

  async function pickIndex(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try { setIndex(JSON.parse(await f.text())); err = ''; } catch (x: any) { err = x.message; }
  }
  async function connectFolder() {
    try {
      const dir: FileSystemDirectoryHandle = await (window as any).showDirectoryPicker({ id: 'storymods', mode: 'readwrite' });
      const kit = await dir.getDirectoryHandle('.kit');
      const f = await (await kit.getFileHandle('game-index.json')).getFile();
      setIndex(JSON.parse(await f.text()));
      await saveHandle(dir);
      app.status = `Connected to ${dir.name}`;
      err = '';
    } catch (x: any) { if (x.name !== 'AbortError') err = `That folder has no .kit/game-index.json. Pick the StoryMods folder inside the game folder, after starting the game once with the runtime installed. (${x.message})`; }
  }
  async function openProject(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      const m = JSON.parse(await f.text());
      if (m.format !== 1 || !Array.isArray(m.conversations)) throw new Error('Not a mod project (project.modkit.json).');
      app.mod = m; app.view = 'mod'; err = '';
    } catch (x: any) { err = x.message; }
  }
  function fresh() {
    if (!confirm('Start a new, empty mod? The current one is replaced (export it first if you want to keep it).')) return;
    app.mod = newMod(app.mod.pack); app.view = 'mod';
  }
  const hasFS = typeof window !== 'undefined' && 'showDirectoryPicker' in window;
  const packs = $derived(app.index?.storypacks ?? []);
</script>

<section>
  <h2>Mod</h2>
  <div class="grid">
    <label>Name <input bind:value={app.mod.name} /></label>
    <label>Id <small>(folder name; letters, digits, dashes)</small><input bind:value={app.mod.id} spellcheck="false" /></label>
    <label>Version <input bind:value={app.mod.version} /></label>
    <label>Story
      <select bind:value={app.mod.pack} disabled={!packs.length}>
        {#each packs as p}<option value={p.NameInDatabase}>{p.DisplayName}</option>{/each}
        {#if !packs.length}<option>{app.mod.pack}</option>{/if}
      </select></label>
    <label class="wide">Description <textarea bind:value={app.mod.description} rows="3"></textarea></label>
  </div>

  <h3>Your game</h3>
  {#if app.index}
    <p>Game index from Suzerain <b>{app.index.gameVersion}</b>: {app.index.variables.length.toLocaleString()} variables,
      {(app.index.entities.CharacterData ?? []).length} characters, {app.index.luaFunctions.length} functions.</p>
  {:else}
    <p>The editor needs to know about your copy of the game. Install the mod kit runtime, start Suzerain once, then
      {hasFS ? 'connect your StoryMods folder, or ' : ''}open <code>StoryMods/.kit/game-index.json</code>. It stays on your computer.</p>
  {/if}
  <div class="row">
    {#if hasFS}<button class="primary" onclick={connectFolder}>Connect StoryMods folder</button>{/if}
    <label class="file">Open game index…<input type="file" accept=".json" onchange={pickIndex} /></label>
  </div>

  <h3>Files</h3>
  <div class="row">
    <button class="primary" onclick={onexport}>Download mod (.zip)</button>
    {#if hasFS}<button onclick={onsave} disabled={!canSave}>Save into StoryMods</button>{/if}
    <label class="file">Open a project…<input type="file" accept=".json" onchange={openProject} /></label>
    <button onclick={fresh}>New mod</button>
  </div>
  <p class="muted">The zip holds a folder named after the mod id; put it in <code>Suzerain/StoryMods/</code>. It includes
    <code>project.modkit.json</code>, which you can open here again to keep editing.</p>
  {#if err}<p class="err">{err}</p>{/if}
</section>

<style>
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: .5rem 1rem; }
  .wide { grid-column: 1 / -1; }
  label { display: block; font-size: .85rem; color: var(--muted); }
  label input, label select, label textarea { display: block; width: 100%; box-sizing: border-box; margin-top: .2rem; }
  .row { display: flex; gap: .5rem; flex-wrap: wrap; align-items: center; }
  .file { display: inline-block; cursor: pointer; border: 1px solid var(--line); border-radius: 6px; padding: .35rem .7rem; color: var(--fg); font-size: .9rem; }
  .file input { display: none; }
  .muted { color: var(--muted); font-size: .85rem; }
  .err { color: var(--bad); }
  h3 { margin-top: 1.6rem; }
</style>
