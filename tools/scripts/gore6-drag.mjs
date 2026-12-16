// A freely simulated trooper on the Range. The optional lateral shove
// changes direction during the slide. Use either shot.mjs or sheet.mjs.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { before as setup } from './gore6-landing.mjs';
import * as steady from './lib/steady.mjs';

export async function before(page) {
  if (!process.env.OP2_SHEET) await steady.install(page, { seed: 100 });
  await setup(page);
}

export default async function drag(page, { outDir, sleep }) {
  if (!process.env.OP2_SHEET) await steady.ready(page, { until: "window.__lab && window.__op2?.game.state === 'playing'", grace: 18 });
  else for (let frame = 0; frame < 200; frame++) {
    if (await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing')) break;
    await sleep(48);
  }
  const { pics, ...data } = await page.evaluate(async o => {
    const { ctx, game } = window.__op2;
    const { gore, render: r, physics, time } = ctx, { camera } = r;
    const { Gore6 } = await import('/src/core/gore6.ts');
    const { WetPairs } = await import('/src/gore/wetPairs.ts');
    const V = ctx.player.eye.constructor;
    const frame = game.frame.bind(game), tick = time.tick.bind(time);
    game.frame = time.tick = () => {};
    window.__lab.settings.overlay = window.__lab.settings.progression = r.dynamicResolution.enabled = false;
    time.elapsed = time.realElapsed = time.playerElapsed = ctx.viewmodel.a.time = ctx.viewmodel.bloodClock = 3;
    time.frame = 180;
    ctx.enemies.reset();
    window.__lab.spawner.clearBodies();
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    for (let i = 0; i < 60; i++) { tick(1 / 60); frame(true); }
    window.reseed();
    const c = ctx.characters.spawn('trooper');
    r.scene.add(c.root);
    c.setLod(0, true);
    c.root.rotation.set(-Math.PI * 0.5 + o.pitch, o.yaw, o.roll, 'YXZ');
    c.root.position.set(o.x, o.height, o.z);
    c.root.updateMatrixWorld(true);
    c.setBloodiness(o.wet);
    const velocity = new V(o.vx, o.vy, o.vz);
    gore.ragdoll(c, { limp: true, velocity: velocity.clone() });
    const b = gore.owned.get(c), rag = b.rag;
    for (const part of rag.parts) {
      part.body.setLinvel(velocity, true);
      part.body.setAngvel(new V(), true);
    }
    b.dry = o.dry;
    r.viewScene.visible = false;
    time.elapsed += 1;
    c.stepTissue();
    const gl = r.renderer.getContext(), start = time.elapsed;
    const pics = [], trace = [], marks = [];
    const pairs = new WetPairs();
    const note = gore.blood.slideFilm.bind(gore.blood);
    gore.blood.slideFilm = (p, n, axis, length, width, ink, maker) => {
      note(p, n, axis, length, width, ink, maker);
      const { other, load } = gore.dragContact.pairs.world;
      const tip = p.clone().addScaledVector(axis, length * 0.5);
      const wet = gore.blood.contacts;
      marks.push({ kind: 'trail', i, p: p.toArray(), n: n.toArray(), axis: axis.toArray(),
        length, width, ink, load, tip: tip.toArray(), floor: other?.shapeType(),
        pickup: gore.blood.wetAt(p.x, p.y, p.z), fresh: !!wet.find(0, p, n, other),
        maker: !!wet.find(wet.id(maker), p, n, other) });
    };
    let i = 0;
    for (const kind of ['big', 'add']) {
      const paint = r.decals[kind].bind(r.decals);
      r.decals[kind] = (...args) => {
        if (kind === 'big' && args[0] === 'drag') marks.push({ kind, i, p: args[1].toArray(), axis: args[4].toArray(), length: args[3] });
        if (kind === 'add' && args[0] === 'bloodSmear') marks.push({ kind, i, p: args[1].toArray(), length: args[3] });
        return paint(...args);
      };
    }
    function step() {
      tick(1 / o.hz);
      if (o.shove >= 0 && i >= o.shove && i < o.shove + o.pushTicks)
        rag.shove(new V(o.sx, o.sy, o.sz).multiplyScalar(rag.mass / o.pushTicks));
      physics.step(time.dt);
      gore.update();
      camera.position.set(o.ex, o.ey, o.ez);
      camera.fov = o.fov;
      camera.lookAt(o.ax, o.ay, o.az);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      r.render();
      if (gl.getError()) throw Error('WebGL error');
      const touches = [];
      if (o.diag && rag.active) {
        pairs.register(c, rag, rag.uid, time.elapsed, true);
        for (const area of pairs.pending[0]?.areas ?? []) {
          pairs.probe(area, false);
          const { a, b: floor, normal, other, load } = pairs.world;
          if (!other || other.parent()) continue;
          const v = new V();
          rag.partFor(area.bone).body.velocityAtPoint(a, v);
          touches.push({ bone: area.bone, floor: floor.toArray(), normal: normal.toArray(), gap: a.clone().sub(floor).dot(normal),
            v: v.toArray(), load, shape: other.shapeType() });
        }
        pairs.end();
      }
      trace.push({ i, t: time.elapsed - start, center: rag.center.toArray(), speed: rag.massSpeed, left: b.smearLeft,
        wet: c.bloodiness, dry: b.dry, draws: window.rolls, contacts: touches, bones: c.bones.flatMap(p => p.matrixWorld.elements) });
      if (!o.sheet && i >= o.first && i % o.every === 0) {
        const data = r.renderer.domElement.toDataURL(o.png ? 'image/png' : 'image/webp', 0.96);
        pics.push([i, data.split(',')[1]]);
      }
      i++;
    }
    if (o.sheet) {
      function advance() {
        if (i < o.n) { step(); requestAnimationFrame(advance); }
      }
      advance();
    } else while (i < o.n) step();
    return { pics, trace, marks, enabled: Gore6.drag, options: o };
  }, {
    diag: !!process.env.DIAG, sheet: !!process.env.OP2_SHEET, png: !!process.env.PNG,
    ...Object.fromEntries(Object.entries({ n: 114, hz: 120, every: 5, first: 0, shove: 13, pushTicks: 22, sx: -1.6, sy: 0, sz: -6.7,
      x: -2.45, height: 0.136, z: 6.09, pitch: 0, roll: 0, yaw: -1.52, wet: 1, dry: 0, vx: 9.6, vy: -0.08, vz: 0,
      ex: -0.16, ey: 2.75, ez: 8.75, ax: 0, ay: 0.065, az: 5.51, fov: 40,
    }).map(([k, d]) => [k, Number(process.env[k.toUpperCase()] ?? d)])),
  });
  if (process.env.OP2_SHEET) return { enabled: data.enabled };
  for (const [i, pic] of pics) writeFileSync(join(outDir, String(i).padStart(3, '0') + (data.options.png ? '.png' : '.webp')), Buffer.from(pic, 'base64'));
  writeFileSync(join(outDir, 'drag.json'), JSON.stringify(data));
  return { marks: data.marks.length, checks: [
    { ok: data.trace.every(t => t.bones.every(Number.isFinite)), label: 'finite motion' },
    { ok: !data.enabled || data.marks.every(m => m.kind === 'trail' && m.load > 0 && m.n[1] >= 0.7), label: 'loaded contacts' },
    { ok: !data.enabled || data.marks.length <= 14, label: 'finite film' },
  ] };
}
