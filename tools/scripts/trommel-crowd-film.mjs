// A burst from the Trommel into a packed crowd on the Test Range, on a fixed clock, one camera a run: the same burst every time.
//   ANGLE=side node tools/shot.mjs --port <yours> --url "/?map=range&contract=outpost" --w 1920 --h 1080 --wait 0 --timeout 900 \
//     --script tools/scripts/trommel-crowd-film.mjs --out <folder>/x.png        (writes f0000.jpg on beside --out, 60 a second)
// MODS=a,b fits mods, COUNT men, HOLD seconds on the trigger (the spin-up is in it), FROM/UNTIL seconds filmed (0: the trigger),
// TROOPS=conscript fills the crowd with unarmoured men (else troopers and gunners as issued).
// ADS=1 aims down the fitted sight (with ANGLE=fp; the barrels are then up to speed before the trigger).
// SLOW=4 films at a quarter speed, STILLS=0.5,1 writes only those moments. SOUND=1: no pictures, the burst in real time (tools/clip.mjs).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Camera and what it looks at, metres from the middle of the crowd (x right, z toward the shooter), at the start and the end. */
const ANGLES = {
  fp: null,
  shoulder: { from: [1.7, 1.9, 12.7], to: [1.4, 1.8, 12.2], at: [-0.1, 0.95, 0], fov: 38 },
  side: { from: [-5.6, 1.35, 1.4], to: [-5.2, 1.3, 1.0], at: [0, 0.95, 0], fov: 50 },
  front: { from: [2.9, 1.5, 5.0], to: [2.5, 1.4, 4.5], at: [0, 0.95, 0], fov: 50 },
  behind: { from: [-1.9, 1.75, -5.4], to: [-1.6, 1.65, -5.0], at: [0.1, 1.0, 0.8], fov: 52 },
  above: { from: [0.6, 6.4, 3.6], to: [0.4, 5.9, 3.2], at: [0, 0.5, -0.1], fov: 50 },
  close: { from: [-2.6, 1.3, 2.9], to: [-2.35, 1.25, 2.6], at: [-0.2, 1.05, 0.9], fov: 44 },
  after: { from: [-3.6, 1.9, 3.6], to: [3.4, 2.1, 3.4], at: [0, 0.25, 0], fov: 48 },
};
const env = process.env;
const list = (k, d) => (env[k] ?? d).split(',').filter(Boolean);
const CFG = {
  ads: !!env.ADS, troops: env.TROOPS ?? '', mods: list('MODS', 'trommelTwin,trommelGear,trommelMotor'), count: +(env.COUNT ?? 20), hold: +(env.HOLD ?? 3.1),
  from: +(env.FROM ?? 0), until: +(env.UNTIL ?? 6), slow: +(env.SLOW ?? 1), stills: list('STILLS', '').map(Number), cam: ANGLES[env.ANGLE ?? 'side'],
};

export async function before(page) {
  await page.addInitScript(() => {
    let seed = 41;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    localStorage.setItem('op2.settings.v1', JSON.stringify({ music: 0, quality: 3, autoQuality: false }));
    localStorage.setItem('op2.played.v1', '1');
  });
}

/** Puts the crowd, the shooter and the lamps up. Leaves `__crowd` in the page: `aim(t)` and what is filmed. */
const setup = async o => {
  const { ctx } = window.__op2, lab = window.__lab, p = ctx.player, V = p.eye.constructor, w = ctx.weapons;
  Object.assign(lab.settings, { ai: 'off', overlay: false, progression: false });
  ctx.render.dynamicResolution.enabled = false;
  p.modifiers.invulnerable = true;
  if (ctx.bulletCam) ctx.bulletCam.enabled = false;
  ctx.enemies.reset();
  lab.spawner.clearBodies();
  const C = new V(0, 0, 3), dist = 10;
  p.teleport(new V(0, 0.1, C.z + dist), 0);
  w.give('buzzsaw');
  w.switchTo('buzzsaw');
  for (const m of [...w.fitted]) if (m.startsWith('trommel')) w.fitMod(m, false);
  for (const m of o.mods) { w.grantMod(m); w.fitMod(m, true); }
  const a = w.ammo('buzzsaw');
  a.mag = w.packFed ? 0 : a.magSize; a.reserve = a.maxReserve;
  let moon;
  ctx.render.scene.traverse(x => { if (x.isDirectionalLight) moon ??= x; });
  for (const [at, power, rgb] of [[[4, 7, 6], 2.6, [1, 0.96, 0.9]], [[-6, 4, 2], 1.3, [0.8, 0.88, 1]], [[1, 3, -7], 1.1, [0.85, 0.9, 1]]]) {
    const l = new moon.constructor();
    l.color.setRGB(...rgb); l.intensity = power; l.castShadow = false;
    l.position.set(C.x + at[0], at[1], C.z + at[2]); l.target.position.set(C.x, 1, C.z);
    ctx.render.scene.add(l, l.target);
  }
  // Shoulder to shoulder, five to a rank, every other rank stepped over half a man.
  const men = [];
  const kinds = ['trooper', 'trooper', 'gunner', 'trooper', 'smg'];
  for (let i = 0; i < o.count; i++) {
    const rank = Math.floor(i / 5), file = i % 5;
    const at = new V(C.x + (file - 2) * 0.68 + (rank % 2 ? 0.17 : -0.17), 0, C.z + 1.2 - rank * 0.8);
    let e = null;
    // TROOPS=conscript: the Outpost's own men short of plate, in a field cap or bareheaded, without a plate on them.
    if (o.troops === 'conscript') e = lab.spawner.variant('rifleman', 'off', at, 'conscript');
    else try { e = lab.spawner.place(kinds[(i * 3 + rank) % 5], at, 'off'); } catch { /* not a kind here */ }
    e ??= lab.spawner.place('trooper', at, 'off');
    if (e) men.push(e);
  }
  const count = { fired: 0, kills: 0, firstKill: 0, lastKill: 0, severed: 0 };
  let t = -9;
  ctx.events.on('weapon:fired', () => count.fired++);
  ctx.events.on('enemy:killed', () => { count.kills++; count.firstKill ||= t; count.lastKill = t; });
  window.__crowd = {
    C, men, count,
    clock(now) { t = now; },
    /** The muzzle walks across the crowd and back, chest to belt, as a man hosing it down would. */
    aim() {
      const s = Math.max(0, t - 0.5), x = C.x - Math.cos(s * 3.1) * 1.75, y = 1.12 + Math.sin(s * 5.3) * 0.2 - s * 0.08;
      const dx = x - p.eye.x, dy = y - p.eye.y, dz = C.z + 0.9 - p.eye.z;
      p.yaw = Math.atan2(-dx, -dz);
      p.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    },
  };
  return { stood: men.length, mag: a.mag, reserve: a.reserve, armoured: men.filter(e => e.plates.length).length, plates: men.reduce((n, e) => n + e.plates.length, 0), health: men[0]?.maxHealth };
};

const ready = page => page.waitForFunction(() => window.__op2?.game.state === 'playing' && !!window.__lab, null, { timeout: 200000 });

export default async function film(page, h) {
  await ready(page);
  if (env.SOUND) {
    const made = await page.evaluate(setup, CFG);
    await h.sleep(1500);
    return made;
  }
  // The clock is ours from before the crowd is up, so every run steps the same.
  await page.evaluate(() => {
    const { ctx, game } = window.__op2;
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    window.__step = dt => { tick(dt); frame(true); };
  });
  const made = await page.evaluate(setup, CFG);
  await page.evaluate(async o => {
    const { ctx } = window.__op2, r = ctx.render, crowd = window.__crowd, p = ctx.player, V = p.eye.constructor;
    const camera = r.camera, plain = r.render.bind(r), canvas = r.renderer.domElement;
    crowd.clock(-2);
    ctx.weapons.aimHold = true;
    if (o.ads) ctx.input.simulate('aim', true);
    for (let i = 0; i < 90; i++) { crowd.aim(); for (const e of crowd.men) e.yaw = Math.atan2(p.position.x - e.position.x, p.position.z - e.position.z); window.__step(1 / 60); if (i % 15 === 0) await new Promise(f => setTimeout(f, 30)); }
    let stand = null;
    if (o.cam) {
      // The player has no body of his own out here: a man behind his eye holds the gun, for the picture only.
      const { heldModel } = await import('/src/weapons/heldModel.ts');
      const e = window.__lab.spawner.place('trooper', new V(p.position.x, 0, p.position.z + 0.55), 'off');
      e.health = e.maxHealth = 1e9;
      e.yaw = Math.PI;
      const held = heldModel(ctx.viewmodel, 'buzzsaw', o.mods);
      r.scene.add(held.root);
      const own = (e.char.props ?? []).filter(x => !/helmet|headgear/i.test(x.object.name)).map(x => x.object);
      stand = { e, held, own, hand: own.find(x => x.parent)?.parent, at: new V(), muzzle: new V(), dir: new V() };
      // The rounds and the brass leave his gun, not the player's unseen one.
      ctx.viewmodel.muzzle = out => out.copy(stand.muzzle);
      ctx.viewmodel.ejectPort = out => out.set(0.2, 0.02, -0.12).applyMatrix4(held.root.matrixWorld);
      ctx.events.on('weapon:fired', () => {
        ctx.fx.muzzleFlash(stand.muzzle, stand.dir, 'rotary', { world: true, barrel: 0, pattern: o.mods.includes('trommel12') ? 'trommel12' : undefined });
      });
      crowd.stand = stand;
    }
    let u = 0;
    const eye = new V(), look = new V();
    r.render = (...args) => {
      if (stand) {
        stand.dir.set(-Math.sin(p.yaw) * Math.cos(p.pitch), Math.sin(p.pitch), -Math.cos(p.yaw) * Math.cos(p.pitch));
        for (const x of stand.own) x.visible = false;
        // `heldModel` stands on the right palm.
        if (stand.hand) { stand.hand.updateWorldMatrix(true, false); stand.at.setFromMatrixPosition(stand.hand.matrixWorld); }
        stand.held.root.position.copy(stand.at);
        stand.held.root.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
        stand.held.root.updateMatrixWorld(true);
        stand.muzzle.copy(stand.held.muzzle);
        if (o.mods.includes('trommelTwin') && crowd.count.fired % 2) stand.muzzle.x += 0.16;
        stand.muzzle.applyMatrix4(stand.held.root.matrixWorld);
      }
      if (!o.cam) return plain(...args);
      const keep = [camera.position.clone(), camera.quaternion.clone(), camera.fov, r.viewScene.visible];
      const torch = ctx.viewmodel.torch, lit = torch?.visible;
      if (torch) torch.visible = false;
      const k = u * u * (3 - 2 * u);
      eye.set(...o.cam.from).lerp(look.set(...o.cam.to), k).add(crowd.C);
      camera.position.copy(eye);
      camera.up.set(0, 1, 0);
      camera.lookAt(look.set(...o.cam.at).add(crowd.C));
      camera.fov = o.cam.fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      r.viewScene.visible = false;
      plain(...args);
      if (torch) torch.visible = lit;
      camera.position.copy(keep[0]); camera.quaternion.copy(keep[1]); camera.fov = keep[2];
      camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      r.viewScene.visible = keep[3];
    };
    for (let i = 0; i < 20; i++) { crowd.aim(); window.__step(1 / 60); }
    let t = 0;
    crowd.clock(0);
    crowd.facing = crowd.men.map(e => [+e.yaw.toFixed(2), +new V(0, 0, 1).transformDirection(e.char.root.matrixWorld).z.toFixed(2), +new V(0, 0, 1).transformDirection(e.char.bones[2].matrixWorld).z.toFixed(2), e.physical, e.char.root.rotation.toArray().slice(0, 3).map(v => (+v).toFixed(2)).join('/')]);
    window.__film = async n => {
      const out = [];
      for (let i = 0; i < n && t < o.until; i++) {
        const filming = t >= o.from - 1e-6;
        const dt = 1 / 60 / (filming ? o.slow : 1);
        crowd.clock(t);
        crowd.aim();
        ctx.input.simulate('fire', t < o.hold);
        u = Math.max(0, Math.min(1, (t - o.from) / (o.until - o.from)));
        window.__step(dt);
        if (!o.stills.length ? filming : o.stills.some(s => t <= s && s < t + dt)) out.push(canvas.toDataURL('image/jpeg', 0.95).split(',')[1]);
        t += dt;
      }
      return { out, done: t >= o.until };
    };
  }, CFG);
  let n = 0;
  for (;;) {
    const { out, done } = await page.evaluate(k => window.__film(k), 15);
    for (const raw of out) writeFileSync(join(h.outDir, `f${String(n++).padStart(4, '0')}.jpg`), Buffer.from(raw, 'base64'));
    if (done) break;
  }
  return { ...made, frames: n, ...await page.evaluate(() => ({ ...window.__crowd.count, facing: window.__crowd.facing.map(String), standing: window.__crowd.men.filter(e => e.alive && !e.downed).length, down: window.__crowd.men.filter(e => e.alive && e.downed).length })) };
}

/** tools/clip.mjs, SOUND=1: the same burst in real time. */
export async function during(page) {
  await page.evaluate(o => {
    const { ctx } = window.__op2, start = performance.now();
    const step = () => {
      const t = (performance.now() - start) / 1000;
      window.__crowd.clock(t);
      window.__crowd.aim();
      ctx.input.simulate('fire', t < o.hold);
      if (t < o.until) requestAnimationFrame(step);
    };
    step();
  }, CFG);
}
