// OP2 Animation Studio. A short sloped sill in the actual range.
// OP2_FLOW=sheet launches an actual liquid sheet. Default replays fixed wall contacts.
// Set OP2_FLOW_LOG to an absolute JSONL output. Add &liquid5=0 to compare.
import { appendFileSync } from 'node:fs';
export default async function flow(page, { sleep }) {
  if (process.env.OP2_FLOW_LOG) await page.exposeFunction('logFlow', row => {
    appendFileSync(process.env.OP2_FLOW_LOG, JSON.stringify(row) + '\n');
  });
  for (let i = 0; i < 320 && !await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing'); i++) {
    await page.waitForTimeout(50);
    await sleep(64);
  }
  const mode = process.env.OP2_FLOW ?? 'wall';
  await page.evaluate(async () => {
    const { ctx } = window.__op2, { player, render: r, physics } = ctx;
    const src = await (await fetch('/src/fx/liquid.ts')).text();
    const T = await import(src.match(/from "([^"]*\/three\.js[^"]*)"/)[1]);
    const v = (x=0, y=0, z=0) => new T.Vector3(x, y, z);
    r.dynamicResolution.enabled = false;
    r.viewScene.visible = false;
    window.__lab.settings.overlay = false;
    const canvas = r.renderer.domElement;
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    ctx.enemies.reset();
    player.teleport(v(0.46, 0.10, 8.34), 0.50);
    player.pitch = -0.52;
    ctx.camera.setBaseFov(52);
    function plate(p, h, q, color) {
      const o = new T.Mesh(new T.BoxGeometry(2*h.x, 2*h.y, 2*h.z),
        new T.MeshStandardMaterial({ color, roughness: 0.72, emissive: 0x5e6468 }));
      o.position.copy(p);
      o.quaternion.copy(q);
      r.scene.add(o);
      return physics.addStaticBox(p, h, q, 'concrete');
    }
    const wall = plate(v(0, 1.09, 7.25), v(0.80, 0.39, 0.05), new T.Quaternion(), 0xb3b6b3);
    const q = new T.Quaternion().setFromAxisAngle(v(1),0.39);
    const n = v(0,1).applyQuaternion(q);
    plate(v(0, 0.99, 7.398).addScaledVector(n, -0.035), v(0.8, 0.035, 0.11), q, 0xc7bfb0);
    plate(v(0, 0.55, 7.58), v(0.8, 0.05, 0.37), new T.Quaternion(), 0xa0a7a8);
    window.flowFixture = { wall, v };
  });
  await sleep(400);
  return page.evaluate(mode => {
    const { ctx } = window.__op2, { fx } = ctx, { core } = fx, { wall, v } = window.flowFixture;
    fx.clear();
    const start = core.bloodNow, l = core.liquid, original = l.sync;
    let last;
    l.sync = function(now) {
      original.call(this, now);
      const state = { ...this.runoff.stats, flow: { ...this.runoff.flow?.stats } };
      const key = JSON.stringify(state);
      if (key !== last) window.logFlow?.({ ms: Math.round((now-start)*1000), ...state });
      last = key;
    };
    if (mode === 'sheet') l.launch(v(0,1.24,7.462), v(0,0,1), 0.91, 0.48,'bullet');
    else {
      function spot(at,x,size,seed) {
        core.stains.book(start + at, { x, y: 1.24, z: 7.3, nx: 0, ny: 0, nz: 1,
          vx: 0, vy: -1, vz: -1.3, time: at }, size,'drop',seed,wall);
      }
      spot(0.048, -0.025, 0.179, 0.36);
      spot(0.136, -0.005, 0.173, 0.38);
      spot(0.096, 0.144, 0.151, 0.64);
    }
    return { mode, eye: ctx.player.eye.toArray(), quality: ctx.render.qualityLevel, start };
  }, mode);
}
