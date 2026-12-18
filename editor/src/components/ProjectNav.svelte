<script lang="ts">
  // The mod in the sidebar, short at any size: what was opened last (Recent, one click away); each kind of content it
  // has with its count (a red dot when one of them has a problem to fix), each opening the Contents page filtered to
  // it; and the mod's memory, music and sounds, and translations. The items themselves are listed on the Contents page, not here: a mod
  // like the Zille War has about 1,600 of them.
  import { app, build } from '../lib/state.svelte.ts';
  import { route } from '../lib/router.svelte.ts';
  import { writeParts } from '../lib/write.svelte.ts';
  import { recentEntries } from '../lib/workbench.svelte.ts';
  import { modKinds } from '../lib/contents.ts';

  const where = $derived(writeParts());
  const sub = $derived(where.sub);
  /** The kind of what is open (a conversation or an item): its row in the list is marked. */
  const openKind = $derived(where.index >= 0 ? 'conversation' : where.itemId ? app.mod.items.find(i => i.id === where.itemId)?.type ?? '' : '');
  const here = $derived('#' + route.path);
  const onContents = $derived(route.path.split('?')[0] === '/contents');
  const kindHere = $derived(onContents ? new URLSearchParams(route.path.split('?')[1] ?? '').get('kind') ?? '' : null);
  const kinds = $derived(modKinds(app.mod, build.out?.problems ?? []));
  const recents = $derived(recentEntries(6));
  const total = $derived(app.mod.conversations.length + app.mod.items.length);
</script>

<div class="tree">
  {#if recents.length}
    <section class="grp">
      <p class="h">Recent</p>
      <ul>
        {#each recents as r (r.href)}
          {@const on = here === r.href}
          <li class:on><a href={r.href} aria-current={on ? 'page' : undefined} title="{r.title} · {r.kind}"><span class="t">{r.title}</span></a></li>
        {/each}
      </ul>
    </section>
  {/if}

  <section class="grp top" aria-label="What your mod has">
    <a class="all" class:on={onContents && !kindHere} href="#/contents" aria-current={onContents && !kindHere ? 'page' : undefined}>
      <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4h11 M2.5 8h11 M2.5 12h11 M2.5 4h.01" /></svg>
      <span class="t">Contents</span><span class="n">{total || ''}</span></a>
    {#if kinds.length}
      <ul>
        {#each kinds as k (k.kind)}
          {@const on = kindHere === k.kind}
          <li class:on class:in={openKind === k.kind}><a href="#/contents?kind={k.kind}" aria-current={on ? 'page' : undefined} title={k.errors ? `${k.errors} with problems to fix` : undefined}>
            <span class="t">{k.label}</span>{#if k.errors}<span class="bad" aria-label="{k.errors} with problems"></span>{/if}<span class="n">{k.count}</span></a></li>
        {/each}
      </ul>
    {/if}
  </section>


  <section class="grp">
    <p class="h">Mod</p>
    <ul>
      <li class:on={sub === 'memory'}><a href="#/write/memory" aria-current={sub === 'memory' ? 'page' : undefined}><span class="t">Story memory</span><span class="n">{app.mod.variables.length || ''}</span></a></li>
      <li class:on={sub === 'audio'}><a href="#/write/audio" aria-current={sub === 'audio' ? 'page' : undefined}><span class="t">Music and sounds</span><span class="n">{app.mod.audio?.length || ''}</span></a></li>
      <li class:on={sub === 'translations'}><a href="#/write/translations" aria-current={sub === 'translations' ? 'page' : undefined}><span class="t">Translations</span><span class="n">{Object.keys(app.mod.lang ?? {}).length || ''}</span></a></li>
    </ul>
  </section>
</div>

<style>
  .tree { display: flex; flex-direction: column; }
  .grp { margin-top: 12px; }
  .grp:first-child { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--line); }
  .all { gap: 9px; height: 28px; padding: 0 8px; }
  .all:hover { background: var(--hover); }
  .all.on { background: var(--hover); color: var(--text); font-weight: 500; }
  .i { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; color: var(--muted); }
  .h { box-sizing: border-box; display: flex; align-items: center; height: 24px; padding: 0 8px; margin: 0; color: var(--muted); font-size: .9rem; font-weight: 500; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { border-radius: 5px; }
  li:hover { background: var(--hover); }
  li.on { background: var(--accent-soft); }
  a { display: flex; align-items: center; gap: 6px; height: 26px; padding: 0 8px 0 33px; color: var(--text-2); text-decoration: none; border-radius: 5px; }
  .grp:not(.top) a { padding-left: 8px; }
  .top ul a { height: 24px; }
  .top .all { padding-left: 8px; }
  a:hover { color: var(--text); }
  li.on a, li.in a { color: var(--text); font-weight: 500; }
  a:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .n { color: var(--faint); font-size: .9rem; font-weight: 400; font-variant-numeric: tabular-nums; }
  .bad { width: 6px; height: 6px; border-radius: 50%; background: var(--bad); flex: none; }
</style>
