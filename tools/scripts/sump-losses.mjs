// Films what The Sump stages, each in a page of its own, as a player who looks round at the noise would see it: the four squad losses,
// the vat glass, and the two boss doors with somebody who turns and runs back out under the closing leaf on the real keys.
//
//   SCENES=rail,stair,fire,blackout,glass,hallDoor,pressDoor,leftOut node tools/shot.mjs --port <yours> --url /credits.txt --wait 0 \
//     --timeout 300 --script tools/scripts/sump-losses.mjs --out tools/out/<you>/x.png
//
// <scene>+lit floods the map with light, to check the poses. Writes <scene>.mp4 and a sheet of frames <scene>.png beside --out. Doors also write what they measured to <scene>.log.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SCENES = {
  rail: ['sump_works', 'receiving_hall'],
  stair: ['sump_works', 'drop_shaft'],
  fire: ['sump_deep', 'flare_line'],
  blackout: ['sump_deep', 'tallow_blackout'],
  glass: ['sump_works', 'vat_breach'],
  hallDoor: ['sump_works', 'receiving_hall'],
  pressDoor: ['sump_deep', 'press_hall'],
  leftOut: ['sump_works', 'receiving_hall'],
};
const WANT = (process.env.SCENES ?? Object.keys(SCENES).join()).split(',');
const SIZE = { width: 1280, height: 720 };

/** In the page: legs and eyes. `window.__walk = [[x, y, z], ...]` walks there with the player's keys, `window.__look = () => point` turns to it. */
async function body(lit) {
  const op = window.__op2, c = op.ctx, P = c.player, V3 = P.position.constructor;
  if (lit) {
    const { HemisphereLight } = await import('/node_modules/three/build/three.module.js').catch(() => ({}));
    let sun = null;
    c.render.scene.traverse(o => { if (o.isHemisphereLight || o.isAmbientLight) sun ??= o; });
    if (!sun && HemisphereLight) c.render.scene.add(sun = new HemisphereLight(0xffffff, 0x888888, 3));
    if (sun) setInterval(() => { sun.visible = true; sun.intensity = 4; }, 30);
  }
  const { Route } = await import('/src/enemies/outpost/routes.ts');
  const route = new Route(), a = new V3(), b = new V3();
  window.V = (x, y, z) => new V3(x, y, z);
  window.__walk = [];
  window.__look = null;
  window.__signals = [];
  window.__said = [];
  const signal = op.campaign.runner.signal.bind(op.campaign.runner);
  op.campaign.runner.signal = s => { window.__signals.push(s); signal(s); };
  const speak = op.campaign.host.speak.bind(op.campaign.host);
  op.campaign.host.speak = (l, done) => { window.__said.push(l.id); speak(l, done); };
  window.shoot = (p, damage) => c.combat.fireRay(P.eye.clone(), a.copy(p).sub(P.eye).normalize().clone(), { source: 'harrow', damage, team: 'player', type: 'bullet', force: 1, tracer: 'bullet' });
  let leg = 1, plan = 0, moving = false;
  const step = () => {
    requestAnimationFrame(step);
    P.health = P.maxHealth = 1e5;
    if (window.__hands) return;
    const to = window.__walk[0], p = P.position;
    if (to) {
      if (Math.hypot(to[0] - p.x, to[2] - p.z) < 1.2 && Math.abs(to[1] - p.y) < 2.5) { window.__walk.shift(); plan = 0; return; }
      if ((plan -= c.time.realDt) <= 0) { plan = 1; leg = 1; (c.enemies.outpost?.routes ?? c.allies?.routes)?.find(a.copy(p).setY(p.y + 0.1), b.set(to[0], to[1] + 0.1, to[2]), route); }
      while (leg < route.count && Math.hypot(route.x[leg] - p.x, route.z[leg] - p.z) < 0.9) leg++;
      const x = leg < route.count ? route.x[leg] : to[0], z = leg < route.count ? route.z[leg] : to[2];
      const turn = Math.atan2(-(x - p.x), -(z - p.z)) - P.yaw;
      P.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * 0.25;
      P.pitch *= 0.8;
      c.input.simulate('forward', true);
      moving = true;
      return;
    }
    if (moving) { c.input.simulate('forward', false); moving = false; }
    const at = window.__look?.();
    if (!at) return;
    a.copy(at).sub(P.eye).normalize();
    const turn = Math.atan2(-a.x, -a.z) - P.yaw;
    P.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * 0.14;
    P.pitch += (Math.asin(a.y) - P.pitch) * 0.14;
  };
  step();
}

const heard = (p, name, timeout = 40000) => p.waitForFunction(s => window.__signals.includes(s), name, { timeout });
const men = p => p.evaluate(() => window.__op2.ctx.allies.allies.filter(a => a.state === 'up').length);

const PLAY = {
  async rail(p, sleep, mark) {
    await p.evaluate(() => {
      const op = window.__op2;
      window.__walk = [[2, 0, 13]];
      window.__look = () => op.sump.misprint?.getOpenWinch() ? op.sump.targets.targets.get(op.sump.misprint.getOpenWinch()).point : V(0, 3, 0);
      const t = setInterval(() => {
        const w = op.sump.misprint?.getOpenWinch(), e = op.ctx.enemies.alive.find(x => x.isBoss);
        if (window.__signals.includes('sump:second_winch_down') || window.__done) return clearInterval(t);
        if (w) window.shoot(op.sump.targets.targets.get(w).point, 160);
        else if (e) window.shoot(e.char.bones[2].getWorldPosition(V(0, 0, 0)), 120);
      }, 130);
    });
    await heard(p, 'sump:second_winch_down', 70000);
    mark();
    await p.evaluate(() => { window.__done = true; window.__look = () => V(-25, 1.4, 3); });
    await sleep(6500);
  },
  async stair(p, sleep, mark) {
    // Onto the top landing, eyes on the head of the stair, as anyone looking for the way down has them.
    await p.evaluate(() => { window.__walk = [[-48, 0, -31.5]]; window.__look = () => V(-54.5, 1, -36.5); });
    mark();
    await p.waitForFunction(() => window.__signals.some(s => /miller_lost/i.test(s)), null, { timeout: 60000 });
    const t0 = Date.now();
    await p.evaluate(() => { const t = performance.now(); window.__walk = [[-51, 0, -36.8]]; window.__look = () => V(-55.5, Math.max(-31, -9 * ((performance.now() - t) / 1000) ** 2), -40); });
    await sleep(Math.max(0, 4500 - (Date.now() - t0)));
  },
  async fire(p, sleep, mark) {
    await p.evaluate(() => { window.__walk = [[-40, 0, 40], [-21, 0, 40]]; });
    await p.waitForFunction(() => window.__op2.sump.spill, null, { timeout: 40000 });
    mark();
    await sleep(500);
    await p.evaluate(() => { window.__walk = []; window.__look = () => V(-37, 1.2, 40); });
    await sleep(12500);
  },
  async blackout(p, sleep, mark) {
    await p.evaluate(() => { window.__walk = [[24, 0, -33], [-3, 0, -33]]; });
    await p.waitForFunction(() => window.__op2.ctx.player.position.x < 2, null, { timeout: 40000 });
    mark();
    await p.evaluate(() => {
      const op = window.__op2;
      window.__look = () => {
        const up = op.ctx.allies.allies[0];
        return op.sump.hoist?.actor?.root.position.clone().setY(op.sump.hoist.actor.root.position.y + 1.2) ?? (up ? up.body.center : V(-20, 1.5, -33));
      };
    });
    await sleep(24000);
  },
  async glass(p, sleep, mark) {
    // The first bank goes as play starts here: straight to the second, then the last.
    mark();
    await p.evaluate(() => { window.__walk = [[25.5, 0, -56]]; window.__look = () => V(16, 2, -56); });
    await sleep(4000);
    await p.evaluate(() => { window.__walk = [[23, 0, -45], [8, 0, -46]]; window.__look = () => V(-3, 2, -56); });
    await sleep(8000);
  },
  /** In through the door, then straight back out while it shuts. Real keys all the way. */
  async door(p, sleep, mark, log, { id, z, out }) {
    const read = () => p.evaluate(d => {
      const op = window.__op2, door = op.campaign.host.doors.doors.get(d), at = op.ctx.player.position;
      return { z: +at.z.toFixed(2), x: +at.x.toFixed(2), open: +door.open.toFixed(2), target: door.target, beat: op.campaign.runner.beat.id, foes: op.ctx.enemies.alive.length, men: op.ctx.allies.allies.map(m => +m.body.position.z.toFixed(1)) };
    }, id);
    const t0 = Date.now();
    const note = async what => { const s = await read(); log.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${what} ${JSON.stringify(s)}`); return s; };
    mark();
    let s = await note('start');
    const outside = r => (r.z - z) * out > 0.8;
    // Facing in. S is back, Shift dashes that way.
    await p.evaluate(yaw => { window.__op2.ctx.player.yaw = yaw; }, out > 0 ? 0 : Math.PI);
    for (let i = 0; i < 100 && s.target === 1; i++) { await p.keyboard.down('KeyW'); await sleep(60); s = await note('walking in'); }
    await p.keyboard.up('KeyW');
    await p.keyboard.down('KeyS');
    await sleep(60);
    await p.keyboard.press('ShiftLeft', { delay: 60 });
    for (let i = 0; i < 40 && !outside(s); i++) { await sleep(60); s = await note('backing out'); }
    await sleep(350);
    await p.keyboard.up('KeyS');
    s = await note(outside(s) ? 'OUTSIDE' : 'never got out');
    for (let i = 0; i < 12; i++) { await sleep(500); s = await note('stood outside'); }
    await p.keyboard.down('KeyW');
    for (let i = 0; i < 60 && (outside(s) || Math.abs(s.z - z) < 3); i++) { await sleep(100); s = await note('back in'); }
    await p.keyboard.up('KeyW');
    for (let i = 0; i < 40 && s.open > 0; i++) { await sleep(500); s = await note('inside'); }
    for (let i = 0; i < 6; i++) { await sleep(500); s = await note('shut'); }
  },
  /** A man of the squad put down outside the hall's shut door: how long until he is with the player, and where he turns up. */
  async leftOut(p, sleep, mark, log) {
    await p.evaluate(() => { window.__walk = [[2, 0, 10]]; });
    await p.waitForFunction(() => { const d = window.__op2.campaign.host.doors.doors.get('hallShutter'); return d.open === 0 && window.__walk.length === 0; }, null, { timeout: 60000 });
    mark();
    log.push(JSON.stringify(await p.evaluate(() => new Promise(done => {
      const { ctx } = window.__op2, P = ctx.player, man = ctx.allies.allies.find(m => m.state === 'up' && m.order === 'follow' && !m.scriptedGoal && !m.detached), e = man.body, seen = [];
      window.__look = () => V(0, 1.5, 0);
      e.position.set(0, e.position.y, 34); e.groundSampleAt.set(0, 34); e.lastProgress.copy(e.position); e.velocity.set(0, 0, 0); man.route.clear();
      const t0 = ctx.time.elapsed, tick = setInterval(() => {
        const s = ctx.time.elapsed - t0, to = e.position.clone().sub(P.position);
        seen.push({ s: +s.toFixed(2), man: e.position.toArray().map(n => +n.toFixed(1)), metres: +to.length().toFixed(1), ahead: +to.normalize().dot(P.forward).toFixed(2), joined: ctx.allies.joined(man) });
        if (s > 6) { clearInterval(tick); done(seen); }
      }, 250);
    }))));
  },
  hallDoor: (p, sleep, mark, log) => PLAY.door(p, sleep, mark, log, { id: 'hallShutter', z: 22, out: 1 }),
  pressDoor: (p, sleep, mark, log) => PLAY.door(p, sleep, mark, log, { id: 'pressBlastDoor', z: -18, out: -1 }),
};

export default async function film(page, { sleep, outDir }) {
  const base = new URL(page.url()).origin, browser = page.context().browser();
  mkdirSync(outDir, { recursive: true });
  const film1 = async name => {
    const scene = name.replace('+lit', ''), [contract, beat] = SCENES[scene];
    const born = Date.now();
    const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir: join(outDir, 'raw'), size: SIZE } });
    const p = await context.newPage();
    const errors = [], log = [];
    p.on('pageerror', e => errors.push(String(e).slice(0, 300)));
    let from = 0, failed = '';
    try {
      await p.goto(`${base}/?contract=${contract}&autostart=1&beat=${beat}`, { waitUntil: 'load', timeout: 90000 });
      await p.waitForFunction(() => window.__op2?.campaign?.runner.beat && window.__op2.sump && window.__op2.game.state === 'playing', null, { timeout: 120000 });
      // The hall's door is already on its way down when play starts, so its walk begins at once.
      if (scene.endsWith('Door')) await p.evaluate(() => { window.__signals = []; window.__said = []; });
      else await p.evaluate(body, scene !== name);
      await PLAY[scene](p, sleep, () => { from = (Date.now() - born) / 1000; }, log);
      log.push(JSON.stringify(await p.evaluate(() => ({ signals: window.__signals, said: window.__said, tags: window.__op2.campaign.runner.describe().tags }))), `men up at the end: ${await men(p)}`);
    } catch (e) {
      failed = String(e).slice(0, 300);
      log.push(failed, JSON.stringify(await p.evaluate(() => ({ s: window.__signals, said: window.__said, at: window.__op2.ctx.player.position, d: window.__op2.campaign.runner.describe() })).catch(() => null)));
    }
    const video = p.video();
    await context.close();
    const raw = await video.path(), mp4 = join(outDir, `${name}.mp4`), long = (Date.now() - born) / 1000;
    const cut = Math.max(0, from - 1.5);
    spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(cut), '-i', raw, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', mp4]);
    const seconds = Math.min(long - cut, scene === 'blackout' ? 26 : 15);
    spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', mp4, '-vf', `fps=${(20 / seconds).toFixed(3)},scale=480:-2,tile=5x4`, '-frames:v', '1', join(outDir, `${name}.png`)]);
    writeFileSync(join(outDir, `${name}.log`), [...log, ...errors].join('\n'));
    return { name, failed, errors: errors.length, mp4 };
  };
  // Four at a time: more, and the frames stall.
  const todo = [...WANT], done = [];
  await Promise.all([0, 1, 2, 3].map(async i => {
    await sleep(i * 1500);
    while (todo.length) done.push(await film1(todo.shift()));
  }));
  return done;
}
