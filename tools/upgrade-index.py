#!/usr/bin/env python3
"""Adds the index format 4 fields to a game-index.json written by an older runtime, from the game's database JSON,
the same way runtime/GameIndex.cs writes them, so the editor can be tested before the game regenerates its index.

    tools/upgrade-index.py <game-index.json> <game json dir> <out.json>

Only for testing: the runtime rewrites the real index (format 4) the next time the game starts."""
import json, sys

FIELDS = {  # entity file -> (property group, property, index field)
    'DecreeApprovalCharacterData': ('DecreeApprovalCharacterProperties', 'Character', 'character'),
    'HUDStatData': ('HUDStatProperties', 'StatVariable', 'statVariable'),
    'NewsCategoryData': ('NewsCategoryProperties', 'NewspaperLogoImagePath', 'logo'),
    'DecreeData': ('DecreeProperties', 'AssignedDecreePanel', 'panel'),
}

def main(index_path, data_dir, out_path):
    with open(index_path, encoding='utf-8') as f:
        ix = json.load(f)
    for file, (group, prop, field) in FIELDS.items():
        with open(f'{data_dir}/{file}.json', encoding='utf-8-sig') as f:
            items = json.load(f)['items']
        by_name = {i.get('NameInDatabase'): i for i in items if isinstance(i, dict)}
        for e in ix['entities'].get(file, []):
            v = (by_name.get(e['name']) or {}).get(group, {}).get(prop)
            if isinstance(v, str):
                e[field] = v
    ix['format'] = 4
    ix['stamp'] = ix.get('stamp', '') + ' (upgraded to 4 offline)'
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(ix, f, ensure_ascii=False)

if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
