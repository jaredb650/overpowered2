// The Frame's Mortar Rack on the Test Range: one barrage onto a group of men.
//   MORTAR_ROUND=0|1|2 (HE, WP, cluster). Under tools/sheet.mjs it stops just before the first shell lands; the sheet does the rest.
//   MORTAR_AFTER=<ms> waits that long after the first landing and takes the picture (tools/shot.mjs).
//   MORTAR_PERF=1 returns the game's work a frame (ms) before and during the barrage instead (MORTAR_RACKS=2 fires two racks together).
//   node tools/sheet.mjs --port <yours> --url "/?map=range&frame=1" --script tools/scripts/mortar-barrage.mjs --frames 24 --every 64 --out tools/out/<you>/he.png
const ROUND = Number(process.env.MORTAR_ROUND ?? 0);
const AFTER = Number(process.env.MORTAR_AFTER ?? 0);
const PERF = process.env.MORTAR_PERF === '1';
const RACKS = Number(process.env.MORTAR_RACKS ?? 1);

export default async function mortarBarrage(page, h) {
  for (let i = 0; i < 600; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing' && window.__op2.ctx.progression.frame?.occupied)) break;
    await new Promise(r => setTimeout(r, 150));
    await h.sleep(250);
  }
  const setup = await page.evaluate(({ racks, round }) => {
    const { ctx } = window.__op2;
    const lab = window.__lab;
    const V = ctx.player.position.constructor;
    const f = ctx.progression.frame;
    lab.settings.overlay = false;
    ctx.enemies.killAll('lab');
    lab.spawner.clearBodies?.();
    f.board(f.walker.feet.clone(), f.walker.viewYaw, Infinity, false, { cockpit: racks > 1 ? 'cockpitOpen' : 'cockpitStandard', shoulders: Array(3).fill('mortarRack') });
    const feet = f.walker.feet.clone();
    // Open floor, 27 m ahead: anywhere else on the range the parked vehicles shield the men.
    const mark = new V(feet.x - 3, 0, feet.z - 27);
    for (let i = 0; i < 24; i++) {
      const a = i * 2.399963, r = 8 * Math.sqrt((i + 0.5) / 24);
      lab.spawner.place('trooper', new V(mark.x + Math.cos(a) * r, 0, mark.z + Math.sin(a) * r), 'off');
    }
    // Called again just before the shot: the view settles for a moment after boarding.
    window.__aim = () => {
      const seat = ctx.progression.callInsManager.seats.seat;
      const e = seat.view.position;
      seat.yaw = Math.atan2(-(mark.x - e.x), -(mark.z - e.z));
      seat.pitch = Math.atan2(mark.y - e.y, Math.hypot(mark.x - e.x, mark.z - e.z));
    };
    window.__aim();
    for (const s of f.guns.shoulders) for (let i = 0; i < round; i++) s.clock.cycle();
    window.__mortar = { frames: [], mark, hits: [] };
    const explode = ctx.combat.explode.bind(ctx.combat);
    ctx.combat.explode = (p, spec) => {
      if (spec.source?.startsWith('frame_mortar')) window.__mortar.hits.push([+ctx.time.elapsed.toFixed(3), +Math.hypot(p.x - mark.x, p.z - mark.z).toFixed(2)]);
      return explode(p, spec);
    };
    return { mark: mark.toArray(), feet: feet.toArray() };
  }, { racks: RACKS, round: ROUND });
  await h.sleep(900);
  await page.evaluate(() => window.__aim());
  if (PERF) await page.evaluate(() => {
    // The screen locks the frame rate, so what counts is the game's own work a frame: its animation callback, timed.
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = cb => raf(t => { const t0 = performance.now(); cb(t); window.__mortar.frames.push([t0, performance.now() - t0]); });
  });
  if (PERF) await h.sleep(2000);
  const keys = ['g', 'v', 'b'].slice(0, RACKS);
  for (const k of keys) await h.keyDown(k);
  await h.sleep(320);
  if (!PERF) await h.shot?.('aim');
  await page.evaluate(() => { window.__mortar.fired = performance.now(); });
  for (const k of keys) await h.keyUp(k);
  if (PERF) {
    await h.sleep(4500);
    return page.evaluate(setup => {
      const m = window.__mortar;
      const stat = list => {
        const s = list.map(f => f[1]).sort((a, b) => a - b);
        return { n: s.length, mean: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(2), p95: +s[Math.floor(s.length * 0.95)].toFixed(2), worst: +s[s.length - 1].toFixed(2) };
      };
      return { setup, idle: stat(m.frames.filter(f => f[0] < m.fired)), barrage: stat(m.frames.filter(f => f[0] > m.fired && f[0] < m.fired + 4500)),
        landing: stat(m.frames.filter(f => f[0] > m.fired + 1300 && f[0] < m.fired + 3000)), hits: m.hits.length, nearest: Math.min(...m.hits.map(x => x[1])), farthest: Math.max(...m.hits.map(x => x[1])), alive: window.__op2.ctx.enemies.alive.length };
    }, setup);
  }
  // Flight is 1 s + 0.015 s a metre.
  await h.sleep(1250 + AFTER);
  return { setup, hits: await page.evaluate(() => window.__mortar.hits), alive: await page.evaluate(() => window.__op2.ctx.enemies.alive.length) };
}
