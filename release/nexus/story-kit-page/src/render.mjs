// Renders the page's images from the HTML in this folder (Playwright + Chrome), then writes the JPG/PNG files.
//   node render.mjs [name ...]          all images, or only those whose output name contains one of the words
// Needs playwright-core (PLAYWRIGHT_FROM: a folder whose node_modules has it) and Google Chrome; Python 3 with Pillow
// converts and checks the sizes.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', 'images');
const require = createRequire((process.env.PLAYWRIGHT_FROM || '/home/taceddinsancak/Desktop/Projects/outvela') + '/node_modules/');
const { chromium } = require('playwright-core');
const only = process.argv.slice(2);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const body = await readFile(join(HERE, p));
    res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(body);
  } catch { res.writeHead(404); res.end(); }
}).listen(0, '127.0.0.1');
await new Promise(r => server.on('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;

const gallery = JSON.parse(await readFile(join(HERE, 'gallery.json'), 'utf8'));
const sections = JSON.parse(await readFile(join(HERE, 'sections.json'), 'utf8'));
// [page, width, height, scale, output (under images/), format]
const jobs = [
  ['thumbnail.html', 1920, 1080, 1, 'main-image-1920x1080', 'jpg'],
  ['header.html', 1300, 372, 2, 'header-2600x744', 'jpg'],
  ['header.html', 1300, 372, 1, 'header-1300x372', 'jpg'],
  ['kitloader-header.html', 1300, 372, 2, 'readme/kitloader-banner', 'jpg'],   // the KitLoader repository's README
  ['social.html?r=kit', 1280, 640, 1, 'readme/social-story-kit', 'jpg'],       // GitHub social previews
  ['social.html?r=loader', 1280, 640, 1, 'readme/social-kitloader', 'jpg'],
  ...gallery.map(g => [`gallery.html?id=${g.id}`, 1920, 1080, 1, `gallery/${g.id}`, 'jpg']),
  ...sections.map(s => [`section.html?id=${s.id}`, 900, 110, 2, `sections/${s.id}`, 'png']),
].filter(j => !only.length || only.some(w => j[4].includes(w)));

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
for (const [page, w, h, scale, out, fmt] of jobs) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  const tab = await ctx.newPage();
  await tab.goto(`${base}/${page}`);
  await tab.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 15000 });
  await tab.waitForTimeout(300);
  const png = join(OUT, out + '.render.png');
  await mkdir(dirname(png), { recursive: true });
  await tab.screenshot({ path: png, omitBackground: fmt === 'png' });
  await ctx.close();
  // PNG stays PNG (optimised); JPG at quality 90, 4:4:4 so the teal edges and small type stay clean.
  execFileSync('python3', ['-c', `
import sys, os
from PIL import Image
src, dst, fmt = sys.argv[1:4]
im = Image.open(src).convert('RGB' if fmt == 'jpg' else 'RGBA')
if fmt == 'jpg': im.save(dst, 'JPEG', quality=90, subsampling=0, optimize=True, progressive=True)
else: im.save(dst, 'PNG', optimize=True)
os.remove(src)
print(f"{dst.split('/images/')[-1]}: {im.size[0]}x{im.size[1]}, {os.path.getsize(dst)/1024:.0f} KB")
`, png, join(OUT, `${out}.${fmt}`), fmt], { stdio: 'inherit' });
}
await browser.close();
server.close();
