// What the layer under the skin costs (gore overhaul 2, stage 1), in the real game on the Test Range: 10 bodies on
// screen at 3 to 8 m, frozen, timed round-robin with a GPU sync at each end (the method of wound-bench.mjs), so load
// from other programs hits every case alike. Every figure is ms per whole frame; draws and triangles are whole frames too.
//
//   node tools/shot.mjs --port <yours> --url "/?map=range" --dpr 2 --w 1440 --h 900 --wait 500 --timeout 200 --quiet \
//     --script tools/scripts/underskin-bench.mjs --out tools/out/<you>/bench.png
//
// Env: UB_N frames per round (6), UB_ROUNDS (10), UB_TYPE archetype (trooper), UB_BODIES (10).
// Phases, each measured against the same frame with the bodies hidden: whole; opened (a stripped calf, a stripped
// bicep, an opened chest and a bored thigh on every body); the same at the next level of detail; burnt open on top.
const N = Number(process.env.UB_N ?? 6);
const ROUNDS = Number(process.env.UB_ROUNDS ?? 10);
const TYPE = process.env.UB_TYPE ?? 'trooper';
const BODIES = Number(process.env.UB_BODIES ?? 10);

function install({ n, rounds, type, count }) {
  const { ctx, game } = window.__op2;
  const lab = window.__lab;
  const r = ctx.render;
  const gl = r.renderer.getContext();
  r.dynamicResolution.enabled = false;
  const V = ctx.player.position.constructor;
  // gl.finish() in Chrome is only a flush: a read from a framebuffer of its own is what really waits.
  const fbo = gl.createFramebuffer();
  const tex = gl.createTexture();
  const prevTex = gl.getParameter(gl.TEXTURE_BINDING_2D);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindTexture(gl.TEXTURE_2D, prevTex);
  const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
  const px = new Uint8Array(4);
  const sync = () => {
    const f = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    const mask = gl.getParameter(gl.COLOR_WRITEMASK);
    const scissor = gl.isEnabled(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.colorMask(true, true, true, true);
    if (scissor) gl.disable(gl.SCISSOR_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    if (scissor) gl.enable(gl.SCISSOR_TEST);
    gl.colorMask(mask[0], mask[1], mask[2], mask[3]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  };
  const raf = k => new Promise(res => {
    const step = () => (--k <= 0 ? res() : requestAnimationFrame(step));
    requestAnimationFrame(step);
  });
  const frameCost = frames => {
    sync();
    const t0 = performance.now();
    for (let i = 0; i < frames; i++) r.render();
    sync();
    return (performance.now() - t0) / frames;
  };
  const stat = a => {
    const s = [...a].sort((x, y) => x - y);
    return { best: +s[0].toFixed(2), median: +s[s.length >> 1].toFixed(2) };
  };
  const bodies = [];
  const B = { chest: 2, upperArmR: 8, foreArmR: 9, thighR: 14, shinR: 15, footR: 16 };
  const setup = async () => {
    ctx.player.teleport(new V(0, 0.1, 16), 0);
    ctx.player.pitch = -0.05;
    for (let i = 0; i < count; i++) {
      const row = Math.floor(i / 5);
      const e = lab.spawner.place(type, new V((i % 5 - 2) * 1.5 + row * 0.35, 0, 12.5 - row * 2.6), 'off');
      if (e) bodies.push(e);
    }
    await raf(60);
    game.frame = () => {};
    await raf(3);
    return { bodies: bodies.length, interior: bodies[0]?.char.a.interior?.index.count / 3, interiorFar: (bodies[0]?.char.a.interiorFar?.index.count ?? 0) / 3, skin: bodies[0]?.char.a.model.lods.map(g => g.index.count / 3) };
  };
  const mid = (e, a, b) => e.char.bones[a].getWorldPosition(new V()).lerp(e.char.bones[b].getWorldPosition(new V()), 0.5);
  const open = () => {
    const toMe = new V();
    for (const e of bodies) {
      const c = e.char;
      if (!c.stripLimb) return false;
      toMe.copy(ctx.player.position).sub(e.position).setY(0).normalize();
      c.stripLimb(B.shinR, mid(e, B.shinR, B.footR), 0.085);
      c.stripLimb(B.upperArmR, mid(e, B.upperArmR, B.foreArmR), 0.07);
      c.openPatch(B.chest, c.bones[B.chest].localToWorld(new V(0.07, 0.1, 0)).addScaledVector(toMe, 0.1), 0.095, 0.8);
      c.boreThrough(B.thighR, mid(e, B.thighR, B.shinR).addScaledVector(toMe, 0.1), toMe.clone().negate(), 0.04);
    }
    return bodies[0].char.openings;
  };
  const burn = amount => {
    for (const e of bodies) {
      const c = e.char;
      c.setBurnOrigin(B.chest, c.bones[B.chest].localToWorld(new V(0, 0.1, 0.12)));
      c.setBurn(1);
      c.setBurnThrough(0.75);
      c.setEmber(0);
      c.setBurnOpen?.(amount);
    }
  };
  const lod = level => { for (const e of bodies) e.char.setLod(level, true); };
  const measure = name => {
    const hide = { on() { for (const e of bodies) e.char.root.visible = false; }, off() { for (const e of bodies) e.char.root.visible = true; } };
    const cases = [{ name: 'empty', ...hide }, { name }];
    const out = { empty: [], [name]: [] };
    for (const c of cases) { c.on?.(); frameCost(2); c.off?.(); }
    for (let k = 0; k < rounds; k++) {
      for (const c of cases) {
        c.on?.();
        frameCost(1);
        out[c.name].push(frameCost(n));
        c.off?.();
      }
    }
    r.render();
    const draws = r.drawCalls(), tris = r.triangles();
    hide.on(); r.render();
    const draws0 = r.drawCalls(), tris0 = r.triangles();
    hide.off();
    const a = stat(out.empty), b = stat(out[name]);
    return { ms: +(b.best - a.best).toFixed(2), msMedian: +(b.median - a.median).toFixed(2), frame: b.best, empty: a.best, draws: draws - draws0, tris: tris - tris0 };
  };
  window.__ub = { setup, open, burn, lod, measure };
}

export default async function bench(page, h) {
  for (let i = 0; i < 400; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  await page.evaluate(install, { n: N, rounds: ROUNDS, type: TYPE, count: BODIES });
  const out = { setup: await page.evaluate(() => window.__ub.setup()) };
  out.whole = await page.evaluate(() => window.__ub.measure('whole'));
  out.openings = await page.evaluate(() => window.__ub.open());
  await page.evaluate(() => window.__ub.measure('warm'));
  out.opened = await page.evaluate(() => window.__ub.measure('opened'));
  await h.shot('opened');
  await page.evaluate(() => window.__ub.lod(1));
  out.openedNextLevel = await page.evaluate(() => window.__ub.measure('opened, next level'));
  await page.evaluate(() => window.__ub.lod(2));
  out.openedFar = await page.evaluate(() => window.__ub.measure('opened, far level'));
  await page.evaluate(() => window.__ub.lod(0));
  await page.evaluate(() => window.__ub.burn(0.6));
  await page.evaluate(() => window.__ub.measure('warm'));
  out.burntOpen = await page.evaluate(() => window.__ub.measure('opened and burnt open'));
  await h.shot('burnt');
  await page.evaluate(() => window.__ub.lod(1));
  out.burntOpenNextLevel = await page.evaluate(() => window.__ub.measure('burnt open, next level'));
  return out;
}
