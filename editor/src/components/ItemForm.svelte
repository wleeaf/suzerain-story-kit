<script lang="ts">
  // The form of any content type, drawn from its schema (lib/types): the printed head, the title, then each part
  // with its numbered fields, and an Advanced part with the internal name.
  import FormField from './FormField.svelte';
  import { app } from '../lib/state.svelte.ts';
  import { type Item, uniqueKey } from '../lib/model.ts';
  import { renameElement } from '../lib/refs.ts';
  import KeyField from './KeyField.svelte';
  import { typeById } from '../lib/types/index.ts';
  import type { Field } from '../lib/types/schema.ts';

  let { item = $bindable() }: { item: Item } = $props();
  /** The paragraph about this kind of form, behind the "?" beside its name. */
  let about = $state(false);
  const ty = $derived(typeById(item.type)!);
  const visible = (f: Field) => !f.show || f.show(item);
  // Fields are numbered through the whole form; the title is 1, "when and where" takes three numbers.
  const numbers = $derived.by(() => {
    let n = 1;
    return ty.parts.map(p => p.fields.map(f => {
      if (p.advanced || !visible(f)) return 0;
      const at = n + 1;
      n += f.kind === 'placement' ? 3 : 1;
      return at;
    }));
  });
  // (a part none of whose fields shows for this item, like a meter's tiers for an amount, is left out)
  const main = $derived(ty.parts.map((p, i) => ({ p, i })).filter(x => !x.p.advanced && x.p.fields.some(visible)));
  const adv = $derived(ty.parts.map((p, i) => ({ p, i })).filter(x => x.p.advanced));
  const letter = (k: number) => String.fromCharCode(65 + k);

  // The internal name follows the title once the writer is done typing it (and everything that names the item
  // follows too: lib/refs.ts), so references never point at a name that is gone, not even for a keystroke.
  // (What is renamed is kept as the title is typed: the change event can come as the page changes, when the props
  // can no longer be read.)
  let typing: { it: Item; word: string } | null = null;
  function setTitle(t: string) { item.title = t; typing = { it: item, word: ty.keyWord }; }
  function titleDone() {
    const t = typing;
    typing = null;
    if (!t || t.it.autoKey === false) return;
    renameElement(app.mod, t.it, uniqueKey(app.mod, t.it.title, t.word, t.it));
  }
</script>

<article class="itemform">
  <p class="kind">{ty.label[0].toUpperCase() + ty.label.slice(1)}<button class="qmark" type="button" aria-expanded={about} aria-label="About this form" title="About this form" onclick={() => (about = !about)}>?</button></p>
  {#if about}<p class="help">{ty.help}</p>{/if}
  <header class="head boxes">
    <label class="box titlebox"><span>1. {ty.title.label}</span>
      <input class="title" value={item.title} oninput={e => setTitle((e.target as HTMLInputElement).value)} onchange={titleDone} placeholder={ty.title.placeholder} />
      <small>{ty.title.hint}</small></label>
  </header>

  {#each main as { p, i }, k}
    <section class="part">
      <h3 class="part"><span class="pn" aria-hidden="true">Part {letter(k)}</span>{p.title}</h3>
      {#if p.fields.length === 1 && (p.fields[0].kind === 'placement' || p.fields[0].kind === 'list' || p.fields[0].kind === 'reactions' || p.fields[0].kind === 'convedits' || p.fields[0].kind === 'recordedit' || p.fields[0].kind === 'warboard' || p.fields[0].kind === 'warmap' || p.fields[0].kind === 'mappaint')}
        <div class="solo"><FormField field={p.fields[0]} bind:item n={numbers[i][0]} top /></div>
      {:else}
        <div class="srows">
          {#each p.fields as f, fi}
            {#if visible(f)}<FormField field={f} bind:item n={numbers[i][fi]} top />{/if}
          {/each}
        </div>
      {/if}
    </section>
  {/each}

  <details class="more-options adv">
    <summary>More options</summary>
    <div class="inner">
      {#each adv as { p }}
        <div class="srows">{#each p.fields as f}{#if visible(f)}<FormField field={f} bind:item top />{/if}{/each}</div>
      {/each}
      <KeyField el={item}
        hint="The game uses this name to find the {ty.label}. It follows the title until you change it here, and it must be unique. Everything in your mod that names it follows when it changes." />
    </div>
  </details>
</article>

<style>
  .itemform { max-width: 56rem; margin: 0 auto; }
  .kind { margin: 0 0 .35rem; color: var(--muted); display: flex; align-items: center; }
  .head { grid-template-columns: 1fr; margin-bottom: 1.4rem; }
  .title { font-size: 1.2rem; font-weight: 600; }
  .help { color: var(--text-2); margin: 0 0 1rem; max-width: 46rem; padding: .5rem .75rem; border-left: 2px solid var(--accent); background: var(--surface-2); }
  .part { margin: 0 0 1.8rem; }
  .solo > :global(.band) { border-top: 1px solid var(--rule); }
  .adv .inner { padding: .4rem 0 .3rem; display: flex; flex-direction: column; gap: 1rem; }
</style>
