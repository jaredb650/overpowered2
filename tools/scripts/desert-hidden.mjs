// Desert Raid: where can a squad arrive without the player seeing it? For each job: the eyes the player may be looking from when it is
// ordered, and the box it should arrive in. Prints the open floor in the box that none of those eyes can see (head or feet), best first
// (most room round it). HIDDEN='[{"name":"x","eyes":[[0,0,52]],"box":[-20,20,20,40],"y":0}]' replaces the list.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=desert_raid&autostart=1&beat=the_warren" --script tools/scripts/desert-hidden.mjs --out tools/out/you/hidden.png --wait 500 --quiet
const JOBS = process.env.HIDDEN ? JSON.parse(process.env.HIDDEN) : [];
export default async function desertHidden(page, h) {
  for (let i = 0; i < 240 && !(await page.evaluate(() => window.__op2?.campaign?.runner?.describe?.()?.beat ?? null)); i++) await h.sleep(250);
  return page.evaluate(async jobs => {
    const { ctx } = window.__op2, V = ctx.player.position.constructor, nav = ctx.world.nav, { CG } = await import('/src/core/contracts.ts');
    const eye = new V(), to = new V(), dir = new V(), at = new V();
    const sees = (e, x, y, z) => { eye.set(e[0], e[1] + 1.62, e[2]); to.set(x, y, z); dir.subVectors(to, eye); const d = dir.length(); dir.divideScalar(d); return !ctx.physics.raycast(eye, dir, d - 0.2, CG.World); };
    return jobs.map(({ name, eyes, box: [x0, x1, z0, z1], y }) => {
      const found = [];
      for (let x = x0; x <= x1; x += 1) for (let z = z0; z <= z1; z += 1) {
        at.set(x, y, z);
        if (!nav.nearest(at, 0.9, at) || Math.abs(at.y - y) > 0.4) continue;
        let room = 0, seen = 0;
        for (let k = 0; k < 6; k++) {
          const px = at.x + Math.cos(k * 1.05) * 2, pz = at.z + Math.sin(k * 1.05) * 2;
          to.set(px, y, pz);
          if (nav.nearest(to, 0.9, to) && Math.abs(to.y - y) < 0.4) { room++; if (eyes.some(e => sees(e, to.x, y + 1.6, to.z) || sees(e, to.x, y + 0.8, to.z))) seen++; }
        }
        if (eyes.some(e => sees(e, at.x, y + 1.7, at.z) || sees(e, at.x, y + 0.9, at.z))) continue;
        found.push([at.x, at.z, room, seen]);
      }
      found.sort((a, b) => (b[2] - 2 * b[3]) - (a[2] - 2 * a[3]));
      return `${name}: ${found.length} spots: ${found.slice(0, 26).map(f => `(${f[0]},${f[1]} r${f[2]} s${f[3]})`).join(' ')}`;
    });
  }, JOBS);
}
