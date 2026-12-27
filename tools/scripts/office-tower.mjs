// The Office's tower, lifts and doors, flown by a pilot in the real game, for contact sheets and clips.
//
//   OT_DO=lift node tools/sheet.mjs --port <yours> --url "/?autostart=1&map=office" --script tools/scripts/office-tower.mjs \
//     --frames 24 --every 160 --w 1280 --h 720 --out tools/out/<you>/lift.png
//   OT_CLIP=1 OT_DO=climb node tools/clip.mjs --port <yours> --url "/?autostart=1&map=office" --script tools/scripts/office-tower.mjs --seconds 24 ...
//
// OT_DO: lift (the taped lift, the hatch, the shaft, out on the first floor) | shaft (the tower's, all the way) | climb (up the
// outside, gondola to roof) | steel | glass (doors shot and kicked) | stairs (up a few floors and through them) | fall (rockets
// until the tower goes, watched from the plaza; OT_LEVEL the floor they hit, OT_FROM=roof to watch from the car park).
// OT_WEAPON the gun (default smg), OT_SKIP seconds flown before the first frame. The pilot runs inside the game's frame, ahead of
// the player's own update, so a scene flies the same way at any speed and on a frozen clock.

const opts = { scene: process.env.OT_DO ?? 'lift', weapon: process.env.OT_WEAPON ?? 'smg', level: Number(process.env.OT_LEVEL ?? 3), from: process.env.OT_FROM ?? 'plaza' };

function install(opts) {
  const { ctx } = window.__op2;
  const P = ctx.player, input = ctx.input, V = P.position.constructor, world = ctx.world, T = n => (n + 1) * 4.4;
  const K = ['forward', 'back', 'left', 'right', 'jump', 'dash', 'slide', 'fire', 'aim', 'interact', 'melee'];
  P.modifiers.invulnerable = true;
  if (ctx.waves) ctx.waves.update = () => {};
  for (const e of [...(ctx.enemies.all ?? ctx.enemies.list ?? [])]) ctx.enemies.applyDamage?.(e, { amount: 9999, type: 'true', point: e.center, dir: new V(0, 1, 0), force: 0, source: 'test' });
  const S = 0, W = Math.PI / 2, E = -Math.PI / 2, N = Math.PI;
  let now = 0;
  const aim = { on: false, t: 0, d: 0.2, y0: 0, y1: 0, p0: 0, p1: 0 };
  const near = (a, b) => b + Math.round((a - b) / (2 * Math.PI)) * 2 * Math.PI;
  const only = (...a) => { for (const k of K) input.simulate(k, a.includes(k)); };
  const look = (yaw, pitch = P.pitch, d = 0.25) => Object.assign(aim, { on: true, t: 0, d, y0: P.yaw, y1: near(P.yaw, yaw), p0: P.pitch, p1: pitch });
  const lookAt = (x, y, z, d = 0.25) => { const dx = x - P.eye.x, dy = y - P.eye.y, dz = z - P.eye.z; look(Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)), d); };
  const place = (x, y, z, yaw = 0, pitch = 0) => { only(); aim.on = false; P.teleport(new V(x, y + 0.03, z), yaw); P.pitch = pitch; };
  const wait = function* (s) { const t = now + s; while (now < t) yield; };
  const until = function* (f, s = 3) { const t = now + s; while (now < t && !f()) yield; return f(); };
  const tap = function* (k, s = 0.05, ...also) { only(k, ...also); yield* wait(s); only(...also); };
  const p = P.position;

  const scenes = {
    *lift() {
      place(4, 0, -7.4, S, 0);
      yield* wait(0.5);
      only('forward'); yield* until(() => p.z < -11.6); only();
      look(S, -0.05); yield* wait(0.5);
      yield* tap('interact'); yield* wait(1.1);
      only('forward'); yield* until(() => p.z < -15.1); only();
      look(S, 0.1, 0.2); yield* wait(0.35);
      lookAt(4.2, 2.55, -15.9, 0.5); yield* wait(0.8);
      yield* tap('interact'); yield* wait(1);
      look(S, 0.6, 0.2); yield* wait(0.2);
      yield* tap('jump', 0.06, 'forward'); yield* until(() => P.grounded && p.y > 2.5, 2.5); only();
      yield* wait(0.3); look(S, 1.2, 0.5); yield* wait(0.9);
      look(N, 0.12, 0.35); yield* wait(0.45);
      yield* tap('jump', 0.06, 'forward'); yield* until(() => P.grounded && p.z > -13, 2.5); yield* wait(0.15); only();
      look(S, 0, 0.5); yield* wait(1.1);
    },
    *shaft() {
      place(-16, T(0) + 2.7, -15.2, E, 0.35);
      const side = () => { const k = Math.round((P.yaw - W) / Math.PI); void k; };
      side();
      look(E, 0.9, 0.01); yield* wait(0.7); look(E, 0.35, 0.2); yield* wait(0.25);
      only('forward'); yield* wait(0.1); yield* tap('jump', 0.06, 'forward');
      for (let k = 0; k < 40 && p.y < 57.4; k++) {
        yield* until(() => P.climbing || P.grounded || P.hanging, 1.2);
        yield* until(() => !P.climbing || p.y > 57.4, 1.2);
        if (p.y > 55.6 && !P.climbing) { look(N, 0.1, 0.05); yield* wait(0.05); }
        yield* tap('jump', 0.06, 'forward');
      }
      yield* until(() => P.grounded, 2); only(); look(N, 0, 0.3); yield* wait(1.4);
    },
    *climb() {
      // Up a pipe, and off the top of it on to the deck beside it (office-tower.test.ts flies the same way).
      const up = function* (yaw, y) {
        look(yaw, 0.45, 0.5); only('forward'); yield* until(() => P.grounded && p.y > y - 0.05, 5);
        if (P.state === 'perch') { only(); look(yaw, -0.15, 0.2); yield* wait(0.3); only('forward'); yield* until(() => P.grounded && P.state !== 'perch', 1.5); }
        only();
      };
      const round = function* (yaw, side, from) {
        const s = Math.sign(-Math.sin(yaw));
        look(yaw + (side === 'right' ? -0.1 : 0.1), 0, 0.3); yield* wait(0.4); only('forward'); yield* until(() => (p.x - from) * s > 0, 2); yield* tap('jump', 0.05, 'forward', side);
        yield* until(() => P.pipeClimbing || (P.grounded && p.z < -6.6), 3.5);
      };
      const pipe = function* (x, y, z) { if (P.pipeClimbing) return; only(); lookAt(x, y, z, 0.3); yield* wait(0.45); yield* tap('jump', 0.06, 'forward'); yield* until(() => P.pipeClimbing, 1.5); };
      place(-17, 8.8, 2.5, S, 0.35); yield* wait(0.9);
      place(-16, 13.05, -4.4, S, 0.6); yield* wait(0.5);
      yield* tap('jump', 0.06, 'forward'); yield* until(() => P.pipeClimbing, 1.5);
      yield* up(W, T(5)); yield* round(W, 'right', -19.5);
      yield* pipe(-28.86, T(5) + 3.2, -10); yield* up(S, T(7));
      // In by the open window, across the refurbishment, and out by the other.
      look(E, 0, 0.3); yield* wait(0.35); yield* tap('jump', 0.06, 'forward'); yield* until(() => P.grounded && p.x > -27.3, 2);
      for (const [x, z] of [[-16.9, -12.4], [-16.8, -9], [-14, -8.8]]) { lookAt(x, T(7) + 1.45, z, 0.16); yield* wait(0.1); only('forward'); yield* until(() => { if (!aim.on) P.yaw = Math.atan2(-(x - p.x), -(z - p.z)); return Math.hypot(p.x - x, p.z - z) < 0.75; }, 3); }
      only(); look(N, 0, 0.2); yield* wait(0.24); only('forward'); yield* until(() => p.z > -7.3, 1); yield* tap('jump', 0.06, 'forward'); yield* until(() => p.z > -5.6, 1.5); only(); yield* until(() => P.grounded, 1.5); yield* wait(0.3);
      lookAt(-16, T(7) + 2.8, -5.14, 0.3); yield* wait(0.35); only('forward'); yield* until(() => p.x < -15.3, 1); yield* tap('jump', 0.06, 'forward'); yield* until(() => P.pipeClimbing, 1.5);
      yield* up(W, T(9)); yield* round(E, 'left', -17.1);
      yield* pipe(-3.14, T(9) + 3.2, -10); yield* up(S, T(10));
      // Along under the blind bay, and straight up its rails.
      look(S, 0.3, 0.3); yield* wait(0.3); only('forward'); yield* until(() => p.z < -14.9, 1.5); only(); look(W, 0.75, 0.3); yield* wait(0.4);
      for (const y of [2.45, 4.65, 6.85, 8.8]) { yield* tap('jump', 0.06, 'forward'); yield* until(() => P.grounded && p.y > T(10) + y - 0.1, 2.5); only(); yield* wait(0.22); }
      only('forward'); yield* wait(0.3); only(); look(E, -0.25, 0.8); yield* wait(1.8);
    },
    *steel() {
      place(-2, 0, 13.6, N, 0); yield* wait(0.5);
      lookAt(-2.6, 1.7, 18, 0.2); yield* wait(0.25); only('fire');
      yield* wait(0.45); lookAt(-1.5, 1.35, 18, 0.35); yield* wait(0.7); only(); yield* wait(0.45);
      only('forward'); yield* until(() => p.z > 16.4, 2); only();
      lookAt(-1.4, 1.2, 18, 0.2); yield* wait(0.25);
      yield* tap('melee'); yield* wait(0.85); yield* tap('melee'); yield* wait(1.6);
    },
    *glass() {
      const doors = world.objects.doors; for (const d of doors.doors) if (d.make === 'glass' && d.center.z > 10) doors.adopt([d.id, 0, -1, -1], true);
      place(5, 0, 12.4, N, 0); yield* wait(0.5);
      for (const [x, y] of [[2.7, 1.6], [4.2, 1.3], [5.9, 1.5], [7.4, 1.6]]) {
        lookAt(x, y, 18, 0.18); yield* wait(0.24);
        for (let i = 0; i < 3; i++) { yield* tap('fire', 0.04); yield* wait(0.2); }
      }
      yield* wait(1);
    },
    *stairs() {
      place(-6, T(0), -8, 0.8, 0); yield* wait(0.5);
      lookAt(-12.5, T(0) + 1.4, -14, 0.4); only('forward'); yield* until(() => p.z < -12.6, 3); only();
      yield* tap('interact'); yield* wait(0.45);
      for (let f = 0; f < opts.level; f++) {
        lookAt(-12.4, T(f) + 1.5, -16.6, 0.15); only('forward'); yield* until(() => p.z < -16.1, 2);
        look(E, 0.25, 0.2); yield* until(() => p.x > -7.2, 3);
        look(N, 0.2, 0.15); yield* until(() => p.z > -15.4, 2);
        look(W, 0.25, 0.2); yield* until(() => p.x < -12.2, 3);
      }
      only(); look(N, 0, 0.2); yield* wait(0.25); yield* tap('interact'); yield* wait(0.45);
      only('forward'); yield* until(() => p.z > -11.8, 2); lookAt(-24, T(opts.level) + 1.2, -9, 0.6); yield* wait(1.3); only(); yield* wait(0.8);
    },
    *fall() {
      if (opts.from === 'roof') place(46, 8.8, 14, 1.15, 0.3); else if (opts.from === 'near') place(16, 8.8, 13, 1.02, 0.42); else place(4, 0, 50, 0.3, 0.42);
      yield* wait(0.8);
      const D = world.objects.destruction, frame = D.getCluster('office').frame, lv = T(opts.level) + 1.6;
      for (let i = 0; i < 60 && !frame.toppled; i++) {
        const x = -28 + (i * 7.3) % 24, side = i % 3, at = new V(side ? x : (i % 2 ? -3.4 : -28.6), lv + (i % 2), side === 1 ? -5.4 : side === 2 ? -18.6 : -6 - (i * 3.1) % 12);
        ctx.combat?.explode?.(at, { kind: 'rocket', team: 'player', source: 'rocket', radius: 8, damage: 220 });
        yield* wait(0.09);
      }
      const t = now; while (now < t + 9) { const k = Math.min(1, (now - t) / 5.5); P.pitch = (opts.from === 'roof' ? 0.3 : 0.42) - 0.26 * k * k; yield; }
    },
  };
  const pilot = (function* () { yield* scenes[opts.scene](); window.__ot.done = true; })();
  window.__ot = { done: false, go: false };
  const update = P.update.bind(P);
  P.update = () => {
    const dt = ctx.time.playerDt;
    if (window.__ot.go && !ctx.time.paused) {
      now += dt;
      if (!window.__ot.done) pilot.next();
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

export default async function (page, h) {
  for (let i = 0; i < 400; i++) {
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.evaluate(install, opts);
  await h.sleep(1200);
  // clip.mjs starts it with the recording (`during`).
  if (process.env.OT_CLIP) return;
  await page.evaluate(() => { window.__ot.go = true; });
  const skip = Number(process.env.OT_SKIP ?? 0);
  if (skip > 0) await h.sleep(skip * 1000);
}

export async function during(page) {
  await page.evaluate(() => { window.__ot.go = true; });
}
