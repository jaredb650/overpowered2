// Measured Test Range contacts. Default: same pose through ignition and cooling.
// Studio sheets: &heatMotion=1 for ordinary fire in play, &heatStudy=1 for a
// fixed pose with the live fire clock and the surrounding particles hidden.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function before(page) {
  await page.addInitScript(() => {
    let seed = 122;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
}

export default async function heat(page, { outDir, sleep }) {
  for (let n = 0; !await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing'); n++) {
    if (n >= 300) throw Error('Range failed to start at ' + await page.evaluate(() => window.__op2?.game.state));
    await page.waitForTimeout(60);
    await sleep(64);
  }
  const data = await page.evaluate(async () => {
    const { ctx, game } = window.__op2, lab = window.__lab, r = ctx.render;
    const V = ctx.player.eye.constructor, cam = r.camera, gl = r.renderer.getContext();
    const tick = ctx.time.tick.bind(ctx.time), frame = game.frame.bind(game);
    const step = () => { tick(1 / 60); frame(true); };
    game.frame = ctx.time.tick = () => {};
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    ctx.time.elapsed = ctx.time.playerElapsed = ctx.time.realElapsed = 1;
    ctx.time.frame = 60;
    ctx.player.modifiers.invulnerable = true;
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    ctx.enemies.reset();
    for (let i = 0; i < 42; i++) step();
    const params = new URLSearchParams(location.search), motion = params.has('heatMotion');
    let seed = 918;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    if (motion) ctx.player.pitch = -0.18;
    const actor = lab.spawner.place('trooper', new V(0, 0, motion ? 7.53 : 5.15), 'off');
    actor.yaw = 0;
    const ch = actor.char, bone = ch.bones[2];
    const a = new V(0.07747, 1.42432, 0.15728), b = new V(0.1084, 1.4282, 0.1541);
    const centre = a.clone().lerp(b, 0.5).sub(ch.a.bindPositions[2]);
    for (let i = -40; i <= 38; i++) {
      if ([-16, -1, 0, 15].includes(i)) {
        const point = i === 0 ? b : a;
        const normal = (point === b ? new V(0.193, 0.443, 0.876) : new V(-0.016, 0.207, 0.978)).normalize();
        ch.wound({ kind: 0, bone: 2, point, dir: normal.clone().negate(), radius: 0.0125, depth: 0.05, ragged: 0.4,
          surface: { point, normal, part: -1, mask: 1 } });
      }
      step();
    }
    const patch = ch.inside?.children.find(o => o.name === 'torn-surface');
    if (!patch?.visible) throw Error('Missing fitted material');
    const { aTint, aIn, aFibre } = patch.geometry.attributes;
    const layers = {}, cells = () => ch.book.cells.map(c => [c.hits, c.tear, c.breaks, c.muscle, c.radius]);
    for (let i = 0; i < aTint.count; i++) {
      const layer = aTint.getW(i) >> 3;
      layers[layer] = (layers[layer] ?? 0) + 1;
    }
    const state = { cells: cells(), layers, triangles: patch.geometry.index.count / 3,
      offsets: aIn !== aFibre ? aIn.array.byteLength : 0, gl: gl.getError(), images: [] };
    const target = bone.localToWorld(centre);
    ch.setBurnOrigin(2, target);
    if (motion) {
      const hint = document.querySelector('.lab-hint');
      if (hint) hint.style.visibility = 'hidden';
      ctx.enemies.afflict(actor, 'burn', 8);
      game.frame = step;
      step();
      return { ...state, burning: actor.burning, burn: ch.burn, gl: gl.getError() };
    }
    cam.position.copy(target).add(new V(0.017, 0.057, 0.22));
    cam.lookAt(target);
    cam.fov = 34;
    cam.updateProjectionMatrix();
    r.viewScene.visible = false;
    if (params.has('heatStudy')) {
      const canvas = r.renderer.domElement;
      for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
      for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
      ctx.enemies.afflict(actor, 'burn', 8);
      game.frame = () => {
        tick(1 / 60);
        ctx.enemies.updateBurn(actor, ctx.time.dt, ch);
        ctx.gore.fire.update(ctx.time.dt);
        ctx.fx.clear();
        r.render();
      };
      game.frame();
      return { ...state, burning: actor.burning, burn: ch.burn, gl: gl.getError() };
    }
    // A second pass on the same pose measures just the two shader changes.
    // The URL control separately removes the packed contraction data.
    const materials = [ch.mesh.material, patch.material];
    const check = params.has('heatProof') && materials.every(m => m.defines.OP2_TEAR_HEAT);
    const draw = () => {
      r.render();
      const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
      gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels;
    };
    const changed = (a, b) => {
      let n = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 5) n++;
      }
      return n;
    };
    // Allow temporal history to settle after moving to the close camera.
    for (let i = 0; i < 4; i++) r.render();
    let hot;
    for (const [name, burn, ember, open = 0, through = 0] of [
      ['raw', 0, 0], ['catch', 0.19, 1], ['dry', 0.24, 1], ['curl', 0.29, 1], ['split', 0.34, 1],
      ['coal', 0.4, 1], ['fade', 0.4, 0.28], ['cool', 0.4, 0], ['relit', 0.4, 1],
      ['part', 0.46, 1], ['ash', 0.52, 0, 0.08, 0.1], ['gone', 1, 0, 0.94, 0.75],
    ]) {
      ch.setBurn(burn);
      ch.setBurnOpen(open);
      ch.setBurnThrough(through);
      ch.setEmber(ember);
      const pixels = draw();
      const url = r.renderer.domElement.toDataURL('image/webp', 0.97);
      const result = { name, burn, ember, open, through, bytes: url.split(',')[1] };
      if (name === 'coal') hot = pixels;
      else if (burn === 0.4) result.fromHot = changed(pixels, hot);
      if (check) {
        result.repeat = changed(pixels, draw());
        if (name === 'curl' && aIn !== aFibre) {
          // Isolate the vertex motion from the new surface finish.
          const pull = aIn.array.slice();
          aIn.array.fill(0);
          aIn.needsUpdate = true;
          result.withoutPull = changed(pixels, draw());
          aIn.array.set(pull);
          aIn.needsUpdate = true;
        }
        for (const m of materials) { delete m.defines.OP2_TEAR_HEAT; m.needsUpdate = true; }
        result.fromPrevious = changed(pixels, draw());
        for (const m of materials) { m.defines.OP2_TEAR_HEAT = 1; m.needsUpdate = true; }
      }
      state.images.push({ ...result, gl: gl.getError() });
      if (check && name === 'cool') {
        const snap = ch.snapshot(), other = ctx.characters.spawn('trooper');
        other.restore(snap);
        other.setLod(0, true);
        const restored = other.root.getObjectByName('torn-surface')?.geometry.attributes.aIn.array;
        if (restored?.length !== aIn.array.length || !restored.every((v, i) => v === aIn.array[i])) {
          throw Error('Contraction offsets did not survive restoration');
        }
        state.restored = { offsets: restored.byteLength, burn: other.burn, cells: other.book.cells.length };
        other.release();
      }
    }
    if (JSON.stringify(state.cells) !== JSON.stringify(cells())) throw Error('The fitted sites changed');
    if (gl.isContextLost()) throw Error('Lost WebGL');
    return state;
  });
  if (data.gl || data.images.some(f => f.gl)) throw Error('WebGL error');
  for (const image of data.images) {
    writeFileSync(join(outDir, image.name + '.webp'), Buffer.from(image.bytes, 'base64'));
    delete image.bytes;
  }
  return data;
}
