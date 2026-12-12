<script lang="ts">
  import { app, build, loadHandle } from '../lib/state.svelte.ts';
  import { downloadZip, writeToFolder } from '../lib/exporter.ts';
  import { scheduleOf } from '../lib/gameindex.ts';
  import Problems from '../components/Problems.svelte';
  import DocHead from '../components/DocHead.svelte';
  import type { Mod } from '../lib/model.ts';

  const out = $derived(build.out);
  const errors = $derived((out?.problems ?? []).filter(p => p.level === 'error').length);
  const story = $derived(app.index?.storypacks.find(p => p.NameInDatabase === app.mod.pack)?.DisplayName ?? app.mod.pack.replace('StoryPack_', ''));
  const hasFS = typeof window !== 'undefined' && 'showDirectoryPicker' in window;
  let saved = $state(''), saveErr = $state('');

  const where = $derived.by(() => {
    const ix = app.index;
    if (!ix) return [];
    const s = scheduleOf(ix, app.mod.pack);
    const titles = new Map<string, string>();
    for (const list of Object.values(ix.entities)) for (const e of list) if (e.title) titles.set(e.name, e.title);
    const findStep = (frag: string) => {
      let r = '';
      s?.Turns.forEach((t, ti) => t.Steps.forEach((st, si) => { if (st.Fragments.includes(frag)) r = `turn ${ti + 1}, step ${si + 1}`; }));
      return r;
    };
    return app.mod.conversations.map(c => {
      const at = c.placement?.fragment ? findStep(c.placement.fragment) : '';
      const mode = c.placement?.mode === 'before' ? 'just before' : c.placement?.mode === 'after' ? 'just after' : 'in';
      return { title: c.title, when: at ? `${mode} ${at}` : '', place: (ix.entities.MapTokenData ?? []).find(t => t.name === c.token)?.title ?? '' };
    });
  });

  function download() {
    if (!out) return;
    if (errors && !confirm(`Your mod still has ${errors} problem${errors === 1 ? '' : 's'} marked red. The game may skip those parts. Download anyway?`)) return;
    downloadZip($state.snapshot(app.mod) as Mod, out);
  }
  async function saveToGame() {
    if (!out) return;
    saveErr = ''; saved = '';
    try {
      let dir = await loadHandle();
      if (!dir || (await (dir as any).requestPermission({ mode: 'readwrite' })) !== 'granted')
        dir = await (window as any).showDirectoryPicker({ id: 'storymods', mode: 'readwrite' });
      await writeToFolder(dir!, $state.snapshot(app.mod) as Mod, out);
      saved = `Saved to StoryMods/${app.mod.id}.`;
    } catch (e: any) { if (e.name !== 'AbortError') saveErr = 'Couldn’t save there: ' + e.message; }
  }

  // --- the load report ---
  type FileReport = { mod: string; file: string; items: number; found: number; missing: string[]; conditionErrors: string[] };
  let report = $state<{ time: string; mods: { Id: string; Name: string; Version: string }[]; files: FileReport[] } | null>(null);
  let reportErr = $state('');
  async function readReport(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try { const r = JSON.parse(await f.text()); if (!Array.isArray(r.files)) throw 0; report = r; reportErr = ''; }
    catch { reportErr = 'That isn’t a load report. Pick load-report.json from the StoryMods folder.'; }
  }
  const FILE_NAMES: Record<string, string> = {
    ConversationData: 'conversations', FlowDialogueData: 'dialogues', FlowDialogueFragmentData: 'lines and options',
    FlowConditionData: 'rules', FlowInstructionData: 'changes', FlowHubData: 'menus', FlowFragmentData: 'folders',
    _Variables: 'memory items', _GameFlow: 'placement in turns', _StoryPacks: 'story settings',
  };
  const reportMods = $derived(report ? report.mods.map(m => {
    const files = report!.files.filter(f => f.mod === m.Id);
    const issues = files.flatMap(f => [
      ...(f.missing.length ? [`${f.missing.length} of the ${FILE_NAMES[f.file] ?? f.file} didn’t reach the game.`] : []),
      ...f.conditionErrors.map(e => `${FILE_NAMES[f.file] ?? f.file}: ${e}`),
    ]);
    return { ...m, count: files.reduce((n, f) => n + f.found, 0), issues };
  }) : []);
</script>

<div class="page">
  <DocHead no="04" label="Test in game" />
  <h1>Test in game</h1>
  <p class="lead">Put your mod in the game and play it. Follow the steps in order.</p>

  <div class="steps">
  <section class="step">
    <div class="n">1</div>
    <div class="body">
      <h2>Fix the problems</h2>
      <p>Red items stop the game from using part of your mod. Yellow ones are worth a look but don’t block anything.</p>
      <Problems />
    </div>
  </section>

  <section class="step">
    <div class="n">2</div>
    <div class="body">
      <h2>Put your mod in the StoryMods folder</h2>
      {#if hasFS}
        <p><b>The quick way:</b> let the editor save it straight into the game folder.</p>
        <button class="primary" onclick={saveToGame} disabled={!out}>Save into StoryMods</button>
        {#if saved}<div class="callout good"><b>{saved}</b> Go on to step 3.</div>{/if}
        {#if saveErr}<div class="callout bad">{saveErr}</div>{/if}
        <p class="or"><span>Or by hand:</span></p>
      {/if}
      <ol>
        <li><button class:primary={!hasFS} onclick={download} disabled={!out}>Download {app.mod.id}.zip</button></li>
        <li>Open the zip. It holds one folder, <code>{app.mod.id}</code>. Copy that folder into <code>StoryMods</code> in the game folder, so it looks like this:
          <pre class="tree">Suzerain/
└─ StoryMods/
   ├─ game-index.json
   └─ <b>{app.mod.id}/</b>
      ├─ mod.json
      ├─ project.modkit.json
      └─ data/</pre>
        </li>
      </ol>
      <div class="callout warn"><b>Check for a doubled folder.</b> Some unzip tools make <code>StoryMods/{app.mod.id}/{app.mod.id}/mod.json</code>. The file <code>mod.json</code> must be directly inside <code>StoryMods/{app.mod.id}/</code>.</div>
      <p class="hint">Updating your mod later? Delete the old <code>{app.mod.id}</code> folder first, then copy the new one in.</p>
    </div>
  </section>

  <section class="step">
    <div class="n">3</div>
    <div class="body">
      <h2>Start the game and find your conversations</h2>
      <p>Start Suzerain and begin a <b>new campaign of {story}</b>. A save from before the turn you chose works too, but a later save has already passed it.</p>
      {#if where.length}
        <table>
          <thead><tr><th>Conversation</th><th>When</th><th>On the map at</th></tr></thead>
          <tbody>{#each where as w}<tr><td>{w.title}</td><td>{w.when || 'not placed: it won’t come up'}</td><td>{w.place || 'no place chosen'}</td></tr>{/each}</tbody>
        </table>
      {:else}<p class="muted">Your mod has no conversations yet.</p>{/if}
      <p>When that step comes, your conversation’s icon appears at its place on the map, like the game’s own. Click it to play.</p>
    </div>
  </section>

  <section class="step">
    <div class="n">4</div>
    <div class="body">
      <h2>Didn’t show up? Read the load report</h2>
      <p>Each time the game starts, it writes <code>StoryMods/load-report.json</code>: what it loaded from every mod and what went wrong. Choose that file and this page explains it.</p>
      <label class="btn">Choose load-report.json…<input type="file" accept=".json" class="vh" onchange={readReport} /></label>
      {#if reportErr}<div class="callout bad">{reportErr}</div>{/if}
      {#if report}
        <p class="hint">Written {new Date(report.time).toLocaleString()}.</p>
        {#if reportMods.length === 0}<div class="callout warn"><b>The game found no mods.</b> Check that the folder is in <code>StoryMods</code> and that <code>mod.json</code> is directly inside it (step 2).</div>{/if}
        {#each reportMods as m}
          <div class="callout" class:good={!m.issues.length} class:bad={m.issues.length}>
            <b>{m.Name} {m.Version}: {m.issues.length ? 'loaded with problems' : 'loaded fine'}</b>
            {#if m.issues.length}<ul>{#each m.issues as i}<li>{i}</li>{/each}</ul>
            {:else}All {m.count} pieces reached the game.{/if}
          </div>
        {/each}
        {#if !report.mods.some(m => m.Id === app.mod.id)}<p class="hint">Your current mod, <code>{app.mod.id}</code>, isn’t in this report. Was the game started after you copied it in?</p>{/if}
      {/if}
      <h3>Other things to check</h3>
      <ul>
        <li>Is <code>ModKit.Runtime.dll</code> in the game’s <code>Mods</code> folder? (<a href="#/setup">Set up</a>, step 2)</li>
        <li>Did you play to the right turn, in a campaign of {story}?</li>
        <li>Does the conversation have an “Only available if” rule that was false at that point?</li>
      </ul>
    </div>
  </section>

  <section class="step">
    <div class="n">5</div>
    <div class="body">
      <h2>Share it</h2>
      <p>Send the zip to anyone. They need MelonLoader and the runtime (steps 1 and 2 of <a href="#/setup">Set up</a>), then they unzip it into <code>StoryMods</code> exactly like you did.</p>
      <p>To remove a mod, delete its folder from <code>StoryMods</code>.</p>
    </div>
  </section>
  </div>
</div>

<style>
  .steps { margin-top: 1.4rem; }
  .step { position: relative; display: grid; grid-template-columns: 3rem 1fr; gap: 1.2rem; padding: 1.3rem 0 1.8rem; }
  .step:not(:last-child)::before { content: ""; position: absolute; left: 1.45rem; top: 4.3rem; bottom: -.2rem; width: 2px; background: repeating-linear-gradient(#cdbd9c 0 6px, transparent 6px 11px); }
  .n { position: relative; z-index: 1; width: 3rem; height: 3rem; border-radius: 50%; display: grid; place-items: center; font-family: var(--display); font-weight: 600; font-size: 1.3rem;
       background: radial-gradient(circle at 35% 30%, #b33a2b, var(--red-2)); color: #fff2e2; box-shadow: 0 0 0 4px #9a2a1e18, inset 0 1px 0 #ffffff33; }
  .body { min-width: 0; }
  .step h2 { margin: .45rem 0 .55rem; font-size: 1.45rem; }
  ol { padding-left: 1.25rem; }
  li { margin: .55rem 0; }
  ol > li::marker { font-family: var(--display); font-weight: 600; color: var(--red); }
  .or { display: flex; align-items: center; gap: .8rem; margin: 1.4rem 0 .4rem; font-weight: 600; font-size: .9rem; color: var(--muted); }
  .or::after { content: ""; flex: 1; height: 1px; background: var(--line-2); }
  .tree { font-family: var(--mono); font-size: .86rem; color: #3e3424; background: #fffcf5; border: 1px solid var(--line); border-left: 3px solid var(--brass); border-radius: 8px;
          padding: .85rem 1.1rem; line-height: 1.6; overflow-x: auto; box-shadow: var(--shadow); }
  .tree b { color: var(--red); }
  .hint { color: var(--muted); font-size: .9rem; }
  table { margin: .9rem 0; }
  td:first-child { font-family: var(--display); font-weight: 600; }
  .callout ul { margin: .35rem 0 0; padding-left: 1.1rem; }
  .body > ul { padding-left: 1.2rem; }
  .body > ul li::marker { color: var(--brass-deep); }
  @media (max-width: 640px) { .step { grid-template-columns: 2.4rem 1fr; gap: .8rem; } .n { width: 2.4rem; height: 2.4rem; font-size: 1.05rem; } .step:not(:last-child)::before { left: 1.15rem; top: 3.6rem; } }
</style>
