<script lang="ts">
  // A rule ("only if ...") as rows: [value] [is / is at least / ...] [yes, no or a number], or a game test (a function
  // that gives a value: "Holds a position", "Map place has a status" …; lib/luafns.ts) and what it should give. Complex
  // rules stay as code.
  import VarPicker from './VarPicker.svelte';
  import CallRow from './CallRow.svelte';
  import { rowsByGroup, specOf } from '../lib/luafns.ts';
  import ExprInput from './ExprInput.svelte';
  import { parseCondition, formatCondition, type CondSet, type CondOp } from '../lib/rules.ts';
  import { vars } from '../lib/vars.svelte.ts';

  let { value = $bindable(''), empty = 'Always' }: { value?: string; empty?: string } = $props();
  let rows = $state<CondSet>(parseCondition(value) ?? { join: 'and', items: [] });
  let code = $state(parseCondition(value) === null);
  let written = value;
  $effect(() => {
    if (value !== written) { written = value; const p = parseCondition(value); if (p) { rows = p; } else code = true; }
  });
  function commit() { written = formatCondition(rows); value = written; }
  const typeOf = (v: string) => vars.find(v)?.type ?? 'Integer';
  /** The text of a quoted value, as typed (a quote or backslash typed in it is escaped in the rule, not shown). */
  const unquote = (s: string) => { try { const v = JSON.parse(s); return typeof v === 'string' ? v : s; } catch { return s.replace(/^"|"$/g, ''); } };
  const OPS: Record<string, [CondOp, string][]> = {
    Boolean: [['is', 'is'], ['isnot', 'is not']],
    Integer: [['is', 'is'], ['isnot', 'is not'], ['atleast', 'is at least'], ['atmost', 'is at most'], ['over', 'is more than'], ['under', 'is less than']],
    String: [['is', 'is'], ['isnot', 'is not']],
  };
  function add() { rows.items.push({ v: '', op: 'is', val: 'true' }); }
  function setVar(i: number, v: string) {
    const r = rows.items[i]; r.v = v;
    const t = typeOf(v);
    if (t === 'Boolean') { r.op = 'is'; if (r.val !== 'true' && r.val !== 'false') r.val = 'true'; }
    else if (t === 'Integer' && isNaN(Number(r.val))) r.val = '0';
    else if (t === 'String' && !r.val.startsWith('"')) r.val = '""';
    commit();
  }
  function toCode() { code = true; }
  const TESTS = rowsByGroup('test');
  let adding = $state('');
  function addTest(fn: string) { rows.items.push({ v: '', fn, args: [], op: 'is', val: specOf(fn)?.returns === 'number' ? '1' : 'true' }); }
  function toRows() { const p = parseCondition(value); if (p) { rows = p; code = false; } }
  const canRows = $derived(parseCondition(value) !== null);
</script>

<div class="rule">
  {#if code}
    <ExprInput bind:value kind="condition" placeholder={empty} />
    <div class="row foot">
      {#if canRows}<button class="ghost small" onclick={toRows}>Edit as simple tests</button>
      {:else if value.trim()}<small class="muted">This rule is too complex for simple tests, so it stays as code.</small>{/if}
    </div>
  {:else}
    {#if rows.items.length === 0}<p class="none">{empty}.</p>{/if}
    {#if rows.items.length > 1}
      <div class="join">Pass when
        <select bind:value={rows.join} onchange={commit}><option value="and">all of these are true</option><option value="or">any of these is true</option></select>
      </div>
    {/if}
    {#each rows.items as r, i}
      {@const t = r.fn !== undefined ? (specOf(r.fn, null)?.returns === 'number' ? 'Integer' : 'Boolean') : typeOf(r.v)}
      <div class="test" class:calltest={r.fn !== undefined}>
        {#if r.fn !== undefined}
        <div class="v"><CallRow which="test" bind:fn={() => r.fn ?? '', v => { r.fn = v; if (specOf(v)?.returns === 'number' && (r.val === 'true' || r.val === 'false')) r.val = '1'; }} bind:args={() => r.args ?? [], v => { r.args = v; }} onchange={commit} /></div>
        {:else}
        <div class="v"><VarPicker decrees placeholder="Pick: Turn number, Budget, a decree…" bind:value={() => r.v, v => setVar(i, v)} /></div>
        {/if}
        <select class="op" aria-label="Comparison" bind:value={r.op} onchange={commit}>
          {#each OPS[t] ?? OPS.Integer as [k, label]}<option value={k}>{label}</option>{/each}
        </select>
        {#if t === 'Boolean'}
          <select class="val" aria-label="Value to compare with" bind:value={r.val} onchange={commit}><option value="true">yes</option><option value="false">no</option></select>
        {:else if t === 'String'}
          <input class="val" aria-label="Value to compare with" value={unquote(r.val)} oninput={e => { r.val = JSON.stringify((e.target as HTMLInputElement).value); commit(); }} />
        {:else}
          <input class="val" aria-label="Value to compare with" type="number" bind:value={() => r.val === '' ? null : Number(r.val), v => { if (v == null) { r.val = ''; return; } r.val = String(v); commit(); }}
            onblur={() => { if (r.val === '') { r.val = '0'; commit(); } }} />
        {/if}
        <button class="ghost small x" title="Remove this test" onclick={() => { rows.items.splice(i, 1); commit(); }}>✕</button>
      </div>
    {/each}
    <div class="row foot">
      <button class="small" onclick={add}>+ Add a test</button>
      <select class="small addtest" aria-label="Add a game test" bind:value={adding} onchange={() => { if (adding) addTest(adding === '*' ? '' : adding); adding = ''; }}>
        <option value="">+ Add a game test…</option>
        {#each TESTS as [group, list]}<optgroup label={group}>{#each list as f}<option value={f.name} title={f.spec.hint}>{f.spec.label}</option>{/each}</optgroup>{/each}
        <optgroup label="Everything else"><option value="*">Another game test…</option></optgroup>
      </select>
      <button class="ghost small" onclick={toCode}>Write as code</button>
    </div>
  {/if}
</div>

<style>
  /* a size container, so the rows fold up in narrow places such as nested options */
  .rule { display: flex; flex-direction: column; gap: .45rem; container-type: inline-size; position: relative; }
  .rule:focus-within { z-index: 6; }
  .none { margin: 0; color: var(--muted); font: italic 400 .95rem/1.4 var(--type); }
  .join { font: 700 .82rem/1.2 var(--caps); color: var(--form); display: flex; align-items: center; gap: .5rem; }
  .join select { width: auto; text-transform: none; letter-spacing: 0; }
  .test { display: grid; grid-template-columns: minmax(12rem, 1fr) auto 7.5rem auto; gap: .4rem; align-items: start; padding: .4rem; margin: 0 -.4rem; border-bottom: 1px dashed var(--rule-2); transition: background-color .15s; }
  .test:hover, .test:focus-within { background: color-mix(in srgb, var(--surface) 66%, transparent); }
  .op { width: auto; }
  .addtest { width: auto; max-width: 100%; font: 600 .9rem/1 var(--body); padding: .38rem 1.8rem .38rem .6rem; }
  .foot { gap: .3rem; }
  .x { padding: .5rem .55rem; color: var(--muted); }
  .x:hover:not(:disabled) { color: var(--bad); background: var(--bad-soft); text-decoration: none; }
  @container (max-width: 31rem) { .test { grid-template-columns: auto minmax(0, 1fr) auto; } .v { grid-column: 1 / -1; } }
</style>
