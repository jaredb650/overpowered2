// Range trigger for tools/sheet.mjs or the live Animation Studio sheet.
// Take "split" leaves both halves to the game. "pull" and "interrupt"
// pose only the two cut surfaces for a matched, repeatable load test.
// "tray" adds a translating, tipping support beneath the same opening.
import * as steady from './lib/steady.mjs';
const probe = !process.env.OP2_SHEET;
const measure = probe && process.env.ORGANS_PROFILE === '1';
export async function before(page) {
  if (measure) {
    await page.addInitScript(() => {
      localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
      let seed = 1;
      Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    });
  } else if (probe) await steady.install(page, { seed: 1 });
}

export default async function organs(page, helpers) {
  if (measure) return profile(page);
  if (probe) {
    await steady.ready(page);
    await steady.advance(page, 500);
    helpers = steady.helpers(page, helpers);
  }
  for (let i = 0; i < 480 && !await page.evaluate(() => window.__op2?.game?.state === 'playing'); i++) {
    await page.waitForTimeout(80);
    await helpers.sleep(64);
  }
  const mode = process.env.ORGANS_SCENE ?? 'split', side = process.env.ORGANS_SIDE === '1';
  if (!['split', 'pull', 'interrupt', 'tray'].includes(mode)) throw Error('Unknown ORGANS_SCENE');
  const hud = process.env.ORGANS_HUD === '1';
  await page.evaluate(async ({ mode, side, hud }) => {
    const { ctx } = window.__op2;
    const { gore, render, player, enemies, physics, characters } = ctx;
    const V = player.position.constructor;
    const lab = window.__lab;
    lab.settings.overlay = false;
    lab.hint.style.visibility = 'hidden';
    render.dynamicResolution.enabled = false;
    if (ctx.viewmodel.torch) ctx.viewmodel.torch.visible = false;
    enemies.reset();
    if (!hud) {
      render.viewScene.visible = false;
      const canvas = render.renderer.domElement;
      for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
      for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    }
    const tray = mode === 'tray', staged = mode !== 'split';
    let moveTray, table;
    if (tray) {
      const source = await (await fetch('/src/gore/rope.ts')).text();
      const path = source.match(/from "([^"]+\/deps\/three\.js[^"]*)"/)?.[1];
      if (!path) throw Error('Missing renderer module');
      const { Group, BoxGeometry, CylinderGeometry, Mesh, MeshStandardMaterial, Quaternion, Euler } = await import(path);
      const { R, world } = physics;
      const frame = new Group();
      render.scene.add(frame);
      const pos = new V(0.344, 0.44, 7.255), q = new Quaternion();
      table = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y, pos.z));
      function panel(color, size, at, collider = false) {
        const mesh = new Mesh(new BoxGeometry(...size), new MeshStandardMaterial({ color, roughness: 0.39, metalness: 0.27 }));
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.position.set(...at);
        frame.add(mesh);
        if (collider) world.createCollider(R.ColliderDesc.cuboid(...size.map(n => n / 2))
          .setTranslation(...at).setFriction(0.55).setCollisionGroups(0x1ffff), table);
      }
      panel(0x617583, [0.92, 0.06, 0.66], [0, 0, 0], true);
      panel(0x394652, [0.907, 0.058, 0.654], [0, -0.041, 0]);
      panel(0xc8aa72, [0.914, 0.012, 0.018], [0, -0.014, 0.328]);
      panel(0x364655, [0.908, 0.082, 0.02], [0, 0.059, -0.32], true);
      for (const x of [-0.45, 0.45]) {
        panel(0x899eab, [0.022, 0.085, 0.655], [x, 0.023, 0], true);
        for (const z of [-0.27, 0.27]) {
          const bolt = new Mesh(new CylinderGeometry(0.012, 0.013, 0.004, 8), new MeshStandardMaterial({ color: 0x455461 }));
          bolt.position.set(x, 0.066, z);
          frame.add(bolt);
        }
      }
      const base = new Group();
      render.scene.add(base);
      function foot(color, size, p) {
        const m = new Mesh(new BoxGeometry(...size), new MeshStandardMaterial({ color, metalness: 0.45, roughness: 0.4 }));
        m.position.set(...p);
        m.castShadow = m.receiveShadow = true;
        base.add(m);
        return m;
      }
      for (const x of [-0.19, 0.19]) {
        foot(0x546377, [0.05, 0.045, 0.4], [x, 0.062, 0]);
        for (const z of [-0.15, 0.15]) foot(0x1b1c20, [0.07, 0.05, 0.075], [x, 0.025, z]);
      }
      foot(0x59626a, [0.4, 0.04, 0.072], [0, 0.081, 0]);
      foot(0x364655, [0.097, 0.19, 0.097], [0, 0.17, 0]);
      foot(0xc8aa72, [0.111, 0.015, 0.111], [0, 0.25, 0]);
      const piston = foot(0x899eab, [0.076, 1, 0.076], [0, 0, 0]);
      const turn = new Euler();
      moveTray = (t, smooth) => {
        const shift = smooth((t - 0.46) / 0.83);
        const tilt = smooth((t - 1.2) / 0.65);
        const approach = 1 - smooth(t / 0.26);
        frame.position.copy(pos).add(new V(0.42 * approach + 0.27 * shift, 0.18 * tilt, 0.115 * shift));
        base.position.copy(frame.position).setY(0);
        base.rotation.y = -0.63 * shift;
        piston.scale.y = frame.position.y - 0.29;
        piston.position.y = 0.23 + piston.scale.y * 0.5;
        frame.quaternion.copy(q.setFromEuler(turn.set(0.09 + 1.15 * tilt, -0.63 * shift, -0.12, 'YXZ')));
        table.setNextKinematicTranslation(frame.position);
        table.setNextKinematicRotation(q);
      };
      moveTray(0, () => 0);
      physics.flushQueries();
    }
    const eye = side ? new V(1.68, 0.05, 8.06) : new V(-0.32, 0.05, 8.94);
    const target = new V(0, staged ? 1.015 : 0.82, 7.07);
    if (!staged && !side) { eye.set(-0.28, 0.05, 9.27); target.x = 0.53; }
    if (tray) { eye.set(1.4, 0.05, 8.98); target.set(0.32, 0.66, 7.26); }
    player.teleport(eye, Math.atan2(eye.x - target.x, eye.z - target.z));
    player.pitch = Math.atan2(target.y - eye.y - 1.6, Math.hypot(eye.x - target.x, eye.z - target.z));
    if (!hud) ctx.camera.setBaseFov(staged ? 38 : 54);
    const c = characters.spawn('trooper');
    render.scene.add(c.root);
    c.root.position.set(0, 0, 7);
    c.root.updateMatrixWorld(true);
    window.startOrgans = () => {
      const info = window.organTake = { mode, side, hud, query: location.search, started: false, trace: [] };
      const point = new V(0, 1.035, 7);
      const start = ctx.time.elapsed;
      const spill = gore.sliced.onSpill;
      let halves;
      gore.sliced.onSpill = e => {
        spill(e);
        info.started = true;
        info.region = e.plan.region;
        info.hanging = e.plan.hangRopes;
        halves = [e.upper, e.lower].map(h => ({ h, origin: h.mesh.position.clone() }));
        if (staged) for (const { h } of halves) {
          h.ragPrep = null;
          h.body.setBodyType(physics.R.RigidBodyType.KinematicPositionBased, true);
        }
      };
      const smooth = t => Math.max(0, Math.min(1, t)) ** 2 * (3 - 2 * Math.max(0, Math.min(1, t)));
      const step = physics.step.bind(physics);
      let touched = false;
      physics.step = dt => {
        const t = ctx.time.elapsed - start;
        moveTray?.(t, smooth);
        if (staged && halves) {
          const s = smooth(t / 0.6);
          for (const [i, { h, origin }] of halves.entries()) {
            const slide = i && tray ? smooth(t / 0.23) : s;
            h.body?.setNextKinematicTranslation(origin.clone().add(new V((i ? -0.33 : 0.33) * slide, (i ? 0 : 0.30) * s, 0)));
          }
          if (mode === 'interrupt' && t > 0.49 && !touched) {
            const p = gore.ropes.ropes[0].x;
            info.hits = gore.ropes.disturb(p[15], p[16], p[17]);
            touched = true;
          }
        }
        step(dt);
      };
      const update = gore.update.bind(gore);
      gore.update = () => {
        update();
        if (info.trace.length > 156) return;
        const r = gore.ropes.ropes[0];
        info.trace.push({ ms: Math.round(1000 * (ctx.time.elapsed - start)),
          strands: gore.ropes.live, organs: gore.chunks.aliveOrgans.length, rag: halves?.map(({ h }) => !!h.ragRoot),
          centre: halves?.map(({ h }) => h.mesh.position.toArray()), serial: r.serial,
          fixed: !!r.target, tethered: !!r.other, pull: r.pull, released: r.releasedAt,
          tray: table?.translation(), tilt: table?.rotation(),
          ring: (() => {
            const p = gore.ropes.pos, offset = 3 * 9 * 18;
            let max = 0;
            for (let i = offset; i < offset + 27; i += 3) {
              const j = offset + ((i + 12 - offset) % 27);
              max = Math.max(max, Math.hypot(p[j] - p[i], p[j + 1] - p[i + 1], p[j + 2] - p[i + 2]));
            }
            return max;
          })(),
          ink: gore.ropes.ropes.filter(v => v.alive).map(v => v.contact?.ink),
          supporting: gore.chunks.aliveOrgans.filter(c => c.inertia?.pressure?.support.weight > 0).length,
          folded: gore.chunks.aliveOrgans.filter(c => c.inertia?.pressure?.side.shown.lengthSq() > 0).length,
          seats: gore.ropes.ropes.filter(v => v.alive).map(v => v.contact?.seats?.filter(p => p.source?.collider?.parent() === table && table).length ?? 0),
          loose: gore.ropes.ropes.filter(v => v.alive && !v.owner).map(v => [...v.x.slice(15, 18)]),
          first: [...r.x.slice(0, 3)], middle: [...r.x.slice(15, 18)], tip: [...r.x.slice(-3)] });
      };
      gore.slice(c, point, new V(0.1, 1, 0.08).normalize(), {
        amount: 200, type: 'slash', point: point.clone(), dir: new V(1, 0.05, 0).normalize(),
        source: 'greatsword', force: 0,
      });
      return { mode, side, hud };
    };
  }, { mode, side, hud });
  await helpers.sleep(512);
  const take = await page.evaluate(() => window.startOrgans());
  await helpers.sleep(16);
  if (probe) {
    await steady.frames(page, 142);
    return page.evaluate(() => window.organTake);
  }
  return take;
}

/** The whole pool in view. Every anchor moves through the same cycle.
 * Read one pixel after each full frame so the GPU work is accounted for. */
async function profile(page) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 125000 });
  return page.evaluate(async () => {
    const source = await (await fetch('/src/gore/rope.ts')).text();
    const path = source.match(/from "([^"]+\/deps\/three\.js[^"]*)"/)?.[1];
    if (!path) throw Error('Missing renderer module');
    const { Object3D } = await import(path);
    const { ctx, game } = window.__op2, { player, render, physics, gore, enemies } = ctx;
    const V = player.eye.constructor, root = render.scene, { ropes, chunks } = gore;
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    const gl = render.renderer.getContext(), pixel = new Uint8Array(4);
    const fence = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const step = () => { tick(1 / 60); frame(true); };
    render.dynamicResolution.enabled = window.__lab.settings.overlay = false;
    enemies.reset();
    player.teleport(new V(0, 0.05, 9.7), 0);
    player.pitch = -0.34;
    for (let i = 0; i < 60; i++) step();
    // Match the stress layout independently of how many frames boot took.
    let seed = 1;
    Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const anchors = [];
    const kinds = ['stomach', 'liver', 'lung', 'heart'];
    for (let i = 0; i < 14; i++) {
      const a = new Object3D();
      const x = ((i % 7) - 3) * 0.35, z = 6.6 + Math.floor(i / 7) * 0.33;
      a.position.set(x, 0.72, z);
      root.add(a);
      anchors.push({ a, x });
      ropes.hang(a, new V(), a, 0.8, undefined, { coiled: true, spillDir: new V(0.36, -1, 0.4) });
      for (let j = 0; j < 2; j++) {
        chunks.spawn(kinds[(i * 2 + j) % 4], x, 0.33 + j * 0.35, z, 0, 0, 0.15, 0.105);
      }
    }
    let time = 0, cost = 0, probes = 0;
    const move = () => {
      time += 1 / 60;
      for (const [i, { a, x }] of anchors.entries()) a.position.x = x + 0.06 * Math.sin(5 * time + i);
      step();
    };
    for (let i = 0; i < 124; i++) move();
    for (const [system, key] of [[ropes, 'update'], [chunks, 'updateOrgans']]) {
      const run = system[key].bind(system);
      system[key] = (...args) => {
        const t = performance.now();
        run(...args);
        cost += performance.now() - t;
      };
    }
    const scan = physics.world.collidersWithAabbIntersectingAabb.bind(physics.world);
    physics.world.collidersWithAabbIntersectingAabb = (...args) => { probes++; return scan(...args); };
    const sample = () => {
      const values = { ms: [], effect: [], calls: [], probes: [], strands: [], pieces: [], sleeping: [] };
      fence();
      for (let i = 0; i < 150; i++) {
        cost = probes = 0;
        const started = performance.now();
        move();
        fence();
        values.ms.push(performance.now() - started);
        values.effect.push(cost);
        values.calls.push(render.lastCalls);
        values.probes.push(probes);
        values.strands.push(ropes.live);
        values.pieces.push(chunks.aliveOrgans.length);
        values.sleeping.push(ropes.ropes.filter(r => r.alive && r.restAt >= 0).length);
      }
      return values;
    };
    const loaded = sample();
    for (const { a } of anchors) ropes.drop(a);
    for (let i = 0; i < 140; i++) step();
    const loose = sample();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return { query: location.search, quality: render.qualityLevel, width: gl.drawingBufferWidth,
      height: gl.drawingBufferHeight, gpu: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
      loaded, loose, glError: gl.getError() };
  });
}
