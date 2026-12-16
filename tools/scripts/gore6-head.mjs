// Real input. Observe rendered state without modifying character health,
// trauma routing or the initial pose. Optional macro replay uses the same frame.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
export { before } from './gore5-sheet.mjs';

export default async function head(page, { outDir }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  const { images, ...run } = await page.evaluate(async ({ type, source, macro, target, drawStep, frames, x, audit, hold }) => {
    const { ctx, game } = window.__op2, lab = window.__lab, r = ctx.render, camera = r.camera;
    const { EXTRA_VOLUME, EXTRA_DRAW } = await import('/src/characters/anatomy/glsl.ts');
    const { HEAD_OFFSET, HEAD_REGION, HEAD_PAIRS, HEAD_Y } = await import('/src/characters/anatomy/volumeShape.ts');
    const { composeShape } = await import('/src/characters/anatomy/plasticity.ts');
    const { VOLUME_LIFE } = await import('/src/characters/anatomy/volumeField.ts');
    const { Gore6 } = await import('/src/core/gore6.ts');
    const player = ctx.player, V = player.eye.constructor, gl = r.renderer.getContext();
    if (!ctx.characters.has(type)) await ctx.characters.load([type]);
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    const step = draw => { tick(1 / 60); frame(draw); };
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    player.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    player.teleport(new V(0, 0.1, 9), 0);
    if (audit) {
      // Keep the phase of idle shake, AI and viewmodel clocks independent
      // of the number of loading frames before the test took control.
      ctx.time.elapsed = ctx.time.playerElapsed = ctx.time.realElapsed = ctx.viewmodel.a.time = ctx.viewmodel.bloodClock = 1;
      ctx.time.frame = 60;
      ctx.camera.shakeHold = 0;
      let warm = 927;
      Math.random = () => (warm = Math.imul(warm, 1664525) + 1013904223 >>> 0) / 4294967296;
    }
    ctx.weapons.give(source);
    ctx.weapons.switchTo(source);
    ctx.weapons.refillMagazines();
    for (let i = 0; i < 52; i++) step(true);
    // Blood has its own clock. Zero its empty pools after warmup so
    // asynchronous startup time cannot select a different sheet.
    ctx.fx.clear();
    let seed = 33, random = 0;
    const rolls = [];
    Math.random = () => {
      if (audit) rolls.push(new Error().stack.split('\n').slice(2, 6).map(s => s.replace(/http:.*?\/src\//, '').replace(/\?t=\d+/g, '')).join(' '));
      random++;
      return (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    };
    const actor = lab.spawner.place(type, new V(0, 0, 6.6), 'off');
    actor.yaw = 0;
    const c = actor.char;
    const where = () => c.bones[target].localToWorld(new V(x, target === 4 ? 0.065 : -0.032, 0.045));
    function aim() {
      const v = where().sub(player.eye);
      player.yaw = Math.atan2(-v.x, -v.z);
      player.pitch = Math.atan2(v.y, Math.hypot(v.x, v.z));
    }
    for (let i = 0; i < 45; i++) { aim(); step(true); }
    const initial = actor.health, p = where();
    const fabric = ctx.gore.fabric, fits = [];
    let spent = 0;
    for (const k of ['hit', 'update', 'follow', 'blast']) {
      const f = fabric[k].bind(fabric);
      fabric[k] = (...args) => {
        const before = random;
        const result = f(...args);
        spent += random - before;
        return result;
      };
    }
    const report = fabric.hit.bind(fabric);
    fabric.hit = (who, h, before) => {
      const prior = fabric.pending;
      report(who, h, before);
      fits.push({ bone: h.bone, kind: h.kind, radius: h.radius, family: h.family, gate: fabric.detail(),
        surface: h.surface?.point?.toArray(), dir: h.dir.toArray(), queued: prior !== fabric.pending });
    };
    const hits = [], samples = [], images = [], errors = [];
    let start;
    ctx.events.on('enemy:hit', ({ enemy, damage }) => {
      if (enemy !== actor) return;
      start ??= ctx.time.elapsed;
      hits.push({ t: ctx.time.elapsed - start, region: damage.region, bone: damage.bone, amount: damage.amount });
    });
    function record(i) {
      const now = ctx.time.elapsed;
      const age = start === undefined ? -1 : Math.round((now - start) * 1e3);
      const off = c.a.boneCount * 16 + (EXTRA_VOLUME + HEAD_OFFSET) * 4;
      const data = c.skeleton.boneMatrices;
      const bulk = c.book.save(now).bulk ?? [];
      const head = bulk.find(v => v.region === HEAD_REGION);
      const shape = c.a.volumes?.[HEAD_REGION], rest = c.book.materialCuts?.sections[HEAD_REGION]?.rest;
      const fade = head ? Math.min(1, Math.max(0, (VOLUME_LIFE - (now - head.born)) / 0.065)) : 0;
      const pos = Gore6.plastic && rest && shape ? composeShape(shape, rest, -1, c.hidden, head?.u, fade) : head?.u;
      const active = Gore6.tissue && data[off + 3] > 0;
      let retained = 0;
      for (const s of c.book.materialCuts?.sections ?? []) if (s?.rest) {
        const q = s.rest;
        for (let j = 0; j < q.length; j += 3) retained = Math.max(retained, Math.hypot(q[j], q[j+1], q[j+2]) * 1000 / 65536);
      }
      let peak = 0, error = 0;
      if (pos && active) {
        const first = off + (1 + HEAD_Y) * 4, unit = data[off + 2];
        for (let j = 0; j < HEAD_PAIRS * 2; j++) {
          const hi = data[first + 2 * j], base = 4 * j;
          const delta = new V(((hi & 4095) - 2048) * unit, data[first + 2 * j + 1], ((hi >> 12) - 2048) * unit);
          peak = Math.max(peak, 1000 * delta.length());
          error = Math.max(error, 1000 * delta.distanceTo(new V().fromArray(pos, base)));
        }
      }
      const b = ctx.fx.core, sheet = b.liquid?.sheets.find(s => s.count > 0);
      const first = sheet?.fingers[0]?.tip.p;
      samples.push({ i, age, random, retained, fabric: fabric.pieces.map(p => ({ held: p.motion.held, bone: p.frame.bone,
        centre: p.motion.centre.toArray(), tris: p.surface.mesh.geometry.index.count / 3, owner: p.who === c })),
        bloodMs: Math.round(b.bloodNow * 1e3), tip: first?.toArray(),
        sheets: b.liquid?.stats.films, active, peak, error, motion: bulk.map(b => b.region), wounds: c.book.count, hp: actor.health });
      if (macro) {
        const position = camera.position.clone(), rotation = camera.quaternion.clone(), fov = camera.fov;
        camera.position.copy(p).add(new V(0.205, 0.05, 0.601));
        camera.lookAt(p);
        camera.fov = 39;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        r.viewScene.visible = false;
        r.render();
        images.push([i, r.renderer.domElement.toDataURL('image/webp', 0.97).split(',')[1]]);
        camera.position.copy(position); camera.quaternion.copy(rotation); camera.fov = fov;
        camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
        r.viewScene.visible = true;
      } else images.push([i, r.renderer.domElement.toDataURL('image/webp', 0.97).split(',')[1]]);
      const code = gl.getError();
      if (code) errors.push(code);
    }
    for (let i = -6; i < frames; i++) {
      if (i <= 0) aim();
      if (i === 0 || i === hold) ctx.input.simulate('fire', i === 0);
      const draw = i < 0 || (i + 1) % drawStep === 0;
      step(draw);
      if (draw) record(i);
    }
    return { images, type, rendered: c.a.def.id, source, target, hits, initial, random, rolls, spent, fits, final: actor.health, errors, bones: c.a.boneCount,
      remaining: c.skeleton.boneMatrices.length / 4 - c.a.boneCount * 4 - EXTRA_DRAW,
      peak: Math.max(...samples.map(s => s.peak)), maxError: Math.max(...samples.map(s => s.error)), samples };
  }, { type: process.env.ACTOR || 'trooper', source: process.env.ITEM || 'rivet', macro: process.env.MACRO === '1',
    target: Number(process.env.BONE ?? 4), drawStep: Number(process.env.GAP ?? 1), frames: Number(process.env.N ?? 54),
    x: Number(process.env.DX ?? 0.012), audit: Boolean(process.env.AUDIT), hold: Number(process.env.HOLD ?? 1) });
  for (const [i, data] of images) writeFileSync(join(outDir, String(i + 6).padStart(3, '0') + '.webp'), Buffer.from(data, 'base64'));
  writeFileSync(join(outDir, 'head.json'), JSON.stringify(run));
  if (!run.hits.length || run.errors.length || run.remaining < 0 || run.maxError > 0.025) throw Error(JSON.stringify(run).slice(0,420));
  if (run.spent) throw Error('Gameplay draws during fabric updates');
  return { ...run, rolls: run.rolls.length, samples: run.samples.length };
}
