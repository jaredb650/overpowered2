// Range material tests. Use TEN_TAKE=pendant|sheet|crown, the same seed
// and ?gore10=0 for the earlier path. No copied solver or composited FX.
import { recordTicks } from './lib/checkpointFilm.mjs';
import * as steady from './lib/steady.mjs';

export async function before(page) {
  await page.addInitScript(() => {
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
  if (!process.env.OP2_SHEET) await steady.install(page, { seed: 19 });
}

export default async function fluid(page, helpers) {
  const take = process.env.TEN_TAKE ?? 'pendant';
  if (!process.env.OP2_SHEET) {
    await steady.ready(page);
    await steady.advance(page, 480);
    helpers = steady.helpers(page, helpers);
  }
  for (let i = 0; i < 300 && !await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing'); i++) {
    await page.waitForTimeout(60);
    await helpers.sleep(64);
  }
  const scale = +(process.env.TEN_SCALE ?? ({ sheet: 0.18, crown: 0.28, pendant: 0.72 })[take]);
  await page.evaluate(async ({ take, scale }) => {
    const { ctx } = window.__op2;
    const { render: r, fx, physics } = ctx, { camera } = r;
    const code = await (await fetch('/src/fx/liquid.ts')).text();
    const T = await import(code.match(/from "([^"]*\/three\.js[^"]*)"/)[1]);
    const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
    const canvas = r.renderer.domElement;
    window.__lab.settings.overlay = r.dynamicResolution.enabled = r.viewScene.visible = false;
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    if (ctx.viewmodel.torch) ctx.viewmodel.torch.visible = false;
    ctx.enemies.reset();
    window.__lab.spawner.clearBodies();
    ctx.player.teleport(v(0, 0.08, 9.38), 0);
    const box = (pos, w, h, d, mat, solid = false) => {
      const m = new T.Mesh(new T.BoxGeometry(w, h, d), r.materials.world(mat));
      m.receiveShadow = m.castShadow = true;
      m.position.copy(pos);
      r.scene.add(m);
      const c = solid ? physics.addStaticBox(pos, v(w / 2, h / 2, d / 2), null, 'metal') : null;
      return { m, c };
    };
    const y = take === 'sheet' ? 0.42 : take === 'crown' ? 1.04 : 0.81;
    const z = 7.4;
    const tray = box(v(0, y - 0.055, z), 2.9, 0.11, 1.2, 'paintWhite', true);
    box(v(0, 1.26, 6.53), 4.8, 3.8, 0.04, 'concrete');
    for (const x of [-0.62, -0.32, 0.32, 0.62]) {
      box(v(x, 1.26, 6.57), 0.009, 3.6, 0.031, 'steelDark');
      box(v(x, y + 0.0012, z), 0.009, 0.002, 1.19, 'steelDark');
    }
    const shelf = take === 'pendant' ? box(v(-0.195, 1.34, z - 0.16), 1.06, 0.08, 0.48, 'paintWhite', true) : null;
    let stripe;
    if (shelf) {
      stripe = box(v(0, 1.34, z + 0.081), 0.058, 0.08, 0.002, 'paintYellow');
      box(v(0, 1.17, 6.58), 4, 0.009, 0.04, 'steelDark');
    }
    const { core } = fx, l = core.liquid;
    let start = Infinity;
    const smooth = (a, b, n) => {
      const u = Math.max(0, Math.min(1, (n - a) / (b - a)));
      return u * u * (3 - 2 * u);
    };
    ctx.camera.update = () => {
      const t = core.bloodNow - start;
      let target;
      if (shelf) {
        const slide = smooth(0.2, 0.84, t), fall = smooth(0.57, 1.02, t);
        shelf.m.position.x = -0.195 + 0.18 * slide;
        shelf.c.setTranslation(shelf.m.position);
        stripe.m.position.x = shelf.m.position.x + 0.096;
        target = v(-0.046 + 0.119 * slide + 0.10 * fall, 1.22 - 0.338 * fall, z);
        camera.position.copy(target).add(v(0.08, -0.138 + 0.38 * fall, 0.74));
        camera.fov = 31;
      } else if (take === 'crown') {
        target = v(0, y + 0.075, z);
        camera.position.copy(target).add(v(0.11, 0.22, 0.57));
        camera.fov = 31;
      } else {
        const w = smooth(0, 0.25, t);
        target = v(0, 1.324 + w * 0.175, z);
        camera.position.copy(target).add(v(0.33, 0.19, 1.70 + 0.72 * w));
        camera.fov = 36;
      }
      camera.lookAt(target);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    };
    const { pools, stock, flights, hanging } = l.runoff;
    window.tenTrace = [];
    window.startTen = () => {
      fx.clear();
      ctx.time.pushScale('gore-film', scale, 0, 0);
      start = core.bloodNow;
      const flight = (p, vel, ink, seed, lag = 0) => {
        if (!flights.release(start + lag, p, vel, ink, seed, 1.35)) throw Error('missed launch');
        stock.issued += ink;
      };
      if (shelf) {
        for (const [x, ink, seed, lag] of [[-0.104, 0.16, 0.19, 0], [-0.079, 0.18, 0.7, 0.052],
          [0.012, 0.062, 0.97, 0.02], [0.11, 0.21, 0.44, 0.085]]) {
          flight(v(x, 0.9, z), v(0, 5.8), ink, seed, lag);
        }
      } else if (take === 'crown') {
        if (!pools.collect(start, v(0, y, z), v(0, 1), v(), 1.4, 0.1, tray.c)) throw Error('no receiver');
        stock.issued += 1.4;
        flight(v(0, y + 0.69, z), v(0, -5.1), 0.46, 0.74, 0.17);
      } else if (!l.launch(v(0, 1.26, z), v(0, 0, -1), 1, 0.54, 'shotgun')) throw Error('no sheet');
      const sync = l.sync;
      l.sync = function(now) {
        sync.call(this, now);
        const time = now - start;
        const fingers = l.sheets[0].fingers;
        window.tenTrace.push({ time, quality: r.qualityLevel, mass: l.balance(), drops: { ...hanging.stats },
          flight: { ...flights.stats }, stats: { ...l.stats }, pools: { ...pools.stats },
          ends: take === 'sheet' ? fingers.map(e => e.tip.p.toArray()) : undefined,
          hanging: hanging.slots.filter(s => s.collider).map(s => ({ p: s.root.toArray(), tip: s.tip.toArray(), amount: s.ink })) });
      };
    };
  }, { take, scale });
  await helpers.sleep(608);
  await page.evaluate(() => window.startTen());
  if (!process.env.OP2_SHEET) {
    await recordTicks(page, helpers.outDir, +(process.env.TEN_N ?? 118));
    return { take, scale, trace: await page.evaluate(() => window.tenTrace) };
  }
  await helpers.sleep(16);
  return { take, scale };
}
