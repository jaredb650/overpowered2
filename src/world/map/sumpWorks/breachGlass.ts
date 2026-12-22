/**
 * The six cracked vats' fronts (plan.BREACH_VATS). Each front is one mesh of its own, named `sump.breachGlass.<index>`: the
 * lit fluid, what hangs in it and the crazed pane, so the mission bursts a vat by setting that mesh's `visible` to false.
 * What stays behind it, the empty drum and a rim of broken glass, is in the map's own geometry (vats.ts, `vat`). `reset` puts
 * every front back.
 */
import * as THREE from 'three';
import type { Ctx } from '../../../core/contracts';
import { mulberry32 } from '../../../core/math';
import { createAsh } from '../../kit/ash';
import type { Bucket, Geo, Mat } from '../../kit/geo';
import { filmMesh, glow, glowBuckets, glowMaterial, glowMesh, merged } from '../../kit/glow';
import { Kit } from '../../kit/kit';
import { createPlumes } from '../../kit/plume';
import { clone, type Rng } from '../../kit/remains';
import { roomGroup } from '../../kit/rooms';
import type { Scenery } from '../spec';
import { BREACH_VATS, HALL, WING } from './plan';

/** The window: how far it goes round either side of the crack, and its sill and head. */
export const PANE = { half: 0.95, y0: 0.72, y1: 4.05 } as const;
export const breachGlassName = (index: number): string => `sump.breachGlass.${index}`;
/** The way each vat's window looks: at the middle aisle, a little off square. As a yaw that turns local +Z out through it. */
export const breachYaw = (index: number): number => {
  const v = BREACH_VATS[index]!, side = v.centre[2] < (WING.z0 + WING.z1) / 2 ? 1 : -1;
  return (side > 0 ? 0 : Math.PI) + [0.3, -0.24, -0.34, 0.2, 0.36, -0.3][index]!;
};

/** One polyline of crack on the pane, as a tapering ribbon. Points are [angle, height]. */
function ribbon(g: Geo, r: number, pts: readonly (readonly [number, number])[], w: number): void {
  const at = (a: number, y: number) => [Math.sin(a) * r, y, Math.cos(a) * r] as const;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a0, y0] = pts[i]!, [a1, y1] = pts[i + 1]!;
    const len = Math.hypot((a1 - a0) * r, y1 - y0) || 1;
    const na = (-(y1 - y0) / len) / r, ny = ((a1 - a0) * r) / len;
    const w0 = w * (1 - i / pts.length), w1 = w * (1 - (i + 1) / pts.length);
    const p = at(a0 - na * w0, y0 - ny * w0), q = at(a1 - na * w1, y1 - ny * w1), s = at(a1 + na * w1, y1 + ny * w1), t = at(a0 + na * w0, y0 + ny * w0);
    g.quad(...p, ...q, ...s, ...t);
    g.quad(...t, ...s, ...q, ...p);
  }
}

/** Everything that goes when the glass does, in the vat's frame: origin on its foot, +Z out through the window. */
function front(k: Kit, r: number, rng: Rng): void {
  const { half, y0, y1 } = PANE;
  // The fluid: a lit curtain behind the figures, brightest low down, with dirt hanging in it.
  const cols = 18, rows = 9, back = r - 1.9;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const a0 = (i / cols - 0.5) * 2, a1 = ((i + 1) / cols - 0.5) * 2;
    const f = j / (rows - 1), edge = 1 - Math.abs(a0 + a1) * 0.42, v = (0.42 - 0.34 * f) * edge * (0.85 + rng() * 0.2);
    const u0 = y0 + (y1 - y0) * (j / rows), u1 = y0 + (y1 - y0) * ((j + 1) / rows);
    // Wider than the pane, so no angle through it finds the edge.
    const w = r * Math.sin(half) * 1.04;
    glow(k, v * 0.12, v * 0.78, v).quad(a0 * w, u0, back, a1 * w, u0, back, a1 * w, u1, back, a0 * w, u1, back);
  }
  // Three of the player's own, hanging at different depths, and a hand's width from the glass the one that is awake.
  for (const [x, y, z, yaw] of [[-1.5, 1.05, r - 1.35, 0.4], [1.35, 1.25, r - 1.25, -0.5], [0.12, 0.98, r - 0.62, 0.05]] as const) {
    clone(k, x + rng() * 0.2 - 0.1, y, z, yaw, { rng, goggles: 1, suit: [0.2, 0.22, 0.26] });
    k.geo.use('rubber').tint(0.1).tube([x, y + 1.85, z, x + 0.2, 3.6, z - 0.2, x + 0.1, y1, z - 0.3], 0.035, 5);
  }
  // The crack: a star where something struck it from inside, seven long legs, short ones off them.
  const ca = 0.1 + rng() * 0.12, cy = 2.35 + rng() * 0.3, d = r + 0.03;
  for (let i = 0; i < 8; i++) {
    const dir = (i / 8) * Math.PI * 2 + rng() * 0.45;
    const pts: [number, number][] = [[ca, cy]];
    let a = ca, y = cy, turn = dir;
    for (let n = 0; n < 6; n++) {
      const step = 0.3 + rng() * 0.32;
      turn += (rng() - 0.5) * 0.75;
      a = Math.max(-half, Math.min(half, a + (Math.cos(turn) * step) / r));
      y = Math.max(y0, Math.min(y1, y + Math.sin(turn) * step));
      pts.push([a, y]);
      if (n > 0 && n < 5) {
        const off = turn + (rng() < 0.5 ? 0.9 : -0.9), l = 0.25 + rng() * 0.35;
        ribbon(glow(k, 0.35, 0.75, 0.85), d, [[a, y], [Math.max(-half, Math.min(half, a + (Math.cos(off) * l) / r)), Math.max(y0, Math.min(y1, y + Math.sin(off) * l))]], 0.016);
      }
    }
    ribbon(glow(k, 1.1, 1.7, 1.8), d, pts, 0.021);
  }
  // Rings of short chords tie the legs together round the star.
  for (const ring of [0.16, 0.34, 0.6]) for (let i = 0; i < 9; i++) {
    if (rng() < 0.25) continue;
    const u = (i / 9) * Math.PI * 2, v = ((i + 1) / 9) * Math.PI * 2;
    ribbon(glow(k, 0.5, 1, 1.1), d, [[ca + (Math.cos(u) * ring) / r, cy + Math.sin(u) * ring], [ca + (Math.cos(v) * ring) / r, cy + Math.sin(v) * ring]], 0.016);
  }
  // Two upright gleams: without them it is a hole, not a pane.
  for (const [a, w] of [[-0.72, 0.07], [-0.6, 0.02], [0.78, 0.05]] as const) ribbon(glow(k, 0.12, 0.26, 0.3), r + 0.015, [[a, y0 + 0.1], [a, (y0 + y1) / 2], [a, y1 - 0.05]], w * 2);
}

/** The metal and rubber of a figure go to near black, a little less where it faces up; its lenses to red. */
const silhouette = (b: Bucket, q: number): readonly [number, number, number] | null => {
  if (b.mat === 'screen') return null;
  if (b.mat === 'emissiveRed') return [215, 24, 16];
  const up = Math.max(0, b.n[q * 3 + 1]!);
  return [4, 8 + 26 * up, 10 + 30 * up];
};

/** Where the camera can be and still see into each room, through every door that opens on it. Generous: a miss would show. */
const SEES = {
  gallery: (x: number, y: number, z: number) => y > -6 && (x > 12 || z < -46),
  hall: (x: number, y: number, z: number) => y > -6 && x > HALL.x0 - 6 && x < 48 && z > HALL.z0 - 4,
  wing: (x: number, y: number, z: number) => y > -12 && z < WING.z1 + 6,
} as const;

export function worksScenery(ctx: Ctx, map: Kit, world: (mat: Mat) => THREE.Material): Scenery {
  const root = new THREE.Group(), dust = createAsh(260, 0), material = glowMaterial(ctx.render.materials), lit = glowMesh(map, material), wet = filmMesh(map, ctx.render.materials), steam = createPlumes(map);
  root.name = 'works-scenery';
  const rooms = { gallery: roomGroup(map, 'gallery', world), hall: roomGroup(map, 'hall', world), wing: new THREE.Group() };
  const fronts = BREACH_VATS.map((v, i) => {
    const k = new Kit(ctx.physics);
    front(k, v.radius, mulberry32(0x6a5 + i * 977));
    const mesh = new THREE.Mesh(merged([...k.geo.buckets.values(), ...glowBuckets(k)], silhouette), material);
    mesh.name = breachGlassName(i);
    mesh.position.set(...v.centre);
    mesh.rotation.y = breachYaw(i);
    rooms.wing.add(mesh);
    return mesh;
  });
  root.add(...Object.values(rooms), dust.points, lit, wet, steam.mesh);
  return {
    root,
    update: time => {
      dust.update(time * 0.35);
      steam.update(time);
      const { x, y, z } = ctx.render.camera.position;
      for (const id of ['gallery', 'hall', 'wing'] as const) rooms[id].visible = SEES[id](x, y, z);
    },
    reset: () => { for (const m of fronts) m.visible = true; },
    dispose: () => { for (const r of Object.values(rooms)) for (const m of r.children) (m as THREE.Mesh).geometry.dispose(); lit.geometry.dispose(); material.dispose(); wet.geometry.dispose(); (wet.material as THREE.Material).dispose(); dust.dispose(); steam.dispose(); root.removeFromParent(); },
  };
}
