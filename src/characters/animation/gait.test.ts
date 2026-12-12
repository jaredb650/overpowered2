import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ARCHETYPES, archetypeById, rigFor } from '../archetypes';
import { ELITE_CARRY } from '../elite/carry';
import { isEliteId } from '../elite/ids';
import { readModelHeader } from '../format';
import { parseModel } from '../model';
import { HumanoidBone as H, type GoreRegion, type RigDef } from '../rig';
import { HumanoidAnimator } from './HumanoidAnimator';

function body(id: string) {
  const def = archetypeById(id);
  const rig = rigFor(def);
  const root = new THREE.Group();
  const bones = rig.bones.map(b => {
    const bone = new THREE.Bone();
    bone.position.set(b.offset[0], b.offset[1], b.offset[2]);
    return bone;
  });
  rig.bones.forEach((b, i) => (b.parent >= 0 ? bones[b.parent]! : root).add(bones[i]!));
  const hidden = new Set<number>();
  const severed = new Set<GoreRegion>();
  const anim = new HumanoidAnimator(bones, rig, def, root, severed, b => hidden.has(b));
  return { rig, root, bones, hidden, severed, anim };
}

const cut = (b: { rig: RigDef; hidden: Set<number>; severed: Set<GoreRegion> }, bone: number) => {
  const mark = (i: number) => {
    b.hidden.add(i);
    b.severed.add(b.rig.bones[i]!.region);
    b.rig.bones.forEach((x, c) => { if (x.parent === i) mark(c); });
  };
  mark(bone);
};

const finite = (bones: readonly THREE.Bone[]) => bones.every(b => Number.isFinite(b.quaternion.x + b.quaternion.y + b.quaternion.z + b.quaternion.w + b.position.x + b.position.y + b.position.z));

/** Runs the root in a curve and reports the worst slide of a planted ankle over the first part of each stance. */
function worstSlide(id: string, speed: number, turnRate: number, dt = 1 / 60): number {
  const b = body(id);
  const p = new THREE.Vector3();
  const foot = [b.bones[H.footL]!, b.bones[H.footR]!];
  const pins: { i: number; at: THREE.Vector3; left: number }[] = [];
  let worst = 0;
  const armed = { value: false };
  b.anim.onFootstep = (x, y, z) => {
    if (!armed.value) return;
    // The planted foot is the one nearest the reported position.
    let i = 0, best = Infinity;
    foot.forEach((f, k) => {
      const d = f.getWorldPosition(p).distanceToSquared(new THREE.Vector3(x, y, z));
      if (d < best) { best = d; i = k; }
    });
    pins.push({ i, at: new THREE.Vector3(x, 0, z), left: 0.06 });
  };
  let yaw = 0;
  for (let n = 0; n < 900; n++) {
    yaw += turnRate * dt;
    b.root.rotation.y = yaw;
    b.root.position.x += Math.sin(yaw) * speed * dt;
    b.root.position.z += Math.cos(yaw) * speed * dt;
    b.anim.setLocomotion({ speed, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
    b.anim.update(dt, 0);
    b.root.updateMatrixWorld(true);
    if (n === 120) armed.value = true;
    for (const pin of pins) {
      if (pin.left <= 0) continue;
      pin.left -= dt;
      foot[pin.i]!.getWorldPosition(p);
      worst = Math.max(worst, Math.hypot(p.x - pin.at.x, p.z - pin.at.z));
    }
  }
  expect(finite(b.bones)).toBe(true);
  expect(pins.length).toBeGreaterThan(3);
  return worst;
}

describe('gait', () => {
  it.each([2, 4, 7, 11])('keeps planted feet planted at %d m/s', speed => {
    expect(worstSlide('trooper', speed, 0)).toBeLessThan(0.02);
  });

  it('keeps feet planted through a turn', () => {
    expect(worstSlide('husk', 5, 1.2)).toBeLessThan(0.03);
  });

  it('holds at any frame rate', () => {
    expect(worstSlide('trooper', 6, 0, 1 / 30)).toBeLessThan(0.03);
    expect(worstSlide('trooper', 6, 0, 1 / 144)).toBeLessThan(0.02);
  });

  it('stays sane through every severed combination', () => {
    const limbs = [H.thighL, H.thighR, H.upperArmL, H.upperArmR, H.neck];
    for (let mask = 1; mask < 1 << limbs.length; mask++) {
      const b = body('husk');
      limbs.forEach((bone, i) => { if (mask & (1 << i)) cut(b, bone); });
      for (let n = 0; n < 120; n++) {
        b.root.position.z += 2.5 / 60;
        b.anim.setLocomotion({ speed: 2.5, moveX: 0, moveZ: 1, aimYaw: 0.3, aimPitch: 0.1, grounded: true });
        b.anim.update(1 / 60, 0);
      }
      expect(finite(b.bones), `mask ${mask}`).toBe(true);
    }
  });

  it('lays a legless body on the ground', () => {
    const b = body('husk');
    cut(b, H.thighL);
    cut(b, H.thighR);
    for (let n = 0; n < 200; n++) {
      b.root.position.z += 2 / 60;
      b.anim.update(1 / 60, 0);
    }
    expect(b.bones[H.hips]!.position.y).toBeLessThan(b.rig.height * 0.16);
  });

  it('every action finishes and returns the body to rest', () => {
    const b = body('trooper');
    for (const a of ['attackMelee', 'attackHeavy', 'throw', 'leap', 'land', 'roar', 'stagger', 'block', 'deathStumble'] as const) {
      const d = b.anim.play(a);
      expect(d).toBeGreaterThan(0);
      for (let t = 0; t < d + 1; t += 1 / 60) b.anim.update(1 / 60, 0);
      expect(finite(b.bones)).toBe(true);
    }
  });

  it('a flinch moves the chest and then recovers', () => {
    const b = body('trooper');
    for (let n = 0; n < 60; n++) b.anim.update(1 / 60, 0);
    const rest = b.bones[H.chest]!.quaternion.clone();
    b.anim.flinch(H.chest, new THREE.Vector3(0, 0, 1), 1);
    for (let n = 0; n < 8; n++) b.anim.update(1 / 60, 0);
    expect(b.bones[H.chest]!.quaternion.angleTo(rest)).toBeGreaterThan(0.04);
    for (let n = 0; n < 150; n++) b.anim.update(1 / 60, 0);
    expect(b.bones[H.chest]!.quaternion.angleTo(rest)).toBeLessThan(0.03);
  });

  it('breakShield flings a Riot shielder left arm wide open even while dazed, then recovers', () => {
    const b = body('riot');
    b.anim.setShield(new THREE.Quaternion());
    for (let n = 0; n < 45; n++) b.anim.update(1 / 60, 0);
    b.root.updateMatrixWorld(true);
    const guardHand = b.bones[H.handL]!.getWorldPosition(new THREE.Vector3());

    b.anim.breakShield(1.5);
    b.anim.daze(1.3);
    for (let n = 0; n < 20; n++) b.anim.update(1 / 60, 0);
    b.root.updateMatrixWorld(true);
    const openHand = b.bones[H.handL]!.getWorldPosition(new THREE.Vector3());

    expect(finite(b.bones)).toBe(true);
    // Shield hand moves clearly out to his left (+X) and back (-Z), opening the chest.
    expect(openHand.x).toBeGreaterThan(guardHand.x + 0.18);
    expect(openHand.z).toBeLessThan(guardHand.z - 0.18);

    // After the timer expires, the shield hand pulls smoothly back into guard.
    for (let n = 0; n < 150; n++) b.anim.update(1 / 60, 0);
    b.root.updateMatrixWorld(true);
    const recoveredHand = b.bones[H.handL]!.getWorldPosition(new THREE.Vector3());
    expect(recoveredHand.distanceTo(guardHand)).toBeLessThan(0.05);
  });
});

describe('co-op katana', () => {
  it('keeps both hands on the same hilt through guard, alternating cuts and the overhead', () => {
    const { root, anim, bones } = body('bailiff');
    root.userData.weapon = 'sword';
    anim.setStance('blades');
    const right = bones[H.handR]!, left = bones[H.handL]!;
    const rp = new THREE.Vector3(), lp = new THREE.Vector3();
    const chest = new THREE.Vector3();
    // The mounted blade points along the thumb (+Z projected off the fingers in bind space).
    const fingers = right.position.clone().normalize();
    const up = new THREE.Vector3(0, 0, 1).addScaledVector(fingers, -fingers.z).normalize();
    const axis = new THREE.Vector3(), wrist = new THREE.Quaternion();
    function sample() {
      anim.update(1 / 120, 0);
      root.updateMatrixWorld(true);
      right.getWorldPosition(rp);
      left.getWorldPosition(lp);
      axis.copy(up).applyQuaternion(right.getWorldQuaternion(wrist));
      bones[H.chest]!.getWorldPosition(chest);
      expect(rp.distanceTo(lp)).toBeCloseTo(Math.hypot(0.044, 0.105), 2);
      expect(lp.sub(rp).dot(axis)).toBeCloseTo(-0.105, 2);
    }
    sample();
    const restHeight = rp.y - chest.y;
    anim.guard(0.25);
    for (let i = 0; i < 25; i++) sample();
    expect(rp.y - chest.y).toBeGreaterThan(restHeight + 0.1);
    for (const kind of ['attackMelee', 'attackMelee', 'attackHeavy'] as const) {
      const duration = anim.play(kind, kind === 'attackHeavy' ? 1.5 : 1.6);
      const tip = new THREE.Vector3();
      const arc = new THREE.Box3();
      for (let i = 0; i < duration * 120; i++) {
        sample();
        arc.expandByPoint(tip.copy(rp).addScaledVector(axis, 0.86));
      }
      const extent = arc.getSize(tip);
      expect(kind === 'attackHeavy' ? extent.y : extent.x).toBeGreaterThan(1);
    }
  });
});

describe('humanoid pose clearance', () => {
  const sockets = (id: string) => readModelHeader(readFileSync(`public/assets/characters/${id}.bin`)).meta.sockets;

  // Rigid chest plate vertices stay fixed in chest space. Check the sleeve radius against
  // the actual plate, since the elbow joint alone can clear the ribs while the arm clips.
  function chestPlate(id: string, scale: number): THREE.Vector3[] {
    const bytes = readFileSync(`public/assets/characters/${id}.bin`);
    const { meta, attributes } = parseModel(new Uint8Array(bytes).buffer);
    const chest = new THREE.Vector3(...meta.skeleton[H.chest]!.pos);
    const plate: THREE.Vector3[] = [];
    for (let i = 0; i < meta.vertexCount; i++) {
      if (attributes.skinIndex!.getX(i) !== H.chest || attributes.skinWeight!.getX(i) < 0.99) continue;
      const p = new THREE.Vector3().fromBufferAttribute(attributes.position, i).sub(chest);
      if (p.z > 0.06 * scale && p.y < 0.21 * scale && p.y > -0.14 * scale) plate.push(p);
    }
    expect(plate.length, id).toBeGreaterThan(50);
    return plate;
  }

  it('keeps both elbows outside the ribs and the supporting palm on the prop across the cast', () => {
    let checked = 0;
    for (const def of ARCHETYPES) {
      const prop = def.props.find(p => p.socket === 'handR');
      if (!prop || def.stance === 'blades') continue;
      const grip = sockets(prop.model).foregrip;
      if (!grip) continue;
      const { root, bones, anim, rig } = body(def.id);
      const scale = def.proportions.scale;
      const plate = def.stance === 'heavy' ? chestPlate(def.id, scale) : null;
      const segment = new THREE.Line3(), nearest = new THREE.Vector3();
      let margin = Infinity;
      const { handL, handR } = sockets(def.id);
      const socketPos = new THREE.Vector3(...handR!.pos);
      const socketRot = new THREE.Quaternion(...handR!.rot);
      const foregrip = new THREE.Vector3(...grip.pos).multiplyScalar(scale);
      anim.setGrip({ socketPos, socketRot, foregrip });
      if (isEliteId(def.id)) anim.setCarry(ELITE_CARRY[def.id]);
      anim.treadmill = true;
      let worstGap = 0, closest = Infinity;
      for (let frame = 0; frame < 180; frame++) {
        const move = frame >= 60;
        anim.setLocomotion({ speed: move ? 5 : 0, moveX: 0, moveZ: 1, grounded: true,
          aimYaw: move ? 0.6 * Math.sin(frame / 30) : 0, aimPitch: move ? 0.4 * Math.cos(frame / 30) : 0 });
        anim.update(1 / 60, 0);
        if (frame < 30) continue;
        root.updateMatrixWorld(true);
        // Measure the baked palm in the mounted prop's frame, independently of the IK targets.
        const palm = new THREE.Vector3(...handL!.pos).applyMatrix4(bones[H.handL]!.matrixWorld)
          .applyMatrix4(bones[H.handR]!.matrixWorld.clone().invert()).sub(socketPos).applyQuaternion(socketRot.clone().invert());
        const z = THREE.MathUtils.clamp(palm.z, 0.11 * scale, foregrip.z);
        worstGap = Math.max(worstGap, Math.hypot(palm.x - foregrip.x, palm.y - foregrip.y, palm.z - z) / scale);
        const local = bones[H.chest]!.matrixWorld.clone().invert();
        for (const elbow of [H.foreArmL, H.foreArmR]) {
          const p = new THREE.Vector3().setFromMatrixPosition(bones[elbow]!.matrixWorld).applyMatrix4(local);
          closest = Math.min(closest, Math.hypot(p.x / (0.2 * def.proportions.bulk), p.z / 0.16) / scale);
          if (!plate) continue;
          for (const bone of [elbow - 1, elbow]) {
            segment.start.setFromMatrixPosition(bones[bone]!.matrixWorld).applyMatrix4(local);
            segment.end.setFromMatrixPosition(bones[bone + 1]!.matrixWorld).applyMatrix4(local);
            // The top of the sleeve merges into the shoulder by design.
            if (bone !== elbow) segment.start.lerp(segment.end, 0.45);
            const radius = rig.bones[bone]!.hit!.radius;
            for (const vertex of plate) {
              segment.closestPointToPoint(vertex, true, nearest);
              margin = Math.min(margin, (nearest.distanceTo(vertex) - radius) / scale);
            }
          }
        }
      }
      expect(worstGap, def.id).toBeLessThan(0.005);
      expect(closest, def.id).toBeGreaterThan(1);
      if (plate) expect(margin, def.id).toBeGreaterThan(0);
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(18);
  });

  it.each(['trooper', 'elite_smg', 'brute', 'sniper'])('rests %s on both knees without burying the shins', id => {
    const { anim, bones, rig, root } = body(id);
    for (const pose of ['kneel', 'cuffed', 'revive', 'fumble', 'searedKneel'] as const) {
      anim.setPosture(pose);
      for (let i = 0; i < 80; i++) anim.update(1 / 60, 0);
      root.updateMatrixWorld(true);
      for (const knee of [H.shinL, H.shinR]) {
        const height = bones[knee]!.matrixWorld.elements[13]! / rig.height;
        expect(height, pose).toBeGreaterThan(0.01);
        expect(height, pose).toBeLessThan(0.055);
      }
    }
  });

  it('keeps free forearms outside the chest through changes of posture', () => {
    for (const id of ['trooper', 'elite_brute', 'civilian']) {
      const { anim, bones, rig, root } = body(id);
      const scale = rig.height / 1.85;
      const width = Math.abs(bones[H.upperArmL]!.position.x) / scale;
      for (const pose of ['handsUp', 'cower', 'stand', 'revive', 'scorched', 'fumble', 'stand'] as const) {
        anim.setPosture(pose);
        let closest = Infinity;
        for (let frame = 0; frame < 50; frame++) {
          anim.update(1 / 60, 0);
          root.updateMatrixWorld(true);
          const local = bones[H.chest]!.matrixWorld.clone().invert();
          const point = (i: number) => new THREE.Vector3().setFromMatrixPosition(bones[i]!.matrixWorld).applyMatrix4(local).divideScalar(scale);
          for (const [elbow, hand] of [[H.foreArmL, H.handL], [H.foreArmR, H.handR]] as const) {
            const a = point(elbow), b = point(hand);
            for (let j = 0; j <= 4; j++) {
              const p = a.clone().lerp(b, j / 4);
              // Sample the whole forearm against a rounded rib cage, including the approach.
              const y = Math.max(0, p.y - 0.15, -0.12 - p.y);
              closest = Math.min(closest, Math.hypot(p.x / width, p.z / (0.14 + 0.2 * width), y / 0.16));
            }
          }
        }
        expect(closest, `${id} ${pose}`).toBeGreaterThan(1);
      }
    }
  });

  it('sweeps a raised hand past the shoulder without folding the elbow shut', () => {
    for (const pose of ['handsUp', 'kneel', 'temple'] as const) {
      const { anim, bones, root } = body('ot_provost_coat');
      for (let i = 0; i < 50; i++) anim.update(1 / 60, 0);
      anim.setPosture(pose);
      let peak = 0;
      for (let i = 0; i < 60; i++) {
        anim.update(1 / 60, 0);
        root.updateMatrixWorld(true);
        const shoulder = new THREE.Vector3().setFromMatrixPosition(bones[H.upperArmL]!.matrixWorld);
        const elbow = new THREE.Vector3().setFromMatrixPosition(bones[H.foreArmL]!.matrixWorld);
        const wrist = new THREE.Vector3().setFromMatrixPosition(bones[H.handL]!.matrixWorld);
        peak = Math.max(peak, wrist.sub(elbow).angleTo(elbow.sub(shoulder)));
      }
      expect(THREE.MathUtils.radToDeg(peak), pose).toBeLessThan(155);
    }
  });
});
