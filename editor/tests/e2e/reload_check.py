#!/usr/bin/env python3
"""Reload check in a real browser: every lesson's "Try it", then a reload, keeps the project as it was.

    python3 tests/e2e/reload_check.py [BASE_URL] [STORYMODS_DIR] [chromium|firefox]

BASE_URL defaults to http://127.0.0.1:4831/ (serve `npx vite build` output there); STORYMODS_DIR holds the game's
index files (game-index.json, dialogue-index-StoryPack_Rizia.json), read only. Each round starts in a new browser
profile. For each lesson: Try it, reload, open every conversation, reload again; the saved project must not change,
no step may be added, and no conversation may show a problem it didn't have. Exits 1 on a failure.
"""
import json, os, re, sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4831/'
SM = sys.argv[2] if len(sys.argv) > 2 else os.path.expanduser('~/.local/share/Steam/steamapps/common/Suzerain/StoryMods')
ENGINE = sys.argv[3] if len(sys.argv) > 3 else 'chromium'
HERE = os.path.dirname(os.path.abspath(__file__))
LESSONS = re.findall(r"^    id: '([^']+)'", open(os.path.join(HERE, '../../src/lib/lessons.ts')).read(), re.M)

GET = """() => new Promise(res => { const q = indexedDB.open('modkit'); q.onsuccess = () => {
  const g = q.result.transaction('kv').objectStore('kv').get('project'); g.onsuccess = () => res(g.result); }; })"""
# blocks of every kind, counted through options, tests and sections
STEPS = """(text) => { const n = {}; const walk = bs => { for (const b of bs || []) { n[b.t] = (n[b.t] || 0) + 1;
  if (b.t === 'if') { walk(b.then); walk(b.else); } if (b.t === 'choice') for (const o of b.options) walk(o.body); } };
  for (const c of JSON.parse(text).conversations) { walk(c.body); for (const s of c.sections) walk(s.body); } return n; }"""

fails = 0
def ok(cond, what):
    global fails
    if not cond: fails += 1; print('FAIL', what)

def normal(text):
    # an opened project gains a newer editor's defaults (a conversation's `repeats`): not a change
    m = json.loads(text)
    for c in m['conversations']: c.setdefault('repeats', [])
    return json.dumps(m, sort_keys=True)

def problems(pg):
    t = pg.locator('main').inner_text()
    return 'No problems found.' in t, t.count('+ Continue at') , t

with sync_playwright() as p:
    br = (p.chromium.launch(channel='chrome', headless=True) if ENGINE == 'chrome' else getattr(p, ENGINE).launch(headless=True))  # 'chrome': Google Chrome itself
    def fresh():
        ctx = br.new_context(viewport={'width': 1366, 'height': 768})
        pg = ctx.new_page()
        pg.on('dialog', lambda d: d.accept())
        pg.on('pageerror', lambda e: ok(False, f'page error: {e}'))
        pg.goto(BASE + '#/setup'); pg.wait_for_timeout(800)
        pg.locator('input[type=file][multiple]').first.set_input_files([f'{SM}/game-index.json', f'{SM}/dialogue-index-StoryPack_Rizia.json'])
        pg.wait_for_function("document.body.innerText.includes('Dialogue index connected')", timeout=60000)
        return ctx, pg
    def visit_all(pg, n):
        out = []
        for i in range(n):
            pg.goto(BASE + f'#/write/{i}'); pg.wait_for_timeout(900)
            out.append(problems(pg)[:2])
        return out

    def check(pg, label):
        before = pg.evaluate(GET)
        n = len(json.loads(before)['conversations'])
        seen = visit_all(pg, n)
        for wait in (0, 300):
            pg.wait_for_timeout(wait); pg.reload(); pg.wait_for_timeout(2500)
            after = visit_all(pg, n)
            now = pg.evaluate(GET)
            ok(normal(now) == normal(before), f'{label}: saved project changed after a reload')
            ok(pg.evaluate(STEPS, now) == pg.evaluate(STEPS, before), f'{label}: steps {pg.evaluate(STEPS, before)} became {pg.evaluate(STEPS, now)}')
            ok(after == seen, f'{label}: conversations after a reload {after}, before {seen}')

    everything = fresh()
    for l in LESSONS:
        ctx, pg = fresh()
        for page in (pg, everything[1]):
            page.goto(BASE + '#/learn/' + l); page.wait_for_timeout(500)
            btn = page.locator('button.primary').filter(has_text=re.compile('^Add'))
            if not btn.count(): break
            btn.first.click(); page.wait_for_timeout(800)
        else:
            check(pg, f'lesson {l}'); print('checked', l)
        ctx.close()
    check(everything[1], 'every lesson in one project'); print('checked every lesson in one project')
    everything[0].close(); br.close()

print('reload check:', 'FAILED' if fails else 'passed', f'({ENGINE}, {BASE})')
sys.exit(1 if fails else 0)
