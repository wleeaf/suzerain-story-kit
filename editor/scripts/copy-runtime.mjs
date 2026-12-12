// Copies the built runtime into public/downloads so the site can offer it. Run by npm before dev and build.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
const src = new URL('../../runtime/bin/x64/Release/net6.0/ModKit.Runtime.dll', import.meta.url);
const dir = new URL('../public/downloads/', import.meta.url);
if (existsSync(src)) { mkdirSync(dir, { recursive: true }); copyFileSync(src, new URL('ModKit.Runtime.dll', dir)); console.log('runtime copied'); }
else console.warn('runtime not built: build ../runtime first to offer the download');
