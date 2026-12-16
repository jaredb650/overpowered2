// Front opening at the live-record cap. Range pose from gore6-incision.mjs.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function before(page) {
  await page.addInitScript(() => {
    let seed = 221;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
}

export default async function history(page, { outDir }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  const { samples, images } = await page.evaluate(async () => {
    const { HISTORY_HEAD, EXTRA_DRAW } = await import('/src/characters/anatomy/glsl.ts');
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
    const mark = HISTORY_HEAD * 4 + 3;
    function save(name) {
      r.render();
      r.render();
      images.push([name, r.renderer.domElement.toDataURL().split(',')[1]]);
      samples.push({ name, slots: c.book.count, archived: c.book.retainedCuts,
        lines: c.book.incisions?.length, cap: c.data.length / 4, planeTexels: HISTORY_HEAD - c.book.retainedCuts * 3 - c.extras / 4 - EXTRA_DRAW,
        draws: r.renderer.info.render.calls, tris: r.renderer.info.render.triangles });
    }
    function line(x, y, z, angle, radius, length) {
      c.wound({ kind: 3, bone: 2, family: 5, point: place(new V(x, y, z)),
        dir: travel(new V(0, 0, z > 0 ? -1 : 1)), radius, depth: 0.088, ragged: 0.13,
        along: travel(new V(Math.cos(angle), Math.sin(angle), 0)), length });
    }
    save('clean');
    line(0, 1.367, 0.128, 0.35, 0.0175, 0.148);
    ctx.time.elapsed = start + 1;
    save('live');
    for (let i = 0; i < 32; i++) {
      ctx.time.elapsed = start + 1.12 + i * 0.12;
      line((i % 4 - 1.5) * 0.075, 1.037 + (i >> 2) * 0.056, -0.14,
        0.83 + i * 1.201, 0.022, 0.077);
      r.render();
      if (i === 30) save('full');
    }
    ctx.time.elapsed += 1;
    save('retired');
    const count = c.data[mark];
    if (c.book.count !== 32 || count !== 1 || !c.book.retainedCuts) throw Error(JSON.stringify(samples));
    // Frozen clock, same camera. Remove only the retained records, then restore.
    c.data[mark] = 0;
    c.skeleton.boneTexture.needsUpdate = true;
    save('muted');
    c.data[mark] = count;
    c.skeleton.boneTexture.needsUpdate = true;
    save('returned');
    c.setLod(2, true);
    save('far');
    c.setLod(0, true);
    const state = c.snapshot();
    c.reset();
    if (c.book.retainedCuts || c.data[mark]) throw Error('Retained cuts leaked on release');
    c.restore(state);
    c.setLod(0, true);
    c.root.updateMatrixWorld(true);
    if (c.book.retainedCuts !== 1) throw Error('Lost opening on restore');
    save('restored');
    return { samples, images };
  });
  for (const [name, data] of images) writeFileSync(join(outDir, name + '.png'), Buffer.from(data, 'base64'));
  writeFileSync(join(outDir, 'history.json'), JSON.stringify(samples, null, 2));
  return samples;
}
