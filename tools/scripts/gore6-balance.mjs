// Animation Studio trigger for /?map=range. The probe version runs the same game
// on the same clock and records the skeleton, damage and the standing drive.
import { recordTicks } from './lib/checkpointFilm.mjs';
import * as steady from './lib/steady.mjs';

const probe = !process.env.OP2_SHEET;
const profile = probe && process.env.BALANCE_PROFILE === '1';
export async function before(page) {
  if (profile) {
    await page.addInitScript(() => {
      localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
      let s = 927;
      Math.random = () => (s = Math.imul(s, 1664525) + 1013904223 >>> 0) / 4294967296;
    });
  } else if (probe) await steady.install(page, { seed: 1 });
}

export default async function balance(page, h) {
  if (profile) return crowd(page);
  if (probe) {
    await steady.ready(page);
    await steady.advance(page, 500);
    h = steady.helpers(page, h);
  }
  for (let i = 0; i < 420 && !await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing'); i++) {
    await page.waitForTimeout(80);
    await h.sleep(64);
  }
  const take = process.env.BALANCE_TAKE ?? 'walk';
  const side = process.env.BALANCE_SIDE === '1', hud = take === 'play' || process.env.BALANCE_HUD === '1';
  if (!['play', 'fall', 'walk', 'stand'].includes(take)) throw Error('Unknown BALANCE_TAKE');
  await h.sleep(768); // Finish the range's async setup before starting the measured clock.
  const setup = await page.evaluate(async ({ take, side, hud, probe, first, seed, audit, inspectSupport, ledge, boots, restore }) => {
    const { HumanoidBone: H } = await import('/src/characters/rig.ts');
    const { ctx, game } = window.__op2, lab = window.__lab;
    const { enemies, player, gore, render } = ctx;
    const V = player.eye.constructor, play = take === 'play';
    lab.settings.overlay = lab.settings.progression = render.dynamicResolution.enabled = false;
    lab.hint.style.visibility = 'hidden';
    player.modifiers.invulnerable = true;
    enemies.reset();
    lab.spawner.clearBodies();
    // Hold the loading time and asynchronous resource creation out of the replay.
    ctx.time.elapsed = ctx.time.playerElapsed = ctx.time.realElapsed = ctx.viewmodel.a.time = ctx.viewmodel.bloodClock = 1;
    ctx.time.frame = 60;
    let random = 0, state = 927, n = -1;
    const draws = [], sites = [];
    Math.random = () => {
      random++;
      if (audit && n >= 0) {
        const site = new Error().stack.split('\n').slice(2, 7).map(s =>
          s.trim().replace(/http:.*?\/src\//, '').replace(/\?t=\d+/g, '')).join(' ');
        let id = sites.indexOf(site);
        if (id < 0) id = sites.push(site) - 1;
        draws.push([n, id]);
      }
      return (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
    };
    player.teleport(side ? new V(2.87, 0.06, take === 'stand' ? 3.96 : 5.74) : play ? new V(0.13, 0.06, 8.35) : new V(0, 0.06, 9.74), side ? Math.PI / 2 : 0);
    player.pitch = side ? take === 'stand' ? -0.254 : -0.31 : play ? -0.255 : -0.213;
    if (play) {
      ctx.weapons.give('smg');
      ctx.weapons.switchTo('smg');
      ctx.weapons.refillMagazines();
    }
    if (!hud) {
      ctx.camera.setBaseFov(side ? 51 : 46);
      const canvas = render.renderer.domElement;
      for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
      for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
      render.viewScene.visible = false;
      if (ctx.viewmodel.torch) ctx.viewmodel.torch.visible = false;
    }
    const tick = ctx.time.tick.bind(ctx.time), frame = game.frame.bind(game);
    game.frame = ctx.time.tick = () => {};
    const step = () => { tick(0.016); frame(true); };
    for (let i = 0; i < 32; i++) step();
    ctx.fx.clear();
    state = seed;
    let tread;
    if (ledge) {
      // Two real half-platforms. The left catch starts on a solid landing.
      // Pull the tread away mid-step to compare the transfer under identical hits.
      const code = await (await fetch('/src/fx/liquid.ts')).text();
      const T = await import(code.match(/from "([^"]*\/three\.js[^"]*)"/)[1]);
      const slab = (x, color) => {
        const m = new T.Mesh(new T.BoxGeometry(1.5, 0.64, 2.9), new T.MeshStandardMaterial({ color, roughness: 0.61 }));
        m.position.set(x, 0.32, 3.7);
        m.castShadow = m.receiveShadow = true;
        render.scene.add(m);
        const collider = ctx.physics.addStaticBox(m.position, new V(0.75, 0.32, 1.45), null, 'metal');
        return {m, collider};
      };
      slab(-0.722, 0x556777);
      tread = slab(0.79, 0x895934);
      ctx.physics.flushQueries();
      player.teleport(boots ? new V(0.6, 0.06, 5.82) : new V(0.25, 0.06, 6.95), boots ? 0.267 : 0);
      player.pitch = boots ? -0.33 : -0.100;
      ctx.camera.setBaseFov(boots ? 38 : 51);
    }
    const e = lab.spawner.place('trooper', new V(0, ledge ? 0.64 : 0, 3.7), 'off');
    e.yaw = 0;
    if (take !== 'stand') e.mode = 'point';
    e.moveTarget.set(0, 0, 10);
    e.pace = 1.45 / e.def.speed;
    const c = e.char, anim = c.anim;
    if (ledge) {
      // This temporary pair of slabs is outside the static Range nav bake.
      // Give the animated control the same initial walkable surface.
      const ground = anim.groundAt;
      anim.groundAt = (x, y, z) => Math.abs(x) < 1.46 && Math.abs(z - 3.7) < 1.4 ? 0.64 : ground?.(x, y, z);
    }
    const pos = bone => c.bones[bone].getWorldPosition(new V());
    for (let i = 0; i < 48; i++) step();
    const trace = [], hits = [];
    const start = ctx.time.elapsed;
    n = 0;
    random = 0;
    if (play) ctx.events.on('enemy:hit', ({ enemy, damage, result }) => {
      if (enemy !== e) return;
      hits.push({ n, bone: damage.bone, region: damage.region, dealt: result.dealt, hp: e.health, killed: result.killed,
        level: result.killed ? 'killed' : enemies.model.found.level, point: damage.point.toArray() });
    });
    const strike = (region, amount, force, dx) => {
      const bone = c.rig.bones.findIndex(b => b.region === region);
      const dir = new V(dx, 0, -1).normalize(), point = pos(bone);
      if (region === 'chest') point.x += 0.097;
      else point.lerp(pos(bone + 1), 0.35);
      point.addScaledVector(dir, -0.07);
      const r = enemies.applyDamage(e, { type: 'bullet', source: 'rivet', amount, force, region, bone, point, dir });
      hits.push({ n, bone, region, dealt: r.dealt, hp: e.health, killed: r.killed, blocked: r.blocked,
        legL: e.limbHp.get('legL'), legR: e.limbHp.get('legR'), physical: e.physical,
        level: r.killed ? 'killed' : enemies.model.found.level, point: point.toArray() });
    };
    // Optional independent read. Keep it off when timing the real game.
    const support = (rag, drive) => {
      if (!inspectSupport || !rag?.active) return;
      const world = rag.physics.world;
      const loads = [H.footL, H.footR, H.shinL, H.shinR].map(b => {
        const shape = rag.contactShape(b);
        if (!shape) return 0;
        let up = 0;
        world.contactPairsWith(shape, other => {
          if (other.isSensor() || !((other.collisionGroups() >>> 16) & 1)) return;
          world.contactPair(shape, other, (m, flipped) => {
            const dot = m.normal().y * (flipped ? 1 : -1);
            if (dot <= 0.5) return;
            for (let i = 0; i < m.numContacts(); i++) up += m.contactImpulse(i)*dot;
          });
        });
        return Math.round(up * 1000 / (rag.mass * rag.gravity * -world.gravity.y * world.timestep));
      });
      const feet = drive?.footLoad;
      return { loads, reel: drive?.stand?.reeling, swing: drive?.swing.slice(), floor: drive?.floor.slice(),
        share: feet?.left, confidence: feet?.confidence,
        offsetX: feet?.dx, offsetZ: feet?.dz, err: rag.muscle?.balance.err, tilt: rag.muscle?.balance.tilt };
    };
    const rag0 = gore.owned.get(c)?.rag;
    const read = () => {
      const rag = gore.owned.get(c)?.rag, drive = rag?.muscle?.collapse;
      const foot = anim.footing;
      const q = b => c.bones[b].getWorldQuaternion(c.bones[b].quaternion.clone()).toArray();
      trace.push({ n, ms: Math.round(1000 * (ctx.time.elapsed - start)), random, alive: e.alive, physical: e.physical, same: !!rag && rag === rag0,
        down: e.downed, standing: drive?.alive, hp: e.health, strength: e.bodyStrength, step: drive?.stand?.steps, phase: anim.phase,
        stagger: e.stagger, position: e.position.toArray(), velocity: e.velocity.toArray(),
        root: c.root.position.toArray(), hips: pos(H.hips).toArray(), head: pos(H.head).toArray(), look: q(H.head),
        handL: pos(H.handL).toArray(), handR: pos(H.handR).toArray(), footL: pos(H.footL).toArray(), footR: pos(H.footR).toArray(),
        shinL: pos(H.shinL).toArray(), shinR: pos(H.shinR).toArray(), gap: rag?.active ? rag.jointGap() : undefined,
        counter: take === 'stand' && anim.counterstep ? { ...anim.counterstep } : undefined,
        catch: take === 'stand' ? [anim.catchSide,anim.catchDelay,anim.catchHold,!!anim.carry,anim.moveBlend] : undefined,
        support: support(rag, drive),
        plants: anim.feet.map(f => f.planted), load: foot && { ...foot, stepL: { ...foot.stepL }, stepR: { ...foot.stepR } } });
    };
    game.frame = () => {
      if (tread && n >= first + 6 && n < first + 12) {
        tread.m.position.y = 0.32 - (n - first - 5) * 0.11;
        tread.collider.setTranslation(tread.m.position);
      }
      if (restore && tread && n >= first + 60 && n < first + 70) {
        tread.m.position.y = -0.34 + (n - first - 59) * 0.066;
        tread.collider.setTranslation(tread.m.position);
      }
      if (play) {
        if (n === first || n === first + 2 || n === first + 16 || n === first + 24) {
          ctx.input.simulate('fire', n === first || n === first + 16);
        }
      } else if (take === 'stand') {
        if (n === first) strike('chest', 16, 12, 0.16);
        if (n === first + 9) strike('chest', 11, 7, -0.48);
      } else {
        if (n === first) strike('legL', 23, 8, -0.26);
        if (n === first + 16) strike('legL', 22, 7, -0.19);
        if (n === first + 26) strike('armR', 9, 6, 0.6);
        if (take === 'fall' && n === first + 36) strike('chest', 38, 12, -0.17);
      }
      step();
      if (probe) read();
      n++;
    };
    window.balanceReport = () => ({ hits, trace, draws, sites, gl: render.renderer.getContext().getError() });
    return { started: true, take, side, hud, first, seed, query: location.search, physical: e.physical, start: e.position.toArray(),
      hp: e.health, phase: anim.phase, pools: Object.fromEntries(e.limbHp) };
  }, { take, side, hud, probe, first: Number(process.env.BALANCE_FIRST ?? 16), seed: Number(process.env.BALANCE_SEED ?? 33),
    audit: probe && process.env.BALANCE_AUDIT === '1', inspectSupport: probe && process.env.BALANCE_SUPPORT === '1',
    ledge: take === 'stand' && process.env.BALANCE_LEDGE === '1',
    boots: process.env.BALANCE_BOOTS === '1', restore: process.env.BALANCE_RESTORE === '1' });
  if (!probe) return setup;
  await recordTicks(page, h.outDir, 160);
  return { ...setup, ...await page.evaluate(() => window.balanceReport()) };
}

// A real-time trial under mixed physical and animated ownership. Include
// rendering in frame time and read the existing navigation callback count.
async function crowd(page) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 125000 });
  return page.evaluate(async () => {
    const { HumanoidBone: H } = await import('/src/characters/rig.ts');
    const { ctx, game } = window.__op2, lab = window.__lab;
    const { enemies, player, render } = ctx, V = player.eye.constructor;
    const tick = ctx.time.tick.bind(ctx.time), frame = game.frame.bind(game);
    const gl = render.renderer.getContext(), pixel = new Uint8Array(4);
    game.frame = ctx.time.tick = () => {};
    const step = () => { tick(1 / 60); frame(true); };
    const finish = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    lab.settings.overlay = lab.settings.progression = render.dynamicResolution.enabled = false;
    player.modifiers.invulnerable = true;
    enemies.reset();
    lab.spawner.clearBodies();
    player.teleport(new V(0, 0.06, 12.6), 0);
    player.pitch = -0.14;
    for (let i = 0; i < 40; i++) step();
    let random = 33, reads = 0, animMs = 0;
    Math.random = () => (random = Math.imul(random, 1664525) + 1013904223 >>> 0) / 4294967296;
    const actors = Array.from({ length: 12 }, (_, i) => {
      const x = ((i % 6) - 2.5) * 1.15 + (i < 6 ? 0.26 : -0.26);
      const e = lab.spawner.place('trooper', new V(x, 0, i < 6 ? 2.6 : 0.4), 'off');
      e.yaw = 0;
      e.mode = 'point';
      e.moveTarget.set(x, 0, 12);
      e.pace = 1.45 / e.def.speed;
      const a = e.char.anim, update = a.update.bind(a), floor = a.groundAt;
      a.groundAt = (...args) => { reads++; return floor(...args); };
      a.update = (...args) => {
        const start = performance.now();
        update(...args);
        animMs += performance.now() - start;
      };
      return e;
    });
    const run = count => {
      const samples = [];
      finish();
      for (let i = 0; i < count; i++) {
        reads = animMs = 0;
        const start = performance.now();
        step();
        finish();
        samples.push({ ms: performance.now() - start, animMs, reads, physics: ctx.physics.stepMs, calls: render.lastCalls,
          physical: actors.filter(e => e.physical).length, active: actors.filter(e => e.char.anim.adjustingFooting).length });
      }
      return samples;
    };
    for (let i = 0; i < 48; i++) step();
    const before = run(45);
    for (const [i, e] of actors.entries()) {
      const region = i % 2 ? 'legL' : 'legR', bone = i % 2 ? H.thighL : H.thighR;
      const point = e.char.bones[bone].getWorldPosition(new V());
      enemies.applyDamage(e, { region, bone, point, type: 'bullet', source: 'rivet', amount: 21, force: 6, dir: new V(0, 0, -1) });
    }
    const loaded = run(90), settled = run(30);
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return { query: location.search, quality: render.qualityLevel, width: gl.drawingBufferWidth, height: gl.drawingBufferHeight,
      gpu: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL), count: actors.length, before, loaded, settled, gl: gl.getError() };
  });
}
