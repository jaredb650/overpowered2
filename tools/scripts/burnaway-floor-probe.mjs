// Gore overhaul 2, stage 3a: does the permanent floor scorch (`decals.stampScorchFloor`, render/ScorchMap.ts) draw on the
// Test Range? Stamps one in front of the player and reports the map's state, then takes a picture.
//   node tools/shot.mjs --port <yours> --url "/?map=range" --wait 4000 --script tools/scripts/burnaway-floor-probe.mjs --out tools/out/<you>/floor.png
export default async function probe(page, h) {
  await page.waitForFunction(() => window.__op2?.ctx && window.__lab, null, { timeout: 120000 });
  await h.sleep(1500);
  const r = await page.evaluate(() => {
    const { ctx } = window.__op2;
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    ctx.render.viewScene.visible = false;
    p.teleport(p.position.clone(), p.yaw + 2.2);
    p.pitch = -0.6;
    const f = { x: -Math.sin(p.yaw), z: -Math.cos(p.yaw) };
    const x = p.position.x + f.x * 3, z = p.position.z + f.z * 3;
    const d = ctx.render.decals;
    const sm = d.scorchFloor;
    const before = { limit: sm.tileLimit, live: sm.liveTiles, stamped: sm.stampedCount };
    const V = p.position.constructor;
    const hit = { point: new V(), normal: new V(), distance: 0, surface: 'concrete', collider: null };
    ctx.physics.raycastInto(new V(x, 1, z), new V(0, -1, 0), 3, 1, hit);
    const y = hit.point.y;
    before.floorY = y;
    d.stampScorchFloor(x, y, z, 1.6, 1, false);
    d.stampScorchFloor(x + 1.5, y, z, 1.0, 1, true);
    window.__probe = { x, z, y: p.position.y };
    return { before, pending: sm.pending, playerY: p.position.y };
  });
  await h.sleep(800);
  const after = await page.evaluate(() => {
    const { ctx } = window.__op2;
    const d = ctx.render.decals;
    const sm = d.scorchFloor;
    const ring = d.rings?.find(x => x.name === 'scorchFloor');
    return { live: sm.liveTiles, stamped: sm.stampedCount, pending: sm.pending, tile0: sm.tileAt(0), ring: ring && { base: ring.base, live: ring.live, limit: ring.limit }, meshCount: d.mesh.count };
  });
  await h.shot('floor');
  return { r, after };
}
