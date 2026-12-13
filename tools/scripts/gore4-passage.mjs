/** Dual camera continuity check for the range. Run through tools/shot.mjs on
 * ?map=range&gore3=1 at 1280x800 with an empty output folder. Set ALL=1 to
 * export every frame. The gap advances physics and the body simulation for
 * 18,000 fixed ticks. Only the first 95 ticks of that gap advance transient FX.
 * It is not a five-minute benchmark of a full game.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
export async function before(page) {
  await page.addInitScript(() => {
    let s = 122;
    Math.random = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  });
}
export default async function film(page, { outDir }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 92000 });
  const presses = [25, 67, 97, 239, 278, 316, 349, 390];
  const opts = { presses, seed: 907, dist: 3.85 };
  const last = presses.at(-1) + 83;
  const all = process.env.ALL === '1';
  const info = await page.evaluate((opts) => {
    const { ctx, game } = window.__op2,
      { gore, time, player: p, render: r, input, weapons: w } = ctx,
      cam = r.camera,
      V = p.position.constructor;
    const tick = time.tick.bind(time),
      frame = game.frame.bind(game),
      lab = window.__lab;
    game.frame = time.tick = () => {};
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    const seed = (a) => {
      Math.random = () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };
    const step = () => {
      tick(1 / 60);
      frame(true);
    };
    const look = (at) => {
      const d = at.clone().sub(p.eye);
      p.yaw = Math.atan2(-d.x, -d.z);
      p.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    };
    const canvas = r.renderer.domElement,
      jpg = () => canvas.toDataURL('image/jpeg', 0.958).split(',')[1];
    seed(12345);
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    ctx.viewmodel.cleanBlood?.();
    p.teleport(new V(0, 0.1, 9), 0);
    p.yaw = 0;
    p.pitch = -0.14;
    w.give('smg');
    w.switchTo('smg');
    w.refillMagazines();
    for (let i = 0; i < 50; i++) step();
    const at = new V(0, 0, 9 - opts.dist),
      actor = lab.spawner.place('trooper', at.clone(), 'off'),
      ch = actor.char,
      anim = ch.anim;
    anim.time = 22.5;
    anim.seed = 11.55;
    anim.tickCount = 0;
    actor.yaw = 0;
    for (let i = 0; i < 30; i++) step();
    const initial = at.clone().add(new V(0, 1.31, 0));
    look(initial);
    for (let i = 0; i < 10; i++) step();
    const events = [],
      book = ch.book,
      epoch = ch.epoch,
      origin = time.elapsed;
    let track,
      n = 0;
    const hit = ({ enemy, damage: h, result: t }) => {
      if (actor !== enemy) return;
      const bone = ch.bones[h.bone];
      if (!track && bone) track = { bone, local: bone.worldToLocal(h.point.clone()) };
      events.push({
        n,
        what: 'live',
        region: h.region,
        bone: h.bone,
        point: h.point.toArray(),
        part: h.surface?.part,
        kill: t.killed,
        hp: actor.health,
      });
    };
    ctx.events.on('enemy:hit', hit);
    ctx.events.on('weapon:fired', (e) => events.push({ n, what: 'input', name: e.weapon }));
    const damage = gore.damageCorpse.bind(gore);
    gore.damageCorpse = (h, d, ...args) => {
      const rev = book.damageRevision;
      const res = damage(h, d, ...args);
      events.push({
        n,
        what: 'body',
        rev,
        newRev: book.damageRevision,
        point: d.point.toArray(),
        region: d.region,
        part: h.surface?.part,
      });
      return res;
    };
    const find = () => gore.bodies.find((b) => b.char === ch);
    const point = () => (track ? track.bone.localToWorld(track.local.clone()) : initial.clone());
    const ramp = (t, b, e) => {
      const x = Math.min(1, Math.max(0, (t - b) / (e - b)));
      return x * x * (3 - 2 * x);
    };
    const cursor = initial.clone();
    let prior;
    window.drawTake = (idx, save) => {
      n = idx;
      const age = opts.presses[3] - 28;
      if (n === age) {
        const body = find(),
          at = time.elapsed;
        if (!body) throw Error('No same-body owner: ' + JSON.stringify(events));
        const before = book.damageRevision;
        for (let j = 0; j < 18000; j++) {
          tick(1 / 60);
          ctx.physics.step(time.dt);
          gore.update();
          if (j < 95) ctx.fx.update();
        }
        events.push({
          n,
          what: 'age',
          seconds: time.elapsed - at,
          dry: body.dry,
          active: body.rag.active,
          same: body === find(),
          before,
          after: book.damageRevision,
        });
        if (find() !== body || ch.epoch !== epoch)
          throw Error('Body ownership changed on sleep ' + JSON.stringify(events.at(-1)));
      }
      seed(opts.seed + idx * 104729);
      const next = opts.presses.find((i) => i >= n);
      if (next != null && next - n <= 13) look(point());
      if (opts.presses.includes(n)) input.simulate('fire', true);
      if (opts.presses.includes(n - 1)) input.simulate('fire', false);
      step();
      const where = point();
      const body = find(),
        health = actor.health,
        revision = book.damageRevision;
      if (revision !== prior)
        events.push({
          n,
          what: 'change',
          health,
          revision,
          where: where.toArray(),
          sites: book.cells?.map((c) => [c.bone, c.hits, +(c.loss ?? 0).toFixed(4)]),
        });
      prior = revision;
      const fall = ramp(n, 101, 155),
        inset = ramp(n, 0, 21) - ramp(n, 46, 94),
        floor = ramp(n, 154, 213);
      const eye = ch.bones[2].getWorldPosition(new V());
      const target = eye.clone().lerp(where, 0.78 * inset + 0.23 + 0.36 * floor);
      cursor.lerp(target, n === 0 ? 1 : 0.45);
      const pos = cursor
        .clone()
        .add(
          new V(
            0.24 - 0.46 * ramp(n, 24, 102) + 0.43 * floor,
            0.14 + fall * 1.31 - 0.65 * floor,
            1.42 - 0.47 * inset + 0.58 * fall - 1.46 * floor,
          ),
        );
      const finish = ramp(n, 250, 410);
      pos.x += 0.235 * finish;
      pos.z -= 0.21 * finish;
      pos.y -= 0.15 * finish;
      const meta = {
        n,
        hp: health,
        alive: actor.alive,
        same: ch.epoch === epoch && book === ch.book,
        where: where.toArray(),
        chest: eye.toArray(),
        t: time.elapsed - origin,
        revision,
        active: body?.rag.active,
        dry: body?.dry,
        markCount: book.count,
        sites: book.cells?.length,
      };
      if (!save) return { meta };
      // Render the follow camera from the very same world tick.
      const fp = jpg(),
        old = [cam.position.clone(), cam.quaternion.clone(), cam.fov, r.viewScene.visible];
      cam.position.copy(pos);
      cam.lookAt(cursor);
      cam.fov = 37 - 16 * inset + 7 * fall - 17 * floor - 9 * finish;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      r.viewScene.visible = false;
      r.render();
      const follow = jpg();
      meta.screen = where.clone().project(cam).toArray();
      cam.position.copy(old[0]);
      cam.quaternion.copy(old[1]);
      cam.fov = old[2];
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      r.viewScene.visible = old[3];
      if (r.renderer.getContext().getError()) throw Error('GL error at ' + n);
      return { meta, fp, follow };
    };
    window.endTake = () => events;
    return { epoch, hp: actor.health, size: [canvas.width, canvas.height] };
  }, opts);
  const frames = [];
  for (let n = 0; n <= last; n++) {
    const save = all || n % 13 === 0 || presses.some((t) => Math.abs(t - n) < 3);
    const row = await page.evaluate(([n, save]) => window.drawTake(n, save), [n, save]);
    frames.push(row.meta);
    for (const k of ['fp', 'follow'])
      if (row[k])
        writeFileSync(join(outDir, k + '-' + String(n).padStart(3, '0') + '.jpg'), Buffer.from(row[k], 'base64'));
  }
  const events = await page.evaluate(() => window.endTake());
  writeFileSync(join(outDir, 'take.json'), JSON.stringify({ opts, info, frames, events }));
  assert.equal(info.hp, 70);
  assert(frames.every((m) => m.same));
  const of = (kind) => events.filter((e) => e.what === kind);
  assert.deepEqual(
    of('input').map((e) => e.n),
    presses,
  );
  assert.deepEqual(
    of('live').map((e) => e.n),
    presses.slice(0, 3),
  );
  assert.deepEqual(
    of('body').map((e) => e.n),
    presses.slice(3),
  );
  assert(of('body').every((e) => e.newRev === e.rev + 1));
  const age = of('age')[0];
  assert(age && age.same && !age.active && age.dry === 1 && Math.abs(age.seconds - 300) < 0.001);
  assert.equal(age.before, 3);
  assert.equal(age.after, age.before);
  assert(frames[presses[3]].active && !frames[presses[3]].alive);
  assert.equal(frames.at(-1).revision, presses.length);
  assert.equal(frames[presses[3]].sites, 1);
  return { info, events, last: frames.at(-1) };
}
