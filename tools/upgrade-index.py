#!/usr/bin/env python3
"""Adds the index format 4, 6, 7 and 8 fields to a game-index.json written by an older runtime, from the game's database JSON,
the same way runtime/GameIndex.cs writes them (format 7's audio from the dialogue indexes beside the game index), so the editor can be tested before the game regenerates its index.

    tools/upgrade-index.py <game-index.json> <game json dir> <out.json>

Only for testing: the runtime rewrites the real index (format 8) the next time the game starts."""
import json, os, re, sys

FIELDS = {  # entity file -> [(property group, property, index field)]
    'DecreeApprovalCharacterData': [('DecreeApprovalCharacterProperties', 'Character', 'character')],
    'HUDStatData': [('HUDStatProperties', 'StatVariable', 'statVariable')],
    'NewsCategoryData': [('NewsCategoryProperties', 'NewspaperLogoImagePath', 'logo')],
    'DecreeData': [('DecreeProperties', 'AssignedDecreePanel', 'panel')],
    # format 6
    'MapTokenData': [('MapTokenProperties', 'Type', 'kind')],
    'TokenStatusEffectData': [('TokenStatusEffectProperties', 'ImagePath', 'image'), ('TokenStatusEffectProperties', 'ImageColorString', 'color')],
    'CodexEntryData': [('CodexEntryProperties', 'Topic', 'topic'), ('CodexEntryProperties', 'Category', 'category')],
    'StoryPackDetails': [('StoryPackConfigurationProperties', 'EpilogueConversation', 'epilogue')],
    'SummaryData': [('SummaryProperties', 'Segments', 'segments')],
}
RESET = re.compile(r'^\s*([A-Za-z_][\w.]*)\s*=\s*-?\d+(\.\d+)?\s*;?\s*$', re.M)
MUSIC = re.compile(r'PlayMusic\(\\"([^\\"]+)\\"(?:\s*,\s*\\"([^\\"]+)\\")?')
SOUND = re.compile(r'PlaySoundEffect\(\\"([^\\"]+)\\"')
CALL = re.compile(r'EvaluateConditionalInstruction\(\s*"([^"]+)"\s*\)')


def recompute(p, e):
    """As GameIndex.Recompute: every, resets, calls, priority."""
    t = lambda k: p.get(k) is True
    n = lambda k: p.get(k) if isinstance(p.get(k), int) and not isinstance(p.get(k), bool) else -1
    e['every'] = 'once' if t('IsOneTime') else 'fragment' if t('CheckPerStoryFragment') else 'step' if t('CheckPerStep') else 'turn' if t('CheckPerTurn') \
        else 'once' if n('CheckOnStepNo') >= 0 or n('CheckOnTurnNo') >= 0 else ''
    resets, calls = [], []
    for r in p.get('ConditionalInstructions') or []:
        ins = r.get('Instruction') if isinstance(r, dict) else None
        if not isinstance(ins, str) or not ins:
            continue
        for m in RESET.finditer(ins):
            if m.group(1) not in resets:
                resets.append(m.group(1))
        for m in CALL.finditer(ins):
            if m.group(1) not in calls:
                calls.append(m.group(1))
    # format 8: the rows themselves (rule and changes), as GameIndex.Recompute
    e['rows'] = [{'c': r.get('Condition') or '', 'i': r.get('Instruction') or ''} for r in (p.get('ConditionalInstructions') or []) if isinstance(r, dict)]
    if resets:
        e['resets'] = resets
    if calls:
        e['calls'] = calls
    if isinstance(p.get('Priority'), int) and p['Priority'] != 0:
        e['priority'] = p['Priority']


def main(index_path, data_dir, out_path):
    with open(index_path, encoding='utf-8') as f:
        ix = json.load(f)
    for file in list(FIELDS) + ['ConditionalInstructionData']:
        path = f'{data_dir}/{file}.json'
        if not os.path.exists(path):
            continue
        with open(path, encoding='utf-8-sig') as f:
            items = json.load(f)['items']
        by_name = {i.get('NameInDatabase'): i for i in items if isinstance(i, dict)}
        for e in ix['entities'].get(file, []):
            rec = by_name.get(e['name']) or {}
            for group, prop, field in FIELDS.get(file, []):
                v = (rec.get(group) or {}).get(prop)
                if isinstance(v, (str, list)):
                    e[field] = v
            if file == 'ConditionalInstructionData' and isinstance(rec.get('ConditionalInstructionProperties'), dict):
                recompute(rec['ConditionalInstructionProperties'], e)
    # format 7: as DialogueIndex.Audio, over the raw text of every dialogue index (a quote inside a node is \")
    music, sounds = set(), set()
    for name in ix.get('dialogueIndexes') or []:
        path = os.path.join(os.path.dirname(index_path), name)
        if not os.path.exists(path):
            continue
        with open(path, encoding='utf-8') as f:
            text = f.read()
        for m in MUSIC.finditer(text):
            music.update(g for g in m.groups() if g)
        sounds.update(SOUND.findall(text))
    ix['audio'] = {'music': sorted(music), 'sounds': sorted(sounds)}
    ix['format'] = 8
    ix['stamp'] = ix.get('stamp', '') + ' (upgraded to 8 offline)'
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(ix, f, ensure_ascii=False)

if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
