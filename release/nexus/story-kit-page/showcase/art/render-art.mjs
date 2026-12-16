// Renders art.html to the showcase mod's PNG pictures: node render-art.mjs (Playwright and Chrome, as ../src/render.mjs).
import { chromium } from '/home/taceddinsancak/Desktop/Projects/outvela/node_modules/playwright-core/index.mjs';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
// new_bell.png (the news picture) is a photograph since 1.0.1: see photo.py. art.html still draws the 1.0.0 engraving (?id=new_bell).
for (const [id, w, h] of [['bell_foundry', 512, 512]]) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  await p.goto(`file://${here}art.html?id=${id}`); await p.waitForSelector('body[data-ready="1"]');
  await p.screenshot({ path: `${here}${id}.png` }); console.log(`${id}.png ${w}x${h}`); await p.close();
}
await b.close();
