// Copies the Suzerain Story Kit release zip (KitLoader + ModKit Runtime + an empty StoryMods folder, the same file
// players get) into public/downloads so the site can offer it. Run by npm before dev and build.
//   $STORY_KIT_ZIP, or the newest dist/Suzerain-Story-Kit-*.zip of this repo (release/build.sh)
//                                                             -> downloads/Suzerain-Story-Kit.zip
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const dir = new URL('../public/downloads/', import.meta.url);
// Earlier sites offered one runtime per loader and KitLoader on its own; only the kit is offered now.
for (const old of ['ModKit.Runtime.dll', 'kitloader', 'KitLoader.zip']) rmSync(new URL(old, dir), { recursive: true, force: true });
function offer(src, to, what) {
  if (!src || !existsSync(src)) { console.warn(`${what} not built (release/build.sh): the site won't offer it`); return; }
  const dest = new URL(to, dir);
  mkdirSync(new URL('.', dest), { recursive: true });
  copyFileSync(src, dest);
  console.log(`${what} copied`);
}
let zip = process.env.STORY_KIT_ZIP;
if (!zip) {
  const dist = fileURLToPath(new URL('../../dist/', import.meta.url));
  const found = existsSync(dist) ? readdirSync(dist).filter(f => /^Suzerain-Story-Kit-.*\.zip$/.test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) : [];
  if (found.length) zip = dist + found[found.length - 1];
}
offer(zip, 'Suzerain-Story-Kit.zip', 'Suzerain Story Kit');
