#!/usr/bin/env python3
"""Opening a mod whose folder holds files its project doesn't make, in a real browser: a mod is made and downloaded, its
folder opens again with nothing to note; with a file added by hand beside its own, opening it names that file, the note
stays on the page and in the project, and Undo brings the mod before back whole. Then the pages the editor's rules
reach: a game conversation's script and "Try it", and the newest lessons. No page error, no sideways scrolling.

    python3 tests/e2e/handfiles_check.py [BASE_URL] [STORYMODS_DIR] [chrome|chromium|firefox] [WIDTH] [SHOTS_DIR]
"""
import io, json, os, sys, tempfile, zipfile
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4831/'
SM = sys.argv[2] if len(sys.argv) > 2 else os.path.expanduser('~/.local/share/Steam/steamapps/common/Suzerain/StoryMods')
ENGINE = sys.argv[3] if len(sys.argv) > 3 else 'chrome'
WIDTH = int(sys.argv[4]) if len(sys.argv) > 4 else 1422
SHOTS = sys.argv[5] if len(sys.argv) > 5 else tempfile.mkdtemp(prefix='handfiles-check-')
os.makedirs(SHOTS, exist_ok=True)
GET = """() => new Promise(res => { const q = indexedDB.open('modkit'); q.onsuccess = () => {
  const g = q.result.transaction('kv').objectStore('kv').get('project'); g.onsuccess = () => res(g.result); }; })"""
TAG = f'{ENGINE}-{WIDTH}'
fails = 0
def ok(cond, what):
    global fails
    print('ok  ' if cond else 'FAIL', what)
    if not cond: fails += 1

with sync_playwright() as p, tempfile.TemporaryDirectory() as tmp:
    br = p.chromium.launch(channel='chrome', headless=True) if ENGINE == 'chrome' else getattr(p, ENGINE).launch(headless=True)
    phone = WIDTH < 600
    ctx = br.new_context(viewport={'width': WIDTH, 'height': 800 if phone else 860}, device_scale_factor=2 if phone else 1.35, accept_downloads=True, has_touch=phone)
    pg = ctx.new_page()
    pg.on('dialog', lambda d: d.accept())
    pg.on('pageerror', lambda e: ok(False, f'page error: {e}'))
    def look(name):
        pg.screenshot(path=f'{SHOTS}/{TAG}-{name}.png')
        w = pg.evaluate('() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]')
        ok(w[0] <= w[1], f'{name}: no sideways scrolling ({w[0]} <= {w[1]})')
    def project(): return json.loads(pg.evaluate(GET))

    pg.goto(BASE + '#/setup'); pg.wait_for_timeout(800)
    pg.locator('input[type=file][multiple]').first.set_input_files([f'{SM}/game-index.json', f'{SM}/dialogue-index-StoryPack_Rizia.json'])
    pg.wait_for_function("document.body.innerText.includes('Dialogue index connected')", timeout=60000)

    # a mod with a lesson's news article, downloaded and put in a folder
    pg.goto(BASE + '#/learn/news'); pg.wait_for_timeout(500)
    pg.locator('main').get_by_role('button', name='Add ').first.click(); pg.wait_for_timeout(2500)
    look('made')
    pg.goto(BASE + '#/write'); pg.wait_for_timeout(600)   # (a phone's top bar has no Download: the page's own is used)
    with pg.expect_download() as dl: pg.locator('main').get_by_role('button', name='Download').first.click()
    z = zipfile.ZipFile(io.BytesIO(open(dl.value.path(), 'rb').read()))
    z.extractall(tmp)
    folder = os.path.join(tmp, z.namelist()[0].split('/')[0])
    own = sorted(n.split('/', 1)[1] for n in z.namelist())
    ok('data/NewsData.json' in own and 'project.modkit.json' in own, f'the download: {own}')

    def open_folder():
        """The mod's folder; at phone width as a zip (headless Chrome never finishes picking a folder there)."""
        pg.goto(BASE + '#/write'); pg.wait_for_timeout(500)
        if phone:
            zp = os.path.join(tmp, 'again.zip')
            with zipfile.ZipFile(zp, 'w') as out:
                for d, _, names in os.walk(folder):
                    for n in names: out.write(os.path.join(d, n), os.path.relpath(os.path.join(d, n), tmp))
            pg.locator('input[accept*=".zip"]').first.set_input_files(zp)
        else: pg.locator('input[webkitdirectory]').first.set_input_files(folder)
        pg.wait_for_timeout(3000)
    open_folder()
    ok(pg.locator('.hand').count() == 0 and 'handFiles' not in project(), 'its own folder: nothing to note')
    had = len(project()['items'])
    open(os.path.join(folder, 'data', 'BillData.json'), 'w').write('{"items":[]}')
    open_folder()
    pg.goto(BASE + '#/write'); pg.wait_for_timeout(800)
    note = pg.locator('.hand')
    ok(note.count() == 1 and 'data/BillData.json' in note.inner_text() and 'NewsData' not in note.inner_text(), 'the note names the file added by hand: ' + (note.inner_text()[:400] if note.count() else '(none)'))
    ok(project().get('handFiles') == ['data/BillData.json'], f'and the project keeps it: {project().get("handFiles")}')
    if note.count(): note.scroll_into_view_if_needed()
    look('note')
    pg.get_by_role('button', name='Undo').first.click(); pg.wait_for_timeout(1500)
    ok('handFiles' not in project() and len(project()['items']) == had, 'one Undo brings back the mod before')

    # a game conversation: its script, and played under "Try it" (a menu that follows an answer comes up)
    mod = {**project(), 'conversations': [], 'images': [], 'items': [{'id': 'ce1', 'type': 'convedit', 'key': 'MyMod_Overview', 'title': 'Changes to the first overview', 'conversation': 'Turn01_A_TorasPoliticalOverview', 'edits': []}]}
    pf = os.path.join(tmp, 'project.modkit.json'); json.dump(mod, open(pf, 'w'))
    pg.goto(BASE + '#/write'); pg.wait_for_timeout(500)
    pg.locator('input[accept*=".zip"]').first.set_input_files(pf); pg.wait_for_timeout(2500)
    pg.goto(BASE + '#/write/item/ce1'); pg.wait_for_timeout(1500)
    ok(pg.locator('.tbl').count() > 0 and 'The player chooses' in pg.locator('.tbl').first.inner_text(), 'the script shows the conversation and its menus')
    look('script')
    tab = pg.get_by_role('tab', name='Try it')
    if not tab.count(): tab = pg.get_by_role('button', name='Try it')
    if not tab.count(): tab = pg.locator('a.jump')   # (narrow: it is below the script)
    ok(tab.count() > 0, 'there is a Try it')
    if tab.count(): tab.first.click(); pg.wait_for_timeout(1500); look('tryit')

    # the lessons
    for l in ('characteredit', 'mapplaceedit', 'routineedit', 'helppanel', 'cabinet', 'govpost', 'storyflags'):
        pg.goto(BASE + '#/learn/' + l); pg.wait_for_timeout(350)
        ok(pg.locator('main h1').inner_text().strip() != '', f'lesson {l}: {pg.locator("main h1").inner_text().strip()}')
        look('lesson-' + l)
    br.close()
print(f'{TAG}: {"all passed" if not fails else f"{fails} FAILED"}; screenshots in {SHOTS}')
sys.exit(1 if fails else 0)
