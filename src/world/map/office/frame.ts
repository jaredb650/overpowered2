/**
 * What the Office is made of. The builders mark each collider they make with one of these; here the marks become the members
 * of one structural cluster (src/world/destruction.ts), standing on the map's own colliders and geometry.
 *
 * `hp` is in hundredths of a rocket at the point of the hit. Outer walls, the core round the stairs and lift, and columns
 * carry the floors; partitions only stand between them.
 */
import type { StructuralMaterial } from '../../../core/contracts';
import type { Mat } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import type { StructuralNodeKind } from '../../destruction';
import type { StructuralMember } from '../../structuralSkin';
import type { Rgb } from './plan';

interface Fabric {
  kind: StructuralNodeKind;
  material: StructuralMaterial;
  role: 'load_bearing' | 'infill';
  hp: number;
  /** Concrete unless it says otherwise. */
  made?: 'metal' | 'wood';
  /** What its dust, chips and debris look like. */
  mat: Mat;
  color: Rgb;
}

export const FABRIC = {
  facade: { kind: 'wall', material: 'masonry', role: 'load_bearing', hp: 84, mat: 'concrete', color: [0.62, 0.62, 0.63] },
  core: { kind: 'wall', material: 'masonry', role: 'load_bearing', hp: 132, mat: 'concrete', color: [0.74, 0.71, 0.66] },
  partition: { kind: 'wall', material: 'drywall', role: 'infill', hp: 36, mat: 'plaster', color: [0.86, 0.83, 0.77] },
  floor: { kind: 'slab', material: 'concrete', role: 'infill', hp: 285, mat: 'concrete', color: [0.62, 0.62, 0.63] },
  column: { kind: 'column', material: 'concrete', role: 'load_bearing', hp: 360, mat: 'concrete', color: [0.68, 0.68, 0.7] },
  parapet: { kind: 'wall', material: 'concrete', role: 'infill', hp: 80, mat: 'concrete', color: [0.62, 0.62, 0.64] },
  // The tower's outside: a column every 4 m, and the bands of cladding between them at each floor's edge.
  mullion: { kind: 'column', material: 'concrete', role: 'load_bearing', hp: 260, mat: 'concrete', color: [0.6, 0.62, 0.66] },
  band: { kind: 'wall', material: 'masonry', role: 'infill', hp: 60, mat: 'concrete', color: [0.6, 0.62, 0.66] },
  stair: { kind: 'catwalk', material: 'concrete', role: 'infill', hp: 420, mat: 'concrete', color: [0.66, 0.66, 0.68] },
  // The tiled wall under the main stairs' open side.
  spandrel: { kind: 'wall', material: 'masonry', role: 'infill', hp: 90, mat: 'concrete', color: [0.74, 0.71, 0.66] },
  ramp: { kind: 'catwalk', material: 'concrete', role: 'infill', hp: 150, mat: 'concrete', color: [0.6, 0.6, 0.62] },
  // What hangs on the outside: landings and flights, scaffold and canopy bays; posts; plywood sheets; the stone fin; the sign.
  deck: { kind: 'catwalk', material: 'heavy_steel', made: 'metal', role: 'infill', hp: 85, mat: 'steelDark', color: [0.4, 0.42, 0.46] },
  post: { kind: 'column', material: 'heavy_steel', made: 'metal', role: 'infill', hp: 80, mat: 'steelDark', color: [0.5, 0.52, 0.56] },
  // What is bolted to a shaft's walls: landing sills, bracket beams, a counterweight, a ladder.
  sill: { kind: 'wall', material: 'heavy_steel', made: 'metal', role: 'infill', hp: 90, mat: 'steelDark', color: [0.4, 0.42, 0.46] },
  // A lift's car, whole.
  liftcar: { kind: 'wall', material: 'heavy_steel', made: 'metal', role: 'infill', hp: 130, mat: 'steelDark', color: [0.5, 0.52, 0.54] },
  // Pipes down the outside walls.
  downpipe: { kind: 'wall', material: 'heavy_steel', made: 'metal', role: 'infill', hp: 60, mat: 'steelDark', color: [0.2, 0.26, 0.27] },
  // The ticket booth and the louvred plant beside it: a steel box that goes over in one piece.
  cabin: { kind: 'wall', material: 'heavy_steel', made: 'metal', role: 'infill', hp: 110, mat: 'steelDark', color: [0.3, 0.38, 0.4] },
  // Sheet steel you could lift a corner of: crates, dumpsters, condensers, ticket readers.
  hull: { kind: 'wall', material: 'heavy_steel', made: 'metal', role: 'infill', hp: 70, mat: 'steelDark', color: [0.36, 0.4, 0.4] },
  ply: { kind: 'wall', material: 'timber', made: 'wood', role: 'infill', hp: 26, mat: 'plywood', color: [0.7, 0.6, 0.46] },
  pier: { kind: 'wall', material: 'concrete', role: 'infill', hp: 95, mat: 'concrete', color: [0.5, 0.52, 0.56] },
  sign: { kind: 'wall', material: 'heavy_steel', made: 'metal', role: 'infill', hp: 75, mat: 'steelDark', color: [0.3, 0.32, 0.36] },
} as const satisfies Record<string, Fabric>;

export type Stuff = keyof typeof FABRIC;

export interface Frame {
  members: StructuralMember[];
  fittings: { collider: StructuralMember['collider']; half: StructuralMember['spec']['half']; unit: number }[];
  /** The member of each of the kit's units. */
  units: Map<number, number>;
}

/** The members, in the order they were built: the same on every machine, and so are their ids. */
export function members(kit: Kit): Frame {
  const list: StructuralMember[] = [], fittings: Frame['fittings'] = [], units: Frame['units'] = new Map();
  const seen = new Map<string, number>();
  for (const m of kit.made ?? []) {
    if (!m.stuff) { fittings.push(m); continue; }
    if (m.unit) units.set(m.unit, list.length);
    const f: Fabric = FABRIC[m.stuff as Stuff], t = m.collider.translation(), r = m.collider.rotation();
    const pos = m.half.clone().set(t.x, t.y, t.z);
    const name = `${m.stuff}@${pos.toArray().map(v => v.toFixed(1)).join(',')}`, again = seen.get(name) ?? 0;
    seen.set(name, again + 1);
    const flat = Math.abs(r.w) > 0.99999;
    // Kit frames turn about y, then pitch about z: the YXZ angles of the engine's nodes with x left out.
    const pitch = Math.asin(Math.max(-1, Math.min(1, 2 * (r.x * r.y + r.z * r.w))));
    const yaw = Math.atan2(2 * (r.y * r.w - r.x * r.z), 1 - 2 * (r.y * r.y + r.z * r.z));
    list.push({
      collider: m.collider, proud: m.proud,
      spec: {
        id: again ? `${name}~${again}` : name, pos, half: m.half, kind: f.kind, mat: f.mat, color: f.color, hp: f.hp, tier: 2,
        structuralMaterial: f.material, supportRole: f.role, materialClass: f.made ?? 'concrete',
        anchored: pos.y - (flat ? m.half.y : Math.abs(Math.sin(pitch)) * m.half.x + Math.cos(pitch) * m.half.y) < 0.05,
        navWalkable: f.kind === 'slab' || f.kind === 'catwalk',
        // Steel buckles and falls in one piece, however thin. Only the billboard tears.
        ...(f.made === 'metal' && m.stuff !== 'sign' ? { fractureGrid: [1, 1] as [number, number] } : {}),
        ...(flat ? {} : { yaw, roll: pitch }), ...(m.holds.length ? { holds: m.holds } : {}),
      },
    });
  }
  return { members: list, fittings, units };
}
