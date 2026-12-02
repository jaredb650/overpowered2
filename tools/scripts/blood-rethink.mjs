// Gore overhaul 2, blood rethink: blood on bodies comes from the wounds (a soak that grows out from each, thin streaks that
// run down with gravity and drip off), by really shooting on the Test Range. One case at a time, as a trigger for
// tools/sheet.mjs (it moves: one frame a second for 20 s), or as stills with STILLS=1.
//
//   CASE=stand node tools/sheet.mjs --port <yours> --url "/?map=range" --dpr 2 --w 1440 --h 900 --wait 0 \
//     --script tools/scripts/blood-rethink.mjs --frames 20 --every 1000 --cols 5 --out tools/out/<you>/stand.png
//   CASE=stand STILLS=1 node tools/shot.mjs --port <yours> --url "/?map=range" --dpr 2 --w 1440 --h 900 --wait 0 \
//     --timeout 400 --quiet --script tools/scripts/blood-rethink.mjs --out tools/out/<you>/stand.png
//
// Cases: stand (a Trooper shot once in the chest, standing), walk (the same, then he walks a patrol), floor (a Trooper blown
// down by a shotgun at 2 m, on the floor), soaked (a Trooper shot 16 times over 8 s, standing), husk (a Husk shot once in
// the chest), ten (10 Troopers each shot 3 times, for the cost: prints frame times). Add `&bloodflow=0` to the url for the
// old blood. The camera follows the body; the HUD, the gun and the lab panel are hidden.
import * as steady from './lib/steady.mjs';

export const before = page => (process.env.PERF ? undefined : steady.install(page, { seed: Number(process.env.SEED ?? 7) }));

export default async function proof(page, h0) {
  if (process.env.PERF) return perf(page);
  const h = steady.helpers(page, h0);
  await steady.ready(page);
  for (let i = 0; i < 600; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await steady.frames(page, 10, { grace: 30 });
  }
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  const name = process.env.CASE ?? 'stand';
  await page.evaluate(install);
  const ok = await page.evaluate(n => window.setup(n), name);
  if (!ok) return 'no spawn';
  await steady.frames(page, 40);
  await page.evaluate(n => window.go(n), name);
  if (!process.env.STILLS) return name;
  // Stills: the close views at 3, 8 and 16 s.
  const out = [];
  for (const t of [3, 8, 16]) {
    await steady.frames(page, Math.round(((t - (out.length ? [3, 8, 16][out.length - 1] : 0)) * 1000) / 16));
    for (const v of await page.evaluate(() => window.views())) {
      await page.evaluate(a => window.view(a), v);
      await steady.frames(page, 1);
      await h.shot(`${name}-${t}s-${v}`);
    }
    await page.evaluate(() => window.view(null));
    out.push(await page.evaluate(() => window.state()));
  }
  return out;
}

/**
 * PERF=1 (with CASE=ten): real time, not the frozen clock. 10 Troopers each shot three times, then 20 s of play: the frame
 * time, the surface blood's own CPU time a frame, and the blood-map layers uploaded a frame.
 */
async function perf(page) {
  for (let i = 0; i < 600; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await page.waitForTimeout(100);
  }
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  await page.evaluate(install);
  await page.evaluate(() => window.setup('ten'));
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    const sb = window.__op2.ctx.gore.surfaceBlood;
    const up = sb.update.bind(sb);
    window.P = { cpu: [], up: [], soak: [], walk: [], decay: [] };
    const wrap = (o, k, into) => { const f = o[k].bind(o); o[k] = (...a) => { const t = performance.now(); const r = f(...a); into.push(performance.now() - t); return r; }; };
    if (sb.pool?.paintSoak) wrap(sb.pool, 'paintSoak', window.P.soak);
    wrap(sb.pool, 'decayFreshness', window.P.decay);
    wrap(sb, 'stepDroplet', window.P.walk);
    sb.update = dt => {
      const t = performance.now();
      up(dt);
      window.P.cpu.push(performance.now() - t);
      window.P.up.push(sb.pool?.uploaded ?? -1);
    };
    window.go('ten');
  });
  await page.waitForTimeout(4000);
  await page.evaluate(() => { window.G.frames = []; for (const k in window.P) window.P[k].length = 0; });
  await page.waitForTimeout(20000);
  return page.evaluate(() => {
    const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return +(s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0).toFixed(3); };
    const mean = a => +(a.reduce((x, y) => x + y, 0) / Math.max(1, a.length)).toFixed(3);
    const sb = window.__op2.ctx.gore.surfaceBlood;
    return {
      frames: window.G.frames.length, frameMean: mean(window.G.frames), frameP95: q(window.G.frames, 0.95), frameP99: q(window.G.frames, 0.99),
      bloodCpuMean: mean(window.P.cpu), bloodCpuP99: q(window.P.cpu, 0.99), bloodCpuMax: q(window.P.cpu, 1),
      uploadsMean: mean(window.P.up), uploadsMax: q(window.P.up, 1),
      soaks: window.P.soak.length, soakMean: mean(window.P.soak), soakMax: q(window.P.soak, 1), walkSteps: window.P.walk.length, walkMax: q(window.P.walk, 1), walkSum: +window.P.walk.reduce((a, b) => a + b, 0).toFixed(1), decayMax: q(window.P.decay, 1),
      bodies: sb.activeBodies, live: sb.activeDroplets, near: sb.bodies.filter(b => b.active && b.near).length,
      alive: window.G.men.filter(m => m.alive).length,
    };
  });
}

/** Runs in the page. */
async function install() {
  const { ctx } = window.__op2;
  const P = ctx.player;
  window.__lab.settings.overlay = false;
  window.__lab.changed();
  ctx.viewmodel.root.visible = false;
  ctx.weapons.modifiers.bottomlessMag = true;
  P.modifiers.invulnerable = true;
  const cam = ctx.camera;
  const setZoom = cam.setZoom.bind(cam);
  cam.setZoom = () => {};
  const V = () => P.eye.clone().set(0, 0, 0);
  const G = (window.G = { start: P.position.clone(), yaw: P.yaw, men: [], plan: [], follow: null, t0: 0 });
  const B = { hips: 0, spine: 1, chest: 2, neck: 3, head: 4, upperArmL: 5, foreArmL: 6, handL: 7, upperArmR: 8, foreArmR: 9, handR: 10, thighL: 11, shinL: 12, footL: 13, thighR: 14, shinR: 15, footR: 16 };
  const now = () => ctx.time.elapsed;
  const wound = ctx.gore.wound.bind(ctx.gore);
  window.hits = [];
  ctx.gore.wound = (c, d, sev, o) => { window.hits.push(`${d.source} bone ${d.bone}`); return wound(c, d, sev, o); };

  const spawn = (id, at, ai, health) => {
    const e = window.__lab.spawner.place(id, at, ai);
    if (!e) return null;
    if (health) e.health = health;
    G.men.push(e);
    return e;
  };
  const ahead = (d, side = 0) => {
    const f = P.forward;
    const at = G.start.clone();
    at.x += f.x * d - f.z * side;
    at.z += f.z * d + f.x * side;
    return at;
  };
  const arm = gun => {
    const w = ctx.weapons;
    if (!w.owned.has(gun)) w.give(gun);
    for (const m of [...(w.fitted ?? [])]) w.fitMod(m, false);
    if (w.current !== gun) w.switchTo(gun);
  };
  // A shot: the player stands `dist` m from the spot along `side` (radians round the man from his front), aims and fires
  // for one frame. The camera goes back to following on the next frame.
  const local = (e, b, x, y, z) => e.char.bones[b].localToWorld(V().set(x, y, z));
  const shoot = (e, bone, off, dist, side) => {
    const target = local(e, bone, ...off);
    const fwd = V().set(Math.sin(e.yaw), 0, Math.cos(e.yaw));
    const cs = Math.cos(side), sn = Math.sin(side);
    const dir = V().set(fwd.x * cs - fwd.z * sn, 0, fwd.z * cs + fwd.x * sn);
    const at = target.clone().addScaledVector(dir, dist);
    at.y = G.start.y;
    eyeHeld = null;
    P.teleport(at, P.yaw);
    const d = target.clone().sub(P.eye);
    P.yaw = Math.atan2(-d.x, -d.z);
    P.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    ctx.input.simulate('fire', true);
    G.release = now() + 0.04;
    G.hold = now() + 0.06;
  };

  let eyeOwn = P.eyeHeight, eyeHeld = null;
  Object.defineProperty(P, 'eyeHeight', { get: () => eyeHeld ?? eyeOwn, set: v => { eyeOwn = v; } });
  // Camera at `dist` m from a bone, `side` radians round from the man's front, `above` m over the bone.
  const look = (e, bone, dist, side, above, fov = 40) => {
    setZoom(fov);
    const c = e.char.bones[bone].getWorldPosition(V());
    const fwd = V().set(Math.sin(e.yaw), 0, Math.cos(e.yaw));
    const cs = Math.cos(side), sn = Math.sin(side);
    const at = V().set(c.x + (fwd.x * cs - fwd.z * sn) * dist, G.start.y, c.z + (fwd.z * cs + fwd.x * sn) * dist);
    const dx = c.x - at.x, dz = c.z - at.z;
    eyeHeld = Math.max(0.12, c.y + above - at.y);
    P.teleport(at, Math.atan2(-dx, -dz));
    P.pitch = Math.atan2(c.y - (at.y + eyeHeld), Math.hypot(dx, dz));
  };
  // A body on the floor: the camera over it, looking down at the hips from the side.
  const lookDown = (e, dist, above, fov = 50) => {
    setZoom(fov);
    const c = e.char.bones[B.spine].getWorldPosition(V());
    const h = e.char.bones[B.head].getWorldPosition(V());
    const along = V().subVectors(h, c).setY(0).normalize();
    const at = V().set(c.x - along.z * dist, G.start.y, c.z + along.x * dist);
    eyeHeld = above;
    const dx = c.x - at.x, dz = c.z - at.z;
    P.teleport(at, Math.atan2(-dx, -dz));
    P.pitch = Math.atan2(c.y - (at.y + eyeHeld), Math.hypot(dx, dz));
  };

  const CASES = {
    stand: {
      setup() { return spawn('trooper', ahead(4), 'off', 100000); },
      plan: e => [[0.2, () => { arm('gimlet'); }], [1.2, () => shoot(e, B.chest, JSON.parse(process_off()), 3, Number(process_side()))]],
      cam: e => look(e, B.chest, 1.7, 0.25, 0.05, 45),
      views: ['front', 'side', 'legs'],
    },
    walk: {
      setup() { return spawn('trooper', ahead(4), 'patrol', 100000); },
      plan: e => [[0.2, () => { arm('gimlet'); }], [1.2, () => shoot(e, B.chest, [0.07, 0.1, 0], 3, 0.6)]],
      cam: e => look(e, B.chest, 2.2, 0.3, 0.0, 50),
      views: ['front', 'side', 'legs'],
    },
    floor: {
      setup() { return spawn('trooper', ahead(4), 'off'); },
      plan: e => [[0.2, () => { arm('shotgun'); }], [1.2, () => shoot(e, B.chest, [0.05, -0.08, 0.1], 2.0, 0.3)]],
      cam: e => (G.fired && now() > G.fired + 0.8 ? lookDown(e, 1.05, 1.0, 50) : look(e, B.chest, 2.6, 0.5, 0.1, 55)),
      views: ['down', 'low'],
    },
    soaked: {
      setup() { return spawn('trooper', ahead(4), 'off', 100000); },
      plan: e => {
        const spots = [
          [B.chest, [0.05, -0.08, 0.1]], [B.spine, [0.06, 0.02, 0.1]], [B.chest, [-0.05, -0.08, 0.1]], [B.thighL, [0, -0.15, 0]],
          [B.spine, [-0.05, 0.05, 0.1]], [B.hips, [-0.06, 0.0, 0.1]], [B.thighR, [0, -0.12, 0]], [B.spine, [0.0, -0.04, 0.1]],
          [B.chest, [0.08, -0.04, 0.1]], [B.hips, [0.05, 0.02, 0.1]], [B.spine, [0, 0.1, 0.1]], [B.chest, [-0.08, -0.02, 0.1]],
          [B.thighL, [0, -0.28, 0]], [B.thighR, [0, -0.3, 0]], [B.spine, [0.08, 0.0, 0.1]], [B.chest, [0.0, -0.1, 0.1]],
        ];
        const p = [[0.2, () => { arm('gimlet'); }]];
        spots.forEach(([b, off], i) => p.push([1.2 + i * 0.5, () => shoot(e, b, off, 3, 0.3 * (i % 2 ? -1 : 1))]));
        return p;
      },
      cam: e => look(e, B.spine, 2.2, 0.2, 0.15, 55),
      views: ['front', 'side', 'back', 'legs'],
    },
    husk: {
      setup() { return spawn('husk', ahead(4), 'off', 100000); },
      plan: e => [[0.2, () => { arm('gimlet'); }], [1.2, () => shoot(e, B.chest, [0.03, 0.1, 0], 3, 0.0)]],
      cam: e => look(e, B.chest, 1.7, 0.25, 0.05, 45),
      views: ['front', 'side', 'legs'],
    },
    ten: {
      setup() {
        let e = null;
        for (let i = 0; i < 10; i++) e = spawn('trooper', ahead(5 + (i % 5) * 1.2, ((i / 5) | 0) * 2.4 - 1.2 + (i % 5) * 0.2), i % 2 ? 'patrol' : 'off', 100000) ?? e;
        return e;
      },
      plan: () => {
        const p = [[0.2, () => { arm('gimlet'); }]];
        G.men.forEach((m, i) => {
          for (let k = 0; k < 3; k++) p.push([1.0 + i * 0.3 + k * 0.1, () => shoot(m, [B.chest, B.spine, B.thighL][k], [0.05, 0.05, 0], 3, 0.6)]);
        });
        return p;
      },
      cam: () => { eyeHeld = null; setZoom(null); P.teleport(G.start, G.yaw); P.pitch = -0.05; },
      views: [],
    },
  };

  function process_off() { return new URLSearchParams(location.search).get('off') ?? '[0.05,-0.08,0.1]'; }
  function process_side() { return new URLSearchParams(location.search).get('side') ?? '0.3'; }
  window.setup = name => {
    ctx.enemies.reset();
    window.__lab.spawner.clearBodies();
    P.teleport(G.start, G.yaw);
    G.case = CASES[name];
    G.e = G.case.setup();
    if (!G.e) return false;
    // He takes every round as it comes, without flinching away from the camera (wound rules untouched).
    if (name !== 'floor') ctx.enemies.model.react = () => {};
    return true;
  };

  // The frame loop: run the plan on the game's clock, keep the camera on the body.
  window.go = () => {
    G.t0 = now();
    G.plan = G.case.plan(G.e).map(([t, f]) => ({ at: G.t0 + t, f }));
    G.frames = [];
    let last = performance.now();
    const tick = () => {
      const t = now();
      const ms = performance.now() - last;
      last = performance.now();
      G.frames.push(ms);
      while (G.plan.length && G.plan[0].at <= t) {
        const s = G.plan.shift();
        s.f();
        G.fired = t;
      }
      if (G.release && t >= G.release) { ctx.input.simulate('fire', false); G.release = 0; }
      if (!G.view && !(G.hold && t < G.hold)) G.case.cam(G.e);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  window.views = () => G.case.views;
  window.view = v => {
    G.view = v;
    const e = G.e;
    if (v === 'front') look(e, B.chest, 1.2, 0.2, 0.05, 40);
    else if (v === 'side') look(e, B.chest, 1.2, 1.4, 0.05, 40);
    else if (v === 'back') look(e, B.chest, 1.2, Math.PI, 0.05, 40);
    else if (v === 'legs') look(e, B.thighL, 1.4, 0.4, -0.1, 45);
    else if (v === 'down') lookDown(e, 1.1, 1.1, 45);
    else if (v === 'low') lookDown(e, 1.3, 0.45, 45);
  };

  window.state = () => {
    const sb = ctx.gore.surfaceBlood;
    const tr = sb?.bodies?.find(b => b.char === G.e.char);
    return { ends: sb?.ends, bled: tr?.bled?.toFixed(2), near: tr?.near, em: tr?.emitters.filter(x => x.active).map(x => `t${x.tier} r${x.soakRadius.toFixed(3)}/${x.maxRadius} ${x.zone}`).join(' | '), hits: window.hits.splice(0).join(', '), t: (now() - G.t0).toFixed(1), alive: G.e.alive, spawned: sb?.dropletsSpawned, detached: sb?.dropletsDetached, live: sb?.activeDroplets };
  };
}
