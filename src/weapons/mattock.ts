/**
 * The Mattock (docs/proposals/mattock.md): the giga pump shotgun's own rules, as numbers and pure functions, so tests read them
 * as the game does. No three.js scene and no import of the weapon table (data.ts imports this).
 *
 * - The wall: forty pellets in a wide cone, for crowds, and no more than `PULL_CAP` of one pull on any one body.
 * - The distance fling: a body hit up close is thrown hard and spun (the Hyper Mag's `ragdollTorque` path), falling off
 *   smoothly to almost nothing at range. Spin lands once a body a pull, and only on a body enough pellets reach.
 * - The momentum bleed: the shot never shoves the player back. On the ground it holds forward speed down for a moment; in
 *   the air it takes a share of the velocity along the aim, and the speed it took is added to the fling.
 * - The rubber bullets and the flash shell: no blood, a daze.
 */
import type { AmmoLoad } from '../core/contracts';
import { clamp, lerp, smoothstep } from '../core/math';
import { BLAST } from '../enemies/blast';

/**
 * A blunt load: the rubber bullet and the flash shell. It never cuts, bores, bleeds or wounds; it lands as a thud
 * (Combat.strike), gore draws no wound for it (Gore.wound), the damage model places no wound zone and leaves the head on.
 */
export function isBlunt(load: AmmoLoad | undefined): boolean {
  return load === 'rubber' || load === 'flash';
}

/** The distance fling. Metres from the eye along the pellet. */
export const FLING = {
  /** Full fling to here. */
  near: 3,
  /** None from here. */
  far: 22,
  /**
   * Spin at full fling (owner, 2026-12-02: "more force on the ragdolls"): 3.8, past the Hyper Mag's 2.4, so the top throw
   * speed is 13.5 m/s up close where it was 10 (`throwShare`, gore/rag.ts). The Hyper Mag is unchanged.
   */
  torque: 3.8,
  /** Push on a pellet is the row's `force` times this at full fling, falling with the fling to 1x at `far`. */
  push: 15,
  /**
   * A body takes the spin only when this share of the pull's pellets reach it, and never fewer than `minPellets` (4 of the
   * 40 of buckshot, 5 of 44 flechettes). A slug or rubber round (one pellet) always. Low since the wall (owner, 2026-12-03):
   * a crowd's bodies take three to six pellets each, and each one is thrown and spun; a lone stray pellet or two never is.
   */
  minShare: 0.1,
  minPellets: 3,
  /** Under this much fling the pull spins nobody: a stray pellet at range never throws a man. */
  minFling: 0.15,
} as const;

/** 1 at point blank, 0 past `FLING.far`: smooth in between (10 m about 0.69, 15 m about 0.31, 20 m about 0.03). */
export function flingAt(distance: number): number {
  return 1 - smoothstep(FLING.near, FLING.far, distance);
}

/** A pellet's push at `distance`: `force` up to `force * FLING.push` up close. */
export function flingForce(force: number, distance: number): number {
  return force * lerp(1, FLING.push, flingAt(distance));
}

/** The spin a body gets at `distance`, with `bonus` from the bled momentum (`bleedBonus`), or 0 for none. */
export function flingTorque(distance: number, bonus = 0): number {
  const f = flingAt(distance);
  if (f < FLING.minFling) return 0;
  return FLING.torque * f + bonus * f;
}

/**
 * The wall's cap (owner, 2026-12-03: "the crowd-clearer"): one pull's pellets do at most `PULL_CAP` of the row's damage to
 * any one body, the slug's 520, so 40 pellets of 34 clear a crowd two or three to a man without putting 1,360 into one man or
 * a boss up close. Each pellet the pull sends into a body that takes more than its share is cut to `pelletShare` of itself.
 */
export const PULL_CAP = 520;

/**
 * The most one pull puts into a boss while a row lifts `PULL_CAP` (the Pound of Flesh choke, owner 2026-12-04: "a pound of
 * flesh" into one man): 900, what an instakill does to a boss (data.ts `bossHit`, the autocannon's `bossDamage`). A
 * Juggernaut (2,600 at wave 1) takes three pulls of the beam where the round cone takes five.
 */
export const BOSS_PULL_CAP = 900;

/** The cap on one body of one pull: `PULL_CAP` unless the row lifts it (`pullCap`), and then a boss at `BOSS_PULL_CAP`. */
export function pullCapOf(pullCap: number | undefined, boss: boolean): number {
  if (pullCap === undefined) return PULL_CAP;
  return boss ? Math.min(pullCap, BOSS_PULL_CAP) : pullCap;
}

/** The share of its damage each of `count` pellets of `damage` keeps on one body: 1 up to `cap` (`PULL_CAP`) together. */
export function pelletShare(count: number, damage: number, cap: number = PULL_CAP): number {
  const total = count * damage;
  return total <= cap ? 1 : cap / total;
}

/** Pellets a body needs of a pull of `pellets` before it takes the spin. */
export function spinNeeds(pellets: number): number {
  return pellets <= 1 ? 1 : Math.max(FLING.minPellets, Math.ceil(FLING.minShare * pellets));
}

/**
 * The shot's low rumble on the camera (owner: "more screen shake"): a pitch wobble at `hz`, `amp` radians, dying away over
 * `seconds`, on top of the kick, the shake and the FOV punch. Scaled by the row's shake against the plain gun's, so the brake
 * halves it.
 */
export const RUMBLE = { amp: 0.0075, hz: 13, seconds: 0.38 } as const;

/** The rumble's offset `t` seconds after the shot, at `scale`. */
export function rumbleAt(t: number, scale: number): number {
  if (t < 0 || t >= RUMBLE.seconds) return 0;
  const left = 1 - t / RUMBLE.seconds;
  return RUMBLE.amp * scale * left * left * Math.sin(2 * Math.PI * RUMBLE.hz * t);
}

/**
 * The slug (owner, 2026-12-04: "a giant cannonball"): one 23 mm lead round.
 * - Skewers `pierce` bodies and stops in the next (five men), keeping `keep` of its damage past each (520, 458, 403, 354,
 *   312): every one of them takes the whole wound, a hole you can see through (gore/openings.ts `BORE.slug`) and the biggest
 *   swell in the game (gore/cavitation.ts `CAVITY.mattock`). Never through cover: its wall budget is 0.
 * - Its wave (`slugWave`): the living it passes within `flat` m of are knocked flat away from its line, within `wave` m they
 *   stagger (`daze` s). Before that the wave strikes them as a blast (`SLUG_BLAST`, mattockFire.ts `slugWave`). A man in its line within `bowl` m past where it stopped, `lane` m either side, is knocked
 *   flat down the line at `bowlSpeed` m/s: the body it threw bowls him over.
 * - The shooter, on the ground and in no move, is shoved `push` m/s back along the aim, level: felt, not travelled; never in
 *   the air, so it is no jump.
 */
export const SLUG = {
  pierce: 4, keep: 0.88, flat: 1.6, wave: 2.2, skewered: 0.45, daze: 0.7, bowl: 2.5, lane: 0.7, bowlSpeed: 3.5, push: 1.4,
  /** A kill's throw (`slugThrow`): m/s up close, its share at range, the lift, and the body's weight it is reckoned at. */
  throw: 19, throwFloor: 0.5, throwLift: 0.3, throwMass: 80,
} as const;

/**
 * The wave's blast (owner, 2026-12-04: "have the pressure wave do damage ... limbs fly off and they receive blast-type damage").
 * Every living man beside the slug's path (spatial distance `d`, past `SLUG.skewered`, up to `SLUG.wave`) whom the path can see
 * takes an explosive hit, rolled on a grenade's rings (enemies/blast.ts) as one blast a shot, so he loses limbs, is torn or
 * burnt or thrown the way a grenade does it:
 * - `damage`: `near` up to `nearAt` m (past a Trooper's 70 and most of a veteran's), falling to `mid` at `SLUG.flat` and `far` at
 *   `SLUG.wave`.
 * - The rings (`slugReach`): up to `SLUG.flat` he stands in the ring that maims (limbs off, most kills), past it in the ring
 *   that throws (hurt, a limb now and then, never killed by it). Nobody stands in the fireball: the round itself burst the man
 *   it went through.
 * - A plated body takes `armoured` of it, a boss `boss` and no roll (Combat `bossHit` as for any hit).
 * - `force` (N s) at the path falling to `forceFar` at its edge pushes his limbs and his body out from the line, `lift` up and
 *   `along` down the shot.
 */
export const SLUG_BLAST = {
  near: 160, nearAt: 1, mid: 90, far: 30,
  armoured: 0.6, boss: 0.5,
  force: 60, forceFar: 22, lift: 0.45, along: 0.35,
} as const;

/** What the wave does to a man `d` m beside the slug's path (level), before armour: 0 past `SLUG.wave` or inside `SLUG.skewered`. */
export function waveDamage(d: number): number {
  const b = SLUG_BLAST;
  if (!(d >= SLUG.skewered) || d > SLUG.wave) return 0;
  if (d <= b.nearAt) return b.near;
  if (d <= SLUG.flat) return lerp(b.near, b.mid, (d - b.nearAt) / (SLUG.flat - b.nearAt));
  return lerp(b.mid, b.far, (d - SLUG.flat) / (SLUG.wave - SLUG.flat));
}

/** The blast kind the wave is rolled as, and its rings: no fireball, the ring that maims out to `SLUG.flat`. */
export const WAVE_KIND = 'grenade' as const;

/**
 * Where a man `d` m beside the path stands in `WAVE_KIND`'s rings, as the share of its radius the blast table reads
 * (DamageInfo.reach): the path itself at the fireball's edge, `SLUG.flat` at the edge of the ring that maims, `SLUG.wave` at
 * the radius.
 */
export function slugReach(d: number): number {
  const [fireball, maim] = BLAST.rings[WAVE_KIND];
  if (d <= SLUG.flat) return lerp(fireball, maim, clamp(d / SLUG.flat));
  return lerp(maim, 1, clamp((d - SLUG.flat) / (SLUG.wave - SLUG.flat)));
}

/** The push on a man `d` m beside the path, N s. */
export function waveForce(d: number): number {
  return lerp(SLUG_BLAST.force, SLUG_BLAST.forceFar, clamp(d / SLUG.wave));
}

/** Whether a hit is the Mattock slug's (its pellets are 'pellet'; the rubber and flash rounds have their load). */
export function isSlugHit(d: { type: string; source: string; load?: AmmoLoad }): boolean {
  return d.type === 'bullet' && d.source === 'mattock' && d.load === undefined;
}

/**
 * The throw a slug kill gets, as the body's speed (m/s, before its weight): `SLUG.throw` up close, falling with the distance
 * fling (`flingAt`) to `SLUG.throwFloor` of it at range. A round's own push tops out at a few m/s on a body it kills
 * outright (buckshot's throw comes from the spin its first pellets put on the living man), so the kill throws the body
 * whole (Gore.fling), down the shot and a little up.
 */
export function slugThrow(distance: number): number {
  return SLUG.throw * Math.max(SLUG.throwFloor, flingAt(distance));
}

/** Whether a man at `to` stands in the slug's line `dir` past `from`, within `SLUG.bowl` and `SLUG.lane`. */
export function inBowlingLane(fx: number, fz: number, tx: number, tz: number, dx: number, dz: number): boolean {
  const l = Math.hypot(dx, dz) || 1;
  const ux = dx / l, uz = dz / l;
  const rx = tx - fx, rz = tz - fz;
  const along = rx * ux + rz * uz;
  if (along <= 0 || along > SLUG.bowl) return false;
  return Math.abs(rx * uz - rz * ux) <= SLUG.lane;
}

/**
 * Level distance from (`px`, `pz`) to the slug's path from (`ax`, `az`) to (`bx`, `bz`), and how far along it (0 to 1): what
 * the wave reads.
 */
export function pathDistance(px: number, pz: number, ax: number, az: number, bx: number, bz: number): { d: number; t: number } {
  const vx = bx - ax, vz = bz - az;
  const l2 = vx * vx + vz * vz;
  const t = l2 > 1e-9 ? Math.min(1, Math.max(0, ((px - ax) * vx + (pz - az) * vz) / l2)) : 0;
  return { d: Math.hypot(px - (ax + vx * t), pz - (az + vz * t)), t };
}

/** The momentum bleed. */
export const BLEED = {
  /** On the ground: forward speed (along the aim, level) is cut to this share of run speed at the shot... */
  groundCap: 0.45,
  /** ...and held under a cap that eases back from `groundCap` to run speed over this many seconds. */
  groundHold: 0.35,
  /** In the air: this share of the velocity along the aim (when it is toward the aim) is taken at the shot. */
  air: 0.3,
  /** Each m/s taken adds this much spin to the pull's fling, up to `torqueMax`. */
  torquePer: 0.1,
  torqueMax: 0.8,
  /** And this share more push a m/s, up to `pushMax` times. */
  pushPer: 0.06,
  pushMax: 1.5,
} as const;

/** The spin and push the bled speed `taken` (m/s) adds to the shot. */
export function bleedBonus(taken: number): { torque: number; push: number } {
  const t = Math.max(0, taken);
  return { torque: Math.min(BLEED.torquePer * t, BLEED.torqueMax), push: Math.min(1 + BLEED.pushPer * t, BLEED.pushMax) };
}

/** The ground cap on forward speed, as a share of run speed, `since` seconds after a shot. 1 is no cap. */
export function groundCapAt(since: number): number {
  if (since >= BLEED.groundHold) return 1;
  return lerp(BLEED.groundCap, 1, smoothstep(0, 1, clamp(since / BLEED.groundHold)));
}

/**
 * The pump, seconds after the shot (viewmodels/models/mattock.ts clip): the forend starts back at `start`, stops back at `back`,
 * turns at `turn` and is home at `home`, `travel` m along the tube. The greased pump runs all of it at MATTOCK_GREASE.
 */
export const PUMP = { start: 0.3, back: 0.42, turn: 0.46, home: 0.62, travel: 0.11 } as const;
/**
 * Seconds from the start of each of the owner's recordings to the moment that must land on the model, as the audio report measures
 * them in the engine (tools/scripts/audio-report.mjs). `back`: the open-breech recording is a 0.12 s rattle from 10 ms in, the
 * forend hauled back; it is cued so the rattle covers the pull and ends on the stop. `forward`: the close-breech slam reaches 90%
 * of its peak 65 ms in, on the forend's stop home. `shell`: the insert's clunk, 108 ms in, on the shell seating.
 */
export const SOUND_PEAK = { back: 0.1, forward: 0.07, shell: 0.11 } as const;
/** The shell-by-shell reload, seconds: before the first shell, a shell, after the last, and the rack after a reload from empty. */
export const RELOAD = { start: 0.25, perShell: 0.45, end: 0.2, emptyRack: 0.6 } as const;
/** Inside the empty rack's window, seconds: the forend back, then home. */
export const EMPTY_RACK = { back: 0.2, home: 0.45 } as const;

/** The pump's sounds after a shot, the whole cycle at `scale` of itself: each lands its peak on the forend's stop. */
export function pumpCues(scale: number): readonly (readonly [number, string])[] {
  return [
    [+(PUMP.back * scale - SOUND_PEAK.back).toFixed(3), 'mattock_rack_back'],
    [+(PUMP.home * scale - SOUND_PEAK.forward).toFixed(3), 'mattock_rack_forward'],
  ];
}

/** The rack after a reload from empty, as shares of `RELOAD.emptyRack` (what `shellReload.rackCues` takes). */
export function emptyRackCues(): readonly (readonly [number, string])[] {
  return [
    [+((EMPTY_RACK.back - SOUND_PEAK.back) / RELOAD.emptyRack).toFixed(3), 'mattock_rack_back'],
    [+((EMPTY_RACK.home - SOUND_PEAK.forward) / RELOAD.emptyRack).toFixed(3), 'mattock_rack_forward'],
  ];
}

/** Rubber bullets (`mattockRubber`). */
export const RUBBER = {
  /** Seconds a man it hits stands concussed (dazed, aim dropped, no orders), longer on a head hit. */
  daze: 2.6,
  dazeHead: 4,
  /** Speed it knocks a man flat at, m/s, at full fling; falls with distance to `punt[1]` at `FLING.far` and past. */
  punt: [9, 3.5] as const,
} as const;

/** The flash shell: bursts where it lands, no damage, every man in `radius` m concussed for `daze` s. */
export const FLASH = { radius: 6, daze: 3, range: 60 } as const;
