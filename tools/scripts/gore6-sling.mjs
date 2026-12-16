// Range crossing. A staged quad rolls through two pools. The game drives
// pickup, rotation, flight and return. Add slingWall=1 for a concrete
// barrier, slingPlayer=1 for the player view or slingRig=jackal|bastion|moto.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function before(page) {
  await page.addInitScript(() => {
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
    let seed;
    window.reseed = () => { seed = 717; window.rolls = 0; };
    window.reseed();
    Math.random = () => { window.rolls++; return (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296; };
  });
}

export default async function sling(page, { outDir, sleep }) {
  for (let i = 0; i < 540 && !await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing'); i++) {
    await page.waitForTimeout(60);
    await sleep(64);
  }
  const { photos, ...result } = await page.evaluate(async opt => {
    const { ctx, game } = window.__op2;
    const { time, player, physics, render: r, gore, fx } = ctx, { camera } = r;
    const { Gore6 } = await import('/src/core/gore6.ts');
    const v = (x = 0, y = 0, z = 0) => player.position.clone().set(x, y, z);
    const canvas = r.renderer.domElement, gl = r.renderer.getContext(), pixel = new Uint8Array(4);
    const { blood } = gore, { liquid } = fx.core, { flights, pools } = liquid.runoff;
    const frame = game.frame.bind(game), tick = time.tick.bind(time);
    const query = new URLSearchParams(location.search);
    const wall = query.has('slingWall'), play = query.has('slingPlayer');
    const rig = query.get('slingRig') ?? 'quad';
    const [track, axle] = { quad: [0.7, 0.78], jackal: [1.18, 1.58], bastion: [1.48, 2.65], moto: [0, 0.96] }[rig];
    const wide = Math.max(0, track - 0.7);
    const step = () => { tick(1 / 60); frame(true); };
    game.frame = time.tick = () => {};
    time.elapsed = time.playerElapsed = time.realElapsed = 4;
    time.frame = 240;
    window.__lab.settings.overlay = window.__lab.settings.progression = r.dynamicResolution.enabled = false;
    ctx.enemies.reset();
    window.__lab.spawner.clearBodies();
    player.modifiers.invulnerable = true;
    player.teleport(v(-1.7, 0.06, 10.6), -0.55);
    player.pitch = -0.34;
    ctx.camera.setBaseFov(57);
    if (!play) {
      r.viewScene.visible = false;
      if (ctx.viewmodel?.torch) ctx.viewmodel.torch.visible = false;
      for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
      for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    }
    if (!play || wall) {
      const source = await (await fetch('/src/fx/liquid.ts')).text();
      const T = await import(source.match(/from "([^"]*\/three\.js[^"]*)"/)[1]);
      if (!play) {
        const fill = new T.DirectionalLight(0xfff3e3, 1.1);
        fill.position.set(-1, 2, 2);
        r.scene.add(fill);
      }
      if (wall) {
        const m = new T.Mesh(new T.BoxGeometry(8, 1.3, 0.1), r.materials.world('concrete'));
        m.position.set(0.5, 0.65, 5.775);
        m.receiveShadow = true;
        r.scene.add(m);
        physics.addStaticBox(m.position, v(4, 0.65, 0.05), null, 'concrete');
      }
    }
    for (let i = 0; i < 48; i++) step();
    window.reseed();
    blood.pool(v(-1.38, 0.04, 7.04 + track), 1.75, 0.18);
    if (track) blood.pool(v(-1.28, 0.04, 7.02 - track), 1.28, 0.18);
    for (let i = 0; i < 30; i++) step();
    fx.clear();
    if (opt.scale !== 1) time.pushScale('sling-proof', opt.scale, 0, 0, true);
    const start = time.elapsed, orig = ctx.camera.update.bind(ctx.camera);
    if (!play) ctx.camera.update = () => {
      orig();
      const elapsed = time.elapsed - start;
      const u = Math.max(0, Math.min(1, (elapsed - 0.48) / 0.77));
      const settle = u * u * (3 - 2 * u);
      const x = -2.35 + (wall ? 3.02 : 3.87) * (Math.min(0.48, elapsed) + 0.77 * u * (1 - 0.5 * u));
      camera.position.set(x - 0.78, 1.13 + wide * 0.62 - settle * 0.32, 9.96 + wide * 1.9 - settle * (wall ? 2.34 : 0.35));
      if (wall) camera.lookAt(x, 0.58, 7.12 - 1.28 * settle);
      else camera.lookAt(x, 0.47 - 0.44 * settle, 7.85 + 0.55 * settle);
      camera.fov = (wall ? 41 : 44) - 8 * settle;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    };
    const vehicle = ctx.progression.driveables.spawn(rig, v(-2.9 - axle, 0.022, 7.04), Math.PI / 2, { velocity: v(opt.velocity) });
    if (opt.studio) {
      game.frame = frame;
      time.tick = tick;
      return { started: true, enabled: Gore6.sling, photos: [] };
    }
    const drops = [], landings = [], prints = [], samples = [], photos = [], calls = [];
    const drop = liquid.treadDrop.bind(liquid), hit = flights.land.bind(flights), rub = r.decals.rub.bind(r.decals);
    const roll = vehicle.tires.update.bind(vehicle.tires), sync = liquid.sync.bind(liquid);
    const wheels = [...vehicle.model.wheelsFront, ...vehicle.model.wheelsRear].map(w =>
      ({ position: w.position.toArray(), width: w.userData.treadWidth }));
    const films = blood.contacts?.films ?? [];
    let i = 0, cpu = 0, lifted = 0, spent = 0, freed = 0;
    liquid.treadDrop = (p, velocity, ink, seed, age, dose) => {
      const accepted = drop(p, velocity, ink, seed, age, dose);
      if (accepted) freed += ink;
      drops.push({ i, p: p.toArray(), velocity: velocity.toArray(), ink, seed, age, accepted });
      return accepted;
    };
    flights.land = (now, s, c, ink, hops, until) => {
      landings.push({ i, p: s.position.toArray(), n: s.normal.toArray(), seed: s.beadSeed, ink });
      hit(now, s, c, ink, hops, until);
    };
    r.decals.rub = (p, n, axis, length, width, ink, support, broken) => {
      if (!support) prints.push({ i, p: p.toArray(), length, width, ink });
      rub(p, n, axis, length, width, ink, support, broken);
    };
    vehicle.tires.update = (...args) => {
      const before = films.map(f => f.remaining);
      const stats = blood.contacts?.motion?.stats, prev = stats?.spent;
      const a = performance.now();
      roll(...args);
      cpu += performance.now() - a;
      if (!stats) return;
      // Measure the donors separately from the wheel and liquid totals.
      for (let j = 0; j < films.length; j++) lifted += Math.max(0, before[j] - films[j].remaining);
      spent += stats.spent - prev;
    };
    liquid.sync = now => { const a = performance.now(); sync(now); cpu += performance.now() - a; };
    window.reseed();
    if (opt.trace) {
      // The camera's periodic shake sample would otherwise start at a
      // different phase depending on the number of browser startup frames.
      ctx.camera.shakeHold = 0;
      const random = Math.random;
      Math.random = () => {
        calls.push(new Error().stack.split('\n').slice(2, 6)
          .map(s => s.replace(/http:.*?\/src\//, '').replace(/\?t=\d+/g, '')).join(' '));
        return random();
      };
    }
    for (; i < opt.n; i++) {
      const probes = liquid.stats.probes;
      cpu = 0;
      const mark = performance.now();
      step();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      const ms = performance.now() - mark;
      const err = gl.getError();
      if (err || gl.isContextLost()) throw Error('WebGL error ' + err);
      const ink = vehicle.tires.tread?.tires.map(w => w.ink) ?? [];
      const printed = spent - lifted;
      const tireError = lifted * 0.86 - printed - freed - ink.reduce((a, b) => a + b, 0);
      samples.push({ i, time: time.elapsed - start, position: vehicle.phys.position.toArray(), spin: vehicle.phys.wheelSpin,
        ink, lifted, printed, freed, tireError, motion: { ...blood.contacts?.motion?.stats },
        probes: liquid.stats.probes - probes, balance: liquid.balance(), flights: { ...flights.stats },
        pools: pools.stats.formed, fields: pools.stats.fields, runs: liquid.runoff.stats.runs,
        rolls: window.rolls, calls: r.lastCalls, cpu, ms });
      if (opt.film || opt.stills.includes(i)) photos.push([i, canvas.toDataURL('image/webp', 0.98).split(',')[1]]);
    }
    return { opt, rig, wheels, enabled: Gore6.sling, wall, play, quality: r.qualityLevel, drops, landings, prints, samples, photos, calls };
  }, { studio: !!process.env.OP2_ANIM_TRIGGER, film: !!process.env.SLING_FILM, trace: !!process.env.SLING_TRACE,
    stills: (process.env.SLING_STILLS ?? '6,9,12,14,17,20,25,31,38,49,65,80').split(',').map(Number),
    n: Number(process.env.SLING_N ?? 120), scale: Number(process.env.SLING_SCALE ?? 1), velocity: Number(process.env.SLING_SPEED ?? 17) });
  if (result.started) return result;
  for (const [i, data] of photos) writeFileSync(join(outDir, String(i).padStart(3, '0') + '.webp'), Buffer.from(data, 'base64'));
  writeFileSync(join(outDir, 'sling.json'), JSON.stringify(result));
  const last = result.samples.at(-1), accepted = result.drops.filter(d => d.accepted);
  return { launches: accepted.length, landed: result.landings.length, dose: accepted.reduce((a, d) => a + d.ink, 0),
    peak: Math.max(...result.samples.map(s => s.flights.live)), probes: Math.max(...result.samples.map(s => s.probes)),
    maxError: Math.max(...result.samples.map(s => Math.abs(s.balance.error))),
    maxTireError: Math.max(...result.samples.map(s => Math.abs(s.tireError))), last };
}
