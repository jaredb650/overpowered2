/**
 * The thousand cuts' spray-then-slide-apart (katanaCuts.ts `KILL_STAND`/`KILL_KNEEL` `spray`), on the real gore with a real
 * trooper and the scene's own planes, times and options:
 * 1. Precut with `{ spray }`, the kill takes it, and every piece comes with his insides through every plane.
 * 2. Held still: one seam per line (the cut planes and E), then one spray per line, highest first, `SPRAY_STEP` apart from
 *    `SPRAY_AT`, all before the parting; the slice spray's hiss once, with the first line.
 * 3. The pieces part at `PART_AT` (the multi-slash's parting), seams gone, and they move apart after the spray.
 * 4. The energy blade: the same beats as sparks (`vaporize`), no hiss and no blood.
 * 5. The kill frame: the held cut costs no more than the old many-plane cut it replaces (+3 ms at most).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { parseModel } from '../../../../characters/model';
import { buildInterior, measureBody } from '../../../../characters/anatomy/build';
import { Character, type ArchetypeData } from '../../../../characters/Character';
import { Physics } from '../../../../physics/Physics';
import { makeCtx } from '../../../../sandbox/harness';
import { noop } from '../../../../core/stubs';
import type { Ctx, DamageInfo } from '../../../../core/contracts';
import { createGoreSystem, type Gore } from '../../../../gore/index';
import type { Half } from '../../../../gore/sliced';
import { bodyDir, victimPoint, type KillSpec, type SlicePlane } from '../scene';
import { KILL, KILL_HOLD, KILL_KNEEL, KILL_STAND, PART_AT, PLANES_KNEEL, PLANES_STAND, SPRAY_AT, SPRAY_LEAD, SPRAY_STEP } from './katanaCuts';

let physics: Physics;
let ctx: Ctx;
let gore: Gore;
let trooper: ArchetypeData;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 100);
const sounds: { id: string; t: number }[] = [];
const sprays: { t: number; kind: string; y: number }[] = [];

function buildTrooper(time: { elapsed: number }): ArchetypeData {
  const def = archetypeById('trooper');
  const rig = rigFor(def);
  const raw = readFileSync(resolve(process.cwd(), 'public/assets/characters/trooper.bin'));
  const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const skel = model.meta.skeleton;
  const bindPositions = skel.map(s => new THREE.Vector3(...s.pos));
  const bindInverses = bindPositions.map(p => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
  const children: number[][] = skel.map(() => []);
  for (let i = 0; i < skel.length; i++) if (skel[i]!.parent >= 0) children[skel[i]!.parent]!.push(i);
  const measure = measureBody(model, rig, bindPositions);
  const mat = new THREE.MeshStandardMaterial({ color: 0xb0b8c0 });
  return {
    id: 'trooper', def, rig, model, material: mat, woundMaterial: mat, woundDiscardMaterial: mat, farMaterial: mat,
    interior: buildInterior(model, rig, bindPositions, 29, 1, measure),
    interiorFar: buildInterior(model, rig, bindPositions, 29, 0.5, measure),
    flesh: measure.flesh, interiorMaterial: null, backingMaterial: null, time, boneCount: skel.length,
    bindInverses, bindPositions, children,
    acquireLimb() { throw new Error('unused'); },
  };
}

function spawn(): Character {
  const c = new Character(trooper);
  c.reset();
  c.root.position.set(0, 0, 0);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  return c;
}

const now = (): number => ctx.time.elapsed;

function step(frames = 1): void {
  for (let i = 0; i < frames; i++) {
    ctx.time.tick(1 / 60);
    physics.step(ctx.time.dt);
    gore.update();
  }
}

/** The scene's plane in the world, as the executions' `planeOf` gives it (his yaw 0). */
function world(c: Character, pl: SlicePlane): { point: THREE.Vector3; normal: THREE.Vector3 } {
  return { point: victimPoint(c, pl.at, pl.off, new THREE.Vector3()), normal: bodyDir(0, pl.normal, new THREE.Vector3()).normalize() };
}

/** The scene's kill as the executions hand it to gore (`ExecutionSystem.kill`), `spray` dropped to get the old cut. */
function kill(c: Character, spec: KillSpec, energy: boolean, held = true): { point: THREE.Vector3; normal: THREE.Vector3; damage: DamageInfo } {
  const first = world(c, spec.slice!);
  const point = victimPoint(c, spec.at, undefined, new THREE.Vector3());
  const damage: DamageInfo = {
    amount: 500, type: 'slash', point: point.clone(), dir: bodyDir(0, spec.dir, new THREE.Vector3()).normalize(), force: spec.force,
    source: 'execute_katanaCuts', slicePlaneNormal: first.normal.clone(),
    sliceOpts: {
      more: spec.more!.map(pl => world(c, pl)), hold: spec.hold,
      spray: held ? { lead: spec.spray!.lead, step: spec.spray!.step, lines: spec.spray!.lines!.map(pl => world(c, pl)) } : undefined,
    },
  };
  if (energy) damage.vaporize = true;
  return { point: first.point, normal: first.normal, damage };
}

beforeAll(async () => {
  physics = await Physics.create();
  camera.position.set(0, 1.5, 2);
  camera.lookAt(0, 1.2, 0);
  camera.updateMatrixWorld(true);
  const fx = new Proxy(noop('fx') as Record<string, unknown>, {
    get(target, prop) {
      if (prop === 'attachEmitter') return () => ({ stop() {}, dispose() {} });
      if (prop === 'sliceSeamSpray') {
        return (segments: readonly number[], _n: THREE.Vector3, kind = 'blood') => {
          let y = 0;
          const k = segments.length / 9;
          for (let i = 0; i < k; i++) y += (segments[i * 9 + 1]! + segments[i * 9 + 4]!) / 2;
          sprays.push({ t: now(), kind, y: y / k });
        };
      }
      return target[prop as string];
    },
  });
  const audio = new Proxy(noop('audio') as Record<string, unknown>, {
    get(target, prop) {
      if (prop === 'play') return (id: string) => { sounds.push({ id, t: now() }); return null; };
      return target[prop as string];
    },
  });
  ctx = makeCtx({
    physics,
    render: { scene, camera, lights: { flash() {} }, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'],
    fx: fx as unknown as Ctx['fx'],
    audio: audio as unknown as Ctx['audio'],
  });
  trooper = buildTrooper(ctx.time);
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
});

/** Precut as the scene does at 0.86 (`{ spray: true }`), the frames to the kill at 1.00, then the kill. */
function cutHeld(spec: KillSpec, planes: readonly SlicePlane[], energy: boolean): { c: Character; pieces: Half[]; killAt: number } {
  gore.clear();
  sounds.length = 0;
  sprays.length = 0;
  const c = spawn();
  gore.precut!(c, planes.map(pl => world(c, pl)), { spray: {} }, energy);
  step(Math.round((KILL - 0.86) * 60));
  expect(gore.sliced.seamBleed.activeLayers).toBe(0);
  const k = kill(c, spec, energy);
  const killAt = now();
  gore.slice(c, k.point, k.normal, k.damage);
  return { c, pieces: (gore.sliced as unknown as { halves: Half[] }).halves.slice(), killAt };
}

describe('katanaCuts: each line sprays, then he slides apart (real gore, real trooper)', () => {
  for (const [body, spec, planes] of [['stand', KILL_STAND, PLANES_STAND], ['kneel', KILL_KNEEL, PLANES_KNEEL]] as const) {
    it(`${body}: one spray per line before the split, highest first, the hiss once, then the pieces part with his insides`, () => {
      const { pieces, killAt } = cutHeld(spec, planes, false);
      const lines = planes.length + 1; // the cut planes and E
      // The precut was taken, the pieces hang together held with a seam on every line, his insides inside them.
      expect(gore.sliced.lastKatana).toBe('precut');
      expect(pieces.length).toBeGreaterThanOrEqual(planes.length + 1);
      expect(gore.sliced.heldCount).toBe(1);
      expect(gore.sliced.activeSeamCount).toBe(lines);
      const group = gore.sliced.seamBleed.groupOf(pieces[0]!)!;
      expect(group.pieces.length).toBeGreaterThan(0);
      for (const h of pieces) {
        expect(gore.sliced.seamBleed.groupOf(h)).toBe(group);
        expect((h.mesh.material as THREE.Material[])[0]).toBe(group.sliceSkin);
      }
      expect(pieces.filter(h => h.interior !== null).length).toBeGreaterThanOrEqual(2);
      const start = pieces.map(h => h.mesh.position.clone());

      // Held to the parting: nothing moves, and the lines spray one after another.
      const partIn = killAt + KILL_HOLD;
      while (now() < partIn - 1 / 120) {
        step();
        if (now() < partIn - 1 / 120) pieces.forEach((h, i) => expect(h.mesh.position.distanceTo(start[i]!)).toBeLessThan(0.002));
      }
      expect(sprays).toHaveLength(lines);
      const first = killAt + (SPRAY_AT - KILL);
      sprays.forEach((s, i) => {
        expect(s.kind).toBe('blood');
        expect(s.t).toBeGreaterThanOrEqual(first + i * SPRAY_STEP - 1e-6);
        expect(s.t).toBeLessThan(first + i * SPRAY_STEP + 1 / 60 + 1e-6);
        expect(s.t).toBeLessThan(partIn);
        // Highest first.
        if (i > 0) expect(s.y).toBeLessThanOrEqual(sprays[i - 1]!.y + 1e-6);
      });
      expect(sprays[0]!.t - killAt).toBeCloseTo(KILL_HOLD - SPRAY_LEAD, 1);
      const hiss = sounds.filter(s => s.id === 'katana_slice_spray');
      expect(hiss).toHaveLength(1);
      expect(hiss[0]!.t).toBe(sprays[0]!.t);
      expect(gore.sliced.activeSeamCount).toBe(lines);

      // The parting: the seams go, every piece lets go, and 0.25 s on they have slid apart.
      step(2);
      expect(gore.sliced.activeSeamCount).toBe(0);
      for (const h of pieces) expect(h.releaseAt).toBe(0);
      // Spurting stumps on the four biggest pieces only (the camera is a metre off).
      expect(pieces.filter(h => h.emitter !== null).length).toBeLessThanOrEqual(4);
      expect(pieces.filter(h => h.emitter !== null).length).toBeGreaterThanOrEqual(1);
      step(15);
      const moved = pieces.map((h, i) => h.mesh.position.distanceTo(start[i]!));
      expect(Math.min(...moved)).toBeGreaterThan(0.02);
      expect(Math.max(...moved)).toBeGreaterThan(0.1);
      // No second spray burst from the lines (the multi-slash's brief follow-through is on the same lines).
      expect(sounds.filter(s => s.id === 'katana_slice_spray')).toHaveLength(1);
      void PART_AT;
    });
  }

  it('the energy blade: the same beats as sparks, no hiss', () => {
    const { pieces } = cutHeld(KILL_STAND, PLANES_STAND, true);
    expect(gore.sliced.activeSeamCount).toBe(PLANES_STAND.length + 1);
    step(Math.ceil(KILL_HOLD * 60) + 2);
    expect(sprays).toHaveLength(PLANES_STAND.length + 1);
    for (const s of sprays) expect(s.kind).toBe('vaporize');
    expect(sounds.some(s => s.id === 'katana_slice_spray')).toBe(false);
    expect(gore.sliced.activeSeamCount).toBe(0);
    for (const h of pieces) expect(h.releaseAt).toBe(0);
  });

  it('the kill frame costs at most 3 ms more than the old many-plane cut (both from a finished precut)', () => {
    const cost = (held: boolean): number => {
      const times: number[] = [];
      for (let r = 0; r < 5; r++) {
        gore.clear();
        const c = spawn();
        gore.precut!(c, PLANES_STAND.map(pl => world(c, pl)), held ? { spray: {} } : undefined, false);
        step(10);
        const k = kill(c, KILL_STAND, false, held);
        const t0 = performance.now();
        gore.slice(c, k.point, k.normal, k.damage);
        times.push(performance.now() - t0);
        expect(gore.sliced.lastKatana).toBe('precut');
      }
      times.sort((a, b) => a - b);
      return times[2]!;
    };
    cost(false);
    const old = cost(false);
    const now2 = cost(true);
    console.log(`katanaCuts kill frame (median of 5): old ${old.toFixed(2)} ms, held ${now2.toFixed(2)} ms`);
    expect(now2).toBeLessThan(old + 3);
  });
});
