// Use the earlier input replay unchanged, including the same seeded shatter
// roll. Set PIECE=brush, board, crowd, cart, spill, relay, helmet or sleeve. Add &emergent6=0 to
// compare, N=160 WRITE=1 to save a 60 Hz film. Runs in Animation Studio too.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import replay, { before } from './gore4-emergent.mjs';

export { before };

export default async function capture(page, helpers) {
  if (process.env.TETHER_FRAMES) throw Error('Use N instead of TETHER_FRAMES');
  const { outDir } = helpers;
  await replay(page, helpers);
  const settings = {
    scene: process.env.PIECE ?? 'brush',
    view: process.env.VIEW ?? 'wide',
    x: Number(process.env.X ?? -0.25), z: Number(process.env.Z ?? 5.11),
    release: Number(process.env.RELEASE ?? 64),
    frames: Number(process.env.N ?? 0), profile: process.env.PROFILE === '1',
    offset: Number(process.env.AIM ?? 0),
  };
  const first = await page.evaluate(async opt => {
    const { ctx, game } = window.__op2, { render: r, enemies: e, physics, gore } = ctx;
    game.frame = () => {};
    const { scene, view } = opt;
    const camera = r.camera, V = ctx.player.eye.constructor, canvas = r.renderer.domElement;
    const part = scene === 'helmet' ? 5 : scene === 'sleeve' ? 4 : 0;
    const actor = e.alive[0], target = actor.plates[part], mesh = target.mesh, debris = e.debris;
    const log = window.tetherLog;
    log.settings = opt;
    log.url = location.search;
    log.rubs = [];
    const rub = r.decals.rub.bind(r.decals);
    let i = log.frames.length, rng = 0, cost = 0;
    r.decals.rub = (p, n, along, length, width, ink, on, broken) => {
      log.rubs.push({ frame: i, p: p.toArray(), n: n.toArray(), length, width, ink,
        target: on === mesh ? 'shell' : on ? 'moving' : 'fixed' });
      rub(p, n, along, length, width, ink, on, broken);
    };
    const update = debris.update.bind(debris);
    debris.update = dt => {
      const old = Math.random;
      Math.random = () => { rng++; return old(); };
      const start = performance.now();
      try { update(dt); } finally { cost = performance.now() - start; Math.random = old; }
    };
    if (view !== 'fp') {
      for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
      for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    }
    const snap = h => !h?.score ? undefined : {
      other: h.actor ? h.actor === actor ? 'wearer' : 'other' : h.body ? 'body'
        : h.collider?.parent() ? 'prop' : 'world', bone: h.bone, closing: h.closing, depth: h.depth,
      point: h.point.toArray(), velocity: h.velocity.toArray(), normal: h.normal.toArray(),
    };
    const rubble = ctx.world.objects.walls.debris;
    let cart;
    if (scene === 'cart') {
      const three = (await (await fetch('/src/enemies/plateContact.ts')).text()).match(/from "([^"]+\/deps\/three\.js[^"]*)"/)?.[1];
      const { Mesh, BoxGeometry, MeshStandardMaterial } = await import(three);
      const { R, world } = physics;
      const p = new V(opt.x, 0.18, opt.z);
      const carrier = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(...p.toArray()));
      world.createCollider(R.ColliderDesc.cuboid(1.04, 0.14, 0.74).setCollisionGroups((32 << 16) | 1), carrier);
      const model = new Mesh(new BoxGeometry(2.08, 0.28, 1.48),
        new MeshStandardMaterial({ color: 0x3b565c, metalness: 0.45, roughness: 0.56 }));
      model.position.copy(p);
      r.scene.add(model);
      cart = () => {
        if (i < opt.release) return;
        if (i === opt.release + 45) {
          model.removeFromParent();
          world.removeRigidBody(carrier);
          cart = undefined;
          return;
        }
        model.position.x -= 0.018;
        model.rotation.y -= 0.016;
        carrier.setNextKinematicTranslation(model.position);
        carrier.setNextKinematicRotation(model.quaternion);
      };
    }
    const tracking = new V();
    let locked = false;
    window.nextPiece = save => {
      if (part && i < 34 && target.hp > 0) {
        const p = mesh.getWorldPosition(new V());
        if (scene === 'helmet') p.y += opt.offset;
        else p.x += opt.offset;
        const aim = p.sub(ctx.player.eye);
        ctx.player.yaw = Math.atan2(-aim.x, -aim.z);
        ctx.player.pitch = Math.atan2(aim.y, Math.hypot(aim.x, aim.z));
      }
      if (scene === 'spill' && i === 45) gore.blood.pool(new V(opt.x, 0.02, opt.z), 0.47, 0.21);
      if (scene === 'relay' && i === 54) gore.blood.pool(new V(0.96, 0.02, 4.68), 0.59, 0.23);
      if (scene === 'board' && i === opt.release) {
        rubble.throw('plywood', new V(opt.x - 1.45, 0.126, opt.z), camera.quaternion.clone().identity(),
          new V(0.3, 0.112, 0.26), new V(10.5, -0.18, 0), 0, 1.5);
      }
      if ((scene === 'crowd' || scene === 'relay') && i === opt.release) {
        const visitor = window.__lab.spawner.place('husk', new V(opt.x - 1.65, 0, opt.z), 'off');
        visitor.yaw = Math.PI / 2;
        visitor.push.set(15, 0, 0);
      }
      cart?.();
      window.nextTetherFrame();
      const f = log.frames.at(-1), t = debris.active.find(o => o.mesh === mesh)?.tether;
      if (part) {
        f.hp = target.hp;
        f.pos = mesh.getWorldPosition(new V()).toArray();
        f.life = debris.active.find(o => o.mesh === mesh)?.life;
        f.state = t ? t.settled ? 'rest' : t.landed ? 'skid' : t.hanging ? 'held' : 'free'
          : target.hp > 0 ? 'bolted' : mesh.visible ? f.life ? 'thrown' : 'gone' : 'shattered';
        f.vel = t?.velocity.toArray();
        f.wear = mesh.userData.plateHits;
      }
      const contacts = t?.contacts;
      if (opt.profile && contacts && [48, 70, 85].includes(i)) {
        // Isolate the work of four collision readers on the current pose.
        // Single updates are usually shorter than the browser timer tick.
        const probes = Array.from({ length: 4 }, () =>
          new contacts.constructor(mesh, t.velocity, t.spin, ctx, contacts.dome));
        const values = [];
        for (let batch = -8; batch < 48; batch++) {
          const start = performance.now();
          for (let k = 0; k < 40; k++) for (const p of probes) {
            p.begin(1 / 60);
            p.probe(ctx, 1 / 60, t.hanging, actor, t.mount, false);
          }
          const ms = performance.now() - start;
          if (batch >= 0) values.push(ms / 40);
        }
        f.profile = { values, checks: probes[0].checks, bones: probes[0].bones, casts: probes[0].casts };
      }
      f.side = snap(contacts?.side);
      f.floor = snap(contacts?.floor);
      f.fatigue = t?.fatigue;
      f.spin = t?.spin.toArray();
      f.held = t?.hanging;
      f.ink = t?.stain?.ink;
      f.remaining = t?.stain?.source?.remaining;
      f.wearer = actor.position.toArray();
      f.health = actor.health;
      f.neighbourHealth = e.alive[1]?.health;
      f.prints = t?.stain?.prints;
      f.checks = contacts?.checks;
      f.casts = contacts?.casts;
      f.bones = contacts?.bones;
      f.rng = rng;
      f.cost = cost;
      f.debris = rubble.moving.map(a => a.p.toArray());
      f.neighbour = e.alive[1]?.position.toArray();
      f.feet = e.alive[1]?.char.bones.slice(11, 17).map(b => new V().setFromMatrixPosition(b.matrixWorld).toArray());
      f.draws = r.lastCalls;
      f.quat = mesh.quaternion.toArray();
      if (t) {
        if (!locked) tracking.copy(mesh.position);
        else tracking.lerp(mesh.position, 0.41);
        locked = true;
      }
      if (view !== 'fp' && (save || !opt.frames)) {
        const pos = camera.position.clone(), rot = camera.quaternion.clone(), fov = camera.fov, visible = r.viewScene.visible;
        const smooth = x => x * x * (3 - 2 * x);
        const k = smooth(Math.min(1, Math.max(0, (i - 42) / 40)));
        const focus = new V(-0.085 - k * 0.26, 1.45 - k * 1.05, 4.98 + k * 0.35);
        if (part) {
          focus.y = scene === 'helmet' ? 2.04 : 1.57;
          if (scene === 'sleeve') focus.x = -0.36;
        }
        const offset = new V(1.21 - k * 0.35, 0.27 + k * 1.07, 2.28 + k * 0.16);
        if (view === 'follow' || view === 'left') {
          if (t) focus.lerp(tracking, part ? 0.95 : smooth(Math.min(1, Math.max(0, (i - 43) / 18))) * 0.95);
          if (view === 'left' || scene === 'sleeve') offset.x *= -1;
          offset.multiplyScalar(part ? 0.72 : 0.80);
        }
        camera.position.copy(focus).add(offset);
        camera.lookAt(focus);
        camera.fov = view === 'follow' || view === 'left' ? 32 : 43;
        camera.updateProjectionMatrix(); camera.updateMatrixWorld();
        r.viewScene.visible = false;
        r.render();
        camera.position.copy(pos); camera.quaternion.copy(rot); camera.fov = fov;
        camera.updateProjectionMatrix(); camera.updateMatrixWorld(); r.viewScene.visible = visible;
      }
      i++;
      if (r.renderer.getContext().getError()) throw Error('WebGL error on frame ' + i);
      if (save) return canvas.toDataURL('image/jpeg', 0.957).split(',')[1];
    };
    game.frame = opt.frames ? () => {} : () => window.nextPiece(false);
    return i;
  }, settings);
  if (!settings.frames) return settings;
  const picks = new Set((process.env.PICKS ?? '').split(',').map(Number));
  for (let i = first; i < settings.frames; i++) {
    const jpg = await page.evaluate(save => window.nextPiece(save), process.env.WRITE === '1' || picks.has(i));
    if (jpg) writeFileSync(join(outDir, 'detail-' + String(i).padStart(3, '0') + '.jpg'), Buffer.from(jpg, 'base64'));
  }
  const log = await page.evaluate(() => window.tetherLog);
  writeFileSync(join(outDir, 'track.json'), JSON.stringify(log));
  const active = log.frames.filter(f => f.life);
  const peak = k => Math.max(0, ...active.map(f => f[k] ?? 0));
  if (peak('rng') > 0 || !log.launches.length) throw Error('Unexpected draw count or missing launch');
  return { ...settings, hits: log.hits, launches: log.launches, marks: log.marks, rubs: log.rubs,
    checks: peak('checks'), casts: peak('casts'), bones: peak('bones'), random: peak('rng'),
    transitions: log.frames.filter((f, i, a) => f.state !== a[i-1]?.state).map(f => [f.n, f.state]) };
}
