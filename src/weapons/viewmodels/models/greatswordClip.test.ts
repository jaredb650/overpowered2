import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { CLAYMORE_FLIP } from '../../melee/claymoreFlip';
import { CLAYMORE, KATANA_CHAIN_CANCEL, MELEE, type MeleeSwing } from '../../melee/data';
import { Anim } from '../def';
import { Kit } from '../kit/kit';
import { CLAYMORE as CLAYMORE_GEO, greatswordDef } from './greatsword';
import { claymorePose, CLAYMORE_REST, resetClaymoreClip } from './greatswordClip';

const mat = new THREE.MeshStandardMaterial();
const def = greatswordDef(new Kit({ hard: mat, decal: mat, decalRegions: {} } as never));
const { root, sockets } = def.model;
const chain = MELEE.greatsword.chain;
let a: Anim;
beforeEach(() => {
  resetClaymoreClip();
  a = new Anim();
  a.model = def.model;
});

function frame(p: number) {
  a.swingP = p;
  a.time += a.dt;
  a.gunP.setScalar(0);
  a.gunR.setScalar(0);
  a.right.begin(def.right);
  a.left.begin(def.left);
  def.animate(a);
  const pose = claymorePose();
  root.position.fromArray(pose);
  root.rotation.set(pose[3]!, pose[4]!, pose[5]!);
  root.updateMatrixWorld(true);
  return sockets.tip!.getWorldPosition(new THREE.Vector3());
}

function start(sw: MeleeSwing, hz: number) {
  a.swing = sw.move;
  a.swingSeconds = sw.seconds;
  a.impact = sw.impact ?? 0;
  a.dt = 1 / hz;
}

describe('Claymore arcs', () => {
  it.each([30, 60, 144])('keeps the point moving through buffered and full links at %i fps', hz => {
    for (const link of [KATANA_CHAIN_CANCEL, 1]) {
      let last: THREE.Vector3 | undefined;
      for (const sw of [...chain, chain[0]!]) {
        start(sw, hz);
        const step = a.dt / sw.seconds;
        if (last) expect(frame(0).distanceTo(last)).toBeLessThan(1e-6);
        for (let p = step; p <= link; p += step) {
          const tip = frame(p);
          expect(tip.z).toBeLessThan(0);
          if (last && p > 0.5) expect(tip.distanceTo(last) * hz).toBeGreaterThan(0.25);
          last = tip;
        }
      }
    }
  });

  it('carries the direction of travel into each new cut at 60 fps', () => {
    for (const link of [KATANA_CHAIN_CANCEL, 0.8, 1]) {
      resetClaymoreClip();
      let velocity: THREE.Vector3 | undefined;
      let last: THREE.Vector3 | undefined;
      for (const sw of [...chain, chain[0]!]) {
        start(sw, 60);
        const frames = Math.ceil(link * sw.seconds * 60);
        for (let i = 1; i < frames; i++) {
          const tip = frame(i * a.dt / sw.seconds);
          if (last) {
            const delta = tip.clone().sub(last);
            if (i === 1 && velocity) expect(delta.dot(velocity), sw.move).toBeGreaterThan(0);
            velocity = delta;
          }
          last = tip;
        }
      }
    }
  });

  it('keeps both fists and the wheel pommel at the top of the view throughout overhead charge', () => {
    a.swing = 'load';
    a.load = 'overhead';
    a.swingSeconds = 1;
    a.dt = 1 / 60;
    const tan = Math.tan(THREE.MathUtils.degToRad(58 / 2));
    const screenY = (point: THREE.Vector3) => 0.5 - 0.5 * point.y / (-point.z * tan);
    for (let i = 0; i <= 90; i++) {
      a.charge = Math.min(1, i * a.dt / CLAYMORE.chargeSeconds);
      frame(i * a.dt);
      if (i * a.dt < 0.22) continue;
      const pommel = root.localToWorld(new THREE.Vector3(0, 0, CLAYMORE_GEO.pommelEnd));
      expect(screenY(pommel)).toBeGreaterThan(0);
      expect(screenY(pommel)).toBeLessThan(0.25);
      for (const grip of [sockets.gripR!, sockets.gripL!]) {
        expect(screenY(grip.getWorldPosition(new THREE.Vector3()))).toBeLessThan(0.1);
      }
    }
  });

  it('releases from the loaded pose and carries charged heavies farther past impact', () => {
    for (const dir of ['up', 'left', 'right', 'overhead'] as const) {
      const sw = CLAYMORE.heavies[dir];
      const follow = (charge: number) => {
        resetClaymoreClip();
        a.swing = 'load';
        a.load = dir;
        a.swingSeconds = 1;
        a.dt = 1 / 60;
        const held = frame(1);
        a.heavyCharge = charge;
        start(sw, 60);
        expect(frame(0).distanceTo(held)).toBeLessThan(1e-6);
        a.contact = 0;
        frame(sw.impact!);
        a.contact = 0.2;
        const tip = frame(0.52);
        return tip.x * sw.sweep[0] + tip.y * sw.sweep[1];
      };
      expect(follow(1), dir).toBeGreaterThan(follow(0) + 0.1);
    }
  });

  it('meets the reticle at contact, including drag, and settles only after the chain ends', () => {
    for (const sw of [...chain, CLAYMORE.heavies.left, CLAYMORE.heavies.right, CLAYMORE.heavies.up, CLAYMORE.heavies.overhead]) {
      start(sw, 60);
      a.contact = -1;
      frame(0);
      a.contact = 0;
      const tip = frame(sw.impact! + 0.014);
      const guard = sockets.guard!.getWorldPosition(new THREE.Vector3());
      const edge = new THREE.Line3(guard.setZ(0), tip.setZ(0));
      expect(edge.closestPointToPoint(new THREE.Vector3(), true, new THREE.Vector3()).length(), sw.move).toBeLessThan(0.018);
      a.contact = 0.5;
      frame(1 + a.recover / sw.seconds);
      expect(root.position.distanceTo(new THREE.Vector3().fromArray(CLAYMORE_REST))).toBeLessThan(1e-6);
    }
  });

  it('never takes the grip behind the camera during Whirlwind or the heavy thrust', () => {
    for (const sw of [CLAYMORE.moves.tornado.swing, CLAYMORE.heavies.thrust]) {
      start(sw, 120);
      for (let p = 0; p <= 1; p += a.dt / sw.seconds) {
        frame(p);
        expect(root.position.z).toBeLessThan(-0.24);
      }
    }
  });

  it.each([30, 60, 144])('twirls once with a closed right grip and a compact wrist path at %i fps', hz => {
    a.swing = 'claymoreFlip';
    a.swingSeconds = CLAYMORE_FLIP.seconds;
    expect(a.swingSeconds).toBeLessThanOrEqual(0.55);
    a.dt = 1 / hz;
    const frames = Math.round(a.swingSeconds * hz);
    const hand = new THREE.Vector3();
    let last = 0, total = 0;
    for (let i = 0; i <= frames; i++) {
      const p = i / frames;
      const dir = frame(p).sub(root.position);
      expect(a.right.base).toBe('gripR');
      expect(a.right.steps).toBe(0);
      expect(a.right.pose).toEqual(def.right!.pose);
      sockets.gripR!.getWorldPosition(hand);
      expect(hand.y).toBeLessThan(0);
      expect(hand.distanceTo(new THREE.Vector3(0.25, -0.17, -0.55))).toBeLessThan(0.20);
      if (p >= 0.16 && p <= 0.75) {
        expect(a.left.names[0]).toBe('chestL');
        expect(a.left.weights[0]).toBe(1);
      }
      const angle = Math.atan2(dir.x, dir.y);
      if (i > 0) total += Math.atan2(Math.sin(angle - last), Math.cos(angle - last));
      last = angle;
    }
    expect(total).toBeCloseTo(2 * Math.PI, 4);
    expect(a.left.steps).toBe(0);
    expect(root.position.distanceTo(new THREE.Vector3().fromArray(CLAYMORE_REST))).toBeLessThan(1e-6);
  });

  it('returns the left hand in time for a cut interrupting the twirl', () => {
    a.dt = 1 / 60;
    a.swing = 'claymoreFlip';
    a.swingSeconds = CLAYMORE_FLIP.seconds;
    const mid = frame(0.5);
    start(chain[0]!, 60);
    expect(frame(0).distanceTo(mid)).toBeLessThan(1e-6);
    for (let p = a.dt / a.swingSeconds; p <= a.impact; p += a.dt / a.swingSeconds) frame(p);
    expect(a.left.steps).toBe(0);
    expect(a.left.base).toBe('gripL');
    expect(a.right.base).toBe('gripR');
  });
});
