/**
 * End-to-end verification of armour plate & helmet bursts in katana executions on real Rapier physics, real Gore/SliceField,
 * real EnemyManager/DamageModel/PlateDebris, and real scene KillSpecs:
 * 1. katanaRise & katanaSpin: crossed plates/helmets stay seated during hold and burst within 1 frame of parting; uncrossed stay on.
 * 2. katanaCuts: zero bursts during the 6 cuts or hold; crossed plates burst at parting; uncrossed helmet stays visibly on its piece.
 * 3. katanaDraw: crossed plates wait until parting, then burst; uncrossed stay on.
 * 4. katanaSkewer (peel): crossed plates above the waist hinge burst on the upward rip's peel release; uncrossed stay on.
 * 5. Energy blade (`vaporize: true`): crossed plates burst with energy sparks/embers/ring/flash; uncrossed plates sear with the burning half.
 * 6. Blade-line API (`burstPlatesAlong`, for katanaStab): immediately bursts only plates pierced by the blade segment.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { archetypeById, rigFor } from '../../../characters/archetypes';
import { HumanoidBone as B } from '../../../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo } from '../../../core/contracts';
import type { EnemyId } from '../../../core/gameplay';
import { createGoreSystem, type Gore } from '../../../gore';
import { ARMOUR_CUT, armourCutPlanes, type ArmourPiece } from '../../../gore/armourCut';
import { peelFrame } from '../../../gore/peelBuild';
import { SliceTuning, type Half } from '../../../gore/sliced';
import { TestDummy } from '../../../gore/testDummy';
import { Physics } from '../../../physics/Physics';
import { makeCtx } from '../../../sandbox/harness';
import { EnemyManager } from '../../EnemyManager';
import { ARMOUR } from '../../wounds/armour';
import { bodyDir, victimPoint, type KillSpec, type SlicePlane } from './scene';
import katanaRise from './scenes/katanaRise';
import katanaSpin from './scenes/katanaSpin';
import { KILL_STAND as CUTS_KILL_STAND, PLANE_A, PLANE_B, PLANE_C, PLANE_D } from './scenes/katanaCuts';
import katanaDraw from './scenes/katanaDraw';
import katanaSkewer from './scenes/katanaSkewer';

/** Closed, welded humanoid body mesh matching a standing character's bounds so real SliceField cuts succeed cleanly. */
class ArmouredDummy extends TestDummy {
  override readonly archetype: EnemyId;
  constructor(id: EnemyId) {
    const arch = archetypeById(id);
    super(rigFor(arch));
    this.archetype = id;
  }
  override bakePose(): THREE.BufferGeometry {
    this.root.updateMatrixWorld(true);
    const h = this.rig.height;
    const r = 0.22 * (h / 1.85);
    const g = mergeVertices(new THREE.CapsuleGeometry(r, Math.max(0.5, h - 2 * r), 8, 24).deleteAttribute('uv'));
    g.translate(this.root.position.x, h * 0.5, this.root.position.z);
    return g;
  }
  override attachProp(bone: number, prop: THREE.Object3D): void {
    this.bones[bone]!.add(prop);
  }
}

interface FxLog {
  sparks: { color: THREE.ColorRepresentation | undefined; count: number }[];
  rings: { color: THREE.ColorRepresentation; size: number | undefined }[];
  embers: { count: number }[];
  flashes: { color: THREE.ColorRepresentation }[];
  sounds: string[];
}

let physics: Physics;

beforeAll(async () => {
  physics = await Physics.create();
});

afterAll(() => {
  physics.world.free();
});

function buildRig(id: EnemyId = 'brute', fitOutpostArmour = false) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100);
  camera.position.set(2.5, 1.4, 0);
  camera.lookAt(0, 1.1, 0);

  const fxLog: FxLog = { sparks: [], rings: [], embers: [], flashes: [], sounds: [] };
  const player = {
    position: new THREE.Vector3(0, 0, 2),
    eye: new THREE.Vector3(0, 1.6, 2),
    velocity: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, -1),
    grounded: true,
    alive: true,
    sliding: false,
    wallRunning: false,
    speed: 0,
  };

  let gore!: Gore;
  const ctx: Ctx = makeCtx({
    physics,
    render: {
      scene,
      camera,
      materials: { patch: <T extends THREE.Material>(m: T): T => m },
      lights: { flash: (_p: THREE.Vector3, color: THREE.ColorRepresentation) => { fxLog.flashes.push({ color }); } },
      // Simulate real propBatcher moving plates off layer 0 so tests prove clones restore layer 0.
      registerBatchedProp: (m: THREE.Object3D) => { m.layers.set(2); },
    } as unknown as Ctx['render'],
    player: player as unknown as Ctx['player'],
    characters: {
      spawn: (kind: EnemyId) => {
        const d = new ArmouredDummy(kind);
        // Simulate worn trooper helmet prop on head socket (`fitPlates` locates it via `getObjectByName('trooperHelmet')`).
        if (kind === 'trooper') {
          const geo = new THREE.SphereGeometry(0.14, 10, 8);
          geo.translate(0, 0.16, 0);
          const helm = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x334455 }));
          helm.name = 'trooperHelmet';
          helm.layers.set(2);
          d.bones[B.head]!.add(helm);
        }
        scene.add(d.root);
        d.root.updateMatrixWorld(true);
        return d as unknown as CharacterInstance;
      },
    } as unknown as Ctx['characters'],
    fx: {
      sparks: (_p: THREE.Vector3, _d: THREE.Vector3, count: number, color?: THREE.ColorRepresentation) => {
        fxLog.sparks.push({ color, count });
      },
      ring: (_p: THREE.Vector3, _d: THREE.Vector3, color: THREE.ColorRepresentation, size?: number) => {
        fxLog.rings.push({ color, size });
      },
      embers: (_p: THREE.Vector3, count: number) => {
        fxLog.embers.push({ count });
      },
      bloodJet: vi.fn(),
      bloodHit: vi.fn(),
      bloodMist: vi.fn(),
      bloodPuff: vi.fn(),
      bloodSpray: vi.fn(),
      bloodDrip: vi.fn(),
      gibTrail: vi.fn(),
      headBurst: vi.fn(),
      gibBurst: vi.fn(),
      impact: vi.fn(),
      smoke: vi.fn(),
      chips: vi.fn(),
      dust: vi.fn(),
      slash: vi.fn(),
      attachEmitter: () => ({ stop: () => {}, alive: false }),
      clear: vi.fn(),
    } as unknown as Ctx['fx'],
    audio: {
      play: (sound: string) => { fxLog.sounds.push(sound); },
      playOneOf: vi.fn(),
      startLoop: () => ({ alive: false, setVolume: vi.fn(), setPitch: vi.fn(), setPosition: vi.fn(), stop: vi.fn() }),
      layer: vi.fn(),
      duck: vi.fn(),
      has: () => true,
    } as unknown as Ctx['audio'],
  });
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  gore = createGoreSystem(ctx);
  (ctx as { gore: Ctx['gore'] }).gore = gore;

  const manager = new EnemyManager(ctx);
  const e = manager.spawn(id, new THREE.Vector3(0, 0, 0))!;
  if (fitOutpostArmour && id === 'trooper') manager.fitPlates(e, ARMOUR.rifle);
  e.yaw = 0;
  e.char.root.position.set(0, 0, 0);
  e.char.root.rotation.set(0, 0, 0);
  e.char.root.updateMatrixWorld(true);

  const step = (dt = 1 / 60): void => {
    ctx.time.tick(dt);
    physics.step(ctx.time.dt);
    gore.update();
    manager.debris.update(ctx.time.dt);
  };

  const halves = (): Half[] => (gore.sliced as unknown as { halves: Half[] }).halves;
  const attachedPlates = () => halves().flatMap(h => h.plates ?? []);
  const pendingBursts = () => halves().flatMap(h => h.plateBursts ?? []);
  const clear = () => {
    gore.clear();
    manager.debris.clear();
  };

  return { ctx, gore, manager, e, fxLog, step, halves, attachedPlates, pendingBursts, clear };
}

/** Converts a scene `SlicePlane` to world coordinates on `e` just like `Executions.planeOf`. */
function worldPlane(e: ReturnType<typeof buildRig>['e'], pl: SlicePlane): { point: THREE.Vector3; normal: THREE.Vector3 } {
  const point = victimPoint(e.char, pl.at, pl.off, new THREE.Vector3());
  const normal = bodyDir(e.yaw, pl.normal, new THREE.Vector3()).normalize();
  return { point, normal };
}

/** Computes the exact expected crossed plate mask on `e` for a scene's `KillSpec`. */
function expectedCrossedMask(e: ReturnType<typeof buildRig>['e'], spec: KillSpec): number {
  e.char.root.updateMatrixWorld(true);
  const pieces: (ArmourPiece | null)[] = e.plates.map(p => {
    if (!p.mesh.geometry.boundingBox) p.mesh.geometry.computeBoundingBox();
    p.mesh.updateWorldMatrix(true, false);
    return { bone: p.spec.bone, matrixWorld: p.mesh.matrixWorld.clone(), box: p.mesh.geometry.boundingBox!.clone() };
  });
  const first = worldPlane(e, spec.slice!);
  const planes = [first, ...(spec.more ?? []).map(pl => worldPlane(e, pl))];
  let above: { point: THREE.Vector3; normal: THREE.Vector3 } | undefined;
  if (spec.hinge) {
    const h = spec.hinge === true ? {} : spec.hinge;
    const at = h.at ? victimPoint(e.char, h.at, undefined, new THREE.Vector3()) : null;
    const pf = peelFrame(e.char, first.point, first.normal, at);
    if (pf) above = { point: pf.centre, normal: pf.up };
  }
  return armourCutPlanes(pieces, planes, ARMOUR_CUT.inset, above);
}

/** Executes a scene's `KillSpec` through `DamageModel.kill` exactly as `Executions.kill` builds it. */
function runExecKill(
  rig: ReturnType<typeof buildRig>,
  sceneId: string,
  spec: KillSpec,
  energy = false,
): { crossedCount: number; uncrossedCount: number; hold: number; mask: number } {
  const { e, manager } = rig;
  const mask = expectedCrossedMask(e, spec);
  let crossedCount = 0;
  for (let i = 0; i < e.plates.length; i++) if (mask & (1 << i)) crossedCount++;
  const uncrossedCount = e.plates.length - crossedCount;

  const first = worldPlane(e, spec.slice!);
  const dir = bodyDir(e.yaw, spec.dir, new THREE.Vector3()).normalize();
  const d: DamageInfo = {
    amount: e.health + e.armor + spec.over,
    type: spec.type,
    point: first.point.clone(),
    dir,
    force: spec.force,
    source: `execute_${sceneId}`,
    region: spec.region,
    slicePlaneNormal: first.normal.clone(),
    vaporize: energy || undefined,
  };
  if (spec.more || spec.hold !== undefined || spec.part !== undefined || spec.slide !== undefined || spec.hinge || spec.reveal) {
    const opts: NonNullable<DamageInfo['sliceOpts']> = {};
    if (spec.more) opts.more = spec.more.map(pl => worldPlane(e, pl));
    if (spec.hold !== undefined) opts.hold = spec.hold;
    if (spec.part !== undefined) opts.part = spec.part;
    if (spec.slide !== undefined) opts.slide = spec.slide;
    if (spec.hinge) {
      const h = spec.hinge === true ? {} : spec.hinge;
      opts.hinge = {
        angle: h.angle,
        spin: h.spin,
        at: h.at ? victimPoint(e.char, h.at, undefined, new THREE.Vector3()) : undefined,
      };
    }
    if (spec.reveal) opts.reveal = true;
    d.sliceOpts = opts;
  }

  manager.model.kill(e, d, spec.region, null);
  expect(manager.debris.activeCount).toBe(0); // Never burst synchronously before hold release.

  return { crossedCount, uncrossedCount, hold: spec.hold ?? SliceTuning.holdSeconds, mask };
}

function countBits(mask: number): number {
  let c = 0;
  for (let m = mask; m !== 0; m &= m - 1) c++;
  return c;
}

describe('katana execution plate bursts (scenes 1-4, energy blade, blade-line API)', () => {
  const DT = 1 / 60;

  it.each([
    ['katanaRise', katanaRise.kill!],
    ['katanaSpin', katanaSpin.kill!],
    ['katanaCuts', CUTS_KILL_STAND],
    ['katanaDraw', katanaDraw.kill!],
    ['katanaSkewer', katanaSkewer.kill!],
  ] as const)('%s on armoured brute: crossed plates stay on during hold, burst within 1 frame of parting, uncrossed stay on', (id, spec) => {
    const rig = buildRig('brute');
    try {
      // Brute wears 6 plates: front chest, back chest/abdomen, front abdomen, armL, armR, head helmet.
      expect(rig.e.plates.length).toBe(6);

      // For katanaCuts, simulate the pre-kill cutLine strokes: none should burst any plate.
      if (id === 'katanaCuts') {
        for (const pl of [PLANE_A, PLANE_B, PLANE_C, PLANE_D]) {
          const wp = worldPlane(rig.e, pl);
          rig.gore.cutLine(rig.e.char, wp.point, wp.normal, false);
        }
        expect(rig.manager.debris.activeCount).toBe(0);
        expect(rig.fxLog.sounds.filter(s => s === 'armor_plate_off').length).toBe(0);
      }

      const launchSpy = vi.spyOn(rig.manager.debris, 'launch');
      const { crossedCount, uncrossedCount, hold } = runExecKill(rig, id, spec, false);
      expect(crossedCount).toBeGreaterThan(0);

      // Immediately after KILL (before hold elapses): crossed plates are seated visibly on layer 0, zero bursts yet.
      expect(rig.pendingBursts().length).toBe(crossedCount);
      for (const pb of rig.pendingBursts()) {
        expect(pb.mesh.visible).toBe(true);
        expect(pb.mesh.layers.mask).toBe(1);
      }
      expect(rig.attachedPlates().length).toBe(uncrossedCount);
      for (const ap of rig.attachedPlates()) {
        expect(ap.mesh.visible).toBe(true);
        expect(ap.mesh.layers.mask).toBe(1);
      }

      // Advance right up to 1 frame BEFORE parting: still zero plate bursts!
      const killAt = rig.ctx.time.elapsed;
      const partAt = killAt + hold;
      while (rig.ctx.time.elapsed + DT < partAt - 1e-4) {
        rig.step(DT);
      }
      expect(launchSpy).toHaveBeenCalledTimes(0);
      expect(rig.manager.debris.activeCount).toBe(0);
      expect(rig.fxLog.sounds.filter(s => s === 'armor_plate_off').length).toBe(0);

      // Advance across parting (within 1 frame of `partAt`): EVERY crossed plate bursts with shards + sparks + ring + sound!
      let burstAt = -1;
      for (let f = 0; f < 3 && launchSpy.mock.calls.length === 0; f++) {
        rig.step(DT);
        if (launchSpy.mock.calls.length > 0) burstAt = rig.ctx.time.elapsed;
      }
      expect(burstAt).toBeGreaterThanOrEqual(partAt - 1e-5);
      expect(burstAt - partAt).toBeLessThanOrEqual(DT + 1e-5);
      expect(launchSpy).toHaveBeenCalledTimes(crossedCount);
      expect(rig.manager.debris.activeCount).toBeGreaterThanOrEqual(crossedCount * 2); // 2-4 shards per plate
      expect(rig.fxLog.sounds.filter(s => s === 'armor_plate_off').length).toBe(crossedCount);
      expect(rig.fxLog.rings.length).toBeGreaterThanOrEqual(crossedCount);
      expect(rig.fxLog.sparks.length).toBeGreaterThanOrEqual(crossedCount);
      expect(rig.pendingBursts().length).toBe(0);

      // Uncrossed plates remain visibly attached on their owning halves (not hidden, not vanished).
      expect(rig.attachedPlates().length).toBe(uncrossedCount);
      for (const ap of rig.attachedPlates()) {
        expect(ap.mesh.visible).toBe(true);
        expect(ap.mesh.parent).not.toBeNull();
      }
    } finally {
      rig.clear();
    }
  });

  it('katanaCuts on helmeted trooper: chest carrier bursts at parting while uncrossed worn helmet stays visibly on the head piece', () => {
    const rig = buildRig('trooper', true);
    try {
      expect(rig.e.plates.length).toBe(2); // CARRIER (chest) + worn HELMET (head)
      const { crossedCount, uncrossedCount, hold, mask } = runExecKill(rig, 'katanaCuts', CUTS_KILL_STAND, false);
      // Chest carrier (bit 0) is crossed by diagonal sternum planes; worn helmet (bit 1) is NOT crossed.
      expect(mask & 1).toBe(1);
      expect(mask & 2).toBe(0);
      expect(crossedCount).toBe(1);
      expect(uncrossedCount).toBe(1);

      const partAt = rig.ctx.time.elapsed + hold;
      while (rig.ctx.time.elapsed < partAt + DT) rig.step(DT);

      expect(rig.fxLog.sounds.filter(s => s === 'armor_plate_off').length).toBe(1);
      expect(rig.manager.debris.activeCount).toBeGreaterThanOrEqual(2);
      // Worn helmet stays visibly attached on layer 0 on the head piece!
      const kept = rig.attachedPlates();
      expect(kept.length).toBe(1);
      expect(kept[0]!.bone).toBe(B.head);
      expect(kept[0]!.mesh.visible).toBe(true);
      expect(kept[0]!.mesh.layers.mask).toBe(1);
      expect(kept[0]!.mesh.parent).not.toBeNull();
    } finally {
      rig.clear();
    }
  });

  it('katanaRise with a plane through the helmet bursts the helmet itself at parting', () => {
    const rig = buildRig('brute');
    try {
      // Steep plane through sternum and head (normal [1, 0, 0] splits front chest, back chest, abdomen, AND head helmet).
      const headSplit: KillSpec = {
        ...katanaRise.kill!,
        slice: { at: 'sternum', normal: [1, 0, 0] },
      };
      const { mask, hold } = runExecKill(rig, 'katanaRise', headSplit, false);
      // Brute helmet is plate index 5 (`regions: ['head']`).
      expect(mask & (1 << 5)).toBe(1 << 5);
      const launchSpy = vi.spyOn(rig.manager.debris, 'launch');
      const partAt = rig.ctx.time.elapsed + hold;
      while (rig.ctx.time.elapsed < partAt + DT) rig.step(DT);
      expect(launchSpy).toHaveBeenCalledTimes(countBits(mask));
      expect(launchSpy.mock.calls.some(([p]) => p.spec.regions.includes('head'))).toBe(true);
    } finally {
      rig.clear();
    }
  });

  it('energy blade (vaporize): crossed plates burst with cyan/molten sparks & embers at parting; uncrossed plates sear with the burning half', () => {
    const rig = buildRig('brute');
    try {
      const { crossedCount, uncrossedCount, hold } = runExecKill(rig, 'katanaRise', katanaRise.kill!, true);
      expect(crossedCount).toBeGreaterThan(0);
      expect(uncrossedCount).toBeGreaterThan(0);

      // Halves are burning (`vapor >= 0`, `sear !== null`), and uncrossed plates got cloned sear materials.
      expect(rig.halves().every(h => h.vapor >= 0 && h.sear !== null)).toBe(true);
      for (const ap of rig.attachedPlates()) {
        expect(ap.searMats).not.toBeNull();
        expect(ap.searMats!.length).toBeGreaterThan(0);
      }

      const partAt = rig.ctx.time.elapsed + hold;
      while (rig.ctx.time.elapsed < partAt + DT) rig.step(DT);

      // Energy blade burst emits cyan sparks (0x9fe0ff), orange molten sparks (0xffa050), embers, cyan ring, and flash.
      expect(rig.fxLog.sparks.some(s => s.color === 0x9fe0ff)).toBe(true);
      expect(rig.fxLog.sparks.some(s => s.color === 0xffa050)).toBe(true);
      expect(rig.fxLog.embers.length).toBeGreaterThanOrEqual(crossedCount);
      expect(rig.fxLog.rings.some(r => r.color === 0x9fe0ff)).toBe(true);
      expect(rig.fxLog.flashes.some(f => f.color === 0x9fe0ff)).toBe(true);
      expect(rig.fxLog.sounds.filter(s => s === 'armor_plate_off').length).toBe(crossedCount);
    } finally {
      rig.clear();
    }
  });

  it('burstPlatesAlong (katanaStab callable): bursts only plates pierced by the blade line immediately', () => {
    const rig = buildRig('brute');
    try {
      // Thrust straight through front chest plate (plate 0) and back chest plate (plate 1), missing helmet (plate 5).
      const front = new THREE.Vector3();
      rig.e.plates[0]!.mesh.updateWorldMatrix(true, false);
      rig.e.plates[0]!.mesh.getWorldPosition(front);
      const from = front.clone().add(new THREE.Vector3(0, 0, 0.3));
      const to = front.clone().add(new THREE.Vector3(0, 0, -0.9));

      const burstCount = rig.manager.model.burstPlatesAlong(rig.e, from, to, new THREE.Vector3(0, 0, -1), false);
      expect(burstCount).toBe(2); // front chest + back chest
      expect(rig.e.plates[0]!.hp).toBe(0);
      expect(rig.e.plates[1]!.hp).toBe(0);
      expect(rig.e.plates[5]!.hp).toBeGreaterThan(0); // helmet untouched!
      expect(rig.e.plates[5]!.mesh.visible).toBe(true);
      expect(rig.manager.debris.activeCount).toBeGreaterThanOrEqual(4);
      expect(rig.fxLog.sounds.filter(s => s === 'armor_plate_off').length).toBe(2);

      // Calling again with the same line bursts nothing (already broken).
      expect(rig.manager.model.burstPlatesAlong(rig.e, from, to)).toBe(0);
    } finally {
      rig.clear();
    }
  });

  it('leaves the opposite plate on a short entry and skips empty corners of the mesh bounds', () => {
    const rig = buildRig('brute');
    try {
      const front = rig.e.plates[0]!.mesh;
      front.geometry = new THREE.SphereGeometry(0.1, 24, 16);
      front.updateWorldMatrix(true, false);
      const stab = (x: number, y: number) => rig.manager.model.burstPlatesAlong(rig.e,
        front.localToWorld(new THREE.Vector3(x, y, 0.16)), front.localToWorld(new THREE.Vector3(x, y, 0)));
      expect(stab(0.08, 0.08)).toBe(0);
      expect(stab(0, 0)).toBe(1);
      expect(rig.e.plates[0]!.hp).toBe(0);
      expect(rig.e.plates[1]!.hp).toBeGreaterThan(0);
    } finally {
      rig.clear();
    }
  });

  it.each(['sword_stab', 'greatsword_flurry'])('%s reports only the two crossed plates', source => {
    const rig = buildRig('brute');
    try {
      const point = rig.e.plates[0]!.mesh.getWorldPosition(new THREE.Vector3());
      const dir = new THREE.Vector3(0, 0, -1);
      const masks: number[] = [];
      rig.ctx.events.on('enemy:armourCut', ev => masks.push(ev.plates));
      const d: DamageInfo = { amount: 1, force: 0, type: 'slash', source, point, dir, bone: B.chest, region: 'chest', pierces: true, armorPiercing: true };
      expect(rig.manager.applyDamage(rig.e, d).armour).toBe('broken');
      expect(masks).toEqual([3]);
      expect(rig.e.plates[5]!.hp).toBeGreaterThan(0);
    } finally {
      rig.clear();
    }
  });

  it('fight katana kills stay unchanged: burst immediately and emit enemy:armourCut for co-op', () => {
    const rig = buildRig('brute');
    try {
      const cutEvents: number[] = [];
      rig.ctx.events.on('enemy:armourCut', ev => cutEvents.push(ev.plates));
      const chest = victimPoint(rig.e.char, 'sternum', undefined, new THREE.Vector3());
      const d: DamageInfo = {
        amount: 999,
        type: 'slash',
        point: chest,
        dir: new THREE.Vector3(1, 0, 0),
        force: 30,
        source: 'sword',
        region: 'chest',
        slicePlaneNormal: new THREE.Vector3(0, 1, 0),
      };
      rig.manager.model.kill(rig.e, d, 'chest', null);
      expect(cutEvents.length).toBe(1);
      expect(cutEvents[0]).toBeGreaterThan(0);
      expect(rig.manager.debris.activeCount).toBeGreaterThan(0);
    } finally {
      rig.clear();
    }
  });
});
