// Compiles an editor project into a story mod folder, exactly as the editor's "write to the game folder" does.
//   node --experimental-strip-types release/export-mod.ts <project.modkit.json> <index dir> <out dir>
// <index dir> holds the files the runtime writes from the player's own game (game-index.json,
// dialogue-index- and records-<the mod's story>.json, war-index.json): normally <game>/StoryMods. The mod is written to
// <out dir>/<mod id>/. Exits 1 on a compile error.
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { compile } from '../editor/src/lib/compile.ts';
import { migrateMod } from '../editor/src/lib/model.ts';
import { modFiles } from '../editor/src/lib/exporter.ts';
import { checkRx, rxFiles } from '../editor/src/lib/records.ts';

const [project, indexDir, outDir] = process.argv.slice(2);
if (!project || !indexDir || !outDir) {
  console.error('usage: export-mod.ts <project.modkit.json> <index dir> <out dir>');
  process.exit(2);
}
const read = (name: string, need = true) => {
  const p = join(indexDir, name);
  if (!existsSync(p)) { if (need) { console.error(`missing ${p}: start the game once with the kit installed`); process.exit(2); } return null; }
  return JSON.parse(readFileSync(p, 'utf8'));
};
const ix = read('game-index.json');
const mod = migrateMod(JSON.parse(readFileSync(project, 'utf8')));
// The dialogue index of the mod's own story: edits of the game's conversations are checked against it, as in the editor.
const dx = read(`dialogue-index-${mod.pack}.json`, false);
const war = read('war-index.json', false);
// The records index: edits of the game's decisions and other records are checked against it.
const rx = read(`records-${mod.pack}.json`, false);
if (rx) rxFiles[mod.pack] = checkRx(rx);
const out = compile(mod, ix, dx, war);
for (const e of out.errors) console.error('ERROR', typeof e === 'string' ? e : JSON.stringify(e));
console.log(`${mod.id} ${mod.version}: ${out.errors.length} errors, ${out.warnings.length} warnings; game index ${ix.stamp ?? '?'}`);
for (const w of out.warnings) console.log('warning', typeof w === 'string' ? w : JSON.stringify(w));
if (out.errors.length) process.exit(1);
const target = join(outDir, mod.id);
rmSync(target, { recursive: true, force: true });
for (const [p, c] of Object.entries(modFiles(mod, out))) {
  mkdirSync(dirname(join(target, p)), { recursive: true });
  writeFileSync(join(target, p), c as string | Uint8Array);
}
console.log(target);
