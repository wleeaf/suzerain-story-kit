<script lang="ts">
  import { callLabel } from '../lib/convtable.ts';
  import { fileName } from '../lib/records.ts';
  import { app, build, dxFor } from '../lib/state.svelte.ts';
  import { download as save } from '../lib/exporter.ts';
  import { modFilesNow, modZipNow } from '../lib/sync.svelte.ts';
  import { scheduleOf, storyName } from '../lib/gameindex.ts';
  import Problems from '../components/Problems.svelte';
  import Copy from '../components/Copy.svelte';
  import OsTag from '../components/OsTag.svelte';
  import { osPath } from '../lib/paths.ts';
  import type { Anchor, Item, Mod } from '../lib/model.ts';
  import { typeById } from '../lib/types/index.ts';
  import { describeCondition } from '../lib/rules.ts';
  import { friendly } from '../lib/vars.svelte.ts';
  import { dxConversation, dxEntity } from '../lib/dialogue.ts';
  import { recordTitle } from '../lib/types/schema.ts';
  import { FIRST_KIT, compareVersions, stampKit } from '../lib/kitversion.ts';

  const out = $derived(build.out);
  const errors = $derived((out?.problems ?? []).filter(p => p.level === 'error').length);
  const story = $derived(storyName(app.index, app.mod.pack));
  let saveErr = $state('');
  /** The Story Kit the connected game runs, and the one this mod needs, when the game's is too old for it. */
  const gameKit = $derived(stampKit(app.index?.stamp));
  const need = $derived(out?.requires?.version ?? FIRST_KIT);
  const tooOld = $derived(!!gameKit && compareVersions(need, gameKit) > 0);
  /** The game's StoryMods folder at Steam's usual place (Set up shows other places). */
  const storyMods = $derived(app.setup.os === 'windows' ? 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Suzerain\\StoryMods' : '~/.local/share/Steam/steamapps/common/Suzerain/StoryMods');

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
    const rule = (r: string) => describeCondition(r, friendly, callLabel);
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
      case 'decisionedit': return { where: it.record ? `On the map, in the game’s decision ${it.record}` : 'No decision picked', when: 'when the game offers it' };
      case 'billedit': return { where: it.record ? `On the map, in the game’s bill ${it.record}` : 'No bill picked', when: 'when the game sends it' };
      case 'choicepaneledit': return { where: it.page ? `In the game’s choice panel ${it.panel}, on its page ${it.page}` : 'No page picked', when: 'when the game opens the panel' };
      case 'journal': return { where: 'The journal’s Decisions page (the book on the right of the map)', when: it.rule?.trim() ? `once ${rule(it.rule)}` : 'once a change of your mod adds it' };
      case 'decision': case 'bill': return { where: 'On the map, at its place, in its step' };
      case 'report': return { where: 'The turn’s reports (on the map, at its place)' };
      case 'codex': return { where: 'The codex, once unlocked' };
      case 'recordedit': {
        const what = it.file ? `${fileName(it.file).toLowerCase()} “${it.record}”` : 'no record picked';
        return { where: it.mode === 'new' ? `Wherever the game shows its ${it.file ? fileName(it.file).toLowerCase() : 'record'}s: your ${it.key}, made from ${what}` : it.remove ? `Nowhere: it removes the ${what}` : `Wherever the game shows the ${what}` };
      }
      default: { const ty = typeById(it.type); return ty?.where?.(it) ?? { where: ty ? `Where the game shows ${ty.plural.toLowerCase()}` : '' }; }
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
    ConversationData: 'conversations', NarrationData: 'narration events', FlowDialogueData: 'dialogues', FlowDialogueFragmentData: 'lines and options',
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
  <h1>Test in game</h1>
  <p class="lead">Put your mod in the game and play it. Follow the steps in order.</p>

  <div class="steps">
  <section class="step">
    <div class="body">
      <h2><span class="num">1</span>Fix the problems</h2>
      <p>Red items stop the game from using part of your mod. Yellow ones are worth a look but don’t block anything.</p>
      <Problems />
    </div>
  </section>

  <section class="step">
    <div class="body">
      <h2><span class="num">2</span>Put your mod in the StoryMods folder</h2>
      <ol class="do">
        <li><b>Download your mod.</b>
          <div class="act"><button class="primary" onclick={download} disabled={!out || busy}>Download {app.mod.id}-{app.mod.version}.zip</button></div>
          {#if !out}<span class="hint block">Connect your game first (<a href="#/setup">Set up</a>, step 3): the editor needs it to build the mod.</span>{/if}
          {#if saveErr}<div class="callout bad">{saveErr}</div>{/if}</li>
        <li><b>Updating it?</b> Delete the old <code>{app.mod.id}</code> folder in <code>StoryMods</code> first. New mod? Skip this.</li>
        <li><b>Extract the zip into the StoryMods folder:</b>
          <Copy text={storyMods} kind="path" />
          <span class="hint block">That is Steam’s usual place. Game somewhere else? See <a href="#/setup">Set up</a>, step 1.</span>
          {#if app.setup.os === 'windows'}
            <p><OsTag os="windows" /> Right-click the zip → <b>Extract All…</b> → <b>Browse…</b> → paste the path above into the address bar → <b>Select Folder</b> → <b>Extract</b>.</p>
          {:else}
            <p><OsTag os="linux" /> In a terminal:</p>
            <Copy text={`unzip -o ~/Downloads/${app.mod.id}-${app.mod.version}.zip -d ${storyMods}`} kind="command" />
            <p class="hint">Or open the zip with your file manager and extract it there. Press <kbd>Ctrl</kbd>+<kbd>L</kbd> and paste the path, since <code>.local</code> is hidden.</p>
          {/if}</li>
        <li><b>Check the result.</b> The zip holds one folder, <code>{app.mod.id}</code>, with <code>mod.json</code> directly inside it:
          <pre class="tree">{osPath('Suzerain/')}
└─ {osPath('StoryMods/')}
   ├─ game-index.json
   └─ <b>{osPath(`${app.mod.id}/`)}</b>
      ├─ <b>mod.json</b>
      ├─ project.modkit.json
      └─ {osPath('data/')}</pre></li>
      </ol>
      <div class="callout warn"><p><b>Watch for a doubled folder.</b> Some unzip tools make one more folder, named after the mod or the zip:</p>
        <Copy text={osPath(`StoryMods/${app.mod.id}/${app.mod.id}/mod.json`)} kind="path" />
        <p>Then the game doesn’t find your mod. Move the inner folder up one level, so that this exists:</p>
        <Copy text={osPath(`StoryMods/${app.mod.id}/mod.json`)} kind="path" /></div>
    </div>
  </section>

  <section class="step">
    <div class="body">
      <h2><span class="num">3</span>Start the game and find what you made</h2>
      {#if tooOld}<div class="callout bad" role="alert"><b>Your game has Story Kit {gameKit}, but this mod needs Story Kit {need}</b>{out?.requires?.because?.length ? ` for its ${out.requires.because.join(' and ')}` : ''}. {compareVersions(gameKit, '0.2.0') < 0 ? 'That kit loads the mod without those parts.' : 'That kit skips the mod and says so on the main menu.'} <a href="#/setup">Update the Story Kit</a> first: Set up shows how, in two minutes.</div>{/if}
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
    <div class="body">
      <h2><span class="num">4</span>Didn’t show up? Read the load report</h2>
      <p>Each time the game starts, it writes a load report: what it loaded from every mod, and what went wrong. It is here, in the game folder:</p>
      <Copy text={osPath('StoryMods/load-report.json')} kind="path" />
      <p>Choose that file and this page explains it.</p>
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
        <li><b>Is the Story Kit installed?</b> The main menu shows “Suzerain Story Kit” in the top-left corner, and <code>version.dll</code> sits next to <code>Suzerain.exe</code>.{#if app.setup.os !== 'windows'}{' '}<OsTag os="linux" /> Is the launch option set?{/if} See <a href="#/setup">Set up</a>, step 1.</li>
        <li>No load report at all? KitLoader didn’t start the runtime. <code>KitLoader.log</code> in the game folder says why.</li>
        <li>Did you play to the right turn, in a campaign of {story}?</li>
        <li>Does it have a rule (“Only available if”, “Publish when”, …) that was false at that point?</li>
        <li>Changed one of the game’s lines? If a game update changed that line, the game skips your edit and the load report says so.</li>
      </ul>
    </div>
  </section>

  <section class="step">
    <div class="body">
      <h2><span class="num">5</span>Share it</h2>
      <p>Send the zip to anyone. They need the Suzerain Story Kit (step 1 of <a href="#/setup">Set up</a>, or “Suzerain Story Kit” on Nexus Mods), then they unzip your mod into <code>StoryMods</code> exactly like you did. If you publish it, list the Story Kit as a requirement.</p>
      <p>To remove a mod, delete its folder from <code>StoryMods</code>. To turn it off for a while, move the folder out of <code>StoryMods</code>.</p>
    </div>
  </section>
  </div>
</div>

<style>
  .steps { margin-top: 1.4rem; }
  .step { padding: 1.4rem 0 1.6rem; border-top: 1px solid var(--line); }
  .body { min-width: 0; }
  .step h2 { display: flex; align-items: center; gap: .7rem; margin: 0 0 .6rem; font-size: 1.35rem; }
  .num { display: grid; place-items: center; flex: none; width: 2rem; height: 2rem; border-radius: 50%; background: var(--accent); color: var(--on-fill); font-size: 1rem; }
  ol { padding-left: 1.4rem; }
  ol > li { margin: .7rem 0; padding-left: .3rem; }
  ol > li::marker { font-weight: 700; color: var(--accent-2); }
  .tree { font-family: var(--mono); font-size: .88rem; background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--radius); padding: .7rem 1rem; line-height: 1.55; overflow-x: auto; }
  .tree b { color: var(--accent-2); }
  .hint { color: var(--muted); font-size: .9rem; }
  .hint.block { display: block; margin-top: .3rem; }
  .act { margin: .45rem 0 .2rem; }
  .do { padding-left: 1.4rem; }
  .do > li { margin: .9rem 0; }
  .callout p { margin: .3rem 0; }
  table { margin: .9rem 0; }
  td:first-child { font-weight: 600; }
  th, td { overflow-wrap: anywhere; }
  .callout ul { margin: .35rem 0 0; padding-left: 1.1rem; }
  .body > ul { padding-left: 1.2rem; }
  .body > ul li { margin: .3rem 0; }
</style>
