/**
 * The Spoil: seven slag heaps in two staggered rows, the walkable one with its dozer track, the berm across the north end
 * with the cut in it, the drain under TALLY 2's road, the burnt Docket, the wrecks and the Spitters' ruins.
 */
import { mulberry32 } from '../../../core/math';
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { plume } from '../../kit/plume';
import { blot, WET } from '../../kit/remains';
import { rebar, truck } from '../../kit/props';
import type { MapSpec } from '../spec';
import { DRAIN } from './layout';
import { reclaimer } from './reclaimer';
import { crater, ground, hedgehog, mass, mound, type P3, paint, patch, quadTo, scree, TONE } from './parts';
import { BERM, FACE as HEADING, GATES, HEAPS, LV, SPITTER_PERCHES, STRIKE_MARKS, SUMP_RIM_ANCHORS, SUMP_RIM_RACKS } from './plan';
import { SUMP_ANCHORS, SUMP_RACKS } from '../../../campaign/sump/ids';

const A = SUMP_ANCHORS.rim;
/** The kit's yaw for something whose nose points along the mission's `yaw`. */
const noseYaw = (yaw: number): number => yaw + Math.PI / 2;

/** The dozer track up the south side of the walkable heap: in from the east end, up to a landing level with the top. */
const TRACK = { x0: -27.6, x1: -17, landX: -23.8, z0: 46, z1: 50 } as const;

function heaps(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  for (const h of HEAPS) {
    const walk = h.y1 === LV.heap;
    // The walkable heap gives up its south edge to the track.
    const z1 = walk ? 47.5 : h.z1;
    mound(k, h.x0, h.z0, h.x1, z1, h.y0, h.y1 - h.y0, { shoulder: 1.5, rough: walk ? 0.16 : 0.26, tone: TONE.slagDark, top: TONE.clinker });
    scree(k, (h.x0 + h.x1) / 2, 0, h.z0 - 0.4, 2.6, 9);
    scree(k, h.x0 - 0.3, 0, (h.z0 + h.z1) / 2, 1.8, 6);
    scree(k, h.x1 + 0.3, 0, (h.z0 + h.z1) / 2, 1.8, 6);
    // Tip lines: paler streaks down the faces where the last loads ran.
    spec.plan?.blocks.push({ x0: h.x0, z0: h.z0, x1: h.x1, z1: h.z1 });
  }

  // The track.
  const t = TRACK, top = LV.heap, cz = (t.z0 + t.z1) / 2, w = t.z1 - t.z0;
  paint(g, TONE.clinker, 0.95);
  k.ramp(t.x1, cz, 0, t.landX, cz, top, w, 'dirt', 0.9, false);
  g.tint(1);
  ground(k, 'dirt', TONE.clinker, [{ x0: t.x0, z0: t.z0, x1: t.landX, z1: t.z1 }], top, top, 2);
  // Solid under the slope, stepped just below it.
  const run = t.x1 - t.landX;
  for (let i = 0; i < 3; i++) {
    const xa = t.landX + (run * i) / 4, xb = t.landX + (run * (i + 1)) / 4;
    mass(k, xa, 0, t.z0, xb, top * (1 - (i + 1) / 4) - 0.28, t.z1, 'dirt');
  }
  // A timber crib holds its open side.
  paint(g.use('plywood'), [0.4, 0.37, 0.34]);
  quadTo(g, [t.x1, 0, t.z1], [t.landX, 0, t.z1], [t.landX, top, t.z1], [t.x1, 0, t.z1], 0, 0, 1);
  quadTo(g, [t.landX, 0, t.z1], [t.x0, 0, t.z1], [t.x0, top, t.z1], [t.landX, top, t.z1], 0, 0, 1);
  quadTo(g, [t.x0, 0, t.z1], [t.x0, 0, t.z0], [t.x0, top, t.z0], [t.x0, top, t.z1], -1, 0, 0);
  g.use('steelDark').tint(1);
  for (let x = t.x0 + 0.1; x < t.x1 - 0.6; x += 1.5) {
    const y = x <= t.landX ? top : top * ((t.x1 - x) / run);
    if (y > 0.3) g.box(x, y / 2, t.z1 + 0.05, 0.06, y / 2, 0.06, FACE.pz | FACE.px | FACE.nx);
  }
  // Cleats across it and a baulk down the open edge.
  k.along(t.x1, 0, cz, t.landX, top, cz, len => {
    g.use('plywood').tint(0.44, 0.4, 0.36);
    for (let u = 0.5; u < len; u += 0.7) g.box(u, 0.03, 0, 0.07, 0.03, w / 2 - 0.2, FACE.py | FACE.px | FACE.nx);
    g.bevel(len / 2, 0.11, w / 2 - 0.12, len / 2, 0.11, 0.1, 0.03);
  });
  g.bevel((t.x0 + t.landX) / 2, top + 0.11, t.z1 - 0.12, (t.landX - t.x0) / 2, 0.11, 0.1, 0.03);
  g.tint(1);
}

/** What is left of a tipping bunker on a heap top: the corner of a wall behind where a Spitter stands, rebar out of it. */
function perchRuin(k: Kit, x: number, y: number, z: number, turn: number): void {
  const g = k.geo;
  k.push(x, y, z, turn);
  paint(g.use('concrete'), TONE.concDark, 0.9);
  // The back wall, north of the perch, in three broken lifts.
  for (const [u, w, h] of [[-1.5, 0.9, 2.3], [-0.2, 1.1, 1.5], [1.2, 0.8, 0.8]] as const) {
    paint(g, TONE.concDark, 0.8 + k.rng() * 0.25);
    g.bevel(u, h / 2, -1.75, w / 2 + 0.2, h / 2, 0.22, 0.07);
  }
  g.bevel(-2.0, 0.9, -1.0, 0.22, 0.9, 0.7, 0.07);
  paint(g, TONE.concDark, 0.7).box(-0.2, 0.012, -0.2, 1.9, 0.012, 1.5, FACE.py | FACE.sides);
  g.tint(1);
  rebar(k, -1.5, 2.5, -1.75, 0, 0.9, 5);
  rebar(k, 1.2, 1.0, -1.75, 0, 0.6, 3);
  k.collide(-0.3, 0.75, -1.75, 1.7, 0.75, 0.22);
  k.collide(-2.0, 0.9, -1.0, 0.22, 0.9, 0.7);
  k.pop();
}

function berm(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  for (const b of BERM) {
    mound(k, b.x0, b.z0, b.x1, b.z1, b.y0, b.y1 - b.y0, { shoulder: 0.7, rough: 0.12, tone: TONE.slagDark, top: TONE.concDark });
    // A precast toe along the south foot: what makes it a built berm and not another heap.
    k.along(b.x0 + 1, 0, b.z1 + 0.06, b.x1 - 1, 0, b.z1 + 0.06, len => {
      const n = Math.max(1, Math.round(len / 3));
      for (let i = 0; i < n; i++) {
        paint(g.use('concrete'), TONE.conc, 0.7 + k.rng() * 0.25);
        g.bevel(((i + 0.5) / n) * len, 0.6, 0, len / n / 2 - 0.03, 0.6, 0.12, 0.05);
      }
    });
    g.tint(1);
    spec.plan?.blocks.push({ x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1 });
  }

  // The cut: a pier each side, with the rings the hauler is chained to. The hauler is the mission's.
  const cut = GATES.spoilCut, [cx, , cz] = cut.at, hw = cut.width / 2;
  for (const s of [-1, 1]) {
    const x = cx + s * (hw + 0.5);
    paint(g, TONE.conc, 0.86);
    k.block('concrete', x - 0.5, -0.3, cz - 1.5, x + 0.5, cut.height + 0.6, cz + 1.5, 0.12);
    g.tint(1).use('hazard');
    g.box(x - s * 0.505, 1.2, cz, 0.005, 0.7, 1.3, s < 0 ? FACE.px : FACE.nx);
    g.use('steelDark');
    for (const dz of [-1.56, 1.56]) g.cyl(x, 1.3, cz + dz, x, 1.3, cz + dz + Math.sign(dz) * 0.12, 0.22, 0.22, 8, true, true);
    g.use('emissiveRed').box(x, cut.height + 0.66, cz, 0.3, 0.05, 0.3, FACE.all);
  }
  // Close the space above the sliding leaf. The slag crest carries a screen
  // so the high walks cannot skip the gate, while leaving the leap visible.
  k.noClimb(() => {
    for (const b of BERM) {
      const mid = (b.x0 + b.x1) / 2, w = (b.x1 - b.x0) / 2;
      g.use('grate').tint(0.45).slab(mid, 6.5, cz, w, 2.5, 0.06, 3, FACE.nz | FACE.pz);
      k.collide(mid, 6.4, cz, w, 2.6, 0.09, 'grate', false);
      for (let x = b.x0; x < b.x1; x += 4) k.ibeam(x, 3.7, cz, x, 9.2, cz, 0.18, 0.2);
      k.beam(b.x0, 9, cz, b.x1, 9, cz, 0.1, 0.12);
    }
    k.truss(cx - hw - 0.5, 6.6, cz, cx + hw + 0.5, 6.6, cz, 4.6, 1.4, 'steelDark', 0.18);
    g.use('grate').tint(0.5).slab(cx, 6.5, cz, hw, 2.5, 0.06, 3, FACE.nz | FACE.pz);
    k.collide(cx, 6.5, cz, hw, 2.5, 0.12, 'grate', false);
  });
  g.use('emissiveRed').tint(1).box(cx, 4.15, cz + 0.74, hw, 0.06, 0.04, FACE.all);
  k.light(cx, cut.height + 1.5, cz + 2.5, 'red', 13, 9);
  k.light(cx, 5.4, cz + 5, 0xd4e8ff, 38, 14);
  patch(k, 'dirt', TONE.slagDark, cx - hw + 0.4, cz - 2.2, cx + hw - 0.4, cz + 2.6, 0.01);
  spec.plan?.gates.push({ x: cx, z: cz, yaw: cut.yaw, w: cut.width, bay: true });
  spec.plan?.doors.push({ x: cx, z: cz, dx: 0, dz: -1, w: cut.width });
}

/**
 * The drain: a sump under a steel grating flush with TALLY 2's road, burst from below. Two of the four leaves are torn open
 * between the bearers, wide enough for a Skitter. The collider is still the whole flat grating: men and Dockets cross it.
 */
function drain(k: Kit): void {
  const g = k.geo;
  const { x0, z0, x1, z1, floorY } = DRAIN, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2, hz = (z1 - z0) / 2;
  ground(k, 'concreteDark', TONE.soot, [DRAIN], floorY, 1.2, 3);
  paint(g.use('concreteDark'), TONE.concDark, 0.4);
  quadTo(g, [x0, floorY, z0], [x1, floorY, z0], [x1, 0, z0], [x0, 0, z0], 0, 0, 1);
  quadTo(g, [x0, floorY, z1], [x1, floorY, z1], [x1, 0, z1], [x0, 0, z1], 0, 0, -1);
  quadTo(g, [x0, floorY, z0], [x0, floorY, z1], [x0, 0, z1], [x0, 0, z0], 1, 0, 0);
  quadTo(g, [x1, floorY, z0], [x1, floorY, z1], [x1, 0, z1], [x1, 0, z0], -1, 0, 0);
  g.tint(1).use('steelDark');
  // Bearers under the grating, then the grating in four leaves, then its kerb.
  for (const dx of [-1.5, 0, 1.5]) k.ibeam(cx + dx, -0.2, z0, cx + dx, -0.2, z1, 0.24, 0.18);
  g.use('grate').tint(0.8);
  for (const [sx, sz] of [[-1, 1], [1, -1]] as const) g.slab(cx + sx * hx / 2, -0.035, cz + sz * hz / 2, hx / 2 - 0.04, 0.035, hz / 2 - 0.04, 1.5, FACE.py | FACE.ny);
  // The two burst leaves: a strip left along the kerb, the rest gone.
  g.slab(cx - 2.6, -0.035, cz - hz / 2, 0.36, 0.035, hz / 2 - 0.04, 1.5, FACE.py | FACE.ny);
  g.slab(cx + 2.6, -0.035, cz + hz / 2, 0.36, 0.035, hz / 2 - 0.04, 1.5, FACE.py | FACE.ny);
  burst(k, cx - 1.12, cz - hz / 2, 1.1, hz / 2 - 0.15, 0x9);
  burst(k, cx + 1.12, cz + hz / 2, 1.1, hz / 2 - 0.15, 0x22);
  g.tint(1).use('steelDark');
  g.bevel(cx, -0.03, z0 - 0.1, hx + 0.2, 0.05, 0.1, 0.02);
  g.bevel(cx, -0.03, z1 + 0.1, hx + 0.2, 0.05, 0.1, 0.02);
  g.bevel(x0 - 0.1, -0.03, cz, 0.1, 0.05, hz, 0.02);
  g.bevel(x1 + 0.1, -0.03, cz, 0.1, 0.05, hz, 0.02);
  g.use('hazard');
  for (const s of [-1, 1]) g.box(cx, 0.012, cz + s * (hz + 0.5), hx + 0.2, 0.004, 0.2, FACE.py);
  k.collide(cx, -0.08, cz, hx, 0.08, hz, 'grate', false);
  // Something down there is lit.
  g.use('emissiveDim').box(cx, floorY + 0.04, cz, 0.06, 0.02, hz - 0.4, FACE.py);
  g.tint(1);
  k.light(cx - 1.1, floorY + 0.4, cz - 1.4, 0xa9cf8c, 5, 2.6);
  k.light(cx + 1.1, floorY + 0.4, cz + 1.4, 0xa9cf8c, 5, 2.6);
  plume(k, cx, floorY + 0.6, cz, { smoke: 0.55, rise: 3.6, pale: 0.8, cover: 0.2 });
}

/** One hole in the grating, `hx` by `hz` about (x, z): its leaves peeled up and out all round it, scorch, and claw marks leading off. */
function burst(k: Kit, x: number, z: number, hx: number, hz: number, seed: number): void {
  const g = k.geo, rng = mulberry32(seed);
  // A strip of grating `w` wide, torn off the hole's edge at (px, pz) and curled back along (ox, oz).
  const peel = (px: number, pz: number, ox: number, oz: number, w: number) => {
    const reach = 0.3 + rng() * 0.3, up = 0.2 + rng() * 0.16, skew = (rng() - 0.5) * 0.3, tip = w * (0.35 + rng() * 0.4);
    const at = (out: number, y: number, side: number): P3 => [px + ox * out - oz * side, y, pz + oz * out + ox * side];
    const rows = [[0, -0.03, 0, w], [reach * 0.3, up * 0.66, skew * 0.4, w * 0.92], [reach, up, skew, tip]] as const;
    for (let i = 0; i < 2; i++) {
      const [o0, y0, s0, w0] = rows[i]!, [o1, y1, s1, w1] = rows[i + 1]!;
      for (const face of [1, -1]) {
        g.use('grate').tint(0.95, 0.86, 0.8);
        quadTo(g, at(o0, y0, s0 - w0), at(o0, y0, s0 + w0), at(o1, y1, s1 + w1), at(o1, y1, s1 - w1), ox * -face, face, oz * -face);
      }
      for (const e of [-1, 1]) k.beam(...at(o0, y0, s0 + e * w0), ...at(o1, y1, s1 + e * w1), 0.008, 0.014, 'steelDark');
    }
    // A bar or two that let go of the rest.
    for (let i = 0; i < 2; i++) { const s = (rng() - 0.5) * 1.4 * w; k.beam(...at(0, -0.03, s), ...at(-0.05 + rng() * 0.3, 0.22 + rng() * 0.3, s + (rng() - 0.5) * 0.3), 0.007, 0.007, 'steelDark'); }
  };
  g.tint(0.75, 0.68, 0.64);
  const nx = 3, nz = 4;
  for (let i = 0; i < nx; i++) for (const s of [-1, 1]) peel(x + hx * ((i + 0.5) / nx * 2 - 1), z + s * hz, 0, s, hx / nx * (0.7 + rng() * 0.25));
  for (let i = 0; i < nz; i++) for (const s of [-1, 1]) peel(x + s * hx, z + hz * ((i + 0.5) / nz * 2 - 1), s, 0, hz / nz * (0.7 + rng() * 0.25));
  // Soot thrown up and out, and four-clawed drags away from it.
  for (let i = 0; i < 18; i++) {
    const a = rng() * Math.PI * 2, r0 = 3.1 + rng() * 0.3, l = 0.5 + rng() * 1.3, c = Math.cos(a), s = Math.sin(a), cx = (DRAIN.x0 + DRAIN.x1) / 2, cz = (DRAIN.z0 + DRAIN.z1) / 2;
    const m = Math.max(Math.abs(c), Math.abs(s)), q = r0 / m + 0.3 + l * 0.75;
    blot(k, 'wet', WET.soot, cx + c * q, 0.0195 + i * 0.0002, cz + s * q, l * 0.36, rng, 2, -a);
  }
  g.use('paintWhite').tint(0.5, 0.52, 0.56);
  for (let n = 0; n < 3; n++) for (let f = -1.5; f <= 1.5; f++) {
    const side = x < (DRAIN.x0 + DRAIN.x1) / 2 ? -1 : 1, px = side < 0 ? DRAIN.x0 - 0.45 : DRAIN.x1 + 0.45, pz = z + (n - 1) * 1.05 + f * 0.085, l = 0.6 + rng() * 0.5;
    g.quad(px, 0.024, pz - 0.012, px, 0.024, pz + 0.012, px + side * l, 0.024, pz + 0.05 + 0.004, px + side * l, 0.024, pz + 0.05 - 0.004);
    g.quad(px + side * l, 0.024, pz + 0.05 - 0.004, px + side * l, 0.024, pz + 0.05 + 0.004, px, 0.024, pz + 0.012, px, 0.024, pz - 0.012);
  }
  g.tint(1);
}

/**
 * The burnt Docket: a six-wheeled carrier gutted by fire, nose to the west, its load deck 1.1 m up and bare. The Rocket
 * Launcher lies on the deck.
 */
function burntDocket(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const a = SUMP_RIM_ANCHORS[A.burntDocket], [x, y, z] = a.at;
  const deck = SUMP_RIM_RACKS[SUMP_RACKS.spoilRocket].at[1] - y;
  k.push(x, y, z, noseYaw(a.yaw), 0, 0.035);
  const soot = (to: typeof g, s: number) => paint(to, [0.58, 0.5, 0.47], s);
  // Chassis rails and the deck on them.
  soot(g.use('rust'), 0.9);
  g.bevel(-0.6, 0.72, 0.62, 3.6, 0.13, 0.12, 0.03);
  g.bevel(-0.6, 0.72, -0.62, 3.6, 0.13, 0.12, 0.03);
  soot(g.use('steelDark'), 1.2);
  g.bevel(-1.3, deck - 0.09, 0, 2.7, 0.09, 1.5, 0.03);
  // Drop sides: the left one fallen, the right one bowed.
  soot(g.use('rust'), 1.3);
  g.bevel(-1.3, deck + 0.24, -1.46, 2.6, 0.24, 0.04, 0.02);
  g.bevel(-3.96, deck + 0.24, 0, 0.04, 0.24, 1.4, 0.02);
  k.push(-1.6, 0.16, 1.9, 0.1, 0, 0);
  g.bevel(0, 0, 0, 2.5, 0.04, 0.26, 0.02);
  k.pop();
  for (const u of [-3.6, -2.2, -0.8, 0.6]) g.use('steelDark').box(u, deck + 0.24, -1.4, 0.04, 0.24, 0.03, FACE.all);
  // Cab: a wedge nose, slit screens burnt through, the roof hatch blown open.
  soot(g.use('steelDark'), 1.5);
  g.bevel(2.55, 1.5, 0, 1.15, 0.85, 1.42, 0.16);
  quadTo(g, [3.7, 0.75, -1.3], [3.7, 0.75, 1.3], [4.25, 1.2, 1.1], [4.25, 1.2, -1.1], 1, -0.4, 0);
  quadTo(g, [3.7, 2.2, -1.3], [3.7, 2.2, 1.3], [4.25, 1.2, 1.1], [4.25, 1.2, -1.1], 1, 0.6, 0);
  quadTo(g, [3.7, 0.75, 1.3], [3.7, 2.2, 1.3], [4.25, 1.2, 1.1], [4.25, 1.2, 1.1], 0, 0, 1);
  quadTo(g, [3.7, 0.75, -1.3], [3.7, 2.2, -1.3], [4.25, 1.2, -1.1], [4.25, 1.2, -1.1], 0, 0, -1);
  paint(g.use('rubber'), TONE.soot, 0.4);
  g.box(3.99, 1.72, 0, 0.02, 0.2, 0.95, FACE.px);
  for (const s of [-1, 1]) g.box(2.6, 1.85, s * 1.425, 0.6, 0.2, 0.004, s > 0 ? FACE.pz : FACE.nz);
  k.push(2.3, 2.42, 0.2, 0.3, 0, 0.9);
  soot(g.use('steelDark'), 1.1).bevel(0, 0, 0, 0.5, 0.04, 0.5, 0.02);
  k.pop();
  // Engine bay behind the cab, still glowing through its louvres.
  soot(g.use('rust'), 1.0).bevel(1.05, 1.5, 0, 0.36, 0.42, 1.2, 0.05);
  g.use('emissiveOrange').tint(1);
  for (const dy of [-0.2, 0, 0.2]) g.box(0.685, 1.5 + dy, 0, 0.004, 0.025, 0.9, FACE.nx);
  // Wheels: three a side, tyres burnt off the rims, one axle down.
  for (const [u, sag] of [[2.9, 0], [-0.9, 0.12], [-2.9, 0]] as const) for (const s of [1, -1]) {
    paint(g.use('rubber'), TONE.soot, 0.7).cyl(u, 0.5 - sag, s * 1.5, u, 0.5 - sag, s * 1.12, 0.5, 0.5, 12);
    soot(g.use('rust'), 1.4).cyl(u, 0.5 - sag, s * 1.52, u, 0.5 - sag, s * 1.5, 0.28, 0.28, 8, false, true);
  }
  // Where the launcher lies: a thin warm line let into the deck.
  g.use('emissiveOrange').tint(1);
  g.box(0, deck + 0.004, 0.42, 0.75, 0.004, 0.015, FACE.py);
  g.box(0, deck + 0.004, -0.42, 0.75, 0.004, 0.015, FACE.py);
  g.tint(1);
  k.collide(-1.3, deck / 2 + 0.15, 0, 2.7, deck / 2 - 0.15, 1.5, 'metal');
  k.collide(2.75, 1.25, 0, 1.3, 0.95, 1.42, 'metal');
  // Still burning: in the cab, down in the engine bay, and along one tyre.
  plume(k, 2.35, 2.1, 0.3, { fire: 0.9 });
  plume(k, 1.05, 1.9, -0.2, { fire: 1.35, smoke: 0.6, rise: 15, cover: 0.62 });
  plume(k, -2.9, 0.9, 1.3, { fire: 0.55 });
  // The cargo hoops, burnt bare and leaning.
  for (const [u, lean] of [[-3.5, 0.1], [-2.1, -0.16], [-0.7, 0.05]] as const) {
    const y = deck, p = [u, y, -1.4, u + lean, y + 1.15, -1.32, u + lean * 1.6, y + 1.6, -0.8, u + lean * 1.8, y + 1.72, 0, u + lean * 1.6, y + 1.6, 0.8, u + lean, y + 1.15, 1.32, u, y, 1.4];
    soot(g.use('rust'), 1.2).tube(p, 0.035, 5);
  }
  g.tint(1);
  k.light(1.4, 2.7, 0.2, 'orange', 20, 8.5);
  k.pop();
  // A cold lamp off the heap behind gives the wreck an edge: without it, it is one dark lump with a glow in it.
  k.light(x + 6, 4.4, z + 5, 0xc4dcf4, 40, 13);
  patch(k, 'dirt', TONE.soot, x - 5.4, z - 2.8, x + 5.2, z + 2.9, 0.014);
  scree(k, x + 3.6, 0, z + 2.6, 1.6, 7, TONE.soot);
  spec.plan?.blocks.push({ x0: x - 4.3, z0: z - 1.6, x1: x + 4, z1: z + 1.6 });
}

function dressing(k: Kit, spec: MapSpec): void {
  // Ruins behind each Spitter perch that stands on a heap; the berm's perch keeps its bare crest.
  for (const p of SPITTER_PERCHES) {
    if (HEAPS.some(h => p.at[0] > h.x0 && p.at[0] < h.x1 && p.at[2] > h.z0 && p.at[2] < h.z1)) perchRuin(k, p.at[0], p.at[1], p.at[2], 0);
  }
  // Wrecks: one under the west end of the berm, one on the trench bank.
  k.geo.tint(0.5, 0.46, 0.46);
  truck(k, -47, 0, 25.6, 0.15);
  truck(k, 17.2, 0, 29.4, Math.PI / 2 - 0.25, 0.05);
  k.geo.tint(1);
  spec.plan?.blocks.push({ x0: -51.8, z0: 24.2, x1: -42.2, z1: 27 }, { x0: 15.6, z0: 24.6, x1: 18.8, z1: 34.2 });
  // Sheet-iron huts the tip crews left: they come apart under fire.
  spec.shack(-22, 26, HEADING.north, 'sheet', 0, [0.56, 0.5, 0.46]);
  // Old obstacle line the works never cleared.
  for (const [x, z, yaw] of [[-42.6, 49.2, 0.4], [3.4, 40, 1.1], [16.4, 38.6, 0.2], [-9.6, 39, 2.0]] as const) hedgehog(k, x, 0, z, yaw);
  // Earlier strikes.
  for (const s of STRIKE_MARKS) crater(k, s.at[0] + k.rand(-2, 2), s.at[2] + k.rand(-2, 2), k.rand(1.6, 2.6));
  for (const [x, z] of [[-30, 44.5], [6, 47.5], [-40, 30.5], [8.4, 26.6], [-1.6, 39.5], [-18, 41], [-50, 39.4]] as const) crater(k, x, z, k.rand(1.0, 2.0));
}

export function authorRimSpoil(k: Kit, spec: MapSpec): void {
  heaps(k, spec);
  berm(k, spec);
  drain(k);
  burntDocket(k, spec);
  dressing(k, spec);
  reclaimer(k, spec);
}
