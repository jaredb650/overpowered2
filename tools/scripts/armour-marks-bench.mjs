// What armour hit marks cost: 20 plated Troopers on the Test Range, idling (so every piece moves a little each frame and
// every mark on it is placed again), first with no marks, then with a full set on every plate and helmet. Real clock.
//
//   node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 --w 1440 --h 900 --timeout 300 --quiet \
//     --script tools/scripts/armour-marks-bench.mjs --out tools/out/<you>/bench.png
//
// Returns the game's CPU time a frame (median, 90th percentile), the decal pass's own share of it, and the frame interval,
// for each half. FRAMES sets how many frames each half measures (default 600).
export default async function (page, h) {
  await page.waitForFunction('!!window.__lab && window.__op2?.game?.state === "playing"', null, { timeout: 120000 });
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  const frames = Number(process.env.FRAMES ?? 600);
  const result = await page.evaluate(async frames => {
    const { ctx, game } = window.__op2;
    const { ARMOUR } = await import('/src/enemies/wounds/armour.ts');
    window.__lab.settings.overlay = false;
    window.__lab.changed();
    ctx.player.modifiers.invulnerable = true;
    const P = ctx.player;
    const f = P.forward;
    const men = [];
    for (let i = 0; i < 20; i++) {
      const at = P.position.clone();
      const row = Math.floor(i / 5), col = i % 5;
      at.x += f.x * (5 + row * 2) + f.z * (col - 2) * 1.6;
      at.z += f.z * (5 + row * 2) - f.x * (col - 2) * 1.6;
      const e = window.__lab.spawner.place('trooper', at, 'off');
      if (!e) continue;
      ctx.enemies.fitPlates(e, ARMOUR.rifle);
      e.health = 1e6;
      men.push(e);
    }
    const decals = ctx.render.decals;
    const update = decals.update.bind(decals);
    let decalMs = 0;
    decals.update = (...a) => {
      const t = performance.now();
      update(...a);
      decalMs += performance.now() - t;
    };
    const measure = () => new Promise(res => {
      const cpu = [], gap = [], dec = [];
      let last = performance.now(), n = 0;
      const tick = () => {
        const now = performance.now();
        if (n > 30) {
          cpu.push(game.cpuMs);
          gap.push(now - last);
          dec.push(decalMs);
        }
        decalMs = 0;
        last = now;
        if (++n < frames + 30) requestAnimationFrame(tick);
        else {
          const q = (a, p) => [...a].sort((x, y) => x - y)[Math.floor(a.length * p)];
          res({ cpuMedian: q(cpu, 0.5), cpuP90: q(cpu, 0.9), decalMedian: q(dec, 0.5), decalP90: q(dec, 0.9), frameMedian: q(gap, 0.5) });
        }
      };
      requestAnimationFrame(tick);
    });
    const without = await measure();
    // A full set: every plate and helmet as many as a piece keeps, at points across its face.
    let laid = 0;
    const kinds = [0, 1, 2, 3];
    for (const e of men) {
      for (const p of e.plates) {
        const g = p.mesh.geometry;
        g.computeBoundingBox();
        const bb = g.boundingBox;
        for (let k = 0; k < 12; k++) {
          const pt = bb.getCenter(new P.position.constructor());
          pt.x += (Math.random() - 0.5) * (bb.max.x - bb.min.x) * 0.7;
          pt.y += (Math.random() - 0.5) * (bb.max.y - bb.min.y) * 0.7;
          pt.z = bb.max.z;
          decals.addArmourMark(p.mesh, e.char.bones[0], pt, new P.position.constructor(0, 0, 1), 0.07, kinds[k % 4]);
          laid++;
        }
      }
    }
    const withMarks = await measure();
    return { men: men.length, laid, without, withMarks };
  }, frames);
  await h.shot();
  return result;
}
