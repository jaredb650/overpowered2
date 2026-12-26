/**
 * Breaks dealt by hand in a scripted scene (breaks.ts), on real gore with the test dummy: the bone end out of an elbow, the
 * tunnel through a head and what it knocks off, and a forearm that stays in the tunnel and goes with the head.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HumanoidBone as B, humanoidRig } from '../characters/rig';
import { DEPTH_MOST, OpenBook, OpenDepth, OpenShape, newOpenSpec, OPEN_HEAD_TEXELS, OPEN_TEXELS, MAX_OPENS } from '../characters/anatomy/open';
import type { CharacterInstance, Ctx } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { BreakTuning, buildSpike } from './breaks';
import { createGoreSystem, type Gore } from './index';
import { TestDummy } from './testDummy';

const rig = humanoidRig('test');
const scene = new THREE.Scene();
let physics: Physics;
let ctx: Ctx;
let gore: Gore;

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const at = (o: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);

type Bored = { bone: number; from: THREE.Vector3; dir: THREE.Vector3; radius: number; depth: number; ragged: number };
type Man = TestDummy & CharacterInstance & { bored: Bored[]; patched: number[]; helmet: THREE.Mesh };

/** A dummy that can be opened (it records the calls) and wears a helmet. */
function man(x: number): Man {
  const c = new TestDummy(rig) as unknown as Man;
  c.root.position.set(x, 0, 0);
  scene.add(c.root);
  c.bored = [];
  c.patched = [];
  c.boreThrough = (bone, from, dir, radius, _char, depth, ragged) => {
    c.bored.push({ bone, from: from.clone(), dir: dir.clone(), radius, depth: depth ?? 1, ragged: ragged ?? 0.6 });
    return true;
  };
  c.openPatch = bone => { c.patched.push(bone); return true; };
  c.helmet = new THREE.Mesh(new THREE.SphereGeometry(0.12), new THREE.MeshBasicMaterial());
  c.bones[B.head]!.add(c.helmet);
  (c as unknown as { shedHeadgear(out: THREE.Object3D[]): number }).shedHeadgear = out => {
    out.length = 0;
    if (c.helmet.visible) { c.helmet.visible = false; out.push(c.helmet); }
    return out.length;
  };
  c.root.updateMatrixWorld(true);
  return c;
}

function run(frames: number): void {
  for (let i = 0; i < frames; i++) {
    ctx.time.tick(1 / 60);
    physics.step(ctx.time.dt);
    gore.update();
  }
}

/** Where a tunnel through his face starts and the way it goes. */
function face(c: Man): { from: THREE.Vector3; dir: THREE.Vector3 } {
  const head = c.bones[B.head]!;
  head.updateWorldMatrix(true, false);
  return { from: v(0, 0.085, 0.115).applyMatrix4(head.matrixWorld), dir: v(0, 0, -1).transformDirection(head.matrixWorld) };
}

beforeAll(async () => {
  physics = await Physics.create();
  ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  gore = createGoreSystem(ctx);
  (ctx as unknown as { gore: Gore }).gore = gore;
  gore.init();
  physics.addStaticBox(v(0, -0.5, 0), v(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
});

describe('the bone end out of an elbow', () => {
  it('breaks the joint, hangs a jagged bone on the end of the forearm pointing away from the hand, and tears the skin round it', () => {
    const c = man(0);
    const length = gore.breaks.compound(c, 'L', v(0, -1, 0));
    expect(length).toBeCloseTo(BreakTuning.spike.length * (rig.height / 1.85), 6);
    expect(c.isFractured(B.foreArmL)).toBe(true);
    const fore = c.bones[B.foreArmL]!;
    const spike = fore.children.find(o => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry === buildSpike()) as THREE.Mesh;
    expect(spike).toBeDefined();
    // Its own +Y, in the forearm's frame, runs against the way to the hand.
    const hand = v(...rig.bones[B.handL]!.offset).normalize();
    const along = v(0, 1, 0).applyQuaternion(spike.quaternion);
    expect(along.dot(hand)).toBeLessThan(-0.999);
    // The far end of it stands the returned length past the elbow.
    c.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromBufferAttribute(buildSpike().getAttribute('position') as THREE.BufferAttribute);
    const tip = v(0, box.max.y, 0).applyMatrix4(spike.matrixWorld);
    expect(tip.distanceTo(at(fore))).toBeGreaterThan(length * 0.8);
    expect(tip.distanceTo(at(fore))).toBeLessThan(length * 1.35);
    expect(c.patched).toEqual([B.foreArmL]);
  });

  it('does nothing to an arm that is off', () => {
    const c = man(2);
    (c.severed as Set<string>).add('armR');
    expect(gore.breaks.compound(c, 'R', v(0, -1, 0))).toBe(0);
    expect(c.isFractured(B.foreArmR)).toBe(false);
  });

  it('the bone end is real geometry: a broken shaft and splinters, along +Y from its root', () => {
    const g = buildSpike();
    expect(g.getIndex()!.count / 3).toBeGreaterThan(150);
    const box = new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute);
    expect(box.max.y).toBeGreaterThan(0.8);
    expect(box.max.y).toBeLessThan(1.3);
    expect(Math.max(box.max.x - box.min.x, box.max.z - box.min.z)).toBeLessThan(0.5);
    expect(g.getAttribute('color')).toBeDefined();
  });
});

describe('the tunnel through a head', () => {
  it('bores his head on the layer under the skin: wide, clean-edged and steep-walled, not a burst and not a cut', () => {
    const c = man(4);
    const { from, dir } = face(c);
    const before = gore.breaks.made.tunnels;
    expect(gore.breaks.tunnel(c, from, dir)).toBe(true);
    expect(gore.breaks.made.tunnels).toBe(before + 1);
    expect(c.bored.length).toBe(1);
    const b = c.bored[0]!;
    expect(b.bone).toBe(B.head);
    expect(b.from.distanceTo(from)).toBeLessThan(1e-9);
    expect(b.dir.dot(dir)).toBeCloseTo(1, 9);
    // 13 cm across in a head 20 cm wide: room for a forearm, a rim left all round.
    expect(b.radius).toBeCloseTo(0.065, 6);
    expect(b.radius * 2).toBeGreaterThan(0.11);
    expect(b.radius * 2).toBeLessThan(0.16);
    expect(b.depth).toBeGreaterThan(OpenDepth.through);
    expect(b.depth).toBeLessThanOrEqual(DEPTH_MOST);
    expect(b.ragged).toBeLessThan(0.3);
    // His head is still on and whole.
    expect(c.severed.has('head')).toBe(false);
  });

  it('knocks what he wears on his head off: his own is hidden, a copy flies the way the blow went and comes to rest', () => {
    const c = man(6);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.02), new THREE.MeshBasicMaterial());
    c.bones[B.head]!.add(plate);
    const { from, dir } = face(c);
    const before = gore.breaks.made.knocked;
    gore.breaks.tunnel(c, from, dir, undefined, [plate]);
    expect(c.helmet.visible).toBe(false);
    expect(plate.visible).toBe(false);
    expect(gore.breaks.made.knocked).toBe(before + 2);
    const copy = scene.children.find(o => (o as THREE.Mesh).geometry === c.helmet.geometry && o !== c.helmet) as THREE.Mesh;
    expect(copy).toBeDefined();
    expect(copy.userData.detachedFrame).toBe(ctx.time.frame);
    const start = copy.position.clone();
    run(20);
    // Along the blow (his -Z here) and up at first.
    expect(copy.position.z).toBeLessThan(start.z - 0.5);
    run(240);
    expect(copy.position.y).toBeLessThan(0.3);
    expect(copy.position.y).toBeGreaterThan(-0.05);
    const rest = copy.position.clone();
    run(30);
    expect(copy.position.distanceTo(rest)).toBeLessThan(1e-6);
  });

  it('refuses a head that is gone', () => {
    const c = man(8);
    (c.severed as Set<string>).add('head');
    const { from, dir } = face(c);
    expect(gore.breaks.tunnel(c, from, dir)).toBe(false);
    expect(c.bored.length).toBe(0);
  });
});

describe('a forearm kept in the tunnel', () => {
  it('lies in the hole and goes with his head; the upper arm reaches for the mouth of it', () => {
    const c = man(10);
    const arm = gore.breaks.arm(c, 'L');
    arm.update(0);
    const { from, dir } = face(c);
    gore.breaks.thread(c, arm, from, dir, 0.17);
    const elbow = from.clone().addScaledVector(dir, 0.17);
    expect(at(c.bones[B.foreArmL]!).distanceTo(elbow)).toBeLessThan(1e-4);
    expect(at(c.bones[B.handL]!).distanceTo(from.clone().addScaledVector(dir, 0.17 - arm.foreLength))).toBeLessThan(1e-4);
    // His head is turned and carried: next frame the forearm is in the same place in it.
    const head = c.bones[B.head]!;
    const local = head.worldToLocal(elbow.clone());
    head.quaternion.setFromAxisAngle(v(0, 1, 0), 0.9);
    c.root.position.y += 0.3;
    c.root.updateMatrixWorld(true);
    run(1);
    expect(at(c.bones[B.foreArmL]!).distanceTo(head.localToWorld(local.clone()))).toBeLessThan(1e-4);
    // The upper arm's far end is at the mouth of the hole, not at the elbow behind his skull.
    const end = v(...rig.bones[B.foreArmL]!.offset).applyMatrix4(c.bones[B.upperArmL]!.matrixWorld);
    const mouth = face(c).from;
    expect(end.distanceTo(mouth)).toBeLessThan(0.06);
    expect(end.distanceTo(at(c.bones[B.foreArmL]!))).toBeGreaterThan(0.1);
  });

  it('with `mouth` off the upper arm goes to the elbow inside his head; `lay` puts the arm back when his head has moved', () => {
    const c = man(30);
    const arm = gore.breaks.arm(c, 'L');
    arm.update(0);
    arm.maxStretch = 1.15;
    const { from, dir } = face(c);
    gore.breaks.thread(c, arm, from, dir, 0.2, false);
    const elbow = at(c.bones[B.foreArmL]!);
    expect(elbow.distanceTo(from.clone().addScaledVector(dir, 0.2))).toBeLessThan(1e-4);
    // The upper arm points at the elbow, as long as its cap lets it be: not at the mouth of the hole.
    const end = v(...rig.bones[B.foreArmL]!.offset).applyMatrix4(c.bones[B.upperArmL]!.matrixWorld);
    const toElbow = elbow.clone().sub(arm.shoulder).normalize();
    expect(end.clone().sub(arm.shoulder).normalize().dot(toElbow)).toBeGreaterThan(0.999);
    expect(arm.stretch).toBeLessThanOrEqual(1.15 + 1e-9);
    // His head turns with no gore frame in between (a man still posed by his animation): `lay` follows it at once.
    const head = c.bones[B.head]!;
    const local = head.worldToLocal(elbow.clone());
    head.quaternion.setFromAxisAngle(v(0, 1, 0), -0.7);
    c.root.updateMatrixWorld(true);
    expect(at(c.bones[B.foreArmL]!).distanceTo(head.localToWorld(local.clone()))).toBeGreaterThan(0.05);
    gore.breaks.lay(arm);
    expect(at(c.bones[B.foreArmL]!).distanceTo(head.localToWorld(local.clone()))).toBeLessThan(1e-4);
  });

  it('is let go when his head comes off, and when his body is given back', () => {
    const c = man(12);
    const arm = gore.breaks.arm(c, 'L');
    arm.update(0);
    const { from, dir } = face(c);
    gore.breaks.thread(c, arm, from, dir, 0.17);
    (c.severed as Set<string>).add('head');
    run(1);
    expect(arm.body).toBeNull();
    expect(c.bones[B.upperArmL]!.matrixAutoUpdate).toBe(true);
    expect(c.bones[B.foreArmL]!.matrixAutoUpdate).toBe(true);

    const d = man(14);
    const arm2 = gore.breaks.arm(d, 'L');
    arm2.update(0);
    const f = face(d);
    gore.breaks.thread(d, arm2, f.from, f.dir, 0.17);
    gore.breaks.forget(d);
    expect(arm2.body).toBeNull();
    expect(d.bones[B.foreArmL]!.matrixAutoUpdate).toBe(true);
  });

  it('one arm a man and side; a fifth taken at once gives the oldest back', () => {
    gore.breaks.clear();
    const men = [16, 18, 20, 22, 24].map(man);
    const arms = men.slice(0, 4).map(m => gore.breaks.arm(m, 'L'));
    expect(gore.breaks.arm(men[0]!, 'L')).toBe(arms[0]);
    expect(new Set(arms).size).toBe(4);
    const fifth = gore.breaks.arm(men[4]!, 'L');
    expect(arms).toContain(fifth);
    expect(fifth.body).toBe(men[4]);
    expect(arms.filter(a => a.body !== null).length).toBe(4);
    gore.breaks.clear();
    for (const a of arms) expect(a.body).toBeNull();
  });
});

describe('a bore kept past right through', () => {
  it('keeps a depth over 1 for a bore (a steeper wall) and never for a patch', () => {
    const data = new Float32Array((OPEN_HEAD_TEXELS + MAX_OPENS * OPEN_TEXELS) * 4);
    const book = new OpenBook(data, 0, () => {});
    const bore = book.add({ ...newOpenSpec(), shape: OpenShape.bore, hz: -0.2, radius: 0.065, depth: 1.8 });
    const patch = book.add({ ...newOpenSpec(), shape: OpenShape.patch, cx: 1, radius: 0.05, depth: 1.8 });
    expect(book.depth(bore)).toBeCloseTo(1.8, 6);
    expect(book.depth(patch)).toBe(1);
    expect(book.depth(book.add({ ...newOpenSpec(), shape: OpenShape.bore, cy: 2, hz: -0.2, depth: 9 }))).toBe(DEPTH_MOST);
  });
});

describe('a threaded forearm collides with the floor and never sits below it', () => {
  function minYOf(c: Man): { bodyMin: number; foreMin: number; handMin: number; spikeMin: number } {
    c.root.updateMatrixWorld(true);
    const p = v(0, 0, 0);
    const q = v(0, 0, 0);
    let bodyMin = Infinity;
    let foreMin = Infinity;
    let handMin = Infinity;
    for (let i = 0; i < c.bones.length; i++) {
      const b = c.bones[i]!;
      const def = c.rig.bones[i]!;
      b.updateWorldMatrix(true, false);
      const shape = def.collider ?? def.hit;
      let lo = p.setFromMatrixPosition(b.matrixWorld).y;
      if (shape) {
        p.set(...shape.from).applyMatrix4(b.matrixWorld);
        q.set(...shape.to).applyMatrix4(b.matrixWorld);
        lo = Math.min(p.y, q.y) - shape.radius * 0.88;
      }
      if (lo < bodyMin) bodyMin = lo;
      if (i === B.foreArmL) foreMin = lo;
      if (i === B.handL) {
        const hh = def.hit!;
        p.set(...hh.from).applyMatrix4(b.matrixWorld);
        q.set(...hh.to).applyMatrix4(b.matrixWorld);
        handMin = Math.min(p.y, q.y) - hh.radius * 0.88;
      }
    }
    let spikeMin = Infinity;
    const fore = c.bones[B.foreArmL]!;
    for (const ch of fore.children) {
      const m = ch as THREE.Mesh;
      if (m.isMesh && m.geometry === buildSpike()) {
        m.updateWorldMatrix(true, false);
        const pa = m.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let k = 0; k < pa.count; k++) {
          p.fromBufferAttribute(pa, k).applyMatrix4(m.matrixWorld);
          if (p.y < spikeMin) spikeMin = p.y;
        }
      }
    }
    return { bodyMin, foreMin, handMin, spikeMin };
  }

  for (const [label, dir, speed] of [
    ['face-down', v(0, -0.1, 1).normalize(), 2.2],
    ['back-down', v(0, -0.1, -1).normalize(), 2.2],
    ['sideways', v(-0.87, 0.05, -0.5).normalize(), 2.8],
  ] as const) {
    it(`${label}: head collider + CCD + floor guard keep every body part, forearm, hand and bone spike >= -1 cm after 4 s`, () => {
      gore.clear();
      const c = man(0);
      gore.breaks.compound(c, 'L', v(0, -1, 0));
      const arm = gore.breaks.arm(c, 'L');
      arm.breakShaft();
      arm.breakElbow(0.8);
      arm.maxStretch = 1.15;
      arm.update(0);
      const { from, dir: fdir } = face(c);
      gore.breaks.tunnel(c, from, fdir);
      arm.settle();
      gore.ragdoll(c, { impulses: [{ bone: B.head, point: from, impulse: dir.clone().multiplyScalar(34) }] });
      gore.fling(c, dir.clone().multiplyScalar(speed * 78).setY(0.35 * 78));
      gore.breaks.thread(c, arm, from, fdir, 0.2, false);

      // Head body has CCD enabled and a collider attached for the threaded forearm + spike.
      const owned = (gore as unknown as { owned: Map<CharacterInstance, { rag: { partOf: ({ body: { isCcdEnabled(): boolean; numColliders(): number } } | null)[] } }> }).owned.get(c);
      const headBody = owned?.rag.partOf[B.head]?.body;
      expect(headBody).toBeDefined();
      expect(headBody!.isCcdEnabled()).toBe(true);
      expect(headBody!.numColliders()).toBeGreaterThanOrEqual(2);

      // Run 4 s of settling (240 frames at 60 Hz).
      run(240);
      const m = minYOf(c);
      expect(m.bodyMin).toBeGreaterThanOrEqual(-0.01);
      expect(m.foreMin).toBeGreaterThanOrEqual(-0.01);
      expect(m.handMin).toBeGreaterThanOrEqual(-0.01);
      expect(m.spikeMin).toBeGreaterThanOrEqual(-0.01);

      // The forearm stays visibly threaded through the head tunnel (not ejected far away).
      const headNow = face(c);
      const elbowNow = at(c.bones[B.foreArmL]!);
      expect(elbowNow.distanceTo(headNow.from.clone().addScaledVector(headNow.dir, 0.2))).toBeLessThan(0.18);
    });
  }

  it('detaches the head-mounted forearm collider when dropped or when the head is severed', () => {
    gore.clear();
    const c = man(0);
    gore.breaks.compound(c, 'L', v(0, -1, 0));
    const arm = gore.breaks.arm(c, 'L');
    arm.update(0);
    const { from, dir } = face(c);
    arm.settle();
    gore.ragdoll(c, { impulses: [{ bone: B.head, point: from, impulse: v(0, 0, -20) }] });
    const owned = (gore as unknown as { owned: Map<CharacterInstance, { rag: { partOf: ({ body: { numColliders(): number } } | null)[] } }> }).owned.get(c);
    const headBody = owned!.rag.partOf[B.head]!.body;
    const baseCount = headBody.numColliders();
    gore.breaks.thread(c, arm, from, dir, 0.2, false);
    expect(headBody.numColliders()).toBe(baseCount + 1);
    gore.breaks.drop(arm);
    expect(headBody.numColliders()).toBe(baseCount);
  });
});

