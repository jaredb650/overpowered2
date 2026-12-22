/**
 * Temporary cavitation on a real `Character` (gore/cavitation.ts; docs/notes/wounds.md, "Temporary cavitation"): the
 * swell is drawn only by the wounded skin program, so a body with no wound yet must go on it while a pulse lives, and
 * each pulse's three texels must say where, how big, how wide the balloon and where the head keeps still.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from './archetypes';
import { Character, SeveredPart, type ArchetypeData } from './Character';
import { MAX_WOUNDS, WOUND_TEXELS, WoundKind } from './anatomy/wounds';
import { OPEN_HEAD_TEXELS, OPEN_TEXELS, OpenDepth } from './anatomy/open';
import { CAV_TEXELS, EXTRA_CAV, EXTRA_OPEN, EXTRA_PARAMS, EXTRA_WOUNDS } from './anatomy/glsl';
import { HumanoidBone as B, type RigDef } from './rig';
import { CavitationTuning, headRingRadius } from '../gore/cavitation';
import { Gore4 } from '../core/gore4';
import { makeCtx } from '../sandbox/harness';
import { Family } from '../gore/damageFamily';
import { ImpactReveal } from './anatomy/impactReveal';
import { WoundPlanner } from '../gore/wounds';

/** The least an archetype needs to stand a real Character up in Node, with its plain and wounded programs told apart. */
function archetype(): ArchetypeData {
  const def = archetypeById('husk');
  const rig: RigDef = rigFor(def);
  const count = rig.bones.length;
  const bindPositions: THREE.Vector3[] = [];
  for (let i = 0; i < count; i++) {
    const b = rig.bones[i]!;
    const p = new THREE.Vector3(b.offset[0], b.offset[1], b.offset[2]);
    if (b.parent >= 0) p.add(bindPositions[b.parent]!);
    bindPositions.push(p);
  }
  const children: number[][] = Array.from({ length: count }, () => []);
  for (let i = 0; i < count; i++) if (rig.bones[i]!.parent >= 0) children[rig.bones[i]!.parent]!.push(i);
  const geo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  const verts = geo.attributes.position!.count;
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(verts * 4), 4));
  const weights = new Float32Array(verts * 4);
  for (let i = 0; i < verts; i++) weights[i * 4] = 1;
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  const plain = new THREE.MeshBasicMaterial({ name: 'plain' });
  const wounded = new THREE.MeshBasicMaterial({ name: 'wounded' });
  let data!: ArchetypeData;
  data = {
    id: 'husk', def, rig,
    model: {
      meta: { skeleton: rig.bones.map(b => ({ name: b.name, parent: b.parent })), rigBoneCount: count },
      lods: [geo, geo, geo], far: null, capByBone: new Map(), chains: new Map(),
    } as unknown as ArchetypeData['model'],
    material: plain,
    woundMaterial: wounded,
    woundDiscardMaterial: wounded,
    farMaterial: plain,
    interior: null,
    interiorMaterial: null,
    backingMaterial: null,
    time: { elapsed: 0 },
    boneCount: count,
    bindInverses: bindPositions.map(p => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z)),
    bindPositions,
    children,
    acquireLimb: () => new SeveredPart(data),
  };
  return data;
}

describe('whole-body blood on the skin', () => {
  it('keeps both inner meshes lazy for surface blood, and builds just the selected level for a new hole', () => {
    const a = archetype();
    a.fleshy = true;
    let full = 0, far = 0;
    Object.defineProperties(a, {
      interior: { get() { full++; return a.model.lods[0]; } },
      interiorFar: { get() { far++; return a.model.lods[1]; } },
    });
    a.interiorMaterial = a.backingMaterial = a.material;
    const c = new Character(a);
    c.setBloodiness(0.7);
    c.setBloodMapLayer(1);
    expect(c.bloodiness).toBeCloseTo(0.7);
    expect([full, far]).toEqual([0, 0]);
    c.root.updateMatrixWorld(true);
    const point = c.bones[B.chest]!.getWorldPosition(new THREE.Vector3());
    expect(c.openPatch(B.chest, point, 0.1)).toBe(true);
    expect(full).toBeGreaterThan(0);
    expect(far).toBe(0);
    c.reset();
  });

  it('counts each hit immediately but only draws what has soaked in on the world clock', () => {
    const a = archetype();
    a.interior = new THREE.BufferGeometry();
    const c = new Character(a);
    const drawn = () => {
      c.skeleton.update();
      return c.skeleton.boneMatrices![a.boneCount * 16 + EXTRA_PARAMS * 4]!;
    };
    a.time.elapsed = 20;
    c.setBloodiness(0.6);
    expect(drawn()).toBe(0);
    a.time.elapsed += 0.75;
    expect(drawn()).toBeCloseTo(0.25);
    c.setBloodiness(c.bloodiness + 0.4);
    expect(c.bloodiness).toBe(1);
    expect(drawn()).toBeCloseTo(0.25);
    c.setBonesFrozen(true);
    a.time.elapsed += 0.75;
    expect(drawn()).toBeCloseTo(0.5);
    a.time.elapsed += 2;
    expect(drawn()).toBe(1);
    // Reclaiming the wound map should not switch on the entire fallback stain in a single frame.
    c.setBloodMapLayer(1);
    c.setBloodMapLayer(0);
    expect(c.bloodiness).toBe(1);
    expect(drawn()).toBe(0);
    a.time.elapsed += 0.75;
    expect(drawn()).toBeCloseTo(0.25);
    c.reset();
    a.time.elapsed += 4;
    expect(drawn()).toBe(0);
    expect(c.bloodiness).toBe(0);
  });
});

describe('temporary cavitation on a body', () => {
  it('puts a body with no wound on the wounded program while the pulse lives (only it draws the swell)', () => {
    const a = archetype();
    const c = new Character(a);
    c.root.updateMatrixWorld(true);
    expect(c.mesh.material).toBe(a.material);
    c.cavitate(B.chest, new THREE.Vector3(0, 1.3, 0.15), new THREE.Vector3(0, 0, -1), undefined, 0.2, 0.1, 0.3, 0.35, 'head');
    expect(c.mesh.material).toBe(a.woundMaterial);
    // Still on it at another level of detail while the pulse lives.
    c.setLod(1, true);
    expect(c.mesh.material).toBe(a.woundMaterial);
    // Past its life the slot frees, and the next change of detail puts the plain program back.
    (a.time as { elapsed: number }).elapsed = CavitationTuning.life + 0.01;
    c.skeleton.update();
    c.setLod(0, true);
    expect(c.mesh.material).toBe(a.material);
  });

  it('keeps a big swell when smaller ones come after it: the weakest slot is the one reused', () => {
    const a = archetype();
    const c = new Character(a);
    c.root.updateMatrixWorld(true);
    const time = a.time as { elapsed: number };
    const at = new THREE.Vector3(0, 1.3, 0.15), into = new THREE.Vector3(0, 0, -1);
    const heights = (c as unknown as { cavHeight: Float32Array }).cavHeight;
    c.cavitate(B.chest, at, into, undefined, 0.2, 0.1, 0.3);
    time.elapsed = 0.05;
    for (let i = 0; i < 4; i++) {
      c.cavitate(B.chest, at, into, undefined, 0.01, 0.05, 0.3);
      time.elapsed += 0.01;
    }
    expect(Math.max(...heights)).toBeCloseTo(0.2, 6);
    // Two placed on one frame keep each other: a swell still rising counts at its peak.
    const b = new Character(archetype());
    b.root.updateMatrixWorld(true);
    b.cavitate(B.chest, at, into, undefined, 0.2, 0.1, 0.3);
    b.cavitate(B.spine, at, into, undefined, 0.1, 0.1, 0.3);
    b.cavitate(B.chest, at, into, undefined, 0.05, 0.1, 0.3);
    b.cavitate(B.chest, at, into, undefined, 0.02, 0.1, 0.3);
    const bh = [...(b as unknown as { cavHeight: Float32Array }).cavHeight].sort((x, y) => y - x);
    expect(bh[0]).toBeCloseTo(0.2, 6);
    expect(bh[1]).toBeCloseTo(0.1, 6);
  });

  it('writes the girth and the bone that keeps still in the third texel, and the height on the world clock', () => {
    const a = archetype();
    const c = new Character(a);
    c.root.updateMatrixWorld(true);
    c.cavitate(B.chest, new THREE.Vector3(0, 1.3, 0.15), new THREE.Vector3(0, 0, -1), undefined, 0.2, 0.1, 0.3, 0.35, 'head');
    const d = c.skeleton.boneMatrices!;
    const o = (c as unknown as { extras: number }).extras + EXTRA_CAV * 4;
    expect(CAV_TEXELS).toBe(3);
    expect(d[o + 7]).toBeCloseTo(0.1, 6); // width
    expect(d[o + 8]).toBeCloseTo(0.35, 6); // girth
    // The head keeps still: the fade sits at the base of the neck, 12 cm wide on a 1.85 m body.
    expect(d[o + 9]).toBeCloseTo(a.bindPositions[B.neck]!.y, 5);
    expect(d[o + 10]).toBeCloseTo(CavitationTuning.headFade * 0.5 * (a.rig.height / 1.85), 6);
    expect(Math.hypot(d[o + 4]!, d[o + 5]!, d[o + 6]!)).toBeCloseTo(0.3, 5); // the path, as long as it reaches
    (a.time as { elapsed: number }).elapsed = CavitationTuning.rise;
    c.skeleton.update();
    expect(d[o + 3]).toBeCloseTo(0.2, 4); // at its peak
    // No girth given: the bump's width, and the head moves too.
    c.cavitate(B.chest, new THREE.Vector3(0, 1.3, 0.15), new THREE.Vector3(0, 0, -1), undefined, 0.2, 0.1, 0.3);
    const o2 = o + CAV_TEXELS * 4;
    expect(d[o2 + 8]).toBeCloseTo(0.1, 6);
    expect(d[o2 + 9]).toBe(0);
    expect(d[o2 + 10]).toBe(0);
  });
});

describe('a head swelling to burst (owner, 2026-12-03)', () => {
  it('runs a quarter slower than a body swell: its peak at 50 ms, its life 625 ms; a body swell keeps 40 and 500', () => {
    const T = CavitationTuning;
    expect(T.headSlow).toBe(1.25);
    const a = archetype();
    const c = new Character(a);
    c.root.updateMatrixWorld(true);
    const time = a.time as { elapsed: number };
    const at = new THREE.Vector3(0, 1.7, 0.1), into = new THREE.Vector3(0, 0, -1);
    c.cavitate(B.head, at, into, undefined, 0.1, 0.05, 0.25, 0.2, 'body', T.headSlow);
    c.cavitate(B.chest, new THREE.Vector3(0, 1.3, 0.15), into, undefined, 0.1, 0.05, 0.3, 0.2, 'head');
    const d = c.skeleton.boneMatrices!;
    const o = (c as unknown as { extras: number }).extras + EXTRA_CAV * 4 + 3;
    const head = () => d[o]!, body = () => d[o + CAV_TEXELS * 4]!;
    time.elapsed = T.rise;
    c.skeleton.update();
    expect(body()).toBeCloseTo(0.1, 5);
    expect(head()).toBeLessThan(0.1 * 0.97);
    time.elapsed = T.rise * T.headSlow;
    c.skeleton.update();
    expect(head()).toBeCloseTo(0.1, 5);
    // The body's is gone at 500 ms; the head's lives on to 625.
    time.elapsed = T.life + 0.001;
    c.skeleton.update();
    expect(body()).toBe(0);
    const live = (c as unknown as { cavLive: number });
    expect(live.cavLive).toBe(1);
    time.elapsed = T.life * T.headSlow + 0.001;
    c.skeleton.update();
    expect(live.cavLive).toBe(0);
    expect(head()).toBe(0);
  });

  it('tears a ring open where the round went in, growing to its full size by the burst, and then stops', () => {
    const T = CavitationTuning;
    const a = archetype();
    // An opening needs an inner body to show; the stand-in skin does for one here.
    (a as { interior: THREE.BufferGeometry | null }).interior = a.model.lods[0]!;
    (a as { interiorMaterial: THREE.Material | null }).interiorMaterial = new THREE.MeshBasicMaterial();
    (a as { backingMaterial: THREE.Material | null }).backingMaterial = new THREE.MeshBasicMaterial();
    const c = new Character(a);
    c.root.updateMatrixWorld(true);
    const time = a.time as { elapsed: number };
    const r = 0.1;
    expect(c.tearHead(B.head, new THREE.Vector3(0, a.bindPositions[B.head]!.y, 0.1), r)).toBe(true);
    expect(c.openings).toBe(1);
    const opens = (c as unknown as { opens: { radius(i: number): number } }).opens;
    expect(opens.radius(0)).toBeCloseTo(r * T.ringFrom, 6);
    c.cavitate(B.head, new THREE.Vector3(0, 1.7, 0.1), new THREE.Vector3(0, 0, -1), undefined, 0.1, 0.05, 0.25, 0.2, 'body', T.headSlow);
    time.elapsed = T.headBeat * 0.3;
    c.skeleton.update();
    const early = opens.radius(0);
    expect(early).toBeGreaterThan(r * (T.ringFrom + (T.ringTo - T.ringFrom) * 0.5));
    time.elapsed = T.headBeat;
    c.skeleton.update();
    expect(opens.radius(0)).toBeCloseTo(r * T.ringTo, 6);
    // One opening grown in place, not a new one a frame; done growing, it is not stepped again.
    expect(c.openings).toBe(1);
    expect((c as unknown as { ringHead: number }).ringHead).toBe(0);
  });
});

it('keeps the earlier 12 ms compression and 40 ms peak with contact4 disabled', () => {
  const a = archetype(), c = new Character(a);
  const point = new THREE.Vector3(0, 1.3, 0.15), normal = new THREE.Vector3(0, 0, 1);
  const offset = a.boneCount * 16 + EXTRA_CAV * 4 + 3;
  const sample = (t: number) => {
    a.time.elapsed = t;
    c.skeleton.update();
    return c.skeleton.boneMatrices![offset]!;
  };
  const enabled = Gore4.contact;
  try {
    Gore4.contact = false;
    c.cavitate(B.chest, point, normal.clone().negate(), { point, normal, part: -1, mask: 1 }, 0.2, 0.1, 0.3, 0.35, 'head');
  } finally {
    Gore4.contact = enabled;
  }
  expect(sample(0)).toBeCloseTo(-0.018, 6);
  expect(sample(0.012)).toBeCloseTo(0, 6);
  expect(sample(1 / 60)).toBeGreaterThan(0);
  expect(sample(CavitationTuning.rise)).toBeCloseTo(0.2, 6);
  expect(sample(CavitationTuning.life)).toBe(0);
});

describe('local surface contact', () => {
  const point = new THREE.Vector3(0, 1.3, 0.15), normal = new THREE.Vector3(0, 0, 1);
  const skin = { point, normal, part: -1, mask: 1 };
  const dir = normal.clone().negate();

  function probe() {
    const a = archetype(), c = new Character(a);
    const offset = a.boneCount * 16 + EXTRA_CAV * 4;
    const at = (ms: number, slot = 0) => {
      a.time.elapsed = ms * 0.001;
      c.skeleton.update();
      const d = c.skeleton.boneMatrices!, o = offset + slot * CAV_TEXELS * 4;
      return { height: d[o + 3]!, press: Math.max(0, -d[o + 11]!) };
    };
    return { a, c, at };
  }

  it.each(['smg', 'harrow', 'awl', 'shotgun'])('loads the real %s path for two frames before release', source => {
    const { c, at } = probe();
    const planner = new WoundPlanner(makeCtx(), () => false, () => {});
    c.root.updateMatrixWorld(true);
    const group = source === 'shotgun';
    for (let i = 0; i < (group ? 6 : 1); i++) {
      planner.onBody(c, { amount: 1, type: group ? 'pellet' : 'bullet', source, dir, force: 1,
        point, bone: B.chest, region: 'chest', surface: skin, from: new THREE.Vector3(0, 1.3, 2) }, 0.2);
    }
    planner.flushPellets();
    c.setBonesFrozen(true);
    const [start, loaded, easing, peak, fall] = [0, 17, 33, 67, 100].map(ms => at(ms));
    expect(start!.height).toBeLessThan(-0.015);
    expect(loaded!.height).toBeLessThan(start!.height);
    expect(easing!.height).toBeGreaterThan(loaded!.height);
    expect(easing!.height).toBeLessThan(-0.007);
    expect(peak!.height).toBeGreaterThan(0.01);
    expect(fall!.height).toBeLessThan(peak!.height);
    expect(fall!.height).toBeGreaterThan(0);
    expect(at(250).press).toBe(0);
    expect(at(500).height).toBe(0);
  });

  it('preserves the two leading poses when the first two draws arrive at 20 Hz', () => {
    const { c, at } = probe();
    c.cavitate(B.chest, point, dir, skin, 0.12, 0.06, 0.3);
    const first = at(50);
    expect(first.height).toBeLessThan(-0.02);
    expect(at(50)).toEqual(first);
    const next = at(100);
    expect(next.height).toBeCloseTo(0.12, 5);
    expect(at(100)).toEqual(next);
    expect(at(133).press).toBe(0);
    expect(at(500).height).toBe(0);
  });

  it('does not replay late contact on a hidden body or borrow time from the next hit', () => {
    const { c, at } = probe();
    c.cavitate(B.chest, point, dir, skin, 0.12, 0.06, 0.3);
    const late = at(105);
    expect(late.height).toBeGreaterThan(0);
    expect(late.height).toBeLessThan(0.12);
    c.cavitate(B.chest, point, dir, skin, 0.08, 0.05, 0.3);
    expect(at(105, 1).height).toBeLessThan(-0.02);
    expect(at(105)).toEqual(late);
    c.reset();
    c.cavitate(B.chest, point, dir, skin, 0.08, 0.05, 0.3);
    expect(at(105).height).toBeLessThan(-0.02);
  });

  it('keeps the first timing on a paused clock, accepts a rapid followup, then clears on reuse', () => {
    const { c, at } = probe();
    c.cavitate(B.chest, point, dir, skin, 0.12, 0.06, 0.3);
    const before = at(56);
    c.cavitate(B.chest, point, dir, skin, 0.013, 0.015, 0.3);
    expect(at(56)).toEqual(before);
    expect(at(56, 1).height).toBeLessThan(0);
    expect(at(73).height).toBeGreaterThan(0.11);
    expect(at(73, 1).height).toBeLessThan(-0.02);
    c.reset();
    for (const slot of [0, 1]) expect(at(75, slot).height).toBe(0);
  });

  it('leaves heads, scripted pulses and equipment outside the new phase', () => {
    const { c, at } = probe();
    c.cavitate(B.head, point, dir, skin, 0.1, 0.1, 0.3);
    c.cavitate(B.upperArmL, point, dir, undefined, 0.04, 0.08, 0.14, 0.1, 'none', 1.6);
    c.cavitate(B.chest, point, dir, { ...skin, part: 1 }, 0.1, 0.1, 0.3);
    for (const slot of [0, 1, 2]) expect(at(0, slot).height).toBe(0);
    for (const slot of [0, 1, 2]) expect(at(17, slot).height).toBeGreaterThan(0);
  });
});

describe('a head wound opening during cavitation', () => {
  function setup() {
    const a = archetype();
    a.interior = a.interiorFar = a.model.lods[0]!;
    a.interiorFar.userData.face = { scale: 1 };
    a.interiorMaterial = a.backingMaterial = a.material;
    const c = new Character(a);
    c.root.updateMatrixWorld(true);
    const point = a.bindPositions[B.head]!.clone().add(new THREE.Vector3(0, 0.08, 0.1));
    const dir = new THREE.Vector3(0, 0, -1);
    const hit = { bone: B.head, kind: WoundKind.hole, point, dir, radius: 0.016, depth: 0.06, ragged: 0.4 };
    const frame = (elapsed: number) => {
      a.time.elapsed = elapsed;
      c.skeleton.update();
      return c.skeleton.boneTexture!.image.data as Float32Array;
    };
    const base = a.boneCount * 16;
    return { c, hit, frame, base, wound: base + EXTRA_WOUNDS * 4,
      patch: base + (EXTRA_OPEN + OPEN_HEAD_TEXELS) * 4, pulse: base + EXTRA_CAV * 4 + 3 };
  }

  it('keeps the full pulse, channel direction and permanent damage while fresh layers open on a still pose', () => {
    const { c, hit, frame, base, wound, patch, pulse } = setup();
    const exit = wound + WOUND_TEXELS * 4, section = patch + OPEN_TEXELS * 4;
    c.wound(hit);
    c.wound({ ...hit, kind: WoundKind.exit, point: hit.point.clone().setZ(-0.1), dir: hit.dir.clone().negate(),
      channel: new THREE.Vector3(0, 0, 0.2), radius: 0.04 });
    c.openPatch(B.head, hit.point, 0.05, OpenDepth.toBone);
    c.openCranium(new THREE.Vector3(0, 0.12, 0), new THREE.Vector3(0, 0.05, 0), 0.176, true, 0);
    c.cavitate(B.head, hit.point, hit.dir, undefined, 0.015, 0.05, 0.24);
    const data = c.skeleton.boneMatrices!;
    const start = frame(0);
    expect(start[wound + 7]).toBeGreaterThan(0);
    expect(start[wound + 7]).toBeLessThan(hit.radius / 2);
    expect(start[exit + 6]).toBeCloseTo(0.2);
    expect(start[exit + 7]).toBeLessThan(0.015);
    expect(start[patch + 7]).toBeLessThan(0.015);
    expect(start[section + 1]).toBeGreaterThan(data[section + 1]! + 0.05);
    const snap = c.snapshot();
    expect(snap.surface[wound - base + 7]).toBeCloseTo(hit.radius, 6);
    expect(snap.surface[patch - base + 7]).toBeCloseTo(0.05, 6);
    expect(snap.surface[section - base + 1]).toBe(data[section + 1]);
    const peak = frame(CavitationTuning.rise);
    expect(peak[pulse]).toBeCloseTo(0.015, 6);
    expect(peak[patch + 7]).toBeGreaterThan(0.03);
    expect(peak[patch + 7]).toBeLessThan(data[patch + 7]!);
    expect(frame(0.081)).toBe(data);
    expect(data[pulse]).toBeGreaterThan(0);
    c.reset();
  });

  it('animates a same-frame kill promotion but leaves an older break open', () => {
    const { c, frame, patch } = setup();
    const section = (y: number) => c.openCranium(new THREE.Vector3(0, y, 0), new THREE.Vector3(0, 0.05, 0), 0.176, true, 0);
    section(0.12);
    section(0.10);
    const data = c.skeleton.boneMatrices!;
    expect(frame(0)[patch + 1]).toBeGreaterThan(data[patch + 1]! + 0.05);
    frame(0.12);
    section(0.09);
    expect(frame(0.12)).toBe(data);
    c.reset();
  });

  it('leaves a merged burst ring and both swell timings intact', () => {
    const { c, hit, frame, wound, patch, pulse } = setup();
    const t = CavitationTuning;
    c.wound(hit);
    c.openPatch(B.head, hit.point, 0.02, OpenDepth.toBone);
    c.cavitate(B.head, hit.point, hit.dir, undefined, 0.014, 0.05, 0.24);
    c.cavitate(B.head, hit.point, hit.dir, undefined, 0.1, 0.05, 0.25, 0.2, 'body', t.headSlow);
    c.tearHead(B.head, hit.point, 0.1);
    expect(c.openings).toBe(1);
    expect(frame(0)[patch + 7]).toBeCloseTo(headRingRadius(0, 0.1), 6);
    const peak = frame(t.rise);
    expect(peak[wound + 7]).toBeLessThan(hit.radius);
    expect(peak[pulse]).toBeCloseTo(0.014, 6);
    expect(peak[patch + 7]).toBeCloseTo(headRingRadius(t.rise, 0.1), 6);
    const burst = frame(t.headBeat);
    expect(burst[pulse + CAV_TEXELS * 4]).toBeCloseTo(0.1, 6);
    expect(burst[patch + 7]).toBeCloseTo(0.1 * t.ringTo, 6);
    c.reset();
  });

  it('never reopens an old wound or carries a partly open tear into a restored or reused body', () => {
    const { c, hit, frame, wound } = setup();
    c.wound(hit);
    frame(0.1);
    c.wound({ ...hit, point: hit.point.clone().add(new THREE.Vector3(0.07, 0, 0)) });
    const drawn = frame(0.1);
    expect(drawn[wound + 7]).toBeCloseTo(hit.radius, 6);
    expect(drawn[wound + WOUND_TEXELS * 4 + 7]).toBeLessThan(hit.radius / 2);
    const snap = c.snapshot();
    c.reset();
    c.restore(snap);
    expect(frame(0.1)).toBe(c.skeleton.boneMatrices);
    c.reset();
    c.wound({ ...hit, bone: B.chest });
    expect(frame(0.1)).toBe(c.skeleton.boneMatrices);
    c.reset();
  });
});

describe('shot damage on the uploaded surface', () => {
  function body() {
    const a = archetype();
    a.interior = a.interiorFar = a.model.lods[0]!;
    a.interiorMaterial = a.backingMaterial = a.material;
    const c = new Character(a);
    c.root.updateMatrixWorld(true);
    const point = a.bindPositions[B.chest]!.clone().add(new THREE.Vector3(0, 0.04, 0.12));
    const dir = new THREE.Vector3(0, 0, -1);
    const hit = { bone: B.chest, kind: WoundKind.hole, point, dir, radius: 0.017, depth: 0.06, ragged: 0.4, family: Family.heavy };
    const frame = () => {
      c.skeleton.update();
      return c.skeleton.boneTexture!.image.data as Float32Array;
    };
    return { a, c, hit, frame, data: c.skeleton.boneMatrices!, wound: a.boneCount * 16 + EXTRA_WOUNDS * 4,
      bore: a.boneCount * 16 + (EXTRA_OPEN + OPEN_HEAD_TEXELS) * 4 };
  }

  it('opens only the new entry, then advances the bore to the exit and restores the unmodified upload', () => {
    const { c, hit, frame, data, wound, bore } = body();
    c.wound({ ...hit, point: hit.point.clone().setX(0.13) });
    const reveal = new ImpactReveal();
    reveal.capture(c.skeleton);
    c.wound(hit);
    c.wound({ ...hit, kind: WoundKind.exit, point: hit.point.clone().setZ(-0.12), dir: hit.dir.clone().negate(), radius: 0.05 });
    c.boreThrough(hit.bone, hit.point, hit.dir, 0.06);
    reveal.prepare(c.skeleton, 0.15);
    c.impactReveal = reveal;
    const entry = wound + WOUND_TEXELS * 4, exit = entry + WOUND_TEXELS * 4;
    reveal.age = 0.075;
    const first = frame();
    expect(first[wound + 7]).toBe(data[wound + 7]);
    expect(first[entry + 7]).toBeLessThan(hit.radius * 0.6);
    expect(first[exit + 7]).toBeLessThan(0.001);
    expect(first[bore + 8]).toBeLessThan(OpenDepth.skin);
    expect(first[bore + 2] - first[bore + 6]).toBeCloseTo(data[bore + 2] - data[bore + 6], 6);
    expect(Math.abs(first[bore + 6])).toBeLessThan(Math.abs(data[bore + 6]));
    reveal.age = 0.19;
    expect(frame()[bore + 8]).toBeGreaterThan(OpenDepth.skin);
    expect(frame()[bore + 8]).toBeLessThan(OpenDepth.bone);
    expect(frame()[exit + 7]).toBeGreaterThan(0.005);
    expect(data[exit + 7]).toBeCloseTo(0.05);
    reveal.age = 0.6;
    expect(frame()[exit + 7]).toBe(data[exit + 7]);
    c.impactReveal = undefined;
    expect(frame()).toBe(data);
    c.reset();
  });

  it('opens each measured entry and exit as the nose reaches it in replay and ordinary slow motion', () => {
    const { a, c, hit, frame, data, wound } = body();
    const reveal = new ImpactReveal();
    reveal.capture(c.skeleton);
    a.time.slowmo = 0.2;
    const depths = [0, 0.12, 0.33, 0.74];
    for (const [i, trackDepth] of depths.entries()) {
      c.wound({ ...hit, trackDepth, point: hit.point.clone().addScaledVector(hit.dir, trackDepth),
        kind: i % 2 ? WoundKind.exit : WoundKind.hole, dir: i % 2 ? hit.dir.clone().negate() : hit.dir });
    }
    reveal.prepare(c.skeleton, 0.3);
    const slots = depths.map((_, i) => wound + i * WOUND_TEXELS * 4);
    const resolved = slots.map(o => data[o + 7]);
    for (const t of [0.05, 0.13, 0.23, 0.35]) {
      a.time.elapsed = t * 0.15;
      reveal.age = t;
      for (const replay of [undefined, reveal]) {
        c.impactReveal = replay;
        const drawn = frame();
        for (const [i, o] of slots.entries()) {
          expect(drawn[o + 7] > 0.001).toBe(depths[i] < 0.99 * t + 5 * t * t);
          expect(data[o + 7]).toBe(resolved[i]);
        }
      }
    }
    c.reset();
  });

  it('ignores a reused row and drops its measured delay on the next capture', () => {
    const { c, hit, frame, data, wound } = body();
    const reveal = new ImpactReveal();
    reveal.capture(c.skeleton);
    c.wound({ ...hit, trackDepth: 0.74 });
    reveal.prepare(c.skeleton, 0.14);
    reveal.age = 0.09;
    c.impactReveal = reveal;
    expect(frame()[wound + 7]).toBeLessThan(0.001);
    c.reset();
    c.wound({ ...hit, point: hit.point.clone().setX(0.13) });
    c.impactReveal = reveal;
    expect(frame()[wound + 7]).toBe(data[wound + 7]);
    reveal.capture(c.skeleton);
    c.wound(hit);
    reveal.prepare(c.skeleton, 0.14);
    expect(frame()[wound + WOUND_TEXELS * 4 + 7]).toBeGreaterThan(0.001);
    c.reset();
  });

  it('stages a growing burst ring even as the simulation widens it in place', () => {
    const { a, c, frame, data, bore } = body();
    const reveal = new ImpactReveal();
    reveal.capture(c.skeleton);
    const point = a.bindPositions[B.head]!.clone().setZ(0.1);
    expect(c.tearHead(B.head, point, 0.1)).toBe(true);
    c.cavitate(B.head, point, new THREE.Vector3(0, 0, -1), undefined, 0.1, 0.05, 0.25, 0.2, 'body', CavitationTuning.headSlow);
    reveal.prepare(c.skeleton, 0.14);
    c.impactReveal = reveal;
    reveal.age = 0.1;
    a.time.elapsed = CavitationTuning.headBeat * 0.3;
    const early = frame();
    expect(data[bore + 7]).toBeGreaterThan(0.05);
    expect(early[bore + 7]).toBeLessThan(0.015);
    expect(early[bore + 8]).toBeLessThan(OpenDepth.skin);
    reveal.age = 0.35;
    a.time.elapsed = CavitationTuning.headBeat;
    expect(frame()[bore + 7]).toBe(data[bore + 7]);
    expect(frame()[bore + 8]).toBe(1);
    c.reset();
  });

  it.each([Family.rapid, Family.heavy, Family.spread])('shows immediate entry, split, exit and settle for family %i', family => {
    const { c, a, hit, data, frame, wound, bore } = body();
    const exit = wound + WOUND_TEXELS * 4;
    c.wound({ ...hit, family, trackDepth: 0 });
    c.wound({ ...hit, family, kind: WoundKind.exit, point: hit.point.clone().setZ(-0.12),
      dir: hit.dir.clone().negate(), radius: 0.05, trackDepth: 0.74 });
    c.boreThrough(hit.bone, hit.point, hit.dir, 0.06);
    c.setBonesFrozen(true);
    const start = frame();
    expect(start[wound + 7]).toBeGreaterThan(hit.radius * 0.2);
    expect(start[wound + 7]).toBeLessThan(hit.radius * 0.5);
    expect(start[exit + 7]).toBeLessThan(0.001);
    expect(start[bore + 8]).toBeLessThan(OpenDepth.skin);
    expect(c.snapshot().surface[EXTRA_WOUNDS * 4 + 7]).toBeCloseTo(hit.radius, 6);
    a.time.elapsed = 1 / 60;
    const stretch = frame();
    expect(stretch[wound + 7]).toBeGreaterThan(hit.radius * 0.6);
    expect(stretch[wound + 7]).toBeLessThan(hit.radius);
    expect(stretch[exit + 7]).toBeLessThan(0.001);
    expect(Math.abs(stretch[bore + 6])).toBeLessThan(Math.abs(data[bore + 6]));
    a.time.elapsed = 2 / 60;
    const split = frame();
    expect(split[wound + 7]).toBeGreaterThan(data[wound + 7]);
    expect(split[exit + 7]).toBeGreaterThan(0.005);
    expect(split[exit + 7]).toBeLessThan(data[exit + 7]);
    expect(split[bore + 8]).toBeGreaterThan(OpenDepth.skin);
    a.time.elapsed = 0.064;
    expect(frame()[exit + 7]).toBeGreaterThan(data[exit + 7]);
    expect(data[exit + 7]).toBeCloseTo(0.05, 6);
    a.time.elapsed = 0.095;
    expect(frame()).toBe(data);
    c.reset();
  });

  it.each([true, false])('keeps the head tear on its own clock in a mixed volley (head first %s)', headFirst => {
    const { c, a, hit, data, frame, wound, bore } = body();
    const point = a.bindPositions[B.head]!.clone().setZ(0.1);
    const pellet = { ...hit, family: Family.spread };
    const head = () => {
      c.wound({ ...pellet, bone: B.head, point });
      c.openPatch(B.head, point, 0.04, OpenDepth.toBone);
    };
    if (headFirst) head();
    c.wound(pellet);
    if (!headFirst) head();
    c.wound({ ...pellet, point: hit.point.clone().setX(0.1) });
    const next = wound + WOUND_TEXELS * 4, last = next + WOUND_TEXELS * 4;
    const face = headFirst ? wound : next, chest = headFirst ? next : wound;
    const start = frame();
    expect(start[face + 7]).toBeCloseTo(data[face + 7] * 0.32, 6);
    expect(start[bore + 7]).toBeCloseTo(data[bore + 7] * 0.16, 6);
    expect(start[bore + 8]).toBe(data[bore + 8]);
    expect(start[chest + 7]).toBeLessThan(hit.radius / 2);
    expect(start[last + 7]).toBe(start[chest + 7]);
    a.time.elapsed = 0.033;
    expect(frame()[face + 7]).toBeLessThan(data[face + 7]);
    expect(frame()[chest + 7]).toBeGreaterThan(data[chest + 7]);
    c.reset();
  });

  it('settles earlier hits on a rapid followup and clears a pending volley on reuse', () => {
    const { c, a, hit, data, frame, wound } = body();
    c.wound(hit);
    const first = frame()[wound + 7];
    a.time.elapsed = 0.016;
    c.wound({ ...hit, point: hit.point.clone().setX(0.12) });
    expect(frame()[wound + 7]).toBe(data[wound + 7]);
    expect(frame()[wound + WOUND_TEXELS * 4 + 7]).toBe(first);
    c.wound({ ...hit, point: hit.point.clone().setX(-0.12) });
    expect(frame()[wound + 2 * WOUND_TEXELS * 4 + 7]).toBe(first);
    const saved = c.snapshot();
    c.reset();
    c.restore(saved);
    expect(frame()).toBe(data);
    c.reset();
    c.wound(hit);
    c.reset();
    expect(frame()).toBe(data);
    c.wound(hit);
    expect(frame()[wound + 7]).toBe(first);
    c.reset();
  });

  it('stages only the new precise contact when a full wound book compacts', () => {
    const { c, a, hit, data, frame, wound } = body();
    const normal = hit.dir.clone().negate();
    const shoot = (x: number) => {
      const point = hit.point.clone().setX(x);
      c.wound({ ...hit, point, surface: { point, normal, part: -1, mask: 1 } });
    };
    for (let i = 0; i < MAX_WOUNDS; i++) shoot(i * 0.005);
    a.time.elapsed = 0.123;
    shoot(-0.12);
    const drawn = frame();
    const last = wound + (MAX_WOUNDS - 1) * WOUND_TEXELS * 4;
    for (let o = wound; o < last; o += WOUND_TEXELS * 4) expect(drawn[o + 7]).toBe(data[o + 7]);
    expect(drawn[last + 7]).toBeLessThan(data[last + 7] / 2);
    c.reset();
  });

  it('widens a merged cut from its old radius even when the centre moves', () => {
    const { c, a, hit, data, frame, wound } = body();
    c.wound(hit);
    a.time.elapsed = 0.18;
    c.wound({ ...hit, point: hit.point.clone().setX(0.01) });
    expect(data[wound]).toBeGreaterThan(0);
    expect(frame()[wound + 7]).toBeGreaterThan(hit.radius);
    expect(frame()[wound + 7]).toBeLessThan(data[wound + 7]);
    c.reset();
  });

  it('leaves distant shots and nonbullet cuts alone, including a blast on the same tick', () => {
    const { c, hit, data, frame, wound } = body();
    for (const lod of [1, 2]) {
      c.setLod(lod);
      c.wound(hit);
      expect(frame()).toBe(data);
      c.reset();
    }
    c.wound({ ...hit, family: Family.blunt });
    expect(frame()).toBe(data);
    c.reset();
    c.wound(hit);
    c.wound({ ...hit, point: hit.point.clone().setX(0.12), kind: WoundKind.crater, family: Family.blast });
    const blast = wound + WOUND_TEXELS * 4 + 7;
    expect(frame()[blast]).toBe(data[blast]);
    c.setLod(1);
    expect(frame()).toBe(data);
    c.reset();
  });

  it('preserves the ordinary slow motion clock even when the mode changes mid-tick', () => {
    const { c, a, hit, data, frame, wound } = body();
    c.wound(hit);
    expect(frame()[wound + 7]).toBeGreaterThan(0.001);
    a.time.slowmo = 0.2;
    c.wound({ ...hit, point: hit.point.clone().setX(0.12) });
    const next = wound + WOUND_TEXELS * 4 + 7;
    expect(frame()[next]).toBeLessThan(0.001);
    a.time.elapsed += 0.02;
    expect(frame()[next]).toBeGreaterThan(0.001);
    expect(frame()[next]).toBeLessThan(data[next]);
    a.time.elapsed += 0.1;
    expect(frame()).toBe(data);
    c.reset();
  });
});
