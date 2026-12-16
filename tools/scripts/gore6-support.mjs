// Animation Studio trigger on /?map=range (desk, slip, intercept, stairs)
// or /?contract=crucible&map=office&autostart=1&dev=1 (door).
// tools/shot.mjs runs exactly the same fixture with a 16 ms contact trace.
import { recordTicks } from './lib/checkpointFilm.mjs';
import * as steady from './lib/steady.mjs';

const probe = !process.env.OP2_SHEET;
const measureCost = probe && process.env.SUPPORT_PROFILE === '1';
export async function before(page) {
  if (measureCost) {
    await page.addInitScript(() => {
      localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
      let seed = 1;
      Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    });
  } else if (probe) await steady.install(page, { seed: 1 });
}

export default async function support(page, helpers) {
  if (measureCost) return profile(page);
  if (probe) {
    await steady.ready(page);
    await steady.advance(page, 500);
    helpers = steady.helpers(page, helpers);
  }
  for (let i = 0; i < 450 && !await page.evaluate(() => window.__op2?.game?.state === 'playing'); i++) {
    await page.waitForTimeout(80);
    await helpers.sleep(64);
  }
  const mode = process.env.SUPPORT_SCENE ?? 'desk';
  if (!['desk', 'slip', 'intercept', 'stairs', 'bridge', 'door'].includes(mode)) throw Error('Unknown SUPPORT_SCENE');
  const side = process.env.SUPPORT_SIDE === '1';
  const clean = process.env.SUPPORT_CLEAN === '1' || side;
  const wet = process.env.SUPPORT_WET === '1';
  await page.evaluate(async ({ mode, side, clean, speed, lift, approach, upward, wet }) => {
    const { ctx } = window.__op2, lab = window.__lab;
    const { render, enemies, player, physics, gore } = ctx;
    const source = await (await fetch('/src/gore/crowd.ts')).text();
    const three = source.match(/from "([^"]+\/deps\/three\.js[^"]*)"/)?.[1];
    if (!three) throw Error('Vite module for Three was not found');
    const { Mesh, BoxGeometry, MeshStandardMaterial, Vector3: V, Group } = await import(three);
    const { HumanoidBone: H } = await import('/src/characters/rig.ts');
    if (lab) {
      lab.settings.overlay = false;
      lab.hint.style.visibility = 'hidden';
    }
    render.dynamicResolution.enabled = false;
    if (ctx.viewmodel.torch) ctx.viewmodel.torch.visible = false;
    enemies.reset();
    if (clean) {
      render.viewScene.visible = false;
      const canvas = render.renderer.domElement;
      for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
      for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    }
    const look = (eye, target, fov) => {
      player.teleport(eye, Math.atan2(eye.x - target.x, eye.z - target.z));
      player.pitch = Math.atan2(target.y - eye.y - 1.6, Math.hypot(eye.x - target.x, eye.z - target.z));
      if (fov) ctx.camera.setBaseFov(fov);
    };
    if (mode === 'door') {
      const doors = ctx.world.objects.doors;
      const d = doors.doors[0];
      const center = d.center.clone().add(new V(0, -1.25, 0));
      const at = (x, y, z) => center.clone().addScaledVector(d.across, x).addScaledVector(d.normal, z).add(new V(0, y, 0));
      player.modifiers.invulnerable = true;
      look(at(-1.18, 0.06, 4.03), at(0.18, 0.18, 1.58), 58);
      const c = ctx.characters.spawn('trooper');
      render.scene.add(c.root);
      c.root.position.copy(at(-0.84, 0.28, 0.52));
      c.root.rotation.set(-Math.PI / 2, d.yaw - Math.PI / 2, 0, 'YXZ');
      c.root.updateMatrixWorld(true);
      gore.ragdoll(c, { limp: true, velocity: new V(0, -0.6, 0) });
      const rag = gore.owned.get(c).rag;
      // Start the pre-roll at rest. Otherwise the uninitialised animator's
      // first upright pose can seed a sprint out of the doorway.
      for (const p of rag.parts) {
        p.body.setLinvel(new V(0, -0.6, 0), true);
        p.body.setAngvel(new V(), true);
      }
      for (let i = 0; i < 480 && rag.active; i++) {
        ctx.time.tick(1 / 60);
        physics.step(ctx.time.dt);
        gore.update();
      }
      if (!rag.resting) throw Error('Door fixture failed to settle');
      gore.blood.pool(at(0.18 * d.width, 0.02, 0.3), 0.65, 0.22);
      window.startSupport = () => {
        const trace = window.supportTrace = [];
        const before = gore.update.bind(gore);
        const start = ctx.time.elapsed, rest = rag.center.clone();
        gore.update = () => {
          before();
          if (trace.length >= 180) return;
          const move = rag.center.clone().sub(rest);
          trace.push({ ms: Math.round(1000 * (ctx.time.elapsed - start)), swing: d.swing,
            active: rag.active, resting: rag.resting, hips: rag.center.toArray(), normal: move.dot(d.normal),
            lateral: move.dot(d.across), speed: rag.massSpeed, pushes: gore.mess.stats().pushWakes,
            gap: rag.active ? rag.jointGap() : undefined, transfer: { ...gore.blood.contacts?.motion?.stats } });
        };
        doors.hostRequest(d.id, 0, d.center, at(0, 0.1, -1.3), 1, 'use');
        return { started: true, mode, width: d.width, clean, query: location.search, rest: rest.toArray(),
          floor: center.toArray(), normal: d.normal.toArray(), across: d.across.toArray(), yaw: d.yaw };
      };
      return;
    }
    if (!lab) throw Error('The Range fixture requires the lab');
    const stairs = mode === 'stairs', bridge = mode === 'bridge';
    const base = stairs ? 1.08 : 0;
    const eye = stairs ? side ? new V(-4.33, 0.1, 7.8) : new V(-1.95, 0.05, 10.8)
      : side ? new V(2.65, 0.08, 10.24) : new V(-0.31, 0.05, 9.22);
    const target = stairs ? new V(0, 1.68, 7.95) : side ? new V(0.03, 1.4, 7.9) : new V(0.48, 0.86, 7.36);
    if (bridge && clean) look(new V(1.58, 0.12, 8.46), new V(0.35, 1.15, 7.43), 38);
    else look(eye, target, clean ? (stairs ? 54 : 59) : 0);
    const receiver = lab.spawner.place('trooper', new V(0, 0, 7), 'off');
    const incoming = stairs || mode === 'intercept' ? lab.spawner.place('trooper', new V(0, 0, 5.4), 'off') : null;
    receiver.yaw = 0;
    if (incoming) incoming.yaw = 0;
    const cube = (group, color, size, at) => {
      const mesh = new Mesh(new BoxGeometry(...size), new MeshStandardMaterial({ color, roughness: 0.8 }));
      mesh.position.set(...at);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };
    const trolley = new Group();
    const home = new V(0.77, 0.98, 7.42);
    let moving = null;
    function makeStairs() {
      for (let i = 0; i < 6; i++) {
        const h = (6 - i) * 0.18, d = i ? 0.36 : 2.7, z = 7.4 + i * 0.36 - d / 2;
        physics.addStaticBox(new V(0, h / 2, z), new V(1.18, h / 2, d / 2), null, 'concrete');
        cube(render.scene, 0x6b7683, [2.36, h, d], [0, h / 2, z]);
        cube(render.scene, 0xcbb376, [2.36, 0.025, 0.055], [0, h - 0.011, z + d / 2 - 0.025]);
      }
    }
    if (bridge) {
      const table = (z, depth, y, color) => {
        const at = new V(0.68, y - 0.05, z);
        physics.addStaticBox(at, new V(0.25,0.05,depth/2), null, 'metal');
        cube(render.scene, color, [0.5,0.10,depth], at.toArray());
        for (const end of [-1,1]) {
          cube(render.scene, 0x354151, [0.39,y-0.1,0.06], [0.68,(y-0.1)/2,z + end*(depth/2-0.08)]);
        }
      };
      table(6.77, 1.4, 1.032, 0x527993);
      table(7.96, 0.87, 0.992, 0xd6a35e);
    } else if (!stairs) {
      const R = physics.R;
      moving = physics.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(home.x, home.y, home.z));
      const part = (color, size, at) => {
        cube(trolley, color, size, at);
        const shape = R.ColliderDesc.cuboid(...size.map(x => x * 0.5)).setTranslation(...at);
        physics.world.createCollider(shape.setFriction(0.8).setCollisionGroups(0x1ffff), moving);
      };
      trolley.position.copy(home);
      render.scene.add(trolley);
      part(0x718d9a, [0.68, 0.10, 1.32], [0, 0, 0]);
      cube(trolley, 0xcbaa73, [0.68, 0.015, 1.32], [0, 0.043, 0]);
      part(0x455666, [0.61, 0.055, 1.23], [0, -0.8, 0]);
      for (const x of [-0.27, 0.27]) for (const z of [-0.575, 0.575]) {
        part(0x596770, [0.045, 0.79, 0.045], [x, -0.43, z]);
        part(0x292d33, [0.07, 0.17, 0.11], [x, -0.89, z]);
      }
    }
    physics.flushQueries();
    window.startSupport = () => {
      if (stairs) {
        makeStairs();
        physics.flushQueries();
      }
      const put = (e, at, dir, stand) => {
        const c = e.char;
        gore.giveBack(c);
        e.physical = false;
        c.root.position.copy(at);
        e.position.copy(at);
        c.root.rotation.set(0, 0, 0);
        c.root.updateMatrixWorld(true);
        if (stand) c.anim.stumble(dir.clone().normalize(), 0.5, H.chest);
        const stumble = { seconds: 2.5, budget: stairs ? 1 : 0.85 };
        const ok = gore.knockdown(c, { velocity: dir, stumble: stand ? stumble : undefined, lie: 3 });
        if (!ok) throw Error('knockdown refused at ' + at.toArray().join(', '));
        enemies.model.offFeet(e);
        return gore.owned.get(c).rag;
      };
      const rag = put(receiver, new V(0, base, 7), new V(0, 0, stairs ? 0.08 : 1.65), true);
      const drive = rag.muscle.collapse;
      const other = incoming ? put(incoming, new V(0, base + lift, stairs ? 6.19 : approach),
        new V(0, stairs ? 0 : upward, speed), false) : null;
      if (stairs && wet) {
        // One finite initial dose on each glove. No trail is drawn here.
        for (const body of [receiver, incoming]) {
          for (const hand of [H.handL, H.handR]) gore.blood.contacts?.glove(body.char, hand, 1);
        }
      }
      const trace = window.supportTrace = [];
      const update = gore.update.bind(gore);
      const start = ctx.time.elapsed;
      const beforeStep = ctx.physics.step.bind(ctx.physics);
      ctx.physics.step = dt => {
        const t = ctx.time.elapsed - start;
        if (moving) {
          const slide = mode === 'slip' ? Math.min(1, Math.max(0, (t - 0.345) * 4)) : 0;
          const next = home.clone().add(new V(slide * 0.31, 0, Math.min(0.45, 0.35 * t)));
          moving.setNextKinematicTranslation(next);
          trolley.position.copy(next);
        }
        beforeStep(dt);
      };
      gore.update = () => {
        update();
        if (trace.length >= 180) return;
        const p = drive.handSupport;
        const c = receiver.char;
        const h = c.bones[H.handL], skin = c.rig.bones[H.handL].hit;
        const hand = new V(...skin.to).applyMatrix4(h.matrixWorld);
        const entry = gore.crowd.recent.get(rag);
        const film = gore.blood.contacts;
        trace.push({
          ms: Math.round(1000 * (ctx.time.elapsed - start)), phase: p?.phase, loss: p?.loss, spring: p?.spring, impulse: p?.impulse,
          shifted: bridge && p?.transferred, load: p?.load, target: p?.point.toArray(), contact: entry ? Math.round(1000 * (entry.at - start)) : undefined,
          contactImpulse: entry?.bearing?.total, strength: gore.downed(c)?.strength, same: gore.owned.get(c)?.rag === rag,
          back: gore.handedBack(c), standing: gore.downed(c)?.standing, incoming: other?.center.toArray(), hips: rag.center.toArray(),
          shoulder: c.bones[H.upperArmL].getWorldPosition(new V()).toArray(), hand: hand.toArray(), gap: rag.active ? rag.jointGap() : undefined,
          clearance: moving ? hand.y - skin.radius - trolley.position.y - 0.05 : undefined, trolley: moving?.translation(),
          transfer: wet && film ? { pickups: film.pickups, exchanges: film.exchanges, slides: film.slides,
            deposits: film.deposits, relays: film.relays } : undefined,
        });
      };
      return { started: true, mode, side, speed, lift, approach, upward, clean, wet, query: location.search };
    };
  }, { mode, side, clean, wet, speed: Number(process.env.SUPPORT_SPEED ?? (mode === 'intercept' ? 5.6 : 4.8)),
    lift: Number(process.env.SUPPORT_HEIGHT ?? (mode === 'intercept' ? 1.4 : 0.6)),
    approach: Number(process.env.SUPPORT_ORIGIN ?? 5), upward: Number(process.env.SUPPORT_UPWARD ?? 3.8) });
  await helpers.sleep(512);
  const result = await page.evaluate(() => window.startSupport());
  await helpers.sleep(16);
  if (probe) {
    if (process.env.SUPPORT_MATCH === '1') {
      for (let i = 0; i < 5; i++) {
        if (i) await steady.frames(page, 20);
        await helpers.shot('frame-' + i * 10);
      }
      await steady.frames(page, 65);
    } else await recordTicks(page, helpers.outDir, 145);
    result.trace = await page.evaluate(() => window.supportTrace);
  }
  return result;
}

/** Real browser timings. Six simultaneous falling pairs in a crowded
 * Range lane. Physics includes all substeps. The one-pixel read makes the
 * total frame include rendering on this machine. */
async function profile(page) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 125000 });
  return page.evaluate(() => {
    const { ctx, game } = window.__op2, { player, render, physics, gore, enemies } = ctx;
    const V = player.eye.constructor, lab = window.__lab;
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    const gl = render.renderer.getContext(), pixel = new Uint8Array(4);
    const step = () => { tick(1 / 60); frame(true); };
    const fence = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    render.dynamicResolution.enabled = lab.settings.overlay = lab.settings.progression = false;
    player.modifiers.invulnerable = true;
    enemies.reset();
    player.teleport(new V(0, 0.05, 10.6), 0);
    player.pitch = -0.17;
    const actors = [];
    for (let i = 0; i < 12; i++) {
      const at = new V(((i >> 1) - 2.5) * 1.33, 0, i % 2 ? 4.79 : 5.6);
      const e = lab.spawner.place('trooper', at.clone(), 'off');
      e.yaw = 0;
      actors.push({ e, at });
    }
    for (let i = 0; i < 60; i++) step();
    let probes = 0, crowd = 0;
    const update = gore.crowd.update.bind(gore.crowd);
    gore.crowd.update = (...args) => {
      const start = performance.now();
      update(...args);
      crowd += performance.now() - start;
      probes += 60 - gore.crowd.remaining;
    };
    function phase(count) {
      const data = { frameMs: [], physicsMs: [], crowdMs: [], probes: [], calls: [], standing: [] };
      fence();
      for (let i = 0; i < count; i++) {
        probes = crowd = 0;
        const start = performance.now();
        step();
        fence();
        data.frameMs.push(performance.now() - start);
        data.physicsMs.push(physics.stepMs);
        data.crowdMs.push(crowd);
        data.probes.push(probes);
        data.calls.push(render.lastCalls);
        data.standing.push(actors.filter(({ e }) => gore.downed(e.char)?.standing).length);
      }
      return data;
    }
    const before = phase(60);
    for (const { e } of actors) gore.giveBack(e.char);
    for (const [i, { e, at }] of actors.entries()) {
      const c = e.char;
      e.physical = false;
      const falling = i % 2;
      if (falling) at.y += 0.6;
      e.position.copy(at);
      c.root.position.copy(at);
      c.root.rotation.set(0, 0, 0);
      c.root.updateMatrixWorld(true);
      const velocity = new V(0, 0, falling ? 4.8 : 0.08);
      if (!gore.knockdown(c, { velocity, stumble: falling ? undefined : { seconds: 2.5, budget: 1 }, lie: 3 })) {
        throw Error('Failed to start pair ' + i);
      }
      enemies.model.offFeet(e);
    }
    const contacts = phase(60), after = phase(60);
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return { query: location.search, quality: render.qualityLevel, width: gl.drawingBufferWidth,
      height: gl.drawingBufferHeight, gpu: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
      before, contacts, after, glError: gl.getError() };
  });
}
