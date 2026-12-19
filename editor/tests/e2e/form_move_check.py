#!/usr/bin/env python3
"""Moving rows of a form's list in a real browser (a decision's options): each option's fields move with it, its rule
in the same shape (a rule written as code stays code, a test row being filled in stays a test row), undo puts the
order back, a reload keeps it, and no page error happens on the way.

    python3 tests/e2e/form_move_check.py [BASE_URL] [STORYMODS_DIR] [chromium|firefox] [WIDTH]

BASE_URL defaults to http://127.0.0.1:4831/ (serve `npx vite build` output there); STORYMODS_DIR holds the game's
index files, read only. Exits 1 on a failure.
"""
import json, os, re, sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4831/'
SM = sys.argv[2] if len(sys.argv) > 2 else os.path.expanduser('~/.local/share/Steam/steamapps/common/Suzerain/StoryMods')
ENGINE = sys.argv[3] if len(sys.argv) > 3 else 'chromium'
WIDTH = int(sys.argv[4]) if len(sys.argv) > 4 else 1422
SHOTS = os.environ.get('SHOTS')
GET = """() => new Promise(res => { const q = indexedDB.open('modkit'); q.onsuccess = () => {
  const g = q.result.transaction('kv').objectStore('kv').get('project'); g.onsuccess = () => res(g.result); }; })"""
CODE = 'Turn >= 3 or (Budget > 5 and not Trusted)'

fails = 0
def ok(cond, what):
    global fails
    print('ok  ' if cond else 'FAIL', what)
    if not cond: fails += 1

with sync_playwright() as p:
    br = (p.chromium.launch(channel='chrome', headless=True) if ENGINE == 'chrome' else getattr(p, ENGINE).launch(headless=True))  # 'chrome': Google Chrome itself
    pg = br.new_context(viewport={'width': WIDTH, 'height': 690 if WIDTH > 700 else 800}, device_scale_factor=1.35).new_page()
    pg.on('dialog', lambda d: d.accept()); pg.on('pageerror', lambda e: ok(False, f'page error: {e}'))
    pg.goto(BASE + '#/setup'); pg.wait_for_timeout(800)
    pg.locator('input[type=file][multiple]').first.set_input_files([f'{SM}/game-index.json', f'{SM}/dialogue-index-StoryPack_Rizia.json'])
    pg.wait_for_function("document.body.innerText.includes('Dialogue index connected')", timeout=60000)
    # a decision, through its wizard
    pg.goto(BASE + '#/contents'); pg.wait_for_timeout(800)
    pg.get_by_role('button', name='New…').click(); pg.wait_for_timeout(400)
    pg.get_by_role('menuitem', name='A new decision whose choices change the numbers').click(); pg.wait_for_timeout(800)
    pg.locator('.wz-shade input').first.fill('A Bridge for Havas'); pg.locator('.wz-shade textarea').first.fill('The engineers ask.')
    pg.get_by_role('button', name='Next').click(); pg.wait_for_timeout(500)
    ins = pg.locator('.wz-shade input:visible'); ins.nth(0).fill('Fund the bridge'); ins.nth(1).fill('Not now')
    for _ in range(3):
        pg.locator('.wz-shade').get_by_role('button', name=re.compile('^(Next|Add)')).first.click(); pg.wait_for_timeout(700)
    pg.wait_for_timeout(800)
    def item(): return [i for i in json.loads(pg.evaluate(GET))['items'] if i['type'] == 'decision'][0]
    def names(): return [o['text'] for o in item()['options']]
    def until(get, want, what):
        for _ in range(24):
            if get() == want: break
            pg.wait_for_timeout(250)
        ok(get() == want, f'{what}: {get()}')

    rows = pg.locator('li.sub')
    # option A's rule written as code, option B's being made of tests (a test row, nothing picked yet)
    rows.nth(0).get_by_role('button', name='Write as code').first.click(); pg.wait_for_timeout(300)
    rows.nth(0).locator('textarea').first.fill(CODE); pg.wait_for_timeout(600)
    rows.nth(1).get_by_role('button', name='+ Add a test').first.click(); pg.wait_for_timeout(500)
    pg.get_by_role('button', name='Move Option 1 down').click(); pg.wait_for_timeout(800)
    until(names, ['Not now', 'Fund the bridge'], 'Move down swapped the options')
    ok(rows.nth(0).locator('input').first.input_value() == 'Not now' and rows.nth(1).locator('input').first.input_value() == 'Fund the bridge', 'the form shows them swapped')
    ok(rows.nth(0).locator('textarea').count() == 0 and rows.nth(0).get_by_label('Comparison').count() == 1, 'the option that moved up still shows its test row, not code')
    ok(rows.nth(1).locator('textarea').first.input_value() == CODE, 'the one that moved down still shows its rule as code')
    if SHOTS: pg.screenshot(path=f'{SHOTS}/{ENGINE}-{WIDTH}-form.png', full_page=True)
    pg.locator('body').click(position={'x': 5, 'y': 5}); pg.keyboard.press('Control+z'); pg.wait_for_timeout(800)
    until(names, ['Fund the bridge', 'Not now'], 'undo put the order back')
    ok(rows.nth(0).locator('textarea').first.input_value() == CODE, 'with the code rule back on top')
    pg.get_by_role('button', name='Move Option 2 up').click(); pg.wait_for_timeout(800)
    now = item(); pg.reload(); pg.wait_for_timeout(2500)
    ok(item()['options'] == now['options'] and names() == ['Not now', 'Fund the bridge'], 'a reload keeps the moved order')
    br.close()
print('form move check:', 'FAILED' if fails else 'passed', f'({ENGINE}, {WIDTH}px, {BASE})')
sys.exit(1 if fails else 0)
