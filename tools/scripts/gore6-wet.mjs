// OP2 Animation Studio trigger and measured in-game stills. No direct
// calls to the transfer solver or decals to produce a print. Use ?wetCase=
// debris or tires on map=range, or door in the Office. Add &wetProof=1
// with tools/shot.mjs for fixed-step traces, &transfer6=0 for comparison.
export async function before(page) {
  await page.addInitScript(() => {
    let seed = 47;
    Math.random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
}

export default async function trigger(page, h) {
  for (let i = 0; i < 560 && !await page.evaluate(() => window.__op2?.game?.state === 'playing'); i++) {
    await page.waitForTimeout(80);
    await h.sleep(64);
  }
  const fixture = await page.evaluate(() => {
    const { ctx, game } = window.__op2, { player, render: r } = ctx;
    const params = new URLSearchParams(location.search);
    const mode = params.get('wetCase') ?? 'debris';
    const proof = params.has('wetProof');
    const v = (x=0,y=0,z=0) => player.position.clone().set(x,y,z);
    const blood = ctx.gore.blood, objects = ctx.world.objects;
    if (window.__lab) {
      window.__lab.settings.overlay = false;
      window.__lab.settings.progression = false;
    }
    r.dynamicResolution.enabled = false;
    r.viewScene.visible = false;
    if (ctx.viewmodel?.torch) ctx.viewmodel.torch.visible = false;
    const canvas = r.renderer.domElement;
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    player.modifiers.invulnerable = true;
    ctx.enemies.reset();
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    if (proof) game.frame = ctx.time.tick = () => {};
    function step(n) {
      for (let i = 0; i < n; i++) { tick(1/60); frame(true); }
    }
    function look(eye, target, fov) {
      const d = target.clone().sub(eye).add(v(0,-1.6));
      player.teleport(eye, Math.atan2(-d.x, -d.z));
      player.pitch = Math.atan2(d.y, Math.hypot(d.x,d.z));
      ctx.camera.setBaseFov(fov);
    }
    let start, observe;
    if (mode === 'tires') {
      look(v(-1.7, 0.06, 10.6), v(0.42, 0.05, 7.25), 57);
      blood.pool(v(-1.38, 0.04, 7.74), 1.75, 0.18);
      blood.pool(v(-1.28, 0.04, 6.32), 1.28, 0.18);
      let vehicle;
      start = () => {
        vehicle = ctx.progression.driveables.spawn('quad', v(-3.22, 0.022, 7.04), Math.PI / 2, { velocity: v(15) });
      };
      observe = () => ({ x: vehicle.phys.position.x, spin: vehicle.phys.wheelSpin, grounded: vehicle.phys.grounded });
    } else if (mode === 'door') {
      const doors = objects.doors;
      const d = doors.doors[Number(params.get('leaf') ?? 0)];
      const c = d.center.clone().add(v(0,-1.25));
      const side = Number(params.get('side') ?? 1);
      const to = (x, y, z) => c.clone().addScaledVector(d.across, x).addScaledVector(d.normal, z).add(v(0,y));
      look(to(-d.width * 0.11, 0.05, 2.1 * side), to(-d.width * 0.23,0.25,0.42 * side), 55);
      blood.pool(to(-0.34 * d.width, 0.02, 0.24 * side), 0.66, 0.22);
      blood.pool(to(0.18 * d.width, 0.02, 0.3 * side), 0.65, 0.22);
      start = () => doors.hostRequest(d.id, 0, d.center, to(0,0.1,-1.3 * side), 1, 'use');
      observe = () => ({ swing: d.swing, width: d.width, pivot: c.toArray() });
    } else {
      look(v(0.46, 0.04, 9.1), v(0.14, 0, 7.32), 52);
      blood.pool(v(-0.63,0.04,7.43), 0.92, 0.2);
      blood.pool(v(-0.41,0.04,6.97), 0.8, 0.2);
      const debris = objects.walls.debris;
      start = () => {
        const q = r.camera.quaternion.clone().identity();
        debris.throw('plywood', v(-1.33, 0.068, 7.44), q, v(0.22,0.054,0.14), v(8.75,-0.22,0.18), 0, 1.4);
        debris.throw('concrete', v(-1.03, 0.093, 6.97), q, v(0.145,0.08,0.125), v(7.8,-0.3,-0.2), 0, 1.1);
      };
      observe = () => ({ pieces: debris.moving.map(s => s.p.toArray()) });
    }
    const stats = () => ({ ...blood.contacts?.motion?.stats, ...observe(), t: ctx.time.elapsed, calls: r.lastCalls,
      marks: r.decals.live('mark'), blood: r.decals.live('blood') });
    window.__wet = { start, step, stats };
    return { mode, proof, enabled: !!blood.contacts?.motion };
  });
  if (!fixture.proof) {
    await h.sleep(480);
    await page.evaluate(() => window.__wet.start());
    return fixture;
  }
  await page.evaluate(() => { window.__wet.step(36); window.__wet.start(); });
  const frames = [];
  const times = fixture.mode === 'tires' ? [8, 21, 38, 72, 108] : fixture.mode === 'door' ? [2, 6, 10, 15, 25] : [4, 8, 13, 20, 36];
  let previous = 0;
  for (const n of times) {
    const sample = await page.evaluate(delta => { window.__wet.step(delta); return window.__wet.stats(); }, n - previous);
    previous = n;
    frames.push({ frame: n, ...sample });
    await h.shot('frame-' + n);
  }
  const last = frames.at(-1);
  const gl = await page.evaluate(() => window.__op2.ctx.render.renderer.getContext().getError());
  const checks = [{ ok: gl === 0, message: 'WebGL', gl }];
  if (fixture.enabled) {
    checks.push({ ok: last.spent > last.carried && last.carried > 0, message: 'bounded exchange' });
    checks.push({ ok: fixture.mode === 'tires' ? last.tracks > 0 && last.wheels > 0 : last.presses > 0 && last.lifts > 0,
      message: 'pickup and return' });
  }
  return { ...fixture, frames, checks };
}
