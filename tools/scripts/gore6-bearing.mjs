// A moving rag lands across a second trooper in the Range. The camera
// can follow either side. Only physics supplies a press. An optional
// lateral shove takes the upper figure off the loaded support.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { before as setup } from './gore6-landing.mjs';
import * as steady from './lib/steady.mjs';

export async function before(page) {
  await steady.install(page, { seed: 100 });
  await setup(page);
}

export default async function bearing(page, { outDir }) {
  await steady.ready(page, { until: "window.__lab && window.__op2?.game.state === 'playing'", grace: 18 });
  const { pics, ...data } = await page.evaluate(async o => {
    const { ctx, game } = window.__op2;
    const { gore, render: r, physics, time } = ctx, { camera } = r;
    const { Gore6 } = await import('/src/core/gore6.ts');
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
    const calls = [], trace = [], pics = [], stops = [];
    let i = -1;
    function place(fall) {
      const c = ctx.characters.spawn(fall ? o.actor : 'trooper');
      r.scene.add(c.root);
      c.setLod(0, true);
      c.root.position.set(0, o.base, 6.4);
      c.root.rotation.set(-Math.PI * 0.5, 0, 0, 'YXZ');
      if (fall) {
        c.root.rotation.set(-Math.PI * 0.5 + o.pitch, o.yaw, o.roll, 'YXZ');
        c.root.position.set(0, 0, 0);
        c.root.updateMatrixWorld(true);
        const center = c.bones[2].localToWorld(new V(0, 0.1, 0));
        c.root.position.set(o.x, o.height, 5.055 + o.z).sub(center);
      }
      c.root.updateMatrixWorld(true);
      const joint = c.bones[2], bind = c.a.bindPositions[2];
      const local = new V(fall ? 0 : o.dx, fall ? 1.38 : o.dy, 0.153);
      const target = () => joint.localToWorld(local.clone().sub(bind));
      if (!fall || o.mark) c.wound({ kind: 2, family: 2, bone: 2, point: target(), dir: new V(0, 0, -1).transformDirection(joint.matrixWorld),
        radius: o.radius, depth: 0.081, ragged: 0.4, surface: { point: local.clone(), normal: new V(0, 0, 1), mask: 1, part: -1 } });
      const velocity = fall ? new V(o.vx, -o.speed, o.vz) : new V();
      gore.ragdoll(c, { limp: true, velocity: velocity.clone() });
      const b = gore.owned.get(c), rag = b.rag;
      for (const p of rag.parts) {
        p.body.setLinvel(velocity, true);
        p.body.setAngvel(new V(), true);
      }
      if (!fall && !o.active) {
        if (o.settle) gore.freezeBody(b);
        else rag.freeze(true);
        b.dry = o.dry;
      }
      const press = c.pressTissue.bind(c);
      c.pressTissue = (bone,point,normal,drag,weight,seconds = 0) => {
        const pass = press(bone,point,normal,drag,weight,seconds);
        calls.push({ i, fall, pass, bone, at: point.toArray(), n: normal.toArray(), drag: drag.toArray(), weight, paired, resting: rag.resting, sustained: seconds > 0, seconds });
        return pass;
      };
      function sample() {
        const mm = [0, 0, 0, 0, 0, 0];
        for (const { u, region } of c.book.bulk?.active ?? []) for (let j = 0; j < u.length; j += 4)
          mm[region] = Math.max(mm[region], Math.hypot(u[j],u[j+1],u[j+2])*1000);
        return { mm, bones: c.bones.flatMap(p => p.matrixWorld.elements), count: c.book.count, lod: c.lod,
          target: target().toArray(), resting: rag.resting, sim: rag.active };
      }
      return { c, rag, target, sample };
    }
    const lower = place(false), upper = place(true);
    const landing = gore.landings, receive = landing.receive.bind(landing);
    let paired = false;
    landing.receive = (...args) => {
      paired = true;
      receive(...args);
      paired = false;
    };
    if (o.diag) {
      const landingCheck = gore.mess.landing, check = landingCheck.find.bind(landingCheck);
      landingCheck.find = (rag, dt) => {
        const before = landingCheck.casts;
        const shape = check(rag, dt);
        if (shape) {
          const who = lower.rag.contactBone(shape);
          const via = before === landingCheck.casts ? 'support' : 'predicted';
          stops.push([i, via, who, rag.thudSpeed, rag.thudVector / rag.mass]);
          for (const part of [rag.thudPart,rag.thudPart2]) if (part) {
            for (let j=0;j<part.body.numColliders();j++) physics.world.contactPair(part.body.collider(j), shape, (m,flip) => {
              const n = new V().copy(m.normal()).multiplyScalar(flip ? 1 : -1);
              for (let k=0;k<m.numContacts();k++) stops.push([i,'impulse',who,part.bone,m.contactImpulse(k)/part.mass,
                n.dot(part.v), n.dot(part.dvDir) * part.dv, m.contactDist(k)]);
            });
          }
        }
        return shape;
      };
      const pairs = landing.pairs, probe = pairs.probe.bind(pairs);
      const load = pairs.loaded.bind(pairs);
      pairs.loaded = (area, other) => {
        const result = load(area, other);
        stops.push([i, 'held', area.bone, 1, lower.rag.contactBone(other), result ? pairs.world.load : 0]);
        return result;
      };
      pairs.probe = (area, ...args) => {
        probe(area, ...args);
        const hit = pairs.world;
        stops.push([i, area.chain.rag === upper.rag, area.bone, pairs.checked,
          hit.other ? lower.rag.contactBone(hit.other) : -1, hit.load]);
      };
    }
    r.viewScene.visible = false;
    time.elapsed += 1;
    lower.c.stepTissue();
    upper.c.stepTissue();
    const gl = r.renderer.getContext();
    const start = time.elapsed;
    for (i = 0; i < o.n; i++) {
      tick(1 / o.hz);
      if (i === o.shove) upper.rag.shove(new V(o.sx, o.sy, o.sz).multiplyScalar(upper.rag.mass));
      physics.step(time.dt);
      const was = lower.rag.resting;
      gore.update();
      if (o.diag) stops.push([i,was,upper.rag.thudVector / upper.rag.mass,upper.rag.thudPart?.bone,upper.rag.thudPart?.dv]);
      const at = lower.target().add(new V(o.ax,o.ay,o.az));
      camera.position.copy(at).add(new V(o.ex,o.ey,o.ez));
      camera.fov = o.fov;
      camera.lookAt(at);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      r.render();
      if (gl.getError()) throw Error('WebGL error');
      trace.push({ i, t: time.elapsed - start, lower: lower.sample(), upper: upper.sample(), draws: window.rolls, loads: calls.length,
        wakes: gore.mess.count.landWakes, casts: gore.mess.landing.casts, checks: gore.mess.landing.checks, probes: gore.mess.landing.probes });
      if (i >= o.first && i % o.every === 0) {
        const data = r.renderer.domElement.toDataURL(o.png ? 'image/png' : 'image/webp', 0.96);
        pics.push([i, data.split(',')[1]]);
      }
    }
    return { trace, calls, pics, stops, on: Gore6.bearing, weight: Gore6.weight, pile: Gore6.pile, options: o };
  }, {
    actor: process.env.ACTOR ?? 'trooper', diag: !!process.env.DIAG, mark: !!process.env.MARK, png: !!process.env.PNG, active: !!process.env.ACTIVE,
    settle: !!process.env.SETTLE,
    ...Object.fromEntries(Object.entries({ n: 65, hz: 120, every: 5, first: 0, shove: -1, sx: -4.8, sy: 2.8, sz: 0.44, base: 0.154, x: -0.165, z: 0,
      height: 0.97, pitch: 0, roll: -0.39, yaw: -1.57, dx: 0.054, dy: 1.36, radius: 0.039,
      dry: 0, vx: 0.7, vz: 0, speed: 3.8, ex: 1.16, ey: 0.58, ez: -0.66, ax: 0, ay: 0.11, az: 0,
      fov: 38 }).map(([k,d]) => [k, Number(process.env[k.toUpperCase()] ?? d)])),
  });
  for (const [i, pic] of pics) writeFileSync(join(outDir, String(i).padStart(3,'0') + (data.options.png ? '.png' : '.webp')), Buffer.from(pic,'base64'));
  writeFileSync(join(outDir,'bearing.json'), JSON.stringify(data));
  return { contacts: data.calls.length, continued: data.calls.filter(c=>c.pass && c.sustained).length,
    accepted: data.calls.filter(c=>c.pass && !c.sustained).map(c=>[c.i,c.fall,c.bone,c.weight]), checks: [
    { ok: data.trace.every(t => t.lower.count === data.trace[0].lower.count && t.lower.mm.every(Number.isFinite)), label: 'lower stable' },
    { ok: data.trace.every(t=>t.casts<=8 && t.checks<=24 && t.probes<=12), label: 'contact budget' },
    { ok: data.options.active || data.options.settle || data.calls.some(c=>!c.fall && c.pass && c.paired) === data.on, label: 'opposite surface' },
  ] };
}
