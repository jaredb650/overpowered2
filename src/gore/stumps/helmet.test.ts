import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parseModel } from '../../characters/model';
import { HumanoidBone as B } from '../../characters/rig';
import { Bone, Group, Skeleton, SkinnedMesh } from 'three';
import { HelmetCloseup, helmetShell } from './helmet';
import { dentedHelmet, type HelmetDamage } from './helmetDamage';

it('keeps the mask rigid without changing the neck on the pooled Juggernaut model', () => {
  const raw = readFileSync('public/assets/characters/juggernaut.bin');
  const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const chain = model.chains.get(B.neck)!;
  const original = chain.index!.array.slice();
  const shell = helmetShell(chain);
  expect(helmetShell(chain)).toBe(shell);
  expect(chain.index!.array).toEqual(original);
  expect(shell.getAttribute('position')).toBe(chain.getAttribute('position'));
  expect(shell.index!.count).toBeLessThan(original.length);
  const bones = shell.getAttribute('skinIndex'), weights = shell.getAttribute('skinWeight');
  const pos = shell.getAttribute('position');
  let low = Infinity, high = -Infinity;
  for (const i of shell.index!.array) {
    let held = 0;
    for (let j = 0; j < 4; j++) if (bones.getComponent(i, j) === B.head) held += weights.getComponent(i, j);
    expect(held).toBeGreaterThanOrEqual(0.97);
    low = Math.min(low, pos.getY(i));
    high = Math.max(high, pos.getY(i));
  }
  const jaw = model.meta.skeleton[B.head]!.pos[1];
  expect(low).toBeCloseTo(jaw, 2);
  expect(high - low).toBeGreaterThan(0.3);
});

it('separates the live collar from the mask and restores both skin layers on interruption', () => {
  const raw = readFileSync('public/assets/characters/juggernaut.bin');
  const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const root = new Group(), bones = model.meta.skeleton.map(() => new Bone());
  const original = model.lodsWithCaps[0]!;
  const mesh = new SkinnedMesh(original), backing = new SkinnedMesh(original);
  root.add(mesh, backing);
  const closeup = new HelmetCloseup({ root, mesh, bones });
  closeup.apply();
  const live = mesh.geometry;
  expect(live).not.toBe(original);
  expect(backing.geometry).toBe(live);
  const index = live.index!.array, skin = live.getAttribute('skinIndex');
  const weights = live.getAttribute('skinWeight');
  const onHead = (i: number) => {
    for (let j = 0; j < 4; j++) if (skin.getComponent(i, j) === B.head && weights.getComponent(i, j) > 0) return 1;
    return 0;
  };
  let crossings = 0, steel = 0;
  for (let i = 0; i < index.length; i += 3) {
    const n = onHead(index[i]!) + onHead(index[i + 1]!) + onHead(index[i + 2]!);
    if (n === 3) steel++;
    else if (n) crossings++;
  }
  expect(steel).toBeGreaterThan(0);
  expect(crossings).toBe(0);
  closeup.dispose();
  expect(mesh.geometry).toBe(original);
  expect(backing.geometry).toBe(original);
  for (const i of [B.head, B.neck, B.chest]) expect(bones[i]!.children).toHaveLength(0);
});

it.each([-1, 1])('buckles the stock slit on the struck side (%i) and carries that same dent onto the detached head', side => {
  const raw = readFileSync('public/assets/characters/juggernaut.bin');
  const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const root = new Group();
  const bones = model.meta.skeleton.map(b => {
    const bone = new Bone();
    bone.position.fromArray(b.pos);
    root.add(bone);
    return bone;
  });
  const original = model.lodsWithCaps[0]!;
  const mesh = new SkinnedMesh(original), backing = new SkinnedMesh(original);
  root.add(mesh, backing);
  root.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));
  const closeup = new HelmetCloseup({ root, mesh, bones }, side);
  const pos = original.getAttribute('position');
  const pristine = pos.array.slice();
  for (const name of ['position', 'aMat', 'aColor', 'uv']) {
    expect(mesh.geometry.getAttribute(name)).toBe(original.getAttribute(name));
  }
  const hit = (damage: HelmetDamage) => {
    closeup.pose(0, damage);
    closeup.apply();
    const shape = mesh.geometry;
    expect(backing.geometry).toBe(shape);
    closeup.apply();
    expect(mesh.geometry).toBe(shape);
    return shape;
  };
  const struck = hit('struck');
  const torn = hit('torn');
  const loose = helmetShell(torn);
  const crushed = hit('crushed');
  const slammed = dentedHelmet(loose, mesh, 'slammed', 1);
  expect(loose.getAttribute('position')).toBe(torn.getAttribute('position'));
  const p = struck.getAttribute('position'), q = crushed.getAttribute('position');
  const mat = struck.getAttribute('aMat'), unlit = loose.getAttribute('aMat');
  const head = bones[B.head]!.position;
  let buckle = 0, second = 0, crown = 0, lostLight = false;
  for (const i of loose.index!.array) {
    const x = (p.getX(i) - head.x) * side;
    if (x > 0 && i < pos.count) buckle = Math.max(buckle, pos.getZ(i) - p.getZ(i));
    crown = Math.max(crown, p.getY(i) - slammed.getAttribute('position').getY(i));
    if (x < 0) second = Math.max(second, p.getZ(i) - q.getZ(i));
    if (mat.getW(i) > unlit.getW(i) && x < 0) lostLight = true;
  }
  expect(buckle).toBeGreaterThan(0.02);
  expect(second).toBeGreaterThan(0.05);
  expect(crown).toBeGreaterThan(0.05);
  expect(lostLight).toBe(true);
  expect(pos.array).toEqual(pristine);
  closeup.dispose();
  expect(mesh.geometry).toBe(original);
  expect(backing.geometry).toBe(original);
});
