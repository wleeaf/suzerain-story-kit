// Copies the built runtime (one build per loader) and the KitLoader package into public/downloads so the site can
// offer them. Run by npm before dev and build.
//   ../runtime: dotnet build -c Release                       -> downloads/ModKit.Runtime.dll (MelonLoader)
//               dotnet build -c Release -p:KitHost=KitLoader  -> downloads/kitloader/ModKit.Runtime.dll
//   KitLoader:  $KITLOADER_ZIP, or the loader repo's build/dist/KitLoader-*-version.zip next to this repo
//                                                             -> downloads/KitLoader.zip
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const dir = new URL('../public/downloads/', import.meta.url);
function offer(src, to, what) {
  if (!src || !existsSync(src)) { console.warn(`${what} not built: the site won't offer it`); return; }
  const dest = new URL(to, dir);
  mkdirSync(new URL('.', dest), { recursive: true });
  copyFileSync(src, dest);
  console.log(`${what} copied`);
}
offer(new URL('../../runtime/bin/MelonLoader/Release/net6.0/ModKit.Runtime.dll', import.meta.url), 'ModKit.Runtime.dll', 'runtime (MelonLoader)');
offer(new URL('../../runtime/bin/KitLoader/Release/net6.0/ModKit.Runtime.dll', import.meta.url), 'kitloader/ModKit.Runtime.dll', 'runtime (KitLoader)');
let zip = process.env.KITLOADER_ZIP;
if (!zip) {
  const dist = fileURLToPath(new URL('../../../loader/build/dist/', import.meta.url));
  const found = existsSync(dist) ? readdirSync(dist).filter(f => /^KitLoader-.*-version\.zip$/.test(f)).sort() : [];
  if (found.length) zip = dist + found[found.length - 1];
}
offer(zip, 'KitLoader.zip', 'KitLoader');
