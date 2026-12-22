#!/usr/bin/env python3
"""Restructuring a conversation in a real browser: Alt+Up and Alt+Down move the selected row (a step, or an option in
its menu), Move up at the top of an option takes a step out of it, Duplicate, Copy, Cut and Paste (into an option),
the Delete key, Ctrl+Enter for a new line under the selected one, a new line taking the cursor in "What they say", a quick click after typing being a step of its own;
undo after each, a reload keeps the result, and no page
error (a step twice in a list is one) happens on the way.

    python3 tests/e2e/restructure_check.py [BASE_URL] [STORYMODS_DIR] [chromium|firefox] [WIDTH]

BASE_URL defaults to http://127.0.0.1:4831/ (serve `npx vite build` output there); STORYMODS_DIR holds the game's
index files, read only. WIDTH 390 checks the narrow layout (the inspector under its row). Exits 1 on a failure.
"""
import json, os, re, sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4831/'
SM = sys.argv[2] if len(sys.argv) > 2 else os.path.expanduser('~/.local/share/Steam/steamapps/common/Suzerain/StoryMods')
ENGINE = sys.argv[3] if len(sys.argv) > 3 else 'chromium'
WIDTH = int(sys.argv[4]) if len(sys.argv) > 4 else 1422
SHOTS = os.environ.get('SHOTS')   # a folder for screenshots, to look at
GET = """() => new Promise(res => { const q = indexedDB.open('modkit'); q.onsuccess = () => {
  const g = q.result.transaction('kv').objectStore('kv').get('project'); g.onsuccess = () => res(g.result); }; })"""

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
    pg.goto(BASE + '#/learn/first'); pg.wait_for_timeout(600)
    pg.locator('button.primary').filter(has_text=re.compile('^Add')).first.click(); pg.wait_for_timeout(1500)
    MOD = 'Meta' if 'Mac' in pg.evaluate('navigator.platform') else 'Control'

    def conv(): return json.loads(pg.evaluate(GET))['conversations'][0]
    def short(bs): return [b.get('text', b['t'])[:10] for b in bs]
    def top(): return short(conv()['body'])
    def opts(): return conv()['body'][[b['t'] for b in conv()['body']].index('choice')]['options']
    def until(get, want, what):
        for _ in range(24):
            if get() == want: break
            pg.wait_for_timeout(250)
        ok(get() == want, f'{what}: {get()}')
    def pick(text):
        # (a row being written has its words in a field: it is found by them there, and clicked on its number)
        at = pg.evaluate("t => { const r = [...document.querySelectorAll('main [data-row]')].find(r => r.textContent.includes(t) || r.querySelector('.w')?.value.includes(t)); return r?.dataset.row ?? ''; }", text)
        pg.locator(f'main [data-row="{at}"] .no').click(); pg.wait_for_timeout(300)
        pg.locator('main [data-row].sel').first.focus()
    def press(name): pg.get_by_role('button', name=name, exact=True).first.click(); pg.wait_for_timeout(400)
    def key(k): pg.keyboard.press(k); pg.wait_for_timeout(400)
    def undo(): pg.locator('main [data-row].sel, main [data-row]').first.focus(); key(f'{MOD}+z')
    def shot(name):
        if SHOTS: pg.screenshot(path=f'{SHOTS}/{ENGINE}-{WIDTH}-{name}.png')

    first = top(); print('start', first)   # [Hugo was, “Romus., choice, He poured]
    # Alt+Down on a row moves it, past the whole choice; the row keeps the keyboard, so Alt+Up moves it back
    pick('“Romus. The treasury is thin.'); key('Alt+ArrowDown')
    until(top, [first[0], first[2], first[1], first[3]], 'Alt+Down moved line 2 below the choice')
    ok(pg.evaluate("document.activeElement?.dataset?.row") == conv()['body'][2]['id'], 'the moved row keeps the keyboard')
    key('Alt+ArrowUp'); until(top, first, 'Alt+Up moved it back')
    shot('selected')

    if WIDTH > 1100:   # the right column: "Try it" open, the selected row clicked again shows its inspector again
        pg.get_by_role('tab', name=re.compile('^Try it')).click(); pg.wait_for_timeout(300)
        pick('“Romus. The treasury is thin.')
        ok(pg.get_by_role('tab', name='Selected').get_attribute('aria-selected') == 'true', 'clicking the selected row again opens its inspector')

    # Move up at the top of option A takes the line out, above the choice; undo puts it back
    pick('“Good. I will arrange it.”'); press('Move up')
    until(top, [first[0], first[1], '“Good. I w', first[2], first[3]], 'Move up at the top of an option: out, above the choice')
    ok(opts()[0]['body'] == [], 'option A is empty now')
    undo(); until(lambda: short(opts()[0]['body']), ['“Good. I w'], 'undo put it back in option A')

    # an option row: Alt+Down moves the option in the menu
    a, b = [o['menu'][:8] for o in opts()]
    pick(opts()[0]['menu'][:12]); key('Alt+ArrowDown')
    until(lambda: [o['menu'][:8] for o in opts()], [b, a], 'Alt+Down on option A moved it below B')
    ok(short(opts()[1]['body']) == ['“Good. I w'], 'with its steps')
    press('Move up'); until(lambda: [o['menu'][:8] for o in opts()], [a, b], 'the option’s Move up moved it back')

    # Duplicate, then undo
    pick('He poured himself another glass.'); press('Duplicate')
    until(top, first + [first[3]], 'Duplicate put a copy under it')
    ids = [b['id'] for b in conv()['body']]; ok(len(set(ids)) == len(ids), 'the copy has its own id')
    undo(); until(top, first, 'undo took the copy away')

    # Cut the last line, paste it into option B (its add row shows Paste while B is selected)
    pick('He poured himself another glass.'); press('Cut')
    until(top, first[:3], 'Cut took the line out')
    pick(opts()[1]['menu'][:12]); shot('paste')
    pg.locator('main button.paste').first.click(); pg.wait_for_timeout(400)
    until(lambda: short(opts()[1]['body']), ['He poured ', '“As you wi'], 'Paste put it right after option B, before its reply')
    ok(pg.locator('main button.paste').count() == 0, 'a cut step is pasted once')

    # Ctrl+C and Ctrl+V on a row: a copy under it
    pick('Hugo was waiting'); key(f'{MOD}+c'); key(f'{MOD}+v')
    until(top, [first[0], first[0], first[1], first[2]], 'Ctrl+C, Ctrl+V: a copy under the row')
    # the Delete key deletes the selected row; undo brings it back
    key('Delete'); until(top, first[:3], 'Delete took the copy away')
    undo(); until(top, [first[0], first[0], first[1], first[2]], 'undo brought it back')

    # + Line: what is typed goes in "What they say" (the speaker is the one above)
    pg.locator('main .addrow').last.get_by_role('button', name='+ Line', exact=True).click(); pg.wait_for_timeout(500)
    pg.keyboard.type('Typed right away.'); pg.wait_for_timeout(800)
    until(lambda: top()[-1], 'Typed righ', 'a new line takes the typing in “What they say”')

    # typing, then a quick click on a button (a tap on a phone): two steps, undo takes back the click's only
    pg.locator('main textarea').first.fill('Typed, then moved.'); pg.wait_for_timeout(300)
    pg.get_by_role('button', name='Move up', exact=True).first.click(); pg.wait_for_timeout(500)
    undo(); until(lambda: top()[-1], 'Typed, the', 'a quick click after typing is a step of its own')
    # the title: leaving it renames the internal name too, and one undo takes back both
    key0 = conv()['key']
    pg.locator('input.title').fill('A Loan Refused'); pg.get_by_role('tab', name='Lines').click(); pg.wait_for_timeout(800)
    ok(conv()['key'] != key0, f'the internal name follows the title: {conv()["key"]}')
    undo(); until(lambda: (conv()['title'], conv()['key']), ('A Loan from the Family', key0), 'one undo takes back the title and its name')

    # Ctrl+Enter in "What they say": a new line right under this one, by the same speaker, the cursor in it
    pick('Hugo was waiting'); pg.locator('main textarea, aside textarea').first.click()
    key(f'{MOD}+Enter'); pg.keyboard.type('Inserted here.'); pg.wait_for_timeout(800)
    until(lambda: top()[1], 'Inserted h', 'Ctrl+Enter put a new line under the selected one, typed in')
    ok(conv()['body'][1]['speaker'] == conv()['body'][0]['speaker'], 'by the same speaker')

    now = conv(); pg.reload(); pg.wait_for_timeout(2500)
    ok(conv()['body'] == now['body'], 'a reload keeps it all')
    pg.evaluate('window.scrollTo(0, document.body.scrollHeight)'); shot('bottom')
    br.close()
print('restructure check:', 'FAILED' if fails else 'passed', f'({ENGINE}, {WIDTH}px, {BASE})')
sys.exit(1 if fails else 0)
