// Run with node --import tsx tools/scripts/gore6-skinperf.mjs [reference commit].
// Compile private copies in memory to compare the spatial index itself, including tie order.
// No diagnostics or additional exports go into the game.
import { strictEqual } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { Vector3 } from 'three';
import { buildInterior } from '../../src/characters/anatomy/build.ts';
import { brokenFaceGeometry, FACE_GEAR, MASK, VISOR } from '../../src/characters/anatomy/faceGear.ts';
import { archetypeById, rigFor } from '../../src/characters/archetypes.ts';
import { parseModel } from '../../src/characters/model.ts';

const ref = process.argv[2];
const file = 'src/gore/surface.ts';
async function probe(reference) {
  const source = reference && ref
    ? execFileSync('git', ['show', '--end-of-options', ref + ':' + file], { encoding: 'utf8' })
    : readFileSync(file, 'utf8');
  const out = await build({
    stdin: { contents: source + '\nexport { skinGroups }', resolveDir: resolve('src/gore'), loader: 'ts' },
    bundle: true, platform: 'node', format: 'esm', write: false,
  });
  const code = Buffer.from(out.outputFiles[0].contents).toString('base64');
  // Separate modules prevent a shared geometry or influence cache from masking a difference.
  return import('data:text/javascript;base64,' + code + '#' + (reference ? 'fresh' : 'prepared'));
}
const fresh = await probe(true), prepared = await probe(false);
const totals = { models: 0, lods: 0, capped: 0, fitted: 0, triangles: 0, groups: 0, bytes: 0 };
function check(geometry, label) {
  // The reference always starts without a prepared index.
  const expected = fresh.skinGroups(geometry), actual = prepared.skinGroups(geometry);
  for (const key of ['index', 'skinIndex', 'bones', 'leads', 'wdiv', 'miss', 'pos', 'idx', 'wts']) {
    strictEqual(actual[key], expected[key], label + ' ' + key);
  }
  for (const key of ['lead', 'from', 'to', 'box', 'err', 'oFrom', 'oBone', 'oWeight', 'tris', 'influence']) {
    const bytes = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
    strictEqual(bytes(expected[key]).compare(bytes(actual[key])), 0, label + ' ' + key);
    totals.bytes += actual[key].byteLength;
  }
  totals.triangles += actual.tris.length;
  totals.groups += actual.lead.length;
}
const dir = 'public/assets/characters';
for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()) {
  if (!name.endsWith('.bin')) continue;
  const bytes = readFileSync(dir + '/' + name);
  const model = parseModel(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  if (model.meta.kind !== 'character' || !model.attributes.skinIndex) continue;
  totals.models++;
  const def = archetypeById(model.meta.id);
  let fit;
  if (def.rig === 'humanoid' && def.stumps === 'flesh') {
    const bind = model.meta.skeleton.map(b => new Vector3(...b.pos));
    fit = buildInterior(model, rigFor(def), bind, def.id.length * 977 + bind.length, 0.5).userData.face;
  }
  for (let i = 0; i < model.lods.length; i++) {
    const body = model.lods[i], cap = model.lodsWithCaps[i], label = name + ' LOD ' + i;
    prepared.prepareSkinRay(body, cap);
    check(body, label);
    totals.lods++;
    // A fitted cap can be requested even before the idle queue prepares an intact cap.
    if (fit) {
      const seen = new Set([body, cap]);
      for (const g of [body, cap]) for (const bits of [MASK, FACE_GEAR, VISOR]) {
        const variant = brokenFaceGeometry(model, g, fit, bits);
        if (seen.has(variant)) continue;
        seen.add(variant);
        check(variant, label + (g === cap ? ' capped ' : ' ') + bits);
        totals.fitted++;
      }
    }
    if (cap !== body) {
      prepared.prepareSkinRay(cap);
      check(cap, label + ' capped');
      totals.capped++;
    }
  }
}
console.log(JSON.stringify({ reference: ref || 'fresh build', ...totals }, null, 2));
