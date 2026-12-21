<script lang="ts">
  // The mod's texts in the game's other languages (lib/translations.ts): pick a language, write a translation beside
  // each English text. Kept by the English it translates, so rewriting a text leaves its old translation unused (listed
  // at the end, to copy or remove) and the player reads the new English until it is translated again.
  import { app, build } from '../lib/state.svelte.ts';
  import { SvelteSet } from 'svelte/reactivity';
  import { LANGUAGES, textsToShow, type ModText } from '../lib/translations.ts';
  import { fpText } from '../lib/fingerprint.ts';
  import DocHead from './DocHead.svelte';

  let lang = $state(LANGUAGES[0][0]);
  let onlyMissing = $state(false);
  /** Texts translated since "Only texts without a translation" was ticked (or the language picked): they stay in sight. */
  const kept = new SvelteSet<string>();
  const texts: ModText[] = $derived(build.out?.texts ?? []);
  /** One row per English text (the same words in two places share a translation), in the order of the mod. */
  const rows = $derived.by(() => {
    const by = new Map<string, { english: string; groups: string[] }>();
    for (const t of texts) {
      const r = by.get(t.english);
      if (r) { if (!r.groups.includes(t.group)) r.groups.push(t.group); }
      else by.set(t.english, { english: t.english, groups: [t.group] });
    }
    return [...by.values()];
  });
  const table = $derived(app.mod.lang?.[lang] ?? {});
  const done = $derived(rows.filter(r => (table[r.english] ?? '').trim()).length);
  const shown = $derived(textsToShow(rows, table, onlyMissing, kept));
  /** Groups in order, each with its rows. */
  const groups = $derived.by(() => {
    const g = new Map<string, typeof rows>();
    for (const r of shown) { const k = r.groups[0]; if (!g.has(k)) g.set(k, []); g.get(k)!.push(r); }
    return [...g.entries()];
  });
  const current = $derived(new Set(rows.map(r => fpText(r.english))));
  const unused = $derived(Object.entries(table).filter(([en, tr]) => tr.trim() && !current.has(fpText(en))));

  function set(english: string, value: string) {
    if (onlyMissing) kept.add(english);
    const all = (app.mod.lang ??= {});
    const t = (all[lang] ??= {});
    if (value.trim()) t[english] = value; else delete t[english];
    if (!Object.keys(t).length) delete all[lang];
    if (!Object.keys(all).length) delete app.mod.lang;
  }
  const count = (l: string) => Object.values(app.mod.lang?.[l] ?? {}).filter(v => v.trim()).length;
</script>

<section class="tr">
  <DocHead label="Your mod" />
  <h1>Translations</h1>
  <p class="lead">Players can choose Chinese, Japanese, Czech or Brazilian Portuguese under Options → Language. They read your mod’s
    texts in English unless you translate them here. A game text your mod rewrites shows your words, never the game’s old translation.</p>

  <div class="bar">
    <label class="box"><span>Language</span>
      <select bind:value={() => lang, v => { lang = v; kept.clear(); }}>
        {#each LANGUAGES as [k, name]}<option value={k}>{name}{count(k) ? ` · ${count(k)} translated` : ''}</option>{/each}
      </select></label>
    <label class="check"><input type="checkbox" bind:checked={() => onlyMissing, v => { onlyMissing = v; kept.clear(); }} /> Only texts without a translation</label>
    <p class="sum">{done} of {rows.length} text{rows.length === 1 ? '' : 's'} translated</p>
  </div>

  {#if !build.out}
    <div class="callout">Your mod is being checked; its texts show here in a moment.</div>
  {:else if !rows.length}
    <div class="callout tip"><b>Nothing to translate yet.</b> The lines, titles and descriptions of your mod show up here once you write them.</div>
  {:else}
    {#each groups as [group, list] (group)}
      <h2>{group}</h2>
      <div class="rows">
        {#each list as r (r.english)}
          <label class="row">
            <span class="en" lang="en">{r.english}</span>
            <textarea rows={Math.min(8, Math.max(1, Math.ceil(r.english.length / 70)))} lang={lang === 'Chinese' ? 'zh' : lang === 'Japanese' ? 'ja' : lang === 'Czech' ? 'cs' : 'pt-BR'}
              value={table[r.english] ?? ''} oninput={e => set(r.english, (e.target as HTMLTextAreaElement).value)}
              placeholder="Translation (left empty, the player reads the English)"></textarea>
          </label>
        {/each}
      </div>
    {/each}
  {/if}

  {#if unused.length}
    <h2>No longer used</h2>
    <p class="note">These translations are of English your mod no longer has (the text was rewritten or removed), so players don’t see them.
      Copy what you can use into the new text’s box, then remove them.</p>
    <div class="rows">
      {#each unused as [en, tr] (en)}
        <div class="row old"><span class="en">{en}</span><span class="was">{tr}</span>
          <button class="ghost" onclick={() => set(en, '')}>Remove</button></div>
      {/each}
    </div>
  {/if}
</section>

<style>
  .tr { max-width: 56rem; margin: 0 auto; }
  .bar { display: flex; flex-wrap: wrap; align-items: end; gap: .6rem 1.2rem; margin: 1.2rem 0 .4rem; }
  .bar .box { min-width: 16rem; }
  .check { display: flex; align-items: center; gap: .4rem; font-size: .92rem; padding-bottom: .55rem; }
  .sum { margin: 0 0 .55rem auto; color: var(--muted); font-size: .92rem; }
  h2 { font-size: 1.05rem; margin: 1.6rem 0 .5rem; }
  .rows { display: flex; flex-direction: column; gap: .55rem; }
  .row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: .8rem; align-items: start; padding: .55rem .7rem; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); }
  .row.old { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; }
  .en, .was { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.45; font-size: .95rem; }
  .en { color: var(--text-2, var(--text)); }
  .was { color: var(--muted); }
  textarea { width: 100%; resize: vertical; font: inherit; line-height: 1.45; }
  .note { color: var(--muted); font-size: .92rem; }
  @media (max-width: 700px) { .row, .row.old { grid-template-columns: minmax(0, 1fr); } }
</style>
