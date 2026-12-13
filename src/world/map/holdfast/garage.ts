/** Salt-stained vehicle sheds built into the ends of the dry dock. The campaign owns the four
 * shutter leaves. A solid wall all the way to each centre jamb hides the second crew from the first. */
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { stencil } from '../../kit/stencil';
import type { Site } from '../outpost/site';
import { BAY_OPENING, SLIP_BAYS, SLIP_LANES } from './plan';

export function slipGarages(k: Kit, site: Site): void {
  const g = k.geo, h = BAY_OPENING.height, mid = (SLIP_LANES.freight + SLIP_LANES.scout) / 2;
  for (const { back, door, dir } of SLIP_BAYS) {
    const cx = (back + door) / 2, hx = Math.abs(back - door) / 2;
    const front = dir > 0 ? FACE.px : FACE.nx;
    const wall = (x: number, z: number, w: number, d: number) => {
      g.use('concrete').tint(0.58, 0.55, 0.47).box(x, h / 2, z, w, h / 2, d, FACE.noBottom);
      k.collide(x, h / 2, z, w, h / 2, d, 'concrete');
      site.plan.blocks.push({ x0: x - w, z0: z - d, x1: x + w, z1: z + d });
    };
    wall(back, mid, 0.19, 6);
    for (const dz of [-5.65, 0, 5.65]) {
      const z = mid + dz, pad = dz ? 0.35 : 0.27;
      wall(cx + dir * 0.2, z, hx + 0.01, pad);
      g.use('panel').tint(0.19, 0.37, 0.39).box(cx, 2.95, z, hx, 1.9, pad + 0.022, FACE.nz | FACE.pz);
      g.use('paintWhite').tint(0.8, 0.7, 0.44).box(cx, 1.29, z, hx, 0.055, pad + 0.033, FACE.nz | FACE.pz);
      for (let d = 1; d < 2 * hx; d += 2.2) {
        g.use('steelDark').tint(0.72).box(back + dir * d, 2.97, z, 0.054, 1.88, pad + 0.061, FACE.sides);
      }
      // Recessed rails and reinforced feet protect the return channels.
      g.use('steelDark').tint(1).box(door + dir * 0.21, h / 2, z, 0.15, h / 2, pad + 0.025);
      g.use('paintYellow').tint(0.82, 0.6, 0.35).bevel(door + dir * 0.16, 0.63, z, 0.35, 0.63, pad + 0.09, 0.08);
      for (const y of [0.4, 0.9]) g.use('steelDark').tint(0.45).box(door + dir * 0.16, y, z, 0.36, 0.084, pad + 0.1, FACE.sides);
    }
    // Heavy cap, rain lip, and a narrow collector trough.
    g.use('concreteDark').tint(0.75).box(cx, h + 0.25, mid, hx + 0.26, 0.25, 6.1);
    k.collide(cx, h + 0.25, mid, hx + 0.26, 0.25, 6.1, 'concrete');
    g.use('rust').tint(0.63, 0.4, 0.28).box(door + dir * 0.53, h + 0.42, mid, 0.72, 0.076, 6.18);
    g.use('steelDark').tint(1).box(door + dir * 1.2, h + 0.5, mid, 0.063, 0.11, 6.19);
    for (const [i, z] of Object.values(SLIP_LANES).entries()) {
      const faceX = door + dir * 0.32;
      g.use('steelDark').box(faceX, h + 0.18, z, 0.21, 0.19, 2.49);
      g.use('emissiveOrange').box(faceX + dir * 0.22, h + 0.18, z, 0.012, 0.04, 1.05, front);
      // Bay number stamped on the beam, visible with the door open or shut.
      k.push(faceX + dir * 0.222, h + 0.18, z, dir * Math.PI / 2);
      stencil(k, String((dir > 0 ? 1 : 3) + i), 1.88, 0, 0, 0.275, [0.9, 0.76, 0.47]);
      k.pop();
      // Recessed drain, wheel guides, a pair of bottle jacks and a suspended lifting rail.
      g.use('steelDark').box(cx, 0.009, z, hx - 1, 0.008, 0.24, FACE.py);
      for (let d = 1.1; d < 2 * hx - 1; d += 0.34) g.box(back + dir * d, 0.022, z, 0.04, 0.006, 0.25, FACE.py);
      g.use('rust').box(cx, h - 0.09, z, hx - 0.25, 0.09, 0.095);
      for (const s of [-1, 1]) {
        const u = z + 2.07 * s, x = back + dir * 0.68;
        g.use('paintYellow').tint(0.65, 0.56, 0.35).box(cx, 0.014, u, hx - 0.3, 0.01, 0.059, FACE.py);
        g.use('rust').tint(0.92, 0.53, 0.27).cyl(x, 0, u, x, 0.73, u, 0.25, 0.14, 8);
        g.use('steelDark').tint(0.77).cyl(x, 0.71, u, x, 0.93, u, 0.06, 0.06, 8);
        g.box(x, 0.94, u, 0.16, 0.046, 0.13);
        g.box(cx, h - 0.09, u, 2.2, 0.09, 0.16);
        g.use('emissiveCyan').tint(0.55).box(cx, h - 0.19, u, 2.12, 0.02, 0.095, FACE.ny);
      }
      // Low extraction cowls on the roof, flanged and capped against the salt spray.
      const x = back + dir * (i === 0 ? 2.5 : 3.1);
      g.use('steelDark').tint(0.72).cyl(x, h + 0.5, z, x, h + 1.1, z, 0.73, 0.55, 12);
      for (const dy of [0.55, 0.97, 1.12]) g.use('rust').tint(0.69).cyl(x, h + dy, z, x, h + dy + 0.09, z, 0.83, 0.77, 12);
      g.tint(1);
    }
    k.light(door + dir * 1.25, h - 0.57, mid, 'orange', 16, 9);
  }
}
