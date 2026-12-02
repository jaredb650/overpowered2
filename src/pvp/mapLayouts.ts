/**
 * Unified canonical registry of all ARBITRATION (PVP) map layouts.
 * Bridges both `PVP_INFANTRY_LAYOUTS` (tactical / parkour) and `PVP_VEHICLE_LAYOUTS` (combined arms)
 * into the canonical `PvpMapLayout` contract from `src/pvp/types.ts` so the dedicated server,
 * client runtime, and UI browser all share one source of truth.
 */
import type {
  ControlPointDef,
  JumpPadDef,
  PvpMapLayout,
  PvpModeId,
  PvpPickupWeaponId,
  PvpTeam,
  Vec3,
  WeaponPickupPad,
} from './types';
import {
  PVP_INFANTRY_LAYOUTS,
  type PvpMapLayout as InfantryLayout,
  type PvpModeId as InfantryModeId,
} from '../world/map/pvpLayouts';
import {
  PVP_VEHICLE_LAYOUTS,
  type PvpVehicleMapLayout,
} from '../world/map/pvpVehicleLayouts';

export interface PvpMapMeta {
  mapId: string;
  name: string;
  archetype: PvpMapLayout['archetype'];
  maxPlayers: number;
  vehiclesEnabled: boolean;
  recommendedModes: PvpModeId[];
  tagline: string;
}

const INFANTRY_NAMES: Record<string, { name: string; tagline: string }> = {
  sandglass: { name: 'Docket 2', tagline: '3-lane tactical sandstone court · Mid doors, Long A & B Tunnels' },
  abattoir: { name: 'The Abattoir', tagline: 'Tight CQB cold-storage killhouse · Overhead catwalk & breach wings' },
  spindle: { name: 'The Spindle', tagline: '3-deck reactor atrium · Wallrun billboards, jump pads & center drop' },
  skyline_pvp: { name: 'Tithe Towers', tagline: 'Twin skyscrapers · Glass skybridge, exterior wallruns & lethal abyss' },
  killhouse: { name: 'Kill House', tagline: 'Classic compact shoot-house · Fast close-quarters skirmishes' },
  office: { name: 'Office', tagline: 'Corporate floorplate · Cubicle flanks, lobby lanes & tight rooms' },
  bank: { name: 'Bank', tagline: 'Vault & marble atrium · Asymmetric Attack/Defend & demolition lanes' },
  rooftop: { name: 'Rooftop', tagline: 'High-altitude helipad complex · Vertical sightlines & flanks' },
  crucible: { name: 'Crucible', tagline: 'Industrial foundry & elevated ring · Multi-level infantry clashes' },
};

const VEHICLE_TAGLINES: Record<string, string> = {
  faultline: 'Salt-flat canyon · Opposing bases, viaduct, armor roads & underground infantry tunnels',
  frontline: '7-facility lattice conquest · Hangar Bay, Mech Foundry, Fuel Depot & Radar Array',
  badlands: 'Open desert basin · Armor columns, rotorcraft & flanking mesas',
  endless_war: 'Fortified river front · Armored bridge crossings, trenches & air support',
  holdfast: 'Fortified hill compound · Combined-arms siege & King of the Hill',
  dogfight: 'Carrier battle group · Air superiority jets, gunships & naval AA',
};

const MAP_GRAVITY = 22;

function normalizeMode(mode: InfantryModeId): PvpModeId {
  return mode === 'attackDefend' ? 'attack_defend' : mode;
}

function jumpPadVelocity(from: readonly [number, number, number], to: readonly [number, number, number], arc: number): Vec3 {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const peak = Math.max(from[1], to[1]) + Math.max(2, arc);
  const rise = Math.max(1, peak - from[1]);
  const fall = Math.max(0.5, peak - to[1]);
  const vy = Math.sqrt(2 * MAP_GRAVITY * rise);
  const tUp = vy / MAP_GRAVITY;
  const tDown = Math.sqrt((2 * fall) / MAP_GRAVITY);
  const totalT = Math.max(0.35, tUp + tDown);
  return [dx / totalT, vy, dz / totalT];
}

function convertInfantryLayout(src: InfantryLayout): PvpMapLayout {
  const archetype: PvpMapLayout['archetype'] = src.archetype === 'combined' ? 'combined_arms' : src.archetype;
  const modes = src.recommendedModes.map(normalizeMode);

  const cps: ControlPointDef[] | undefined = src.controlPoints?.map((cp, idx, arr) => {
    let initialOwner: PvpTeam = 0;
    if (arr.length >= 5) {
      if (idx <= 1) initialOwner = 1;
      else if (idx >= arr.length - 2) initialOwner = 2;
    } else if (arr.length >= 2) {
      if (idx === 0) initialOwner = 1;
      else if (idx === arr.length - 1) initialOwner = 2;
    }
    return {
      id: cp.id,
      name: cp.name,
      pos: [cp.x, cp.y, cp.z],
      radius: cp.radius,
      height: 4,
      initialOwner,
      captureSeconds: 7,
      order: idx,
      stage: idx < 2 ? 1 : idx < 4 ? 2 : 3,
      facility: 'none',
    };
  });

  const latticeEdges: [string, string][] | undefined =
    cps && cps.length >= 2
      ? cps.slice(0, -1).map((cp, i) => [cp.id, cps[i + 1].id])
      : undefined;

  let flagSpawns: { a: Vec3; b: Vec3 } | undefined;
  if (src.flagSpawns && src.flagSpawns.length >= 2) {
    const fa = src.flagSpawns.find(f => f.team === 'A');
    const fb = src.flagSpawns.find(f => f.team === 'B');
    if (fa && fb) {
      flagSpawns = { a: [fa.x, fa.y, fa.z], b: [fb.x, fb.y, fb.z] };
    }
  }

  const bombSites = src.bombSites?.map(b => ({
    id: b.id,
    pos: [b.x, b.y, b.z] as Vec3,
    radius: b.radius,
  }));

  const jumpPads: JumpPadDef[] | undefined = src.jumpPads?.map(jp => ({
    id: jp.id,
    pos: [jp.from[0], jp.from[1], jp.from[2]],
    radius: 2.0,
    velocity: jumpPadVelocity(jp.from, jp.to, jp.arc),
  }));

  const orbitalDropZones: Vec3[] | undefined = src.orbitalDropZones?.map(z => [z.x, z.y, z.z]);

  const weaponPickups: WeaponPickupPad[] = src.weaponPickups.map((w, idx) => ({
    id: `${src.mapId}_wp_${idx}_${w.weapon}`,
    pos: [w.x, w.y, w.z] as Vec3,
    tier: w.tier,
    weapon: w.weapon as PvpPickupWeaponId,
    respawnSec: w.respawn,
  }));

  // Also include orbital drop zones as Tier 3 pickup pads if not already present as Tier 3 pads
  if (src.orbitalDropZones && !weaponPickups.some(p => p.tier === 3)) {
    src.orbitalDropZones.forEach((zone, idx) => {
      const firstWeapon = (zone.weapons[0] ?? 'sabot') as PvpPickupWeaponId;
      weaponPickups.push({
        id: `${src.mapId}_pod_${idx}`,
        pos: [zone.x, zone.y, zone.z],
        tier: 3,
        weapon: zone.weapons.length > 1 ? 'random' : firstWeapon,
        respawnSec: zone.respawn,
      });
    });
  }

  const capsules = src.capsules.map((c, idx) => ({
    id: `${src.mapId}_cap_${idx}_${c.kind}`,
    pos: [c.x, c.y, c.z] as Vec3,
    kind: c.kind,
    respawnSec: c.respawn,
  }));

  return {
    mapId: src.mapId,
    archetype,
    recommendedModes: modes,
    maxPlayers: src.maxPlayers,
    vehiclesEnabled: false,
    spawnsA: src.spawnsA.map(s => ({ pos: [s.x, s.y, s.z], yaw: s.yaw })),
    spawnsB: src.spawnsB.map(s => ({ pos: [s.x, s.y, s.z], yaw: s.yaw })),
    spawnsFfa: src.spawnsFfa.map(s => ({ pos: [s.x, s.y, s.z], yaw: s.yaw })),
    ...(cps ? { controlPoints: cps } : {}),
    ...(latticeEdges ? { latticeEdges } : {}),
    ...(flagSpawns ? { flagSpawns } : {}),
    ...(bombSites ? { bombSites } : {}),
    weaponPickups,
    capsules,
    ...(jumpPads ? { jumpPads } : {}),
    ...(orbitalDropZones ? { orbitalDropZones } : {}),
  };
}

const ALL_LAYOUTS: Record<string, PvpMapLayout> = {};

for (const [id, layout] of Object.entries(PVP_INFANTRY_LAYOUTS)) {
  ALL_LAYOUTS[id] = convertInfantryLayout(layout);
}
for (const [id, layout] of Object.entries(PVP_VEHICLE_LAYOUTS)) {
  ALL_LAYOUTS[id] = layout;
}

export const PVP_MAP_LAYOUTS: Readonly<Record<string, PvpMapLayout>> = ALL_LAYOUTS;

export function getPvpMapLayout(mapId: string): PvpMapLayout | null {
  return PVP_MAP_LAYOUTS[mapId] ?? null;
}

export function getPvpVehicleLayout(mapId: string): PvpVehicleMapLayout | null {
  return PVP_VEHICLE_LAYOUTS[mapId] ?? null;
}

export const PVP_MAP_IDS: readonly string[] = [
  'sandglass',
  'abattoir',
  'spindle',
  'skyline_pvp',
  'faultline',
  'frontline',
  'killhouse',
  'office',
  'bank',
  'rooftop',
  'crucible',
  'badlands',
  'endless_war',
  'holdfast',
  'dogfight',
];

export const PVP_MAP_CATALOG: readonly PvpMapMeta[] = PVP_MAP_IDS.map(mapId => {
  const layout = PVP_MAP_LAYOUTS[mapId];
  const veh = PVP_VEHICLE_LAYOUTS[mapId];
  const inf = INFANTRY_NAMES[mapId];
  return {
    mapId,
    name: veh?.name ?? inf?.name ?? mapId,
    archetype: layout.archetype,
    maxPlayers: layout.maxPlayers,
    vehiclesEnabled: layout.vehiclesEnabled,
    recommendedModes: layout.recommendedModes,
    tagline: VEHICLE_TAGLINES[mapId] ?? inf?.tagline ?? '',
  };
});
