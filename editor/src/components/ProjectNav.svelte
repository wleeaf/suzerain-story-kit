<script lang="ts">
  // The open mod in the sidebar: its overview, a search, every kind of content in groups (Story, Government, Press…)
  // with what the mod has of each, and its story memory. A group the mod uses is open, the others closed (their line
  // names what is inside); the writer can open or close any, and the group of what is open opens itself.
  import { app, build } from '../lib/state.svelte.ts';
  import { FAMILIES, familyOf, typeById, searchText, type ContentType, type Family } from '../lib/types/index.ts';
  import { toggled, writeParts, addItem, addConversation, removeItem, removeConversation } from '../lib/write.svelte.ts';
  import { hasNarration } from '../lib/kinds.ts';
  import { undo, redo, undoState, undoKeys, redoKeys } from '../lib/history.svelte.ts';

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
  const ofType = (ty: ContentType) => app.mod.items.filter(i => i.type === ty.id);
  const total = $derived(app.mod.conversations.length + app.mod.items.length);
  const famTypes = (f: Family) => f.types.map(t => typeById(t)!).filter(Boolean);
  const famCount = (f: Family) => (f.conversations ? app.mod.conversations.length : 0) + app.mod.items.filter(i => f.types.includes(i.type)).length;
  const famKinds = (f: Family) => [...(f.conversations ? ['Conversations'] : []), ...famTypes(f).map(t => t.plural)].map((k, i) => i ? k.toLowerCase() : k).join(', ');
  const famOpen = (f: Family) => toggled[f.id] ?? (famCount(f) > 0 || (f.id === 'story' && total === 0));
  const item = $derived(itemId ? app.mod.items.find(i => i.id === itemId) : undefined);
  const currentFamily = $derived(index >= 0 ? 'story' : item ? familyOf(item.type)?.id : sub === 'war' ? 'war' : sub === 'narrativewar' ? 'story' : undefined);
  $effect(() => { if (currentFamily) toggled[currentFamily] = true; });

  // Find: titles and every text of conversations and items.
  let query = $state('');
  const found = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const convs = app.mod.conversations.map((c, i) => ({ href: `#/write/${i}`, title: c.title, kind: 'Conversation', on: index === i, text: JSON.stringify(c).toLowerCase() }));
    const items = app.mod.items.map(i => ({ href: `#/write/item/${i.id}`, title: i.title, kind: typeById(i.type)?.label ?? '', on: itemId === i.id, text: searchText(i) }));
    return [...convs, ...items].filter(x => x.text.includes(q));
  });
</script>

<div class="pnav">
  <a class="mod" class:on={sub === ''} href="#/write" aria-current={sub === '' ? 'page' : undefined}>
    <small>Your mod</small><b>{app.mod.name || 'My mod'}</b><span>Overview, name, download</span>
  </a>
  <div class="undo" role="group" aria-label="Undo and redo">
    <button class="ub" onclick={undo} disabled={!undoState.canUndo} title="Undo the last change ({undoKeys})" aria-keyshortcuts={undoKeys === '⌘Z' ? 'Meta+Z' : 'Control+Z'}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3.5 2.5 6.5l3 3M3 6.5h6.5a4 4 0 0 1 0 8H7" /></svg>Undo</button>
    <button class="ub" onclick={redo} disabled={!undoState.canRedo} title="Redo what was undone ({redoKeys})" aria-keyshortcuts={redoKeys === 'Ctrl+Y' ? 'Control+Y' : 'Meta+Shift+Z'}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 3.5l3 3-3 3M13 6.5H6.5a4 4 0 0 0 0 8H9" /></svg>Redo</button>
    <small class="keys" aria-hidden="true">{undoKeys}</small>
  </div>
  <label class="find"><span class="vh">Find in your mod</span><input type="search" bind:value={query} placeholder="Find in your mod…" /></label>
  {#if query.trim()}
    <p class="label">Found {found.length}</p>
    <ul class="list">
      {#each found as f}
        <li class:on={f.on}><a href={f.href} title={f.title || 'Untitled'}><span class="t">{f.title || 'Untitled'}</span><small class="k">{f.kind}</small></a></li>
      {:else}<li class="none">Nothing in your mod matches “{query.trim()}”.</li>{/each}
    </ul>
  {:else}
    {#each FAMILIES as f (f.id)}
      {@const n = famCount(f)}
      {@const open = famOpen(f)}
      <section class="fam" class:open>
        <button class="famhead" aria-expanded={open} onclick={() => (toggled[f.id] = !open)}>
          <span class="chev" aria-hidden="true"></span><span class="fn">{f.name}</span>{#if n}<span class="cnt" aria-label="{n} in your mod">{n}</span>{/if}
        </button>
        {#if !open}<p class="kinds">{famKinds(f)}</p>{/if}
        {#if open}
          {#if f.conversations}
            <p class="label">Conversations</p>
            <ul class="list">
              {#each app.mod.conversations as c, i}
                <li class:on={index === i}>
                  <a href="#/write/{i}" title={c.title || 'Untitled'} aria-current={index === i ? 'page' : undefined}><span class="t">{c.title || 'Untitled'}</span>{#if errorsBy.conv.get(i)}<span class="bad" title="Has problems" aria-label="has problems">●</span>{/if}</a>
                  <button class="x" title="Delete" aria-label="Delete {c.title || 'Untitled'}" onclick={() => removeConversation(i)}>×</button>
                </li>
              {/each}
            </ul>
            <button class="new" onclick={() => addConversation()}>+ New conversation</button>
            {#if hasNarration(app.mod.pack)}<button class="new" onclick={() => addConversation(true)}>+ New narration event</button>{/if}
          {/if}
          {#each famTypes(f) as ty (ty.id)}
            <p class="label">{ty.plural}</p>
            {#if ofType(ty).length}
              <ul class="list">
                {#each ofType(ty) as it (it.id)}
                  <li class:on={itemId === it.id}>
                    <a href="#/write/item/{it.id}" title={it.title || 'Untitled'} aria-current={itemId === it.id ? 'page' : undefined}><span class="t">{it.title || 'Untitled'}</span>{#if errorsBy.item.get(it.id)}<span class="bad" title="Has problems" aria-label="has problems">●</span>{/if}</a>
                    <button class="x" title="Delete" aria-label="Delete {it.title || 'Untitled'}" onclick={() => removeItem(it.id)}>×</button>
                  </li>
                {/each}
              </ul>
            {/if}
            <button class="new" onclick={() => addItem(ty)}>+ New {ty.label}</button>
            {#if ty.id === 'warop'}<a class="new" class:on={sub === 'war'} href="#/write/war">+ New war (wizard)</a>{/if}
            {#if ty.id === 'decision'}<a class="new" class:on={sub === 'narrativewar'} href="#/write/narrativewar">+ New war told in decisions</a>{/if}
          {/each}
        {/if}
      </section>
    {/each}
  {/if}
  <a class="memory" class:on={sub === 'memory'} href="#/write/memory" aria-current={sub === 'memory' ? 'page' : undefined}><span class="t">Story memory</span><span class="cnt">{app.mod.variables.length}</span></a>
  <a class="memory" class:on={sub === 'audio'} href="#/write/audio" aria-current={sub === 'audio' ? 'page' : undefined}><span class="t">Music and sounds</span><span class="cnt">{app.mod.audio?.length || ''}</span></a>
  <a class="memory" class:on={sub === 'translations'} href="#/write/translations" aria-current={sub === 'translations' ? 'page' : undefined}><span class="t">Translations</span><span class="cnt">{Object.keys(app.mod.lang ?? {}).length || ''}</span></a>
</div>

<style>
  .pnav { display: flex; flex-direction: column; gap: .15rem; padding: .25rem 0 1rem; }
  .mod { display: flex; flex-direction: column; padding: .55rem .7rem; border-radius: var(--radius); text-decoration: none; color: var(--text); border: 1px solid var(--line); background: var(--surface); }
  .mod:hover { border-color: var(--field-line); color: var(--text); }
  .mod.on { border-color: var(--accent); box-shadow: inset 3px 0 0 var(--accent); }
  .mod small { font-size: .75rem; color: var(--muted); font-weight: 600; }
  .mod b { font-size: 1rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mod span { font-size: .8rem; color: var(--muted); }
  .undo { display: flex; align-items: center; gap: .3rem; margin-top: .45rem; }
  .ub { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: .3rem; padding: .2rem .55rem .2rem .45rem; border: 1px solid var(--line); border-radius: 4px; background: var(--surface); color: var(--text-2); font-size: .84rem; font-weight: 600; cursor: pointer; }
  .ub svg { width: .95rem; height: .95rem; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
  .ub:hover:not(:disabled) { border-color: var(--field-line); color: var(--text); }
  .ub:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
  .ub:disabled { opacity: .45; cursor: default; }
  .keys { margin-left: auto; font-size: .75rem; color: var(--muted); }
  .find { display: block; margin: .45rem 0 .3rem; }
  .find input { min-height: 2.1rem; font-size: .92rem; padding: .3rem .55rem; }
  .fam { border-top: 1px solid var(--line); }
  .famhead { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: .45rem; width: 100%; padding: .5rem .35rem; cursor: pointer; font-weight: 650; font-size: .95rem; color: var(--text); border-radius: 4px; }
  .famhead:hover { background: var(--line-2); }
  .famhead:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  .chev { width: .6rem; height: .6rem; background: var(--tri) center / contain no-repeat; transform: rotate(-90deg); transition: transform .15s; flex: none; }
  .open .chev { transform: none; }
  .fn { flex: 1; }
  .cnt { font-size: .75rem; font-weight: 650; color: var(--text-2); background: var(--line-2); border-radius: 99px; padding: .05rem .45rem; }
  .kinds { margin: -.25rem .35rem .5rem 1.4rem; font-size: .8rem; line-height: 1.35; color: var(--muted); }
  .fam.open { padding-bottom: .5rem; }
  .label { margin: .55rem .35rem .15rem; font-size: .78rem; font-weight: 600; color: var(--muted); }
  .list { list-style: none; margin: 0; padding: 0; }
  .list li { position: relative; display: flex; align-items: center; border-radius: 4px; }
  .list li:hover { background: var(--line-2); }
  .list li.on { background: var(--accent-soft); box-shadow: inset 3px 0 0 var(--accent); }
  .list a { flex: 1; min-width: 0; display: flex; align-items: center; gap: .4rem; padding: .3rem .4rem .3rem .65rem; color: var(--text); text-decoration: none; font-size: .92rem; line-height: 1.3; }
  .list li.on a { font-weight: 650; color: var(--accent-2); }
  .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .k { flex: none; font-size: .72rem; color: var(--muted); }
  .bad { color: var(--bad); font-size: .65rem; }
  .x { all: unset; flex: none; width: 1.6rem; height: 1.6rem; display: grid; place-items: center; border-radius: 4px; cursor: pointer; color: var(--muted); font-size: 1.05rem; opacity: 0; }
  .list li:hover .x, .x:focus-visible { opacity: 1; }
  .x:hover { background: var(--bad-soft); color: var(--bad); }
  .x:focus-visible { outline: 2px solid var(--focus); }
  .none { padding: .3rem .4rem; color: var(--muted); font-size: .88rem; }
  .new { all: unset; box-sizing: border-box; display: block; width: 100%; padding: .28rem .4rem .28rem .65rem; margin-top: .1rem; border-radius: 4px; cursor: pointer; color: var(--accent); font-size: .88rem; font-weight: 600; }
  .new:hover, .new.on { background: var(--accent-soft); color: var(--accent-2); }
  .new:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  .memory { display: flex; align-items: center; gap: .4rem; margin-top: .3rem; padding: .5rem .45rem; border-top: 1px solid var(--line); color: var(--text); text-decoration: none; font-weight: 650; font-size: .95rem; }
  .memory:hover { background: var(--line-2); color: var(--text); }
  .memory.on { background: var(--accent-soft); box-shadow: inset 3px 0 0 var(--accent); color: var(--accent-2); }
</style>
