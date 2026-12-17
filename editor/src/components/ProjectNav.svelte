<script lang="ts">
  // The mod as a tree in the sidebar: its conversations, then every kind of content it has, each with a count, what it
  // holds and "+ New"; then the kinds it doesn't use yet, in their families ("Add something else"); then the mod's
  // memory, music and sounds, and translations. A kind or family can be closed and opened; the one of what is open
  // opens itself.
  import { app, build } from '../lib/state.svelte.ts';
  import { FAMILIES, TYPES, typeById, type ContentType, type Family } from '../lib/types/index.ts';
  import { toggled, writeParts, addItem, addConversation, removeItem, removeConversation } from '../lib/write.svelte.ts';
  import { hasNarration } from '../lib/kinds.ts';

  const where = $derived(writeParts());
  const sub = $derived(where.sub), itemId = $derived(where.itemId), index = $derived(where.index);
  const errorsBy = $derived.by(() => {
    const conv = new Map<number, number>(), item = new Map<string, number>();
    for (const p of build.out?.problems ?? []) if (p.level === 'error') {
      if (p.conv !== undefined) conv.set(p.conv, (conv.get(p.conv) ?? 0) + 1);
      if (p.item !== undefined) item.set(p.item, (item.get(p.item) ?? 0) + 1);
    }
    return { conv, item };
  });
  /** The kinds in the families' order, and those the mod has. */
  const FAM = FAMILIES.flatMap(f => f.types.map(t => typeById(t)!).filter(Boolean));
  const ALL = [...FAM, ...TYPES.filter(t => !FAM.includes(t))];
  const counts = $derived.by(() => {
    const m = new Map<string, number>();
    for (const i of app.mod.items) m.set(i.type, (m.get(i.type) ?? 0) + 1);
    return m;
  });
  const used = $derived(ALL.filter(t => counts.get(t.id)));
  const ofType = (ty: ContentType) => app.mod.items.filter(i => i.type === ty.id);
  const unused = (f: Family) => f.types.map(t => typeById(t)!).filter(t => t && !counts.get(t.id));
  const kindOpen = (id: string) => toggled['k:' + id] ?? true;
  const item = $derived(itemId ? app.mod.items.find(i => i.id === itemId) : undefined);
  // what is open shows in the tree: its kind opens; a wizard's page opens its family under "Add something else"
  $effect(() => {
    if (index >= 0) toggled['k:conversations'] = true;
    if (item) toggled['k:' + item.type] = true;
    if (sub === 'war') toggled.war = true;
    if (sub === 'narrativewar') toggled.story = true;
  });
  const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
</script>

<div class="tree">
  <section class="grp">
    <button class="h" aria-expanded={kindOpen('conversations')} onclick={() => (toggled['k:conversations'] = !kindOpen('conversations'))}>
      <span class="chev" aria-hidden="true"></span><span class="hn">Conversations</span><span class="n">{app.mod.conversations.length || ''}</span></button>
    {#if kindOpen('conversations')}
      <ul>
        {#each app.mod.conversations as c, i}
          <li class:on={index === i}>
            <a href="#/write/{i}" title={c.title || 'Untitled'} aria-current={index === i ? 'page' : undefined}><span class="t">{c.title || 'Untitled'}</span>{#if errorsBy.conv.get(i)}<span class="bad" title="Has problems" aria-label="has problems"></span>{/if}</a>
            <button class="x" title="Delete" aria-label="Delete {c.title || 'Untitled'}" onclick={() => removeConversation(i)}>×</button>
          </li>
        {/each}
      </ul>
      <button class="add" onclick={() => addConversation()}>+ New conversation</button>
      {#if hasNarration(app.mod.pack)}<button class="add" onclick={() => addConversation(true)}>+ New narration event</button>{/if}
    {/if}
  </section>

  {#each used as ty (ty.id)}
    {@const open = kindOpen(ty.id)}
    <section class="grp">
      <button class="h" aria-expanded={open} onclick={() => (toggled['k:' + ty.id] = !open)}>
        <span class="chev" aria-hidden="true"></span><span class="hn">{ty.plural}</span><span class="n">{counts.get(ty.id)}</span></button>
      {#if open}
        <ul>
          {#each ofType(ty) as it (it.id)}
            <li class:on={itemId === it.id}>
              <a href="#/write/item/{it.id}" title={it.title || 'Untitled'} aria-current={itemId === it.id ? 'page' : undefined}><span class="t">{it.title || 'Untitled'}</span>{#if errorsBy.item.get(it.id)}<span class="bad" title="Has problems" aria-label="has problems"></span>{/if}</a>
              <button class="x" title="Delete" aria-label="Delete {it.title || 'Untitled'}" onclick={() => removeItem(it.id)}>×</button>
            </li>
          {/each}
        </ul>
        <button class="add" onclick={() => addItem(ty)}>+ New {ty.label}</button>
        {#if ty.id === 'warop'}<a class="add" class:on={sub === 'war'} href="#/write/war">+ New war (wizard)</a>{/if}
        {#if ty.id === 'decision'}<a class="add" class:on={sub === 'narrativewar'} href="#/write/narrativewar">+ New war told in decisions</a>{/if}
      {/if}
    </section>
  {/each}

  <section class="grp also">
    <p class="h static">Add something else</p>
    {#each FAMILIES as f (f.id)}
      {@const kinds = unused(f)}
      {@const open = !!toggled[f.id]}
      {#if kinds.length || f.id === 'war' || f.id === 'story'}
        <button class="fam" aria-expanded={open} onclick={() => (toggled[f.id] = !open)}><span class="chev" aria-hidden="true"></span>{f.name}</button>
        {#if open}
          <div class="kinds">
            {#each kinds as ty (ty.id)}<button class="add" onclick={() => addItem(ty)}>+ {cap(ty.label)}</button>{/each}
            {#if f.id === 'war' && !counts.get('warop')}<a class="add" class:on={sub === 'war'} href="#/write/war">+ War (wizard)</a>{/if}
            {#if f.id === 'story' && !counts.get('decision')}<a class="add" class:on={sub === 'narrativewar'} href="#/write/narrativewar">+ War told in decisions</a>{/if}
          </div>
        {/if}
      {/if}
    {/each}
  </section>

  <section class="grp mod">
    <p class="h static">Mod</p>
    <a class="leaf" class:on={sub === 'memory'} href="#/write/memory" aria-current={sub === 'memory' ? 'page' : undefined}><span class="t">Story memory</span><span class="n">{app.mod.variables.length || ''}</span></a>
    <a class="leaf" class:on={sub === 'audio'} href="#/write/audio" aria-current={sub === 'audio' ? 'page' : undefined}><span class="t">Music and sounds</span><span class="n">{app.mod.audio?.length || ''}</span></a>
    <a class="leaf" class:on={sub === 'translations'} href="#/write/translations" aria-current={sub === 'translations' ? 'page' : undefined}><span class="t">Translations</span><span class="n">{Object.keys(app.mod.lang ?? {}).length || ''}</span></a>
  </section>
</div>

<style>
  .tree { display: flex; flex-direction: column; }
  .grp { margin-top: 12px; }
  .h { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 5px; width: 100%; height: 24px; padding: 0 8px 0 4px; border-radius: 5px; color: var(--muted); font-size: .9rem; font-weight: 500; cursor: pointer; }
  .h:hover { color: var(--text); }
  .h:focus-visible, .fam:focus-visible, .add:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  .h.static { cursor: default; padding-left: 8px; margin: 0; }
  .h.static:hover { color: var(--muted); }
  .hn { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .chev { width: 9px; height: 9px; flex: none; background: var(--tri) center / contain no-repeat; transform: rotate(-90deg); transition: transform .12s; opacity: .8; }
  [aria-expanded="true"] > .chev { transform: none; }
  .n { color: var(--faint); font-size: .9rem; font-weight: 400; font-variant-numeric: tabular-nums; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { position: relative; display: flex; align-items: center; border-radius: 5px; }
  li:hover { background: var(--hover); }
  li.on { background: var(--accent-soft); }
  li a, .leaf { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; height: 26px; padding: 0 6px 0 18px; color: var(--text-2); text-decoration: none; }
  li a:hover, .leaf:hover { color: var(--text); }
  li.on a { color: var(--text); font-weight: 500; }
  li a:focus-visible, .leaf:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; border-radius: 5px; }
  .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bad { width: 6px; height: 6px; border-radius: 50%; background: var(--bad); flex: none; }
  .x { all: unset; flex: none; width: 22px; height: 22px; margin-right: 2px; display: grid; place-items: center; border-radius: 4px; cursor: pointer; color: var(--muted); font-size: 1.07rem; opacity: 0; }
  li:hover .x, .x:focus-visible { opacity: 1; }
  .x:hover { background: var(--bad-soft); color: var(--bad); }
  .x:focus-visible { outline: 2px solid var(--focus); }
  .add { all: unset; box-sizing: border-box; display: flex; align-items: center; width: 100%; height: 26px; padding: 0 8px 0 18px; border-radius: 5px; cursor: pointer; color: var(--muted); }
  .add:hover, .add.on { background: var(--hover); color: var(--text); }
  .fam { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 5px; width: 100%; height: 26px; padding: 0 8px 0 4px; border-radius: 5px; cursor: pointer; color: var(--text-2); }
  .fam:hover { background: var(--hover); color: var(--text); }
  .kinds .add { padding-left: 20px; }
  .leaf { padding-left: 8px; border-radius: 5px; }
  .leaf:hover { background: var(--hover); }
  .leaf.on { background: var(--accent-soft); color: var(--text); font-weight: 500; }
</style>
