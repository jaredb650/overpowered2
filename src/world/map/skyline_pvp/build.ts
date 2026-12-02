/**
 * Tithe Towers' structure. A tower is built once, for the north, through `turn(f)`: the south tower is the same calls
 * after a half turn. The skybridge and the two annexes are their own halves.
 */
import { FACE, type Mat } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { cable, machine } from '../../kit/props';
import type { MapSpec } from '../spec';
import { ANNEX, BRIDGE, type Flight, LV, type Rect, SKYLINE_PVP_BOUNDS, SKYLINE_PVP_PADS, TOWER, turn } from './plan';

type Rgb = readonly [number, number, number];
const SLATE: Rgb = [0.6, 0.68, 0.8];
const STEEL: Rgb = [0.5, 0.56, 0.66];
const DEEP = -34;
const PARAPET = 0.95;

const mid = (q: Rect) => ({ cx: (q.x0 + q.x1) / 2, cz: (q.z0 + q.z1) / 2, hx: (q.x1 - q.x0) / 2, hz: (q.z1 - q.z0) / 2 });

/** A box with its collider. */
function solid(k: Kit, mat: Mat, tint: Rgb, q: Rect, y0: number, y1: number, bev = 0.05, surface: 'concrete' | 'metal' | 'glass' = 'concrete'): void {
  const { cx, cz, hx, hz } = mid(q);
  k.geo.use(mat).tint(tint[0], tint[1], tint[2]).bevel(cx, (y0 + y1) / 2, cz, hx, (y1 - y0) / 2, hz, bev);
  k.geo.tint(1);
  k.collide(cx, (y0 + y1) / 2, cz, hx, (y1 - y0) / 2, hz, surface);
}

/** A walkable slab: top, underside and a steel edge, one collider. */
function deck(k: Kit, spec: MapSpec, q: Rect, y: number, thick: number, mat: Mat, tint: Rgb, step = 3): void {
  const g = k.geo;
  const { cx, cz, hx, hz } = mid(q);
  k.collide(cx, y - thick / 2, cz, hx, thick / 2, hz, mat === 'grate' ? 'grate' : mat === 'steel' ? 'metal' : 'concrete');
  g.use(mat).tint(tint[0], tint[1], tint[2]).slab(cx, y - thick / 2, cz, hx, thick / 2, hz, step, FACE.py);
  g.use('steelDark').tint(0.36, 0.4, 0.48).slab(cx, y - thick / 2, cz, hx, thick / 2, hz, 6, FACE.ny);
  g.use('steelDark').tint(STEEL[0], STEEL[1], STEEL[2]).box(cx, y - thick / 2, cz, hx + 0.02, thick / 2, hz + 0.02, FACE.sides);
  g.tint(1);
  spec.plan?.decks.push(q);
}

/** The shaft under a roof, down into the dark: curtain wall, floor bands and lit strips. Nothing collides down there. */
function shaft(k: Kit, q: Rect, top: number, glass: boolean): void {
  const g = k.geo;
  const { cx, cz, hx, hz } = mid(q);
  const h = top - DEEP;
  g.use(glass ? 'panel' : 'concreteDark').tint(glass ? 0.2 : 0.42, glass ? 0.26 : 0.46, glass ? 0.36 : 0.54).box(cx, DEEP + h / 2, cz, hx - 0.12, h / 2, hz - 0.12, FACE.sides);
  g.use('steelDark').tint(0.4, 0.45, 0.54);
  for (let y = top - 3.6; y > DEEP + 2; y -= 3.6) g.box(cx, y, cz, hx - 0.04, 0.16, hz - 0.04, FACE.sides);
  // Mullions on the two long faces.
  const longX = hx > hz;
  for (let u = -(longX ? hx : hz) + 4; u < (longX ? hx : hz) - 1; u += 4) {
    if (longX) g.box(cx + u, DEEP + h / 2, cz, 0.1, h / 2, hz - 0.02, FACE.pz | FACE.nz);
    else g.box(cx, DEEP + h / 2, cz + u, hx - 0.02, h / 2, 0.1, FACE.px | FACE.nx);
  }
  // A few lit windows on one floor in three: the only scale the drop has.
  for (let y = top - 5.4, i = 0; y > DEEP + 3; y -= 3.6, i++) {
    if ((i * 7 + Math.round(cx)) % 3 === 0) windows(k, cx, cz, hx - 0.1, hz - 0.1, y, 0.3);
  }
  g.tint(1);
}

/** Lit windows round one floor of a tower: small panes, most of them dark. Never a band. */
function windows(k: Kit, cx: number, cz: number, hx: number, hz: number, y: number, lit: number): void {
  const g = k.geo.use('emissiveDim').tint(1);
  for (const s of [1, -1]) {
    for (let u = -hx + 1.6; u < hx - 1.2; u += 2.6) if (k.rng() < lit) g.box(cx + u, y, cz + s * (hz + 0.02), 0.85, 0.42, 0.01, s > 0 ? FACE.pz : FACE.nz);
    for (let u = -hz + 1.6; u < hz - 1.2; u += 2.6) if (k.rng() < lit) g.box(cx + s * (hx + 0.02), y, cz + u, 0.01, 0.42, 0.85, s > 0 ? FACE.px : FACE.nx);
  }
}

/** A parapet along one edge: a low wall with a steel coping. Lethal edges are the gaps left between them. */
function parapet(k: Kit, spec: MapSpec, ax: number, az: number, bx: number, bz: number, y: number): void {
  const x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), z0 = Math.min(az, bz), z1 = Math.max(az, bz);
  const t = 0.22;
  const q = x1 - x0 > z1 - z0 ? { x0, z0: z0 - t, x1, z1: z0 + t } : { x0: x0 - t, z0, x1: x0 + t, z1 };
  if (q.x1 - q.x0 < 0.4 && q.z1 - q.z0 < 0.4) return;
  solid(k, 'concreteDark', [0.78, 0.84, 0.94], q, y, y + PARAPET, 0.04);
  const { cx, cz, hx, hz } = mid(q);
  k.geo.use('steel').tint(STEEL[0], STEEL[1], STEEL[2]).bevel(cx, y + PARAPET + 0.04, cz, hx + 0.03, 0.05, hz + 0.05, 0.02);
  k.geo.tint(1);
  spec.plan?.walls.push({ ax, az, bx, bz, half: t });
}

/** A yellow line on an edge with nothing behind it. */
function edge(k: Kit, ax: number, az: number, bx: number, bz: number, y: number): void {
  k.along(ax, y + 0.014, az, bx, y + 0.014, bz, len => {
    k.geo.use('hazard').tint(0.8).box(len / 2, 0, 0, len / 2, 0.001, 0.3, FACE.py);
    k.geo.tint(1);
  });
}

function stairs(k: Kit, spec: MapSpec, s: Flight, posts = true): void {
  k.stairs(s.ax, s.az, s.ay, s.bx, s.bz, s.by, s.w, 'steel', true);
  spec.plan?.decks.push({ x0: Math.min(s.ax, s.bx) - (s.az === s.bz ? 0 : s.w / 2), z0: Math.min(s.az, s.bz) - (s.az === s.bz ? s.w / 2 : 0), x1: Math.max(s.ax, s.bx) + (s.az === s.bz ? 0 : s.w / 2), z1: Math.max(s.az, s.bz) + (s.az === s.bz ? s.w / 2 : 0) });
  if (!posts) return;
  // Two trestles under the upper half: a stair stands on something.
  const g = k.geo;
  for (const f of [0.55, 0.9]) {
    const x = s.ax + (s.bx - s.ax) * f, z = s.az + (s.bz - s.az) * f, top = s.ay + (s.by - s.ay) * f - 0.45;
    const alongX = s.az === s.bz;
    g.use('steelDark').tint(STEEL[0] * 0.9, STEEL[1] * 0.9, STEEL[2] * 0.9);
    for (const o of [s.w / 2 - 0.1, -s.w / 2 + 0.1]) {
      g.box(x + (alongX ? 0 : o), (s.ay + top) / 2, z + (alongX ? o : 0), 0.06, (top - s.ay) / 2, 0.06, FACE.sides);
    }
    g.box(x, top, z, alongX ? 0.06 : s.w / 2, 0.06, alongX ? s.w / 2 : 0.06, FACE.all);
    g.tint(1);
  }
}

/** Glass in a steel frame: one collider, mullions every 2 m, a spandrel at the foot. */
function curtain(k: Kit, spec: MapSpec, ax: number, az: number, bx: number, bz: number, y0: number, y1: number): void {
  const g = k.geo;
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 0.3) return;
  k.push(ax, 0, az, Math.atan2(-(bz - az), bx - ax));
  k.collide(len / 2, (y0 + y1) / 2, 0, len / 2, (y1 - y0) / 2, 0.12, 'glass');
  g.use('glass').tint(0.7, 0.9, 1).box(len / 2, (y0 + y1) / 2 + 0.3, 0, len / 2, (y1 - y0) / 2 - 0.3, 0.03, FACE.pz | FACE.nz);
  g.use('steelDark').tint(STEEL[0] * 0.8, STEEL[1] * 0.8, STEEL[2] * 0.8);
  g.bevel(len / 2, y0 + 0.3, 0, len / 2, 0.3, 0.12, 0.03);
  g.bevel(len / 2, y1 - 0.1, 0, len / 2, 0.1, 0.12, 0.03);
  const n = Math.max(1, Math.round(len / 2));
  for (let i = 0; i <= n; i++) g.box((len * i) / n, (y0 + y1) / 2, 0, 0.05, (y1 - y0) / 2, 0.09, FACE.all);
  g.box(len / 2, y0 + (y1 - y0) * 0.62, 0, len / 2, 0.03, 0.07, FACE.pz | FACE.nz | FACE.py | FACE.ny);
  g.tint(1);
  k.pop();
  spec.plan?.walls.push({ ax, az, bx, bz, half: 0.12 });
}

/** A solid panelled wall of a penthouse or plant block: one face of it, drawn; its collider is the block's. */
function cladding(k: Kit, q: Rect, y0: number, y1: number, tint: Rgb, lit: 'emissiveCyan' | 'emissiveWhite' | null): void {
  const g = k.geo;
  const { cx, cz, hx, hz } = mid(q);
  const h = y1 - y0;
  // Panels: 3 m wide, a shadow gap between, each a shade apart.
  const band = (ux: number, uz: number, half: number, nx: number, nz: number) => {
    const n = Math.max(1, Math.round((half * 2) / 3));
    for (let i = 0; i < n; i++) {
      const u = -half + ((i + 0.5) / n) * half * 2, w = half / n - 0.03;
      for (let v = y0; v < y1 - 0.2; v += 3) {
        const top = Math.min(y1, v + 3), s = 0.86 + k.rng() * 0.18;
        g.use('panel').tint(tint[0] * s, tint[1] * s, tint[2] * s);
        g.bevel(cx + ux * u + nx * 0.03, (v + top) / 2, cz + uz * u + nz * 0.03, ux ? w : 0.05, (top - v) / 2 - 0.03, uz ? w : 0.05, 0.02);
      }
    }
  };
  band(1, 0, hx, 0, hz);
  band(1, 0, hx, 0, -hz);
  band(0, 1, hz, hx, 0);
  band(0, 1, hz, -hx, 0);
  g.use('steelDark').tint(0.4, 0.45, 0.54).box(cx, y1 - 0.14, cz, hx + 0.1, 0.14, hz + 0.1, FACE.sides | FACE.ny);
  if (lit) g.use(lit).tint(0.9).box(cx, y0 + h * 0.5, cz, hx + 0.085, 0.03, hz + 0.085, FACE.sides);
  g.tint(1);
}

/** A satellite dish on a short mast. */
function dish(k: Kit, x: number, y: number, z: number, yaw: number, r: number): void {
  const g = k.geo;
  g.use('steelDark').tint(STEEL[0], STEEL[1], STEEL[2]).cyl(x, y, z, x, y + r * 1.1, z, 0.12, 0.09, 8, false, false);
  g.bevel(x, y + 0.08, z, 0.4, 0.08, 0.4, 0.03);
  k.push(x, y + r * 1.25, z, yaw, -0.6);
  g.use('paintWhite').tint(0.8, 0.86, 0.94).lathe([0.08, 0, r * 0.5, r * 0.12, r * 0.86, r * 0.34, r, r * 0.52], 0, 0, 0, 16, true);
  g.use('steelDark').tint(0.4).cyl(0, 0.05, 0, 0, r * 0.9, 0, 0.03, 0.03, 6, false, true);
  k.pop();
  g.tint(1);
  k.collide(x, y + r * 0.8, z, 0.3, r * 0.8, 0.3, 'metal', false);
}

/** One tower: `f` 1 for the north, -1 for the south. */
function tower(k: Kit, spec: MapSpec, f: 1 | -1): void {
  const g = k.geo;
  const T = turn(f);
  const X = T.x, Z = T.z;
  const roof = T.rect(TOWER.roof);
  const name = f > 0 ? 'NORTH TOWER' : 'SOUTH TOWER';

  // Roof slab, wings and the shaft below.
  deck(k, spec, roof, LV.roof, 1, 'concrete', [0.72, 0.78, 0.88], 3);
  spec.plan?.fills.push({ ...roof, rgb: f > 0 ? [0.3, 0.4, 0.5] : [0.46, 0.38, 0.3], label: name });
  shaft(k, roof, -1, true);
  for (const w of TOWER.wings) {
    const q = T.rect(w);
    deck(k, spec, q, LV.roof, 0.6, 'steel', [0.5, 0.56, 0.66], 2);
    // Brackets under the wing, back to the shaft.
    const { cz } = mid(q);
    const out = Math.abs(q.x0) > Math.abs(q.x1) ? q.x0 : q.x1, inn = out === q.x0 ? q.x1 : q.x0;
    for (const dz of [-3.5, 0, 3.5]) k.beam(inn, -4.4, cz + dz, out, -0.7, cz + dz, 0.1, 0.14, 'steelDark');
    edge(k, out, q.z0, out, q.z1, LV.roof);
    const lip = f > 0 ? q.z1 : q.z0;
    edge(k, q.x0, lip, q.x1, lip, LV.roof);
  }

  // Upper penthouse and the helipad on it.
  const heli = T.rect(TOWER.heli);
  const hm = mid(heli);
  k.collide(hm.cx, LV.heli / 2, hm.cz, hm.hx, LV.heli / 2, hm.hz, 'concrete');
  g.use('concreteDark').tint(0.3, 0.34, 0.42).box(hm.cx, LV.heli / 2, hm.cz, hm.hx, LV.heli / 2, hm.hz, FACE.sides);
  cladding(k, heli, 0, LV.heli, [0.4, 0.47, 0.58], 'emissiveCyan');
  g.use('asphalt').tint(0.7, 0.74, 0.82).slab(hm.cx, LV.heli - 0.2, hm.cz, hm.hx, 0.2, hm.hz, 2.5, FACE.py);
  // The H in its ring, and four sodium floods on the corners.
  g.use('paintYellow').tint(0.95, 0.74, 0.2);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2, b = ((i + 1) / 24) * Math.PI * 2;
    k.along(hm.cx + Math.cos(a) * 6.5, LV.heli + 0.014, hm.cz + Math.sin(a) * 6.5, hm.cx + Math.cos(b) * 6.5, LV.heli + 0.014, hm.cz + Math.sin(b) * 6.5, len => {
      g.box(len / 2, 0, 0, len / 2 + 0.05, 0.001, 0.2, FACE.py);
    });
  }
  g.use('paintWhite').tint(0.9, 0.92, 0.96);
  g.box(hm.cx - 1.8, LV.heli + 0.014, hm.cz, 0.35, 0.001, 2.8, FACE.py);
  g.box(hm.cx + 1.8, LV.heli + 0.014, hm.cz, 0.35, 0.001, 2.8, FACE.py);
  g.box(hm.cx, LV.heli + 0.014, hm.cz, 1.8, 0.001, 0.35, FACE.py);
  g.tint(1);
  for (const sx of [1, -1]) for (const sz of [1, -1]) {
    const x = hm.cx + sx * (hm.hx - 0.7), z = hm.cz + sz * (hm.hz - 0.7);
    g.use('steelDark').tint(0.5).bevel(x, LV.heli + 0.3, z, 0.22, 0.3, 0.22, 0.05);
    g.use('emissiveOrange').box(x - sx * 0.1, LV.heli + 0.46, z - sz * 0.1, 0.13, 0.1, 0.13, FACE.all);
    k.light(x - sx * 1.5, LV.heli + 1.4, z - sz * 1.5, 'orange', 36, 14);
  }
  // The outer edges have a kerb, not a wall: a blast can still put someone over.
  const outerX = f > 0 ? heli.x0 : heli.x1, outerZ = f > 0 ? heli.z0 : heli.z1;
  edge(k, outerX, heli.z0, outerX, heli.z1, LV.heli);
  edge(k, heli.x0, outerZ, heli.x1, outerZ, LV.heli);

  // Executive floor: a glass pavilion with a concrete roof, columns and a lift core.
  const ex = T.rect(TOWER.exec);
  const em = mid(ex);
  deck(k, spec, ex, LV.exec, 0.6, 'concreteDark', [0.8, 0.86, 0.96], 3);
  g.use('carpet').tint(0.26, 0.3, 0.38).slab(em.cx, 0.012, em.cz, em.hx - 0.2, 0.012, em.hz - 0.2, 2.5, FACE.py);
  g.tint(1);
  const ceil = LV.exec - 0.6;
  const south = f > 0 ? ex.z1 : ex.z0, north = f > 0 ? ex.z0 : ex.z1, east = f > 0 ? ex.x1 : ex.x0;
  // South wall: glass, with two door gaps. Each gap gets a steel portal.
  const doors = TOWER.execDoors.map(([a, b]) => [Math.min(X(a), X(b)), Math.max(X(a), X(b))] as const).sort((a, b) => a[0] - b[0]);
  let u = ex.x0;
  for (const [a, b] of doors) {
    curtain(k, spec, u, south, a, south, 0, ceil);
    g.use('steelDark').tint(STEEL[0], STEEL[1], STEEL[2]);
    g.bevel(a - 0.1, ceil / 2, south, 0.12, ceil / 2, 0.2, 0.03);
    g.bevel(b + 0.1, ceil / 2, south, 0.12, ceil / 2, 0.2, 0.03);
    g.bevel((a + b) / 2, ceil - 0.5, south, (b - a) / 2, 0.5, 0.14, 0.03);
    g.use(f > 0 ? 'emissiveCyan' : 'emissiveOrange').box((a + b) / 2, ceil - 1.04, south, (b - a) / 2 - 0.2, 0.02, 0.15, FACE.pz | FACE.nz);
    g.tint(1);
    k.collide((a + b) / 2, ceil - 0.5, south, (b - a) / 2, 0.5, 0.14, 'metal');
    spec.plan?.doors.push({ x: (a + b) / 2, z: south, dx: 0, dz: 1, w: b - a });
    u = b;
  }
  curtain(k, spec, u, south, ex.x1, south, 0, ceil);
  // East wall: solid, the stair runs up it. North wall: the tower's edge, glass.
  solid(k, 'panel', [0.34, 0.4, 0.5], { x0: east - 0.2, z0: ex.z0, x1: east + 0.2, z1: ex.z1 }, 0, ceil, 0.03, 'metal');
  curtain(k, spec, ex.x0, north, ex.x1, north, 0, ceil);
  for (const [cx0, cz0] of TOWER.execColumns) k.column(X(cx0), Z(cz0), 0, ceil, 0.7, 'concrete');
  const corebox = T.rect(TOWER.execCore);
  solid(k, 'concreteDark', [0.6, 0.66, 0.78], corebox, 0, ceil, 0.05);
  const cm = mid(corebox);
  // Lift doors on the core's face toward the room.
  const face = f > 0 ? corebox.z1 : corebox.z0;
  for (const dx of [-1.6, 1.6]) {
    g.use('steel').tint(0.56, 0.62, 0.72).bevel(cm.cx + dx, 1.3, face, 0.7, 1.3, 0.04, 0.015);
    g.use('steelDark').tint(0.3).box(cm.cx + dx, 1.3, face + f * 0.045, 0.012, 1.3, 0.004, f > 0 ? FACE.pz : FACE.nz);
    g.use('emissiveWhite').box(cm.cx + dx, 2.78, face + f * 0.05, 0.3, 0.03, 0.004, f > 0 ? FACE.pz : FACE.nz);
  }
  g.tint(1);
  // A long table and two low planters: cover at the waist.
  solid(k, 'steelDark', [0.3, 0.33, 0.4], T.rect({ x0: -20, z0: -31.6, x1: -13, z1: -30.2 }), 0.74, 0.86, 0.02, 'metal');
  solid(k, 'steelDark', [0.3, 0.33, 0.4], T.rect({ x0: -19.4, z0: -31.2, x1: -13.6, z1: -30.6 }), 0, 0.74, 0.02, 'metal');
  solid(k, 'concrete', [0.7, 0.76, 0.86], T.rect({ x0: 5, z0: -27.6, x1: 8.4, z1: -26.6 }), 0, 0.9, 0.05);
  solid(k, 'concrete', [0.7, 0.76, 0.86], T.rect({ x0: -3, z0: -39.2, x1: 0.4, z1: -38.2 }), 0, 0.9, 0.05);
  for (const x of [-16, -4, 5]) k.lampBar(X(x), ceil - 0.04, Z(-31), 0, 2.6, f > 0 ? 'cyan' : 'orange', 40, 13);

  // Uplink block: plant, dishes and the pad to the crow's nest.
  const up = T.rect(TOWER.uplink);
  const um = mid(up);
  k.collide(um.cx, LV.heli / 2, um.cz, um.hx, LV.heli / 2, um.hz, 'concrete');
  g.use('concreteDark').tint(0.3, 0.34, 0.42).box(um.cx, LV.heli / 2, um.cz, um.hx, LV.heli / 2, um.hz, FACE.sides);
  cladding(k, up, 0, LV.heli, [0.34, 0.4, 0.5], 'emissiveWhite');
  g.use('concreteDark').tint(0.74, 0.8, 0.9).slab(um.cx, LV.heli - 0.2, um.cz, um.hx, 0.2, um.hz, 2.5, FACE.py);
  g.tint(1);
  dish(k, X(41.5), LV.heli, Z(-38), T.yaw(0.6), 1.5);
  dish(k, X(30.5), LV.heli, Z(-38.2), T.yaw(2.4), 1.1);
  for (const [x, z, yaw, w, h, d] of TOWER.uplinkPlant) machine(k, X(x), LV.heli, Z(z), T.yaw(yaw), w, h, d);
  spec.plan?.blocks.push(heli, up);

  // Crow's nest: a grate deck on a lattice mast, the spire and its beacon above.
  const nest = T.rect(TOWER.nest);
  const nm = mid(nest);
  deck(k, spec, nest, LV.nest, 0.3, 'grate', [1, 1, 1], 2);
  for (const sx of [1, -1]) for (const sz of [1, -1]) {
    const x = nm.cx + sx * (nm.hx - 0.4), z = nm.cz + sz * (nm.hz - 0.4);
    g.use('steelDark').tint(STEEL[0], STEEL[1], STEEL[2]).box(x, (LV.heli + LV.nest) / 2, z, 0.12, (LV.nest - LV.heli) / 2 - 0.15, 0.12, FACE.sides);
    k.collide(x, (LV.heli + LV.nest) / 2, z, 0.14, (LV.nest - LV.heli) / 2 - 0.15, 0.14, 'metal', false);
  }
  g.tint(1);
  for (const y of [LV.heli + 3, LV.heli + 6, LV.heli + 9]) {
    for (const s of [1, -1]) {
      k.beam(nm.cx - nm.hx + 0.4, y - 1.5, nm.cz + s * (nm.hz - 0.4), nm.cx + nm.hx - 0.4, y + 1.5, nm.cz + s * (nm.hz - 0.4), 0.05, 0.05, 'steelDark');
      k.beam(nm.cx + s * (nm.hx - 0.4), y - 1.5, nm.cz - nm.hz + 0.4, nm.cx + s * (nm.hx - 0.4), y + 1.5, nm.cz + nm.hz - 0.4, 0.05, 0.05, 'steelDark');
    }
  }
  k.rail([nest.x0, LV.nest, nest.z0, nest.x1, LV.nest, nest.z0, nest.x1, LV.nest, nest.z1, nest.x0, LV.nest, nest.z1, nest.x0, LV.nest, nest.z0]);
  g.use('steelDark').tint(STEEL[0], STEEL[1], STEEL[2]).cyl(nm.cx, LV.nest, nm.cz, nm.cx, LV.nest + 11, nm.cz, 0.22, 0.06, 8, false, true);
  g.use('emissiveRed').cyl(nm.cx, LV.nest + 11, nm.cz, nm.cx, LV.nest + 11.4, nm.cz, 0.16, 0.1, 8, false, true);
  g.tint(1);
  k.collide(nm.cx, LV.nest + 3, nm.cz, 0.2, 3, 0.2, 'metal', false);
  k.light(nm.cx, LV.nest + 10, nm.cz, 'red', 30, 16);
  k.light(nm.cx, LV.nest + 2.6, nm.cz, 'white', 18, 10);

  // Stairs and their landings.
  const S = TOWER.stairs;
  for (const s of [S.exec, S.heli, S.uplink1, S.uplink2, S.gate]) stairs(k, spec, T.flight(s), s !== S.heli && s !== S.gate);
  for (const l of TOWER.landings) {
    const q = T.rect(l);
    deck(k, spec, q, l.y, 0.3, 'grate', [1, 1, 1], 2);
    const lm = mid(q);
    g.use('steelDark').tint(STEEL[0] * 0.9, STEEL[1] * 0.9, STEEL[2] * 0.9);
    for (const sx of [1, -1]) for (const sz of [1, -1]) g.box(lm.cx + sx * (lm.hx - 0.1), (l.y - 0.3) / 2, lm.cz + sz * (lm.hz - 0.1), 0.06, (l.y - 0.3) / 2, 0.06, FACE.sides);
    g.tint(1);
  }

  // Plant on the roofs: what to stand behind.
  for (const [x, z, yaw, w, h, d] of TOWER.plant) machine(k, X(x), LV.roof, Z(z), T.yaw(yaw), w, h, d);
  for (const [x, z, yaw, w, h, d] of TOWER.execPlant) machine(k, X(x), LV.exec, Z(z), T.yaw(yaw), w, h, d);

  // Gatehouse of the skybridge: two piers and a slab at the height of the bridge's roof.
  const gate = T.rect(TOWER.gate);
  for (const sx of [1, -1]) {
    const a = sx * BRIDGE.x1, b = sx * 7;
    solid(k, 'concrete', SLATE, { x0: Math.min(a, b), z0: gate.z0, x1: Math.max(a, b), z1: gate.z1 }, 0, LV.spine - 0.4, 0.06);
    g.use(f > 0 ? 'emissiveCyan' : 'emissiveOrange').box(sx * (BRIDGE.x1 - 0.012), 2, (gate.z0 + gate.z1) / 2, 0.004, 1.6, 0.03, sx > 0 ? FACE.nx : FACE.px);
  }
  g.tint(1);
  deck(k, spec, gate, LV.spine, 0.4, 'steel', [0.5, 0.56, 0.66], 2);

  // Parapets. North edge whole; the ends as far as the wings; the south edge either side of the gatehouse.
  const zN = f > 0 ? roof.z0 : roof.z1, zS = f > 0 ? roof.z1 : roof.z0;
  parapet(k, spec, roof.x0, zN + f * 0.22, roof.x1, zN + f * 0.22, LV.roof);
  for (const x of [roof.x0 + 0.22, roof.x1 - 0.22]) parapet(k, spec, x, Z(-40), x, Z(-24), LV.roof);
  parapet(k, spec, roof.x0, zS - f * 0.22, -7, zS - f * 0.22, LV.roof);
  parapet(k, spec, 7, zS - f * 0.22, roof.x1, zS - f * 0.22, LV.roof);

  // Light: cold on the roof, one sodium flood over the gatehouse.
  for (const x of [-39, -22, 14, 41]) k.mast(X(x), Z(-15.2), LV.roof, 5.5, T.yaw(Math.PI), x === -22 || x === 14 ? 'cyan' : 'white', 46, 18);
  k.light(X(0), LV.spine + 2.5, Z(-17), 'orange', 30, 14);
  k.light(X(18), 3.2, Z(-36), 'white', 30, 14);
  k.light(X(36), LV.heli + 3, Z(-30), 'cyan', 30, 14);
  k.light(X(-10), LV.exec + 3, Z(-32), 'white', 34, 16);
}

/** The skybridge: a deck, a glass passage on it, and its roof, a steel spine with glass either side. */
function bridge(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const B = BRIDGE;
  const q = { x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1 };
  deck(k, spec, q, LV.roof, 1, 'concreteDark', [0.8, 0.86, 0.96], 2.5);
  // Roof: one collider, drawn as a spine and two glass strips so the passage below can be seen into.
  const y = B.roof, th = 0.3;
  k.collide(0, y - th / 2, 0, B.x1, th / 2, B.z1, 'metal');
  g.use('steel').tint(0.52, 0.58, 0.68).slab(0, y - th / 2, 0, 2, th / 2, B.z1, 2, FACE.py | FACE.ny);
  g.use('glass').tint(0.7, 0.9, 1);
  for (const s of [1, -1]) g.slab(s * 3.5, y - 0.03, 0, 1.5, 0.03, B.z1, 3, FACE.py | FACE.ny);
  g.use('steelDark').tint(STEEL[0], STEEL[1], STEEL[2]);
  for (const s of [1, -1]) {
    g.bevel(s * 2, y - th / 2, 0, 0.1, th / 2 + 0.03, B.z1, 0.03);
    g.bevel(s * B.x1, y - th / 2, 0, 0.12, th / 2 + 0.03, B.z1, 0.03);
  }
  for (let z = B.z0 + 2; z < B.z1 - 1; z += 4) g.box(0, y - th / 2, z, B.x1, th / 2, 0.06, FACE.py | FACE.ny | FACE.pz | FACE.nz);
  g.use('hazard').tint(0.8);
  for (const s of [1, -1]) g.box(s * 1.75, y + 0.014, 0, 0.12, 0.001, B.z1, FACE.py);
  g.tint(1);
  spec.plan?.fills.push({ ...q, rgb: [0.36, 0.42, 0.5], label: 'SKYBRIDGE' });
  // Glass walls and portal frames every 7 m.
  for (const s of [1, -1]) curtain(k, spec, s * (B.inner + 0.5), B.z0, s * (B.inner + 0.5), B.z1, 0, y - th);
  for (const z of [-14, -7, 0, 7, 14]) {
    g.use('steelDark').tint(STEEL[0], STEEL[1], STEEL[2]);
    for (const s of [1, -1]) g.bevel(s * (B.inner + 0.5), (y - th) / 2, z, 0.16, (y - th) / 2, 0.16, 0.04);
    g.bevel(0, y - th - 0.16, z, B.x1, 0.16, 0.12, 0.03);
    g.tint(1);
  }
  // Kiosks, staggered west, middle, east: the passage is crossed from cover to cover.
  for (const z of B.kiosks) {
    solid(k, 'panel', [0.36, 0.42, 0.52], { x0: z === 0 ? -1.9 : (z < 0 ? -4.2 : 0.6), z0: z - 0.7, x1: z === 0 ? 1.9 : (z < 0 ? -0.6 : 4.2), z1: z + 0.7 }, 0, 2.3, 0.06, 'metal');
    k.lampBar(0, y - th - 0.34, z + 3.5, 0, 2.4, 'white', 16, 9);
  }
  k.lampBar(0, y - th - 0.34, -10.5, 0, 2.4, 'white', 16, 9);
  // Under the deck: a box truss from tower to tower.
  k.truss(-B.x1 + 0.4, -2.4, B.z0, -B.x1 + 0.4, -2.4, B.z1, 2.6, 0, 'steelDark', 0.14);
  k.truss(B.x1 - 0.4, -2.4, B.z0, B.x1 - 0.4, -2.4, B.z1, 2.6, 0, 'steelDark', 0.14);
  k.light(0, y + 2.4, 0, 'orange', 26, 14);
}

/** An annex: a lower tower whose inner face is the wall run, a crane on its roof and the gondola the crane hangs. */
function annex(k: Kit, spec: MapSpec, f: 1 | -1): void {
  const g = k.geo;
  const T = turn(f);
  const q = T.rect(ANNEX);
  const m = mid(q);
  // One collider from the dark to the roof: the run never meets a seam.
  k.collide(m.cx, (DEEP + ANNEX.top) / 2, m.cz, m.hx, (ANNEX.top - DEEP) / 2, m.hz, 'glass', false);
  shaft(k, q, ANNEX.top, true);
  const inner = f > 0 ? q.x1 : q.x0, s = f > 0 ? 1 : -1;
  // The run face: glass in steel from below the roofs to the top, a hazard stripe where the feet go, a thin line above.
  g.use('glass').tint(0.66, 0.86, 1).slab(inner + s * 0.01, (ANNEX.top - 6) / 2, m.cz, 0.01, (ANNEX.top + 6) / 2, m.hz, 3, s > 0 ? FACE.px : FACE.nx);
  g.use('steelDark').tint(STEEL[0] * 0.8, STEEL[1] * 0.8, STEEL[2] * 0.8);
  for (let z = q.z0; z <= q.z1 + 0.01; z += 3.25) g.box(inner + s * 0.02, (ANNEX.top - 6) / 2, z, 0.02, (ANNEX.top + 6) / 2, 0.07, s > 0 ? FACE.px : FACE.nx);
  g.use('hazard').tint(0.72).box(inner + s * 0.03, 0.55, m.cz, 0.012, 0.16, m.hz - 0.2, s > 0 ? FACE.px : FACE.nx);
  g.use('emissiveCyan').tint(1).box(inner + s * 0.03, 4.2, m.cz, 0.012, 0.03, m.hz - 0.2, s > 0 ? FACE.px : FACE.nx);
  g.use('concreteDark').tint(0.6, 0.66, 0.76).slab(m.cx, ANNEX.top - 0.1, m.cz, m.hx, 0.1, m.hz, 3, FACE.py);
  g.use('steelDark').tint(0.4, 0.45, 0.54).box(m.cx, ANNEX.top + 0.25, m.cz, m.hx, 0.25, m.hz, FACE.sides);
  g.tint(1);
  spec.plan?.blocks.push(q);

  // Crane: a mast on the roof, a jib out over the gap, and the gondola on four cables.
  const mastX = m.cx + s * 1.6, jibY = ANNEX.top + 5.5, tip = inner + s * 4.4;
  g.use('paintYellow').tint(0.8, 0.62, 0.16).bevel(mastX, ANNEX.top + 2.9, m.cz, 0.4, 2.9, 0.4, 0.06);
  g.use('steelDark').tint(0.4).bevel(mastX, ANNEX.top + 0.25, m.cz, 0.9, 0.25, 0.9, 0.05);
  g.tint(1);
  k.truss(mastX - s * 3, jibY, m.cz, tip, jibY, m.cz, 0.9, 0.7, 'paintYellow', 0.07);
  g.use('steelDark').tint(0.4).bevel(mastX - s * 2.6, jibY - 0.2, m.cz, 0.7, 0.5, 0.6, 0.06);
  g.use('emissiveRed').box(tip, jibY + 0.6, m.cz, 0.1, 0.1, 0.1, FACE.all);
  g.tint(1);
  k.light(tip, jibY + 1, m.cz, 'red', 16, 10);
  const gon = T.rect(ANNEX.gondola);
  const gm = mid(gon);
  k.collide(gm.cx, -0.12, gm.cz, gm.hx, 0.12, gm.hz, 'grate', false);
  g.use('grate').slab(gm.cx, -0.04, gm.cz, gm.hx, 0.04, gm.hz, 1.5, FACE.py | FACE.ny);
  g.use('paintYellow').tint(0.8, 0.62, 0.16);
  for (const sz of [1, -1]) g.bevel(gm.cx, -0.1, gm.cz + sz * gm.hz, gm.hx, 0.14, 0.07, 0.02);
  g.bevel(gm.cx + s * gm.hx, -0.1, gm.cz, 0.07, 0.14, gm.hz, 0.02);
  g.tint(1);
  // Rail on the outer side and both ends; the side on the glass is open, the way in from a run.
  const ox = gm.cx + s * gm.hx;
  k.rail([ox, 0, gon.z0, ox, 0, gon.z1]);
  for (const sz of [1, -1]) {
    cable(k, ox, 1.1, gm.cz + sz * (gm.hz - 0.1), tip - s * 0.3, jibY - 0.4, m.cz + sz * 0.3, 0.1, 0.025);
    cable(k, gm.cx - s * (gm.hx - 0.1), 0, gm.cz + sz * (gm.hz - 0.1), tip - s * 1.8, jibY - 0.4, m.cz + sz * 0.3, 0.1, 0.025);
  }
  spec.plan?.decks.push(gon);
  // A way for anything that walks: the gondola is one jump from either wing.
  const wingZ = 14.6;
  spec.jump(gm.cx, 0, gon.z0 + 0.6, f * -47, 0, -wingZ, true);
  spec.jump(gm.cx, 0, gon.z1 - 0.6, f * -47, 0, wingZ, true);
}

/** The city: dark towers beyond the map, a few lit floors each. Nothing out there collides. */
function city(k: Kit): void {
  const g = k.geo;
  const B = SKYLINE_PVP_BOUNDS;
  const lots: readonly (readonly [number, number, number, number, number])[] = [
    [-96, -70, 16, 14, 26], [-70, -84, 12, 12, 44], [-30, -92, 18, 12, 18], [10, -96, 14, 14, 52], [48, -88, 16, 12, 30], [92, -72, 14, 16, 40],
    [-104, -20, 14, 18, 34], [-98, 34, 16, 14, 20], [104, -12, 14, 16, 22], [100, 40, 16, 16, 48],
    [-84, 82, 14, 12, 38], [-40, 94, 16, 12, 24], [4, 98, 14, 14, 46], [44, 90, 18, 12, 16], [82, 80, 12, 14, 32],
  ];
  for (const [x, z, hx, hz, top] of lots) {
    if (Math.abs(x) < B.x1 + hx && Math.abs(z) < B.z1 + hz) continue;
    const h = top - DEEP;
    g.use('concreteDark').tint(0.2, 0.23, 0.3).box(x, DEEP + h / 2, z, hx, h / 2, hz, FACE.sides | FACE.py);
    // Floor lines in dark steel, and a scatter of lit windows.
    g.use('steelDark').tint(0.3, 0.34, 0.42);
    for (let y = top - 4; y > DEEP + 4; y -= 4) g.box(x, y + 1.2, z, hx + 0.04, 0.1, hz + 0.04, FACE.sides);
    for (let y = top - 4, i = 0; y > DEEP + 4; y -= 4, i++) {
      if ((i * 5 + Math.round(x + z)) % 4 <= 1) windows(k, x, z, hx, hz, y, 0.28);
    }
    g.use('emissiveRed').tint(1).box(x, top + 0.5, z, 0.25, 0.25, 0.25, FACE.all);
  }
  g.tint(1);
}

export function authorTowers(k: Kit, spec: MapSpec): void {
  tower(k, spec, 1);
  tower(k, spec, -1);
  bridge(k, spec);
  const B = SKYLINE_PVP_BOUNDS;
  // The box that keeps a jump on the map: four walls and a lid, clear of every roof.
  k.containment(0, 50, 0, 60, 0.5, 42);
  k.containment(0, 12, B.z0 + 0.5, 60, 38, 0.5);
  k.containment(0, 12, B.z1 - 0.5, 60, 38, 0.5);
  k.containment(B.x0 + 0.5, 12, 0, 0.5, 38, 42);
  k.containment(B.x1 - 0.5, 12, 0, 0.5, 38, 42);
}

export function authorFlanks(k: Kit, spec: MapSpec): void {
  annex(k, spec, 1);
  annex(k, spec, -1);
  city(k);
  for (const p of SKYLINE_PVP_PADS) {
    spec.pad(p.from[0], p.from[1], p.from[2], p.to[0], p.to[1], p.to[2], p.arc);
    // The floor under the pad: a hazard square.
    const g = k.geo.use('hazard').tint(0.85);
    for (const s of [1, -1]) {
      g.box(p.from[0], p.from[1] + 0.014, p.from[2] + s * 2.3, 2.5, 0.001, 0.2, FACE.py);
      g.box(p.from[0] + s * 2.3, p.from[1] + 0.014, p.from[2], 0.2, 0.001, 2.1, FACE.py);
    }
    g.tint(1);
  }
}
