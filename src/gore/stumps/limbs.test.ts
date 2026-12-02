/** Torn limb stumps (gore overhaul 2, stage 2c): the models, which one a hit picks, the fits, and where they are put. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ARCHETYPES } from '../../characters/archetypes';
import { farGeometryFor, propLodsMap } from '../../characters/Character';
import { charredVariant } from '../../characters/material';
import { HumanoidBone as B, humanoidRig } from '../../characters/rig';
import { FarTuning } from '../far';
import { STUMP_FITS } from './index';
import { buildLimbSoup, limbSpec, LIMB_FOOT, LIMB_R } from './limb';
import {
  buildLimbStump, chooseLimbTear, limbFitFor, limbFrame, limbIsRight, limbJointOf, limbStumpAutoLod, limbStumpFarGeometry, limbStumpGeometry, limbStumpTriangles,
  placeLimbStump, LIMB_FITS, LIMB_JOINTS, LIMB_TEARS, type LimbSide,
} from './limbs';
import { stumpMaterialInfo } from './material';

const SIDES: readonly LimbSide[] = ['body', 'limb'];
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const hit = (o: Partial<{ type: string; source: string; amount: number; force: number; point: THREE.Vector3 }> = {}) =>
  ({ type: 'bullet', source: 'smg', amount: 25, force: 10, point: v(1.234, 1.1, -3.2), ...o }) as Parameters<typeof chooseLimbTear>[0];

describe('limb stump models', () => {
  it('builds four tears for each of six joints on both sides of the cut, at three levels of detail', () => {
    for (const joint of LIMB_JOINTS) for (const tear of LIMB_TEARS) for (const side of SIDES) {
      const name = `${joint}:${tear}:${side}`;
      const tris = [0, 1, 2].map(lod => limbStumpTriangles(joint, tear, side, lod));
      expect(tris[0], name).toBeGreaterThan(1500);
      expect(tris[0], name).toBeLessThanOrEqual(5600);
      expect(tris[1], name).toBeLessThanOrEqual(2300);
      expect(tris[2], name).toBeLessThanOrEqual(170);
      expect(tris[1]! < tris[0]! && tris[2]! < tris[1]!, name).toBe(true);
      for (let lod = 0; lod < 3; lod++) {
        const g = limbStumpGeometry(joint, tear, side, lod);
        for (const attr of ['position', 'normal', 'color', 'aTis', 'aCoat']) expect(g.getAttribute(attr), `${name} ${attr}`).toBeTruthy();
        const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
        expect(pos.count, name).toBeLessThan(65536);
        let low = Infinity, far = 0;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
          expect(Number.isFinite(x + y + z), name).toBe(true);
          low = Math.min(low, y);
          far = Math.max(far, Math.hypot(x, z));
          expect(y, name).toBeLessThan(0.22);
          expect(Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i)), name).toBeCloseTo(1, 2);
        }
        // It reaches back under the body's own skin, and nothing stands further off the limb than its width again.
        expect(low, name).toBeLessThan(LIMB_FOOT + 0.005);
        expect(far, name).toBeLessThan(LIMB_R * 2.2);
        for (const attr of ['color', 'aTis', 'aCoat']) {
          const a = g.getAttribute(attr).array as Float32Array;
          for (let i = 0; i < a.length; i++) if (!(a[i]! >= 0 && a[i]! <= 1)) throw new Error(`${name} ${attr}[${i}] = ${a[i]}`);
        }
      }
    }
  });

  it('is torn, not cut: the skin edge is uneven by centimetres and bone stands out past it', () => {
    for (const joint of LIMB_JOINTS) for (const tear of LIMB_TEARS) for (const side of SIDES) {
      const spec = limbSpec(joint, tear, side);
      const s = buildLimbSoup(spec);
      // The collar's own outline: the highest skin (what is multiplied by the body's colour) in each direction round it.
      const top = new Array<number>(16).fill(-Infinity);
      let bone = -Infinity;
      for (let i = 0; i < s.vertices; i++) {
        const x = s.pos[i * 3]!, y = s.pos[i * 3 + 1]!, z = s.pos[i * 3 + 2]!;
        if (s.coat[i * 4 + 1]! > 0.5 && Math.hypot(x, z) > LIMB_R * 0.8) {
          const k = Math.floor(((Math.atan2(x, z) + Math.PI) / (Math.PI * 2)) * 16) % 16;
          top[k] = Math.max(top[k]!, y);
        }
        if (s.tis[i * 4 + 2]! > 0.3) bone = Math.max(bone, y);
      }
      expect(Math.max(...top) - Math.min(...top), `${joint}:${tear}:${side} edge`).toBeGreaterThan(0.022);
      expect(bone, `${joint}:${tear}:${side} bone`).toBeGreaterThan(spec.rise);
    }
  });

  it('builds the same model every time', () => {
    const a = buildLimbSoup(limbSpec('knee', 'shred', 'body')), b = buildLimbSoup(limbSpec('knee', 'shred', 'body'));
    expect(a.pos).toEqual(b.pos);
    expect(a.idx).toEqual(b.idx);
    expect(buildLimbSoup(limbSpec('knee', 'snap', 'body')).pos).not.toEqual(a.pos);
  });
});

describe('which tear a hit leaves', () => {
  it('is read from the hit alone: a shotgun or a blast shreds, a heavy round snaps the bone, a blade never shreds', () => {
    const count = (o: Parameters<typeof hit>[0]) => {
      const n: Record<string, number> = { pull: 0, snap: 0, shred: 0, flap: 0 };
      for (let i = 0; i < 400; i++) n[chooseLimbTear(hit({ ...o, point: v(i * 0.013, 1 + i * 0.007, -i * 0.011) }))]!++;
      return n;
    };
    const pellet = count({ type: 'pellet', source: 'shotgun', amount: 75 });
    expect(pellet.shred).toBeGreaterThan(240);
    expect(pellet.pull + pellet.snap).toBe(0);
    expect(count({ type: 'explosive', source: 'rocket' }).shred).toBeGreaterThan(240);
    const heavy = count({ source: 'ultramag', amount: 300, force: 120 });
    expect(heavy.snap).toBeGreaterThan(200);
    expect(heavy.shred).toBe(0);
    const blade = count({ type: 'slash', source: 'katana' });
    expect(blade.shred + blade.snap).toBe(0);
    // A light round can leave any of the four.
    const light = count({});
    for (const tear of LIMB_TEARS) expect(light[tear], tear).toBeGreaterThan(20);
  });

  it('picks the same tear on a co-op guest, whose hit crossed the wire in millimetres and tenths', () => {
    for (let i = 0; i < 300; i++) {
      const p = v(Math.sin(i) * 37.123456, 1 + Math.cos(i * 1.7) * 0.87654, Math.sin(i * 0.3) * 51.98765);
      const amount = 149.9 + (i % 7) * 0.031, force = 99.9 + (i % 5) * 0.047;
      const wire = v(Math.round(p.x * 1000) / 1000, Math.round(p.y * 1000) / 1000, Math.round(p.z * 1000) / 1000);
      const host = chooseLimbTear(hit({ source: 'gimlet', point: p, amount, force }));
      const guest = chooseLimbTear(hit({ source: 'gimlet', point: wire, amount: Math.round(amount * 10) / 10, force: Math.round(force * 10) / 10 }));
      expect(guest, `hit ${i}`).toBe(host);
    }
  });
});

describe('fitting a stump to a body', () => {
  it('has a row for every humanoid of flesh, every joint, near the size of the capsule that limb is hit by', () => {
    // Every body that has a head stump's fit has its limbs' (an archetype still being added may have neither yet).
    const flesh = ARCHETYPES.filter(a => a.rig === 'humanoid' && a.stumps === 'flesh' && a.id !== 'tiamat' && STUMP_FITS[a.id]);
    expect(flesh.length).toBeGreaterThanOrEqual(13);
    expect(Object.keys(LIMB_FITS).sort()).toEqual(Object.keys(STUMP_FITS).sort());
    for (const a of flesh) {
      expect(LIMB_FITS[a.id], a.id).toBeTruthy();
      const rig = humanoidRig(a.id, a.proportions);
      for (const bone of [B.upperArmL, B.foreArmL, B.handL, B.thighL, B.shinL, B.footL, B.upperArmR, B.foreArmR, B.handR, B.thighR, B.shinR, B.footR]) {
        const joint = limbJointOf(bone)!;
        const fit = limbFitFor(a.id, rig, bone);
        const end = joint === 'wrist' || joint === 'ankle';
        const capsule = (end ? rig.bones[rig.bones[bone]!.parent]! : rig.bones[bone]!).hit!.radius;
        for (const r of fit.r) {
          expect(r, `${a.id} ${joint}`).toBeGreaterThan(capsule * 0.35);
          expect(r, `${a.id} ${joint}`).toBeLessThan(capsule * 1.75);
        }
        // His right is fitted as his left is.
        expect(limbFitFor(a.id, rig, bone).r).toEqual(limbFitFor(a.id, rig, bone >= B.upperArmR && bone <= B.handR ? bone - 3 : bone >= B.thighR ? bone - 3 : bone).r);
      }
    }
  });

  it('fits a body it has no row for from its rig', () => {
    const rig = humanoidRig('nobody', { scale: 1.3 });
    const fit = limbFitFor('nobody', rig, B.thighL);
    expect(fit.r[0]).toBeCloseTo(rig.bones[B.thighL]!.hit!.radius * 1.02, 4);
    expect(limbFitFor('nobody', rig, B.handL).r[0]).toBeLessThan(rig.bones[B.foreArmL]!.hit!.radius);
  });

  it('scales the mesh to the limb, mirrors his right, and carries its levels of detail', () => {
    const fit = limbFitFor('brute', humanoidRig('brute'), B.thighL);
    const mesh = buildLimbStump('hip', 'shred', 'body', fit);
    const mean = (fit.r[0] + fit.r[1]) / 2;
    expect(mesh.scale.y).toBeCloseTo(mean / LIMB_R, 5);
    expect(mesh.scale.x).toBeGreaterThan(0);
    expect(Math.abs(mesh.scale.x / mesh.scale.y - 1)).toBeLessThanOrEqual(0.2001);
    const right = buildLimbStump('hip', 'shred', 'body', fit, { mirror: true });
    expect(right.scale.x).toBeCloseTo(-mesh.scale.x, 6);
    // One geometry and one material for every stump of a kind on bodies of a colour.
    expect(right.geometry).toBe(mesh.geometry);
    expect(right.material).toBe(mesh.material);
    const lods = propLodsMap.get(mesh)!;
    expect(lods).toHaveLength(3);
    expect(lods[0]).toBe(mesh.geometry);
    expect(mesh.name).toBe('stump:limb:hip:shred:body');
    // A bigger limb, a bigger stump.
    const small = buildLimbStump('wrist', 'pull', 'body', limbFitFor('husk', humanoidRig('husk'), B.handL));
    expect(small.scale.y).toBeLessThan(mesh.scale.y * 0.6);
  });

  it('lets a loose limb\'s end pick its own level of detail by how far off the camera is', () => {
    const mesh = buildLimbStump('elbow', 'snap', 'limb', limbFitFor('trooper', humanoidRig('trooper'), B.foreArmL));
    const lods = propLodsMap.get(mesh)!;
    limbStumpAutoLod(mesh);
    const camera = new THREE.PerspectiveCamera();
    const draw = (z: number) => {
      camera.position.set(0, 0, z);
      camera.updateMatrixWorld(true);
      mesh.updateMatrixWorld(true);
      (mesh.onBeforeRender as unknown as (r: unknown, s: unknown, c: THREE.Camera) => void)(null, null, camera);
      return lods.indexOf(mesh.geometry);
    };
    expect(draw(2)).toBe(0);
    expect(draw(12)).toBe(1);
    expect(draw(40)).toBe(2);
    expect(draw(3)).toBe(0);
  });

  it('has a charred look: asked for, or switched when the body chars', () => {
    const fit = limbFitFor('trooper', humanoidRig('trooper'), B.foreArmL);
    const fresh = buildLimbStump('elbow', 'snap', 'body', fit);
    const burnt = buildLimbStump('elbow', 'snap', 'body', fit, { charred: true });
    expect(stumpMaterialInfo(fresh.material as THREE.Material)!.charred).toBe(false);
    expect(stumpMaterialInfo(burnt.material as THREE.Material)!.charred).toBe(true);
    expect(stumpMaterialInfo(burnt.material as THREE.Material)!.limb).toBe(true);
    // What `charKit` does to every prop on a body that chars.
    expect(charredVariant(fresh.material as THREE.Material)).toBe(burnt.material);
    const dead = buildLimbStump('elbow', 'snap', 'limb', limbFitFor('husk', humanoidRig('husk'), B.foreArmL), { look: 'dead' });
    expect(stumpMaterialInfo(dead.material as THREE.Material)!.look).toBe('dead');
  });

  it('gives the far batch a small copy with its colours painted in', () => {
    const fit = limbFitFor('trooper', humanoidRig('trooper'), B.shinL);
    const mesh = buildLimbStump('knee', 'flap', 'body', fit);
    for (const g of propLodsMap.get(mesh)!) {
      mesh.geometry = g;
      const far = farGeometryFor(mesh);
      expect(far).not.toBe(g);
      expect(far.getAttribute('aColor')).toBeTruthy();
      expect(far.getAttribute('aMat')).toBeTruthy();
      // A loose limb's slot in the far batch is small: its skin and its torn end must both fit.
      expect(far.getAttribute('position').count).toBeLessThan(FarTuning.limb.slotVerts / 3);
    }
    const charred = limbStumpFarGeometry('knee', 'flap', 'body', fit.body, 'fresh', true);
    const fresh = limbStumpFarGeometry('knee', 'flap', 'body', fit.body, 'fresh', false);
    const sum = (g: THREE.BufferGeometry) => { const a = g.getAttribute('aColor'); let n = 0; for (let i = 0; i < a.count; i++) n += a.getX(i); return n / a.count; };
    expect(sum(charred)).toBeLessThan(sum(fresh) * 0.5);
  });
});

describe('where a stump is put', () => {
  const rig = humanoidRig('trooper');
  const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3();
  const dir = (bone: number) => { const kid = rig.bones.find(b => b.parent === bone)!; return v(...kid.offset).normalize(); };

  it('knows a limb bone from the rest, and his right from his left', () => {
    expect(limbJointOf(B.upperArmL)).toBe('shoulder');
    expect(limbJointOf(B.foreArmR)).toBe('elbow');
    expect(limbJointOf(B.handL)).toBe('wrist');
    expect(limbJointOf(B.thighR)).toBe('hip');
    expect(limbJointOf(B.shinL)).toBe('knee');
    expect(limbJointOf(B.footR)).toBe('ankle');
    for (const b of [B.hips, B.spine, B.chest, B.neck, B.head]) expect(limbJointOf(b)).toBeNull();
    expect([B.upperArmL, B.handL, B.thighL, B.footL].some(limbIsRight)).toBe(false);
    expect([B.upperArmR, B.foreArmR, B.handR, B.thighR, B.shinR, B.footR].every(limbIsRight)).toBe(true);
  });

  it('faces the body\'s stump down the limb that has gone, and the limb\'s end back at the body', () => {
    // An elbow: the stump carries on the way the upper arm runs; the forearm's end faces back up the forearm.
    limbFrame(rig, B.foreArmL, 'body', x, y, z);
    expect(y.dot(dir(B.upperArmL))).toBeGreaterThan(0.999);
    limbFrame(rig, B.foreArmL, 'limb', x, y, z);
    expect(y.dot(dir(B.foreArmL))).toBeLessThan(-0.999);
    // A shoulder: out along the arm that hung there. A foot's end: up the shin.
    limbFrame(rig, B.upperArmL, 'body', x, y, z);
    expect(y.dot(dir(B.upperArmL))).toBeGreaterThan(0.7);
    expect(y.x).toBeGreaterThan(dir(B.upperArmL).x);
    limbFrame(rig, B.upperArmR, 'body', x, y, z);
    expect(y.x).toBeLessThan(dir(B.upperArmR).x);
    limbFrame(rig, B.thighL, 'body', x, y, z);
    expect(y.dot(dir(B.thighL))).toBeGreaterThan(0.999);
    limbFrame(rig, B.footL, 'limb', x, y, z);
    expect(y.y).toBeGreaterThan(0.99);
    for (const bone of [B.upperArmL, B.foreArmR, B.handL, B.thighR, B.shinL, B.footR]) for (const side of SIDES) {
      limbFrame(rig, bone, side, x, y, z);
      expect(x.length()).toBeCloseTo(1, 6);
      expect(z.length()).toBeCloseTo(1, 6);
      expect(Math.abs(x.dot(y)) + Math.abs(y.dot(z)) + Math.abs(x.dot(z))).toBeLessThan(1e-6);
      // Right-handed, so nothing is turned inside out, and its front is the body's front where the limb allows.
      expect(new THREE.Vector3().crossVectors(x, y).dot(z)).toBeCloseTo(1, 6);
      expect(z.z).toBeGreaterThan(0);
    }
  });

  it('sits at the joint on the body and at the origin of the limb', () => {
    const mesh = buildLimbStump('knee', 'pull', 'body', limbFitFor('trooper', rig, B.shinL));
    placeLimbStump(mesh, rig, B.shinL, 'body');
    expect(mesh.position.toArray()).toEqual(rig.bones[B.shinL]!.offset);
    expect(mesh.userData.limbStumpOf).toBe(B.shinL);
    const end = buildLimbStump('knee', 'pull', 'limb', limbFitFor('trooper', rig, B.shinL));
    placeLimbStump(end, rig, B.shinL, 'limb');
    expect(end.position.length()).toBe(0);
    // The model's +Y, turned as the mesh is, is the frame's axis.
    limbFrame(rig, B.shinL, 'limb', x, y, z);
    expect(v(0, 1, 0).applyQuaternion(end.quaternion).dot(y)).toBeCloseTo(1, 5);
    // An upper arm's end stands half a limb's width out along its axis, clear of the shoulder it carries.
    const arm = buildLimbStump('shoulder', 'pull', 'limb', limbFitFor('trooper', rig, B.upperArmL));
    placeLimbStump(arm, rig, B.upperArmL, 'limb');
    limbFrame(rig, B.upperArmL, 'limb', x, y, z);
    expect(arm.position.length()).toBeCloseTo(0.5 * arm.scale.y * LIMB_R, 5);
    expect(arm.position.clone().normalize().dot(y)).toBeCloseTo(1, 5);
  });
});
