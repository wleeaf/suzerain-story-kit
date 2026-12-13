<script lang="ts">
  // Changes as rows: [value] [set to / add / subtract] [amount]. Anything else (game functions) stays as code.
  import VarPicker from './VarPicker.svelte';
  import ExprInput from './ExprInput.svelte';
  import { parseChanges, formatChanges, type Change, type ChangeOp } from '../lib/rules.ts';
  import { vars } from '../lib/vars.svelte.ts';

  let { value = $bindable(''), empty = 'No changes' }: { value?: string; empty?: string } = $props();
  let rows = $state<Change[]>(parseChanges(value) ?? []);
  let code = $state(parseChanges(value) === null);
  let written = value;
  $effect(() => {
    if (value !== written) { written = value; const p = parseChanges(value); if (p) rows = p; else code = true; }
  });
  function commit() { written = formatChanges(rows); value = written; }
  const typeOf = (v: string) => vars.find(v)?.type ?? 'Integer';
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
      <div class="ch">
        <div class="v"><VarPicker bind:value={() => r.v, v => setVar(i, v)} /></div>
        <select class="op" aria-label="How it changes" bind:value={r.op} onchange={commit}>
          {#each OPS[t] ?? OPS.Integer as [k, label]}<option value={k}>{label}</option>{/each}
        </select>
        {#if t === 'Boolean'}
          <select class="val" aria-label="New value or amount" bind:value={r.val} onchange={commit}><option value="true">yes</option><option value="false">no</option></select>
        {:else if t === 'String'}
          <input class="val" aria-label="New value or amount" value={r.val.replace(/^"|"$/g, '')} oninput={e => { r.val = JSON.stringify((e.target as HTMLInputElement).value); commit(); }} />
        {:else}
          <input class="val" aria-label="New value or amount" type="number" bind:value={() => r.val === '' ? null : Number(r.val), v => { if (v == null) { r.val = ''; return; } r.val = String(v); commit(); }}
            onblur={() => { if (r.val === '') { r.val = '0'; commit(); } }} />
        {/if}
        <button class="ghost small x" title="Remove this change" onclick={() => { rows.splice(i, 1); commit(); }}>✕</button>
      </div>
    {/each}
    <div class="row">
      <button class="small" onclick={() => rows.push({ v: '', op: 'set', val: 'true' })}>+ Add a change</button>
      <button class="ghost small" onclick={() => (code = true)}>Write as code</button>
    </div>
  {/if}
</div>

<style>
  .changes { display: flex; flex-direction: column; gap: .45rem; container-type: inline-size; position: relative; }
  .changes:focus-within { z-index: 6; }
  .none { margin: 0; color: var(--muted); font: italic 400 .95rem/1.4 var(--type); }
  .ch { display: grid; grid-template-columns: minmax(12rem, 1fr) auto 7.5rem auto; gap: .4rem; align-items: start; padding: .4rem; margin: 0 -.4rem; border-bottom: 1px dashed var(--rule-2); transition: background-color .15s; }
  .ch:hover, .ch:focus-within { background: #ffffffa8; }
  .op { width: auto; }
  .x { padding: .5rem .55rem; color: var(--muted); }
  .x:hover:not(:disabled) { color: var(--bad); background: var(--bad-soft); text-decoration: none; }
  @container (max-width: 31rem) { .ch { grid-template-columns: auto minmax(0, 1fr) auto; } .v { grid-column: 1 / -1; } }
</style>
