// Range closeups of the shipping skin. Aim and force fixtures are external
// to the character controller. Every pose after release belongs to the game.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function before(page) {
  await page.addInitScript(() => {
    let state = 31;
    Math.random = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 2 ** 32;
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
}

export default async function recovery(page, { outDir }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 95000 });
  const env = process.env;
  const config = {
    take: env.TAKE ?? 'fall',
    hz: +(env.HZ ?? 60),
    n: +(env.N ?? 165),
    heading: +(env.HEADING ?? 0),
    seed: +(env.SEED ?? 1351),
    first: +(env.FROM ?? 0),
    skip: +(env.SKIP ?? 6),
    eye: (env.EYE ?? '1.3,1.55,1.72').split(',').map(Number),
    fov: +(env.FOV ?? 44),
    focus: env.FOCUS ?? 'chest',
    actor: env.ACTOR ?? 'trooper',
    sheet: !!env.OP2_SHEET,
    armed: !!env.ARMED,
    lost: env.LOST ?? '',
    unarmed: !!env.UNARMED,
    follow: +(env.FOLLOW ?? 0.28),
    detail: !!env.DETAIL || !!env.MESH,
    mesh: !!env.MESH,
    shelf: env.SHELF?.split(',').map(Number),
    roof: env.ROOF?.split(',').map(Number),
    drop: +(env.DROP ?? -1),
    height: +(env.HEIGHT ?? 0),
    hurt: env.HURT === undefined ? undefined : Number(env.HURT),
    weak: +(env.WEAK ?? 0),
    lean: +(env.LEAN ?? 0),
    lie: env.LIE ? Number(env.LIE) : undefined,
  };
  const { images, ...result } = await page.evaluate(async o => {
    const { ctx, game } = window.__op2,
      { physics, gore, render, time, player } = ctx;
    const V = player.eye.constructor;
    const { camera, renderer } = render,
      gl = renderer.getContext(),
      lab = window.__lab;
    const frame = game.frame.bind(game),
      tick = time.tick.bind(time);
    game.frame = time.tick = () => {};
    render.dynamicResolution.enabled = lab.settings.overlay = lab.settings.progression = false;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    player.teleport(new V(0, 0.08, 7), 0);
    player.modifiers.invulnerable = true;
    for (let i = 0; i < 60; i++) {
      tick(1 / 60);
      frame(true);
    }
    render.viewScene.visible = false;
    if (ctx.viewmodel.torch) ctx.viewmodel.torch.visible = false;
    for (const el of document.body.children) if (!el.contains(renderer.domElement)) el.style.visibility = 'hidden';
    for (const el of renderer.domElement.parentElement.children) if (el !== renderer.domElement) el.style.visibility = 'hidden';
    let seed = o.seed;
    Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
    time.elapsed = time.playerElapsed = time.realElapsed = 3;
    time.frame = 180;
    const c = ctx.characters.spawn(o.actor);
    c.setLod(0, true);
    if (o.unarmed) c.anim.disarm();
    render.scene.add(c.root);
    if (!o.armed) for (const prop of c.props) if (prop.bone === 10) prop.object.visible = false;
    const vertices = [],
      torso = [];
    if (o.detail) {
      const geo = c.mesh.geometry,
        skin = geo.getAttribute('skinIndex'),
        weight = geo.getAttribute('skinWeight');
      const point = new V(),
        cur = geo.getAttribute('position');
      for (let i = 0; i < cur.count; i++) {
        const b = skin.getX(i);
        if (b > 10 || weight.getX(i) < 0.97) continue;
        point.fromBufferAttribute(cur, i).applyMatrix4(c.mesh.bindMatrix).applyMatrix4(c.mesh.skeleton.boneInverses[b]);
        vertices.push([b, ...point.toArray().map(u => Math.round(u * 10000))]);
      }
      // Rigid chest triangles in chest space. Used only for checking penetration after the run.
      if (o.mesh) {
        const ids = geo.index;
        const vertex = i => (ids ? ids.getX(i) : i);
        const count = ids?.count ?? cur.count;
        const chosen = i => skin.getX(i) === 2 && weight.getX(i) >= 0.97;
        for (let i = 0; i < count; i += 3) {
          if (!chosen(vertex(i)) || !chosen(vertex(i + 1)) || !chosen(vertex(i + 2))) continue;
          for (let j = i; j < i + 3; j++) {
            point.fromBufferAttribute(cur, vertex(j)).applyMatrix4(c.mesh.bindMatrix).applyMatrix4(c.mesh.skeleton.boneInverses[2]);
            torso.push(point.toArray().map(u => Math.round(u * 10000)));
          }
        }
      }
    }
    c.root.position.set(0, o.height, 4);
    for (let i = 0; i < 30; i++) {
      c.anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
      c.anim.update(1 / 60, 0);
    }
    c.root.updateMatrixWorld(true);
    const pos = i => new V().setFromMatrixPosition(c.bones[i].matrixWorld);
    const normal = new V(Math.sin((o.heading * Math.PI) / 4), 0, Math.cos((o.heading * Math.PI) / 4));
    let shelf, roof;
    if (o.shelf || o.roof) {
      // Use the Range's own constructors in both Vite and the packaged game.
      // A deployed bundle has no source modules to fetch.
      let Mesh, BoxGeometry;
      render.scene.traverse(object => {
        if (!Mesh && object.type === 'Mesh' && !object.isInstancedMesh && !object.isSkinnedMesh) Mesh = object.constructor;
        if (object.geometry?.type === 'BoxGeometry') BoxGeometry = object.geometry.constructor;
      });
      if (!Mesh || !BoxGeometry) throw Error('Range fixture needs a mesh and a box in the scene');
      const block = (x, y, z, w, h, d) => {
        const m = new Mesh(new BoxGeometry(w, h, d), render.materials.world('concrete'));
        m.position.set(x, y, 4 + z);
        m.castShadow = m.receiveShadow = true;
        render.scene.add(m);
        const collider = physics.addStaticBox(m.position, new V(w / 2, h / 2, d / 2), null, 'concrete');
        physics.flushQueries();
        return { collider, m };
      };
      if (o.shelf) {
        const [x, height, z, w, d] = o.shelf;
        shelf = block(x, height / 2, z, w, height, d);
      }
      if (o.roof) {
        const [at, lift, height, z = 0] = o.roof;
        roof = { at, lift, add: () => block(0, height + 0.1, z, 3.5, 0.2, 5.3) };
      }
    }
    if (o.lost) {
      const side = o.lost.endsWith('L') ? 1 : -1;
      const point = pos(side === 1 ? 5 : 8);
      gore.sever(c, o.lost, { amount: 25, type: 'slash', point, dir: new V(side, 0, 0), force: 0, source: 'test' });
    }
    const initial = c.bones.map(b => b.matrixWorld.toArray());
    const alive = ['fall', 'clutch', 'guard', 'rise'].includes(o.take);
    if (alive) {
      const clutch = o.take === 'clutch',
        guard = o.take === 'guard';
      const ok = gore.knockdown(c, {
        topple: guard ? undefined : normal.clone().multiplyScalar(clutch ? 1.7 : 2),
        lie: o.lie ?? (clutch ? 1.5 : 0.35),
        rise: 1.6,
        hurt: o.hurt ?? (clutch ? 0.8 : guard ? 0.9 : 0.6),
        strength:
          clutch || o.weak
            ? { trunk: clutch ? 0.6 : 1, armR: o.weak < 0 ? 0.15 : 1, armL: o.weak > 0 ? 0.15 : 1, legR: 1, legL: 1, neck: 1 }
            : undefined,
        wound: clutch ? { bone: 1, point: new V(0, 0, 0.12).applyMatrix4(c.bones[1].matrixWorld) } : undefined,
      });
      if (!ok) throw Error('no physical actor');
      if (guard) physics.radialImpulse(new V(-3, 0.3, 4), 10.8, 96);
    } else {
      gore.ragdoll(c, { limp: true, velocity: normal.clone().multiplyScalar(o.take === 'tumble' ? 4 : 1.2) });
    }
    const rag = gore.owned.get(c).rag;
    if (o.take === 'neck') rag.breakJoint(4);
    if (o.take === 'tumble') rag.applySpin(2, new V(0.19, 0.15, 0).applyMatrix4(c.bones[2].matrixWorld), normal, 12);
    const track = [],
      images = [];
    const centre = () =>
      o.focus === 'body' ? pos(0).lerp(pos(2), 0.45) : o.focus === 'head' ? pos(2).lerp(pos(4), 0.58) : pos(2).lerp(pos(4), 0.18);
    const focus = centre(),
      eye = new V(...o.eye);
    let f = 0;
    window.recoveryRender = () => {
      if (f >= o.n) return;
      if ((o.take === 'fold' || o.take === 'neck') && f / o.hz < 0.43) {
        const chest = rag.partFor(2).body;
        const angular = o.take === 'fold' ? new V(0, 0, -10) : new V(13, 0, 0);
        angular.applyQuaternion(chest.rotation());
        rag.partFor(o.take === 'fold' ? 5 : 4).body.setAngvel(angular, true);
      }
      if (o.lean && f === Math.abs(o.lean) && rag.active) {
        const chest = rag.partFor(2);
        const axis = new V(0, Math.sign(o.lean), 0).applyQuaternion(chest.q);
        for (const a of rag.parts) a.body.setAngvel(axis.clone().multiplyScalar(11), true);
      }
      if (roof && f === roof.at) roof.panel = roof.add();
      if (roof?.panel && f === roof.lift) {
        physics.world.removeCollider(roof.panel.collider, true);
        render.scene.remove(roof.panel.m);
        roof = undefined;
      }
      if (shelf && f === o.drop) {
        physics.world.removeCollider(shelf.collider, true);
        render.scene.remove(shelf.m);
        shelf = undefined;
      }
      tick(1 / o.hz);
      if (alive && !gore.downed(c)) {
        c.anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
        c.anim.update(time.dt, 0);
      }
      physics.step(time.dt);
      gore.update();
      c.root.updateMatrixWorld(true);
      focus.lerp(centre(), o.follow);
      camera.position.copy(focus).add(eye);
      camera.lookAt(focus);
      camera.fov = o.fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      const draw = o.sheet || (f >= o.first && o.skip > 0 && (f - o.first) % o.skip === 0);
      if (draw) render.render();
      const reflex = rag.muscle?.reflex;
      const row = {
        f,
        active: rag.active,
        phase: rag.active ? (reflex?.phase ?? 'limp') : alive ? 'get up' : 'rest',
        bones: c.bones.map(b => b.matrixWorld.toArray()),
        aim: focus.toArray(),
        gl: gl.getError(),
        gap: rag.active ? rag.jointGap() : 0,
        tilt: reflex?.kind,
        effort: reflex?.effort,
        lift: reflex?.lift.force,
        tries: reflex?.tries,
        lead: reflex?.lead,
        single: reflex?.single,
        planted: reflex?.planted,
        progress: reflex?.progress,
        span: reflex?.lift.across,
        floor: reflex?.groundY,
        extra: reflex?.rolled,
        blocked: !!reflex?.roomAt,
        occupied: c.anim.rightHandBusy,
        contacts: !!reflex?.stage?.base,
        pressure: reflex?.stage && [reflex.stage.L.arm, reflex.stage.R.arm],
        arms: reflex?.arms?.map(a => [a.side, a.yieldAt, a.ledgeAt]),
        brace: reflex?.stage?.confidence,
        key: reflex?.startU,
      };
      if (row.gl || gl.isContextLost()) throw Error('render failed');
      track.push(row);
      if (draw && !o.sheet) images.push([f, renderer.domElement.toDataURL('image/jpeg', 0.965).split(',')[1]]);
      f++;
    };
    if (o.sheet) game.frame = window.recoveryRender;
    else for (let i = 0; i < o.n; i++) window.recoveryRender();
    return {
      images,
      vertices,
      torso,
      initial,
      track,
      config: o,
      query: location.search,
      defs: c.rig.bones.map(z => z.hit),
      geometry: c.mesh.geometry.getAttribute('position').count,
    };
  }, config);
  for (const [i, bytes] of images) writeFileSync(join(outDir, String(i).padStart(4, '0') + '.jpg'), Buffer.from(bytes, 'base64'));
  return result;
}
