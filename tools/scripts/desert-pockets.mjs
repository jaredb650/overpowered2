// Desert Raid: places a player can get into and not out of. Drops the player at every open spot of the boxes below and walks and jumps him
// each way for a second. A spot he cannot leave by more than 2.5 m in any direction is printed. POCKETS='[[x0,x1,z0,z1,y]]' replaces the boxes.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=desert_raid&autostart=1&beat=the_plane" --script tools/scripts/desert-pockets.mjs --out tools/out/you/pockets.png --wait 500 --timeout 800 --quiet
const BOXES = JSON.parse(process.env.POCKETS ?? '[[-7,7,-223,-210,0]]');
const STEP = Number(process.env.POCKET_STEP ?? 1);
export default async function desertPockets(page, h) {
  for (let i = 0; i < 240 && !(await page.evaluate(() => window.__op2?.campaign?.runner?.describe?.()?.beat ?? null)); i++) await h.sleep(250);
  await h.sleep(1500);
  return page.evaluate(async ([boxes, gap]) => {
    const { ctx, campaign } = window.__op2, p = ctx.player, V = p.position.constructor, { CG } = await import('/src/core/contracts.ts');
    p.takeDamage = () => {};
    campaign.host.sweep();
    campaign.runner.state = 'down';
    const up = new V(0, 1, 0), at = new V(), dirs = 8, trapped = [], frame = () => new Promise(r => requestAnimationFrame(r));
    let tried = 0;
    for (const [x0, x1, z0, z1, y] of boxes) for (let x = x0; x <= x1; x += gap) for (let z = z0; z <= z1; z += gap) {
      const floor = ctx.physics.raycast(at.set(x, y + 1.3, z), new V(0, -1, 0), 4, CG.World);
      if (!floor) continue;
      const foot = y + 1.3 - floor.distance;
      at.set(x, foot + 0.08, z);
      const lid = ctx.physics.raycast(at, up, 6, CG.World);
      if (lid && lid.distance < 1.15) continue;
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => ctx.physics.raycast(at.clone().setY(foot + 0.6), new V(a, 0, b), 0.42, CG.World))) continue;
      tried++;
      let best = 0;
      for (let k = 0; k < dirs && best < 2.5; k++) {
        p.teleport(at.clone(), (k / dirs) * Math.PI * 2);
        const t0 = ctx.time.elapsed; let n = 0;
        while (ctx.time.elapsed - t0 < 1.1 && best < 2.5) {
          ctx.input.simulate('forward', true);
          ctx.input.simulate('jump', ++n % 22 < 3);
          await frame();
          best = Math.max(best, Math.hypot(p.position.x - x, p.position.z - z));
        }
      }
      if (best < 2.5) trapped.push([x, z, +foot.toFixed(1), `gets ${best.toFixed(1)} m`, lid ? `lid ${lid.distance.toFixed(1)}` : 'open']);
    }
    ctx.input.simulate('forward', false); ctx.input.simulate('jump', false);
    return { tried, trapped };
  }, [BOXES, STEP]);
}
