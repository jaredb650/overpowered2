// Same held Range pose and incision contract. Use WICK_ALL=1 WICK_MODE=orbit for the moving shot.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
export { before } from './gore6-incision.mjs';

export default async function wicking(page, { outDir }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  const { samples, images } = await page.evaluate(async ({ all, actorId, mode }) => {
    const { EXTRA_STRATA: strata } = await import('/src/characters/anatomy/glsl.ts');
    const { ctx, game } = window.__op2, lab = window.__lab, r = ctx.render;
    if (!ctx.characters.has(actorId)) await ctx.characters.load([actorId]);
    const camera = r.camera, V = ctx.player.eye.constructor;
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    const step = () => { tick(1 / 60); frame(true); };
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    ctx.time.elapsed = ctx.time.playerElapsed = ctx.time.realElapsed = ctx.viewmodel.a.time = ctx.viewmodel.bloodClock = 1;
    ctx.time.frame = 60;
    let seed = 927, rolls = 0;
    Math.random = () => {
      rolls++;
      return (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    };
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    if (new URLSearchParams(location.search).has('noLamp')) {
      ctx.weapons.give('lance');
      ctx.weapons.switchTo('lance');
      ctx.weapons.refillMagazines();
    }
    for (let i = 0; i < 40; i++) step();
    const actor = lab.spawner.place(actorId, new V(0, 0, 5.15), 'off');
    actor.yaw = 0;
    for (let i = 0; i < 50; i++) step();
    const c = actor.char, bone = c.bones[2];
    c.setLod(0, true);
    // The normal ready pose holds equipment directly in front of this sample.
    for (let i = 5; i <= 10; i++) {
      c.bones[i].rotation.set(0, 0, i === 5 ? 0.26 : i === 8 ? -0.26 : 0);
      c.bones[i].updateMatrix();
    }
    for (const p of c.props) if (p.bone === 10) p.object.visible = false;
    c.skeletonDirty = true;
    c.root.updateMatrixWorld(true);
    const target = bone.localToWorld(new V(0.014, 1.357, 0.13).sub(c.a.bindPositions[2]));
    const axis = new V(0, 0, 1).transformDirection(bone.matrixWorld);
    const side = new V(1, 0, 0).transformDirection(bone.matrixWorld);
    camera.position.copy(target).addScaledVector(axis, 0.583).addScaledVector(side, -0.04);
    camera.position.y += 0.065;
    camera.fov = 31;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    r.viewScene.visible = false;
    const samples = [], images = [], start = ctx.time.elapsed;
    const place = p => bone.localToWorld(p.sub(c.a.bindPositions[2]));
    const travel = p => p.transformDirection(bone.matrixWorld);
    const stroke = (angle, reverse = false, dx = 0, dy = 0, length = 0.161, radius = 0.024) => {
      const point = place(new V(dx, 1.369 + dy, 0.128));
      const along = travel(new V(Math.cos(angle), Math.sin(angle), 0)).multiplyScalar(reverse ? -1 : 1);
      c.wound({ kind: 3, bone: 2, family: 5, point, dir: travel(new V(0, 0, -1)), radius, depth: 0.088,
        ragged: 0.13, along, length });
    };
    const surface = ctx.gore.surfaceBlood, pool = ctx.characters.bloodPool;
    seed = 8710;
    rolls = 0;
    const wet = (dx, dy) => {
      const point = place(new V(dx, 1.369 + dy, 0.151));
      if (!surface.bleedWound(c, { bone: 2, point, normal: axis, tier: 2, soak: 0.54,
        duration: 0.8, soakMost: 0.052, withSpurt: false })) throw Error('Missing surface emitter');
    };
    const dry = mode === 'age';
    const metrics = () => {
      let coverage = 0, freshness = 0;
      const layer = pool.layerOf(c);
      if (layer >= 0) {
        const begin = layer * 131072;
        for (let j = begin; j < begin + 131072; j += 2) {
          coverage += pool.data[j];
          freshness += pool.data[j + 1];
        }
      }
      return { coverage, freshness };
    };
    const keep = [0, 5, 9, 14, 22, 28, 31, 34, 40, 50, 60, 70, 80, 91, 106, 119];
    for (let i = 0; i < 120; i++) {
      ctx.time.elapsed = start + i / 60;
      ctx.time.frame++;
      if (mode === 'orbit') {
        const u = i / 119, yaw = 0.42 * Math.sin(Math.PI * (u - 0.5));
        const distance = 0.559 - 0.103 * Math.sin(Math.PI * u);
        camera.position.copy(target).addScaledVector(axis, distance * Math.cos(yaw)).addScaledVector(side, Math.sin(yaw) * distance);
        camera.position.y += 0.088 * Math.cos(u * Math.PI);
        camera.lookAt(target);
        camera.updateMatrixWorld();
      }
      if (i === 5 || i === 31) stroke(0.32, i === 31, -0.008, 0.008, 0.158, 0.019);
      if (i === 22) wet(0.064, 0.032);
      if (i === 56) {
        stroke(-0.82, false, -0.057, 0.025, 0.112, 0.021);
        wet(-0.06, 0.026);
      }
      if (mode === 'orbit' && i === 84) stroke(-1.08, true, 0.071, -0.035, 0.095, 0.016);
      if (dry && i >= 80) c.setDry(Math.min(1, (i - 80) / 24));
      surface.update(1 / 60);
      r.render();
      const gl = r.renderer.getContext();
      if (gl.getError()) throw Error('WebGL error');
      const info = r.renderer.info.render;
      const first = c.extras + strata * 4;
      samples.push({ i, ...metrics(), rolls, calls: info.calls, triangles: info.triangles, count: c.book.count,
        wear: c.book.incisions?.map(x => Array.from(c.data.subarray(first + 4 * x.slot, first + 4 * x.slot + 4))) });
      if (all || keep.includes(i)) {
        const canvas = r.renderer.domElement;
        images.push([i, canvas.toDataURL(all ? 'image/webp' : 'image/png', 0.97).split(',')[1]]);
      }
    }
    return { images, samples };
  }, { all: !!process.env.WICK_ALL, actorId: process.env.WICK_ACTOR || 'trooper', mode: process.env.WICK_MODE || 'age' });
  for (const [i, bytes] of images) writeFileSync(join(outDir, String(i).padStart(3, '0') +
    (process.env.WICK_ALL ? '.webp' : '.png')), Buffer.from(bytes, 'base64'));
  writeFileSync(join(outDir, 'wick.json'), JSON.stringify(samples));
  return { frames: images.length, checks: [
    { label: 'local bleeding', ok: samples[21].coverage === 0 && samples[50].coverage > 0 },
    { label: 'live second cut', ok: samples[60].wear?.length === 2 },
    { label: 'widening', ok: samples[40].wear?.[0]?.[0] > samples[14].wear?.[0]?.[0] },
  ] };
}
