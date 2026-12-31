/**
 * Every kick's numbers, in one place (kicks-and-parkour plan, docs/proposals/kick-parkour.md, 4.2). Numbers only: no
 * three.js and no imports from the game, so the animation files, the measurements and the tests can all read them.
 *
 * Every move's times are the plan's table (3.15): `chamberEnd` is the moment the wind-up is complete, and the hit lands
 * 0.03 to 0.05 s after it (C1), so a kick has a knee-up the eye can see. The new moves' blocks (`DASH_KICK` to
 * `SPRING_OFF`) carry the plan's numbers (3.5 to 3.9, 3.14).
 *
 * `Kick.ts` re-exports all of it, so older imports from `melee/Kick` keep working.
 */
import type { KickMove } from '../../core/gameplay';

export const KICK = {
  /** Total kick animation duration (seconds) — swift, snapping Sparta thrust. */
  duration: 0.50,
  /** The wind-up is complete: the leg holds a frame, then fires (plan 3.15). */
  chamberEnd: 0.105,
  /** Seconds after press when the boot first connects. */
  impactAt: 0.145,
  /** Seconds after press when the active strike window closes. */
  liveEnd: 0.235,
  /** Brief recovery gap after the kick finishes before another can begin. */
  cooldown: 0.04,
  /** Forward clearing reach from the player's eye (meters, plus target body radius). */
  reach: 2.6,
  /** Horizontal distance within which flanking enemies rubbing against the player are still cleared. */
  pointBlank: 1.3,
  /** Minimum horizontal dot product with view forward (~70° half-angle arc). */
  minDot: 0.35,
  /** Wide dot product inside pointBlank so close swarmers on your hips get shoved away. */
  pointBlankDot: -0.05,
  /** Vertical tolerance between player eye and enemy center/chest (meters). */
  verticalReach: 1.85,
  /** Base kick damage (primary value is heavy ragdoll knockback and space creation). */
  damage: 35,
  /** Knockback impulse force passed through DamageInfo. */
  force: 190,
  /** Hit-stop duration on non-lethal contact. */
  hitStop: 0.055,
  /** Hit-stop duration on a lethal Sparta kick. */
  killStop: 0.08,
  /** Camera trauma on impact. */
  shake: 0.36,
  /** Live grenade punt reach (meters). */
  grenadeReach: 3.4,
} as const;

export const STOMP = {
  /** Total stomp animation duration (seconds) — clearly readable hoist, slam, and skull crush-grind. */
  duration: 0.42,
  /** Seconds into the animation when the heel slams down onto the skull right inside the lower-center frame. */
  /** The wind-up is complete: the leg holds a frame, then fires (plan 3.15). */
  chamberEnd: 0.10,
  impactAt: 0.14,
  /** Recovery gap after a stomp finishes. */
  cooldown: 0.08,
  /** Horizontal reach from the player to trigger a fallback head stomp on a grounded enemy (meters). */
  reach: 3.2,
  /** Forgiving horizontal reach at the moment of heel impact so movement during windup still connects. */
  impactReach: 4.2,
  /** Maximum height above the player's feet for a grounded head (keeps airborne bodies from being stomped mid-flight). */
  maxHeadHeight: 1.3,
  /** Maximum height below the player's feet (stairs, curbs, ledges). */
  minHeadHeight: -1.55,
  /** Minimum 3D dot product with player.forward toward the grounded head/body (~44° cone). */
  minDot3D: 0.72,
  /** Maximum forward.y to trigger a fallback head stomp — must actually look down, never straight ahead or up. */
  maxForwardY: -0.15,
  /** Legacy horizontal dot (kept for compatibility). */
  minDot: 0.0,
  /** Legacy underfoot radius (kept for compatibility). */
  underfoot: 1.65,
  /** Guaranteed lethal finisher damage on grounded non-boss humanoids. */
  damage: 1000,
  /** Downward crush force passed through DamageInfo. */
  force: 150,
  /** Hit-stop on skull burst. */
  hitStop: 0.08,
  /** Camera trauma on skull burst. */
  shake: 0.52,
} as const;

export const DIVE_KICK = {
  duration: 0.58,
  /** The wind-up is complete: the leg holds a frame, then fires (plan 3.15). */
  chamberEnd: 0.12,
  impactAt: 0.16,
  liveEnd: 0.42,
  cooldown: 0.05,
  /** Max homing magnet acquisition range in front/below (meters). */
  magnetReach: 7.2,
  /** Minimum view-forward dot for dive-kick magnet lock. */
  magnetMinDot: 0.48,
  /** Horizontal homing velocity toward a locked enemy's chest (m/s). */
  magnetSpeed: 17.5,
  /** Free air-lurch forward speed when no enemy is in range (3rd-dash movement tech, m/s): your speed + `lurchAdd`, at least this. */
  lurchSpeed: 16.5,
  lurchAdd: 8.5,
  /** Minimum vertical velocity granted on a free dive-kick air-lurch so it carries cleanly across gaps. */
  lurchLift: 2.8,
  /** Upward bounce velocity off an enemy's chest on dive-kick impact (m/s). */
  bounceUp: 7.6,
  /** Minimum horizontal rebound speed opposite the player's run-up (m/s). */
  bounceBack: 5.4,
  reach: 2.85,
  minDot: 0.2,
  damage: 65,
  force: 300,
  hitStop: 0.075,
  killStop: 0.095,
  shake: 0.50,
} as const;

/** Airborne + W: one-legged flying side kick that chambers, coils, and drives out long and flat. */
export const FLYING_SIDE_KICK = {
  duration: 0.62,
  /** Chamber LOAD (0..0.14) and held COIL (0.14..0.20) finish here; the straight THRUST fires into `impactAt`. */
  chamberEnd: 0.20,
  impactAt: 0.245,
  liveEnd: 0.40,
  cooldown: 0.1,
  /** Homing reach (longer than the dive kick's 7.2 m) and cone (narrower than its 0.48 dot, about 52 degrees each side). */
  magnetReach: 9.5,
  magnetMinDot: 0.62,
  /** Horizontal homing speed toward a locked enemy's chest (m/s): a fast arrival (was 22; owner, 2026-12-06). */
  magnetSpeed: 32,
  /**
   * Free launch with nothing in range (owner, 2026-12-06: "it travels too far ... it should accelerate you way harder"): a
   * violent burst, then a hard brake. The press puts your flat speed at your forward speed + `lurchAdd`, at least
   * `lurchSpeed`, at most `lurchCap` (was 23 / 10 / 30: the burst is 1.48 times the old one). It holds for `burstEnd` s, then
   * eases at `brake` per second toward the dive kick's lurch for the same run-up (max(forward + 8.5, 16.5)) x `cruise`. Free
   * launch to landing from the top of a standing jump, measured in the game: 8.1 m against the dive kick's 6.5 m, 1.25 times (it went 14 m,
   * 2.1 times); in the movement test 1.16 times standing and 1.12 times at a run (were 2.2 and 1.7). Never under your speed
   * before the press.
   */
  lurchSpeed: 34,
  lurchAdd: 14,
  lurchCap: 42,
  burstEnd: 0.05,
  brake: 30,
  cruise: 1.0,
  /** Upward speed the launch starts with: a flat, low arc (was 0.8). */
  lurchLift: 0.6,
  /** Seconds from the press that gravity is mostly held off while the leg is out, and the share of gravity taken off (was 0.34 s). */
  holdEnd: 0.12,
  gravityHold: 0.85,
  /** Up speed off the enemy on contact (m/s); the flat speed is kept (C7). */
  bounceUp: 5.2,
  /**
   * How it throws a standing man, per unit of his weight (enemies/damage.ts `spartaKick`; the kick's scale 1.75 on top): flat
   * and far, 9.4 away (was 8.8) and 1.5 up, so a trooper leaves at about 16.7 m/s (was held to the kicks' 14 from a stand),
   * under its own cap `throwCap`. Owner, 2026-12-06: the side kick must wreck a man; a live trooper flies 10 m or more even
   * when he bowls over a file of three on the way. The flying knee is the strongest throw by far (60.3, 3.6 times this).
   */
  throw: { away: 9.4, up: 1.5, topple: 3.4 },
  throwCap: 18,
  reach: 3.1,
  minDot: 0.3,
  damage: 85,
  force: 380,
  hitStop: 0.085,
  killStop: 0.11,
  // Soft: the shake's roll is random, and in the air over him it tipped the horizon against the kick's own lean.
  shake: 0.24,
} as const;

/**
 * Airborne + S: close-range flying knee that blasts the man BACKWARD (owner, 2026-12-05; it used to throw him straight up).
 * The strongest throw of any kick by a wide margin, comically hard (owner, 2026-12-06: "150 meters per second"): mostly flat
 * along the kick with a little lift, ~150 m/s on a trooper (`throw` 107 away / 4.5 up x his weight x the kick's scale 1.4,
 * up to its own cap `throwCap` 152 with speed; was 60.3 m/s). Tuned against Endless Humans rounds 1–10 so the knee alone kills
 * ~50% (shattering non-boss chest plates) and the knee plus first hard impact (wall, ground, prop, or vehicle) kills ~90%,
 * leaving ~10% of heavy late-round enemies able to survive both; bosses go through `bossHit()` and are never instakilled.
 * Gore sweeps his body at that speed (rag.ts `CCD_ON`) so he meets a wall and splats instead of tunnelling. The ground knee
 * (`GROUND_KNEE`) still pops a man up.
 */
export const FLYING_KNEE = {
  /**
   * Slowed so the switch can be seen (owner, 2026-12-06: "way too fast, you can't even see it"). The left knee rises by 0.18
   * and floats; the switch runs `chamberEnd` to `impactAt`, the right knee speeding into the strike; on a hit it holds to
   * `holdEnd`, then the leg drops out of the picture by the end. Then made 25 % faster, every time / 1.25 (owner, same day:
   * "it's twice as slow now, it should be 25% faster"): 0.70 -> 0.56 s, the hit 0.38 -> 0.304 s.
   */
  duration: 0.56,
  /** The left knee at its peak, the switch begins. */
  chamberEnd: 0.192,
  impactAt: 0.304,
  liveEnd: 0.448,
  /** A hit at `impactAt` holds the knee in him until this (s from the press); the drop follows. */
  holdEnd: 0.416,
  cooldown: 0.08,
  /** Short homing onto a close target. */
  magnetReach: 4.2,
  magnetMinDot: 0.5,
  magnetSpeed: 12,
  /** Small forward hop with nothing in range (m/s), once per airtime like the other air lurches. */
  hopSpeed: 6,
  hopLift: 3.2,
  /** Bounce up off the knee's hit, keeping this share of your horizontal speed. */
  bounceUp: 5.6,
  bounceKeep: 0.3,
  reach: 2.2,
  minDot: 0.3,
  /** Strike direction: along the kick, flat, with this much up (damage.ts throws him along it). */
  lift: 0.12,
  /** The throw of a man on his feet (`damage.ts` `KICK_THROW`): m/s away and up per unit of weight, and the topple. */
  throw: { away: 107, up: 4.5, topple: 2.4 } as KickThrow,
  /**
   * On its own, outside a chain (owner, 2026-12-31): no slow motion and an ordinary launch, 23.8 m/s on a trooper, what the knee
   * threw at before the 150 m/s one. Source `kneeSolo`.
   */
  solo: { throw: { away: 17, up: 1.6, topple: 2.4 } as KickThrow, throwCap: 25, hitStop: 0.085, killStop: 0.11 },
  /** Its own cap on the whole-body throw (m/s), far above every other kick's 14 to 26 and the juggle's 20. */
  throwCap: 152,
  /** Kills ~50% of non-boss Endless Humans (rounds 1–10) on the knee alone; bosses go through `bossHit()` and phase caps. */
  damage: 150,
  /** Maximum flight distance (m) over which a flying-knee launch can still trigger first-hard-impact damage (normal kicks: 6 m). */
  splatMaxFlown: 300,
  /** Flight watch duration (s) for a flying-knee launch so long open arcs still catch their first ground slam. */
  impactWatch: 3.0,
  /** Speed-scaled impact damage slope (HP per m/s above `KICK_RULES.splat.minSpeed`) on a flying-knee launch's first hard contact. */
  impactDamagePer: 1.25,
  /** Cap on flying-knee first-hard-impact damage (combined with knee `damage`, kills ~90% of Endless Humans R1–10). */
  impactDamageMax: 215,
  /**
   * Relative max-HP damage shares on a non-boss Brute (`id === 'brute'`) for the flying knee and its first hard impact.
   * Holds across rounds 1–10 so a full-health Brute barely survives both with ~10% HP (5–15%), while a Brute already
   * below ~85% HP (e.g. slashed twice or chipped) dies from knee + impact.
   */
  bruteKneeShare: 0.45,
  bruteImpactShare: 0.46,
  /** Impact speed (m/s) at which a flying-knee Brute reaches full `bruteImpactShare` (launch speed is ~84 m/s). */
  bruteImpactFullSpeed: 55,
  force: 300,
  hitStop: 0.12,
  killStop: 0.16,
  shake: 0.5,
} as const;

/** Sliding + F: one leg driven straight forward along the slide into their shins and body. */
export const SLIDE_TACKLE = {
  duration: 0.48,
  /** The wind-up is complete: the leg holds a frame, then fires (plan 3.15). */
  chamberEnd: 0.075,
  impactAt: 0.115,
  liveEnd: 0.31,
  cooldown: 0.08,
  /** Forward speed added along the slide (m/s), at least `minSpeed`, at most `surgeCap` (or what you had + 2). */
  surge: 3.2,
  minSpeed: 12.5,
  surgeCap: 19,
  reach: 2.9,
  minDot: 0.3,
  damage: 50,
  force: 280,
  hitStop: 0.06,
  killStop: 0.085,
  shake: 0.44,
} as const;

/** Grounded + crouched + A/D: low spinning sweep toward the strafe side that takes the legs out. */
export const LEG_SWEEP = {
  duration: 0.44,
  /** The wind-up is complete: the leg holds a frame, then fires (plan 3.15). */
  chamberEnd: 0.07,
  impactAt: 0.11,
  liveEnd: 0.28,
  cooldown: 0.1,
  /** A small shift toward the strafe side as the body spins low (m/s). */
  stepSide: 2.2,
  reach: 2.7,
  /** Spinning: catches anything ahead or to the sides, not straight behind. */
  minDot: -0.35,
  damage: 42,
  force: 220,
  hitStop: 0.06,
  killStop: 0.085,
  shake: 0.40,
} as const;

export const ROUNDHOUSE = {
  duration: 0.52,
  /** The wind-up is complete: the leg holds a frame, then fires (plan 3.15). */
  chamberEnd: 0.13,
  impactAt: 0.17,
  liveEnd: 0.27,
  cooldown: 0.04,
  stepSide: 4.2,
  stepFwd: 2.0,
  reach: 2.75,
  minDot: 0.05,
  damage: 48,
  force: 230,
  hitStop: 0.06,
  killStop: 0.085,
  shake: 0.42,
} as const;

export const TORNADO = {
  duration: 0.58,
  /** The wind-up is complete: the leg holds a frame, then fires (plan 3.15). */
  chamberEnd: 0.135,
  impactAt: 0.175,
  liveEnd: 0.36,
  cooldown: 0.06,
  /** Aerial hang/lift on launch (m/s). */
  lift: 4.4,
  /** Stylish lift sustain when the tornado connects in midair (m/s). */
  bounceUp: 5.4,
  sideSpeed: 7.5,
  fwdSpeed: 4.5,
  reach: 3.1,
  minDot: -0.35,
  damage: 75,
  force: 290,
  hitStop: 0.075,
  killStop: 0.095,
  shake: 0.54,
} as const;

/** On a wall (run, climb, cling) + F: spring off the wall, homing onto someone on its open side. */
export const WALL_KICK = {
  duration: 0.48,
  /** The wind-up is complete: the leg holds a frame, then fires (plan 3.15). */
  chamberEnd: 0.06,
  impactAt: 0.09,
  /** Live long enough to arrive: a man at the edge of `magnetReach` is in strike reach by about 0.25 s at `magnetSpeed`. */
  liveEnd: 0.40,
  cooldown: 0.08,
  /** Homing reach from the body, and the least a target must stand out from the wall's plane (m): never through the wall. */
  magnetReach: 8,
  wallClear: 0.4,
  /** Horizontal homing speed toward a locked enemy (m/s). */
  magnetSpeed: 20,
  /** Nobody in reach: off the wall at `springSpeed` along (out of the wall x `springOut` + look along the wall x `springLook`). */
  springSpeed: 13,
  springOut: 0.7,
  springLook: 0.75,
  /** Upward speed of the spring (m/s). */
  lift: 6.8,
  /** No target: the view turns to the kick when it is more than this far off the look (radians), or the look is into the wall. */
  faceTurn: 1.0,
  /** No target: the look counts as into the wall when its part into it is more than this (cos). */
  intoWall: 0.2,
  /** With a target the view always turns to him, done in this many seconds: before `chamberEnd`, so the leg never fires at the wall. */
  turnBy: 0.05,
  /** The hit's way: player to man, plus this much of the wall's out-normal, and at least `awayMin` (cos) out of the wall. */
  awayAdd: 0.35,
  awayMin: 0.25,
  bounceUp: 6.8,
  reach: 3.0,
  minDot: 0.1,
  damage: 65,
  force: 265,
  hitStop: 0.07,
  killStop: 0.09,
  shake: 0.48,
} as const;

export const BACK_KICK = {
  duration: 0.48,
  /** The wind-up is complete: the leg holds a frame, then fires (plan 3.15). */
  chamberEnd: 0.10,
  impactAt: 0.14,
  liveEnd: 0.225,
  cooldown: 0.04,
  /** A hit throws you backward at max(this, the speed the dash kick keeps) (C21, 3.2). It no longer pushes on the press. */
  hitPushBack: 8.5,
  /**
   * K1's call (the plan did not see it): on a backward dash the body is 2.3 m further off by `impactAt`, past any chaser.
   * So the kick plants: the dash becomes a skid back at `skid` m/s until just after the boot lands (`impactAt` +
   * `skidAfter`), then the body goes on backward at max(`hitPushBack`, max(speed before the dash, 18)), hit or miss.
   */
  skid: 3,
  skidAfter: 0.02,
  reach: 2.65,
  damage: 40,
  force: 210,
} as const;


// ---------------------------------------------------------------------------------------------------------------------
// The new moves (plan 3.5 to 3.9, 3.14, 3.15). Read by K1 (the player's side) and K2 (the bodies); nothing plays them yet.
// ---------------------------------------------------------------------------------------------------------------------

/** A throw on a man the kick knocks down (`damage.ts` `KICK_THROW[source]`): m/s away, m/s up, topple. */
export interface KickThrow {
  readonly away: number;
  readonly up: number;
  readonly topple: number;
}

/** F during a forward dash, or just after it: a lunging kick at dash speed (plan 3.5, C11). Source `kickDash`. */
export const DASH_KICK = {
  /** Seconds after a dash ends that F still makes this move. */
  window: 0.25,
  /** The dash must go within 60 degrees of the flat look (dot of the two). */
  dashDot: 0.5,
  /** The lunge: along the dash at max(speed, `lungeSpeed` x modifiers.speed) for `lungeTime` from the press. */
  lungeSpeed: 26,
  lungeTime: 0.20,
  /** Homing: a live man within `homeReach` and the cone `homeDot` of the dash; the lunge turns at most `homeTurn` (rad). */
  homeReach: 4.5,
  homeDot: 0.7,
  homeTurn: 15 * Math.PI / 180,
  duration: 0.48,
  chamberEnd: 0.08,
  impactAt: 0.115,
  liveEnd: 0.27,
  cooldown: 0.05,
  reach: 3.0,
  minDot: 0.3,
  damage: 45,
  force: 240,
  kickScale: 1.3,
  /**
   * Thrown clear ahead of the dash (owner, 2026-12-05: the player zipped through him). The dash kick's speed counts as at
   * least 26 (x1.58 force), so a trooper goes at its own cap `throwCap` 26, faster than the 18 to 24 the player keeps.
   */
  throw: { away: 16, up: 1.8, topple: 3.0 } as KickThrow,
  throwCap: 26,
  /** A heavy kick for a Riot shield. */
  heavy: true,
  /** The speed a hit keeps (C7): max(speed before the dash, `carryMin`), at most `keepMax` (under his throw, so he stays ahead). */
  carryMin: 18,
  keepMax: 24,
  /**
   * Before the boot lands, the dash closes no nearer than this to the man it homes on (flat, from his middle): the leg
   * strikes him from its reach, the body never runs into or through him (owner, 2026-12-05).
   */
  holdShort: 1.15,
  /** A miss ends as a dash ends: this flat speed. */
  missExit: 13,
} as const;

/** F while vaulting cover, or just after: a two-foot kick over the cover (plan 3.6). Source `kickVault`. */
export const VAULT_KICK = {
  window: 0.15,
  /** `duration` = the rest of the vault + `afterVault`, never under `minDuration`. Live until the vault's end + `liveAfterVault`. */
  afterVault: 0.2,
  minDuration: 0.48,
  liveAfterVault: 0.12,
  /** Nominal times, for a vault that ends 0.2 s after the press (the shortest move). */
  duration: 0.48,
  chamberEnd: 0.075,
  impactAt: 0.11,
  liveEnd: 0.32,
  cooldown: 0.08,
  reach: 3.2,
  minDot: 0.25,
  /** Up or down from the eye (m). */
  verticalReach: 2.0,
  /** Line of sight is tested to his head, and not at all inside this distance (he is behind the cover being crossed). */
  noSightInside: 2.0,
  damage: 70,
  force: 320,
  kickScale: 1.5,
  /**
   * Blasted out of the way (owner, 2026-12-05: the player landed on him or walked through him): 15 x 1.5 = 22.5 m/s on a
   * trooper (the side kick throws 15.4), held to its own cap `throwCap`, so he is metres clear before the vault lands.
   */
  throw: { away: 15, up: 2.0, topple: 3.2 } as KickThrow,
  throwCap: 24,
  heavy: true,
} as const;

/** F while mantling a ledge, or just after: kick a man at the lip off it (plan 3.7, C12). Source `kickLedge`. */
export const LEDGE_KICK = {
  window: 0.2,
  /** His feet within this of the ledge's top. */
  feetBand: 0.6,
  /** Within this of the lip along the mantle, in the cone `minDot`. */
  reach: 2.6,
  minDot: 0.2,
  /** Within `edge` of the lip he is hooked off; further in, pushed away. */
  edge: 1.4,
  /** The press is held: the move starts `lead` seconds before the mantle reaches `startAt` (or at once when past it). */
  startAt: 0.7,
  lead: 0.115,
  duration: 0.50,
  chamberEnd: 0.08,
  impactAt: 0.115,
  /** Live this long after `impactAt`. */
  liveFor: 0.12,
  liveEnd: 0.235,
  cooldown: 0.08,
  damage: 40,
  force: 230,
  /** The hook: back over the lip (m/s against the mantle), to the side away from the player, and up. Not a heavy kick. */
  hook: { back: 6.5, side: 2.5, up: 2.5 },
  /** The push: the Sparta throw times this. */
  pushScale: 1.2,
  pushThrow: { away: 7.6, up: 2.3 },
  heavy: false,
} as const;

/**
 * Feet kicked out from under him (owner, 2026-12-06): the leg sweep and the ledge kick's hook no longer pop a man up. Gore
 * knocks him down and drives both shins and feet along the boot's way at `feet` m/s (the thighs at `thigh` of it), his
 * chest and head `counter` m/s the other way and a little down (gore `sweepFeet`), the upper body tipped back the other way
 * at `topple` m/s; the whole body keeps only `drift` m/s along the kick and `lift` up. He pivots over his feet and lands on
 * his back or side where he stood. The hook drifts on over the lip (`drift` 3.4) so he trips off the ledge, down to the
 * floor below. `feet` grows with the kick's force over its base (the speed scale), as every throw does.
 */
export const FEET_OUT = {
  sweep: { feet: 9, thigh: 0.5, counter: 3, topple: 1.6, drift: 0.8, lift: 0 },
  hook: { feet: 8, thigh: 0.5, counter: 1.2, topple: 1.4, drift: 3.4, lift: 0.6 },
} as const;

/** In the air on the Jump Jet, Space held, F: a side kick driven down the look (plan 3.9, C10). Source `kickBoost`. */
export const BOOST_KICK = {
  /** Fuel needed (s), and burnt at once (s). */
  minFuel: 0.5,
  burn: 0.8,
  /** Along the 3D look at min(`driveMax`, max(speed along the look + `driveAdd`, `driveMin`)) until `driveEnd`, gravity off. */
  driveAdd: 12,
  driveMin: 30,
  driveMax: 36,
  driveEnd: 0.3,
  homeReach: 12,
  homeDot: 0.75,
  homeTurn: 20 * Math.PI / 180,
  duration: 0.62,
  chamberEnd: 0.09,
  impactAt: 0.125,
  liveEnd: 0.42,
  cooldown: 0.25,
  reach: 3.3,
  minDot: 0.3,
  damage: 120,
  force: 480,
  kickScale: 2.0,
  throw: { away: 10.0, up: 1.2, topple: 3.6 } as KickThrow,
  /** Its own throw cap (m/s). */
  throwCap: 20,
  heavy: true,
  /** On a hit: flat speed max(carry, `hitFlat`), up `hitUp`. On a miss, at `driveEnd`: max(carry, `missFlat`). */
  hitFlat: 22,
  hitUp: 4.0,
  missFlat: 20,
} as const;

/** Over a stunned or kneeling man (plan 3.8, C3, C4). Source `kickHop`: it throws nobody. */
export const HOP_OVER = {
  /** The run-in (picker row 14): W held, at least `runSpeed`, he is within `reach` and the cone `minDot`. */
  runSpeed: 9,
  reach: 3.2,
  minDot: 0.82,
  /** A staggered man is hoppable with more than this left. */
  staggerLeft: 0.25,
  /** Hoppable men weigh this or less. */
  maxMass: 0.5,
  /** Room: a ray over his head (+`overHead`) to `pastWall` beyond him; floor within `floorDrop` under the landing. */
  overHead: 0.35,
  pastWall: 1.8,
  landPast: 1.6,
  floorDrop: 2.0,
  /** The arc's feet height: clamp(his head + `headPad` - feet, `feetMin`, `feetMax`), at max(speed, `minSpeed`). */
  headPad: 0.15,
  feetMin: 1.2,
  feetMax: 1.75,
  minSpeed: 13,
  /** The boot's plant on his shoulder. */
  impactAt: 0.06,
  damage: 20,
  /** He stays staggered at least this much longer, and is shoved this fast back the way the player came. */
  stagger: 0.9,
  shove: 2.5,
  /** `duration` = the path + `afterPath`; nominal 0.45. */
  afterPath: 0.1,
  duration: 0.45,
  cooldown: 0.1,
} as const;

/** On the ground, S: a knee that steps in and pops him up (plan 3.14, C22, C23). Source `kickKnee`. */
export const GROUND_KNEE = {
  /** The step: forward along the flat look at `stepSpeed` for `stepTime`, ending at rest. */
  stepSpeed: 6,
  stepTime: 0.12,
  stepExit: 0,
  /** Toward a live man within `homeReach` and the cone `homeDot`, at up to `homeSpeed`, stopping `stopShort` from him. */
  homeReach: 3.2,
  homeDot: 0.4,
  homeSpeed: 7,
  stopShort: 1.05,
  duration: 0.42,
  chamberEnd: 0.075,
  impactAt: 0.125,
  liveEnd: 0.21,
  cooldown: 0.08,
  reach: 2.2,
  minDot: 0.3,
  /** Strike direction: this much along the look, 1 up (the flying knee's shape). */
  away: 0.3,
  damage: 50,
  force: 260,
  hitStop: 0.08,
  killStop: 0.1,
  kickScale: 1.4,
  throw: { away: 2.2, up: 6.0, topple: 0 } as KickThrow,
  heavy: false,
  /** After a hit the axe kick opens immediately, the push and roundhouse at `earlyFrom`. All close at `earlyUntil`. */
  earlyFrom: 0.12,
  earlyUntil: 0.45,
} as const;

// Hit-confirmed ground chain. Leave enough life on a fresh trooper for the heel thrust.
export const AXE_KICK = {
  duration: 0.49, chamberEnd: 0.19, impactAt: 0.24, liveEnd: 0.31, cooldown: 0.08,
  reach: 2.85, halfWidth: 0.48, verticalReach: 3.25,
  damage: 14, force: 185, hitStop: 0.065, killStop: 0.085, shake: 0.44,
  spike: 19, rebound: 7.8, stagger: 0.42, followUntil: 0.48,
} as const;

export const SPINNING_BACK_KICK = {
  duration: 0.64, chamberEnd: 0.29, impactAt: 0.34, liveEnd: 0.415, cooldown: 0.11,
  // Plant through the turn, then glide straight into the extension, leaving room for a close target.
  // `stopShort` is a leg's length from his middle to yours: nearer, the turn is stepped back out of him (`backStep` at most), or
  // the view is inside him as the heel lands (Astra's review, 2026-12-31).
  slideAt: 0.20, slideDistance: 0.8, stopShort: 1.45, backStep: 1.3,
  reach: 3.8, halfWidth: 0.25, verticalReach: 1.42,
  damage: 100, force: 370, hitStop: 0.085, killStop: 0.1, shake: 0.64,
  // Keep the lift so the target clears the boot, even at the slower forward speed.
  throw: { away: 19, up: 4.2, topple: 3.6 }, throwCap: 23,
  dustScale: 0.24,
} as const;

/** On the ground, W: a chambered, powerful side kick that keeps run speed when open and paces into a homing target. Source `kickSide`. */
export const GROUND_SIDE_KICK = {
  /** Legacy step numbers (no lunge runs without a homing target; homing paces across `impactAt`). */
  stepSpeed: 2.5,
  stepTime: 0.20,
  stepExit: 0,
  /** Toward a live man within `max(homeReach, pressSpeed * impactAt + homeLeadPad)` and `homeDot`, up to `max(pressSpeed, homeSpeed)`, stopping `stopShort` from him. */
  homeReach: 3.2,
  homeLeadPad: 1.5,
  homeDot: 0.4,
  homeSpeed: 8.5,
  stopShort: 1.25,
  duration: 0.62,
  chamberEnd: 0.20,
  impactAt: 0.245,
  liveEnd: 0.36,
  cooldown: KICK.cooldown,
  reach: 2.7,
  minDot: 0.32,
  damage: 55,
  force: 260,
  hitStop: 0.07,
  killStop: 0.095,
  shake: 0.44,
  /** Standing throw tuned to ~1.3x the Sparta kick's trooper throw distance and clearly below flying side kick. */
  kickScale: 1.18,
  throw: { away: 7.75, up: 2.15, topple: 3.0 } as KickThrow,
} as const;

/** Animation only: the spring off a body after a landed kick (plan 3.4, 7.14). */
export const SPRING_OFF = {
  duration: 0.22,
} as const;

// ---------------------------------------------------------------------------------------------------------------------
// Tables shared by the pieces
// ---------------------------------------------------------------------------------------------------------------------

/** The damage source of each move (plan 4.1). `springOff` is an animation and strikes nothing: ''. */
export const KICK_SOURCE_OF: Readonly<Record<KickMove, string>> = {
  kick: 'kick',
  stomp: 'stomp',
  diveKick: 'diveKick',
  flyingSideKick: 'sideKick',
  flyingKnee: 'flyingKnee',
  slideTackle: 'slideTackle',
  legSweepL: 'legSweep',
  legSweepR: 'legSweep',
  roundhouseL: 'roundhouse',
  roundhouseR: 'roundhouse',
  tornadoL: 'tornado',
  tornadoR: 'tornado',
  wallKickL: 'wallKick',
  wallKickR: 'wallKick',
  backKick: 'kick',
  dashKick: 'kickDash',
  vaultKick: 'kickVault',
  ledgeKick: 'kickLedge',
  boostKick: 'kickBoost',
  hopOver: 'kickHop',
  groundKnee: 'kickKnee',
  axeKick: 'kickAxe',
  spinningBackKick: 'kickSpin',
  groundSideKick: 'kickSide',
  springOff: '',
};

/**
 * The kick chain (owner, 2026-12-31). Every kick that lands opens it: the next F cuts the recovery short and counts as the
 * next link. Only kicks: a punch, a blade or a gun neither adds to it nor breaks it. Off in PvP.
 */
export const CHAIN = {
  /** Seconds after a hit that the next kick is still part of the chain. */
  window: 1.35,
  /** Seconds after a hit that F cuts the recovery short. An F pressed too early is kept for `buffer` seconds. */
  cancelFrom: 0.13,
  buffer: 0.3,
  /** The same after a kick that hit nothing. */
  missBuffer: 0.15,
  /** Every link that is not the same kick again adds this share of damage to the rest of the chain, up to `most`. */
  step: 0.15,
  most: 0.9,
  /** Links needed before W is the spinning back kick (behind the axe kick it always is). */
  spinFrom: 2,
  /**
   * A man thrown out of reach who has not landed yet (hips `low` or more over his floor) is run down: a dash of `speed` after him for at most `most` s, then the dash
   * kick as he comes into reach. Between `from` and `to` metres off, inside the cone `dot` of the look, `perChain` times.
   */
  chase: { from: 2.7, to: 11, dot: 0.6, speed: 36, most: 0.42, stop: 1.2, perChain: 3, low: 0.4 },
  /**
   * A or D on a man in the air keeps him up in front of you, as long as each roundhouse comes from the other side; the same side
   * twice sends him, as before. It hurts little and never kills: the finisher does. His hips go up to `apex` over his floor.
   */
  lift: { perChain: 4, damage: 8, force: 90, apex: 2.0, least: 1.6, away: 2.4, ahead: 1.8 },
  /** Nobody in reach of a chained Sparta kick or roundhouse: a step at the next man, to `stop` m from him by the hit. */
  step2: { reach: 5.2, stop: 1.5, speed: 25 },
  /** The names of 2, 3, 4 and 5 or more links. */
  names: ['VERBAL WARNING', 'WRITTEN WARNING', 'FINAL WARNING', 'TERMINATED'],
} as const;

/** Which kick a move counts as for the chain: the two sides of one are the same kick. */
export const chainFamily = (move: KickMove): string => move.replace(/[LR]$/, '');

/** The damage source of a flying knee on its own, and of a chained roundhouse that keeps a man in the air. */
export const KNEE_SOLO_SOURCE = 'kneeSolo';
export const LIFT_SOURCE = 'kickLift';

/**
 * Each throwing source's force before the speed scale (plan 3.1): `damage.ts` reads `force / KICK_BASE_FORCE[source]`,
 * clamped 1 to 1.75, to scale the throw the same on every screen. `kick` is the Sparta kick's (the back kick shares the
 * source and carries 210).
 */
export const KICK_BASE_FORCE: Readonly<Record<string, number>> = {
  kick: KICK.force,
  diveKick: DIVE_KICK.force,
  sideKick: FLYING_SIDE_KICK.force,
  flyingKnee: FLYING_KNEE.force,
  [KNEE_SOLO_SOURCE]: FLYING_KNEE.force,
  [LIFT_SOURCE]: CHAIN.lift.force,
  slideTackle: SLIDE_TACKLE.force,
  legSweep: LEG_SWEEP.force,
  roundhouse: ROUNDHOUSE.force,
  tornado: TORNADO.force,
  wallKick: WALL_KICK.force,
  kickDash: DASH_KICK.force,
  kickVault: VAULT_KICK.force,
  kickLedge: LEDGE_KICK.force,
  kickBoost: BOOST_KICK.force,
  kickKnee: GROUND_KNEE.force,
  kickAxe: AXE_KICK.force,
  kickSpin: SPINNING_BACK_KICK.force,
  kickSide: GROUND_SIDE_KICK.force,
};

/** The numbers of the plan's calls C6 to C16 (section 1.2) and the mechanics that hold them (3.1 to 3.13). */
export const KICK_RULES = {
  /** C6, 3.1: speed = damage. x1 at `from` m/s or less, rising in a line to `max` at `to`, flat above. */
  speedScale: { from: 12.5, to: 30, max: 1.75 },
  /** 3.1: the dash kick and the boost kick measure their speed as at least this. */
  speedFloor: 26,
  /** 3.1: the throw cap, `base` + `add` x (k - 1) / 0.75 with k the force ratio (18 at full speed). */
  throwCap: { base: 14, add: 4 },
  /** C7, 3.2: on the first contact the flat speed is min(`cap`, max(carry, speed at contact x `contactShare`)). */
  keepSpeed: { cap: 30, contactShare: 0.85, dashCarryMin: 18, backKickMin: 8.5 },
  /** C8, 3.3: a landed kick on a live man refills, once a kick. */
  refill: { dashCharges: 1, maxCharges: 2, jetShare: 1 / 3 },
  /** C9, 3.4: the spring off a body. */
  bounce: { window: 0.25, buffer: 0.1, up: 10.5, flatMin: 12.5, flatAdd: 2, cap: 30 },
  /** C10: see `BOOST_KICK`. C11: the dash kick's cone (`DASH_KICK.dashDot`); a backward dash is more than 120 degrees off. */
  backDashDot: -0.5,
  /** C12: see `LEDGE_KICK.edge`. */
  ledgeEdge: LEDGE_KICK.edge,
  /** C13, 3.12: the wall splat. */
  splat: {
    minSpeed: 7, maxFlown: 6, rayPad: 0.55, wallNormalY: 0.35,
    damageBase: 30, damagePer: 2.5, damageMax: 70, force: 120,
    probe: 1.2, hold: 1.0, lie: 0.9, standoff: 0.22, spring: 95, damping: 11, share: 0.6,
    shake: 0.25, shakeRange: 12,
  },
  /**
   * C14, 3.13, 3.14: the knock-up chain. "In the air" is alive, held by gore, not landed, hips `airborneRise` or more over
   * standing height. An air kick on such a man: damage x`airDamage`, force x`airForce`, thrown at `airFlat` or more. A grounded
   * Sparta kick or roundhouse: x`launchDamage`, x`launchForce`, the Sparta at `spartaFlat` + `spartaUp`, the roundhouse at
   * `roundFlat` + `roundUp` (`roundSide` of it sideways). Thrown bodies are capped at `cap` and held aloft `aloft` s.
   */
  juggle: {
    airborneRise: 0.35, standHips: 1.0, homeExtra: 2, homeScore: -3, heightTolerance: 3.0,
    airDamage: 1.5, airForce: 1.3, airFlat: 16, airUp: 3.0,
    launchDamage: 1.75, launchForce: 1.5, spartaFlat: 18, spartaUp: 3.0, roundFlat: 16, roundUp: 4.0, roundSide: 0.82,
    cap: 20, aloft: 1.2,
  },
  /** C15, 3.11: body bowling. */
  bowl: {
    minSpeed: 7, radius: 1.15, height: 1.3, maxStruck: 4, watch: 1.6, slots: 8,
    damageBase: 25, damagePer: 2, damageMax: 55, forceBase: 400, forcePer: 40, forceMax: 750, up: 0.25, knock: 0.6,
  },
  /**
   * C16, 3.10: kicking the dead. At `impactAt` of every kick but the stomp and the hop: a punt from the eye lowered `hip`
   * (`sweepDrop` for the sweep), range = the move's reach + `rangeAdd`, cone `cosHalf`, `near`, `edge`, impulse
   * `impulsePer` x the move's speed below x the speed scale. Nothing refills, nothing bounces.
   */
  corpse: {
    hip: 0.7, sweepDrop: 1.2, rangeAdd: 0.4, cosHalf: 0.64, spinCosHalf: 0.985, near: 1.0, edge: 1.0, impulsePer: 100, maxBodies: 8,
    soundVolume: 0.8, downedShare: 0.7,
    /** m/s a body is thrown, and its lift, by move. */
    throws: {
      kick: [9, 0.22], roundhouseL: [9, 0.22], roundhouseR: [9, 0.22], backKick: [8, 0.22], ledgeKick: [7, 0.22],
      slideTackle: [12, 0.3], legSweepL: [6, 0.6], legSweepR: [6, 0.6],
      diveKick: [12, 0.25], tornadoL: [11, 0.25], tornadoR: [11, 0.25], wallKickL: [11, 0.25], wallKickR: [11, 0.25],
      vaultKick: [11, 0.25], flyingSideKick: [14, 0.15], dashKick: [13, 0.15], flyingKnee: [32, 0.12], boostKick: [17, 0.12],
      groundKnee: [4, 0.9], spinningBackKick: [16, 0.22], groundSideKick: [11, 0.20],
    } as Readonly<Partial<Record<KickMove, readonly [number, number]>>>,
  },
} as const;

/** C6: the speed scale on a kick's damage and force, from the flat speed at the press (plan 3.1). */
export function kickSpeedScale(speed: number): number {
  const s = KICK_RULES.speedScale;
  const k = Math.min(1, Math.max(0, (speed - s.from) / (s.to - s.from)));
  return 1 + (s.max - 1) * k;
}

/** A move's phase times, seconds from the press (plan 3.15). */
export interface KickTimes {
  readonly duration: number;
  /** The wind-up is complete. 0 for a move with no chamber (the hop, the spring-off). */
  readonly chamberEnd: number;
  /** The leg is fully out and the first hit can land. The hop's plant; 0 for the spring-off. */
  readonly impactAt: number;
  /** The live window closes. `impactAt` for a move that strikes once (the stomp, the hop, the spring-off). */
  readonly liveEnd: number;
}

const times = (duration: number, chamberEnd: number, impactAt: number, liveEnd: number): KickTimes =>
  ({ duration, chamberEnd, impactAt, liveEnd });

const TIMES: Readonly<Record<KickMove, KickTimes>> = {
  kick: times(KICK.duration, KICK.chamberEnd, KICK.impactAt, KICK.liveEnd),
  backKick: times(BACK_KICK.duration, BACK_KICK.chamberEnd, BACK_KICK.impactAt, BACK_KICK.liveEnd),
  stomp: times(STOMP.duration, STOMP.chamberEnd, STOMP.impactAt, STOMP.impactAt),
  diveKick: times(DIVE_KICK.duration, DIVE_KICK.chamberEnd, DIVE_KICK.impactAt, DIVE_KICK.liveEnd),
  flyingSideKick: times(FLYING_SIDE_KICK.duration, FLYING_SIDE_KICK.chamberEnd, FLYING_SIDE_KICK.impactAt, FLYING_SIDE_KICK.liveEnd),
  flyingKnee: times(FLYING_KNEE.duration, FLYING_KNEE.chamberEnd, FLYING_KNEE.impactAt, FLYING_KNEE.liveEnd),
  slideTackle: times(SLIDE_TACKLE.duration, SLIDE_TACKLE.chamberEnd, SLIDE_TACKLE.impactAt, SLIDE_TACKLE.liveEnd),
  legSweepL: times(LEG_SWEEP.duration, LEG_SWEEP.chamberEnd, LEG_SWEEP.impactAt, LEG_SWEEP.liveEnd),
  legSweepR: times(LEG_SWEEP.duration, LEG_SWEEP.chamberEnd, LEG_SWEEP.impactAt, LEG_SWEEP.liveEnd),
  roundhouseL: times(ROUNDHOUSE.duration, ROUNDHOUSE.chamberEnd, ROUNDHOUSE.impactAt, ROUNDHOUSE.liveEnd),
  roundhouseR: times(ROUNDHOUSE.duration, ROUNDHOUSE.chamberEnd, ROUNDHOUSE.impactAt, ROUNDHOUSE.liveEnd),
  tornadoL: times(TORNADO.duration, TORNADO.chamberEnd, TORNADO.impactAt, TORNADO.liveEnd),
  tornadoR: times(TORNADO.duration, TORNADO.chamberEnd, TORNADO.impactAt, TORNADO.liveEnd),
  wallKickL: times(WALL_KICK.duration, WALL_KICK.chamberEnd, WALL_KICK.impactAt, WALL_KICK.liveEnd),
  wallKickR: times(WALL_KICK.duration, WALL_KICK.chamberEnd, WALL_KICK.impactAt, WALL_KICK.liveEnd),
  dashKick: times(DASH_KICK.duration, DASH_KICK.chamberEnd, DASH_KICK.impactAt, DASH_KICK.liveEnd),
  vaultKick: times(VAULT_KICK.duration, VAULT_KICK.chamberEnd, VAULT_KICK.impactAt, VAULT_KICK.liveEnd),
  ledgeKick: times(LEDGE_KICK.duration, LEDGE_KICK.chamberEnd, LEDGE_KICK.impactAt, LEDGE_KICK.liveEnd),
  boostKick: times(BOOST_KICK.duration, BOOST_KICK.chamberEnd, BOOST_KICK.impactAt, BOOST_KICK.liveEnd),
  hopOver: times(HOP_OVER.duration, 0, HOP_OVER.impactAt, HOP_OVER.impactAt),
  axeKick: times(AXE_KICK.duration, AXE_KICK.chamberEnd, AXE_KICK.impactAt, AXE_KICK.liveEnd),
  spinningBackKick: times(SPINNING_BACK_KICK.duration, SPINNING_BACK_KICK.chamberEnd, SPINNING_BACK_KICK.impactAt, SPINNING_BACK_KICK.liveEnd),
  groundKnee: times(GROUND_KNEE.duration, GROUND_KNEE.chamberEnd, GROUND_KNEE.impactAt, GROUND_KNEE.liveEnd),
  groundSideKick: times(GROUND_SIDE_KICK.duration, GROUND_SIDE_KICK.chamberEnd, GROUND_SIDE_KICK.impactAt, GROUND_SIDE_KICK.liveEnd),
  springOff: times(SPRING_OFF.duration, 0, 0, 0),
};

/**
 * A move's phase times (plan 3.15), for the animation and the measurements. Replaces part 2's `KickTiming` (whose
 * `chamberEnd` meant the hit). The vault kick's and the hop's lengths follow their paths in the game; these are nominal.
 */
export function timesOf(move: KickMove): KickTimes {
  return TIMES[move];
}

// ---------------------------------------------------------------------------------------------------------------------
// Where the leg reaches (owner playtest, 2026-12-05): a kick lands only where the striking foot is
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The leg's contact rule for the homing kicks (dive, side, knee, wall, dash, boost: `LEG_CONTACT_MOVES`). The leg is a
 * segment from the hip (`hipDrop` under the eye) out along the kick's line for the move's `LEG_REACH`; the line is the
 * kick's flat way tilted toward his aim point by at most `maxPitch` radians (`boostPitch` for the boost, which drives down
 * the look). He is struck only when that segment comes within his body's radius + `margin` of his body: a vertical
 * segment from `bodyLow` to `bodyHigh` over his feet standing, or `airHalf` either side of his hips in the air. Passing over
 * a man's head never hits him. The homing aims the hip at his chest (or hips) and stops `arrive` x the leg's reach short,
 * beside him, coming down at up to `maxDrop` m/s.
 */
export const KICK_CONTACT = {
  hipDrop: 0.7,
  margin: 0.15,
  maxPitch: 30 * Math.PI / 180,
  boostPitch: 70 * Math.PI / 180,
  bodyLow: 0.2,
  bodyHigh: 1.5,
  airHalf: 0.3,
  arrive: 0.85,
  maxDrop: 12,
} as const;

/**
 * Each move's leg reach (m): from the hip point (the eye lowered `KICK_CONTACT.hipDrop`, in view space straight under the
 * eye) to the striking point (the sole, the heel, the blade, the instep, or the knee pad for a knee) at full extension,
 * which the leg is at at `impactAt`. **The animation must reach exactly this far** (the leg is thigh 0.44 + shin 0.43 +
 * boot, so a straight leg is about 1.0). For the homing kicks the hit distance is this plus `KICK_CONTACT.margin` (0.15)
 * plus his body radius (0.28 to 0.75, 0.4 for a trooper): the side kick strikes a trooper whose middle is 1.55 m from the
 * hip point along its line, and never further. The ground kicks still strike within their `reach` from the eye (their
 * bodies step or lunge in); their leg must reach the number here all the same.
 */
export const LEG_REACH: Readonly<Record<KickMove, number>> = {
  kick: 1.0,
  backKick: 1.0,
  groundKnee: 0.55,
  axeKick: 1.0,
  spinningBackKick: 1.0,
  groundSideKick: 1.0,
  roundhouseL: 1.0,
  roundhouseR: 1.0,
  stomp: 0.9,
  slideTackle: 1.0,
  legSweepL: 1.0,
  legSweepR: 1.0,
  hopOver: 0,
  diveKick: 1.0,
  flyingSideKick: 1.0,
  flyingKnee: 0.55,
  tornadoL: 1.0,
  tornadoR: 1.0,
  boostKick: 1.0,
  springOff: 0,
  wallKickL: 1.0,
  wallKickR: 1.0,
  dashKick: 1.0,
  vaultKick: 1.0,
  ledgeKick: 1.0,
};

/** The homing kicks, struck by the leg's contact rule (`KICK_CONTACT`) and not by a reach from the eye. */
export const LEG_CONTACT_MOVES: readonly KickMove[] = [
  'diveKick', 'flyingSideKick', 'flyingKnee', 'wallKickL', 'wallKickR', 'dashKick', 'boostKick',
];

/** A move's leg reach (m, from the hip point at full extension), beside `timesOf` for the animators. */
export function reachOf(move: KickMove): number {
  return LEG_REACH[move];
}

/** Default kick body radius when an enemy definition omits `radius` (matches `Kick.radiusOf`). */
export const KICK_DEFAULT_RADIUS = 0.4;

/** Body radius used by kick hit detection (`clamp(defRadius * 0.9, 0.28, 0.75)`), or `KICK_DEFAULT_RADIUS` when unset. */
export function kickBodyRadius(defRadius?: number): number {
  if (defRadius === undefined) return KICK_DEFAULT_RADIUS;
  const r = defRadius * 0.9;
  return r < 0.28 ? 0.28 : r > 0.75 ? 0.75 : r;
}

/** Line-of-sight ray margin used by grounded kick hit checks (`Math.max(0.25, radius)`). */
export function kickLosMargin(radius: number): number {
  return radius > 0.25 ? radius : 0.25;
}

/**
 * True when a contact point offset `(dx, dy, dz) = contact - player.eye` sits inside the basic Sparta kick hitbox
 * for a target with kick body `radius` (`kickBodyRadius`) and horizontal dot `flatDot` against flat view forward.
 * `minHorizReach` optionally extends horizontal reach without shrinking the kick hitbox (e.g. prisoner prompt range).
 */
export function inSpartaKickHitbox(
  dx: number,
  dy: number,
  dz: number,
  flatDot: number,
  radius: number = KICK_DEFAULT_RADIUS,
  minHorizReach = 0,
): boolean {
  const horiz = Math.hypot(dx, dz);
  if (horiz - radius > KICK.reach && horiz > minHorizReach) return false;
  if (Math.abs(dy) > KICK.verticalReach) return false;
  const minDot = horiz <= KICK.pointBlank + radius ? KICK.pointBlankDot : KICK.minDot;
  return flatDot >= minDot;
}
