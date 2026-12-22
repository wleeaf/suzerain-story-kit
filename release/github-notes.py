#!/usr/bin/env python3
"""Sends players from the GitHub release pages to Nexus Mods, where the install steps are.

Every release of the kit and of The Zille War opens with one line: the newest links to its Nexus page, the older ones
say that they are old and link to the same page. Run it after publishing a release (docs/release.md). Running it again
changes nothing. Only the notes are edited; files, tags and the "Latest" mark stay as they are.

  release/github-notes.py [--dry-run]
"""
import json
import subprocess
import sys

MODS = [
    ('wleeaf/suzerain-story-kit', 'Suzerain Story Kit', 'https://www.nexusmods.com/suzerain/mods/22'),
    ('wleeaf/suzerain-the-zille-war', 'The Zille War', 'https://www.nexusmods.com/suzerain/mods/20'),
]
NEW = '**Download and install from Nexus Mods:'
OLD = '**An older version.**'
KEEP = '**An old version for Suzerain 3.1'  # 1.0.0's own line, which already links to Nexus


def gh(*args, data=None):
    return subprocess.run(['gh', 'api', *args], input=data, check=True, capture_output=True, text=True).stdout


def notice(name, url, latest):
    if latest:
        return f'{NEW} [{name}]({url}).** The page has the steps for Windows, Linux and Steam Deck. The zip below is the same file, kept as a mirror.'
    return f'{OLD} Get the latest {name}, with its install steps, from [Nexus Mods]({url}).'


def main():
    dry = '--dry-run' in sys.argv[1:]
    for repo, name, url in MODS:
        latest = json.loads(gh(f'repos/{repo}/releases/latest'))['tag_name']
        for release in json.loads(gh(f'repos/{repo}/releases?per_page=100')):
            body = (release['body'] or '').replace('\r\n', '\n').strip()
            if release['draft'] or body.startswith(KEEP):
                continue
            first, _, rest = body.partition('\n')
            if first.startswith((NEW, OLD)):
                body = rest.strip()
            body = f"{notice(name, url, release['tag_name'] == latest)}\n\n{body}\n"
            if body.strip() == (release['body'] or '').replace('\r\n', '\n').strip():
                continue
            print(('would change' if dry else 'changed'), repo, release['tag_name'])
            if not dry:
                gh('-X', 'PATCH', f"repos/{repo}/releases/{release['id']}", '--input', '-', data=json.dumps({'body': body}))


if __name__ == '__main__':
    main()
