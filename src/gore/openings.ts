/**
 * Gore overhaul 2, stage 2b: what drives the layer under the skin (`Character.stripLimb`, `boreThrough`, `openPatch`;
 * docs/notes/characters.md, "The layer under the skin") from the hits a body takes. Three things:
 *
 * - **Strips.** Where lane 2a's rule says a mid-limb hit strips the segment, a band of skin and muscle comes off down to
 *   the bone, as long as the hit was heavy. A heavy hit on a band already stripped tears it wider.
 * - **Bores.** A round that goes right through a man (the Sabot's dart, the Lance's rail, the Ultra Mag and its Hyper Mag
 *   barrel, armour-piercing ammo) punches a hole you can see through, sized by the gun.
 * - **A chest that gets worse.** Once a trunk has been blown open (`Gore.blowOut`), each heavy hit into that opening
 *   destroys more of what is inside along the shot's line, and the third punches a cavity clean through.
 *
 * Everything here is read off the hit alone (its type, source, load, amount and force, all on the co-op wire), so every
 * screen draws the same from the same hit and nothing new is sent. Pure numbers, tested in Node (`openings.test.ts`).
 * Sizes are metres on a 1.85 m body; the caller scales them by the body's height.
 */
import * as THREE from 'three';
import type { DamageInfo } from '../core/contracts';
import type { WoundPlanner } from './wounds';

/** A bore's radius (metres, on a 1.85 m body) by gun: half the hole's width where it goes in. It flares 30% at the exit. */
export const BORE = {
  /** The Sabot's dart and the Lance's rail: 7.6 and 8 cm across, about 10 cm where they come out. */
  sabot: 0.038,
  lance: 0.04,
  /** The Ultra Mag with the Hyper Mag barrel: 6 cm. */
  hyper: 0.03,
  /** The Ultra Mag: 5 cm. */
  ultramag: 0.025,
  /** The AUGER's Tungsten core (only: the plain round bores nothing): 5 cm, told apart by its force under `AUGER_TUNGSTEN_FORCE`. */
  auger: 0.025,
  /**
   * The Mattock's slug: a 23 mm lead cannonball, a hole 17 cm across you can see right through the torso, the biggest bore
   * (owner, 2026-12-04: 15 to 20 cm). Kept under the 0.09 a worsening trunk's widest cavity already opens (`CAVITY.wider`).
   */
  slug: 0.085,
  /**
   * Armour-piercing ammo in any gun: 3.4 cm. Daylight through a limb; on a chest it reads as a dark tunnel. (2.4 cm was
   * closed up by the torn skin's tongues, which reach a third of a hole's radius in.)
   */
  ap: 0.017,
} as const;

/** The AUGER's Tungsten core is told apart by its force (200 against the plain round's 300): the force is in the wire's hit. */
export const AUGER_TUNGSTEN_FORCE = 250;

/** The Hyper Mag barrel is told apart by its force (560 against the Ultra Mag's 120): the force is in the wire's hit. */
export const HYPER_FORCE = 300;

/** The bore a hit punches, as its radius on a 1.85 m body, or 0 for none. */
export function boreOf(d: Pick<DamageInfo, 'type' | 'source' | 'load' | 'force' | 'vaporize'>): number {
  // A round only. The Lance's rail round carries a plane to cut a body it kills in two; one it does not kill it bores.
  if (d.type !== 'bullet' || d.vaporize) return 0;
  switch (d.source) {
    case 'sabot': return BORE.sabot;
    case 'lance': return BORE.lance;
    case 'ultramag': return d.force >= HYPER_FORCE ? BORE.hyper : d.load === 'ap' ? Math.max(BORE.ultramag, BORE.ap) : BORE.ultramag;
    // A Mattock round is a slug (its pellets are 'pellet'), unless it is the rubber or flash load (and those wound nothing).
    case 'mattock': return d.load === undefined ? BORE.slug : 0;
    // The AUGER's plain round (force 300) and Scab round (380) bore nothing; the Tungsten core (200) a clean 5 cm hole.
    case 'auger': return d.force < AUGER_TUNGSTEN_FORCE ? BORE.auger : 0;
    default: return d.load === 'ap' ? BORE.ap : 0;
  }
}

/** Bones a bore is drawn on: trunk and limbs. Not the neck or the head (the head has its own bursts and partial stumps). */
export const boresBone = (bone: number): boolean => bone !== 3 && bone !== 4;

/** How heavy a hit is for the strip rules: its damage and a share of its push, both in the co-op wire's hit. */
export const hitWeight = (d: Pick<DamageInfo, 'amount' | 'force'>): number => d.amount + d.force * 0.5;

export const STRIP = {
  /** Half the band's length (metres either side of the hit) for the lightest strip and the heaviest. */
  halfMin: 0.05,
  halfMax: 0.09,
  /** The hit weights those are reached at: a shotgun pellet's strip is near the first, a Hyper Mag round at the second. */
  weightMin: 60,
  weightMax: 700,
  /** A shotgun's blast strips as one, so its band is this much longer than one pellet's. */
  pelletExtra: 0.012,
  /**
   * A frame's hits on a stripped segment at least this heavy (a shotgun's blast adds up; one SMG round does not reach it)
   * tear the band wider, by `widenHalf` of a strip's half.
   */
  widenWeight: 45,
  widenHalf: 0.7,
} as const;

/** Half the length of the band a strip takes off, on a 1.85 m body. */
export function stripHalf(d: Pick<DamageInfo, 'amount' | 'force' | 'type'>): number {
  const w = hitWeight(d);
  const k = Math.min(1, Math.max(0, Math.log(w / STRIP.weightMin) / Math.log(STRIP.weightMax / STRIP.weightMin)));
  return STRIP.halfMin + (STRIP.halfMax - STRIP.halfMin) * k + (d.type === 'pellet' ? STRIP.pelletExtra : 0);
}

/** Whether a hit counts toward tearing a stripped band wider: a round or a pellet (`frameCrosses` adds up its weight). */
export function widensStrip(d: Pick<DamageInfo, 'type' | 'vaporize'>): boolean {
  return (d.type === 'bullet' || d.type === 'pellet') && !d.vaporize;
}

/**
 * Adds a hit's weight to its frame's (`wf`, `we`) and says whether the frame has just reached `threshold`: true once a
 * frame at most, so a shotgun's pellets count as the one blast they are.
 */
export function frameCrosses(acc: { wf?: number; we?: number }, frame: number, weight: number, threshold: number): boolean {
  if (acc.wf !== frame) {
    acc.wf = frame;
    acc.we = 0;
  }
  const before = acc.we ?? 0;
  acc.we = before + weight;
  return before < threshold && acc.we >= threshold;
}

/**
 * The chest that gets worse. The weight of the hits into a blown-open trunk on one frame adds up (a shotgun's blast is
 * one); each frame that reaches `stepWeight` is one step.
 */
export const CAVITY = {
  /** A frame's hits into the opening must weigh this much to make it worse: an SMG round never does, a pellet blast does. */
  stepWeight: 70,
  /** Metres from where the blow-out went in or came out (on a 1.85 m body) that still count as into the opening. */
  reach: 0.17,
  /** The step that punches the cavity through, and the last step anything is drawn for. */
  through: 3,
  last: 4,
  /** The bite each of the first steps tears round the hit, to the bone (radius on a 1.85 m body). */
  bite: [0, 0.075, 0.095] as readonly number[],
  /** The cavity's radius, and the one a fourth step bores beside it. */
  cavity: 0.075,
  wider: 0.09,
} as const;

/** What one step of a worsening trunk does. */
export interface CavityStep {
  /** Radius of the bite torn round the hit, to the bone, or 0. */
  bite: number;
  /** Radius of a bore right through along the shot, or 0. */
  bore: number;
  /** Which organs go (thrown out with the organ gibs): the near side's first, then the heart and the far side's. */
  organs: readonly ('near' | 'far' | 'heart' | 'liver' | 'stomach')[];
}

const STEPS_CHEST: readonly CavityStep[] = [
  { bite: 0, bore: 0, organs: [] },
  { bite: CAVITY.bite[1]!, bore: 0, organs: ['near'] },
  { bite: CAVITY.bite[2]!, bore: 0, organs: ['heart', 'far'] },
  { bite: 0, bore: CAVITY.cavity, organs: ['near', 'heart', 'far'] },
  { bite: 0, bore: CAVITY.wider, organs: [] },
];
const STEPS_BELLY: readonly CavityStep[] = [
  { bite: 0, bore: 0, organs: [] },
  { bite: CAVITY.bite[1]!, bore: 0, organs: ['stomach'] },
  { bite: CAVITY.bite[2]!, bore: 0, organs: ['liver'] },
  { bite: 0, bore: CAVITY.cavity, organs: ['stomach', 'liver'] },
  { bite: 0, bore: CAVITY.wider, organs: [] },
];

/** Step `n` (1 to `CAVITY.last`) of a chest or a belly. Past the last, nothing more. */
export function cavityStep(n: number, belly: boolean): CavityStep | null {
  if (n < 1 || n > CAVITY.last) return null;
  return (belly ? STEPS_BELLY : STEPS_CHEST)[n]!;
}

/**
 * Adds a hit's weight to its frame's and says whether that frame has just become a step. `trauma` keeps the frame
 * (`wf`), what it weighs so far (`we`) and how many steps (`worse`). Pure: the caller draws the step.
 */
export function addCavityWeight(trauma: { wf?: number; we?: number; worse?: number }, frame: number, weight: number): number {
  if (!frameCrosses(trauma, frame, weight, CAVITY.stepWeight)) return 0;
  const n = (trauma.worse ?? 0) + 1;
  trauma.worse = n;
  return n;
}

/** How long a co-op guest keeps an opening held for the host's answer (seconds). Past it the body may be another's. */
export const HOLD_SECONDS = 2;

const _hm = new THREE.Matrix4();
export type HeadSample = Pick<WoundPlanner, 'entryRadius' | 'exitPlaced' | 'exitBone' | 'exitRadius' | 'exitPoint' | 'exitNormal'>;

/**
 * A co-op guest's own hits on a man wearing plates: the bore or worse wound each would open, held in the struck bone's
 * frame until the host says the round got in (`take`), so a hole is never drawn through a plate that stopped it. A ring of
 * eight; an answer that never comes is overwritten.
 */
export class HeldOpenings<C extends { readonly bones: readonly THREE.Object3D[] }> {
  private readonly ring = Array.from({ length: 8 }, () => ({
    claim: 0, char: null as C | null, bone: 0, at: 0,
    sample: undefined as HeadSample | undefined, entry: undefined as number | undefined,
    d: { amount: 0, type: 'bullet', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 0, source: '' } as DamageInfo,
  }));
  private next = 0;

  hold(char: C, d: DamageInfo, bone: number, point: THREE.Vector3, now: number, sample?: HeadSample, entry?: number): void {
    const b = char.bones[bone];
    if (!b || !d.claim) return;
    const h = this.ring[this.next]!;
    this.next = (this.next + 1) % this.ring.length;
    h.claim = d.claim;
    h.char = char;
    h.bone = bone;
    h.at = now;
    h.entry = entry;
    const k = h.d;
    k.amount = d.amount; k.type = d.type; k.force = d.force; k.source = d.source; k.load = d.load;
    k.region = d.region; k.bone = bone;
    k.armour = d.armour; k.pierces = d.pierces; k.armorPiercing = d.armorPiercing;
    k.throughBody = d.throughBody; k.trackLimit = d.trackLimit;
    // In the bone's frame: by the time the host answers the body has moved.
    b.updateWorldMatrix(true, false);
    _hm.copy(b.matrixWorld).invert();
    k.point.copy(point).applyMatrix4(_hm);
    k.dir.copy(d.dir).transformDirection(_hm);
    // Like the entry, save the far sample in bone space. The planner is reused on the next hit.
    h.sample = sample && {
      entryRadius: sample.entryRadius, exitPlaced: sample.exitPlaced, exitBone: sample.exitBone, exitRadius: sample.exitRadius,
      exitPoint: sample.exitPoint.clone().applyMatrix4(_hm), exitNormal: sample.exitNormal.clone(),
    };
  }

  /** A host reply cannot apply to a severed bone or the next occupant of a pooled character. */
  forget(char?: C, mask?: Uint8Array): void {
    for (const h of this.ring) {
      if ((!char || h.char === char) && (!mask || mask[h.bone])) h.char = null;
    }
  }

  /** The hit held for `claim`, its point and direction back in the world where the bone is now; once. Null if none. */
  take(claim: number, now: number): { char: C; bone: number; d: DamageInfo; sample?: HeadSample; entry?: number } | null {
    for (let i = 0; i < this.ring.length; i++) {
      const h = this.ring[i]!;
      const char = h.char;
      if (!char || h.claim !== claim) continue;
      h.char = null;
      if (now - h.at > HOLD_SECONDS) return null;
      const b = char.bones[h.bone]!;
      b.updateWorldMatrix(true, false);
      h.d.point.applyMatrix4(b.matrixWorld);
      h.d.dir.transformDirection(b.matrixWorld);
      h.sample?.exitPoint.applyMatrix4(b.matrixWorld);
      return { char, bone: h.bone, d: h.d, sample: h.sample, entry: h.entry };
    }
    return null;
  }
}
