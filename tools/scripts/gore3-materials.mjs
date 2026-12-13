// Run via tools/shot.mjs against a private /?map=range page, 1280 x 800.
// Both draws share the same clock, pose, contacts and lighting.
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
    let actor, follow;
    ctx.events.on('enemy:hit', ({ enemy, damage }) => {
      if (enemy !== actor || follow) return;
      const bone = actor.char.bones[damage.bone];
      follow = { bone, local: bone.worldToLocal(damage.point.clone()) };
    });

    function capture(name, distance) {
      if (!follow) throw Error('No range contact for ' + name);
      const target = follow.bone.localToWorld(follow.local.clone());
      const position = camera.position.clone(), rotation = camera.quaternion.clone(), fov = camera.fov;
      camera.position.copy(target).add(new V(0, 0.12, distance));
      camera.lookAt(target);
      camera.fov = 34;
      camera.updateProjectionMatrix();
      render.viewScene.visible = false;
      const ch = actor.char, book = ch.book, patch = ch.inside?.children.find(o => o.name === 'torn-surface');
      const offsets = Array.from({ length: book.count }, (_, i) => book.first + i * 12 + 11);
      const codes = offsets.map(o => book.texels[o]);
      // Hide the fitted geometry and clear only its two stage bits for the baseline.
      for (const on of [false, true]) {
        if (patch) patch.visible = on;
        offsets.forEach((o, i) => { book.texels[o] = codes[i] - (on ? 0 : (codes[i] >> 11) << 11); });
        ch.skeletonDirty = true;
        render.render();
        const image = render.renderer.domElement.toDataURL('image/webp', 0.96).split(',')[1];
        const gl = render.renderer.getContext().getError();
        result.push({ name: name + (on ? '-on' : '-off'), count: book.count, triangles: on && patch ? patch.geometry.index.count / 3 : 0, gl, image });
      }
      camera.position.copy(position);
      camera.quaternion.copy(rotation);
      camera.fov = fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      render.viewScene.visible = true;
    }

    for (const sleeve of [false, true]) {
      follow = null;
      ctx.enemies.reset();
      lab.spawner.clearBodies();
      ctx.player.teleport(new V(0, 0.1, 9), 0);
      ctx.weapons.give('smg');
      ctx.weapons.switchTo('smg');
      ctx.weapons.refillMagazines();
      for (let i = 0; i < 50; i++) step();
      const at = new V(0, 0, 9 - (sleeve ? 4.4 : 3.85));
      actor = lab.spawner.place('trooper', at.clone(), 'off');
      actor.yaw = sleeve ? 1.5 : 0;
      actor.health = actor.maxHealth = 3000;
      for (const key of actor.limbHp.keys()) actor.limbHp.set(key, 1e6);
      for (let i = 0; i < 30; i++) step();
      const d = at.setY(sleeve ? 1.25 : 1.31).sub(ctx.player.eye);
      ctx.player.yaw = Math.atan2(-d.x, -d.z);
      ctx.player.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      for (let i = 0; i < 28; i++) step();
      for (let i = 0; i <= (sleeve ? 22 : 32); i++) {
        if (i === 0 || i === (sleeve ? 12 : 1)) ctx.input.simulate('fire', i === 0);
        step();
        if (sleeve) {
          if (i === 22) capture('sleeve', 0.52);
          continue;
        }
        // After the first shot, replay two previously measured chest contacts to
        // isolate progressive damage from movement, spread and changing reactions.
        if ([12, 18, 24, 30].includes(i)) {
          const right = i % 12 === 0;
          const point = right ? new V(0.1084, 1.4282, 0.1541) : new V(0.07747, 1.42432, 0.15728);
          const normal = (right ? new V(0.193, 0.443, 0.876) : new V(-0.016, 0.207, 0.978)).normalize();
          actor.char.wound({ kind: 0, bone: 2, point, dir: normal.clone().negate(), radius: 0.0125,
            depth: 0.05, ragged: 0.4, surface: { point, normal, part: -1, mask: 1 } });
        }
        if ([11, 14, 20, 32].includes(i)) capture('chest-' + actor.char.book.count, 0.47);
      }
    }
    return result;
  });
  return captures.map(({ image, ...info }) => {
    writeFileSync(join(outDir, info.name + '.webp'), Buffer.from(image, 'base64'));
    return info;
  });
}
