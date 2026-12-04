// A cornered man's end (outpost/flight.ts `self`, characters/animation/selfShot.ts), forced in Endless Humans in front of the player.
// One trooper `SELF_DIST` metres away (default 8) breaks, is cornered, and takes the `self` reaction; the player stands and watches.
//
// Stills at the timeline's beats (draw, look, temple, falter, the shot, after), at the owner's screen size:
//   SELF_DIST=8 node tools/shot.mjs --port <yours> --url "/?contract=outpost&autostart=1&dev=1" --wait 0 --dpr 2 --w 1440 --h 900 \
//     --script tools/scripts/self-end.mjs --out tools/out/<you>/self.png --timeout 240
// As the trigger of a motion sheet (SELF_SHEET=1: it only sets the man up and corners him; sheet.mjs takes the frames):
//   SELF_SHEET=1 node tools/sheet.mjs --port <yours> --url "/?contract=outpost&autostart=1&dev=1" --script tools/scripts/self-end.mjs \
//     --frames 24 --every 200 --w 1440 --h 900 --dpr 2 --out tools/out/<you>/self-sheet.png
// SELF_ZOOM=<fov> narrows the player's view for a close look (the camera's own zoom; default none). SELF_CLEAN=1 hides the
// player's gun and the HUD, for a clear look at him. SELF_SIDE=<m> moves him sideways off the player's line.
// SELF_DBG=1 adds the animator's numbers (gun, chest, hand, posture clock) at each beat to the printed result.
import * as steady from './lib/steady.mjs';

const DIST = Number(process.env.SELF_DIST ?? 8);
const SHEET = process.env.SELF_SHEET === '1';
const ZOOM = process.env.SELF_ZOOM ? Number(process.env.SELF_ZOOM) : null;
const SIDE = Number(process.env.SELF_SIDE ?? 0);
const CLEAN = process.env.SELF_CLEAN === '1';

export const before = SHEET ? undefined : page => steady.install(page, { seed: 3 });

export default async function selfEnd(page, h0) {
  const h = SHEET ? h0 : steady.helpers(page, h0);
  if (!SHEET) await steady.ready(page, { until: "window.__op2?.game?.state === 'playing'", timeout: 180000 });
  const until = async (test, frames = 3000) => {
    for (let i = 0; i < frames / 10; i++) {
      if (await page.evaluate(test)) return true;
      await h.sleep(160);
    }
    return false;
  };
  await until(() => window.__op2?.game?.state === 'playing');
  await h.sleep(800);
  const setup = await page.evaluate(async ({ dist, zoom, side, clean }) => {
    const { ctx } = window.__op2;
    const o = ctx.enemies.outpost;
    const F = await import('/src/enemies/outpost/flight.ts');
    window.__F = F;
    ctx.player.maxHealth = ctx.player.health = 1e5;
    ctx.waves.update = () => {};
    for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw(e);
    // Somewhere open on the ground: the nav node with the longest clear line, stood on, looking down it.
    const nav = ctx.world.nav, V = ctx.player.position.constructor;
    const from = new V(), dir = new V();
    let best = null;
    // Clear down the line and either side of it at his distance, so nothing stands between or right beside him.
    const clear = (a, far) => ctx.physics.raycast(from, dir.set(Math.sin(a), 0, Math.cos(a)), far)?.distance ?? far;
    for (let i = 0; i < nav.nodeCount; i += 3) {
      if (nav.py[i] > 0.3) continue;
      from.set(nav.px[i], nav.py[i] + 1.4, nav.pz[i]);
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const d = clear(a, 60);
        if (d < dist + 6) continue;
        const spread = Math.atan2(3, dist);
        const sides = Math.min(clear(a - spread, 60), clear(a + spread, 60), clear(a - spread / 2, 60), clear(a + spread / 2, 60));
        const score = Math.min(d, 40) + Math.min(sides, dist + 6) * 2;
        if (!best || score > best.score) best = { score, d, sides, x: nav.px[i], y: nav.py[i], z: nav.pz[i], a };
      }
    }
    ctx.player.teleport(new V(best.x, best.y + 0.1, best.z), 0);
    const at = ctx.player.position.clone();
    at.x += Math.sin(best.a) * dist + Math.cos(best.a) * side;
    at.z += Math.cos(best.a) * dist - Math.sin(best.a) * side;
    nav.nearest(at, 4, at);
    o.formSquad(1, at);
    const e = ctx.enemies.spawn('trooper', at);
    e.yaw = Math.atan2(ctx.player.position.x - at.x, ctx.player.position.z - at.z);
    window.__c = e;
    window.__look = (up = 1.25) => {
      // After the shot: the same place, lower, where he goes down.
      if (!e.alive) up = 0.5;
      else window.__stood = e.position.clone();
      const q = e.alive ? e.position : window.__stood;
      const p = ctx.player;
      p.yaw = Math.atan2(-(q.x - p.position.x), -(q.z - p.position.z));
      p.pitch = Math.atan2(q.y + up - p.eye.y, Math.hypot(q.x - p.position.x, q.z - p.position.z));
      window.__hide?.();
    };
    window.__look();
    if (zoom) ctx.camera.setZoom(zoom);
    if (clean) {
      const css = document.createElement('style');
      css.textContent = '#hud, .hud, .crosshair, .lab-hint { visibility: hidden !important; }';
      document.head.append(css);
      const hide = () => { if (ctx.viewmodel?.root) ctx.viewmodel.root.visible = false; };
      hide();
      ctx.events.on?.('weapon:switch', hide);
      window.__hide = hide;
    }
    window.__lines = [];
    ctx.events.on('comms:line', l => window.__lines.push({ kind: l.kind, text: l.text, clip: l.clip, voice: l.voice }));
    return { open: best.d, sides: best.sides, at: at.toArray().map(v => +v.toFixed(1)) };
  }, { dist: DIST, zoom: ZOOM, side: SIDE, clean: CLEAN });
  // Let him settle into the squad and turn to the player, then break him and corner him.
  await h.sleep(1200);
  const picked = await page.evaluate(() => {
    const { ctx } = window.__op2;
    const o = ctx.enemies.outpost, F = window.__F, e = window.__c;
    const s = o.soldierOf(e);
    o.collapse(s, 'flee');
    s.morale = 0;
    const w = F.cornerWeights(F.cornerFacts(o, s, false));
    let before = 0, total = 0;
    for (const x of F.REACTIONS) total += w[x];
    for (const x of F.REACTIONS) { if (x === 'self') break; before += w[x]; }
    if (!(w.self > 0)) return { error: 'self is not on the table', w };
    window.__look();
    return { picked: F.corner(o, s, false, (before + w.self / 2) / total), w, at: ctx.enemies.outpost.w.now };
  });
  if (SHEET) return { setup, picked };
  const out = { setup, picked, shots: [] };
  const beats = [['a-reach', 0.25], ['b-draw', 0.55], ['c-look', 1.2], ['d-raise', 1.85], ['e-temple', 2.5], ['f-falter', 3.0], ['g-press', 3.5], ['h-shot', 3.78], ['i-after', 4.4], ['j-down', 6.0]];
  let t = 0;
  for (const [name, at] of beats) {
    await h.sleep(Math.round((at - t) * 1000));
    t = at;
    await page.evaluate(() => window.__look());
    if (process.env.SELF_DBG) {
      out.dbg ??= [];
      out.dbg.push(await page.evaluate(() => {
        const e = window.__c, s = window.__op2.ctx.enemies.outpost.soldierOf(e), a = e.char.anim;
        const r = v => v ? v.toArray().map(x => +x.toFixed(3)) : null;
        return { wp: r(a.weaponPos), cp: r(a.chestPos), hand: a.hands ? r(a.hands[1].target) : null, wq: a.weaponQ ? [a.weaponQ.x, a.weaponQ.y, a.weaponQ.z, a.weaponQ.w].map(x => +x.toFixed(2)) : null, alive: e.alive, stage: s?.selfStage, corner: s?.corner, fate: s?.fate, weapon: s?.weapon, posture: a.posture?.name, clock: a.posture?.selfClock, grip: !!a.grip, behaviour: e.behaviour?.name ?? e.brain?.current };
      }));
    }
    await h.shot(name);
    out.shots.push(name);
  }
  out.lines = await page.evaluate(() => window.__lines);
  out.alive = await page.evaluate(() => window.__c.alive);
  return out;
}
