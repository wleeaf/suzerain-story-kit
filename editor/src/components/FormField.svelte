<script lang="ts">
  // One field of a content form, drawn from its schema: a numbered sentence row (caption left, entry right, one-line
  // hint under it), or a full-width clause band for lists, "when and where" and the councillors' reactions.
  import Self from './FormField.svelte';
  import RuleEditor from './RuleEditor.svelte';
  import ChangeEditor from './ChangeEditor.svelte';
  import Typeahead from './Typeahead.svelte';
  import VarPicker from './VarPicker.svelte';
  import WhenWhere from './WhenWhere.svelte';
  import Reactions from './Reactions.svelte';
  import GameOriginal from './GameOriginal.svelte';
  import WarBoard from './WarBoard.svelte';
  import WarMapEditor from './WarMapEditor.svelte';
  import MapPaintPreview from './MapPaintPreview.svelte';
  import ImageField from './ImageField.svelte';
  import NumberInput from './NumberInput.svelte';
  import TextVersions from './TextVersions.svelte';
  import RecordEdit from './RecordEdit.svelte';
  import RecShow from './RecShow.svelte';
  import { app, dxFor, rxFor, warNow } from '../lib/state.svelte.ts';
  import { recordsOf } from '../lib/types/gamerec.ts';
  import { fpValue } from '../lib/fingerprint.ts';
  import { gameRecord, sources } from '../lib/types/schema.ts';
  import { decreeExpects } from '../lib/types/decreeedit.ts';
  import type { Item } from '../lib/model.ts';
  import type { Field } from '../lib/types/schema.ts';
  import { typeById } from '../lib/types/index.ts';
  import { PANEL_FILES } from '../lib/types/textedit.ts';
  import { PANEL_TEXTS_FORMAT, stampFormat } from '../lib/gameindex.ts';

  let { field: f, item = $bindable(), n = '', top = false, parent, root }: { field: Field; item: Item; n?: string | number; /** a field of the item itself (not of a list row) */ top?: boolean;
    /** for a field of a list row: the item (or row) the list belongs to */ parent?: Item; /** the item itself, for a field of a list row */ root?: Item } = $props();
  const self = $derived(root ?? item);
  const uid = $props.id();
  const options = $derived.by(() => {
    if (f.kind === 'pick') { void dxFor(app.mod.pack); void rxFor(app.mod.pack); void warNow(); return f.source(app.index, app.mod, item, parent); }
    if (f.kind === 'recpick') { void rxFor(app.mod.pack); return (f.source ?? recordsOf(f.files[0]))(app.index, app.mod, item, parent); }
    if (f.kind === 'gamepick') { void dxFor(app.mod.pack); void rxFor(app.mod.pack); return sources.gameRecords(f.files)(app.index, app.mod, item); }
    return [];
  });
  /** Picking a game record notes the fingerprints of its fields, so the editor and the runtime can tell when the game changes it. */
  function pickRecord(ref: string) {
    if (f.kind !== 'gamepick' || ref === item[f.key]) return;
    const dx = dxFor(app.mod.pack);
    item[f.key] = ref;
    const rec = gameRecord(dx, ref);
    item.expects = !rec ? {} : rec.file === 'DecreeData' ? decreeExpects(dx, ref) : Object.fromEntries(Object.entries(rec.fields).map(([k, v]) => [k, fpValue(v)]));
    if ('field' in item) item.field = '';
  }
  const typed = $derived(['text', 'longtext', 'number', 'yesno', 'select', 'image'].includes(f.kind));
  /** A picker of game texts that would list panel texts, on a dialogue index too old to have them. */
  const oldDx = $derived.by(() => {
    if (f.kind !== 'gamepick' || !f.files.some(x => PANEL_FILES.includes(x))) return false;
    const d = dxFor(app.mod.pack);
    return !!d && stampFormat(d.stamp) < PANEL_TEXTS_FORMAT;
  });
  /** A record of the records index picked: the type notes the fingerprints of what the item changes. */
  function pickRx(v: string) {
    if (f.kind !== 'recpick' || v === item[f.key]) return;
    item[f.key] = v;
    typeById(self.type)?.picked?.(self, f.key, app.mod.pack);
  }
  const unknownPick = $derived((f.kind === 'pick' || f.kind === 'gamepick' || f.kind === 'recpick') && !!item[f.key] && options.length > 0 && !options.some(o => o.value === item[f.key]));

  /** The kind of memory item the field takes (some depend on the row: a fact that lists names keeps a text). */
  const memType = $derived(f.kind !== 'memory' ? undefined : typeof f.varType === 'function' ? f.varType(item) : f.varType);
  const MEM_WORD: Record<string, string> = { Boolean: 'a yes/no memory item', Integer: 'a number memory item', String: 'a text memory item' };
  function makeMemory() {
    if (f.kind !== 'memory') return;
    const { name, description } = f.make(app.mod, item);
    const type = memType ?? 'String';
    if (!app.mod.variables.some(v => v.name === name))
      app.mod.variables.push({ name, type, value: type === 'Boolean' ? 'False' : type === 'Integer' ? '0' : '', description });
    item[f.key] = name;
  }
  function move(list: any[], i: number, d: number) {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const lo = Math.min(i, j);
    list.splice(lo, 2, list[lo + 1], list[lo]);   // one change, never the same item twice in the list
  }
  /** The field's help, behind the "?" beside its caption (its title shows it on hover too). */
  let help = $state(false);
</script>

<!-- the label with its "?" kept on the label's last word, so a label that wraps never leaves the "?" alone on a line -->
{#snippet lab()}{#if f.hint}{@const cut = f.label.lastIndexOf(' ')}{f.label.slice(0, cut + 1)}<span class="nowrap">{f.label.slice(cut + 1)}{@render q()}</span>{:else}{f.label}{/if}{/snippet}
{#snippet q()}{#if f.hint}<button class="qmark" type="button" aria-expanded={help} aria-label="Help: {f.label}" title={f.hint} onclick={e => { e.preventDefault(); help = !help; }}>?</button>{/if}{/snippet}

{#if f.kind === 'placement'}
  <WhenWhere bind:placement={item.placement} bind:token={item.token} bind:condition={item.condition} bind:order={item.order} canOrder self={item.key} n={Number(n) || 1}
    word={f.word ?? typeById(item.type)?.label ?? 'item'} openedBy={f.openedBy} />
{:else if f.kind === 'warboard'}
  <div class="band">
    <div class="bandhead"><span class="slab-in"><i aria-hidden="true">{n}{n ? '.' : ''}</i>{@render lab()}</span>{#if help}<small>{f.hint}</small>{/if}</div>
    <WarBoard bind:item />
  </div>
{:else if f.kind === 'warmap'}
  <div class="band">
    <div class="bandhead"><span class="slab-in"><i aria-hidden="true">{n}{n ? '.' : ''}</i>{@render lab()}</span>{#if help}<small>{f.hint}</small>{/if}</div>
    <WarMapEditor bind:item />
  </div>
{:else if f.kind === 'mappaint'}
  <div class="band">
    <div class="bandhead"><span class="slab-in"><i aria-hidden="true">{n}{n ? '.' : ''}</i>{@render lab()}</span>{#if help}<small>{f.hint}</small>{/if}</div>
    <MapPaintPreview bind:item />
  </div>
{:else if f.kind === 'list'}
  <div class="band">
    <div class="bandhead"><span class="slab-in"><i aria-hidden="true">{n}{n ? '.' : ''}</i>{@render lab()}</span>{#if help}<small>{f.hint}</small>{/if}</div>
    {#if item[f.key].length === 0}<p class="none">None yet.</p>{/if}
    <ol class="rows">
      {#each item[f.key] as row, i (row)}
        <li class="sub">
          <div class="subhead">
            <span class="subno">{f.itemLabel} {String.fromCharCode(65 + (i % 26))}</span>
            <span class="tools">
              <button class="ghost small" title="Move up" aria-label="Move {f.itemLabel} {i + 1} up" disabled={i === 0} onclick={() => move(item[f.key], i, -1)}>↑</button>
              <button class="ghost small" title="Move down" aria-label="Move {f.itemLabel} {i + 1} down" disabled={i === item[f.key].length - 1} onclick={() => move(item[f.key], i, 1)}>↓</button>
              <button class="ghost small x" title="Remove" aria-label="Remove {f.itemLabel} {i + 1}" disabled={item[f.key].length <= (f.min ?? 0)} onclick={() => item[f.key].splice(i, 1)}>✕</button>
            </span>
          </div>
          <div class="srows">
            {#each f.fields as sf}
              {#if !sf.show || sf.show(item[f.key][i])}<Self field={sf} bind:item={item[f.key][i]} parent={item} root={self} />{/if}
            {/each}
          </div>
        </li>
      {/each}
    </ol>
    <button class="small add" onclick={() => item[f.key].push(f.make())}>{f.addLabel}</button>
  </div>
{:else if f.kind === 'convedits'}
  <!-- the edits are made in the game conversation editor (components/conv/GameEditor), which Write opens instead of this form -->
{:else if f.kind === 'recordedit'}
  <div class="band">
    <div class="bandhead"><span class="slab-in"><i aria-hidden="true">{n}{n ? '.' : ''}</i>{@render lab()}</span>{#if help}<small>{f.hint}</small>{/if}</div>
    <RecordEdit bind:item />
  </div>
{:else if f.kind === 'original'}
  <div class="band">
    <div class="bandhead"><span class="slab-in"><i aria-hidden="true">{n}{n ? '.' : ''}</i>{@render lab()}</span>{#if help}<small>{f.hint}</small>{/if}</div>
    <GameOriginal bind:item paths={f.path(item).split('|')} />
  </div>
{:else if f.kind === 'recshow'}
  <div class="band">
    <div class="bandhead"><span class="slab-in"><i aria-hidden="true">{n}{n ? '.' : ''}</i>{@render lab()}</span>{#if help}<small>{f.hint}</small>{/if}</div>
    <RecShow top={self} at={f.at(item, parent)} empty={f.empty} />
  </div>
{:else if f.kind === 'preview'}
  {@const rows = f.rows(item, app.index, app.mod)}
  <div class="band">
    <div class="bandhead"><span class="slab-in"><i aria-hidden="true">{n}{n ? '.' : ''}</i>{@render lab()}</span>{#if help}<small>{f.hint}</small>{/if}</div>
    {#if rows.length}<ul class="preview">{#each rows as r}<li class:on={r.on}><code>{r.text}</code></li>{/each}</ul>{:else}<p class="none">{f.empty}</p>{/if}
  </div>
{:else if f.kind === 'reactions'}
  <div class="band">
    <div class="bandhead"><span class="slab-in"><i aria-hidden="true">{n}{n ? '.' : ''}</i>{@render lab()}</span>{#if help}<small>{f.hint}</small>{/if}</div>
    <Reactions bind:reactions={item[f.key]} />
  </div>
{:else}
  <div class="srow" class:tall={f.kind === 'rule' || f.kind === 'changes' || f.kind === 'longtext'}>
    {#if typed}<label class="slab" for="{uid}-in"><i aria-hidden="true">{n}{n ? '.' : ''}</i>{@render lab()}</label>
    {:else}<span class="slab"><i aria-hidden="true">{n}{n ? '.' : ''}</i>{@render lab()}</span>{/if}
    <div class="sctl">
      {#if f.kind === 'text'}
        <input id="{uid}-in" bind:value={item[f.key]} placeholder={f.placeholder} />
        {#if f.swatch}<input class="swatch" type="color" aria-label="Pick the colour" value={/^#[0-9a-f]{6}$/i.test(item[f.key] ?? '') ? item[f.key] : '#000000'} oninput={e => (item[f.key] = (e.target as HTMLInputElement).value)} />{/if}
      {:else if f.kind === 'longtext'}
        <!-- a text made of parts isn't shown from this box: it is left out of the form while the parts are there -->
        <div class="grow">{#if !(item.assembly?.[f.key]?.parts?.length)}<textarea id="{uid}-in" bind:value={item[f.key]} rows={f.rows ?? 4} placeholder={f.placeholder}></textarea>{/if}
          {#if top}<TextVersions bind:item key={f.key} label={f.label} />{/if}</div>
      {:else if f.kind === 'number'}
        <NumberInput id="{uid}-in" class="num" min={f.min} max={f.max} step={f.step ?? 1} placeholder={f.placeholder} blank={!!f.blank} bind:value={item[f.key]} />
      {:else if f.kind === 'yesno'}
        <select id="{uid}-in" bind:value={() => item[f.key] ? 'yes' : 'no', v => (item[f.key] = v === 'yes')}><option value="yes">yes</option><option value="no">no</option></select>
      {:else if f.kind === 'select'}
        <select id="{uid}-in" bind:value={() => item[f.key] ?? f.options[0]?.[0], v => (item[f.key] = v)}>{#each f.options as [v, l]}<option value={v}>{l}</option>{/each}</select>
      {:else if f.kind === 'image'}
        <ImageField id="{uid}-in" bind:value={item[f.key]} empty={f.empty} fit={f.fit} />
      {:else if f.kind === 'pick'}
        <div class="grow"><Typeahead bind:value={item[f.key]} {options} placeholder={f.placeholder} /></div>
      {:else if f.kind === 'gamepick'}
        <div class="grow"><Typeahead value={item[f.key]} {options} placeholder={dxFor(app.mod.pack) ? f.placeholder : 'Connect the dialogue index first (Set up, step 3)'} onpick={o => pickRecord(o.value)}
          empty={dxFor(app.mod.pack) ? '' : 'The game’s texts come from the dialogue index of this story, which isn’t connected yet. Connect it under Set up, step 3, then search here.'} /></div>
      {:else if f.kind === 'recpick'}
        <div class="grow"><Typeahead value={item[f.key]} {options} placeholder={rxFor(app.mod.pack) ? f.placeholder : 'Connect the records index first (Set up, step 3)'} onpick={o => pickRx(o.value)}
          empty={rxFor(app.mod.pack) ? '' : 'The game’s records come from the records index of this story, which isn’t connected yet. Connect it under Set up, step 3, then search here.'} /></div>
      {:else if f.kind === 'rule'}
        <div class="grow"><RuleEditor bind:value={item[f.key]} empty={f.empty} /></div>
      {:else if f.kind === 'changes'}
        <div class="grow"><ChangeEditor bind:value={item[f.key]} empty={f.empty} /></div>
      {:else if f.kind === 'memory'}
        <div class="grow"><VarPicker bind:value={item[f.key]} type={memType} placeholder="Pick {memType ? MEM_WORD[memType] : 'a memory item'}" /></div>
        <button class="small" onclick={makeMemory} title="Adds a new item to your story memory and picks it">Make a new one</button>
      {/if}
      {#if help || unknownPick || oldDx}<small class="shint" class:bad={unknownPick}>{unknownPick ? `“${item[f.key]}” isn’t in this story. Pick again.` : help ? f.hint : ''}{#if oldDx}{' '}The texts of the game’s panels, map and top bar aren’t listed: your dialogue index is from Story Kit 0.1.0. Start the game once with Story Kit 0.3.0, then pick the files in StoryMods again (Set up, step 3).{/if}</small>{/if}
    </div>
  </div>
{/if}

<style>
  .tall .slab { padding-top: .8rem; }
  :global(.sctl > input.num) { flex: 0 0 9rem; min-width: 0; }
  textarea { min-height: 5rem; }
  .sctl > .swatch { flex: 0 0 3rem; min-width: 0; padding: .2rem; cursor: pointer; }
  .shint.bad { color: var(--bad); font-weight: 600; }
  /* a clause band: a full-width section of the form with its own sub-rows */
  .band { border: 1px solid var(--rule); border-top: none; padding: .55rem .7rem .7rem; }
  :global(.srows) > .band:first-child { border-top: none; }
  .bandhead { display: flex; flex-direction: column; gap: .15rem; margin-bottom: .55rem; }
  .slab-in { font-weight: 500; color: var(--text-2); }
  .slab-in i { font-style: normal; margin-right: .35rem; color: var(--faint); font-weight: 400; }
  .bandhead small { color: var(--muted); font-size: .93rem; }
  .none { margin: 0 0 .5rem; color: var(--muted); }
  .preview { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .25rem; max-height: 18rem; overflow: auto; }
  .preview li { padding: .2rem .45rem; border-left: 3px solid transparent; color: var(--muted); font-size: .85rem; overflow-wrap: anywhere; }
  .preview li.on { border-left-color: var(--accent); color: var(--text); }
  .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .7rem; }
  .sub { position: relative; border-left: 2px solid var(--line); padding-left: .6rem; }
  .subhead { display: flex; align-items: center; justify-content: space-between; gap: .5rem; margin-bottom: .3rem; }
  .subno { font-weight: 500; color: var(--text-2); }
  .tools { display: flex; gap: .1rem; }
  .tools button { padding: .2rem .45rem; color: var(--muted); }
  .tools .x:hover:not(:disabled) { color: var(--bad); background: var(--bad-soft); }
  .add { margin-top: .6rem; }
</style>
