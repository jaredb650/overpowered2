/**
 * The eleven sheets as rows of the cast (enemies/data.ts `ENEMIES`): each is the normal man it is built on with the Elite's
 * health, plates, speed and weak points. Their guns are put in their hands at spawn (weapons.ts), not here, so the cast's
 * table never has to load the Outpost's AI.
 */
import { hasRigidGear, SHELL, shellSlots, type EliteSlot } from '../../../characters/elite/shell';
import type { EnemyId } from '../../../core/gameplay';
import type { PlatePaint, PlateSpec } from '../../armor';
import type { AttackDef } from '../../brain';
import type { EnemyDef } from '../../data';
import { CARRIER, HELMET } from '../../wounds/armour';
import { ELITE_IDS, ELITES, isLightElite, type EliteId, type ElitePlateSlot } from './plan';

/** An Elite's limb and head pools as a share of what the man's rule would give at his health: about 1.8 times a man's. */
export const LIMB_TRIM = 0.6;

/** Black plate, a red stripe. */
const PAINT: PlatePaint = { body: 0x101216, rib: 0x1a1d23, edge: 0x2c313a, bolt: 0x4a505a, stripe: 0xd0180c };

const ORIGINAL: Partial<Record<ElitePlateSlot, EliteSlot>> = {
  carrier: 'front', bruteChest: 'front', bruteBack: 'back', bruteAbdomen: 'abdomen', bruteArmL: 'armL', bruteArmR: 'armR',
};

/** The Brute's plates by the name the sheet gives them, in the order enemies/data.ts lists them. */
const BRUTE_SLOTS: readonly ElitePlateSlot[] = ['bruteChest', 'bruteBack', 'bruteAbdomen', 'bruteArmL', 'bruteArmR', 'bruteHead'];

/**
 * An Elite's plates. A plate's strength is `spec.hp` times the wearer's health (EnemyManager.fitPlates), so each share here is
 * the sheet's flat number over his health: the plates stay at today's size whatever his health is.
 */
function platesOf(id: EliteId, brute: readonly PlateSpec[]): PlateSpec[] {
  const sheet = ELITES[id];
  const out: PlateSpec[] = [];
  for (const key in sheet.plates) {
    const slot = key as ElitePlateSlot;
    const flat = sheet.plates[slot]!;
    const from = slot === 'carrier' ? CARRIER : slot === 'helmet' ? HELMET : brute[BRUTE_SLOTS.indexOf(slot)]!;
    out.push({ ...from, eliteSlot: ORIGINAL[slot], hp: flat / sheet.hp, paint: PAINT });
  }
  // Keep old indices and durability. Extra guards cost less to break than a breastplate.
  const strength = id === 'elite_brute' || id === 'elite_riot' ? 1.35 : (sheet.plates.carrier ?? 62) / 62;
  for (const slot of shellSlots(id)) {
    if (out.some(spec => spec.eliteSlot === slot)) continue;
    const [bone, region, base] = SHELL[slot];
    const hp = Math.round(base * strength) / sheet.hp;
    out.push({
      eliteSlot: slot, bone, regions: [region], hp, paint: PAINT, shape: 'slab',
      facing: slot === 'back' ? 'back' : slot === 'front' || slot.startsWith('knee') ? 'front' : undefined,
      // Replaced by the baked bounds at fitting. There is no physical guard on a fallback body.
      offset: [0, 0, 0], size: [0, 0, 0],
    });
  }
  if (hasRigidGear(id)) out.push({
    eliteSlot: 'gear', bone: SHELL.back[0], regions: ['chest'], hp: 18 / sheet.hp,
    paint: PAINT, shape: 'slab', facing: 'back', offset: [0, 0, 0], size: [0, 0, 0],
  });
  return out;
}

/** `base` is the cast so far (the normal men), `melee` what any man falls back on once he is missing limbs. */
export function eliteDefs(base: Readonly<Record<'trooper' | 'gunner' | 'brute' | 'rocketeer' | 'sniper' | 'riot' | 'burner', EnemyDef>>, melee: AttackDef[]): Record<EliteId, EnemyDef> {
  const out = {} as Record<EliteId, EnemyDef>;
  for (const id of ELITE_IDS) {
    const sheet = ELITES[id];
    const man = base[sheet.body];
    // With no squad (the Test Range) he moves as the swarm's version of him does.
    const moves = id === 'elite_flamer' ? base.burner : man;
    out[id] = {
      ...man,
      id: id as EnemyId,
      name: sheet.name,
      hp: sheet.hp,
      fixedStats: true,
      speed: sheet.speed,
      turn: sheet.turn,
      score: sheet.score,
      ranged: true,
      sidearm: sheet.kit.sidearm,
      // Heavier than the man: a hit moves him less (stagger by poise).
      poise: man.poise * 1.3,
      // The share of a kick, a blast or a shoulder his plate swallows (`EnemyDef.mass`).
      mass: Math.max(man.mass, isLightElite(id) ? 0.2 : 0.45),
      // Limb and head pools are shares of health: at three times the health they are trimmed, so he still comes apart.
      limbFrac: man.limbFrac * LIMB_TRIM,
      headPool: man.headPool * LIMB_TRIM,
      voice: { ...man.voice, bark: 'vox_radio', attack: 'vox_alert', pain: 'vox_pain', die: 'vox_dying_human', pitch: sheet.voice === 'el3' ? 0.66 : 0.8 },
      behaviours: moves.behaviours,
      attacks: melee,
      plates: platesOf(id, base.brute.plates!),
      fireproof: sheet.fireproof,
      tank: sheet.tank ? { regions: ['chest', 'abdomen'], rearOnly: true, ...sheet.tank } : undefined,
      archetype: sheet.body,
      fallbackArchetype: sheet.body,
    };
  }
  return out;
}
