// Range replay for tools/shot.mjs or Animation Studio. A single ordinary
// burst at the staged Brute. Never add, move or redirect a chip in this probe.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as steady from './lib/steady.mjs';

const frozen = !process.env.OP2_SHEET && process.env.PROFILE !== '1';

export async function before(page) {
  if (frozen) await steady.install(page, { seed: 42 });
  await page.addInitScript(() => {
    window.requestIdleCallback = cb => setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 12 }), 2);
    window.cancelIdleCallback = clearTimeout;
    let state = 42;
    Math.random = () => (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
}

export default async function run(page, { sleep, outDir }) {
  if (frozen) {
    await steady.ready(page, { until: "window.__lab && window.__op2?.game.state === 'playing'" });
    await steady.ready(page, { until: 'window.__op2.ctx.audio.loaded', grace: 2, patience: 10000, timeout: 60000 });
    await steady.frames(page, 90);
  } else for (let i = 0; i < 400; i++) {
    if (await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing' && window.__op2.ctx.audio.loaded)) break;
    await sleep(64);
    await page.waitForTimeout(35);
  }
  const options = {
    distance: Number(process.env.DISTANCE ?? 1.55), seed: Number(process.env.SEED ?? 1190534463),
    model: process.env.MODEL ?? 'smg', hold: Number(process.env.HOLD ?? 7),
    frames: Number(process.env.N ?? 0), aim: process.env.AIM === '1',
    look: process.env.LOOK === '1', stacks: process.env.STACKS === '1',
    lead: Number(process.env.LEAD ?? 18), profile: process.env.PROFILE === '1',
  };
  await page.evaluate(async opt => {
    const { ctx, game } = window.__op2, lab = window.__lab;
    const { player, time, render, viewmodel: rig, fx } = ctx;
    const V = player.eye.constructor, core = fx.core, canvas = render.renderer.domElement;
    const gl = render.renderer.getContext(), { camera } = render;
    const step = game.frame.bind(game), tick = time.tick.bind(time);
    game.frame = time.tick = () => {};
    const frame = () => { tick(1 / 60); step(true); };
    lab.settings.overlay = lab.settings.progression = render.dynamicResolution.enabled = false;
    const hint = document.querySelector('.lab-hint');
    if (hint) hint.style.visibility = 'hidden';
    // Reset the pickup clock as well. It can request a random draw in
    // the middle of the take if the audio warmup ran longer on one page.
    ctx.progression.pickupsManager.clear();
    ctx.progression.pickupsManager.layout();
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    player.modifiers.invulnerable = true;
    player.teleport(new V(0, 0.1, 9), 0);
    player.pitch = -0.11;
    time.elapsed = time.playerElapsed = time.realElapsed = rig.a.time = rig.bloodClock = 1;
    time.frame = 60;
    ctx.camera.shakeHold = 0;
    ctx.weapons.give(opt.model);
    ctx.weapons.switchTo(opt.model);
    ctx.weapons.refillMagazines();
    for (let i = 0; i < 60; i++) frame();
    ctx.fx.clear();
    let state = 89876;
    const random = () => (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
    Math.random = random;
    const actor = lab.spawner.place('brute', new V(0, 0, 9 - opt.distance), 'off');
    actor.yaw = 0;
    actor.thinkAt = actor.barkAt = Infinity;
    const a = actor.char.anim;
    a.time = 7;
    a.seed = 23;
    a.tickCount = 0;
    if (opt.aim) ctx.input.simulate('aim', true);
    for (let i = 0; i < 60 - opt.lead; ++i) frame();
    let n = -opt.lead, casts = 0, faces = 0, draws = 0, inQuery = false, queryDraws = 0;
    const chips = core.chips, deflection = chips.deflection, gear = rig.gearDeflect;
    const log = window.deflectLog = { opt, url: location.search, audio: ctx.audio.loaded,
      frames: [], hits: [], shots: [], contacts: [], sites: [], order: [], profile: [] };
    const sites = new Map();
    Math.random = () => {
      if (inQuery) queryDraws++;
      draws++;
      if (opt.stacks) {
        const site = new Error().stack.split('\n').slice(2, 7).map(s => s.trim().replace(location.origin, '')
          .replace(/@fs\/.*?\/deps\//, 'deps/').replace(/\?.*?:/, ':')).join(' ');
        if (!sites.has(site)) { log.sites.push(site); sites.set(site, sites.size); }
        log.order.push(sites.get(site));
      }
      return random();
    };
    ctx.events.on('enemy:hit', ({ enemy, damage, result }) => {
      if (enemy === actor) log.hits.push({ n, part: damage.surface?.part, region: damage.region,
        point: damage.point.toArray(), dealt: result.dealt, hp: actor.health });
    });
    ctx.events.on('weapon:fired', ev => log.shots.push({ n, dir: ev.dir.toArray() }));
    if (deflection) for (const name of ['watch', 'sync']) {
      const run = deflection[name].bind(deflection);
      deflection[name] = (...args) => {
        inQuery = true;
        try { return run(...args); }
        finally { inQuery = false; }
      };
    }
    let contact;
    if (gear) {
      const cast = gear.cast.bind(gear);
      gear.cast = (ctx, p, q, radius) => {
        const before = gear.hit.budget;
        const u = cast(ctx, p, q, radius);
        faces += before - gear.hit.budget;
        casts++;
        if (u >= 0) {
          const center = p.clone().lerp(q, u);
          contact = { n, u, radius, tested: before - gear.hit.budget, glove: gear.glove, before: p.toArray(), original: q.toArray(),
            center: center.toArray(), pixel: center.project(camera).toArray().slice(0, 2),
            normal: gear.normal.toArray(), travel: gear.motion.toArray() };
          if (opt.profile && !log.profile.length) {
            const budget = gear.hit.budget;
            for (let i = -8; i < 40; ++i) {
              const t = performance.now();
              for (let k = 0; k < 40; ++k) { gear.hit.budget = 4096; cast(ctx, p, q, radius); }
              if (i >= 0) log.profile.push((performance.now() - t) / 40);
            }
            gear.hit.budget = budget;
          }
        }
        return u;
      };
      for (const [kind, ring] of Object.entries(chips.rings)) {
        const mark = ring.markDirty.bind(ring);
        ring.markDirty = slot => {
          mark(slot);
          const o = slot * ring.stride, record = [...ring.data.slice(o, o + ring.stride)];
          const reply = deflection.replies[Math.floor(-record[14]) - 1];
          if (reply && contact) log.contacts.push({ ...contact, kind, slot, record, reply: reply.toArray() });
        };
      }
    }
    window.nextDeflection = save => {
      casts = faces = 0;
      if (n === 0) state = opt.seed;
      if (n === 0 || n === opt.hold) ctx.input.simulate('fire', n === 0);
      if (opt.look && n >= 24 && n < 46) ctx.input.simulateLook(-1, 27);
      frame();
      if (gl.isContextLost() || gl.getError()) throw Error('WebGL at ' + n);
      log.frames.push({ n, state, draws, casts, faces, queryDraws, active: deflection?.active, time: core.now,
        projection: camera.projectionMatrix.elements.slice(0, 6), camera: camera.position.toArray(), look: camera.quaternion.toArray(), player: player.position.toArray(),
        actor: actor.position.toArray(), hp: actor.health, gear: rig.gun.position.toArray(), pose: rig.gun.quaternion.toArray(),
        glove: rig.armL.bones[3].matrixWorld.toArray(), aim: rig.a.aim, clock: rig.a.time, owned: rig.execHands.owns });
      n++;
      if (save) return canvas.toDataURL('image/jpeg', 0.976).split(',')[1];
    };
    if (!opt.frames) game.frame = () => window.nextDeflection(false);
  }, options);
  if (!options.frames) return options;
  const write = process.env.WRITE === '1';
  for (let i = 0; i < options.frames; i++) {
    const jpg = await page.evaluate(save => window.nextDeflection(save), write);
    if (jpg) writeFileSync(join(outDir, 'frame-' + String(i).padStart(3, '0') + '.jpg'), Buffer.from(jpg, 'base64'));
  }
  const data = await page.evaluate(() => window.deflectLog);
  writeFileSync(process.env.DATA ?? join(outDir, 'track.json'), JSON.stringify(data));
  if (!data.hits.length || !data.shots.length || data.frames.at(-1).queryDraws) throw Error('Incomplete deflection replay');
  return { options, audio: data.audio, contacts: data.contacts, draws: data.frames.at(-1).draws,
    shots: data.shots.length, hits: data.hits.length };
}
