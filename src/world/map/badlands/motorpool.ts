import { makeStairNode } from '../../destruction';
import { FACE, type Geo } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { floorStencil } from '../../kit/stencil';
import { skin } from '../holdfast/fittings';
import type { MapSpec } from '../spec';
import { Assembly, GOLD, INK, IVORY, OXIDE, SIDES, TEAL } from './construction';
import {
  BADLANDS_AIRCRAFT_PAD, BADLANDS_CONVOY_LANES, BADLANDS_FRAME_PAD, BADLANDS_JUMPS,
  BADLANDS_PLAYER_SPAWN, BADLANDS_RING_WAYPOINTS, BADLANDS_TERMINAL, BADLANDS_VEHICLE_PAD,
} from './plan';

function road(k: Kit, ax: number, az: number, bx: number, bz: number, ring: boolean): void {
  k.along(ax, 0, az, bx, 0, bz, len => {
    const g = k.geo, y = ring ? 0.023 : 0.009;
    g.use('sand').tint(0.51, 0.35, 0.23).box(len / 2, y, 0, len / 2 + 1.3, 0.001, 5.8, FACE.py);
    for (const s of SIDES) {
      // Identical lane spacing on the radial roads and the octagon. The tire tracks
      // feather out into the sand on either shoulder.
      for (const d of [1.35, 3.8]) {
        g.tint(0.41, 0.28, 0.17).box(len / 2, y + 0.005, d * s, len / 2, 0.001, 0.39, FACE.py);
      }
      for (let x = 0; x < len; x += 2) {
        const w = 0.3 + k.rng() * 0.95;
        g.tint(0.7, 0.46, 0.31).box(x + 1, y + 0.004, 5.9 * s, 1, 0.001, w, FACE.py);
      }
      g.use('paintWhite').tint(...IVORY);
      for (let x = 7; x < len - 6; x += 6) g.box(x, y + 0.008, 4.9 * s, 1.8, 0.001, 0.083, FACE.py);
      g.use('sand');
    }
    g.tint(1);
  });
}

function strip(k: Kit): void {
  const [x, , z] = BADLANDS_AIRCRAFT_PAD, g = k.geo;
  k.push(x, 0, z);
  g.use('tarmac').tint(0.81, 0.75, 0.67).box(0, 0.037, -69, 13, 0.001, 78, FACE.py);
  g.use('paintWhite').tint(...IVORY);
  for (let i = 0; i < 16; i++) g.box(0, 0.045, -11 - i * 8.6, 0.24, 0.002, 2.5, FACE.py);
  for (const sign of SIDES) {
    for (let i = 0; i < 5; i++) g.box(sign * (3 + i * 1.68), 0.045, 4, 0.5, 0.002, 3.7, FACE.py);
    g.box(sign * 11.5, 0.045, -69, 0.14, 0.002, 78, FACE.py);
    for (let i = 0; i < 5; i++) g.box(sign * 7.4, 0.045, -39 - i * 23, 0.6, 0.002, 3, FACE.py);
    for (let i = 0; i < 15; i++) {
      g.use('emissiveDim').box(sign * 12.4, 0.052, 5 - i * 10.4, 0.12, 0.008, 0.32, FACE.py);
    }
    g.use('paintWhite');
  }
  floorStencil(k, '3', -1.65, -4, 0, 4, IVORY, 0.046);
  floorStencil(k, '6', 1.65, -4, 0, 4, IVORY, 0.046);
  k.pop();
}

function terminal(k: Kit, spec: MapSpec): void {
  const [x, , z] = BADLANDS_TERMINAL;
  const yaw = Math.atan2(BADLANDS_PLAYER_SPAWN[0] - x, BADLANDS_PLAYER_SPAWN[2] - z);
  const a = new Assembly({ id: 'badlands.terminal', x, z, yaw });
  a.part('console', 'wall', [0, 1, 0], [1.3, 1, 0.65], 'masonry', 155, { materialClass: 'metal' }, g => {
    g.tint(...INK).bevel(0, -0.41, 0, 1.28, 0.59, 0.62, 0.09);
    g.tint(...TEAL).bevel(0, 0.49, -0.14, 1.16, 0.5, 0.39, 0.07);
    g.tint(...IVORY).box(0, 0.06, 0.45, 1.23, 0.06, 0.21);
    for (const s of SIDES) {
      g.tint(...GOLD).cyl(s * 1.16, -0.84, -0.43, s * 1.16, 1.68, -0.43, 0.083, 0.083);
      for (let i = 0; i < 6; i++) g.tint(0.28).box(s * 0.74, -0.72 + i * 0.098, 0.63, 0.34, 0.026, 0.021);
    }
  });
  a.part('display', 'wall', [0, 1.57, 0.28], [0.98, 0.32, 0.045], 'glass', 8, { mat: 'screen', supports: ['console'] });
  a.part('canopy', 'roof', [0, 2.74, 0.22], [1.52, 0.11, 1.02], 'timber', 74, {
    mat: 'steel', supports: ['console'], materialClass: 'metal', breakup: 'sheet',
  }, g => g.bevel(0, 0, 0, 1.52, 0.11, 1.02, 0.055));
  a.part('beacon', 'wall', [0, 2.74, 1.26], [1.45, 0.056, 0.035], 'glass', 8,
    { mat: 'emissiveCyan', supports: ['canopy'] });
  a.finish(spec, 'kiosk', 'MOTOR POOL', 2500);
  // The pad still accepts requisitions after the kiosk has been demolished.
  k.push(x, 0, z, yaw);
  k.geo.use('emissiveCyan').tint(1);
  for (const s of SIDES) k.geo.box(s * 1.6, 0.033, 0.6, 0.042, 0.003, 1.83, FACE.py);
  floorStencil(k, 'INSIGNIA', 0, 1.59, 0, 1.7, [0.12, 0.94, 1], 0.036);
  k.pop();
  k.light(x, 2.8, z, 0x57dcff, 16, 10);
}

export function roads(k: Kit, spec: MapSpec): void {
  for (const lane of BADLANDS_CONVOY_LANES) {
    if (lane.id !== 'lane_n') road(k, ...lane.spawn, ...lane.route[1]!, false);
  }
  BADLANDS_RING_WAYPOINTS.forEach((p, i, arr) => road(k, ...p, ...arr[(i + 1) % arr.length]!, true));
  strip(k);
  const g = k.geo;
  g.use('dryConcrete').tint(0.86, 0.79, 0.67).gridStep(-17, 0.02, 17, 34, 0, 0, 0, 0, -34, 3);
  for (let i = 0; i < 4; i++) {
    k.push(0, 0, 0, i * Math.PI / 2);
    for (const s of SIDES) {
      g.use('paintWhite').tint(...INK).box(12.6 * s, 0.027, 16.2, 4.4, 0.001, 0.62, FACE.py);
      for (let j = 0; j < 8; j++) {
        k.push((8.86 + j) * s, 0, 16.2, -0.48);
        g.tint(...GOLD).box(0, 0.032, 0, 0.25, 0.001, 0.56, FACE.py);
        k.pop();
      }
    }
    k.pop();
  }
  for (const pad of [BADLANDS_FRAME_PAD, BADLANDS_VEHICLE_PAD]) {
    const [x, , z] = pad, frame = pad === BADLANDS_FRAME_PAD;
    k.push(x, 0, z);
    for (let i = 0; i < 4; i++) {
      k.push(0, 0, 0, i * Math.PI / 2);
      g.use('paintWhite').tint(...(frame ? GOLD : IVORY)).box(0, 0.029, 3.65, 3.64, 0.002, 0.125, FACE.py);
      g.use(frame ? 'emissiveDim' : 'emissiveCyan').box(0, 0.032, 3.65, 1, 0.002, 0.057, FACE.py);
      k.pop();
    }
    floorStencil(k, frame ? 'TARGET' : 'CHEVRON', 0, 0, 0, 4.2, IVORY, 0.034);
    floorStencil(k, 'KEEP CLEAR', 0, 4.4, 0, 0.76, IVORY, 0.034);
    k.pop();
  }
  terminal(k, spec);
  for (const s of SIDES) for (const t of SIDES) {
    const x = s * 15.6, z = t * 15.6;
    const a = new Assembly({ id: 'badlands.mast.' + s + '.' + t, x, z, yaw: 0 });
    a.part('mast', 'column', [0, 2.53, 0], [0.31, 2.53, 0.31], 'timber', 65, { materialClass: 'metal', mat: 'paintWhite' }, g => {
      g.tint(...INK).bevel(0, -2.07, 0, 0.36, 0.46, 0.36, 0.045);
      g.cyl(0, -1.64, 0, 0, 2.43, 0, 0.15, 0.092, 8);
      for (let i = 0; i < 3; i++) g.tint(...GOLD).cyl(0, -1.54 + i * 0.34, 0, 0, -1.35 + i * 0.34, 0, 0.16, 0.16, 8);
      g.tint(...INK).box(0, 2.42, 0, 0.46, 0.11, 0.25);
    });
    a.part('lamp', 'wall', [0, 5.19, 0], [0.4, 0.13, 0.21], 'glass', 10, { mat: 'emissiveOrange', supports: ['mast'] });
    a.finish(spec, 'light', 'APRON LIGHT', 750);
    k.light(x, 5.4, z, 0xffa958, 24, 15);
  }
}

function jumpDeck(g: Geo, len: number, w: number): void {
  g.tint(...INK).box(0, 0, 0, len, 0.16, w);
  for (let x = -len + 0.4; x < len; x += 0.68) {
    g.tint(0.23, 0.23, 0.21).box(x, 0.164, 0, 0.048, 0.012, w - 0.2);
  }
  for (const s of SIDES) {
    g.tint(...OXIDE).box(0, 0, s * (w - 0.17), len, 0.21, 0.17);
    g.tint(...GOLD).box(0, 0.169, s * (w - 0.52), len, 0.012, 0.105);
    for (let i = -1; i <= 1; i++) {
      const x = i * len * 0.55;
      g.push(x, 0.19, s * 1.23, s * 1.02);
      g.tint(...(i === 1 ? GOLD : IVORY)).box(0, 0, 0, 1.48, 0.009, 0.38, FACE.py);
      g.pop();
    }
  }
  g.tint(...GOLD).box(len - 0.23, 0.188, 0, 0.23, 0.01, w - 0.35, FACE.py);
}

export function jumps(k: Kit, spec: MapSpec): void {
  for (const [i, { ax, az, bx, bz, rise }] of BADLANDS_JUMPS.entries()) {
    const run = Math.hypot(bx - ax, bz - az), w = i < 4 ? 4 : 4.6;
    const a = new Assembly({ id: 'badlands.jump.' + i, x: ax, z: az, yaw: Math.atan2(az - bz, bx - ax) });
    const supports: string[] = [];
    for (const s of SIDES) for (const fraction of [0.48, 0.96]) {
      const id = 'brace.' + s + '.' + fraction, h = rise * fraction - 0.34;
      a.part(id, 'column', [run * fraction, h / 2, s * (w - 0.43)], [0.23, h / 2, 0.23],
        'masonry', 95, { mat: 'rust', materialClass: 'metal', loadCapacity: 64000 });
      supports.push(id);
    }
    // Use live surface queries for the launch. Baking a one-way jump into groundHeight
    // would leave an invisible slope after the rigid deck falls.
    const deck = makeStairNode('deck', { ax, az, y0: 0, bx, bz, y1: rise, width: 2 * w },
      { mat: 'paintWhite', thickness: 0.16, hp: 180, tier: 1, anchored: false });
    const len = Math.hypot(run, rise) / 2;
    a.parts.push({ ...deck, supports, structuralMaterial: 'masonry', materialClass: 'metal',
      geometry: () => skin(g => jumpDeck(g, len, w)), breakup: 'sheet' });
    a.finish(spec, 'jump', 'LAUNCH RAMP', 12500);
    const x = (ax + bx) / 2, z = (az + bz) / 2;
    const dx = ax === bx ? w : run / 2, dz = az === bz ? w : run / 2;
    spec.plan!.decks.push({ x0: x - dx, x1: x + dx, z0: z - dz, z1: z + dz });
    k.light(bx, rise + 1, bz, 0xffbc68, 17, 13);
  }
}
