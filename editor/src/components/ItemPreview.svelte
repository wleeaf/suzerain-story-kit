<script lang="ts">
  // A modest preview of an item, roughly as the game shows it: a decision's options, a decree card with the
  // councillors' reactions, a newspaper clipping, a report, an overview card, a line under a resource.
  import type { Item } from '../lib/model.ts';
  import { app, dxFor } from '../lib/state.svelte.ts';
  import { gameRecord, GAME_FILES } from '../lib/types/schema.ts';
  import { fieldLabel } from '../lib/types/textedit.ts';
  import { gameReactions } from '../lib/types/decreeedit.ts';
  import { ACTIONS, describeCondition, parseChanges, type ActionId } from '../lib/rules.ts';
  import { decreeFlag } from '../lib/model.ts';
  import { friendly } from '../lib/vars.svelte.ts';
  import { councillors, readable, sources } from '../lib/types/schema.ts';
  import type { Reaction } from '../lib/types/decree.ts';
  import Stamp from './Stamp.svelte';
  import { imageUrl } from '../lib/images.ts';
  import { MAP_PREFIX, mapAspect } from '../lib/types/warmap.ts';

  let { item }: { item: Item } = $props();
  const rule = (src: string) => describeCondition(src, friendly);
  const paras = (t: string) => (t || '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const changes = (src: string) => {
    const rows = parseChanges(src);
    if (!rows) return src.trim() ? ['(changes written as code)'] : [];
    return rows.map(r => r.act ? `${ACT_WORD[r.act]} “${actTitle(r.act, r.v)}”`
      : `${friendly(r.v)} ${r.op === 'set' ? '→' : r.op === 'add' ? '+' : '−'} ${r.val.replace(/^"|"$/g, '')}`);
  };
  const ACT_WORD: Record<ActionId, string> = { news: 'Publishes', report: 'Shows', decision: 'Offers', forcedecision: 'Starts', objective: 'Starts objective', showplace: 'Shows on the map', hideplace: 'Takes off the map', decree: 'Makes available' };
  /** The title of what an action names: the mod's item, or the game's. */
  function actTitle(act: ActionId, v: string) {
    if (act === 'decree') return app.mod.items.find(i => i.type === 'decree' && decreeFlag(app.mod, i.key) === v)?.title ?? v;
    const mine = app.mod.items.find(i => i.key === v);
    const file = ACTIONS.find(a => a.id === act)?.file ?? '';
    return mine?.title || (app.index?.entities[file] ?? []).find(e => e.name === v)?.title || v;
  }
  const people = $derived(item.type === 'decree' ? councillors(app.index, app.mod.pack) : []);
  const reaction = (name: string) => (item.reactions as Reaction[] | undefined)?.find(r => r.councillor === name);
  const placeName = (t: string) => sources.places(app.index, app.mod).find(p => p.value === t)?.label ?? t;
  const statName = $derived(item.type === 'resource' ? sources.stats(app.index, app.mod).find(s => s.value === item.stat)?.label ?? 'a resource' : '');
  const amount = $derived(Number(item.amount) || 0);
  // A war operation on a war map of the mod: the map's picture with its tiles (those of the board stand out).
  const opMap = $derived(item.type === 'warop' && String(item.board?.template ?? '').startsWith(MAP_PREFIX)
    ? app.mod.items.find(i => i.type === 'warmap' && MAP_PREFIX + i.key === item.board.template) : undefined);
  const opPic = $derived(opMap ? app.mod.images.find(i => i.name === opMap.picture) : undefined);
  const opAspect = $derived(opMap ? mapAspect(app.mod, opMap) : 1.5);
  const opTiles = $derived(new Set<string>(item.type === 'warop' && Array.isArray(item.board?.tiles) ? item.board.tiles : []));
  // Game text and decree edits: the game's record, from the dialogue index (shown here only, never copied).
  const rec = $derived(item.type === 'textedit' || item.type === 'decreeedit' ? gameRecord(dxFor(app.mod.pack), item.target ?? item.decree ?? '') : undefined);
  const gv = (k: string) => (typeof rec?.fields[k] === 'string' ? rec.fields[k] as string : '');
  const sep = (p: string) => /Title$/.test(p) ? ' ' : '\n\n';
  const afterText = $derived(item.type !== 'textedit' ? '' : item.mode === 'append' ? gv(item.field) + sep(item.field) + item.text : item.text);
  const D = 'DecreeProperties.';
  const gameApprovals = $derived(item.type === 'decreeedit' ? gameReactions(dxFor(app.mod.pack), item.decree) : []);
  const approvalOf = (name: string) => {
    const mine = reaction(name);
    if (mine) return { v: Number(mine.approval), rule: mine.rule, mine: true };
    const g = gameApprovals.find(a => a.councillor === name);
    return g ? { v: Number(g.conditions?.[0]?.Approval ?? 0), rule: g.conditions && g.conditions.length > 1 ? 'game' : '', mine: false } : null;
  };
</script>

<div class="pv">
  {#if item.type === 'decision'}
    <div class="telex torn">
      <div class="tx-head"><span>Decision</span><span>{placeName(item.token) || 'no place'}</span></div>
      <p class="tx-line"><span class="tx-who">{item.title || 'Untitled'}</span></p>
      {#each paras(item.description) as p}<p class="tx-line tx-narr">{p}</p>{/each}
      <ol class="tx-ballot">
        {#each item.options as o}
          <li>{o.text || '(no text)'}
            {#if o.cond.trim()}<br /><small class="cond">only if {rule(o.cond)}</small>{/if}
            {#each changes(o.effects) as c}<br /><small class="chg">{c}</small>{/each}
          </li>
        {/each}
      </ol>
    </div>
  {:else if item.type === 'decree'}
    <div class="card decree">
      <div class="dtop"><span class="cat">{item.category}</span>{#if item.unlock === 'change'}<span class="lock">Unlocked by a change</span>{/if}</div>
      <h5>{item.title || 'Untitled'}</h5>
      {#each paras(item.description) as p}<p class="txt">{p}</p>{/each}
      {#if item.cost.trim()}<ul class="cost">{#each item.cost.split('\n').filter((l: string) => l.trim()) as l}<li>{l}</li>{/each}</ul>{/if}
      {#each item.blocked.filter((b: any) => b.rule.trim()) as b}<p class="blocked">Blocked: {b.message || 'no message'} <small>(while {rule(b.rule)})</small></p>{/each}
      {#if people.length}
        <ul class="council">
          {#each people as c (c.name)}
            {@const r = reaction(c.name)}
            {@const v = r ? Number(r.approval) : 0}
            <li class={v > 0 ? 'up' : v < 0 ? 'down' : 'flat'} title={r?.rule ? `only if ${rule(r.rule)}` : ''}>
              <span class="mark" aria-hidden="true">{v > 0 ? '▲' : v < 0 ? '▼' : '●'}</span>{c.character}{#if r?.rule}<sup>*</sup>{/if}
            </li>
          {/each}
        </ul>
      {/if}
      <div class="enact"><span>Enact</span></div>
    </div>
  {:else if item.type === 'news'}
    <div class="card paper">
      <div class="mast">{readable(item.newspaper || 'Newspaper')}</div>
      <h5>{item.title || 'Untitled'}</h5>
      <div class="cols">{#each paras(item.text) as p}<p>{p}</p>{/each}</div>
      <p class="foot">{item.publish === 'rule' ? `Published when ${rule(item.rule) || '…'}` : 'Published by a change elsewhere'}</p>
    </div>
  {:else if item.type === 'report'}
    <div class="card report" class:letter={item.kind === 'Letter'}>
      <div class="dtop"><span class="cat">{item.kind === 'Letter' ? 'Letter' : 'Report'}</span><span class="place">{placeName(item.token) || 'no place'}</span></div>
      <h5>{item.title || 'Untitled'}</h5>
      {#each paras(item.text) as p}<p class="txt">{p}</p>{/each}
      <p class="foot">{item.show === 'rule' ? `Shown when ${rule(item.rule) || '…'}` : 'Shown by a change elsewhere'}</p>
    </div>
  {:else if item.type === 'warop'}
    <div class="card report">
      <div class="dtop"><span class="cat">War operation</span><span class="place">{String(item.board?.template ?? '').startsWith('map:') ? (app.mod.items.find(i => 'map:' + i.key === item.board.template)?.title || 'Mod war map') : 'Pales war map'}</span></div>
      <h5>{item.title || 'Untitled'}</h5>
      {#if opMap}
        <svg class="opmap" viewBox="0 0 {opAspect} 1" style:aspect-ratio="{opAspect} / 1" role="img" aria-label="The war map {opMap.title || ''}">
          {#if opPic?.data}<image href={imageUrl(opPic)} x="0" y="0" width={opAspect} height="1" preserveAspectRatio="none" />{/if}
          {#each opMap.tiles.filter((t: any) => t.shape?.length >= 3) as t (t.name)}
            <polygon points={t.shape.map(([x, y]: [number, number]) => `${x * opAspect},${y}`).join(' ')} class:sea={t.type === 'Sea'} class:on={!opTiles.size || opTiles.has(t.name)}><title>Tile {t.name}</title></polygon>
          {/each}
        </svg>
      {/if}
      <ol class="txt">
        {#each item.phases as ph, i}<li><b>{ph.title || `Phase ${i + 1}`}</b>{ph.subtitle ? ` · ${ph.subtitle}` : ''}<br /><small>{placeName(ph.token) || 'no place yet'}{ph.placement?.fragment ? '' : ' · not placed'}</small></li>{/each}
      </ol>
      <p class="txt">{item.board?.tiles ? `${item.board.tiles.length} tiles` : (String(item.board?.template ?? '').startsWith('map:') ? 'Every tile of the map' : `The board of ${String(item.board?.template ?? 'Operation_1').replace(/_/g, ' ')}`)}{item.events.length ? ` · ${item.events.length} event${item.events.length === 1 ? '' : 's'}` : ''}{item.objectives.length ? ` · ${item.objectives.length} objective${item.objectives.length === 1 ? '' : 's'}` : ''}</p>
      <p class="foot">{item.resultRule ? `Won if ${rule(item.resultRule)}` : 'No rule for winning yet'}</p>
    </div>
  {:else if item.type === 'situation'}
    <div class="card overview">
      <div class="dtop"><span class="cat">{item.kind === 'policy' ? 'Policy' : 'Situation'} · {item.category}</span></div>
      {#if item.kind !== 'policy'}<span class="sev"><Stamp text={item.severity} tone={item.severity === 'High' ? 'red' : item.severity === 'Low' ? 'green' : 'violet'} rot={-5} size={.7} /></span>{/if}
      <h5>{item.title || 'Untitled'}</h5>
      {#each paras(item.description) as p}<p class="txt">{p}</p>{/each}
      <p class="foot">Shown while {item.shownWhile ? `${friendly(item.shownWhile)} is yes` : '… (pick a memory item)'}</p>
    </div>
  {:else if item.type === 'textedit'}
    {#if !rec}<p class="nothing">Pick a text of the game to see it here.</p>
    {:else}
      <div class="card report">
        <div class="dtop"><span class="cat">{GAME_FILES[rec.file] ?? rec.file}</span><span class="place">{fieldLabel(item.field || 'text')}</span></div>
        {#if item.field && /Title$/.test(item.field)}<h5>{afterText || '(empty)'}</h5>{#each paras(gv(item.field.replace(/Title$/, 'Description'))) as p}<p class="txt">{p}</p>{/each}
        {:else}<h5>{gv(item.field.replace(/Description$/, 'Title')) || rec.name}</h5>{#each paras(afterText) as p}<p class="txt">{p}</p>{/each}{/if}
        <p class="foot">{item.when === 'rule' ? `Your ${item.mode === 'append' ? 'addition' : 'text'} while ${rule(item.rule) || '…'}; the game’s text otherwise` : item.mode === 'append' ? 'The game’s text, then yours' : 'Your text replaces the game’s'}</p>
      </div>
    {/if}
  {:else if item.type === 'decreeedit'}
    {#if !rec}<p class="nothing">Pick a decree of the game to see it here.</p>
    {:else}
      <div class="card decree">
        <div class="dtop"><span class="cat">{item.category || gv(D + 'DecreeCategoryString')}</span><span class="lock">Game decree, changed</span></div>
        <h5>{item.newTitle.trim() || gv(D + 'Title')}</h5>
        {#each paras(item.newDescription.trim() ? item.newDescription : gv(D + 'Description')) as p}<p class="txt">{p}</p>{/each}
        {#if (item.newCost.trim() || gv(D + 'CostText')).trim()}<ul class="cost">{#each (item.newCost.trim() || gv(D + 'CostText')).split('\n').filter((l: string) => l.trim()) as l}<li>{l}</li>{/each}</ul>{/if}
        {#if item.alsoIf.trim()}<p class="blocked">Also only available while {rule(item.alsoIf)}</p>{/if}
        {#each item.blocked.filter((b: any) => b.rule.trim()) as b}<p class="blocked">Also blocked: {b.message || 'no message'} <small>(while {rule(b.rule)})</small></p>{/each}
        {#each changes(item.onEnact) as c}<p class="txt chg">+ {c}</p>{/each}
        <ul class="council">
          {#each councillors(app.index, app.mod.pack) as c (c.name)}
            {@const a = approvalOf(c.name)}
            {#if a}
              <li class={a.v > 0 ? 'up' : a.v < 0 ? 'down' : 'flat'} class:mine={a.mine}><span class="mark" aria-hidden="true">{a.v > 0 ? '▲' : a.v < 0 ? '▼' : '●'}</span>{c.character}{#if a.rule}<sup>*</sup>{/if}</li>
            {/if}
          {/each}
        </ul>
        <div class="enact"><span>Enact</span></div>
      </div>
    {/if}
  {:else if item.type === 'resource'}
    <div class="card hud">
      <div class="stat"><b>{statName}</b><span class:neg={amount < 0}>{amount > 0 ? '+' : ''}{amount} / turn</span></div>
      <p class="line">{(item.reason.trim() || `{amount} per turn from ${item.title}`).replaceAll('{amount}', `${amount > 0 ? '+' : ''}${amount}`)}</p>
      <p class="foot">{item.rule.trim() ? `While ${rule(item.rule)}` : 'Every turn'}</p>
    </div>
  {/if}
</div>

<style>
  .pv { display: flex; flex-direction: column; }
  .cond { color: var(--k-if); font-size: .78rem; }
  .chg { color: var(--k-set); font-size: .78rem; }
  .card { position: relative; background: #fdfbf1 var(--grain); color: var(--typed); padding: .9rem 1rem 1rem; box-shadow: 0 1px 2px #0003, 0 10px 20px -12px #0007; }
  h5 { margin: .35rem 0 .6rem; font: 700 1.15rem/1.25 var(--type); }
  .txt { font: 400 .9rem/1.5 var(--type); margin: 0 0 .6rem; }
  .dtop { display: flex; justify-content: space-between; gap: .5rem; font: 700 .7rem/1 var(--caps); letter-spacing: .16em; text-transform: uppercase; color: var(--form); }
  .lock { color: var(--violet); }
  .cost { list-style: none; margin: .2rem 0 .6rem; padding: .4rem .6rem; border: 1px dashed var(--rule); font: 700 .85rem/1.45 var(--type); }
  .blocked { margin: 0 0 .5rem; color: var(--bad); font: 700 .8rem/1.35 var(--type); }
  .blocked small { font-weight: 400; color: var(--muted); }
  .council { list-style: none; margin: .4rem 0 .6rem; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: .15rem .6rem; font: 400 .8rem/1.35 var(--type); }
  .council .mark { display: inline-block; width: 1.1rem; font-size: .7rem; }
  .up .mark { color: var(--good); } .down .mark { color: var(--bad); } .flat .mark { color: var(--muted); }
  .enact { display: flex; justify-content: flex-end; }
  .enact span { font: 700 .8rem/1 var(--caps); letter-spacing: .14em; text-transform: uppercase; color: var(--c-white); background: var(--form); padding: .4rem .8rem; }
  .paper .mast { font: 800 1.35rem/1 var(--display); text-transform: uppercase; letter-spacing: .04em; text-align: center; border-bottom: 3px double var(--typed); padding-bottom: .35rem; }
  .paper h5 { font: 800 1.2rem/1.15 var(--body); }
  .cols { columns: 2; column-gap: 1rem; font: 400 .8rem/1.45 var(--body); }
  .cols p { margin: 0 0 .5rem; }
  .opmap { display: block; width: 100%; height: auto; margin: .2rem 0 .7rem; background: #e9e4d2; box-shadow: inset 0 0 0 1px var(--rule-2); }
  .opmap polygon { fill: none; stroke: #2a2a2a55; stroke-width: .004; }
  .opmap polygon.on { fill: #b0412a1f; stroke: #7a2a1acc; stroke-width: .005; }
  .opmap polygon.sea.on { fill: #2a5a8a1f; stroke: #2a4a7acc; }
  .foot { margin: .4rem 0 0; padding-top: .4rem; border-top: 1px dashed var(--rule-2); font: 600 .72rem/1.35 var(--caps); letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
  .letter { background-image: var(--grain), repeating-linear-gradient(#0000 0 1.45rem, #6f9fc233 1.45rem calc(1.45rem + 1px)); }
  .overview { border-left: 5px solid var(--form); }
  .sev { position: absolute; right: .7rem; top: .6rem; }
  .hud { background: var(--desk-3); color: var(--desk-text); }
  .stat { display: flex; justify-content: space-between; align-items: baseline; font: 800 1.1rem/1 var(--display); text-transform: uppercase; letter-spacing: .04em; }
  .stat span { font: 700 1rem/1 var(--type); color: #a9e3b4; }
  .stat span.neg { color: #f2a59e; }
  .hud .line { margin: .6rem 0 0; font: 400 .88rem/1.4 var(--type); }
  .hud .foot { color: var(--desk-muted); border-top-color: #ffffff30; }
  .nothing { margin: .3rem .2rem; color: var(--desk-muted, #888); font-size: .9rem; }
  .council .mine { font-weight: 700; text-decoration: underline; text-decoration-color: var(--red); }
</style>
