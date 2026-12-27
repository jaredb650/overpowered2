/**
 * The lines outside that only a player takes: the scaffold up the yard face, the window cleaner's gondolas on the plaza face and on the
 * tower, and the advertising sign over the gap to the car park, which is the wall to run. Sizes are the movement kit's
 * (docs/notes/player.md): a jump is 1.4 m, a jump and mantle reaches 3 m, a jump and wall climb about 5.5 m, a run 12.5 m/s.
 * office-map.test.ts plays each line with the real Player.
 */
import * as THREE from 'three';
import type { CradleArm } from '../../cradles';
import { FACE, SURFACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import type { MapSpec } from '../spec';
import { bays, Builder } from './build';
import { outdoorClimbs } from './approaches';
import { apart } from './cars';
import { authorClimbs } from './climbs';
import { hoarding } from './hoarding';
import { B, LV, PARAPET, PARK, T_OUT, TOWER } from './plan';

/**
 * Three tiers up the yard face, staggered so each is reached from the one below. The first floor's tier is in two runs, each meeting a
 * broken bay. Plywood sheets close the ends and the first tier's outer face: the faces a jump climbs.
 *
 *   T1 2.2 on z -2..4: a jump and mantle from the yard, up its sheeted face
 *   T2 4.4 on z 4..16 (the bay into the second executive office) and z -16..-8 (the Director's bay)
 *   T3 6.6 on z -8..-2: from T1 a jump and climb up its end; from it a drop to T2's north run, or a climb to the parapet
 */
export const SCAFFOLD = {
  x0: -31.6, x1: B.x0 - T_OUT / 2 - 0.25,
  tiers: [
    { y: 2.2, spans: [[-2, 4]] },
    { y: LV.f2, spans: [[4, 16], [-16, -8]] },
    { y: 6.6, spans: [[-8, -2]] },
  ],
  /** Sheets: z, from, to. The tier's end faces down to the tier or ground below. */
  sheets: [[-2, 0, 2.2], [4, 0, 4.4], [-2, 2.2, 6.6], [-8, 4.4, 6.6]],
} as const;
/** The gondola under the plaza face's broken window: a step up off the canopy, a window in, a climb to the parapet. It hangs clear of the ribs. */
export const GONDOLA = { x0: 13, x1: 22.5, z0: B.z1 + T_OUT / 2 + 0.36, z1: B.z1 + T_OUT / 2 + 1.66, y: 5.35 } as const;
/** The gondola on the tower's face, over the roof's AC unit: a perch over the roof and the plaza. */
export const PERCH = { x0: -20, x1: -14, z0: TOWER.z1 + T_OUT / 2 + 0.36, z1: TOWER.z1 + T_OUT / 2 + 1.66, y: 13 } as const;
/** The sign across the gap between the roof and the car park's roof: its south face is the wall run. It hangs over both copings (9.9) without touching them, between a post on each roof. */
export const SIGN = { x0: B.x1 - 0.7, x1: PARK.x0 + 0.5, z: -13.6, t: 0.3, y0: PARAPET + 0.3, y1: PARAPET + 6.7, posts: [B.x1 - 0.95, PARK.x0 + 0.75], girder: { x0: B.x1 + T_OUT / 2 + 0.25, x1: PARK.x0 - 0.45, y0: PARAPET - 0.3 } } as const;

function scaffold(b: Builder): void {
  const g = b.g, S = SCAFFOLD, k = b.k;
  const lifts: { unit: number; z0: number; z1: number }[] = [];
  for (const tier of S.tiers) for (const [z0, z1] of tier.spans) {
    // Planks on a deck you can stand on, in bays tied to the wall behind; the lowest stands on its own tubes. A toe board on the outer edge.
    for (const [a, c] of bays(z0, z1, 4)) {
      const unit = k.unit('deck', () => { b.solid(S.x0, tier.y - 0.08, a, S.x1, tier.y, c, 'metal', false); }, [a + 0.4, c - 0.4].map(z => new THREE.Vector3(B.x0 - T_OUT / 2, tier === S.tiers[0] ? 0 : tier.y - 0.3, z)));
      lifts.unshift({ unit, z0: a, z1: c });
    }
    g.use('plywood').tint(0.66, 0.56, 0.42);
    for (let x = S.x0 + 0.15; x < S.x1; x += 0.3) g.box(x, tier.y - 0.02, (z0 + z1) / 2, 0.13, 0.02, (z1 - z0) / 2, FACE.py | FACE.ny | FACE.px | FACE.nx);
    g.use('steel').tint(0.62, 0.62, 0.6).box(S.x0 + 0.03, tier.y + 0.08, (z0 + z1) / 2, 0.02, 0.08, (z1 - z0) / 2, FACE.sides);
    g.tint(1);
    b.rail([S.x0 + 0.05, tier.y, z0, S.x0 + 0.05, tier.y, z1]);
    b.plan.decks.push({ x0: S.x0, z0, x1: S.x1, z1 });
  }
  // Standards from the ground to above the top tier, ledgers between them, a brace in every other bay. Tubes, no colliders.
  const top = 7.8;
  const g2 = g.use('steel').tint(0.66, 0.66, 0.62);
  for (let z = -16; z <= 16; z += 2) {
    // They come down with the highest bay they hold.
    const lift = lifts.find(l => z >= l.z0 - 0.01 && z <= l.z1 + 0.01);
    if (!lift) continue;
    k.fixedTo(lift.unit, () => {
    for (const x of [S.x0 + 0.05, S.x1 - 0.05]) g2.cyl(x, 0, z, x, top, z, 0.025, 0.025, 6, false, false);
    for (const t of S.tiers) g2.cyl(S.x0 + 0.05, t.y - 0.1, z, S.x1 - 0.05, t.y - 0.1, z, 0.022, 0.022, 6, false, false);
    if (Math.round(z / 2) % 2 === 0) g2.cyl(S.x0 + 0.05, 0.2, z, S.x0 + 0.05, top - 0.4, z + 2, 0.02, 0.02, 6, false, false);
    g2.box(S.x0 + 0.05, 0.03, z, 0.12, 0.03, 0.12, FACE.py | FACE.sides);
    });
  }
  g.tint(1);
  // Plywood: across each sheeted end, and down the first tier's outer face.
  const ply = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    k.structure('ply', () => b.solid(x0, y0, z0, x1, y1, z1, 'concrete', false));
    // One that stands on a bay is lashed to it, and to the one over it.
    if (y0 > 0) k.made!.at(-1)!.holds = [y0 - 0.04, y1 - 0.04].map((y, i) => new THREE.Vector3((x0 + x1) / 2, y, (z0 + z1) / 2 + ((y0 > 3) === (i === 0) ? -0.4 : 0.4)));
    g.own(SURFACE, () => { g.use('plywood').tint(0.7, 0.6, 0.46).box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2); });
    g.tint(1);
  };
  for (const [z, y0, y1] of S.sheets) ply(S.x0, y0, z - 0.03, S.x1, y1, z + 0.03);
  ply(S.x0 - 0.03, 0, -2, S.x0 + 0.03, 2.2, 4);
  g.use('hazard').tint(1).box(S.x0 - 0.035, 1.1, 1, 0.005, 0.15, 2.9, FACE.nx);
  g.tint(1);
}

/** How far over the floor of a cradle its cables hold it, and how far in from its ends. */
const LUG = 1.3, INSET = 0.25;

/**
 * A window cleaner's cradle on two cables. It is no part of the building: world/cradles.ts has it, its colliders too, and lets either
 * end of it go. Only the floor stops a body: nothing on the way in may stop a jump. `wall` is the face its rollers run on.
 */
function cradle(b: Builder, G: typeof GONDOLA | typeof PERCH, wall: number, arm: (x: number, z: number) => Omit<CradleArm, 'lug' | 'cable'>): void {
  const { g, k } = b, { x0, x1, z0, z1, y } = G, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2, hz = (z1 - z0) / 2, long = FACE.py | FACE.ny | FACE.pz | FACE.nz;
  const draw = (fn: () => void) => apart(b, 0, 0, 0, 0, fn);
  const yellow = () => g.use('paintWhite').tint(0.86, 0.6, 0.12), bays = Math.round(hx / 0.8);
  // The rail on the street side, with mesh in it; the glass side is open to work through.
  const rail = draw(() => {
    for (const h of [0.6, 1.02]) yellow().box(cx, y + h, z1 - 0.03, hx, 0.02, 0.02, long);
    for (let i = 0; i <= bays; i += 2) g.box(x0 + 0.03 + ((2 * hx - 0.06) * i) / bays, y + 0.58, z1 - 0.03, 0.02, 0.42, 0.02, FACE.sides);
    g.use('grate').tint(0.6).box(cx, y + 0.38, z1 - 0.03, hx - 0.03, 0.22, 0.004, FACE.pz | FACE.nz);
  });
  const runs = draw(() => {
    const steel = (t = 0.55) => g.use('steelDark').tint(t);
    g.use('grate').tint(0.75).box(cx, y - 0.025, cz, hx - 0.03, 0.025, hz - 0.03, FACE.py | FACE.ny);
    // A channel down each side, bearers across, a toe board all round.
    for (const z of [z0 + 0.03, z1 - 0.03]) yellow().box(cx, y + 0.02, z, hx, 0.14, 0.03);
    for (const x of [x0 + 0.03, x1 - 0.03]) g.box(x, y + 0.02, cz, 0.03, 0.14, hz - 0.06);
    for (let i = 1; i < bays; i++) steel().box(x0 + (2 * hx * i) / bays, y - 0.085, cz, 0.03, 0.035, hz - 0.06, FACE.all & ~FACE.py);
    for (const s of [-1, 1]) {
      const x = cx + s * (hx - INSET), end = cx + s * (hx - 0.03);
      // The stirrup the cable holds: up both sides, over the top, and the winch that climbs it.
      for (const z of [z0 + 0.05, z1 - 0.05]) yellow().box(x, y + LUG / 2 - 0.07, z, 0.03, LUG / 2 + 0.01, 0.03, FACE.sides);
      g.box(x, y + LUG - 0.06, cz, 0.035, 0.05, hz - 0.02);
      for (const h of [0.6, 1.02]) g.box(end, y + h, cz, 0.02, 0.02, hz - 0.03, FACE.py | FACE.ny | FACE.px | FACE.nx);
      g.use('grate').tint(0.6).box(end, y + 0.38, cz, 0.004, 0.22, hz - 0.05, FACE.px | FACE.nx);
      steel(0.7).box(x, y + LUG - 0.02, cz, 0.05, 0.1, 0.07);
      steel(0.35).bevel(x, y + 0.66, z1 - 0.2, 0.12, 0.19, 0.13, 0.03);
      g.use('steel').tint(0.6).cyl(x - 0.15, y + 0.72, z1 - 0.2, x + 0.15, y + 0.72, z1 - 0.2, 0.09, 0.09, 8);
      g.use('emissiveOrange').tint(0.5).box(x, y + 0.9, z1 - 0.2, 0.05, 0.03, 0.05, FACE.sides | FACE.py);
    }
    // Rollers that keep it off the glass.
    const roll = 0.09;
    for (const x of [x0 + 1, cx, x1 - 1]) {
      g.use('rubber').tint(0.35).cyl(x - 0.07, y + 0.2, wall + roll, x + 0.07, y + 0.2, wall + roll, roll, roll, 8);
      if (z0 - wall - roll > 0.08) steel().box(x, y + 0.2, (wall + roll + z0) / 2, 0.1, 0.02, (z0 - wall - roll) / 2, long | FACE.px | FACE.nx);
    }
    g.tint(1);
  });
  const lug = (s: number) => new THREE.Vector3(cx + s * (hx - INSET), y + LUG + 0.06, cz);
  const arms = [-1, 1].map((s): CradleArm => {
    const l = lug(s), a = arm(l.x, cz);
    return { ...a, lug: l, cable: draw(() => { g.use('steelDark').tint(0.3).cyl(l.x, l.y, l.z, a.head.x, a.head.y, a.head.z, 0.016, 0.016, 5, false, false); }) };
  });
  b.spec.cradles.push({ at: new THREE.Vector3(cx, y, cz), half: new THREE.Vector3(hx, 0.06, hz), arms: arms as [CradleArm, CradleArm], runs, rail });
}

/** The wheel a cable leaves an arm over, in its two cheeks, and the end of the arm. */
function sheave(b: Builder, x: number, y: number, z: number): void {
  const g = b.g;
  g.use('steel').tint(0.7).cyl(x - 0.025, y + 0.09, z - 0.09, x + 0.025, y + 0.09, z - 0.09, 0.09, 0.09, 10);
  for (const s of [-1, 1]) g.use('steelDark').tint(0.5).box(x + s * 0.045, y + 0.12, z - 0.08, 0.01, 0.13, 0.07);
}

/** An arm that stands on the roof with its ballast behind it, over the parapet and clamped to that: either can take it away. */
function davit(b: Builder, x: number, z: number): Omit<CradleArm, 'lug' | 'cable'> {
  const { g, k } = b, y = LV.roof, top = PARAPET + 1.1, mast = B.z1 - T_OUT / 2 - 0.4, tail = mast - 1.5, head = new THREE.Vector3(x, top - 0.1, z);
  const runs = apart(b, 0, 0, 0, 0, () => {
    const paint = () => g.use('paintWhite').tint(0.86, 0.6, 0.12), steel = (t = 0.5) => g.use('steelDark').tint(t);
    // Two skids and what joins them, cast weights on the back.
    for (const s of [-1, 1]) {
      steel().box(x + s * 0.24, y + 0.09, (tail + mast) / 2, 0.035, 0.05, (mast - tail) / 2 + 0.14);
      for (const at of [tail, mast]) g.use('rubber').tint(0.4).box(x + s * 0.24, y + 0.02, at, 0.07, 0.02, 0.09, FACE.sides | FACE.py);
    }
    for (const at of [tail - 0.1, mast]) steel().box(x, y + 0.09, at, 0.24, 0.04, 0.04);
    for (let i = 0; i < 4; i++) g.use('concrete').tint(0.5 + (i % 2) * 0.06).box(x + (i % 2) * 0.012, y + 0.2 + i * 0.115, tail + 0.22, 0.27, 0.052, 0.24, FACE.sides | FACE.py);
    // Mast, arm, the strut under it and the stay that ties its tail to the weights.
    paint().box(x, (y + 0.1 + top) / 2, mast, 0.05, (top - y - 0.1) / 2, 0.05, FACE.sides);
    g.bevel(x, top + 0.06, (mast - 0.35 + z) / 2, 0.05, 0.07, (z - mast + 0.35) / 2, 0.012);
    k.beam(x, top - 0.75, mast, x, top, mast + 0.95, 0.035, 0.035, 'paintWhite');
    for (const at of [mast, mast + 0.95]) steel().box(x, at === mast ? top - 0.72 : top - 0.02, at, 0.07, 0.07, 0.07);
    steel(0.7).cyl(x, top + 0.05, mast - 0.32, x, y + 0.6, tail + 0.05, 0.014, 0.014, 5, false, false);
    // The clamp over the coping.
    steel().box(x, PARAPET + 0.07, B.z1, 0.09, 0.02, T_OUT / 2 + 0.1);
    for (const s of [-1, 1]) steel().box(x, PARAPET - 0.08, B.z1 + s * (T_OUT / 2 + 0.08), 0.09, 0.15, 0.02);
    steel().box(x, PARAPET - 0.05, (mast + B.z1 - T_OUT / 2) / 2, 0.03, 0.03, (B.z1 - T_OUT / 2 - mast) / 2);
    // The hoist line, back over the arm to its cleat.
    steel(0.3).cyl(x, top + 0.17, z - 0.09, x, top + 0.17, mast, 0.012, 0.012, 4, false, false);
    steel(0.5).box(x, top + 0.16, mast, 0.03, 0.04, 0.06);
    sheave(b, x, top - 0.1, z);
    g.tint(1);
  });
  return {
    head, runs, holds: [new THREE.Vector3(x, y, mast - 0.3), new THREE.Vector3(x, PARAPET - 0.1, B.z1)],
    boxes: [
      { c: new THREE.Vector3(x, y + 0.31, (tail + mast) / 2 - 0.05), h: new THREE.Vector3(0.28, 0.31, (mast - tail) / 2 + 0.05), solid: true },
      { c: new THREE.Vector3(x, (y + top) / 2 + 0.3, mast), h: new THREE.Vector3(0.05, (top - y) / 2 - 0.3, 0.05), solid: true },
      { c: new THREE.Vector3(x, top + 0.05, (mast + z) / 2 - 0.15), h: new THREE.Vector3(0.06, 0.1, (z - mast) / 2 + 0.15) },
    ],
  };
}

/** An arm bolted to the tower's face: a plate, a beam and the strut under it. */
function bracket(b: Builder, x: number, z: number): Omit<CradleArm, 'lug' | 'cable'> {
  const { g, k } = b, wall = TOWER.z1 + T_OUT / 2, y = PERCH.y + 6, head = new THREE.Vector3(x, y - 0.17, z);
  const runs = apart(b, 0, 0, 0, 0, () => {
    g.use('steelDark').tint(0.5).box(x, y - 0.4, wall + 0.02, 0.17, 0.56, 0.02);
    for (const u of [-1, 1]) for (const v of [-0.86, 0.06]) g.use('steel').tint(0.6).box(x + u * 0.12, y + v, wall + 0.05, 0.022, 0.022, 0.015);
    g.use('paintWhite').tint(0.86, 0.6, 0.12).bevel(x, y - 0.02, (wall + z) / 2, 0.05, 0.07, (z - wall) / 2, 0.012);
    k.beam(x, y - 0.85, wall + 0.03, x, y - 0.07, z - 0.25, 0.035, 0.035, 'paintWhite');
    sheave(b, x, y - 0.17, z);
    g.tint(1);
  });
  return {
    head, runs, holds: [new THREE.Vector3(x, y - 0.4, wall)],
    boxes: [
      { c: new THREE.Vector3(x, y - 0.4, wall + 0.03), h: new THREE.Vector3(0.17, 0.56, 0.03) },
      { c: new THREE.Vector3(x, y - 0.02, (wall + z) / 2), h: new THREE.Vector3(0.06, 0.1, (z - wall) / 2) },
    ],
  };
}

/** A billboard across the gap, held at each roof. */
function sign(b: Builder): void {
  const S = SIGN, { g, k } = b, cx = (S.x0 + S.x1) / 2, w = S.x1 - S.x0, y = LV.roof;
  const iron = (t = 0.42) => g.use('steelDark').tint(t, t * 1.04, t * 1.1);
  for (const x of S.posts) k.unit('post', () => {
    b.solid(x - 0.14, y, S.z - 0.14, x + 0.14, S.y1 - 0.1, S.z + 0.14, 'metal', false);
    // An I section on a bolted plate.
    for (const s of [-1, 1]) iron().box(x + s * 0.12, (y + S.y1 - 0.1) / 2, S.z, 0.02, (S.y1 - 0.1 - y) / 2, 0.14, FACE.sides | FACE.py);
    g.box(x, (y + S.y1 - 0.1) / 2, S.z, 0.1, (S.y1 - 0.1 - y) / 2, 0.018, FACE.pz | FACE.nz | FACE.py);
    const foot = (z: number, r: number) => {
      iron(0.55).box(x, y + 0.02, z, r, 0.02, r, FACE.sides | FACE.py);
      g.use('steel').tint(0.6);
      for (const u of [-1, 1]) for (const v of [-1, 1]) g.cyl(x + u * (r - 0.07), y + 0.04, z + v * (r - 0.07), x + u * (r - 0.07), y + 0.09, z + v * (r - 0.07), 0.028, 0.028, 6, false);
    };
    foot(S.z, 0.34);
    // The strut behind, away from the wall run, and a tie halfway down it.
    foot(S.z - 2.6, 0.24);
    k.along(x, y + 0.05, S.z - 2.6, x, 14.9, S.z - 0.1, len => { iron().box(len / 2, 0, 0, len / 2, 0.055, 0.055); k.collide(len / 2, 0, 0, len / 2, 0.055, 0.055, 'metal', false); });
    iron().box(x, 11.9, S.z - 0.72, 0.03, 0.04, 0.6);
  });
  // One solid face from post to post: a wall run must not catch on a seam.
  const mid = (S.y0 + S.y1) / 2, half = (S.y1 - S.y0) / 2;
  k.structure('sign', () => b.solid(S.posts[0] + 0.14, S.y0, S.z - S.t / 2, S.posts[1] - 0.14, S.y1, S.z + S.t / 2, 'metal', false));
  k.made!.at(-1)!.holds = S.posts.map(x => new THREE.Vector3(x, mid, S.z));
  iron(0.3).bevel(cx, mid, S.z, w / 2, half, S.t / 2, 0.04);
  k.fixedTo(k.unitAt(new THREE.Vector3(cx, mid, S.z)), () => {
    // The girder it stands on, between the parapets: a runner's feet are below the poster.
    const G = S.girder, gx = (G.x0 + G.x1) / 2, gw = (G.x1 - G.x0) / 2, gy = (G.y0 + S.y0) / 2, gh = (S.y0 - G.y0) / 2;
    b.solid(G.x0, G.y0, S.z - S.t / 2, G.x1, S.y0, S.z + S.t / 2, 'metal', false);
    iron(0.36).box(gx, gy, S.z, gw, gh, S.t / 2 - 0.03);
    for (const s of [-1, 1]) iron(0.5).box(gx, gy + s * (gh - 0.03), S.z, gw, 0.03, S.t / 2);
    for (let x = G.x0 + 0.02; x < G.x1; x += (G.x1 - G.x0 - 0.04) / 8) iron(0.44).box(x, gy, S.z, 0.02, gh - 0.06, S.t / 2 - 0.005, FACE.sides);
  });
  // Cleats that hold each end of it to its post.
  k.fixedTo(k.unitAt(new THREE.Vector3(cx, mid, S.z)), () => S.posts.forEach((x, i) => {
    const s = i ? -1 : 1, from = x + s * 0.14;
    for (const u of [-0.9, -0.45, 0, 0.45, 0.9]) {
      iron(0.55).box(from + s * 0.1, mid + u * half, S.z, 0.1, 0.16, 0.17);
      g.use('steel').tint(0.6);
      for (const h of [-0.08, 0.08]) for (const f of [-1, 1]) g.cyl(from + s * 0.06, mid + u * half + h, S.z + f * 0.17, from + s * 0.06, mid + u * half + h, S.z + f * 0.195, 0.028, 0.028, 6, f < 0, f > 0);
    }
  }));
  g.tint(1);
  hoarding(b, S);
}

export function authorParkour(k: Kit, spec: MapSpec): void {
  const b = new Builder(k, spec);
  outdoorClimbs(b);
  scaffold(b);
  cradle(b, GONDOLA, B.z1 + T_OUT / 2, (x, z) => davit(b, x, z));
  cradle(b, PERCH, TOWER.z1 + T_OUT / 2, (x, z) => bracket(b, x, z));
  sign(b);
  authorClimbs(b);
}
