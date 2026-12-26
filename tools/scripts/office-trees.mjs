// The Office's street trees and planters coming apart (src/world/trees.ts): fixed scenes with real guns, and what they cost.
//
//   TREES=crown,rocket node tools/shot.mjs --port <yours> --url "/?contract=crucible&map=office&autostart=1&dev=1&time=day" --dpr 2 --w 1440 --h 900 \
//     --script tools/scripts/office-trees.mjs --out tools/out/<you>/day.png --wait 500 --timeout 240
//   Motion: TREES=rocket TREES_START=1 node tools/sheet.mjs ... --script tools/scripts/office-trees.mjs --frames 72 --every 48 --video x.mp4
//
// TREES: names in SCENES, or `perf` (the plaza intact; all twelve falling with 20 enemies; after). TREES_QUALITY=0..3 holds a level.
const SCENES = {
  // at, look, then a gun held on some aim points, or `run` in the page.
  crown: { at: [16, 0, 32.5], look: [16, 3.9, 40], gun: 'gimlet', aim: [[15.3, 4.4, 40], [16.8, 4.9, 40], [15.6, 4.6, 40]], hold: 2.6 },
  green: { at: [-6, 0, 33], look: [-6, 3.8, 40], gun: 'gimlet', aim: [[-6.6, 4.4, 40], [-5.3, 4.9, 40]], hold: 2.6 },
  trunk: { at: [16, 0, 36.6], look: [16, 1.5, 40], gun: 'gimlet', aim: [[16, 1.2, 40], [16.02, 1.9, 40]], hold: 1.2 },
  rocket: { at: [21, 0, 31], look: [31.5, 2.2, 41], gun: 'rocket', aim: [[30, 1.1, 40]], hold: 0.2, watch: 6 },
  window: { at: [20.5, 0, 26], look: [25, 1.6, 19.5], run: `t.snap(t.trees.find(o => o.spec.x === 25), -Math.PI / 2, 1.1, 0.35)`, watch: 6 },
  planter: { at: [30, 0, 33.4], look: [30, 0.6, 28.5], gun: 'shotgun', aim: [[28.6, 0.5, 29], [31.4, 0.6, 29], [30.2, 0.9, 28.6]], hold: 6 },
  grenade: { at: [36, 0, 34], look: [30, 0.8, 28], run: `ctx.combat.explode(V(30.4, 0.4, 29.6), { radius: 5, damage: 150, kind: 'grenade', source: 'grenade', team: 'player' })`, watch: 4 },
  fire: { at: [23, 0, 47], look: [30, 3.2, 40], run: `for (let i = 0; i < 40; i++) t.heat(V(30, 0.2, 40), 1.5, 0.05)`, watch: 9.5 },
  nuke: { at: [-13, 0, 47], look: [6, 2.6, 33], run: `ctx.world.objects.nukeSweep(V(0, 0, 0), 360)`, watch: 9 },
  // The same ring over the trees alone, with no building coming down in front of them.
  scorched: { at: [6, 0, 51], look: [2, 2, 33], run: `t.nuke(V(0, 0, 0), 360, 115)`, watch: 7 },
  all: { at: [-14, 0, 47], look: [6, 2.6, 33], run: `t.trees.forEach((o, i) => t.snap(o, i * 2.4, 0.9, 0.35))`, watch: 6 },
  reset: { at: [-14, 0, 47], look: [6, 2.6, 33], run: `ctx.world.reset()`, watch: 1 },
};

const ready = async (page, h) => { for (let i = 0; i < 120 && !(await page.evaluate(() => window.__op2?.game?.state === 'playing')); i++) await h.sleep(500); };

async function stand(page, name) {
  await page.evaluate(([scene, quality]) => {
    const { ctx } = window.__op2, p = ctx.player;
    if (quality !== null) ctx.render.setQuality?.(quality);
    ctx.waves.update = () => {};
    for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw ? ctx.enemies.withdraw(e) : ctx.enemies.despawn?.(e);
    p.modifiers.invulnerable = true;
    ctx.weapons.modifiers.bottomlessMag = true;
    if (scene.gun) { ctx.weapons.give(scene.gun); ctx.weapons.switchTo(scene.gun); }
    p.teleport(p.position.clone().set(scene.at[0], scene.at[1] + 0.1, scene.at[2]), 0);
    const face = (x, y, z) => {
      p.yaw = Math.atan2(-(x - p.eye.x), -(z - p.eye.z));
      p.pitch = Math.atan2(y - p.eye.y, Math.hypot(x - p.eye.x, z - p.eye.z));
    };
    face(...scene.look);
    window.__trees = { act() {
      const t = ctx.world.objects.props.trees, V = (x, y, z) => p.position.clone().set(x, y, z);
      if (scene.run) return void new Function('ctx', 't', 'V', scene.run)(ctx, t, V);
      const t0 = ctx.time.elapsed;
      face(...scene.aim[0]);
      ctx.input.simulate('fire', true);
      const step = () => {
        const k = (ctx.time.elapsed - t0) / scene.hold;
        if (k >= 1) { ctx.input.simulate('fire', false); face(...scene.look); return; }
        if (scene.gun === 'shotgun') ctx.input.simulate('fire', (ctx.time.elapsed - t0) % 0.62 < 0.3);
        const n = scene.aim.length - 1, u = k * n, i = Math.min(Math.max(0, n - 1), Math.floor(u)), a = scene.aim[i], b = scene.aim[Math.min(n, i + 1)];
        face(...a.map((v, j) => v + (b[j] - v) * (u - i)));
        requestAnimationFrame(step);
      };
      step();
    } };
  }, [SCENES[name], process.env.TREES_QUALITY ? Number(process.env.TREES_QUALITY) : null]);
}

const measure = (page, seconds) => page.evaluate(seconds => new Promise(done => {
  const { ctx, game } = window.__op2, frames = [], work = [], calls = [], tris = [], t0 = performance.now();
  let last = t0;
  const step = now => {
    frames.push(now - last); last = now;
    work.push(game.cpuMs);
    const info = ctx.render.renderer.info.render;
    calls.push(ctx.render.lastCalls ?? info.calls); tris.push(ctx.render.lastTriangles ?? info.triangles);
    if (now - t0 < seconds * 1000) return void requestAnimationFrame(step);
    const q = (a, x) => +[...a].sort((m, n) => m - n)[Math.min(a.length - 1, Math.floor(a.length * x))].toFixed(2);
    frames.shift();
    done({ n: frames.length, median: q(frames, 0.5), p95: q(frames, 0.95), worst: q(frames, 1), cpu: q(work, 0.5), cpuP95: q(work, 0.95), cpuWorst: q(work, 1), calls: q(calls, 0.5), callsMax: q(calls, 1), tris: q(tris, 0.5), enemies: ctx.enemies.alive.length });
  };
  requestAnimationFrame(step);
}), seconds);

async function perf(page, h) {
  const out = {};
  await stand(page, 'all');
  await h.sleep(2500);
  out.intact = await measure(page, 5);
  if (!(await page.evaluate(() => !!window.__op2.ctx.world.objects.props.trees))) return out;
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    for (let i = 0; i < 20; i++) { const e = ctx.enemies.spawn('husk', ctx.player.position.clone().set(-10 + (i % 7) * 5, 0.1, 27 + Math.floor(i / 7) * 5)); if (e) e.health = e.maxHealth = 1e6; }
  });
  await h.sleep(1500);
  out.enemies = await measure(page, 4);
  await page.evaluate(() => window.__trees.act());
  out.falling = await measure(page, 5);
  await h.shot('perf-fallen');
  await h.sleep(1500);
  out.after = await measure(page, 4);
  out.stats = await page.evaluate(() => { const o = window.__op2.ctx.world; return { ...o.objects.props.trees.stats, triangles: o.report.triangles, colliders: o.report.colliders }; });
  return out;
}

/** A named level is held from the first frame: no automatic step down in the middle of a measurement. */
export async function before(page) {
  if (!process.env.TREES_QUALITY) return;
  await page.addInitScript(quality => localStorage.setItem('op2.settings.v1', JSON.stringify({ quality, autoQuality: false })), Number(process.env.TREES_QUALITY));
}

/** Panes gone so far, and every one near the window scene's tree. */
const panes = page => page.evaluate(() => {
  const o = window.__op2.ctx.world.objects, all = o.props.props.filter(p => p.kind === 'pane');
  return { broken: all.filter(p => !p.alive).length, structural: o.destruction?.brokenPanes().length ?? 0,
    near: all.filter(p => Math.hypot(p.p.x - 25, p.p.z - 20) < 5).map(p => [...p.p.toArray().map(n => +n.toFixed(1)), p.alive]) };
});

export default async function trees(page, h) {
  await ready(page, h);
  const out = {};
  for (const name of (process.env.TREES ?? 'crown').split(',')) {
    if (name === 'perf') { out.perf = await perf(page, h); continue; }
    const scene = SCENES[name];
    await stand(page, name);
    await h.sleep(1400);
    if (process.env.TREES_START) { await page.evaluate(() => window.__trees.act()); return; }
    await h.shot(`${name}-0`);
    const glass = await panes(page);
    await page.evaluate(() => window.__trees.act());
    const seconds = scene.watch ?? scene.hold + 1.2;
    for (const [i, k] of [0.12, 0.3, 0.6, 1].entries()) {
      await h.sleep(seconds * 1000 * (k - [0, 0.12, 0.3, 0.6][i]));
      await h.shot(`${name}-${i + 1}`);
    }
    out[name] = { glass: [glass, await panes(page)] };
    Object.assign(out[name], await page.evaluate(() => ({ ...window.__op2.ctx.world.objects.props.trees.stats, at: window.__op2.ctx.player.position.toArray().map(n => +n.toFixed(1)) })));
  }
  return out;
}
