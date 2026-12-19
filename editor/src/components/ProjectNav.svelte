<script lang="ts">
  // The mod in the sidebar, short at any size. Contents (everything the mod has, with its total) stands out under the
  // pages; Recent keeps what was opened last one click away; "Make something" holds what can be made, the same
  // catalogue as the Contents page's "New…": the wizards and a conversation at the top, then the families, folded
  // (which are open is kept in this browser). The mod's memory, music and sounds, translations and code sit under Contents,
  // so they are never below the fold. What the mod has made is listed on the Contents page, not here: a mod like the
  // Zille War has about 1,600 things. The wizards have short names here; the whole sentence shows on hover.
  import { app } from '../lib/state.svelte.ts';
  import { route } from '../lib/router.svelte.ts';
  import { writeParts, addItem, addConversation } from '../lib/write.svelte.ts';
  import { recentEntries, openWizard } from '../lib/workbench.svelte.ts';
  import { FAMILIES, typeById } from '../lib/types/index.ts';
  import { hasNarration } from '../lib/kinds.ts';
  import { WIZARDS } from '../lib/wizards/index.ts';
  import { WAR_PAGES, makeName, wizardShort } from '../lib/contents.ts';

  const where = $derived(writeParts());
  const sub = $derived(where.sub);
  const here = $derived('#' + route.path);
  const onContents = $derived(route.path.split('?')[0] === '/contents');
  const recents = $derived(recentEntries(6));
  const total = $derived(app.mod.conversations.length + app.mod.items.length);
  const narration = $derived(hasNarration(app.mod.pack));

  // which groups are open: "wizards" (open until closed) and the families (closed until opened), kept in this browser
  const OPEN_KEY = 'storykit.sidebar.open';
  const open = $state<Record<string, boolean>>((() => {
    try { const v = JSON.parse(localStorage.getItem(OPEN_KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
  })());
  const isOpen = (id: string) => open[id] ?? id === 'wizards';
  function toggle(id: string) {
    open[id] = !isOpen(id);
    try { localStorage.setItem(OPEN_KEY, JSON.stringify(open)); } catch { /* not kept: fine */ }
  }
</script>

<div class="tree">
  <a class="contents" class:on={onContents} href="#/contents" aria-current={onContents ? 'page' : undefined}>
    <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3.5h11v9h-11z M5 6.5h6 M5 9.5h6" /></svg>
    <span class="t">Contents</span><span class="n">{total}</span></a>
  <ul class="modp" aria-label="Your mod’s memory, sounds, languages and code">
    <li class:on={sub === 'memory'}><a href="#/write/memory" aria-current={sub === 'memory' ? 'page' : undefined}><span class="t">Story memory</span><span class="n">{app.mod.variables.length || ''}</span></a></li>
    <li class:on={sub === 'audio'}><a href="#/write/audio" aria-current={sub === 'audio' ? 'page' : undefined}><span class="t">Music and sounds</span><span class="n">{app.mod.audio?.length || ''}</span></a></li>
    <li class:on={sub === 'translations'}><a href="#/write/translations" aria-current={sub === 'translations' ? 'page' : undefined}><span class="t">Translations</span><span class="n">{Object.keys(app.mod.lang ?? {}).length || ''}</span></a></li>
    <li class:on={sub === 'code'}><a href="#/write/code" aria-current={sub === 'code' ? 'page' : undefined}><span class="t">Code</span><span class="n">{app.mod.code?.length || ''}</span></a></li>
  </ul>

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

  <section class="grp make" aria-labelledby="make-h">
    <p class="h" id="make-h">Make something</p>
    <ul>
      <li><button class="mk" onclick={() => addConversation()}>Conversation</button></li>
      {#if narration}<li><button class="mk" onclick={() => addConversation(true)}>Narration event</button></li>{/if}
    </ul>
    <button class="fam" aria-expanded={isOpen('wizards')} onclick={() => toggle('wizards')}><span class="chev" aria-hidden="true"></span>Step by step</button>
    {#if isOpen('wizards')}
      <ul class="sub">
        {#each WIZARDS as w (w.id)}
          {@const off = w.missing?.(app.index, app.mod.pack)}
          <li><button class="mk" disabled={!!off} title={off ?? `${w.what}: ${w.how}`} onclick={() => openWizard(w.id)}>{wizardShort(w)}</button></li>
        {/each}
        {#each WAR_PAGES as w (w.href)}<li class:on={sub === w.sub}><a class="mk" href={w.href} title={w.what}>{w.short}</a></li>{/each}
      </ul>
    {/if}
    {#each FAMILIES as f (f.id)}
      <button class="fam" aria-expanded={isOpen(f.id)} onclick={() => toggle(f.id)}><span class="chev" aria-hidden="true"></span>{f.name}</button>
      {#if isOpen(f.id)}
        <ul class="sub">
          {#each f.types as t (t)}{@const ty = typeById(t)}{#if ty}<li><button class="mk" title={ty.help} onclick={() => addItem(ty)}>{makeName(ty)}</button></li>{/if}{/each}
        </ul>
      {/if}
    {/each}
  </section>

</div>

<style>
  .tree { display: flex; flex-direction: column; }
  /* Contents: the mod's own things, a step apart from the pages */
  .contents { display: flex; align-items: center; gap: 9px; height: 34px; margin-top: 10px; padding: 0 10px 0 8px; border: 1px solid var(--line); border-radius: 6px;
              background: var(--surface); color: var(--text); font-weight: 600; text-decoration: none; }
  .contents:hover { border-color: var(--accent-line); }
  .contents.on { border-color: var(--accent); background: var(--accent-soft); }
  .contents .n { font-weight: 500; color: var(--muted); }
  .contents:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
  .i { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; color: var(--accent); }
  .modp { margin-top: 4px; }
  .modp a { padding-left: 33px; }
  .grp { margin-top: 14px; }
  .h { box-sizing: border-box; display: flex; align-items: center; height: 22px; padding: 0 8px; margin: 0; color: var(--muted); font-size: .88rem; font-weight: 500; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { border-radius: 5px; }
  li.on { background: var(--accent-soft); }
  li a, .mk { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 6px; width: 100%; height: 25px; padding: 0 8px; border-radius: 5px;
              color: var(--text-2); cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  li a:hover, .mk:hover:not(:disabled) { background: var(--hover); color: var(--text); }
  li.on a { color: var(--text); font-weight: 500; }
  li a:focus-visible, .mk:focus-visible, .fam:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  .mk { display: block; line-height: 25px; }
  .mk:disabled { color: var(--faint); cursor: default; }
  .sub .mk { padding-left: 24px; }
  .fam { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 5px; width: 100%; height: 25px; padding: 0 8px 0 6px; border-radius: 5px; cursor: pointer; color: var(--text-2); }
  .fam:hover { background: var(--hover); color: var(--text); }
  .chev { width: 9px; height: 9px; flex: none; background: var(--tri) center / contain no-repeat; transform: rotate(-90deg); transition: transform .12s; opacity: .7; }
  .fam[aria-expanded="true"] > .chev { transform: none; }
  .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .n { color: var(--faint); font-size: .9rem; font-weight: 400; font-variant-numeric: tabular-nums; }
</style>
