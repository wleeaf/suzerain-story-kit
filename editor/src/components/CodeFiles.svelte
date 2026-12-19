<script lang="ts" module>
  /** The file open on the Code page (its path), kept while the editor is open, so coming back finds it again. */
  export const codeView = $state({ path: '' });
  /** Opens a code file on the Code page (the problems list links here). */
  export function openCode(path: string) { if (path) codeView.path = path; }
</script>

<script lang="ts">
  // The mod's C# (lib/code.ts, docs/code.md): its files at the left, the open one in an editor at the right, with line
  // numbers, the checks the editor can make without a compiler, and a short sheet of the Story Kit API under it. The game
  // compiles the files when it starts; the editor only carries them, writes them into the download and reads them back.
  import { app } from '../lib/state.svelte.ts';
  import { CODE_GUIDE, CODE_KIT, CODE_API, checkCode, cleanCodePath, codeTemplate, newCodePath, pathProblem, renameClass, type CodeCheck } from '../lib/code.ts';
  import { osPath } from '../lib/paths.ts';
  import DocHead from './DocHead.svelte';
  import HandFiles from './HandFiles.svelte';
  import { tick } from 'svelte';

  const INDENT = '    ';
  const files = $derived(app.mod.code ?? []);
  /** In the game's order: the kit makes the classes in file order (ordinal). */
  const sorted = $derived([...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)));
  const current = $derived(files.find(f => f.path === codeView.path) ?? sorted[0]);
  const checks = $derived(checkCode(files, app.mod.codeDlls ?? []));
  const mine = $derived(checks.filter(c => c.path === current?.path || c.path === undefined));
  const marks = $derived(new Map(mine.filter(c => c.line).map(c => [c.line!, c])));
  const flagged = (path: string) => checks.find(c => c.path === path);
  const lines = $derived(current ? current.text.split('\n').length : 0);
  const rows = $derived(Math.max(lines + 1, 18));
  const dlls = $derived(app.mod.codeDlls ?? []);

  let ta = $state<HTMLTextAreaElement>();
  let caret = $state({ ln: 1, col: 1 });
  let note = $state('');
  let noteTimer: ReturnType<typeof setTimeout> | undefined;
  function say(text: string) { note = text; clearTimeout(noteTimer); noteTimer = setTimeout(() => (note = ''), 2600); }

  // --- files: add, rename, delete ---
  let renaming = $state<string | null>(null);
  let draft = $state('');
  let draftProblem = $state('');
  let renameBox = $state<HTMLInputElement>();

  function add() {
    const path = newCodePath(app.mod);
    // (through the project, so the list is the reactive one: `(x ??= [])` would push to the plain array given)
    if (!app.mod.code) app.mod.code = [];
    app.mod.code.push({ path, text: codeTemplate(path) });
    codeView.path = path;
    startRename(path, true);
  }
  async function startRename(path: string, fresh = false) {
    renaming = path; draft = path; draftProblem = '';
    // once the box is there (in the same task, so nothing typed meanwhile is overwritten by the selection)
    await tick();
    renameBox?.focus();
    // the name without .cs, so typing replaces it
    const dot = path.toLowerCase().lastIndexOf('.cs'), slash = path.lastIndexOf('/') + 1;
    renameBox?.setSelectionRange(slash, dot > slash ? dot : path.length);
    if (fresh) renameBox?.scrollIntoView({ block: 'nearest' });
  }
  function finishRename() {
    if (renaming === null) return;
    const from = renaming, f = files.find(x => x.path === from);
    let to = cleanCodePath(draft);
    if (to && !/\.[A-Za-z0-9]+$/.test(to)) to += '.cs';
    if (!f || to === from) { renaming = null; return; }
    const problem = pathProblem(to, files.filter(x => x !== f).map(x => x.path));
    if (problem) { draftProblem = problem; renameBox?.focus(); return; }
    f.text = renameClass(f.text, from, to);
    f.path = to;
    codeView.path = to;
    renaming = null;
  }
  function cancelRename() { renaming = null; draftProblem = ''; }
  function remove(path: string) {
    const list = app.mod.code;
    const i = list?.findIndex(f => f.path === path) ?? -1;
    if (!list || i < 0) return;
    const n = list[i].text.split('\n').filter(l => l.trim()).length;
    if (!confirm(`Delete code/${path}?\n\n${n ? `Its ${n} line${n === 1 ? '' : 's'} of C# go with it.` : 'It is empty.'} Undo (Ctrl+Z) brings it back; nothing else does once you download.`)) return;
    list.splice(i, 1);
    if (!list.length) delete app.mod.code;
    codeView.path = '';
  }

  // --- the editor: Tab and Shift+Tab indent, Enter keeps the indentation, Ctrl+S does nothing harmful ---

  /** Replaces [a, b) with `text` the way typing would, so the browser's own undo (and the editor's history) has it. */
  function put(a: number, b: number, text: string, selA?: number, selB?: number) {
    const el = ta!;
    el.focus();
    el.setSelectionRange(a, b);
    let done = false;
    try { done = text ? document.execCommand('insertText', false, text) : a === b || document.execCommand('delete', false); } catch { done = false; }
    if (!done || el.value.slice(a, a + text.length) !== text) {
      el.setRangeText(text, a, b, 'end');
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    }
    if (selA !== undefined) el.setSelectionRange(selA, selB ?? selA);
    track();
  }
  /** Leaving the editor with the keyboard: Esc, then Tab moves on as usual. */
  let tabOut = false;
  function keys(e: KeyboardEvent) {
    const el = e.currentTarget as HTMLTextAreaElement;
    const v = el.value, s = el.selectionStart, t = el.selectionEnd;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && (e.key === 's' || e.key === 'S')) { e.preventDefault(); say('Saved: the editor keeps your code in this browser as you type.'); return; }
    if (e.key === 'Escape') { tabOut = true; say('Press Tab to leave the editor.'); return; }
    if (e.key === 'Tab' && !mod && !e.altKey) {
      if (tabOut) { tabOut = false; return; }
      e.preventDefault();
      const ls = v.lastIndexOf('\n', s - 1) + 1;
      const multi = v.slice(s, t).includes('\n');
      if (!e.shiftKey && !multi) { put(s, t, INDENT); return; }
      // the lines of the selection, indented or outdented together
      const endAt = t > s && v[t - 1] === '\n' ? t - 1 : t;
      let le = v.indexOf('\n', endAt); if (le < 0) le = v.length;
      const block = v.slice(ls, le).split('\n');
      const out = block.map(l => e.shiftKey ? l.replace(/^( {1,4}|\t)/, '') : l.trim() ? INDENT + l : l);
      const text = out.join('\n');
      if (text === v.slice(ls, le)) return;
      const first = out[0].length - block[0].length;
      if (multi) put(ls, le, text, ls, ls + text.length);
      else put(ls, le, text, Math.max(ls, s + first), Math.max(ls, t + first));
      return;
    }
    tabOut = false;
    if (e.key === 'Enter' && !mod && !e.altKey && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      const ls = v.lastIndexOf('\n', s - 1) + 1;
      const indent = /^[ \t]*/.exec(v.slice(ls, s))![0];
      const before = v.slice(ls, s).trimEnd(), after = v.slice(t);
      const opens = before.endsWith('{') || before.endsWith('(') || before.endsWith('[');
      const closer = /^[ \t]*[}\])]/.test(after);
      if (opens && closer && /^[ \t]*[}\])]/.exec(after)![0].trim() === ({ '{': '}', '(': ')', '[': ']' } as Record<string, string>)[before.slice(-1)]) {
        // {|} → the cursor on an indented line between the two
        const mid = '\n' + indent + INDENT;
        const lead = /^[ \t]*/.exec(after)![0].length;
        put(s, t + lead, mid + '\n' + indent, s + mid.length);
        return;
      }
      put(s, t, '\n' + indent + (opens ? INDENT : ''));
      return;
    }
    if (e.key === '}' && !mod && !e.altKey && s === t) {
      // a } typed on a line of only spaces lines up with its {
      const ls = v.lastIndexOf('\n', s - 1) + 1;
      const head = v.slice(ls, s);
      if (head.length >= INDENT.length && /^ +$/.test(head)) { e.preventDefault(); put(ls, s, head.slice(INDENT.length) + '}'); }
    }
  }
  function track() {
    const el = ta;
    if (!el) return;
    const p = el.selectionStart, v = el.value;
    const ls = v.lastIndexOf('\n', p - 1) + 1;
    let ln = 1; for (let i = 0; i < ls; i++) if (v.charCodeAt(i) === 10) ln++;
    caret = { ln, col: p - ls + 1 };
  }
  /** Shows a line of the open file: the cursor at its start (from a check). */
  function goLine(line: number) {
    const el = ta;
    if (!el) return;
    let at = 0;
    for (let n = 1; n < line && at >= 0; n++) at = el.value.indexOf('\n', at) + 1;
    el.focus();
    el.setSelectionRange(at, at);
    const lh = parseFloat(getComputedStyle(el).lineHeight) || 20;
    const top = el.getBoundingClientRect().top + scrollY + (line - 1) * lh - innerHeight / 3;
    scrollTo({ top: Math.max(0, top) });
    track();
  }
  $effect(() => { void current?.path; caret = { ln: 1, col: 1 }; tabOut = false; });

  // --- the API sheet: open or closed, kept in this browser ---
  const SHEET_KEY = 'storykit.code.sheet';
  let sheetOpen = $state((() => { try { return localStorage.getItem(SHEET_KEY) === 'open'; } catch { return false; } })());
  function sheetToggled(e: Event) {
    sheetOpen = (e.currentTarget as HTMLDetailsElement).open;
    try { localStorage.setItem(SHEET_KEY, sheetOpen ? 'open' : 'closed'); } catch { /* not kept: fine */ }
  }
  const SHEET: { name: string; what: string; rows: [string, string][] }[] = [
    { name: 'StoryCode', what: 'your class derives from it', rows: [
      ['Start()', 'Once, when the game’s database (every mod’s data in it) is loaded. Subscribe to events here.'],
      ['Update()', 'Every frame from the main menu on. Keep it light.'],
      ['Mod', 'Id, Name, Version, Folder, File("data/notes.txt")'],
      ['Log', 'Info, Warn, Error: lines in KitLoader.log, marked with your mod’s id'],
    ] },
    { name: 'Story', what: 'where the player is, and what happens', rows: [
      ['InGame, Turn, Step, Pack', 'Where the story is; InGame is false in the main menu. IsSordland, IsRizia.'],
      ['Enable("Fragment")', 'Makes a conversation, decision, bill, report… available now. Make it in the editor; code decides when.'],
      ['IsDone("…"), IsWaiting("…")', 'Finished in this game; available and not done.'],
      ['NewGame, GameLoaded', 'A campaign started, or a save was loaded.'],
      ['TurnStarted(turn), TurnEnded(turn)', 'A turn began (turn 1 of a new game too) or ended.'],
      ['StepStarted, StepEvaluating', 'Once per step, before its fragments are offered; before every check of the step.'],
      ['FragmentFinished(name)', 'The player finished a conversation, decision, bill…'],
      ['DecisionShown(d), DecisionFinished(d)', 'd.Name, d.Options, d.Chosen; d.Is("Name"), d.Chose(0), d.Chose("Text").'],
      ['BillFinished(b)', 'b.Name, b.Title, b.Signed'],
      ['LineShown(line)', 'line.Speaker, line.SpeakerName, line.Text, line.IsPlayer, line.Kind, line.AutoAdvanced (skipped by the game at once)'],
    ] },
    { name: 'Vars', what: 'the story’s variables, saved with the game', rows: [
      ['Vars.Bool / Int / Number / Text(name, fallback)', 'Reads a variable: the game’s or your mod’s memory items.'],
      ['Vars.Set(name, value), Vars.Add(name, n), Vars.Has(name)', 'Writes one, adds to a number, asks if there is one. Only in a game. Saves keep only declared variables: declare yours in Story memory.'],
    ] },
    { name: 'Script', what: 'the game’s own script language', rows: [
      ['Script.Run("…"), Script.Check("…"), Script.Eval("…")', 'Runs an instruction, checks a condition, works out a value.'],
      ['Script.Function("MyMod.Name", (double x) => …)', 'A function your rules can call: MyMod.Name(3) > 4. Script.Action for one without a result.'],
    ] },
    { name: 'Saved', what: 'your mod’s own data in the player’s save', rows: [
      ['Saved.Get("key", fallback), Saved.Set("key", value)', 'Numbers, texts, lists, dictionaries, classes. Follows the save.'],
      ['Saved.Has("key"), Saved.Remove("key")', ''],
    ] },
    { name: 'Settings', what: 'the player’s choices, kept across games', rows: [
      ['Settings.Bool("key", default, "label")', 'Also Int, Number, Text. Listed in StoryMods/.settings/<mod>.json.'],
      ['Settings.Choice("mode", "muted", options, "label")', 'One of a few words (or an enum’s names); the file lists the options. A value that doesn’t fit falls back, with a note in the log.'],
      ['Settings.Key("key", "F8", "label")', 'A key by Keys’ names, checked against the keyboard.'],
      ['Settings.Set("key", value)', 'Changes one; written a moment after the last change and when the game closes.'],
    ] },
    { name: 'Game and Ui', what: 'the program around the story', rows: [
      ['Game.Focused, Game.FocusChanged(focused)', 'Whether the window is the active one, and when that changes.'],
      ['Game.Quitting', 'The game is closing: write a file, close a connection.'],
      ['Ui.Notice("Done.", seconds)', 'A line at the top right for a few seconds.'],
    ] },
    { name: 'Keys', what: 'the keyboard, read in Update()', rows: [
      ['Keys.Pressed("F8"), Keys.Held("LeftCtrl"), Keys.Released(…)', 'Unity’s key names; Ctrl, Shift, Alt, Esc and 1…9 work too.'],
    ] },
  ];
  const at = (c: CodeCheck) => c.line ? `line ${c.line}` : '';
</script>

<section class="code">
  <DocHead label="Your mod" />
  <h1>Code</h1>
  <p class="lead">C# for what the editor’s rules can’t say: logic across turns, numbers worked out, saved lists, keyboard
    shortcuts, reading lines as they appear. Make the story here in the editor; code decides when and how much.</p>
  <ul class="how">
    <li>The game compiles these files when it starts (only again after a change). Nothing to install or build.</li>
    <li>Code that doesn’t compile is listed with its file and line in the game’s load report (main menu) and in
      <code>KitLoader.log</code> in the game folder. Your mod’s data still loads.</li>
    <li>Players need Story Kit {CODE_KIT} or newer; your <code>mod.json</code> says <code>"api": {CODE_API}</code>. <a href={CODE_GUIDE} target="_blank" rel="noopener">Read the guide to code in a story mod</a>.</li>
  </ul>

  <HandFiles />
  {#if dlls.length}
    <div class="callout warn" role="note">
      <b>This mod also has {dlls.length} library DLL{dlls.length === 1 ? '' : 's'} in <code>code/</code> that the editor doesn’t carry</b>
      ({dlls.join(', ')}). Keep {dlls.length === 1 ? 'it' : 'them'} in the game folder, in <span class="nowrap"><code>{osPath(`StoryMods/${app.mod.id}/code`)}</code></span>: the zip you download here doesn’t hold {dlls.length === 1 ? 'it' : 'them'}, so copy {dlls.length === 1 ? 'it' : 'them'} along when you share the mod.
      <button class="ghost small" onclick={() => delete app.mod.codeDlls}>Forget this note</button>
    </div>
  {/if}

  {#if !files.length}
    <div class="empty">
      <div class="etext">
        <h2>No code yet</h2>
        <p>Most mods need none: conversations, decisions and their rules are made in the editor. Add code when your story
          needs something those rules can’t say, like a loan that grows every turn, a decision that shows only after three
          others, or a key that opens your own panel.</p>
        <button class="primary" onclick={add}>+ Add a code file</button>
        <p class="hint">It starts as a small class that writes a line to <code>KitLoader.log</code> every turn.</p>
      </div>
      <pre class="sample" aria-hidden="true"><span class="k">public class</span> Loan : <span class="t">StoryCode</span>
{'{'}
    <span class="k">public override void</span> Start()
    {'{'}
        Story.TurnEnded += turn =&gt;
            Vars.Add(<span class="s">"MyMod.Debt"</span>, 50);
    {'}'}
{'}'}</pre>
    </div>
  {:else}
    <div class="ide">
      <nav class="files" aria-label="Code files">
        <div class="fhead"><span class="root">code/</span><button class="ghost small" onclick={add} title="A new C# file">+ New file</button></div>
        <ul>
          {#each sorted as f (f)}
            {@const on = f === current}
            {@const flag = flagged(f.path)}
            <li class:on>
              <button class="file" aria-current={on ? 'true' : undefined} onclick={() => { codeView.path = f.path; renaming = null; }}>
                <span class="fname">{f.path}</span>
                {#if flag}<span class="flag {flag.level}" title={flag.text}>{flag.level === 'error' ? '●' : '▲'}</span>{/if}
                <span class="fl">{f.text.split('\n').length}</span>
              </button>
            </li>
          {/each}
        </ul>
      </nav>

      {#if current}
        <div class="pane">
          <div class="tab">
            {#if renaming === current.path}
              <form class="rename" onsubmit={e => { e.preventDefault(); finishRename(); }}>
                <label class="vh" for="code-rename">File name</label>
                <span class="pre">code/</span>
                <input id="code-rename" bind:this={renameBox} bind:value={draft} spellcheck="false" autocomplete="off" autocapitalize="off"
                  aria-invalid={draftProblem ? 'true' : undefined} aria-describedby={draftProblem ? 'code-rename-problem' : undefined}
                  oninput={() => (draftProblem = '')} onkeydown={e => { if (e.key === 'Escape') { e.preventDefault(); cancelRename(); } }} />
                <button class="small primary" type="submit">Rename</button>
                <button class="small ghost" type="button" onclick={cancelRename}>Cancel</button>
              </form>
            {:else}
              <span class="fpath"><span class="pre">code/</span>{current.path}</span>
              <span class="acts">
                <button class="ghost small" onclick={() => startRename(current.path)}>Rename</button>
                <button class="ghost small del" onclick={() => remove(current.path)}>Delete…</button>
              </span>
            {/if}
          </div>
          {#if draftProblem && renaming === current.path}<p class="bad" id="code-rename-problem" role="alert">{draftProblem}</p>{/if}

          <div class="ed">
            <div class="gut" aria-hidden="true">
              {#each { length: lines } as _, i}
                {@const m = marks.get(i + 1)}
                <span class:cur={caret.ln === i + 1} class:err={m?.level === 'error'} class:warn={m?.level === 'warning'}>{i + 1}</span>
              {/each}
            </div>
            <div class="txt">
            <textarea bind:this={ta} bind:value={current.text} {rows} wrap="off" spellcheck="false" autocomplete="off" autocapitalize="off"
              aria-label="The C# of code/{current.path}" onkeydown={keys} onkeyup={track} onclick={track} onselect={track} oninput={track} onfocus={track}></textarea>
            </div>
          </div>
          <div class="status" aria-live="polite">
            <span>Ln {caret.ln}, Col {caret.col}</span><span>{lines} line{lines === 1 ? '' : 's'}</span><span>C#</span><span class="wide-only">Spaces: 4</span>
            {#if note}<span class="note">{note}</span>{:else}<span class="keys wide-only">Esc, then Tab: leave the editor</span>{/if}
          </div>

          {#if mine.length}
            <ol class="checks" aria-label="What the editor noticed">
              {#each mine as c}
                <li class={c.level}>
                  <span class="icon" aria-hidden="true">{c.level === 'error' ? '●' : '▲'}</span>
                  <span>{c.text}{#if c.line}{' '}<button class="linkish" onclick={() => goLine(c.line!)}>Go to {at(c)}</button>{/if}</span>
                </li>
              {/each}
            </ol>
          {/if}
          <p class="hint">The editor checks only what it can see without a compiler: a class that derives from <code>StoryCode</code>, braces that close, file names. The game’s compiler says the rest when it starts.</p>
        </div>
      {/if}
    </div>
  {/if}

  <details class="sheet" open={sheetOpen} ontoggle={sheetToggled}>
    <summary>The Story Kit API at a glance</summary>
    <p class="hint">Everything is in scope: <code>System</code>, <code>System.Collections.Generic</code>, <code>System.Linq</code>, <code>System.Text</code> and <code>StoryKit</code>. The <a href={CODE_GUIDE} target="_blank" rel="noopener">guide</a> has the details.</p>
    <div class="groups">
      {#each SHEET as g}
        <section class="grp">
          <h3><code class="gname">{g.name}</code> <span>{g.what}</span></h3>
          <dl>
            {#each g.rows as [k, v]}
              <dt><code>{k}</code></dt>{#if v}<dd>{v}</dd>{/if}
            {/each}
          </dl>
        </section>
      {/each}
    </div>
  </details>
</section>

<style>
  /* The code face: Red Hat Mono, open and plain, a step apart from the typewriter of the game's own words. */
  .code { --cf: "Red Hat Mono Variable", ui-monospace, "Cascadia Mono", Consolas, monospace; --lh: 20px; --fs: 13px;
          max-width: 72rem; margin: 0 auto; }
  .how { margin: .6rem 0 1rem; padding-left: 1.2rem; color: var(--text-2); line-height: 1.5; max-width: 50rem; }
  .how li { margin: .25rem 0; }
  .nowrap { white-space: nowrap; }
  .callout button { margin-left: .3rem; }

  /* the empty state: what code is for, and a glimpse of some */
  .empty { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 27rem); gap: 1.4rem 2rem; align-items: start; margin: 1.2rem 0; padding: 1.1rem 1.2rem;
           border: 1px solid var(--line); border-radius: 6px; background: var(--surface-2); }
  .empty h2 { margin: 0 0 .4rem; font-size: 1.1rem; }
  .empty p { margin: 0 0 .9rem; max-width: 34rem; }
  .empty .hint { margin: .6rem 0 0; }
  .sample { margin: 0; padding: .8rem .9rem; overflow-x: auto; font: 400 12.5px/1.55 var(--cf); color: var(--text-2); background: var(--surface);
            border: 1px solid var(--line); border-left: 3px solid var(--accent); border-radius: 4px; }
  .sample .k { color: var(--accent-2); font-weight: 500; }
  .sample .t { color: var(--violet); }
  .sample .s { color: var(--good); }

  /* the workbench: the files, and the open one */
  .ide { display: grid; grid-template-columns: 15rem minmax(0, 1fr); margin: 1.2rem 0 1rem; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); }
  .files { border-right: 1px solid var(--line); background: var(--bg); border-radius: 6px 0 0 6px; min-width: 0; }
  .fhead { display: flex; align-items: center; justify-content: space-between; gap: .4rem; height: 2.4rem; padding: 0 .3rem 0 .7rem; border-bottom: 1px solid var(--line); }
  .root { font: 500 12.5px/1 var(--cf); color: var(--muted); }
  .files ul { list-style: none; margin: 0; padding: .3rem; }
  .file { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: .4rem; width: 100%; min-height: 1.9rem; padding: 0 .5rem; border-radius: 4px; cursor: pointer;
          color: var(--text-2); border-left: 2px solid transparent; }
  .file:hover { background: var(--hover); color: var(--text); }
  .file:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  li.on .file { background: var(--surface); color: var(--text); border-left-color: var(--accent); font-weight: 500; }
  .fname { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: inherit; font-family: var(--cf); font-size: 12.5px; }
  .fl { color: var(--faint); font-size: .85rem; font-variant-numeric: tabular-nums; }
  .flag { font-size: .7rem; }
  .flag.error { color: var(--bad); }
  .flag.warning { color: var(--warn-mark); }

  .pane { min-width: 0; display: flex; flex-direction: column; }
  .tab { display: flex; align-items: center; justify-content: space-between; gap: .5rem; min-height: 2.4rem; padding: 0 .4rem 0 .8rem; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
  /* the open file, as a tab standing on the editor's edge */
  .fpath { align-self: stretch; display: flex; align-items: center; margin-bottom: -1px; padding: 0 .1rem; border-bottom: 2px solid var(--accent);
           font: 500 12.5px/1.3 var(--cf); color: var(--text); overflow-wrap: anywhere; min-width: 0; }
  .pre { color: var(--faint); font-family: var(--cf); font-size: 12.5px; }
  .acts { display: flex; gap: .2rem; margin-left: auto; }
  .del:hover:not(:disabled) { color: var(--bad); }
  .rename { display: flex; align-items: center; gap: .4rem; flex: 1; min-width: 0; padding: .3rem 0; flex-wrap: wrap; }
  .rename input { flex: 1; min-width: 8rem; min-height: 1.9rem; padding: .15rem .45rem; font-family: var(--cf); font-size: 13px; }
  .bad { color: var(--bad); font-weight: 500; margin: .4rem .8rem; }

  /* the editor: line numbers, then the text; the page scrolls, the text scrolls sideways */
  .ed { display: grid; grid-template-columns: auto minmax(0, 1fr); background: var(--surface); }
  .gut { display: flex; flex-direction: column; padding: .6rem .55rem .6rem .7rem; min-width: 3.2rem; text-align: right; user-select: none;
         font: 400 var(--fs)/var(--lh) var(--cf); color: var(--faint); font-variant-numeric: tabular-nums; border-right: 1px solid var(--line-2); background: var(--surface-2); }
  .gut span { height: var(--lh); position: relative; }
  .gut .cur { color: var(--text-2); }
  .gut .err, .gut .warn { color: var(--on-fill); border-radius: 3px; padding: 0 .25rem; margin-right: -.25rem; }
  .gut .err { background: var(--bad); }
  .gut .warn { background: var(--warn-mark); }
  .ed textarea { display: block; width: 100%; min-height: 0; resize: none; border: none; border-radius: 0; box-shadow: none; margin: 0;
                 padding: .6rem .8rem .6rem 0; font: 400 var(--fs)/var(--lh) var(--cf); color: var(--text); background: transparent; tab-size: 4; -moz-tab-size: 4;
                 white-space: pre; overflow-x: auto; overflow-y: hidden; caret-color: var(--accent); font-variant-ligatures: none; }
  /* the gap between the margin and the text is outside the textarea, so text scrolled sideways never slides into it */
  .txt { min-width: 0; padding-left: .8rem; }
  .txt:focus-within { box-shadow: inset 2px 0 0 var(--accent); }
  .ed textarea:focus { box-shadow: none; }
  .status { display: flex; flex-wrap: wrap; gap: .2rem 1.1rem; align-items: center; min-height: 1.8rem; padding: .2rem .8rem; border-top: 1px solid var(--line);
            background: var(--bg); color: var(--muted); font-size: .85rem; font-variant-numeric: tabular-nums; border-radius: 0 0 6px 0; }
  .status .note { color: var(--good); }
  .status .keys { margin-left: auto; color: var(--faint); }

  .checks { list-style: none; margin: 0; padding: .2rem .8rem; border-top: 1px solid var(--line); }
  .checks li { display: flex; gap: .55rem; padding: .4rem 0; font-size: .93rem; line-height: 1.45; border-top: 1px solid var(--line-2); }
  .checks li:first-child { border-top: none; }
  .checks .icon { flex: none; font-size: .7rem; padding-top: .2rem; }
  .checks .error .icon { color: var(--bad); }
  .checks .warning .icon { color: var(--warn-mark); }
  .pane > .hint { margin: 0; padding: .5rem .8rem .7rem; border-top: 1px solid var(--line-2); }
  .linkish { all: unset; cursor: pointer; color: var(--link); text-decoration: underline; text-decoration-color: color-mix(in srgb, currentColor 45%, transparent); white-space: nowrap; }
  .linkish:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

  /* the API at a glance */
  .sheet { margin: 1.4rem 0 2rem; border-top: 1px solid var(--line); }
  .sheet > summary { display: flex; align-items: center; padding: .7rem 0; font-weight: 500; }
  .sheet > summary:hover { color: var(--text); }
  .sheet > .hint { margin: 0 0 .8rem; }
  .groups { columns: 2 22rem; column-gap: 2rem; }
  .grp { break-inside: avoid; margin: 0 0 1.1rem; }
  .grp h3 { margin: 0 0 .35rem; display: flex; align-items: baseline; gap: .5rem; flex-wrap: wrap; font-size: 1rem; }
  .grp h3 span { font-weight: 400; color: var(--muted); font-size: .93rem; }
  .gname { font-family: var(--cf); font-weight: 600; color: var(--accent-2); background: none; border: none; padding: 0; font-size: 1rem; }
  dl { margin: 0; border-left: 2px solid var(--line); padding-left: .7rem; }
  dt { margin: .35rem 0 0; }
  dt code { font-family: var(--cf); font-size: 12.5px; font-weight: 500; background: none; border: none; padding: 0; color: var(--text); }
  dd { margin: .1rem 0 0; color: var(--text-2); font-size: .93rem; line-height: 1.45; }

  @media (max-width: 900px) {
    .ide { grid-template-columns: minmax(0, 1fr); }
    .files { border-right: none; border-bottom: 1px solid var(--line); border-radius: 6px 6px 0 0; }
    .files ul { max-height: 11rem; overflow-y: auto; }
    .status { border-radius: 0 0 6px 6px; }
    .empty { grid-template-columns: minmax(0, 1fr); }
  }
  @media (max-width: 600px) {
    .code { --fs: 16px; --lh: 22px; }
    .wide-only { display: none; }
    .gut { min-width: 2.4rem; padding: .6rem .4rem; }
    .txt { padding-left: .6rem; }
    .acts { margin-left: 0; }
  }
</style>
