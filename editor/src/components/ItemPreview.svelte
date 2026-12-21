<script lang="ts">
  import { callLabel } from '../lib/convtable.ts';
  // A modest preview of an item, roughly as the game shows it: a decision's options, a decree card with the
  // councillors' reactions, a newspaper clipping, a report, an overview card, a line under a resource.
  import type { Item } from '../lib/model.ts';
  import { app, dxFor } from '../lib/state.svelte.ts';
  import { gameRecord, GAME_FILES } from '../lib/types/schema.ts';
  import { fieldLabel } from '../lib/types/textedit.ts';
  import { gameReactions } from '../lib/types/decreeedit.ts';
  import { DEFAULT_ANSWER } from '../lib/types/ending.ts';
  import type { TextParts, TextVariant } from '../lib/textvariants.ts';
  import { ACTIONS, CUES, describeCondition, describeChanges, type ActionId, type CueId } from '../lib/rules.ts';
  import { decreeFlag } from '../lib/model.ts';
  import { friendly } from '../lib/vars.svelte.ts';
  import { councillors, madeOfParts, readable, sources } from '../lib/types/schema.ts';
  import type { Reaction } from '../lib/types/decree.ts';
  import Stamp from './Stamp.svelte';
  import GameText from './GameText.svelte';
  import { firstReading } from '../lib/gametext.ts';
  import { imageUrl } from '../lib/images.ts';
  import { MAP_PREFIX, mapAspect } from '../lib/types/warmap.ts';
  import { STATUS_COLORS } from '../lib/types/mapstatus.ts';
  import { topics } from '../lib/types/codex.ts';
  import { countries, LEVELS } from '../lib/types/relation.ts';
  import { numbers, recountOf } from '../lib/types/lasting.ts';
  import { MENU_BAND, menuLayout } from '../lib/types/menulook.ts';

  let { item }: { item: Item } = $props();
  const rule = (src: string) => describeCondition(src, friendly, callLabel);
  const paras = (t: string) => (t || '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const changes = (src: string) => {
    const rows = describeChanges(src, r => r.act && r.act !== 'call' ? (CUES.some(c => c.id === r.act) ? `${ACT_WORD[r.act]}${r.v ? ` “${r.v}”` : ''}` : `${ACT_WORD[r.act]} “${actTitle(r.act as ActionId, r.v)}”`)
      : `${friendly(r.v)} ${r.op === 'set' ? '→' : r.op === 'add' ? '+' : '−'} ${r.val.replace(/^"|"$/g, '')}`, friendly, callLabel);
    if (!rows) return src.trim() ? ['(changes written as code)'] : [];
    return rows;
  };
  const ACT_WORD: Record<ActionId | CueId, string> = { music: 'Plays music', sound: 'Plays the sound', stopmusic: 'Stops the music', look: 'The camera looks at', lookoff: 'The camera goes back to the map', news: 'Publishes', report: 'Shows', decision: 'Offers', forcedecision: 'Starts', bill: 'Sends', panel: 'Opens', codex: 'Unlocks', objective: 'Starts objective', showplace: 'Shows on the map', hideplace: 'Takes off the map', decree: 'Makes available' };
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
  const pic = (name: string) => { const i = name ? app.mod.images.find(x => x.name === name) : undefined; return i?.data ? imageUrl(i) : ''; };
  // A news article: its newspaper (one of the mod's prints its masthead), its picture and its text as the game shows it.
  const paper = $derived(item.type === 'news' ? app.mod.items.find(i => i.type === 'newspaper' && i.key === item.newspaper) : undefined);
  const paperLogo = $derived(paper ? pic(paper.logo) : '');
  const newsPic = $derived(item.type === 'news' && item.picture ? app.mod.images.find(i => i.name === item.picture && i.data) : undefined);
  const newsText = $derived(item.type !== 'news' ? '' : madeOfParts(item, 'text') ? firstReading(item.assembly.text.parts) : item.text);
  const word = (list: [string, string][], v: string) => list.find(([k]) => k === v)?.[1] ?? v;
  const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`;
  // A game number reads better by its description ("Loyalty of House Azaro") than by its name, when that is short.
  const lastingName = $derived.by(() => {
    if (item.type !== 'lasting') return '';
    const said = app.index?.variables.find(v => v.name === item.value)?.description?.trim();
    if (said && said.length <= 40) return said;
    return numbers(app.index, app.mod).find(o => o.value === item.value)?.label ?? (item.value || 'a number');
  });
  const recount = $derived(item.type === 'lasting' ? recountOf(app.index, app.mod.pack, item.value) : null);
  // The main menu look: the menu's maroon band, measured in game (648×160), with the logo and the title block placed as
  // the runtime places them (y up from the band's bottom, so flipped here).
  const look = $derived(item.type === 'menulook' ? (() => {
    const title = String(item.heading ?? '').trim(), sub = String(item.subtitle ?? '').trim();
    return { title, sub, at: menuLayout(!!title, !!sub) };
  })() : null);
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
    <div class="card game-look decree">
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
    <div class="card game-look paper">
      <div class="mast">{#if paperLogo}<img src={paperLogo} alt={paper?.title || 'Your newspaper'} />{:else}{paper ? paper.title || 'Your newspaper' : item.newspaper ? readable(item.newspaper) : 'No newspaper picked'}{/if}</div>
      <div class="article">
        <h5>{item.title || 'Untitled'}</h5>
        {#if newsPic}<img class="npic" src={imageUrl(newsPic)} alt="" style:aspect-ratio={Math.max(newsPic.w / newsPic.h, 1 / .6)} />{/if}
        <GameText text={newsText} />
      </div>
      {#if madeOfParts(item, 'text')}<p class="foot">Made of parts: shown with each part’s first choice</p>{/if}
      <p class="foot">{item.publish === 'rule' ? `Published when ${rule(item.rule) || '…'}` : 'Published by a change elsewhere'}</p>
    </div>
  {:else if item.type === 'report'}
    <div class="card game-look report" class:letter={item.kind === 'Letter'}>
      <div class="dtop"><span class="cat">{item.kind === 'Letter' ? 'Letter' : 'Report'}</span><span class="place">{placeName(item.token) || 'no place'}</span></div>
      <h5>{item.title || 'Untitled'}</h5>
      {#each paras(item.text) as p}<p class="txt">{p}</p>{/each}
      <p class="foot">{item.show === 'rule' ? `Shown when ${rule(item.rule) || '…'}` : 'Shown by a change elsewhere'}</p>
    </div>
  {:else if item.type === 'warop'}
    <div class="card game-look report">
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
    <div class="card game-look overview">
      <div class="dtop"><span class="cat">{item.kind === 'policy' ? 'Policy' : 'Situation'} · {item.category}</span></div>
      {#if item.kind !== 'policy'}<span class="sev"><Stamp text={item.severity} tone={item.severity === 'High' ? 'red' : item.severity === 'Low' ? 'green' : 'violet'} rot={-5} size={.7} /></span>{/if}
      <h5>{item.title || 'Untitled'}</h5>
      {#each paras(item.description) as p}<p class="txt">{p}</p>{/each}
      <p class="foot">Shown while {item.shownWhile ? `${friendly(item.shownWhile)} is yes` : '… (pick a memory item)'}</p>
    </div>
  {:else if item.type === 'textedit'}
    {#if !rec}<p class="nothing">Pick a text of the game to see it here.</p>
    {:else}
      <div class="card game-look report">
        <div class="dtop"><span class="cat">{GAME_FILES[rec.file] ?? rec.file}</span><span class="place">{fieldLabel(item.field || 'text')}</span></div>
        {#if item.field && /Title$/.test(item.field)}<h5>{afterText || '(empty)'}</h5>{#each paras(gv(item.field.replace(/Title$/, 'Description'))) as p}<p class="txt">{p}</p>{/each}
        {:else}<h5>{(/Description$/.test(item.field) && gv(item.field.replace(/Description$/, 'Title'))) || gv(item.field.replace(/(Options\.\d+\.)?[^.]+$/, 'Title')) || rec.name}</h5>{#each paras(afterText) as p}<p class="txt">{p}</p>{/each}{/if}
        <p class="foot">{item.when === 'rule' ? `Your ${item.mode === 'append' ? 'addition' : 'text'} while ${rule(item.rule) || '…'}; the game’s text otherwise` : item.mode === 'append' ? 'The game’s text, then yours' : 'Your text replaces the game’s'}</p>
      </div>
    {/if}
  {:else if item.type === 'decreeedit'}
    {#if !rec}<p class="nothing">Pick a decree of the game to see it here.</p>
    {:else}
      <div class="card game-look decree">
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
  {:else if item.type === 'bill'}
    <div class="card game-look bill">
      <div class="dtop"><span class="cat">Bill</span><span class="place">{placeName(item.token) || 'no place'}</span></div>
      <h5>{item.title || 'Untitled'}</h5>
      {#each paras(item.description) as p}<p class="txt">{p}</p>{/each}
      <div class="sv">
        <div><b>Sign</b>{#each changes(item.onSign) as c}<small class="chg">{c}</small>{:else}<small>Nothing changes</small>{/each}</div>
        <div class:off={!!item.noVeto.trim()}><b>Veto</b>{#if item.noVeto.trim()}<small class="cond">locked while {rule(item.noVeto)}</small>{/if}{#each changes(item.onVeto) as c}<small class="chg">{c}</small>{:else}<small>Nothing changes</small>{/each}</div>
      </div>
    </div>
  {:else if item.type === 'mapstatus'}
    <div class="card game-look status st-{item.color}">
      <div class="dtop"><span class="cat">Status · {placeName(item.place) || 'no place'}</span><span>{word(STATUS_COLORS, item.color)}</span></div>
      <div class="badge"><span class="ico" aria-hidden="true">{String(item.icon).replace(/^Icons\/ui_icon_/, '').slice(0, 2).toUpperCase()}</span><div><h5>{item.title || 'Untitled'}</h5><p class="txt">{item.text || '(no text)'}</p></div></div>
      {#if item.progress}<div class="bar"><span style:width="35%"></span></div><p class="txt"><small>Fills in {item.turns} turn{Number(item.turns) === 1 ? '' : 's'}{#each changes(item.onFull) as c}; then {c}{/each}</small></p>{/if}
      <p class="foot">{item.show === 'rule' ? `Shown while ${rule(item.rule) || '…'}` : 'Shown from the start of the story'}</p>
    </div>
  {:else if item.type === 'choicepanel'}
    <div class="card game-look panel">
      <div class="dtop"><span class="cat">Choice panel</span><span>{item.pages.length} page{item.pages.length === 1 ? '' : 's'}</span></div>
      <h5>{item.title || 'Untitled'}</h5>
      {#if item.description.trim()}<p class="txt">{item.description}</p>{/if}
      {#if item.barText.trim()}<div class="pbar"><span>{item.barText}</span><i>{item.barMin}</i><div class="bar"><span style:width="50%"></span></div><i>{item.barMax}</i></div>{/if}
      {#if item.counterText.trim()}{@const shows = friendly(item.counterVar)}<p class="txt"><b>{item.counterText}</b> 0{#if !shows}<small class="cond"> · no number picked</small>{:else if shows.toLowerCase() !== item.counterText.trim().toLowerCase()}<small> · counts {shows}</small>{/if}</p>{/if}
      {#each item.pages as pg, i}
        <div class="page">
          <p class="ptitle">{String.fromCharCode(65 + (i % 26))}. {pg.title || 'Untitled page'}{pg.subtitle && pg.kind !== 'carousel' ? ` — ${pg.subtitle}` : ''}</p>
          {#if pg.kind === 'carousel' && pic(pg.picture)}<img class="cpic" src={pic(pg.picture)} alt="" />{/if}
          <ul class="opts" class:radio={pg.kind !== 'many'}>
            {#each pg.options as o}
              <li><span class="box" aria-hidden="true"></span>{o.title || '(no text)'}
                {#if Number(o.bar) || Number(o.counter)}<small class="chg"> {Number(o.bar) ? `bar ${signed(Number(o.bar))}` : ''}{Number(o.bar) && Number(o.counter) ? ', ' : ''}{Number(o.counter) ? `counter ${signed(Number(o.counter))}` : ''}</small>{/if}
                {#if o.cond.trim()}<br /><small class="cond">only if {rule(o.cond)}</small>{/if}
                {#each changes(o.effects) as c}<br /><small class="chg">{c}</small>{/each}
              </li>
            {/each}
          </ul>
          <p class="foot">{pg.kind === 'one' ? 'Pick one' : pg.kind === 'carousel' ? 'Turn through, keep one' : `Tick ${Number(pg.min) ? `at least ${pg.min}` : 'any'}${pg.max != null && pg.max !== '' ? `, at most ${pg.max}` : ''}`}</p>
        </div>
      {/each}
    </div>
  {:else if item.type === 'codex'}
    <div class="card game-look codex">
      <div class="dtop"><span class="cat">Codex · {topics(app.index, app.mod).find(t => t.value === item.topic)?.label ?? 'no topic'}</span>{#if item.unlock !== 'start'}<span class="lock">{item.unlock === 'rule' ? 'Unlocked by a rule' : 'Unlocked by a change'}</span>{/if}</div>
      <div class="cx">
        {#if pic(item.picture)}<img src={pic(item.picture)} alt="" />{/if}
        <div><h5>{item.title || 'Untitled'}</h5>{#each paras(item.text) as p}<p class="txt">{p}</p>{/each}</div>
      </div>
      {#if String(item.keywords).trim()}<p class="foot">Linked from: {item.keywords}</p>{/if}
    </div>
  {:else if item.type === 'character'}
    <div class="speaks" aria-label="A line of theirs, as the game shows it">
      <div class="por">{#if pic(item.portrait)}<img src={pic(item.portrait)} alt="" />{/if}</div>
      <div><b style:color={/^#?[0-9a-f]{6}$/i.test(String(item.colour ?? '').trim()) ? '#' + String(item.colour).trim().replace(/^#/, '') : '#c8b27a'}>{(item.title || 'Untitled').toUpperCase()} :</b>
        <p>A line of theirs looks like this.</p><small>Continue…</small></div>
    </div>
    {#if item.role?.trim()}<p class="foot">Their title: {item.role}</p>{/if}
  {:else if item.type === 'turn'}
    {@const game = String((app.index as any)?.gameflow?.find((f: any) => f.StoryPack === app.mod.pack)?.Turns?.[Number(item.after) - 1]?.TransitionTitle ?? '').split(/<br\s*\/?>/i)}
    {@const lines = item.kind === 'card' && item.keepTitle ? [game[0] || 'The game’s title', String(item.subtitle ?? '').trim() || game[1]] : [item.title || 'Untitled', item.subtitle]}
    <div class="tcard" aria-label="The chapter card, as the game shows it">
      {#if pic(item.picture)}<img src={pic(item.picture)} alt="" />{/if}
      <div><h5>{lines[0]}</h5>{#if String(lines[1] ?? '').trim()}<p>{lines[1]}</p>{/if}</div>
    </div>
  {:else if item.type === 'menulook' && look}
    {@const L = look.at.logo}
    {@const H = MENU_BAND.h}
    <div class="menu" aria-label="The main menu, as the game shows it">
      <svg viewBox="0 0 {MENU_BAND.w} {H}" role="img">
        <rect width={MENU_BAND.w} height={H} fill="#231818" />
        <line x1="0" y1="0.5" x2={MENU_BAND.w} y2="0.5" stroke="#7b6a48" />
        <line x1="0" y1={H - 0.5} x2={MENU_BAND.w} y2={H - 0.5} stroke="#7b6a48" />
        {#if pic(item.logo)}
          <image href={pic(item.logo)} x={(MENU_BAND.w - L.w) / 2} y={H - L.min - L.h} width={L.w} height={L.h} preserveAspectRatio="xMidYMid meet" />
        {:else}
          <text class="m-logo" x={MENU_BAND.w / 2} y={H - L.min - L.h / 2} dominant-baseline="central" text-anchor="middle" font-size={L.h * 0.72}>SUZERAIN</text>
        {/if}
        {#if look.title}
          <text class="m-title" x={MENU_BAND.w / 2} y={H - look.at.titleY} dominant-baseline="central" text-anchor="middle" font-size="20" textLength={look.title.length > 22 ? 400 : undefined} lengthAdjust="spacingAndGlyphs">{look.title}</text>
          {#if item.rules !== false}
            {@const half = Math.min(200, look.title.length * 7.6)}
            <line x1={MENU_BAND.w / 2 - half - 80} x2={MENU_BAND.w / 2 - half - 16} y1={H - look.at.titleY + 1} y2={H - look.at.titleY + 1} stroke="#f6e09c" stroke-opacity=".55" stroke-width="1.5" />
            <line x1={MENU_BAND.w / 2 + half + 16} x2={MENU_BAND.w / 2 + half + 80} y1={H - look.at.titleY + 1} y2={H - look.at.titleY + 1} stroke="#f6e09c" stroke-opacity=".55" stroke-width="1.5" />
          {/if}
        {/if}
        {#if look.sub}
          <text class="m-sub" x={MENU_BAND.w / 2} y={H - look.at.subY} dominant-baseline="central" text-anchor="middle" font-size="14">{look.sub}</text>
        {/if}
      </svg>
      <p class="m-menu">NEW GAME · LOAD · COLLECTIONS · OPTIONS</p>
    </div>
    <p class="foot">The band at the top of the main menu, to scale. {pic(item.logo) ? 'Your picture keeps its shape inside the logo’s place.' : 'The game’s own logo stays.'} The Story Kit’s line is in the screen’s top-left corner, away from it.</p>
  {:else if item.type === 'relation'}
    <div class="card game-look overview">
      <div class="dtop"><span class="cat">Foreign relation</span><span>{countries(app.index, app.mod).find(c => c.value === item.country)?.label ?? 'no country'}</span></div>
      <h5>{item.title || 'Untitled'}</h5>
      <ul class="txt rows">
        {#each item.levels as r}<li><b>{word(LEVELS, r.level)}</b> while {rule(r.rule) || '…'}</li>{/each}
        {#if Number(item.shift)}<li>Standing {signed(Number(item.shift))} once{item.shiftRule.trim() ? `, when ${rule(item.shiftRule)}` : ''}</li>{/if}
        {#if item.floor != null && item.floor !== ''}<li>Standing never below {item.floor}{item.floorRule.trim() ? ` while ${rule(item.floorRule)}` : ''}</li>{/if}
        {#if item.ceiling != null && item.ceiling !== ''}<li>Standing never above {item.ceiling}{item.ceilingRule.trim() ? ` while ${rule(item.ceilingRule)}` : ''}</li>{/if}
      </ul>
      <p class="foot">Checked after every scene</p>
    </div>
  {:else if item.type === 'ending'}
    <div class="card game-look ending">
      <div class="dtop"><span class="cat">Ending</span></div>
      <h5>{item.title || 'Untitled'}</h5>
      <p class="txt"><small>{item.rule.trim() ? `If ${rule(item.rule)}` : 'In every playthrough'}</small></p>
      {#if item.scene}<p class="txt"><b>Last scene:</b> {app.mod.conversations.find(c => c.key === item.scene)?.title ?? item.scene}</p>{/if}
      {#each item.slides as sl}
        <figure class="slide">{#if pic(sl.picture)}<img src={pic(sl.picture)} alt="" />{/if}<figcaption>{#if (sl.year ?? '').trim() || (sl.place ?? '').trim()}<span class="when"><b>{sl.year}</b> {sl.place}</span>{/if}{sl.text || '(no text)'}<span class="go">1. {(sl.answer ?? '').trim() || DEFAULT_ANSWER}</span></figcaption></figure>
      {/each}
      {#if item.summary.length}<ul class="txt rows">{#each item.summary as l}<li>{l.text || '(no text)'}{#if l.rule.trim()}<br /><small class="cond">only if {rule(l.rule)}</small>{/if}</li>{/each}</ul>{/if}
      <p class="foot">{item.slides.length ? (item.epilogueMode === 'instead' ? 'Instead of the game’s epilogue' : 'Before the game’s epilogue') : 'The game’s own epilogue'}</p>
    </div>
  {:else if item.type === 'lasting'}
    {@const n = Number(item.amount) || 0}
    <div class="card game-look hud">
      <div class="stat"><b>{lastingName}</b><span class:neg={n < 0}>{signed(n)}</span></div>
      <p class="line">{recount ? 'One more cause in the game’s own count of this number.' : 'Changed when the rule becomes true, changed back when it stops.'}</p>
      <p class="foot">{item.rule.trim() ? `While ${rule(item.rule)}` : 'Always'}</p>
    </div>
  {:else if item.type === 'resource'}
    <div class="card game-look hud">
      <div class="stat"><b>{statName}</b><span class:neg={amount < 0}>{amount > 0 ? '+' : ''}{amount} / turn</span></div>
      <p class="line">{(item.reason.trim() || `{amount} per turn from ${item.title}`).replaceAll('{amount}', `${amount > 0 ? '+' : ''}${amount}`)}</p>
      <p class="foot">{item.rule.trim() ? `While ${rule(item.rule)}` : 'Every turn'}</p>
    </div>
  {/if}
  {#each Object.entries((item.assembly ?? {}) as Record<string, TextParts>) as [k, a]}
    {#if a?.parts?.length}
      <div class="card game-look version"><p class="foot">{k}, made of {a.parts.length} part{a.parts.length === 1 ? '' : 's'}, {a.written?.trim() ? `written once, when ${rule(a.written)}` : 'kept up to date'}</p>
        {#each a.parts as p, i}
          {#if p.each}
            <p class="foot">{p.para && i > 0 ? '¶ ' : ''}Told for {p.each.pick === 'all' ? 'each phase played' : p.each.pick === 'first' ? 'the first phase it tells' : 'the last phase it tells'} of {p.each.op || '(no operation)'}{p.each.para ? ', each a paragraph' : ''}:</p>
            {#each p.each.parts ?? [] as q}
              {#each q.choices as c, j}<p class="txt each">{#if j === 0 && q.para}{'¶ '}{/if}<GameText text={c.text} inline /><br /><small class="cond">{c.rule.trim() ? `${j ? 'else, ' : ''}only if ${rule(c.rule)}` : j ? 'otherwise' : 'always'}</small></p>{/each}
            {/each}
          {:else}
            {#each p.choices as c, j}<p class="txt">{#if j === 0 && p.para && i > 0}{'¶ '}{/if}<GameText text={c.text} inline /><br /><small class="cond">{c.rule.trim() ? `${j ? 'else, ' : ''}only if ${rule(c.rule)}` : j ? 'otherwise' : 'always'}</small></p>{/each}
          {/if}
        {/each}</div>
    {/if}
  {/each}
  {#each Object.entries((item.variants ?? {}) as Record<string, TextVariant[]>) as [k, list]}
    {#each list as v, i}
      <div class="card game-look version" class:paper={item.type === 'news'}><p class="foot">Version {i + 1} of {k}, shown while {v.rule.trim() ? rule(v.rule) : '(no rule yet)'}</p>
        <div class="txt" class:article={item.type === 'news'}><GameText text={v.text} /></div></div>
    {/each}
  {/each}
</div>

<style>
  .each { margin-left: 1rem; }
  .menu { background: #0d0c0b; padding: 0 0 .8rem; border: 1px solid #3a3226; border-radius: 6px; overflow: hidden; }
  .menu svg { display: block; width: 100%; height: auto; }
  .m-logo { fill: #e9cf93; font-weight: 800; font-family: "Oswald", "Barlow Condensed", "Arial Narrow", sans-serif; letter-spacing: .02em; }
  .m-title { fill: #f6e09c; font-family: "Playfair Display", Georgia, "Times New Roman", serif; letter-spacing: 3px; }
  .m-sub { fill: #dbd1b8; fill-opacity: .92; font-style: italic; font-family: "Playfair Display", Georgia, "Times New Roman", serif; letter-spacing: 1px; }
  .m-menu { margin: .8rem .5rem 0; text-align: center; color: #e2c98d; font: 400 .62rem/1.4 "Playfair Display", Georgia, serif; letter-spacing: .1em; white-space: nowrap; overflow: hidden; text-overflow: clip; }
  .pv { display: flex; flex-direction: column; }
  .cond { color: var(--k-if); font-size: .78rem; }
  .chg { color: var(--k-set); font-size: .78rem; }
  .card { position: relative; background: #fffdf6; color: var(--text); padding: .9rem 1rem 1rem; border: 1px solid var(--line); border-radius: 8px; }
  h5 { overflow-wrap: anywhere; margin: .35rem 0 .6rem; font: 700 1.15rem/1.25 var(--type); }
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
  /* a news article, as the game's news panel prints it: one column on parchment, the headline in tall capitals over the
     picture, the text in a book face with its line breaks kept */
  .paper { background: #e4dbc2; border-color: #c9bd9c; }
  .paper .mast { font: 800 1.35rem/1 var(--display); text-transform: uppercase; letter-spacing: .04em; text-align: center; border-bottom: 3px double #5f5a4b; padding-bottom: .35rem; color: #3c3a33; overflow-wrap: anywhere; }
  .paper .mast img { display: block; width: 100%; height: auto; max-height: 4rem; object-fit: contain; }
  .article { color: #55524a; font: 400 .9rem/1.6 "Lora", Georgia, "Times New Roman", serif; }
  .article h5 { margin: .7rem 0 .55rem; text-align: center; text-transform: uppercase; color: #5f5a4b; letter-spacing: .02em;
    font: 700 1.3rem/1.3 "Oswald", "Barlow Condensed", "Roboto Condensed", "Arial Narrow", var(--display); font-stretch: condensed; overflow-wrap: anywhere; }
  .npic { display: block; width: 100%; object-fit: contain; margin: 0 0 .6rem; }
  .paper .foot { color: #6f6a5a; border-top-color: #b9ad8c; }
  .version .article { font-size: .88rem; }
  .opmap { display: block; width: 100%; height: auto; margin: .2rem 0 .7rem; background: #e9e4d2; box-shadow: inset 0 0 0 1px var(--rule-2); }
  .opmap polygon { fill: none; stroke: #2a2a2a55; stroke-width: .004; }
  .opmap polygon.on { fill: #b0412a1f; stroke: #7a2a1acc; stroke-width: .005; }
  .opmap polygon.sea.on { fill: #2a5a8a1f; stroke: #2a4a7acc; }
  .foot { margin: .4rem 0 0; padding-top: .4rem; border-top: 1px dashed var(--rule-2); font: 600 .72rem/1.35 var(--caps); letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
  .letter { background-image: repeating-linear-gradient(#0000 0 1.45rem, #6f9fc233 1.45rem calc(1.45rem + 1px)); }
  .overview { border-left: 5px solid var(--form); }
  .version { margin-top: .6rem; border-left: 3px dashed var(--rule-2); }
  .sev { position: absolute; right: .7rem; top: .6rem; }
  .hud { background: #2b302e; color: #f1f2ea; border-color: #2b302e; }
  .stat { display: flex; justify-content: space-between; align-items: baseline; font: 800 1.1rem/1 var(--display); text-transform: uppercase; letter-spacing: .04em; }
  .stat span { font: 700 1rem/1 var(--type); color: #a9e3b4; }
  .stat span.neg { color: #f2a59e; }
  .hud .line { margin: .6rem 0 0; font: 400 .88rem/1.4 var(--type); }
  .hud .foot { color: #c3ccc2; border-top-color: #ffffff30; }
  .nothing { margin: .3rem .2rem; color: var(--muted); font-size: .9rem; }
  .speaks { display: flex; gap: .8rem; align-items: center; background: #0b0b0b; color: #e8e1cf; padding: 1rem; border-radius: 6px; }
  .speaks .por { flex: none; width: 76px; height: 76px; border-radius: 50%; border: 2px solid #7b6a48; overflow: hidden; background: #2a2622; }
  .speaks .por img { width: 100%; height: 100%; object-fit: cover; }
  .speaks b { font: 400 .8rem/1.2 var(--type); letter-spacing: .02em; }
  .speaks p { margin: .3rem 0 .4rem; font: 400 .85rem/1.4 var(--type); }
  .speaks small { font: 700 .75rem/1 var(--type); color: #c8b27a; }
  .tcard { position: relative; aspect-ratio: 16 / 9; background: #111; border-radius: 6px; overflow: hidden; display: grid; place-items: center; }
  .tcard img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: .75; }
  .tcard div { position: relative; text-align: center; color: #f2ead6; text-shadow: 0 1px 6px #000; }
  .tcard h5 { margin: 0; font: 400 1.4rem/1.2 var(--type); letter-spacing: .08em; text-transform: uppercase; }
  .tcard p { margin: .3rem 0 0; font: 400 .9rem/1.3 var(--type); }
  .sv { display: grid; grid-template-columns: 1fr 1fr; gap: .5rem; }
  .sv > div { display: flex; flex-direction: column; gap: .15rem; padding: .45rem .55rem; border: 1px solid var(--rule); font: 400 .8rem/1.35 var(--type); }
  .sv b { font: 700 .78rem/1 var(--caps); letter-spacing: .14em; text-transform: uppercase; color: var(--form); }
  .sv .off b { color: var(--muted); text-decoration: line-through; }
  .badge { display: flex; gap: .7rem; align-items: flex-start; margin-top: .5rem; }
  .badge h5 { margin: 0 0 .3rem; }
  .ico { flex: none; display: grid; place-items: center; width: 2.4rem; height: 2.4rem; border-radius: 50%; background: var(--st, #5d5a4e); color: #fff; font: 700 .72rem/1 var(--caps); }
  .st-GreenPositive { --st: #3f7a45; } .st-OrangeMild { --st: #c27a24; } .st-RedNegative { --st: #a3352a; } .st-Blue { --st: #2f5e9a; }
  .st-Cyan { --st: #2b8a93; } .st-Maroon { --st: #6e2433; } .st-Brown { --st: #6f4d2c; }
  .bar { flex: 1; height: .45rem; background: #0000001a; margin: .3rem 0; }
  .bar span { display: block; height: 100%; background: var(--st, var(--form)); }
  .pbar { display: flex; align-items: center; gap: .4rem; font: 700 .72rem/1.2 var(--caps); letter-spacing: .06em; text-transform: uppercase; margin-bottom: .5rem; }
  .pbar i { font-style: normal; color: var(--muted); }
  .page { border-top: 1px dashed var(--rule-2); padding-top: .5rem; margin-top: .5rem; }
  .ptitle { margin: 0 0 .35rem; font: 700 .9rem/1.3 var(--type); }
  .opts { list-style: none; margin: 0 0 .3rem; padding: 0; font: 400 .85rem/1.4 var(--type); }
  .opts li { margin: .15rem 0; }
  .opts .box { display: inline-block; width: .7rem; height: .7rem; border: 1.5px solid var(--typed); margin-right: .45rem; vertical-align: -1px; }
  .opts.radio .box { border-radius: 50%; }
  .cpic { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; margin-bottom: .4rem; }
  .cx { display: flex; gap: .8rem; align-items: flex-start; margin-top: .5rem; }
  .cx img { flex: none; width: 34%; aspect-ratio: 1; object-fit: cover; box-shadow: 0 0 0 1px var(--rule); }
  .cx h5 { margin-top: 0; }
  .rows { padding-left: 1.1rem; }
  .rows li { margin: .2rem 0; }
  .slide { margin: 0 0 .6rem; background: #1d1c19; color: #f1ead6; }
  .slide img { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; }
  .slide figcaption { padding: .45rem .6rem; font: 400 .85rem/1.45 var(--type); }
  .slide .when { display: block; margin-bottom: .25rem; padding-bottom: .2rem; border-bottom: 1px solid #f1ead633; font: 700 .7rem/1.2 var(--caps); letter-spacing: .16em; text-transform: uppercase; }
  .slide .when b { font: 800 1rem/1 var(--display); letter-spacing: 0; margin-right: .3rem; }
  .slide .go { display: block; margin-top: .3rem; color: #5fae8c; font-weight: 700; }
  .council .mine { font-weight: 700; text-decoration: underline; text-decoration-color: var(--red); }
</style>
