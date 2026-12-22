/**
 * What has grown in the Kettle. Works steel at the landing; by the foot of the Throat the tunnel is as much gut as pipe; and
 * in the round room the mains climb every wall into the Lid. Looked at only: nothing here collides. What stands within reach
 * lies flat to a wall or the floor, the running lane and the hologram's band of wall stay clear, and it keeps its own dice.
 */
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import type { MapSpec } from '../spec';
import { Dresser, FLESH, WAX } from '../sumpDeep/dress';
import type { P3 } from '../sumpDeep/stage';
import { BRAKE_ROUTES, onBearing, REMAINDER, RIB_BEARINGS, TERRACE, THROAT, type Vec3 } from './plan';
import { kettleScenery } from './scenery';
import { ALCOVE, DOME, domeY, GLOW, HALF, LANDING, onRay, RAD, ring, THROAT_SECTION, TINT, toWorld, WALL_R } from './shared';

const RIBS: readonly number[] = Object.values(RIB_BEARINGS);
const gap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
/** Bearings the floor's own business needs clear: the furnaces, the door, the four climbs. */
const busy = (b: number): boolean => REMAINDER.intakeBearings.some(i => gap(b, i) < 11) || gap(b, 180) < 15 || RIBS.some(r => gap(b, r) < 8);

/** Unit vector out from the centre on `b`, and the one clockwise of it. */
const outward = (b: number): P3 => toWorld(b, 1, 0, 0);
const along = (b: number): P3 => toWorld(b, 0, 0, 1);

function throat(art: Dresser): void {
  const { k, dice } = art, H = THROAT_SECTION.half;
  /** `t` 0 at the landing to 1 at the door, `s` metres out from the middle, `h` over the floor. Outside of the bend is +s. */
  const at = (t: number, s: number, h: number): P3 => {
    const a = (90 - 90 * t) * RAD, r = THROAT.radius + s;
    return [THROAT.cx - r * Math.cos(a), THROAT.topY + (THROAT.bottomY - THROAT.topY) * t + h, THROAT.cz + r * Math.sin(a)];
  };
  const mouth = (t: number) => Math.abs(t - 0.5) * 90 < ALCOVE.halfAngle + 1.5;
  const lane = (t0: number, t1: number, s: number, h: number, wob: number): number[] => {
    const pts: number[] = [], n = Math.max(6, Math.round((t1 - t0) * 34)), ph = dice.range(0, 6);
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      pts.push(...at(t0 + (t1 - t0) * f, s + Math.sin(i * 1.3 + ph) * 0.05, h + Math.sin(i * 0.9 + ph) * wob));
    }
    return pts;
  };
  // Works pipe on both walls at the top; it does not reach the bottom as pipe.
  for (const [s, h, r] of [[-H + 0.22, 1.75, 0.13], [-H + 0.2, 2.1, 0.09], [H - 0.22, 1.75, 0.13]] as const) art.paint('steel', TINT.steel, 0.8).tube(lane(0.01, 0.42, s, h, 0), r, 7);
  // The mains. Each starts further down and is thicker than the last, and the gold in them gets out.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      // Off the outside wall none starts before the cache: nothing may hang across its mouth.
      const t0 = (side > 0 ? 0.585 : 0.12) + i * (side > 0 ? 0.04 : 0.055), r = 0.09 + i * 0.022, h = 0.28 + ((i * 5) % 7) * 0.42;
      if (t0 > 0.95) continue;
      const pts = lane(t0, 1, side * (H - r * 0.5), h, 0.22);
      art.paint('paintWhite', FLESH, dice.range(0.8, 1.2)).tube(pts, r, 7);
      if (i % 2) continue;
      // The slits face the middle of the tunnel: in toward the bend's centre off the outside wall, out from it off the inside.
      art.seam(pts, q => {
        const dx = THROAT.cx - pts[q * 3]!, dz = THROAT.cz - pts[q * 3 + 2]!, f = side / Math.hypot(dx, dz);
        return [dx * f, 0, dz * f];
      }, r);
    }
  }
  // Ribs of it over the crown in the lower half, closing in like a gullet, and what has been hung there to set.
  for (let t = 0.6; t < 0.99; t += 0.062) {
    const pts: number[] = [], crown = 4.6 - (t - 0.6) * 0.8;
    for (let i = 0; i <= 18; i++) {
      const a = Math.PI * (i / 18), w = Math.cos(a) * (H - 0.12), h = Math.sin(a) ** 0.62 * crown;
      pts.push(...at(t + Math.sin(i * 0.8) * 0.004, w, Math.max(0.05, h)));
    }
    art.paint('paintWhite', FLESH, dice.range(0.8, 1.15)).tube(pts, 0.16 + (t - 0.6) * 0.32, 8);
    art.drips(at(t, -1.2, crown * 0.95), at(t, 1.2, crown * 0.95), 7, 1.1, 0.08);
  }
  for (const [t, s] of [[0.2, 2.1], [0.27, -2.2], [0.34, 2.3], [0.4, -2.3], [0.62, 2.4], [0.7, -2.4], [0.78, 2.3]] as const) hanging(art, at(t, s, 2.35), at(t, s, 4.7)[1], dice.range(0, 6));
  for (let t = 0.1; t < 1; t += 0.09) if (!mouth(t)) art.pool(...at(t, dice.range(-2.4, 2.4), 0.03), dice.range(0.4, 0.8), WAX);
  // The cache, on the left on the way down: an arrow on the wall before it, a board over its mouth and its light on the path.
  const sign = (t: number, s: number, h: number, text: string, w: number, letters: number, color?: string) => {
    const a = (90 - 90 * t) * RAD, n: P3 = [Math.cos(a) * Math.sign(s), 0, -Math.sin(a) * Math.sign(s)];
    art.stencils.push({ text, at: at(t, s, h), normal: n, right: [n[2], 0, -n[0]], h: letters, max: w, color });
  };
  sign(0.33, H - 0.03, 2.05, 'LAST ISSUE 10 M', 2.4, 0.36, '#e2b04a');
  sign(0.5, ALCOVE.depth - 0.84, 2.62, 'TAKE WHAT YOU CAN SIGN FOR', 4.4, 0.32, '#e2b04a');
  sign(0.2, -H + 0.03, 2.75, 'STAFF ONLY BEYOND THIS TEMPERATURE', 4.2, 0.28);
  k.light(...at(0.5, 4.2, 2.1), GLOW.warm, 44, 7);
}

/** One of them in its wrapping, let down from the roof on a cord. `y` is the feet. */
function hanging(art: Dresser, foot: P3, roof: number, yaw: number, sides = 7): void {
  const g = art.k.geo;
  art.k.push(...foot, yaw);
  art.paint('plaster', [0.56, 0.44, 0.31], art.dice.range(0.55, 0.95));
  for (const s of [-0.08, 0.08]) g.lathe([0, 0, 0.07, 0.03, 0.1, 0.3, 0.13, 0.75, 0.16, 1.15, 0.13, 1.42, 0.05, 1.56], s, 0, 0, sides, true);
  g.lathe([0.07, 1.5, 0.11, 1.62, 0.1, 1.76, 0.04, 1.88, 0.02, 2.05], 0, 0, 0, sides, true);
  art.paint('rubber', [0.07, 0.06, 0.06]).cyl(0, 2, 0, 0, Math.max(2.1, roof - foot[1]), 0, 0.02, 0.02, 5, false, false);
  g.cyl(0, 1.05, 0, 0, 1.1, 0, 0.25, 0.25, 8, false, false);
  g.cyl(0, 0.5, 0, 0, 0.55, 0, 0.21, 0.21, 8, false, false);
  art.k.pop();
}

function landing(art: Dresser): void {
  const L = LANDING, S = L.z1 - 0.32, { k } = art;
  for (const [y, r, mat, tint] of [[1.3, 0.2, 'rust', TINT.rust], [1.85, 0.11, 'paintRed', [0.6, 0.28, 0.2]], [2.3, 0.15, 'steel', TINT.steel]] as const) {
    art.run([L.x0 + 0.6, L.y + y, S], [L.x1 - 0.4, L.y + y, S], r, mat, tint, 3);
    art.drips([L.x0 + 1, L.y + y - r, S], [L.x1 - 1, L.y + y - r, S], 9, 0.4, 0.05);
  }
  for (const s of [-1, 1]) art.vein([L.x0 + 0.1, L.y + 0.2, 65.5 + s * 3.7], [L.x0 + 0.12, L.y + 5, 65.5 + s * 1.4], [1, 0, 0], 0.17, 0.3, true);
  art.plate('THE KETTLE', [L.x0 + 0.12, L.y + 4.98, 65.5], [1, 0, 0], 2.7, 0.34, 0.3, '#e2b04a');
  art.plate('YOU HAVE BEEN VERY HELPFUL', [34, L.y + 3.3, L.z1 - 0.06], [0, 0, -1], 4.6, 0.56, 0.34);
  for (const [x, z, r] of [[30, 62.4, 1.1], [36, 68.6, 1.4], [28.4, 67, 0.9]] as const) art.pool(x, L.y + 0.01, z, r, WAX);
  k.light(L.x0 + 1.6, L.y + 1.9, 65.5, GLOW.gold, 46, 8);
}

// ------------------------------------------------------------------------------------------------
// The round room
// ------------------------------------------------------------------------------------------------

/** The floor: molten gutters let into it, spokes of plate between them, and paint that says which intake is which. */
function floor(art: Dresser): void {
  const { k } = art, g = k.geo;
  for (const r of [11.4, 29.2]) {
    for (let b = 0; b < 360; b += 7.5) {
      if (REMAINDER.intakeBearings.some(i => gap(b + 3.75, i) < (r < 20 ? 17 : 9)) || (r > 20 && (busy(b + 3.75) || RIBS.some(x => gap(b + 3.75, x) < 12)))) continue;
      onRay(k, b + 3.75, () => {
        const half = r * Math.sin(3.75 * RAD) + 0.01;
        art.paint('steelDark', TINT.soot).box(r, 0.008, 0, 0.3, 0.003, half, FACE.py);
        g.use('lava').tint(0.9).box(r, 0.013, 0, 0.09, 0.003, half, FACE.py);
        art.paint('steel', TINT.steelDark, 0.8).box(r, 0.018, 0, 0.3, 0.004, 0.05, FACE.py);
      });
    }
  }
  for (let b = 15; b < 360; b += 30) {
    if (busy(b) && gap(b, 180) > 16) continue;
    onRay(k, b, () => {
      art.paint('steelDark', TINT.steelDark, 0.62).box(20.3, 0.007, 0, 8.3, 0.003, 0.42, FACE.py);
      art.paint('steel', TINT.steel, 0.7);
      for (let x = 12.6; x < 28.4; x += 2.6) for (const z of [-0.33, 0.33]) g.cyl(x, 0.01, z, x, 0.03, z, 0.05, 0.035, 4, false, true);
    });
  }
  REMAINDER.intakeBearings.forEach((b, i) => {
    const a = along(b);
    for (const s of [-1, 1]) {
      const [x, , z] = toWorld(b, 21, 0, s * 4.3);
      // Read from the middle of the room, looking out.
      art.stencils.push({ text: `INTAKE ${i + 1}`, at: [x, 0.012, z], normal: [0, 1, 0], right: a, h: 1.35, max: 3.1, color: '#e2b04a' });
    }
  });
  for (const b of [160, 200]) {
    const [x, , z] = ring(b, 24.4, 0);
    art.stencils.push({ text: 'LEDGE', at: [x, 0.012, z], normal: [0, 1, 0], right: along(b), h: 0.9, max: 2.2, color: '#bfe6f2' });
  }
  for (let i = 0; i < 26; i++) {
    const b = art.dice.range(0, 360), r = art.dice.range(9, 31), [x, , z] = ring(b, r, 0);
    if (REMAINDER.intakeBearings.some(t => gap(b, t) * RAD * r < 3.4)) continue;
    art.pool(x, 0.006, z, art.dice.range(0.6, 1.9), i % 3 ? WAX : [0.12, 0.05, 0.035], i % 3 ? 'paintWhite' : 'rubber');
  }
}

/** The wall below the ledge: banks of mains between the furnaces, set tallow down their fronts, and light standing in the gaps. */
function wall(art: Dresser): void {
  const { k, dice } = art, g = k.geo;
  for (let f = 0; f < 48; f++) {
    const b = f * 7.5;
    if (busy(b)) continue;
    onRay(k, b, () => {
      const n = 3 + (f % 3);
      for (let i = 0; i < n; i++) {
        const z = -1.7 + (3.4 * (i + 0.5)) / n, r = 0.2 + dice.range(0, 0.2), x = WALL_R - 0.1 - r * 0.6;
        const flesh = (f * 3 + i) % 4 === 0;
        art.paint(flesh ? 'paintWhite' : 'rust', flesh ? FLESH : TINT.rust, dice.range(0.6, 1));
        const pts: number[] = [], lean = dice.range(-0.14, 0.14);
        for (let j = 0; j <= (flesh ? 7 : 1); j++) pts.push(x - (flesh ? 0.05 * (j % 2) : 0), 1.586 * j * (flesh ? 1 : 7), z + (flesh ? Math.sin(j * 1.1 + f) * lean : 0));
        g.tube(pts, r, 8);
        if (!flesh) for (const y of [1.6, 6.4]) art.paint('steelDark', TINT.steelDark).cyl(x - 0.02, y, z, x - 0.02, y + 0.16, z, r * 1.35, r * 1.35, 7, true, false);
        else art.seam(pts, () => [-1, 0, 0], r);
      }
      art.drips([WALL_R - 0.75, 9.4, -1.6], [WALL_R - 0.75, 9.4, 1.6], 4, 2.4, 0.13);
    });
  }
  // The ledge's lip: thirty years of overflow, set.
  for (let b = 0; b < 360; b += 3.75) {
    if (busy(b) && !(gap(b, 180) < 15 && gap(b, 180) > 11)) continue;
    onRay(k, b, () => art.drips([TERRACE.innerR + 0.16, 10.95, -0.9], [TERRACE.innerR + 0.16, 10.95, 0.9], 3, 1.5, 0.12));
  }
}

/** The great mains' line, wall to Lid: radius and height. */
const GUT = [[35, 21.5], [32.5, 23.6], [30, 25], [28, 25.5], [25.5, 25.1], [23, 24.5], [21, 25], [19.5, 26.4], [18.3, 28.2]] as const;

/** The roof: mains as thick as a man, up out of the wall and in to the Lid, with the gold still moving in them. */
function roof(art: Dresser): void {
  const { k, dice } = art;
  for (let i = 0; i < 24; i++) {
    const b = i * 15 + 7.5 + dice.range(-1.2, 1.2), r = 0.34 + dice.range(0, 0.26), ph = dice.range(0, 6);
    // Not over the brakes: those are read against bare roof.
    if (gap(b, 90) < 9 || gap(b, 270) < 9) continue;
    const pts: number[] = [];
    DOME.forEach(([dr, dy], j) => {
      const sway = Math.sin(j * 1.4 + ph) * 0.7, x = dr / Math.cos(HALF) - 0.3 - r * 0.4, y = dy - 0.35 - r * 0.4;
      pts.push(...toWorld(b, x, y, sway));
    });
    art.paint(i % 3 ? 'paintWhite' : 'rust', i % 3 ? FLESH : TINT.rust, dice.range(0.8, 1.2)).tube(pts, r, 9);
    if (i % 2) art.seam(pts, () => { const [ux, , uz] = outward(b); return [-ux * 0.62, -0.78, -uz * 0.62]; }, r);
    const [ax, ay, az] = ring(b, 24, 28), [bx, by, bz] = ring(b, 17, 29.4);
    art.drips([ax, ay - r, az], [bx, by - r, bz], 6, 2.6, 0.2);
  }
  // The great ones: thicker than a man is tall, slung under the dome from the wall to the Lid like the gut they are, and what is
  // stored along them. Between the return bells, clear of both brakes, and over the top of the hologram's band (`HOLOGRAM.y1`).
  for (const b of [33, 57.5, 129, 155, 205, 231, 302.5, 327]) {
    const r = dice.range(0.75, 1), pts: number[] = [], ph = dice.range(0, 6);
    GUT.forEach(([x, y], i) => pts.push(...toWorld(b, x, y, Math.sin(i * 0.8 + ph) * 0.7)));
    art.paint('paintWhite', FLESH, dice.range(0.85, 1.2)).tube(pts, r, 12);
    // Bands where it has been tied up.
    for (const i of [3, 5, 6]) {
      const p = pts.slice(i * 3, i * 3 + 3), q = pts.slice(i * 3 + 3, i * 3 + 6), m = (t: number): P3 => [p[0]! + (q[0]! - p[0]!) * t, p[1]! + (q[1]! - p[1]!) * t, p[2]! + (q[2]! - p[2]!) * t];
      art.paint('steelDark', TINT.steelDark).cyl(...m(0.42), ...m(0.58), r * 1.09, r * 1.09, 12, true, true);
      k.geo.cyl(...m(0.5), m(0.5)[0], domeY(GUT[i]![0]), m(0.5)[2], 0.05, 0.05, 5, false, false);
    }
    // Split down both sides of the belly, wide enough to see from the door.
    const [ox, , oz] = outward(b), [sx, , sz] = along(b);
    for (const s of [-1, 1]) art.seam(pts, () => [-ox * 0.45 + sx * 0.55 * s, -0.7, -oz * 0.45 + sz * 0.55 * s], r, 1.9);
    for (const i of [4, 5]) hanging(art, [pts[i * 3]!, pts[i * 3 + 1]! - r - 2.3 - dice.range(0, 0.5), pts[i * 3 + 2]!], pts[i * 3 + 1]! - r * 0.8, dice.range(0, 6), 5);
  }
  k.geo.tint(1);
}

function lights(art: Dresser): void {
  const { k } = art;
  // Inside the door, so nobody steps off the ramp into black.
  k.light(...onBearing(180, 25, 3.2), GLOW.amber, 26, 10);
  // The two climbs to the ledge are the brightest gold in the room after the column.
  for (const b of [RIB_BEARINGS.southEast, RIB_BEARINGS.southWest]) {
    const up = (r: number, y: number): Vec3 => onBearing(b, r, y);
    k.light(...up(26.4, 5.2), GLOW.gold, 66, 8);
    k.light(...up(28.6, 10.4), GLOW.gold, 54, 7);
  }
  // A light on each brake, and what it is called, big enough to read across the room.
  for (const [route, n] of [[BRAKE_ROUTES.east, 1], [BRAKE_ROUTES.west, 2]] as const) {
    const b = route.brakeBearing, d = outward(b);
    k.light(...onBearing(b, 32.8, 14.6), 0xffd9a0, 40, 5);
    k.light(...onBearing(b, 29.4, route.gantryY + 5), 0xffd9a0, 52, 8);
    art.stencils.push({ text: `LID BRAKE ${n}`, at: ring(b, WALL_R - 0.03, 14.3), normal: [-d[0], 0, -d[2]], right: along(b), h: 1.5, max: 4.2, color: '#e2b04a' });
  }
  // The column is the thing in the room: three ember lights stand off its waist, either side of it from the door.
  for (const b of [0, 142, 218]) k.light(...onBearing(b, 11.5, 13), GLOW.amber, 82, 14);
  // Under the great mains, so the roof is a red vault and not a blue lid.
  for (const b of [45, 142, 218, 315]) k.light(...onBearing(b, 23.5, 21.6), GLOW.ember, 110, 9.5);
  // Moonlit haze down the Bore's throat, over the head of it.
  art.shafts.push({ from: [0, 33, 0], to: [0, 9, 0], r0: 8, r: 10.5, color: 0x86b4ff, strength: 0.16 });
  // Tallow still coming down out of the return bells, thinning to nothing long before the floor.
  for (const b of [18, 49, 66, 116, 142, 218, 244, 294, 311, 342]) {
    const [x, , z] = ring(b, 20.8, 0), y = b % 2 ? 20.6 : 23;
    art.flames.push({ at: [x, y, z], w: 0.5, h: 8.5, pour: 'thin' });
  }
}

export function authorDressing(k: Kit, spec: MapSpec): void {
  const art = new Dresser(k, 7744);
  landing(art);
  throat(art);
  floor(art);
  wall(art);
  roof(art);
  lights(art);
  k.geo.tint(1);
  spec.scenery = ctx => kettleScenery(ctx, art);
}
