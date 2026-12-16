// Animation Studio trigger. Drives measured drops into Rapier scenery.
// Set OP2_FLOW_LOG to an absolute JSONL filename to record the liquid clock.
import { appendFileSync } from 'node:fs';

export async function before(page) {
  await page.addInitScript(() => {
    localStorage.setItem('op2.settings.v1', JSON.stringify({
      quality: Number(new URLSearchParams(location.search).get('flowQuality') ?? 3), autoQuality: false,
    }));
  });
}

export default async function flow(page, { sleep }) {
  if (process.env.OP2_FLOW_LOG) await page.exposeFunction('flowSample', row => {
    appendFileSync(process.env.OP2_FLOW_LOG, JSON.stringify(row) + '\n');
  });
  for (let i = 0; i < 360 && !await page.evaluate(() => window.__lab && window.__op2?.game?.state === 'playing'); ++i) {
    await page.waitForTimeout(60);
    await sleep(64);
  }
  await page.evaluate(async () => {
    const { ctx } = window.__op2, { player, render: r, physics } = ctx;
    const params = new URLSearchParams(location.search);
    // Decals samples poolFlow at construction. Switch only the optional
    // surface solver here to keep the original shader and tracked supply.
    if (params.has('flowReference')) (await import('/src/core/devflags.ts')).DevFlags.poolFlow = false;
    const code = await (await fetch('/src/fx/liquid.ts')).text();
    const T = await import(code.match(/from "([^"]*\/three\.js[^"]*)"/)[1]);
    const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
    if (params.has('flowThermal')) r.post.setGrade('thermal', 0);
    r.dynamicResolution.enabled = false;
    r.viewScene.visible = false;
    window.__lab.settings.overlay = false;
    const canvas = r.renderer.domElement;
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    ctx.enemies.reset();
    if (params.has('flowWalk')) {
      player.teleport(v(1.292, 0.08, 11.90), 0);
      player.pitch = -0.40;
      ctx.camera.setBaseFov(57);
      window.__flowScene = { v, walk: true, y: 0, z: 8.1 };
      return;
    }
    player.teleport(v(0.26, 0.08, 8.41), 0.25);
    player.pitch = -0.759;
    ctx.camera.setBaseFov(46);
    const y = 0.78, z = 7.42;
    function box(x, dy, dz, w, h, d, mat, yaw = 0) {
      const p = v(x, y + dy, z + dz);
      const q = new T.Quaternion().setFromAxisAngle(v(0, 1), yaw);
      const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), r.materials.world(mat));
      mesh.position.copy(p);
      mesh.quaternion.copy(q);
      r.scene.add(mesh);
      physics.addStaticBox(p, v(w / 2, h / 2, d / 2), q, 'concrete');
    }
    box(-0.34, -0.04, -0.095, 0.82, 0.08, 0.74, 'concrete');
    box(0.44, -0.045, -0.095, 0.74, 0.09, 0.74, 'panel');
    box(0, -0.19, 0.31, 1.64, 0.10, 0.40, 'concreteDark');
    box(-0.22, 0.027, -0.020, 0.06, 0.054, 0.164, 'steelDark', -0.29);
    box(-0.27, 0.022, 0.120, 0.26, 0.044, 0.032, 'rust', 0.16);
    box(0.23, 0.021, -0.125, 0.17, 0.042, 0.044, 'steelDark', 0.40);
    window.__flowScene = { v, y, z };
  });
  await sleep(480);
  return page.evaluate(() => {
    const { ctx } = window.__op2, { fx, render: r } = ctx;
    const { v, y, z, walk } = window.__flowScene;
    fx.clear();
    const { core } = fx, start = core.bloodNow, liquid = core.liquid;
    const { pools, flights, stock } = liquid.runoff;
    const sync = liquid.sync;
    // Time, X, Z, quantity in the same units used for wet pickup.
    const drops = walk ? [] : [
      [0.06, -0.310, -0.032, 0.94], [0.28, -0.346, 0.007, 0.63],
      [0.48, -0.280, -0.109, 0.58], [0.70, -0.126, -0.083, 0.64],
      [0.82, 0.016, -0.012, 0.83], [1.05, 0.030, -0.022, 0.67],
      [1.28, 0.041, 0.062, 0.52], [1.45, 0.290, 0.158, 0.75],
      [1.65, 0.324, 0.205, 0.63], [1.78, 0.285, 0.236, 0.73],
    ];
    let index = 0, thrown = false, peak = 0, error = 0, next = 0, forward = false;
    if (walk) {
      liquid.launch(v(-0.1, 0.64, z), v(0, 1, 0), 0.91, 0.50, 'bullet');
      liquid.launch(v(0.12, 0.46, z + 0.13), v(0, 1, 0), 0.91, 0.50, 'bullet');
    }
    liquid.sync = function(now) {
      const seconds = now - start;
      const previous = this.stats.probes;
      while (index < drops.length && drops[index][0] <= seconds) {
        const [at, x, dz, ink] = drops[index++];
        if (!flights.release(start + at, v(x, y + 0.039, z + dz), v(0, -0.3), ink, index * 0.618 % 1, 1.38))
          throw Error('Missed source admission');
        stock.issued += ink;
      }
      const debris = ctx.world.objects.walls.debris;
      if (walk) {
        const move = seconds >= 1.91 && seconds < 2.28;
        if (move !== forward) ctx.input.simulate('forward', forward = move);
        ctx.player.pitch = Math.atan2(-1.62, Math.max(0.14, ctx.player.position.z - z));
      } else if (seconds >= 2.47 && !thrown) {
        const q = r.camera.quaternion.clone().identity();
        debris.throw('plywood', v(0.77, y + 0.047, z + 0.117), q, v(0.089, 0.042, 0.055), v(-5.4, -0.12, 0.04), 0, 1.2);
        thrown = true;
      }
      sync.call(this, now);
      peak = Math.max(peak, this.stats.probes - previous);
      const balance = this.balance();
      error = Math.max(error, Math.abs(balance.error));
      if (seconds >= next) {
        next += 0.08;
        const gl = r.renderer.getContext();
        window.flowSample?.({ ms: Math.round(seconds * 1000), peak, error, balance, pools: { ...pools.stats },
          flights: { ...flights.stats }, wall: { ...liquid.runoff.stats }, wet: { ...ctx.gore.blood.contacts?.motion?.stats },
          centers: walk && seconds >= 1.58 && seconds < 1.70 ? pools.slots.filter(r => r.support.collider).map(r =>
            [...r.center.clone().applyQuaternion(r.support.rotation).add(r.support.center).toArray(), r.dose.ink, !!r.dose.bed]) : undefined,
          player: ctx.player.position.toArray(), steps: ctx.gore.tracks.playerSteps, stride: ctx.player.stridePhase,
          pieces: debris.moving.map(d => d.p.toArray()), draws: r.lastCalls, gl: gl.getError() });
      }
    };
    const gl = r.renderer.getContext();
    let decalSamplers;
    for (const p of r.renderer.info.programs) {
      const samplers = [];
      for (let i = 0; i < gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS); ++i) {
        const u = gl.getActiveUniform(p.program, i);
        if ([gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_CUBE, gl.SAMPLER_2D_ARRAY].includes(u.type))
          samplers.push(u.name);
      }
      if (samplers.includes('opDecalA')) decalSamplers = samplers;
    }
    return { start, quality: r.qualityLevel, eye: ctx.player.eye.toArray(), decalSamplers,
      limit: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) };
  });
}
