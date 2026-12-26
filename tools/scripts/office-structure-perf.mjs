// What the Office's structure costs: load time, draws, triangles, colliders, and frame times whole, during one rocket hole, a wing
// coming down and the whole building, with 20 or more enemies alive. Runs on builds with and without destructible structure, so the
// same script gives the "before" row.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=crucible&map=office&autostart=1&dev=1" --dpr 2 --w 1440 --h 900 \
//     --script tools/scripts/office-structure-perf.mjs --wait 0 --timeout 280 --out tools/out/<you>/perf.png
//
// OFFICE_PHASES=intact,rocket,wing,implode,total picks phases. `implode` is 14 satchels on the car park's columns, thrown by the weapon.
import { SCENES } from './office-structure.mjs';

export async function before(page) {
  // High, held: no automatic step down in the middle of a measurement.
  await page.addInitScript(() => localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 2, autoQuality: false })));
  await page.addInitScript(() => {
    window.__t0 = performance.now();
    window.__long = [];
    // Script time of each frame, all callbacks together: what the frame clock hides behind the screen's refresh.
    window.__cpu = 0;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = fn => raf(t => { const a = performance.now(); try { fn(t); } finally { window.__cpu += performance.now() - a; } });
    new PerformanceObserver(l => { for (const e of l.getEntries()) window.__long.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true });
  });
}

export default async function (page, h) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing', null, { timeout: 180000, polling: 50 });
  const load = await page.evaluate(() => {
    const marks = performance.getEntriesByType('mark').filter(m => m.name.startsWith('boot:')).map(m => [m.name.slice(5), Math.round(m.startTime)]);
    return { playingMs: Math.round(performance.now()), marks };
  });
  const phases = (process.env.OFFICE_PHASES ?? 'intact,rocket,wing,total').split(',');
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    p.teleport(p.position.clone().set(8, 4.5, 6), 3.14);
    const log = window.__perf = { frames: [], cpu: [], calls: [], tris: [], on: false };
    let last = performance.now();
    const tick = now => {
      requestAnimationFrame(tick);
      if (log.on) { log.frames.push(now - last); log.cpu.push(window.__cpu); log.calls.push(ctx.render.lastCalls ?? 0); log.tris.push(ctx.render.lastTriangles ?? 0); }
      last = now;
      window.__cpu = 0;
    };
    requestAnimationFrame(tick);
  });
  // The wave comes to the player; top it up so every phase has its 20.
  const crowd = () => page.evaluate(() => {
    const { ctx } = window.__op2;
    const spawns = ctx.world.spawnPoints;
    for (let i = 0; ctx.enemies.alive.length < 24 && i < 40; i++) ctx.enemies.spawn('husk', spawns[i % spawns.length].position);
    return ctx.enemies.alive.length;
  });
  await h.sleep(4000);
  const out = { load, phases: {} };
  const measure = async (name, seconds, act) => {
    const alive = await crowd();
    await h.sleep(1500);
    await page.evaluate(() => { const l = window.__perf; l.frames.length = l.cpu.length = l.calls.length = l.tris.length = 0; l.on = true; });
    if (act) await act();
    await h.sleep(seconds * 1000);
    out.phases[name] = await page.evaluate(alive => {
      const l = window.__perf;
      l.on = false;
      const q = (a, x) => { const s = [...a].sort((m, n) => m - n); return s[Math.min(s.length - 1, Math.floor(s.length * x))]; };
      const { ctx } = window.__op2;
      return {
        alive, frames: l.frames.length, median: +q(l.frames, 0.5).toFixed(1), p95: +q(l.frames, 0.95).toFixed(1), worst: +q(l.frames, 1).toFixed(1), cpu: [0.5, 0.95, 1].map(x => +q(l.cpu, x).toFixed(1)),
        slow: l.cpu.flatMap((v, i) => (v > 25 || l.frames[i] > 40 ? [[i, Math.round(v), Math.round(l.frames[i])]] : [])).slice(0, 20),
        draws: q(l.calls, 0.5), tris: q(l.tris, 0.5), colliders: ctx.physics.world.colliders.len(), bodies: ctx.physics.world.bodies.len(),
      };
    }, alive);
    await h.shot(name).catch(() => {});
  };
  const boom = (list, source = 'rocket', damage = 480, radius = 7) => page.evaluate(([list, source, damage, radius]) => {
    const { ctx } = window.__op2;
    list.forEach(([x, y, z], i) => setTimeout(() => ctx.combat.explode(ctx.player.position.clone().set(x, y, z), { radius, damage, kind: source === 'nuke' ? 'nuke' : 'rocket', source, team: 'player' }), i * 120));
  }, [list, source, damage, radius]);
  if (phases.includes('intact')) await measure('intact', 12);
  if (phases.includes('rocket')) await measure('rocket', 6, () => boom([[8, 5.6, -5.6]]));
  if (phases.includes('wing')) await measure('wing', 14, () => boom([[27, 1.4, 6], [27, 1.4, 12], [20, 1.4, 6], [20, 1.4, 17], [12, 1.4, 6], [27, 1.4, 17], [14, 1.4, 17]], 'airstrike', 900, 12));
  if (phases.includes('implode')) {
    const key = (name, ms) => page.evaluate(n => window.__op2.ctx.input.simulate(n, true), name).then(() => h.sleep(ms)).then(() => page.evaluate(n => window.__op2.ctx.input.simulate(n, false), name));
    await page.evaluate(() => { const { weapons } = window.__op2.ctx; weapons.give('satchel'); weapons.switchTo('satchel'); });
    await h.sleep(900);
    for (const at of SCENES.implode.satchels) {
      await page.evaluate(([x, z, dx, dz = 0]) => {
        const p = window.__op2.ctx.player;
        p.teleport(p.position.clone().set(x + dx * 2, 0.05, z + dz * 2), Math.atan2(dx, dz));
        p.pitch = -0.12;
      }, at);
      await h.sleep(400);
      await key('fire', 60);
      await h.sleep(700);
    }
    await page.evaluate(() => { const p = window.__op2.ctx.player; p.teleport(p.position.clone().set(33, 0.1, 30), Math.atan2(-20, 24)); p.pitch = 0.05; });
    out.planted = await page.evaluate(() => window.__op2.ctx.combat.projectiles.stickyCount('satchel'));
    await measure('implode', 12, () => key('aim', 60));
  }
  // The real call-in: siren, missile, flash, front, and the tower after it.
  if (phases.includes('total')) await measure('total', 26, () => page.evaluate(() => {
    const m = window.__op2.ctx.progression.callInsManager;
    m.mark.point.set(0, 0, 0);
    m.mark.heading.set(1, 0, 0);
    m.fly('nuke');
  }));
  out.longTasks = await page.evaluate(() => window.__long.filter(e => e[1] > 100));
  out.load.marks = out.load.marks.map(m => m.join(' ')).join(' | ');
  return JSON.stringify(out);
}
