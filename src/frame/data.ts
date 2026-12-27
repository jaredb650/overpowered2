/**
 * Every number the Distraint Frame is tuned by, in seconds, metres, radians and enemy hit points. Section 3 of
 * docs/proposals/mission-2-plan.md gives the defaults; the notes beside each say where play moved one.
 */
import type { SeatPlan } from '../vehicles/seat';

const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);

/** The player's own Frame on the minimap, the compass and its boarding prompt. Violet: red is the enemy, cyan the squad, green TIAMAT, amber the pods. */
export const FRAME_MARK = '#b48cff';

export const FRAME_DUEL = query?.get('map') === 'range' && query?.get('duel') === '1';
/** Start aboard a Frame on request or for the range duel. */
export const FRAME_ASKED = FRAME_DUEL || query?.get('frame') === '1';
/** Full pilot look. Use `?frameturn=limited` for the original mechanical traverse. */
export const FRAME_TURN_FREE = query?.get('frameturn') !== 'limited';

const DEG = Math.PI / 180;

/** Right-arm modular ordnance fitted to the Distraint Frame. */
export type FrameArmWeapon = 'cannon40' | 'howitzer105';
/** Left-arm Vulcan fire mode: standard 20 mm AP or proximity-fuzed mini-flak airburst. */
export type RotaryMode = 'standard' | 'airburst';

export const FRAME = {
  /** The collision body: a capsule from `step` over the feet to `top`, so anything lower than a step is under it, not in its way. */
  body: { radius: 1.5, top: 6.2, step: 1.2, skin: 0.04, minWalkY: 0.62 },
  /** Ground is felt under the middle and four feet this far out, turned with the legs. */
  foot: 0.95,
  /** Eye over the feet, and how far ahead of the hips the cockpit pod sits. */
  eye: 5.2,
  podAhead: 0.9,
  /** Heavier than the player's 32 only in feel: the fall from a hover reads as weight. */
  gravity: 22,
  /** Horizontal drag per second when coasting without thrust. */
  airDrag: 0.48,
  walk: {
    forward: 7, back: 5.6, side: 6.3,
    /** A full stride still has weight. Stop within a metre on release. */
    accel: 7 / 0.24,
    decel: 7 / 0.15,
    /** Ground response (1/s). Pull hardest at first, settling at the usual 0.24 s and 0.15 s. */
    launchRate: 6,
    brakeRate: 15,
    /** Lateral and opposing thrust in multiples of ordinary braking. */
    cut: 2,
    /** Share of the control left in the air with the jets off. */
    air: 0.86,
    /** Each plant pushes: the speed swells and sags by this share over a stride, so it walks and does not glide. */
    surge: 0.025,
  },
  /** Metres between plants at full walk, which is 0.7 s at 7 m/s; shorter steps when slower. */
  stride: { full: 4.9, slow: 2.6, crush: 1.4 },
  turn: {
    /** The view is free this far either side of the legs. Past it, the mouse drags the whole Frame round at `rate`. */
    arc: 80 * DEG,
    rate: 140 * DEG,
    /** While walking the legs come round under the view on their own, slower than a drag. */
    walking: 70 * DEG,
    /** With full pilot look, how fast the legs catch the view (1/s). */
    free: 10,
  },
  jet: {
    /** Up 7 m in 0.8 s: off the ground at `launch`, slowing at `boost` net, then a hover held level for up to 1.5 s. */
    launch: 14,
    boost: -13.1,
    boostSeconds: 0.8,
    /** Fuel is seconds of thrust: the boost and the hover. */
    fuel: 2.3,
    /** Least fuel a launch from the ground takes. Less than this and the jets only catch a fall. */
    launchMin: 0.35,
    /** How hard a hover pulls the climb or the fall back to level (1/s). */
    hold: 5,
    /** A launch with a key held throws it that way at this much (m/s), and while they burn the jets steer: full control. */
    kick: 3,
    /** Seconds on the ground from empty to full, and the wait before it starts. */
    refill: 3,
    refillAfter: 0.25,
  },
  /** Hull integrity, directional armor multipliers, and boarding/eject constants. */
  hull: {
    maxHealth: 4000,
    /** Small-arms fire chips off heavy armor plates with sparks; snipers punch deeper; heavy ordnance deals full damage. */
    bulletMult: 0.18,
    sniperMult: 0.45,
    heavyMult: 1.0,
    /** Hits from behind into the dorsal reactor slats deal bonus damage. */
    rearMult: 1.5,
    /** Blast when the Frame's hull fails and explodes. */
    explodeRadius: 12,
    explodeDamage: 320,
    /** Metres from a parked Frame at which E climbs back in. */
    boardReach: 5.2,
    /** Seconds of player invulnerability after an emergency eject on destruction. */
    exitGrace: 1.5,
  },
  stomp: {
    speed: 32,
    /** Below this over the ground a press does nothing: the stomp needs room to be one. */
    minHeight: 1.2,
    /** From this height or more it is the big one. */
    big: 4,
    /** The big slam's ring, twice the size: damage from `center` falling to `edge`, and everyone inside `knock` off their feet. */
    radius: 16, knock: 12, center: 240, edge: 60,
    /** A push that takes a man off his feet: the big slam's 420, and more for a body this size. */
    knockForce: 850,
    /** A stomp from lower: this share of the ring, damage and push. */
    small: 0.55,
    recover: 0.5,
    /** Of the speed it had, what the stomp keeps going sideways. */
    carry: 0.35,
  },
  charge: {
    /** Mean speed. Start this fraction above it and finish equally far below it. */
    speed: 18, burst: 0.6, seconds: 0.75, count: 2, refill: 3.5, damage: 240, force: 1150, reach: 3.2,
  },
  /** Wide 190-degree front sweep PLUS a 4 m 360-degree close-proximity sweep so enemies crowding around the legs get flattened. */
  backhand: { arc: 190 * DEG, reach: 7.2, closeRadius: 4.0, damage: 340, force: 1100, every: 0.72 },
  /** A planted foot crushes anyone under it, and walking continuously tramples anyone hugging the ankles. */
  crush: { radius: 2.0, damage: 450, trampleRadius: 1.85, trampleDamage: 160, trampleEvery: 0.45 },
  /** The view's own weight, all of it in the feet and the eye, none in the aim. */
  feel: {
    /** Eye dip at a plant (m), the kick down (rad), trauma, and the sway either side over a stride (m, rad). */
    stepDip: 0.075, stepKick: 0.005, stepTrauma: 0.075, sway: 0.055, roll: 0.008,
    /** The eye's spring back after a dip (1/s). */
    spring: 9,
    /** Eye dip per m/s of landing speed, and its most. */
    landDip: 0.045, landDipMax: 1.1,
    stompDip: 1.3,
  },
  rotary: {
    /** Heavy 20 mm Vulcan: snappy spin-up, 24 rounds/s, about 6.7 s to overheat, 2.2 s to vent. */
    rate: 24, spinUp: 0.25, spinDown: 0.9, fireAt: 0.65, barrelRate: 54, spread: 0.0075,
    damage: 68, severMult: 3.2, force: 38, burst: { radius: 0.7, damage: 22, scale: 1.6 }, penetrate: 1.5, bodyCost: 0.28, impactScale: 1.65,
    range: 420, tracerEvery: 2, flashEvery: 2, trauma: 0.045, kick: 0.0011,
    heatPerShot: 1 / 160, cool: 0.35, vent: 0.45,
  },
  /** Proximity-fuzed mini-flak mode for the left-arm Vulcan (hold 1): shreds infantry, zero armour/wall penetration. */
  rotaryAirburst: {
    rate: 16, prox: 2.6, standoff: 1.2, radius: 3.4, damage: 58, spread: 0.01,
    penetrate: 0, force: 42, severMult: 2.6, trauma: 0.055, kick: 0.0014,
    holdSeconds: 0.32,
  },
  /** The 40 mm autocannon: 10-round magazine, three shell types (HE / AP / FLAK), punchy flat trajectory. */
  cannon: { magazine: 10, reload: 3.8, interval: 0.28, speed: 145, spread: 0.0012, trauma: 0.24, kick: 0.022 },
  /** Permanent right-arm upgrade: single-shot 105 mm siege howitzer with massive blast and concussive shockwave. */
  howitzer: {
    magazine: 1, reload: 2.1, interval: 0.4, speed: 98, spread: 0.0008,
    trauma: 0.72, kick: 0.068, blastRadius: 15, blastDamage: 680, shockRadius: 22,
  },
  /** The 6-tube lock-on missile pod: fast painting, wide cone, heavy salvo, 8.5 s reload. */
  pod: { tubes: 6, reload: 8.5, paintEvery: 0.11, cone: 0.26, range: 200, gap: 0.08, damage: 145, blast: 115, radius: 4.2 },
  /** Regenerating countermeasures: flares, smoke wall, and a close-range concussive blast that clears the ankles. */
  smoke: { count: 3, lockout: 2.5, refill: 14, seconds: 9, size: 7, blastRadius: 6.5, blastDamage: 45, blastForce: 620 },
} as const;

/** The gunner's seat with a walking mount. Everything the seat does (arc, zoom, HUD, the way out) is the seat's. */
export function framePlan(): SeatPlan {
  return {
    label: 'DISTRAINT 4', tone: 'frame', seconds: Infinity, fov: 84, zoomFov: 42, aimZooms: false,
    arcCenter: 0, arcHalf: FRAME_TURN_FREE ? Math.PI : FRAME.turn.arc, pitchMin: -1.28, pitchMax: 1.12,
    lock: 0, roll: 1, eye: [0, 0, 0], reach: 420, grade: null, enemyColor: '#ff4a3a', grace: 0, shake: 1, exposed: true,
  };
}
