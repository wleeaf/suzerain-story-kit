<script lang="ts">
  // The form of any content type, drawn from its schema (lib/types): the printed head, the title, then each part
  // with its numbered fields, and an Advanced part with the internal name.
  import DocHead from './DocHead.svelte';
  import FormField from './FormField.svelte';
  import { app } from '../lib/state.svelte.ts';
  import { type Item, uniqueKey } from '../lib/model.ts';
  import { typeById } from '../lib/types/index.ts';
  import type { Field } from '../lib/types/schema.ts';

  let { item = $bindable() }: { item: Item } = $props();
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
  const main = $derived(ty.parts.map((p, i) => ({ p, i })).filter(x => !x.p.advanced));
  const adv = $derived(ty.parts.map((p, i) => ({ p, i })).filter(x => x.p.advanced));
  const letter = (k: number) => String.fromCharCode(65 + k);

  function setTitle(t: string) {
    item.title = t;
    if (item.autoKey === false) return;
    item.key = uniqueKey(app.mod, t, ty.keyWord, item);
  }
</script>

<article class="itemform">
  <DocHead no={ty.formNo} label={ty.formName} />
  <header class="head boxes">
    <label class="box titlebox"><span>1. {ty.title.label}</span>
      <input class="title" value={item.title} oninput={e => setTitle((e.target as HTMLInputElement).value)} placeholder={ty.title.placeholder} />
      <small>{ty.title.hint}</small></label>
  </header>
  <p class="help">{ty.help}</p>

  {#each main as { p, i }, k}
    <section class="part">
      <h3 class="part"><span class="pn" aria-hidden="true">Part {letter(k)}</span>{p.title}</h3>
      {#if p.fields.length === 1 && (p.fields[0].kind === 'placement' || p.fields[0].kind === 'list' || p.fields[0].kind === 'reactions' || p.fields[0].kind === 'convedits' || p.fields[0].kind === 'warboard' || p.fields[0].kind === 'warmap' || p.fields[0].kind === 'mappaint')}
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

  <details class="adv">
    <summary><span class="pn" aria-hidden="true">Part {letter(main.length)}</span>Advanced</summary>
    <div class="inner">
      {#each adv as { p }}
        <div class="srows">{#each p.fields as f}{#if visible(f)}<FormField field={f} bind:item top />{/if}{/each}</div>
      {/each}
      <label class="box keybox"><span>Internal name</span>
        <input value={item.key} spellcheck="false" oninput={e => { item.key = (e.target as HTMLInputElement).value; item.autoKey = false; }} />
        <small>The game uses this name to find the {ty.label}. It follows the title until you change it here, and it must be unique.</small></label>
    </div>
  </details>
</article>

<style>
  .itemform { max-width: 56rem; margin: 0 auto; }
  .head { grid-template-columns: 1fr; margin-bottom: .6rem; }
  .titlebox { padding-top: 1.45rem; }
  .title { font: 700 clamp(1.5rem, 2.6vw, 2.1rem)/1.2 var(--type) !important; letter-spacing: -.01em; }
  .help { color: var(--muted); font-size: .95rem; margin: 0 0 2rem; max-width: 44rem; }
  .part { margin: 0 0 2.2rem; }
  .solo > :global(.band) { border-top: 1px solid var(--rule); }
  .adv { margin-top: 2.6rem; }
  .adv > summary { display: flex; align-items: center; gap: .8rem; padding: .2rem 0 .35rem; border-bottom: 2px solid var(--form); font: 800 1.6rem/1 var(--display); text-transform: uppercase; letter-spacing: .02em; color: var(--form-2); }
  .adv > summary:hover { color: var(--form); }
  .adv .inner { padding: 1.1rem 0 .3rem; display: flex; flex-direction: column; gap: 1.1rem; animation: open .25s var(--ease); }
  @keyframes open { from { opacity: 0; transform: translateY(-4px); } }
  @media (max-width: 760px) { .title { font-size: 1.35rem !important; } }
</style>
