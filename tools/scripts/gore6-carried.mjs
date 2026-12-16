// A moving Range character crosses real finite droplets. No wounds,
// emitters, forces or damage on the receiving character.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { before as setup } from './gore6-sling.mjs';
import * as steady from './lib/steady.mjs';

export async function before(page) {
  if (process.env.FIX_CLOCK) await steady.install(page, { seed: 91 });
  await setup(page);
}

export default async function carried(page, { outDir }) {
  const ready = () => !!window.__lab && window.__op2?.game.state === 'playing';
  if (process.env.FIX_CLOCK) await steady.ready(page, { until: '(' + ready.toString() + ')()', grace: 18 });
  else await page.waitForFunction(ready, null, { timeout: 90000 });
  const { photos, ...data } = await page.evaluate(async o => {
    const { game, ctx } = window.__op2, lab = window.__lab;
    const { time, fx, render: r, gore, player } = ctx;
    const { camera } = r, canvas = r.renderer.domElement, gl = r.renderer.getContext();
    const { Gore6 } = await import('/src/core/gore6.ts');
    const V = player.position.constructor;
    const { liquid } = fx.core, { flights, stock } = liquid.runoff, wet = gore.blood.contacts;
    const tick = time.tick.bind(time), frame = game.frame.bind(game);
    time.tick = game.frame = () => {};
    time.elapsed = time.realElapsed = time.playerElapsed = ctx.viewmodel.a.time = ctx.viewmodel.bloodClock = 3;
    time.frame = 180;
    lab.settings.progression = lab.settings.overlay = r.dynamicResolution.enabled = r.viewScene.visible = false;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    player.teleport(new V(0, 0.06, 9), 0);
    const item = o.live ? o.item : 'lance';
    ctx.weapons.give(item);
    ctx.weapons.switchTo(item);
    ctx.weapons.refillMagazines();
    const step = hz => { tick(1 / hz); frame(true); };
    window.reseed();
    for (let i = 0; i < 45; i++) step(60);
    const first = o.live ? lab.spawner.place('trooper', new V(0, 0, 6.5), 'off') : null;
    const actor = lab.spawner.place(o.who, new V(o.live ? o.rx : 0, 0, o.live ? o.rz : 5.15), o.patrol ? 'patrol' : 'off');
    actor.yaw = 0;
    if (first) first.yaw = 0;
    const aim = () => {
      const p = first.char.bones[o.bone].localToWorld(new V(0.01, o.bone === 4 ? 0.065 : -0.032, 0.045)).sub(player.eye);
      player.yaw = Math.atan2(-p.x, -p.z);
      player.pitch = Math.atan2(p.y, Math.hypot(p.x, p.z));
    };
    for (let i = 0; i < o.warm; i++) { if (first) aim(); step(60); }
    const char = actor.char;
    const chest = new V().setFromMatrixPosition(char.bones[2].matrixWorld);
    const x = chest.x + o.x, z = chest.z;
    fx.clear();
    if (o.wall) ctx.physics.addStaticBox(new V(x, 1, z + 0.52), new V(1.6, 1.1, 0.033), null, 'concrete');
    const origin = new V(x + o.side, o.y, z + o.depth), speed = new V(-o.side, 0, 0.17 - o.depth).multiplyScalar(6);
    speed.y = o.up;
    const photos = [], rows = [], hits = [], calls = [], launches = [], results = [];
    const intercept = wet.walker.intercept.bind(wet.walker), test = gore.raycastCharacter.bind(gore);
    let i = 0, ms = 0, checks = 0, attempt = 0, kind = '';
    gore.raycastCharacter = (c, p, n, limit, ...args) => {
      const h = test(c, p, n, limit, ...args);
      if (kind) {
        checks++;
        if (h) hits.push([i, h.distance, h.bone, h.surface?.part, h.point.toArray(), h.normal.dot(n)]);
      }
      return h;
    };
    wet.walker.intercept = (...args) => {
      const t = performance.now();
      kind = 'contact';
      const b = intercept(...args);
      kind = '';
      if (b) results.push([i, b.d.tri, b.position.toArray(), b.picked, b.remaining, b.host === char, args[0].toArray()]);
      attempt++;
      ms += performance.now() - t;
      return b;
    };
    const original = ctx.camera.update.bind(ctx.camera);
    const view = () => {
      const t = (i - o.at) / o.hz, mix = Math.min(1, Math.max(0, (t - o.pan) / 0.52));
      const ease = mix * mix * (3 - 2 * mix);
      const p = new V().setFromMatrixPosition(char.bones[2].matrixWorld);
      const cx = o.follow ? p.x : x, cz = o.follow ? p.z : z;
      camera.position.set(cx + o.cx, o.cy - o.down * ease, cz + o.cz);
      camera.lookAt(cx + o.dx, o.dy - o.down * ease, cz + o.dz);
      camera.fov = o.fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    };
    if (first) r.viewScene.visible = true;
    else ctx.camera.update = (...a) => { original(...a); view(); };
    ctx.camera.shakeHold = 0;
    window.reseed();
    if (o.audit) {
      const random = Math.random;
      Math.random = () => {
        calls.push(new Error().stack.split('\n').slice(2, 6).map(s => s.replace(/http:.*?\/src\//, '').replace(/\?t=\d+/g, '')).join(' '));
        return random();
      };
    }
    for (; i < o.n; ++i) {
      ms = checks = attempt = 0;
      if (first) {
        if (i <= o.at) aim();
        if (i === o.at || i === o.at + o.hold) ctx.input.simulate('fire', i === o.at);
      } else if (i === o.at) {
        const now = fx.core.bloodNow;
        if (o.sheet) {
          launches.push(liquid.launch(origin, new V(o.nx, o.ny, o.nz).normalize(), 1, 0.51, 'shotgun'));
        } else for (let k = 0; k < o.count; k++) {
          const ink = 0.39 - k * 0.07;
          const p = origin.clone(), v = speed.clone();
          p.y -= 0.037 * k;
          v.x += (k === 1 ? 0.72 : k === 2 ? -0.79 : 0);
          const ok = flights.release(now + k * 0.013, p, v, ink, 0.71 - 0.23 * k, 1.35);
          if (ok) stock.issued += ink;
          launches.push(ok);
        }
      }
      step(o.hz);
      if (first && o.close) {
        const pos = camera.position.clone(), rot = camera.quaternion.clone(), fov = camera.fov;
        view();
        r.viewScene.visible = false;
        r.render();
        camera.position.copy(pos);
        camera.quaternion.copy(rot);
        camera.fov = fov;
        r.viewScene.visible = true;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
      }
      const b = liquid.balance();
      if (!(Math.abs(b.error) < 1e-8)) throw Error('Inventory '+JSON.stringify(b));
      rows.push({ i, checks, attempt, ms, ...b, ...flights.stats, ink: flights.worn,
        center: actor.center.toArray(), hp: actor.health, root: char.root.position.toArray(), random: window.rolls,
        target: first?.health, layers: liquid.stats.launched, sites: char.book?.count,
        drops: flights.slots.filter(f => f.ink).map(f => {
          const p = f.origin.clone();
          if (!f.rider) f.sample(f.checked, p);
          return { p: p.toArray(), tri: f.rider?.d.tri, ink: f.ink, seed: f.seed, resumed: f.visited && !f.rider };
        }) });
      if (o.film || o.views.includes(i)) photos.push([i, canvas.toDataURL('image/webp', 0.98).split(',')[1]]);
    }
    return { o, enabled: Gore6.carried, gl: gl.getError(), quality: r.qualityLevel, origin, speed, chest, launches,
      photos, hits, results, calls: calls.slice(), rows, balance: liquid.balance(), stats: flights.stats };
  }, Object.fromEntries(Object.entries({ n: 117, hz: 60, at: 6, who: 'trooper', warm: 48, patrol: 0, wall: 0, sheet: 0, follow: 0,
    x: 0, y: 1.53, side: 0.42, depth: 1.15, up: 0.62, nx: 0, ny: 0, nz: 1, count: 3,
    cx: -0.8, cy: 1.44, cz: 1.41, dx: 0.04, dy: 1.28, dz: 0.12, fov: 34, pan: 0.5, down: 0.98,
    live: 0, rx: -1.4, rz: 7.22, bone: 4, hold: 1, item: 'harrow', close: 0,
    film: 0, views: '7,15,23,35,47,59,77,96,116', audit: 0 }).map(([k, v]) => {
      const a = process.env[k.toUpperCase()] ?? v;
      return [k, k === 'views' ? String(a).split(',').map(Number) : typeof v === 'string' ? a : Number(a)];
    })));
  for (const [i, photo] of photos) writeFileSync(join(outDir, String(i).padStart(3, '0') + '.webp'), Buffer.from(photo, 'base64'));
  writeFileSync(join(outDir, 'trace.json'), JSON.stringify(data));
  return { enabled: data.enabled, quality: data.quality, gl: data.gl, ...data.stats, hit: data.results.length,
    tests: data.rows.reduce((a, t) => a + t.checks, 0), end: data.balance };
}
