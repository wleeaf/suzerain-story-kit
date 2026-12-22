#!/usr/bin/env python3
"""Adding and dragging steps in a real browser: a new step goes right under the selected row (at the top level, in the
middle of an option, under an option, a choice and a test), the bar at the bottom adds at the end; a row dragged by the
mouse goes where its line shows (up, down, into an option, out of it, an option in its menu), Escape and a drop in
place change nothing, undo takes a drag back, and a finger drags by the handle while the rest of a row scrolls.

    python3 tests/e2e/drag_check.py [BASE_URL] [STORYMODS_DIR] [chrome|chromium|firefox] [WIDTH] [SHOTS_DIR]
"""
import json, os, re, sys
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
    pg = br.new_context(viewport={'width': WIDTH, 'height': 800}, has_touch=ENGINE != 'firefox').new_page()
    pg.set_default_timeout(8000)
    pg.on('dialog', lambda d: d.accept()); pg.on('pageerror', lambda e: ok(False, f'page error: {e}'))
    pg.goto(BASE + '#/setup'); pg.wait_for_timeout(800)
    pg.locator('input[type=file][multiple]').first.set_input_files([f'{SM}/game-index.json', f'{SM}/dialogue-index-StoryPack_Rizia.json'])
    pg.wait_for_function("document.body.innerText.includes('Dialogue index connected')", timeout=60000)
    pg.goto(BASE + '#/learn/first'); pg.wait_for_timeout(600)
    pg.locator('button.primary').filter(has_text=re.compile('^Add')).first.click(); pg.wait_for_timeout(1200)
    n = [0]
    def shot(name):
        n[0] += 1
        if SHOTS: pg.screenshot(path=f'{SHOTS}/drag-{ENGINE}-{WIDTH}-{n[0]:02d}-{name}.png')
    def body(): return json.loads(pg.evaluate(GET))['conversations'][0]['body']
    def short(b): return b['text'][:8] if b['t'] == 'line' else b['t']
    def tree(bs=None):
        out = []
        for b in body() if bs is None else bs:
            if b['t'] == 'choice': out.append(['choice'] + [[o['menu'][:4]] + tree(o['body']) for o in b['options']])
            elif b['t'] == 'if': out.append(['if', tree(b['then']), tree(b['else'])])
            else: out.append(short(b))
        return out
    def until(want, what):
        for _ in range(24):
            if tree() == want: break
            pg.wait_for_timeout(150)
        got = tree(); ok(got == want, what if got == want else f'{what}:\n       got  {got}\n       want {want}')
    def row(text): return pg.locator('main [data-row]').filter(has_text=text).first
    def line(text): return pg.locator(f'main [data-row="{ids()[text]}"]')
    def ids():
        m = {}
        def walk(bs):
            for b in bs:
                m[short(b)] = b['id']
                for o in b.get('options', []): m[o['menu'][:4]] = f"{b['id']}:{o['id']}"; walk(o['body'])
                walk(b.get('then', [])); walk(b.get('else', []))
        walk(body()); return m
    def select(text): line(text).locator('.no').click(); pg.wait_for_timeout(200)
    def bar(label): return pg.locator(f'main .addrow[aria-label="{label}"]')
    def add(label, what, text=''):
        bar(label).get_by_role('button', name=what, exact=True).click(); pg.wait_for_timeout(300)
        if text: pg.keyboard.type(text); pg.wait_for_timeout(500)
    def undo():
        pg.evaluate('document.activeElement?.blur()'); pg.keyboard.press('Control+z'); pg.wait_for_timeout(500)

    t = tree(); print('start', t)
    a, b_, (_, A, B), d = t[0], t[1], t[2], t[3]
    # --- adding ---
    select(a); add('Add right under this', '+ Line', 'NEW1.')
    until([a, 'NEW1.', b_, ['choice', A, B], d], 'a line goes right under the selected one')
    ok(bar('At the end').count() == 1, 'the bar at the bottom says that it adds at the end'); shot('added')
    add('Add right under this', '+ Line', 'NEW2.')
    until([a, 'NEW1.', 'NEW2.', b_, ['choice', A, B], d], 'and the next one right under that')
    select(A[1]); add('Add right under this', '+ Line', 'INA.')
    until([a, 'NEW1.', 'NEW2.', b_, ['choice', A + ['INA.'], B], d], 'in an option: under the line selected there')
    select(A[0]); shot('option'); add('If picked, then', '+ Line', 'TOPA.')
    until([a, 'NEW1.', 'NEW2.', b_, ['choice', [A[0], 'TOPA.', A[1], 'INA.'], B], d], 'an option selected: right after it')
    select('choice'); shot('choice'); add('After the choice', '+ Only if')
    until([a, 'NEW1.', 'NEW2.', b_, ['choice', [A[0], 'TOPA.', A[1], 'INA.'], B], ['if', [], []], d], 'a choice selected: under the whole of it')
    shot('if'); add('If it is true', '+ Line', 'YES.'); select('if'); add('If it isn’t', '+ Line', 'NO.')
    select('if'); add('After the test', '+ Line', 'AFTER.')
    S = [a, 'NEW1.', 'NEW2.', b_, ['choice', [A[0], 'TOPA.', A[1], 'INA.'], B], ['if', ['YES.'], ['NO.']], 'AFTER.', d]
    until(S, 'a test: into it, into its otherwise, and under it')
    select(a); add('At the end', '+ Line', 'LAST.'); until(S + ['LAST.'], 'the bar at the bottom adds at the end'); undo(); undo()
    until(S, 'undo took it back')

    # --- dragging with the mouse ---
    def spot(loc, where):
        bx = loc.bounding_box(); return bx['y'] + (3 if where == 'above' else bx['height'] - 3)
    OUT = -40 if WIDTH > 700 else -15   # to the left: out of an option (on a phone, to the edge)
    def dragto(src, dst, where, dx=0, handle=False, name='', drop=True):
        s, to = line(src), line(dst)
        pg.evaluate("t => scrollBy(0, document.querySelector(`main [data-row='${t}']`).getBoundingClientRect().top - 330)", ids()[src]); pg.wait_for_timeout(80)
        handle = handle or 'writing' in (s.get_attribute('class') or '')   # its text is for the cursor
        bx = s.bounding_box(); x = bx['x'] + (20 if handle else 70 if WIDTH < 700 else 300); y = bx['y'] + min(12, bx['height'] / 2)
        pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x, y + 9, steps=3)
        for _ in range(250):   # a place out of sight: held at the edge until the page has scrolled to it
            at = spot(to, where)
            if 110 < at < 690: break
            pg.mouse.move(x, 720 if at >= 690 else 80); pg.wait_for_timeout(40)
        pg.mouse.move(x, 400); pg.wait_for_timeout(60)   # (off the edge: the page stands still)
        pg.mouse.move(x + dx, spot(to, where), steps=8); pg.wait_for_timeout(120)
        if name: shot(name)
        seen = pg.locator('main .line').count()
        if drop: pg.mouse.up(); pg.wait_for_timeout(250)
        return seen
    dragto('NEW2.', a, 'above', name='dragging')
    until(['NEW2.', a, 'NEW1.', b_] + S[4:], 'dragged up to the top')
    dragto('NEW2.', b_, 'below')
    until([a, 'NEW1.', b_, 'NEW2.'] + S[4:], 'dragged down, past two lines')
    dragto('NEW2.', A[1], 'above', name='into')
    until([a, 'NEW1.', b_, ['choice', [A[0], 'TOPA.', 'NEW2.', A[1], 'INA.'], B]] + S[5:], 'dragged into an option')
    dragto('NEW2.', B[1], 'below', name='edge-in')
    until([a, 'NEW1.', b_, ['choice', S[4][1], B + ['NEW2.']]] + S[5:], 'to the end of the last option')
    dragto('NEW2.', B[1], 'below', dx=OUT, name='edge-out')
    now = tree()
    ok(now == [a, 'NEW1.', b_, ['choice', S[4][1], B + ['NEW2.']]] + S[5:] or 'NEW2.' in now, 'a drop beside its own place is safe')
    dragto('NEW2.', 'if', 'above', dx=OUT)
    until([a, 'NEW1.', b_, S[4], 'NEW2.'] + S[5:], 'out of the option: between the choice and the test')
    dragto('AFTER.', 'YES.', 'above', handle=True)
    until([a, 'NEW1.', b_, S[4], 'NEW2.', ['if', ['AFTER.', 'YES.'], ['NO.']], d], 'by its handle, into a test')
    dragto(A[0], 'NEW2.', 'above', name='option-drag')
    C2 = ['choice', B, S[4][1]]
    until([a, 'NEW1.', b_, C2, 'NEW2.', ['if', ['AFTER.', 'YES.'], ['NO.']], d], 'an option goes below the other, with its lines')
    dragto('choice', a, 'above')
    T = [C2, a, 'NEW1.', b_, 'NEW2.', ['if', ['AFTER.', 'YES.'], ['NO.']], d]
    until(T, 'a choice moves whole')
    undo(); until([a, 'NEW1.', b_, C2] + T[4:], 'one undo takes the drag back')
    ok(dragto('NEW1.', 'NEW1.', 'below') == 0, 'over its own place no line shows'); until([a, 'NEW1.', b_, C2] + T[4:], 'and nothing changes')
    dragto('NEW1.', d, 'below', drop=False); pg.keyboard.press('Escape'); pg.mouse.up(); pg.wait_for_timeout(300)
    until([a, 'NEW1.', b_, C2] + T[4:], 'Escape leaves it where it was')
    # a row being written is dragged by its handle; its text is left to the mouse
    select(b_); bx = line(b_).locator('textarea').bounding_box()
    pg.mouse.move(bx['x'] + 20, bx['y'] + 10); pg.mouse.down(); pg.mouse.move(bx['x'] + 90, bx['y'] + 40, steps=4)
    ok(pg.locator('main .chip').count() == 0, 'selecting text in a line doesn’t drag it'); pg.mouse.up()
    dragto(b_, a, 'above', handle=True); until([b_, a, 'NEW1.', C2] + T[4:], 'a line being written moves by its handle')
    pg.keyboard.press('Escape')
    # an "Otherwise" with nothing in it: hidden until a step is dragged, then a place like any other
    dragto('NO.', b_, 'above', dx=OUT); pg.keyboard.press('Escape'); select(a); pg.keyboard.press('Escape')
    E = [x if x[0] != 'if' else ['if', x[1], []] for x in T[4:]]
    until(['NO.', b_, a, 'NEW1.', C2] + E, 'the last step of “Otherwise” goes out'); ok(pg.locator('main .lab').count() == 0, 'its label goes too')
    s = line('NEW2.'); pg.evaluate("t => scrollBy(0, document.querySelector(`main [data-row='${t}']`).getBoundingClientRect().top - 330)", ids()['NEW2.']); pg.wait_for_timeout(80)
    bx = s.bounding_box(); x = bx['x'] + (70 if WIDTH < 700 else 300); pg.mouse.move(x, bx['y'] + 10); pg.mouse.down(); pg.mouse.move(x, bx['y'] + 20, steps=3); pg.wait_for_timeout(150)
    lab = pg.locator('main .lab.slot').bounding_box(); pg.mouse.move(x, lab['y'] + lab['height'] / 2, steps=6); pg.wait_for_timeout(120); shot('otherwise')
    ok('Otherwise' in pg.locator('main .chip').inner_text(), 'the pointer says “Otherwise”'); pg.mouse.up(); pg.wait_for_timeout(250)
    until(['NO.', b_, a, 'NEW1.', C2] + [['if', E[1][1], ['NEW2.']] if x[0] == 'if' else x for x in E if x != 'NEW2.'], 'a step goes into the empty “Otherwise”')
    undo(); undo(); until([b_, a, 'NEW1.', C2] + T[4:], 'and back')
    # the page scrolls along at its edge
    pg.set_viewport_size({'width': WIDTH, 'height': 420}); pg.evaluate('scrollTo(0, 0)'); s = line(b_); s.scroll_into_view_if_needed(); pg.wait_for_timeout(200)
    bx = s.bounding_box(); y0 = pg.evaluate('scrollY'); pg.mouse.move(bx['x'] + 20, bx['y'] + 12); pg.mouse.down(); pg.mouse.move(bx['x'] + 20, 400, steps=6); pg.wait_for_timeout(700)
    ok(pg.evaluate('scrollY') > y0 + 60, 'the page scrolls while a row is held at its edge'); pg.keyboard.press('Escape'); pg.mouse.up()
    pg.set_viewport_size({'width': WIDTH, 'height': 800})

    # --- a finger (Chrome only: real touch input) ---
    if ENGINE != 'firefox':
        cdp = pg.context.new_cdp_session(pg)
        def touch(kind, x=0, y=0): cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [] if kind == 'touchEnd' else [{'x': x, 'y': y}]})
        def swipe(src, dst, x_off):
            line(src).scroll_into_view_if_needed(); pg.evaluate("t => { const r = document.querySelector(`main [data-row='${t}']`).getBoundingClientRect(); scrollBy(0, r.top - 130); }", ids()[src]); pg.wait_for_timeout(250)
            bx = line(src).bounding_box(); x = bx['x'] + x_off; y = bx['y'] + 12; to = spot(line(dst), 'below')
            touch('touchStart', x, y)
            for i in range(1, 11): touch('touchMove', x, y + (to - y) * i / 10); pg.wait_for_timeout(16)
            on = pg.locator('main .chip').count(); shot('touch') if on else None
            touch('touchEnd'); pg.wait_for_timeout(400); return on
        ok(swipe(b_, 'NEW1.', 18) == 1, 'a finger on the handle drags'); until([a, 'NEW1.', b_, C2] + T[4:], 'and drops it there')
        y0 = pg.evaluate('scrollY'); ok(swipe(b_, a, 120 if WIDTH < 700 else 300) == 0, 'a finger on the words doesn’t'); until([a, 'NEW1.', b_, C2] + T[4:], 'and moves nothing')
    now = tree(); pg.reload(); pg.wait_for_timeout(1500); ok(tree() == now, 'a reload keeps it all')
    ok(pg.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'the page isn’t wider than the window')
    br.close()
print('drag check:', 'FAILED' if fails else 'passed', f'({ENGINE}, {WIDTH}px)')
sys.exit(1 if fails else 0)
