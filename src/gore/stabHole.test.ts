import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HumanoidBone as H, humanoidRig, type GoreRegion } from '../characters/rig';
import type { CapsuleHit } from '../core/contracts';
import { edgeOf, FLURRY_SPREAD, isArmStabBone, isKatanaThrust, STAB_HOLE, STAB_THROUGH_REACH, StabBook, stabArmCrossing, stabHoles, stabScale, stabTrunkBehind } from './stabHole';
import { MAX_OPENS, newOpenSpec, OPEN_HEAD_TEXELS, OPEN_TEXELS, OpenBook, OpenShape } from '../characters/anatomy/open';

/** Builds a posed humanoid rig in world space, optionally turning the root by `yaw` and posing the left forearm across the chest. */
function posedHuman(x: number, z: number, yaw = 0, forearmAcross = false) {
  const rig = humanoidRig('trooper');
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  root.rotation.y = yaw;
  const bones = rig.bones.map(() => new THREE.Bone());
  for (let i = 0; i < rig.bones.length; i++) {
    const def = rig.bones[i]!;
    bones[i]!.position.set(def.offset[0], def.offset[1], def.offset[2]);
    if (def.parent < 0) root.add(bones[i]!);
    else bones[def.parent]!.add(bones[i]!);
  }
  if (forearmAcross) {
    // Left arm brought forward and forearm bent horizontally across the front of the chest (rifle hold).
    bones[H.upperArmL]!.rotation.set(-0.75, 0, -0.25);
    bones[H.foreArmL]!.rotation.set(0, 0, -1.55);
  }
  root.updateMatrixWorld(true);
  return { rig, bones, severed: new Set<GoreRegion>() };
}

describe('the katana stab hole', () => {
  it('is the katana thrust in a trunk or limb', () => {
    expect(isKatanaThrust({ type: 'slash', source: 'sword_stab' })).toBe(true);
    expect(isKatanaThrust({ type: 'slash', source: 'sword_flurry' })).toBe(true);
    // A slash, the energy blade and another weapon's thrust are not.
    expect(isKatanaThrust({ type: 'slash', source: 'sword' })).toBe(false);
    expect(isKatanaThrust({ type: 'slash', source: 'sword_stab', vaporize: true })).toBe(false);
    expect(isKatanaThrust({ type: 'melee', source: 'sword_stab' })).toBe(false);
    for (const bone of [H.hips, H.spine, H.chest]) expect(stabHoles({ type: 'slash', source: 'sword_stab', bone })).toBe(true);
    // Since 2026-12-06 the limbs too (owner: "Make sure you're poking holes in the forearm"); never the neck or the head.
    for (const bone of [H.upperArmL, H.foreArmL, H.handR, H.thighR, H.shinL, H.footR]) expect(stabHoles({ type: 'slash', source: 'sword_stab', bone })).toBe(true);
    for (const bone of [H.neck, H.head, undefined, -1]) expect(stabHoles({ type: 'slash', source: 'sword_stab', bone })).toBe(false);
    // Arm bones that can sit in front of the torso.
    for (const bone of [H.upperArmL, H.foreArmL, H.upperArmR, H.foreArmR]) expect(isArmStabBone(bone)).toBe(true);
    for (const bone of [H.chest, H.handL, H.thighL, H.head, undefined]) expect(isArmStabBone(bone)).toBe(false);
    // A limb's hole is the limb's size: the trunk's whole, a forearm's about half, never under `limb.least`.
    expect(stabScale(H.chest, 0.16)).toBe(1);
    expect(stabScale(H.foreArmL, 0.05)).toBeCloseTo(0.05 / STAB_HOLE.limb.full, 6);
    expect(stabScale(H.handL, 0.01)).toBe(STAB_HOLE.limb.least);
    expect(stabScale(H.thighL, 0.2)).toBe(1);
  });

  it('is a slot along the blade: 2 to 3 cm wide, 5 to 6 cm tall, the tunnel as big as the slot', () => {
    const { half, radius } = STAB_HOLE.slot;
    expect(2 * radius).toBeGreaterThanOrEqual(0.02);
    expect(2 * radius).toBeLessThanOrEqual(0.03);
    expect(2 * half).toBeGreaterThanOrEqual(0.05);
    expect(2 * half).toBeLessThanOrEqual(0.06);
    // The two bores overlap into one tunnel the slot's size, inside it.
    expect(STAB_HOLE.offset).toBeLessThan(STAB_HOLE.radius * 1.2);
    expect(STAB_HOLE.offset + STAB_HOLE.radius).toBeLessThanOrEqual(half + 0.001);
    expect(STAB_HOLE.radius).toBeLessThanOrEqual(radius + 0.001);
    expect(STAB_HOLE.exit.radius).toBeGreaterThanOrEqual(radius);
  });

  it('runs its edge up the body, square to the blade, whichever way the stab goes', () => {
    const out = new THREE.Vector3();
    for (const dir of [new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, -0.3, 0.2).normalize(), new THREE.Vector3(0, -1, 0)]) {
      edgeOf(dir, out);
      expect(out.length()).toBeCloseTo(1, 6);
      expect(Math.abs(out.dot(dir))).toBeLessThan(1e-6);
    }
    expect(edgeOf(new THREE.Vector3(0, 0, -1), out).y).toBeCloseTo(1, 6);
  });

  it('only a stab into the very same slot is the same hole; a body keeps twelve, the 13th closes the oldest', () => {
    const book = new StabBook();
    book.reset(1);
    expect(STAB_HOLE.perBody).toBe(12);
    expect(book.near(H.chest, 0, 0.1, 0.15, 1)).toBe(-1);
    const first = book.add(H.chest, 0, 0.1, 0.15);
    expect(first).toBeGreaterThan(0);
    expect(book.near(H.chest, 0.005, 0.105, 0.15, 1)).toBe(0);
    // 4.5 cm off was the same hole until 2026-12-06: now its own.
    expect(book.near(H.chest, 0.02, 0.12, 0.15, 1)).toBe(-1);
    expect(book.near(H.spine, 0, 0.1, 0.15, 1)).toBe(-1);
    const tags = [first];
    for (let i = 1; i < STAB_HOLE.perBody; i++) tags.push(book.add(H.chest, i * 0.07, 0.1, 0.15));
    expect(new Set(tags).size).toBe(12);
    expect(book.evicted).toBe(0);
    // The 13th: the oldest goes, and says which.
    const thirteenth = book.add(H.chest, -0.3, 0.1, 0.15);
    expect(book.evicted).toBe(first);
    expect(book.count).toBe(12);
    expect(tags).not.toContain(thirteenth);
    expect(book.near(H.chest, 0, 0.1, 0.15, 1)).toBe(-1);
    // A body given back to the pool starts again.
    book.reset(2);
    expect(book.count).toBe(0);
  });

  it('the flurry\'s six places on him are six holes, each at least 6 cm from the rest', () => {
    expect(FLURRY_SPREAD).toHaveLength(6);
    for (let i = 0; i < FLURRY_SPREAD.length; i++) {
      for (let j = i + 1; j < FLURRY_SPREAD.length; j++) {
        const [ax, ay] = FLURRY_SPREAD[i]!, [bx, by] = FLURRY_SPREAD[j]!;
        expect(Math.hypot(ax - bx, ay - by)).toBeGreaterThanOrEqual(0.06);
      }
    }
    const book = new StabBook();
    book.reset(1);
    for (const [x, y] of FLURRY_SPREAD) {
      expect(book.near(H.chest, x, y, 0.15, 1)).toBe(-1);
      book.add(H.chest, x, y, 0.15);
    }
    expect(book.count).toBe(6);
  });

  it('twelve stabs make twelve holes (24 bores) with openings room to spare; a 13th closes the oldest\'s two', () => {
    const data = new Float32Array((OPEN_HEAD_TEXELS + MAX_OPENS * OPEN_TEXELS) * 4);
    const open = new OpenBook(data, 0, () => {});
    const book = new StabBook();
    book.reset(1);
    const bore = (x: number, y: number, tag: number) => {
      const w = newOpenSpec();
      w.shape = OpenShape.bore;
      w.cx = x; w.cy = y; w.cz = 0.1;
      w.hx = 0; w.hy = 0; w.hz = 0.2;
      w.radius = STAB_HOLE.radius;
      w.depth = 1;
      w.tag = tag;
      open.add(w);
    };
    const stab = (bone: number, x: number, y: number) => {
      if (book.near(bone, x, y, 0.1, 1) >= 0) return;
      const tag = book.add(bone, x, y, 0.1);
      if (book.evicted) open.removeTag(book.evicted);
      for (const side of [-1, 1]) bore(x, y + side * STAB_HOLE.offset, tag);
    };
    // Six arm + six torso holes = 12 holes = 24 bores, leaving room under MAX_OPENS (32).
    for (const [x, y] of FLURRY_SPREAD) stab(H.foreArmL, x, y);
    for (const [x, y] of FLURRY_SPREAD) stab(H.chest, x, y);
    expect(book.count).toBe(12);
    expect(open.count).toBe(24);
    expect(MAX_OPENS).toBeGreaterThanOrEqual(2 * STAB_HOLE.perBody + 8);
    // The 13th: the first hole's two bores go, the 13th's come in.
    const x0 = FLURRY_SPREAD[0]![0];
    stab(H.spine, 0.2, -0.2);
    expect(book.count).toBe(12);
    expect(open.count).toBe(24);
    const xs = Array.from({ length: open.count }, (_v, i) => data[(OPEN_HEAD_TEXELS + i * OPEN_TEXELS) * 4]!);
    // Only the chest hole at x0 remains (2 bores); the oldest forearm hole at x0 was evicted.
    expect(xs.filter(x => Math.abs(x - x0) < 1e-6)).toHaveLength(2);
  });

  it('a line through a forearm into the torso makes 2 holes (arm + torso); a line missing the arm makes 1', () => {
    const char = posedHuman(0, -1.3, 0, true);
    const eye = new THREE.Vector3(0, 1.35, 0);
    // Put the forearm squarely between eye and chest.
    const foreStart = new THREE.Vector3().setFromMatrixPosition(char.bones[H.foreArmL]!.matrixWorld);
    const handPos = new THREE.Vector3().setFromMatrixPosition(char.bones[H.handL]!.matrixWorld);
    const foreMid = foreStart.clone().lerp(handPos, 0.5);
    const chestPos = new THREE.Vector3().setFromMatrixPosition(char.bones[H.chest]!.matrixWorld);
    // Line from eye straight through forearm midpoint into the torso.
    const throughDir = foreMid.clone().sub(eye).normalize();
    const torsoDist = chestPos.distanceTo(eye) - 0.16 * 0.95;
    const hit: CapsuleHit = { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), bone: -1, region: 'chest' };
    const book = new StabBook();
    book.reset(1);

    // Flurry path: line aimed at torso crosses the forearm before reaching torsoDist -> 2 holes (forearm + torso).
    expect(stabArmCrossing(char, eye, throughDir, torsoDist, hit)).toBe(true);
    expect(hit.bone).toBe(H.foreArmL);
    expect(hit.distance).toBeLessThan(torsoDist);
    book.add(hit.bone, hit.point.x, hit.point.y, hit.point.z);
    book.add(H.chest, chestPos.x, chestPos.y, chestPos.z);
    expect(book.count).toBe(2);

    // Single-stab path: hitting the forearm, casting onward finds the torso behind it -> 2 holes.
    const trunkHit: CapsuleHit = { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), bone: -1, region: 'chest' };
    expect(stabTrunkBehind(char, hit.point, throughDir, STAB_THROUGH_REACH, trunkHit)).toBe(true);
    expect([H.hips, H.spine, H.chest]).toContain(trunkHit.bone);

    // A line aimed cleanly at the belly (below the forearm) misses the arm -> 1 hole (torso only).
    const bellyPos = new THREE.Vector3().setFromMatrixPosition(char.bones[H.hips]!.matrixWorld);
    const clearDir = bellyPos.clone().sub(eye).normalize();
    const clearDist = bellyPos.distanceTo(eye) - 0.13 * 0.95;
    const clearBook = new StabBook();
    clearBook.reset(1);
    expect(stabArmCrossing(char, eye, clearDir, clearDist, hit)).toBe(false);
    clearBook.add(H.hips, bellyPos.x, bellyPos.y, bellyPos.z);
    expect(clearBook.count).toBe(1);

    // Severed forearm is skipped even on the same line -> 1 hole.
    char.severed.add('forearmL');
    expect(stabArmCrossing(char, eye, throughDir, torsoDist, hit)).toBe(false);
  });
});
