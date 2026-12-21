#!/usr/bin/env python3
"""Wizards used start to finish in a real browser: a decision's option reworded (Rewrite something in the game), an
answer and its button changed (Change a game conversation), a new turn. Each result must be in the project and fit.

    python3 tests/e2e/wizards_check.py [BASE_URL] [STORYMODS_DIR] [chrome|chromium|firefox] [WIDTH] [SHOTS_DIR]
"""
import json, os, re, sys, tempfile, traceback
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4831/'
SM = sys.argv[2] if len(sys.argv) > 2 else os.path.expanduser('~/.local/share/Steam/steamapps/common/Suzerain/StoryMods')
ENGINE = sys.argv[3] if len(sys.argv) > 3 else 'chrome'
WIDTH = int(sys.argv[4]) if len(sys.argv) > 4 else 1422
SHOTS = sys.argv[5] if len(sys.argv) > 5 else tempfile.mkdtemp(prefix='wizards-check-')
os.makedirs(SHOTS, exist_ok=True)
GET = """() => new Promise(res => { const q = indexedDB.open('modkit'); q.onsuccess = () => {
  const g = q.result.transaction('kv').objectStore('kv').get('project'); g.onsuccess = () => res(g.result); }; })"""
TAG = f'{ENGINE}-{WIDTH}'
fails = 0
def ok(cond, what):
    global fails
    print('ok  ' if cond else 'FAIL', what)
    if not cond: fails += 1

with sync_playwright() as p:
    br = p.chromium.launch(channel='chrome', headless=True) if ENGINE == 'chrome' else getattr(p, ENGINE).launch(headless=True)
    phone = WIDTH < 600
    ctx = br.new_context(viewport={'width': WIDTH, 'height': 800 if phone else 860}, device_scale_factor=2 if phone else 1.35, has_touch=phone)
    pg = ctx.new_page(); pg.set_default_timeout(6000)
    pg.on('dialog', lambda d: d.accept())
    pg.on('pageerror', lambda e: ok(False, f'page error: {e}'))
    W = pg.locator('.wz')
    def look(name):
        pg.evaluate('() => scrollTo(0, document.body.scrollHeight)'); pg.wait_for_timeout(250)
        pg.screenshot(path=f'{SHOTS}/{TAG}-{name}.png')
        w = pg.evaluate('() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]')
        ok(w[0] <= w[1], f'{name}: no sideways scrolling ({w[0]} <= {w[1]})')
    def project(): pg.wait_for_timeout(900); return json.loads(pg.evaluate(GET))
    def begin(what):
        pg.goto(BASE + '#/contents'); pg.wait_for_timeout(500)
        if not pg.locator('.side').is_visible(): pg.locator('.drawerbtn').click(); pg.wait_for_timeout(300)
        pg.locator('.side .make li button.mk', has_text=what).first.click(); pg.wait_for_timeout(400)
    def nxt(): W.get_by_role('button', name='Next', exact=True).click(); pg.wait_for_timeout(300)
    def find(words, nth=0):
        c = W.locator('.dbody input[role=combobox]').nth(nth); c.click(); c.fill(words); pg.wait_for_timeout(500); pg.keyboard.press('Enter'); pg.wait_for_timeout(400)
    def step(name, f):
        try: f()
        except Exception as e: ok(False, f'{name}: {type(e).__name__} {str(e).splitlines()[0]}'); traceback.print_exc(limit=2); pg.screenshot(path=f'{SHOTS}/{TAG}-{name}-failed.png'); pg.goto(BASE + '#/write')

    pg.goto(BASE + '#/setup'); pg.wait_for_timeout(800)
    pg.locator('input[type=file][multiple]').first.set_input_files([f'{SM}/{f}' for f in ('game-index.json', 'dialogue-index-StoryPack_Rizia.json', 'records-StoryPack_Rizia.json')])
    pg.wait_for_function("document.body.innerText.includes('Dialogue index connected')", timeout=60000); pg.wait_for_timeout(1500)

    def rewrite():
        begin('Rewrite game text')
        W.locator('.dbody label, .dbody button', has_text='decision').first.click(); pg.wait_for_timeout(200); nxt()
        find('Resistance Funding in Zille'); look('rewrite-find'); nxt()
        sel = W.locator('select'); names = sel.locator('option').all_inner_texts()
        ok(any(n.startswith('Option 1') for n in names), f'a decision’s options are among its parts: {names[:4]}')
        value = next(o.get_attribute('value') for o in sel.locator('option').all() if o.inner_text().startswith('Option 1'))
        sel.select_option(value); pg.wait_for_timeout(200)
        W.locator('textarea').fill('Send them bread, not rifles'); look('rewrite-words'); nxt(); nxt(); look('rewrite-check')
        W.get_by_role('button', name='Make the change').click(); pg.wait_for_timeout(900)
        it = project()['items'][-1]
        ok(it['type'] == 'textedit' and it['field'] == value and it['text'] == 'Send them bread, not rifles', f'the edit is made: {it.get("target")} {it.get("field")}')
        body = pg.locator('main').inner_text(); ok('Option 1' in body, 'its page names the option')
        if not phone: ok('Resistance Funding in Zille' in pg.locator('.card h5').first.inner_text(), 'the preview has the decision’s title: ' + pg.locator('.card h5').first.inner_text()); look('rewrite-page')
        pg.goto(BASE + '#/test'); pg.wait_for_timeout(900); t = pg.locator('main').inner_text()
        ok('won’t' not in t or 'won’t be applied' not in t, 'Test in game finds no problem with it'); look('rewrite-test')
    step('rewrite', rewrite)

    def gameconv():
        begin('Edit a game conversation')
        find('Coronation'); look('gameconv-1'); n = 0
        while W.count() and n < 8 and W.get_by_role('button', name='Next', exact=True).count():
            s = W.locator('input[placeholder*="ind"], input[type=search]').last
            if s.count() and s.is_visible() and not W.get_by_role('button', name='Next', exact=True).is_enabled():
                s.fill('given a voice'); pg.wait_for_timeout(500)
                r = W.locator('button, [role=option]', has_text='given a voice'); r.first.click(); pg.wait_for_timeout(400)
            t = W.locator('textarea')
            if t.count() and not W.get_by_role('button', name='Next', exact=True).is_enabled(): t.first.fill('"Bread before ballots."'); pg.wait_for_timeout(300)
            look(f'gameconv-{n + 2}')
            if not W.get_by_role('button', name='Next', exact=True).is_enabled(): break
            nxt(); n += 1
        look('gameconv-last')
        W.locator('button', has_text=re.compile('^(Make|Add|Create)')).last.click(); pg.wait_for_timeout(900)
        it = project()['items'][-1]; ok(it['type'] == 'convedit' and len(it['edits']) == 1, f'the change is made: {json.dumps(it.get("edits"), ensure_ascii=False)[:300]}')
        look('gameconv-page')
    step('gameconv', gameconv)

    def turn():
        begin('New turn'); n = 0
        while W.count() and n < 8 and W.get_by_role('button', name='Next', exact=True).count():
            for f in W.locator('.dbody input[type=text]:not([role=combobox]), .dbody input:not([type]):not([role=combobox]), .dbody textarea').all():
                if f.is_visible() and not f.input_value(): f.fill('The long winter')
            pg.wait_for_timeout(200)
            for c in W.locator('.dbody select').all():
                if c.input_value() in ('', '0') and c.locator('option').count() > 1: c.select_option(index=1)
            if not W.get_by_role('button', name='Next', exact=True).is_enabled():
                for i in range(W.locator('.dbody input[role=combobox]').count()):
                    c = W.locator('.dbody input[role=combobox]').nth(i)
                    if not c.input_value(): c.click(); pg.wait_for_timeout(400); pg.keyboard.press('ArrowDown'); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
            look(f'turn-{n + 1}')
            if not W.get_by_role('button', name='Next', exact=True).is_enabled(): break
            nxt(); n += 1
        look('turn-last'); W.locator('button', has_text=re.compile('^(Make|Add|Create)')).last.click(); pg.wait_for_timeout(900)
        ok(any(i['type'] == 'turn' for i in project()['items']), 'the turn is made'); look('turn-page')
    step('turn', turn)
    br.close()
print(f'{TAG}: ' + (f'{fails} FAILED' if fails else 'all passed') + f'; screenshots in {SHOTS}')
sys.exit(1 if fails else 0)
