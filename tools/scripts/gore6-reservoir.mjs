// Animation Studio Range fixture. A trooper lands across two benches.
// Their centre drawer slides forward, then tips onto a lower shelf.
import { appendFileSync } from 'node:fs';
export { before } from './gore6-landing.mjs';

export default async function reservoir(page, { sleep }) {
  if (process.env.RESERVOIR_LOG) await page.exposeFunction('recordPool', row =>
    appendFileSync(process.env.RESERVOIR_LOG, JSON.stringify(row) + '\n'));
  for (let i = 0; i < 300 && !await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing'); ++i) {
    await page.waitForTimeout(60);
    await sleep(64);
  }
  await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const { render: r, physics } = ctx;
    const code = await (await fetch('/src/fx/liquid.ts')).text();
    const T = await import(code.match(/from "([^"]*\/three\.js[^"]*)"/)[1]);
    const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
    const canvas = r.renderer.domElement;
    window.__lab.settings.overlay = r.dynamicResolution.enabled = r.viewScene.visible = false;
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    ctx.enemies.reset();
    window.__lab.spawner.clearBodies();
    ctx.player.teleport(v(0, 0.08, 9.1), 0);
    const parts = new Map();
    function mesh(geometry, pos, mat, parent = r.scene) {
      const m = new T.Mesh(geometry, r.materials.world(mat));
      m.position.copy(pos);
      m.receiveShadow = m.castShadow = true;
      parent.add(m);
      return m;
    }
    function box(name, pos, w, h, d, mat, parent) {
      const m = mesh(new T.BoxGeometry(w, h, d), pos, mat, parent);
      if (!name) return m;
      const c = physics.addStaticBox(pos, v(w / 2, h / 2, d / 2), null, 'metal');
      parts.set(c, name);
      return c;
    }
    box('lower', v(0, 0.17, 7.57), 1.9, 0.10, 1.43, 'steel');
    for (const sign of [-1, 1]) {
      box('bench', v(sign * 0.849, 0.95, 7.07), 1.29, 0.10, 0.68, 'concrete');
      box('', v(sign * 0.849, 0.883, 7.075), 1.27, 0.034, 0.65, 'steelDark');
      box('', v(sign * 0.353, 0.55, 7.08), 0.175, 0.64, 0.46, 'steel');
      box('', v(sign * 0.249, 0.859, 7.365), 0.056, 0.08, 0.99, 'steelDark');
      box('', v(sign * 0.904, 0.227, 7.57), 0.026, 0.014, 1.43, 'paintYellow');
    }
    const drawer = new T.Group();
    r.scene.add(drawer);
    const centre = v(0, -0.033, 0.22);
    const plate = box('drawer', centre, 0.39, 0.066, 0.44, 'paintWhite', drawer);
    box('', v(0, -0.077, 0.222), 0.36, 0.022, 0.41, 'steelDark', drawer);
    for (const sign of [-1, 1]) {
      const screw = mesh(new T.CylinderGeometry(0.013, 0.012, 0.009, 6), v(sign * 0.156, -0.036, 0.443), 'steelDark', drawer);
      screw.rotation.x = Math.PI / 2;
      const axle = mesh(new T.CylinderGeometry(0.027, 0.027, 0.093, 24), v(sign * 0.214, -0.046, 0.023), 'steel', drawer);
      axle.rotation.z = Math.PI / 2;
      box('', v(sign * 0.156, -0.014, 0.440), 0.054, 0.01, 0.003, 'paintYellow', drawer);
    }
    function ease(t) {
      t = Math.min(1, Math.max(0, t));
      return t * t * (3 - 2 * t);
    }
    function pose(t) {
      const travel = 0.64 * ease((t - 0.75) / 1.08);
      const angle = 0.31 * ease((t - 1.88) / 0.72) + 1.07 * ease((t - 2.93) / 0.46);
      drawer.position.set(0, 0.944, 6.886 + travel);
      drawer.rotation.x = angle;
      plate.setRotation(drawer.quaternion);
      plate.setTranslation(centre.clone().applyQuaternion(drawer.quaternion).add(drawer.position));
      const follow = ease((t - 0.46) / 2.50), dip = ease((t - 2.41) / 2.70);
      const camera = r.camera;
      camera.position.set(-0.38 + 0.15 * follow + 0.36 * dip, 1.99 - 0.57 * follow - 0.29 * dip, 8.85 - 0.08 * follow - 0.28 * dip);
      camera.fov = 35 + 11 * follow;
      camera.lookAt(-0.08 + 0.08 * follow, 0.975 - 0.36 * follow - 0.23 * dip, 7.32 + 0.47 * follow - 0.08 * dip);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      return { angle, travel };
    }
    ctx.camera.update = () => pose(0);
    pose(0);
    window.poolRig = { v, pose, parts };
  });
  await sleep(480);
  const data = await page.evaluate(() => {
    const { ctx } = window.__op2;
    const { gore, render, fx, physics } = ctx, { v, pose, parts } = window.poolRig;
    fx.clear();
    window.reseed();
    const c = ctx.characters.spawn('trooper');
    render.scene.add(c.root);
    c.setLod(0, true);
    c.root.rotation.set(-Math.PI * 0.5, Math.PI * 0.5, 0, 'YXZ');
    c.root.updateMatrixWorld(true);
    const center = v().setFromMatrixPosition(c.bones[0].matrixWorld)
      .lerp(v().setFromMatrixPosition(c.bones[2].matrixWorld), 0.55);
    c.root.position.set(0, 1.30, 7.12).sub(center);
    c.root.updateMatrixWorld(true);
    const speed = v(0, -0.47);
    gore.ragdoll(c, { limp: true, velocity: speed.clone() });
    const body = gore.owned.get(c);
    for (const p of body.rag.parts) {
      p.body.setLinvel(speed, true);
      p.body.setAngvel(v(), true);
    }
    const { core } = fx, start = core.bloodNow, liquid = core.liquid;
    const { pools, flights } = liquid.runoff;
    const sync = liquid.sync, step = physics.step, admit = fx.deathPool;
    let motion, admission = null, draws = 0;
    physics.step = function(dt) {
      motion = pose(core.bloodNow - start);
      return step.call(this, dt);
    };
    ctx.camera.update = () => pose(core.bloodNow - start);
    fx.deathPool = function(hit, ...args) {
      const rolls = window.rolls;
      const result = admit.call(this, hit, ...args);
      draws += window.rolls - rolls;
      admission = { at: core.bloodNow - start, face: parts.get(hit.collider), point: hit.point.toArray(), result };
      return result;
    };
    liquid.sync = function(now) {
      const probes = this.stats.probes, rolls = window.rolls;
      sync.call(this, now);
      draws += window.rolls - rolls;
      const owners = pools.slots.filter(r => r.support.collider).map(r => ({
        face: parts.get(r.support.collider), ink: r.dose.ink,
        position: r.center.clone().applyQuaternion(r.support.rotation).add(r.support.center).toArray(),
      }));
      window.recordPool?.({ ms: Math.round((now - start) * 1000), ...motion, admission, owners,
        body: body.rag.center.toArray(), pooled: body.pooled, fixed: gore.pours.poolCount,
        draws, probes: this.stats.probes - probes, balance: liquid.balance(),
        pools: { ...pools.stats }, flights: { ...flights.stats }, gl: render.renderer.getContext().getError() });
    };
    return { start, quality: render.qualityLevel };
  });
  await sleep(64);
  return data;
}
