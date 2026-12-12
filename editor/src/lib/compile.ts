// Compiles the authoring model into the game's own database records (the files the runtime merges).
import { type Block, type Mod, modSet } from './model.ts';
import { type GameIndex, packRoot, playerOf, charactersOf } from './gameindex.ts';
import { parse } from './expr.ts';

export interface Compiled {
  files: Record<string, { items: any[] }>;
  manifest: any;
  errors: string[];
  warnings: string[];
  /** Flow graph per conversation key, for the preview. */
  graphs: Record<string, FlowGraph>;
}
export interface FlowNode {
  Id: string; type: string; Parent: string; DisplayName?: string; Text?: string; MenuText?: string; Speaker?: string;
  Expression?: string; IsStartNode: boolean; IsExitNode: boolean; OutputPins: { NextNodeIds: string[] }[];
  Position: { x: number; y: number };
}
export interface FlowGraph { dialogueId: string; start: string; nodes: Record<string, FlowNode> }

// Deterministic ids: "0x" + 4 hex digits of the mod's seed + 12 hex digits hashed from a stable path.
function hash48(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).slice(0, 12).toUpperCase();
}

const COLORS: Record<string, { r: number; g: number; b: number }> = {
  FlowDialogueFragment: { r: 0.78, g: 0.89, b: 0.91 }, FlowCondition: { r: 1, g: 0.75, b: 0 },
  FlowInstruction: { r: 0.6, g: 0.8, b: 0.6 }, FlowHub: { r: 0, g: 0, b: 0 }, FlowDialogue: { r: 0.5, g: 0.39, b: 0.64 },
  FlowFragment: { r: 0.5, g: 0.5, b: 0.5 },
};

export function compile(mod: Mod, ix: GameIndex): Compiled {
  const errors: string[] = [], warnings: string[] = [];
  const files: Record<string, { items: any[] }> = {};
  const add = (file: string, item: any) => (files[file] ??= { items: [] }).items.push(item);
  const graphs: Record<string, FlowGraph> = {};
  const id = (path: string) => '0x' + mod.idSeed + hash48(mod.id + '/' + path);

  const root = packRoot(ix, mod.pack);
  if (!root) { errors.push(`The game index has no flow folder for ${mod.pack}.`); return { files, manifest: null, errors, warnings, graphs }; }
  const chars = charactersOf(ix, mod.pack);
  const charByName = new Map(chars.map(c => [c.name, c]));
  const player = playerOf(ix, mod.pack);
  const knownVars = new Set([...ix.variables.map(v => v.name), ...mod.variables.map(v => v.name)]);
  const fnArity = new Map(ix.luaFunctions.map(f => [f.name, f.params.length]));
  const keys = new Set<string>();
  const hidden: string[] = [];   // flags the editor makes for "only once" options
  const existing = new Set(Object.values(ix.entities).flat().map(e => e.name));

  const checkExpr = (where: string, src: string, kind: 'condition' | 'instruction') => {
    if (!src.trim()) return;
    try {
      const stmts = parse(src);
      if (kind === 'condition' && stmts.length > 1) warnings.push(`${where}: a condition should be one expression.`);
      const walk = (n: any) => {
        if (!n || typeof n !== 'object') return;
        if (n.n === 'var' && !knownVars.has(n.name)) warnings.push(`${where}: unknown variable ${n.name}.`);
        if (n.n === 'assign' && !knownVars.has(n.name)) warnings.push(`${where}: unknown variable ${n.name}.`);
        if (n.n === 'call' && !fnArity.has(n.fn)) warnings.push(`${where}: unknown function ${n.fn}().`);
        else if (n.n === 'call' && fnArity.get(n.fn)! > 0 && n.args.length !== fnArity.get(n.fn)) warnings.push(`${where}: ${n.fn}() takes ${fnArity.get(n.fn)} value(s), not ${n.args.length}.`);
        Object.values(n).forEach(v => Array.isArray(v) ? v.forEach(walk) : walk(v));
      };
      stmts.forEach(walk);
    } catch (e: any) { errors.push(`${where}: ${e.message}`); }
  };

  // Variables
  for (const v of mod.variables) {
    if (!/^[A-Za-z_]\w*\.[A-Za-z_]\w*$/.test(v.name)) errors.push(`Variable "${v.name}" must look like Set.Name.`);
    add('_Variables', { id: id('var/' + v.name).slice(2).toLowerCase(), name: v.name, type: v.type, enumName: '', value: v.value, description: v.description });
  }
  const sets = [...new Set(mod.variables.map(v => v.name.split('.')[0]))];

  // A folder for the mod under the pack's flow root.
  const folderId = id('folder');
  add('FlowFragmentData', node('FlowFragment', folderId, root.id, 0, 0, [[]], { DisplayName: mod.name, Text: '' }));

  mod.conversations.forEach((c, ci) => {
    const where = `Conversation ${c.key || '(no key)'}`;
    if (!/^[A-Za-z0-9_]+$/.test(c.key)) errors.push(`${where}: the key may only use letters, digits and _.`);
    if (keys.has(c.key)) errors.push(`${where}: two conversations share this key.`);
    if (existing.has(c.key)) errors.push(`${where}: the game already has something named ${c.key}.`);
    keys.add(c.key);
    if (!c.token) warnings.push(`${where}: no map token; it will not appear on the map.`);
    checkExpr(`${where} condition`, c.condition, 'condition');
    checkExpr(`${where} on begin`, c.onBegin, 'instruction');
    checkExpr(`${where} on end`, c.onEnd, 'instruction');

    const dlgId = id(`conv/${c.key}`);
    const nodes: Record<string, FlowNode> = {};
    let col = 0;
    const lanes = new Map<number, number>();
    const place = (depth: number) => { const lane = lanes.get(depth) ?? 0; lanes.set(depth, lane + 1); return { x: depth * 320, y: lane * 220 }; };
    const mk = (type: string, nid: string, pins: string[][], extra: any, depth: number): string => {
      const p = place(depth);
      nodes[nid] = { Id: nid, type, Parent: dlgId, IsStartNode: false, IsExitNode: false, OutputPins: pins.map(n => ({ NextNodeIds: n })), Position: p, ...extra };
      return nid;
    };

    const endId = mk('FlowInstruction', id(`conv/${c.key}/end`), [[]], { DisplayName: 'End();', Expression: 'End();\n' }, 60);
    nodes[endId].IsExitNode = true;

    // Continuation passing: compile a block list in front of `next` (entry ids), return this list's entry ids.
    const seq = (blocks: Block[], next: string[], depth: number, path: string): string[] => {
      let cur = next;
      for (let i = blocks.length - 1; i >= 0; i--) cur = one(blocks[i], cur, depth + i, `${path}/${blocks[i].id}`);
      return cur;
    };
    const one = (b: Block, next: string[], depth: number, path: string): string[] => {
      const w = `${where}`;
      switch (b.t) {
        case 'line': {
          const ch = charByName.get(b.speaker);
          if (!ch) errors.push(`${w}: a line has no speaker${b.speaker ? ` (unknown "${b.speaker}")` : ''}.`);
          if (!b.text.trim()) warnings.push(`${w}: an empty line.`);
          return [mk('FlowDialogueFragment', id(path), [next], { Text: b.text, MenuText: '', StageDirections: b.stage ?? '', Speaker: ch?.id ?? '' }, depth)];
        }
        case 'set':
          checkExpr(`${w} instruction`, b.code, 'instruction');
          return [mk('FlowInstruction', id(path), [next], { DisplayName: b.code.slice(0, 40), Expression: b.code }, depth)];
        case 'end':
          return [endId];
        case 'if': {
          checkExpr(`${w} if`, b.cond, 'condition');
          const yes = seq(b.then, next, depth + 1, path + '/then'), no = seq(b.else, next, depth + 1, path + '/else');
          return [mk('FlowCondition', id(path), [yes, no], { DisplayName: b.cond.slice(0, 40), Expression: b.cond }, depth)];
        }
        case 'choice': {
          if (b.options.length === 0) errors.push(`${w}: a choice with no options.`);
          if (!player) errors.push(`${w}: no player character found for ${mod.pack}.`);
          if (b.repeat && !b.options.some(o => o.leave)) errors.push(`${w}: a repeating menu needs an option that leaves it.`);
          const hub = b.repeat ? id(path + '/menu') : '';
          const entries: string[] = [];
          b.options.forEach(o => {
            const op = `${path}/${o.id}`;
            if (!o.menu.trim()) errors.push(`${w}: a choice option has no button text.`);
            checkExpr(`${w} option "${o.menu}" condition`, o.cond, 'condition');
            checkExpr(`${w} option "${o.menu}" effects`, o.effects, 'instruction');
            let cond = o.cond.trim(), effects = o.effects.trim();
            if (o.once) {
              const flag = `${modSet(mod)}.${c.key}_${hash48(op).slice(0, 6)}`;
              hidden.push(flag);
              cond = cond ? `(${cond}) && ${flag} == false` : `${flag} == false`;
              effects = `${flag} = true;${effects ? '\n' + effects : ''}`;
            }
            const back = b.repeat && !o.leave ? [hub] : next;
            let after = seq(o.body, back, depth + 2, op);
            if (effects) after = [mk('FlowInstruction', id(op + '/fx'), [after], { DisplayName: effects.slice(0, 40), Expression: effects }, depth + 1)];
            const frag = mk('FlowDialogueFragment', id(op), [after], { Text: o.text.trim() || o.menu, MenuText: o.menu, StageDirections: '', Speaker: player?.id ?? '' }, depth);
            entries.push(cond ? mk('FlowCondition', id(op + '/if'), [[frag], []], { DisplayName: cond.slice(0, 40), Expression: cond }, depth) : frag);
          });
          if (!b.repeat) return entries;
          mk('FlowHub', hub, [entries], { DisplayName: 'Menu' }, depth);
          return [hub];
        }
      }
    };

    if (c.body.length === 0) errors.push(`${where}: the conversation is empty.`);
    let start = seq(c.body, [endId], 1, `conv/${c.key}`);
    let startId = start[0];
    if (start.length !== 1) startId = mk('FlowHub', id(`conv/${c.key}/start`), [start], { DisplayName: 'Start' }, 0);
    nodes[startId].IsStartNode = true;

    graphs[c.key] = { dialogueId: dlgId, start: startId, nodes };
    add('FlowDialogueData', node('FlowDialogue', dlgId, folderId, 100 + ci * 400, 0, [[]], { DisplayName: c.key, Text: c.title }));
    for (const n of Object.values(nodes)) {
      const { type, ...rest } = n;
      add(type + 'Data', { ...rest, ZIndex: 0, Color: COLORS[type] ?? COLORS.FlowFragment, Size: { w: 225, h: 150 } });
    }
    add('ConversationData', {
      Id: id(`entity/${c.key}`), IsWIP: false, Notes: `Made with the mod kit editor (${mod.id})`, StoryPacks: [mod.pack], NameInDatabase: c.key,
      TagsProperties: { Tags: '' },
      ConversationProperties: { Title: c.title, Dialogue: `${root.name}/${mod.name}/${c.key}`, Subtitle: c.subtitle, IsOnStart: false, TypeString: c.type },
      AssignedTokenProperties: { AssignedToken: c.token },
      StoryFragmentProperties: { IsDone: false, StoryFragmentCondition: c.condition, OnStoryFragmentEndInstruction: c.onEnd, OnStoryFragmentBeginInstruction: c.onBegin },
      Path: `${root.name}/Conversations/${mod.name}`,
    });
    if (c.placement?.fragment) {
      (files['_GameFlow'] ??= { items: [] });
      let flow = files['_GameFlow'].items.find(i => i.StoryPack === mod.pack);
      if (!flow) { flow = { StoryPack: mod.pack, $patch: true, $steps: [] }; files['_GameFlow'].items.push(flow); }
      flow.$steps.push({ add: [c.key], [c.placement.mode]: c.placement.fragment });
    } else warnings.push(`${where}: not placed in any turn, so it will not come up in play.`);
  });

  for (const h of hidden) add('_Variables', { id: id('var/' + h).slice(2).toLowerCase(), name: h, type: 'Boolean', enumName: '', value: 'False', description: 'Made by the editor: an option was picked.' });
  if (hidden.length) sets.push(modSet(mod));

  // New variable sets must be saved with the story pack.
  const def = ix.storypacks.find(p => p.NameInDatabase === mod.pack);
  const newSets = [...new Set(sets)].filter(s => !def?.VariableSets.includes(s) && !ix.variables.some(v => v.name.startsWith(s + '.')));
  if (newSets.length && def) add('_StoryPacks', { NameInDatabase: mod.pack, $patch: true, $append: { VariableSets: newSets } });

  const manifest = { id: mod.id, name: mod.name, version: mod.version, format: 1, description: mod.description, madeWith: 'modkit-editor' };
  return { files, manifest, errors: [...new Set(errors)], warnings: [...new Set(warnings)], graphs };

  function node(type: string, nid: string, parent: string, x: number, y: number, pins: string[][], extra: any) {
    return { Id: nid, Parent: parent, ZIndex: 0, Color: COLORS[type], Text: '', Position: { x, y }, Size: { w: 225, h: 150 },
      OutputPins: pins.map(n => ({ NextNodeIds: n })), IsStartNode: false, IsExitNode: false, ...extra };
  }
}
