import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { buildWalkMesh, type WalkMesh } from '../characters/anatomy/bloodSurface';
import { WoundKind } from '../characters/anatomy/wounds';
import type { LoadedModel } from '../characters/model';
import { HumanoidBone as H, humanoidRig } from '../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo, WoundHit } from '../core/contracts';
import { plateGeometry, type PlateSpec } from '../enemies/armor';
import { HELMET } from '../enemies/wounds/armour';
import { bodyDir, victimPoint, type Cue, type SceneApi } from '../enemies/outpost/executions/scene';
import claymoreStake from '../enemies/outpost/executions/scenes/claymoreStake';
import floorKnife, { STAB_OFF as FLOOR_KNIFE_OFF } from '../enemies/outpost/executions/scenes/floorKnife';
import katanaSkewer from '../enemies/outpost/executions/scenes/katanaSkewer';
import katanaStab from '../enemies/outpost/executions/scenes/katanaStab';
import knife, { STAB_OFF as KNIFE_OFF } from '../enemies/outpost/executions/scenes/knife';
import takedownStab, { STAB_OFF as TAKEDOWN_STAB_OFF } from '../enemies/outpost/executions/scenes/takedownStab';
import { armourStab, type ArmourPiece } from './armourCut';
import { STAB_BLADES, STAB_HOLE, STAB_KNIFE, alignStabFrame, snapStabToSkin } from './stabHole';
import { TestDummy } from './testDummy';
import { WoundPlanner } from './wounds';

interface RecordedHit {
  kind: number;
  bone: number;
  point: THREE.Vector3;
  dir: THREE.Vector3;
  radius: number;
  depth: number;
  ragged: number;
  length: number;
  along?: THREE.Vector3;
}

/** Builds a small cylinder WalkMesh in bind space around chest, neck, and head so `snapStabToSkin` snaps onto real skin. */
function makeTorsoHeadWalkMesh(rig: ReturnType<typeof humanoidRig>): { walkMesh: WalkMesh; bindPositions: THREE.Vector3[] } {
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
  const addCyl = (bone: number, r: number, y0: number, y1: number, segs = 12): void => {
    const c = bindPositions[bone]!;
    const base = pos.length / 3;
    for (let ring = 0; ring < 2; ring++) {
      const y = c.y + (ring === 0 ? y0 : y1);
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        pos.push(c.x + Math.cos(a) * r, y, c.z + Math.sin(a) * r);
        uv.push(i / segs, ring);
        skinIdx.push(bone, 0, 0, 0);
        skinW.push(255, 0, 0, 0);
      }
    }
    for (let i = 0; i < segs; i++) {
      const n = (i + 1) % segs;
      const a0 = base + i, a1 = base + n, b0 = base + segs + i, b1 = base + segs + n;
      idx.push(a0, a1, b0, a1, b1, b0);
    }
  };
  addCyl(H.chest, 0.14, -0.05, 0.28);
  addCyl(H.neck, 0.065, -0.04, 0.12);
  addCyl(H.head, 0.10, -0.12, 0.14);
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
  return { walkMesh: buildWalkMesh(model)!, bindPositions };
}

class StabDummy extends TestDummy {
  readonly hits: RecordedHit[] = [];
  readonly bores: { bone: number; point: THREE.Vector3; dir: THREE.Vector3; radius: number }[] = [];
  readonly a: { walkMesh: WalkMesh; bindPositions: THREE.Vector3[] };

  constructor() {
    const rig = humanoidRig('trooper');
    super(rig);
    this.a = makeTorsoHeadWalkMesh(rig);
    this.root.updateMatrixWorld(true);
  }

  override wound(hit: WoundHit): void {
    this.hits.push({
      kind: hit.kind,
      bone: hit.bone,
      point: hit.point.clone(),
      dir: hit.dir.clone(),
      radius: hit.radius,
      depth: hit.depth,
      ragged: hit.ragged,
      length: hit.length ?? 0,
      along: hit.along?.clone(),
    });
  }

  boreThrough(bone: number, point: THREE.Vector3, dir: THREE.Vector3, radius: number): boolean {
    this.bores.push({ bone, point: point.clone(), dir: dir.clone(), radius });
    return true;
  }
}

const dummyCtx = {
  player: { eye: new THREE.Vector3(0, 1.6, 2) },
  fx: { bloodHit() {}, sparks() {}, embers() {}, bloodJet() {}, bloodDrip() {} },
  audio: { play() {} },
} as unknown as Ctx;

function runMarkCue(
  char: StabDummy,
  planner: WoundPlanner,
  c: Extract<Cue, { mark: unknown }>,
  yaw = 0,
): THREE.Vector3 {
  const entry = new THREE.Vector3();
  if (c.entry) victimPoint(char, c.entry.at, c.entry.off, entry);
  else victimPoint(char, c.mark, undefined, entry);
  const dir = c.dir ? bodyDir(yaw, c.dir, new THREE.Vector3()).normalize() : new THREE.Vector3(0, 0, -1);
  const edge = c.stab?.edge ? bodyDir(yaw, c.stab.edge, new THREE.Vector3()).normalize() : undefined;
  const d: DamageInfo = {
    amount: 0,
    type: c.type,
    point: entry.clone(),
    dir,
    force: 0,
    source: 'execute_test',
    region: c.mark === 'head' ? 'head' : 'chest',
    bone: c.bone ?? H.chest,
    stab: c.stab ? { blade: c.stab.blade, through: c.stab.through, snap: c.stab.snap, edge } : undefined,
  };
  planner.onBody(char, d, c.severity);
  return entry;
}

describe('Part A: execution stab holes', () => {
  it('takedownStab leaves a horizontal (~3 cm wide) knife stab wound within 3 cm of entry and within 20 deg of horizontal', () => {
    const char = new StabDummy();
    const planner = new WoundPlanner(dummyCtx, () => false, () => {});
    const markCue = takedownStab.cues.find((c): c is Extract<Cue, { mark: unknown }> => 'mark' in c);
    expect(markCue).toBeDefined();
    expect(markCue!.stab?.blade).toBe('knife');
    expect(markCue!.stab?.through).toBe(false);

    const entry = runMarkCue(char, planner, markCue!, 0.6);
    expect(char.hits.length).toBe(1);
    const hit = char.hits[0]!;
    expect(hit.kind).toBe(WoundKind.hole);
    expect(hit.bone).toBe(H.neck);
    // Entry within 3 cm of the blade's entry point (`core + STAB_OFF`).
    expect(hit.point.distanceTo(entry)).toBeLessThanOrEqual(0.03);
    // Knife slot ~1.5 cm x 3 cm.
    expect(hit.radius * 2).toBeCloseTo(STAB_KNIFE.slot.radius * 2, 4);
    expect(hit.length * 2).toBeCloseTo(STAB_KNIFE.slot.half * 2, 4);
    // Long axis within 20 deg of horizontal (left-to-right across the neck, NOT vertical).
    expect(hit.along).toBeDefined();
    const pitchFromHorizontalDeg = THREE.MathUtils.radToDeg(Math.asin(Math.min(1, Math.abs(hit.along!.y))));
    expect(pitchFromHorizontalDeg).toBeLessThan(20);
    // Verify STAB_OFF matches the cue entry offset.
    expect(markCue!.entry).toEqual({ at: 'core', off: TAKEDOWN_STAB_OFF });
  });

  it('floorKnife leaves a knife stab hole in the back of the skull within 3 cm of entry', () => {
    const char = new StabDummy();
    const planner = new WoundPlanner(dummyCtx, () => false, () => {});
    const markCue = floorKnife.cues.find((c): c is Extract<Cue, { mark: unknown }> => 'mark' in c);
    expect(markCue).toBeDefined();
    expect(markCue!.entry).toEqual({ at: 'head', off: FLOOR_KNIFE_OFF });

    const entry = runMarkCue(char, planner, markCue!, -1.48);
    expect(char.hits.length).toBe(1);
    const hit = char.hits[0]!;
    expect(hit.kind).toBe(WoundKind.hole);
    expect(hit.bone).toBe(H.head);
    expect(hit.point.distanceTo(entry)).toBeLessThanOrEqual(0.03);
    expect(hit.radius * 2).toBeCloseTo(STAB_KNIFE.slot.radius * 2, 4);
    expect(hit.length * 2).toBeCloseTo(STAB_KNIFE.slot.half * 2, 4);
  });

  it('knife leaves a knife stab hole under the chin / throat within 3 cm of entry', () => {
    const char = new StabDummy();
    const planner = new WoundPlanner(dummyCtx, () => false, () => {});
    const markCue = knife.cues.find((c): c is Extract<Cue, { mark: unknown }> => 'mark' in c);
    expect(markCue).toBeDefined();
    expect(markCue!.entry).toEqual({ at: 'chin', off: KNIFE_OFF });

    const entry = runMarkCue(char, planner, markCue!, 0);
    expect(char.hits.length).toBe(1);
    const hit = char.hits[0]!;
    expect(hit.kind).toBe(WoundKind.hole);
    expect(hit.bone).toBe(H.neck);
    expect(hit.point.distanceTo(entry)).toBeLessThanOrEqual(0.03);
    expect(hit.radius * 2).toBeCloseTo(STAB_KNIFE.slot.radius * 2, 4);
    expect(hit.length * 2).toBeCloseTo(STAB_KNIFE.slot.half * 2, 4);
  });

  it('katanaStab opens a sword-sized through-hole front-to-back at twist within 3 cm of entry, and bursts crossed plates at stab', () => {
    const char = new StabDummy();
    // Lie the body flat on its back so DOWN goes front-to-back through chest.
    char.root.rotation.x = -Math.PI / 2;
    char.root.position.set(0, 0.2, 0);
    char.root.updateMatrixWorld(true);

    const planner = new WoundPlanner(dummyCtx, () => false, () => {});
    const chestWorld = new THREE.Vector3().setFromMatrixPosition(char.bones[H.chest]!.matrixWorld);
    const topChest = chestWorld.clone().add(new THREE.Vector3(0, 0.14, 0));

    let woundDamage: DamageInfo | null = null;
    const burstSpy = vi.fn(() => 1);
    const api = {
      energy: false,
      body: 'downed',
      enemy: { alive: true, yaw: 0 },
      char,
      ctx: {
        ...dummyCtx,
        render: { camera: new THREE.PerspectiveCamera(), viewCamera: new THREE.PerspectiveCamera() },
        gore: {
          wound: (c: CharacterInstance, d: DamageInfo, sev: number) => {
            woundDamage = d;
            planner.onBody(c, d, sev);
          },
          bleedWound: vi.fn(),
        },
      },
      topOf: (_p: string, out: THREE.Vector3) => out.copy(topChest),
      point: (_p: string, out: THREE.Vector3) => out.copy(chestWorld),
      burstStabPlates: burstSpy,
      katana: { trail() {}, clip() {}, blood() {}, beam() {}, tip: (o: THREE.Vector3) => o.copy(topChest) },
    } as unknown as SceneApi;

    katanaStab.hooks!.begin!(api);
    katanaStab.hooks!.cue!(api, 'stab:mark');
    expect(burstSpy).toHaveBeenCalledTimes(1);
    expect(char.hits.length).toBe(0);

    katanaStab.hooks!.cue!(api, 'stab:twist');
    expect(woundDamage).not.toBeNull();
    expect(woundDamage!.stab?.blade).toBe('katana');
    expect(woundDamage!.stab?.through).toBe(true);
    // Through-hole: both entry (`hole`) and exit (`exit`) slots on opposite sides of the chest!
    expect(char.hits.length).toBe(2);
    const [entryHit, exitHit] = char.hits;
    expect(entryHit!.kind).toBe(WoundKind.hole);
    expect(exitHit!.kind).toBe(WoundKind.exit);
    expect(entryHit!.point.distanceTo(topChest)).toBeLessThanOrEqual(0.03);
    expect(exitHit!.point.y).toBeLessThan(entryHit!.point.y - 0.15);
    expect(entryHit!.radius * 2).toBeCloseTo(STAB_HOLE.slot.radius * 2, 4);
    expect(entryHit!.length * 2).toBeCloseTo(STAB_HOLE.slot.half * 2, 4);
  });

  it('Stake opens one ragged through-hole at the visible surface and sprays from it again after the body moves', () => {
    const char = new StabDummy();
    char.root.rotation.x = -Math.PI / 2;
    char.root.updateMatrixWorld(true);
    const chest = char.bones[H.chest]!;
    const target = chest.localToWorld(new THREE.Vector3(0, 0, 0.12));
    const surface = target.clone().add(new THREE.Vector3(0, 0.06, 0));
    const camera = new THREE.PerspectiveCamera();
    camera.rotation.x = -Math.PI / 2;
    const bloodJet = vi.fn<Ctx['fx']['bloodJet']>();
    const planner = new WoundPlanner(dummyCtx, () => false, () => {});
    const api = {
      char,
      ctx: {
        render: { camera }, audio: { duck() {} }, fx: { bloodJet },
        gore: {
          raycastCharacter: () => ({ bone: H.chest, point: surface, surface: { part: -1 } }),
          wound: (c: CharacterInstance, d: DamageInfo, sev: number) => planner.onBody(c, d, sev),
        },
      },
      topOf: (_p: string, out: THREE.Vector3) => out.copy(target),
      katana: { blood() {} },
    } as unknown as SceneApi;
    const hooks = claymoreStake.hooks!;
    hooks.begin!(api);
    hooks.cue!(api, 'drive');
    expect(bloodJet).toHaveBeenCalledOnce();
    expect(bloodJet.mock.calls[0]![0]).toEqual(surface);
    const local = chest.worldToLocal(surface.clone());
    char.root.rotation.z = 0.35;
    char.root.position.x += 0.23;
    hooks.cue!(api, 'rip');
    expect(bloodJet.mock.calls[1]![0].distanceTo(chest.localToWorld(local))).toBeLessThan(1e-6);

    expect(char.hits.map(h => h.kind)).toEqual([WoundKind.hole, WoundKind.exit]);
    const entry = char.hits[0]!;
    expect(entry.point).toEqual(surface);
    expect(entry.radius).toBeGreaterThan(STAB_HOLE.slot.radius * 2);
    expect(entry.length).toBeGreaterThan(STAB_HOLE.slot.half * 2);
    expect(entry.depth).toBeGreaterThan(STAB_HOLE.slot.depth);
    expect(entry.ragged).toBeGreaterThan(0.5);
    expect(char.hits[1]!.point.y).toBeLessThan(entry.point.y - 0.2);
    const { radius, offset } = STAB_BLADES.claymore;
    expect(radius).toBeGreaterThan(offset);
    expect(radius + offset).toBeLessThanOrEqual(entry.length);
  });

  it('katanaSkewer leaves an entry-only sword stab hole at belly within 3 cm of entry', () => {
    const char = new StabDummy();
    const planner = new WoundPlanner(dummyCtx, () => false, () => {});
    const bellyWorld = victimPoint(char, 'belly', undefined, new THREE.Vector3());

    const api = {
      energy: false,
      body: 'stand',
      enemy: { alive: true, yaw: 0 },
      char,
      ctx: {
        ...dummyCtx,
        gore: {
          wound: (c: CharacterInstance, d: DamageInfo, sev: number) => planner.onBody(c, d, sev),
        },
      },
      point: (_p: string, out: THREE.Vector3) => out.copy(bellyWorld),
      bodyDir: (d: readonly [number, number, number], out: THREE.Vector3) => bodyDir(0, d, out),
      katana: { blood() {} },
    } as unknown as SceneApi;

    katanaSkewer.hooks!.cue!(api, 'gutrip:impale');
    expect(char.hits.length).toBe(1);
    const hit = char.hits[0]!;
    expect(hit.kind).toBe(WoundKind.hole);
    expect(hit.bone).toBe(H.spine);
    expect(hit.point.distanceTo(bellyWorld)).toBeLessThanOrEqual(0.03);
    expect(hit.radius * 2).toBeCloseTo(STAB_HOLE.slot.radius * 2, 4);
    expect(hit.length * 2).toBeCloseTo(STAB_HOLE.slot.half * 2, 4);
  });

  it('energy blade leaves burnt glowing WoundKind.sear holes with zero blood', () => {
    const char = new StabDummy();
    char.root.rotation.x = -Math.PI / 2;
    char.root.position.set(0, 0.2, 0);
    char.root.updateMatrixWorld(true);

    const planner = new WoundPlanner(dummyCtx, () => false, () => {});
    const chestWorld = new THREE.Vector3().setFromMatrixPosition(char.bones[H.chest]!.matrixWorld);
    const topChest = chestWorld.clone().add(new THREE.Vector3(0, 0.14, 0));
    const bleedSpy = vi.fn();
    const bloodHitSpy = vi.fn();

    const api = {
      energy: true,
      body: 'downed',
      enemy: { alive: true, yaw: 0 },
      char,
      ctx: {
        ...dummyCtx,
        fx: { ...dummyCtx.fx, bloodHit: bloodHitSpy },
        render: { camera: new THREE.PerspectiveCamera(), viewCamera: new THREE.PerspectiveCamera() },
        gore: {
          wound: (c: CharacterInstance, d: DamageInfo, sev: number) => planner.onBody(c, d, sev),
          bleedWound: bleedSpy,
        },
      },
      topOf: (_p: string, out: THREE.Vector3) => out.copy(topChest),
      point: (_p: string, out: THREE.Vector3) => out.copy(chestWorld),
      burstStabPlates: () => 0,
      katana: { trail() {}, clip() {}, blood() {}, beam() {}, tip: (o: THREE.Vector3) => o.copy(topChest) },
    } as unknown as SceneApi;

    katanaStab.hooks!.begin!(api);
    katanaStab.hooks!.cue!(api, 'stab:twist');
    expect(char.hits.length).toBe(2);
    expect(char.hits[0]!.kind).toBe(WoundKind.sear);
    expect(char.hits[1]!.kind).toBe(WoundKind.sear);
    expect(bleedSpy).not.toHaveBeenCalled();
    expect(bloodHitSpy).not.toHaveBeenCalled();
  });

  it('armourStab bursts the chest plate crossed by a katanaStab plunge and leaves other plates untouched', () => {
    const rig = humanoidRig('trooper');
    const paint = HELMET.paint;
    const carrier: PlateSpec = {
      regions: ['chest'], bone: H.chest, hp: 0.5, shape: 'slab', paint,
      size: [0.34, 0.3, 0.05], offset: [0, 0.1, 0.17], tilt: [-0.06, 0, 0], facing: 'front',
    };
    const sleeve: PlateSpec = {
      regions: ['armL'], bone: H.upperArmL, hp: 0.07, shape: 'sleeve', paint,
      size: [0.2, 0.26, 0.03], offset: [0.1, -0.2, 0], tilt: [0, Math.PI / 2, 0.34],
    };
    const root = new THREE.Group();
    root.rotation.x = -Math.PI / 2;
    root.position.set(0, 0.2, 0);
    const bones = rig.bones.map(def => {
      const b = new THREE.Bone();
      b.position.set(def.offset[0], def.offset[1], def.offset[2]);
      return b;
    });
    rig.bones.forEach((def, i) => {
      if (def.parent >= 0) bones[def.parent]!.add(bones[i]!);
      else root.add(bones[i]!);
    });
    const specs = [carrier, HELMET, sleeve];
    const pieces: ArmourPiece[] = specs.map(spec => {
      const mesh = new THREE.Mesh(plateGeometry(spec));
      mesh.position.set(...spec.offset);
      mesh.rotation.set(spec.tilt?.[0] ?? 0, spec.tilt?.[1] ?? 0, spec.tilt?.[2] ?? 0);
      bones[spec.bone]!.add(mesh);
      mesh.geometry.computeBoundingBox();
      return { bone: spec.bone, matrixWorld: mesh.matrixWorld, box: mesh.geometry.boundingBox! };
    });
    root.updateMatrixWorld(true);

    // Stab straight down through the center of the chest carrier on a supine man.
    const carrierWorld = new THREE.Vector3(0, 0.1, 0.17).applyMatrix4(bones[H.chest]!.matrixWorld);
    const mask = armourStab(pieces, carrierWorld, new THREE.Vector3(0, -1, 0));
    expect(mask & 1).toBe(1); // Chest carrier burst!
    expect(mask & 2).toBe(0); // Helmet untouched!
    expect(mask & 4).toBe(0); // Arm sleeve untouched!
  });

  it('alignStabFrame preserves preferred horizontal edge and snapStabToSkin clamps within maxSnap', () => {
    const outDir = new THREE.Vector3();
    const outEdge = new THREE.Vector3();
    alignStabFrame(new THREE.Vector3(0, -0.97, 0.24), new THREE.Vector3(1, 0, 0), outDir, outEdge);
    expect(outEdge.y).toBeCloseTo(0, 6);
    expect(Math.abs(outDir.dot(outEdge))).toBeLessThan(1e-6);

    const char = new StabDummy();
    const farPoint = new THREE.Vector3(0.4, 1.5, 0.4);
    const snapped = new THREE.Vector3();
    const inward = new THREE.Vector3();
    const ok = snapStabToSkin(char, H.neck, farPoint, new THREE.Vector3(0, -1, 0), 0.025, snapped, inward);
    expect(ok).toBe(true);
    expect(snapped.distanceTo(farPoint)).toBeLessThanOrEqual(0.0251);
  });
});
