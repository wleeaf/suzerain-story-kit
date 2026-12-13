#!/usr/bin/env python3
"""Graph walker for a merged mod: tools/edit-walk.py <game json dir> <merged out dir> <mod dir> <conversation>
Follows links from the conversation's start (every pin, jumps, containers in and out) in the game's graph and in the
merged one, and checks: every node an edit added is reachable; gated nodes sit behind their conditions; everything
reachable before is still reachable, and the ends are still reached."""
import importlib.util, json, os, sys

spec = importlib.util.spec_from_file_location('dx', os.path.expanduser('~/Desktop/Projects/suzerain/modkit/tools/dialogue-index.py'))
dx = importlib.util.module_from_spec(spec); spec.loader.exec_module(dx)
gdir, mdir, moddir, conv_name = sys.argv[1:5]

def path(f):
    p = os.path.join(mdir, f + '.json')
    return p if os.path.exists(p) else os.path.join(gdir, f + '.json')

conv = next(c for c in dx.items(os.path.join(gdir, 'ConversationData.json')) if c.get('NameInDatabase') == conv_name)
dialogue = conv['ConversationProperties']['Dialogue']

def load(source):
    containers = {}
    for f in ('FlowDialogueData', 'FlowFragmentData'):
        for n in dx.items(source(f)):
            containers[n['Id']] = (n.get('Parent') or '', n.get('DisplayName') or '')
    root = None
    for cid, (p, name) in containers.items():
        parts, cur = [], cid
        while cur in containers and containers[cur][0] in containers:
            parts.append(containers[cur][1]); cur = containers[cur][0]
        if '/'.join(reversed(parts)) == dialogue and cid in containers:
            root = cid
    inside = set()
    for cid in containers:
        cur = cid
        while cur in containers:
            if cur == root: inside.add(cid); break
            cur = containers[cur][0]
    nodes = {}
    for f in dx.NODE_FILES:
        if not os.path.exists(source(f)): continue
        typ = f[:-4]
        for n in dx.items(source(f)):
            if n.get('Parent') in inside or n.get('Id') == root:
                n['$t'] = typ; nodes[n['Id']] = n
    return root, nodes

def outs(n): return [i for p in n.get('OutputPins') or [] for i in (p.get('NextNodeIds') or [])]

def reach(root, nodes):
    kids = {}
    for n in nodes.values():
        kids.setdefault(n.get('Parent'), []).append(n)
    def starts(c):
        ks = [k for k in kids.get(c, []) if k['$t'] != 'FlowComment']
        st = [k for k in ks if k.get('IsStartNode')]
        if not st:
            linked = {i for k in ks for i in outs(k)}
            st = [k for k in ks if k['Id'] not in linked]
        return [k['Id'] for k in st]
    seen, ends, todo = set(), set(), list(starts(root))
    while todo:
        i = todo.pop()
        if i in seen or i not in nodes: continue
        seen.add(i)
        n = nodes[i]
        nx = outs(n)
        if n['$t'] == 'FlowJump': nx = [n.get('Target')]
        if n['$t'] in ('FlowFragment', 'FlowDialogue') and i != root: nx = starts(i) + outs(n)
        if n.get('IsExitNode'): ends.add(i)
        if not nx and n['$t'] != 'FlowJump':
            p = n.get('Parent')
            if p == root: ends.add(i)
            elif p in nodes: nx = outs(nodes[p]) or []
        todo.extend(x for x in nx if x)
    return seen, ends

g_root, g_nodes = load(lambda f: os.path.join(gdir, f + '.json'))
m_root, m_nodes = load(path)
assert g_root and g_root == m_root, (g_root, m_root)
g_seen, g_ends = reach(g_root, g_nodes)
m_seen, m_ends = reach(m_root, m_nodes)
ops = json.load(open(os.path.join(moddir, 'data', '_ConversationEdits.json')))['items']
fails = 0
def ok(c, m):
    global fails
    print(('ok   ' if c else 'FAIL ') + m)
    if not c: fails += 1

ok(len(m_nodes) > len(g_nodes), f'nodes: game {len(g_nodes)}, merged {len(m_nodes)}')
new = [n['Id'] for op in ops for n in op.get('nodes', [])]
ok(all(i in m_nodes for i in new), f'all {len(new)} new nodes are in the merged graph')
missing = [i for i in new if i not in m_seen]
ok(not missing, f'every new node is reachable from the start ({len(missing)} not)')
lost = g_seen - m_seen
ok(not lost, f'everything reachable before is still reachable ({len(lost)} lost: {sorted(lost)[:5]})')
ok(g_ends <= m_ends | {op['anchor'] for op in ops}, f'the ends are still reached (game {len(g_ends)}, merged {len(m_ends)})')
holders = {}
for n in m_nodes.values():
    for pi, p in enumerate(n.get('OutputPins') or []):
        for i in p.get('NextNodeIds') or []:
            holders.setdefault(i, []).append((n['Id'], pi))
    if n['$t'] == 'FlowJump': holders.setdefault(n.get('Target'), []).append((n['Id'], 'jump'))
for op in ops:
    a, entry = op['anchor'], op.get('entry')
    kind = op['op']
    if kind in ('gate', 'hide') or (kind == 'replaceText' and op.get('nodes')):
        h = holders.get(a, [])
        ok(h and all(x == entry for x, _ in h) and m_nodes[entry]['$t'] == 'FlowCondition', f'{op["id"]} {kind}: the line is only reached through its condition ({h})')
        ok(not m_nodes[a].get('IsStartNode'), f'{op["id"]}: the start flag moved off the gated line')
    elif kind == 'addOption':
        opt = next(n['Id'] for n in op['nodes'] if n.get('$option'))
        h = holders.get(opt, [])
        ok(len(h) == 1 and m_nodes[h[0][0]]['$t'] == 'FlowCondition' and h[0][1] == 0, f'{op["id"]} addOption: the option sits behind its rule ({h})')
        ok(entry in outs(next(n for n in m_nodes.values() if a in outs(n) and n['$t'] != 'FlowCondition')), f'{op["id"]}: it joined the menu of {a}')
    elif kind in ('insertAfter', 'addScene', 'addChanges'):
        ok(outs(m_nodes[a]) == [entry], f'{op["id"]} {kind}: the line now goes to the new part')
    elif kind == 'redirect':
        ok(outs(m_nodes[a]) == [entry or op['to']['id']], f'{op["id"]} redirect: the line goes to {"its condition" if entry else "the target"}')
    elif kind == 'replaceText':
        ok(m_nodes[a].get('Text') == op['text'], f'{op["id"]} replaceText: the text is replaced')
print('all passed' if not fails else f'{fails} failed')
sys.exit(1 if fails else 0)
