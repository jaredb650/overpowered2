// Range trigger for Animation Studio's sheet or a fixed-step shot.mjs take.
// The split, settling body and joint release all use the game's ordinary paths.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as steady from './lib/steady.mjs';

const frozen = !process.env.OP2_SHEET && !process.env.PROFILE;

export async function before(page) {
  if (frozen) await steady.install(page, { seed: 723 });
  await page.addInitScript(() => {
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
    let state = 723;
    Math.random = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
  });
}

export default async function take(page, helpers) {
  if (frozen) {
    await steady.ready(page);
    await steady.advance(page, 500);
    helpers = steady.helpers(page, helpers);
  }
  const { sleep, outDir } = helpers;
  for (let i = 0; i < 540 && !await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing'); i++) {
    await page.waitForTimeout(85);
    await sleep(64);
  }
  const options = { mode: process.env.TAKE ?? 'rest', view: process.env.VIEW ?? 'near',
    n: Number(process.env.N ?? 0), force: Number(process.env.FORCE ?? 2.5), impact: Number(process.env.IMPACT ?? 55),
    hz: Number(process.env.HZ ?? 60), t0: Number(process.env.START ?? 8), offset: Number(process.env.OFFSET ?? 0) };
  await page.evaluate(async opt => {
    const { ctx, game } = window.__op2, { gore, physics, player, render: r, time } = ctx;
    const { scene, renderer, camera } = r, canvas = renderer.domElement;
    const { mode, view, hz } = opt;
    const v = (x = 0, y = 0, z = 0) => player.eye.clone().set(x, y, z);
    const fp = view === 'fp', split = mode === 'split', down = ['rest', 'again', 'twice'].includes(mode);
    const held = mode === 'lift' || mode === 'pull', lift = mode === 'lift';
    const run = game.frame.bind(game), clock = time.tick.bind(time);
    game.frame = time.tick = () => {};
    const step = () => { clock(1 / hz); run(true); };
    const log = window.separationTake = { opt, url: location.search, frames: [], deposits: [] };
    const lab = window.__lab;
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    // Start both takes at the same clock phase, irrespective of how many
    // requestAnimationFrames the Range spent compiling its first draw.
    time.clearScales();
    time.elapsed = time.playerElapsed = time.realElapsed = 3;
    time.frame = 180;
    player.teleport(v(0.31, 0.06, down ? 7.81 : 8.69), 0);
    player.pitch = down ? (fp ? -0.99 : -0.83) : -0.36;
    if (ctx.viewmodel.torch) ctx.viewmodel.torch.visible = false;
    if (!fp) {
      for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
      for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    }
    for (let i = 0; i < 30; i++) step();
    time.clearScales();
    log.start = [time.elapsed, time.frame, canvas.width, canvas.height];
    let seed = 83, calls = 0;
    Math.random = () => { calls++; return (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296; };
    const c = ctx.characters.spawn('trooper');
    scene.add(c.root);
    c.root.position.set(0, down ? 0.36 : 0, down ? 8 : 7);
    if (down) c.root.rotation.x = -Math.PI / 2;
    c.root.updateMatrixWorld(true);
    if (down) {
      gore.ragdoll(c, { limp: true, velocity: v(0, -0.6) });
      const rag = gore.owned.get(c).rag;
      gore.handOver(c, new Float32Array(c.bones.length * 6));
      for (let i = 0; i < 600 && rag.active; i++) {
        clock(1 / hz);
        physics.step(time.dt);
        gore.update();
      }
      c.root.updateMatrixWorld(true);
      c.skeleton.update();
    }
    c.setLod(0, true);
    const at = (bone, who = c) => who.bones[bone].getWorldPosition(v());
    const origin = split ? v(0, 1.035, 7) : at(6);
    log.origin = origin.toArray();
    const smooth = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
    let move, bench;
    if (lift) {
      const js = await (await fetch('/src/gore/partingFilm.ts')).text();
      const path = js.match(/from "([^"]+\/deps\/three\.js[^"]*)"/)?.[1];
      const { Group, Mesh, MeshStandardMaterial, BoxGeometry, CylinderGeometry } = await import(path);
      const part = new Group();
      scene.add(part);
      const { R, world } = physics;
      const start = origin.clone().add(v(0.1, -0.16, 0.01));
      bench = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(...start.toArray()));
      world.createCollider(R.ColliderDesc.cuboid(0.046, 0.018, 0.16).setCollisionGroups((32 << 16) | 1), bench);
      const panel = (geometry, color, pos) => {
        const m = new Mesh(geometry, new MeshStandardMaterial({ color, roughness: 0.36, metalness: 0.25 }));
        m.position.copy(pos);
        m.castShadow = m.receiveShadow = true;
        part.add(m);
      };
      panel(new BoxGeometry(0.092, 0.036, 0.32), 0x8897a2, v());
      panel(new BoxGeometry(0.088, 0.02, 0.316), 0x3d4d5f, v(0, -0.027));
      panel(new BoxGeometry(0.075, 0.007, 0.002), 0xe3b15e, v(0, 0.004, 0.16));
      for (const z of [-0.14, 0.14]) {
        for (const x of [-0.028, 0.028]) panel(new CylinderGeometry(0.005, 0.005, 0.004, 8), 0x48596b, v(x, 0.018, z));
        panel(new CylinderGeometry(0.025, 0.03, 0.53, 12), 0x637682, v(0, -0.3, z * 0.6));
      }
      move = t => {
        const rise = smooth((t - 0.35) / 0.45);
        const slip = smooth((t - 1.09) / 0.4);
        part.position.copy(start).add(v(0.005 * rise, 0.17 * rise, -0.395 * slip));
        part.rotation.z = rise * 0.13;
        bench.setNextKinematicTranslation(part.position);
        bench.setNextKinematicRotation(part.quaternion);
      };
      move(0);
      physics.flushQueries();
    }
    const grip = c.bones[6].getWorldQuaternion(camera.quaternion.clone());

    let limb, halves, start = 0, i = 0, rng = 0, cost = 0;
    const spill = gore.sliced.onSpill;
    gore.sliced.onSpill = e => {
      spill(e);
      halves = [e.upper, e.lower];
      log.spill = i;
      log.caps = halves.map(h => h.mesh.geometry.groups);
    };
    const parting = gore.pours.parting;
    const append = parting.append.bind(parting);
    parting.append = (...args) => {
      const before = calls, t = performance.now();
      const result = append(...args);
      cost += performance.now() - t;
      rng += calls - before;
      return result;
    };
    const rub = r.decals.rub.bind(r.decals);
    r.decals.rub = (p, n, tangent, l, w, ink, support, wipe) => {
      log.deposits.push({ i, p: p.toArray(), n: n.toArray(), l, w, ink, on: !!support,
        bench: !!bench && support?.collider?.parent() === bench });
      rub(p, n, tangent, l, w, ink, support, wipe);
    };
    const focus = origin.clone(), onBody = c.bones[5].worldToLocal(origin.clone());
    window.nextSeparation = save => {
      cost = 0;
      if (i === opt.t0) {
        start = time.elapsed;
        if (split) gore.slice(c, origin.clone(), v(0.1, 1, 0.08).normalize(), {
          amount: 200, type: 'slash', point: origin.clone(), dir: v(1, 0.05).normalize(), source: 'greatsword', force: 0,
        });
        else {
          limb = gore.sever(c, 'forearmL', { type: 'slash', source: 'sword', amount: 45, bone: 6,
            point: origin.clone(), force: opt.force, dir: v(1, -0.22, 0.08).normalize() })?.limb;
          if (!limb) throw Error('Separation missing');
        }
      }
      if (held && limb) {
        const t = (i - opt.t0) / hz;
        const start = smooth(t / 0.39), out = smooth((t - 1.58) / 0.28);
        move?.(t);
        const anchor = origin.clone().add(v(0.211 * start + 0.19 * out, -0.041 * start, 0.055 * start));
        gore.holdPart(limb, anchor);
        gore.poseHeldPart(limb, anchor, grip);
      }
      const second = mode === 'twice' && i === opt.impact + 30;
      if ((i === opt.impact && (mode === 'again' || mode === 'twice')) || second) {
        const p = second ? c.bones[5].localToWorld(onBody.clone()).lerp(at(5), 0.13) : at(6, limb.handle.piece);
        const hit = gore.raycastCorpses(p.clone().add(v(0, 0.5)), v(0, -1), 1.1, true);
        if (hit) {
          log[second ? 'last' : 'later'] = { i, p: hit.point.toArray(), who: hit.handle === limb.handle ? 'limb' : 'body', bone: hit.bone };
          gore.damageCorpse(hit, { type: 'bullet', source: 'smg', amount: 22, force: second ? 12 : 7, bone: hit.bone,
            point: hit.point.clone(), dir: v(1, -0.15, 0.1).normalize() });
        }
      }
      step();
      const a = split ? origin : c.bones[5].localToWorld(onBody.clone());
      const b = limb && at(6, limb.handle.piece);
      const flap = parting.folds?.pieces.find(f => f.live);
      const f = { i, s: start ? time.elapsed - start : null, a: a.toArray(), b: b?.toArray(), gap: b?.distanceTo(a),
        faces: halves?.map(h => ({ p: h.p.toArray(), q: h.q.toArray(), rag: !!h.ragRoot })),
        rng, cost, calls, draw: r.lastCalls, camera: camera.position.toArray(), pose: camera.quaternion.toArray() };
      if (flap) f.fold = { held: flap.held, open: flap.open, p: flap.points.map(p => p.toArray()),
        wear: flap.wear.slice(), tension: flap.tension.slice(), ink: flap.ink, stamps: flap.contact.stamps, still: flap.still,
        support: flap.contact.seats.map(s => s.pressure), on: flap.ends.map(e => e.owner?.type) };
      if (bench) {
        const p = bench.translation();
        f.carrier = [p.x, p.y, p.z];
        f.seated = flap?.contact.seats.map(s => s.collider?.parent() === bench);
      }
      log.frames.push(f);
      if (save && !fp) {
        const pos = camera.position.clone(), rot = camera.quaternion.clone(), fov = camera.fov;
        const up = camera.up.clone(), visible = r.viewScene.visible;
        const offset = down ? v(0.22, 0.73, 0.37) : split ? v(0.23, 0.46, 1.48) : v(0.7, 0.07, 0.69);
        if (down) {
          focus.copy(origin).add(v(0.12, 0, opt.offset));
          camera.up.set(0, 0, -1);
        } else if (split) {
          const t = (i - opt.t0) / hz;
          const fall = smooth((t - 0.19) / 0.41);
          focus.copy(origin).add(v(0.145 + fall * 0.27, 0.14 - fall * 1.031, opt.offset));
          offset.y += 0.29 * fall;
        } else focus.copy(origin).add(v(0.015, -0.135, opt.offset));
        if (held) {
          focus.copy(origin).add(v(0.13, -0.036, 0));
          offset.set(0.18, 0.33, 0.61);
        }
        if (view === 'side') offset.set(1.13, 0.32, -0.17);
        if (view === 'wide') offset.multiplyScalar(1.8);
        camera.position.copy(focus).add(offset);
        camera.lookAt(focus);
        camera.fov = 34;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        r.viewScene.visible = false;
        r.render();
        camera.position.copy(pos);
        camera.quaternion.copy(rot);
        camera.up.copy(up);
        camera.fov = fov;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        r.viewScene.visible = visible;
      }
      if (renderer.getContext().getError()) throw Error('WebGL error on frame ' + i);
      i++;
      if (save && opt.n) return canvas.toDataURL('image/jpeg', 0.966).split(',')[1];
    };
    if (!opt.n) game.frame = () => window.nextSeparation(true);
  }, options);
  if (!options.n) return options;
  const picks = new Set((process.env.PICKS ?? '').split(',').map(Number));
  for (let i = 0; i < options.n; i++) {
    const jpg = await page.evaluate(save => window.nextSeparation(save), process.env.WRITE === '1' || picks.has(i));
    if (jpg) writeFileSync(join(outDir, String(i).padStart(3, '0') + '.jpg'), Buffer.from(jpg, 'base64'));
  }
  const log = await page.evaluate(() => window.separationTake);
  writeFileSync(join(outDir, 'track.json'), JSON.stringify(log));
  return { ...options, spill: log.spill, later: log.later, last: log.last, marks: log.deposits.length,
    transitions: log.frames.filter((f, i, a) => f.fold?.held !== a[i - 1]?.fold?.held)
      .map(f => [f.i, f.fold?.held, f.gap]), random: log.frames.at(-1).rng };
}
