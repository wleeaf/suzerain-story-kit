#!/usr/bin/env python3
"""Writes dialogue-index-<pack>.json files from extracted game database files, byte for byte the same as the
runtime's DialogueIndex.cs writes them in StoryMods (for tests, since the editor's tests can't start the game).

    tools/dialogue-index.py <game json dir> <out dir> [stamp]

The files hold the player's own game text: keep them on your computer, never in the repository.
Streams the large flow files item by item, so it needs a few hundred megabytes at most.
"""
import json
import math
import os
import sys

FORMAT = 1
NODE_FILES = ['FlowDialogueData', 'FlowFragmentData', 'FlowDialogueFragmentData', 'FlowConditionData', 'FlowInstructionData',
              'FlowHubData', 'FlowJumpData', 'FlowConnectorData', 'FlowCommentData']
KINDS = {'FlowDialogueFragment': 'line', 'FlowCondition': 'if', 'FlowInstruction': 'do', 'FlowHub': 'hub',
         'FlowJump': 'jump', 'FlowConnector': 'link', 'FlowFragment': 'box', 'FlowDialogue': 'box'}
ENTITY_FIELDS = [
    # Texts of the game's panels, map and top bar (dialogue format 9): a text edit rewrites them for good.
    ('AssignmentEntryData', 'AssignmentEntryProperties', ['Title', 'Description']),
    ('AssignmentPanelData', 'AssignmentPanelProperties', ['Title', 'Description', 'StatText']),
    ('CarouselChoiceOptionData', 'CarouselChoiceOptionProperties', ['Title', 'Description']),
    ('CarouselChoicePageData', 'CarouselChoicePageProperties', ['Title']),
    ('ConversationData', 'ConversationProperties', ['Title', 'Subtitle']),
    ('GraphPanelData', 'GraphPanelProperties', ['Title', 'Subtitle', 'YAxisTitle']),
    ('HUDPeriodicStatModifierData', 'HUDPeriodicStatModifierProperties', ['Description']),
    ('HUDPortraitStatData', 'HUDPortraitStatProperties', ['Title']),
    ('HUDStatData', 'HUDStatProperties', ['Title']),
    ('HUDTextStatData', 'HUDTextStatProperties', ['Title', 'VeryBadText', 'BadText', 'NeutralText', 'GoodText', 'VeryGoodText']),
    ('MapTokenData', 'MapTokenProperties', ['Title', 'Subtitle']),
    ('MultipleChoiceOptionData', 'MultipleChoiceOptionProperties', ['Title']),
    ('MultipleChoicePageData', 'MultipleChoicePageProperties', ['Title', 'Subtitle']),
    ('NarrationData', 'NarrationProperties', ['Title', 'Subtitle']),
    ('PagedDecisionPanelData', 'PagedDecisionPanelProperties', ['Title', 'Description', 'PanelBarText', 'PanelCounterText']),
    ('TimelineElementData', 'TimelineElementProperties', ['Year', 'Description']),
    ('TooltipData', 'TooltipProperties', ['Title', 'Description']),
    ('CodexEntryData', 'CodexEntryProperties', ['Title', 'Description']),
    ('DecisionData', 'DecisionProperties', ['Title', 'Description', 'HubTitle', 'HubDescription', 'Options']),
    ('DecreeApprovalData', 'DecreeApprovalProperties', ['DecreeApprovalCharacter', 'DecreeApprovalConditions']),
    ('DecreeData', 'DecreeProperties', ['Title', 'Description', 'CostText', 'IsEnabled', 'OnDecreeEnact', 'DecreeCategoryString',
                                        'AssignedDecreePanel', 'HiddenUntilTurnNo', 'HiddenUntilStepNo', 'ErrorValidationDatas', 'DecreeApprovals']),
    ('JournalEntryData', 'JournalEntryProperties', ['Description']),
    ('NewsData', 'NewsProperties', ['Title', 'Description', 'Newspaper']),
    ('PolicyData', 'PolicyProperties', ['Title', 'Description']),
    ('ReportData', 'ReportProperties', ['Title', 'Description']),
    ('SituationData', 'SituationProperties', ['Title', 'Description']),
]


def norm(s):
    """Fingerprint.Norm in the runtime: CRLF to LF, then spaces, tabs and line breaks trimmed (only those four)."""
    return (s or '').replace('\r\n', '\n').strip(' \t\n\r')


def fnv(s):
    h = 2166136261
    for b in s.encode('utf-8'):
        h = ((h ^ b) * 16777619) & 0xFFFFFFFF
    return format(h, '08x')


def fp_text(s):
    """FNV-1a 32-bit over UTF-8, as 8 lowercase hex digits (Fingerprint.Text in the runtime)."""
    return fnv(norm(s))


def fp_node(typ, speaker, text, menu, expr, stage=None):
    """Fingerprint.Node: from dialogue format 11 a line's stage directions follow, when it has any."""
    s = '\x1f'.join(norm(x) for x in (typ, speaker, text, menu, expr))
    sd = norm(stage)
    return fnv(s + '\x1f' + sd if sd else s)


def dumps(v):
    return json.dumps(v, ensure_ascii=False, separators=(',', ':'))


def items(path, chunk=1 << 22):
    """The items of {"items": [...]} one at a time."""
    if not os.path.exists(path):
        return
    dec = json.JSONDecoder()
    with open(path, encoding='utf-8-sig') as f:
        buf = f.read(chunk)
        while '"items"' not in buf:
            more = f.read(chunk)
            if not more:
                return
            buf += more
        pos = buf.index('[', buf.index('"items"')) + 1
        eof = False
        while True:
            n = len(buf)
            while pos < n and buf[pos] in ' \t\r\n,':
                pos += 1
            if pos < n and buf[pos] == ']':
                return
            try:
                if pos >= n:
                    raise ValueError
                obj, end = dec.raw_decode(buf, pos)
            except ValueError:
                if eof:
                    raise
                more = f.read(chunk)
                if not more:
                    eof = True
                buf = buf[pos:] + more
                pos = 0
                continue
            yield obj
            pos = end


def packs_of(e):
    return [p for p in (e.get('StoryPacks') or []) if isinstance(p, str)]


def build(gdir, stamp):
    P = lambda f: os.path.join(gdir, f + '.json')
    players = []
    for c in items(P('CharacterData')):
        if (c.get('CharacterProperties') or {}).get('IsPlayer') is True:
            players.append((c.get('Id') or '', packs_of(c)))
    player_ids = {p[0] for p in players}

    containers = {}
    for f in ('FlowFragmentData', 'FlowDialogueData'):
        for n in items(P(f)):
            if isinstance(n.get('Id'), str):
                containers[n['Id']] = (n.get('Parent') or '', n.get('DisplayName') or '')
    by_path, by_name = {}, {}
    for n in items(P('FlowDialogueData')):
        i = n.get('Id')
        if not isinstance(i, str):
            continue
        parts, cur = [], i
        for _ in range(64):
            c = containers.get(cur)
            if c is None or c[0] not in containers:
                break
            parts.append(c[1])
            cur = c[0]
        by_path.setdefault('/'.join(reversed(parts)), i)
        by_name.setdefault(containers[i][1], i)

    convs = []
    for file, group, kind in (('ConversationData', 'ConversationProperties', 'conversation'), ('NarrationData', 'NarrationProperties', 'narration')):
        for e in items(P(file)):
            if e.get('IsWIP') is True:
                continue
            p = e.get(group) if isinstance(e.get(group), dict) else {}
            s = lambda k: p.get(k) if isinstance(p.get(k), str) else ''
            dlg = s('Dialogue')
            tok = (e.get('AssignedTokenProperties') or {}).get('AssignedToken') if isinstance(e.get('AssignedTokenProperties'), dict) else ''
            convs.append({'name': e.get('NameInDatabase') or '', 'kind': kind, 'title': s('Title'), 'subtitle': s('Subtitle'),
                          'token': tok if isinstance(tok, str) else '', 'dialogue': dlg,
                          'root': by_path.get(dlg) or by_name.get(dlg) or '', 'packs': packs_of(e), 'nodes': []})
    # The story's epilogue, as a conversation of kind "epilogue" named "$epilogue:<pack>", and (dialogue format 10) its
    # prologue, of kind "prologue" named "$prologue:<pack>".
    for field, kind, title in (('EpilogueConversation', 'epilogue', 'Epilogue'), ('PrologueConversation', 'prologue', 'Prologue')):
        details = {}
        for d in items(P('StoryPackDetails')):
            c = d.get('StoryPackConfigurationProperties')
            if isinstance(d.get('NameInDatabase'), str) and isinstance(c, dict) and isinstance(c.get(field), str) and c[field]:
                details[d['NameInDatabase']] = c[field]
        for sp in items(P('_StoryPacks')):
            n, d = sp.get('NameInDatabase'), sp.get('Details')
            if isinstance(n, str) and n and isinstance(d, str) and d in details:
                dlg = details[d]
                convs.append({'name': '$%s:%s' % (kind, n), 'kind': kind, 'title': title, 'subtitle': '', 'token': '', 'dialogue': dlg,
                              'root': by_path.get(dlg) or by_name.get(dlg) or '', 'packs': [n], 'nodes': []})
    roots_of = {}
    for c in convs:
        if c['root']:
            roots_of.setdefault(c['root'], []).append(c)
    memo = {}

    def owners(container):
        if container in memo:
            return memo[container]
        res, cur = [], container
        for _ in range(64):
            if not cur:
                break
            res.extend(roots_of.get(cur, []))
            c = containers.get(cur)
            if c is None:
                break
            cur = c[0]
        memo[container] = res
        return res

    for file in NODE_FILES:
        typ = file[:-4]
        kind = KINDS.get(typ)
        if kind is None:
            continue
        for n in items(P(file)):
            i, parent = n.get('Id'), n.get('Parent') or ''
            if not isinstance(i, str):
                continue
            own = owners(parent)
            if not own:
                continue
            for c in own:
                c['nodes'].append((i, outline(n, typ, kind, None if parent == c['root'] else parent, player_ids)))

    entities = []
    for file, group, fields in ENTITY_FIELDS:
        for e in items(P(file)):
            g = e.get(group)
            if e.get('IsWIP') is True or not isinstance(g, dict):
                continue
            name = e.get('NameInDatabase')
            if not isinstance(name, str) or not name:
                continue
            fs = {group + '.' + f: g[f] for f in fields if f in g}
            entities.append((file, name, packs_of(e), '{"file":%s,"name":%s,"fields":%s}' % (dumps(file), dumps(name), dumps(fs))))

    pack_names = sorted({p.get('NameInDatabase') for p in items(P('_StoryPacks')) if isinstance(p.get('NameInDatabase'), str) and p.get('NameInDatabase')})
    of = lambda packs, pack: not packs or pack in packs
    out = {}
    for pack in pack_names:
        mine = sorted((c for c in convs if of(c['packs'], pack)), key=lambda c: (c['name'], c['kind']))
        if not mine:
            continue
        parts = ['{"stamp":%s,"format":%d,"pack":%s,"players":%s,"conversations":[' % (
            dumps(stamp), FORMAT, dumps(pack), dumps(sorted(p[0] for p in players if of(p[1], pack))))]
        for k, c in enumerate(mine):
            if k:
                parts.append(',')
            parts.append('{' + ','.join('%s:%s' % (dumps(key), dumps(c[key])) for key in ('name', 'kind', 'title', 'subtitle', 'token', 'dialogue', 'root')) + '}')
        parts.append('],"dialogues":[')
        firsts = {}
        for c in mine:
            if c['root']:
                firsts.setdefault(c['root'], c)
        parts.append(','.join('{"root":%s,"nodes":[%s]}' % (dumps(r), ','.join(j for _, j in sorted(firsts[r]['nodes'], key=lambda x: x[0])))
                              for r in sorted(firsts)))
        parts.append('],"entities":[')
        parts.append(','.join(e[3] for e in sorted((e for e in entities if of(e[2], pack)), key=lambda e: (e[0], e[1]))))
        parts.append(']}')
        out[pack] = ''.join(parts)
    return out


def outline(n, typ, kind, parent, players):
    s = lambda k: n.get(k) if isinstance(n.get(k), str) else ''
    o = [('id', n['Id']), ('k', kind)]
    opt = lambda k, v: o.append((k, v)) if v else None
    opt('p', parent)
    speaker = s('Speaker')
    if kind == 'line':
        opt('s', speaker)
        if speaker in players:
            o.append(('r', 1))
        opt('t', s('Text'))
        opt('m', s('MenuText'))
        opt('sd', s('StageDirections'))
    elif kind in ('if', 'do'):
        opt('x', s('Expression'))
    elif kind == 'jump':
        opt('j', s('Target'))
    else:
        opt('n', s('DisplayName'))
    pins = []
    for pin in n.get('OutputPins') or []:
        ids = pin.get('NextNodeIds') if isinstance(pin, dict) else None
        pins.append([x for x in (ids or []) if isinstance(x, str)])
    o.append(('o', pins))
    if n.get('IsStartNode') is True:
        o.append(('st', 1))
    if n.get('IsExitNode') is True:
        o.append(('ex', 1))
    if ((kind == 'line' and speaker in players) or n.get('IsStartNode') is True) and isinstance(n.get('Position'), dict):
        g = lambda k: n['Position'].get(k) if isinstance(n['Position'].get(k), (int, float)) and not isinstance(n['Position'].get(k), bool) else 0
        o.append(('pos', [math.floor(g('x')), math.floor(g('y'))]))
    o.append(('f', fp_node(typ, speaker, s('Text'), s('MenuText'), s('Expression'), s('StageDirections') if kind == 'line' else None)))
    return '{' + ','.join('%s:%s' % (dumps(k), dumps(v)) for k, v in o) + '}'


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        return 2
    gdir, odir = sys.argv[1], sys.argv[2]
    stamp = sys.argv[3] if len(sys.argv) > 3 else 'offline'
    os.makedirs(odir, exist_ok=True)
    for pack, text in build(gdir, stamp).items():
        path = os.path.join(odir, 'dialogue-index-%s.json' % pack)
        tmp = path + '.tmp'
        with open(tmp, 'w', encoding='utf-8', newline='') as f:
            f.write(text)
        os.replace(tmp, path)
        print('%s: %.1f MB' % (path, len(text.encode('utf-8')) / 1e6))
    return 0


if __name__ == '__main__':
    sys.exit(main())
