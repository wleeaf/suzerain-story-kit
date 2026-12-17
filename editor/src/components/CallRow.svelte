<script lang="ts">
  // A call of one of the game's functions as a row (lib/luafns.ts): its plain name, then a picker for each of its values
  // (a character, a map place, a status, a number …), and what is wrong with it, said under it. With no function yet
  // ("Call a game function"), a picker of the functions the editor offers.
  import { itemType } from '../lib/recordkinds.ts';
  import Typeahead from './Typeahead.svelte';
  import VarPicker from './VarPicker.svelte';
  import { app, warNow, dxFor } from '../lib/state.svelte.ts';
  import { KINDS, checkCall, kindOptions, offeredFns, specOf, words, type CallLookups, type ParamKind } from '../lib/luafns.ts';
  import { sceneKeys } from '../lib/model.ts';
  import { isNarration } from '../lib/kinds.ts';
  import { parse } from '../lib/expr.ts';
  import { callLua } from '../lib/luafns.ts';

  let { fn = $bindable(''), args = $bindable<string[]>([]), which = 'action', onchange }:
    { fn?: string; args?: string[]; which?: 'action' | 'test'; onchange: () => void } = $props();

  const spec = $derived(fn ? specOf(fn, app.index) : null);
  const fns = $derived(offeredFns(app.index, which).map(({ name, spec }) => ({ value: name, label: spec.label || words(name), detail: `${spec.group} · ${name}` })));
  function pickFn(name: string) {
    const s = specOf(name, app.index);
    fn = name;
    args = (s?.params ?? []).map(p => KINDS[p.kind].lua === 'n' ? '1' : KINDS[p.kind].lua === 'b' ? 'true' : '');
    onchange();
  }
  function set(i: number, v: string) { args[i] = v; onchange(); }

  /** Prologue pictures the story's dialogue names (its PrologueImage calls). */
  const prologueImages = $derived.by(() => {
    if (!spec?.params.some(p => p.kind === 'prologueImage')) return [];
    const out = new Set<string>();
    for (const g of dxFor(app.mod.pack)?.dialogues ?? []) for (const n of g.nodes as { x?: string }[]) if (n.x?.includes('PrologueImage'))
      for (const m of n.x.matchAll(/PrologueImage\(\s*"([^"]+)"/g)) out.add(m[1]);
    return [...out].sort();
  });
  const options = (kind: ParamKind, i: number) => kindOptions(kind, { ix: app.index, mod: app.mod, war: warNow() as any, prologueImages, before: args.slice(0, i) });
  /** Kinds whose values are names of records: picked from the list only. Others take any text, with suggestions. */
  const strict = (kind: ParamKind) => KINDS[kind].strict && options(kind, 0).length > 0;

  const look = $derived.by((): CallLookups => {
    const ix = app.index, mod = app.mod;
    const scenes = new Map<string, 'ConversationData' | 'NarrationData'>();
    for (const c of mod.conversations) for (const k of sceneKeys(c)) scenes.set(k, isNarration(c) ? 'NarrationData' : 'ConversationData');
    return {
      gameHas: (files, name) => { for (const f of files) { const e = ix?.entities[f]?.find(x => x.name === name); if (e) return e; } return undefined; },
      modItem: key => { const i = mod.items.find(x => x.key === key); return i && { type: itemType(i), title: (i as any).title }; },
      scenes, pack: mod.pack, war: warNow() as any, pictures: { mod: mod.id, names: new Set((mod.images ?? []).map(i => i.name)) },
    };
  });
  const problems = $derived.by(() => {
    if (!fn || !app.index) return [];
    try {
      const st = parse(callLua(fn, args, app.index))[0] as any;
      return checkCall(fn, st.args, which === 'test' ? 'condition' : 'instruction', app.index, look);
    } catch { return []; }
  });
  const uid = $props.id();
</script>

<div class="call">
  {#if !fn}
    <div class="pickfn"><Typeahead value="" options={fns} placeholder={which === 'test' ? 'Pick a game test' : 'Pick a game function'} onpick={o => o.value && pickFn(o.value)} /></div>
  {:else}
    <div class="head">
      <span class="actlab" title={spec?.hint}>{spec?.label || words(fn)}</span>
      <code class="fn" title="The game’s function">{fn}</code>
    </div>
    {#if spec?.hint}<small class="hint">{spec.hint}</small>{/if}
    {#if spec}
      <div class="params">
        {#each spec.params as p, i}
          {@const k = KINDS[p.kind]}
          <label class="plab" for="{uid}-{i}">{p.label}</label>
          <div class="pval">
            {#if k.lua === 'b'}
              <select id="{uid}-{i}" value={args[i] ?? 'true'} onchange={e => set(i, (e.target as HTMLSelectElement).value)}><option value="true">yes</option><option value="false">no</option></select>
            {:else if k.lua === 'n'}
              <input id="{uid}-{i}" type="number" step="any" value={args[i] ?? ''} oninput={e => set(i, (e.target as HTMLInputElement).value)} />
            {:else if p.kind === 'relationship' || p.kind === 'allegiance'}
              <select id="{uid}-{i}" value={args[i] ?? ''} onchange={e => set(i, (e.target as HTMLSelectElement).value)}>
                {#if !options(p.kind, i).some(o => o.value === args[i])}<option value={args[i] ?? ''}>{args[i] || 'Pick one'}</option>{/if}
                {#each options(p.kind, i) as o}<option value={o.value}>{o.label}</option>{/each}
              </select>
            {:else if p.kind === 'variable'}
              <VarPicker bind:value={() => args[i] ?? '', v => set(i, v)} />
            {:else if strict(p.kind)}
              <Typeahead id="{uid}-{i}" bind:value={() => args[i] ?? '', v => set(i, v)} options={options(p.kind, i)} placeholder="Pick {k.noun}" />
            {:else}
              {@const opts = options(p.kind, i)}
              <input id="{uid}-{i}" list={opts.length ? `${uid}-l${i}` : undefined} value={args[i] ?? ''} oninput={e => set(i, (e.target as HTMLInputElement).value)} placeholder={k.noun} />
              {#if opts.length}<datalist id="{uid}-l{i}">{#each opts as o}<option value={o.value}>{o.label !== o.value ? o.label : o.detail ?? ''}</option>{/each}</datalist>{/if}
            {/if}
          </div>
        {/each}
      </div>
    {/if}
    {#each problems as pr}<small class="problem" class:err={pr.level === 'err'}>{pr.text}</small>{/each}
  {/if}
</div>

<style>
  .call { display: flex; flex-direction: column; gap: .3rem; min-width: 0; }
  .head { display: flex; align-items: baseline; gap: .5rem; flex-wrap: wrap; }
  .actlab { font: 700 .82rem/1.2 var(--caps); color: var(--k-set); }
  .fn { font-size: .75rem; color: var(--muted); }
  .hint { color: var(--muted); }
  .params { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: .3rem .5rem; align-items: center; }
  .plab { font: 600 .8rem/1.2 var(--body); color: var(--muted); margin: 0; }
  .pval > input, .pval > select { width: 100%; }
  .problem { color: var(--warn, #9a6b00); }
  .problem.err { color: var(--bad); }
  @container (max-width: 31rem) { .params { grid-template-columns: 1fr; } }
</style>
