<script lang="ts">
  import { app, build, loadHandle, dxFor } from '../lib/state.svelte.ts';
  import { download as save, writeFiles } from '../lib/exporter.ts';
  import { modFilesNow, modZipNow } from '../lib/sync.svelte.ts';
  import { scheduleOf } from '../lib/gameindex.ts';
  import Problems from '../components/Problems.svelte';
  import DocHead from '../components/DocHead.svelte';
  import Stamp from '../components/Stamp.svelte';
  import type { Anchor, Item, Mod } from '../lib/model.ts';
  import { typeById } from '../lib/types/index.ts';
  import { describeCondition } from '../lib/rules.ts';
  import { friendly } from '../lib/vars.svelte.ts';
  import { dxConversation, dxEntity } from '../lib/dialogue.ts';
  import { recordTitle } from '../lib/types/schema.ts';

  const out = $derived(build.out);
  const errors = $derived((out?.problems ?? []).filter(p => p.level === 'error').length);
  const story = $derived(app.index?.storypacks.find(p => p.NameInDatabase === app.mod.pack)?.DisplayName ?? app.mod.pack.replace('StoryPack_', ''));
  const hasFS = typeof window !== 'undefined' && 'showDirectoryPicker' in window;
  let saved = $state(''), saveErr = $state('');

  const where = $derived.by(() => {
    const ix = app.index;
    if (!ix) return { convs: [], items: [] };
    const s = scheduleOf(ix, app.mod.pack);
    const titles = new Map<string, string>();
    for (const list of Object.values(ix.entities)) for (const e of list) if (e.title) titles.set(e.name, e.title);
    const findStep = (frag: string) => {
      let r = '';
      s?.Turns.forEach((t, ti) => t.Steps.forEach((st, si) => { if (st.Fragments.includes(frag)) r = `turn ${ti + 1}, step ${si + 1}`; }));
      return r;
    };
    // A conversation placed next to another part of the mod is told by that part: "just after “X” (just after turn 4, step 6)".
    const mine = new Map<string, { title: string; placement: Anchor | null }>([
      ...app.mod.items.filter(i => i.placement !== undefined).map(i => [i.key, { title: i.title, placement: i.placement ?? null }] as const),
      ...app.mod.conversations.map(c => [c.key, { title: c.title, placement: c.placement }] as const),
      ...app.mod.conversations.flatMap(c => c.repeats ?? []).map(r => [r.key, { title: r.title, placement: r.placement }] as const),
    ]);
    const when = (a: Anchor | null, seen: Set<string>): string => {
      if (!a?.fragment) return '';
      const mode = a.mode === 'before' ? 'just before' : a.mode === 'after' ? 'just after' : 'in';
      const own = mine.get(a.fragment);
      if (own && !seen.has(a.fragment)) { const there = when(own.placement, new Set([...seen, a.fragment])); return there ? `${mode} “${own.title}” (${there})` : ''; }
      const at = findStep(a.fragment);
      return at ? `${mode} ${at}` : '';
    };
    const token = (t: string) => (ix.entities.MapTokenData ?? []).find(x => x.name === t)?.title ?? '';
    const convs = app.mod.conversations.flatMap(c => [{ title: c.title, when: when(c.placement, new Set([c.key])), place: token(c.token) },
      ...(c.repeats ?? []).map(r => ({ title: r.title, when: when(r.placement, new Set([r.key])), place: token(r.token) }))]);
    // Everything else the mod makes: where the player sees it, and when.
    const dx = dxFor(app.mod.pack);
    const items = app.mod.items.map(it => {
      const ty = typeById(it.type);
      const look = lookFor(it, dx);
      const placed = it.placement !== undefined ? when(it.placement ?? null, new Set([it.key])) : '';
      return { what: `${ty ? ty.label[0].toUpperCase() + ty.label.slice(1) : it.type}: ${it.title || 'Untitled'}`, where: look.where, when: placed || look.when || '' };
    });
    return { convs, items };
  });
  /** Where the player finds a piece of the mod in the game, and when it shows. */
  function lookFor(it: Item, dx: ReturnType<typeof dxFor>): { where: string; when?: string } {
    const rule = (r: string) => describeCondition(r, friendly);
    switch (it.type) {
      case 'news': return { where: 'The news panel (the News button on the right of the map)', when: it.publish === 'rule' ? (it.rule?.trim() ? `the first time ${rule(it.rule)}` : 'never: it has no rule yet') : 'when a change of your mod publishes it' };
      case 'convedit': {
        const c = dxConversation(dx, it.conversation);
        const at = c && app.index ? stepOf(c.name) : '';
        return { where: c ? `In the game’s conversation “${c.title || c.name}”` : 'No conversation picked', when: at ? `when it comes up: ${at}${it.rule?.trim() ? `, while ${rule(it.rule)}` : ''}` : (it.rule?.trim() ? `when it comes up, while ${rule(it.rule)}` : 'when it comes up in the game') };
      }
      case 'textedit': return { where: 'Wherever the game shows that text (its news, report, decision, …)' };
      case 'decreeedit': {
        const e = it.decree ? dxEntity(dx, 'DecreeData', it.decree.slice(it.decree.indexOf('/') + 1)) : undefined;
        return { where: `On the decree panel: ${e ? `“${recordTitle(e)}”` : it.decree ? it.decree.slice(it.decree.indexOf('/') + 1) : 'no decree picked'}`, when: it.onEnact?.trim() && !it.newTitle && !it.newDescription ? 'its change runs when the player signs it' : '' };
      }
      case 'decree': return { where: 'On the decree panel' };
      case 'decision': case 'bill': return { where: 'On the map, at its place, in its step' };
      case 'report': return { where: 'The turn’s reports (on the map, at its place)' };
      case 'codex': return { where: 'The codex, once unlocked' };
      default: { const ty = typeById(it.type); return { where: ty ? `Where the game shows ${ty.plural.toLowerCase()}` : '' }; }
    }
  }
  function stepOf(frag: string): string {
    const s = app.index && scheduleOf(app.index, app.mod.pack);
    let r = '';
    s?.Turns.forEach((t, ti) => t.Steps.forEach((st, si) => { if (st.Fragments.includes(frag)) r = `turn ${ti + 1}, step ${si + 1}`; }));
    return r;
  }

  const stillBad = (what: string) => !!errors && !confirm(`Your mod still has ${errors} problem${errors === 1 ? '' : 's'} marked red. The game may skip those parts. ${what} anyway?`);
  let busy = $state(false);
  async function download() {
    if (!out || stillBad('Download')) return;
    busy = true; saveErr = '';
    try { const z = await modZipNow(app.mod.id); if (z) save(`${app.mod.id}-${app.mod.version}.zip`, z); }
    catch (e: any) { saveErr = 'Couldn’t make the zip: ' + e.message; }
    finally { busy = false; }
  }
  async function saveToGame() {
    if (!out || stillBad('Save it')) return;
    saveErr = ''; saved = '';
    try {
      let dir = await loadHandle();
      if (!dir || (await (dir as any).requestPermission({ mode: 'readwrite' })) !== 'granted')
        dir = await (window as any).showDirectoryPicker({ id: 'storymods', mode: 'readwrite' });
      busy = true;
      const files = await modFilesNow();
      if (!files) throw new Error('your mod isn’t ready yet');
      await writeFiles(dir!, app.mod.id, files);
      saved = `Saved to StoryMods/${app.mod.id}.`;
    } catch (e: any) { if (e.name !== 'AbortError') saveErr = 'Couldn’t save there: ' + e.message; }
    finally { busy = false; }
  }

  // --- the load report ---
  type FileReport = { mod: string; file: string; items: number; found: number; missing: string[]; conditionErrors: string[] };
  let report = $state<{ time: string; mods: { Id: string; Name: string; Version: string }[]; files: FileReport[] } | null>(null);
  let reportErr = $state('');
  async function readReport(e: Event) {
    const input = e.target as HTMLInputElement, f = input.files?.[0];
    input.value = ''; // the game rewrites the report each start; let the same file be chosen again
    if (!f) return;
    try {
      const r = JSON.parse(await f.text());
      if (!r || !Array.isArray(r.files) || (r.mods !== undefined && !Array.isArray(r.mods))) throw 0;
      const list = (x: unknown) => (Array.isArray(x) ? x.map(String) : []);
      report = {
        time: r.time, mods: (r.mods ?? []).filter((m: any) => m && typeof m === 'object'),
        files: r.files.filter((f: any) => f && typeof f === 'object')
          .map((f: any) => ({ ...f, found: Number(f.found) || 0, missing: list(f.missing), conditionErrors: list(f.conditionErrors) })),
      };
      reportErr = '';
    }
    catch { report = null; reportErr = 'That isn’t a load report. Pick load-report.json from the StoryMods folder.'; }
  }
  const FILE_NAMES: Record<string, string> = {
    ConversationData: 'conversations', FlowDialogueData: 'dialogues', FlowDialogueFragmentData: 'lines and options',
    FlowConditionData: 'rules', FlowInstructionData: 'changes', FlowHubData: 'menus', FlowFragmentData: 'folders',
    _Variables: 'memory items', _GameFlow: 'placement in turns', _StoryPacks: 'story settings',
    DecisionData: 'decisions', DecreeData: 'decrees', DecreeApprovalData: 'councillor reactions', NewsData: 'news articles',
    ReportData: 'reports', SituationData: 'situations', PolicyData: 'policies', HUDPeriodicStatModifierData: 'resource lines',
    HUDStatData: 'resources', ConditionalInstructionData: 'automatic triggers',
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
  <DocHead no="4" label="Dispatch of a mod to the game" />
  <div class="route-slip" aria-hidden="true">
    <span class="rs-cap">Route to</span>
    {#each ['Fix', 'Install', 'Play', 'Report', 'Share'] as r, k}<span class="rs"><i class:x={k === 0 && !errors && !!out}></i>{k + 1} {r}</span>{/each}
  </div>
  <h1>Test in game</h1>
  <p class="lead">Put your mod in the game and play it. Follow the steps in order.</p>

  <div class="steps">
  <section class="step">
    <div class="n"><small aria-hidden="true">Part</small>1</div>
    <div class="body">
      <h2>Fix the problems</h2>
      <p>Red items stop the game from using part of your mod. Yellow ones are worth a look but don’t block anything.</p>
      <Problems />
    </div>
  </section>

  <section class="step">
    <div class="n"><small aria-hidden="true">Part</small>2</div>
    <div class="body">
      <h2>Put your mod in the StoryMods folder</h2>
      {#if hasFS}
        <p><b>The quick way:</b> let the editor save it straight into the game folder.</p>
        <button class="primary" onclick={saveToGame} disabled={!out || busy}>Save into StoryMods</button>
        {#if saved}<div class="callout good"><span class="sent"><Stamp text="Dispatched" tone="violet" rot={-6} size={.8} date /></span><b>{saved}</b> Go on to step 3.</div>{/if}
        {#if saveErr}<div class="callout bad">{saveErr}</div>{/if}
        <p class="or"><span>Or by hand:</span></p>
      {/if}
      <ol>
        <li><button class:primary={!hasFS} onclick={download} disabled={!out || busy}>Download {app.mod.id}-{app.mod.version}.zip</button></li>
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
    <div class="n"><small aria-hidden="true">Part</small>3</div>
    <div class="body">
      <h2>Start the game and find what you made</h2>
      <p>Start Suzerain and begin a <b>new campaign of {story}</b>. A save from before the turn you chose works too, but a later save has already passed it.</p>
      {#if where.convs.length}
        <table>
          <thead><tr><th>Conversation</th><th>When</th><th>On the map at</th></tr></thead>
          <tbody>{#each where.convs as w}<tr><td>{w.title}</td><td>{w.when || 'not placed: it won’t come up'}</td><td>{w.place || 'no place chosen'}</td></tr>{/each}</tbody>
        </table>
        <p>When that step comes, your conversation’s icon appears at its place on the map, like the game’s own. Click it to play.</p>
      {/if}
      {#if where.items.length}
        <table>
          <thead><tr><th>Part of your mod</th><th>Where to look</th><th>When</th></tr></thead>
          <tbody>{#each where.items as w}<tr><td>{w.what}</td><td>{w.where}</td><td>{w.when}</td></tr>{/each}</tbody>
        </table>
      {/if}
      {#if !where.convs.length && !where.items.length}<p class="muted">Your mod is empty: write something first.</p>{/if}
    </div>
  </section>

  <section class="step">
    <div class="n"><small aria-hidden="true">Part</small>4</div>
    <div class="body">
      <h2>Didn’t show up? Read the load report</h2>
      <p>Each time the game starts, it writes <code>StoryMods/load-report.json</code>: what it loaded from every mod and what went wrong. Choose that file and this page explains it.</p>
      <label class="btn">Choose load-report.json…<input type="file" accept=".json" class="vh" onchange={readReport} /></label>
      {#if reportErr}<div class="callout bad">{reportErr}</div>{/if}
      {#if report}
        {#if report.time && !isNaN(Date.parse(report.time))}<p class="hint">Written {new Date(report.time).toLocaleString()}.</p>{/if}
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
        <li>Is the Suzerain Story Kit installed: <code>version.dll</code> next to <code>Suzerain.exe</code>, and <code>ModKit.Runtime.dll</code> in <code>KitLoader/Mods</code>? On Linux or Steam Deck, is the launch option set? (<a href="#/setup">Set up</a>, step 1)</li>
        <li>No load report at all? KitLoader didn’t start the runtime. <code>KitLoader.log</code> in the game folder says why.</li>
        <li>Did you play to the right turn, in a campaign of {story}?</li>
        <li>Does it have a rule (“Only available if”, “Publish when”, …) that was false at that point?</li>
        <li>Changed one of the game’s lines? If a game update changed that line, the game skips your edit and the load report says so.</li>
      </ul>
    </div>
  </section>

  <section class="step">
    <div class="n"><small aria-hidden="true">Part</small>5</div>
    <div class="body">
      <h2>Share it</h2>
      <p>Send the zip to anyone. They need the Suzerain Story Kit (step 1 of <a href="#/setup">Set up</a>, or “Suzerain Story Kit” on Nexus Mods), then they unzip your mod into <code>StoryMods</code> exactly like you did. If you publish it, list the Story Kit as a requirement.</p>
      <p>To remove a mod, delete its folder from <code>StoryMods</code>.</p>
    </div>
  </section>
  </div>
</div>

<style>
  .route-slip { display: flex; flex-wrap: wrap; align-items: stretch; border: 1px solid var(--rule); margin: -1rem 0 1.8rem; background: #ffffff4d; }
  .rs-cap { padding: .45rem .7rem; font: 700 .72rem/1 var(--caps); letter-spacing: .16em; text-transform: uppercase; color: var(--paper); background: var(--form); display: flex; align-items: center; }
  .rs { display: flex; align-items: center; gap: .45rem; padding: .4rem .8rem; font: 600 .9rem/1 var(--caps); letter-spacing: .06em; text-transform: uppercase; color: var(--form-2); border-left: 1px solid var(--rule-2); }
  .rs i { width: .95rem; height: .95rem; border: 1.5px solid var(--form); background: #ffffffb0; display: grid; place-items: center; font: normal 700 .85rem/1 var(--type); color: var(--typed); }
  .rs i.x::after { content: "X"; }
  .steps { border-bottom: 1px solid var(--rule); }
  .step { position: relative; display: grid; grid-template-columns: 4.2rem 1fr; gap: 1.4rem; padding: 1.8rem 0 1.9rem; border-top: 1px solid var(--rule); }
  .n {
    align-self: start; display: flex; flex-direction: column; align-items: center; justify-content: center; width: 4.2rem; height: 4.6rem; border: 2px solid var(--form);
    font: 800 2.8rem/1 var(--stencil); color: var(--form-2); background: #ffffff70;
  }
  .n small { font: 700 .62rem/1 var(--caps); letter-spacing: .2em; text-transform: uppercase; color: var(--form); margin-bottom: .1rem; }
  .body { min-width: 0; }
  .step h2 { margin: .2rem 0 .55rem; font-size: 1.85rem; }
  ol { padding-left: 0; list-style: none; counter-reset: li; }
  ol > li { counter-increment: li; position: relative; margin: .75rem 0; padding-left: 2.2rem; }
  ol > li::before { content: "(" counter(li, lower-alpha) ")"; position: absolute; left: 0; top: .3rem; font: 700 .95rem/1.6 var(--type); color: var(--form); }
  .or { display: flex; align-items: center; gap: .8rem; margin: 1.5rem 0 .4rem; font: 700 .8rem/1 var(--caps); letter-spacing: .14em; text-transform: uppercase; color: var(--form); }
  .or::after { content: ""; flex: 1; border-top: 1px dashed var(--rule); }
  .tree { font-family: var(--type); font-size: .95rem; color: var(--typed); background: #fffdf4 var(--grain); border: 1px solid var(--rule-2); padding: .85rem 1.1rem; line-height: 1.5; overflow-x: auto;
          box-shadow: 0 1px 2px #0002; }
  .tree b { color: var(--red); }
  .hint { color: var(--muted); font-size: .9rem; }
  table { margin: .9rem 0; }
  td { font-family: var(--type); color: var(--typed); }
  td:first-child { font-weight: 700; }
  .callout ul { margin: .35rem 0 0; padding-left: 1.1rem; }
  .callout.good { position: relative; padding-right: 9rem; }
  .sent { position: absolute; right: .8rem; top: 50%; translate: 0 -50%; }
  .body > ul { padding-left: 1.2rem; }
  .body > ul li { margin: .3rem 0; }
  .body > ul li::marker { content: "— "; color: var(--form); }
  @media (max-width: 640px) {
    .step { grid-template-columns: 1fr; gap: .6rem; }
    .n { flex-direction: row; gap: .4rem; width: auto; height: auto; padding: .3rem .6rem; font-size: 1.6rem; justify-self: start; }
    .n small { margin: 0; }
    .step h2 { font-size: 1.6rem; }
    .callout.good { padding-right: 1.1rem; } .sent { position: static; display: block; translate: none; margin-bottom: .5rem; }
  }
</style>
