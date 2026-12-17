<script lang="ts">
  // A record of the game, any kind (types/recordedit.ts): pick the kind and the record from the records index, then
  // change its fields, its lists, its rules and changes, or remove it; or make a new record from it. Every field is
  // listed with the game's value; a change is noted with the fingerprint of what it changes.
  import Typeahead from './Typeahead.svelte';
  import RuleEditor from './RuleEditor.svelte';
  import ChangeEditor from './ChangeEditor.svelte';
  import VarPicker from './VarPicker.svelte';
  import NumberInput from './NumberInput.svelte';
  import ImageField from './ImageField.svelte';
  import { app, rxFor, rxAll, dxFor } from '../lib/state.svelte.ts';
  import { gamePictures } from '../lib/dialogue.ts';
  import { imageKey } from '../lib/images.ts';
  import { blankLike, refFiles, fieldLabel, fieldsOf, fileName, isList, isScalar, recordLabel, referencesTo, rxEntry, rxRecord, valueAt, type FieldKind, type RxFile } from '../lib/records.ts';
  import { describeChange, makeChange, refreshChanges, staleChanges, typedProblem, type RecChange, type RecOp } from '../lib/types/recordedit.ts';
  import { storyName } from '../lib/gameindex.ts';
  import { fpValue } from '../lib/fingerprint.ts';
  import type { Item } from '../lib/model.ts';

  let { item = $bindable() }: { item: Item } = $props();
  const uid = $props.id();
  const rx = $derived(rxFor(app.mod.pack));
  /** A new record's template may come from another story's records (a desk for a story that has no panel, say). */
  const sources = $derived<RxFile[]>(item.mode === 'new' ? [...(rx ? [rx] : []), ...rxAll().filter(r => r !== rx)] : rx ? [rx] : []);
  const files = $derived.by(() => {
    const m = new Map<string, { file: string; count: number; here: number }>();
    for (const r of sources) for (const e of r.files) {
      const x = m.get(e.file) ?? { file: e.file, count: 0, here: 0 };
      if (r === rx) x.here = e.records.length; else x.count = Math.max(x.count, e.records.length);
      m.set(e.file, x);
    }
    return [...m.values()].filter(f => f.here > 0 || (item.mode === 'new' && f.count > 0)).sort((a, b) => fileName(a.file).localeCompare(fileName(b.file)));
  });
  /** The record's own records index (this story's, or for a template another story's). */
  const home = $derived(sources.find(r => rxRecord(r, item.file, item.record)) ?? null);
  const entry = $derived(home ? rxEntry(home, item.file) : sources.map(r => rxEntry(r, item.file)).find(Boolean));
  const rec = $derived(home ? rxRecord(home, item.file, item.record) : undefined);
  const enums = $derived(Object.assign({}, ...sources.map(r => r.enums)) as Record<string, string[]>);
  const recordOptions = $derived.by(() => {
    const out: { value: string; label: string; detail: string }[] = [];
    const seen = new Set<string>();
    for (const r of sources) for (const x of rxEntry(r, item.file)?.records ?? []) {
      const n = String(x.NameInDatabase ?? ''); if (!n || seen.has(n)) continue; seen.add(n);
      out.push({ value: n, label: recordLabel(x) || n, detail: `${n}${r !== rx ? ` · ${storyName(app.index, r.pack)}` : ''}${x.IsWIP ? ' · unfinished in the game' : ''}` });
    }
    return out;
  });
  const HIDDEN = new Set(['Id', 'NameInDatabase', 'Notes', 'Path']);
  const rows = $derived(fieldsOf(entry, rec).filter(f => !HIDDEN.has(f.path)));
  const stale = $derived(item.mode === 'edit' ? staleChanges(rec, item.changes) : []);
  const refs = $derived(item.mode === 'edit' && item.remove && rx ? referencesTo(rx, item.file, item.record) : []);

  /** The field whose change is being written, and what it is. */
  let open = $state<{ path: string; op: RecOp; draft: any; at?: number } | null>(null);
  let filter = $state('');

  function setMode(m: 'edit' | 'new') { if (item.mode === m) return; item.mode = m; item.changes = []; item.remove = false; open = null; }
  function setFile(f: string) { if (item.file === f) return; item.file = f; item.record = ''; item.changes = []; item.remove = false; open = null; }
  function pick(n: string) {
    if (item.record === n) return;
    if (item.changes.length && !confirm('Your changes are to the record picked now. Pick another one and drop them?')) return;
    item.record = n; item.changes = []; item.remove = false; open = null;
  }
  const show = (v: unknown) => v === undefined ? '(none)' : typeof v === 'string' ? (v.trim() ? v : '(empty)') : typeof v === 'boolean' ? (v ? 'yes' : 'no') : JSON.stringify(v);
  const changesAt = (path: string) => (item.changes as RecChange[]).map((c, i) => ({ c, i })).filter(x => x.c.path === path);
  const KIND_WORD: Record<string, string> = { text: 'words', string: 'text', rule: 'rule', lua: 'changes', variable: 'memory item', variables: 'memory items', image: 'picture', int: 'whole number', number: 'number', bool: 'yes/no', packs: 'stories', list: 'list', strings: 'names', numbers: 'numbers', flow: 'dialogue', color: 'colour' };
  const kindWord = (k: FieldKind) => k.startsWith('ref:') ? refFiles(k).map(f => fileName(f).toLowerCase()).join(' or ') : k.startsWith('refs:') ? `list of ${refFiles(k).map(f => fileName(f).toLowerCase()).join(' or ')}` : k.startsWith('enum:') ? 'one of a list' : KIND_WORD[k] ?? k;

  function begin(path: string, op: RecOp, kind: FieldKind, value: unknown) {
    let draft: any = '';
    if (op === 'set') draft = value === undefined ? (kind === 'bool' ? false : kind === 'int' || kind === 'number' ? 0 : '') : structuredClone(value);
    if (op === 'append' || op === 'insert') {
      const first = Array.isArray(value) ? value[0] : undefined;
      draft = kind === 'list' ? blankLike(first ?? {}) : kind === 'numbers' ? 0 : '';
    }
    if (op === 'text') draft = /Description$|Text$/.test(path) ? '\n\n' : ' ';
    open = { path, op, draft, at: 0 };
  }
  function commit(kind: FieldKind) {
    if (!open) return;
    const o = open;
    const c: RecChange = { op: o.op, path: o.path };
    if (o.op === 'set') c.value = $state.snapshot(o.draft);
    else if (o.op === 'append') c.values = [$state.snapshot(o.draft)];
    else if (o.op === 'insert') { c.values = [$state.snapshot(o.draft)]; c.at = Math.max(0, (o.at ?? 1) - 1); }
    else if (o.op === 'and' || o.op === 'or') c.rule = String(o.draft ?? '').trim();
    else c.text = String(o.draft ?? '');
    item.changes.push(makeChange(rec, c));
    open = null;
    void kind;
  }
  function takeOut(listPath: string, index: number, kind: FieldKind) {
    const list = valueAt(rec, listPath) as unknown[];
    const el = list?.[index];
    const c: RecChange = kind === 'list'
      ? { op: 'remove', path: listPath, label: `${fieldLabel(listPath)} ${index + 1}${typeof (el as any)?.Text === 'string' ? ` (“${String((el as any).Text).slice(0, 40)}”)` : ''}` }
      : { op: 'remove', path: listPath, value: el, label: String(el) };
    const made = makeChange(rec, c);
    if (kind === 'list') made.fp = fpOf(el);
    made.place = index;
    item.changes.push(made);
  }
  const fpOf = (v: unknown) => fpValue(v ?? null);
  const removed = (listPath: string, el: unknown, kind: FieldKind) => (item.changes as RecChange[]).some(c => c.op === 'remove' && c.path === listPath && (kind === 'list' ? c.fp === fpOf(el) : c.value === el));
  /** The elements of a list of objects, by their place, for the "take out" buttons. */
  const elementOf = (path: string) => /^(.*)\.(\d+)\.[^.]+$/.exec(path);
  const refOptions = (files: string[]) => {
    const out: { value: string; label: string; detail: string }[] = [];
    for (const file of files) for (const x of rxEntry(rx, file)?.records ?? []) out.push({ value: String(x.NameInDatabase), label: recordLabel(x) || String(x.NameInDatabase), detail: `${String(x.NameInDatabase)}${files.length > 1 ? ` · ${fileName(file).toLowerCase()}` : ''}` });
    for (const i of app.mod.items) out.push({ value: i.key, label: i.title || i.key, detail: 'Your mod' });
    return out;
  };
  const problem = (kind: FieldKind, v: unknown) => kind ? typedProblem(kind, v, enums) : null;
  /** The game's pictures a picture field can name: every one the game's records of these stories name in a picture
   *  field, and the prologue pictures (made only when a picture field is changed). The mod's own: ImageField. */
  const pictures = $derived.by(() => {
    const out: { value: string; label: string; detail: string }[] = [];
    const seen = new Set<string>();
    const add = (v: unknown, detail: string) => { if (typeof v === 'string' && v.trim() && !seen.has(v)) { seen.add(v); out.push({ value: v, label: v, detail }); } };
    const walk = (v: unknown, parts: string[], detail: string): void => {
      if (!parts.length) { add(v, detail); return; }
      const [p, ...rest] = parts;
      if (p === '*') { if (Array.isArray(v)) for (const x of v) walk(x, rest, detail); }
      else if (v && typeof v === 'object') walk((v as any)[p], rest, detail);
    };
    for (const r of sources) for (const e of r.files) {
      const paths = Object.entries(e.fields).filter(([, k]) => k === 'image').map(([p]) => p.split('.'));
      if (paths.length) for (const x of e.records) for (const p of paths) walk(x, p, `The game’s · ${fileName(e.file).toLowerCase()}`);
    }
    for (const v of gamePictures([dxFor(app.mod.pack)])) add(v, 'The game’s · a prologue picture');
    return out;
  });
  /** The rows shown, each marked when it starts a list element (a heading with "Take it out" goes before it). */
  const visibleRows = $derived.by(() => {
    const q = filter.trim().toLowerCase();
    const list = q ? rows.filter(r => (fieldLabel(r.path) + ' ' + r.path + ' ' + show(r.value)).toLowerCase().includes(q)) : rows;
    return list.map((r, i) => {
      const el = elementOf(r.path), prev = i > 0 ? elementOf(list[i - 1].path) : null;
      return { ...r, el: el && (!prev || prev[1] !== el[1] || prev[2] !== el[2]) ? { list: el[1], index: Number(el[2]) } : null };
    });
  });
</script>

{#snippet input(kind: FieldKind, get: () => any, set: (v: any) => void)}
  {#if kind === 'rule'}<RuleEditor bind:value={get, set} empty="Always" />
  {:else if kind === 'lua'}<ChangeEditor bind:value={get, set} empty="Nothing" />
  {:else if kind === 'variable'}<VarPicker bind:value={get, set} />
  {:else if kind === 'int' || kind === 'number' || kind === 'numbers'}<NumberInput step={kind === 'number' ? 0.01 : 1} bind:value={get, set} />
  {:else if kind === 'bool'}<select bind:value={() => get() ? 'yes' : 'no', v => set(v === 'yes')}><option value="yes">yes</option><option value="no">no</option></select>
  {:else if kind.startsWith('enum:')}<select bind:value={get, set}>{#each enums[kind.slice(5)] ?? [] as v}<option value={v}>{v}</option>{/each}</select>
  {:else if kind.startsWith('ref:') || kind.startsWith('refs:')}<Typeahead bind:value={get, set} options={refOptions(refFiles(kind))} placeholder="Pick one" />
  {:else if kind === 'image'}
    {@const mine = `mod:${app.mod.id}/`}
    <div class="pic">
      <ImageField id="{uid}-pic" empty="Not one of yours" bind:value={() => String(get() ?? '').startsWith(mine) ? String(get()).slice(mine.length) : '', v => set(v ? imageKey(app.mod, v) : '')} />
      <Typeahead value={String(get() ?? '').startsWith(mine) ? '' : get()} options={pictures} placeholder="Or a picture of the game" onpick={o => set(o.value)} empty="No record of the game names a picture here." />
      <input bind:value={get, set} aria-label="The picture’s name" placeholder="Or type its name" />
    </div>
  {:else if kind === 'text' || (typeof get() === 'string' && get().length > 60)}<textarea rows="4" bind:value={get, set}></textarea>
  {:else}<input bind:value={get, set} />{/if}
{/snippet}

<div class="rx">
  <div class="seg" role="group" aria-label="What to do">
    <button class:sel={item.mode !== 'new'} aria-pressed={item.mode !== 'new'} onclick={() => setMode('edit')}>Change or remove a record of the game</button>
    <button class:sel={item.mode === 'new'} aria-pressed={item.mode === 'new'} onclick={() => setMode('new')}>Make a new record from one of the game’s</button>
  </div>

  {#if !sources.length}
    <p class="callout warn">The records of the game come from the records index of {storyName(app.index, app.mod.pack)}, which isn’t connected yet. Start the game once with Story Kit 0.3.0, then connect the StoryMods folder under <b>Set up</b>, step 3.</p>
  {:else}
    <div class="pickrow">
      <label for="{uid}-file">Kind of record</label>
      <select id="{uid}-file" value={item.file} onchange={e => setFile((e.target as HTMLSelectElement).value)}>
        <option value="" disabled>Pick a kind</option>
        {#each files as f}<option value={f.file}>{fileName(f.file)} ({f.here || f.count}{f.here ? '' : ', other stories'})</option>{/each}
      </select>
    </div>
    {#if item.file}
      <div class="pickrow">
        <label for="{uid}-rec">{item.mode === 'new' ? 'Made from' : 'Record'}</label>
        <div class="grow"><Typeahead id="{uid}-rec" value={item.record} options={recordOptions} placeholder="Search by title or internal name" onpick={o => pick(o.value)} /></div>
      </div>
    {/if}
    {#if item.file && item.record && !rec}
      <p class="callout bad">Your game has no {fileName(item.file).toLowerCase()} “{item.record}” (any more). Pick another.</p>
    {/if}
    {#if rec}
      {#if item.mode === 'new'}
        <p class="note">The new record is called <code>{item.key}</code> (its internal name, under Advanced). It starts as a copy of <code>{item.record}</code> as your game has it; your mod holds only what you change below.</p>
      {:else}
        <label class="check"><input type="checkbox" bind:checked={item.remove} /> Remove this record from the game</label>
        {#if item.remove}
          <p class="callout warn">The record is taken out of the game.{#if refs.length} {refs.length} record{refs.length > 1 ? 's' : ''} of the game name it: {refs.slice(0, 6).map(r => `${fileName(r.file).toLowerCase()} ${r.name}`).join(', ')}{refs.length > 6 ? ', …' : ''}. They would then name nothing; take it out of them too (pick each and take it out of its list), or change the record instead.{/if}</p>
        {/if}
      {/if}
      {#if stale.length}
        <p class="callout bad">The game changed this record since you wrote {stale.length === 1 ? 'a change' : 'some changes'} ({stale.map(c => fieldLabel(c.path)).join(', ')}), so the game would skip {stale.length === 1 ? 'it' : 'them'}. Read the fields again.
          <button class="small" onclick={() => { item.changes = refreshChanges(rec, item.changes); }}>It still fits</button></p>
      {/if}

      {#if !(item.mode === 'edit' && item.remove)}
        {#if item.changes.length}
          <h4>Your changes</h4>
          <ol class="changes">
            {#each item.changes as c, i (i)}
              <li class:bad={stale.includes(c)}><span>{describeChange(c)}</span><button class="ghost small x" aria-label="Drop this change" title="Drop this change" onclick={() => item.changes.splice(i, 1)}>✕</button></li>
            {/each}
          </ol>
        {/if}
        <div class="fhead"><h4>Its fields, as your game has them</h4><input class="filter" placeholder="Find a field" bind:value={filter} aria-label="Find a field" /></div>
        <table class="fields">
          <tbody>
            {#each visibleRows as r (r.path)}
              {#if r.el}
                {@const ep = `${r.el.list}.${r.el.index}`}
                <tr class="elrow"><td colspan="3"><b>{fieldLabel(ep)}</b>
                  {#if removed(r.el.list, valueAt(rec, ep), 'list')}<em> taken out</em>
                  {:else}<button class="small" onclick={() => takeOut(r.el!.list, r.el!.index, 'list')}>Take it out</button>{/if}</td></tr>
              {/if}
              <tr class:mine={changesAt(r.path).length > 0}>
                <th scope="row">{fieldLabel(r.path)}<small>{kindWord(r.kind)}</small></th>
                <td class="val">
                  {#if isList(r.kind) && r.kind !== 'list'}
                    {#each (Array.isArray(r.value) ? r.value : []) as v, vi}
                      <span class="chip" class:gone={removed(r.path, v, r.kind)}>{String(v)}{#if !removed(r.path, v, r.kind)}<button class="ghost small x" title="Take it out" aria-label="Take {String(v)} out" onclick={() => takeOut(r.path, vi, r.kind)}>✕</button>{/if}</span>
                    {:else}<i>(empty)</i>{/each}
                  {:else if r.kind === 'list'}<i>{Array.isArray(r.value) ? r.value.length : 0} element{Array.isArray(r.value) && r.value.length === 1 ? '' : 's'}, below</i>
                  {:else}<span class="game">{show(r.value)}</span>{/if}
                </td>
                <td class="acts">
                  {#if isScalar(r.kind)}<button class="small" onclick={() => begin(r.path, 'set', r.kind, r.value)}>Change</button>{/if}
                  {#if r.kind === 'rule'}<button class="small" onclick={() => begin(r.path, 'and', r.kind, r.value)}>Also only if</button><button class="small" onclick={() => begin(r.path, 'or', r.kind, r.value)} disabled={!String(r.value ?? '').trim()} title={String(r.value ?? '').trim() ? '' : 'It has no rule of its own: it always holds'}>Either</button>{/if}
                  {#if r.kind === 'lua'}<button class="small" onclick={() => begin(r.path, 'do', r.kind, r.value)}>Also do</button>{/if}
                  {#if r.kind === 'text'}<button class="small" onclick={() => begin(r.path, 'text', r.kind, r.value)}>Add text</button>{/if}
                  {#if isList(r.kind) && r.kind !== 'packs'}<button class="small" onclick={() => begin(r.path, 'append', r.kind, r.value)}>Add</button>{/if}
                </td>
              </tr>
              {#if open && open.path === r.path}
                {@const o = open}
                {@const k = o.op === 'and' || o.op === 'or' ? 'rule' : o.op === 'do' ? 'lua' : o.op === 'text' ? 'text' : (o.op === 'append' || o.op === 'insert') ? (r.kind.startsWith('refs:') ? 'ref:' + r.kind.slice(5) : r.kind === 'variables' ? 'variable' : r.kind === 'numbers' ? 'number' : r.kind === 'list' ? 'list' : 'string') : r.kind}
                <tr class="editor"><td colspan="3">
                  <p class="what">{({ set: 'New value', append: 'Add to the list', insert: 'Add to the list', and: 'Also only if (the game’s rule must hold too)', or: 'Either (it holds when the game’s rule or this one does)', do: 'Also do (after the game’s own changes)', text: 'Text added at the end (begin with a blank line for a new paragraph)', remove: '' } as Record<string, string>)[o.op]}</p>
                  {#if k === 'list'}
                    {#each Object.keys(o.draft ?? {}) as sub}
                      {@const sk = (entry?.fields[`${r.path.replace(/\.\d+(?=\.|$)/g, '.*')}.*.${sub}`]) ?? (typeof o.draft[sub] === 'boolean' ? 'bool' : typeof o.draft[sub] === 'number' ? 'int' : 'string')}
                      {#if isScalar(sk)}
                        <div class="sub"><span>{fieldLabel(sub)}</span>{@render input(sk, () => o.draft[sub], v => { o.draft[sub] = v; })}</div>
                      {/if}
                    {/each}
                  {:else}
                    {@render input(k, () => o.draft, v => { o.draft = v; })}
                  {/if}
                  {#if (o.op === 'set' || o.op === 'append') && problem(o.op === 'set' ? r.kind : '', o.draft)}<p class="badtext">It {problem(r.kind, o.draft)}.</p>{/if}
                  <div class="btns">
                    {#if o.op === 'append' || o.op === 'insert'}
                      <label class="at">at place <NumberInput min={0} bind:value={() => o.at ?? 0, v => { o.at = v ?? 0; o.op = v && v > 0 ? 'insert' : 'append'; }} blank /> <small>(empty or 0: at the end). Places count the game’s list as shown here; what you take out of it is made up for.</small></label>
                    {/if}
                    <button class="primary small" onclick={() => commit(r.kind)}>Keep this change</button>
                    <button class="small" onclick={() => (open = null)}>Cancel</button>
                  </div>
                </td></tr>
              {/if}
              {#each changesAt(r.path) as { c }}
                <tr class="pending"><td></td><td colspan="2">→ {describeChange(c)}</td></tr>
              {/each}
            {/each}
          </tbody>
        </table>
      {/if}
    {/if}
  {/if}
</div>

<style>
  .rx { display: flex; flex-direction: column; gap: .6rem; }
  .seg { display: flex; flex-wrap: wrap; gap: .3rem; }
  .seg button.sel { background: var(--accent-soft); border-color: var(--accent-line); font-weight: 700; }
  .pickrow { display: grid; grid-template-columns: 9rem 1fr; gap: .6rem; align-items: center; }
  .pickrow label { font: 700 .82rem/1.2 var(--caps); color: var(--form); }
  .grow { min-width: 0; }
  .note { margin: 0; color: var(--text-2); }
  .check { display: flex; gap: .4rem; align-items: center; }
  h4 { margin: .6rem 0 .2rem; font: 700 .9rem/1.2 var(--caps); }
  .fhead { display: flex; justify-content: space-between; align-items: end; gap: .6rem; }
  .filter { max-width: 14rem; }
  .changes { margin: 0; padding-left: 1.3rem; }
  .changes li { display: flex; justify-content: space-between; gap: .4rem; align-items: center; }
  .changes li.bad { color: var(--bad); }
  .fields { width: 100%; border-collapse: collapse; font-size: .9rem; }
  .fields th, .fields td { border-bottom: 1px solid var(--line-2); padding: .3rem .4rem; vertical-align: top; text-align: left; }
  .fields th { width: 30%; font-weight: 600; overflow-wrap: anywhere; }
  .fields th small { display: block; color: var(--muted); font-weight: 400; }
  .fields .val { white-space: pre-wrap; overflow-wrap: anywhere; max-width: 0; }
  .fields .val .game { display: block; max-height: 8rem; overflow: auto; font-family: var(--script); }
  .fields .acts { white-space: nowrap; width: 1%; }
  .fields .acts button { margin: 0 0 .2rem .2rem; }
  tr.mine th { color: var(--k-set); }
  tr.elrow td { background: var(--surface-2); }
  tr.editor td { background: color-mix(in srgb, var(--accent-soft) 60%, transparent); }
  tr.pending td { color: var(--k-set); font-size: .85rem; padding-top: 0; }
  .chip { display: inline-flex; align-items: center; gap: .15rem; border: 1px solid var(--line); border-radius: 999px; padding: 0 .1rem 0 .5rem; margin: 0 .2rem .2rem 0; }
  .chip.gone { text-decoration: line-through; color: var(--muted); padding-right: .5rem; }
  .what { margin: 0 0 .3rem; font-weight: 600; }
  .sub { display: grid; grid-template-columns: 9rem 1fr; gap: .4rem; align-items: start; margin-bottom: .3rem; }
  .btns { display: flex; flex-wrap: wrap; gap: .4rem; align-items: center; margin-top: .4rem; }
  .at { display: inline-flex; gap: .3rem; align-items: center; }
  .badtext { color: var(--bad); margin: .2rem 0 0; }
  textarea { width: 100%; }
  .pic { display: flex; flex-direction: column; gap: .3rem; }
</style>
