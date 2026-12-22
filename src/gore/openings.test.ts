/**
 * Gore overhaul 2b: the rules that drive the layer under the skin from hits (gore/openings.ts). Bore sizes by gun and
 * ammo, strip sizes by hit, the chest that gets worse into a cavity, and a co-op guest's held bore on a plated body.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { DamageInfo } from '../core/contracts';
import { HumanoidBone as B } from '../characters/rig';
import { WEAPONS } from '../weapons/data';
import { moddedDef } from '../weapons/mods';
import { addCavityWeight, BORE, boreOf, boresBone, CAVITY, cavityStep, frameCrosses, HeldOpenings, HOLD_SECONDS, hitWeight, STRIP, stripHalf, widensStrip } from './openings';

type Gun = 'sabot' | 'lance' | 'ultramag' | 'smg' | 'shotgun' | 'judge' | 'gimlet';

/** One round of a gun as its row fires it, through the hit's own fields (all of them on the co-op wire). */
function round(gun: Gun, extra: Partial<DamageInfo> = {}, mods: string[] = []): DamageInfo {
  const def = mods.length ? moddedDef(gun, new Set(mods) as never) : WEAPONS[gun];
  return {
    amount: def.damage, type: def.pellets > 1 ? 'pellet' : 'bullet', point: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1),
    force: def.force, source: gun, ...extra,
  };
}

describe('bores: a hole you can see through, sized by the gun', () => {
  it('is widest for the Sabot dart and the Lance, then the Hyper Mag, the Ultra Mag, and AP ammo smallest', () => {
    const sabot = boreOf(round('sabot'));
    const lance = boreOf(round('lance'));
    const hyper = boreOf(round('ultramag', {}, ['ultramagHyper']));
    const ultra = boreOf(round('ultramag'));
    const ap = boreOf(round('gimlet', { load: 'ap' }));
    // 6 to 8 cm across for the widest (the plan), measured where the round goes in; it flares 30% where it comes out.
    for (const r of [sabot, lance]) {
      expect(r * 2).toBeGreaterThanOrEqual(0.06);
      expect(r * 2).toBeLessThanOrEqual(0.08);
    }
    expect(hyper).toBe(BORE.hyper);
    expect(ultra).toBe(BORE.ultramag);
    expect(ap).toBe(BORE.ap);
    expect(Math.min(sabot, lance)).toBeGreaterThan(hyper);
    expect(hyper).toBeGreaterThan(ultra);
    expect(ultra).toBeGreaterThan(ap);
    expect(ap).toBeGreaterThan(0);
  });

  it('tells the Hyper Mag barrel by its force, which the co-op wire carries', () => {
    expect(moddedDef('ultramag', new Set(['ultramagHyper']) as never).force).toBeGreaterThanOrEqual(300);
    expect(WEAPONS.ultramag.force).toBeLessThan(300);
  });

  it('is not punched by ordinary rounds, pellets, or the beam that vaporizes', () => {
    expect(boreOf(round('smg'))).toBe(0);
    expect(boreOf(round('judge'))).toBe(0);
    expect(boreOf(round('shotgun'))).toBe(0);
    expect(boreOf(round('shotgun', { load: 'ap' }))).toBe(0);
    expect(boreOf(round('lance', { vaporize: true }))).toBe(0);
    expect(boreOf(round('lance', { type: 'fire' }))).toBe(0);
    // The Lance's rail round carries the plane it cuts a kill along; a round it does not kill with still bores.
    expect(boreOf(round('lance', { slicePlaneNormal: new THREE.Vector3(1, 0, 0) }))).toBe(BORE.lance);
  });

  it('is drawn on the trunk and the limbs, never the head or the neck', () => {
    for (const bone of [B.hips, B.spine, B.chest, B.upperArmL, B.foreArmR, B.thighL, B.shinR, B.handL, B.footR]) expect(boresBone(bone)).toBe(true);
    expect(boresBone(B.head)).toBe(false);
    expect(boresBone(B.neck)).toBe(false);
  });
});

describe('strips: a band torn off to the bone, sized by the hit', () => {
  it('is 10 to 20 cm long, longer the heavier the hit', () => {
    const pellet = stripHalf(round('shotgun'));
    const ultra = stripHalf(round('ultramag'));
    const hyper = stripHalf(round('ultramag', {}, ['ultramagHyper']));
    const sabot = stripHalf(round('sabot'));
    for (const h of [pellet, ultra, hyper, sabot]) {
      expect(h).toBeGreaterThanOrEqual(STRIP.halfMin);
      expect(h).toBeLessThanOrEqual(STRIP.halfMax + STRIP.pelletExtra);
    }
    expect(hyper).toBeGreaterThan(ultra);
    expect(sabot).toBeGreaterThanOrEqual(ultra);
    // A blast of pellets strips as one: a little longer than one pellet's weight alone would give.
    expect(pellet).toBeCloseTo(stripHalf({ ...round('shotgun'), type: 'bullet' }) + STRIP.pelletExtra, 9);
  });

  it('is torn wider by a later heavy hit or a shotgun blast, once a frame, never by an SMG round', () => {
    const crosses = (hits: DamageInfo[]) => {
      const acc = {};
      return hits.filter(d => widensStrip(d) && frameCrosses(acc, 1, hitWeight(d), STRIP.widenWeight)).length;
    };
    expect(crosses([round('smg')])).toBe(0);
    expect(crosses([round('ultramag')])).toBe(1);
    expect(crosses([round('gimlet')])).toBe(1);
    // One pellet is not enough; the blast is, and counts once.
    expect(crosses([round('shotgun')])).toBe(0);
    expect(crosses(Array.from({ length: WEAPONS.shotgun.pellets }, () => round('shotgun')))).toBe(1);
    expect(widensStrip(round('lance', { vaporize: true }))).toBe(false);
    expect(widensStrip(round('ultramag', { type: 'explosive' }))).toBe(false);
  });

  it('sizes from the hit alone (amount and force), so every co-op screen tears the same band', () => {
    const d = round('ultramag');
    expect(hitWeight(d)).toBe(d.amount + d.force * 0.5);
    expect(stripHalf({ amount: d.amount, force: d.force, type: d.type })).toBe(stripHalf(d));
  });
});

describe('a blown-open chest gets worse into a cavity', () => {
  /** One frame's hits into the opening; returns the step that frame made, or 0. */
  const frame = (t: { wf?: number; we?: number; worse?: number }, f: number, hits: DamageInfo[]): number => {
    let step = 0;
    for (const d of hits) step = Math.max(step, addCavityWeight(t, f, hitWeight(d)));
    return step;
  };

  it('never moves for an SMG round', () => {
    const t = { worse: 0 };
    for (let f = 1; f <= 40; f++) expect(frame(t, f, [round('smg')])).toBe(0);
    expect(t.worse).toBe(0);
  });

  it('takes one step a shotgun blast (its pellets are one hit), and the third blast punches the cavity through', () => {
    const t = { worse: 0 };
    const blast = () => Array.from({ length: WEAPONS.shotgun.pellets }, () => round('shotgun'));
    expect(frame(t, 1, blast())).toBe(1);
    expect(frame(t, 2, blast())).toBe(2);
    expect(frame(t, 3, blast())).toBe(3);
    expect(t.worse).toBe(3);
    // Step 1: a bite to the bone and the near lung; step 2: the heart and the far lung; step 3: the cavity, right through.
    expect(cavityStep(1, false)).toMatchObject({ bore: 0, organs: ['near'] });
    expect(cavityStep(1, false)!.bite).toBeGreaterThan(0);
    expect(cavityStep(2, false)).toMatchObject({ bore: 0, organs: ['heart', 'far'] });
    expect(cavityStep(3, false)!.bore).toBe(CAVITY.cavity);
    expect(cavityStep(3, false)!.bite).toBe(0);
  });

  it('counts an Ultra Mag round as a step, and stops drawing past the last', () => {
    const t = { worse: 0 };
    for (let f = 1; f <= 8; f++) frame(t, f, [round('ultramag')]);
    expect(t.worse).toBe(8);
    expect(cavityStep(CAVITY.last, false)!.bore).toBe(CAVITY.wider);
    expect(cavityStep(CAVITY.last + 1, false)).toBeNull();
    expect(cavityStep(0, false)).toBeNull();
  });

  it('takes the belly\'s organs from a belly', () => {
    const organs = [1, 2, 3].flatMap(n => cavityStep(n, true)!.organs);
    expect(new Set(organs)).toEqual(new Set(['stomach', 'liver']));
  });

  it('wants about 8 cm of radius for the cavity: a straight tunnel through a 25 cm chest shows daylight over a useful angle', () => {
    // The audit's sum: a tunnel of radius r through depth L lets light through within atan(2r / L) either way.
    const seen = Math.atan((2 * CAVITY.cavity) / 0.25) * 180 / Math.PI;
    expect(seen).toBeGreaterThan(25);
  });
});

describe('the plate rule: a co-op guest holds a bore until the host says the round got in', () => {
  function body() {
    const root = new THREE.Group();
    const chest = new THREE.Bone();
    chest.position.set(0, 1.3, 0);
    root.add(chest);
    root.position.set(4, 0, -2);
    root.updateMatrixWorld(true);
    return { bones: [new THREE.Bone(), new THREE.Bone(), chest] as THREE.Object3D[], root };
  }

  it('gives the hit back once, where the bone is now, for that claim only', () => {
    const held = new HeldOpenings<ReturnType<typeof body>>();
    const b = body();
    const point = new THREE.Vector3(4, 1.35, -1.85);
    held.hold(b, round('sabot', { claim: 17, bone: B.chest, region: 'chest', point }), B.chest, point, 10);
    expect(held.take(18, 10.1)).toBeNull();
    // He moved a metre before the answer came: the hole goes where the round struck him, not where he was.
    b.root.position.x += 1;
    b.root.updateMatrixWorld(true);
    const got = held.take(17, 10.1)!;
    expect(got.char).toBe(b);
    expect(got.bone).toBe(B.chest);
    expect(got.d.point.x).toBeCloseTo(5, 5);
    expect(got.d.point.y).toBeCloseTo(1.35, 5);
    expect(got.d.dir.z).toBeCloseTo(-1, 5);
    expect(got.d.source).toBe('sabot');
    expect(boreOf(got.d)).toBe(BORE.sabot);
    expect(held.take(17, 10.2)).toBeNull();
  });

  it('keeps the measured exit and plate on the claimed shot as the body moves', () => {
    const held = new HeldOpenings<ReturnType<typeof body>>();
    const b = body();
    const point = new THREE.Vector3(4, 1.3, -1.85);
    const exitPoint = new THREE.Vector3(4, 1.3, -2.14);
    held.hold(b, round('smg', { claim: 12, load: 'ap', trackLimit: 0.39 }), B.chest, point, 1, {
      entryRadius: 0.01, exitPlaced: true, exitBone: B.chest, exitRadius: 0.02, exitPoint, exitNormal: new THREE.Vector3(0, 0, -1),
    }, 7);
    exitPoint.setScalar(0);
    b.root.position.x += 1;
    const hit = held.take(12, 1.1)!;
    expect(hit.entry).toBe(7);
    expect(hit.d.trackLimit).toBe(0.39);
    expect(hit.sample?.exitPoint.x).toBeCloseTo(5);
    expect(hit.sample?.exitPoint.distanceTo(hit.d.point)).toBeCloseTo(0.29);
  });

  it('discards pending replies on a cut or character reuse without affecting other targets', () => {
    const held = new HeldOpenings<ReturnType<typeof body>>();
    const a = body(), b = body();
    const p = new THREE.Vector3();
    held.hold(a, round('sabot', { claim: 1 }), B.chest, p, 1);
    held.hold(b, round('sabot', { claim: 2 }), B.chest, p, 1);
    held.forget(a, Uint8Array.of(0, 0, 1));
    expect(held.take(1, 1.01)).toBeNull();
    expect(held.take(2, 1.01)?.char).toBe(b);
    held.hold(a, round('sabot', { claim: 3 }), B.chest, p, 1);
    held.forget(a);
    expect(held.take(3, 1.02)).toBeNull();
  });

  it('drops an answer that comes too late, and a hit with no claim is never held', () => {
    const held = new HeldOpenings<ReturnType<typeof body>>();
    const b = body();
    const p = new THREE.Vector3(4, 1.3, -1.9);
    held.hold(b, round('sabot', { claim: 3 }), B.chest, p, 1);
    expect(held.take(3, 1 + HOLD_SECONDS + 0.01)).toBeNull();
    held.hold(b, round('sabot'), B.chest, p, 1);
    expect(held.take(0, 1)).toBeNull();
  });
});
