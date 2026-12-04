/**
 * The SPRIG (key 6; a faithful copy of the Glock 17 under another name) and its Auto Sear: the numbers and the pure maths of
 * full auto. The row lives in data.ts (`WEAPONS.sprig`) and is the semi gun, always; the sear mod (`sprigSear`, mods.ts)
 * patches `sear` onto it, and Weapons.ts reads every full-auto change from there: the rate, the feel, the climb, the rumble,
 * the flash, the sound, and the cone.
 *
 * The cone is the one deliberate exception to "bullet weapons have no spread" (owner, 2026-12-04): in full auto only, each
 * round goes inside a circle drawn on the crosshair that opens as the gun fires. Semi mode and the gun without the sear are
 * dead accurate. Never copy it to another gun. docs/proposals/sprig.md.
 */
import type { MuzzleKind } from '../core/contracts';
import type { RumbleSpec } from './rumble';

/** The cone, a half-angle in radians. */
export interface SearCone {
  /** At rest: the first round of a burst. */
  readonly start: number;
  /** Added by each round. */
  readonly perShot: number;
  /** The widest it gets. */
  readonly max: number;
  /** Seconds after the last round before it starts to close. */
  readonly delay: number;
  /** How fast it closes, radians a second. */
  readonly decay: number;
  /** Times this, fully aimed (never the game's usual tightening: it stays uncontrollable). */
  readonly ads: number;
  /** Times this, in the air. */
  readonly air: number;
}

export interface SearSpec {
  /** Seconds between rounds in full auto. */
  readonly interval: number;
  /** Hold R this long to switch between full auto and semi. */
  readonly hold: number;
  readonly cone: SearCone;
  /** Times the row's recoil, kick, shake and FOV punch, in full auto only. */
  readonly feel: { readonly recoil: number; readonly kick: number; readonly shake: number; readonly fovPunch: number };
  /** Real climb, full auto only. */
  readonly climb: { readonly pitch: number; readonly yaw: number };
  /** Full auto's rumble (rumble.ts). */
  readonly rumble: RumbleSpec;
  /** Full auto's flash (the suppressor's still wins). */
  readonly muzzle: MuzzleKind;
  /** Full auto's report: the shot layer at this volume and pitch jitter; `id` replaces the row's first sound when set. */
  readonly sound: { readonly volume: number; readonly pitchJitter: number; readonly id?: string };
  /** The notice under the crosshair when the selector moves or a draw resets it. */
  readonly labels: { readonly auto: string; readonly semi: string };
}

export const SPRIG = {
  sear: {
    interval: 0.05,                                   // 1,200 a minute
    hold: 0.3,                                        // hold R, the Gimlet's and the Harrow's
    // Full on the 13th round (0.6 s in) and back to rest 0.33 s after the last. `max` was 0.06 in the plan; measured on the range
    // a standing man took 52 to 56% at 10 m and 24% at 20 m (bands 40-55, 12-22), so it went out to 0.064 (tools/scripts/
    // sprig-live.mjs, scene hits). Balance it here, never with damage.
    cone: { start: 0.006, perShot: 0.058 / 12, max: 0.064, delay: 0.1, decay: 0.25, ads: 0.75, air: 1.25 },
    // The camera at full rumble: 2 to 3 times the Tacker's peak offset a round (the plan's 2.4 and 1.2 for the shake made it 5
    // times, measured: tools/scripts/sprig-live.mjs, scene feel). The gun and hands thrash on the viewmodel, not here.
    feel: { recoil: 1.6, kick: 1.4, shake: 1.3, fovPunch: 1.5 },
    climb: { pitch: 0.0045, yaw: 0.003 },
    rumble: { perShot: 0.12, decay: 3, shake: 0.8, kick: 0.4, fov: 0.6 },
    muzzle: 'sprigAuto',
    // The owner's shot cut to its first 0.18 s (sprig_shot_auto): four voices at 20 a second never pile four bodies up. As heard,
    // 33 rounds sit within 1 dB of the Tacker held down with the limiter nearly idle (docs/notes/audio.md).
    sound: { volume: 0.8, pitchJitter: 0.06, id: 'sprig_shot_auto' },
    labels: { auto: 'AUTO: UNAUTHORISED', semi: 'SEMI: AS ISSUED' },
  },
  /** The compensator's share of each round's growth of the cone (15 rounds to full instead of 12); the cap does not move. */
  compCone: 0.8,
  /** The compensator's share of full auto's climb. */
  compClimb: 0.65,
} as const satisfies { sear: SearSpec; compCone: number; compClimb: number };

/** The cone after one more round. */
export function bloomShot(b: number, c: SearCone): number {
  return Math.min(c.max, Math.max(c.start, b) + c.perShot);
}

/** The cone after `dt` more seconds, `sinceShot` seconds after the last round (counted before this step). */
export function bloomDecay(b: number, c: SearCone, sinceShot: number, dt: number): number {
  if (b <= c.start) return c.start;
  const open = sinceShot + dt - c.delay;
  if (open <= 0) return b;
  return Math.max(c.start, b - c.decay * Math.min(dt, open));
}

/** The cone the next round uses: aimed tightens it by `ads` (not with akimbo, whose zoom does not count), the air opens it. */
export function searConeOf(b: number, c: SearCone, aim: number, airborne: boolean, akimbo: boolean): number {
  const a = akimbo ? 0 : Math.min(1, Math.max(0, aim));
  return b * (1 + (c.ads - 1) * a) * (airborne ? c.air : 1);
}

/** How open the cone is, 0 at rest to 1 at full: what the viewmodel's frenzy reads. */
export function searLevelOf(b: number, c: SearCone): number {
  return Math.min(1, Math.max(0, (b - c.start) / (c.max - c.start)));
}
