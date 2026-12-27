/**
 * The parkour overhaul: one move carrying into the next. Real controller, real Rapier, on a course of the things that used to
 * end a run: a window's header over a climb, a doorway and a drainpipe on a wall run, outside corners, posts with nothing at the
 * top, and a landing with nothing to do but stumble.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Physics } from '../physics/Physics';
import { createHeadlessGame, type HeadlessGame } from './testkit/headless';
import { MOVE } from './tuning';

/** Every face stands at z = FACE and is met running down -Z, unless a lane says otherwise. */
const FACE = -10;
const LANE = {
  window: 0, header: 20, balcony: 40, ceiling: 60, rail: 80, crates: 100, open: 120, low: 140, pane: 160,
  thin: 200, lamp: 210, roofed: 220, fat: 230, bollard: 240, hop: 250, pvpost: 270,
  trim: 400, doors: 430, corner: 460, inner: 490, plain: 520, sill: 550,
} as const;

function build(physics: Physics): void {
  const span = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
    physics.addStaticBox(new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), new THREE.Vector3((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2), null, 'concrete');
  span(-50, -1, -120, 700, 0, 60);

  // The Office's ground floor window from outside: a pane set 0.28 m back in the wall from the floor to 2.9 m, a header over
  // it flush with the wall, then wall. A climb up the pane has the header right over the head.
  const x = LANE.window;
  span(x - 4, 0, FACE - 0.6, x - 1.5, 9, FACE);
  span(x + 1.5, 0, FACE - 0.6, x + 4, 9, FACE);
  span(x - 1.5, 2.9, FACE - 0.6, x + 1.5, 9, FACE);
  span(x - 1.5, 0, FACE - 0.32, x + 1.5, 2.9, FACE - 0.28);

  // Bare wall with a 0.3 m deep string course across it at 3 m.
  span(LANE.header - 4, 0, FACE - 1, LANE.header + 4, 9, FACE);
  span(LANE.header - 4, 3, FACE, LANE.header + 4, 3.3, FACE + 0.3);
  // A balcony 0.7 m deep at 3.4 m, a real ceiling 4 m deep at 3 m.
  span(LANE.balcony - 4, 0, FACE - 1, LANE.balcony + 4, 9, FACE);
  span(LANE.balcony - 4, 3.4, FACE, LANE.balcony + 4, 3.6, FACE + 0.7);
  span(LANE.ceiling - 4, 0, FACE - 1, LANE.ceiling + 4, 9, FACE);
  span(LANE.ceiling - 4, 3, FACE, LANE.ceiling + 4, 3.2, FACE + 4);

  // Things that are not walls: a railing post and rail, a 0.4 m cabinet 2.6 m tall, a stack of crates set back up it.
  span(LANE.rail - 3, 0.9, FACE - 0.05, LANE.rail + 3, 1, FACE);
  span(LANE.rail - 3, 2.3, FACE - 0.05, LANE.rail + 3, 2.4, FACE);
  span(LANE.crates - 1, 0, FACE - 1, LANE.crates + 1, 1.3, FACE);
  span(LANE.crates - 0.2, 1.3, FACE - 0.9, LANE.crates + 0.2, 4.5, FACE - 0.4);

  // A doorway through a wall, 2.2 m to its header; a ledge at 1.4 m under a ceiling 1.3 m over it; a 4 cm pane 1.6 m tall.
  span(LANE.open - 4, 1.2, FACE - 0.4, LANE.open - 1, 5, FACE);
  span(LANE.open - 4, 2.2, FACE - 0.4, LANE.open + 4, 5, FACE);
  span(LANE.low - 3, 0, FACE - 5, LANE.low + 3, 1.4, FACE);
  span(LANE.low - 3, 2.7, FACE - 5, LANE.low + 3, 3, FACE + 5);
  span(LANE.pane - 3, 0, FACE - 0.04, LANE.pane + 3, 2.2, FACE);

  // Posts, all 5 m tall round (x, -10): a 0.2 m pole; one with a lamp's head 0.9 m across on top; one with a roof 0.8 m over
  // it; a 0.8 m pillar; a bollard a metre high; two poles 7 m apart.
  const post = (px: number, w: number, h: number, z = -10) => span(px - w / 2, 0, z - w / 2, px + w / 2, h, z + w / 2);
  post(LANE.thin, 0.2, 5);
  post(LANE.lamp, 0.2, 5);
  span(LANE.lamp - 0.45, 5, -10.45, LANE.lamp + 0.45, 5.25, -9.55);
  post(LANE.roofed, 0.2, 5);
  span(LANE.roofed - 3, 5.8, -13, LANE.roofed + 3, 6, -7);
  post(LANE.fat, 0.8, 5);
  post(LANE.bollard, 0.3, 1);
  post(LANE.hop, 0.3, 3);
  post(LANE.hop, 0.3, 3, -17);

  // Walls to run along, faces at x = lane + 1, looked at from the left: trim, doors, an outside corner, an inside one.
  const wall = (lx: number, z0: number, z1: number) => span(lx + 1, 0, z1, lx + 2, 8, z0);
  wall(LANE.trim, 5, -60);
  span(LANE.trim + 0.85, 0, -20.3, LANE.trim + 1, 8, -20); // a pilaster 15 cm proud of the wall
  span(LANE.trim + 0.7, 2.6, -28.6, LANE.trim + 1, 2.9, -28); // a sign's bracket at head height
  span(LANE.trim + 0.8, 0, -36.2, LANE.trim + 1, 8, -36); // a drainpipe
  span(LANE.doors + 1, 0, -14, LANE.doors + 2, 8, 5);
  span(LANE.doors + 1, 0, -40, LANE.doors + 2, 8, -16.2);
  span(LANE.doors + 1.28, 0, -16.2, LANE.doors + 1.32, 8, -14); // glass set back in the doorway: the hands meet it, not a wall
  span(LANE.corner + 1, 0, -20, LANE.corner + 20, 8, 5);
  wall(LANE.inner, 5, -40);
  span(LANE.inner - 20, 0, -41, LANE.inner + 2, 8, -40);
  wall(LANE.plain, 5, -80);
  wall(LANE.sill, 5, -60);
  span(LANE.sill + 0.6, 0, -40, LANE.sill + 1, 1.15, -20); // a plinth along the foot of it, starting half way
  span(LANE.sill + 0.2, 1.1, -11.6, LANE.sill + 1, 1.3, -11); // a duct out of it, at the height of a run's feet
}

let game: HeadlessGame;
const seen = { rolls: [] as { impact: number; speed: number }[], slides: 0, slams: 0, lips: 0, corners: 0, landings: [] as boolean[], perches: 0 };
const occupied: number[] = [];

beforeAll(async () => {
  game = await createHeadlessGame(build);
  (game.ctx as unknown as { weapons: unknown }).weapons = { occupy: (s: number) => { occupied.push(s); } };
  const { events } = game.ctx;
  events.on('player:roll', e => { seen.rolls.push(e); });
  events.on('player:slide', e => { if (e.active) seen.slides++; });
  events.on('player:slam', () => { seen.slams++; });
  events.on('player:lip', () => { seen.lips++; });
  events.on('player:wallcorner', () => { seen.corners++; });
  events.on('player:landed', e => { seen.landings.push(e.roll === true); });
  events.on('player:perch', e => { if (e.active) seen.perches++; });
});

const DT = 1 / 120;
const step = (n = 1) => { for (let i = 0; i < n; i++) game.frame(DT); };
const until = (test: () => boolean, seconds = 3) => {
  for (let t = 0; t < seconds && !test(); t += DT) step();
  return test();
};
type Key = 'forward' | 'back' | 'left' | 'right' | 'jump' | 'dash' | 'slide';
const hold = (a: Key, down = true) => game.input.simulate(a, down);
const tap = (a: Key, frames = 6) => { hold(a); step(frames); hold(a, false); };
const p = () => game.player;

/** Stands at (x, z) looking along `yaw`, with nothing pressed. */
function stand(x: number, z: number, yaw = 0, y = 0, pitch = 0): void {
  for (const a of ['forward', 'back', 'left', 'right', 'jump', 'dash', 'slide'] as const) hold(a, false);
  game.input.consumeLook();
  p().reset();
  p().teleport(new THREE.Vector3(x, y + 0.02, z), yaw);
  p().pitch = pitch;
  step(8);
  seen.rolls.length = seen.landings.length = occupied.length = 0;
  seen.slides = seen.slams = seen.lips = seen.corners = seen.perches = 0;
}

/** Runs at the face and jumps `from` metres short of it. */
function jumpAt(x: number, from = 1.6): void {
  stand(x, FACE + 5);
  hold('forward');
  until(() => p().position.z < FACE + from);
  tap('jump', 1);
}

describe('climbing over a lip', () => {
  it.each([['a window\'s header', LANE.window, 2.9], ['a string course', LANE.header, 3.3], ['a balcony', LANE.balcony, 3.6]] as const)('goes up past %s without stopping under it', (_, x, over) => {
    jumpAt(x);
    expect(until(() => p().climbing, 1)).toBe(true);
    let stuck = 0, worst = 0;
    until(() => {
      // Upward speed lost while the pull still has somewhere to go is a head against something.
      stuck = p().climbing && p().velocity.y < 1 ? stuck + 1 : 0;
      worst = Math.max(worst, stuck);
      expect(p().isPenetrating()).toBe(false);
      return p().clinging || p().hanging || p().mantling || p().grounded;
    }, 1.5);
    expect(worst * DT).toBeLessThan(0.05);
    expect(seen.lips).toBeGreaterThan(0);
    // Head and shoulders over the lip, on the face above it.
    expect(p().position.y + MOVE.standHeight).toBeGreaterThan(over + 0.3);
  });

  it('moves the eye round it smoothly: never more than 9 cm sideways in a 120 Hz frame', () => {
    jumpAt(LANE.balcony);
    until(() => p().climbing, 1);
    let z = p().eye.z, most = 0;
    until(() => {
      most = Math.max(most, Math.abs(p().eye.z - z));
      z = p().eye.z;
      return !p().climbing;
    }, 1.5);
    expect(most).toBeLessThan(0.09);
  });

  it('holds on under a real ceiling instead of pushing at it', () => {
    jumpAt(LANE.ceiling);
    until(() => p().climbing, 1);
    expect(until(() => p().clinging, 0.35)).toBe(true);
    expect(seen.lips).toBe(0);
  });

  it('in the air, a head that would clip an edge by a hand\'s width goes past it with the jump whole', () => {
    // Standing under the string course's front edge, close in to the wall: up, with no keys.
    stand(LANE.header, FACE + 0.55);
    tap('jump', 1);
    until(() => p().velocity.y > 5, 0.1);
    let top = 0;
    until(() => { top = Math.max(top, p().position.y); return p().grounded; }, 1.5);
    expect(top).toBeGreaterThan(MOVE.jumpSpeed ** 2 / (2 * MOVE.gravity) - 0.15);
  });
});

describe('what is a wall', () => {
  it('does not climb a railing, or a cabinet narrower than a body', () => {
    for (const x of [LANE.rail, LANE.crates]) {
      jumpAt(x, 1.2);
      let climbed = false;
      until(() => { climbed ||= p().climbing; return p().grounded && p().airTime === 0 && p().position.z < FACE + 2; }, 1.2);
      expect(climbed, `lane ${x}`).toBe(false);
    }
  });

  it('needs a jump at it: falling against a wall with W held only falls', () => {
    stand(LANE.plain - 0.2, -10, -Math.PI / 2, 6);
    hold('forward');
    let climbed = false;
    until(() => { climbed ||= p().climbing || p().clinging; return p().grounded; }, 2);
    expect(climbed).toBe(false);
  });

  it('has no dead angle: every approach from along the wall to square on either runs it or climbs it', () => {
    const lost: number[] = [];
    for (let deg = 14; deg <= 90; deg += 4) {
      const a = (deg * Math.PI) / 180;
      // The wall is to the right (+X). Yaw 0 runs along it, -90 degrees looks straight at it.
      stand(LANE.plain + 0.5 - Math.sin(a) * 5.2, -10 + Math.cos(a) * 5.2, -a);
      hold('forward');
      step(20);
      tap('jump', 1);
      if (!until(() => p().wallRunning || p().climbing, 0.55)) lost.push(deg);
    }
    expect(lost).toEqual([]);
  });
});

describe('through a gap', () => {
  it('tucks under a doorway\'s header at speed and stands up past it', () => {
    stand(LANE.open, FACE + 5);
    hold('forward');
    until(() => p().position.z < FACE + 2.2);
    tap('jump', 1);
    let slowest = 99;
    until(() => { if (p().position.z < FACE + 0.5) slowest = Math.min(slowest, p().speed); return p().position.z < FACE - 1.5; }, 1);
    expect(slowest).toBeGreaterThan(12);
    until(() => p().grounded && !p().crouched, 1);
    expect(p().crouched).toBe(false);
  });

  it('climbs in tucked where only a crouched body fits', () => {
    jumpAt(LANE.low);
    expect(until(() => p().mantling, 1)).toBe(true);
    until(() => p().position.z < FACE - 0.6, 1.5);
    expect(p().crouched).toBe(true);
    expect(p().position.y).toBeGreaterThan(1.35);
    expect(p().isPenetrating()).toBe(false);
  });

  it('gets its hands on the top of a 4 cm pane', () => {
    jumpAt(LANE.pane);
    expect(until(() => p().mantling, 1)).toBe(true);
    expect(until(() => p().position.z < FACE - 0.5, 1.5)).toBe(true);
  });
});

/** On to the wall to the right of a lane at a run. */
function runWall(x: number, z = 2): void {
  stand(x - 0.1, z);
  hold('forward');
  step(24);
  p().yaw = -0.35;
  tap('jump', 1);
  expect(until(() => p().wallRunning, 0.8), 'on the wall').toBe(true);
  p().yaw = -0.2;
}

describe('a wall run', () => {
  it('goes past a pilaster, a bracket at head height and a drainpipe without losing speed', () => {
    for (const [from, past] of [[-14, -21.5], [-22, -30], [-30, -37.5]] as const) {
      runWall(LANE.trim, from + 3);
      let slowest = 99;
      const got = until(() => { slowest = Math.min(slowest, p().speed); expect(p().isPenetrating()).toBe(false); return p().position.z < past || !p().wallRunning; }, 2);
      expect(got && p().wallRunning, `past ${past}, at ${p().position.z.toFixed(1)}`).toBe(true);
      expect(slowest).toBeGreaterThan(12);
    }
  });

  it('skips off a duct under its feet instead of landing on it', () => {
    for (const from of [-0.5, -1, -1.5, -2, -2.5]) {
      runWall(LANE.sill, from);
      until(() => p().position.z < -14 || !p().wallRunning, 1.5);
      expect(p().position.z, `from ${from}`).toBeLessThan(-13.9);
      expect(p().speed).toBeGreaterThan(12);
    }
  });

  it('steps up onto a plinth along its foot', () => {
    runWall(LANE.sill, -12);
    until(() => p().position.z < -22 || !p().wallRunning, 1.5);
    expect(p().position.z).toBeLessThan(-21.9);
    expect(p().speed).toBeGreaterThan(12);
  });

  it('carries on across a doorway with glass set back in it, on the same line', () => {
    runWall(LANE.doors, -6);
    let out = -9, in_ = 9;
    until(() => {
      if (p().wallRunning) { out = Math.max(out, p().position.x); in_ = Math.min(in_, p().position.x - LANE.doors); }
      return p().position.z < -18 || !p().wallRunning;
    }, 2);
    expect(p().wallRunning).toBe(true);
    expect(p().position.z).toBeLessThan(-17.9);
    // Never drawn into the recess: the body stays a skin off the plane of the wall.
    expect(out).toBeLessThan(LANE.doors + 1 - MOVE.radius + 0.02);
  });

  it('goes round an outside corner with the strafe key held into the wall, the view after it, and leaves it straight without', () => {
    runWall(LANE.corner, -8);
    hold('right');
    const yaw = p().yaw;
    expect(until(() => seen.corners > 0, 1.5)).toBe(true);
    step(40);
    expect(p().wallRunning).toBe(true);
    expect(p().velocity.x).toBeGreaterThan(12);
    expect(Math.abs(p().velocity.z)).toBeLessThan(0.5);
    expect(p().yaw - yaw).toBeCloseTo(-Math.PI / 2, 1);
    expect(p().isPenetrating()).toBe(false);

    runWall(LANE.corner, -8);
    until(() => !p().wallRunning, 2);
    step(12);
    expect(seen.corners).toBe(0);
    expect(p().velocity.z).toBeLessThan(-12);
  });

  it('in an inside corner goes on along the next wall with the strafe key, and up it with W alone', () => {
    runWall(LANE.inner, -26);
    hold('right');
    until(() => p().velocity.x < -8 || !p().wallRunning, 2);
    expect(p().wallRunning).toBe(true);
    expect(p().speed).toBeGreaterThan(12.4);

    runWall(LANE.inner, -26);
    p().yaw = 0;
    expect(until(() => p().climbing, 2)).toBe(true);
  });

  it('goes up the wall looking up, down it looking down, and level looking about level', () => {
    const rise = (pitch: number) => {
      runWall(LANE.plain, 2);
      p().pitch = pitch;
      const y = p().position.y;
      until(() => !p().wallRunning, MOVE.wallRunHold - 0.05);
      return p().position.y - y;
    };
    expect(Math.abs(rise(0))).toBeLessThan(0.35);
    expect(rise(0.7)).toBeGreaterThan(2);
    expect(rise(0.7)).toBeLessThan(3.6);
    expect(rise(-0.15)).toBeGreaterThan(-0.35);
  });

  it('turns into one climb of the same wall when looked into, and only one', () => {
    runWall(LANE.plain, 2);
    step(20);
    p().yaw = -Math.PI / 2;
    expect(until(() => p().climbing, 0.3)).toBe(true);
    until(() => p().clinging, 1);
    hold('forward', false);
    step(4);
    hold('forward');
    tap('jump', 1);
    let again = false;
    until(() => { again ||= p().climbing; return p().grounded; }, 2);
    expect(again).toBe(false);
  });
});

describe('nothing taken for a touch', () => {
  it('skims a wall in the air at a slant without losing speed to it, and gains none from leaning on it', () => {
    // 25 degrees into the wall, W only, with the wall run held off: nothing to do but slide by.
    stand(LANE.plain - 1.5, 0, -0.44, 6);
    p().push(new THREE.Vector3(5.3, 9, -11.3));
    (p() as unknown as { noWallT: number }).noWallT = 9;
    hold('forward');
    until(() => p().position.x > LANE.plain + 0.3, 1);
    const speed = p().speed;
    step(30);
    expect(p().speed).toBeGreaterThan(speed - 0.6);
    // Leaning on it is worth no more than running at it was: never past what the keys ask for along the wall.
    expect(p().speed).toBeLessThan(MOVE.airWishSpeed / 0.86);
  });

  it('leans the view into a wall on the way to it, and stays level by one that will not be run', () => {
    runWall(LANE.plain, 2);
    stand(LANE.plain - 1.6, 2);
    hold('forward');
    step(24);
    p().yaw = -0.4;
    tap('jump', 1);
    let soon = 0;
    until(() => { soon ||= p().wallSoon; return p().wallRunning; }, 0.8);
    expect(soon).toBe(1);
    stand(LANE.plain - 3, 2);
    hold('forward');
    step(24);
    tap('jump', 1);
    until(() => { expect(p().wallSoon).toBe(0); return p().grounded; }, 1);
  });
});

describe('landing roll', () => {
  /** Runs along the flat, jumps, and taps the slide key `before` seconds ahead of the landing (negative is after it). */
  function rollFrom(y: number, before: number, held = 0.08): void {
    stand(-20, 40, 0, y);
    hold('forward');
    if (y === 0) {
      step(40);
      tap('jump', 1);
    }
    if (before >= 0) {
      until(() => p().velocity.y < 0 && p().position.y + p().velocity.y * before - 16 * before * before <= 0.02, 3);
    } else {
      until(() => p().grounded && p().airTime === 0 && seen.landings.length > 0, 3);
      step(Math.round(-before / DT));
    }
    hold('slide');
    step(Math.round(held / DT));
    hold('slide', false);
  }

  it('a tap just before the feet land rolls, keeps every bit of speed and adds a little', () => {
    rollFrom(0, 0.15);
    expect(until(() => p().rolling, 0.3)).toBe(true);
    expect(p().state).toBe('roll');
    expect(seen.rolls).toHaveLength(1);
    expect(seen.landings).toEqual([true]);
    expect(p().speed).toBeGreaterThan(MOVE.runSpeed + 1.5);
    expect(seen.slams).toBe(0);
    expect(p().crouched).toBe(true);
    const z = p().position.z;
    until(() => !p().rolling, 1);
    expect(z - p().position.z).toBeGreaterThan(5.5);
    // Up and running, still faster than a run, and fading into one instead of being cut to it.
    step(12);
    expect(p().speed).toBeGreaterThan(MOVE.runSpeed + 0.5);
    step(90);
    expect(p().speed).toBeCloseTo(MOVE.runSpeed, 1);
    expect(p().crouched).toBe(false);
  });

  it('forgives a tap just after the landing, and not one well after', () => {
    rollFrom(0, -0.1);
    expect(until(() => p().rolling, 0.1)).toBe(true);
    rollFrom(0, -0.4);
    expect(until(() => p().rolling, 0.3)).toBe(false);
  });

  it('held, the key is the slide it always was', () => {
    rollFrom(0, 0.1, 0.6);
    expect(seen.rolls).toHaveLength(0);
    expect(seen.slides).toBe(1);
  });

  it('is worth more from high up, where it used to be a slam a moment before the floor', () => {
    rollFrom(0, 0.15);
    until(() => p().rolling, 0.3);
    const low = seen.rolls[0]!.speed;
    rollFrom(9, 0.15);
    expect(until(() => p().rolling, 0.3)).toBe(true);
    expect(seen.slams).toBe(0);
    expect(seen.rolls[0]!.speed).toBeGreaterThan(low + 2);
    expect(seen.rolls[0]!.speed).toBeLessThanOrEqual(MOVE.rollCapHard + 1e-6);
  });

  it('leaves the slam alone: pressed high up it still slams', () => {
    stand(-20, 40, 0, 9);
    tap('slide');
    until(() => p().grounded, 2);
    expect(seen.slams).toBe(1);
    expect(seen.rolls).toHaveLength(0);
  });

  it('flows on: a jump pressed in it comes out of it at its speed, a dash cuts it, the key held slides out of it', () => {
    rollFrom(0, 0.12);
    until(() => p().rolling, 0.3);
    const speed = p().speed;
    tap('jump', 1);
    expect(p().rolling).toBe(true);
    expect(until(() => !p().grounded, 0.4)).toBe(true);
    expect(p().velocity.y).toBeGreaterThan(8);
    expect(p().speed).toBeCloseTo(speed, 1);

    rollFrom(0, 0.12);
    until(() => p().rolling, 0.3);
    step(4);
    tap('dash', 1);
    expect(p().rolling).toBe(false);
    expect(p().dashing).toBe(true);

    rollFrom(0, 0.12);
    until(() => p().rolling, 0.3);
    step(10);
    hold('slide');
    until(() => !p().rolling, 1);
    step(1);
    expect(p().sliding).toBe(true);
  });

  it('takes the hands for as long as it lasts and gives them back', () => {
    rollFrom(0, 0.12);
    until(() => p().rolling, 0.3);
    expect(occupied.at(-1)).toBeGreaterThan(0.4);
    until(() => !p().rolling, 1);
    expect(occupied.at(-1)).toBe(0);
  });

  it('cannot be looped into running away: roll after roll stays under strafing', () => {
    stand(-20, 50);
    hold('forward');
    step(40);
    let top = 0;
    for (let i = 0; i < 6; i++) {
      tap('jump', 1);
      until(() => p().velocity.y < 0 && p().position.y < 0.7, 1);
      tap('slide', 8);
      until(() => p().rolling, 0.3);
      until(() => !p().rolling, 1);
      top = Math.max(top, p().speed);
    }
    expect(top).toBeLessThan(21);
  });

  it('does not roll into a wall it lands in front of', () => {
    stand(LANE.plain + 0.2, -10, -Math.PI / 2, 2.2);
    hold('forward');
    until(() => p().position.y < 0.9, 1);
    tap('slide', 4);
    step(30);
    expect(seen.rolls).toHaveLength(0);
  });
});

describe('the top of a post', () => {
  const climbTo = (x: number) => {
    jumpAt(x, 1.3);
    expect(until(() => p().pipeClimbing, 1), 'on the post').toBe(true);
    return until(() => p().perching, 3);
  };

  it('climbs over onto a 0.2 m pole and stays there with W still held; a fresh step goes off it', () => {
    expect(climbTo(LANE.thin)).toBe(true);
    step(60);
    expect(p().perching).toBe(true);
    expect(p().grounded).toBe(true);
    expect(p().state).toBe('perch');
    expect(p().position.x).toBeCloseTo(LANE.thin, 2);
    expect(p().position.z).toBeCloseTo(-10, 2);
    expect(p().position.y).toBeCloseTo(5.02, 1);
    hold('forward', false);
    step(4);
    hold('forward');
    step(4);
    expect(p().perching).toBe(false);
    expect(p().velocity.z).toBeLessThan(-4);
  });

  it('swings out round a lamp\'s head and up onto it, through nothing', () => {
    jumpAt(LANE.lamp, 1.3);
    until(() => p().pipeClimbing, 1);
    until(() => { expect(p().isPenetrating()).toBe(false); return p().perching; }, 3);
    expect(p().perching).toBe(true);
    expect(p().position.y).toBeCloseTo(5.27, 1);
  });

  it('holds on under a roof: only a ceiling stops it', () => {
    expect(climbTo(LANE.roofed)).toBe(false);
    expect(p().pipeClimbing).toBe(true);
  });

  it('goes up onto a 0.8 m pillar too', () => {
    expect(climbTo(LANE.fat)).toBe(true);
  });

  it('leaps off along the look, with the double jump back, and lands on the next post', () => {
    expect(climbTo(LANE.hop)).toBe(true);
    step(6);
    p().yaw = 0;
    tap('jump', 1);
    expect(p().velocity.y).toBeGreaterThan(8);
    expect(p().velocity.z).toBeLessThan(-12);
    // Come down on the next one, a foot's length off its middle: drawn onto it, and staying.
    hold('forward', false);
    p().teleport(new THREE.Vector3(LANE.hop + 0.2, 4.5, -17.25), 0);
    expect(until(() => p().perching, 1)).toBe(true);
    step(30);
    expect(Math.abs(p().position.z + 17)).toBeLessThan(0.02);
    expect(Math.abs(p().position.x - LANE.hop)).toBeLessThan(0.02);
  });

  it('slides back down it on the slide key, the hands on it at once', () => {
    climbTo(LANE.thin);
    hold('forward', false);
    step(10);
    hold('slide');
    step(3);
    expect(p().pipeClimbing).toBe(true);
    expect(p().isPenetrating()).toBe(false);
    expect(until(() => p().grounded, 2)).toBe(true);
  });

  it('never catches a run over a bollard', () => {
    stand(LANE.bollard, FACE + 6);
    hold('forward');
    until(() => p().position.z < FACE + 3.4, 1);
    tap('jump', 1);
    until(() => p().position.z < FACE - 3, 2);
    expect(seen.perches).toBe(0);
  });

  it('lets go with a push, a kick\'s lunge, a death', () => {
    climbTo(LANE.thin);
    p().push(new THREE.Vector3(0, 4, 5));
    expect(p().perching).toBe(false);
    climbTo(LANE.thin);
    p().kickLunge(0, -1, 20, 0.15);
    expect(p().perching).toBe(false);
    climbTo(LANE.thin);
    p().takeDamage({ amount: 9999, type: 'true', source: 'test' });
    expect(p().perching).toBe(false);
  });
});

describe('round a pole', () => {
  it('builds a spin with A or D held and flings off it along the way round, faster than a plain leap', () => {
    const leap = (spin: number) => {
      jumpAt(LANE.thin, 1.3);
      until(() => p().pipeClimbing, 1);
      hold('forward', false);
      if (spin) hold('right');
      step(spin);
      tap('jump', 1);
      const s = p().speed;
      hold('right', false);
      return s;
    };
    expect(leap(0)).toBeCloseTo(MOVE.pipeJumpSpeed, 0);
    const fast = leap(80);
    expect(fast).toBeGreaterThan(MOVE.pipeJumpSpeed + 5);
    expect(p().isPenetrating()).toBe(false);
  });
});
