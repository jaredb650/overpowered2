import { mulberry32 } from '../../../core/math';
import type { Geo } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { floorStencil } from '../../kit/stencil';
import type { MapSpec } from '../spec';
import { Assembly, GOLD, INK, IVORY, OXIDE, SIDES, siding, TEAL, type Vec } from './construction';
import { BADLANDS_LANDMARKS } from './plan';
import { quartersAndCover } from './quarters';
import { yard } from './yard';

/** Chamfered sandstone voussoirs. Every course has its own chipped edges and bedding plane. */
export function stone(g: Geo, w: number, h: number, d: number, seed: number): void {
  const rand = mulberry32(seed);
  const corners: Vec[] = [];
  const n = 16;
  const round = (q: number) => Math.sign(q) * Math.abs(q) ** 0.39;
  const base = 0.79 + rand() * 0.17;
  for (const [j, y] of [-1, -0.81, 0.3, 0.43, 0.84, 1].entries()) {
    for (let i = 0; i < n; i++) {
      const a = 2 * Math.PI * (i + 0.41) / n;
      const r = 0.98 + rand() * 0.075 - (Math.abs(y) === 1 ? 0.098 : j === 2 ? 0.048 : 0);
      corners.push([round(Math.cos(a)) * r * w, y * h, round(Math.sin(a)) * r * d]);
    }
    if (!j) continue;
    const band = [0, 0.73, 0.92, 0.68, 1, 1.16][j]!;
    for (let i = 0; i < n; i++) {
      const a = n * (j - 1) + i, b = n * (j - 1) + (i + 1) % n;
      const v = base * band * (0.94 + rand() * 0.08);
      g.tint(v, v * 0.43, v * 0.22);
      g.tri(...corners[a]!, ...corners[a + n]!, ...corners[b]!);
      g.tri(...corners[b]!, ...corners[a + n]!, ...corners[b + n]!);
    }
  }
  for (let i = 0; i < n; i++) {
    g.tri(0, -h, 0, ...corners[i]!, ...corners[(i + 1) % n]!);
    g.tri(0, h, 0, ...corners[5 * n + (i + 1) % n]!, ...corners[5 * n + i]!);
  }
}

function arch(spec: MapSpec): void {
  const a = new Assembly(BADLANDS_LANDMARKS.sandstoneArch);
  for (const s of SIDES) {
    a.part('pier.' + s, 'column', [s * 9.8, 1.8, 0], [3.55, 1.8, 4.4], 'masonry', 202,
      { mat: 'sand', materialClass: 'stone', breakup: 'slab' }, g => stone(g, 3.55, 1.8, 4.4, s + 18));
    a.part('shoulder.' + s, 'column', [s * 9.44, 5.1, 0], [2.97, 1.5, 3.82], 'masonry', 155,
      { mat: 'sand', materialClass: 'stone', supports: ['pier.' + s], breakup: 'slab' }, g => stone(g, 2.97, 1.5, 3.82, s + 34));
    a.cargo('crate.' + s, s * 10, -6);
  }
  const count = 11, theta = Math.PI / count;
  for (let i = 0; i < count; i++) {
    const t = theta * (i + 0.5), d = 3.36 + 0.23 * Math.cos(i * 6.9);
    const h = 1.91 + 0.36 * Math.sin(i * 4.3);
    const left = i === 0 ? 'shoulder.1' : 'span.' + (i - 1);
    const right = i === count - 1 ? 'shoulder.-1' : 'span.' + (i + 1);
    a.part('span.' + i, 'slab', [9.3 * Math.cos(t), 6.53 + 9.3 * Math.sin(t), 0], [1.43, h, d], 'masonry', 132, {
      mat: 'sand', roll: t - Math.PI / 2, materialClass: 'stone', supports: [left, right],
      impactRadius: 8, impactDamage: 310, breakup: 'slab',
    }, g => stone(g, 1.53, h, d, i * 421));
  }
  a.finish(spec, 'arch', 'SANDSTONE ARCH', 180000);
}

function fuel(spec: MapSpec): void {
  const a = new Assembly(BADLANDS_LANDMARKS.fuelDepot);
  for (const s of SIDES) {
    const h = s > 0 ? 12 : 9;
    a.part('tank.' + s, 'hazard', [s * 5.15, h / 2, -3], [3.68, h / 2, 3.68], 'drywall', 94, {
      mat: 'paintWhite', color: 0xb92a11, materialClass: 'metal', hazardDelay: 1.05,
      hazardRadius: 14.6, hazardDamage: 395, fuelSpill: 6.5, breakup: 'sheet',
    }, g => {
      g.push(0, -h / 2, 0);
      g.tint(...IVORY).cyl(0, 0.2, 0, 0, h - 0.68, 0, 3.6, 3.6, 28);
      g.tint(...INK).cyl(0, 0, 0, 0, 0.42, 0, 3.77, 3.69, 28);
      for (let j = 1; j <= 4; j++) {
        const y = (h - 0.8) * j / 4;
        g.tint(0.31, 0.26, 0.21).cyl(0, y - 0.08, 0, 0, y + 0.02, 0, 3.67, 3.67, 28, false, false);
      }
      g.tint(...OXIDE).cyl(0, h - 3.55, 0, 0, h - 2.04, 0, 3.633, 3.633, 28, false, false);
      g.tint(...INK).cyl(0, h - 0.71, 0, 0, h - 0.12, 0, 3.72, 1.08, 28);
      g.cyl(0, h - 0.14, 0, 0, h, 0, 1.1, 1.1, 16);
      for (const sign of SIDES) g.tint(...INK).cyl(sign * 0.42, 0.21, 3.75, sign * 0.42, h, 3.75, 0.058, 0.058, 6);
      for (let y = 0.38; y < h; y += 0.47) g.tint(...GOLD).box(0, y, 3.76, 0.43, 0.031, 0.042);
      g.pop();
    });
    a.part('pipe.' + s, 'tower', [s * 10.1, 9, -9.4], [0.87, 9, 0.87], 'masonry', 136,
      { mat: 'paintWhite', materialClass: 'metal', breakup: 'sheet' }, g => {
        g.tint(...INK).cyl(0, -9, 0, 0, 9, 0, 0.93, 0.7, 12);
        for (let j = 0; j < 4; j++) {
          const y = j * 1.56 + 3;
          g.tint(...(j % 2 ? OXIDE : IVORY)).cyl(0, y, 0, 0, y + 1.56, 0, 0.81, 0.8, 12, false, false);
        }
      });
    a.part('beacon.' + s, 'wall', [s * 10.1, 18.22, -9.4], [0.29, 0.22, 0.29], 'glass', 12,
      { mat: 'emissiveRed', supports: ['pipe.' + s] });
    for (const t of SIDES) a.part('pump.' + s + t, 'column', [s * 7, 2.85, 7 + t * 2.21],
      [0.28, 2.85, 0.28], 'masonry', 89, { color: 0xbe652e, loadCapacity: 76000 });
    a.part('canopy.' + s, 'roof', [4.45 * s, 5.96, 7], [4.45, 0.26, 3.78], 'masonry', 114, {
      materialClass: 'metal', supports: ['pump.' + s + '-1', 'pump.' + s + '1', 'canopy.' + -s], breakup: 'sheet',
    }, g => {
      g.tint(...INK).box(0, 0, 0, 4.45, 0.26, 3.78);
      g.tint(...OXIDE).box(0, 0.08, 0, 4.47, 0.2, 3.85);
      g.tint(...IVORY).box(0, -0.094, 0, 4.49, 0.048, 3.89);
    });
    a.drum(s * 6.4, 6.1, 'petrol.' + s);
  }
  a.finish(spec, 'tankFarm', 'FUEL DEPOT', 194000);
}

/** Open tower made of four separately supported sections, with an access deck at 3.6 m. */
function derrick(spec: MapSpec): void {
  const a = new Assembly(BADLANDS_LANDMARKS.saltDerrick);
  const feet: string[] = [];
  for (const s of SIDES) for (const t of SIDES) {
    const id = 'foot.' + s + t;
    feet.push(id);
    a.part(id, 'column', [s * 3.6, 1.65, t * 3.6], [0.35, 1.65, 0.35], 'masonry', 127,
      { color: 0xe9bd82, loadCapacity: 185000 });
  }
  a.part('deck', 'slab', [0, 3.45, 0], [4.68, 0.15, 4.68], 'concrete', 182,
    { supports: feet, color: 0xe0b480, navWalkable: true, impactRadius: 8 });
  a.stairs('access', [13.1, 0, 0], [4.68, 3.6, 0], 3.1);
  // Leave the base of the rig open. A box around this whole section would seal the deck.
  const legs: string[] = [];
  for (const s of SIDES) for (const t of SIDES) {
    const id = 'leg.' + s + t;
    legs.push(id);
    a.part(id, 'column', [s * 3.18, 6.5, t * 3.18], [0.46, 2.9, 0.46], 'masonry', 114,
      { supports: ['deck'], navBlock: true, materialClass: 'metal', loadCapacity: 85000 }, g => {
        g.tint(...INK).cyl(s * 0.32, -2.9, t * 0.32, -s * 0.32, 2.9, -t * 0.32, 0.21, 0.17, 7);
        g.tint(...GOLD).box(s * 0.3, -2.71, t * 0.3, 0.32, 0.19, 0.32);
      });
  }
  a.part('shaft', 'column', [0, 6.5, 0], [0.52, 2.9, 0.52], 'masonry', 112,
    { supports: ['deck'], navBlock: true, materialClass: 'metal' }, g => {
      g.tint(0.26, 0.3, 0.29).cyl(0, -2.9, 0, 0, 2.9, 0, 0.49, 0.49, 10);
      for (const y of [-2.75, -1.6, 2.7]) g.tint(...OXIDE).cyl(0, y - 0.1, 0, 0, y + 0.1, 0, 0.61, 0.61, 12);
    });
  for (let j = 1; j < 4; j++) {
    const w = 3.5 - j * 0.64, v = w - 0.64;
    a.part('tower.' + j, 'tower', [0, 6.5 + j * 5.8, 0], [w, 2.9, w], 'masonry', 121, {
      materialClass: 'metal', supports: j === 1 ? legs : ['tower.' + (j - 1)], breakup: 'sheet', impactRadius: 7,
    }, g => {
      for (let i = 0; i < 4; i++) {
        g.push(0, 0, 0, i * Math.PI / 2);
        g.tint(...(j === 3 ? OXIDE : INK)).cyl(w, -2.9, w, v, 2.9, v, 0.21, 0.17, 7);
        for (const s of SIDES) g.tint(...OXIDE).cyl(s * w, -2.9, w, -s * v, 2.9, v, 0.115, 0.115, 5);
        g.tint(...GOLD).box(0, 2.79, v, v + 0.19, 0.11, 0.17);
        g.pop();
      }
      g.tint(0.26, 0.3, 0.29).cyl(0, -2.9, 0, 0, 2.9, 0, 0.49, 0.49, 10);
    });
  }
  a.part('head', 'catwalk', [0, 27.15, 0], [2.23, 0.35, 2.23], 'masonry', 83,
    { supports: ['tower.3'], color: 0xc49249, mat: 'steel', impactRadius: 7 });
  a.part('light', 'wall', [0, 27.95, 0], [0.48, 0.45, 0.48], 'glass', 12, { mat: 'emissiveOrange', supports: ['head'] });
  a.drum(-3, 4.51);
  a.cargo('store', -5, -6);
  a.finish(spec, 'derrick', 'SALT DERRICK', 177000);
}

function oasis(spec: MapSpec): void {
  const a = new Assembly(BADLANDS_LANDMARKS.wreckedOasis);
  for (const s of SIDES) {
    // Twin colonnades around a dry cistern. The gaps between them line up with the entry.
    for (let i = 0; i < 4; i++) {
      const z = i * 6 - 9;
      for (const t of SIDES) {
        a.part('pillar.' + s + '.' + t + '.' + i, 'column', [s * (8.1 + t * 2.7), 2.46, z],
          [0.39, 2.46, 0.39], 'masonry', 127, { mat: 'plaster', color: 0xd7a26c });
      }
      if (i === 3) break;
      a.part('sunshade.' + i + s, 'roof', [s * 8.1, 5.13, z + 3], [3.25, 0.21, 3], 'concrete', 114,
        { supports: SIDES.flatMap(t => [i, i + 1].map(j => 'pillar.' + s + '.' + t + '.' + j)),
          impactRadius: 5, color: 0xf8d2a1 });
      a.part('eaves.' + i + s, 'wall', [s * 4.92, 4.5, z + 3], [3, 0.42, 0.18], 'timber', 39, {
        mat: 'paintWhite', supports: ['sunshade.' + i + s], supportRole: 'infill', yaw: Math.PI / 2, breakup: 'sheet',
      }, g => siding(g, 3, 0.42, TEAL));
    }
    a.part('trough.' + s, 'wall', [s * 3.1, 0.59, 0], [0.32, 0.59, 4.1], 'masonry', 91, { color: 0xdfb786 });
    a.cargo('supply.' + s, s * 8.4, s * 4.83, 1.42);
    a.drum(s * 6.04, -s * 7.72, 'fuel.' + s);
  }
  a.finish(spec, 'cistern', 'OASIS ARCADES', 92000);
}

export function landmarks(k: Kit, spec: MapSpec): void {
  arch(spec);
  fuel(spec);
  derrick(spec);
  oasis(spec);
  quartersAndCover(k, spec);
  yard(spec);
  for (const site of Object.values(BADLANDS_LANDMARKS)) {
    k.push(site.x, 0, site.z, site.yaw);
    if (site !== BADLANDS_LANDMARKS.sandstoneArch) {
      k.geo.use('dryConcrete').tint(0.91, 0.73, 0.55).gridStep(-12, 0.012, 11, 24, 0, 0, 0, 0, -22, 5);
      floorStencil(k, site === BADLANDS_LANDMARKS.fuelDepot ? 'NO SMOKING' : 'KEEP CLEAR', 0, 9.9, 0, 0.91, IVORY, 0.021);
    }
    k.pop();
    k.light(site.x, 6, site.z, 0xffbc71, 36, 23);
  }
  k.geo.tint(1);
}
