// The Office coming apart under fire: fixed scenes with real guns, and the cost of them. Same scenes on any build, so it gives
// before and after pictures.
//
//   SHOOT=columns node tools/shot.mjs --port <yours> --url "/?contract=crucible&map=office&autostart=1&dev=1" --dpr 2 --w 1440 --h 900 \
//     --script tools/scripts/office-shootout.mjs --out tools/out/<you>/after.png --wait 500 --timeout 240
//   Motion: SHOOT=columns SHOOT_START=1 node tools/sheet.mjs ... --script tools/scripts/office-shootout.mjs --frames 96 --every 32 --video x.mp4
//
// SHOOT: a name in SCENES, several with commas, or `perf` (intact view, then 10 s of automatic fire and a rocket with 20 enemies).
// Env: SHOOT_START=1 only starts the scene (sheet.mjs captures it). SHOOT_QUALITY=0..3 sets the graphics level first.
const SCENES = {
  // at, aim points swept in order while the trigger is held, gun, seconds of fire.
  columns: { at: [3.6, 0, 7.6], aim: [[-0.5, 1.2, 11.55], [0.5, 1.7, 11.55], [-0.45, 2.2, 11.55], [0.5, 2.5, 11.55], [-0.4, 1.5, 11.55]], gun: 'gimlet', hold: 2.3, look: [0.4, 1.6, 11.6] },
  columnshot: { at: [3.4, 0, 9.4], aim: [[-0.3, 1.3, 11.55], [0.4, 1.9, 11.55]], gun: 'shotgun', hold: 3.2, look: [0.3, 1.6, 11.6] },
  // Close views of one face: what a burst leaves behind.
  wallclose: { at: [10.6, 0, 12.6], aim: [[14, 1.3, 11.9], [14, 2.1, 12.5], [14, 1.5, 13]], gun: 'gimlet', hold: 1.8, look: [14, 1.6, 12.5] },
  columnclose: { at: [2.4, 0, 10], aim: [[0.45, 1.2, 11.7], [0.3, 2.1, 11.6], [0.1, 1.4, 11.55]], gun: 'gimlet', hold: 2, look: [0.3, 1.6, 11.7] },
  drywall: { at: [-7, 0, 6.4], aim: [[-4.15, 1.4, 5.6], [-4.15, 2, 6.6]], gun: 'smg', hold: 1.8, look: [-4.15, 1.6, 6.1] },
  lobbywall: { at: [6, 0, 9.5], aim: [[14, 1.2, 10.2], [14, 2.3, 16.2]], gun: 'gimlet', hold: 2.2, look: [14, 1.7, 13.5] },
  blast: { at: [-5.6, 0, 1.4], aim: [[-13.8, 1.5, -0.6]], gun: 'rocket', hold: 0.2, look: [-13.8, 1.5, -0.4] },
  columnblast: { at: [6, 0, 7], aim: [[10, 1.6, 11.5]], gun: 'rocket', hold: 0.2, look: [10.4, 1.6, 12] },
  corridor: { at: [-20, 0, -4], aim: [[-14.5, 1.3, -6], [-10.8, 1.9, -6]], gun: 'smg', hold: 2.4, look: [-13, 1.5, -6] },
  cabinet: { at: [-12, 0, 1.2], aim: [[-12.4, 0.95, -1.3], [-11.4, 0.6, -1.3]], gun: 'shotgun', hold: 4.6, look: [-12, 0.7, -1.4] },
  sweep: { at: [4.6, 4.4, 8], aim: [[1, 5.2, 11.9], [8, 5.0, 11.7], [15, 5.2, 11.8]], gun: 'smg', hold: 3.2, look: [8, 5.0, 12.5] },
  lamp: { at: [11, 4.4, 9.5], lamps: [14, 12.5, 4], gun: 'smg', hold: 1.8, look: [14, 7.6, 12.8] },
  // A small office with a few fittings: all of them out.
  dark: { at: [-9.6, 0, 1.6], lamps: [-9.6, 0, 4], gun: 'smg', hold: 1.8, look: [-9.6, 2.4, -1.6] },
  ceiling: { at: [2, 4.4, 9], aim: [[4, 8.4, 11.6], [7.4, 8.4, 12.2], [6.4, 8.4, 10.2]], gun: 'gimlet', hold: 2.6, look: [6, 7.6, 11.5] },
  shelf: { at: [10, 0, -10.4], aim: [[13.6, 0.4, -14.6], [13.6, 2.0, -13.8]], gun: 'gimlet', hold: 2.4, look: [13.4, 1.0, -14.2] },
  gates: { at: [11.2, 0, 7.9], aim: [[9.2, 0.6, 4.4], [10, 0.7, 4.9], [10, 0.35, 4.6], [10.7, 0.6, 4.4], [11.5, 0.7, 4.9], [11.5, 0.3, 4.4]], gun: 'gimlet', hold: 3.4, look: [10.2, 0.5, 4.4] },
  gatesblast: { at: [9.4, 0, 11], aim: [[10, 0.4, 4.9]], gun: 'rocket', hold: 0.2, look: [10.4, 0.6, 4.4] },
  sofa: { at: [1, 0, 8.4], aim: [[-3.4, 0.6, 7.2], [-3.4, 0.6, 8.9]], gun: 'smg', hold: 1.6, look: [-3.4, 0.6, 8] },
  reception: { at: [5, 0, 10.5], aim: [[2.4, 0.8, 5.4], [7.6, 0.8, 5.4]], gun: 'gimlet', hold: 2.6, look: [5, 0.8, 5.2] },
  breakroom: { at: [-16, 0, 15.5], aim: [[-23.5, 0.6, 5.4]], gun: 'rocket', hold: 0.2, look: [-22, 0.9, 5] },
  meeting: { at: [-5.4, 4.4, 6.6], aim: [[-9, 5.0, 3.6], [-11, 5.0, 2.6]], gun: 'shotgun', hold: 2.2, look: [-9.6, 5.0, 3] },
  blinds: { at: [8, 4.4, 11], aim: [[4, 7.35, 17.6], [7, 7.3, 17.6], [11.6, 7.35, 17.6]], gun: 'smg', hold: 1.6, look: [8, 6.9, 17.6] },
  sprinkler: { at: [6, 4.4, 9], leak: 'sprinkler', gun: 'smg', hold: 1.2 },
  pipe: { at: [49, 0, 4], leak: 'pipe', gun: 'gimlet', hold: 0.9 },
  car: { at: [47.6, 0, 7.6], aim: [[44.6, 0.6, 5.3], [42.4, 0.75, 5.3]], gun: 'gimlet', hold: 1.6, look: [43.6, 0.7, 5] },
  carpet: { at: [-9, 0, 14], aim: [[-9.5, 0, 11.8], [-8, 0, 11.4]], gun: 'smg', hold: 1.4, look: [-8.8, 0.1, 11.6] },
  garage: { at: [49.2, 0, 2.2], aim: [[46.4, 1.1, -0.25], [46.4, 1.9, 0.25], [46.4, 1.4, 0.3]], gun: 'gimlet', hold: 2.2, look: [46.4, 1.4, 0] },
};

export async function start(page, name) {
  await page.evaluate(([scene, quality]) => {
    const { ctx, game } = window.__op2;
    if (quality !== null) ctx.render.setQuality?.(quality);
    ctx.waves.update = () => {};
    for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw ? ctx.enemies.withdraw(e) : ctx.enemies.despawn?.(e);
    const p = ctx.player;
    if (scene.lamps) {
      const [x, z, n] = scene.lamps, parts = ctx.world.objects.props.parts?.parts ?? [], y = scene.at[1];
      const near = parts.filter(q => q.spec.stuff === 'lamp' && q.c.y > y + 2 && q.c.y < y + 4.3).sort((a, b) => Math.hypot(a.c.x - x, a.c.z - z) - Math.hypot(b.c.x - x, b.c.z - z)).slice(0, n);
      scene.aim = near.length ? near.sort((a, b) => a.c.x - b.c.x || a.c.z - b.c.z).map(q => [q.c.x, q.c.y, q.c.z]) : [[x, y + 3.95, z], [x + 1, y + 3.95, z]];
    }
    if (scene.leak) {
      const near = (ctx.world.objects.props.parts?.parts ?? []).filter(q => q.spec.leak === scene.leak && q.c.y > scene.at[1] + 2 && q.c.y < scene.at[1] + 4.3)
        .sort((a, b) => Math.abs(Math.hypot(a.c.x - scene.at[0], a.c.z - scene.at[2]) - 5) - Math.abs(Math.hypot(b.c.x - scene.at[0], b.c.z - scene.at[2]) - 5)).slice(0, 2);
      scene.aim = near.length ? near.map(q => [q.c.x, q.c.y, q.c.z]) : [[scene.at[0], scene.at[1] + 3.4, scene.at[2] + 5]];
      scene.look = [scene.aim[0][0], scene.at[1] + 2.1, scene.aim[0][2]];
    }
    p.modifiers.invulnerable = true;
    ctx.weapons.modifiers.bottomlessMag = true;
    ctx.weapons.give(scene.gun);
    ctx.weapons.switchTo(scene.gun);
    p.teleport(p.position.clone().set(scene.at[0], scene.at[1] + 0.1, scene.at[2]), 0);
    const face = (x, y, z) => {
      p.yaw = Math.atan2(-(x - p.eye.x), -(z - p.eye.z));
      p.pitch = Math.atan2(y - p.eye.y, Math.hypot(x - p.eye.x, z - p.eye.z));
    };
    face(...scene.look);
    void game;
    window.__shoot = { face, scene, state: 'ready', fire() {
      const t0 = ctx.time.elapsed;
      this.state = 'firing';
      ctx.input.simulate('fire', true);
      const step = () => {
        const t = (ctx.time.elapsed - t0) / scene.hold;
        if (t >= 1) {
          ctx.input.simulate('fire', false);
          this.state = 'done';
          const from = [p.yaw, p.pitch];
          face(...scene.look);
          const to = [p.yaw, p.pitch], t1 = ctx.time.elapsed;
          const ease = () => {
            const k = Math.min(1, (ctx.time.elapsed - t1) / 0.5), s = k * k * (3 - 2 * k);
            p.yaw = from[0] + (to[0] - from[0]) * s;
            p.pitch = from[1] + (to[1] - from[1]) * s;
            if (k < 1) requestAnimationFrame(ease);
          };
          ease();
          return;
        }
        // A pump gun wants a pull for every shell.
        if (scene.gun === 'shotgun') ctx.input.simulate('fire', (ctx.time.elapsed - t0) % 0.62 < 0.3);
        const n = scene.aim.length - 1, u = Math.min(n, t * n), i = Math.min(Math.max(0, n - 1), Math.floor(u)), f = u - i;
        const a = scene.aim[i], b = scene.aim[Math.min(n, i + 1)];
        face(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f);
        requestAnimationFrame(step);
      };
      step();
    } };
  }, [SCENES[name], process.env.SHOOT_QUALITY ? Number(process.env.SHOOT_QUALITY) : null]);
}

async function playing(page, h) {
  for (let i = 0; i < 120 && !(await page.evaluate(() => window.__op2?.game?.state === 'playing')); i++) await h.sleep(500);
}

const stats = () => {
  const o = window.__op2.ctx.world.objects;
  return { props: { ...o.props.stats }, debris: o.props.debris.pieces, bodies: o.props.debris.bodies, facing: { ...o.facing?.stats, instances: o.facing?.root.geometry.instanceCount, visible: o.facing?.root.visible }, parts: o.props.parts?.stats, calls: window.__op2.ctx.render.lastCalls ?? window.__op2.ctx.render.drawCalls };
};

async function perf(page, h) {
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.waves.update = () => {};
    for (const e of [...ctx.enemies.alive]) ctx.enemies.despawn(e);
    ctx.player.modifiers.invulnerable = true;
    ctx.weapons.modifiers.bottomlessMag = true;
    ctx.weapons.give('gimlet'); ctx.weapons.give('rocket'); ctx.weapons.switchTo('gimlet');
  });
  // Frame gap (vsync-bound unless OP2_UNCAPPED=1) and the game's own time per frame.
  // SHOOT_GPU=1 (with OP2_UNCAPPED=1) waits for the GPU at the end of each frame, so the gap is the whole cost of a frame.
  const measure = (seconds, fire) => page.evaluate(([seconds, fire, sync]) => new Promise(done => {
    const { ctx, game } = window.__op2;
    const p = ctx.player, frames = [], work = [], calls = [], tris = [];
    const t0 = performance.now();
    let last = t0, rocket = false;
    if (fire) ctx.input.simulate('fire', true);
    const step = now => {
      work.push(game.cpuMs);
      if (sync) {
        const gl = ctx.render.renderer.getContext(), bound = gl.getParameter(gl.FRAMEBUFFER_BINDING);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        gl.bindFramebuffer(gl.FRAMEBUFFER, bound);
      }
      frames.push(now - last); last = now;
      const info = ctx.render.renderer.info.render;
      calls.push(ctx.render.lastCalls ?? info.calls); tris.push(ctx.render.lastTriangles ?? info.triangles);
      const t = (now - t0) / 1000;
      if (fire) {
        window.__crowd();
        p.yaw = fire.yaw + Math.sin(t * 1.1) * 0.75;
        p.pitch = -0.12 + Math.sin(t * 2.3) * 0.16;
        if (!rocket && t > seconds * 0.5) {
          rocket = true;
          ctx.combat.explode(p.position.clone().set(15, 5, 12.5), { radius: 6, damage: 160, kind: 'rocket', source: 'rocket', team: 'player' });
        }
      }
      if (t < seconds) { requestAnimationFrame(step); return; }
      if (fire) ctx.input.simulate('fire', false);
      const q = (a, x) => +[...a].sort((m, n) => m - n)[Math.min(a.length - 1, Math.floor(a.length * x))].toFixed(2);
      frames.shift();
      done({ n: frames.length, median: q(frames, 0.5), p95: q(frames, 0.95), p99: q(frames, 0.99), worst: q(frames, 1), workMedian: q(work, 0.5), workP95: q(work, 0.95), workWorst: q(work, 1),
        calls: q(calls, 0.5), callsMax: q(calls, 1), tris: q(tris, 0.5), enemies: ctx.enemies.alive.length });
    };
    requestAnimationFrame(step);
  }), [seconds, fire, !!process.env.SHOOT_GPU]);
  const stand = (x, y, z, yaw) => page.evaluate(([x, y, z, yaw]) => {
    const p = window.__op2.ctx.player;
    p.teleport(p.position.clone().set(x, y + 0.1, z), yaw); p.yaw = yaw; p.pitch = -0.06;
  }, [x, y, z, yaw]);
  const out = {};
  // SHOOT_FIRE=1: only the fight, for perf-trace.mjs.
  if (!process.env.SHOOT_FIRE) for (const [name, x, y, z, yaw] of [['open', 4.6, 4.4, 8, -2.35], ['lobby', 5, 0, 16.5, 0]]) {
    await stand(x, y, z, yaw);
    await h.sleep(1500);
    out[name] = await measure(5, null);
    await h.shot(`perf-${name}`);
  }
  await stand(4.6, 4.4, 8, -2.35);
  await page.evaluate(crowd => {
    const { ctx } = window.__op2;
    const V = ctx.player.position.clone();
    let n = 0;
    // Twenty at all times (SHOOT_CROWD): whoever is shot dead is replaced.
    window.__crowd = () => {
      for (let i = ctx.enemies.alive.length; i < crowd; i++, n++) {
        const e = ctx.enemies.spawn('husk', V.clone().set(12 + (n % 5) * 3, 4.5, 4 + Math.floor((n % 20) / 5) * 3.4));
        if (e) e.health = e.maxHealth = 1e6;
      }
    };
    window.__crowd();
  }, Number(process.env.SHOOT_CROWD ?? 20));
  await h.sleep(600);
  out.fire = await measure(10, { yaw: -2.35 });
  if (process.env.SHOOT_FIRE) return out;
  await h.shot('perf-fire');
  out.after = await measure(4, null);
  out.report = await page.evaluate(() => {
    const r = window.__op2.ctx.world.report, s = window.__op2.ctx.render.volume?.stats;
    return { totalMs: r.totalMs, authorMs: r.authorMs, triangles: r.triangles, meshes: r.meshes, navNodes: r.navNodes, navRemoved: r.navRemoved, colliders: r.colliders, lightBakeMs: r.lightBakeMs, volume: s };
  });
  return out;
}

/** A named level is held from the first frame: no automatic step down in the middle of a measurement. */
export async function before(page) {
  if (!process.env.SHOOT_QUALITY) return;
  await page.addInitScript(quality => localStorage.setItem('op2.settings.v1', JSON.stringify({ quality, autoQuality: false })), Number(process.env.SHOOT_QUALITY));
}

export default async function shootout(page, h) {
  await playing(page, h);
  const names = (process.env.SHOOT ?? 'columns').split(',');
  const out = {};
  for (const name of names) {
    if (name === 'perf') { out.perf = await perf(page, h); continue; }
    await start(page, name);
    await h.sleep(1400);
    if (process.env.SHOOT_START) { await page.evaluate(() => window.__shoot.fire()); return; }
    await h.shot(`${name}-0`);
    await page.evaluate(() => window.__shoot.fire());
    await h.sleep(SCENES[name].hold * 550);
    await h.shot(`${name}-1`);
    for (let i = 0; i < 40 && (await page.evaluate(() => window.__shoot.state)) !== 'done'; i++) await h.sleep(100);
    await h.sleep(550);
    await h.shot(`${name}-2`);
    await h.sleep(3500);
    await h.shot(`${name}-3`);
    out[name] = await page.evaluate(stats);
  }
  return out;
}
