/** Fixed-clock survey of the driven bones in ordinary falls and forced folds.
 * Run via tools/scripts/recovery.probe.test.ts with RECOVERY_LOG set to a fresh file.
 * Does not read collision filters to decide whether a pair counts. */
import * as THREE from 'three';
import { archetypeById, rigFor } from '../../src/characters/archetypes';
import { HumanoidAnimator } from '../../src/characters/animation/HumanoidAnimator';
import { HumanoidBone as B } from '../../src/characters/rig';
import { Physics } from '../../src/physics/Physics';
import { makeCtx } from '../../src/sandbox/harness';
import { CG, type Ctx } from '../../src/core/contracts';
import { createGoreSystem } from '../../src/gore/index';
import { RagTuning, segmentDistSq, type Rag } from '../../src/gore/rag';
import { TestDummy } from '../../src/gore/testDummy';
import { mulberry32 } from '../../src/core/math';

const pairs: [string, number, number][] = [];
for (const a of [B.upperArmL, B.upperArmR, B.foreArmL, B.foreArmR, B.handL, B.handR, B.head]) {
  const kind =
    a === B.head ? 'head' : a === B.upperArmL || a === B.upperArmR ? 'upper' : a === B.handL || a === B.handR ? 'hand' : 'fore';
  for (const b of [B.chest, B.hips, B.spine, B.head]) {
    if (a !== b) pairs.push([b === B.head ? 'face' : kind, a, b]);
  }
}
const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const def = archetypeById('trooper'),
  rig = rigFor(def);
const shapes = rig.bones.map(b => ({ a: v(), b: v(), radius: (b.hit?.radius ?? 0) * RagTuning.colliderScale }));
const depths = { head: 0, upper: 0, fore: 0, hand: 0, face: 0 };
type Area = keyof typeof depths;
const areas = Object.keys(depths) as Area[];
function sample(c: TestDummy) {
  rig.bones.forEach((def, i) => {
    if (!def.hit) return;
    const s = shapes[i]!,
      matrix = c.bones[i]!.matrixWorld;
    s.a.fromArray(def.hit.from).applyMatrix4(matrix);
    s.b.fromArray(def.hit.to).applyMatrix4(matrix);
    // The shirt joins the chest at the shoulder. Test the distal two
    // thirds, where that overlap cannot be attributed to the sleeve.
    if (i === B.upperArmL || i === B.upperArmR) s.a.lerp(s.b, 1 / 3);
  });
  const row = { ...depths };
  for (const [area, from, to] of pairs) {
    const a = shapes[from]!,
      b = shapes[to]!;
    const d = Math.round(1000 * (a.radius + b.radius - Math.sqrt(segmentDistSq(a.a, a.b, b.a, b.b))));
    if (!Number.isFinite(d)) throw Error('non-finite bone contact');
    const key = area as Area;
    if (d > row[key]) row[key] = d;
  }
  return row;
}
function contact(rag: Rag, bone: number) {
  const c = rag.contactShape(bone);
  if (!c) return 0;
  const world = rag.physics.world;
  let y = 0;
  world.contactPairsWith(c, other => {
    if (other.isSensor() || !((other.collisionGroups() >>> 16) & CG.World)) return;
    world.contactPair(c, other, (m, flipped) => {
      const normal = m.normal().y * (flipped ? 1 : -1);
      if (normal < 0.5) return;
      for (let i = 0; i < m.numContacts(); i++) y += m.contactImpulse(i) * normal;
    });
  });
  return Math.round(1000 * y);
}
export async function survey(hz: number, withSurface = false) {
  const physics = await Physics.create(),
    scene = new THREE.Scene();
  const ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  const gore = createGoreSystem(ctx);
  const rng = Math.random;
  Math.random = mulberry32(777);
  gore.init();
  physics.addStaticBox(v(0, -0.5, 0), v(80, 0.5, 80), null, 'concrete');
  physics.flushQueries();
  const results = [];
  const dt = 1 / hz;
  try {
    for (const mode of ['fall', 'clutch', 'limp', 'tumble', 'fold', 'neck', 'guard'] as const) {
      for (let k = 0; k < (mode === 'neck' || mode === 'guard' || mode === 'fold' ? 2 : 8); k++) {
        gore.clear();
        const seed = 1351 + k;
        Math.random = mulberry32(seed);
        const dir = v(Math.sin((k * Math.PI) / 4), 0, Math.cos((k * Math.PI) / 4)),
          sign = k === 0 ? 1 : -1;
        const c = new TestDummy(rig);
        scene.add(c.root);
        c.root.updateMatrixWorld(true);
        (c as { anim: unknown }).anim = new HumanoidAnimator(c.bones, rig, def, c.root, c.severed, () => false);
        for (let j = 0; j < 30; j++) {
          c.anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
          c.anim.update(1 / 60, 0);
        }
        if (mode === 'guard') {
          c.bones[B.upperArmL]!.rotation.set(-0.25, 0, -0.86);
          c.bones[B.foreArmL]!.rotation.set(-1.15, 0, 0);
        }
        c.root.updateMatrixWorld(true);
        const alive = mode === 'fall' || mode === 'clutch';
        if (alive)
          gore.knockdown(c, {
            topple: dir.clone().multiplyScalar(2),
            lie: mode === 'fall' ? 0.3 : 1.3,
            rise: 1.6,
            hurt: 0.6,
            wound:
              mode === 'clutch' ? { bone: B.spine, point: v(0, 0.1, 0.115).applyMatrix4(c.bones[B.spine]!.matrixWorld) } : undefined,
          });
        else gore.ragdoll(c, { limp: true, velocity: dir.clone().multiplyScalar(mode === 'tumble' ? 4 : 1.2) });
        const rag = (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned.get(c)!.rag;
        if (mode === 'tumble') rag.applySpin(B.chest, v(0.19, 0.15, 0).applyMatrix4(c.bones[B.chest]!.matrixWorld), dir, 12);
        if (mode === 'neck') rag.breakJoint(B.head);
        const frames = [];
        for (let f = 0; f < Math.round(hz * (alive ? 6 : 3)) && rag.active; f++) {
          if (f * dt < 0.43 && (mode === 'fold' || mode === 'neck' || mode === 'guard')) {
            const bone = mode === 'neck' ? B.head : mode === 'guard' || sign === 1 ? B.upperArmL : B.upperArmR;
            const chest = rag.partFor(B.chest).body;
            const w = mode === 'neck' ? v(13 * sign, 0, 0) : v(0, 0, -10 * sign);
            w.applyQuaternion(new THREE.Quaternion().copy(chest.rotation()));
            rag.partFor(bone).body.setAngvel(w, true);
          }
          ctx.time.tick(dt);
          physics.step(ctx.time.dt);
          gore.update();
          c.root.updateMatrixWorld(true);
          if (!rag.active) break;
          const reflex = rag.muscle?.reflex;
          const depth = sample(c);
          const trace = reflex as unknown as
            | {
                arms: { side: number; yieldAt: number }[];
                kind: string;
                effort: number;
                progress: number;
                slump: number;
                tries: number;
                lead: number;
                post: number;
                startU: number;
                stage?: { left: number; confidence: number; unloaded: number };
              }
            | undefined;
          const floor = alive
            ? [B.handL, B.handR, B.foreArmL, B.foreArmR, B.shinL, B.shinR, B.footL, B.footR, B.hips, B.chest].map(b => contact(rag, b))
            : undefined;
          frames.push({
            f,
            phase: reflex?.phase ?? 'limp',
            yielding: trace?.arms.map(a => (a.yieldAt >= 0 ? a.side : 0)),
            stance: trace?.kind,
            effort: trace ? Math.round(100 * trace.effort) : undefined,
            progress: trace ? Math.round(100 * trace.progress) : undefined,
            key: trace?.startU,
            tries: trace?.tries,
            lead: trace?.lead,
            post: trace ? Math.round(100 * trace.post) : undefined,
            side: trace?.stage ? Math.round(100 * trace.stage.left) : undefined,
            settled: trace?.stage ? Math.round(100 * trace.stage.confidence) : undefined,
            unsupported: trace?.stage ? Math.round(1000 * trace.stage.unloaded) : undefined,
            ...depth,
            // Optional large attachment for evaluating captured rigid vertices
            // in chest space. It never participates in the simulation.
            local: withSurface
              ? c.bones.slice(0, 11).map(b =>
                  c.bones[B.chest]!.matrixWorld.clone()
                    .invert()
                    .multiply(b.matrixWorld)
                    .elements.map(v => Math.round(v * 1e5)),
                )
              : undefined,
            floor,
            gap: Math.round(rag.jointGap() * 1000),
            lift: Math.round(reflex?.lift.force ?? 0),
            speed: +rag.speed.toFixed(2),
          });
        }
        const peak = { ...depths },
          deep = { ...depths };
        for (const row of frames)
          for (const a of areas) {
            peak[a] = Math.max(peak[a], row[a]);
            if (row[a] > 35) deep[a]++;
          }
        results.push({ mode, k, hz, seed, active: rag.active, peak, deep, frames });
        scene.remove(c.root);
      }
    }
  } finally {
    gore.clear();
    Math.random = rng;
    physics.world.free();
  }
  return results;
}
