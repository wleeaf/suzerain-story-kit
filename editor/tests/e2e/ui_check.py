#!/usr/bin/env python3
"""The editor's forms used as a writer uses them, in a real browser: a game line taken out and lines added after it, new
words for an answer (and its button), the script's keys, picking a line, the search in it; the translations list while
writing; wizards closed with something entered in them; the search palette's focus; the lesson bar; the scene order.

    python3 tests/e2e/ui_check.py [BASE_URL] [STORYMODS_DIR] [chrome|chromium|firefox] [WIDTH] [SHOTS_DIR]
"""
import json, os, sys, tempfile, traceback
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4831/'
SM = sys.argv[2] if len(sys.argv) > 2 else os.path.expanduser('~/.local/share/Steam/steamapps/common/Suzerain/StoryMods')
ENGINE = sys.argv[3] if len(sys.argv) > 3 else 'chrome'
WIDTH = int(sys.argv[4]) if len(sys.argv) > 4 else 1422
SHOTS = sys.argv[5] if len(sys.argv) > 5 else tempfile.mkdtemp(prefix='ui-check-')
os.makedirs(SHOTS, exist_ok=True)
GET = """() => new Promise(res => { const q = indexedDB.open('modkit'); q.onsuccess = () => {
  const g = q.result.transaction('kv').objectStore('kv').get('project'); g.onsuccess = () => res(g.result); }; })"""
TAG = f'{ENGINE}-{WIDTH}'
VINA, BEACH = 'Turn02_P_VinaTalk', 'Meet you at the beach!'
CORO, VOICE = 'Turn01_Start_Coronation', 'Only when the people of Rizia are given a voice'
dx = json.load(open(f'{SM}/dialogue-index-StoryPack_Rizia.json'))
def node(conv, words):
    root = next(c['root'] for c in dx['conversations'] if c['name'] == conv)
    return next(n for d in dx['dialogues'] if d['root'] == root for n in d['nodes'] if words in n.get('t', ''))
beach, voice = node(VINA, BEACH), node(CORO, VOICE)
fails = 0
def ok(cond, what):
    global fails
    print('ok  ' if cond else 'FAIL', what)
    if not cond: fails += 1

with sync_playwright() as p, tempfile.TemporaryDirectory() as tmp:
    br = p.chromium.launch(channel='chrome', headless=True) if ENGINE == 'chrome' else getattr(p, ENGINE).launch(headless=True)
    phone = WIDTH < 600; wide = WIDTH >= 1100
    ctx = br.new_context(viewport={'width': WIDTH, 'height': 800 if phone else 860}, device_scale_factor=2 if phone else 1.35, has_touch=phone)
    pg = ctx.new_page(); pg.set_default_timeout(6000)
    say, asked = {'yes': True}, []
    def dialog(d):
        asked.append(d.message)
        d.accept() if say['yes'] else d.dismiss()
    pg.on('dialog', dialog)
    pg.on('pageerror', lambda e: ok(False, f'page error: {e}'))
    def look(name, el=None):
        if el is not None: el.scroll_into_view_if_needed()
        pg.wait_for_timeout(250)
        pg.screenshot(path=f'{SHOTS}/{TAG}-{name}.png')
        w = pg.evaluate('() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]')
        ok(w[0] <= w[1], f'{name}: no sideways scrolling ({w[0]} <= {w[1]})')
    def project(): pg.wait_for_timeout(900); return json.loads(pg.evaluate(GET))
    def load(**what):
        pf = os.path.join(tmp, 'project.modkit.json')
        json.dump({**project(), 'conversations': [], 'images': [], 'items': [], **what}, open(pf, 'w'))
        say['yes'] = True
        pg.goto(BASE + '#/write'); pg.wait_for_timeout(500)
        pg.locator('input[accept*=".zip"]').first.set_input_files(pf); pg.wait_for_timeout(1800)
    def conv(name, edits=()):
        load(items=[{'id': 'ce1', 'type': 'convedit', 'key': 'MyMod_Changes', 'title': 'My changes', 'conversation': name, 'edits': list(edits)}])
        pg.goto(BASE + '#/write/item/ce1'); pg.wait_for_timeout(1500)
    def row(n): return pg.locator(f'[id="row-{n["id"]}"]')
    def pick(n, words):
        pg.get_by_placeholder('Find a line…').fill(words); pg.wait_for_timeout(300)
        row(n).click(); pg.wait_for_timeout(250)
    def act(name): pg.locator('.quick').get_by_role('button', name=name, exact=True).click(); pg.wait_for_timeout(400)
    def edits(): return project()['items'][0]['edits']
    def focus(): return pg.evaluate("() => { const a = document.activeElement; return [a.tagName, a.dataset?.row ?? a.closest?.('[data-row]')?.dataset.row ?? '', a.id, a.className] }")
    def step(name, f):
        try: f()
        except Exception as e: ok(False, f'{name}: {type(e).__name__} {str(e).splitlines()[0]}'); traceback.print_exc(limit=2)
        say['yes'] = True

    pg.goto(BASE + '#/setup'); pg.wait_for_timeout(800)
    pg.locator('input[type=file][multiple]').first.set_input_files([f'{SM}/game-index.json', f'{SM}/dialogue-index-StoryPack_Rizia.json'])
    pg.wait_for_function("document.body.innerText.includes('Dialogue index connected')", timeout=60000)

    def taken_out():
        conv(VINA); pick(beach, BEACH)
        act('Take it out'); act('Add lines after')
        pg.keyboard.type('We leave at noon.'); pg.wait_for_timeout(300)
        es = edits(); ok([e['op'] for e in es] == ['hide', 'after'] and es[1]['body'][0]['text'] == 'We leave at noon.', 'taken out, then lines added after it')
        look('takenout')
        if wide:   # keys: Escape is done with the words, Enter goes back in, the arrows go on to the next rows
            pg.keyboard.press('Escape'); ok(focus()[1] == es[1]['body'][0]['id'], 'Escape: the added row has the focus')
            pg.keyboard.press('Enter'); ok(focus()[0] == 'TEXTAREA', 'Enter: back in its words')
            pg.keyboard.press('Escape'); pg.keyboard.press('ArrowUp'); pg.wait_for_timeout(200)
            ok(focus()[1] == 'edit:' + es[1]['id'], f'Up: the edit it belongs to ({focus()[1]})')
            pg.keyboard.press('ArrowDown'); pg.wait_for_timeout(200)
            ok(focus()[1] == es[1]['body'][0]['id'], 'Down: the added row again')
            pg.get_by_placeholder('Find a line…').fill(''); pg.wait_for_timeout(300)
            row(beach).focus(); before = focus()[1]; pg.keyboard.press('ArrowUp'); pg.wait_for_timeout(200)
            ok(focus()[1] not in ('', before), 'the arrows move over the game’s rows')
        # the search finds the writer's own words, and says when nothing has them
        pg.get_by_placeholder('Find a line…').fill('leave at noon'); pg.wait_for_timeout(300)
        ok(row(beach).count() == 1, 'Find a line: the writer’s own words find their line')
        pg.get_by_placeholder('Find a line…').fill('zzzqqq'); pg.wait_for_timeout(300)
        ok('No line here has these words' in pg.locator('main').inner_text(), 'and nothing found is said')
        pg.get_by_placeholder('Find a line…').fill('')
        after = pg.get_by_role('button', name='After your edits'); after.click(); pg.wait_for_timeout(500)
        pg.get_by_placeholder('Find a line…').fill('leave at noon'); pg.wait_for_timeout(300)
        ok(pg.locator('.tbl .l', has_text='We leave at noon.').count() == 1, 'After your edits: the added line plays')
        look('after')
    step('taken out', taken_out)

    def words():
        conv(CORO); pick(voice, VOICE)
        act('Change the words')
        ta = pg.locator('.quick textarea'); ta.fill('"Give them bread first."'); pg.wait_for_timeout(300)
        e = edits()[0]; ok(e['text'] == '"Give them bread first."' and e['menu'] == '"Give them bread first."', f'the button says the new words too: {e["menu"]}')
        btn = pg.locator('.quick .words input'); ok(btn.count() == 1 and btn.input_value() == '"Give them bread first."', 'and shows under the line')
        look('words')
        btn.fill('Bread.'); ta.fill('"Bread first, then a voice."'); e = edits()[0]
        ok(e['menu'] == 'Bread.' and e['text'] == '"Bread first, then a voice."', 'its own words stay')
        ok('[Bread.]' in row(voice).inner_text(), 'and the row shows them: ' + row(voice).inner_text().replace('\n', ' / ')[:200])
        ta.fill(''); pg.wait_for_timeout(200)
        t = row(voice); ok('…' not in t.inner_text() and VOICE in t.locator('.new').inner_text(), 'only the button changed: the line still reads as the game’s')
        ta.fill('"Bread first."')
        # the same change isn't offered twice
        if wide: names = pg.locator('aside.right .acts').inner_text()
        else: act('More…'); names = pg.locator('.inl .acts').inner_text()
        ok('Lines after' in names or 'lines after' in names, 'the full list of changes shows')
        ok(not any(x in names for x in ('Change the text', 'Change what', 'Change the words', 'Replace')), 'without new words for a line that has them: ' + names.replace('\n', ' / '))
        # the edit opened from the list under the script
        pg.locator('.list .erow-l').first.click(); pg.wait_for_timeout(700)
        form = pg.locator('aside.right .insp' if wide else '.tbl .inl .insp')
        ok(form.count() == 1 and 'Only if' in form.inner_text(), 'the edit opens from “Your edits”')
        if form.count(): look('edit-open', form)
        # another edit of the line: each row credited to its own
        pick(voice, VOICE); act('Add an option beside this one'); f = focus()
        ok(f[0] == 'INPUT' and f[2].startswith('button-'), f'a new option: its button text has the cursor ({f})')
        pg.keyboard.type('Say nothing.'); ok(edits()[1]['option']['menu'] == 'Say nothing.', 'and takes what is typed')
        pick(voice, VOICE); act('Add lines after'); pg.keyboard.type('A pause.'); pg.wait_for_timeout(900)
        pg.get_by_role('button', name='After your edits').click(); pg.wait_for_timeout(400)
        pg.get_by_placeholder('Find a line…').fill('Bread first'); pg.wait_for_timeout(400)
        mk = pg.locator('.tbl .l .mk').first.inner_text(); ok(mk.startswith('E1'), f'After your edits: the reworded answer is E1’s ({mk})')
        look('credits')
    step('words', words)

    def picking():
        conv(VINA); pick(beach, BEACH)
        if wide: pg.locator('aside.right .acts').get_by_role('button', name='Continue').first.click()
        else: act('More…'); pg.locator('.inl .acts').get_by_role('button', name='Continue').first.click()
        pg.wait_for_timeout(400)
        pg.get_by_role('button', name='Pick the line').first.click(); pg.wait_for_timeout(300)
        pg.get_by_placeholder('Find a line…').fill(''); pg.wait_for_timeout(300)
        if wide:
            row(beach).focus(); pg.keyboard.press('ArrowDown'); pg.keyboard.press('ArrowDown'); pg.wait_for_timeout(300)
            ok(pg.locator('.pickbar').count() == 1 and not edits()[0]['target'], 'picking a line: the arrows only move')
            pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
            ok(bool(edits()[0]['target']), 'and Enter picks it')
            pg.get_by_role('button', name='After your edits').click(); pg.wait_for_timeout(400)
            rows = pg.locator('.tbl button[data-row]'); rows.nth(3).focus(); pg.keyboard.press('ArrowDown'); pg.wait_for_timeout(300)
            ok(pg.get_by_role('button', name='After your edits').get_attribute('aria-pressed') == 'true', 'After your edits: the arrows stay in it')
        # another conversation declined: the field keeps the one that is open
        say['yes'] = False; asked.clear()
        box = pg.locator('.settings input[role=combobox]'); box.click(); box.type('Coronation'); pg.wait_for_timeout(400); pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
        ok(len(asked) == 1 and project()['items'][0]['conversation'] == VINA, f'another conversation: asked once, and declined ({asked})')
        pg.locator('.dochead .title').click(); pg.wait_for_timeout(400)
        ok('Vina' in box.input_value(), 'the field still names the open one: ' + box.input_value())
    step('picking', picking)

    def translations():
        load(items=[{'id': 'n1', 'type': 'news', 'key': 'MyMod_News', 'title': 'Bread for the capital', 'text': 'The granaries_of_the_whole_kingdom_opened_this_morning_without_a_word_from_the_palace.'}])
        pg.goto(BASE + '#/write/translations'); pg.wait_for_timeout(2000)
        pg.get_by_label('Only texts without a translation').check(); pg.wait_for_timeout(300)
        boxes = pg.locator('.tr .rows textarea'); n = boxes.count(); boxes.first.click(); pg.keyboard.type('Pão para todos', delay=30); pg.wait_for_timeout(500)
        ok(n > 0 and boxes.count() == n and boxes.first.input_value() == 'Pão para todos', f'a text stays in the list while it is written ({n} → {boxes.count()})')
        look('translations')
        pg.get_by_label('Only texts without a translation').uncheck(); pg.get_by_label('Only texts without a translation').check(); pg.wait_for_timeout(300)
        ok(boxes.count() == n - 1, 'and leaves it when the box is ticked again')
        pg.goto(BASE + '#/test'); pg.wait_for_timeout(900); look('test')
    step('translations', translations)

    def wizard():
        def begin():
            pg.goto(BASE + '#/write'); pg.goto(BASE + '#/contents'); pg.wait_for_timeout(500)   # (Back has a page to go to)
            if not pg.locator('.side').is_visible(): pg.locator('.drawerbtn').click(); pg.wait_for_timeout(300)
            pg.locator('.side .make li button.mk', has_text='onversation').nth(1).click(); pg.wait_for_timeout(400)
        load(); begin(); W = pg.locator('.wz'); ok(W.count() == 1, 'the wizard opens')
        asked.clear(); say['yes'] = False
        pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        ok(not asked and W.count() == 0, 'nothing entered: Escape closes it without asking')
        begin(); W.locator('.dbody input').first.fill('A quiet talk'); 
        pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        ok(len(asked) == 1 and W.count() == 1 and W.locator('.dbody input').first.input_value() == 'A quiet talk', f'something entered: Escape asks, and stays ({asked})')
        W.get_by_role('button', name='Cancel').click(); W.get_by_role('button', name='Close').click(); pg.wait_for_timeout(200)
        ok(len(asked) == 3 and W.count() == 1, 'Cancel and Close too')
        if not wide and phone: pg.locator('.drawerbtn').click(); pg.wait_for_timeout(300)
        pg.locator('.side .nav a', has_text='Learn').click(); pg.wait_for_timeout(400)
        ok(len(asked) == 4 and W.count() == 1 and pg.url.endswith('#/contents'), f'and a link in the sidebar ({len(asked)}, {pg.url})')
        pg.evaluate("() => history.back()"); pg.wait_for_timeout(500)
        ok(len(asked) == 5 and W.count() == 1 and pg.url.endswith('#/contents'), f'and the browser’s Back ({len(asked)}, {pg.url})')
        # an open list: Escape closes only the list
        W.get_by_role('button', name='Next').click(); pg.wait_for_timeout(300)
        c = W.locator('.dbody input[role=combobox]')
        if c.count():
            c.first.click(); pg.wait_for_timeout(300); pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
            ok(len(asked) == 5 and W.count() == 1 and pg.locator('.wz .dropdown').count() == 0, 'Escape in an open list closes the list only')
        W.get_by_role('button', name='Next').click(); pg.wait_for_timeout(200); W.get_by_role('button', name='Next').click(); pg.wait_for_timeout(300)
        ok(focus()[0] == 'TEXTAREA', f'What they say: the cursor is in the words ({focus()[0]})'); look('wizard')
        say['yes'] = True; pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        ok(len(asked) == 6 and W.count() == 0, 'agreed: it closes')
        begin(); W.locator('.dbody input').first.fill('Another'); asked.clear()
        if phone: pg.locator('.drawerbtn').click(); pg.wait_for_timeout(300)
        pg.locator('.side .nav a', has_text='Learn').click(); pg.wait_for_timeout(400)
        ok(len(asked) == 1 and W.count() == 0 and pg.url.endswith('#/learn'), 'agreed on a link: it goes there, asked once')
    step('wizard', wizard)

    def shell():
        conv(VINA)   # (a long page, to scroll)
        pg.goto(BASE + '#/write'); pg.wait_for_timeout(600)
        t = pg.locator('main input:visible:not([type=file]):not([type=search])').first; t.focus(); was = focus()[2]
        pg.keyboard.press('Control+k'); pg.wait_for_timeout(300); ok(focus()[0] == 'INPUT' and pg.locator('.pal').count() == 1, 'Ctrl K opens the search')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        ok(pg.locator('.pal').count() == 0 and t.evaluate('e => e === document.activeElement'), 'Escape gives the focus back')
        if phone:
            pg.locator('.drawerbtn').click(); pg.wait_for_timeout(300); pg.keyboard.press('Escape'); pg.wait_for_timeout(400)
            ok(pg.locator('.shell.drawer').count() == 0, 'Escape closes the sidebar drawer')
        pg.goto(BASE + '#/learn/news'); pg.wait_for_timeout(500)
        pg.get_by_role('button', name='Follow along').click(); pg.wait_for_timeout(700)
        look('lesson-top'); pg.goto(BASE + '#/write/item/ce1'); pg.wait_for_timeout(1500)
        pg.evaluate('() => scrollTo(0, 900)'); pg.wait_for_timeout(400)
        g = pg.evaluate("() => { const a = document.querySelector('.guide').getBoundingClientRect(), b = document.querySelector('.topbar').getBoundingClientRect(); return [a.top, b.bottom, scrollY] }")
        ok(g[2] > 300 and g[0] >= g[1] - 1, f'the lesson bar is under the top bar, not behind it ({g})'); look('lesson')
        if wide:
            r = pg.evaluate("() => [document.querySelector('.guide').getBoundingClientRect().bottom, document.querySelector('aside.right .seg').getBoundingClientRect().top]")
            ok(r[1] >= r[0] - 1, f'and doesn’t cover the right column ({r})')
        pg.locator('.guide').get_by_role('button', name='Close').click()
    step('shell', shell)

    def order():
        after = [f'Rizia_Turn0{i}_A_VeryLongSceneNameToFill' for i in range(1, 5)]
        load(items=[{'id': 'd1', 'type': 'decision', 'key': 'MyMod_Dec', 'title': 'A decision', 'order': {'after': after, 'before': [], 'blocksWar': False}}])
        pg.goto(BASE + '#/write/item/d1'); pg.wait_for_timeout(1500)
        names = pg.locator('.names').first
        ok(names.count() == 1, 'the scene order shows')
        if names.count():
            b = names.bounding_box(); ok(b['x'] + b['width'] <= WIDTH, f'and fits the page ({b})'); look('order', names)
    step('order', order)

    def section():
        body = [{'t': 'goto', 'id': 'g1', 'to': 's1'}]
        conv(VINA, [{'id': 'e1', 'op': 'after', 'anchor': beach['id'], 'expect': beach['f'], 'anchorKind': 'line', 'body': body, 'sections': [{'id': 's1', 'name': 'Later', 'body': [{'t': 'line', 'id': 'l1', 'speaker': '', 'text': 'Later.'}]}]}])
        pg.get_by_placeholder('Find a line…').fill(BEACH); pg.wait_for_timeout(400); asked.clear()
        pg.get_by_role('button', name='Delete section 1 of edit 1').click(); pg.wait_for_timeout(400)
        ok(len(asked) == 1 and '1 step continues at “Later”' in asked[0], f'deleting a section asks in good English: {asked}')
        pg.locator('[data-row="g1"]').click(); pg.wait_for_timeout(300)
        s = pg.locator('select:visible', has_text='A section that is gone').first
        ok(s.count() == 1 and s.evaluate('e => e.selectedOptions[0]?.textContent ?? ""').startswith('A section that is gone'), 'and “Goes on at” says it is gone')
    step('section', section)
    br.close()
print(f'{TAG}: {"all passed" if not fails else f"{fails} FAILED"}; screenshots in {SHOTS}')
sys.exit(1 if fails else 0)
