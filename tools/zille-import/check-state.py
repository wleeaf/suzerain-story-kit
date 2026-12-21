#!/usr/bin/env python3
"""Fails when the exported Zille War reads a memory item of its own that nothing in it ever sets.

  check-state.py <exported mod folder>       (from release/export-mod.ts)

A condition on such an item never holds: the lines, reports and rules behind it are in the mod and never seen (2.0.0 to
2.0.3 had dozens, all things 3.1 kept from C# every step).
"""
import collections
import glob
import json
import os
import re
import sys

# Set by the kit's war while it is fought, or never set in 3.1 either.
KNOWN = re.compile(r'^(Unit_City_(Balle|Dapalle|Jales|MaveNortus)_Captured|War_Op_\w+|War_Zille_Total\w+_Dead|World_StraitClosed|(News_News|Report_Report)_\w+)$')
CODE = re.compile(r'Expression|Condition|[Ii]nstruction|captured|flag|OnDecree|IsEnabled$|expression|only|when|rule|script|boost')
SHOWN = {'NewsData', 'ReportData', 'PolicyData', 'CodexEntryData', 'SituationData', 'HUDPeriodicStatModifierData'}
SKIP = {'DisplayName', 'name', 'description', 'Notes', 'Path', 'NameInDatabase'}


def walk(o, path=()):
    if isinstance(o, dict):
        for k, v in o.items():
            yield from walk(v, path + (k,))
    elif isinstance(o, list):
        for i, v in enumerate(o):
            yield from walk(v, path + (i,))
    elif isinstance(o, str):
        yield path, o


def main(folder):
    files = {os.path.basename(f)[:-5]: json.load(open(f))['items'] for f in glob.glob(f'{folder}/data/*.json') + glob.glob(f'{folder}/kit/*.json')}
    # (one that starts with a text of its own is a text the mod shows, not a thing to be set)
    mine = {v['name'] for v in files['_Variables'] if '$valueFrom' not in v and not (v['type'] == 'String' and v['value'])}
    if not mine:
        sys.exit('no memory items: is this an exported mod?')
    name = re.compile(r'(?<![\w.])((?:%s)\.\w+)' % '|'.join(sorted({n.split('.')[0] for n in mine}, key=len, reverse=True)))
    reads, writes = collections.defaultdict(set), set()
    for f, items in files.items():
        if f in ('_Variables', 'SaveImport'):
            continue
        for it in items:
            who = it.get('NameInDatabase') or it.get('id') or it.get('name') or f
            for p, s in walk(it):
                if p[-1] in SKIP:
                    continue
                code = any(isinstance(x, str) and CODE.search(x) for x in p[-3:])
                if code:
                    s = re.sub(r'"(?:[^"\\]|\\.)*"', '""', re.sub(r'Variable\["([\w.]+)"\]', r'\1', s))
                for m in name.finditer(s):
                    w = re.match(r'\s*(\+=|-=|\*=|/=|=(?!=))', s[m.end():]) if code else None
                    if w:
                        writes.add(m[1])
                    elif code or '{' in s or f in SHOWN:
                        reads[m[1]].add(who)
    never = {n: sorted(w) for n, w in reads.items() if n in mine and n not in writes and not KNOWN.match(n.split('.', 1)[1])}
    for n, w in sorted(never.items()):
        print(f'{n} is read by {", ".join(w[:3])}{" and others" if len(w) > 3 else ""}, and nothing sets it')
    print(f'{len(reads)} memory items read, {len(never)} of them never set')
    return 1 if never else 0


if __name__ == '__main__':
    sys.exit(main(*sys.argv[1:]))
