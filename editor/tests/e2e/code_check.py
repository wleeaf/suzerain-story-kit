#!/usr/bin/env python3
"""The Code page in a real browser: add a code file, type C# with Tab, Shift+Tab and Enter keeping the indentation,
undo, Ctrl+S, rename (the class follows), delete with a confirmation (Cancel keeps it), a reload keeps the code
(IndexedDB), the downloaded zip holds code/<path> and a mod.json with "api": 1, and that zip opens again, with a file
changed on disk winning and a library DLL noted. No page error, no sideways scrolling; screenshots on the way.

    python3 tests/e2e/code_check.py [BASE_URL] [STORYMODS_DIR] [chromium|firefox] [WIDTH] [SHOTS_DIR]

BASE_URL defaults to http://127.0.0.1:4831/ (serve `npx vite build` output there); STORYMODS_DIR holds the game's
index files, read only. WIDTH 390 checks the phone layout. Exits 1 on a failure.
"""
import io, json, os, re, sys, tempfile, zipfile
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4831/'
SM = sys.argv[2] if len(sys.argv) > 2 else os.path.expanduser('~/.local/share/Steam/steamapps/common/Suzerain/StoryMods')
ENGINE = sys.argv[3] if len(sys.argv) > 3 else 'chromium'
WIDTH = int(sys.argv[4]) if len(sys.argv) > 4 else 1422
SHOTS = sys.argv[5] if len(sys.argv) > 5 else tempfile.mkdtemp(prefix='code-check-')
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
    br = (p.chromium.launch(channel='chrome', headless=True) if ENGINE == 'chrome' else getattr(p, ENGINE).launch(headless=True))  # 'chrome': Google Chrome itself
    phone = WIDTH < 600
    ctx = br.new_context(viewport={'width': WIDTH, 'height': 860 if not phone else 800}, device_scale_factor=1.35 if not phone else 2,
                         accept_downloads=True, has_touch=phone)
    pg = ctx.new_page()
    answer = {'confirm': True}
    def on_dialog(d):
        print('     dialog:', d.message.replace('\n', ' ')[:110])
        d.accept() if answer['confirm'] else d.dismiss()
    pg.on('dialog', on_dialog)
    pg.on('pageerror', lambda e: ok(False, f'page error: {e}'))
    MOD = 'Control' if ENGINE != 'webkit' else 'Meta'

    def shot(name):
        pg.screenshot(path=f'{SHOTS}/{TAG}-{name}.png', full_page=True)
    def no_sideways(where):
        w = pg.evaluate('() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]')
        ok(w[0] <= w[1], f'{where}: no sideways scrolling ({w[0]} <= {w[1]})')
    def bottom():
        pg.evaluate('() => scrollTo(0, document.documentElement.scrollHeight)'); pg.wait_for_timeout(200)
    def project():
        return json.loads(pg.evaluate(GET))
    def saved(test, what, tries=24):
        for _ in range(tries):
            try:
                if test(project()): break
            except Exception: pass
            pg.wait_for_timeout(250)
        val = project()
        ok(test(val), f'{what}: {json.dumps(val.get("code"))[:160]}')
    ta = lambda: pg.locator('.ed textarea')
    def value(): return ta().input_value()
    def caret_to(line, col=0):
        pg.evaluate("""([line, col]) => { const t = document.querySelector('.ed textarea'); t.focus();
          let at = 0; for (let n = 1; n < line; n++) at = t.value.indexOf('\\n', at) + 1; t.setSelectionRange(at + col, at + col); }""", [line, col])

    pg.goto(BASE + '#/setup'); pg.wait_for_timeout(800)
    pg.locator('input[type=file][multiple]').first.set_input_files([f'{SM}/game-index.json', f'{SM}/dialogue-index-StoryPack_Rizia.json'])
    pg.wait_for_function("document.body.innerText.includes('Dialogue index connected')", timeout=60000)

    # the empty Code page, reached from the sidebar
    pg.goto(BASE + '#/write'); pg.wait_for_timeout(600)
    if phone: pg.locator('button[aria-controls="sidebar"], button[aria-label*="menu" i]').first.click(); pg.wait_for_timeout(300)
    pg.locator('#sidebar a[href="#/write/code"]').click(); pg.wait_for_timeout(600)
    ok(pg.locator('main h1').inner_text().strip() == 'Code', 'the sidebar opens the Code page')
    ok(pg.get_by_text('No code yet').count() == 1, 'the empty page says what code is for')
    no_sideways('empty page'); shot('1-empty'); bottom()

    # add a file: it starts from the template, its name ready to type
    pg.get_by_role('button', name='+ Add a code file').click(); pg.wait_for_timeout(500)
    box = pg.locator('#code-rename')
    ok(box.is_visible() and box.input_value() == 'MyMod.cs', f'a new file is named after the mod, its name ready to change: {box.input_value()}')
    ok(pg.evaluate("() => { const b = document.getElementById('code-rename'); return b === document.activeElement && b.value.slice(b.selectionStart, b.selectionEnd) === 'MyMod'; }"), 'the name (without .cs) is selected')
    pg.keyboard.type('Loan'); pg.keyboard.press('Enter'); pg.wait_for_timeout(400)
    ok('public class Loan : StoryCode' in value(), 'the class took the new name')
    saved(lambda m: [f['path'] for f in m.get('code', [])] == ['Loan.cs'] and 'class Loan : StoryCode' in m['code'][0]['text'], 'saved as code/Loan.cs')

    # type a class: Enter keeps the indentation and adds a step after {, a } lines up with its {
    ta().click(); pg.keyboard.press(f'{MOD}+a'); pg.keyboard.press('Delete')
    for part in ['public class Loan : StoryCode', 'ENTER', '{', 'ENTER', 'public override void Start()', 'ENTER', '{', 'ENTER',
                 'Log.Info("hi");', 'ENTER', '}', 'ENTER', '}']:
        if part == 'ENTER': pg.keyboard.press('Enter')
        else: pg.keyboard.type(part)
    want = 'public class Loan : StoryCode\n{\n    public override void Start()\n    {\n        Log.Info("hi");\n    }\n}'
    ok(value() == want, 'Enter keeps the indentation, } lines up:\n' + value())
    # Tab on a line: four spaces; Shift+Tab takes them back; a selection of lines moves together
    caret_to(5); pg.keyboard.press('Tab')
    ok(value().split('\n')[4] == '            Log.Info("hi");', 'Tab indents by 4 spaces: ' + repr(value().split('\n')[4]))
    pg.keyboard.press('Shift+Tab')
    ok(value() == want, 'Shift+Tab outdents')
    pg.evaluate("""() => { const t = document.querySelector('.ed textarea'); const a = t.value.indexOf('    public'); t.setSelectionRange(a, t.value.lastIndexOf('}') - 1); }""")
    pg.keyboard.press('Tab')
    lines = value().split('\n')
    ok(lines[2].startswith('        public') and lines[5] == '        }' and lines[6] == '}', 'Tab indents every selected line: ' + repr(lines[2:7]))
    pg.keyboard.press('Shift+Tab')
    ok(value() == want, 'Shift+Tab outdents them all')
    # {|} and Enter: the cursor on its own line between them
    caret_to(5, len('        Log.Info("hi");'))
    pg.keyboard.press('Enter'); pg.keyboard.type('if (Story.InGame) {}'); pg.keyboard.press('ArrowLeft'); pg.keyboard.press('Enter'); pg.keyboard.type('Vars.Add("MyMod.Debt", 50);')
    ok('        if (Story.InGame) {\n            Vars.Add("MyMod.Debt", 50);\n        }\n' in value(), 'Enter between { and } opens a line inside:\n' + value())
    # undo takes the typing back (the browser's own undo has what Tab and Enter typed), redo brings it again
    before_undo = value()
    pg.keyboard.press(f'{MOD}+z'); pg.wait_for_timeout(300)
    after_undo = value()
    ok(after_undo != before_undo and len(after_undo) < len(before_undo), 'Ctrl+Z takes the last typing back')
    pg.keyboard.press(f'{MOD}+Shift+z'); pg.wait_for_timeout(300)
    ok(value() == before_undo, 'Ctrl+Shift+Z brings it back: ' + repr(value()[-60:]))
    pg.keyboard.press(f'{MOD}+z'); pg.wait_for_timeout(300)
    ok(value() == after_undo, 'Ctrl+Z again takes the same back')
    if MOD == 'Control':
        pg.keyboard.press('Control+y'); pg.wait_for_timeout(300)
        ok(value() == before_undo, 'Ctrl+Y brings it back too')
    else:
        pg.keyboard.press(f'{MOD}+Shift+z'); pg.wait_for_timeout(300)
    # Ctrl+S: nothing harmful, a word that the work is kept
    pg.keyboard.press(f'{MOD}+s'); pg.wait_for_timeout(200)
    ok(pg.locator('.status .note').count() == 1 and 'Saved' in pg.locator('.status .note').inner_text(), 'Ctrl+S says the code is kept')
    typed = value()
    saved(lambda m: m['code'][0]['text'] == typed, 'the typed code is saved')
    ok(pg.locator('.checks').count() == 0, 'good code shows no checks')
    no_sideways('editing'); shot('2-editing')
    # the text keeps clear of the margin, even scrolled sideways
    gap = pg.evaluate("() => { const t = document.querySelector('.ed textarea'), g = document.querySelector('.gut'); t.scrollLeft = 40; return t.getBoundingClientRect().left - g.getBoundingClientRect().right; }")
    ok(gap >= 8, f'the text starts {gap:.0f}px right of the line numbers, scrolled or not')
    pg.evaluate("() => { document.querySelector('.ed textarea').scrollLeft = 0; }")

    # a check: a brace too many is marked on its line
    pg.keyboard.press(f'{MOD}+End'); pg.keyboard.press('Enter'); pg.keyboard.type('}'); pg.wait_for_timeout(300)
    ok(pg.locator('.checks').filter(has_text='closes nothing').count() == 1 and pg.locator('.gut .warn').count() == 1, 'an extra } is warned and marked in the margin')
    shot('3-check')
    pg.keyboard.press('Backspace'); pg.keyboard.press('Backspace'); pg.wait_for_timeout(300)
    ok(pg.locator('.checks').count() == 0, 'fixed: the warning goes')

    # rename: into a folder, the class follows
    pg.get_by_role('button', name='Rename', exact=True).click(); pg.wait_for_timeout(200)
    pg.locator('#code-rename').fill('sub/Debt'); pg.keyboard.press('Enter'); pg.wait_for_timeout(400)
    ok(pg.locator('.tab .fpath').inner_text().replace('\n', '') == 'code/sub/Debt.cs', 'renamed to code/sub/Debt.cs')
    ok('public class Debt : StoryCode' in value(), 'the class took the file\'s new name')
    saved(lambda m: [f['path'] for f in m['code']] == ['sub/Debt.cs'], 'saved under the new name')

    # a second file: the name box cancelled keeps the name; it can't take a name already used
    pg.get_by_role('button', name='+ New file').click(); pg.wait_for_timeout(400)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    ok(pg.locator('.files .fname').all_inner_texts() == ['MyMod.cs', 'sub/Debt.cs'], 'a second file: ' + str(pg.locator('.files .fname').all_inner_texts()))
    pg.get_by_role('button', name='Rename', exact=True).click(); pg.locator('#code-rename').fill('SUB/debt.cs'); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
    ok(pg.get_by_role('alert').filter(has_text='already a file').count() == 1, 'a name already used is refused')
    pg.keyboard.press('Escape')
    shot('4-two-files')

    # delete asks first: Cancel keeps the file, OK deletes it, undo brings it back
    answer['confirm'] = False
    pg.get_by_role('button', name='Delete…').click(); pg.wait_for_timeout(300)
    ok(pg.locator('.files .fname').count() == 2, 'Cancel keeps the file')
    answer['confirm'] = True
    pg.get_by_role('button', name='Delete…').click(); pg.wait_for_timeout(300)
    ok(pg.locator('.files .fname').all_inner_texts() == ['sub/Debt.cs'], 'OK deletes it')
    saved(lambda m: [f['path'] for f in m['code']] == ['sub/Debt.cs'], 'the deletion is saved')
    pg.locator('main h1').click(); pg.keyboard.press(f'{MOD}+z'); pg.wait_for_timeout(500)
    ok(pg.locator('.files .fname').count() == 2, 'undo brings the deleted file back: ' + str(pg.locator('.files .fname').all_inner_texts()))
    pg.keyboard.press(f'{MOD}+Shift+z'); pg.wait_for_timeout(500)
    ok(pg.locator('.files .fname').all_inner_texts() == ['sub/Debt.cs'], 'redo deletes it again')
    pg.locator('.files .file').first.click()
    final = value()

    # the API sheet opens and stays open
    pg.locator('details.sheet > summary').click(); pg.wait_for_timeout(200)
    ok(pg.locator('details.sheet dl').first.is_visible(), 'the API sheet opens')
    no_sideways('with the API sheet'); bottom(); shot('5-sheet')

    # a reload keeps the code
    saved(lambda m: m['code'][0]['text'] == final, 'saved before the reload')
    pg.reload(); pg.wait_for_timeout(2500)
    ok(pg.locator('.files .fname').all_inner_texts() == ['sub/Debt.cs'] and value() == final, 'a reload keeps the code')
    ok(pg.locator('details.sheet').get_attribute('open') is not None, 'the API sheet is still open')

    # the download holds code/<path>, a project file with the code, and mod.json with "api": 1 and Story Kit 0.4.0
    pg.wait_for_function("() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Download'); return b && !b.disabled; }", timeout=60000)
    if phone:
        pg.goto(BASE + '#/write'); pg.wait_for_timeout(600)
        pg.get_by_role('button', name=re.compile('^Show the whole page')).click() if pg.get_by_role('button', name=re.compile('^Show the whole page')).count() else None
        pg.wait_for_timeout(300)
        btn = pg.locator('main').get_by_role('button', name=re.compile(r'^Download my-mod-.*\.zip$'))
    else:
        btn = pg.locator('button.dl')
    with pg.expect_download(timeout=60000) as dl:
        btn.first.click()
        pg.wait_for_timeout(500)
    path = dl.value.path()
    z = zipfile.ZipFile(path)
    names = z.namelist()
    ok('my-mod/code/sub/Debt.cs' in names and z.read('my-mod/code/sub/Debt.cs').decode() == final, 'the zip holds code/sub/Debt.cs: ' + str([n for n in names if 'code' in n]))
    manifest = json.loads(z.read('my-mod/mod.json'))
    ok(manifest.get('api') == 1 and manifest.get('requiresKit') == '0.4.0', f'mod.json: api {manifest.get("api")}, requiresKit {manifest.get("requiresKit")}')
    ok(json.loads(z.read('my-mod/project.modkit.json')).get('code', [{}])[0].get('path') == 'sub/Debt.cs', 'the project file carries the code')

    # opened again: a file changed beside it (as in the game folder) wins, a library DLL is noted
    changed = final.replace('50', '75')
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as out:
        for n in names:
            out.writestr(n, changed if n == 'my-mod/code/sub/Debt.cs' else z.read(n))
        out.writestr('my-mod/code/Extra.cs', 'class Extra : StoryCode {}\n')
        out.writestr('my-mod/code/Helpers.dll', b'MZ')
    again = os.path.join(SHOTS, f'{TAG}-reopen.zip')
    open(again, 'wb').write(buf.getvalue())
    pg.goto(BASE + '#/write'); pg.wait_for_timeout(600)
    if pg.get_by_role('button', name=re.compile('^Show the whole page')).count(): pg.get_by_role('button', name=re.compile('^Show the whole page')).click(); pg.wait_for_timeout(300)
    pg.locator('input[type=file][accept*=".zip"]').first.set_input_files(again); pg.wait_for_timeout(1500)
    ok(pg.get_by_text('2 code files').count() >= 1 and pg.get_by_text('Helpers.dll').count() >= 1, 'opening says how many code files, and that the DLL stays in the game folder')
    saved(lambda m: sorted(f['path'] for f in m['code']) == ['Extra.cs', 'sub/Debt.cs'] and next(f for f in m['code'] if f['path'] == 'sub/Debt.cs')['text'] == changed,
          'the opened mod has the changed file and the new one')
    pg.goto(BASE + '#/write/code'); pg.wait_for_timeout(700)
    ok(pg.locator('.callout.warn').filter(has_text='library DLL').count() == 1, 'the Code page says the DLL isn\'t carried')
    no_sideways('opened again'); shot('6-reopened'); bottom()
    pg.get_by_role('button', name='Forget this note').click(); pg.wait_for_timeout(300)
    ok(pg.locator('.callout.warn').filter(has_text='library DLL').count() == 0, 'the note can be dismissed')

    # typing, undo and redo in the editor's other text boxes: the mod's description (lines) and its name (one line).
    # The browser's undo may take back less than the editor's step (Chrome: only what came after the last Enter); its
    # redo still brings that back, and the next undo goes on from there
    pg.goto(BASE + '#/write'); pg.wait_for_timeout(600)
    if pg.get_by_role('button', name=re.compile('^Show the whole page')).count(): pg.get_by_role('button', name=re.compile('^Show the whole page')).click(); pg.wait_for_timeout(300)
    for what, box, keys in [('the description', pg.locator('textarea').first, ['abc', 'Enter', 'def']), ('the name', pg.locator('label.box').filter(has=pg.locator('span', has_text=re.compile('^Name$'))).locator('input').first, [' plus', ' more'])]:
        box.click(); pg.keyboard.press('Control+End' if MOD == 'Control' else 'Meta+ArrowDown')
        start = box.input_value()
        for k in keys:
            pg.keyboard.press(k) if k == 'Enter' else pg.keyboard.type(k)
        typed = box.input_value()
        pg.keyboard.press(f'{MOD}+z'); pg.wait_for_timeout(300)
        undone = box.input_value()
        ok(undone != typed and len(undone) < len(typed), f'{what}: Ctrl+Z takes typing back: {undone!r}')
        pg.keyboard.press(f'{MOD}+Shift+z'); pg.wait_for_timeout(300)
        ok(box.input_value() == typed, f'{what}: Ctrl+Shift+Z brings it back: {box.input_value()!r}')
        for _ in range(4):
            if box.input_value() == start: break
            pg.keyboard.press(f'{MOD}+z'); pg.wait_for_timeout(300)
        ok(box.input_value() == start, f'{what}: undo goes back to the text before the typing: {box.input_value()!r}')
        for _ in range(4):
            if box.input_value() == typed: break
            pg.keyboard.press('Control+y' if MOD == 'Control' else f'{MOD}+Shift+z'); pg.wait_for_timeout(300)
        ok(box.input_value() == typed, f'{what}: redo brings all of it back: {box.input_value()!r}')
        saved(lambda m, typed=typed, what=what: (m['description'] if what == 'the description' else m['name']) == typed, f'{what}: what redo brought back is saved')

    # a mod made without the editor (mod.json and code/, no project file): a project with its code
    ex = os.environ.get('EXAMPLES_DIR') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'examples')
    ex = os.path.join(ex, 'more-decree-slots')
    if not os.path.isfile(os.path.join(ex, 'mod.json')):
        print('     skipped: no examples/more-decree-slots to open')
    else:
        want = json.load(open(os.path.join(ex, 'mod.json'), encoding='utf-8-sig'))
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as out:
            for root, _, fs in os.walk(ex):
                for f in fs:
                    full = os.path.join(root, f)
                    out.write(full, 'more-decree-slots/' + os.path.relpath(full, ex).replace(os.sep, '/'))
        exzip = os.path.join(SHOTS, f'{TAG}-more-decree-slots.zip'); open(exzip, 'wb').write(buf.getvalue())
        pg.goto(BASE + '#/write'); pg.wait_for_timeout(600)
        if pg.get_by_role('button', name=re.compile('^Show the whole page')).count(): pg.get_by_role('button', name=re.compile('^Show the whole page')).click(); pg.wait_for_timeout(300)
        pg.locator('input[type=file][accept*=".zip"]').first.set_input_files(exzip); pg.wait_for_timeout(1500)
        ok(pg.get_by_text(re.compile('1 code file.*opened from its mod\\.json')).count() >= 1, 'opening says it came from its mod.json, with its code')
        pg.goto(BASE + '#/write/code'); pg.wait_for_timeout(700)
        names = sorted(os.path.relpath(os.path.join(r, f), os.path.join(ex, 'code')).replace(os.sep, '/') for r, _, fs in os.walk(os.path.join(ex, 'code')) for f in fs if f.endswith('.cs'))
        ok(pg.locator('.files .fname').all_inner_texts() == names, f'its code files: {pg.locator(".files .fname").all_inner_texts()} == {names}')
        saved(lambda m: m['id'] == want['id'] and m['name'] == want['name'] and m['version'] == want['version'] and len(m['code']) == len(names), 'the project takes its id, name and version from mod.json')
        no_sideways('a mod of code alone'); shot('7-example'); bottom()
    # one with data/ written by hand as well: it says the data stays in the game folder
    loan = os.path.join(os.path.dirname(ex), 'early-loan')
    if os.path.isdir(os.path.join(loan, 'data')):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as out:
            for root, _, fs in os.walk(loan):
                for f in fs:
                    full = os.path.join(root, f)
                    out.write(full, 'early-loan/' + os.path.relpath(full, loan).replace(os.sep, '/'))
        lzip = os.path.join(SHOTS, f'{TAG}-early-loan.zip'); open(lzip, 'wb').write(buf.getvalue())
        pg.goto(BASE + '#/write'); pg.wait_for_timeout(600)
        if pg.get_by_role('button', name=re.compile('^Show the whole page')).count(): pg.get_by_role('button', name=re.compile('^Show the whole page')).click(); pg.wait_for_timeout(300)
        pg.locator('input[type=file][accept*=".zip"]').first.set_input_files(lzip); pg.wait_for_timeout(1500)
        ok(pg.get_by_text(re.compile('opened from its mod\\.json; the 3 files it has that were written by hand')).count() >= 1, 'opening says the hand-written data stays in the game folder')
        note = pg.locator('.callout.hand')
        ok(note.count() == 1 and 'written by hand' in note.inner_text() and 'game folder' in note.inner_text(), 'hand-written data: the note says it stays in the game folder')
        no_sideways('the hand-written note'); note.scroll_into_view_if_needed(); shot('8-handwritten')
        note.get_by_role('button', name='Forget this note').click(); pg.wait_for_timeout(300)
        ok(pg.locator('.callout.hand').count() == 0, 'the note can be dismissed')
    br.close()
print('code check:', 'FAILED' if fails else 'passed', f'({ENGINE}, {WIDTH}px, {BASE}); screenshots in {SHOTS}')
sys.exit(1 if fails else 0)
