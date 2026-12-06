// The arm check: what a scene's hands and arms do, measured on the real hand layer with no browser (about 5 s).
//
//   node tools/arm-check.mjs <scene> [body] [lie]
//
//   <scene>  a file in src/enemies/outpost/executions/scenes/ (katanaRise, knife, takedownStab ...; a path or `.ts` is fine)
//   [body]   stand | kneel | floor | downed; left out, every body the scene lists
//   [lie]    back | front | side: how a man on the floor lies. Left out, a `floor` man is face down (the core scripts him
//            prone) and a `downed` man is played all three ways (a ragdoll lands any way up), one report each.
//
// It prints, for each body: every place a limit is passed (wrists over 25 degrees held, 40 on any frame, 50 at the ends of a
// big katana cut; a sleeve's cut end on the screen; a palm out of reach; an edge that does not lead; a blade that rolls),
// each cut's numbers, and both hands and the prop at every key time. The reports stay in tools/out/arms/.
// The method: docs/notes/executions.md, "How to place hands and arms". The code: src/enemies/outpost/executions/armCheck.ts.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [scene, body, lie] = process.argv.slice(2);
if (!scene) {
  console.error('usage: node tools/arm-check.mjs <scene> [stand|kneel|floor|downed] [back|front|side]');
  process.exit(2);
}
const name = scene.replace(/^.*\//, '').replace(/\.ts$/, '');
const out = join(root, 'tools/out/arms');
if (existsSync(out)) for (const f of readdirSync(out)) if (f.startsWith(`${name}-`)) rmSync(join(out, f));
const run = spawnSync('npx', ['vitest', 'run', 'src/enemies/outpost/executions/armCheck.test.ts'], {
  cwd: root, env: { ...process.env, ARM_SCENE: name, ...(body ? { ARM_BODY: body } : {}), ...(lie ? { ARM_LIE: lie } : {}) }, encoding: 'utf8',
});
const reports = existsSync(out) ? readdirSync(out).filter(f => f.startsWith(`${name}-`)).sort() : [];
if (reports.length === 0) {
  console.error((run.stdout + run.stderr).split('\n').filter(l => /Error|error|FAIL|no scene/.test(l)).slice(0, 12).join('\n') || run.stdout + run.stderr);
  process.exit(1);
}
let over = 0;
for (const f of reports) {
  const text = readFileSync(join(out, f), 'utf8');
  if (text.includes('OVER THE LIMITS')) over++;
  console.log(text);
  console.log(`(kept in tools/out/arms/${f})\n`);
}
process.exit(over > 0 ? 1 : 0);
