/**
 * A cornered man's end (enemies/outpost/flight.ts, the `self` reaction), as a timeline the animator plays for as long as his
 * posture is `selfShot`. Seconds from the moment the posture was set:
 *
 *   0    to 0.3   the right hand goes down to the holster on his hip; the pistol appears in it there (SELF_DRAW_AT)
 *   0.3  to 0.85  drawn, out and up to in front of his belly, muzzle down
 *   0.85 to 1.5   held there while he looks down at it, shaking
 *   1.5  to 2.05  up to his right temple, muzzle into his head; the head turns and tilts away from it
 *   2.05 to 2.75  pressed there, shaking hard
 *   2.75 to 3.0   he falters: the muzzle comes a few centimetres off his head and his face comes back round
 *   3.0  to 3.35  pressed again, harder, eyes screwed shut and the head jammed away
 *   3.7           the shot (SELF_SHOT_AT, fired by flight.ts)
 *
 * The gun only turns about its own up axis (yaw: muzzle forward to muzzle into the head) and tips its nose (pitch): it never
 * rolls about the barrel. Pure numbers, so the timeline is tested without a body (selfShot.test.ts).
 *
 * Positions are metres for a 1.85 m man (the animator scales them by height), +X the body's left, +Y up, +Z its front. A key's
 * `c` is the pistol's origin from the chest, in chest axes; `h` is the same from the head bone, in body axes. `head` blends from
 * the first to the second, so the muzzle stays on his temple while his head moves.
 */

/** The hand reaches the holster: flight.ts shows the pistol in it then. */
export const SELF_DRAW_AT = 0.3;
/** When he speaks: as the gun comes clear of the holster. */
export const SELF_LINE_AT = 0.45;
/** The shot. */
export const SELF_SHOT_AT = 3.7;

export interface SelfPose {
  /** 0 the gun where his aim puts it, 1 where this timeline does. */
  w: number;
  cx: number;
  cy: number;
  cz: number;
  head: number;
  hx: number;
  hy: number;
  hz: number;
  /** The gun's nose down (+) or up, and its muzzle turned toward his left (+), radians, in body axes. */
  pitch: number;
  yaw: number;
  /** His head: bowed (+), turned to his left (+), tilted to his left (-). Added to whatever else the head is doing. */
  nod: number;
  turn: number;
  tilt: number;
  /** How hard he shakes: 1 is a man afraid, 2 a man at the end. */
  shake: number;
}

type Key = SelfPose & { t: number };

/** The pistol at his temple, from the head bone: out to his right, level with his eyes, muzzle in. */
const TEMPLE = { hx: -0.26, hy: 0.07, hz: 0.03 } as const;
const OFF = { hx: -0.31, hy: 0.05, hz: 0.08 } as const;

const k = (t: number, p: Partial<SelfPose>): Key => ({
  t, w: 1, cx: -0.06, cy: 0.1, cz: 0.4, head: 0, ...TEMPLE, pitch: 0.6, yaw: 0.3, nod: 0, turn: 0, tilt: 0, shake: 0.6, ...p,
});

const KEYS: readonly Key[] = [
  k(0, { w: 0, cx: -0.19, cy: -0.4, cz: 0.02, pitch: 1.5, yaw: 0, shake: 0.2 }),
  // The hand on the holster, his eyes on it.
  k(SELF_DRAW_AT, { cx: -0.19, cy: -0.4, cz: 0.02, pitch: 1.5, yaw: 0, nod: 0.3, turn: -0.15, shake: 0.2 }),
  // Pulled up clear of it.
  k(0.55, { cx: -0.2, cy: -0.28, cz: 0.1, pitch: 1.15, yaw: 0.05, nod: 0.35, turn: -0.1, shake: 0.4 }),
  // Low in front of him, and he looks at it.
  k(0.85, { cx: -0.06, cy: 0.1, cz: 0.4, pitch: 0.45, yaw: 0.4, nod: 0.75, turn: -0.08, shake: 0.7 }),
  k(1.5, { cx: -0.04, cy: 0.12, cz: 0.38, pitch: 0.55, yaw: 0.45, nod: 0.8, turn: -0.05, shake: 1 }),
  // On its way up, turning in.
  k(1.8, { cx: -0.22, cy: 0.16, cz: 0.18, head: 0.5, pitch: 0.05, yaw: 0.95, nod: 0.12, turn: 0.2, tilt: -0.08, shake: 1 }),
  // At his temple. His head goes away from it.
  k(2.05, { head: 1, pitch: -0.08, yaw: 1.5, nod: 0.15, turn: 0.38, tilt: -0.22, shake: 1.3 }),
  k(2.75, { head: 1, pitch: -0.08, yaw: 1.5, nod: 0.12, turn: 0.32, tilt: -0.2, shake: 1.6 }),
  // He falters.
  k(3.0, { head: 1, ...OFF, pitch: 0, yaw: 1.4, nod: 0.05, turn: 0.12, tilt: -0.08, shake: 1.8 }),
  // And presses it in again, harder, his face jammed away and his eyes shut.
  k(3.35, { head: 1, pitch: -0.1, yaw: 1.52, nod: 0.28, turn: 0.5, tilt: -0.32, shake: 2.2 }),
  k(SELF_SHOT_AT + 1, { head: 1, pitch: -0.1, yaw: 1.52, nod: 0.28, turn: 0.5, tilt: -0.32, shake: 2.2 }),
];

const FIELDS = ['w', 'cx', 'cy', 'cz', 'head', 'hx', 'hy', 'hz', 'pitch', 'yaw', 'nod', 'turn', 'tilt', 'shake'] as const;

/** Where everything is `t` seconds in, eased from key to key. */
export function selfPose(t: number, out: SelfPose): SelfPose {
  let i = 0;
  while (i < KEYS.length - 2 && t >= KEYS[i + 1]!.t) i++;
  const a = KEYS[i]!, b = KEYS[i + 1]!;
  const u = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t)));
  const s = u * u * (3 - 2 * u);
  for (const f of FIELDS) out[f] = a[f] + (b[f] - a[f]) * s;
  return out;
}

export const newSelfPose = (): SelfPose => ({ w: 0, cx: 0, cy: 0, cz: 0, head: 0, hx: 0, hy: 0, hz: 0, pitch: 0, yaw: 0, nod: 0, turn: 0, tilt: 0, shake: 0 });
