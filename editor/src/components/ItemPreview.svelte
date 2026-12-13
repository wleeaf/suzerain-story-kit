<script lang="ts">
  // A modest preview of an item, roughly as the game shows it: a decision's options, a decree card with the
  // councillors' reactions, a newspaper clipping, a report, an overview card, a line under a resource.
  import type { Item } from '../lib/model.ts';
  import { app } from '../lib/state.svelte.ts';
  import { ACTIONS, describeCondition, parseChanges, type ActionId } from '../lib/rules.ts';
  import { decreeFlag } from '../lib/model.ts';
  import { friendly } from '../lib/vars.svelte.ts';
  import { councillors, readable, sources } from '../lib/types/schema.ts';
  import type { Reaction } from '../lib/types/decree.ts';
  import Stamp from './Stamp.svelte';

  let { item }: { item: Item } = $props();
  const rule = (src: string) => describeCondition(src, friendly);
  const paras = (t: string) => (t || '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const changes = (src: string) => {
    const rows = parseChanges(src);
    if (!rows) return src.trim() ? ['(changes written as code)'] : [];
    return rows.map(r => r.act ? `${ACT_WORD[r.act]} “${actTitle(r.act, r.v)}”`
      : `${friendly(r.v)} ${r.op === 'set' ? '→' : r.op === 'add' ? '+' : '−'} ${r.val.replace(/^"|"$/g, '')}`);
  };
  const ACT_WORD: Record<ActionId, string> = { news: 'Publishes', report: 'Shows', decision: 'Offers', forcedecision: 'Starts', decree: 'Makes available' };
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
  {:else if item.type === 'situation'}
    <div class="card overview">
      <div class="dtop"><span class="cat">{item.kind === 'policy' ? 'Policy' : 'Situation'} · {item.category}</span></div>
      {#if item.kind !== 'policy'}<span class="sev"><Stamp text={item.severity} tone={item.severity === 'High' ? 'red' : item.severity === 'Low' ? 'green' : 'violet'} rot={-5} size={.7} /></span>{/if}
      <h5>{item.title || 'Untitled'}</h5>
      {#each paras(item.description) as p}<p class="txt">{p}</p>{/each}
      <p class="foot">Shown while {item.shownWhile ? `${friendly(item.shownWhile)} is yes` : '… (pick a memory item)'}</p>
    </div>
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
</style>
