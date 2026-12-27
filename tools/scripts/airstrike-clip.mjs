// The airstrike's bombing run, for tools/clip.mjs (real game sound) or tools/shot.mjs (a picture at each of AIR_SHOTS, real time).
//   AIR_AT=34 TMPDIR=/tmp node tools/clip.mjs --port <yours> --url "/?map=range&dev=1" --script tools/scripts/airstrike-clip.mjs \
//     --seconds 11 --out tools/out/airstrike/clip.mp4
// AIR_AT: metres to the mark. AIR_PITCH: the look, radians up. AIR_YAW: the look. AIR_FROM="x,y,z": where the player stands (default the spawn).
// AIR_MARK="x,y,z": the mark itself. AIR_SHOTS="3.2,4,4.6": pictures at these strike times, when run by shot.mjs.
const num = (k, d) => (process.env[k] === undefined || process.env[k] === '' ? d : Number(process.env[k]));
const vec = k => (process.env[k] ? process.env[k].split(',').map(Number) : null);
const C = { at: num("AIR_AT", 34), pitch: num('AIR_PITCH', 0.22), yaw: num('AIR_YAW', null), from: vec('AIR_FROM'), mark: vec('AIR_MARK'), men: num('AIR_MEN', 20) };
const SHOTS = (process.env.AIR_SHOTS ?? '').split(',').filter(Boolean).map(Number);

export default async function setup(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing').catch(() => false)) break;
    await h.sleep(500);
  }
  await page.mouse.click(400, 500);
  await h.sleep(300);
  const got = await page.evaluate(c => {
    const { ctx } = window.__op2, P = ctx.player, V = P.eye.constructor;
    ctx.audio.setVolumes(0.8, 1, 0);
    if (window.__lab) { Object.assign(window.__lab.settings, { ai: 'off', overlay: false }); window.__lab.changed(); }
    if (c.from) P.teleport(new V(...c.from), c.yaw ?? P.yaw);
    if (c.yaw !== null) P.yaw = c.yaw;
    P.velocity.set(0, 0, 0);
    P.pitch = c.pitch;
    const f = new V(-Math.sin(P.yaw), 0, -Math.cos(P.yaw));
    const mark = c.mark ? new V(...c.mark) : P.position.clone().addScaledVector(f, c.at);
    const from = mark.clone().setY(mark.y + 6), down = new V(0, -1, 0);
    const hit = c.mark ? null : ctx.physics.raycast(from, down, 60, 1);
    if (hit) mark.y = hit.point.y;
    let men = 0;
    for (let i = 0; i < c.men && window.__lab; i++) {
      const a = i * 2.4, r = 2 + 2.6 * Math.sqrt(i);
      window.__lab.spawner.place('trooper', new V(mark.x + Math.cos(a) * r, mark.y, mark.z + Math.sin(a) * r), 'off');
      men++;
    }
    window.__air = { mark: mark.toArray(), yaw: P.yaw, pitch: c.pitch, blasts: [], fps: [], slow: [], t0: 0 };
    const explode = ctx.combat.explode.bind(ctx.combat);
    ctx.combat.explode = (p, b) => { if (b.source === 'airstrike') window.__air.blasts.push([+((performance.now() - window.__air.t0) / 1000).toFixed(2), +p.x.toFixed(1), +p.y.toFixed(1), +p.z.toFixed(1), b.radius]); explode(p, b); };
    return { player: P.position.toArray(), yaw: P.yaw, mark: mark.toArray(), men };
  }, C);
  await h.sleep(1200);
  // AIR_TWICE=1: one strike before, so the one measured is not the first the page has drawn.
  if (process.env.AIR_TWICE) await during(page, h);
  if (SHOTS.length) {
    const seen = await during(page, h, SHOTS);
    return { got, seen };
  }
  return got;
}

export async function during(page, h, shots = []) {
  await page.evaluate(() => {
    const { ctx } = window.__op2, P = ctx.player, V = P.eye.constructor, a = window.__air;
    const right = new V(Math.cos(a.yaw), 0, -Math.sin(a.yaw));
    a.t0 = performance.now();
    a.blasts.length = a.fps.length = a.slow.length = 0;
    ctx.progression.callinLink.callAt('airstrike', new V(...a.mark), right);
    let last = a.t0;
    const tick = () => {
      const now = performance.now();
      a.fps.push(+(now - last).toFixed(1));
      if (now - last > 33) a.slow.push([+((now - a.t0) / 1000).toFixed(2), Math.round(now - last)]);
      last = now;
      if (now - a.t0 < 11000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  for (const at of shots) {
    const now = await page.evaluate(() => (performance.now() - window.__air.t0) / 1000);
    await h.sleep(Math.max(0, (at - now) * 1000));
    await h.shot(`t${at.toFixed(1)}`);
  }
  await h.sleep(shots.length ? 2500 : 10500);
  return page.evaluate(() => {
    const a = window.__air, f = a.fps.slice(5).sort((x, y) => x - y);
    return { alive: window.__op2.ctx.enemies.alive.length, blasts: a.blasts.length, first: a.blasts[0], big: a.blasts.at(-1), highest: Math.max(...a.blasts.map(b => b[2])), slow: JSON.stringify(a.slow), frames: f.length, median: f[f.length >> 1], p99: f[Math.floor(f.length * 0.99)], worst: f.at(-1) };
  });
}
