// Desert Raid: is there anything solid on the ground the ride uses? Casts down on every road the convoy, its raiders and the rig drive,
// and lists what stands more than 0.6 m over the sand.
//   node tools/shot.mjs --port <yours> --url "/?contract=desert_raid&autostart=1&beat=approach" --script tools/scripts/desert-ride-clear.mjs --out tools/out/you/x.png
export default async function clear(page, h) {
  for (let i = 0; i < 240 && !(await page.evaluate(() => window.__op2?.campaign?.runner?.describe?.()?.beat)); i++) await h.sleep(250);
  await h.sleep(1500);
  return page.evaluate(async () => {
    const { groundY } = await import('/src/world/map/desert/land.ts');
    const { CHASE_ROUTE } = await import('/src/campaign/desert/route.ts');
    const { CONVOY_PATHS } = await import('/src/world/map/desert/plan.ts');
    const { SplinePath } = await import('/src/campaign/desert/convoy.ts');
    const { ctx } = window.__op2, V = ctx.player.position.constructor;
    const out = {};
    for (const [name, pts, side, zmin] of [['approach', CONVOY_PATHS.approach, 24, 80], ['chase', CHASE_ROUTE, 17, 84], ['town', CHASE_ROUTE, 5, -300]]) {
      const p = new SplinePath(pts), at = new V(), t = new V(), hits = [];
      for (let s = 0; s < p.length; s += 1.5) {
        p.sample(s, at, t);
        if (at.z < zmin || (name === 'town' && at.z > 84)) continue;
        for (let d = -side; d <= side; d += 1) {
          const x = at.x - t.z * d, z = at.z + t.x * d, y = groundY(x, z);
          const hit = ctx.physics.raycast(new V(x, y + 3.2, z), new V(0, -1, 0), 3, 1);
          if (hit && hit.point.y > y + 0.6) hits.push([Math.round(s), d, +x.toFixed(0), +z.toFixed(0), +(hit.point.y - y).toFixed(1)]);
        }
      }
      if (name === 'town') out.raw = hits.filter(q => q[3] < -190 || Math.abs(q[1]) <= 2).slice(0, 80).map(q => q.join(' '));
      const seen = {};
      for (const g of hits) { const k = `${Math.round(g[2] / 4) * 4},${Math.round(g[3] / 4) * 4}`; seen[k] = Math.min(seen[k] ?? 99, Math.abs(g[1])); }
      out[name] = seen;
    }
    return out;
  });
}
