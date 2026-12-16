// Measured surface samples on the range Trooper. Run through tools/shot on /?map=range&gore3=1
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function before(page) {
  await page.addInitScript(() => {
    let seed = 122;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  });
}

export default async function compare(page, { outDir }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  const captures = await page.evaluate(async () => {
    const { ctx, game } = window.__op2, lab = window.__lab, render = ctx.render;
    const camera = render.camera, V = ctx.player.eye.constructor, result = [];
    const tick = ctx.time.tick.bind(ctx.time), frame = game.frame.bind(game);
    game.frame = ctx.time.tick = () => {};
    const step = () => { tick(1 / 60); frame(true); };
    lab.settings.overlay = lab.settings.progression = render.dynamicResolution.enabled = false;
    ctx.player.modifiers.invulnerable = true;
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    for (let i = 0; i < 50; i++) step();
    for (const gap of [1, 30]) {
      ctx.enemies.reset();
      lab.spawner.clearBodies();
      const actor = lab.spawner.place('trooper', new V(0, 0, 5.15), 'off');
      actor.yaw = 0;
      const ch = actor.char, bone = ch.bones[2];
      const centre = new V(0.092935, 1.42626, 0.15569);
      const local = centre.clone().sub(ch.a.bindPositions[2]);
      function contact(right) {
        const point = right ? new V(0.1084, 1.4282, 0.1541) : new V(0.07747, 1.42432, 0.15728);
        const normal = (right ? new V(0.193, 0.443, 0.876) : new V(-0.016, 0.207, 0.978)).normalize();
        ch.wound({ kind: 0, bone: 2, point, dir: normal.clone().negate(), radius: 0.0125, depth: 0.05, ragged: 0.4,
          surface: { point, normal, part: -1, mask: 1 } });
      }
      function capture(i) {
        const target = bone.localToWorld(local.clone());
        const position = camera.position.clone(), rotation = camera.quaternion.clone(), fov = camera.fov;
        camera.position.copy(target).add(new V(0.017, 0.057, 0.207));
        camera.lookAt(target);
        camera.fov = 34;
        camera.updateProjectionMatrix();
        render.viewScene.visible = false;
        const patch = ch.inside?.children.find(o => o.name === 'torn-surface');
        render.render();
        const image = render.renderer.domElement.toDataURL('image/webp', 0.97).split(',')[1];
        const gl = render.renderer.getContext().getError();
        const cells = ch.book.cells.map(c => [c.tear, c.hits, c.breaks, c.radius]);
        result.push({ name: (gap === 1 ? 'fast' : 'rest') + String(i).padStart(2, '0'),
          time: ch.a.time.elapsed, triangles: patch?.geometry.index.count / 3 || 0, gl, cells, image });
        camera.position.copy(position);
        camera.quaternion.copy(rotation);
        camera.fov = fov;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        render.viewScene.visible = true;
      }
      for (let i = -60; i <= 33; i++) {
        if (i === -gap) contact(false);
        if (i === 0) contact(true);
        if (i === 15) contact(false);
        step();
        if ([0, 4, 14, 15, 18, 33].includes(i)) capture(i);
      }
    }
    return result;
  });
  return captures.map(({ image, ...info }) => {
    if (info.gl) throw Error(JSON.stringify(info));
    writeFileSync(join(outDir, info.name + '.webp'), Buffer.from(image, 'base64'));
    return info;
  });
}
