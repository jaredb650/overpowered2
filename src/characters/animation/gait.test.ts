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
import type { PostureName } from './postures';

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
function worstSlide(id: string, speed: number, turnRate: number, dt = 1 / 60, posture: PostureName = 'stand', aiming?: boolean): number {
  const b = body(id);
  b.anim.setPosture(posture);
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
    b.anim.setLocomotion({ speed, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true, aiming });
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

  it.each([['limpLeft', 1.7], ['limpRight', 2.6], ['fleeHurtLeft', 3]] as const)('limps in %s at %d m/s without a foot sliding, and is off the bad leg sooner', (name, speed) => {
    expect(worstSlide('trooper', speed, 0, 1 / 60, name, name.startsWith('limp'))).toBeLessThan(0.02);
    const b = body('trooper');
    b.anim.setPosture(name);
    const feet = (b.anim as unknown as { feet: { planted: boolean }[] }).feet;
    const down = [0, 0];
    const head: number[] = [];
    for (let n = 0; n < 900; n++) {
      b.root.position.z += speed / 60;
      b.anim.setLocomotion({ speed, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true, aiming: name.startsWith('limp') });
      b.anim.update(1 / 60, 0);
      if (n < 120) continue;
      feet.forEach((f, i) => { down[i]! += f.planted ? 1 : 0; });
      b.root.updateMatrixWorld(true);
      head.push(b.bones[H.head]!.getWorldPosition(new THREE.Vector3()).y);
    }
    const [bad, good] = name.endsWith('Left') ? down : [down[1]!, down[0]!];
    expect(good! / bad!).toBeGreaterThan(1.2);
    // It shows from across a room: his head goes down onto that leg.
    expect(Math.max(...head) - Math.min(...head)).toBeGreaterThan(0.06);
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

it.each(['trooper', 'gunner', 'brute', 'sniper'])('keeps %s out of the floor however low he gets', id => {
  for (const pose of ['cower', 'cowerPlead', 'cowerHuddle', 'cover', 'tend', 'kneelFire', 'floorDying', 'floorFire'] as const) {
    const b = body(id);
    b.anim.setPosture(pose);
    for (let i = 0; i < 600; i++) {
      b.anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true, attention: { yaw: 0, pitch: 0, tilt: 0, brace: i % 150 < 8 ? 1 : 0, near: i > 300 ? 1 : 0 } });
      b.anim.update(1 / 60, 0);
      if (i < 90 || i % 3) continue;
      b.root.updateMatrixWorld(true);
      for (const bone of [H.shinL, H.shinR, H.footL, H.footR]) expect(b.bones[bone]!.matrixWorld.elements[13], `${pose} ${bone}`).toBeGreaterThan(-0.02);
    }
  }
});

it('never leaves a cowering or dying man still, nor two of them in step', () => {
  const V = THREE.Vector3;
  for (const [pose, bone, travel] of [['cowerPlead', H.handL, 0.3], ['cowerHuddle', H.head, 0.12], ['floorDying', H.shinL, 0.12]] as const) {
    const men = [body('trooper'), body('trooper')];
    const at = men.map(() => [] as THREE.Vector3[]);
    for (const m of men) m.anim.setPosture(pose);
    for (let i = 0; i < 600; i++) men.forEach((m, k) => {
      m.anim.update(1 / 60, 0);
      if (i < 90 || i % 6) return;
      m.root.updateMatrixWorld(true);
      at[k]!.push(m.root.worldToLocal(new V().setFromMatrixPosition(m.bones[bone]!.matrixWorld)));
    });
    for (const path of at) expect(new THREE.Box3().setFromPoints(path).getSize(new V()).length(), pose).toBeGreaterThan(travel);
    expect(Math.max(...at[0]!.map((p, i) => p.distanceTo(at[1]![i]!))), pose).toBeGreaterThan(travel / 3);
  }
});

const rifle = (prop?: THREE.Object3D) => ({ socketPos: new THREE.Vector3(0, -0.09, 0), socketRot: new THREE.Quaternion(), foregrip: new THREE.Vector3(0, 0, 0.26), stock: 0.28, reach: 0.5, prop });

it('never leaves a man holding a fighting pose still, nor two of them in step, and his own shots go through him', () => {
  const V = THREE.Vector3;
  for (const pose of ['ready', 'guard', 'kneelFire', 'peek', 'limpLeft', 'hunched', 'floorFire'] as const) {
    const men = [body('trooper'), body('trooper')];
    const head = men.map(() => [] as THREE.Vector3[]);
    const chest: THREE.Vector3[] = [];
    for (const m of men) { m.anim.setGrip(rifle()); m.anim.setPosture(pose); }
    for (let i = 0; i < 900; i++) men.forEach((m, k) => {
      m.anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 0, aimYaw: 0, aimPitch: 0, grounded: true, aiming: pose !== 'guard' });
      if (i >= 780 && i % 6 === 0) m.anim.play('shoot');
      m.anim.update(1 / 60, 0);
      m.root.updateMatrixWorld(true);
      const at = new V().setFromMatrixPosition(m.bones[i < 780 ? H.head : H.chest]!.matrixWorld);
      if (i >= 780) { if (!k) chest.push(at); } else if (i >= 120 && i % 6 === 0) head[k]!.push(at);
    });
    for (const path of head) expect(new THREE.Box3().setFromPoints(path).getSize(new V()).length(), pose).toBeGreaterThan(0.08);
    expect(Math.max(...head[0]!.map((p, i) => p.distanceTo(head[1]![i]!))), pose).toBeGreaterThan(0.04);
    expect(new THREE.Box3().setFromPoints(chest).getSize(new V()).length(), pose).toBeGreaterThan(0.03);
  }
});

it('leaves a gun he has put down on the floor there, wherever physics takes his hand', () => {
  const b = body('trooper');
  const prop = new THREE.Object3D();
  b.bones[H.handR]!.add(prop);
  b.anim.setGrip(rifle(prop));
  b.anim.setPosture('cowerHuddle');
  const at = () => prop.getWorldPosition(new THREE.Vector3());
  const step = () => {
    b.anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 0, aimYaw: 0, aimPitch: 0, grounded: true, aiming: false });
    b.anim.update(1 / 60, 0);
  };
  for (let i = 0; i < 120; i++) step();
  const down = at();
  expect(down.y).toBeLessThan(0.15);
  for (let i = 0; i < 30; i++) {
    step();
    // As gore writes a body it has on its feet: its arm thrown up, and its root with it.
    b.root.position.set(0.3, 0.2, 0);
    b.bones[H.upperArmR]!.quaternion.setFromEuler(new THREE.Euler(-2.2, 0, 0.5));
    b.root.updateMatrixWorld(true);
    expect(at().distanceTo(down)).toBeGreaterThan(0.2);
    b.anim.settleGun();
    expect(at().distanceTo(down)).toBeLessThan(0.01);
    b.root.position.set(0, 0, 0);
  }
  // And he can pick it up again.
  b.anim.setPosture('ready');
  for (let i = 0; i < 120; i++) step();
  expect(prop.position.distanceTo(new THREE.Vector3(0, -0.09, 0))).toBeLessThan(1e-6);
});

it('keeps a kneeling, squatting or cowering man down when a hit pushes him, and lets him up when he walks', () => {
  for (const pose of ['kneelFire', 'limpKneelLeft', 'cover', 'cower', 'cowerPlead', 'cowerHuddle'] as const) {
    const b = body('trooper');
    b.anim.setPosture(pose);
    const go = (frames: number, speed: number, walks: boolean) => {
      let top = 0;
      for (let i = 0; i < frames; i++) {
        b.root.position.z += speed / 60;
        b.anim.setLocomotion({ speed: walks ? speed : 0, moveX: 0, moveZ: walks ? 1 : 0, aimYaw: 0, aimPitch: 0, grounded: true, aiming: false });
        b.anim.update(1 / 60, 0);
        b.root.updateMatrixWorld(true);
        top = Math.max(top, new THREE.Vector3().setFromMatrixPosition(b.bones[H.hips]!.matrixWorld).y);
      }
      return top;
    };
    go(120, 0, false);
    const still = go(120, 0, false);
    expect(go(40, 1.4, false), pose).toBeLessThan(still + 0.06);
    // Only a man on one knee has a way to walk from there.
    if (pose === 'kneelFire') expect(go(60, 1.4, true), pose).toBeGreaterThan(still + 0.12);
  }
});

it('shows a hit on a man on the floor in the part that was struck, and puts none of him through it', () => {
  const V = THREE.Vector3;
  const at = (b: ReturnType<typeof body>, bone: number) => new V().setFromMatrixPosition(b.bones[bone]!.matrixWorld);
  for (const pose of ['floorFire', 'floorCrawlLeft', 'floorCrawlRight', 'floorDying'] as const) {
    for (const [bone, watch, least] of [[H.shinL, H.footL, 0.25], [H.shinR, H.footR, 0.25], [H.foreArmL, H.handL, 0.2], [H.chest, H.head, 0.12], [H.spine, H.footL, 0.1]] as const) {
      const b = body('trooper');
      b.anim.setPosture(pose);
      for (let i = 0; i < 120; i++) b.anim.update(1 / 60, 0);
      b.root.updateMatrixWorld(true);
      const from = at(b, watch);
      b.anim.flinch(bone, new V(0, -0.3, -1).normalize(), 0.8, at(b, bone));
      let most = 0, low = 1;
      for (let i = 0; i < 30; i++) {
        b.anim.update(1 / 60, 0);
        b.root.updateMatrixWorld(true);
        most = Math.max(most, at(b, watch).distanceTo(from));
        low = Math.min(low, at(b, H.shinL).y, at(b, H.shinR).y);
      }
      expect(most, `${pose} ${bone}`).toBeGreaterThan(least);
      expect(low, `${pose} ${bone}`).toBeGreaterThan(-0.02);
    }
  }
});

it('carries fear and dying in slow movement, never a shiver', () => {
  const V = THREE.Vector3;
  for (const pose of ['cower', 'cowerPlead', 'floorDying'] as const) {
    const b = body('trooper');
    b.anim.setPosture(pose);
    const bones = [H.head, H.chest, H.handL, H.handR];
    // How often each of them turns back on itself by more than 4 mm: twice a second is a movement that repeats every second.
    const peak = bones.map(() => [0, 0, 0]), way = bones.map(() => [0, 0, 0]), turns = bones.map(() => [0, 0, 0]);
    for (let i = 0; i < 1320; i++) {
      b.anim.update(1 / 60, 0);
      b.root.updateMatrixWorld(true);
      bones.forEach((bone, k) => new V().setFromMatrixPosition(b.bones[bone]!.matrixWorld).toArray().forEach((x, a) => {
        if (i < 120) { peak[k]![a] = x; return; }
        const d = way[k]![a]! || Math.sign(x - peak[k]![a]!);
        if ((x - peak[k]![a]!) * d > 0) { peak[k]![a] = x; way[k]![a] = d; }
        else if (Math.abs(x - peak[k]![a]!) > 0.004) { peak[k]![a] = x; way[k]![a] = -d; turns[k]![a]!++; }
      }));
    }
    expect(Math.max(...turns.flat()) / 20, pose).toBeLessThan(2);
  }
});

it('goes from any pose on his feet or knees to the floor, and from his back to a crawl, without a jump or a joint under it', () => {
  const V = THREE.Vector3;
  const joints = [H.hips, H.shinL, H.shinR, H.footL, H.footR];
  const down = (b: ReturnType<typeof body>, floor: PostureName, label: string) => {
    const at = () => (b.root.updateMatrixWorld(true), joints.map(j => new V().setFromMatrixPosition(b.bones[j]!.matrixWorld)));
    let was = at(), low = 1, drop = 0, jump = 0, top = 0;
    b.anim.setPosture(floor);
    for (let i = 0; i < 90; i++) {
      b.anim.update(1 / 60, 0);
      const now = at();
      low = Math.min(low, ...now.map(p => p.y));
      drop = Math.max(drop, was[0]!.y - now[0]!.y);
      jump = Math.max(jump, ...now.map((p, k) => p.distanceTo(was[k]!)));
      top = Math.max(top, now[0]!.y);
      was = now;
    }
    expect(low, `${label} lowest joint`).toBeGreaterThan(-0.01);
    // Dropped from hip height a body lands at 3.7 m/s.
    expect(drop, `${label} hips a frame`).toBeLessThan(3.7 / 60);
    expect(jump, `${label} any joint a frame`).toBeLessThan(0.15);
    return top;
  };
  for (const floor of ['floorCrawlLeft', 'floorCrawlRight', 'floorDying', 'floorFire'] as const) {
    for (const from of ['ready', 'limpLeft', 'limpRight', 'hunched', 'dazed', 'kneelFire', 'limpKneelLeft', 'cower'] as const) {
      const b = body('trooper');
      b.anim.setPosture(from);
      for (let i = 0; i < 120; i++) b.anim.update(1 / 60, 0);
      down(b, floor, `${from} to ${floor}`);
    }
    // Handed back by the ragdoll flat on his back, or on his belly with his knees bent.
    for (const [side, knee] of [['back', 1.6], ['back', 0.1], ['belly', 0.1]] as const) {
      const b = body('trooper');
      b.anim.setPosture('downed');
      b.anim.update(1 / 60, 0);
      for (const x of b.bones) x.quaternion.identity();
      b.bones[H.hips]!.position.set(0, 0.13, 0);
      b.bones[H.hips]!.quaternion.setFromEuler(new THREE.Euler(1.5, 0, 0)).multiply(new THREE.Quaternion().setFromAxisAngle(new V(0, 1, 0), side === 'back' ? 3.09 : 0));
      for (const [thigh, shin] of [[H.thighL, H.shinL], [H.thighR, H.shinR]] as const) {
        b.bones[thigh]!.quaternion.setFromEuler(new THREE.Euler(-knee * 0.6, 0, 0));
        b.bones[shin]!.quaternion.setFromEuler(new THREE.Euler(knee, 0, 0));
      }
      b.anim.getUp('crawl', 0, 1);
      // He rolls over along the floor. He was thrown half a metre up over his own arms.
      expect(down(b, floor, `${side} to ${floor}`), `${side} to ${floor} hips`).toBeLessThan(0.27);
    }
  }
});

it('sinks out of a crawl and hauls himself up into one, instead of being dropped and jerked', () => {
  // Metres a frame his head may move: at the ease of every other posture it went 5 cm, and was down in 0.15 s.
  for (const [from, to, most] of [['floorCrawlLeft', 'floorDying', 0.02], ['floorDying', 'floorCrawlLeft', 0.035], ['floorFire', 'floorDying', 0.025]] as const) {
    const b = body('trooper');
    b.anim.setPosture('downed');
    b.anim.setPosture(from);
    const head = () => (b.root.updateMatrixWorld(true), new THREE.Vector3().setFromMatrixPosition(b.bones[H.head]!.matrixWorld));
    for (let i = 0; i < 300; i++) b.anim.update(1 / 60, 0);
    let was = head(), fastest = 0;
    for (let i = 0; i < 180; i++) {
      // Told every frame, as the game does.
      b.anim.setPosture(to);
      b.anim.update(1 / 60, 0);
      const now = head();
      fastest = Math.max(fastest, now.distanceTo(was));
      was = now;
    }
    expect(fastest, `${from} to ${to}`).toBeLessThan(most);
  }
});
