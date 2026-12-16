// Verify the fitted grids and texture bounds on the shipped character assets.
import { readFileSync, existsSync } from 'node:fs';
import { Vector3 } from 'three';
import assert from 'node:assert/strict';
import { ARCHETYPES, rigFor } from '../../src/characters/archetypes';
import { parseModel } from '../../src/characters/model';
import { measureBody } from '../../src/characters/anatomy/build';
import { EXTRA_DRAW, EXTRA_ROAD, EXTRA_VOLUME, BONE_TEXTURE_SIZE, HISTORY_FIRST, HISTORY_HEAD } from '../../src/characters/anatomy/glsl';
import { VOLUME_TEXELS } from '../../src/characters/anatomy/volumeShape';

assert.equal(EXTRA_ROAD, EXTRA_VOLUME + VOLUME_TEXELS);
assert.equal(EXTRA_DRAW, EXTRA_ROAD + 2);

const root = 'public/assets/characters/';
const manifest = JSON.parse(readFileSync(root + 'manifest.json', 'utf8'));
let checked = 0, largest = 0, withCaps = 0;
for (const def of ARCHETYPES) {
  const name = def.id + '.bin';
  const file = root + (existsSync(root + 'militia/' + name) ? 'militia/' + name : manifest.models[def.id]?.file ?? name);
  if (!existsSync(file)) continue;
  const buf = readFileSync(file);
  const model = parseModel(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const bind = model.meta.skeleton.map(b => new Vector3(...b.pos));
  largest = Math.max(largest, bind.length);
  assert.ok(bind.length * 4 + EXTRA_DRAW <= BONE_TEXTURE_SIZE ** 2);
  if (def.rig !== 'humanoid' || def.stumps !== 'flesh') continue;
  // There are more matrices than moving bones. Do not count the end caps as unused.
  withCaps = Math.max(withCaps, bind.length);
  assert.ok(bind.length * 4 + EXTRA_DRAW <= HISTORY_FIRST, file);
  const shapes = measureBody(model, rigFor(def), bind).volumes!;
  assert.equal(shapes.length, 6);
  const owners = new Set<number>();
  for (const s of shapes) {
    assert(s.invHeight > 0);
    assert(s.corners.every(Number.isFinite) && s.positions.every(Number.isFinite) && s.rows.every(Number.isFinite));
    for (const j of s.bones) owners.add(j);
    for (let j = 0; j < s.y; j++) {
      assert(s.rows[4 * j + 2]! > 0 && s.rows[4 * j + 3]! > 0);
    }
  }
  assert.equal(owners.size, 17, file);
  checked++;
  console.log(def.id, 'mm', ...[5, 1, 2, 3, 4].map(i => Math.round(1000 / shapes[i]!.invHeight)));
}
assert(checked > 10);
console.log({ checked, largest, extras: EXTRA_DRAW, free: BONE_TEXTURE_SIZE ** 2 - EXTRA_DRAW - largest * 4 });
console.log({ withCaps, planes: HISTORY_HEAD - withCaps * 4 - EXTRA_DRAW, afterHistory: HISTORY_FIRST - withCaps * 4 - EXTRA_DRAW });
