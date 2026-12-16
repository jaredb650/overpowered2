// Range proof. A single existing opening is carried through an ordinary
// ragdoll fall. Only the physics contacts can apply subsequent pressure.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function before(page) {
  await page.addInitScript(() => {
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
    let seed = 42;
    window.rolls = 0;
    window.reseed = () => { seed = 911; window.rolls = 0; };
    Math.random = () => { window.rolls++; return (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296; };
  });
}

export default async function landing(page, { outDir }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  const { trace, calls, pics, probes } = await page.evaluate(async opt => {
    const { ctx, game } = window.__op2;
    const { gore, render: r, time, physics } = ctx, { camera } = r;
    const V = ctx.player.eye.constructor;
    const frame = game.frame.bind(game), tick = time.tick.bind(time);
    game.frame = time.tick = () => {};
    window.__lab.settings.overlay = window.__lab.settings.progression = r.dynamicResolution.enabled = false;
    ctx.enemies.reset();
    window.__lab.spawner.clearBodies();
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    for (let i = 0; i < 60; i++) { tick(1 / 60); frame(true); }
    window.reseed();
    time.elapsed = 4;
    time.frame = 240;
    if (opt.beam) {
      const ref = await (await fetch('/src/gore/crowd.ts')).text();
      const path = ref.match(/from "([^"]+\/deps\/three\.js[^"]*)"/)?.[1];
      const { Mesh, BoxGeometry, MeshStandardMaterial } = await import(path);
      const at = new V(opt.bx, opt.by, opt.bz), h = new V(0.088, 0.107, 0.81);
      if (opt.wall) h.set(0.11, 0.48, 0.11);
      physics.addStaticBox(at, h, null, 'metal');
      const mesh = new Mesh(new BoxGeometry(2 * h.x, 2 * h.y, 2 * h.z),
        new MeshStandardMaterial({ color: 0x626877, metalness: 0.4, roughness: 0.62 }));
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.position.copy(at);
      r.scene.add(mesh);
    }
    const c = ctx.characters.spawn('trooper');
    r.scene.add(c.root);
    c.setLod(0, true);
    c.root.position.set(0, opt.height, 6.4);
    c.root.rotation.set(-Math.PI * 0.5 + opt.pitch, 0, opt.roll, 'YXZ');
    c.root.rotateOnWorldAxis(new V(0, 0, 1), opt.tilt);
    if (opt.lift) for (const i of [5, 8]) {
      c.bones[i].rotation.set(0, 0, (i === 5 ? 1 : -1) * opt.lift);
      c.bones[i].updateMatrix();
    }
    c.root.updateMatrixWorld(true);
    const bind = c.a.bindPositions[2], joint = c.bones[2];
    const local = new V(opt.x, opt.y, 0.153);
    const world = joint.localToWorld(local.clone().sub(bind));
    c.wound({ kind: 2, family: 2, bone: 2, point: world.clone(), dir: new V(0, 0, -1).transformDirection(joint.matrixWorld),
      radius: 0.031, depth: 0.081, ragged: 0.4, surface: { point: local.clone(), normal: new V(0, 0, 1), mask: 1, part: -1 } });
    // Settle the initial wound while the character is still posed.
    time.elapsed += opt.age;
    c.stepTissue();
    const velocity = new V(opt.slide, -opt.speed, 0);
    gore.ragdoll(c, { limp: true, velocity: velocity.clone() });
    const b = gore.owned.get(c), rag = b.rag;
    for (const p of rag.parts) {
      p.body.setLinvel(velocity, true);
      p.body.setAngvel(new V(), true);
    }
    b.dry = opt.dry;
    r.viewScene.visible = false;
    const trace = [], calls = [], pics = [];
    const press = c.pressTissue.bind(c);
    let i = 0;
    c.pressTissue = (bone,point,normal,drag,weight) => {
      const pass = press(bone,point,normal,drag,weight);
      calls.push({ i, pass, bone, point: point.toArray(), normal: normal.toArray(), drag: drag.toArray(), weight });
      return pass;
    };
    const probes = [];
    if (opt.diag) {
      const q = gore.landings.pairs;
      const prev = q.probe.bind(q);
      q.probe = (area, ...args) => {
        prev(area, ...args);
        const cell = { i, bone: area.bone, load: q.world.load, dv: rag.partFor(area.bone).dvDir.toArray(), mates: [] };
        const others = [];
        physics.world.contactPairsWith(area.collider, c => others.push(c));
        for (const c of others) physics.world.contactPair(area.collider, c, (m, flipped) => {
          const axis = new V();
          m.normal(axis);
          if (!flipped) axis.negate();
          for (let k = 0; k < m.numContacts(); k++) cell.mates.push([m.contactDist(k), m.contactImpulse(k), axis.toArray()]);
        });
        probes.push(cell);
      };
    }
    const start = time.elapsed;
    for (; i < opt.n; i++) {
      tick(1 / opt.hz);
      physics.step(time.dt);
      gore.update();
      const target = joint.localToWorld(local.clone().sub(bind));
      const eye = new V(opt.ex, opt.ey, opt.ez);
      if (opt.follow) camera.position.copy(target).add(eye);
      else camera.position.set(eye.x, eye.y, 5 + eye.z);
      camera.fov = opt.fov;
      camera.lookAt(opt.follow ? target : new V(opt.ax, opt.look, opt.az));
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      r.render();
      if (r.renderer.getContext().getError()) throw Error('WebGL error');
      const grids = c.book.bulk?.active || [];
      const mm = Array.from({ length: 6 }, () => 0);
      for (const { u, region } of grids) for (let n = 0; n < u.length; n += 4)
        mm[region] = Math.max(mm[region], Math.hypot(u[n], u[n + 1], u[n + 2]) * 1000);
      trace.push({ i, t: time.elapsed - start, mm, bones: c.bones.flatMap(p => p.matrixWorld.elements), loads: calls.length,
        head: rag.thudPart?.bone, impulse: rag.thudVector / rag.mass, dv: rag.thudPart?.dv,
        draws: window.rolls, count: c.book.count, lod: c.lod, age: c.tissueAge, target: target.toArray() });
      if (i >= opt.first && (opt.all || i % 8 === 0)) {
        const data = r.renderer.domElement.toDataURL(opt.lossless ? 'image/png' : 'image/webp', 0.97);
        pics.push([i, data.split(',')[1]]);
      }
    }
    return { trace, calls, pics, probes };
  }, { diag: !!process.env.DIAG, n: Number(process.env.N ?? 78), hz: Number(process.env.HZ ?? 120), all: !!process.env.ALL, first: Number(process.env.FIRST ?? 0),
    beam: !!process.env.BEAM, wall: !!process.env.WALL, bx: Number(process.env.BX ?? 0.12), by: Number(process.env.BY ?? 0.4),
    bz: Number(process.env.BZ ?? 5.05), ax: Number(process.env.AX ?? 0.12), az: Number(process.env.AZ ?? 5.06),
    look: Number(process.env.LOOK ?? 0.29), follow: !!process.env.FOLLOW, ex: Number(process.env.EX ?? 1.45), ey: Number(process.env.EY ?? 0.72), ez: Number(process.env.EZ ?? -0.95),
    x: Number(process.env.X ?? 0.02), y: Number(process.env.Y ?? 1.41), fov: Number(process.env.FOV ?? 36),
    tilt: Number(process.env.TILT ?? 0), lift: Number(process.env.LIFT ?? 0), height: Number(process.env.HEIGHT ?? 0.98), pitch: Number(process.env.PITCH ?? 0), roll: Number(process.env.ROLL ?? -0.12),
    slide: Number(process.env.SLIDE ?? 0.9), speed: Number(process.env.FALL ?? 3.6), dry: Number(process.env.DRY ?? 0),
    age: Number(process.env.AGE ?? 0.61), lossless: !!process.env.LOSSLESS });
  for (const [i, data] of pics) writeFileSync(join(outDir, String(i).padStart(3, '0') + (process.env.LOSSLESS ? '.png' : '.webp')), Buffer.from(data, 'base64'));
  writeFileSync(join(outDir, 'landing.json'), JSON.stringify({ trace, calls, probes }));
  const active = await page.evaluate(() => new URLSearchParams(location.search).get('landing6') !== '0');
  return { contacts: calls, peak: Math.max(...trace.flatMap(t => t.mm)), checks: [
    { ok: calls.some(e => e.pass) === active, label: 'pressure' },
    { ok: trace.every(t => t.count === trace[0].count && t.mm.every(Number.isFinite)), label: 'same wounds and finite volume' },
  ] };
}
