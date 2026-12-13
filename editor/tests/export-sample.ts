// Writes a sample mod as a mod folder, for tests/MergeTest:
//   node --experimental-strip-types tests/export-sample.ts <game-index.json> <out dir>
//       the sample of every content type (sample-mod.ts)
//   node --experimental-strip-types tests/export-sample.ts <game-index.json> <out dir> <dialogue-index-StoryPack_Rizia.json>
//       the sample of every edit of the game's own content (sample-edits.ts)
//   node --experimental-strip-types tests/export-sample.ts <game-index.json> <out dir> --war <war-index.json>
//       a sample war (war-sample.ts); --war-fast: the same war, declared at once, for playtests
//   ... --valley <war-index.json> / --valley-fast: a sample war on a war map of the mod (war-sample.ts)
//   ... --story <dialogue-index-StoryPack_Rizia.json>: the sample of every milestone 5 type (sample-story.ts): bills,
//       statuses, choice panels, codex entries, relations, lasting changes, an ending, scene orders, a war in decisions
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { compile } from '../src/lib/compile.ts';
import { modFiles } from '../src/lib/exporter.ts';
import { sampleMod } from './sample-mod.ts';
import { sampleEdits } from './sample-edits.ts';
import { sampleMapWar, sampleWar } from './war-sample.ts';
import { sampleStory } from './sample-story.ts';
import { checkWar } from '../src/lib/warindex.ts';

const [ixPath, outDir, third, fourth] = process.argv.slice(2);
if (!ixPath || !outDir) { console.error('usage: export-sample.ts <game-index.json> <out dir> [dialogue index | --war <war index> | --story <dialogue index>]'); process.exit(2); }
const ix = JSON.parse(readFileSync(ixPath, 'utf8'));
const war = ['--war', '--war-fast', '--valley', '--valley-fast'].includes(third) ? checkWar(JSON.parse(readFileSync(fourth, 'utf8'))) : null;
const story = third === '--story';
const dx = story ? JSON.parse(readFileSync(fourth, 'utf8')) : third && !war ? JSON.parse(readFileSync(third, 'utf8')) : null;
const mod = war ? (third.startsWith('--valley') ? sampleMapWar(ix, war, third === '--valley-fast') : sampleWar(ix, war, third === '--war-fast'))
  : story ? sampleStory(ix) : dx ? sampleEdits(dx) : sampleMod();
const out = compile(mod, ix, dx, war);
for (const p of out.problems) console.log(p.level.toUpperCase(), p.text);
for (const [path, text] of Object.entries(modFiles(mod, out))) {
  mkdirSync(dirname(`${outDir}/${path}`), { recursive: true });
  writeFileSync(`${outDir}/${path}`, text);
}
console.log(`wrote ${outDir} (${Object.keys(out.files).length} data files, ${Object.keys(out.kit).length} kit files, ${out.errors.length} errors)`);
process.exitCode = out.errors.length ? 1 : 0;
