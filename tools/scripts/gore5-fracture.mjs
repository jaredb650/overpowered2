// Use tools/shot.mjs against a private Test Range URL, 800 x 600, --shots 0.
// Repeat the same bind-space measurements without combat rolls. This also
// runs against a built bundle, using no source-only module imports.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function before(page) {
  await page.addInitScript(() => {
    let seed = 91;
    Math.random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
}

export default async function sample(page, { outDir }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  const output = await page.evaluate(() => {
    const { ctx, game } = window.__op2, lab = window.__lab;
    const V = ctx.player.eye.constructor, render = ctx.render, camera = render.camera;
    const tick = ctx.time.tick.bind(ctx.time), frame = game.frame.bind(game);
    game.frame = ctx.time.tick = () => {};
    const step = () => { tick(1 / 60); frame(true); };
    lab.settings.overlay = lab.settings.progression = render.dynamicResolution.enabled = false;
    ctx.player.modifiers.invulnerable = true;
    ctx.enemies.reset();
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    for (let i = 0; i < 34; i++) step();
    const enemy = lab.spawner.place('trooper', new V(0, 0, 5.95), 'off');
    enemy.yaw = 0;
    for (let i = 0; i < 24; i++) step();
    const c = enemy.char, results = [];
    c.setLod(0, true);
    c.root.updateMatrixWorld(true);
    render.viewScene.visible = false;
    const sites = [
      ['thigh', 11, 8, new V(0.088, 0.5912, 0.07879042), new V(-0.1218499, -0.2088948, 0.9703172)],
      ['rib', 2, 1, new V(-0.072, 1.2756, 0.13985953), new V(-0.156491, -0.197903, 0.967649)],
    ];
    for (const [name, bone, mask, point, normal] of sites) {
      const joint = c.bones[bone];
      normal.normalize();
      const focus = joint.localToWorld(point.clone().sub(c.a.bindPositions[bone]));
      const front = normal.clone().transformDirection(joint.matrixWorld);
      camera.position.copy(focus).addScaledVector(front, 0.38);
      camera.lookAt(focus);
      camera.fov = 31;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      for (let n = 1; n <= 8; n++) {
        c.wound({ kind: 0, bone, point, dir: normal.clone().negate(), radius: 0.0125, depth: 0.05,
          ragged: 0.4, surface: { point, normal, part: -1, mask } });
        if (n < 5) continue;
        c.skeletonDirty = true;
        render.render();
        const patch = c.inside.getObjectByName('torn-surface').geometry;
        const { aTint, aFibre } = patch.attributes;
        const cell = c.book.cells.find(s => s.bone === bone);
        // Part.bone is 2. Trace connected triangles so a visible gap cannot
        // be mistaken for a severed bridge merely from a change of colour.
        const own = j => (aTint.getW(j) & 7) === 2 && aFibre.getZ(j) === cell.slot;
        let ends = 0, vertices = 0, components = 0, faces = 0;
        const parent = new Map();
        function root(j) {
          while (parent.has(j)) j = parent.get(j);
          return j;
        }
        for (let j = 0; j < aTint.count; j++) {
          if (!own(j)) continue;
          vertices++;
          components++;
          if (aFibre.getX(j) === 0) ends++;
        }
        const ix = patch.index.array;
        for (let j = 0; j < ix.length; j += 3) {
          if (!own(ix[j])) continue;
          faces++;
          const first = root(ix[j]);
          for (const other of [ix[j + 1], ix[j + 2]]) {
            const next = root(other);
            if (next === first) continue;
            parent.set(next, first);
            components--;
          }
        }
        const gl = render.renderer.getContext().getError();
        if (gl) throw Error('WebGL error ' + gl);
        const image = render.renderer.domElement.toDataURL('image/webp', 0.96).split(',')[1];
        results.push({ name: name + '-' + n, gl, draws: render.renderer.info.render.calls,
          triangles: render.renderer.info.render.triangles,
          interiorIndices: c.inside.geometry.index.count, hits: cell.hits, fraction: cell.fracture,
          vertices, ends, components, faces, image });
      }
    }
    return results;
  });
  return output.map(({ image, ...info }) => {
    writeFileSync(join(outDir, info.name + '.webp'), Buffer.from(image, 'base64'));
    return info;
  });
}
