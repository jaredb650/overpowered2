// Unscripted Range attack from player input. The optional close view renders
// a second time after each real game frame and restores the player camera.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { before as range } from './gore5-fracture.mjs';
import * as steady from './lib/steady.mjs';

export async function before(page) {
  await steady.install(page, { seed: 91 });
  await range(page);
}
export default async function traverse(page, { outDir }) {
  const ready = () => !!window.__lab && window.__op2?.game.state === 'playing';
  await steady.ready(page, { until: '(' + ready.toString() + ')()', grace: 18 });
  await page.exposeFunction('sweepImage', (name, data) => writeFileSync(join(outDir, name), Buffer.from(data, 'base64')));
  const trace = await page.evaluate(async opt => {
    const { ctx, game } = window.__op2, lab = window.__lab;
    const V = ctx.player.eye.constructor, r = ctx.render, camera = r.camera;
    const tick = ctx.time.tick.bind(ctx.time), frame = game.frame.bind(game);
    game.frame = ctx.time.tick = () => {};
    const step = (dt = 1 / 60) => { tick(dt); frame(true); };
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    ctx.time.elapsed = ctx.time.playerElapsed = ctx.time.realElapsed = ctx.viewmodel.a.time = ctx.viewmodel.bloodClock = 1;
    ctx.time.frame = 60;
    ctx.camera.shakeHold = 0;
    let seed = 927, rolls = 0;
    const rng = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    Math.random = rng;
    ctx.weapons.give(opt.item);
    ctx.weapons.switchTo(opt.item);
    ctx.weapons.refillMagazines();
    for (let i = 0; i < 54; i++) step();
    ctx.fx.clear();
    seed = 33;
    const actor = lab.spawner.place(opt.actor, new V(opt.x, 0, 9 - opt.distance), opt.brain);
    actor.yaw = opt.yaw;
    for (let i = 0; i < 24; i++) step();
    const c = actor.char, bone = c.bones[opt.bone];
    const canvas = r.renderer.domElement, temp = new V(), images = [], hits = [], contacts = [], samples = [], calls = [];
    const begin = ctx.time.elapsed, initial = actor.health;
    const centre = new V(0, opt.height, 0.125).sub(c.a.bindPositions[opt.bone]);
    const aim = bone.localToWorld(centre.clone()).sub(ctx.player.eye);
    ctx.player.yaw = Math.atan2(-aim.x, -aim.z) + opt.offset;
    ctx.player.pitch = Math.atan2(aim.y, Math.hypot(aim.x, aim.z));
    let i = 0;
    const save = prefix => images.push([prefix + String(i).padStart(3, '0') + '.webp',
      canvas.toDataURL('image/webp', 0.979).split(',')[1]]);
    const wound = c.wound.bind(c);
    c.wound = h => {
      wound(h);
      const slot = c.book.lastSlot;
      contacts.push({ i, slot, kind: h.kind, family: h.family, bone: h.bone, travel: h.traverse,
        mark: c.book.identity?.[slot * 4 + 2], length: h.length, radius: h.radius,
        depth: h.depth, elapsed: ctx.time.elapsed, point: h.point.toArray(), axis: h.along?.toArray() });
    };
    ctx.events.on('enemy:hit', ({ enemy, damage }) => {
      if (enemy === actor) hits.push({ i, amount: damage.amount, point: damage.point.toArray(),
        source: damage.source, bone: damage.bone, type: damage.type });
    });
    Math.random = () => {
      rolls++;
      if (opt.audit) calls.push(new Error().stack.split('\n').slice(2, 6).map(v =>
        v.replace(/http:.*?\/src\//, '').replace(/\?t=\d+/g, '')).join(' '));
      return rng();
    };
    for (; i < opt.frames; i++) {
      if (i === opt.start || i === opt.end) ctx.input.simulate('fire', i === opt.start);
      step(1 / opt.rate);
      const cut = c.book.materialCuts?.sections;
      const pending = c.book.bulk?.active.reduce((n, m) => n + (m.charged ? 1 : 0), 0);
      const fibre = c.inside?.getObjectByName('torn-surface')?.geometry.attributes.aFibre;
      let tagged = 0;
      if (fibre) for (let j = 0; j < fibre.count; j++) if (fibre.getZ(j) % 1) tagged++;
      samples.push({ i, t: ctx.time.elapsed - begin, hp: actor.health, eye: ctx.player.eye.toArray(),
        yaw: ctx.player.yaw, pitch: ctx.player.pitch, frame: ctx.time.frame, pose: actor.position.toArray(),
        view: camera.quaternion.toArray(), projection: camera.fov, draws: r.renderer.info.render.calls,
        triangles: r.renderer.info.render.triangles, rolls, seed, tagged, pending, slots: c.book.count,
        cuts: cut?.map(v => v?.edge.filter(x => x === 255).length ?? 0),
        planes: cut?.map(v => v?.plane?.filter(Boolean).length ?? 0) });
      if (!(opt.film || opt.views.includes(i))) continue;
      if (!opt.macro || opt.both) save('');
      if (opt.macro) {
        const pos = camera.position.clone(), q = camera.quaternion.clone(), fov = camera.fov;
        const target = bone.localToWorld(centre.clone());
        const prior = r.viewScene.visible;
        camera.position.copy(target).addScaledVector(temp.set(Math.sin(opt.angle), 0, Math.cos(opt.angle)).transformDirection(bone.matrixWorld), opt.far);
        camera.position.y += opt.rise;
        camera.lookAt(target);
        camera.fov = opt.fov;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        r.viewScene.visible = false;
        r.render();
        save('macro-');
        r.viewScene.visible = prior;
        camera.position.copy(pos);
        camera.quaternion.copy(q);
        camera.fov = fov;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
      }
      if (r.renderer.getContext().getError()) throw Error('WebGL error');
    }
    Math.random = rng;
    for (const [name, data] of images) await window.sweepImage(name, data);
    return { opt, initial, begin, hits, contacts, samples, rolls, calls };
  }, { item: process.env.ITEM || 'sword', actor: process.env.ACTOR || 'trooper', brain: process.env.BRAIN || 'off',
    x: +(process.env.X || 0), height: +(process.env.Y || 1.35), distance: +(process.env.DIST || 1.55),
    yaw: +(process.env.YAW || 0), bone: +(process.env.BONE || 2), offset: +(process.env.OFFSET || 0),
    rate: +(process.env.HZ || 60), frames: +(process.env.N || 68), start: +(process.env.START || 8),
    end: +(process.env.END || 18), film: process.env.FILM === '1', audit: process.env.AUDIT === '1',
    views: (process.env.VIEWS || '').split(',').filter(Boolean).map(Number), macro: process.env.MACRO === '1',
    both: process.env.BOTH === '1', angle: +(process.env.ANGLE || 0.64), far: +(process.env.FAR || 0.63),
    rise: +(process.env.RISE || 0.04), fov: +(process.env.FOV || 43) });
  writeFileSync(join(outDir, 'input.json'), JSON.stringify(trace));
  return { hp: [trace.initial, trace.samples.at(-1).hp], draws: trace.rolls,
    hits: trace.hits.map(h => [h.i, h.source, h.bone, h.amount]),
    marks: trace.contacts.map(h => [h.i, h.family, h.bone, h.kind, h.travel, h.mark]),
    maxOwner: Math.max(...trace.samples.map(v => v.tagged)) };
}
