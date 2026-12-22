#!/usr/bin/env python3
"""Dragging the game's own lines and answers in a game conversation edit: where they go, what the mod keeps, putting them
back, picking the place with a click, and a test's empty "Otherwise" that shows while a line is dragged.

    python3 tests/e2e/move_game_check.py [BASE_URL] [STORYMODS_DIR] [chrome|chromium|firefox] [WIDTH] [SHOTS_DIR]
"""
import json, os, sys, tempfile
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
    touch = ENGINE != 'firefox' and WIDTH < 700
    pg = br.new_context(viewport={'width': WIDTH, 'height': 900}, has_touch=touch).new_page(); pg.set_default_timeout(8000)
    pg.on('dialog', lambda d: d.accept()); pg.on('pageerror', lambda e: ok(False, f'page error: {e}'))
    pg.goto(BASE + '#/setup'); pg.wait_for_timeout(800)
    pg.locator('input[type=file][multiple]').first.set_input_files([f'{SM}/game-index.json', f'{SM}/dialogue-index-StoryPack_Rizia.json'])
    pg.wait_for_function("document.body.innerText.includes('Dialogue index connected')", timeout=60000)
    def project(): return json.loads(pg.evaluate(GET))
    def shot(name):
        if SHOTS: pg.screenshot(path=f'{SHOTS}/move-{ENGINE}-{WIDTH}-{name}.png')
    def openconv(name):
        pf = os.path.join(tempfile.mkdtemp(), 'project.modkit.json')
        json.dump({**project(), 'conversations': [], 'images': [], 'items': [{'id': 'ce1', 'type': 'convedit', 'key': 'MyMod_Changes', 'title': 'My changes', 'conversation': name, 'edits': []}]}, open(pf, 'w'))
        pg.goto(BASE + '#/write'); pg.wait_for_timeout(400)
        pg.locator('input[accept*=".zip"]').first.set_input_files(pf); pg.wait_for_timeout(1200)
        pg.goto(BASE + '#/write/item/ce1'); pg.locator('main .tbl button.g').first.wait_for()
    def edits(): return [(e['op'], e['anchor'], e.get('place'), e.get('target'), e.get('pin')) for e in project()['items'][0]['edits']]
    def until(f, want, what):
        for _ in range(24):
            if f() == want: break
            pg.wait_for_timeout(150)
        got = f(); ok(got == want, what if got == want else f'{what}: {got} (want {want})')
    def ids(n=40): return pg.eval_on_selector_all('main .tbl button.g.k-line, main .tbl button.g.k-option', f'r => r.slice(0, {n}).map(x => x.dataset.row)')
    def swap(l, x, *, after=None, before=None):
        l = [i for i in l if i != x]; l.insert(l.index(after) + 1 if after else l.index(before), x); return l
    def row(i): return pg.locator(f'main .tbl [data-row="{i}"], main .tbl [data-gi="{i}"]').first
    def drag(src, dst, where='below', dx=0, name='', drop=True, slot=None):
        """Drags a row by its words to just above or below another (dx: sideways); `slot`: into the "Otherwise" row of that kind."""
        s = row(src)
        pg.evaluate("i => { const r = document.querySelector(`main .tbl [data-row='${i}']`); scrollBy({ top: r.getBoundingClientRect().top - 330, behavior: 'instant' }) }", src); pg.wait_for_timeout(120)
        b = s.bounding_box(); x = b['x'] + (24 if WIDTH < 700 else 90); y = b['y'] + 10
        pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x, y + 10, steps=3); pg.wait_for_timeout(120)
        ok(abs(s.bounding_box()['y'] - b['y']) < 3, 'the row stays under the pointer as the drag starts') if name else None
        t = pg.locator('main .tbl .slot').nth(slot) if slot is not None else row(dst)
        def at(): c = t.bounding_box(); return c['y'] + (4 if where == 'above' else c['height'] - 4)
        for _ in range(80):
            if 110 < at() < 790: break
            pg.mouse.move(x, 820 if at() >= 790 else 80); pg.wait_for_timeout(40)
        pg.mouse.move(x, 450); pg.wait_for_timeout(60)   # (off the edge: the page stands still)
        pg.mouse.move(x + dx, at(), steps=6); pg.wait_for_timeout(150)
        if name: shot(name)
        chip = pg.locator('.chip').inner_text() if pg.locator('.chip').count() else ''
        if drop: pg.mouse.up(); pg.wait_for_timeout(300)
        return chip

    openconv('Turn02_P_VinaTalk')
    l0 = ids(); a, b, o1, r1, o2, r2, o3, r3, meet = l0[:9]
    chip = drag(a, b, name='1-line')
    want = swap(l0, a, after=b); until(ids, want, 'a line of the game goes after another')
    until(edits, [('move', a, 'after', b, 0)], 'the mod keeps the line and the one it goes after')
    ok('low tide' not in json.dumps(project()['items']), 'and none of the game’s words')
    ok('moved' in row(a).inner_text() and 'moved' not in row(b).inner_text(), 'the row says it moved'); shot('2-moved')
    drag(a, b, 'above'); until(edits, [], 'dragged back to its place, the edit goes'); until(ids, l0, 'and the script is the game’s')

    drag(o1, r2, name='3-answer')
    until(ids, [a, b, o2, r2, o1, r1, *l0[6:]], 'an answer goes under another with its reply')
    until(edits, [('move', o1, 'after', o2, 0)], 'kept as beside that answer')
    drag(b, r2, 'below', name='4-into-answer', dx=30 if WIDTH > 700 else 0)
    until(lambda: edits()[1:], [('move', b, 'after', r2, 0)], 'a line goes into an answer’s reply')
    chip = drag(b, meet, 'above', dx=-60 if WIDTH > 700 else -22); until(lambda: edits()[1:], [('move', b, 'before', meet, 0)], 'and to where the answers meet again: one edit still')
    ok(True, f'the pointer says: {chip!r}')
    pg.locator('.quick').get_by_role('button', name='Back to where the game has it').click(); pg.wait_for_timeout(200)
    until(lambda: len(edits()), 1, 'a button puts it back')

    # Escape, and the "After your edits" view
    drag(a, o3, drop=False); pg.keyboard.press('Escape'); pg.mouse.up(); pg.wait_for_timeout(200)
    until(lambda: len(edits()), 1, 'Escape leaves it where it was'); ok(pg.locator('.slot').count() == 0 and pg.locator('.chip').count() == 0, 'and nothing of the drag stays')
    pg.get_by_role('button', name='After your edits').click(); pg.wait_for_timeout(500)
    ok(ids()[:6] == [a, b, o2, r2, o3, r3] or ids()[:6] == [a, b, o2, r2, o1, r1], 'the script after the edits has the answers in the new order'); shot('5-after')
    pg.get_by_role('button', name='The game’s script').click(); pg.wait_for_timeout(300)
    errs = pg.locator('.problems, .pbs').all_inner_texts(); ok(not any('won’t be applied' in t for t in errs), 'no problem is reported')

    # picked with a click
    row(a).click(); pg.locator('.quick').get_by_role('button', name='Move it…').click(); pg.wait_for_timeout(200)
    ok('play after' in pg.locator('.pickbar').inner_text(), '“Move it…” asks for the line'); shot('6-pick')
    row(o3).click(); pg.wait_for_timeout(300)
    until(lambda: edits()[1:], [('move', a, 'after', o3, 0)], 'and puts it after the one clicked')

    # the edit's lines go with the line; the words stay with it
    row(a).click(); pg.locator('.quick').get_by_role('button', name='Add lines after', exact=True).click(); pg.wait_for_timeout(300); pg.keyboard.type('Added.'); pg.wait_for_timeout(200)
    drag(a, meet, 'below', name='7-with-lines')
    until(lambda: [e[:4] for e in edits() if e[0] == 'move' and e[1] == a], [('move', a, 'after', meet, )], 'a moved line with lines added after it moves again')
    if SHOTS: row(a).scroll_into_view_if_needed(); shot('8-with-lines')

    # a test's empty "Otherwise"
    openconv('Turn01_Start_Coronation'); l1 = ids(60)
    test = pg.evaluate("""() => { const r = [...document.querySelectorAll('main .tbl > button.g, main .tbl > div.l')];
      const i = r.findIndex((x, i) => i > 20 && x.classList.contains('k-if') && r[i-1].classList.contains('k-line') && r[i+1].classList.contains('k-line') && !r[i+2].classList.contains('k-else'));
      return [r[i-1].dataset.row, r[i].dataset.row, r[i+1].dataset.row, r[i+2].dataset.row, i]; }""")
    prev, cond, inside, nxt, _ = test
    ok(pg.locator('.slot').count() == 0, 'no empty “Otherwise” in the script at rest')
    s = row(prev); pg.evaluate("i => scrollBy({ top: document.querySelector(`main .tbl [data-row='${i}']`).getBoundingClientRect().top - 330, behavior: 'instant' })", prev); pg.wait_for_timeout(120)
    bb = s.bounding_box(); x = bb['x'] + (24 if WIDTH < 700 else 90); pg.mouse.move(x, bb['y'] + 10); pg.mouse.down(); pg.mouse.move(x, bb['y'] + 22, steps=3); pg.wait_for_timeout(200)
    k = pg.evaluate("""c => { const r = [...document.querySelectorAll('main .tbl > *')]; const i = r.findIndex(x => x.dataset.row === c); const s = r.slice(i).find(x => x.classList.contains('slot')); return [...document.querySelectorAll('.slot')].indexOf(s); }""", cond)
    sb = pg.locator('.slot').nth(k).bounding_box(); pg.mouse.move(x + 4, sb['y'] + sb['height'] / 2, steps=6); pg.wait_for_timeout(200); shot('9-otherwise')
    ok('Otherwise' in pg.locator('.chip').inner_text(), 'over the empty “Otherwise” the pointer says so'); pg.mouse.up(); pg.wait_for_timeout(300)
    until(edits, [('move', prev, 'after', cond, 1)], 'a line goes into a test’s empty “Otherwise”')
    ok(pg.locator('main .tbl .k-else').count() >= 1, 'which the script shows from then on'); shot('10-in-otherwise')
    ok(pg.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'the page isn’t wider than the window')

    if touch:
        # a finger on the handle drags; on the words it scrolls
        c = pg.context.new_cdp_session(pg); openconv('Turn02_P_VinaTalk'); pg.wait_for_timeout(300)
        s, t = row(a).bounding_box(), row(b).bounding_box(); y0 = pg.evaluate('scrollY')
        def go(x, y1, y2):
            c.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y1}]})
            for i in range(1, 9): c.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y1 + (y2 - y1) * i / 8}]}); pg.wait_for_timeout(30)
            c.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(400)
        go(s['x'] + 20, s['y'] + 10, t['y'] + t['height'] - 4)
        until(edits, [('move', a, 'after', b, 0)], 'a finger on the number drags the line')
    br.close()
print('move game check:', 'FAILED' if fails else 'passed', f'({ENGINE}, {WIDTH}px)')
sys.exit(1 if fails else 0)
