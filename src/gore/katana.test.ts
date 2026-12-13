/**
 * The katana executions' gore (piece E3, docs/proposals/katana-executions.md section 9.5, G1 to G9) on real Rapier with
 * the test dummy: many planes in one cut, the precut, the hold and the parting, the cut line, the torn belly, the throat
 * spray and the blood shake's line, and the energy blade's of each with not one blood call.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { humanoidRig, HumanoidBone as B } from '../characters/rig';
import { newWoundSpec, WoundBook, WoundKind, WOUND_TEXELS, MAX_WOUNDS } from '../characters/anatomy/wounds';
import type { Ctx, DamageInfo, WoundHit } from '../core/contracts';
import { tearsWaist } from '../enemies/blast';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { createGoreSystem, type Gore } from './index';
import { beatStrength, KatanaGoreTuning, landing, launchSpeed, planeSegments, pulseAt, pulseStrength, tearPlan, newTearPlan } from './katana';
import { acrossOf, KatanaSlice, SliceTuning, type Half } from './sliced';
import { TestDummy } from './testDummy';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const rig = humanoidRig('katana');

let physics: Physics;
let ctx: Ctx;
let gore: Gore;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera();
/** Every blood call, by name: fx's blood effects, the blood field's, the spurts', the body's soak. */
const bloodCalls: string[] = [];
const splats: { point: THREE.Vector3; normal: THREE.Vector3; size: number; how?: string }[] = [];

/**
 * A man whose baked body is one closed, welded capsule from the floor to 1.8 m: what a real body's skin is, where the test
 * dummy is a heap of loose capsules (and its baked pose stretches its trunk).
 */
class Blob extends TestDummy {
  override bakePose(): THREE.BufferGeometry {
    this.root.updateMatrixWorld(true);
    const g = mergeVertices(new THREE.CapsuleGeometry(0.2, 1.4, 8, 24).deleteAttribute('uv'));
    g.translate(this.root.position.x, 0.9, this.root.position.z);
    return g;
  }
}

function spawn(x = 0, z = 0, yaw = 0, Kind: typeof TestDummy = TestDummy): TestDummy {
  const char = new Kind(rig);
  char.root.position.set(x, 0, z);
  char.root.rotation.y = yaw;
  scene.add(char.root);
  char.root.updateMatrixWorld(true);
  return char;
}

function step(n: number): void {
  for (let i = 0; i < n; i++) {
    ctx.time.tick(1 / 60);
    physics.step(ctx.time.dt);
    gore.update();
  }
}

const halves = (): Half[] => (gore.sliced as unknown as { halves: Half[] }).halves;
const bonePos = (c: TestDummy, b: number) => new THREE.Vector3().setFromMatrixPosition(c.bones[b]!.matrixWorld);

function slash(c: TestDummy, point: THREE.Vector3, dir: THREE.Vector3, extra?: Partial<DamageInfo>): DamageInfo {
  return { amount: 200, type: 'slash', point: point.clone(), dir: dir.clone().normalize(), force: 15, source: 'katana', bone: B.spine, ...extra };
}

/** Four planes through a standing man: the waist, two diagonals across the trunk and one down through the chest. */
function fourPlanes(c: TestDummy): { point: THREE.Vector3; normal: THREE.Vector3 }[] {
  const hips = bonePos(c, B.hips);
  return [
    { point: v(hips.x, 1.0, hips.z), normal: v(0.15, 1, 0.05).normalize() },
    { point: v(hips.x, 1.3, hips.z), normal: v(1, 0.8, 0).normalize() },
    { point: v(hips.x, 1.2, hips.z), normal: v(-1, 0.9, 0.2).normalize() },
    { point: v(hips.x + 0.02, 1.2, hips.z), normal: v(1, 0, 0.1).normalize() },
  ];
}

function killFour(c: TestDummy, vaporize = false, hold?: number): DamageInfo {
  const [a, ...more] = fourPlanes(c);
  const d = slash(c, a!.point, v(1, 0, 0), { slicePlaneNormal: a!.normal, sliceOpts: { more, hold }, vaporize: vaporize || undefined });
  gore.slice(c, a!.point, a!.normal, d);
  return d;
}

/**
 * How far a surface is from closed: the length of the sum of its triangles' area vectors, square metres. Nothing for a
 * closed surface whatever its triangles; the area of the hole for an open one.
 */
function openArea(g: THREE.BufferGeometry): number {
  const pos = g.getAttribute('position').array as ArrayLike<number>;
  const index = g.getIndex();
  const idx = index ? (index.array as ArrayLike<number>) : null;
  const n = idx ? idx.length : pos.length / 3;
  let x = 0, y = 0, z = 0;
  for (let t = 0; t < n; t += 3) {
    const a = (idx ? idx[t]! : t) * 3, b = (idx ? idx[t + 1]! : t + 1) * 3, c = (idx ? idx[t + 2]! : t + 2) * 3;
    const ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!;
    const vx = pos[c]! - pos[a]!, vy = pos[c + 1]! - pos[a + 1]!, vz = pos[c + 2]! - pos[a + 2]!;
    x += uy * vz - uz * vy;
    y += uz * vx - ux * vz;
    z += ux * vy - uy * vx;
  }
  return Math.hypot(x, y, z) / 2;
}

beforeAll(async () => {
  physics = await Physics.create();
  physics.addStaticBox(v(0, -0.5, 0), v(60, 0.5, 60), null, 'concrete');
  physics.flushQueries();
  camera.position.set(0, 1.6, 4);
  const fx = new Proxy({}, {
    get: (_t, k: string) => (k.startsWith('blood') || k === 'lensBlood' ? () => { bloodCalls.push(`fx.${k}`); return null; } : () => null),
  });
  ctx = makeCtx({
    physics,
    render: {
      scene, camera, lights: { flash() {} },
      decals: {
        add() {}, clear() {},
        splat(point: THREE.Vector3, normal: THREE.Vector3, size: number, _v: unknown, how?: string) {
          splats.push({ point: point.clone(), normal: normal.clone(), size, how });
        },
      },
    } as unknown as Ctx['render'],
    fx: fx as unknown as Ctx['fx'],
  });
  gore = createGoreSystem(ctx);
  gore.init();
  // Count every call into the blood field, the spurts and the body's soak.
  const g = gore as unknown as { blood: Record<string, unknown>; surfaceBlood: Record<string, unknown> };
  for (const name of ['droplet', 'spray', 'splatRay', 'stainBelow', 'splatterAlong', 'splatterAround', 'bigRay', 'dripFrom', 'splash', 'burst', 'fan', 'sheetBehind', 'soak', 'drag', 'castOff', 'pool', 'placePool', 'bleedAt', 'drip', 'bleed', 'onHit', 'smear']) {
    const own = g.blood[name] as ((...a: unknown[]) => unknown) | undefined;
    if (!own) continue;
    g.blood[name] = function (this: unknown, ...a: unknown[]) {
      bloodCalls.push(`blood.${name}`);
      return own.apply(g.blood, a);
    };
  }
  const start = gore.spurts.start.bind(gore.spurts);
  gore.spurts.start = (...a: Parameters<typeof start>) => {
    bloodCalls.push('spurts.start');
    return start(...a);
  };
  const bleed = (g.surfaceBlood.bleedWound as (...a: unknown[]) => boolean).bind(g.surfaceBlood);
  g.surfaceBlood.bleedWound = (...a: unknown[]) => {
    bloodCalls.push('surfaceBlood.bleedWound');
    return bleed(...a);
  };
});

beforeEach(() => {
  gore.clear();
  for (const c of [...scene.children]) if (c.type === 'Group') scene.remove(c);
  step(1);
  bloodCalls.length = 0;
  splats.length = 0;
});
afterAll(() => gore.clear());

describe('G1: many planes in one cut', () => {
  it('four planes leave 6 to 10 pieces, none under 6 cm across, every one closed and capped', () => {
    // A closed skin, as a real body's is, cut without bone discs (they lie on the cut faces as loose discs by design), so
    // whether every piece is closed can be told from its triangles alone.
    const c = spawn(0, 0, 0, Blob);
    const [first, ...more] = fourPlanes(c);
    gore.sliced.cut(c, first!.point, first!.normal, slash(c, first!.point, v(1, 0, 0), { sliceOpts: { more } }), 0, true);
    const pieces = halves();
    expect(pieces.length).toBeGreaterThanOrEqual(6);
    expect(pieces.length).toBeLessThanOrEqual(KatanaSlice.maxPieces);
    for (const h of pieces) {
      expect(acrossOf(h.side)).toBeGreaterThanOrEqual(KatanaSlice.minAcross);
      // Capped: a cut face on every piece, and closed all round (a face the cut could not close leaves its whole area
      // here, 0.02 to 0.2 square metres; where three cut faces meet leaves a few square centimetres).
      expect(h.side.geometry.groups[1]!.count).toBeGreaterThan(0);
      expect(openArea(h.side.geometry)).toBeLessThan(0.01);
    }
    // On the dummy, through the game's own path with its bone discs: as many pieces.
    gore.clear();
    killFour(spawn(2));
    expect(halves().length).toBeGreaterThanOrEqual(6);
    expect(halves().length).toBeLessThanOrEqual(KatanaSlice.maxPieces);
    for (const h of halves()) expect(acrossOf(h.side)).toBeGreaterThanOrEqual(KatanaSlice.minAcross);
  });

  it('never more than 10 pieces, however many planes and however they fall', () => {
    for (let i = 0; i < 4; i++) {
      gore.clear();
      const c = spawn(i * 3);
      const hips = bonePos(c, B.hips);
      const more = [0.9, 1.15, 1.4].map((y, k) => ({ point: v(hips.x, y, hips.z), normal: v(Math.sin(i + k), 1, Math.cos(i * k)).normalize() }));
      gore.slice(c, v(hips.x, 0.7, hips.z), v(0.3, 1, 0), slash(c, v(hips.x, 0.7, hips.z), v(1, 0, 0), { sliceOpts: { more } }));
      expect(halves().length).toBeGreaterThanOrEqual(2);
      expect(halves().length).toBeLessThanOrEqual(10);
    }
  });
});

describe('G2: prepared ahead', () => {
  it('a precut done over the frames before is taken whole, and the frame the pieces appear on is cheap', () => {
    const c = spawn();
    const planes = fourPlanes(c);
    gore.precut!(c, planes);
    // One plane a frame: done by the fourth.
    expect(gore.sliced.precuts).toBe(1);
    step(4);
    const t0 = performance.now();
    killFour(c);
    const ms = performance.now() - t0;
    expect(gore.sliced.lastKatana).toBe('precut');
    expect(gore.sliced.precuts).toBe(0);
    expect(ms).toBeLessThan(12);
    expect(halves().length).toBeGreaterThanOrEqual(6);
  });

  it('is cut afresh if he has moved 2 cm or more since, or the planes are not the ones asked for', () => {
    const c = spawn();
    gore.precut!(c, fourPlanes(c));
    step(2);
    c.root.position.x += 0.03;
    c.root.updateMatrixWorld(true);
    killFour(c);
    expect(gore.sliced.lastKatana).toBe('fresh');
    expect(halves().length).toBeGreaterThanOrEqual(6);

    gore.clear();
    const d = spawn(2);
    const planes = fourPlanes(d);
    gore.precut!(d, planes.slice(0, 3));
    step(3);
    killFour(d);
    expect(gore.sliced.lastKatana).toBe('fresh');
  });

  it('a slice with empty options is the plain slice: the same pieces and hold, and the same speeds along the cut and across it', () => {
    const plain = (opts?: DamageInfo['sliceOpts']) => {
      gore.clear();
      const c = spawn();
      const p = v(0, 1.1, 0);
      const n = v(0.2, 1, 0).normalize();
      gore.slice(c, p, n, slash(c, p, v(1, 0, 0), { slicePlaneNormal: n, sliceOpts: opts }));
      return halves().map(h => ({ n: h.side.geometry.getIndex()!.count, slide: h.slide.clone(), release: h.releaseAt - ctx.time.elapsed }));
    };
    const n = v(0.2, 1, 0).normalize();
    const down = v(0, -1, 0).addScaledVector(n, n.y).normalize();
    const a = plain(undefined);
    const b = plain({});
    expect(b.length).toBe(a.length);
    for (let i = 0; i < a.length; i++) {
      expect(b[i]!.n).toBe(a[i]!.n);
      // Along the cut and across it as the plain slice; only the blade's carry is kept to what lies across both (fix 4).
      expect(b[i]!.slide.dot(n)).toBeCloseTo(a[i]!.slide.dot(n) - 0.4 * v(1, 0, 0).dot(n), 9);
      expect(b[i]!.slide.dot(down)).toBeCloseTo(a[i]!.slide.dot(down) - 0.4 * v(1, 0, 0).dot(down), 9);
      expect(b[i]!.release).toBeCloseTo(SliceTuning.holdSeconds, 6);
    }
  });
});

describe('G3: the hold and the parting', () => {
  it('hold 0.30: nothing moves 2 mm for 0.30 s, then the upper lets go at the speeds asked for', () => {
    const c = spawn();
    const p = v(0, 1.05, 0);
    // A plane tipped 30 degrees about Z, the blade going along its level line (Z), so the slide is straight downhill.
    const n = v(Math.sin(Math.PI / 6), Math.cos(Math.PI / 6), 0);
    const part = 0.8;
    const slide = 1.2;
    gore.slice(c, p, n, slash(c, p, v(0, 0, 1), { slicePlaneNormal: n, sliceOpts: { hold: 0.3, part, slide } }));
    const pieces = halves();
    expect(pieces.length).toBeGreaterThanOrEqual(2);
    const start = pieces.map(h => h.mesh.position.clone());
    for (let f = 0; f < 17; f++) {
      step(1);
      pieces.forEach((h, i) => expect(h.mesh.position.distanceTo(start[i]!)).toBeLessThan(0.002));
    }
    // 0.283 s in: still held.
    for (const h of pieces) expect(h.releaseAt).toBeGreaterThan(0);
    step(2);
    // Let go by 0.316 s: dynamic, and moving.
    for (const h of pieces) expect(h.releaseAt).toBe(0);
    // The speeds it was given: downhill along the plane for the upper, apart across it for both.
    const down = v(0, -1, 0).addScaledVector(n, n.y).normalize();
    // The upper half is the one sliding (the dummy's loose capsules above the plane only part).
    const upper = pieces.find(h => h.slide.dot(down) > 0.1)!;
    expect(upper).toBeDefined();
    expect(upper.slide.dot(down)).toBeGreaterThan(slide * 0.9);
    expect(upper.slide.dot(down)).toBeLessThan(slide * 1.1);
    for (const h of pieces) {
      expect(Math.abs(h.slide.dot(n))).toBeGreaterThan(part * 0.9);
      expect(Math.abs(h.slide.dot(n))).toBeLessThan(part * 1.1);
    }
  });

  it('a hold is never longer than 0.6 s', () => {
    const c = spawn();
    const p = v(0, 1.05, 0);
    gore.slice(c, p, v(0, 1, 0), slash(c, p, v(1, 0, 0), { sliceOpts: { hold: 3 } }));
    for (const h of halves()) expect(h.releaseAt - ctx.time.elapsed).toBeLessThanOrEqual(KatanaSlice.holdMax + 1e-9);
  });
});

describe('G4: many pieces come apart, they do not burst', () => {
  it('let go one after another over 0.12 s, each pushed 0.4 to 0.9 m/s out from his trunk, none faster than 2.5', () => {
    const c = spawn();
    const middle = bonePos(c, B.spine);
    const now = ctx.time.elapsed;
    killFour(c, false, 0.2);
    const pieces = halves();
    const release = pieces.map(h => h.releaseAt - now).sort((a, b) => a - b);
    expect(release[0]!).toBeCloseTo(0.2, 6);
    expect(release[release.length - 1]!).toBeCloseTo(0.2 + KatanaSlice.letGo, 6);
    // One after another: no two together.
    for (let i = 1; i < release.length; i++) expect(release[i]! - release[i - 1]!).toBeGreaterThan(0.005);
    for (const h of pieces) {
      const speed = h.slide.length();
      expect(speed).toBeGreaterThanOrEqual(0.4 - 1e-9);
      expect(speed).toBeLessThanOrEqual(0.9 + 1e-9);
      expect(speed).toBeLessThanOrEqual(KatanaSlice.maxSpeed);
      // Out from the middle of his trunk, level.
      const out = v(h.side.origin.x - middle.x, 0, h.side.origin.z - middle.z);
      if (out.length() > 0.02) expect(h.slide.dot(out)).toBeGreaterThan(0);
      expect(Math.abs(h.slide.y)).toBeLessThan(1e-9);
    }
    // Once let go, nothing is thrown faster than 2.5 m/s: what it has across the floor is its push (it falls as anything falls).
    step(Math.ceil((0.2 + KatanaSlice.letGo) * 60) + 1);
    for (const h of halves()) {
      const lv = h.body!.linvel();
      expect(Math.hypot(lv.x, lv.z)).toBeLessThan(KatanaSlice.maxSpeed);
    }
  });
});

describe('G5: a cut line on a living man', () => {
  it('cuts the plate itself, tracks its transform and clears the mark with the cut', () => {
    const c = spawn();
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.38, 0.5));
    c.bones[B.chest]!.add(plate);
    const p = bonePos(c, B.chest);
    gore.cutLine!(c, p, v(0, 1, 0), false, [plate]);
    const mark = plate.children[0] as THREE.Mesh;
    expect(gore.katana.lastLine).toContain(mark);
    expect(mark.geometry.getAttribute('position').count).toBeGreaterThan(0);
    const before = mark.getWorldPosition(v(0, 0, 0));
    plate.position.x += 0.1;
    expect(mark.getWorldPosition(v(0, 0, 0)).distanceTo(before)).toBeCloseTo(0.1);
    for (let i = 0; i < KatanaGoreTuning.line.perMan; i++) {
      gore.cutLine!(c, bonePos(c, B.hips).add(v(0, -0.02, 0)), v(0, 1, 0));
    }
    expect(mark.parent).toBeNull();
  });

  it('a line 6 to 10 mm wide where the plane meets him, on his side facing the camera, and he is not hurt', () => {
    const c = spawn();
    let hurt = 0;
    c.wound = (_h: WoundHit) => { hurt++; };
    c.setBloodiness = () => { hurt++; };
    // Across his belly (the dummy's baked trunk has a gap at its chest bone).
    const p = bonePos(c, B.hips).add(v(0, -0.02, 0));
    const n = v(0.3, 1, 0.1).normalize();
    gore.cutLine!(c, p, n);
    const meshes = gore.katana.lastLine;
    expect(meshes.length).toBeGreaterThan(0);
    let quads = 0;
    for (const mesh of meshes) {
      const pos = mesh.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i += 6) {
        const a = v(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(mesh.matrixWorld);
        const b = v(pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1)).applyMatrix4(mesh.matrixWorld);
        const width = a.distanceTo(b);
        expect(width).toBeGreaterThanOrEqual(0.006);
        expect(width).toBeLessThanOrEqual(0.01);
        // On the plane, within half its width and the lift off the skin.
        expect(Math.abs(a.clone().add(b).multiplyScalar(0.5).sub(p).dot(n))).toBeLessThan(0.006);
        // The camera's side of him (to a little past side on, `line.facing`).
        const fn = v(mesh.geometry.getAttribute('normal').getX(i), mesh.geometry.getAttribute('normal').getY(i), mesh.geometry.getAttribute('normal').getZ(i))
          .transformDirection(mesh.matrixWorld);
        expect(fn.dot(camera.position.clone().sub(a).normalize())).toBeGreaterThan(KatanaGoreTuning.line.facing - 0.05);
        quads++;
      }
    }
    expect(quads).toBeGreaterThan(8);
    expect(hurt).toBe(0);
    expect(gore.owns(c)).toBe(false);
    // Three slow drips.
    expect(bloodCalls.filter(k => k === 'blood.dripFrom').length).toBe(KatanaGoreTuning.line.drips);
    // It rides him: he steps half a metre and it goes with him.
    const before = meshes.map(m => m.matrixWorld.elements[12]!);
    c.root.position.x += 0.5;
    c.root.updateMatrixWorld(true);
    step(1);
    meshes.forEach((m, i) => expect(m.matrixWorld.elements[12]! - before[i]!).toBeCloseTo(0.5, 6));
  });

  it('glow is an orange seam that drips nothing; six lines a man at most; they go with him', () => {
    const c = spawn();
    gore.cutLine!(c, bonePos(c, B.hips).add(v(0, -0.02, 0)), v(0, 1, 0), true);
    const mesh = gore.katana.lastLine[0]!;
    const m = mesh.material as THREE.MeshBasicMaterial;
    expect(m.isMeshBasicMaterial).toBe(true);
    expect(m.color.r).toBeGreaterThan(m.color.g);
    expect(m.color.g).toBeGreaterThan(m.color.b);
    expect(bloodCalls).toEqual([]);
    for (let i = 0; i < 8; i++) gore.cutLine!(c, bonePos(c, B.hips).add(v(0, -0.02, 0)), v(0.05 * i, 1, 0).normalize());
    expect(gore.katana.linesOn(c)).toBe(KatanaGoreTuning.line.perMan);
    const p = v(0, 1.1, 0);
    gore.slice(c, p, v(0, 1, 0), slash(c, p, v(1, 0, 0)));
    expect(gore.katana.linesOn(c)).toBe(0);
  });
});

describe('G6: a torn-open belly', () => {
  it('one opening 0.28 m or more from navel to flank, guts out of it, the body in one piece', () => {
    const c = spawn();
    const hits: WoundHit[] = [];
    c.wound = (h: WoundHit) => { hits.push({ ...h, point: h.point.clone(), dir: h.dir.clone(), along: h.along?.clone() }); };
    const spine = bonePos(c, B.spine);
    const from = spine.clone().add(v(0, -0.02, 0.13));
    const to = spine.clone().add(v(0.26, 0.02, 0.0));
    expect(from.distanceTo(to)).toBeGreaterThan(0.29);
    gore.tearOpen!(c, from, to, slash(c, from, v(1, 0, 0.3)));
    const craters = hits.filter(h => h.kind === WoundKind.crater);
    const gash = hits.filter(h => h.kind === WoundKind.gash);
    expect(craters.length).toBe(3);
    expect(gash.length).toBe(1);
    // How long the opening is along its line: from the first crater's near edge to the last's far edge, the gash between.
    const along = to.clone().sub(from).normalize();
    let lo = Infinity, hi = -Infinity;
    for (const h of craters) {
      const t = h.point.clone().sub(from).dot(along);
      lo = Math.min(lo, t - h.radius);
      hi = Math.max(hi, t + h.radius);
    }
    expect(hi - lo).toBeGreaterThanOrEqual(0.28);
    // Each crater meets the next through the gash: no closed skin across the opening.
    const g = gash[0]!;
    expect(g.length! * 2).toBeGreaterThanOrEqual(from.distanceTo(to) * 0.99);
    // Deep enough to show the inside.
    for (const h of craters) expect(h.depth).toBeGreaterThanOrEqual(0.12);
    // Guts out of it.
    expect(gore.ropes.hangingFrom(c.root)).toBeGreaterThanOrEqual(1);
    // One piece: nothing cut off, no halves, still his own.
    expect(c.severed.size).toBe(0);
    expect(gore.stats().halves).toBe(0);
    expect(gore.owns(c)).toBe(false);
  });

  it('the wound list keeps the three craters three: they never merge into one round hole', () => {
    const plan = tearPlan(v(0, 1, 0.12), v(0.3, 1, 0.12), v(0.15, 1, 0), 1, newTearPlan());
    const data = new Float32Array(16 * 16 * 4);
    const book = new WoundBook(data, 0, () => {});
    for (const c of plan.centres) {
      const w = newWoundSpec();
      w.kind = WoundKind.crater;
      w.cx = c.x; w.cy = c.y; w.cz = c.z;
      w.nx = plan.inward.x; w.ny = plan.inward.y; w.nz = plan.inward.z;
      w.radius = plan.radius;
      w.depth = plan.depth;
      w.limit = plan.radius;
      book.add(w);
    }
    expect(book.count).toBe(3);
    expect(WOUND_TEXELS * MAX_WOUNDS).toBeGreaterThan(0);
  });

  it('a 15 N·s katana kill in the belly never tears the waist (tearsWaist)', () => {
    for (const type of ['slash', 'melee'] as const) {
      const d = { amount: 200, type, point: v(0, 1, 0), dir: v(1, 0, 0), force: 15, source: 'katana' } as DamageInfo;
      expect(tearsWaist(d, 'abdomen', 15, () => 0)).toBe(false);
    }
  });
});

describe('G7: the throat spray', () => {
  it('three beats in 0.6 s, each weaker, the first reaching 1.0 to 1.4 m, and a 2.5 s rope that goes on from the ragdoll', () => {
    const c = spawn(0, 0, 0);
    const dir = v(-0.8, 0.2, 0.4).normalize();
    const beats: { t: number; strength: number; far: number }[] = [];
    const t0 = ctx.time.elapsed;
    const record = () => {
      const b = gore.katana.lastBeat;
      const height = b.origin.y;
      const far = Math.max(...b.velocities.map(u => landing(u.length(), height, Math.asin(u.y / u.length()))));
      if (beats.length === 0 || beats[beats.length - 1]!.strength !== b.strength) beats.push({ t: ctx.time.elapsed - t0, strength: b.strength, far });
    };
    gore.throatSpray!(c, dir);
    record();
    expect(gore.spurts.pumping).toBe(1);
    for (let f = 0; f < 40; f++) {
      step(1);
      record();
    }
    expect(beats.length).toBe(3);
    expect(beats[2]!.t).toBeLessThan(0.6);
    expect(beats[1]!.strength).toBeLessThan(beats[0]!.strength);
    expect(beats[2]!.strength).toBeLessThan(beats[1]!.strength);
    expect(beats[0]!.far).toBeGreaterThanOrEqual(1.0);
    expect(beats[0]!.far).toBeLessThanOrEqual(1.4);
    expect(beats[1]!.far).toBeLessThan(beats[0]!.far);
    // He dies and falls: the rope goes on from his neck.
    gore.ragdoll(c);
    step(60);
    expect(gore.spurts.pumping).toBe(1);
    // 2.5 s: still pumping just before, stopped just after.
    step(Math.floor((KatanaGoreTuning.throat.rope - (ctx.time.elapsed - t0)) * 60) - 3);
    expect(gore.spurts.pumping).toBe(1);
    step(6);
    expect(gore.spurts.pumping).toBe(0);
    // A sheet thrown at a wall within 2.5 m and drops for the floor.
    expect(bloodCalls).toContain('blood.bigRay');
    expect(bloodCalls.filter(k => k === 'blood.droplet').length).toBeGreaterThan(20);
  });

  it('with a hand at his throat it squeezes out between the fingers at 0.6 of the strength', () => {
    const c = spawn();
    const at = gore.katana.throatOf(c, new THREE.Vector3());
    // His left hand to his throat.
    const hand = c.bones[B.handL]!;
    hand.parent!.updateWorldMatrix(true, false);
    hand.position.copy(hand.parent!.worldToLocal(at.clone().add(v(0, 0, 0.03))));
    c.root.updateMatrixWorld(true);
    gore.throatSpray!(c, v(0, 0.1, 1));
    expect(gore.katana.lastBeat.held).toBe(true);
    expect(gore.katana.lastBeat.strength).toBeCloseTo(KatanaGoreTuning.throat.clutch * beatStrength(0), 6);
  });

  it('pulse (the disarm\'s man on his knees): a squirt on each heartbeat, one or two jets and the rope, weaker each beat, no fan', () => {
    const c = spawn(0, 0, 0);
    const P = KatanaGoreTuning.pulse;
    // The heartbeats: at least three, each weaker, each gap a little longer (the heart slowing).
    expect(P.strength.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < P.strength.length; i++) {
      expect(pulseStrength(i)).toBeLessThan(pulseStrength(i - 1));
      if (i > 1) expect(pulseAt(i) - pulseAt(i - 1)).toBeGreaterThan(pulseAt(i - 1) - pulseAt(i - 2));
    }
    expect(pulseStrength(P.strength.length)).toBe(0);
    const pulses: number[] = [];
    const pulse = gore.spurts.pulse.bind(gore.spurts);
    gore.spurts.pulse = (id: number, power: number) => { pulses.push(power); pulse(id, power); };
    const beats: { t: number; strength: number; jets: number; drops: number }[] = [];
    const t0 = ctx.time.elapsed;
    const jets0 = bloodCalls.filter(k => k === 'fx.bloodJet').length;
    const record = () => {
      const b = gore.katana.lastBeat;
      if (beats.length === 0 || beats[beats.length - 1]!.strength !== b.strength) {
        beats.push({ t: ctx.time.elapsed - t0, strength: b.strength, jets: b.jets, drops: b.velocities.length });
      }
    };
    const wounds0 = bloodCalls.filter(k => k === 'surfaceBlood.bleedWound').length;
    gore.throatSpray!(c, v(0, 0.2, 1).normalize(), { pulse: true });
    record();
    // The rope at once, and three streams of blood down his front (the throat and either side of it on his chest).
    expect(gore.spurts.pumping).toBe(1);
    expect(bloodCalls.filter(k => k === 'surfaceBlood.bleedWound').length - wounds0).toBe(3);
    for (let f = 0; f < Math.ceil((pulseAt(P.strength.length - 1) + 0.1) * 60); f++) {
      step(1);
      record();
    }
    expect(beats).toHaveLength(P.strength.length);
    for (let i = 0; i < beats.length; i++) {
      expect(beats[i]!.t).toBeCloseTo(pulseAt(i), 1);
      // One or two jets: never the fan's five, and no fx streaks (the jets are streams of drops).
      expect(beats[i]!.jets).toBeGreaterThanOrEqual(1);
      expect(beats[i]!.jets).toBeLessThanOrEqual(2);
      if (i > 0) {
        expect(beats[i]!.strength).toBeLessThan(beats[i - 1]!.strength);
        expect(beats[i]!.drops).toBeLessThanOrEqual(beats[i - 1]!.drops);
      }
    }
    expect(bloodCalls.filter(k => k === 'fx.bloodJet').length - jets0).toBe(0);
    expect(bloodCalls).not.toContain('blood.bigRay');
    expect(bloodCalls).not.toContain('fx.bloodMist');
    // The rope pushed on every later beat, weaker each time; the streams down his front fed on each.
    expect(pulses).toHaveLength(P.strength.length - 1);
    for (let i = 1; i < pulses.length; i++) expect(pulses[i]!).toBeLessThan(pulses[i - 1]!);
    expect(bloodCalls.filter(k => k === 'surfaceBlood.bleedWound').length - wounds0).toBe(3 * P.strength.length);
    // The rope runs out about when he falls.
    step(Math.ceil((P.rope - (ctx.time.elapsed - t0)) * 60) + 3);
    expect(gore.spurts.pumping).toBe(0);
  });

  it('the launch speed puts a drop where it is asked', () => {
    for (const h of [1.2, 1.45, 1.6]) expect(landing(launchSpeed(1.2, h, 0.2), h, 0.2)).toBeCloseTo(1.2, 3);
  });
});

describe('G8: the blood shake\'s line', () => {
  it('a line of drops of the asked length on the floor, and six in the air', () => {
    const from = v(0.5, 1.0, 0.3);
    const dir = v(1, -0.2, 0.5).normalize();
    gore.flickLine!(from, dir, 1.4);
    expect(bloodCalls.filter(k => k === 'blood.droplet').length).toBe(KatanaGoreTuning.flick.airDrops);
    step(2);
    const line = splats.filter(s => s.how === 'cast');
    expect(line.length).toBe(1);
    expect(line[0]!.size).toBeGreaterThan(1.4 * 0.9);
    expect(line[0]!.size).toBeLessThan(1.4 * 1.1);
    // On the floor, its middle half the length on from under the point.
    expect(line[0]!.point.y).toBeCloseTo(0, 2);
    expect(line[0]!.normal.y).toBeGreaterThan(0.99);
    const level = v(dir.x, 0, dir.z).normalize();
    expect(line[0]!.point.clone().sub(v(from.x, 0, from.z)).dot(level)).toBeCloseTo(0.7, 2);
  });

  it('the energy blade\'s is a scorch of the asked length that fades in 2 s', () => {
    gore.flickLine!(v(0, 1, 0), v(0, 0, 1), 0.9, 'scorch');
    const [mesh] = gore.katana.scorchMeshes;
    expect(mesh).toBeDefined();
    mesh!.geometry.computeBoundingBox();
    const box = mesh!.geometry.boundingBox!;
    expect(box.max.x - box.min.x).toBeCloseTo(0.9, 3);
    expect(mesh!.position.y).toBeLessThan(0.01);
    expect(mesh!.position.y).toBeGreaterThan(0);
    step(118);
    expect(gore.katana.scorchMeshes.length).toBe(1);
    step(4);
    expect(gore.katana.scorchMeshes.length).toBe(0);
    expect(bloodCalls).toEqual([]);
  });
});

describe('G9: the energy blade spills not one drop', () => {
  it('no blood call from a vaporizing many-plane cut, a precut one, the seam, the torn belly, the throat or the scorch', () => {
    const a = spawn();
    killFour(a, true);
    const b = spawn(3);
    gore.precut!(b, fourPlanes(b));
    step(4);
    killFour(b, true);
    const c = spawn(-3);
    gore.cutLine!(c, bonePos(c, B.hips).add(v(0, -0.02, 0)), v(0.2, 1, 0).normalize(), true);
    const spine = bonePos(c, B.spine);
    gore.tearOpen!(c, spine.clone().add(v(0, 0, 0.13)), spine.clone().add(v(0.28, 0, 0)), slash(c, spine, v(1, 0, 0), { vaporize: true }));
    gore.throatSpray!(c, v(1, 0.2, 0), { vaporize: true });
    gore.flickLine!(v(0, 1, 0), v(1, 0, 0), 1, 'scorch');
    step(90);
    expect(bloodCalls).toEqual([]);
    expect(gore.spurts.pumping).toBe(0);
    expect(gore.ropes.hangingFrom(c.root)).toBe(0);
  });
});

describe('the pure pieces', () => {
  it('planeSegments keeps only what faces the eye', () => {
    const g = new THREE.SphereGeometry(0.2, 24, 16);
    const out: number[] = [];
    const pos = g.getAttribute('position').array;
    const index = g.getIndex()!.array;
    const all = planeSegments(pos, index, g.getIndex()!.count / 3, v(0, 0, 0), v(0, 1, 0), v(0, 0, 5), -2, out);
    const front = planeSegments(pos, index, g.getIndex()!.count / 3, v(0, 0, 0), v(0, 1, 0), v(0, 0, 5), 0.05, out);
    expect(all).toBeGreaterThan(20);
    expect(front).toBeGreaterThan(all * 0.3);
    expect(front).toBeLessThan(all * 0.6);
    for (let i = 0; i < front; i++) expect(out[i * 9 + 2]! + out[i * 9 + 5]!).toBeGreaterThan(0);
  });
});

/** A body the pool gives back and spawns again, as `Character` is: the same instance, its life counted on. */
class Pooled extends TestDummy {
  epoch = 0;
  override release(): void {
    this.epoch++;
    this.root.removeFromParent();
  }
}

describe('fix round (review of e74bf73ec)', () => {
  it('1: a pooled body spawned again at once has none of the last man\'s line, spray, rope or precut', () => {
    for (const told of [true, false]) {
      gore.clear();
      const c = spawn(0, 0, 0, Pooled);
      gore.cutLine!(c, bonePos(c, B.hips).add(v(0, -0.02, 0)), v(0.2, 1, 0).normalize(), true);
      gore.throatSpray!(c, v(1, 0.2, 0));
      gore.precut!(c, fourPlanes(c));
      step(2);
      expect(gore.katana.linesOn(c)).toBe(1);
      expect(gore.spurts.pumping).toBe(1);
      // Given back (the game tells gore first; a body could also come back without it) and spawned again before gore's next frame.
      if (told) gore.releaseChar(c);
      c.release();
      c.root.position.set(10, 0, 0);
      scene.add(c.root);
      c.root.updateMatrixWorld(true);
      step(14);
      expect(gore.katana.linesOn(c)).toBe(0);
      expect(gore.katana.sprayCount).toBe(0);
      expect(gore.spurts.pumping).toBe(0);
      expect(gore.sliced.precuts).toBe(0);
      // And a slice of the new man is cut from him, not from the old precut.
      killFour(c);
      expect(gore.sliced.lastKatana).toBe('fresh');
    }
  });

  it('2: four planes with the plain hold: every piece stays within 2 mm until its own release', () => {
    const c = spawn();
    const [a, ...more] = fourPlanes(c);
    gore.slice(c, a!.point, a!.normal, slash(c, a!.point, v(1, 0, 0), { sliceOpts: { more } }));
    const pieces = halves();
    expect(pieces.length).toBeGreaterThanOrEqual(6);
    const start = pieces.map(h => h.mesh.position.clone());
    let checked = 0;
    const frames = Math.ceil((SliceTuning.holdSeconds + KatanaSlice.letGo + 0.05) * 60);
    for (let f = 0; f < frames; f++) {
      const held = pieces.map(h => h.releaseAt > 0);
      step(1);
      pieces.forEach((h, i) => {
        // Held through the whole of that frame: it has not moved.
        if (held[i] && h.releaseAt > 0) {
          expect(h.mesh.position.distanceTo(start[i]!)).toBeLessThan(0.002);
          checked++;
        }
      });
    }
    expect(checked).toBeGreaterThan(pieces.length * 4);
    for (const h of pieces) expect(h.releaseAt).toBe(0);
  });

  it('3: a precut is cut afresh when his head has turned 45 degrees, though no joint has moved', () => {
    const c = spawn();
    gore.precut!(c, fourPlanes(c));
    step(4);
    c.bones[B.head]!.rotation.y += Math.PI / 4;
    c.root.updateMatrixWorld(true);
    killFour(c);
    expect(gore.sliced.lastKatana).toBe('fresh');
  });

  it('4: the rising split gets the speeds asked for along their lines: part 1.2 and slide 0.8 within 10%', () => {
    const c = spawn();
    const p = bonePos(c, B.hips).add(v(0, 0.05, 0));
    const n = v(0.81, 0.58, 0).normalize();
    const dir = v(-0.5, 0.8, -0.3).normalize();
    gore.slice(c, p, n, slash(c, p, dir, { slicePlaneNormal: n, sliceOpts: { part: 1.2, slide: 0.8 } }));
    const down = v(0, -1, 0).addScaledVector(n, n.y).normalize();
    const upper = halves().find(h => h.slide.dot(down) > 0.1);
    expect(upper).toBeDefined();
    expect(upper!.slide.dot(down)).toBeGreaterThan(0.8 * 0.9);
    expect(upper!.slide.dot(down)).toBeLessThan(0.8 * 1.1);
    for (const h of halves()) {
      expect(Math.abs(h.slide.dot(n))).toBeGreaterThan(1.2 * 0.9);
      expect(Math.abs(h.slide.dot(n))).toBeLessThan(1.2 * 1.1);
      expect(h.slide.length()).toBeLessThanOrEqual(KatanaSlice.maxSpeed + 1e-9);
    }
  });

  it('5: a vaporizing four-plane cut on a full field keeps every piece not sinking under the hard cap', () => {
    const live = () => halves().filter(h => h.sinking < 0).length;
    for (let i = 0; i < 12 && live() < SliceTuning.hardCap; i++) killFour(spawn(i * 2 - 12, 4));
    expect(live()).toBeGreaterThanOrEqual(SliceTuning.hardCap - 8);
    killFour(spawn(0, -4), true);
    expect(live()).toBeLessThanOrEqual(SliceTuning.hardCap);
    // And the energy blade's pieces were made: the room came from the oldest steady pieces.
    expect(halves().filter(h => h.sinking < 0 && h.vapor >= 0).length).toBeGreaterThanOrEqual(4);
  });

  it('7: the shake\'s drops on the floor run the whole length asked for, first to last', () => {
    const from = v(0.5, 1.0, 0.3);
    const dir = v(1, -0.2, 0.5).normalize();
    gore.flickLine!(from, dir, 1.2);
    step(3);
    const level = v(dir.x, 0, dir.z).normalize();
    const drops = splats.filter(s => s.how === undefined && s.normal.y > 0.99);
    expect(drops.length).toBeGreaterThanOrEqual(KatanaGoreTuning.flick.lineDrops);
    const along = drops.map(s => s.point.clone().sub(v(from.x, 0, from.z)).dot(level));
    expect(Math.max(...along) - Math.min(...along)).toBeGreaterThan(1.2 * 0.9);
    expect(Math.max(...along) - Math.min(...along)).toBeLessThan(1.2 * 1.1);
  });
});
