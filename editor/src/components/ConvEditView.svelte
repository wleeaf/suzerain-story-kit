<script lang="ts">
  // A game conversation as a script, with the edits attached to its lines. Pick the conversation, click a line or an
  // option, then what to do with it; each edit is an entry below the script, edited with the usual blocks, rules and
  // changes. "After your edits" shows the script as the game will run it.
  import { modCharacters } from '../lib/ids.ts';
  import BlockList from './BlockList.svelte';
  import SectionList from './SectionList.svelte';
  import RuleEditor from './RuleEditor.svelte';
  import ChangeEditor from './ChangeEditor.svelte';
  import Typeahead from './Typeahead.svelte';
  import { app, dxFor } from '../lib/state.svelte.ts';
  import { graphOf } from '../lib/sync.svelte.ts';
  import type { GameLines, Item } from '../lib/model.ts';
  import { dxConversation, dxFits, dxFp, dxGraph, dxNodes, PROLOGUES_FORMAT, type DxNode } from '../lib/dialogue.ts';
  import { stampFormat } from '../lib/gameindex.ts';
  import { scriptRows, type Row } from '../lib/script.ts';
  import { describeCondition, describeChanges, ACTIONS, CUES } from '../lib/rules.ts';
  import { friendly } from '../lib/vars.svelte.ts';
  import { menusOf, stageCalls } from '../lib/edits.ts';
  import { actionsFor, editLabel, kindOfNode, newEdit, STAGE_OPS, type ConvEdit, type ConvEditOp } from '../lib/types/convedit.ts';

  let { item = $bindable() }: { item: Item } = $props();
  const uid = $props.id();
  const storyName = $derived(app.index?.storypacks.find(p => p.NameInDatabase === app.mod.pack)?.DisplayName ?? 'the story');
  const dx = $derived(dxFor(app.mod.pack));
  const conv = $derived(dxConversation(dx, item.conversation));
  const KIND_NAME: Record<string, string> = { narration: 'Narration', epilogue: 'The story’s epilogue', prologue: 'The story’s prologue' };
  const convOptions = $derived((dx?.conversations ?? []).filter(c => c.root).map(c => ({ value: c.name, label: c.title || c.name,
    detail: c.kind === 'prologue' || c.kind === 'epilogue' ? KIND_NAME[c.kind] : `${KIND_NAME[c.kind] ?? 'Conversation'} · ${c.name}${c.subtitle ? ' · ' + c.subtitle : ''}` })));
  /** An index written before Story Kit 0.3.0 doesn't list the prologues. */
  const noPrologues = $derived(!!dx && stampFormat(dx.stamp) < PROLOGUES_FORMAT && !dx.conversations.some(c => c.kind === 'prologue'));
  let view = $state<'game' | 'after'>('game');
  const gameGraph = $derived(dx && conv?.root ? dxGraph(dx, conv) : null);
  const afterGraph = $derived(graphOf(`edit:${item.key}`) ?? null);
  const graph = $derived(view === 'after' && afterGraph ? afterGraph : gameGraph);
  const rows = $derived(graph ? scriptRows(graph, 4000, true) : []);
  let count = $state(250);
  let find = $state('');
  const matching = $derived.by(() => {
    const q = find.trim().toLowerCase();
    const all = rows.map((r, i) => ({ r, i }));
    return q ? all.filter(({ r }) => (r.text ?? '').toLowerCase().includes(q) || (r.menu ?? '').toLowerCase().includes(q)) : all;
  });
  const visible = $derived(matching.slice(0, count));
  const names = $derived(new Map([...(app.index?.entities.CharacterData ?? []), ...modCharacters(app.mod)].map(c => [c.id, c.player ? 'You' : (c.title || c.name)])));
  const nodes = $derived(dx && conv?.root ? dxNodes(dx, conv.root) : null);
  const editsAt = $derived.by(() => {
    const m = new Map<string, number[]>();
    (item.edits as ConvEdit[]).forEach((e, i) => m.set(e.anchor, [...(m.get(e.anchor) ?? []), i + 1]));
    return m;
  });
  /** Row index of a node, and the number of the first line at or after it ("continues at line 12"). */
  const rowIndex = $derived(new Map(rows.map((r, i) => [r.id, i] as [string, number]).filter(([id]) => !!id)));
  function lineNo(id?: string): number | undefined {
    const i = id ? rowIndex.get(id) : undefined;
    if (i === undefined) return undefined;
    for (let j = i; j < rows.length; j++) if (rows[j].no) return rows[j].no;
  }
  let selected = $state('');
  /** A line being picked in the game's script: for an edit's "continue to", "also after", or a "Continue at" step.
   *  `anywhere`: any node of the conversation (a jump's new target), not only one beside the edited node. */
  let picking = $state<{ edit: string; hint: string; done: (id: string, expect: string) => void; anywhere?: boolean } | null>(null);
  function pick(e: ConvEdit, hint: string, done: (id: string, expect: string) => void, anywhere = false) {
    picking = { edit: e.id, hint, done, anywhere }; view = 'game'; note = '';
  }
  /** "Continue at" a line of the game, for the steps an edit adds. */
  const gameLines = (e: ConvEdit): GameLines => ({
    pick: done => pick(e, 'Click the line of the game the steps should continue at.', done),
    label: id => nodes?.get(id)?.k === 'if' ? `what follows “Only if ${short(rule(nodes.get(id)!.x ?? ''))}” (line ${lineNo(id) ?? '?'})` : `Line ${lineNo(id) ?? '?'}: “${short(nodes?.get(id)?.m || nodes?.get(id)?.t)}”`,
  });
  /** Whether only options follow a line (so an option can be added to the menu after it); a hub between them is passed. */
  const menuAfter = (r: Row) => {
    let i = rows.indexOf(r) + 1;
    while (rows[i]?.kind === 'hub' && rows[i].depth === r.depth) i++;
    return rows[i]?.kind === 'menu' && rows[i].depth === r.depth;
  };
  /** The kind of edit anchor a row's node is (the game's own nodes only). */
  const kindOfRow = (r: Row) => { const n = r.id ? nodes?.get(r.id) : undefined; return n ? kindOfNode(n) : null; };
  const actsOf = (r: Row) => { const n = nodes?.get(r.id); const k = kindOfRow(r); return n && k ? actionsFor(k, menuAfter(r), n.o[0]?.length ?? 0) : []; };
  /** A node of the game in a few words, for a way on to pick or a jump's target. */
  function nodeLabel(id: string): string {
    const n = nodes?.get(id);
    if (!n) return `a node no longer in the game (${id})`;
    const at = lineNo(id);
    switch (n.k) {
      case 'line': return `Line ${at ?? '?'}: “${short(n.r ? n.m || n.t : n.t || n.m)}”`;
      case 'if': return `Only if ${short(rule(n.x ?? ''))}${at ? ` (before line ${at})` : ''}`;
      case 'do': return `Changes: ${short(changes(n.x ?? ''))}${at ? ` (before line ${at})` : ''}`;
      case 'hub': case 'link': return `A ${n.k === 'hub' ? 'hub' : 'link'}${n.n ? ` “${n.n}”` : ''}${at ? ` (before line ${at})` : ''}`;
      case 'jump': return `A jump${at ? ` (before line ${at})` : ''}`;
      default: return `The part “${n.n || id}”${at ? ` (line ${at} on)` : ''}`;
    }
  }
  /** The ways on of an edit's node, on the pin it names. */
  const waysOf = (e: ConvEdit) => nodes?.get(e.anchor)?.o[e.anchorKind === 'condition' ? e.pin : 0] ?? [];
  let open = $state<Record<string, boolean>>({});
  let note = $state('');

  /** Words of a line, searched in every conversation of the story: for a writer who remembers a line but not its scene. */
  let lineQuery = $state('');
  const lineHits = $derived.by(() => {
    const q = lineQuery.trim().toLowerCase();
    if (!dx || q.length < 3) return [];
    const byRoot = new Map(dx.conversations.filter(c => c.root).map(c => [c.root, c]));
    const out: { conv: string; title: string; id: string; text: string }[] = [];
    for (const d of dx.dialogues) {
      const c = byRoot.get(d.root);
      if (!c) continue;
      for (const n of d.nodes) {
        if (n.k !== 'line') continue;
        const t = n.t || n.m || '';
        if (!t.toLowerCase().includes(q) && !(n.m ?? '').toLowerCase().includes(q)) continue;
        out.push({ conv: c.name, title: c.title || c.name, id: n.id, text: short(t) });
        if (out.length >= 30) return out;
      }
    }
    return out;
  });
  function openLine(h: { conv: string; id: string }) {
    if (h.conv !== item.conversation && !setConversation(h.conv)) return;
    lineQuery = '';
    queueMicrotask(() => showLine(h.id));
  }

  function setConversation(name: string): boolean {
    if (name === item.conversation) return true;
    if (item.edits.length && !confirm('Pick another conversation? Your edits are attached to lines of this one and are removed.')) return false;
    item.conversation = name;
    item.edits = [];
    selected = ''; count = 250;
    if (item.autoKey !== false && dxConversation(dx, name)) item.title = `Changes to ${dxConversation(dx, name)!.title || name}`;
    return true;
  }
  function clickRow(r: Row) {
    if (!r.id) return;
    if (picking) {
      const e = (item.edits as ConvEdit[]).find(x => x.id === picking!.edit);
      const a = e && gameGraph?.nodes[e.anchor], t = gameGraph?.nodes[r.id];
      if (!e || !a || !t || !nodes?.get(r.id)) { note = 'Pick a line of the game’s own script.'; return; }
      if (!picking.anywhere && a.Parent !== t.Parent) { note = 'That line is in another part of the conversation. Pick a line in the same part as the one you edit.'; return; }
      if (r.id === e.anchor) { note = 'Pick another line than the one you edit.'; return; }
      picking.done(r.id, nodes.get(r.id)!.f); picking = null; note = '';
      return;
    }
    selected = selected === r.id ? '' : r.id;
  }
  function act(op: ConvEditOp, r: Row) {
    const n = nodes?.get(r.id);
    if (!n) { note = 'Edits can only be attached to the game’s own lines. Switch to “The game’s script”.'; return; }
    // An edit of the stage directions carries the fingerprint with them (dialogue format 11), even from an older index.
    const e = newEdit(op, r.id, STAGE_OPS.includes(op) ? dxFp(n) : n.f, kindOfNode(n));
    if (e.body[0]?.t === 'line') e.body[0].speaker = '';
    // Changing a line's stage directions starts from the game's; taking one out starts with the only one there is.
    if (op === 'stage') e.code = stageCalls(n.sd).map(c => c + ';').join('\n');
    if (op === 'unstage') { const calls = stageCalls(n.sd); e.from = calls.length === 1 ? calls[0] : ''; }
    // Changing the game's rule or changes starts from what the game has; a jump or a single way on is the one changed.
    if (op === 'code') { if (n.k === 'if') e.rule = n.x ?? ''; else e.code = n.x ?? ''; }
    if (op === 'retarget' || op === 'unlink') e.from = n.k === 'jump' ? n.j ?? '' : (n.o[0]?.length === 1 ? n.o[0][0] : '');
    item.edits.push(e);
    open[e.id] = true;
    selected = '';
    queueMicrotask(() => document.getElementById(`edit-${e.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }
  function remove(i: number) {
    if (!confirm('Remove this edit?')) return;
    item.edits.splice(i, 1);
  }
  function showLine(id: string) {
    view = 'game'; find = '';
    const i = rows.findIndex(r => r.id === id);
    if (i >= count) count = i + 50;
    selected = id;
    queueMicrotask(() => document.getElementById(`row-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }
  /** Is the game's line still as it was when the edit was written? */
  const status = (e: ConvEdit) => {
    const n = nodes?.get(e.anchor);
    return !nodes ? 'unknown' : !n ? 'gone' : !dxFits(n, e.expect) ? 'changed' : e.target && !dxFits(nodes.get(e.target), e.targetExpect) ? 'target'
      : e.also.some(a => !dxFits(nodes.get(a.id), a.expect)) ? 'also'
      : e.op === 'unstage' && e.from && !stageCalls(n.sd).some(c => c.replace(/\s+/g, '') === e.from.replace(/\s+/g, '')) ? 'nostage'
      : e.from && (e.op === 'retarget' || e.op === 'unlink') && (n.k === 'jump' ? n.j !== e.from : !waysOf(e).includes(e.from)) ? 'from' : 'ok';
  };
  function stillFits(e: ConvEdit) {
    const n = nodes?.get(e.anchor);
    if (n) e.expect = STAGE_OPS.includes(e.op) ? dxFp(n) : n.f;
    if (e.target && nodes?.get(e.target)) e.targetExpect = nodes.get(e.target)!.f;
    for (const a of e.also) if (nodes?.get(a.id)) a.expect = nodes.get(a.id)!.f;
  }
  const rule = (src: string) => describeCondition(src, friendly);
  const changes = (src: string) => {
    const r = describeChanges(src, c => c.act ? `${ACTIONS.find(a => a.id === c.act)?.label ?? CUES.find(a => a.id === c.act)?.label ?? c.act}${c.v ? ` “${c.v}”` : ''}` : `${friendly(c.v)} ${c.op === 'set' ? '→' : c.op === 'add' ? '+' : '−'} ${c.val.replace(/^"|"$/g, '')}`, friendly);
    if (!r) return src.trim().replace(/\s*\n\s*/g, ' ');
    return r.join('; ');
  };
  const short = (t?: string) => { const s = (t ?? '').replace(/\s+/g, ' ').trim(); return s.length > 80 ? s.slice(0, 78) + '…' : s; };
  /** The game writes spoken lines with their quotation marks; descriptions have none. */
  const quoted = (t?: string) => /^\s*["“”«'‘]/.test(t ?? '');
  const quote = (t: string) => (quoted(t) ? t : `“${t}”`);
  const anchorText = (e: ConvEdit) => { const n = nodes?.get(e.anchor); return !n ? 'a line that is no longer in the game' : n.k === 'line' ? quote(short(n.m || n.t)) : nodeLabel(e.anchor); };
</script>

<div class="band ce">
  {#if !dx}
    <div class="callout warn"><b>The dialogue index isn’t connected.</b> The editor needs it to show the game’s conversations. Start the game once with the runtime, then connect it on the <a href="#/setup">Set up</a> page (step 3).</div>
  {:else}
    <div class="srow">
      <span class="slab"><i aria-hidden="true">2.</i>Conversation</span>
      <div class="sctl"><div class="grow"><Typeahead value={item.conversation} options={convOptions} placeholder="Search the game’s conversations by title or name" onpick={o => setConversation(o.value)} /></div>
        <small class="shint">{conv ? `${conv.kind === 'narration' ? 'A narration' : conv.kind === 'prologue' ? 'The prologue' : conv.kind === 'epilogue' ? 'The epilogue' : 'A conversation'} of the game, ${rows.filter(r => r.no).length} lines and options.` : 'Pick the conversation to edit, by its title as the map shows it.'}</small>
        {#if noPrologues}<small class="shint">The prologue isn’t listed: your dialogue index was written by an older Story Kit. Start the game once with Story Kit 0.3.0, then connect the index again on the <a href="#/setup">Set up</a> page.</small>{/if}</div>
    </div>
    <div class="srow">
      <label class="slab" for="{uid}-line">Or find a line</label>
      <div class="sctl"><input id="{uid}-line" type="search" bind:value={lineQuery} placeholder="Words from the line, e.g. a word in a sentence you remember" />
        <small class="shint">Remember a line but not its conversation? Type a few of its words: every conversation of {storyName} is searched.</small>
        {#if lineQuery.trim().length >= 3}
          {#if lineHits.length}
            <ul class="hits" aria-label="Lines found">
              {#each lineHits as h (h.id)}<li><button class="ghost hit" onclick={() => openLine(h)}><b>{h.title}</b><span>{quote(h.text)}</span></button></li>{/each}
            </ul>
            {#if lineHits.length >= 30}<small class="shint">The first 30 lines found. Type more words to narrow it down.</small>{/if}
          {:else}<p class="none">No line of {storyName} has these words. Check the spelling, or try fewer words.</p>{/if}
        {/if}
      </div>
    </div>

    {#if conv && graph}
      <div class="bar">
        <div class="seg" role="group" aria-label="Script">
          <button class:sel={view === 'game'} aria-pressed={view === 'game'} onclick={() => (view = 'game')}>The game’s script</button>
          <button class:sel={view === 'after'} aria-pressed={view === 'after'} disabled={!afterGraph} onclick={() => (view = 'after')}>After your edits</button>
        </div>
        <label class="find"><span class="vh">Find a line</span><input type="search" bind:value={find} placeholder="Find a line…" /></label>
      </div>
      {#if picking}<p class="pickhint">{picking.hint} <button class="small ghost" onclick={() => { picking = null; note = ''; }}>Cancel</button></p>{/if}
      {#if note}<p class="note">{note}</p>{/if}
      <ol class="script" class:picking={!!picking} aria-label="Script of {conv.title}">
        {#each visible as { r, i } (i)}
          {@const marks = r.id ? editsAt.get(r.id) : undefined}
          <li id={r.id ? `row-${r.id}` : undefined} class="row k-{r.kind}" class:sel={selected === r.id && !!r.id} class:edited={r.edit !== undefined || !!marks} style="--d:{Math.min(r.depth, 14)}">
            {#if r.kind === 'line' || r.kind === 'option'}
              <button class="line" onclick={() => clickRow(r)} aria-expanded={selected === r.id}>
                <span class="no">{r.no}</span>
                <span class="who">{r.kind === 'option' ? '▸ You' : names.get(r.speaker ?? '') ?? '—'}</span>
                <span class="said" class:q={!quoted(r.menu ? '' : r.text)}>{#if r.menu}<b class="btn-text">[{r.menu}]</b> {/if}{r.text}{#if r.stage}<i class="stage"> ({r.stage})</i>{/if}</span>
                {#if marks}<span class="mark" title="Edits attached here">✎ {marks.join(', ')}</span>{:else if r.edit !== undefined}<span class="mark new" title="From edit {r.edit + 1}">edit {r.edit + 1}</span>{/if}
                {#if r.exit}<span class="endmark">ends</span>{/if}
              </button>
              {#if selected === r.id && !picking}
                <div class="acts" role="group" aria-label="What to do with this line">
                  {#each actionsFor(r.kind, menuAfter(r), 1, !!r.stage) as op}<button class="small" onclick={() => act(op, r)}>{editLabel(op, r.kind)}</button>{/each}
                  {#if r.stage}<small class="acthint">Stage directions: {stageCalls(r.stage).join(' · ')}. They run when the line shows (who joins and leaves, music, sounds, achievements).</small>{/if}
                  {#if r.kind === 'line' && !menuAfter(r)}<small class="acthint">To give the player a new answer in one of the game’s menus, click one of its answers (▸ You) or the line just before it. To start a new choice here, use <b>Add lines after this</b>, then <b>Add a choice</b>.</small>{/if}
                </div>
              {/if}
            {:else if r.kind === 'menu'}<span class="meta">Menu</span>
            {:else if r.kind === 'if' && r.id && nodes?.get(r.id)}
              <button class="line meta-line" onclick={() => clickRow(r)} aria-expanded={selected === r.id}><span class="meta">Only if {rule(r.code ?? '')}</span>{#if marks}<span class="mark" title="Edits attached here">✎ {marks.join(', ')}</span>{/if}</button>
              {#if selected === r.id && !picking}<div class="acts" role="group" aria-label="What to do with this condition">{#each actsOf(r) as op}<button class="small" onclick={() => act(op, r)}>{editLabel(op, 'condition')}</button>{/each}</div>{/if}
            {:else if r.kind === 'if'}<span class="meta">Only if {rule(r.code ?? '')}{#if r.edit !== undefined} <span class="mark new">edit {r.edit + 1}</span>{/if}</span>
            {:else if r.kind === 'else'}<span class="meta">Otherwise</span>
            {:else if (r.kind === 'do' || r.kind === 'end' || r.kind === 'hub' || r.kind === 'scene' || r.kind === 'goto') && r.id && nodes?.get(r.id)}
              {@const k = kindOfRow(r)}
              <button class="line meta-line" onclick={() => clickRow(r)} aria-expanded={selected === r.id}>
                <span class="meta" class:chg={r.kind === 'do'} class:plumb={r.kind === 'hub' || r.kind === 'goto'}>{#if r.kind === 'do'}{changes(r.code ?? '')}{:else if r.kind === 'end'}The conversation ends.{:else if r.kind === 'hub'}{r.text ? `Hub “${r.text}”` : nodes.get(r.id)?.k === 'link' ? 'Link' : 'Hub'}{(r.ways ?? 0) > 1 ? `, ${r.ways} ways on` : ''}{:else if r.kind === 'scene'}Scene{r.text ? `: ${r.text}` : ''}{:else}Jumps to {r.target && nodes.get(r.target) ? nodeLabel(r.target) : 'another part of the game'}{/if}</span>{#if marks}<span class="mark" title="Edits attached here">✎ {marks.join(', ')}</span>{:else if r.edit !== undefined}<span class="mark new">edit {r.edit + 1}</span>{/if}</button>
              {#if selected === r.id && !picking}<div class="acts" role="group" aria-label="What to do with this step">{#each actsOf(r) as op}<button class="small" onclick={() => act(op, r)}>{editLabel(op, k ?? 'step')}</button>{/each}</div>{/if}
            {:else if r.kind === 'do'}<span class="meta chg">{changes(r.code ?? '')}{#if r.edit !== undefined} <span class="mark new">edit {r.edit + 1}</span>{/if}</span>
            {:else if r.kind === 'end'}<span class="meta">The conversation ends.</span>
            {:else if r.kind === 'scene'}<span class="meta">Scene{r.text ? `: ${r.text}` : ''}{#if r.edit !== undefined} <span class="mark new">edit {r.edit + 1}</span>{/if}</span>
            {:else if r.kind === 'goto'}<span class="meta">{r.text ? `Goes on in ${r.text}.` : lineNo(r.target) ? `Continues at line ${lineNo(r.target)}.` : 'Continues further up.'}</span>
            {:else if r.kind === 'hub'}<span class="meta plumb">{r.text ? `Hub “${r.text}”` : 'Hub'}{#if r.edit !== undefined} <span class="mark new">edit {r.edit + 1}</span>{/if}</span>
            {:else if r.kind === 'more'}<span class="meta">The script goes on.</span>{/if}
          </li>
        {/each}
      </ol>
      {#if matching.length > count}<button class="small more" onclick={() => (count += 250)}>{find.trim() ? `Show more matching rows (${matching.length - count} left)` : `Show more of the script (${rows.length - count} rows left)`}</button>{/if}
    {/if}
  {/if}

  <h4 class="edits-h">Your edits</h4>
  {#if item.edits.length === 0}<p class="none">None yet. Click a line or an option above, then what to do with it.</p>{/if}
  <ol class="edits">
    {#each item.edits as ConvEdit[] as e, i (e.id)}
      {@const st = status(e)}
      <li class="edit" id="edit-{e.id}">
        <div class="ehead">
          <button class="ghost etitle" onclick={() => (open[e.id] = !open[e.id])} aria-expanded={!!open[e.id]}>
            <span class="en">Edit {i + 1}</span> {editLabel(e.op, e.anchorKind)} <span class="at">at {anchorText(e)}</span>
          </button>
          <span class="tools">
            <button class="ghost small" onclick={() => showLine(e.anchor)}>Show in script</button>
            <button class="ghost small x" title="Remove" aria-label="Remove edit {i + 1}" onclick={() => remove(i)}>✕</button>
          </span>
        </div>
        {#if st === 'changed' || st === 'target' || st === 'also'}
          <div class="callout bad small">The game changed {st === 'target' ? 'the line it continues to' : st === 'also' ? 'a line whose menu the option joins' : 'this line'} since you wrote the edit, so the game would skip it. Read it again in the script. <button class="small" onclick={() => stillFits(e)}>It still fits</button></div>
        {:else if st === 'from'}
          <div class="callout bad small">The game no longer leads from here to {nodeLabel(e.from)}, so the game would skip this edit. Pick the way on again below.</div>
        {:else if st === 'nostage'}
          <div class="callout bad small">The line no longer has the stage direction {e.from}, so the game would skip this edit. Pick it again below.</div>
        {:else if st === 'gone'}
          <div class="callout bad small">This line is no longer in the game. Remove the edit, or attach a new one to another line.</div>
        {/if}
        {#if open[e.id]}
          <div class="ebody srows">
            {#if (e.op === 'after' || e.op === 'changes' || e.op === 'menuoption' || e.op === 'retarget' || e.op === 'link' || e.op === 'unlink') && e.anchorKind === 'condition'}
              <label class="srow"><span class="slab">Where</span><div class="sctl"><select bind:value={e.pin} onchange={() => { if (e.op !== 'link') e.from = waysOf(e).length === 1 ? waysOf(e)[0] : ''; }}><option value={0}>where the condition holds</option><option value={1}>where it doesn’t hold</option></select></div></label>
            {/if}
            {#if e.op === 'code' || e.op === 'alsoif' || e.op === 'either'}
              {#if e.anchorKind === 'condition'}
                <div class="srow"><span class="slab">{e.op === 'code' ? 'The rule' : e.op === 'alsoif' ? 'Also only if' : 'Or if'}</span><div class="sctl"><div class="grow"><RuleEditor bind:value={e.rule} empty="Pick a rule" /></div>
                  <small class="shint">{e.op === 'code' ? 'It replaces the game’s rule.' : e.op === 'alsoif' ? `The game’s rule (“${short(rule(nodes?.get(e.anchor)?.x ?? ''))}”) must hold, and this one too.` : `It holds when the game’s rule (“${short(rule(nodes?.get(e.anchor)?.x ?? ''))}”) does, or when this one does.`}</small></div></div>
              {:else}
                <div class="srow"><span class="slab">Changes</span><div class="sctl"><div class="grow"><ChangeEditor bind:value={e.code} empty="Pick a change" /></div><small class="shint">They replace the game’s changes here.</small></div></div>
              {/if}
            {:else if e.op === 'alsodo'}
              <div class="srow"><span class="slab">Also do</span><div class="sctl"><div class="grow"><ChangeEditor bind:value={e.code} empty="Pick a change" /></div><small class="shint">Run right after the game’s changes here ({short(changes(nodes?.get(e.anchor)?.x ?? ''))}).</small></div></div>
            {:else if e.op === 'remove'}
              {#if e.anchorKind === 'condition'}
                <label class="srow"><span class="slab">From now on</span><div class="sctl"><select bind:value={e.pin}><option value={0}>always go on as if the rule held</option><option value={1}>always go on as if it didn’t</option></select>
                  <small class="shint">The game’s rule (“{short(rule(nodes?.get(e.anchor)?.x ?? ''))}”) is no longer checked.</small></div></label>
              {:else}<p class="shint">The game’s changes here ({short(changes(nodes?.get(e.anchor)?.x ?? ''))}) no longer happen; the conversation goes on as before.</p>{/if}
            {:else if e.op === 'stage' || e.op === 'alsostage'}
              {@const now = stageCalls(nodes?.get(e.anchor)?.sd)}
              <div class="srow"><span class="slab">{e.op === 'stage' ? 'Stage directions' : 'Also, when it shows'}</span><div class="sctl"><div class="grow"><ChangeEditor bind:value={e.code} empty={e.op === 'stage' ? 'None' : 'Pick a stage direction'} /></div>
                <small class="shint">{e.op === 'stage' ? 'They replace the line’s stage directions' : 'Run when the line shows, after the line’s own stage directions'}{now.length ? ` (the game has: ${now.join(' · ')})` : ' (the game has none)'}. Only calls belong here: who joins or leaves (AddConversant, RemoveConversant), music, sounds, achievements. {e.op === 'stage' ? 'Leave it empty to take them all out.' : ''}</small></div></div>
            {:else if e.op === 'unstage'}
              {@const now = stageCalls(nodes?.get(e.anchor)?.sd)}
              <label class="srow"><span class="slab">Take out</span><div class="sctl"><select bind:value={e.from}><option value="">Pick one</option>{#each now as c (c)}<option value={c}>{c}</option>{/each}</select>
                <small class="shint">The line’s other stage directions stay.</small></div></label>
            {:else if e.op === 'retarget' || e.op === 'link' || e.op === 'unlink'}
              {#if e.anchorKind === 'jump'}
                <div class="srow"><span class="slab">Jumps now to</span><div class="sctl"><span class="target">{e.from ? nodeLabel(e.from) : 'nowhere'}</span></div></div>
              {:else if e.op !== 'link'}
                <label class="srow"><span class="slab">Way on</span><div class="sctl"><select bind:value={e.from}><option value="">Pick one</option>{#each waysOf(e) as w (w)}<option value={w}>{nodeLabel(w)}</option>{/each}</select>
                  <small class="shint">{e.op === 'unlink' ? 'This way on is taken out; the others stay.' : 'This way on goes to the line you pick instead.'}</small></div></label>
              {/if}
              {#if e.op !== 'unlink'}
                <div class="srow"><span class="slab">{e.anchorKind === 'jump' ? 'Jump to' : e.op === 'link' ? 'Also leads to' : 'Leads to instead'}</span><div class="sctl"><span class="target">{e.target ? nodeLabel(e.target) : 'Nothing picked'}</span>
                  <button class="small" onclick={() => pick(e, e.anchorKind === 'jump' ? 'Click the place in the conversation the jump should go to.' : 'Click the line (or other step) it should lead to.', (id, f) => { e.target = id; e.targetExpect = f; }, e.anchorKind === 'jump')}>{e.anchorKind === 'jump' ? 'Pick the place' : 'Pick the line'}</button></div></div>
              {/if}
            {:else if e.op === 'after' || e.op === 'scene' || e.op === 'before'}
              <div class="blocks"><BlockList bind:blocks={e.body} sections={e.sections} game={gameLines(e)} /></div>
            {:else if e.op === 'option' || e.op === 'menuoption'}
              {#if e.op === 'menuoption'}
                <div class="srow"><span class="slab">Also after</span><div class="sctl">
                  {#each e.also as a, ai (a.id)}<span class="target">Line {lineNo(a.id) ?? '?'}: “{short(nodes?.get(a.id)?.m || nodes?.get(a.id)?.t)}” <button class="ghost small" aria-label="Remove" onclick={() => e.also.splice(ai, 1)}>✕</button></span>{/each}
                  <button class="small" onclick={() => pick(e, 'Click another line whose menu gets the same option.', (id, f) => { if (id !== e.anchor && !e.also.some(a => a.id === id)) e.also.push({ id, expect: f }); })}>Add another line</button>
                  <small class="shint">The option is added to the menu after each of these lines as well (one option, written once).</small></div></div>
              {:else if gameGraph && menusOf(gameGraph, e.anchor).length > 1}
                {@const ms = menusOf(gameGraph, e.anchor)}
                <p class="shint">This answer is in {ms.length} of the game’s menus, one for each way the conversation can get here (after {ms.map(m => `line ${lineNo(m.id) ?? '?'}`).join(' and ')}). The new option is added to all of them.</p>
              {/if}
              <label class="srow"><span class="slab">Button text</span><div class="sctl"><input bind:value={e.option.menu} placeholder="What the option says on its button" /></div></label>
              <label class="srow"><span class="slab">You then say</span><div class="sctl"><input bind:value={e.option.text} placeholder="Optional; the button text when empty" /></div></label>
              <div class="srow"><span class="slab">Only if</span><div class="sctl"><div class="grow"><RuleEditor bind:value={e.option.cond} empty="Always offered" /></div></div></div>
              <div class="srow"><span class="slab">When picked</span><div class="sctl"><div class="grow"><ChangeEditor bind:value={e.option.effects} empty="Nothing changes" /></div></div></div>
              <label class="srow"><span class="slab">Only once</span><div class="sctl"><select bind:value={() => e.option.once ? 'yes' : 'no', v => (e.option.once = v === 'yes')}><option value="no">no</option><option value="yes">yes, hidden after it is picked</option></select></div></label>
              <div class="blocks"><p class="sub">What follows when it is picked</p><BlockList bind:blocks={e.option.body} sections={e.sections} game={gameLines(e)} /></div>
            {:else if e.op === 'only'}
              <div class="srow"><span class="slab">Show only if</span><div class="sctl"><div class="grow"><RuleEditor bind:value={e.rule} empty="Pick a rule" /></div>
                <small class="shint">{e.anchorKind === 'option' ? 'Otherwise the option isn’t offered.' : 'Otherwise the conversation skips the line and goes on.'}</small></div></div>
            {:else if e.op === 'hide'}
              <div class="srow"><span class="slab">Hide only if</span><div class="sctl"><div class="grow"><RuleEditor bind:value={e.rule} empty="Always hidden" /></div>
                <small class="shint">{e.anchorKind === 'option' ? 'A hidden option isn’t offered.' : 'A hidden line is skipped; the conversation goes on after it.'}</small></div></div>
            {:else if e.op === 'text'}
              <label class="srow tall"><span class="slab">{e.anchorKind === 'option' ? 'You then say' : 'New text'}</span><div class="sctl"><textarea rows="3" bind:value={e.text} placeholder="Your text for the line"></textarea>
                <small class="shint">The game has {anchorText(e)} Write the whole line as it should read, with the quotation marks if it is spoken.</small></div></label>
              {#if e.anchorKind === 'option'}<label class="srow"><span class="slab">Button text</span><div class="sctl"><input bind:value={e.menu} placeholder="Optional: a new text for its button" /></div></label>{/if}
              <div class="srow"><span class="slab">Only if</span><div class="sctl"><div class="grow"><RuleEditor bind:value={e.rule} empty="Always" /></div><small class="shint">Otherwise the game’s own text is used.</small></div></div>
            {:else if e.op === 'changes'}
              <div class="srow"><span class="slab">Changes</span><div class="sctl"><div class="grow"><ChangeEditor bind:value={e.code} empty="Pick a change" /></div><small class="shint">Run right after this line.</small></div></div>
            {:else if e.op === 'goto'}
              <div class="srow"><span class="slab">Continue at</span><div class="sctl"><span class="target">{e.target ? `Line ${lineNo(e.target) ?? '?'}: “${short(nodes?.get(e.target)?.t)}”` : 'No line picked'}</span>
                <button class="small" onclick={() => pick(e, 'Click the line the conversation should continue at.', (id, f) => { e.target = id; e.targetExpect = f; })}>Pick the line</button></div></div>
              <div class="srow"><span class="slab">Only if</span><div class="sctl"><div class="grow"><RuleEditor bind:value={e.rule} empty="Always" /></div><small class="shint">Otherwise the conversation goes on as the game has it.</small></div></div>
            {/if}
            {#if e.op === 'after' || e.op === 'scene' || e.op === 'option' || e.op === 'menuoption' || e.op === 'before'}
              <div class="srow"><span class="slab">Then</span><div class="sctl">
                <select bind:value={e.then}>{#if e.op !== 'menuoption'}<option value="same">{e.op === 'before' ? 'go on at this line of the game' : 'go on as the game does'}</option>{/if}<option value="end">end the conversation</option>{#if e.op !== 'before'}<option value="goto">continue at another line</option>{/if}</select>
                {#if e.then === 'goto'}<span class="target">{e.target ? `Line ${lineNo(e.target) ?? '?'}` : 'No line picked'}</span><button class="small" onclick={() => pick(e, 'Click the line the conversation should continue at.', (id, f) => { e.target = id; e.targetExpect = f; })}>Pick the line</button>{/if}
              </div></div>
              <SectionList bind:sections={e.sections} lists={[e.body, e.option.body]} game={gameLines(e)} label="Shared sections of edit {i + 1}" />
            {/if}
          </div>
        {/if}
      </li>
    {/each}
  </ol>
</div>

<style>
  .ce { border-top: 1px solid var(--rule); }
  .bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .6rem; margin: .8rem 0 .5rem; }
  .seg { display: flex; gap: .2rem; }
  .seg button.sel { background: var(--form); color: var(--paper); }
  .find input { min-width: 14rem; }
  .pickhint, .note { margin: .3rem 0 .5rem; font-weight: 600; color: var(--red); }
  .script {
    list-style: none; margin: 0; padding: .6rem .4rem; max-height: 34rem; overflow: auto; background: var(--paper-cream) var(--grain);
    border: 1px solid var(--rule); font-family: var(--type); color: var(--typed); font-size: .93rem; line-height: 1.4;
  }
  .script.picking .line { cursor: crosshair; }
  .row { padding-left: calc(var(--d) * 1.1rem); }
  .line.meta-line { grid-template-columns: 1fr auto; }
  .line { all: unset; box-sizing: border-box; display: grid; grid-template-columns: 2.4rem 6.5rem 1fr auto auto; gap: .5rem; width: 100%; padding: .18rem .3rem; cursor: pointer; border-radius: 2px; }
  .line:hover { background: var(--hl); }
  .line:focus-visible { outline: 2px solid var(--focus); }
  .sel > .line { background: var(--hl-on); }
  .no { color: var(--faint); text-align: right; font-size: .8rem; padding-top: .1rem; }
  .who { font-weight: 700; text-transform: uppercase; font-size: .78rem; letter-spacing: .04em; padding-top: .12rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .k-option .who { color: var(--k-choice); }
  .said.q::before { content: "“"; color: var(--faint); } .said.q::after { content: "”"; color: var(--faint); }
  .btn-text { font-weight: 700; }
  .stage { color: var(--muted); }
  .meta { display: block; padding: .12rem .3rem .12rem 2.9rem; font: italic 400 .86rem/1.35 var(--body); color: var(--form); }
  .meta.chg { color: var(--k-set); }
  .meta.plumb { color: var(--faint); font-size: .8rem; }
  .k-menu .meta { font: 700 .82rem/1.4 var(--caps); font-style: normal; }
  .edited > .line, .edited > .meta { box-shadow: inset 3px 0 0 var(--red); }
  .mark { font: 700 .82rem/1.4 var(--caps); color: var(--on-fill); background: var(--red); padding: 0 .35rem; border-radius: 2px; align-self: start; white-space: nowrap; }
  .mark.new { background: var(--violet); }
  .endmark { font: 600 .82rem/1.4 var(--caps); color: var(--faint); align-self: start; }
  .acthint { flex-basis: 100%; color: var(--muted); font: 400 .84rem/1.35 var(--body); }
  .hits { list-style: none; margin: .4rem 0 0; padding: 0; max-height: 16rem; overflow: auto; border: 1px solid var(--rule); background: var(--paper-cream); }
  .hits li + li { border-top: 1px dashed var(--rule-2); }
  .hit { display: flex; flex-direction: column; align-items: flex-start; gap: .1rem; width: 100%; text-align: left; padding: .35rem .6rem; white-space: normal; }
  .hit b { font: 700 .82rem/1.2 var(--caps); color: var(--form); }
  .hit span { font: 400 .9rem/1.35 var(--type); color: var(--typed); }
  .acts { display: flex; flex-wrap: wrap; gap: .3rem; padding: .35rem .3rem .5rem 2.9rem; font-family: var(--body); }
  .more { margin-top: .5rem; }
  .edits-h { margin: 1.4rem 0 .5rem; font: 800 1.1rem/1 var(--display); color: var(--form-2); }
  .none { margin: 0 0 .5rem; color: var(--muted); font: italic 400 .95rem/1.4 var(--type); }
  .edits { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .7rem; }
  .edit { border-left: 4px solid var(--red); padding-left: .55rem; }
  .ehead { display: flex; align-items: center; justify-content: space-between; gap: .5rem; }
  /* a long line of the game wraps (two lines at most) instead of running under the tools */
  .etitle { flex: 1; min-width: 0; white-space: normal; text-align: left; padding: .2rem .3rem; font-weight: 600; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; }
  .en { font: 800 .95rem/1 var(--stencil); color: var(--red); margin-right: .3rem; }
  .at { color: var(--muted); font: 400 .9rem/1.3 var(--type); }
  .tools { display: flex; gap: .1rem; flex: none; }
  .tools .x:hover:not(:disabled) { color: var(--bad); background: var(--bad-soft); }
  .ebody { margin-top: .4rem; }
  .blocks { padding: .5rem 0; }
  .sub { margin: 0 0 .3rem; font: 700 .82rem/1.2 var(--caps); color: var(--form); }
  .target { font-family: var(--type); color: var(--typed); margin-right: .5rem; }
  .callout.small { padding: .45rem .6rem; font-size: .9rem; margin: .4rem 0; }
</style>
