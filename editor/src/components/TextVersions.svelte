<script lang="ts">
  // Other versions of a long text, each shown while its rule holds (the first that holds wins), and memory values
  // inside the text ({Set.Name}), which the game fills in when it shows it. Or the text made of parts: each part its
  // first choice whose rule holds, run on as sentences, kept up to date or written once and kept.
  import RuleEditor from './RuleEditor.svelte';
  import VarPicker from './VarPicker.svelte';
  import { newChoice, newPart, newVariant, type TextParts, type TextVariant } from '../lib/textvariants.ts';

  let { item = $bindable(), key, label }: { item: any; key: string; label: string } = $props();
  const list = $derived<TextVariant[]>(item.variants?.[key] ?? []);
  const asm = $derived<TextParts | null>(item.assembly?.[key]?.parts?.length ? item.assembly[key] : null);
  let inserting = $state('');
  function add() { item.variants ??= {}; (item.variants[key] ??= []).push(newVariant()); }
  function remove(i: number) { item.variants[key].splice(i, 1); if (!item.variants[key].length) delete item.variants[key]; }
  function insert(v: string) { if (v) item[key] = `${item[key] ?? ''}{${v}}`; inserting = ''; }
  function makeParts() { item.assembly ??= {}; item.assembly[key] = { written: '', parts: [newPart(false, [newChoice('', String(item[key] ?? ''))])] }; }
  function addPart() { asm!.parts.push(newPart(false)); }
  function removePart(i: number) { asm!.parts.splice(i, 1); if (!asm!.parts.length) delete item.assembly[key]; }
  function upPart(i: number) { if (i > 0) { const p = asm!.parts.splice(i, 1)[0]; asm!.parts.splice(i - 1, 0, p); } }
  function removeChoice(i: number, j: number) { asm!.parts[i].choices.splice(j, 1); if (!asm!.parts[i].choices.length) removePart(i); }
  function insertLast(v: string) { const c = asm?.parts.at(-1)?.choices.at(-1); if (v && c) c.text = `${c.text ?? ''}{${v}}`; inserting = ''; }
  const once = () => asm!.written !== '' && asm!.written != null;
</script>

<div class="tv">
  {#if asm}
    <div class="ver">
      <div class="vhead"><span class="lab">Made of parts, {asm.written ? 'written once, when' : 'kept up to date'}</span></div>
      <select aria-label="When the text of {label} is written" value={asm.written ? 'once' : 'live'}
        onchange={e => (asm.written = (e.currentTarget as HTMLSelectElement).value === 'once' ? (asm.written || 'true') : '')}>
        <option value="live">Kept up to date: put together again after every scene and step</option>
        <option value="once">Written once, the first time a rule holds, then kept as it was</option>
      </select>
      {#if once()}<RuleEditor bind:value={asm.written} empty="Pick a rule" />{/if}
    </div>
    {#each asm.parts as p, i (p.id)}
      <div class="ver">
        <div class="vhead"><span class="lab">Part {i + 1}{p.para ? ', a new paragraph' : ''}</span>
          <span class="row">
            <label class="small"><input type="checkbox" bind:checked={p.para} /> starts a new paragraph</label>
            {#if i > 0}<button class="ghost small x" title="Move this part up" onclick={() => upPart(i)}>↑</button>{/if}
            <button class="ghost small x" title="Remove this part" onclick={() => removePart(i)}>✕</button></span></div>
        {#each p.choices as c, j (c.id)}
          <div class="choice">
            <div class="vhead"><span class="lab">{p.choices.length > 1 ? `Choice ${j + 1}, ` : ''}{c.rule.trim() ? 'shown while' : 'always shown'}</span>
              {#if p.choices.length > 1}<button class="ghost small x" title="Remove this choice" onclick={() => removeChoice(i, j)}>✕</button>{/if}</div>
            <RuleEditor bind:value={c.rule} empty="Always" />
            <textarea rows="2" bind:value={c.text} aria-label="Part {i + 1}{p.choices.length > 1 ? `, choice ${j + 1}` : ''} of {label}" placeholder="A sentence or two"></textarea>
          </div>
        {/each}
        <button class="ghost small" onclick={() => p.choices.push(newChoice())} title="Another text for this part; the first whose rule holds is shown">+ Another choice for this part</button>
      </div>
    {/each}
    <div class="row">
      <button class="ghost small" onclick={addPart}>+ Add a part</button>
      <div class="ins"><VarPicker bind:value={() => inserting, v => insertLast(v)} placeholder="Show a memory value in the last part…" /></div>
    </div>
    <small class="muted">Each part shows its first choice whose rule holds (no rule: always), or nothing. Parts run on as sentences; empty paragraphs are left out. {'{Set.Name:N0}'} shows a number as 1,850. The text above is not shown while the text is made of parts.</small>
  {:else}
    {#each list as v, i (v.id)}
      <div class="ver">
        <div class="vhead"><span class="lab">Version {i + 1}, shown while</span>
          <button class="ghost small x" title="Remove this version" onclick={() => remove(i)}>✕</button></div>
        <RuleEditor bind:value={v.rule} empty="Pick a rule" />
        <textarea rows="3" bind:value={v.text} aria-label="Version {i + 1} of {label}" placeholder="The text while the rule holds"></textarea>
      </div>
    {/each}
    <div class="row">
      <button class="ghost small" onclick={add} title="A text shown instead of this one while a rule holds">+ Another version, shown while…</button>
      <button class="ghost small" onclick={makeParts} title="Put the text together from parts, each with its own rule">+ Make it of parts…</button>
      <div class="ins"><VarPicker bind:value={() => inserting, v => insert(v)} placeholder="Show a memory value in the text…" /></div>
    </div>
    {#if list.length}<small class="muted">The game shows the first version whose rule holds, else the text above.</small>{/if}
  {/if}
</div>

<style>
  .tv { display: flex; flex-direction: column; gap: .4rem; margin-top: .4rem; }
  .ver { display: flex; flex-direction: column; gap: .3rem; border-left: 3px solid var(--rule-2); padding: .3rem 0 .3rem .7rem; }
  .choice { display: flex; flex-direction: column; gap: .3rem; border-left: 1px dashed var(--rule-2); padding: .2rem 0 .2rem .6rem; }
  .vhead { display: flex; justify-content: space-between; align-items: center; gap: .5rem; }
  .lab { font: 700 .75rem/1.2 var(--caps); letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
  .row { display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; }
  .ins { flex: 1; min-width: 14rem; }
  .x { padding: .4rem .5rem; color: var(--muted); }
  .small { font-size: .8rem; color: var(--muted); }
</style>
