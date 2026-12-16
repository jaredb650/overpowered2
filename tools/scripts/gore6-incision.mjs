// Game-range sweep, reverse pass, later impact and cross-cut in material space.
// Preserves the rendered contact sizes. Run with tools/shot.mjs.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function before(page) {
  await page.addInitScript(() => {
    let seed = 221;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
}

export default async function incision(page, { outDir }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  const { samples, images } = await page.evaluate(async ({ all, pair, rigid, angle, orbit, cross, spread }) => {
    const { EXTRA_VOLUME, EXTRA_DRAW, EXTRA_STRATA: strata } = await import('/src/characters/anatomy/glsl.ts');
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
    const stroke = (angle, reverse = false, dx = 0, dy = 0, length = 0.161, radius = 0.024) => {
      const point = place(new V(dx, 1.369 + dy, 0.128));
      const along = travel(new V(Math.cos(angle), Math.sin(angle), 0)).multiplyScalar(reverse ? -1 : 1);
      c.wound({ kind: 3, bone: 2, family: 5, point, dir: travel(new V(0, 0, -1)), radius, depth: 0.088,
        ragged: 0.13, along, length });
    };
    for (let i = 0; i < 246; i++) {
      ctx.time.elapsed = start + i / 120;
      if (orbit) {
        const u = i / 245, yaw = 0.43 * Math.sin(Math.PI * (u - 0.54));
        const distance = 0.55 - 0.116 * Math.sin(Math.PI * u);
        camera.position.copy(target).addScaledVector(axis, distance * Math.cos(yaw)).addScaledVector(side, Math.sin(yaw) * distance);
        camera.position.y += 0.11 * Math.cos(u * Math.PI);
        camera.lookAt(target);
        camera.updateMatrixWorld();
      }
      if (spread) {
        if ([9, 47, 195].includes(i)) stroke(0.32, i === 47, -0.008, 0.008, 0.158, 0.019);
        if (i === 84) stroke(-0.82, false, -0.057, 0.025, 0.112, 0.021);
        if (i === 129) stroke(-1.08, true, 0.071, -0.035, 0.095, 0.016);
      } else if (cross) {
        if ([5, 18, 28].includes(i)) stroke(angle, i === 18);
        if ([55, 64, 75].includes(i)) stroke(-0.86);
        if ([89, 96, 111].includes(i)) stroke(1.16);
        if ([116, 124, 132].includes(i)) stroke(-0.36);
        if (i === 145) stroke(angle);
      } else if (i === 12 || i === 51 || i === 94) stroke(angle, i === 51);
      if (i === 150 || i === 164) {
        const point = new V(0.016, 1.424, 0.15392), normal = new V(-0.04207, 0.08561, 0.99544).normalize();
        c.wound({ kind: 0, bone: 2, family: 2, point, dir: normal.clone().negate(), radius: 0.0125, depth: 0.05,
          ragged: 0.4, surface: { point, normal, part: -1, mask: 1 } });
      }
      if (i === 190 && !spread) stroke(-0.83);
      r.render();
      const bulk = c.book.bulk, grid = bulk?.active.find(s => !s.region);
      const section = c.book.materialCuts?.sections[0], shape = bulk?.shapes[0];
      const info = r.renderer.info.render;
      let peak = 0;
      if (grid) for (let n = 0; n < grid.u.length; n += 4) peak = Math.max(peak, Math.hypot(grid.u[n], grid.u[n + 1], grid.u[n + 2]));
      const fields = section ? { links: section.edge.filter(Boolean).length, severed: section.edge.filter(v => v === 255).length,
        split: section.plane?.filter(Boolean).length ?? 0, pressure: section.pressure.filter(Boolean).length } : {};
      const spans = c.root.getObjectByName('torn-surface');
      const kerfs = spans?.geometry.userData.kerfs ?? 0;
      const multi = [];
      if (cross && section?.junction && shape && grid) {
        const base = c.extras + EXTRA_VOLUME * 4, nodes = base + 4 * (1 + shape.y);
        section.junction.forEach((more, j) => {
          if (!more || !grid.u[4 * j + 3]) return;
          const addr = nodes + j * 4 + 3;
          const tag = c.data[addr], at = base - tag * 4096;
          const expected = [section.plane[j], ...more];
          if (!(tag > -1 && tag < 0 && at >= c.extras + EXTRA_DRAW * 4 &&
              expected.every((x, k) => Math.abs(c.data[at + k]) === x))) throw Error('Crossing upload mismatch');
          multi.push({ addr, tag, last: more.at(-1), j, planes: more.length + 1 });
        });
      }
      samples.push({ i, ...fields, ...(cross && { multi }), kerfs, retraced: c.book.retraced,
        peakMm: +(peak * 1000).toFixed(4), count: c.book.count, lines: c.book.incisions?.length,
        strips: spans?.geometry.index.count / 3 || 0, hits: c.book.cells.map(c => c.hits), splits: c.book.cells.map(c => c.breaks),
        draws: info.calls, tris: info.triangles });
      if (all || [0, 12, 14, 17, 23, 48, 52, 59, 68, 94, 98, 112, 145, 152, 157, 164, 170, 190, 193, 198, 226, 245].includes(i)) {
        const take = prefix => images.push([i, r.renderer.domElement.toDataURL(pair ? 'image/png' : 'image/webp', 0.97).split(',')[1], prefix]);
        if (pair) r.render();
        take('');
        if (pair && cross && multi.length) {
          for (const pass of ['last-', 'restored-']) {
            for (const m of multi) c.data[m.addr] = pass === 'last-' ? -m.last : m.tag;
            c.skeleton.boneTexture.needsUpdate = true;
            r.render();
            take(pass);
          }
        }
        if (pair && !cross && rigid && kerfs && i < 150) {
          // Only the new interior walls and their matching removal are
          // switched off. Keep the other material and the clock still.
          const g = spans.geometry, t = g.attributes.aTint, index = g.index.array;
          const at = c.extras + (strata + c.book.incisions[0].slot) * 4 + 1;
          const signed = c.data[at];
          const limit = index.findIndex(v => t.getW(v) === (2 | 13 << 3));
          if (!(signed < 0 && limit > 0)) throw Error('Missing hard section');
          for (const name of ['unlined-', 'intact-', 'restored-']) {
            c.data[at] = name === 'intact-' ? 0 : signed;
            g.setDrawRange(0, name === 'restored-' ? Infinity : limit);
            c.skeleton.boneTexture.needsUpdate = true;
            r.render();
            take(name);
          }
        }
        if (pair && !cross && !rigid && fields.split && grid && shape) {
          const base = bulk.first + 4 * (shape.offset + 1 + shape.y);
          const saved = bulk.data.slice(base, base + 4 * section.plane.length);
          for (const name of ['mixed-', 'restored-']) {
            for (let k = 0; k < section.plane.length; k++) if (section.plane[k]) {
              bulk.data[base + 4 * k + 3] = name === 'mixed-' ? 1 : saved[4 * k + 3];
            }
            c.skeleton.boneTexture.needsUpdate = true;
            r.render();
            take(name);
          }
        }
      }
      if (r.renderer.getContext().getError()) throw Error('WebGL error');
    }
    return { samples, images };
  }, { all: Boolean(process.env.INCISION_ALL), pair: Boolean(process.env.INCISION_PAIR),
    rigid: Boolean(process.env.INCISION_RIGID), angle: Number(process.env.INCISION_ANGLE ?? 0.12),
    cross: Boolean(process.env.INCISION_CROSS), orbit: Boolean(process.env.INCISION_ORBIT),
    spread: Boolean(process.env.INCISION_SPREAD) });
  for (const [i, data, prefix] of images) writeFileSync(join(outDir, prefix + String(i).padStart(3, '0') +
    (process.env.INCISION_PAIR ? '.png' : '.webp')), Buffer.from(data, 'base64'));
  writeFileSync(join(outDir, 'incision.json'), JSON.stringify(samples));
  if (process.env.INCISION_SPREAD) return { frames: images.length, events: [10, 52, 94, 152, 198].map(i => samples[i]),
    checks: [
      { ok: samples[52].lines === 1 && samples[94].lines === 2 && samples[198].lines === 3, label: 'distinct openings' },
      { ok: samples[52].retraced === 1 && samples[198].retraced === 3, label: 'retain the two covered strokes' },
      { ok: samples.every(v => Number.isFinite(v.peakMm)), label: 'finite response' },
      { ok: !samples.at(-1).peakMm, label: 'settled' },
    ] };
  if (process.env.INCISION_CROSS) return { frames: images.length, events: [55, 94, 112, 152, 245].map(i => samples[i]),
    checks: [
      { ok: samples.some(v => v.multi.some(c => c.planes >= 3)), label: 'intersecting planes' },
      { ok: samples.some(v => v.multi.length >= 2), label: 'independent cells' },
      { ok: samples.every(v => Number.isFinite(v.peakMm)), label: 'finite response' },
      { ok: !samples.at(-1).peakMm, label: 'settled' },
    ] };
  return { frames: images.length, events: [12,51,94,152,190].map(i => samples[i]), checks: [
    { ok: samples[12].lines === 1 && samples[190].lines === 2, label: 'fitted independent strokes' },
    { ok: samples.every(v => Number.isFinite(v.peakMm)), label: 'bounded' },
    { ok: !samples.at(-1).peakMm, label: 'settled' },
    ...process.env.INCISION_RIGID ? [{ ok: samples[12].kerfs === 1 && samples[94].kerfs === 4,
      label: 'the active fitted cut follows the latest sweep' }] : [],
  ] };
}
