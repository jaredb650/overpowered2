// Test Range. INPUT uses ordinary player input. Other views raycast through
// the posed Trooper and use the real wound planner without editing health.
// The extra close view is drawn after gameplay, with the camera then restored.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { before as range } from './gore6-landing.mjs';
import * as steady from './lib/steady.mjs';

export async function before(page) {
  // Start both versions before their first real tick. Otherwise the number
  // of steps Rapier takes while loading can vary even with matching seeds.
  if (!process.env.OP2_ANIM_TRIGGER) await steady.install(page, { seed: 42 });
  await range(page);
}

export default async function cranium(page, { outDir, sleep }) {
  const ready = () => !!window.__lab && window.__op2?.game.state === 'playing';
  if (process.env.OP2_ANIM_TRIGGER) {
    for (let i = 0; i < 600 && !await page.evaluate(ready); i++) {
      await sleep(16);
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    if (!await page.evaluate(ready)) throw Error('Range did not start ' + JSON.stringify(
      await page.evaluate(() => [!!window.__lab, window.__op2?.game.state, document.body.innerText.slice(0,200)])));
  } else await steady.ready(page, { until: '(' + ready.toString() + ')()', grace: 18 });
  const { photos, ...result } = await page.evaluate(async opt => {
    const { ctx, game } = window.__op2, lab = window.__lab;
    const { time, player, render: r, gore } = ctx, { camera } = r, canvas = r.renderer.domElement;
    const { EXTRA_TEETH } = await import('/src/characters/anatomy/glsl.ts');
    const { GAPE, JAW_UNIT, ROW, ROW_MASK } = await import('/src/characters/anatomy/teeth.ts');
    const { FacePart } = await import('/src/characters/anatomy/build.ts');
    const { Gore6 } = await import('/src/core/gore6.ts');
    const V = player.eye.constructor, frame = game.frame.bind(game), tick = time.tick.bind(time);
    const step = (hz = 60) => { tick(1 / hz); frame(true); };
    game.frame = time.tick = () => {};
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    player.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    player.teleport(new V(0, 0.1, 9), 0);
    time.elapsed = time.playerElapsed = time.realElapsed = ctx.viewmodel.a.time = ctx.viewmodel.bloodClock = 1;
    time.frame = 60;
    ctx.camera.shakeHold = 0;
    window.reseed();
    if (opt.input) {
      ctx.weapons.give(opt.item);
      ctx.weapons.switchTo(opt.item);
      ctx.weapons.refillMagazines();
    }
    for (let i = 0; i < 52; i++) step();
    ctx.fx.clear();
    window.reseed();
    const calls = [], photos = [];
    if (opt.audit) {
      const random = Math.random;
      Math.random = () => {
        calls.push(new Error().stack.split('\n').slice(2, 6).map(s => s.replace(/http:.*?\/src\//, '').replace(/\?t=\d+/g, '')).join(' '));
        return random();
      };
    }
    const actor = opt.drop ? null : lab.spawner.place('trooper', new V(opt.px, 0, 9 - opt.distance), opt.patrol ? 'patrol' : 'off');
    const c = actor?.char ?? ctx.characters.spawn('trooper'), head = c.bones[4], fit = c.faceFit;
    if (!actor) {
      r.scene.add(c.root);
      c.setLod(0, true);
      c.root.position.set(0, opt.height, 6.4);
      c.root.rotation.set(-Math.PI / 2 + 0.025, 0, 0.01, 'YXZ');
      c.root.updateMatrixWorld(true);
    }
    const at = (x, y, z) => head.localToWorld(new V(x, fit.mouthY + y, z));
    const aim = () => {
      const v = at(opt.x, opt.y, fit.front).sub(player.eye);
      player.yaw = Math.atan2(-v.x, -v.z);
      player.pitch = Math.atan2(v.y, Math.hypot(v.x, v.z));
    };
    for (let j = 0; j < opt.warm; j++) { if (!opt.drop) aim(); step(); }
    if (opt.studio) {
      const fire = time.frame + 5;
      game.frame = draw => {
        // Studio yields to outstanding texture loads before its first
        // screenshot. Their Three UUIDs otherwise shift the recoil seed.
        if (time.frame === fire - 4) window.reseed();
        if (time.frame <= fire) aim();
        if (time.frame === fire || time.frame === fire + opt.hold) ctx.input.simulate('fire', time.frame === fire);
        frame(draw);
      };
      time.tick = tick;
      return { started: true, fire, fit };
    }
    const initial = actor?.health, contacts = [], hits = [], samples = [], spawns = [];
    let i = -1;
    const faces = gore.faces, originalHit = faces.hit.bind(faces);
    faces.hit = (on, d, pt, w, corpse) => {
      if (on === c) contacts.push({ i, type: d.type, source: d.source, corpse: !!corpse, amount: d.amount,
        point: head.worldToLocal(pt.clone()).toArray(), dir: d.dir.toArray(), radius: w.entryRadius,
        exit: w.exitPlaced ? head.worldToLocal(w.exitPoint.clone()).toArray() : null });
      return originalHit(on, d, pt, w, corpse);
    };
    const spawn = gore.chunks.spawn.bind(gore.chunks);
    gore.chunks.spawn = (...args) => {
      if (args[0] === 'part:mandible' || args[0] === 'part:eyeball')
        spawns.push({ i, args: args.map(arg => arg?.toArray?.() ?? arg) });
      return spawn(...args);
    };
    ctx.events.on('enemy:hit', ({ enemy, damage: d }) => {
      if (enemy === actor) hits.push({ i, amount: d.amount, bone: d.bone, region: d.region, point: d.point.toArray() });
    });
    const strike = (x, y, source, slope = 0) => {
      const dir = new V(0, slope, -1).transformDirection(head.matrixWorld);
      const origin = at(x, y, 0.10).addScaledVector(dir, -0.66);
      const hit = gore.raycastCharacter(c, origin, dir, 2, true);
      if (!hit || hit.bone !== 4) throw Error('Expected head at ' + i);
      gore.wound(c, { source, type: 'bullet', amount: 80, region: hit.region, bone: 4,
        point: hit.point.clone(), dir, force: 0, surface: hit.surface }, 1);
    };
    if (opt.drop) {
      strike(0.002, 0.037, 'harrow');
      for (let j = 0; j < 60; j++) step();
      const velocity = new V(0.03, -1.0, 0);
      gore.ragdoll(c, { limp: true, velocity });
      for (const p of gore.owned.get(c).rag.parts) {
        p.body.setLinvel(velocity, true);
        p.body.setAngvel(new V(), true);
      }
    }
    const offset = c.extras + 4 * EXTRA_TEETH;
    // Stay on one synchronous simulation clock throughout the measured
    // run. An asynchronous file write can let a loading task draw randoms.
    const screenshot = (name, png) => {
      const data = canvas.toDataURL(png ? 'image/png' : 'image/webp', 0.98).split(',')[1];
      photos.push([name + (png ? '.png' : '.webp'), data]);
    };
    const photograph = () => {
      const name = String(i).padStart(3, '0');
      const pos = camera.position.clone(), rot = camera.quaternion.clone(), fov = camera.fov;
      const view = r.viewScene.visible, up = camera.up.clone();
      if (opt.macro) {
        const angle = opt.angle + opt.turn * i / opt.n;
        const focus = at(0, opt.focus, fit.mouthZ + 0.01);
        camera.position.copy(focus).add(new V(0.51 * Math.sin(angle), opt.lift, 0.51 * Math.cos(angle))
          .applyQuaternion(head.getWorldQuaternion(rot.clone())));
        if (opt.drop || opt.input) camera.up.set(0, 1, 0).transformDirection(head.matrixWorld);
        camera.lookAt(focus);
        camera.fov = opt.fov;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        r.viewScene.visible = false;
        r.render();
      }
      screenshot(name, opt.lossless);
      if (opt.pair.includes(i)) {
        const data = c.data.slice(offset, offset + 4);
        for (let j = 0; j < 4; j++) c.data[offset+j] &= ROW_MASK;
        c.skeleton.boneTexture.needsUpdate = true;
        r.render();
        screenshot(name + '-flat', true);
        c.data.set(data, offset);
        c.skeleton.boneTexture.needsUpdate = true;
        r.render();
        screenshot(name + '-returned', true);
      }
      camera.position.copy(pos); camera.quaternion.copy(rot); camera.up.copy(up);
      camera.fov = fov;
      camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
      r.viewScene.visible = view;
    };
    for (i = 0; i < opt.n; i++) {
      if (opt.input) {
        if (opt.follow || i <= opt.fire) aim();
        if (i === opt.fire || i === opt.fire + opt.hold) ctx.input.simulate('fire', i === opt.fire);
      } else if (!opt.drop) {
        const event = opt.taps.find(t => t[0] === i);
        if (event) strike(...event.slice(1));
      }
      step(opt.hz);
      const pose = Array.from(c.data.slice(offset, offset + 4), a => a >>> ROW);
      const b = gore.owned.get(c), rag = b?.rag;
      const f = faces.snapshot(c);
      const rest = (c.organsGone & (1 << FacePart.gape)) && !(c.organsGone & (1 << FacePart.jaw)) ? GAPE : 0;
      const angle = pose[0] ? 2 * Math.atan(pose[0] / JAW_UNIT) : rest;
      samples.push({ i, pose, degrees: 180 / Math.PI * angle, response: f?.response,
        gone: c.organsGone, missing: c.missingTeeth, chipped: c.chippedTeeth, hinge: f?.hinge,
        eyes: f?.released, features: f?.features, wounds: c.book.count, hp: actor?.health, rolls: window.rolls,
        draws: r.renderer.info.render.calls, triangles: r.renderer.info.render.triangles,
        camera: [...camera.position.toArray(), ...camera.quaternion.toArray(), camera.fov],
        head: head.matrixWorld.elements.slice(), bones: c.bones.flatMap(bone => bone.matrixWorld.elements),
        speed: rag?.partFor(4)?.dv, thud: rag?.thudVector });
      if (opt.film || opt.views.includes(i) || opt.pair.includes(i)) photograph();
      const err = r.renderer.getContext().getError();
      if (err) throw Error('WebGL error ' + err);
    }
    return { opt, enabled: Gore6.cranium, fit, initial, contacts, hits, spawns, samples, rolls: window.rolls, calls: calls.slice(), photos };
  }, { input: Boolean(process.env.INPUT || process.env.OP2_ANIM_TRIGGER), studio: Boolean(process.env.OP2_ANIM_TRIGGER),
    follow: Boolean(process.env.FOLLOW), patrol: Boolean(process.env.PATROL), drop: Boolean(process.env.DROP),
    audit: Boolean(process.env.AUDIT), px: Number(process.env.PX ?? 0), distance: Number(process.env.DIST ?? 2.6), warm: Number(process.env.WARM ?? 42),
    item: process.env.ITEM || 'harrow', hold: Number(process.env.HOLD ?? 1), n: Number(process.env.N ?? 90),
    hz: Number(process.env.HZ ?? 60), fire: Number(process.env.FIRE ?? 9),
    x: Number(process.env.X ?? 0.006), y: Number(process.env.Y ?? 0.035), height: Number(process.env.HEIGHT ?? 1.2),
    taps: JSON.parse(process.env.TAPS || '[[9,0.002,0.037,"harrow"],[20,0.027,-0.009,"rivet"],[51,-0.034,-0.017,"awl"],[72,0.038,-0.019,"awl"]]'),
    film: Boolean(process.env.FILM), lossless: Boolean(process.env.LOSSLESS), macro: !process.env.FP,
    views: (process.env.VIEWS || '0,9,13,19,21,25,33,50,60,80').split(',').map(Number),
    pair: process.env.PAIR ? process.env.PAIR.split(',').map(Number) : [],
    angle: Number(process.env.ANGLE ?? 0.09), turn: Number(process.env.TURN ?? 0.27), lift: Number(process.env.LIFT ?? 0.008),
    focus: Number(process.env.FOCUS ?? 0.023), fov: Number(process.env.FOV ?? 31) });
  if (result.started) return result;
  for (const [name, data] of photos) writeFileSync(join(outDir, name), Buffer.from(data, 'base64'));
  writeFileSync(join(outDir, 'cranium.json'), JSON.stringify(result));
  if (!result.contacts.length) throw Error('No face contacts');
  return { contacts: result.contacts, hits: result.hits, spawns: result.spawns.length, rolls: result.rolls,
    peak: Math.max(...result.samples.map(s => s.degrees)), eyes: result.samples.filter(s => s.pose[2] || s.pose[3]).length };
}
