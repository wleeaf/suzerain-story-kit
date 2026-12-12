<script lang="ts">
  // A rule ("only if ...") as rows: [value] [is / is at least / ...] [yes, no or a number]. Complex rules stay as code.
  import VarPicker from './VarPicker.svelte';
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
  const OPS: Record<string, [CondOp, string][]> = {
    Boolean: [['is', 'is']],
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
      {@const t = typeOf(r.v)}
      <div class="test">
        <div class="v"><VarPicker bind:value={() => r.v, v => setVar(i, v)} /></div>
        <select class="op" bind:value={r.op} onchange={commit}>
          {#each OPS[t] ?? OPS.Integer as [k, label]}<option value={k}>{label}</option>{/each}
        </select>
        {#if t === 'Boolean'}
          <select class="val" bind:value={r.val} onchange={commit}><option value="true">yes</option><option value="false">no</option></select>
        {:else if t === 'String'}
          <input class="val" value={r.val.replace(/^"|"$/g, '')} oninput={e => { r.val = JSON.stringify((e.target as HTMLInputElement).value); commit(); }} />
        {:else}
          <input class="val" type="number" bind:value={() => Number(r.val), v => { r.val = String(v ?? 0); commit(); }} />
        {/if}
        <button class="ghost small x" title="Remove this test" onclick={() => { rows.items.splice(i, 1); commit(); }}>✕</button>
      </div>
    {/each}
    <div class="row foot">
      <button class="small" onclick={add}>+ Add a test</button>
      <button class="ghost small" onclick={toCode}>Write as code</button>
    </div>
  {/if}
</div>

<style>
  .rule { display: flex; flex-direction: column; gap: .4rem; }
  .none { margin: 0; color: var(--muted); font-style: italic; }
  .join { font-size: .9rem; display: flex; align-items: center; gap: .5rem; }
  .join select { width: auto; }
  .test { display: grid; grid-template-columns: minmax(12rem, 1fr) auto 7.5rem auto; gap: .4rem; align-items: start; }
  .op { width: auto; }
  .foot { gap: .3rem; }
  .x { padding: .45rem .5rem; }
  @media (max-width: 760px) { .test { grid-template-columns: 1fr 1fr; } .v { grid-column: 1 / -1; } }
</style>
