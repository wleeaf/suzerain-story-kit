#!/usr/bin/env python3
"""Keeps what was changed in the Zille War's project since its last import when it is imported again.

  merge.py <base> <now> <new> <out>

base  the project the last import wrote (run that importer again: its output is the same each time)
now   the project as it stands (base plus the changes made since, in the editor or by hand)
new   the project the importer writes now
out   new, with every change from base to now made to it as well

Items, conversations, memory items and pictures are matched by their internal names, and compared field by field. A field
changed on both sides is a conflict: it is listed, the change made since is kept, and the exit code is 1.
"""
import json
import sys

KEY = {'variables': 'name', 'images': 'name'}
MISSING = object()


def merge(base, now, new, where, conflicts):
    if now == base or now == new:
        return new
    if new == base:
        return now
    if isinstance(base, dict) and isinstance(now, dict) and isinstance(new, dict):
        out = dict(new)
        for k in {**base, **now}:
            v = merge(base.get(k, MISSING), now.get(k, MISSING), new.get(k, MISSING), f'{where}.{k}', conflicts)
            if v is MISSING:
                out.pop(k, None)
            else:
                out[k] = v
        return out
    conflicts.append(where)
    return now


def by_key(rows, key):
    out = {}
    for r in rows:
        if r[key] in out:
            raise SystemExit(f'two of {r[key]}')
        out[r[key]] = r
    return out


def main():
    base, now, new = (json.load(open(p, encoding='utf-8')) for p in sys.argv[1:4])
    conflicts, out = [], dict(new)
    for k in {**base, **now}:
        rows = now.get(k, base.get(k))
        key = KEY.get(k, 'key')
        if not (isinstance(rows, list) and rows and all(isinstance(r, dict) and key in r for r in rows)):
            out[k] = merge(base.get(k, MISSING), now.get(k, MISSING), new.get(k, MISSING), k, conflicts)
            if out[k] is MISSING:
                del out[k]
            continue
        b, n, w = by_key(base.get(k, []), key), by_key(now.get(k, []), key), by_key(new.get(k, []), key)
        made = []
        for name, r in w.items():
            if name in b and name not in n:
                if r != b[name]:
                    conflicts.append(f'{k}/{name} (taken out since, changed by the import)')
                continue
            made.append(merge(b.get(name, MISSING), n[name], r, f'{k}/{name}', conflicts) if name in n else r)
        made += [r for name, r in n.items() if name not in w and (name not in b or r != b[name])]
        out[k] = made
        kept = [name for name, r in n.items() if r != b.get(name)]
        if kept:
            print(f'{k}: {len(kept)} changed since the last import kept: {", ".join(kept[:40])}')
    json.dump(out, open(sys.argv[4], 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    for c in conflicts:
        print('CONFLICT', c)
    return 1 if conflicts else 0


if __name__ == '__main__':
    sys.exit(main())
