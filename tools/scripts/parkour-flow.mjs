// The parkour moves, flown by a pilot on the real Office and the Test Range, for contact sheets and clips.
//
//   PF_DO=window node tools/sheet.mjs --port <yours> --url "/?autostart=1&map=office" --script tools/scripts/parkour-flow.mjs \
//     --frames 24 --every 48 --w 1280 --h 720 --out tools/out/<you>/window.png
//   PF_DO=lamp node tools/clip.mjs --port <yours> --url "/?autostart=1&map=office" --script tools/scripts/parkour-flow.mjs --seconds 5 ...
//
// PF_DO picks the scene, PF_WEAPON the gun (default smg), PF_LOOK an extra pitch added all through (to see hands or boots),
// PF_SKIP seconds of the scene flown before the first frame is taken. The pilot runs inside the game's frame, ahead of the
// player's own update, so the same scene flies the same way at any speed and on a frozen clock.
import * as steady from './lib/steady.mjs';

const scene = process.env.PF_DO ?? 'window';
const opts = { scene, weapon: process.env.PF_WEAPON ?? 'smg', look: Number(process.env.PF_LOOK ?? 0), turn: Number(process.env.PF_TURN ?? 0), x: process.env.PF_X, z: process.env.PF_Z };

function install(opts) {
  const { ctx } = window.__op2;
  const P = ctx.player, input = ctx.input, V = P.position.constructor;
  const K = ['forward', 'back', 'left', 'right', 'jump', 'dash', 'slide', 'fire', 'aim'];
  P.modifiers.invulnerable = true;
  // Nobody to fight: the moves are the subject.
  if (ctx.waves) ctx.waves.update = () => {};
  for (const e of [...(ctx.enemies.all ?? ctx.enemies.list ?? [])]) ctx.enemies.applyDamage?.(e, { amount: 9999, type: 'true', point: e.center, dir: new V(0, 1, 0), force: 0, source: 'test' });
  const hold = (a, on = true) => input.simulate(a, on);
  let now = 0;
  const api = {
    P, V, hold,
    up: () => { for (const k of K) hold(k, false); },
    place(x, y, z, yaw = 0, pitch = 0) { this.up(); P.teleport(new V(x, y + 0.03, z), yaw); P.pitch = pitch + opts.look; },
    face(x, z) { P.yaw = Math.atan2(-(x - P.position.x), -(z - P.position.z)); },
  };
  /** Turns the view to (yaw, pitch) over `t` seconds, eased, whatever else is going on. */
  const aim = { on: false, y0: 0, p0: 0, y1: 0, p1: 0, t: 0, d: 1 };
  api.look = (yaw, pitch, d = 0.3) => Object.assign(aim, { on: true, y0: P.yaw, p0: P.pitch, y1: yaw, p1: pitch + opts.look, t: 0, d });
  const wait = function* (s) { for (const end = now + s; now < end;) yield; };
  const until = function* (test, s = 4) { for (const end = now + s; now < end && !test();) yield; return test(); };
  const tap = function* (a, s = 0.05) { hold(a); yield* wait(s); hold(a, false); };
  Object.assign(api, { wait, until, tap });

  const scenes = {
    /** Up the front of the building at a ground floor window: past its header, the hands and boots on the stone. */
    *window() {
      api.place(-21, 0, 25, 0);
      yield* wait(0.3);
      hold('forward');
      yield* until(() => P.position.z < 19.9);
      yield* tap('jump');
      yield* until(() => P.climbing, 1);
      yield* until(() => P.hanging || P.clinging || P.grounded, 2);
      yield* wait(0.35);
      api.look(0, 0.62, 0.2);
      yield* wait(0.2);
      yield* tap('jump');
      yield* until(() => P.mantling, 2);
      api.look(0, -0.1, 0.3);
      yield* until(() => P.grounded && P.position.y > 8, 2);
      yield* wait(0.4);
    },
    /** A cling, looking left along the wall, down at the boots and back: the hands must stay on the wall. */
    *cling() {
      api.place(-14.5, 0, 24, 0);
      yield* wait(0.3);
      hold('forward');
      yield* until(() => P.position.z < 19.9);
      yield* tap('jump');
      yield* until(() => P.climbing, 1);
      api.look(0.5, 0, 0.25);
      yield* until(() => P.clinging, 1);
      api.look(-0.5, -0.5, 0.35);
      yield* wait(0.5);
      api.look(0, -0.9, 0.3);
      yield* wait(0.6);
    },
    /** A street lamp from the ground to the top of it, a look round, and off along the street. */
    *lamp() {
      api.place(18, 0, 49.5, 0);
      yield* wait(0.3);
      hold('forward');
      yield* until(() => P.position.z < 46.3);
      yield* tap('jump');
      yield* until(() => P.pipeClimbing, 1);
      yield* wait(0.35);
      api.look(0.35, -0.35, 0.4);
      yield* until(() => P.perching, 4);
      hold('forward', false);
      api.look(-0.6, -0.95, 0.45);
      yield* wait(0.8);
      api.look(-Math.PI / 2, 0.02, 0.5);
      yield* wait(0.6);
      yield* tap('jump');
      hold('forward');
      yield* until(() => P.grounded, 2);
    },
    /** Round the lamp and off it. */
    *spin() {
      api.place(18, 0, 49.5, 0);
      yield* wait(0.3);
      hold('forward');
      yield* until(() => P.position.z < 46.3);
      yield* tap('jump');
      yield* until(() => P.pipeClimbing, 1);
      yield* wait(0.3);
      hold('forward', false);
      hold('right');
      yield* wait(1.0);
      yield* tap('jump');
      hold('right', false);
      hold('forward');
      yield* until(() => P.grounded, 2);
    },
    /** Off the canopy and over the shoulder, and on into a run. */
    *roll() {
      api.place(9.5, 3.95, 18.6, Math.PI - 0.55);
      yield* wait(0.3);
      hold('forward');
      yield* until(() => P.position.z > 22.2);
      yield* tap('jump');
      yield* until(() => P.velocity.y < 0 && P.position.y < 0.2 - P.velocity.y * 0.13, 2);
      yield* tap('slide', 0.07);
      yield* until(() => P.rolling, 0.5);
      yield* until(() => !P.rolling, 1);
      yield* wait(0.5);
    },
    /** A car park pillar too fat to close a hand on, seen level and then from above. */
    *pillar() {
      api.place(59, 4.4, 5.5, 0);
      yield* wait(0.3);
      hold('forward');
      yield* until(() => P.position.z < 2);
      yield* tap('jump');
      yield* until(() => P.pipeClimbing, 1);
      yield* wait(0.15);
      hold('forward', false);
      api.look(0.2, -0.7, 0.35);
      yield* wait(0.5);
      hold('right');
      yield* wait(0.6);
      hold('right', false);
      yield* wait(0.3);
    },
    /** On the roof, along the tower's side and round its corner, the strafe key held into the wall. */
    *corner() {
      api.place(-3.5, 8.8, -5.5, 0.2);
      yield* wait(0.3);
      hold('forward');
      yield* wait(0.33);
      yield* tap('jump');
      hold('left');
      yield* until(() => P.wallRunning, 1);
      api.look(0, 0.1, 0.15);
      yield* until(() => !P.wallRunning, 3);
      hold('left', false);
      yield* wait(0.4);
    },
    /** Over the planter's edge at a run, twice. */
    *vault() {
      api.place(Number(opts.x ?? 0), 0, 34, 0);
      yield* wait(0.3);
      hold('forward');
      yield* until(() => P.position.z < Number(opts.z ?? 30));
      yield* tap('jump');
      yield* wait(1);
    },
    /** The sign over the lane between the roofs, a wall run on it looking up a little. */
    *sign() {
      api.place(17, 8.8, -12.9, -Math.PI / 2);
      yield* wait(0.3);
      hold('forward');
      yield* until(() => P.position.x > 26.5);
      yield* tap('jump');
      hold('left');
      yield* until(() => P.wallRunning, 1);
      hold('left', false);
      api.look(-Math.PI / 2 + 0.25, 0.1, 0.2);
      yield* until(() => !P.wallRunning, 2.5);
      yield* wait(0.5);
    },
  };

  const run = function* () { yield* scenes[opts.scene](); window.__pf.done = true; };
  const pilot = run();
  window.__pf = { done: false, go: false, api };
  const update = P.update.bind(P);
  P.update = () => {
    const dt = ctx.time.playerDt;
    if (window.__pf.go && !ctx.time.paused) {
      now += dt;
      if (!window.__pf.done) pilot.next();
      if (aim.on) {
        aim.t = Math.min(1, aim.t + dt / aim.d);
        const k = aim.t * aim.t * (3 - 2 * aim.t);
        P.yaw = aim.y0 + (aim.y1 - aim.y0) * k;
        P.pitch = aim.p0 + (aim.p1 - aim.p0) * k;
        if (aim.t >= 1) aim.on = false;
      }
    }
    update();
  };
  ctx.weapons.switchTo?.(opts.weapon);
}

async function setUp(page, sleep) {
  for (let i = 0; i < 400; i++) {
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing')) break;
    await sleep(250);
  }
  await page.evaluate(install, opts);
  await sleep(1200);
}

/** For sheet.mjs (frozen clock): sets the scene going, and flies PF_SKIP seconds of it before the first frame. */
export default async function (page, h) {
  await setUp(page, ms => h.sleep(ms));
  // clip.mjs starts it with the recording (`during`).
  if (process.env.PF_CLIP) return;
  await page.evaluate(() => { window.__pf.go = true; });
  const skip = Number(process.env.PF_SKIP ?? 0);
  if (skip > 0 && !process.env.PF_CLIP) await h.sleep(skip * 1000);
}

/** For clip.mjs (real time): the scene starts with the recording. */
export async function during(page) {
  await page.evaluate(() => { window.__pf.go = true; });
}
void steady;
