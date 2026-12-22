/**
 * The way out: the collar the Lid shuts on, the slot its two leaves slide in, the Bore's 55 m of ribbed concrete, and the
 * pit floor of the Rim at the top, under the night. The Lid's leaves are the mission's; this is everything they run in.
 * Cold light only from here up: the Kettle below is gold.
 */
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { BORE, GATES, LID } from './plan';
import { BAKE_LID_OPEN, FACET, GLOW, HALF, onRay, type P3, patch, RAD, ring, SEG, Sheet, TINT, toWorld, use, face } from './shared';

/** The Bore is 24 flat faces. */
const FACES = 24;
const STEP = 360 / FACES;
const HALF_W = BORE.radius * Math.tan((STEP / 2) * RAD);
/** The slot the leaves slide east and west in: as tall as a leaf, as wide as the Lid, a leaf's width past it each side. */
const SLOT = { y0: LID.y, y1: LID.y + GATES.lid.height + 0.2, halfZ: LID.radius + 0.6, reach: LID.radius * 2 + 1 } as const;
const LIFTS = 10;

/** The steel ring round the hole in the roof. */
function collar(k: Kit): void {
  const g = k.geo;
  const t = Math.tan(HALF);
  for (let i = 0; i < SEG; i++) {
    onRay(k, i * FACET, () => {
      use(k, 'steelDark', TINT.steelDark, 0.95).bevel(LID.radius + 0.6, LID.y - 0.32, 0, 0.6, 0.3, (LID.radius + 1.2) * t, 0.07);
      if (i % 6 === 0) use(k, 'hazard', [1, 1, 1], 0.8).box(LID.radius - 0.012, LID.y - 0.32, 0, 0.004, 0.2, LID.radius * t, FACE.nx);
      else if (i % 6 === 3) g.use('emissiveOrange').tint(1).box(LID.radius - 0.012, LID.y - 0.5, 0, 0.004, 0.025, LID.radius * t - 0.1, FACE.nx);
    });
  }
  g.tint(1);
}

/** Where the Lid's edge is `z` metres north or south of the middle: how far east or west the round hole reaches. */
const holeAt = (z: number): number => (Math.abs(z) < LID.radius ? Math.sqrt(LID.radius * LID.radius - z * z) : 0);

/** The slot: its floor and ceiling round the hole, its walls, and the rails the leaves ride out on. */
function slot(k: Kit): void {
  const g = k.geo;
  const S = SLOT;
  const cuts = [-S.halfZ, -15, -14.4, -13.5, -12, -9, -6, -3, 0, 3, 6, 9, 12, 13.5, 14.4, 15, S.halfZ];
  for (const s of [-1, 1]) {
    for (let i = 0; i < cuts.length - 1; i++) {
      const z0 = cuts[i]!, z1 = cuts[i + 1]!;
      const a = s * holeAt(z0), b = s * holeAt(z1), far = s * S.reach;
      use(k, 'steelDark', TINT.coldDark, 0.7 + (i % 2) * 0.06);
      patch(g, [a, S.y0, z0], [b, S.y0, z1], [far, S.y0, z1], [far, S.y0, z0], [far / 2, S.y0 + 9, 0], 3, 1);
      use(k, 'concreteDark', TINT.coldDark, 0.6);
      patch(g, [a, S.y1, z0], [b, S.y1, z1], [far, S.y1, z1], [far, S.y1, z0], [far / 2, S.y1 - 9, 0], 3, 1);
    }
    // End wall, and the buffers a leaf stops against.
    use(k, 'concreteDark', TINT.coldDark, 0.55);
    patch(g, [s * S.reach, S.y0, -S.halfZ], [s * S.reach, S.y0, S.halfZ], [s * S.reach, S.y1, S.halfZ], [s * S.reach, S.y1, -S.halfZ], [0, S.y0 + 1, 0], 6, 1);
    for (const z of [-13, -5, 5, 13]) {
      const x0 = s * (holeAt(z) + 0.4), x1 = s * (S.reach - 0.5);
      use(k, 'steel', TINT.cold, 0.75).bevel((x0 + x1) / 2, S.y0 + 0.09, z, Math.abs(x1 - x0) / 2, 0.09, 0.14, 0.03);
      use(k, 'hazard', [1, 1, 1], 0.7).bevel(s * (S.reach - 0.4), S.y0 + 0.5, z, 0.3, 0.32, 0.4, 0.05);
    }
  }
  for (const s of [-1, 1]) {
    use(k, 'concreteDark', TINT.coldDark, 0.6);
    patch(g, [-S.reach, S.y0, s * S.halfZ], [S.reach, S.y0, s * S.halfZ], [S.reach, S.y1, s * S.halfZ], [-S.reach, S.y1, s * S.halfZ], [0, S.y0 + 1, 0], 16, 1);
  }
  g.tint(1);
}

/** The Bore: concrete poured in ten lifts, a steel hoop at each joint, twelve ribs, six lines of cold light, a ladder. */
function shaft(k: Kit): void {
  const g = k.geo;
  const sheet = new Sheet();
  const y0 = SLOT.y1, lift = (BORE.y1 - y0) / LIFTS;
  for (let i = 0; i < FACES; i++) {
    const b = i * STEP;
    sheet.quad(
      toWorld(b, BORE.radius, BORE.y0, -HALF_W), toWorld(b, BORE.radius, BORE.y0, HALF_W),
      toWorld(b, BORE.radius, BORE.y1, HALF_W), toWorld(b, BORE.radius, BORE.y1, -HALF_W), [0, 50, 0],
    );
    onRay(k, b, () => {
      for (let j = 0; j < LIFTS; j++) {
        const ya = y0 + j * lift, yb = ya + lift;
        const toward: P3 = [0, (ya + yb) / 2, 0];
        use(k, 'concrete', TINT.cold, (j % 2 ? 0.86 : 1) * (0.92 + ((i * 5 + j * 3) % 4) * 0.035));
        patch(g, [BORE.radius, ya, -HALF_W], [BORE.radius, ya, HALF_W], [BORE.radius, yb, HALF_W], [BORE.radius, yb, -HALF_W], toward, 1, 2);
        use(k, 'steelDark', TINT.coldDark, 0.9).box(BORE.radius - 0.18, ya, 0, 0.18, 0.2, HALF_W, FACE.nx | FACE.py | FACE.ny);
        if (i % 4 === 0) g.use('emissiveWhite').tint(1).box(BORE.radius - 0.012, (ya + yb) / 2, 0, 0.004, lift * 0.34, 0.035, FACE.nx);
      }
    });
    if (i % 2) continue;
    onRay(k, b + STEP / 2, () => {
      const rv = BORE.radius / Math.cos((STEP / 2) * RAD);
      for (let j = 0; j < LIFTS; j++) {
        use(k, 'steelDark', TINT.coldDark, 1);
        g.box(rv - 0.24, y0 + (j + 0.5) * lift, 0, 0.22, lift / 2, 0.2, FACE.nx | FACE.pz | FACE.nz);
      }
    });
  }
  // The ladder up the north face: two rails and a rung every half metre. Nothing climbs it; it gives the Bore its size.
  onRay(k, 0, () => {
    use(k, 'steel', TINT.cold, 0.9);
    const x = BORE.radius - 0.3, h = BORE.y1 - y0;
    for (const z of [-0.3, 0.3]) g.box(x, y0 + h / 2, z, 0.035, h / 2, 0.035, FACE.sides);
    for (let y = y0 + 0.5; y < BORE.y1; y += 0.5) g.box(x, y, 0, 0.025, 0.025, 0.3, FACE.py | FACE.nx);
    for (let y = y0 + 2.6; y < BORE.y1; y += 5.28) g.box(x + 0.16, y, 0, 0.16, 0.03, 0.05, FACE.py | FACE.pz | FACE.nz | FACE.ny);
  });
  g.tint(1);
  sheet.build(k, 'concrete', true);

  // Moonlight at the foot of the Bore. The light volume stops 6 m above the Lid, so these are all it holds.
  for (let i = 0; i < 6; i++) {
    const [x, , z] = ring(i * 60, 10, 0);
    k.light(x, y0 + 1.6, z, GLOW.moon, 44, 17);
  }
  if (BAKE_LID_OPEN) k.light(0, LID.y + 1.2, 0, GLOW.moon, 90, 26);
}

/** The pit floor of the Rim round the Bore's mouth: a kerb, hazard paint, four masts. What the Packmule lifts out past. */
function rim(k: Kit): void {
  const g = k.geo;
  const y = BORE.y1, outer = 44;
  const rings = [BORE.radius, 19, 26, 34, outer, 70, 110, 155];
  const t = Math.tan((STEP / 2) * RAD);
  for (let i = 0; i < FACES; i++) {
    onRay(k, i * STEP, () => {
      k.collide((BORE.radius + outer) / 2, y - 1, 0, (outer - BORE.radius) / 2, 1, outer * t + 0.05, 'concrete');
      for (let j = 0; j < rings.length - 1; j++) {
        const r0 = rings[j]!, r1 = rings[j + 1]!;
        use(k, j === 0 ? 'concrete' : 'dirt', j === 0 ? TINT.cold : TINT.coldDark, 0.9 + ((i + j) % 3) * 0.05);
        patch(g, [r0, y, -r0 * t], [r0, y, r0 * t], [r1, y, r1 * t], [r1, y, -r1 * t], [0, y + 40, 0], 1, j > 1 ? 2 : 1);
      }
      // Kerb at the lip, low enough to step over, and a hazard band behind it.
      use(k, 'concrete', TINT.cold, 0.8).bevel(BORE.radius + 0.3, y + 0.22, 0, 0.3, 0.22, (BORE.radius + 0.6) * t, 0.06);
      use(k, 'hazard', [1, 1, 1], 0.7).box(BORE.radius + 1.1, y + 0.012, 0, 0.35, 0.001, (BORE.radius + 1.1) * t, FACE.py);
      // Beyond the playable collar the flyby sees the same terraced quarry all the way to the horizon.
      for (let j = 0; j < 3; j++) {
        const r = 105 + 12 * j;
        use(k, 'concreteDark', TINT.coldDark, 0.54 + j * 0.1).box(r, y + j * 4, 0, 6.1, 4.2, (r + 6) * t);
      }
      if (i % 3 === 0) {
        const r = 66 + (i % 5) * 6;
        const height = 12 + 5 * (i % 4);
        use(k, 'steelDark', TINT.coldDark).box(r, y + 3, 0, 5, 3, 8);
        g.use('emissiveOrange').tint(0.7).box(r - 5.03, y + 4, 0, 0.03, 0.16, 7.1);
        for (const dz of [-4, 4]) {
          use(k, 'steel', TINT.cold).cyl(r, y + 6, dz, r, y + height, dz, 1.6, 1.25, 12, true, true);
          g.use('emissiveOrange').tint(1).cyl(r, y + height - 0.4, dz, r, y + height, dz, 1.3, 1.3, 12, true, true);
        }
      }
      // A line of sodium markers on the haul road below the helicopter.
      for (let j = 0; j < 3; j++) {
        const r = 38 + j * 24;
        use(k, 'steelDark', TINT.coldDark).box(r, y + 1, 0, 0.16, 1, 0.16);
        g.use('emissiveOrange').tint(1).box(r, y + 2.15, 0, 0.21, 0.15, 0.21);
      }
      // Outer face, so the pit floor has an edge from the air.
      use(k, 'concreteDark', TINT.coldDark, 0.7);
      face(g, [outer, y - 2, -outer * t], [outer, y - 2, outer * t], [outer, y, outer * t], [outer, y, -outer * t], [outer + 30, y, 0]);
    });
  }
  g.tint(1);
  for (let i = 0; i < 4; i++) {
    const [x, , z] = ring(i * 90 + 45, BORE.radius + 4.5, 0);
    // Kit yaw that points the mast's lamps at the Bore's mouth.
    k.mast(x, z, y, 8, Math.atan2(-x, -z), 'white', 0, 0);
  }
}

export function authorBore(k: Kit): void {
  collar(k);
  slot(k);
  shaft(k);
  rim(k);
}
