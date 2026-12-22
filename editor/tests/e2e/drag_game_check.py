#!/usr/bin/env python3
"""Adding and dragging steps where a page has several tables: the lines two edits add to one of the game's
conversations (a step goes from one edit into the other), and a conversation's shared section (a line goes in and out).

    python3 tests/e2e/drag_game_check.py [BASE_URL] [STORYMODS_DIR] [chrome|chromium|firefox] [WIDTH] [SHOTS_DIR]
"""
import json, os, re, sys, tempfile
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4831/'
SM = sys.argv[2] if len(sys.argv) > 2 else os.path.expanduser('~/.local/share/Steam/steamapps/common/Suzerain/StoryMods')
ENGINE = sys.argv[3] if len(sys.argv) > 3 else 'chromium'
WIDTH = int(sys.argv[4]) if len(sys.argv) > 4 else 1422
SHOTS = sys.argv[5] if len(sys.argv) > 5 else ''
GET = """() => new Promise(res => { const q = indexedDB.open('modkit'); q.onsuccess = () => {
  const g = q.result.transaction('kv').objectStore('kv').get('project'); g.onsuccess = () => res(g.result); }; })"""
fails = 0
def ok(cond, what):
    global fails
    print('ok  ' if cond else 'FAIL', what)
    if not cond: fails += 1

with sync_playwright() as p:
    br = p.chromium.launch(channel='chrome') if ENGINE == 'chrome' else getattr(p, ENGINE).launch()
    pg = br.new_context(viewport={'width': WIDTH, 'height': 900}).new_page(); pg.set_default_timeout(8000)
    pg.on('dialog', lambda d: d.accept()); pg.on('pageerror', lambda e: ok(False, f'page error: {e}'))
    pg.goto(BASE + '#/setup'); pg.wait_for_timeout(800)
    pg.locator('input[type=file][multiple]').first.set_input_files([f'{SM}/game-index.json', f'{SM}/dialogue-index-StoryPack_Rizia.json'])
    pg.wait_for_function("document.body.innerText.includes('Dialogue index connected')", timeout=60000)
    def project(): return json.loads(pg.evaluate(GET))
    def until(f, want, what):
        for _ in range(24):
            if f() == want: break
            pg.wait_for_timeout(150)
        got = f(); ok(got == want, what if got == want else f'{what}: {got} (want {want})')
    def drag(src, dst, where='below'):
        s, t = (pg.locator(f'main [data-row="{i}"]') for i in (src, dst))
        pg.evaluate("t => scrollBy(0, document.querySelector(`main [data-row='${t}']`).getBoundingClientRect().top - 330)", src); pg.wait_for_timeout(150)
        b = s.bounding_box(); x = b['x'] + 20; pg.mouse.move(x, b['y'] + 10); pg.mouse.down(); pg.mouse.move(x, b['y'] + 20, steps=3)
        def at(): c = t.bounding_box(); return c['y'] + (3 if where == 'above' else c['height'] - 3)
        for _ in range(80):
            if 110 < at() < 790: break
            pg.mouse.move(x, 820 if at() >= 790 else 80); pg.wait_for_timeout(40)
        pg.mouse.move(x, at(), steps=6); pg.wait_for_timeout(120)
        if SHOTS: pg.screenshot(path=f'{SHOTS}/drag-game-{ENGINE}-{WIDTH}-{where}-{src[-4:]}.png')
        pg.mouse.up(); pg.wait_for_timeout(300)
    def here(): return pg.locator('main .addrow[aria-label="Add right under this"]')

    # --- a shared section of a conversation ---
    pg.goto(BASE + '#/learn/first'); pg.wait_for_timeout(500)
    pg.locator('button.primary').filter(has_text=re.compile('^Add')).first.click(); pg.wait_for_timeout(1000)
    def conv(): return project()['conversations'][0]
    pg.get_by_role('button', name='+ Add a shared section').click(); pg.wait_for_timeout(700)
    sec = conv()['sections'][0]['body'][0]['id']; first, second = conv()['body'][0]['id'], conv()['body'][1]['id']
    n = len(conv()['body'])
    drag(first, sec)
    until(lambda: [b['id'] for b in conv()['sections'][0]['body']], [sec, first], 'a line goes from the script into a section')
    drag(first, second, 'above')
    until(lambda: (len(conv()['body']), conv()['body'][0]['id'], len(conv()['sections'][0]['body'])), (n, first, 1), 'and back to the top of the script')
    drag(sec, second, 'below')
    until(lambda: (len(conv()['body']), conv()['sections'][0]['body']), (n + 1, []), 'the last line of a section leaves it empty')
    drag(first, conv()['body'][-1]['id'], 'below'); end = [b['id'] for b in conv()['body']]
    ok(end[-1] == first, 'down to the end of the script')

    # --- lines added to a conversation of the game ---
    dx = json.load(open(f'{SM}/dialogue-index-StoryPack_Rizia.json', encoding='utf-8-sig'))
    name = next(c['name'] for c in dx['conversations'] if 'Vina' in c['name'])
    pf = os.path.join(tempfile.mkdtemp(), 'project.modkit.json')
    json.dump({**project(), 'conversations': [], 'images': [], 'items': [{'id': 'ce1', 'type': 'convedit', 'key': 'MyMod_Changes', 'title': 'My changes', 'conversation': name, 'edits': []}]}, open(pf, 'w'))
    pg.goto(BASE + '#/write'); pg.wait_for_timeout(500)
    pg.locator('input[accept*=".zip"]').first.set_input_files(pf); pg.wait_for_timeout(1500)
    pg.goto(BASE + '#/write/item/ce1'); pg.wait_for_timeout(1200)
    def edits(): return project()['items'][0]['edits']
    def texts(): return [[b.get('text', b['t']) for b in e['body']] for e in edits()]
    lines = pg.locator('main .tbl button.g.k-line')
    def after(k, *words):
        lines.nth(k).click(); pg.wait_for_timeout(200)
        pg.locator('.quick').get_by_role('button', name='Add lines after', exact=True).click(); pg.wait_for_timeout(400)
        for i, w in enumerate(words):
            if i: pg.keyboard.press('Enter'); pg.wait_for_timeout(100)
            pg.keyboard.type(w)
        pg.wait_for_timeout(300)
    after(0, 'One.', 'Two.'); after(2, 'Three.')
    until(texts, [['One.', 'Two.'], ['Three.']], 'lines added after two lines of the game')
    a, b = (e['body'][0]['id'] for e in edits())
    pg.locator(f'main [data-row="{a}"] .no').click(); pg.wait_for_timeout(200)
    here().get_by_role('button', name='+ Line', exact=True).click(); pg.wait_for_timeout(200); pg.keyboard.type('Between.')
    until(texts, [['One.', 'Between.', 'Two.'], ['Three.']], 'a new one goes right under the selected one')
    drag(edits()[0]['body'][1]['id'], b)
    until(texts, [['One.', 'Two.'], ['Three.', 'Between.']], 'and is dragged into the other edit')
    drag(b, a, 'above')
    until(texts, [['Three.', 'One.', 'Two.'], ['Between.']], 'and one goes the other way')
    ok(pg.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'the page isn’t wider than the window')
    br.close()
print('drag game check:', 'FAILED' if fails else 'passed', f'({ENGINE}, {WIDTH}px)')
sys.exit(1 if fails else 0)
