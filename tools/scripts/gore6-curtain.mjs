// Range at a fixed game rate. The player take uses normal input. The
// walking take admits one measured sheet and lets the game own the rest.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { before as settings } from './gore6-sling.mjs';
import * as steady from './lib/steady.mjs';

const studio = !!process.env.OP2_ANIM_TRIGGER;
const profile = !!process.env.CURTAIN_PROFILE;
const input = process.env.INPUT === '1';

export async function before(page) {
  if (!studio && !profile) await steady.install(page, { seed: 91 });
  await settings(page);
}

export default async function curtain(page, { outDir, sleep }) {
  const ready = () => !!window.__lab && window.__op2?.game.state === 'playing';
  if (studio) {
    for (let i = 0; i < 500 && !await page.evaluate(ready); ++i) await sleep(32);
    if (!await page.evaluate(ready)) throw Error('Range did not finish loading');
  } else if (!profile) await steady.ready(page, { until: '(' + ready.toString() + ')()', grace: 18 });
  else await page.waitForFunction(ready, null, { timeout: 90000 });

  const { photos, ...data } = await page.evaluate(async opt => {
    const { game, ctx } = window.__op2, lab = window.__lab;
    const { time, fx, render: r, gore, player } = ctx;
    const { camera } = r, canvas = r.renderer.domElement, gl = r.renderer.getContext();
    const { Gore6 } = await import('/src/core/gore6.ts');
    const { liquid } = fx.core, { flights } = liquid.runoff, walker = gore.blood.contacts.walker;
    const V = player.position.constructor, v = (...args) => new V(...args);
    const frame = game.frame.bind(game), tick = time.tick.bind(time);
    // Keep the lead-in identical when recording a high-rate replay.
    const step = (rate = 60) => { tick(1 / rate); frame(true); };
    time.tick = game.frame = () => {};
    time.elapsed = time.realElapsed = time.playerElapsed = ctx.viewmodel.a.time = ctx.viewmodel.bloodClock = 3;
    time.frame = 180;
    lab.settings.progression = lab.settings.overlay = r.dynamicResolution.enabled = r.viewScene.visible = false;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    player.teleport(v(0, 0.06, 9), 0);
    const item = opt.input ? 'harrow' : 'lance';
    ctx.weapons.give(item);
    ctx.weapons.switchTo(item);
    ctx.weapons.refillMagazines();
    window.reseed();
    for (let i = 0; i < 45; ++i) step();
    const first = opt.input && lab.spawner.place('trooper', v(0, 0, 6.5), 'off');
    if (first) first.yaw = 0;
    const actor = lab.spawner.place(opt.who, opt.input ? v(opt.rx, 0, opt.rz) : v(0, 0, 5.15), opt.patrol ? 'patrol' : 'off');
    actor.yaw = 0;
    const { char } = actor;
    const aim = () => {
      const p = first.char.bones[opt.bone].localToWorld(v(0.01, -0.032, 0.045)).sub(player.eye);
      player.yaw = Math.atan2(-p.x, -p.z);
      player.pitch = Math.atan2(p.y, Math.hypot(p.x, p.z));
    };
    for (let i = 0; i < opt.warm; ++i) { if (first) aim(); step(); }
    fx.clear();
    const chest = () => v().setFromMatrixPosition(char.bones[2].matrixWorld);
    const anchor = chest(), photos = [], rows = [], calls = [], hits = [], shots = [];
    const view = () => {
      const t = Math.max(0, Math.min(1, ((i - opt.at) / opt.hz - opt.pan) / 0.65));
      const down = opt.down * t * t * (3 - 2 * t);
      let { x, z } = opt.follow ? chest() : anchor;
      // Slow the dolly to a stop over the floor, with the same camera
      // path in the control where the liquid misses the moving leg.
      const u = opt.stop ? Math.max(0, Math.min(1, (x - anchor.x - 1.18) / 0.92)) : 0;
      const settle = u * u * (3 - 2 * u);
      if (u) x = anchor.x + 1.18 + 0.92 * u * (1 - u / 2);
      z += (anchor.z - z) * settle;
      camera.position.set(x + opt.cx, opt.cy - down + 0.25 * settle, z + opt.cz);
      camera.lookAt(x + opt.dx, opt.dy - down - 0.08 * settle * t, z + opt.dz);
      camera.fov = opt.fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    };
    if (first) r.viewScene.visible = true;
    else {
      const update = ctx.camera.update.bind(ctx.camera);
      ctx.camera.update = (...args) => { update(...args); view(); };
    }
    const sync = liquid.sync.bind(liquid), test = gore.raycastCharacter.bind(gore), land = flights.land.bind(flights);
    const intercept = walker.intercept.bind(walker), landings = [], pixel = new Uint8Array(4);
    let i = 0, checks = 0, cpu = 0, sampling = false, contact = null;
    liquid.sync = now => { const a = performance.now(); sync(now); cpu += performance.now() - a; };
    gore.raycastCharacter = (...a) => {
      const hit = test(...a);
      if (sampling) {
        checks++;
        if (hit) contact = { distance: hit.distance, point: hit.point.toArray(), part: hit.surface?.part, bone: hit.bone };
      }
      return hit;
    };
    walker.intercept = (...a) => {
      sampling = true;
      contact = null;
      const b = intercept(...a);
      sampling = false;
      if (contact) hits.push({ i, ...contact, connected: !!a[5], accepted: !!b, receiver: b?.host === char,
        start: a[1].toArray(), step: a[3], ink: a[4], remaining: b?.remaining, picked: b?.picked, tri: b?.d.tri });
      return b;
    };
    flights.land = (now, s, collider, ink, ...rest) => {
      const worn = flights.slots.some(f => f.visited && f.ink === ink && f.seed === s.beadSeed);
      landings.push({ i, at: s.position.toArray(), ink, seed: s.beadSeed, worn });
      land(now, s, collider, ink, ...rest);
    };
    ctx.camera.shakeHold = 0;
    window.reseed();
    if (opt.audit) {
      const random = Math.random;
      Math.random = () => {
        calls.push(new Error().stack.split('\n').slice(2, 6).map(s => s.replace(/http:.*?\/src\//, '').replace(/\?t=\d+/g, '')).join(' '));
        return random();
      };
    }
    const next = () => {
      const probes = liquid.stats.probes;
      checks = cpu = 0;
      if (first) {
        if (i <= opt.at) aim();
        if (i === opt.at || i === opt.at + 1) ctx.input.simulate('fire', i === opt.at);
      } else if (i === opt.at || (opt.profile && i > opt.at && i % 6 === 0)) {
        const p = chest().add(v(opt.x, 0, opt.z));
        p.y = opt.y;
        if (opt.wall) ctx.physics.addStaticBox(v(p.x - opt.x * 0.32, 1, p.z), v(0.012, 1.1, 0.7), null, 'concrete');
        shots.push({ i, origin: p.toArray(), ok: liquid.launch(p, v(opt.nx, opt.ny, opt.nz).normalize(), 1, opt.size, 'shotgun') });
      }
      const t = performance.now();
      step(i < opt.at ? 60 : opt.hz);
      if (opt.profile) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      const ms = performance.now() - t;
      if (first && opt.close) {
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
      if (!(Math.abs(b.error) < 1e-8)) throw Error('Inventory ' + JSON.stringify(b));
      const sheets = liquid.sheets.filter(s => s.count).map(s => ({
        age: s.age, source: s.source.toArray(),
        tips: s.fingers.slice(0, s.count).map(f => f.free ? null : ({
          p: f.tip.p.toArray(), base: f.root.p.toArray(), ink: f.ink, held: !!f.held, seed: f.seed, pinch: f.pinch,
        })),
      }));
      const drops = flights.slots.filter(f => f.ink && f.visited).map(f => {
        const p = f.origin.clone();
        if (!f.rider) f.sample(f.checked, p);
        return { p: p.toArray(), tri: f.rider?.d.tri, seed: f.seed, ink: f.ink };
      });
      rows.push({ i, checks, cpu, ms, ...b, ...flights.stats, sheets, drops, snags: liquid.stats.snags,
        probes: liquid.stats.probes - probes, strands: liquid.stats.strands, films: liquid.stats.films,
        random: window.rolls, receiver: actor.health, wounds: char.book?.count, target: first?.health,
        center: actor.center.toArray(), chest: chest().toArray(), head: v().setFromMatrixPosition(char.bones[4].matrixWorld).toArray(),
        eye: camera.position.toArray(), rotation: camera.quaternion.toArray() });
      if (!opt.studio && (opt.film || opt.stills.includes(i))) photos.push([i, canvas.toDataURL('image/webp', 0.98).split(',')[1]]);
      ++i;
    };
    if (opt.studio) {
      game.frame = next;
      next();
      return { photos, started: true, enabled: Gore6.curtain };
    }
    while (i < opt.n) next();
    return { opt, enabled: Gore6.curtain, gl: gl.getError(), quality: r.qualityLevel, photos, hits, shots,
      calls: calls.slice(), rows, landings, balance: liquid.balance(), stats: liquid.stats };
  }, { studio, profile, ...Object.fromEntries(Object.entries({
    input: 0, close: 0, who: 'trooper', bone: 1, rx: 0.69, rz: 6.71, patrol: input ? 0 : 1,
    n: 96, hz: 60, at: 6, warm: 48, wall: 0, audit: 0, film: 0, stills: '6,8,10,12,14,17,24,36,60,85',
    x: 0.96, y: 1.16, z: 0.025, nx: 0, ny: 0, nz: -1, size: 0.52, follow: input ? 0 : 1,
    cx: 0.47, cy: 0.79, cz: 1.3, dx: 0.12, dy: 0.80, dz: 0.19, fov: 31, pan: 0.23, down: 0.60, stop: input ? 0 : 1,
  }).map(([k, v]) => {
    const a = process.env[k.toUpperCase()] ?? v;
    return [k, k === 'stills' ? String(a).split(',').map(Number) : typeof v === 'string' ? a : Number(a)];
  })) });
  if (studio) return data;
  for (const [i, photo] of photos) writeFileSync(join(outDir, String(i).padStart(3, '0') + '.webp'), Buffer.from(photo, 'base64'));
  writeFileSync(join(outDir, 'trace.json'), JSON.stringify(data));
  return { enabled: data.enabled, quality: data.quality, gl: data.gl, ...data.stats, catches: data.hits.filter(h => h.accepted), end: data.balance };
}
