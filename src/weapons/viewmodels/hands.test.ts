import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Arm } from './arms';
import type { ViewDef } from './def';
import { Kit } from './kit/kit';
import type { VmMaterials } from './kit/materials';
import { Model } from './kit/model';
import { buildDefs, buildOffhand } from './models';
import { Offhand } from './offhand';
import { HANDS } from './poses';

let kit: Kit;
let defs: Record<string, ViewDef>;
let arms: Arm[];

beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
    }),
  });
  const material = new THREE.MeshStandardMaterial();
  kit = new Kit({
    hard: material, glass: material, decal: material,
    decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow(color: number, intensity: number) {
      const glow = new THREE.MeshBasicMaterial({ color });
      glow.color.multiplyScalar(intensity);
      glow.userData.base = glow.color.clone();
      return glow;
    },
  } as unknown as VmMaterials);
  defs = buildDefs(kit);
  arms = [new Arm(kit, 1), new Arm(kit, -1)];
});

afterAll(() => vi.unstubAllGlobals());

function poseAt(arm: Arm, socket: THREE.Object3D, pose: Float32Array): void {
  arm.bones[3]!.position.copy(socket.position);
  arm.bones[3]!.quaternion.copy(socket.quaternion);
  arm.pose.set(pose);
  arm.applyPose();
  arm.mesh.updateMatrixWorld(true);
}

// Bone 6 is the last knuckle. Find the end of the skinned glove beyond it.
function thumbTip(arm: Arm): THREE.Vector3 {
  const joint = arm.bones[6]!.getWorldPosition(new THREE.Vector3());
  const skin = arm.mesh.geometry.getAttribute('skinIndex');
  const point = new THREE.Vector3();
  const tip = joint.clone();
  for (let i = 0; i < skin.count; i++) {
    if (skin.getX(i) !== 6) continue;
    arm.mesh.getVertexPosition(i, point).applyMatrix4(arm.mesh.matrixWorld);
    if (point.distanceToSquared(joint) > tip.distanceToSquared(joint)) tip.copy(point);
  }
  return tip;
}

describe('hand frames and support grips', () => {
  it('opposes both thumbs into the palm, not through the armoured back', () => {
    const tips: THREE.Vector3[] = [];
    for (const arm of arms) {
      arm.bones[3]!.position.setScalar(0);
      arm.bones[3]!.quaternion.identity();
      arm.pose.fill(0);
      arm.applyPose();
      arm.mesh.updateMatrixWorld(true);
      const before = arm.bones[6]!.getWorldPosition(new THREE.Vector3());
      arm.pose[0] = 0.6;
      arm.applyPose();
      arm.mesh.updateMatrixWorld(true);
      const after = arm.bones[6]!.getWorldPosition(new THREE.Vector3());
      expect(after.y).toBeLessThan(before.y - 0.025);
      tips.push(after);
    }
    expect(tips[0]!.x).toBeCloseTo(-tips[1]!.x, 8);
    expect(tips[0]!.y).toBeCloseTo(tips[1]!.y, 8);
    expect(tips[0]!.z).toBeCloseTo(tips[1]!.z, 8);
  });

  it('holds a handguard across the palm, fingers forward and up the far side, thumb forward along the near side', () => {
    const model = new Model(kit.mesher(), kit.mats);
    const socket = model.support('support', [0, 0, 0]);
    const arm = arms[1]!;
    poseAt(arm, socket, HANDS.support);
    const palm = new THREE.Vector3(0, -1, 0).applyQuaternion(socket.quaternion);
    const fingers = new THREE.Vector3(0, 0, -1).applyQuaternion(socket.quaternion);
    expect(palm.y).toBeGreaterThan(0.7);
    // Diagonal across the guard, 60 degrees off the bore, so the forearm behind it can come from below and to the left.
    expect(fingers.z).toBeLessThan(-0.4);
    expect(fingers.x).toBeGreaterThan(0.7);
    // Middle knuckles out on the far side, last knuckles up it.
    for (const bone of [8, 11, 14, 17]) expect(arm.bones[bone]!.getWorldPosition(new THREE.Vector3()).x).toBeGreaterThan(0.015);
    for (const bone of [9, 12, 15, 18]) expect(arm.bones[bone]!.getWorldPosition(new THREE.Vector3()).y).toBeGreaterThan(0.015);
    const base = arm.bones[4]!.getWorldPosition(new THREE.Vector3());
    const knuckle = arm.bones[5]!.getWorldPosition(new THREE.Vector3());
    const joint = arm.bones[6]!.getWorldPosition(new THREE.Vector3());
    const tip = thumbTip(arm);
    expect(joint.x).toBeLessThan(-0.03);
    expect(joint.y).toBeGreaterThan(0.015);
    expect(knuckle.clone().sub(base).angleTo(joint.clone().sub(knuckle))).toBeGreaterThan(0.3);
    expect(tip.x).toBeLessThan(-0.02);
    expect(tip.z).toBeLessThan(-0.075);
    expect(Math.abs(tip.y - joint.y)).toBeLessThan(0.008);
  });

  it.each(['gimlet', 'shotgun', 'smg', 'autocannon', 'judge'])('%s keeps the firing thumb forward above the middle finger', id => {
    const def = defs[id]!;
    const socket = def.model.sockets[def.right!.socket]!;
    const arm = arms[0]!;
    poseAt(arm, socket, def.right!.pose);
    const tip = thumbTip(arm);
    const joint = arm.bones[6]!.getWorldPosition(new THREE.Vector3());
    const middle = arm.bones[12]!.getWorldPosition(new THREE.Vector3());
    expect(tip.x).toBeLessThan(-0.018);
    expect(tip.x).toBeGreaterThan(-0.038);
    expect(tip.y).toBeGreaterThan(middle.y + 0.018);
    expect(tip.z).toBeLessThan(joint.z - 0.02);
  });

  it('places the Gimlet index finger inside the guard and the middle finger below it', () => {
    const def = defs.gimlet!;
    const arm = arms[0]!;
    poseAt(arm, def.model.sockets.gripR!, def.right!.pose);
    // Intersect each finger's knuckle chain with the centre plane of the gun.
    const crossing = (base: number) => {
      const plane = new THREE.Plane(new THREE.Vector3(1, 0, 0));
      const point = (i: number) => arm.bones[i]!.getWorldPosition(new THREE.Vector3());
      for (const i of [base, base + 1]) {
        const hit = plane.intersectLine(new THREE.Line3(point(i), point(i + 1)), new THREE.Vector3());
        if (hit) return hit;
      }
      throw new Error('Finger does not wrap around the grip');
    };
    const index = crossing(7);
    expect(index.y).toBeGreaterThan(-0.03);
    expect(index.y).toBeLessThan(-0.013);
    expect(index.z).toBeGreaterThan(-0.029);
    expect(index.z).toBeLessThan(0);
    expect(crossing(10).y).toBeLessThan(-0.05);
  });

  it('keeps the SMG support thumb within the short shroud', () => {
    const def = defs.smg!;
    const arm = arms[1]!;
    poseAt(arm, def.model.sockets[def.left!.socket]!, def.left!.pose);
    expect(thumbTip(arm).z).toBeGreaterThan(-0.262);
  });

  it.each(['smg', 'gimlet', 'harrow', 'flail', 'shotgun', 'thresher', 'deuce', 'sabot', 'kiln', 'stakegun'])('%s uses the shared handguard frame', id => {
    const def = defs[id]!;
    expect(def.left!.pose).toBe(HANDS.support);
    const socket = def.model.sockets[def.left!.socket]!;
    const palm = new THREE.Vector3(0, -1, 0).applyQuaternion(socket.quaternion);
    const fingers = new THREE.Vector3(0, 0, -1).applyQuaternion(socket.quaternion);
    expect(palm.y).toBeGreaterThan(0.7);
    expect(fingers.x).toBeGreaterThan(0.4);
  });

  it.each(['judge', 'rivet', 'ultramag', 'autoraffica'])('%s holds thumbs forward: support palm on the left panel, fingers down round the firing hand', id => {
    const def = defs[id]!;
    expect(def.left!.pose).toBe(HANDS.pistolSupport);
    const socket = def.model.sockets[def.left!.socket]!;
    const palm = new THREE.Vector3(0, -1, 0).applyQuaternion(socket.quaternion);
    const fingers = new THREE.Vector3(0, 0, -1).applyQuaternion(socket.quaternion);
    expect(palm.x).toBeGreaterThan(0.9);
    expect(fingers.y).toBeLessThan(-0.3);
    expect(fingers.z).toBeLessThan(-0.6);
    expect(socket.position.x).toBeLessThan(def.model.sockets.gripR!.position.x);
  });

  it('puts both palms on the same side of the sword hilt, thumbs toward the blade', () => {
    const { gripR, gripL } = defs.sword!.model.sockets;
    const palm = (q: THREE.Quaternion) => new THREE.Vector3(0, -1, 0).applyQuaternion(q);
    expect(palm(gripR!.quaternion).dot(palm(gripL!.quaternion))).toBeGreaterThan(0.95);
    // +X is the right hand's little finger and the left hand's thumb.
    expect(new THREE.Vector3(1, 0, 0).applyQuaternion(gripR!.quaternion).z).toBeGreaterThan(0.9);
    expect(new THREE.Vector3(1, 0, 0).applyQuaternion(gripL!.quaternion).z).toBeLessThan(-0.9);
  });

  it('turns the forearm onto the hand on a grip, and leaves a reach alone', () => {
    const arm = new Arm(kit, -1);
    const wrist = new THREE.Vector3(0.1, -0.12, -0.55);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0.55, 0.15, -0.82).normalize());
    const bend = (relief: number) => {
      arm.solve(wrist, q, new THREE.Vector3(-0.44, -0.62, -0.02), new THREE.Vector3(-0.55, -0.85, 0.1), relief);
      const fore = wrist.clone().sub(arm.bones[1]!.position).normalize();
      return fore.angleTo(new THREE.Vector3(0, 0, -1).applyQuaternion(q));
    };
    const plain = bend(0);
    expect(bend(1)).toBeLessThan(plain * 0.6);
    expect(arm.bones[1]!.position.y).toBeLessThan(wrist.y);
  });

  it.each(['autocannon', 'buzzsaw', 'piledriver', 'rocket', 'quiver', 'lance'])('%s keeps the palm against its vertical foregrip', id => {
    const def = defs[id]!;
    expect(def.left!.pose).toBe(HANDS.foregrip);
    const socket = def.model.sockets[def.left!.socket]!;
    const palm = new THREE.Vector3(0, -1, 0).applyQuaternion(socket.quaternion);
    expect(palm.x).toBeGreaterThan(0.9);
    const arm = arms[1]!;
    poseAt(arm, socket, def.left!.pose);
    const tip = thumbTip(arm);
    const base = arm.bones[4]!.getWorldPosition(new THREE.Vector3());
    expect(tip.x).toBeGreaterThan(base.x + 0.05);
    expect(tip.y).toBeGreaterThan(base.y - 0.01);
    expect(tip.z).toBeLessThan(base.z - 0.04);
  });

  it('keeps the pump and break-action support sockets parented to their moving parts', () => {
    expect(defs.shotgun!.model.sockets.pumpL!.parent).toBe(defs.shotgun!.model.parts.pump);
    expect(defs.deuce!.model.sockets.foreL!.parent).toBe(defs.deuce!.model.parts.barrels);
  });

  it('keeps the same handguard grip when the Gimlet switches to its launcher', () => {
    const socket = defs.gimlet!.model.sockets.glHold!;
    const palm = new THREE.Vector3(0, -1, 0).applyQuaternion(socket.quaternion);
    expect(palm.y).toBeGreaterThan(0.7);
    expect(new THREE.Vector3(0, 0, -1).applyQuaternion(socket.quaternion).x).toBeGreaterThan(0.4);
  });
});

describe('visor tap', () => {
  it('faces the left palm toward the face, with its thumb on the left, throughout the tap', () => {
    const offhand = new Offhand(buildOffhand(kit));
    offhand.tap();
    for (let frame = 0; frame < 54; frame++) {
      offhand.update(1 / 120);
      const rotation = offhand.hand.quaternion;
      const palm = new THREE.Vector3(0, -1, 0).applyQuaternion(rotation);
      const thumb = new THREE.Vector3(1, 0, 0).applyQuaternion(rotation);
      const fingers = new THREE.Vector3(0, 0, -1).applyQuaternion(rotation);
      expect(palm.z).toBeGreaterThan(0.8);
      expect(thumb.x).toBeLessThan(-0.3);
      expect(fingers.y).toBeGreaterThan(0.8);
      const arm = arms[1]!;
      arm.bones[3]!.quaternion.copy(rotation);
      arm.pose.set(HANDS.tap);
      arm.applyPose();
      arm.mesh.updateMatrixWorld(true);
      const thumbBase = arm.bones[4]!.getWorldPosition(new THREE.Vector3());
      const thumbTip = arm.bones[6]!.getWorldPosition(new THREE.Vector3());
      expect(thumbTip.x).toBeLessThan(thumbBase.x - 0.02);
    }
    offhand.update(1);
    offhand.update(1 / 120);
    expect(offhand.leftWeight).toBe(0);
  });
});
