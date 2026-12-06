/**
 * The body wall on an opened body (the katana's real insides): an open cavity's rim is cut as skin, yellow fat and thick
 * dark muscle, deepest beside the spine, and the cavity's lining sits on the inside of that muscle, so the ribs and the
 * spine are in meat, not floating in a hollow shell. A solid cut face has its band of fat too. A cut lung is spongy.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from '../characters/archetypes';
import { parseModel } from '../characters/model';
import { buildInterior, measureBody, Organ, Part } from '../characters/anatomy/build';
import { Character, type ArchetypeData } from '../characters/Character';
import { HumanoidBone as B } from '../characters/rig';
import { cutInterior, cutMesh, WALL_FAT, WALL_SKIN, type CutSide } from './cut';
import { BodyWall, bodyWallFor } from './sliced';

let husk: ArchetypeData;

beforeAll(() => {
  const def = archetypeById('husk');
  const rig = rigFor(def);
  const raw = readFileSync(resolve(process.cwd(), 'public/assets/characters/husk.bin'));
  const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const skel = model.meta.skeleton;
  const bindPositions = skel.map(s => new THREE.Vector3(...s.pos));
  const bindInverses = bindPositions.map(p => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
  const children: number[][] = skel.map(() => []);
  for (let i = 0; i < skel.length; i++) if (skel[i]!.parent >= 0) children[skel[i]!.parent]!.push(i);
  const measure = measureBody(model, rig, bindPositions);
  const mat = new THREE.MeshStandardMaterial();
  husk = {
    id: 'husk', def, rig, model, material: mat, woundMaterial: mat, woundDiscardMaterial: mat, farMaterial: mat,
    interior: buildInterior(model, rig, bindPositions, 17, 1, measure),
    interiorFar: buildInterior(model, rig, bindPositions, 17, 0.5, measure),
    flesh: measure.flesh, interiorMaterial: null, backingMaterial: null, time: { elapsed: 0 },
    boneCount: skel.length, bindInverses, bindPositions, children,
    acquireLimb() {
      throw new Error('unused');
    },
  } as unknown as ArchetypeData;
});

function standing(): Character {
  const c = new Character(husk);
  c.reset();
  c.root.updateMatrixWorld(true);
  return c;
}

const bonePos = (c: Character, b: number) => new THREE.Vector3().setFromMatrixPosition(c.bones[b]!.matrixWorld);

/** The cut face's vertices (group 1) of a piece, with their colours, in the cut's frame. */
function capVertices(side: CutSide): { p: THREE.Vector3; c: THREE.Color }[] {
  const g = side.geometry;
  const pos = g.getAttribute('position').array as Float32Array;
  const col = g.getAttribute('color').array as Float32Array;
  const idx = g.getIndex()!.array;
  const cap = g.groups[1]!;
  const seen = new Set<number>();
  const out: { p: THREE.Vector3; c: THREE.Color }[] = [];
  for (let t = cap.start; t < cap.start + cap.count; t++) {
    const v = idx[t]!;
    if (seen.has(v)) continue;
    seen.add(v);
    out.push({
      p: new THREE.Vector3(pos[v * 3]!, pos[v * 3 + 1]!, pos[v * 3 + 2]!).add(side.origin),
      c: new THREE.Color(col[v * 3]!, col[v * 3 + 1]!, col[v * 3 + 2]!),
    });
  }
  return out;
}

/** Yellow fat: more green than a red meat or the pale skin band has, and little blue. */
const isFat = (c: THREE.Color) => c.r > 0.5 && c.g > 0.45 && c.b < 0.3;
/** Dark muscle: red, almost no green. */
const isMuscle = (c: THREE.Color) => c.r > 0.2 && c.g < 0.05 && c.b < 0.05;

describe('an open cavity\'s rim is the body wall', () => {
  it('reads skin, then a band of yellow fat 0.5 to 1 cm in, then muscle as deep as the wall, then a skirt into the cavity', () => {
    const R = 0.15;
    const sphere = new THREE.SphereGeometry(R, 48, 24);
    const depth = 0.045;
    const res = cutMesh(sphere, new THREE.Vector3(), new THREE.Vector3(0, 1, 0), [], undefined, undefined, {
      trunkArea: 0.012, buildLining: true,
      wall: (x, _y, z, inward) => {
        inward.set(-x, 0, -z).normalize();
        return depth;
      },
    });
    const top = res.above[0]!;
    expect(top.hasCavity).toBe(true);
    const verts = capVertices(top);
    const inPlane = verts.filter(v => Math.abs(v.p.y) < 1e-4);
    const radial = (v: { p: THREE.Vector3 }) => R - Math.hypot(v.p.x, v.p.z);
    // Fat: from the skin's band (0.25 cm) to 0.95 cm in, and nowhere else.
    const fat = inPlane.filter(v => isFat(v.c)).map(radial);
    expect(fat.length).toBeGreaterThan(40);
    expect(Math.min(...fat)).toBeGreaterThan(WALL_SKIN - 0.0015);
    expect(Math.max(...fat)).toBeLessThan(WALL_SKIN + WALL_FAT + 0.0015);
    expect(WALL_FAT).toBeGreaterThanOrEqual(0.005);
    expect(WALL_FAT).toBeLessThanOrEqual(0.01);
    // Muscle from just under the fat to the wall's full depth.
    const muscle = inPlane.filter(v => isMuscle(v.c)).map(radial);
    expect(Math.min(...muscle)).toBeLessThan(WALL_SKIN + WALL_FAT + 0.003);
    expect(Math.max(...muscle)).toBeGreaterThan(depth - 0.003);
    expect(Math.max(...inPlane.map(radial))).toBeLessThan(depth + 0.002);
    // The skirt goes down into the cavity from the wall's inner edge.
    const skirt = verts.filter(v => v.p.dot(top.capNormal) < -0.02);
    expect(skirt.length).toBeGreaterThan(20);
    for (const v of skirt) expect(radial(v)).toBeGreaterThan(depth);
    sphere.dispose();
  });

  it('sets the lining in by the wall, never out through the face just cut', () => {
    const R = 0.15;
    const sphere = new THREE.SphereGeometry(R, 48, 24);
    const res = cutMesh(sphere, new THREE.Vector3(), new THREE.Vector3(0, 1, 0), [], undefined, undefined, {
      trunkArea: 0.012, buildLining: true,
      wall: (x, y, z, inward) => {
        inward.set(-x, -y, -z).normalize();
        return 0.04;
      },
    });
    for (const side of [res.above[0]!, res.below[0]!]) {
      const g = side.geometry;
      const wall = g.getAttribute('aWall');
      expect(wall).toBeDefined();
      const pos = g.getAttribute('position').array as Float32Array;
      const w = wall.array as Float32Array;
      const n = side.capNormal;
      let moved = 0;
      for (let v = 0; v < wall.count; v++) {
        const dx = w[v * 3]!, dy = w[v * 3 + 1]!, dz = w[v * 3 + 2]!;
        const len = Math.hypot(dx, dy, dz);
        if (len === 0) continue;
        moved++;
        expect(len).toBeLessThanOrEqual(0.04 + 1e-5);
        // Never out through the cut face.
        expect(dx * n.x + dy * n.y + dz * n.z).toBeLessThanOrEqual(1e-6);
        // In, towards the middle.
        const px = pos[v * 3]! + side.origin.x, py = pos[v * 3 + 1]! + side.origin.y, pz = pos[v * 3 + 2]! + side.origin.z;
        expect(dx * px + dy * py + dz * pz).toBeLessThan(0);
      }
      expect(moved).toBeGreaterThan(300);
    }
    sphere.dispose();
  });

  it('is deepest beside his spine, then his chest, his belly and his sides, and none on a limb', () => {
    const c = standing();
    const wall = bodyWallFor(c)!;
    expect(wall).toBeTruthy();
    const scale = c.rig.height / 1.85;
    const inward = new THREE.Vector3();
    const m = c.bones[B.chest]!.matrixWorld.elements;
    const fwd = new THREE.Vector3(m[8]!, m[9]!, m[10]!).setY(0).normalize();
    const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), fwd).normalize();
    const chest = bonePos(c, B.chest).lerp(bonePos(c, B.neck), 0.3);
    const belly = bonePos(c, B.hips).lerp(bonePos(c, B.spine), 0.6);
    const at = (p: THREE.Vector3, dir: THREE.Vector3, r: number) => wall(p.x + dir.x * r, p.y + dir.y * r, p.z + dir.z * r, inward);
    const skinFat = WALL_SKIN + WALL_FAT;
    // At least the muscle asked for there (deeper where his bones lie deeper: the wall reaches his ribs), deepest behind.
    const atLeast = (got: number, muscle: number) => expect(got).toBeGreaterThanOrEqual(skinFat + muscle * scale - 0.001);
    const chestFront = at(chest, fwd, 0.15);
    const chestBack = at(chest, fwd.clone().negate(), 0.15);
    const bellyFront = at(belly, fwd, 0.15);
    const bellyBack = at(belly, fwd.clone().negate(), 0.15);
    atLeast(chestFront, BodyWall.chest);
    atLeast(chestBack, BodyWall.back);
    atLeast(bellyFront, BodyWall.belly);
    atLeast(bellyBack, BodyWall.back);
    atLeast(at(bonePos(c, B.spine), side, 0.12), BodyWall.side);
    expect(chestBack).toBeGreaterThan(chestFront);
    expect(bellyBack).toBeGreaterThan(bellyFront);
    // Where his bones are not deep (his belly, no ribs) the wall is the belly's own: 1.5 to 3 cm of muscle.
    expect(bellyFront).toBeLessThan(skinFat + 0.03 * scale + 0.001);
    // In: the direction points back at his middle.
    at(chest, fwd, 0.15);
    expect(inward.dot(fwd)).toBeLessThan(-0.9);
    // The numbers the owner asked for: chest wall 2-4 cm, belly 1.5-3, beside the spine 4-6, fat 0.5-1.
    expect(BodyWall.chest).toBeGreaterThanOrEqual(0.02);
    expect(BodyWall.chest).toBeLessThanOrEqual(0.04);
    expect(BodyWall.belly).toBeGreaterThanOrEqual(0.015);
    expect(BodyWall.belly).toBeLessThanOrEqual(0.03);
    expect(BodyWall.back).toBeGreaterThanOrEqual(0.04);
    expect(BodyWall.back).toBeLessThanOrEqual(0.06);
    // Off his trunk: the middle of his thigh, his upper arm, his head.
    for (const b of [B.thighL, B.upperArmR, B.head]) {
      const kid = b === B.head ? B.head : b + 1;
      const p = bonePos(c, b).lerp(bonePos(c, kid), 0.5);
      expect(wall(p.x + 0.02, p.y, p.z, inward)).toBe(0);
    }
  });

  it('puts his ribs in the muscle: the lining runs at his ribs, not well outside them', () => {
    const c = standing();
    const wall = bodyWallFor(c)!;
    const inward = new THREE.Vector3();
    const skin = c.bakePose();
    const skinPos = skin.getAttribute('position').array as Float32Array;
    const raw = c.bakeInteriorPose()!;
    const ipos = raw.getAttribute('position').array as Float32Array;
    const part = raw.getAttribute('aPart').array as Uint8Array;
    const spine = bonePos(c, B.spine);
    const chestY = bonePos(c, B.chest).y;
    const neckY = bonePos(c, B.neck).y;
    const scale = c.rig.height / 1.85;
    // The rib cage's vertices on his sides (off the spine and breast bone), between the chest bone and the collar.
    let checked = 0;
    let inWall = 0;
    for (let i = 0; i < part.length; i++) {
      if ((part[i]! & 7) !== Part.bone) continue;
      const x = ipos[i * 3]!, y = ipos[i * 3 + 1]!, z = ipos[i * 3 + 2]!;
      if (y < chestY - 0.06 * scale || y > neckY - 0.08 * scale) continue;
      const ax = x - spine.x, az = z - spine.z;
      const r = Math.hypot(ax, az);
      if (Math.abs(ax) < 0.07 * scale) continue;
      // The skin straight out from him past this rib point: the nearest skin vertex in that direction at that height.
      let best = -1;
      let bestR = 0;
      for (let v = 0; v < skinPos.length / 3; v++) {
        const sy = skinPos[v * 3 + 1]!;
        if (Math.abs(sy - y) > 0.015) continue;
        const sx = skinPos[v * 3]! - spine.x, sz = skinPos[v * 3 + 2]! - spine.z;
        const sr = Math.hypot(sx, sz);
        if (sr < r) continue;
        const cos = (sx * ax + sz * az) / (sr * r);
        if (cos < 0.995) continue;
        if (best < 0 || sr < bestR) {
          best = v;
          bestR = sr;
        }
      }
      if (best < 0) continue;
      const depth = wall(skinPos[best * 3]!, skinPos[best * 3 + 1]!, skinPos[best * 3 + 2]!, inward);
      if (depth <= 0) continue;
      checked++;
      // The lining is `depth` in from the skin. A rib point no further in than that plus a rib's thickness is in the wall.
      if (r >= bestR - depth - 0.012 * scale) inWall++;
    }
    expect(checked).toBeGreaterThan(30);
    expect(inWall / checked).toBeGreaterThan(0.8);
    skin.dispose();
    raw.dispose();
  });
});

describe('a solid cut face has its fat too', () => {
  it('a limb-sized cut shows a yellow band of fat between the skin and the meat', () => {
    const limb = new THREE.CylinderGeometry(0.06, 0.06, 0.5, 32, 4);
    const res = cutMesh(limb, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
    const verts = capVertices(res.above[0]!);
    const fat = verts.filter(v => isFat(v.c)).map(v => 0.06 - Math.hypot(v.p.x, v.p.z));
    expect(fat.length).toBeGreaterThan(30);
    expect(Math.min(...fat)).toBeGreaterThan(0.0015);
    expect(Math.max(...fat)).toBeLessThan(0.011);
    limb.dispose();
  });
});

describe('a cut lung is spongy, not a plate', () => {
  it('its face is mottled dark and light with airways cut in it', () => {
    const c = standing();
    const raw = c.bakeInteriorPose()!;
    const lungY = bonePos(c, B.chest).lerp(bonePos(c, B.neck), 0.42).y;
    // A sphere standing in for his skin, the plane through his lungs.
    const body = new THREE.SphereGeometry(0.5, 24, 16);
    body.translate(0, lungY, 0);
    const point = new THREE.Vector3(0, lungY, 0);
    const normal = new THREE.Vector3(0, 1, 0);
    const outer = cutMesh(body, point, normal, [], undefined, undefined, { trunkArea: 0.012, buildLining: true });
    const cut = cutInterior(raw, point, normal, outer);
    const g = cut.above[0]!;
    expect(g).toBeTruthy();
    const pos = g.getAttribute('position').array as Float32Array;
    const col = g.getAttribute('color').array as Float32Array;
    const origin = outer.above[0]!.origin;
    // The cut face's vertices lie on the plane (lifted a hair): the lungs' are the ones with a lung's hue.
    const face: THREE.Color[] = [];
    for (let v = 0; v < pos.length / 3; v++) {
      const y = pos[v * 3 + 1]! + origin.y;
      if (Math.abs(y - lungY) > 0.002) continue;
      face.push(new THREE.Color(col[v * 3]!, col[v * 3 + 1]!, col[v * 3 + 2]!));
    }
    const lum = face.map(c2 => c2.r * 0.6 + c2.g * 0.3 + c2.b * 0.1);
    const dark = lum.filter(l => l < 0.06).length;
    const light = lum.filter(l => l > 0.15).length;
    expect(dark).toBeGreaterThan(20);
    expect(light).toBeGreaterThan(20);
    // Airway rims: pale, ringed round the dark holes.
    const rims = face.filter(c2 => c2.r > 0.55 && c2.g > 0.35 && c2.b > 0.3).length;
    expect(rims).toBeGreaterThanOrEqual(7);
    expect(Organ.lungL).toBeGreaterThan(0);
    body.dispose();
    raw.dispose();
  });
});
