// Temporary cavitation in real play (docs/notes/wounds.md, "Temporary cavitation"): the Cavitation slider saved in the real
// settings store, a real enemy on a real contract's rules, a real round from the player's gun, and what reaches the skin.
//
//   node tools/shot.mjs --port <yours> --url "/?map=range&contract=outpost" --script tools/scripts/cavitation-live.mjs \
//     --dpr 2 --w 1440 --h 900 --wait 500 --timeout 240 --out tools/out/cavitation/realplay.png
//
// CAV_STRENGTH: the slider's value, saved in the real settings store before the page loads (10). CAV_ENEMY: who is shot
// (trooper; husk for the Crucible's). CAV_GUN: awl or harrow. CAV_DIST: metres to him (7). CAV_TURN: radians he is turned
// from facing the player (0.9). CAV_AIM: the bone aimed at, or center (his chest point). CAV_PLACE: x,y,z for the player,
// or stay (where the map put him; use it off the range). CAV_KILL=1: his health is set so the round kills. CAV_SLOW: world
// time scale while it plays (0.15). CAV_PUFF=<0..7>: every blood puff slider saved at that step (0 is 25%).
// CAV_TOUGH=1: his health is set so nothing kills him (a blast that would tear him apart leaves him whole).
// CAV_MODE: diag (default) logs what reaches the skin; shots takes before, peak and peak-without-swell; sheet takes frames
// from the player's own camera at CAV_SHEET world times after the hit (and the peak without the swell); cost times 30
// bodies drawn with and without live pulses (CAV_FRAMES). CAV_MANUAL=<metres>: shots with a pulse put on by hand.
// Real play, as the owner plays it:
//   CAV_MODE=sheet CAV_PLACE=stay CAV_DIST=3.5 CAV_ENEMY=husk node tools/shot.mjs --port <yours> \
//     --url "/?contract=badlands&autostart=1" --script tools/scripts/cavitation-live.mjs --dpr 2 --w 1440 --h 900 \
//     --wait 500 --timeout 360 --out tools/out/<you>/cav.png
const N = k => Number(process.env[k]);
const strength = Number.isFinite(N('CAV_STRENGTH')) ? N('CAV_STRENGTH') : 10;
const enemy = process.env.CAV_ENEMY ?? 'trooper';
const gun = process.env.CAV_GUN ?? 'awl';
const dist = Number.isFinite(N('CAV_DIST')) ? N('CAV_DIST') : 7;
const turn = Number.isFinite(N('CAV_TURN')) ? N('CAV_TURN') : 0.9;
const kill = process.env.CAV_KILL === '1';
const slow = Number.isFinite(N('CAV_SLOW')) ? N('CAV_SLOW') : 0.15;
const mode = process.env.CAV_MODE ?? 'diag';
const aimAt = process.env.CAV_AIM ?? 'center';
// Where the player stands: on the range, down its long side; elsewhere (CAV_PLACE=stay) where the map put him.
const place = process.env.CAV_PLACE === 'stay' ? null : (process.env.CAV_PLACE ?? '-20,0.1,4.7').split(',').map(Number);
const placeYaw = Number.isFinite(N('CAV_YAW')) ? N('CAV_YAW') : -Math.PI / 2;

// CAV_PUFF=<0..7>: every blood puff slider (Settings > Gore) saved at that step (0 is 25%, 3 is 100%), unset as it is.
const puff = process.env.CAV_PUFF;

export async function before(page) {
  await page.addInitScript(([value, puffAt]) => {
    try {
      const key = 'op2.settings.v1';
      const s = JSON.parse(localStorage.getItem(key) ?? '{}');
      s.cavitation = value;
      if (puffAt !== null) {
        for (const k of ['bloodPuffScale', 'bloodPuffBullet', 'bloodPuffShotgun', 'bloodPuffHeadshot', 'bloodPuffHeadburst', 'bloodPuffLimb', 'bloodPuffBlowout', 'bloodPuffGib']) s[k] = puffAt;
      }
      localStorage.setItem(key, JSON.stringify(s));
    } catch { /* a fresh profile */ }
  }, [strength, puff === undefined ? null : Number(puff)]);
}

function prelude(o) {
  const { ctx } = window.__op2;
  const P = ctx.player;
  const V = P.position.constructor;
  const frame = () => new Promise(r => requestAnimationFrame(r));
  const log = [];
  window.cav = {
    log,
    async wait(seconds) {
      const end = ctx.time.playerElapsed + seconds;
      while (ctx.time.playerElapsed < end) await frame();
    },
    async frames(n) { for (let i = 0; i < n; i++) await frame(); },
    async spawn() {
      if (o.place) P.teleport(new V(...o.place), o.placeYaw ?? -Math.PI / 2);
      P.pitch = 0;
      await this.frames(10);
      const f = P.forward;
      const at = new V(P.position.x + f.x * o.dist, P.position.y, P.position.z + f.z * o.dist);
      at.y = ctx.world.nav.groundHeight(at.x, at.y + 3, at.z);
      const e = window.__lab.spawner.place(o.enemy, at, 'off');
      e.yaw += o.turn;
      this.e = e;
      const char = e.char;
      const cavitate = char.cavitate?.bind(char);
      if (cavitate) {
        char.cavitate = (bone, point, dir, surface, height, radius, reach, ...rest) => {
          log.push({ at: 'cavitate', t: ctx.time.elapsed, bone, height: +height.toFixed(4), radius: +radius.toFixed(4), reach: +reach.toFixed(3), girth: rest[0] === undefined ? null : +rest[0].toFixed(3), lod: char.lod, part: surface?.part ?? null });
          return cavitate(bone, point, dir, surface, height, radius, reach, ...rest);
        };
      } else log.push({ at: 'no cavitate on this body' });
      return e;
    },
    hookGore() {
      const g = ctx.gore;
      // When a head bursts (its pieces and mist), on the world clock and in real milliseconds.
      const fx = ctx.fx;
      const headBurst = fx.headBurst.bind(fx);
      fx.headBurst = (at, dir) => {
        log.push({ at: 'burst', t: ctx.time.elapsed, real: performance.now() });
        return headBurst(at, dir);
      };
      const headshot = g.headshot.bind(g);
      g.headshot = (char, d, v, outcome) => {
        const entry = { at: 'headshot', outcome: outcome ?? null, t: ctx.time.elapsed, real: performance.now(), going: null };
        if (char === this.e?.char) log.push(entry);
        const r = headshot(char, d, v, outcome);
        entry.going = g.headGoing?.(char) ?? null;
        return r;
      };
      const wound = g.wound.bind(g);
      g.wound = (char, d, severity, opts) => {
        if (char === this.e?.char) log.push({ at: 'gore.wound', type: d.type, source: d.source, bone: d.bone, part: d.surface?.part ?? null, alive: this.e.alive, strength: window.__cavStrength?.() });
        return wound(char, d, severity, opts);
      };
    },
    aim(part) {
      const e = this.e;
      e.char.root.updateMatrixWorld(true);
      // The bone named, from the rig (chest by default): its world position.
      const bones = e.char.rig.bones;
      const idx = bones.findIndex(b => b.name === part);
      const target = new V();
      if (part === 'center') target.copy(e.center);
      else e.char.bones[idx >= 0 ? idx : 0].getWorldPosition(target);
      const eye = P.eye;
      const dx = target.x - eye.x, dy = target.y - eye.y, dz = target.z - eye.z;
      P.yaw = Math.atan2(-dx, -dz);
      P.pitch = Math.asin(dy / Math.hypot(dx, dy, dz));
      return { target: target.toArray().map(n => +n.toFixed(2)), eye: eye.toArray().map(n => +n.toFixed(2)) };
    },
    heights() {
      const c = this.e.char;
      const d = c.skeleton.boneMatrices;
      const out = [];
      for (let i = 0; i < 3; i++) out.push(+d[c.extras + (o.extraCav + i * 3) * 4 + 3].toFixed(4));
      return out;
    },
    // The swell on and off at the same frame: every live pulse's peak scaled by `k` (0 hides it, 1 puts it back).
    peaks(k) {
      const c = this.e.char;
      if (!this.saved) this.saved = Float32Array.from(c.cavHeight);
      for (let i = 0; i < this.saved.length; i++) if (this.saved[i] > 0) c.cavHeight[i] = Math.max(1e-9, this.saved[i] * k);
    },
    // Where each live pulse sits against the skin, in bind space: nearest vertex, and how many lie within its width.
    where() {
      const c = this.e.char;
      const d = c.skeleton.boneMatrices;
      const pos = c.mesh.geometry.attributes.position;
      const mat = c.mesh.geometry.attributes.aMat;
      const out = [];
      for (let i = 0; i < 3; i++) {
        const b = c.extras + (o.extraCav + i * 3) * 4;
        if (!(d[b + 3] > 0)) continue;
        const px = d[b], py = d[b + 1], pz = d[b + 2], w = d[b + 7];
        let best = 1e9, inside = 0, metal = 0;
        for (let v = 0; v < pos.count; v++) {
          const dd = Math.hypot(pos.getX(v) - px, pos.getY(v) - py, pos.getZ(v) - pz);
          if (dd < best) best = dd;
          if (dd < w) { inside++; if (mat && mat.getY(v) > 0.5) metal++; }
        }
        // The push the shader gives each vertex, by its TypeScript mirror: the most, and how many move over 2 / 5 cm.
        const nrm = c.mesh.geometry.attributes.normal;
        let most = 0, over2 = 0, over5 = 0;
        const push = window.__cavMod?.cavityPush;
        if (push) {
          for (let v = 0; v < pos.count; v++) {
            const m3 = push([pos.getX(v), pos.getY(v), pos.getZ(v)], [nrm.getX(v), nrm.getY(v), nrm.getZ(v)], [px, py, pz], [d[b + 4], d[b + 5], d[b + 6]], w, d[b + 8], d[b + 3], d[b + 9], d[b + 10]);
            const k = Math.hypot(m3[0], m3[1], m3[2]);
            if (k > most) most = k;
            if (k > 0.02) over2++;
            if (k > 0.05) over5++;
          }
        }
        out.push({ point: [px, py, pz].map(n => +n.toFixed(3)), path: [d[b + 4], d[b + 5], d[b + 6]].map(n => +n.toFixed(3)), width: +w.toFixed(3), girth: +d[b + 8].toFixed(3), nearest: +best.toFixed(3), inside, metal, most: +most.toFixed(3), over2, over5 });
      }
      return out;
    },
    // Where his chest is on the screen, in device pixels, to crop the sheet round him.
    screen() {
      const cam = ctx.render.camera;
      const p = this.e.center.clone().project(cam);
      const dpr = devicePixelRatio;
      return { x: Math.round((p.x + 1) / 2 * innerWidth * dpr), y: Math.round((1 - p.y) / 2 * innerHeight * dpr) };
    },
    state() {
      const c = this.e.char;
      const m = c.mesh.material;
      return {
        alive: this.e.alive, health: this.e.health, lod: c.lod, cavLive: c.cavLive,
        material: m.name || m.type, defines: Object.keys(m.defines ?? {}),
        meshVisible: c.mesh.visible, inScene: !!c.root.parent, physical: !!this.e.physical,
        ownUpdate: c.skeleton.update.toString().includes('stepCavity'),
        sameSkeleton: c.mesh.skeleton === c.skeleton, sameTexture: c.mesh.skeleton?.boneTexture === c.skeleton.boneTexture,
        program: (() => {
          const r = window.__op2.ctx.render.renderer;
          const props = r.properties.get(c.mesh.material);
          const prog = props?.currentProgram ?? [...(props?.programs?.values?.() ?? [])][0];
          if (!prog) return 'none';
          const gl = r.getContext();
          const shaders = gl.getAttachedShaders(prog.program);
          const src = shaders.map(sh => gl.getShaderSource(sh)).join('\n');
          return { cavity: src.includes('op2Cavity('), girth: src.includes('girth'), called: src.includes('op2Push += op2Cavity') };
        })(),
      };
    },
  };
  P.modifiers.invulnerable = true;
  window.__lab.settings.overlay = false;
}

export default async function cavitationLive(page, h) {
  for (let i = 0; i < 180; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing').catch(() => false)) break;
    await h.sleep(500);
  }
  await page.mouse.click(300, 400);
  await h.sleep(300);
  await page.evaluate(async () => {
    const m = await import('/src/gore/cavitation.ts');
    window.__cavStrength = () => m.CavitationTuning.strength;
    window.__cavMod = m;
  });
  const extraCav = await page.evaluate(async () => (await import('/src/characters/anatomy/glsl.ts')).EXTRA_CAV);
  await page.evaluate(prelude, { dist, enemy, turn, extraCav, place, placeYaw });
  const run = (fn, arg) => page.evaluate(fn, arg);
  const out = {};
  out.setup = await run(async o => {
    const k = window.cav;
    const w = window.__op2.ctx.weapons;
    w.give(o.gun);
    w.switchTo(o.gun);
    await k.wait(1.5);
    await k.spawn();
    k.hookGore();
    await k.wait(1.2);
    if (o.kill) k.e.health = 1;
    // A target that does not die, so a blast that would tear him apart leaves him whole to see its swell on.
    if (o.tough) k.e.health = k.e.maxHealth = 1e6;
    return { strength: window.__cavStrength(), aim: k.aim(o.aimAt), state: k.state() };
  }, { gun, kill, aimAt, tough: process.env.CAV_TOUGH === '1' });
  if (mode === 'shots') return shots(page, h, run, out);
  if (mode === 'sheet') return sheet(page, h, run, out);
  if (mode === 'cost') return cost(page, h, run, out);
  out.fire = await run(async o => {
    const k = window.cav;
    const { ctx } = window.__op2;
    ctx.time.pushScale('cavProbe', o.slow, 0, 0);
    await k.frames(3);
    ctx.input.simulate('fire', true);
    await k.frames(2);
    ctx.input.simulate('fire', false);
    const seen = [];
    for (let i = 0; i < 40; i++) {
      await k.frames(1);
      seen.push({ t: +ctx.time.elapsed.toFixed(3), ...k.state(), h: k.heights() });
    }
    ctx.time.popScale('cavProbe');
    return { log: k.log, state: k.state(), seen: seen.map(x => `${x.t} lod${x.lod} live${x.cavLive} own${x.ownUpdate} [${x.h}] alive${x.alive}`) };
  }, { slow });
  return out;
}

async function shots(page, h, run, out) {
  await h.shot('before');
  out.fire = await run(async o => {
    const k = window.cav;
    const { ctx } = window.__op2;
    ctx.time.pushScale('cavProbe', o.slow, 0, 0);
    await k.frames(3);
    if (o.manual) {
      // No round: a pulse put straight on his chest from the player's eye, to judge the drawing alone.
      const e = k.e, c = e.char, V = e.center.constructor;
      const bone = c.rig.bones.findIndex(b => b.name === 'chest');
      const dir = new V().copy(e.center).sub(ctx.player.eye).normalize();
      // A small wound first, far off on a foot, when asked: the body on its wounded program, as after any real hit.
      if (o.prewound) c.addWound(c.rig.bones.findIndex(b => b.name === 'footL'), c.bones[c.rig.bones.findIndex(b => b.name === 'footL')].getWorldPosition(new V()), 0.01);
      await k.frames(3);
      // On the skin of his chest: from the eye along the line to his chest, the first point of his skin (gore's own ray).
      const hit = window.__op2.ctx.gore.raycast?.(ctx.player.eye, dir, 20);
      const at = hit?.point ?? e.center.clone().addScaledVector(dir, -0.12);
      c.cavitate(hit?.bone ?? bone, at, dir, undefined, o.manual, 0.1, 0.3, o.girth);
    } else {
      ctx.input.simulate('fire', true);
      await k.frames(2);
      ctx.input.simulate('fire', false);
    }
    // To the peak (40 ms of world time after the hit), then hold the world still.
    for (let i = 0; i < 200 && !(k.heights().some(x => x > 0) && k.log.some(l => l.at === 'cavitate')); i++) await k.frames(1);
    const start = ctx.time.elapsed;
    while (ctx.time.elapsed - start < 0.035) await k.frames(1);
    // Not `paused`: a paused game may not draw a new frame. Near still, it does.
    ctx.time.pushScale('cavHold', 0.0005, 0, 0);
    await k.frames(6);
    return { log: k.log, h: k.heights(), state: k.state(), where: k.where() };
  }, { slow, manual: Number(process.env.CAV_MANUAL ?? 0), prewound: process.env.CAV_PREWOUND === '1', girth: Number(process.env.CAV_GIRTH ?? 0.35) });
  await h.sleep(200);
  await h.shot('peak');
  await run(async () => { window.cav.peaks(0); await window.cav.frames(4); });
  await h.sleep(200);
  await h.shot('peak-off');
  await run(async () => { window.cav.peaks(1); await window.cav.frames(4); });
  return out;
}

/** World seconds after the hit at which `sheet` takes a frame. */
const SHEET = (process.env.CAV_SHEET ?? '0,0.02,0.04,0.07,0.1,0.15,0.2,0.3,0.45').split(',').map(Number);

/**
 * Frames from the player's own camera at `SHEET` world times after the hit (the world slowed, then held near still for
 * each picture), and at the peak (40 ms) the same frame with the swell taken away: <out>-t<ms>.png, <out>-t40-off.png.
 * The result says where his chest is on the screen, for cropping.
 */
async function sheet(page, h, run, out) {
  await h.shot('before');
  out.fire = await run(async o => {
    const k = window.cav;
    const { ctx } = window.__op2;
    ctx.time.pushScale('cavProbe', o.slow, 0, 0);
    await k.frames(3);
    k.at = k.screen();
    // Held until the round lands (a gun still coming up takes a moment), then let go: one round.
    ctx.input.simulate('fire', true);
    for (let i = 0; i < 90 && !k.log.length; i++) await k.frames(1);
    ctx.input.simulate('fire', false);
    for (let i = 0; i < 300 && !k.log.some(l => l.at === 'cavitate'); i++) await k.frames(1);
    const hit = k.log.find(l => l.at === 'cavitate');
    k.hitAt = hit ? hit.t : ctx.time.elapsed;
    ctx.time.pushScale('cavHold', 0.0005, 0, 0);
    await k.frames(2);
    return { log: k.log, at: k.at, state: k.state(), where: k.where() };
  }, { slow });
  for (const t of SHEET) {
    const got = await run(async o => {
      const k = window.cav;
      const { ctx } = window.__op2;
      if (ctx.time.elapsed - k.hitAt < o.t) {
        ctx.time.popScale('cavHold');
        while (ctx.time.elapsed - k.hitAt < o.t) await k.frames(1);
        ctx.time.pushScale('cavHold', 0.0005, 0, 0);
      }
      await k.frames(4);
      return { t: +(ctx.time.elapsed - k.hitAt).toFixed(3), h: k.heights() };
    }, { t });
    out[`t${Math.round(t * 1000)}`] = got;
    await h.sleep(120);
    await h.shot(`t${Math.round(t * 1000)}`);
    if (Math.abs(t - 0.04) < 1e-6) {
      await run(async () => { window.cav.peaks(0); await window.cav.frames(4); });
      await h.sleep(120);
      await h.shot('t40-off');
      await run(async () => { window.cav.peaks(1); window.cav.saved = null; await window.cav.frames(4); });
    }
  }
  await run(() => { const { ctx } = window.__op2; ctx.time.popScale('cavHold'); ctx.time.popScale('cavProbe'); });
  return out;
}

/**
 * What the swell costs a crowd: 30 of `CAV_ENEMY` in view, each wounded once (all on the wounded program), then the scene
 * drawn straight `CAV_FRAMES` times with the GPU waited on after each (`gl.finish`), with every body's three pulses live
 * and with none. Milliseconds a frame, median and mean, alternating runs so drift hits both.
 */
async function cost(page, h, run, out) {
  out.cost = await run(async o => {
    const k = window.cav;
    const { ctx } = window.__op2;
    const P = ctx.player;
    const V = P.position.constructor;
    const bodies = [k.e];
    for (let i = 0; i < 29; i++) {
      const at = new V(P.position.x + (i % 6 - 2.5) * 1.1, 0, P.position.z - 5 - Math.floor(i / 6) * 1.6);
      at.y = ctx.world.nav.groundHeight(at.x, at.y + 3, at.z);
      const e = window.__lab.spawner.place(o.enemy, at, 'off');
      if (e) bodies.push(e);
    }
    P.yaw = 0; P.pitch = -0.15;
    await k.frames(30);
    const chest = bodies[0].char.rig.bones.findIndex(b => b.name === 'chest');
    const into = new V(0, 0, -1);
    for (const e of bodies) e.char.addWound(chest, e.center, 0.01);
    ctx.time.pushScale('cavHold', 0.0005, 0, 0);
    await k.frames(10);
    const r = ctx.render.renderer;
    const gl = r.getContext();
    const frame = () => { const t = performance.now(); ctx.render.render(); gl.finish(); return performance.now() - t; };
    const live = on => {
      for (const e of bodies) {
        if (!on) { e.char.cavHeight.fill(0); e.char.cavLive = 0; const d = e.char.skeleton.boneMatrices; d.fill(0, e.char.extras + o.extraCav * 4, e.char.extras + (o.extraCav + 9) * 4); continue; }
        for (let i = 0; i < 3; i++) e.char.cavitate(chest, e.center, into, undefined, 0.3, 0.1, 0.3, 0.35, 4);
        e.char.cavAt.fill(ctx.time.elapsed - 0.04);
      }
    };
    const times = { on: [], off: [] };
    for (let round = 0; round < 6; round++) {
      for (const on of [true, false]) {
        live(on);
        for (let i = 0; i < 5; i++) frame();
        for (let i = 0; i < o.frames / 6; i++) times[on ? 'on' : 'off'].push(frame());
      }
    }
    ctx.time.popScale('cavHold');
    const stat = a => { const s = [...a].sort((x, y) => x - y); return { median: +s[s.length >> 1].toFixed(3), mean: +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(3), n: a.length }; };
    return { bodies: bodies.length, on: stat(times.on), off: stat(times.off), stats: ctx.render.renderer.info.render.calls };
  }, { enemy, frames: Number(process.env.CAV_FRAMES ?? 600), extraCav: await page.evaluate(async () => (await import('/src/characters/anatomy/glsl.ts')).EXTRA_CAV) });
  return out;
}
