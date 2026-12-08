/**
 * The cast. Pure data with no three.js dependency, so the offline baker and the runtime read one source.
 * `proportions.scale` is applied at export: models are built at human scale and scaled up, so one body
 * kit serves everything from a husk to the Titan.
 */
import { droneRig, houndRig, humanoidRig, misprintRig, skitterRig, type HumanoidProportions, type RigDef } from './rig';

export interface ArchetypeDef {
  id: string;
  name: string;
  rig: 'humanoid' | 'skitter' | 'drone' | 'hound' | 'misprint';
  proportions: HumanoidProportions;
  /** The one colour that identifies this enemy at range. sRGB 0..1. Read only by tools/bake, which bakes the human types as the militia: never red on them, red is the Bureau's. */
  accent: readonly [number, number, number];
  /** Triangle budget after simplification. */
  tris: number;
  /** Optional texture atlas size override for full bakes (default 1024; e.g. 2048 for Misprint). */
  atlas?: number;
  /** Baked props spawned with the character, and the sockets they mount on. */
  props: readonly { model: string; socket: string }[];
  /** 'flesh' stumps bleed, 'machine' stumps spark. */
  stumps: 'flesh' | 'machine';
  /** Gait character: how heavily this body moves. 0 nimble, 1 ground-shaking. */
  weight: number;
  /** What the upper body does at rest and while aiming. */
  stance: 'unarmed' | 'rifle' | 'pistol' | 'shoulder' | 'heavy' | 'blades' | 'shield' | 'staff';
  /** Not one of the enemy cast: `load()` with no list and `archetypes()` leave it out, so only a caller who names it pays for it. */
  onRequest?: boolean;
  /** No bake of its own: wears this archetype's mesh (never baked, tools/bake). */
  base?: string;
  /** How the base's skin is painted over. `elite`: black, with red wherever the bake glowed (material.ts). */
  look?: 'elite';
}

const h = (scale: number, bulk: number, reach: number): HumanoidProportions => ({ scale, bulk, reach });
const hex = (c: number) => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255] as const;

const def = (
  id: string, name: string, p: HumanoidProportions, accent: number, tris: number,
  stance: ArchetypeDef['stance'], weight: number, props: ArchetypeDef['props'] = [],
): ArchetypeDef => ({ id, name, rig: 'humanoid', proportions: p, accent: hex(accent), tris, props, stumps: 'flesh', weight, stance });

const BAKED: readonly ArchetypeDef[] = [
  def('husk', 'Husk', h(1, 0.88, 1.12), 0xa8ff3c, 12000, 'unarmed', 0.1),
  def('trooper', 'Trooper', h(1, 1, 1), 0x22d6c4, 13000, 'rifle', 0.25, [{ model: 'smg', socket: 'handR' }, { model: 'trooperHelmet', socket: 'head' }]),
  def('gunner', 'Gunner', h(1.04, 1.14, 1), 0xffb020, 13000, 'rifle', 0.35, [{ model: 'shotgun', socket: 'handR' }, { model: 'gunnerHelmet', socket: 'head' }]),
  def('brute', 'Brute', h(1.22, 1.5, 1.08), 0xff2ab4, 14000, 'heavy', 0.7, [{ model: 'minigun', socket: 'handR' }]),
  def('stalker', 'Stalker', h(1.06, 0.84, 1.1), 0xa040ff, 12000, 'blades', 0.05, [{ model: 'blade', socket: 'handR' }, { model: 'blade', socket: 'handL' }]),
  def('rocketeer', 'Rocketeer', h(1.02, 1.08, 1), 0x10ffb0, 13000, 'shoulder', 0.4, [{ model: 'launcher', socket: 'handR' }, { model: 'rocketPack', socket: 'back' }, { model: 'rocketeerHelmet', socket: 'head' }]),
  def('sniper', 'Sniper', h(1.1, 0.86, 1.06), 0x9a5cff, 12000, 'rifle', 0.2, [{ model: 'sniperRifle', socket: 'handR' }]),
  def('riot', 'Riot', h(1.06, 1.22, 1), 0x2a6cff, 13000, 'shield', 0.5, [{ model: 'riotShield', socket: 'handL' }, { model: 'pistol', socket: 'handR' }, { model: 'riotHelmet', socket: 'head' }]),
  def('leaper', 'Leaper', h(0.96, 0.8, 1.32), 0xff30d0, 12000, 'unarmed', 0.02),
  def('bomber', 'Bomber', h(0.98, 0.98, 1), 0xffd800, 12000, 'unarmed', 0.3, [{ model: 'fuelTank', socket: 'back' }]),
  def('burner', 'Burner', h(1.04, 1.2, 1), 0xff8a20, 13000, 'rifle', 0.45, [{ model: 'flamer', socket: 'handR' }, { model: 'twinTanks', socket: 'back' }]),
  def('warden', 'Warden', h(1.18, 0.98, 1.06), 0xffe9a0, 14000, 'staff', 0.3, [{ model: 'wardenStaff', socket: 'handR' }]),
  def('juggernaut', 'Juggernaut', h(1.72, 1.62, 1.14), 0xff4a10, 22000, 'heavy', 0.92),
  { ...def('titan', 'Titan', h(3.8, 1.4, 1.18), 0xff5a1e, 30000, 'heavy', 1), stumps: 'machine' },
  // The player, for the main menu's background. Nothing fights it, so it is never loaded with the cast.
  { ...def('contractor', 'Contractor', h(1, 1.04, 1), 0xff2a22, 14000, 'unarmed', 0.3), onRequest: true },
  // The Bureau's own, the player's allies (tools/bake/archetypes/bailiffs.ts). No gun is baked: allies/props.ts fits one per type,
  // and sets the stance to go with it. Loaded only by pages with allies.
  { ...def('bailiff', 'Bailiff', h(1.04, 0.92, 1.02), 0xff2a22, 13000, 'rifle', 0.2), onRequest: true },
  { ...def('bailiffHeavy', 'Bailiff (heavy)', h(1.08, 1.2, 1.02), 0xff2a22, 14000, 'heavy', 0.5), onRequest: true },
  // TIAMAT — Council Annihilation Engine ally boss (tools/bake/archetypes/tiamat.ts). A chassis of his own, about a head
  // taller than a Juggernaut (head top 3.5 m) and broader. `TIAMAT_SCALE` and `TIAMAT_BULK` in src/allies/tiamat/model.ts must match.
  { ...def('tiamat', 'TIAMAT', h(1.94, 1.9, 1.12), 0xff4018, 36000, 'unarmed', 0.92), onRequest: true },
  // Downtown non-combatant civilians and Press Corps (Deprecation / Form 7742-A). Loaded on request by OpenMind.
  { ...def('civilian', 'Civilian', h(0.98, 0.92, 0.98), 0x8da4ba, 9000, 'unarmed', 0.12), onRequest: true },
  { ...def('press', 'Press', h(1.0, 0.96, 1.0), 0x36c6ff, 9500, 'pistol', 0.14, [{ model: 'pressMic', socket: 'handR' }]), onRequest: true },
  {
    id: 'skitter', name: 'Skitter', rig: 'skitter', proportions: h(1, 1, 1), accent: hex(0xff2030), tris: 6000,
    props: [], stumps: 'machine', weight: 0, stance: 'unarmed',
  },
  {
    id: 'drone', name: 'Drone', rig: 'drone', proportions: h(1, 1, 1), accent: hex(0x66e0ff), tris: 6000,
    props: [], stumps: 'machine', weight: 0, stance: 'unarmed',
  },
  // The Sump (Form 7743-R) — 7 new enemies, Turned Bailiff variant, and Batch 7712-Ø "The Misprint" (docs/notes/sump-models.md).
  { ...def('spitter', 'Bile Spitter', h(0.98, 1.12, 1.06), 0xc4e02a, 13000, 'unarmed', 0.35), onRequest: true },
  {
    id: 'hound', name: 'Graft-Hound', rig: 'hound', proportions: h(1, 1, 1), accent: hex(0xff2434), tris: 10000,
    props: [], stumps: 'flesh', weight: 0.15, stance: 'unarmed', onRequest: true,
  },
  { ...def('butcher', 'Hook Butcher', h(1.19, 1.5, 1.1), 0xff7a1a, 16000, 'heavy', 0.75, [{ model: 'butcherHook', socket: 'hookGrip' }]), onRequest: true },
  { ...def('bloater', 'Vat Bloater', { scale: 1.05, bulk: 1.5, reach: 0.9, girth: 2.3 }, 0xffb84a, 15000, 'unarmed', 0.8), onRequest: true },
  { ...def('clone_haywire', 'Haywire Clone', h(1, 1.04, 1), 0xff2a22, 14000, 'rifle', 0.28), onRequest: true },
  { ...def('howler', 'Static Howler', h(1.05, 0.74, 1.12), 0xffad2a, 13000, 'unarmed', 0.18), onRequest: true },
  { ...def('lurker', 'Pipe Lurker', { scale: 1.15, bulk: 0.66, reach: 1.6, torso: 1.15, neck: 1.8 }, 0xffe6a0, 12000, 'unarmed', 0.08), onRequest: true },
  { ...def('turned_bailiff', 'Turned Bailiff', h(1.04, 0.92, 1.02), 0x8c2420, 13000, 'rifle', 0.2), onRequest: true },
  {
    id: 'misprint', name: 'Batch 7712-Ø', rig: 'misprint', proportions: h(1.3, 1.35, 1.2), accent: hex(0xff2a22),
    tris: 26000, atlas: 2048, props: [], stumps: 'flesh', weight: 0.8, stance: 'heavy', onRequest: true,
  },
  // Endless Humans: Overtime — custom SDF unit & boss archetypes (tools/bake/archetypes/overtime.ts).
  { ...def('ot_officer', 'Morale Officer', h(1.01, 0.96, 1.0), 0xd4a946, 13000, 'pistol', 0.22, [{ model: 'pistol', socket: 'handR' }]), onRequest: true },
  { ...def('ot_item9', 'Item 9', h(1.22, 1.38, 1.12), 0xff3818, 16000, 'heavy', 0.78), stumps: 'machine', onRequest: true },
  { ...def('ot_linked', 'Linked Pair', h(1.02, 0.96, 1.02), 0x2af0ff, 13500, 'rifle', 0.26, [{ model: 'smg', socket: 'handR' }]), onRequest: true },
  { ...def('ot_rook', 'Warrant Officer Rook', h(0.99, 0.88, 1.0), 0xf5a623, 12500, 'rifle', 0.20, [{ model: 'smg', socket: 'handR' }]), onRequest: true },
  { ...def('ot_provost_coat', 'The Provost Marshal', h(1.10, 1.06, 1.04), 0x76c4ff, 15000, 'pistol', 0.45), onRequest: true },
  { ...def('ot_provost_tunic', 'The Provost Marshal (Coat Off)', h(1.10, 1.04, 1.04), 0x76c4ff, 14000, 'pistol', 0.40), onRequest: true },
  {
    ...def('ot_mp', 'MP Shield Detail', h(1.06, 1.18, 1.0), 0x76c4ff, 13000, 'shield', 0.50, [
      { model: 'mpShield', socket: 'handL' },
      { model: 'pistol', socket: 'handR' },
      { model: 'mpHelmet', socket: 'head' },
    ]),
    onRequest: true,
  },
];

/**
 * Elite Troops placeholder bodies (src/enemies/outpost/elite/dress.ts): a normal man's mesh and proportions in black with red
 * where it glowed, each in a pool of its own so nothing worn by an Elite ever turns up on anybody else.
 */
const placeholder = (id: string, base: string, stance: ArchetypeDef['stance'], props: ArchetypeDef['props']): ArchetypeDef => ({
  ...BAKED.find(a => a.id === base)!, id, name: id, stance, props, base, look: 'elite', onRequest: true,
});
const ELITE_PLACEHOLDERS: readonly ArchetypeDef[] = [
  placeholder('ph_elite_trooper', 'trooper', 'rifle', [{ model: 'smg', socket: 'handR' }, { model: 'trooperHelmet', socket: 'head' }]),
  placeholder('ph_elite_gunner', 'gunner', 'rifle', [{ model: 'shotgun', socket: 'handR' }, { model: 'gunnerHelmet', socket: 'head' }]),
  placeholder('ph_elite_smg', 'trooper', 'rifle', [{ model: 'smg', socket: 'handR' }, { model: 'trooperHelmet', socket: 'head' }]),
  placeholder('ph_elite_lmg', 'trooper', 'rifle', [{ model: 'smg', socket: 'handR' }, { model: 'trooperHelmet', socket: 'head' }]),
  placeholder('ph_elite_brute', 'brute', 'heavy', [{ model: 'minigun', socket: 'handR' }]),
  placeholder('ph_elite_rocketeer', 'rocketeer', 'shoulder', [{ model: 'launcher', socket: 'handR' }, { model: 'rocketPack', socket: 'back' }, { model: 'rocketeerHelmet', socket: 'head' }]),
  placeholder('ph_elite_sniper', 'sniper', 'rifle', [{ model: 'sniperRifle', socket: 'handR' }]),
  placeholder('ph_elite_riot', 'riot', 'shield', [{ model: 'riotShield', socket: 'handL' }, { model: 'pistol', socket: 'handR' }, { model: 'riotHelmet', socket: 'head' }]),
  placeholder('ph_elite_warden', 'trooper', 'rifle', [{ model: 'smg', socket: 'handR' }, { model: 'trooperHelmet', socket: 'head' }]),
  placeholder('ph_elite_flamer', 'trooper', 'rifle', [{ model: 'flamer', socket: 'handR' }, { model: 'twinTanks', socket: 'back' }, { model: 'trooperHelmet', socket: 'head' }]),
  placeholder('ph_elite_advisor', 'trooper', 'rifle', [{ model: 'smg', socket: 'handR' }]),
];

export const ARCHETYPES: readonly ArchetypeDef[] = [...BAKED, ...ELITE_PLACEHOLDERS];

/** Everything a run can spawn: the list `load()` and `archetypes()` use when nobody names one. */
export const CAST: readonly ArchetypeDef[] = ARCHETYPES.filter(a => !a.onRequest);

export const archetypeById = (id: string): ArchetypeDef => {
  const a = ARCHETYPES.find(x => x.id === id);
  if (!a) throw new Error(`Unknown archetype "${id}"`);
  return a;
};

/** The rig as the game sees it, at final scale. */
export function rigFor(a: ArchetypeDef): RigDef {
  if (a.rig === 'skitter') return skitterRig(a.id);
  if (a.rig === 'drone') return droneRig(a.id);
  if (a.rig === 'hound') return houndRig(a.id);
  if (a.rig === 'misprint') return misprintRig(a.id, a.proportions);
  return humanoidRig(a.id, a.proportions);
}

/** The rig at modelling scale, which the baker builds against. */
export function unitRigFor(a: ArchetypeDef): RigDef {
  if (a.rig === 'misprint') return misprintRig(a.id, { ...a.proportions, scale: 1 });
  if (a.rig !== 'humanoid') return rigFor(a);
  return humanoidRig(a.id, { ...a.proportions, scale: 1 });
}
