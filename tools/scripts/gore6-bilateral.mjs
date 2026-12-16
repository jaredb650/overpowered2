// Range replay for tools/shot.mjs (numerical probe) or Animation Studio (sheet).
// The sheet's 16 ms browser callbacks each present exactly one simulation tick.
import * as steady from './lib/steady.mjs';

const probe = !process.env.OP2_SHEET;
export async function before(page) {
  if (probe) await steady.install(page);
}

export default async function bilateral(page, h) {
  if (probe) {
    await steady.ready(page);
    await steady.advance(page, 500);
    h = steady.helpers(page, h);
  }
  for (let i = 0; i < 420 && !await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing'); i++) {
    await page.waitForTimeout(80);
    await h.sleep(64);
  }
  await h.sleep(768);
  const hz = Number(process.env.BILATERAL_HZ ?? 60);
  const take = process.env.BILATERAL_TAKE ?? 'reverse';
  if (![30, 60, 120].includes(hz) || !['reverse', 'pair', 'single', 'hold', 'stagger', 'play'].includes(take)) throw Error('Invalid take or sample rate');
  const setup = await page.evaluate(async ({ hz, take, probe, seed, angle, close, audit }) => {
    const { HumanoidBone: H } = await import('/src/characters/rig.ts');
    const { ctx, game } = window.__op2, lab = window.__lab;
    const { enemies, player, render, gore } = ctx;
    const V = player.eye.constructor, play = take === 'play';
    lab.settings.overlay = lab.settings.progression = render.dynamicResolution.enabled = false;
    lab.hint.style.visibility = 'hidden';
    player.modifiers.invulnerable = true;
    enemies.reset();
    lab.spawner.clearBodies();
    ctx.time.elapsed = ctx.time.realElapsed = ctx.time.playerElapsed = ctx.viewmodel.a.time = ctx.viewmodel.bloodClock = 1;
    ctx.time.frame = 60;
    let state = 927, random = 0, n = -1;
    const draws = [], sites = [];
    Math.random = () => {
      random++;
      if (audit && n >= 0) {
        // Keep the ordered calls and generator state. Equal totals within
        // a tick alone can hide an exchange between two consumers.
        const site = new Error().stack.split('\n').slice(2, 10).map(s =>
          s.trim().replace(/http:\/\/127\.0\.0\.1:\d+\//g, '').replace(/\?t=\d+/g, '')).join(' ');
        let id = sites.indexOf(site);
        if (id < 0) id = sites.push(site) - 1;
        draws.push([n, id, state]);
      }
      return (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
    };
    if (play) {
      player.teleport(new V(0.13, 0.06, 8.35), 0);
      player.pitch = -0.255;
      ctx.weapons.give('smg');
      ctx.weapons.switchTo('smg');
      ctx.weapons.refillMagazines();
    } else {
      const distance = close ? 2.75 : 3.95;
      player.teleport(new V(distance * Math.sin(angle), 0.06, (close ? 5.54 : 6.07) + distance * Math.cos(angle)), angle);
      player.pitch = close ? -0.16 : -0.215;
      ctx.camera.setBaseFov(close ? 33 : 40);
      const canvas = render.renderer.domElement;
      for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
      for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
      render.viewScene.visible = false;
      if (ctx.viewmodel.torch) ctx.viewmodel.torch.visible = false;
    }
    const tick = ctx.time.tick.bind(ctx.time), frame = game.frame.bind(game);
    game.frame = ctx.time.tick = () => {};
    const step = (dt = 1 / 60) => { tick(dt); frame(true); };
    for (let i = 0; i < 32; i++) step();
    ctx.fx.clear();
    state = seed;
    const e = lab.spawner.place('trooper', new V(0, 0, 3.7), 'off');
    e.yaw = 0;
    e.mode = 'point';
    e.moveTarget.set(0, 0, 10);
    e.pace = 1.45 / e.def.speed;
    const c = e.char, anim = c.anim;
    const pos = bone => c.bones[bone].getWorldPosition(new V());
    for (let i = 0; i < 48; i++) step();
    const trace = [], hits = [];
    const first = hz / 3, start = ctx.time.elapsed, body = gore.owned.get(c)?.rag;
    n = 0;
    random = 0;
    const sounds = [], motion = [];
    if (audit) for (const event of ['gore:impact', 'gore:rustle']) {
      ctx.events.on(event, ({ kind, strength, material, position }) => {
        sounds.push({ n, event, kind, strength, material, position: position.toArray() });
      });
    }
    ctx.events.on('enemy:hit', ({ enemy, damage, result }) => {
      if (enemy !== e) return;
      hits.push({ n, bone: damage.bone, region: damage.region, dealt: result.dealt, hp: e.health, killed: result.killed,
        level: result.killed ? 'killed' : enemies.model.found.level, point: damage.point.toArray() });
    });
    const strike = (region, amount, force, dx) => {
      const bone = c.rig.bones.findIndex(b => b.region === region);
      const dir = new V(dx, 0, -1).normalize();
      const point = pos(bone).lerp(pos(bone + 1), 0.35).addScaledVector(dir, -0.07);
      enemies.applyDamage(e, { type: 'bullet', source: 'rivet', amount, force, region, bone, point, dir });
    };
    const positions = ['hips', 'chest', 'head', 'upperArmL', 'upperArmR', 'foreArmL', 'foreArmR', 'handL', 'handR', 'footL', 'footR'];
    const links = (source, names) => source && Object.fromEntries(names.map(k => [k, source[k].pressure]));
    const limbs = source => links(source, ['forearm', 'collar', 'knee', 'ribs', 'elbow', 'wrist', 'palm']);
    // Separate the two animation targets from the actual simulated bones.
    const screen = bone => {
      const p = pos(bone).project(render.camera);
      return [(1 + p.x) * innerWidth / 2, (1 - p.y) * innerHeight / 2];
    };
    const gripError = () => {
      if (!anim.grip?.foregrip || anim.clutchW > 0 || anim.balancePlant || anim.guardW || anim.dazeW) return;
      const [l, r] = anim.hands;
      const palm = l.limb.end.clone().sub(l.limb.joint).setLength(anim.support.length).add(l.limb.end);
      return Math.max(palm.distanceTo(l.target), r.limb.end.distanceTo(r.target));
    };
    const read = () => {
      const chain = anim.chain, rag = gore.owned.get(c)?.rag;
      if (audit) {
        const part = rag?.thudPart;
        motion.push({ n, now: ctx.time.elapsed, bone: part?.bone, region: part && c.rig.bones[part.bone].region,
          wholeLoss: rag && Math.max(rag.thud, rag.thudVector) / rag.mass / rag.throwScale,
          partLoss: part && Math.max(rag.thud / part.mass, part.dv) / rag.throwScale,
          speed: rag && rag.thudSpeed / rag.throwScale, partSpeed: part && rag.thudPartSpeed / rag.throwScale,
          nextThud: rag?.nextThud, nextPartThud: rag?.nextPartThud, stutter: part?.stutterCount,
          flopSpin: rag?.flopSpin, nextRustle: rag?.nextRustleAt, trauma: ctx.camera.trauma,
          cameraQ: render.camera.quaternion.toArray(), look: [player.yaw, player.pitch] });
      }
      trace.push({ n, ms: 1000 * (ctx.time.elapsed - start), random, alive: e.alive, physical: e.physical,
        same: !!rag && rag === body, down: e.downed, hp: e.health, strength: e.bodyStrength, phase: anim.phase,
        shock: e.shock, shaken: e.shaken, aimYaw: anim.aimYaw, aimPitch: anim.aimPitch, stagger: e.stagger,
        position: e.position.toArray(), velocity: e.velocity.toArray(), plants: anim.feet.map(f => f.planted),
        gripError: gripError(), pixelL: screen(H.handL), pixelR: screen(H.handR),
        root: c.root.position.toArray(), gap: rag?.active ? rag.jointGap() : undefined,
        ...Object.fromEntries(positions.map(k => [k, pos(H[k]).toArray()])),
        chestQ: c.bones[H.chest].quaternion.toArray(), propQ: anim.weaponQ.toArray(),
        active: !!chain?.active, turn: chain?.ribTurn, links: links(chain, ['collar', 'ribs', 'down', 'elbow', 'wrist', 'prop']),
        left: limbs(chain?.left), right: limbs(chain?.right) });
    };
    game.frame = () => {
      if (play) {
        if ([first, first + 2, first + 16, first + 24].includes(n)) ctx.input.simulate('fire', n === first || n === first + 16);
      } else {
        const amount = take === 'hold' ? 17 : take === 'stagger' ? 39 : 5;
        const force = take === 'stagger' ? 47 : 8;
        if (n === first) strike('armL', amount, force, -0.85);
        if (take !== 'single' && n === first + (take === 'pair' ? 0 : hz / 10)) strike('armR', amount, force, 0.85);
      }
      step(1 / hz);
      if (probe) read();
      n++;
    };
    window.bilateralReport = () => ({ hits, trace, gl: render.renderer.getContext().getError(),
      ...(audit && { draws, sites, motion, sounds }) });
    return { take, hz, first, seed, angle, close, query: location.search, physical: e.physical, start: e.position.toArray(),
      hp: e.health, phase: anim.phase, pools: Object.fromEntries(e.limbHp) };
  }, { hz, take, probe, seed: Number(process.env.BILATERAL_SEED ?? 33), angle: Number(process.env.BILATERAL_ANGLE ?? 0.42),
    close: process.env.BILATERAL_CLOSE === '1', audit: probe && process.env.BILATERAL_AUDIT === '1' });
  if (!probe) return setup;
  await steady.frames(page, hz * 2);
  return { ...setup, ...await page.evaluate(() => window.bilateralReport()) };
}
