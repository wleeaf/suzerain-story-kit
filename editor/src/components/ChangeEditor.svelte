<script lang="ts">
  // Changes as rows: [value] [set to / add / subtract] [amount], and action rows that trigger something
  // ("Publish news article ▸ …", "Joins the conversation ▸ …", any game function the editor offers: lib/luafns.ts), and
  // "if … then … otherwise …" rows holding changes of their own. Anything else stays as code.
  import { itemIs } from '../lib/recordkinds.ts';
  import ChangeEditor from './ChangeEditor.svelte';
  import RuleEditor from './RuleEditor.svelte';
  import VarPicker from './VarPicker.svelte';
  import ExprInput from './ExprInput.svelte';
  import Typeahead from './Typeahead.svelte';
  import CallRow from './CallRow.svelte';
  import { rowsByGroup } from '../lib/luafns.ts';
  import { parseChanges, formatChanges, ACTIONS, CUES, DECREE_ACTION, gameAudio, type ActionId, type CueId, type Change, type ChangeOp } from '../lib/rules.ts';
  import { audioOptions } from '../lib/audio.ts';
  import { vars } from '../lib/vars.svelte.ts';
  import { app, warNow, dxFor } from '../lib/state.svelte.ts';
  import { sources } from '../lib/types/schema.ts';
  import { decreeFlag } from '../lib/model.ts';
  import { ofStory } from '../lib/types/schema.ts';
  import { typeById } from '../lib/types/index.ts';

  let { value = $bindable(''), empty = 'No changes', depth = 0 }: { value?: string; empty?: string; depth?: number } = $props();
  let rows = $state<Change[]>(parseChanges(value) ?? []);
  let code = $state(parseChanges(value) === null);
  let written = value;
  $effect(() => {
    if (value !== written) { written = value; const p = parseChanges(value); if (p) rows = p; else code = true; }
  });
  function commit() { written = formatChanges(rows); value = written; }
  const typeOf = (v: string) => vars.find(v)?.type ?? 'Integer';
  /** The text of a quoted value, as typed (a quote or backslash typed in it is escaped in the rule, not shown). */
  const unquote = (s: string) => { try { const v = JSON.parse(s); return typeof v === 'string' ? v : s; } catch { return s.replace(/^"|"$/g, ''); } };
  const OPS: Record<string, [ChangeOp, string][]> = {
    Boolean: [['set', 'becomes']],
    Integer: [['add', 'goes up by'], ['sub', 'goes down by'], ['set', 'becomes']],
    String: [['set', 'becomes']],
  };
  function setVar(i: number, v: string) {
    const r = rows[i]; r.v = v;
    const t = typeOf(v);
    if (t === 'Boolean') { r.op = 'set'; if (r.val !== 'true' && r.val !== 'false') r.val = 'true'; }
    else if (t === 'Integer') { if (isNaN(Number(r.val)) || r.val === 'true' || r.val === 'false') r.val = '1'; if (r.op === 'set') r.op = 'add'; }
    else if (t === 'String') { r.op = 'set'; if (!r.val.startsWith('"')) r.val = '""'; }
    commit();
  }
  const canRows = $derived(parseChanges(value) !== null);

  // --- action rows ---
  const ACT_LABEL: Record<ActionId | CueId, string> = Object.fromEntries([...ACTIONS.map(a => [a.id, a.label]), ...CUES.map(c => [c.id, c.label]), [DECREE_ACTION.id, DECREE_ACTION.label]]) as any;
  const bare = (act: ActionId | CueId) => CUES.some(c => c.id === act && c.arg === null);
  /** The music and sounds the game's own scenes play (the game index, and the story's dialogue index). */
  const audio = $derived(gameAudio((app.index as any)?.audio, [dxFor(app.mod.pack)].filter(Boolean) as any[]));
  /** What an action can name: the mod's own items of that kind first, then the game's of this story. */
  function targets(act: ActionId | CueId) {
    const cue = CUES.find(c => c.id === act);
    if (cue?.arg === 'music') return [...audioOptions(app.mod, 'music'), ...audio.music.map(t => ({ value: t, label: t, detail: 'Music the game plays' }))];
    if (cue?.arg === 'sound') return [...audioOptions(app.mod, 'sound'), ...audio.sounds.map(t => ({ value: t, label: t, detail: 'A sound the game plays' }))];
    if (cue?.arg === 'place') return sources.places(app.index, app.mod);
    if (cue) return [];
    if (act === 'decree') return app.mod.items.filter(i => i.type === 'decree').map(i => ({
      value: decreeFlag(app.mod, i.key), label: i.title || i.key, detail: i.unlock === 'change' ? 'Your decree' : 'Your decree · set “Available” to “once a change makes it available”' }));
    const a = ACTIONS.find(x => x.id === act)!;
    return [
      ...app.mod.items.filter(i => itemIs(i, [a.type], [a.file])).map(i => ({ value: i.key, label: i.title || i.key, detail: `Your ${typeById(a.type)?.label ?? a.type}` })),
      ...ofStory(app.index, a.file, app.mod.pack).map(e => ({ value: e.name, label: e.title ?? e.name, detail: `Game · ${e.path ?? ''}` })),
      ...(act === 'objective' ? (warNow()?.objectives ?? []).map(o => ({ value: o.name, label: o.title || o.name, detail: `Game objective · tile ${o.tile}` })) : []),
    ];
  }
  function addAction(act: ActionId | CueId) { rows.push(act === 'decree' ? { act, v: '', op: 'set', val: 'true' } : { act, v: '', op: 'set', val: '' }); if (bare(act)) commit(); }
  /** A game function's row ("fn:AddConversant"), or "fn:" for "Call another game function", whose row asks which. */
  function addCall(fn: string) {
    const r: Change = { act: 'call', fn, args: [], v: '', op: 'set', val: '' };
    rows.push(r);
  }
  const NEW_ROWS = rowsByGroup('action');
  let adding = $state('');
</script>

<div class="changes">
  {#if code}
    <ExprInput bind:value kind="instruction" placeholder={empty} />
    <div class="row">
      {#if canRows}<button class="ghost small" onclick={() => { rows = parseChanges(value)!; code = false; }}>Edit as simple changes</button>
      {:else if value.trim()}<small class="muted">This uses game functions, so it stays as code.</small>{/if}
    </div>
  {:else}
    {#if rows.length === 0}<p class="none">{empty}.</p>{/if}
    {#each rows as r, i}
      {@const t = typeOf(r.v)}
      {#if r.iff}
        {@const iff = r.iff}
        <div class="ch iff">
          <div class="ifhead"><span class="actlab">If</span>
            <button class="ghost small x" title="Remove this “if” and the changes in it" onclick={() => { rows.splice(i, 1); commit(); }}>✕</button></div>
          <RuleEditor bind:value={() => r.v, v => { r.v = v; commit(); }} empty="Pick a rule" />
          <span class="actlab">then</span>
          <div class="nest"><ChangeEditor bind:value={() => iff.then, v => { iff.then = v; commit(); }} empty="Nothing changes" depth={depth + 1} /></div>
          <span class="actlab">otherwise</span>
          <div class="nest"><ChangeEditor bind:value={() => iff.else, v => { iff.else = v; commit(); }} empty="Nothing changes" depth={depth + 1} /></div>
        </div>
      {:else if r.act === 'call'}
        <div class="ch act call">
          <div class="v"><CallRow bind:fn={() => r.fn ?? '', v => { r.fn = v; }} bind:args={() => r.args ?? [], v => { r.args = v; }} onchange={commit} /></div>
          <button class="ghost small x" title="Remove this action" onclick={() => { rows.splice(i, 1); commit(); }}>✕</button>
        </div>
      {:else if r.act}
        <div class="ch act">
          {#if r.act === 'decision' || r.act === 'forcedecision'}
            <select class="actlab" aria-label="What to do with the decision" bind:value={r.act} onchange={commit}>
              <option value="decision">Offer decision ▸</option><option value="forcedecision">Start decision at once ▸</option></select>
          {:else}<span class="actlab">{ACT_LABEL[r.act]}{bare(r.act) ? '' : '\u00a0▸'}</span>{/if}
          {#if bare(r.act)}<div class="v"></div>
          {:else}<div class="v"><Typeahead bind:value={() => r.v, v => { r.v = v; commit(); }} options={targets(r.act)} placeholder={r.act === 'music' ? 'Pick a track, e.g. R_Crisis' : r.act === 'sound' ? 'Pick a sound' : 'Pick which one'} /></div>{/if}
          <button class="ghost small x" title="Remove this action" onclick={() => { rows.splice(i, 1); commit(); }}>✕</button>
        </div>
      {:else}
      <div class="ch">
        <div class="v"><VarPicker bind:value={() => r.v, v => setVar(i, v)} /></div>
        <select class="op" aria-label="How it changes" bind:value={r.op} onchange={commit}>
          {#each OPS[t] ?? OPS.Integer as [k, label]}<option value={k}>{label}</option>{/each}
        </select>
        {#if t === 'Boolean'}
          <select class="val" aria-label="New value or amount" bind:value={r.val} onchange={commit}><option value="true">yes</option><option value="false">no</option></select>
        {:else if t === 'String'}
          <input class="val" aria-label="New value or amount" value={unquote(r.val)} oninput={e => { r.val = JSON.stringify((e.target as HTMLInputElement).value); commit(); }} />
        {:else}
          <input class="val" aria-label="New value or amount" type="number" bind:value={() => r.val === '' ? null : Number(r.val), v => { if (v == null) { r.val = ''; return; } r.val = String(v); commit(); }}
            onblur={() => { if (r.val === '') { r.val = '0'; commit(); } }} />
        {/if}
        <button class="ghost small x" title="Remove this change" onclick={() => { rows.splice(i, 1); commit(); }}>✕</button>
      </div>
      {/if}
    {/each}
    <div class="row">
      <button class="small" onclick={() => rows.push({ v: '', op: 'set', val: 'true' })}>+ Add a change</button>
      <select class="small addact" aria-label="Add an action" bind:value={adding} onchange={() => { if (adding.startsWith('fn:')) addCall(adding.slice(3)); else if (adding) addAction(adding as ActionId | CueId); adding = ''; }}>
        <option value="">+ Add an action…</option>
        {#each ACTIONS.filter(a => a.id !== 'forcedecision') as a}<option value={a.id}>{a.label}</option>{/each}
        <option value="decree">{DECREE_ACTION.label}</option>
        <optgroup label="Music, sound and camera">
          {#each CUES as c}<option value={c.id} title={c.hint}>{c.label}</option>{/each}
          {#each NEW_ROWS.find(g => g[0] === 'Music, sound and camera')?.[1] ?? [] as f}<option value="fn:{f.name}" title={f.spec.hint}>{f.spec.label}</option>{/each}
        </optgroup>
        {#each NEW_ROWS.filter(g => g[0] !== 'Music, sound and camera') as [group, list]}
          <optgroup label={group}>{#each list as f}<option value="fn:{f.name}" title={f.spec.hint}>{f.spec.label}</option>{/each}</optgroup>
        {/each}
        <optgroup label="Everything else"><option value="fn:">Call another game function…</option></optgroup>
      </select>
      {#if depth < 3}<button class="small" title="Changes that happen only while a rule holds, and others when it doesn't" onclick={() => { rows.push({ v: '', op: 'set', val: '', iff: { then: '', else: '' } }); }}>+ If … then … otherwise</button>{/if}
      <button class="ghost small" onclick={() => (code = true)}>Write as code</button>
    </div>
  {/if}
</div>

<style>
  .changes { display: flex; flex-direction: column; gap: .45rem; container-type: inline-size; position: relative; }
  .changes:focus-within { z-index: 6; }
  .none { margin: 0; color: var(--muted); font: italic 400 .95rem/1.4 var(--type); }
  .ch { display: grid; grid-template-columns: minmax(12rem, 1fr) auto 7.5rem auto; gap: .4rem; align-items: start; padding: .4rem; margin: 0 -.4rem; border-bottom: 1px dashed var(--rule-2); transition: background-color .15s; }
  .ch:hover, .ch:focus-within { background: color-mix(in srgb, var(--surface) 66%, transparent); }
  .op { width: auto; }
  .act { grid-template-columns: auto minmax(12rem, 1fr) auto; align-items: center; }
  .act.call { grid-template-columns: minmax(0, 1fr) auto; align-items: start; }
  .actlab { font: 700 .82rem/1.2 var(--caps); color: var(--k-set); white-space: nowrap; }
  select.actlab { width: auto; }
  .addact { width: auto; max-width: 100%; font: 600 .9rem/1 var(--body); padding: .38rem 1.8rem .38rem .6rem; }
  .iff { grid-template-columns: 1fr; gap: .3rem; border: 1px solid var(--rule-2); border-left: 3px solid var(--k-set); border-radius: 3px; margin: .1rem 0; padding: .5rem .6rem; }
  .ifhead { display: flex; justify-content: space-between; align-items: center; }
  .nest { padding-left: .9rem; }
  .x { padding: .5rem .55rem; color: var(--muted); }
  .x:hover:not(:disabled) { color: var(--bad); background: var(--bad-soft); text-decoration: none; }
  @container (max-width: 31rem) {
    .ch { grid-template-columns: auto minmax(0, 1fr) auto; } .v { grid-column: 1 / -1; }
    /* an action: its name and the remove button on a line, then what it names across the whole row (a long name
       such as “Publish news article” beside it left the picker one letter wide) */
    .act { grid-template-columns: minmax(0, 1fr) auto; } .act > .actlab { grid-column: 1; white-space: normal; }
    .act > .x { grid-row: 1; grid-column: 2; } .act .v { grid-row: 2; grid-column: 1 / -1; }
    .act.call .v { grid-row: 1; grid-column: 1; }
  }
</style>
