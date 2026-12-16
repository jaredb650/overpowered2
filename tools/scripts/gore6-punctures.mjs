// A stable Range pose. Measure the same front patch while every live slot
// moves onto the back. Both controls are taken at the same game time.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function before(page) {
  await page.addInitScript(() => {
    let seed = 221;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
}

/** Controlled, stationary surface rig for matched material views. */
export async function fitRange(page) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  await page.evaluate(() => {
    const { ctx, game } = window.__op2, lab = window.__lab, r = ctx.render;
    const camera = r.camera, V = ctx.player.eye.constructor;
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    const step = () => { tick(1 / 60); frame(true); };
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    if (new URLSearchParams(location.search).has('noLamp')) {
      ctx.weapons.give('lance');
      ctx.weapons.switchTo('lance');
      ctx.weapons.refillMagazines();
    }
    for (let i = 0; i < 40; i++) step();
    const actor = lab.spawner.place('trooper', new V(0, 0, 5.15), 'off');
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
    const target = bone.localToWorld(new V(0.014, 1.377, 0.145).sub(c.a.bindPositions[2]));
    const axis = new V(0, 0, 1).transformDirection(bone.matrixWorld);
    const side = new V(1, 0, 0).transformDirection(bone.matrixWorld);
    camera.position.copy(target).addScaledVector(axis, 0.5).addScaledVector(side, -0.04);
    camera.position.y += 0.065;
    camera.fov = 29;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    r.viewScene.visible = false;
    const place = p => bone.localToWorld(p.sub(c.a.bindPositions[2]));
    const travel = p => p.transformDirection(bone.matrixWorld);
    // Sample the outermost front/back triangle on the actual bind mesh.
    const skin = c.mesh.geometry, index = skin.index.array;
    const { position, skinIndex, skinWeight } = skin.attributes;
    function locate(x, y, face) {
      const a = new V(), b = new V(), e = new V(), n = new V();
      let at = -Infinity, normal;
      for (let i = 0; i < index.length; i += 3) {
        const j = index[i + 2];
        let k = 0;
        for (let m = 1; m < 4; m++) if (skinWeight.getComponent(j, m) > skinWeight.getComponent(j, k)) k = m;
        if (skinIndex.getComponent(j, k) > 4) continue;
        a.fromBufferAttribute(position, index[i]);
        b.fromBufferAttribute(position, index[i + 1]).sub(a);
        e.fromBufferAttribute(position, j).sub(a);
        n.crossVectors(b, e);
        if (n.z * face <= 1e-10) continue;
        const u = ((x - a.x) * e.y - (y - a.y) * e.x) / n.z;
        const v = ((y - a.y) * b.x - (x - a.x) * b.y) / n.z;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const z = (a.z + b.z * u + e.z * v) * face;
        if (z > at) { at = z; normal = n.clone().normalize(); }
      }
      if (!normal) throw Error('No surface at ' + [x, y, face]);
      return [x, y, at * face, normal];
    }
    function hit(x, y, z, normal, radius, family = 1) {
      const p = new V(x, y, z);
      c.wound({ kind: 0, family, bone: 2, point: place(p.clone()), dir: travel(normal.clone().negate()),
        radius, depth: 0.054, ragged: 0.57, surface: { point: p, normal, mask: 1, part: -1 } });
    }
    window.__fit = { c, ctx, r, camera, bone, V, target, axis, side, locate, hit, place };
  });
}

export default async function punctures(page, { outDir }) {
  await fitRange(page);
  const { samples, images } = await page.evaluate(async opt => {
    const { HISTORY_HEAD, EXTRA_DRAW } = await import('/src/characters/anatomy/glsl.ts');
    const { c, ctx, r, camera, target, axis, side, locate, hit } = window.__fit;
    const samples = [], images = [];
    const mark = HISTORY_HEAD * 4 + 3;
    function save(name) {
      r.render();
      r.render();
      images.push([name, r.renderer.domElement.toDataURL().split(',')[1]]);
      const liner = c.inside?.getObjectByName('torn-surface')?.geometry;
      const t = liner?.attributes.aTint;
      let walls = 0;
      if (t) for (let i = 0; i < t.count; i++) if ((t.array[4 * i + 3] >> 3) === 15) walls++;
      samples.push({ name, slots: c.book.count, archived: c.book.retainedCuts, walls,
        front: c.book.cells.filter(cell => cell.cz > 0).map(({cx, cy, cz, nx, ny, nz, visible, hits, radius, depth}) =>
          ({cx, cy, cz, nx, ny, nz, visible, hits, radius, depth})),
        rounds: c.book.retainedPunctures, cells: c.book.cells.length, lines: c.book.incisions?.length, cap: c.data.length / 4, planeTexels: HISTORY_HEAD - c.book.retainedCuts * 3 - Math.ceil(c.book.retainedPunctures / 2) - c.extras / 4 - EXTRA_DRAW,
        draws: r.renderer.info.render.calls, tris: r.renderer.info.render.triangles });
    }
    const holes = [[0.016, 1.424], [-0.087, 1.384], [0.096, 1.339], [-0.018, 1.312]].map(([x, y]) => locate(x, y, 1));
    save('clean');
    for (const hole of holes) {
      hit(...hole, opt.radius);
      ctx.time.elapsed += 0.14;
      r.render();
    }
    ctx.time.elapsed += 0.7;
    save('live');
    for (let i = 0; i < 32; i++) {
      ctx.time.elapsed += 0.11;
      hit(...locate((i % 5 - 2) * 0.048, 1.085 + Math.floor(i / 5) * 0.054, -1), 0.022);
      r.render();
      if (i === 27) save('full');
    }
    ctx.time.elapsed += 0.9;
    save('retired');
    const count = c.data[mark];
    if (c.book.count !== 32 || c.book.retainedPunctures !== (opt.active ? holes.length : 0)) throw Error(JSON.stringify(samples));
    c.data[mark] = 0;
    c.skeleton.boneTexture.needsUpdate = true;
    save('muted');
    c.data[mark] = count;
    c.skeleton.boneTexture.needsUpdate = true;
    save('returned');
    const distance = camera.position.clone().sub(target);
    camera.position.copy(target).addScaledVector(axis, 0.306).addScaledVector(side, 0.257);
    camera.position.y += 0.117;
    camera.lookAt(target);
    camera.updateMatrixWorld();
    save('oblique');
    c.setLod(2, true);
    save('far');
    c.setLod(0, true);
    camera.position.copy(target).add(distance);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const state = c.snapshot();
    c.reset();
    if (c.book.retainedPunctures || c.data[mark]) throw Error('History leaked on release');
    c.restore(state);
    c.setLod(0, true);
    c.root.updateMatrixWorld(true);
    save('restored');
    const old = c.book.cells.find(cell => !cell.visible && cell.cz > 0);
    const hole = holes.find(([x, y]) => Math.hypot(old.cx - x, old.cy - y) < 0.005);
    if (!hole) throw Error('Expected a recycled front contact');
    function clip(i) {
      const t = i / 119;
      ctx.time.elapsed += 1 / 60;
      c.book.stepTissue(ctx.time.elapsed, true);
      c.skeletonDirty = true;
      const look = target.clone().addScaledVector(side, -0.058 * t);
      camera.position.copy(look).addScaledVector(axis, 0.405 - 0.055 * t).addScaledVector(side, 0.175 - 0.37 * t);
      camera.position.y += 0.076 - 0.08 * t;
      camera.lookAt(look);
      camera.updateMatrixWorld();
      r.render();
      images.push([String(i).padStart(3, '0'), r.renderer.domElement.toDataURL('image/webp', 0.97).split(',')[1]]);
    }
    if (opt.film) for (let i = 0; i < 38; i++) clip(i);
    hit(...hole, opt.radius);
    if (!old.visible || old.hits !== 2 || c.book.retainedSites?.has(old)) throw Error('Lost old contact on repeat');
    if (opt.film) {
      for (let i = 38; i < 120; i++) {
        if (i === 58 || i === 78) hit(...hole, opt.radius);
        clip(i);
      }
      camera.position.copy(target).add(distance);
      camera.lookAt(target);
      camera.updateMatrixWorld();
    }
    ctx.time.elapsed += 0.4;
    save('again');
    if (r.renderer.getContext().getError()) throw Error('WebGL error');
    return { samples, images };
  }, { active: await page.evaluate(() => new URLSearchParams(location.search).get('punctures6') !== '0'),
    radius: Number(process.env.RADIUS ?? 0.013), film: process.env.FILM === '1' });
  for (const [name, data] of images) writeFileSync(join(outDir, name + (/^\d+$/.test(name) ? '.webp' : '.png')), Buffer.from(data, 'base64'));
  writeFileSync(join(outDir, 'punctures.json'), JSON.stringify(samples, null, 2));
  return samples;
}
