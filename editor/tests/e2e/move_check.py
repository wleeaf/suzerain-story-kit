#!/usr/bin/env python3
"""Moving steps in a real browser: the inspector's Move up and Move down change a conversation's order (at the top
level and inside an option), undo puts it back, a reload keeps it, and no page error happens on the way.

    python3 tests/e2e/move_check.py [BASE_URL] [STORYMODS_DIR] [chromium|firefox] [WIDTH]

BASE_URL defaults to http://127.0.0.1:4831/ (serve `npx vite build` output there); STORYMODS_DIR holds the game's
index files, read only. WIDTH 390 checks the narrow layout (the inspector under its row). Exits 1 on a failure.
"""
import json, os, re, sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4831/'
SM = sys.argv[2] if len(sys.argv) > 2 else os.path.expanduser('~/.local/share/Steam/steamapps/common/Suzerain/StoryMods')
ENGINE = sys.argv[3] if len(sys.argv) > 3 else 'chromium'
WIDTH = int(sys.argv[4]) if len(sys.argv) > 4 else 1422
GET = """() => new Promise(res => { const q = indexedDB.open('modkit'); q.onsuccess = () => {
  const g = q.result.transaction('kv').objectStore('kv').get('project'); g.onsuccess = () => res(g.result); }; })"""

fails = 0
def ok(cond, what):
    global fails
    print('ok  ' if cond else 'FAIL', what)
    if not cond: fails += 1

with sync_playwright() as p:
    br = (p.chromium.launch(channel='chrome', headless=True) if ENGINE == 'chrome' else getattr(p, ENGINE).launch(headless=True))  # 'chrome': Google Chrome itself
    pg = br.new_context(viewport={'width': WIDTH, 'height': 800}).new_page()
    pg.on('dialog', lambda d: d.accept()); pg.on('pageerror', lambda e: ok(False, f'page error: {e}'))
    pg.goto(BASE + '#/setup'); pg.wait_for_timeout(800)
    pg.locator('input[type=file][multiple]').first.set_input_files([f'{SM}/game-index.json', f'{SM}/dialogue-index-StoryPack_Rizia.json'])
    pg.wait_for_function("document.body.innerText.includes('Dialogue index connected')", timeout=60000)
    pg.goto(BASE + '#/learn/first'); pg.wait_for_timeout(600)
    pg.locator('button.primary').filter(has_text=re.compile('^Add')).first.click(); pg.wait_for_timeout(1500)
    def conv(): return json.loads(pg.evaluate(GET))['conversations'][0]
    def top(): return [b.get('text', b['t'])[:12] for b in conv()['body']]
    def saved(want, what):
        for _ in range(20):
            if top() == want: break
            pg.wait_for_timeout(250)
        ok(top() == want, f'{what}: {top()}')
    first = top(); print('start', first)
    def pick(text): pg.locator('main').get_by_text(text, exact=False).first.click(); pg.wait_for_timeout(400)
    def press(name): pg.get_by_role('button', name=name, exact=True).first.click(); pg.wait_for_timeout(500)

    pick('“Romus. The treasury is thin.'); press('Move up')
    saved([first[1], first[0]] + first[2:], 'line 2 moved up')
    press('Move down'); press('Move down')
    saved([first[0], first[2], first[1], first[3]], 'then down twice: below the choice')
    pick('He poured himself another glass.'); press('Move up')
    saved([first[0], first[2], first[3], first[1]], 'the last line moved up')
    ok(pg.get_by_role('button', name='Move down', exact=True).first.is_enabled(), 'Move down stays usable')
    # inside an option: add a second line under option A, then move it up
    def optA(): return [b.get('text', b['t'])[:12] for b in conv()['body'][1]['options'][0]['body']]
    pick('“Good. I will arrange it.”'); press('+ Line'); pg.keyboard.type('Second line in A.'); pg.wait_for_timeout(800)
    before = optA(); press('Move up')
    for _ in range(20):
        if optA() == before[::-1]: break
        pg.wait_for_timeout(250)
    ok(optA() == before[::-1] and len(before) == 2, f'a line inside an option moved up: {before} -> {optA()}')
    # undo puts the option's order back; a reload keeps what is saved
    pg.locator('body').click(position={'x': 5, 'y': 5}); pg.keyboard.press('Control+z'); pg.wait_for_timeout(800)
    ok(optA() == before, f'undo put the option back: {optA()}')
    now = conv(); pg.reload(); pg.wait_for_timeout(2500)
    ok(conv()['body'] == now['body'], 'a reload keeps the moved order')
    ok(pg.locator('main').get_by_text('He poured himself another glass.').count() == 1, 'the table shows each line once')
    br.close()
print('move check:', 'FAILED' if fails else 'passed', f'({ENGINE}, {WIDTH}px, {BASE})')
sys.exit(1 if fails else 0)
