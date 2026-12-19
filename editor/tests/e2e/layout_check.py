#!/usr/bin/env python3
"""The whole site's layout in a real browser: every page (start, your mod, contents, set up with what's new, learn, a
lesson, test, help, memory, music, translations, code, a conversation, a form), scrolled to the bottom, with a full-page
screenshot of each. Fails on a page error or sideways scrolling; lists text that doesn't fit its box (a button, a
sidebar item, the top bar or status bar cut short or ellipsised) so a font or wording change can be checked.

    python3 tests/e2e/layout_check.py [BASE_URL] [STORYMODS_DIR] [chromium|firefox] [WIDTH] [SHOTS_DIR]

BASE_URL defaults to http://127.0.0.1:4831/ (serve `npx vite build` output there); STORYMODS_DIR holds the game's
index files, read only. WIDTH 390 checks the phone layout (the sidebar drawer too). Exits 1 on a failure.
"""
import os, re, sys, tempfile
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4831/'
SM = sys.argv[2] if len(sys.argv) > 2 else os.path.expanduser('~/.local/share/Steam/steamapps/common/Suzerain/StoryMods')
ENGINE = sys.argv[3] if len(sys.argv) > 3 else 'chromium'
WIDTH = int(sys.argv[4]) if len(sys.argv) > 4 else 1422
SHOTS = sys.argv[5] if len(sys.argv) > 5 else tempfile.mkdtemp(prefix='layout-check-')
os.makedirs(SHOTS, exist_ok=True)
TAG = f'{ENGINE}-{WIDTH}'
phone = WIDTH < 600

fails = 0
def ok(cond, what):
    global fails
    print('ok  ' if cond else 'FAIL', what)
    if not cond: fails += 1

# text cut short: a box whose text is wider than it (nowrap, clipped or ellipsised) in the chrome, buttons and badges
CUT = """() => {
  const sel = 'header *, .topbar *, #sidebar *, footer.status *, button, .btn, .pill, .stamp, .count, .todo, kbd, th';
  const out = [];
  for (const el of document.querySelectorAll(sel)) {
    if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || !el.textContent.trim() || el.clientWidth <= 1) continue;   // hidden, or only for screen readers
    if ([...el.children].some(c => c.textContent.trim() === el.textContent.trim())) continue;   // its child has the text
    if (el.scrollWidth > el.clientWidth + 1 && (cs.overflowX !== 'visible' || cs.textOverflow === 'ellipsis' || cs.whiteSpace === 'nowrap')) {
      const r = el.getBoundingClientRect();
      out.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} “${el.textContent.trim().replace(/\\s+/g, ' ').slice(0, 50)}” ${el.scrollWidth}>${el.clientWidth}${r.right > innerWidth ? ' (off screen)' : ''}`);
    }
  }
  return out;
}"""

with sync_playwright() as p:
    br = (p.chromium.launch(channel='chrome', headless=True) if ENGINE == 'chrome' else getattr(p, ENGINE).launch(headless=True))  # 'chrome': Google Chrome itself
    ctx = br.new_context(viewport={'width': WIDTH, 'height': 860 if not phone else 800}, device_scale_factor=1.35 if not phone else 2, has_touch=phone)
    pg = ctx.new_page()
    pg.on('dialog', lambda d: d.accept())
    pg.on('pageerror', lambda e: ok(False, f'page error: {e}'))
    pg.goto(BASE + '#/setup'); pg.wait_for_timeout(800)
    pg.locator('input[type=file][multiple]').first.set_input_files([f'{SM}/game-index.json', f'{SM}/dialogue-index-StoryPack_Rizia.json'])
    pg.wait_for_function("document.body.innerText.includes('Dialogue index connected')", timeout=60000)
    ok(pg.evaluate("() => document.fonts.ready.then(() => [...document.fonts].some(f => f.family.includes('Libre Franklin') && f.status === 'loaded'))"), 'Libre Franklin is loaded')
    fam = pg.evaluate("() => getComputedStyle(document.body).fontFamily")
    print('     body font:', fam)
    # tabular figures (the editor's Libre Franklin has them added, scripts/fonts/build_franklin.py): in the status bar
    # every digit is as wide as every other; in body text they stay proportional
    widths = pg.evaluate('''() => { const out = {};
      for (const [where, el] of [['status', document.querySelector('footer.status')], ['body', document.querySelector('main') || document.body]]) {
        const w = []; for (const d of '0123456789') { const s = document.createElement('span'); s.textContent = d.repeat(10); s.style.cssText = 'position:absolute;visibility:hidden;white-space:pre';
          el.appendChild(s); w.push(Math.round(s.getBoundingClientRect().width * 100) / 100); s.remove(); }
        out[where] = w; }
      return out; }''')
    ok(len(set(widths['status'])) == 1, f'status bar digits line up (tabular): {widths["status"]}')
    ok(len(set(widths['body'])) > 1, f'body text digits stay proportional: {widths["body"]}')
    pg.locator('footer.status').screenshot(path=os.path.join(SHOTS, f'{ENGINE}-{WIDTH}-statusbar.png'))
    pg.evaluate('''() => { const s = document.querySelector('footer.status'); const d = document.createElement('div'); d.id = 'tnumdemo';
      d.style.cssText = 'position:fixed;left:8px;bottom:40px;z-index:999;background:var(--bg);padding:6px 10px;border:1px solid var(--line);font-size:.9rem;line-height:1.35;font-variant-numeric:tabular-nums;color:var(--muted)';
      d.innerHTML = 'Saved 11:11 PM<br>Saved 10:48 PM<br>4.0.0.1.218 · 0.4.0<br>1 111 111<br>9 876 540'; document.body.appendChild(d); }''')
    pg.locator('#tnumdemo').screenshot(path=os.path.join(SHOTS, f'{ENGINE}-{WIDTH}-tabular.png'))
    pg.evaluate("() => document.getElementById('tnumdemo').remove()")

    # something in the mod: the first lesson's conversation and a decision
    pg.goto(BASE + '#/learn/first'); pg.wait_for_timeout(600)
    pg.locator('button.primary').filter(has_text=re.compile('^Add')).first.click(); pg.wait_for_timeout(1200)
    pg.goto(BASE + '#/learn/decision'); pg.wait_for_timeout(600)
    add = pg.locator('button.primary').filter(has_text=re.compile('^Add'))
    if add.count(): add.first.click(); pg.wait_for_timeout(1200)
    form = pg.evaluate("() => location.hash") if '/write/item/' in pg.evaluate("() => location.hash") else ''

    pages = [('start', '#/'), ('mod', '#/write'), ('contents', '#/contents'), ('setup', '#/setup'), ('learn', '#/learn'),
             ('lesson', '#/learn/first'), ('test', '#/test'), ('help', '#/help'), ('memory', '#/write/memory'),
             ('audio', '#/write/audio'), ('translations', '#/write/translations'), ('code', '#/write/code'), ('conversation', '#/write/0')]
    if form: pages.append(('form', form))
    cuts = {}
    for name, h in pages:
        pg.goto(BASE + h); pg.wait_for_timeout(900)
        if name == 'setup':
            for d in pg.locator('details.news').all(): d.locator('summary').click(); pg.wait_for_timeout(100)
        w = pg.evaluate('() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]')
        ok(w[0] <= w[1], f'{name}: no sideways scrolling ({w[0]} <= {w[1]})')
        pg.evaluate('() => scrollTo(0, document.documentElement.scrollHeight)'); pg.wait_for_timeout(250)
        for c in pg.evaluate(CUT): cuts.setdefault(c, []).append(name)
        pg.screenshot(path=f'{SHOTS}/{TAG}-{name}.png', full_page=True)
    if phone:
        pg.goto(BASE + '#/write'); pg.wait_for_timeout(600)
        pg.locator('button[aria-controls="sidebar"]').click(); pg.wait_for_timeout(400)
        for c in pg.evaluate(CUT): cuts.setdefault(c, []).append('drawer')
        pg.screenshot(path=f'{SHOTS}/{TAG}-drawer.png')
    for c, where in cuts.items(): print('     cut short:', c, '·', ', '.join(dict.fromkeys(where)))
    br.close()
print('layout check:', 'FAILED' if fails else 'passed', f'({ENGINE}, {WIDTH}px, {BASE}); screenshots in {SHOTS}')
sys.exit(1 if fails else 0)
