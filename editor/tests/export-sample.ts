// Writes a sample mod as a mod folder, for tests/MergeTest:
//   node --experimental-strip-types tests/export-sample.ts <game-index.json> <out dir>
//       the sample of every content type (sample-mod.ts)
//   node --experimental-strip-types tests/export-sample.ts <game-index.json> <out dir> <dialogue-index-StoryPack_Rizia.json>
//       the sample of every edit of the game's own content (sample-edits.ts)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { compile } from '../src/lib/compile.ts';
import { modFiles } from '../src/lib/exporter.ts';
import { sampleMod } from './sample-mod.ts';
import { sampleEdits } from './sample-edits.ts';

const [ixPath, outDir, dxPath] = process.argv.slice(2);
if (!ixPath || !outDir) { console.error('usage: export-sample.ts <game-index.json> <out dir> [dialogue index]'); process.exit(2); }
const dx = dxPath ? JSON.parse(readFileSync(dxPath, 'utf8')) : null;
const mod = dx ? sampleEdits(dx) : sampleMod();
const out = compile(mod, JSON.parse(readFileSync(ixPath, 'utf8')), dx);
for (const p of out.problems) console.log(p.level.toUpperCase(), p.text);
for (const [path, text] of Object.entries(modFiles(mod, out))) {
  mkdirSync(dirname(`${outDir}/${path}`), { recursive: true });
  writeFileSync(`${outDir}/${path}`, text);
}
console.log(`wrote ${outDir} (${Object.keys(out.files).length} data files, ${out.errors.length} errors)`);
process.exitCode = out.errors.length ? 1 : 0;
