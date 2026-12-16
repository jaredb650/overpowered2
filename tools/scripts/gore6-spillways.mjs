// Animation Studio trigger. The range supplies the renderer, liquid clock,
// physics, shared pickup and effects. Issue one flight and move the rig.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transformWithOxc } from 'vite';
import fluid, { before as fluidSettings } from './gore6-fluid.mjs';
import streams, { before as streamSettings } from './gore6-streams.mjs';

export async function before(page) {
  if (process.env.SPILL_REPLAY) await streamSettings(page);
  if (process.env.OP2_FLUID) await fluidSettings(page);
  await page.addInitScript(() => {
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
  // Compare just the four changed runtime modules on the same game.
  if (!process.env.SPILL_BEFORE) return;
  const cwd = fileURLToPath(new URL('../../', import.meta.url));
  for (const name of ['liquidPools', 'poolBed', 'runoff', 'surfaceFlow']) {
    const file = 'src/fx/' + name + '.ts';
    const text = execFileSync('git', ['show', '965aef584:' + file], { cwd, encoding: 'utf8' });
    const { code } = await transformWithOxc(text, file, { target: 'esnext' });
    await page.route('**/' + file + '*', async route => {
      const source = await route.fetch();
      const three = (await source.text()).match(/from "([^"]*\/three\.js[^"]*)"/)?.[1];
      if (!three) throw Error('Missing Three.js binding for ' + file);
      const body = code.replace(/from "([^"]+)"/g, (_, path) =>
        'from "' + (path === 'three' ? three : new URL(path + '.ts', source.url()).pathname) + '"');
      await route.fulfill({ contentType: 'text/javascript', body });
    });
  }
}

export default async function spillways(page, { sleep }) {
  if (process.env.SPILL_REPLAY) return streams(page, { sleep });
  if (process.env.OP2_FLUID) return fluid(page, { sleep });
  if (process.env.SPILL_LOG) await page.exposeFunction('recordSpill', row => {
    appendFileSync(process.env.SPILL_LOG, JSON.stringify(row) + '\n');
  });
  for (let i = 0; i < 320 && !await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing'); i++) {
    await page.waitForTimeout(50);
    await sleep(64);
  }
  await page.evaluate(async () => {
    const { ctx } = window.__op2, { render, player, physics } = ctx;
    const code = await (await fetch('/src/fx/liquid.ts')).text();
    const T = await import(code.match(/from "([^"]*\/three\.js[^"]*)"/)[1]);
    const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
    const canvas = render.renderer.domElement;
    window.__lab.settings.overlay = render.dynamicResolution.enabled = render.viewScene.visible = false;
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    ctx.enemies.reset();
    player.teleport(v(0.63, 0.08, 8.105), 0.69);
    player.pitch = -0.642;
    ctx.camera.setBaseFov(37);

    const pivot = v(0, 1.04, 7.4), normal = v(0, 0, 1), identity = new T.Quaternion();
    const panels = new Map();
    function mesh(geometry, mat, parent = render.scene) {
      const m = new T.Mesh(geometry, render.materials.world(mat));
      parent.add(m);
      return m;
    }
    function plate(name, x, y, w, h, depth, mat) {
      const m = mesh(new T.BoxGeometry(w, h, depth), mat);
      const local = v(x, y, 0);
      m.position.copy(local).add(pivot);
      const c = physics.addStaticBox(m.position, v(w / 2, h / 2, depth / 2), null, 'concrete');
      panels.set(c, name);
      return (q, offset = 0) => {
        m.position.copy(local).applyQuaternion(q).add(pivot);
        m.position.z += offset;
        m.quaternion.copy(q);
        c.setTranslation(m.position);
        c.setRotation(q);
      };
    }
    const plates = [
      plate('first', -0.25, 0, 0.5, 0.08, 0.48, 'concrete'),
      plate('middle', 0.040, 0, 0.08, 0.08, 0.48, 'panel'),
      plate('lip', 0.120, 0, 0.08, 0.08, 0.48, 'paintWhite'),
    ];
    const tray = plate('tray', 0.34, -0.305, 0.58, 0.07, 0.60, 'panel');
    // The stand sits outside the wet areas.
    for (const sign of [-1, 1]) {
      const z = 7.4 + 0.26 * sign;
      mesh(new T.BoxGeometry(0.091, 1.032, 0.04), 'steelDark').position.set(0, 0.516, z);
      const spindle = mesh(new T.CylinderGeometry(0.045, 0.045, 0.044, 32), 'steel');
      spindle.position.set(0, 1.04, z);
      spindle.rotation.x = Math.PI / 2;
      const bolt = mesh(new T.CylinderGeometry(0.019, 0.019, 0.056, 6), 'steelDark');
      bolt.position.copy(spindle.position);
      bolt.rotation.x = Math.PI / 2;
      mesh(new T.BoxGeometry(0.039, 0.061, 1.13), 'steelDark').position.set(0.34 + sign * 0.215, 0.669, 7.29);
    }
    const ease = t => (t = Math.max(0, Math.min(1, t)), t * t * (3 - 2 * t));
    const q = new T.Quaternion();
    const pose = t => {
      const angle = 0.31 * ease((t - 0.72) / 0.8);
      const travel = -0.31 + 0.31 * ease((t - 0.38) / 0.49) + 0.085 * ease((t - 2.25) / 0.7);
      q.setFromAxisAngle(normal, -angle);
      for (const plate of plates) plate(q);
      tray(identity, travel);
      return { angle, travel };
    };
    pose(0);
    window.spillRig = { v, panels, pose };
  });
  await sleep(480);
  return page.evaluate(cost => {
    const { ctx, game } = window.__op2, { fx, physics, render } = ctx, { v, panels, pose } = window.spillRig;
    fx.clear();
    const { core } = fx, start = core.bloodNow, liquid = core.liquid;
    const { pools, flights, stock } = liquid.runoff;
    const sync = liquid.sync, advance = physics.step;
    let issued = false, motion = pose(0), draws = 0, cpu = 0;
    physics.step = function(dt) {
      motion = pose(core.bloodNow - start);
      return advance.call(this, dt);
    };
    liquid.sync = function(now) {
      const t = now - start;
      if (!issued && t >= 0.16) {
        if (!flights.release(start + 0.16, v(-0.036, 1.124, 7.4), v(0, -0.25), 1.53, 0.38, 1.38))
          throw Error('Missed the single source');
        stock.issued += 1.53;
        issued = true;
      }
      if (cost) {
        const mark = performance.now();
        sync.call(this, now);
        cpu += performance.now() - mark;
        return;
      }
      const previous = this.stats.probes, random = Math.random;
      Math.random = () => { draws++; return random(); };
      try { sync.call(this, now); } finally { Math.random = random; }
      const owners = pools.slots.filter(r => r.support.collider).map(r => ({
        plate: panels.get(r.support.collider), dose: r.dose.ink, cells: r.dose.bed?.ink,
        position: r.center.clone().applyQuaternion(r.support.rotation).add(r.support.center).toArray(),
        hops: r.hops,
      }));
      window.recordSpill?.({ ms: Math.round(t * 1000), ...motion, owners, draws, probes: this.stats.probes - previous,
        balance: liquid.balance(), pools: { ...pools.stats }, wall: { ...liquid.runoff.stats }, flights: { ...flights.stats },
        calls: render.lastCalls, gl: render.renderer.getContext().getError() });
    };
    if (!cost) return { start, quality: render.qualityLevel, eye: ctx.player.eye.toArray() };
    // Live shot only. One warm cycle, then three fresh runs at 60 Hz.
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    const gl = render.renderer.getContext(), pixel = new Uint8Array(4), batches = [];
    for (let j = 0; j < 4; j++) {
      fx.clear();
      render.decals.clear();
      issued = false;
      const samples = [];
      for (let i = 0; i < 308; i++) {
        const before = liquid.stats.probes;
        cpu = 0;
        const mark = performance.now();
        tick(1 / 60);
        frame(true);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        samples.push({ ms: performance.now() - mark, cpu, calls: render.lastCalls,
          probes: liquid.stats.probes - before, error: liquid.balance().error });
      }
      if (j) batches.push({ samples, balance: liquid.balance(), pools: { ...pools.stats }, flights: { ...flights.stats } });
    }
    return { batches, quality: render.qualityLevel, gl: gl.getError(), lost: gl.isContextLost() };
  }, !!process.env.SPILL_COST);
}
