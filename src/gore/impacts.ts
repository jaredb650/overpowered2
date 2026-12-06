/**
 * Bodies hitting things, for whoever wants to hear it. Gore says what landed and how hard; audio picks the sound.
 *
 * Nothing here calls Rapier. Rag.measure and the chunk and half sweeps already read every velocity each frame, so
 * a landing costs a subtraction. Contact force events would mean a Rapier event queue drained across the WASM
 * boundary every step, for a question those reads already answer.
 */
import * as THREE from 'three';
import type { Ctx, GameEvents, SurfaceKind } from '../core/contracts';
import { clamp } from '../core/math';
import type { BoneDef } from '../characters/rig';

export type ImpactKind = 'body' | 'limb' | 'head' | 'organ';
export type RagdollMaterial = 'flesh' | 'armored' | 'machine';
export type RustleKind = 'rustle' | 'gear' | 'joint';

export interface ImpactMeta {
  /** Impulse direction (unit vector pointing away from the struck surface, i.e. along Δv). */
  dir?: THREE.Vector3;
  /** Acoustic material of the body/limb. Defaults to `'flesh'`. */
  material?: RagdollMaterial;
  /** True when the body/limb is bleeding or fresh wet flesh (vs dry/sooted/machine). */
  wet?: boolean;
  /** Relative body mass scale (1 ≈ human ~75 kg) for subtle pitch scaling. */
  massScale?: number;
  /** Known struck surface (e.g. `'flesh'` when landing on another corpse), skipping a world raycast. */
  surface?: SurfaceKind;
}

declare module '../core/contracts' {
  interface GameEvents {
    /** Flesh or machine ragdoll hit something. `strength` is 0..1. The payload object is reused, so read it and do not keep it. */
    'gore:impact': {
      position: THREE.Vector3;
      strength: number;
      kind: ImpactKind;
      dir?: THREE.Vector3;
      material?: RagdollMaterial;
      wet?: boolean;
      massScale?: number;
      surface?: SurfaceKind;
    };
    /** Loose ragdoll cloth/gear/joint motion without a hard collision. Reused payload object. */
    'gore:rustle': {
      position: THREE.Vector3;
      strength: number;
      material: RagdollMaterial;
      kind: RustleKind;
    };
  }
}

/**
 * Per kind: `min` is the impulse that makes a sound, `full` the speed going in that is as loud as it gets, and
 * `cooldown` the shortest gap between two sounds from one body.
 *
 * `min` is per kilogram, which is speed lost in m/s, because rigs run from a 40 kg crawler to a 300 kg titan and
 * one figure in newton-seconds would be silent on the first or constant on the last. Loudness comes from the speed
 * going in, not the speed lost: a body stops over several frames, so its first frame of contact, the only one that
 * can be reported without lag, loses about the same from any height.
 *
 * A contact down to `soft` is reported too, at the strength it has but no more than `SOFT_CAP`, with its own shorter
 * gap `softCooldown`: a body sliding or rolling slowly knocks. Organs have none, so chunks only land.
 */
export const ImpactTuning = {
  body: { min: 0.9, full: 12, cooldown: 0.25, soft: 0.3, softCooldown: 0.12 },
  limb: { min: 2.5, full: 11, cooldown: 0.16, soft: 0.8, softCooldown: 0.1 },
  head: { min: 2, full: 10, cooldown: 0.2, soft: 0.7, softCooldown: 0.12 },
  organ: { min: 3.5, full: 12, cooldown: 0.14 },
  /** A chunk this size or larger is at full strength. Smaller ones fall off to `organFloor`. */
  organFullSize: 0.1,
  organFloor: 0.35,
  /** Body, limb and head events per frame across everything. */
  perFrame: 6,
  /**
   * Organ and chunk events per frame, apart: a gib lands thirty pieces at once and the mixer only keeps a few, and on one
   * shared budget those pieces used to leave nothing for the bodies landing on the same frames.
   */
  organsPerFrame: 4,
  /** Loose rustle / gear / joint events per frame across everything. */
  rustlesPerFrame: 4,
};

/** A soft contact's strength at most, so audio hears it as a knock (`ragdoll_bump`), not a landing. */
const SOFT_CAP = 0.24;

/** Which sound a part of a body makes. */
export function impactKind(def: BoneDef): ImpactKind {
  const role = def.joint?.role;
  if (role === 'head') return 'head';
  if (role === 'arm' || role === 'leg') return 'limb';
  // A hand or a foot has no joint of its own (merged into its forearm or shin): cut off alone it lands as a limb, not as a body
  // falling (a severed hand used to thud down as a whole man: `body_fall_concrete`, `ragdoll_slam_heavy`).
  const r = def.region;
  return r === 'handL' || r === 'handR' || r === 'footL' || r === 'footR' ? 'limb' : 'body';
}

export class ImpactEvents {
  private readonly dir = new THREE.Vector3();
  private readonly payload: GameEvents['gore:impact'] = {
    position: new THREE.Vector3(), strength: 0, kind: 'body',
  };
  private readonly rustlePayload: GameEvents['gore:rustle'] = {
    position: new THREE.Vector3(), strength: 0, material: 'flesh', kind: 'rustle',
  };
  private left = ImpactTuning.perFrame;
  private organsLeft = ImpactTuning.organsPerFrame;
  private rustlesLeft = ImpactTuning.rustlesPerFrame;

  constructor(private readonly ctx: Ctx) {}

  /** Call once a frame, before anything lands. */
  frame(): void {
    this.left = ImpactTuning.perFrame;
    this.organsLeft = ImpactTuning.organsPerFrame;
    this.rustlesLeft = ImpactTuning.rustlesPerFrame;
  }

  /**
   * Reports a landing if it is hard enough and this body is off cooldown. Returns when it may next be heard, for
   * the caller to keep. `lost` is impulse per kilogram, `speed` how fast it was going before it hit.
   */
  land(
    kind: ImpactKind, lost: number, speed: number, at: THREE.Vector3, readyAt: number, scale = 1, meta?: ImpactMeta,
  ): number {
    const t = ImpactTuning[kind];
    const now = this.ctx.time.elapsed;
    const soft = lost < t.min;
    const organ = kind === 'organ';
    if (lost < ('soft' in t ? t.soft : t.min) || now < readyAt || (organ ? this.organsLeft : this.left) <= 0) return readyAt;
    if (organ) this.organsLeft--;
    else this.left--;
    const p = this.payload;
    p.position.copy(at);
    p.strength = soft ? Math.min(SOFT_CAP, clamp(speed / t.full) * scale) : clamp(speed / t.full) * scale;
    p.kind = kind;
    if (meta?.dir && meta.dir.lengthSq() > 1e-6) {
      this.dir.copy(meta.dir).normalize();
      p.dir = this.dir;
    } else {
      p.dir = undefined;
    }
    p.material = meta?.material ?? 'flesh';
    p.wet = meta?.wet;
    p.massScale = meta?.massScale;
    p.surface = meta?.surface;
    this.ctx.events.emit('gore:impact', p);
    return now + (soft && 'softCooldown' in t ? t.softCooldown : t.cooldown);
  }

  /** Reports loose cloth rustle, tactical gear rattle, or joint-limit crack from a moving or woken ragdoll. */
  rustle(
    kind: RustleKind, strength: number, at: THREE.Vector3, material: RagdollMaterial, readyAt: number, cooldown = 0.28,
  ): number {
    const now = this.ctx.time.elapsed;
    if (strength <= 0.05 || now < readyAt || this.rustlesLeft <= 0) return readyAt;
    this.rustlesLeft--;
    const p = this.rustlePayload;
    p.position.copy(at);
    p.strength = clamp(strength);
    p.material = material;
    p.kind = kind;
    this.ctx.events.emit('gore:rustle', p);
    return now + cooldown;
  }
}
