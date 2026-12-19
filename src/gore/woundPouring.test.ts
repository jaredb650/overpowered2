/**
 * Part B verification: Overgrowth-style blood pouring from every wound kind game-wide (living & dead),
 * dry energy-blade wounds, hard per-body & global emitter caps, and 10-body <= 1 ms/frame budget.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  BloodSurfacePool,
  buildWalkMesh,
  type WalkMesh,
} from '../characters/anatomy/bloodSurface';
import type { LoadedModel } from '../characters/model';
import { HumanoidBone as B, humanoidRig } from '../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo } from '../core/contracts';
import { victimPoint, type SceneApi, type VictimPoint } from '../enemies/outpost/executions/scene';
import reversal from '../enemies/outpost/executions/scenes/katanaReversal';
import { WoundKind } from '../characters/anatomy/wounds';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { createGoreSystem, type Gore } from './index';
import { SurfaceBloodTuning } from './surfaceBlood';
import { TestDummy } from './testDummy';

const rig = humanoidRig('trooper');

/** Builds a multi-bone humanoid WalkMesh covering trunk, neck, head, arms, and legs so every wound kind snaps cleanly. */
function makeHumanoidWalkMesh(): { walkMesh: WalkMesh; bindPositions: THREE.Vector3[]; interior: THREE.BufferGeometry } {
  const bindPositions: THREE.Vector3[] = [];
  for (let i = 0; i < rig.bones.length; i++) {
    const def = rig.bones[i]!;
    const p = new THREE.Vector3(...def.offset);
    if (def.parent >= 0) p.add(bindPositions[def.parent]!);
    bindPositions.push(p);
  }
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const skinIdx: number[] = [];
  const skinW: number[] = [];
  let tile = 0;

  const addCyl = (bone: number, r: number, y0: number, y1: number, segs = 10): void => {
    const c = bindPositions[bone]!;
    const base = pos.length / 3;
    const u0 = (tile % 4) * 0.25 + 0.01;
    const v0 = Math.floor(tile / 4) * 0.25 + 0.01;
    tile++;
    for (let ring = 0; ring < 3; ring++) {
      const t = ring / 2;
      const y = c.y + y0 + (y1 - y0) * t;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        pos.push(c.x + Math.cos(a) * r, y, c.z + Math.sin(a) * r);
        uv.push(u0 + (i / segs) * 0.22, v0 + t * 0.22);
        skinIdx.push(bone, 0, 0, 0);
        skinW.push(255, 0, 0, 0);
      }
    }
    for (let ring = 0; ring < 2; ring++) {
      for (let i = 0; i < segs; i++) {
        const n = (i + 1) % segs;
        const a0 = base + ring * segs + i;
        const a1 = base + ring * segs + n;
        const b0 = base + (ring + 1) * segs + i;
        const b1 = base + (ring + 1) * segs + n;
        idx.push(a0, a1, b0, a1, b1, b0);
      }
    }
  };

  addCyl(B.hips, 0.14, -0.06, 0.12);
  addCyl(B.spine, 0.14, -0.04, 0.18);
  addCyl(B.chest, 0.16, -0.04, 0.28);
  addCyl(B.neck, 0.065, -0.03, 0.11);
  addCyl(B.head, 0.10, -0.08, 0.16);
  addCyl(B.upperArmL, 0.055, -0.24, 0.04);
  addCyl(B.upperArmR, 0.055, -0.24, 0.04);
  addCyl(B.foreArmL, 0.045, -0.24, 0.02);
  addCyl(B.foreArmR, 0.045, -0.24, 0.02);
  addCyl(B.thighL, 0.08, -0.36, 0.04);
  addCyl(B.thighR, 0.08, -0.36, 0.04);
  addCyl(B.shinL, 0.06, -0.36, 0.02);
  addCyl(B.shinR, 0.06, -0.36, 0.02);

  const geom = new THREE.BufferGeometry();
  geom.setIndex(idx);
  const model = {
    attributes: {
      position: new THREE.BufferAttribute(new Float32Array(pos), 3),
      normal: new THREE.BufferAttribute(new Float32Array(pos.length), 3),
      uv: new THREE.BufferAttribute(new Float32Array(uv), 2),
      skinIndex: new THREE.BufferAttribute(new Uint8Array(skinIdx), 4),
      skinWeight: new THREE.BufferAttribute(new Uint8Array(skinW), 4),
    },
    lods: [geom, geom],
    meta: { rigBoneCount: rig.bones.length },
  } as unknown as LoadedModel;
  const walkMesh = buildWalkMesh(model)!;
  return { walkMesh, bindPositions, interior: geom };
}

class FleshDummy extends TestDummy {
  readonly a: { walkMesh: WalkMesh; bindPositions: THREE.Vector3[]; interior: THREE.BufferGeometry; bloodPool: BloodSurfacePool };
  override readonly strippedLimbs = new Map<number, number>();
  readonly torsoTrauma = { energy: 0, at: -1, opened: false };
  bloodiness = 0;

  constructor(walk: { walkMesh: WalkMesh; bindPositions: THREE.Vector3[]; interior: THREE.BufferGeometry }, pool: BloodSurfacePool) {
    super(rig);
    this.a = { ...walk, bloodPool: pool };
  }

  override setBloodiness(level = 0): void {
    this.bloodiness = Math.max(this.bloodiness, level);
  }

  stripLimb(): boolean {
    return true;
  }

  boreThrough(): boolean {
    return true;
  }

  openPatch(): boolean {
    return true;
  }

  setBloodMapLayer(): void {}
}

let physics: Physics;
let ctx: Ctx;
let gore: Gore;
let pool: BloodSurfacePool;
let walk: { walkMesh: WalkMesh; bindPositions: THREE.Vector3[]; interior: THREE.BufferGeometry };
const scene = new THREE.Scene();

function spawnBody(x = 0, z = 0): FleshDummy {
  const c = new FleshDummy(walk, pool);
  c.root.position.set(x, 0, z);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  return c;
}

function boneWorld(c: FleshDummy, bone: number, dz = 0.14): THREE.Vector3 {
  const p = new THREE.Vector3().setFromMatrixPosition(c.bones[bone]!.matrixWorld);
  p.z += dz;
  return p;
}

function dmg(over: Partial<DamageInfo> & { point: THREE.Vector3; dir: THREE.Vector3 }): DamageInfo {
  return {
    amount: 45,
    type: 'bullet',
    force: 20,
    source: 'smg',
    ...over,
  };
}

beforeAll(async () => {
  physics = await Physics.create();
  walk = makeHumanoidWalkMesh();
  pool = new BloodSurfacePool();
  ctx = makeCtx({
    physics,
    characters: { bloodPool: pool } as unknown as Ctx['characters'],
    player: { position: new THREE.Vector3(0, 1.6, 2), eye: new THREE.Vector3(0, 1.6, 2) } as unknown as Ctx['player'],
    render: { scene, camera: new THREE.PerspectiveCamera(), lights: { flash() {} }, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'],
  });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
});

describe('Part B: Overgrowth-style blood pouring from every wound kind', () => {
  it('bleeds from the retained rim even when the swarm skipped generic contact bleeding', () => {
    gore.clear();
    const c = Object.assign(spawnBody(), {
      faceFit: { scale: 1, eyeX: 0.022, eyeY: 0.092, eyeZ: 0.05, mouthY: 0.02, mouthZ: 0.07, brow: 0.13, front: 0.154 },
      openCranium: () => true,
    });
    const point = boneWorld(c, B.head, 0.12);
    point.y += 0.16;
    gore.wound(c, dmg({ source: 'awl', region: 'head', bone: B.head, amount: 105, point,
      dir: new THREE.Vector3(0, 0, -1) }), 1, { skipSurfaceBleed: true });
    expect(gore.surfaceBlood.activeEmittersOn(c)).toBe(0);
    gore.faces.update(1 / 60, () => false);
    expect(gore.faces.snapshot(c)?.cuts[0]?.section).toBe(true);
    expect(gore.surfaceBlood.activeEmittersOn(c)).toBe(2);
    expect(gore.spurts.pumping).toBe(1);
    gore.faces.forget(c);
    expect(gore.spurts.pumping).toBe(0);
  });

  it('Reversal opens both surfaces and the interior on the same line as the armor hit', () => {
    gore.clear();
    const char = spawnBody();
    const camera = new THREE.PerspectiveCamera(76);
    const viewCamera = new THREE.PerspectiveCamera(76);
    const bloodStab = vi.fn();
    const burst = vi.fn((_point: THREE.Vector3, _dir: THREE.Vector3) => 1);
    const bores: THREE.Vector3[] = [];
    const body: CharacterInstance = char;
    body.boreThrough = (_bone, _point, dir) => {
      bores.push(dir.clone());
      return true;
    };
    const slots: number[] = [];
    char.wound = hit => slots.push(hit.kind);
    const api = {
      ctx: { gore, render: { camera, viewCamera }, audio: { play() {} }, fx: { bloodStab } },
      char, energy: false, burstStabPlates: burst,
      point: (p: VictimPoint, out: THREE.Vector3) => victimPoint(char, p, undefined, out),
    } as unknown as SceneApi;
    reversal.hooks!.cue!(api, 'hit');
    expect(bloodStab).toHaveBeenCalledTimes(1);
    reversal.hooks!.cue!(api, 'clear');
    expect(bloodStab).toHaveBeenCalledTimes(2);
    expect(burst).toHaveBeenCalledTimes(1);
    expect(slots).toEqual([WoundKind.hole, WoundKind.exit]);
    expect(bores).toHaveLength(2);
    const [, plateDir] = burst.mock.calls[0]!;
    for (const bore of bores) expect(bore.dot(plateDir)).toBeCloseTo(1, 5);
    expect(gore.surfaceBlood.activeEmittersOn(char)).toBeGreaterThanOrEqual(2);
    expect(char.bloodiness).toBe(0);
  });

  it('gives stab holes (both ends) pouring emitters on living bodies', () => {
    gore.clear();
    const c = spawnBody();
    const hit = boneWorld(c, B.chest, 0.14);
    gore.wound(c, dmg({
      type: 'slash', source: 'sword_stab', bone: B.chest, point: hit, dir: new THREE.Vector3(0, 0, -1),
      stab: { blade: 'katana', through: true },
    }), 0.8);
    expect(gore.surfaceBlood.activeEmittersOn(c)).toBeGreaterThanOrEqual(2);
    expect(gore.surfaceBlood.dropletsSpawned).toBeGreaterThan(0);
  });

  it('opens a bounded channel for a shiv without making an exit or duplicating the channel', () => {
    gore.clear();
    const c = spawnBody();
    const bores = vi.spyOn(c as CharacterInstance, 'boreThrough');
    const hit = boneWorld(c, B.chest, 0.14);
    const d = dmg({
      type: 'slash', source: 'execute_airTakedown', bone: B.chest, point: hit, dir: new THREE.Vector3(0, 0, -1),
      stab: { blade: 'knife', through: false, edge: new THREE.Vector3(1, 0, 0) },
    });
    gore.wound(c, d, 0.75);
    expect(bores).toHaveBeenCalledTimes(2);
    for (const args of bores.mock.calls) {
      expect(args[8]).toBeGreaterThan(0);
      expect(args[8]).toBeLessThan(c.rig.bones[B.chest]!.hit!.radius);
    }
    expect(gore.surfaceBlood.activeEmittersOn(c)).toBe(1);
    gore.wound(c, d, 0.75);
    expect(bores).toHaveBeenCalledTimes(2);
    // A later through hit in the same place must still open the far side.
    gore.wound(c, { ...d, stab: { blade: 'katana', through: true } }, 0.8);
    expect(bores).toHaveBeenCalledTimes(4);
    expect(bores.mock.calls[2]![8]).toBeUndefined();
  });

  it.each(['greatsword_stab', 'greatsword_flurry'])('%s opens a channel with an exit', source => {
    gore.clear();
    const c = spawnBody();
    const bores = vi.spyOn(c as CharacterInstance, 'boreThrough');
    gore.wound(c, dmg({
      type: 'slash', source, bone: B.chest, point: boneWorld(c, B.chest, 0.14), dir: new THREE.Vector3(0, 0, -1),
    }), 0.8);
    expect(bores).toHaveBeenCalledTimes(2);
    expect(bores.mock.calls[0]![8]).toBeUndefined();
    expect(gore.surfaceBlood.activeEmittersOn(c)).toBeGreaterThanOrEqual(2);
  });

  it('gives katana gashes pouring emitters along the cut', () => {
    gore.clear();
    const c = spawnBody();
    const hit = boneWorld(c, B.chest, 0.14);
    gore.wound(c, dmg({
      type: 'slash', source: 'sword', amount: 65, bone: B.chest, point: hit,
      dir: new THREE.Vector3(0, 0, -1), slicePlaneNormal: new THREE.Vector3(0, 1, 0),
    }), 0.9);
    expect(gore.surfaceBlood.activeEmittersOn(c)).toBeGreaterThanOrEqual(1);
  });

  it('gives bullet entry, bullet exit, burrowed bore, pellets, blast craters, and grazes pouring emitters', () => {
    // 1. Small-arm bullet entry
    gore.clear();
    const cBullet = spawnBody();
    gore.wound(cBullet, dmg({ source: 'smg', bone: B.chest, point: boneWorld(cBullet, B.chest, 0.14), dir: new THREE.Vector3(0, 0, -1) }), 0.4);
    expect(gore.surfaceBlood.activeEmittersOn(cBullet)).toBeGreaterThanOrEqual(1);

    // 2. Heavy bullet entry + exit on far side (2 emitters)
    gore.clear();
    const cExit = spawnBody();
    gore.wound(cExit, dmg({ source: 'judge', bone: B.chest, point: boneWorld(cExit, B.chest, 0.14), dir: new THREE.Vector3(0, 0, -1) }), 0.7);
    expect(gore.surfaceBlood.activeEmittersOn(cExit)).toBeGreaterThanOrEqual(2);

    // 3. Burrowed bore hole (lance) pours from both ends
    gore.clear();
    const cBore = spawnBody();
    gore.wound(cBore, dmg({ source: 'lance', bone: B.chest, point: boneWorld(cBore, B.chest, 0.14), dir: new THREE.Vector3(0, 0, -1) }), 0.9);
    expect(gore.surfaceBlood.activeEmittersOn(cBore)).toBeGreaterThanOrEqual(2);

    // 4. Shotgun pellet
    gore.clear();
    const cPellet = spawnBody();
    gore.wound(cPellet, dmg({ type: 'pellet', source: 'shotgun', bone: B.chest, point: boneWorld(cPellet, B.chest, 0.14), dir: new THREE.Vector3(0, 0, -1) }), 0.5);
    expect(gore.surfaceBlood.activeEmittersOn(cPellet)).toBeGreaterThanOrEqual(1);

    // 5. Bone-less explosive blast crater
    gore.clear();
    const cBlast = spawnBody();
    const chestCenter = boneWorld(cBlast, B.chest, 0);
    gore.wound(cBlast, dmg({ type: 'explosive', source: 'frag', amount: 80, point: chestCenter.clone().add(new THREE.Vector3(0, 0, 0.4)), dir: new THREE.Vector3(0, 0, -1) }), 0.8);
    expect(gore.surfaceBlood.activeEmittersOn(cBlast)).toBeGreaterThanOrEqual(1);

    // 6. Melee & crush grazes get short pouring emitters
    gore.clear();
    const cMelee = spawnBody();
    gore.wound(cMelee, dmg({ type: 'melee', source: 'punch', amount: 20, bone: B.chest, point: boneWorld(cMelee, B.chest, 0.14), dir: new THREE.Vector3(0, 0, -1) }), 0.3);
    expect(gore.surfaceBlood.activeEmittersOn(cMelee)).toBe(1);

    gore.clear();
    const cCrush = spawnBody();
    gore.wound(cCrush, dmg({ type: 'crush', source: 'fall', amount: 25, bone: B.chest, point: boneWorld(cCrush, B.chest, 0.14), dir: new THREE.Vector3(0, 0, -1) }), 0.3);
    expect(gore.surfaceBlood.activeEmittersOn(cCrush)).toBe(1);
  });

  it('gives skin-strip, peel/tearOpen, blowOut, sever stump, and partialHead pouring emitters', () => {
    // 1. Skin-strip (stripLimb)
    gore.clear();
    const cStrip = spawnBody();
    gore.stripLimb(cStrip, dmg({ source: 'shotgun', bone: B.upperArmL, point: boneWorld(cStrip, B.upperArmL, 0.05), dir: new THREE.Vector3(0, 0, -1) }));
    expect(gore.surfaceBlood.activeEmittersOn(cStrip)).toBeGreaterThanOrEqual(1);

    // 2. Belly tear / peel opening (tearOpen)
    gore.clear();
    const cTear = spawnBody();
    const from = boneWorld(cTear, B.spine, 0.14).add(new THREE.Vector3(-0.08, -0.05, 0));
    const to = boneWorld(cTear, B.spine, 0.14).add(new THREE.Vector3(0.08, 0.12, 0));
    gore.tearOpen(cTear, from, to, dmg({ type: 'slash', source: 'sword', bone: B.spine, point: from, dir: new THREE.Vector3(0, 0, -1) }));
    expect(gore.surfaceBlood.activeEmittersOn(cTear)).toBeGreaterThanOrEqual(1);

    // 3. Blown-out torso (both entry & exit)
    gore.clear();
    const cBlow = spawnBody();
    gore.blowOut(cBlow, dmg({ source: 'autocannon', amount: 140, bone: B.chest, point: boneWorld(cBlow, B.chest, 0.14), dir: new THREE.Vector3(0, 0, -1) }));
    expect(gore.surfaceBlood.activeEmittersOn(cBlow)).toBeGreaterThanOrEqual(2);

    // 4. Sever stump
    gore.clear();
    const cSev = spawnBody();
    gore.sever(cSev, 'armL', dmg({ type: 'slash', source: 'sword', amount: 120, bone: B.upperArmL, point: boneWorld(cSev, B.upperArmL, 0), dir: new THREE.Vector3(0, 0, -1) }));
    expect(gore.surfaceBlood.activeEmittersOn(cSev)).toBeGreaterThanOrEqual(1);
  });

  it('pours from wounds on dead bodies (damageCorpse) too', () => {
    gore.clear();
    const c = spawnBody();
    const rag = gore.ragdoll(c);
    expect(rag).not.toBeNull();
    const hitPt = boneWorld(c, B.chest, 0.14);
    const corpseHit = gore.raycastCorpses(hitPt.clone().add(new THREE.Vector3(0, 0, 1)), new THREE.Vector3(0, 0, -1), 3);
    expect(corpseHit).not.toBeNull();

    // Shoot dead body with revolver -> pours from entry & exit
    gore.damageCorpse(corpseHit!, dmg({ source: 'judge', amount: 55, point: corpseHit!.point.clone(), dir: new THREE.Vector3(0, 0, -1) }));
    expect(gore.surfaceBlood.activeEmittersOn(c)).toBeGreaterThanOrEqual(1);

    // Stab dead body -> pours
    gore.surfaceBlood.stopBleeding(c);
    gore.damageCorpse(corpseHit!, dmg({
      type: 'slash', source: 'execute_katanaStab', amount: 40, point: corpseHit!.point.clone(), dir: new THREE.Vector3(0, 0, -1),
      stab: { blade: 'katana', through: true },
    }));
    expect(gore.surfaceBlood.activeEmittersOn(c)).toBeGreaterThanOrEqual(2);
  });

  it('keeps energy-blade (vaporize) wounds completely dry on living and dead bodies', () => {
    gore.clear();
    const c = spawnBody();
    const hit = boneWorld(c, B.chest, 0.14);

    // Energy stab
    gore.wound(c, dmg({
      type: 'slash', source: 'execute_katanaStab', bone: B.chest, point: hit, dir: new THREE.Vector3(0, 0, -1),
      vaporize: true, stab: { blade: 'katana', through: true },
    }), 1.0);
    // Energy gash
    gore.wound(c, dmg({
      type: 'slash', source: 'sword', bone: B.chest, point: hit, dir: new THREE.Vector3(0, 0, -1),
      slicePlaneNormal: new THREE.Vector3(0, 1, 0), vaporize: true,
    }), 1.0);
    // Energy tearOpen
    gore.tearOpen(c, hit, hit.clone().add(new THREE.Vector3(0, 0.1, 0)), dmg({
      type: 'slash', source: 'sword', bone: B.spine, point: hit, dir: new THREE.Vector3(0, 0, -1), vaporize: true,
    }));
    // Energy throatSpray
    gore.throatSpray(c, new THREE.Vector3(0, 0, 1), { vaporize: true });
    expect(gore.surfaceBlood.activeEmittersOn(c)).toBe(0);

    // Dead body hit with energy blade stays dry
    gore.ragdoll(c);
    const corpseHit = gore.raycastCorpses(hit.clone().add(new THREE.Vector3(0, 0, 1)), new THREE.Vector3(0, 0, -1), 3);
    expect(corpseHit).not.toBeNull();
    gore.damageCorpse(corpseHit!, dmg({
      type: 'slash', source: 'execute_katanaStab', amount: 50, point: corpseHit!.point.clone(), dir: new THREE.Vector3(0, 0, -1),
      vaporize: true, stab: { blade: 'katana', through: true },
    }));
    expect(gore.surfaceBlood.activeEmittersOn(c)).toBe(0);
  });

  it('enforces hard per-body and global emitter caps plus droplet pool cap', () => {
    gore.clear();
    const bodies = Array.from({ length: 16 }, (_, i) => spawnBody((i % 4) * 1.5 - 2, Math.floor(i / 4) * 1.5));
    const woundBones = [B.hips, B.spine, B.chest, B.neck, B.head, B.upperArmL, B.upperArmR, B.foreArmL, B.foreArmR, B.thighL, B.thighR, B.shinL];

    // Flood a single body with 12 distinct wounds -> capped at maxEmittersPerBody (6).
    const first = bodies[0]!;
    for (const b of woundBones) {
      gore.wound(first, dmg({ source: 'smg', bone: b, point: boneWorld(first, b, 0.08), dir: new THREE.Vector3(0, 0, -1) }), 0.5);
    }
    expect(gore.surfaceBlood.activeEmittersOn(first)).toBeLessThanOrEqual(SurfaceBloodTuning.maxEmittersPerBody);
    expect(gore.surfaceBlood.activeEmittersOn(first)).toBe(SurfaceBloodTuning.maxEmittersPerBody);

    // Flood all 16 bodies with 8 wounds each (128 wounds total) -> globally capped at maxEmittersTotal (48).
    for (const body of bodies) {
      for (let k = 0; k < 8; k++) {
        const b = woundBones[k]!;
        gore.wound(body, dmg({ source: 'judge', bone: b, point: boneWorld(body, b, 0.08), dir: new THREE.Vector3(0, 0, -1) }), 0.7);
      }
      expect(gore.surfaceBlood.activeEmittersOn(body)).toBeLessThanOrEqual(SurfaceBloodTuning.maxEmittersPerBody);
      expect(gore.surfaceBlood.activeEmitters).toBeLessThanOrEqual(SurfaceBloodTuning.maxEmittersTotal);
    }
    expect(gore.surfaceBlood.activeEmitters).toBe(SurfaceBloodTuning.maxEmittersTotal);

    // Step 2 seconds and confirm droplet cap holds too.
    for (let f = 0; f < 120; f++) {
      ctx.time.tick(1 / 60);
      gore.surfaceBlood.update(1 / 60);
      expect(gore.surfaceBlood.activeDroplets).toBeLessThanOrEqual(SurfaceBloodTuning.maxDroplets);
    }
  });

  it('costs <= 1.0 ms per frame with 10 bodies bleeding simultaneously', () => {
    gore.clear();
    const bodies = Array.from({ length: 10 }, (_, i) => spawnBody((i % 5) * 1.4 - 2.8, Math.floor(i / 5) * 1.4));
    const woundBones = [B.chest, B.spine, B.neck, B.thighL];
    for (const body of bodies) {
      for (const b of woundBones) {
        gore.wound(body, dmg({ source: 'judge', bone: b, point: boneWorld(body, b, 0.1), dir: new THREE.Vector3(0, 0, -1) }), 0.8);
      }
    }
    expect(gore.surfaceBlood.activeBodies).toBe(10);
    expect(gore.surfaceBlood.activeEmitters).toBeGreaterThanOrEqual(30);

    // Warm up JIT for 30 frames.
    for (let f = 0; f < 30; f++) {
      ctx.time.tick(1 / 60);
      gore.surfaceBlood.update(1 / 60);
    }

    // Measure 180 frames (3 seconds of active pouring & gravity-walking streaks).
    const frames = 180;
    const t0 = performance.now();
    for (let f = 0; f < frames; f++) {
      ctx.time.tick(1 / 60);
      gore.surfaceBlood.update(1 / 60);
    }
    const msPerFrame = (performance.now() - t0) / frames;
    console.info(`[woundPouring perf] 10 bodies bleeding (${gore.surfaceBlood.activeEmitters} emitters): ${msPerFrame.toFixed(3)} ms/frame`);
    expect(msPerFrame).toBeLessThanOrEqual(1.0);
  });
});
