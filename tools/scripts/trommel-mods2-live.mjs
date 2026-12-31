// The Trommel's newer mods fired in the real game, on the Test Range: rounds a second, burning rounds, frame times, and a
// picture in mid-burst for each fit.
//   node tools/shot.mjs --port <yours> --url "/?map=range" --script tools/scripts/trommel-mods2-live.mjs --wait 500 \
//     --timeout 300 --dpr 2 --w 1440 --h 900 --out tools/out/trommel2/live.png
const FITS = {
  stock: [], tracer: ['trommelTracer'], gear: ['trommelGear'], twin: ['trommelTwin'], 'twin-tracer': ['trommelTwin', 'trommelTracer'],
  spider: ['trommelSight', 'trommelTracer'], holo: ['trommelHolo', 'trommelTracer'], 'twin-holo': ['trommelTwin', 'trommelHolo', 'trommelTracer', 'trommelGear'],
  all: ['trommelTwin', 'trommelTracer', 'trommelGear', 'trommelMotor', 'trommel12', 'trommelPack', 'trommelHolo'],
};
export default async function live(page, h) {
  for (let i = 0; i < 180; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(500);
  }
  await page.mouse.click(400, 500);
  await h.sleep(800);
  const out = {};
  const only = (process.env.TL_ONLY ?? '').split(',').filter(Boolean);
  for (const [name, mods] of Object.entries(FITS)) {
    if (only.length && !only.includes(name)) continue;
    await page.evaluate(async list => {
      const { ctx } = window.__op2;
      const w = ctx.weapons;
      window.__lab.draw('buzzsaw');
      for (const m of [...w.fitted]) if (m.startsWith('trommel')) w.fitMod(m, false);
      for (const m of list) { w.grantMod(m); w.fitMod(m, true); }
      w.aimHold = true;
      const a = w.ammo('buzzsaw');
      a.mag = w.packFed ? 0 : a.magSize; a.reserve = a.maxReserve;
      const c = window.__count = { fired: 0, burning: 0, frames: [] };
      if (!window.__wrapped) {
        window.__wrapped = true;
        ctx.events.on('weapon:fired', () => window.__count.fired++);
        const t = ctx.fx.tracer.bind(ctx.fx);
        ctx.fx.tracer = (from, to, kind) => { if (kind === 'trommelTracer') window.__count.burning++; return t(from, to, kind); };
        let last = performance.now();
        const meter = now => { window.__count.frames.push(now - last); last = now; requestAnimationFrame(meter); };
        requestAnimationFrame(meter);
      }
      void c;
    }, mods);
    await h.sleep(900);
    const aim = mods.includes('trommelHolo');
    if (aim) await page.evaluate(() => window.__op2.ctx.input.simulate('aim', true));
    await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
    await h.sleep(1000);
    await page.evaluate(() => Object.assign(window.__count, { fired: 0, burning: 0, frames: [], at: performance.now() }));
    await h.sleep(1500);
    out[name] = await page.evaluate(() => {
      const c = window.__count, s = (performance.now() - c.at) / 1000, f = [...c.frames].sort((a, b) => a - b);
      return { perSecond: +(c.fired / s).toFixed(1), burning: c.burning, fired: c.fired, p50: +f[f.length >> 1].toFixed(1), p95: +f[Math.floor(f.length * 0.95)].toFixed(1) };
    });
    for (let i = 0; i < 4; i++) { await h.shot(`${name}-${i}`); await h.sleep(30); }
    await page.evaluate(() => { const i = window.__op2.ctx.input; i.simulate('fire', false); i.simulate('aim', false); });
    await h.sleep(1500);
  }
  return out;
}
