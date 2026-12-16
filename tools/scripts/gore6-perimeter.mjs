// Real input on the range. Aim follows marked positions on a moving actor,
// before spread and recoil. Sustained trials use extra health. No surface
// coordinates are sent to the damage system.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
export { before } from './gore5-sheet.mjs';
export default async function perimeter(page, { outDir }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  const { images, ...result } = await page.evaluate(async ({ trials, seed, size, source, stat, hold, count,
    back, high, zoom, off, frames, wait, offset, center, interval, record, debug }) => {
    const { ctx, game } = window.__op2, lab = window.__lab, r = ctx.render;
    const player = ctx.player, camera = r.camera, V = player.eye.constructor;
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    const step = draw => { tick(1 / 60); frame(draw); };
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    player.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    player.teleport(new V(0, 0.1, 9), 0);
    ctx.time.elapsed = ctx.time.playerElapsed = ctx.time.realElapsed = ctx.viewmodel.a.time = ctx.viewmodel.bloodClock = 1;
    ctx.time.frame = 60;
    ctx.camera.shakeHold = 0;
    let random = 0, state = 927;
    Math.random = () => {
      random++;
      return (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
    };
    ctx.weapons.give(source);
    ctx.weapons.switchTo(source);
    ctx.weapons.refillMagazines();
    for (let i = 0; i < 55; i++) step(true);
    const images = [], runs = [], error = [];
    const gl = r.renderer.getContext(), field = ctx.gore.fabric;
    let trial, t, actor, spent = 0;
    const calls = [];
    ctx.events.on('enemy:hit', ({ enemy, damage: d }) => {
      if (enemy === actor) trial.hits.push([t, d.amount, d.bone, d.region]);
    });
    for (const k of ['hit', 'update', 'follow', 'blast']) {
      const original = field[k].bind(field);
      field[k] = (...args) => {
        const n = random;
        const result = original(...args);
        spent += random - n;
        if (trial && k === 'hit') {
          const [who, h] = args;
          const b = who.woundCells?.find(c => c.slot === who.book?.contact);
          calls.push({ t, bone: h.bone, kind: h.kind, at: h.surface?.point.toArray(), radius: b?.radius, hits: b?.hits,
            r: h.radius, held: !!field.candidate, loss: b?.loss, tear: b?.tear,
            ...(debug && { cells: who.woundCells?.map(c => ({ ...c })) }) });
        }
        return result;
      };
    }
    for (let j = 0; j < trials; j++) {
      ctx.enemies.reset();
      lab.spawner.clearBodies();
      ctx.weapons.refillMagazines();
      ctx.fx.clear();
      ctx.gore.fabric.clear();
      state = seed + j;
      random = 0;
      actor = lab.spawner.place('trooper', new V(0, 0, 7.05), 'off');
      actor.yaw = back ? Math.PI : 0;
      if (high) actor.health = actor.maxHealth = 3000;
      const c = actor.char, bone = c.bones[2];
      let where = new V();
      const mark = k => {
        const angle = offset + (k % 3) * Math.PI * 2 / 3;
        return bone.localToWorld(new V(center + size * Math.cos(angle), 1.378 + size * Math.sin(angle),
          back ? -0.13 : 0.15).sub(c.a.bindPositions[2]));
      };
      const aim = n => {
        where = mark(n);
        const v = where.clone().sub(player.eye);
        player.yaw = Math.atan2(-v.x, -v.z);
        player.pitch = Math.atan2(v.y, Math.hypot(v.x, v.z));
      };
      for (let i = 0; i < 46; i++) { aim(0); step(true); }
      trial = { seed: state, j, hits: [], samples: [], initial: actor.health };
      calls.length = 0;
      for (t = -6; t < frames; t++) {
        const h = interval ? Math.max(0, Math.floor(t / interval)) : trial.hits.length;
        aim(stat ? 0 : Math.min(h, 2));
        if (interval ? t >= 0 && t % interval === 0 && h < count : t === 0) ctx.input.simulate('fire', true);
        if (interval ? t >= 1 && t % interval === 1 : t === hold) ctx.input.simulate('fire', false);
        step(true);
        const lift = field.lifted[0];
        trial.samples.push({ t, random, shots: calls.length, hp: actor.health, count: c.book.count,
          candidate: !!field.candidate, centre: lift?.motion.centre.toArray(), held: lift?.motion.held,
          volume: lift?.motion.leastVolumeRatio, region: lift?.patch.region, radius: lift?.patch.radius,
          impact: lift?.patch.perimeter, opens: c.opens.count, at: camera.position.toArray() });
        if (record && j === trials - 1) {
          const position = camera.position.clone(), rotation = camera.quaternion.clone(), fov = camera.fov;
          if (zoom) {
            const p = mark(0).lerp(mark(1), 0.5).lerp(mark(2), 1 / 3);
            camera.position.copy(p).add(new V(off, 0.072, zoom));
            camera.lookAt(p); camera.fov = 35;
            camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
            r.viewScene.visible = false;
            r.render();
          }
          images.push([t, r.renderer.domElement.toDataURL('image/webp', 0.97).split(',')[1]]);
          if (zoom) {
            camera.position.copy(position); camera.quaternion.copy(rotation); camera.fov = fov;
            camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
            r.viewScene.visible = true;
          }
        }
        const code = gl.getError();
        if (code) error.push([t, code]);
      }
      trial.calls = calls.slice();
      trial.random = random;
      trial.final = actor.health;
      runs.push(trial);
      trial = undefined;
      ctx.input.simulate('fire', false);
      for (let i = 0; i < wait; i++) step(true);
    }
    return { runs, images, error, spent };
  }, { source: process.env.ITEM ?? 'harrow', seed: Number(process.env.SEED ?? 33), trials: Number(process.env.TRIALS ?? 1),
    size: Number(process.env.SIZE ?? 0.029), offset: Number(process.env.TILT ?? -0.524), center: Number(process.env.X ?? 0),
    stat: Boolean(process.env.STATIONARY), hold: Number(process.env.HOLD ?? 34), count: Number(process.env.COUNT ?? 3),
    back: !process.env.FRONT, high: !process.env.STOCK, zoom: Number(process.env.ZOOM ?? 0), off: Number(process.env.OFF ?? 0.16),
    record: Boolean(process.env.ALL), frames: Number(process.env.N ?? 72), interval: Number(process.env.INTERVAL ?? 0),
    wait: Number(process.env.WAIT_FRAMES ?? 40), debug: Boolean(process.env.DEBUG_CELLS) });
  for (const [i, data] of images) writeFileSync(join(outDir, String(i + 6).padStart(3, '0') + '.webp'), Buffer.from(data, 'base64'));
  writeFileSync(join(outDir, 'perimeter.json'), JSON.stringify(result));
  return { frames: images.length, runs: result.runs.map(t => ({ hits: t.hits, queued: t.samples.some(f => f.candidate),
      lifted: t.samples.some(f => f.centre), random: t.random })), checks: [
    { ok: result.runs.every(t => t.hits.length > 0), label: 'input' },
    { ok: !result.error.length, label: 'gl' },
    { ok: !result.spent, label: 'field RNG' },
    { ok: !process.env.REQUIRE || result.runs.at(-1).samples.some(t => t.centre), label: 'release' },
  ] };
}
