// Writes the sample mod (every content type) as a mod folder, for tests/MergeTest:
//   node --experimental-strip-types tests/export-sample.ts <game-index.json> <out dir>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { compile } from '../src/lib/compile.ts';
import { modFiles } from '../src/lib/exporter.ts';
import { sampleMod } from './sample-mod.ts';

const [ixPath, outDir] = process.argv.slice(2);
if (!ixPath || !outDir) { console.error('usage: export-sample.ts <game-index.json> <out dir>'); process.exit(2); }
const mod = sampleMod();
const out = compile(mod, JSON.parse(readFileSync(ixPath, 'utf8')));
for (const p of out.problems) console.log(p.level.toUpperCase(), p.text);
for (const [path, text] of Object.entries(modFiles(mod, out))) {
  mkdirSync(dirname(`${outDir}/${path}`), { recursive: true });
  writeFileSync(`${outDir}/${path}`, text);
}
console.log(`wrote ${outDir} (${Object.keys(out.files).length} data files, ${out.errors.length} errors)`);
process.exitCode = out.errors.length ? 1 : 0;
