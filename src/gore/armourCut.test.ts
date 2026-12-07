import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HumanoidBone as H, humanoidRig, type GoreRegion } from '../characters/rig';
import { plateGeometry, type PlateSpec } from '../enemies/armor';
import { HELMET } from '../enemies/wounds/armour';
import { ARMOUR_CUT, armourCut, armourCutLine, armourCutPlanes, boxCrossed, boxCrossedBySegment, matchPlates, type ArmourPiece } from './armourCut';
import { routeCut } from './cutRoute';

const rig = humanoidRig('trooper');
const paint = HELMET.paint;
/** The rifleman's plate carrier (wounds/armour.ts) and a Brute-style sleeve on the left upper arm. */
const CARRIER: PlateSpec = {
  regions: ['chest'], bone: H.chest, hp: 0.5, shape: 'slab', paint, size: [0.34, 0.3, 0.05], offset: [0, 0.1, 0.17], tilt: [-0.06, 0, 0], facing: 'front',
};
const SLEEVE: PlateSpec = {
  regions: ['armL'], bone: H.upperArmL, hp: 0.07, shape: 'sleeve', paint, size: [0.2, 0.26, 0.03], offset: [0.1, -0.2, 0], tilt: [0, Math.PI / 2, 0.34],
};

/** The rig in bind pose with each plate seated on its bone as `EnemyManager.fitPlates` seats it. */
function wearing(specs: readonly PlateSpec[]): { bones: THREE.Bone[]; pieces: ArmourPiece[] } {
  const bones = rig.bones.map(def => {
    const b = new THREE.Bone();
    b.position.set(def.offset[0], def.offset[1], def.offset[2]);
    return b;
  });
  rig.bones.forEach((def, i) => { if (def.parent >= 0) bones[def.parent]!.add(bones[i]!); });
  const meshes = specs.map(spec => {
    const mesh = new THREE.Mesh(plateGeometry(spec));
    mesh.position.set(...spec.offset);
    mesh.rotation.set(spec.tilt?.[0] ?? 0, spec.tilt?.[1] ?? 0, spec.tilt?.[2] ?? 0);
    bones[spec.bone]!.add(mesh);
    return mesh;
  });
  bones[0]!.updateMatrixWorld(true);
  const pieces = meshes.map((mesh, i) => {
    mesh.geometry.computeBoundingBox();
    return { bone: specs[i]!.bone, matrixWorld: mesh.matrixWorld, box: mesh.geometry.boundingBox! };
  });
  return { bones, pieces };
}

const at = (bones: THREE.Bone[], i: number) => new THREE.Vector3().setFromMatrixPosition(bones[i]!.matrixWorld);
const none = new Set<GoreRegion>();

/** The cut by the plane through `p` with normal `n`: its route and the pieces it breaks. */
function cut(w: { bones: THREE.Bone[]; pieces: ArmourPiece[] }, p: THREE.Vector3, n: THREE.Vector3) {
  const route = routeCut(rig, w.bones, p, n, none);
  return { route, mask: armourCut(rig, w.pieces, p, n, route) };
}

describe('armourCut: which armour a katana kill goes through', () => {
  const w = wearing([CARRIER, HELMET, SLEEVE]);
  const chest = at(w.bones, H.chest);
  const neck = at(w.bones, H.neck);
  const head = at(w.bones, H.head);
  const UP = new THREE.Vector3(0, 1, 0);

  it('a slice through the chest plate breaks it, and leaves the helmet', () => {
    // Level, through the middle of the carrier.
    const { route, mask } = cut(w, new THREE.Vector3(0, chest.y + 0.1, 0), UP);
    expect(route.slice).toBe(true);
    expect(mask & 1).toBe(1);
    expect(mask & 2).toBe(0);
    // A diagonal through it too.
    const d = cut(w, new THREE.Vector3(0, chest.y + 0.1, 0.1), new THREE.Vector3(0.6, 1, 0));
    expect(d.mask & 1).toBe(1);
  });

  it('a slice that misses the plate leaves it on', () => {
    // Level across the belly, under the carrier's bottom edge (0.05 above the chest bone).
    const low = chest.y - 0.08;
    const { route, mask } = cut(w, new THREE.Vector3(0, low, 0), UP);
    expect(route.slice).toBe(true);
    // (The arms hang down past it in the bind pose, so the sleeve on the left arm is cut there.)
    expect(mask & 3).toBe(0);
  });

  it('a neck cut under the helmet beheads him and leaves the helmet on the head', () => {
    for (const dy of [-0.03, 0, 0.04, 0.07]) {
      const { route, mask } = cut(w, new THREE.Vector3(0, neck.y + dy, 0), UP);
      expect(route.decap).toBe(true);
      expect(route.slice).toBe(false);
      expect(mask & 2).toBe(0);
    }
  });

  it('a cut through the helmet breaks it', () => {
    // Level across the crown, where the helmet sits.
    const { mask } = cut(w, new THREE.Vector3(0, head.y + 0.23, 0), UP);
    expect(mask & 2).toBe(2);
    // A steep cut down through the top of the head and the chest takes both.
    const steep = cut(w, new THREE.Vector3(0.02, head.y, 0), new THREE.Vector3(1, 0.25, 0));
    expect(steep.route.slice).toBe(true);
    expect(steep.mask & 3).toBe(3);
  });

  it('a beheading that clips a shoulder plate leaves the shoulder and its plate', () => {
    // A tall pauldron on the left upper arm, standing up past the neck band (a box on the bone, 0.3 m tall).
    const shoulder = w.bones[H.upperArmL]!;
    const box = new THREE.Box3(new THREE.Vector3(-0.08, -0.05, -0.08), new THREE.Vector3(0.08, 0.25, 0.08));
    const pauldron: ArmourPiece = { bone: H.upperArmL, matrixWorld: shoulder.matrixWorld, box };
    const pieces = [...w.pieces, pauldron];
    const p = new THREE.Vector3(0, neck.y + 0.02, 0);
    const route = routeCut(rig, w.bones, p, UP, none);
    expect(route).toMatchObject({ decap: true, slice: false });
    expect(boxCrossed(box, shoulder.matrixWorld, p, UP, ARMOUR_CUT.inset)).toBe(true);
    expect(armourCut(rig, pieces, p, UP, route) & 8).toBe(0);
  });

  it('an arm cut off at the shoulder through its sleeve plate breaks the plate', () => {
    const sleeve = new THREE.Vector3();
    w.pieces[2]!.box.getCenter(sleeve).applyMatrix4(w.pieces[2]!.matrixWorld);
    const shoulder = at(w.bones, H.upperArmL);
    // A plane across the upper arm, through the plate's middle.
    const along = new THREE.Vector3().subVectors(at(w.bones, H.foreArmL), shoulder).normalize();
    const { route, mask } = cut(w, sleeve, along);
    expect(route.amputations.includes('armL') || route.slice).toBe(true);
    expect(mask & 4).toBe(4);
  });

  it('the katana\'s neck cut does not touch the trooper\'s worn helmet, even with no rim trimmed', () => {
    // The worn helmet prop's bounds on the head bone, as measured in the game (2026-12-06, `trooperHelmet`).
    const box = new THREE.Box3(new THREE.Vector3(-0.157, -0.01, -0.152), new THREE.Vector3(0.118, 0.427, 0.115));
    const m = w.bones[H.head]!.matrixWorld;
    // Melee.neckOf: square to the neck-to-head line, 3 cm up the neck from its joint.
    const n = new THREE.Vector3().subVectors(head, neck).normalize();
    const p = neck.clone().addScaledVector(n, 0.03);
    expect(boxCrossed(box, m, p, n, 0)).toBe(false);
    const route = routeCut(rig, w.bones, p, n, none);
    expect(route).toMatchObject({ decap: true, slice: false });
    expect(armourCut(rig, [{ bone: H.head, matrixWorld: m, box }], p, n, route)).toBe(0);
    // Across the brow it is in the helmet.
    expect(boxCrossed(box, m, head.clone().setY(head.y + 0.1), UP, 0)).toBe(true);
  });

  it('a piece not on him, or no plane at all, breaks nothing', () => {
    const route = routeCut(rig, w.bones, chest, UP, none);
    expect(armourCut(rig, [null, null], chest, UP, route)).toBe(0);
    expect(armourCut(rig, w.pieces, chest, new THREE.Vector3(), route)).toBe(0);
  });

  it('a plane that only grazes the rim misses', () => {
    const top = new THREE.Vector3();
    const box = w.pieces[0]!.box;
    // Just inside the top rim of the carrier in its own frame, carried to the world.
    top.set(0, box.max.y - 0.005, 0).applyMatrix4(w.pieces[0]!.matrixWorld);
    expect(boxCrossed(box, w.pieces[0]!.matrixWorld, top, UP, ARMOUR_CUT.inset)).toBe(false);
    expect(boxCrossed(box, w.pieces[0]!.matrixWorld, top, UP, 0)).toBe(true);
  });
});

describe('matchPlates: the host\'s cut plates on a guest\'s copy', () => {
  it('the same list: the same plates', () => {
    expect(matchPlates(0b101, [H.chest, H.head], [H.chest, H.spine, H.head], 0b111)).toBe(0b101);
  });

  it('a soldier\'s copy wears only the helmet: the helmet is found by its bone, the carrier skipped', () => {
    // Host [carrier, helmet]; guest [helmet].
    expect(matchPlates(0b11, [H.chest, H.head], [H.head], 0b1)).toBe(0b1);
    expect(matchPlates(0b01, [H.chest], [H.head], 0b1)).toBe(0);
    expect(matchPlates(0b10, [H.head], [H.head], 0b1)).toBe(0b1);
  });

  it('a plate already off on the guest is left', () => {
    expect(matchPlates(0b10, [H.head], [H.head], 0)).toBe(0);
  });
});

describe('armourCutPlanes & armourCutLine: multi-plane, peel half-space, and blade segment', () => {
  const w = wearing([CARRIER, HELMET, SLEEVE]);
  const chest = at(w.bones, H.chest);
  const head = at(w.bones, H.head);
  const UP = new THREE.Vector3(0, 1, 0);

  it('armourCutPlanes returns the union of plates crossed by any plane in a multi-plane cut', () => {
    const chestPlane = { point: new THREE.Vector3(0, chest.y + 0.1, 0), normal: UP };
    const headPlane = { point: new THREE.Vector3(0, head.y + 0.23, 0), normal: UP };
    // In bind pose the upper-arm sleeve hangs at chest height, so the level chest plane crosses both carrier (bit 0) and sleeve (bit 2).
    expect(armourCutPlanes(w.pieces, [chestPlane])).toBe(0b101);
    expect(armourCutPlanes(w.pieces, [headPlane])).toBe(0b010);
    expect(armourCutPlanes(w.pieces, [chestPlane, headPlane])).toBe(0b111);
  });

  it('armourCutPlanes respects the peel waist half-space (`above`)', () => {
    // Vertical plane through centreline crosses both carrier and helmet.
    const vertical = { point: new THREE.Vector3(0, chest.y, 0), normal: new THREE.Vector3(1, 0, 0) };
    expect(armourCutPlanes(w.pieces, [vertical])).toBe(0b011);
    // Restrict to above neck: carrier is wholly below neck, helmet is above -> only helmet bursts.
    const aboveNeck = { point: new THREE.Vector3(0, head.y - 0.02, 0), normal: UP };
    expect(armourCutPlanes(w.pieces, [vertical], ARMOUR_CUT.inset, aboveNeck)).toBe(0b010);
  });

  it('boxCrossedBySegment & armourCutLine detect only plates pierced by the blade segment', () => {
    const front = new THREE.Vector3();
    w.pieces[0]!.box.getCenter(front).applyMatrix4(w.pieces[0]!.matrixWorld);
    // Thrust straight through the chest carrier from front to back.
    const from = front.clone().add(new THREE.Vector3(0, 0, 0.35));
    const to = front.clone().add(new THREE.Vector3(0, 0, -0.35));
    expect(boxCrossedBySegment(w.pieces[0]!.box, w.pieces[0]!.matrixWorld, from, to)).toBe(true);
    expect(armourCutLine(w.pieces, from, to)).toBe(0b001);
    // Short thrust that stops in front of the carrier misses it.
    const shortTo = front.clone().add(new THREE.Vector3(0, 0, 0.2));
    expect(armourCutLine(w.pieces, from, shortTo)).toBe(0);
    // Thrust through the helmet hits only the helmet.
    const helmCenter = new THREE.Vector3();
    w.pieces[1]!.box.getCenter(helmCenter).applyMatrix4(w.pieces[1]!.matrixWorld);
    expect(armourCutLine(
      w.pieces,
      helmCenter.clone().add(new THREE.Vector3(0, 0, 0.3)),
      helmCenter.clone().add(new THREE.Vector3(0, 0, -0.3)),
    )).toBe(0b010);
  });
});

