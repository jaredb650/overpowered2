// How often the bullet camera finds room on a real map: random men, random shooters, exactly one wall between them that a round could pass.
//   node tools/shot.mjs --port 5391 --url "/?contract=outpost&map=office&autostart=1&dev=1" --script tools/scripts/wallbang-rooms.mjs --out tools/out/<you>/rooms.png
export default async function rooms(page, h) {
  for (let i = 0; i < 480; i++) {
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing').catch(() => false)) break;
    await h.sleep(250);
  }
  await h.sleep(1500);
  return page.evaluate(async PIERCE => {
    const { ctx } = window.__op2;
    const { BulletCam } = await import('/src/player/bulletCam.ts');
    const { passWall, makeBudget, loadBudget } = await import('/src/weapons/penetration.ts');
    const V = ctx.player.position.constructor, P = ctx.physics, nav = ctx.world.nav, home = ctx.player.position.clone();
    const spot = r => {
      for (let i = 0; i < 60; i++) {
        const v = new V(home.x + (Math.random() - 0.5) * r, home.y, home.z + (Math.random() - 0.5) * r), out = new V();
        if (nav.nearest(v, 3, out)) return out;
      }
      return null;
    };
    const delta = new V();
    const clear = (a, b) => !P.sweepCapsule(a, 0.1, 0, delta.subVectors(b, a));
    const got = { shots: 0, ran: 0, tight: 0, surfaces: {}, gaps: { near: [0, 0], mid: [0, 0], far: [0, 0] }, ms: 0, worst: 0, broke: 0 };
    for (let n = 0; n < 60000 && got.shots < 500; n++) {
      const man = spot(90), me = spot(90);
      if (!man || !me || Math.abs(man.y - me.y) > 2) continue;
      const eye = me.clone().setY(me.y + 1.62), at = man.clone().setY(man.y + 1.15 + Math.random() * 0.45);
      const d = eye.distanceTo(at);
      if (d < 5.5 || d > 45) continue;
      const dir = at.clone().sub(eye).normalize();
      const first = P.raycast(eye, dir, d, 1) ;
      if (!first || first.distance < 0.6) continue;
      const wall = { ...first, point: first.point.clone(), normal: first.normal.clone() };
      const b = loadBudget(makeBudget(), PIERCE, undefined), exit = new V(), normal = new V();
      if (!passWall(P, b, wall, dir, exit, normal)) continue;
      const skin = at.clone().addScaledVector(dir, -0.2), gap = exit.distanceTo(skin);
      if (exit.distanceTo(eye) >= skin.distanceTo(eye) - 0.02) continue;
      if (P.raycast(exit.clone().addScaledVector(dir, 0.02), dir, gap, 1)) continue;
      got.shots++;
      const t = performance.now();
      const span = { entry: wall.point, normal: wall.normal, exit, exitNormal: normal };
      const cam = BulletCam.replay(eye, skin, dir, { range: 0.24, length: 0.03 }, clear, 1, man.y + 1.1, [], true, 0.25, span);
      const ms = performance.now() - t;
      got.ms += ms; got.worst = Math.max(got.worst, ms);
      const g = got.gaps[gap < 0.8 ? 'near' : gap < 2.4 ? 'mid' : 'far'];
      g[1]++;
      const s = got.surfaces[wall.surface] ??= [0, 0];
      s[1]++;
      if (!cam) continue;
      got.ran++; g[0]++; s[0]++;
      if (cam.squeeze < 1) got.tight++;
      // The film itself: the round never runs back, the lens never jumps off a cut, and it stays out of the wall.
      let travel = -1, last = null;
      for (let t = 0; t <= cam.duration; t += 1 / 120) {
        cam.sample(t);
        const cut = [cam.through, cam.cut].some(c => t >= c && t - 1 / 120 < c);
        const off = t < cam.through ? cam.eye.clone().sub(wall.point).dot(wall.normal) : cam.eye.clone().sub(exit).dot(normal);
        if (cam.travel < travel - 1e-6 || off < 0.2 || (last && !cut && cam.eye.distanceTo(last) > 0.7) || !Number.isFinite(cam.eye.x + cam.look.x + cam.fov)) { got.broke++; got.first ??= { t, travel: [travel, cam.travel], off, moved: last && cam.eye.distanceTo(last), cam: { enter: cam.enter, through: cam.through, burst: cam.burst, cut: cam.cut, contact: cam.contact } }; break; }
        travel = cam.travel; last = cam.eye.clone();
      }
    }
    got.ms = +(got.ms / Math.max(1, got.shots)).toFixed(2);
    got.worst = +got.worst.toFixed(2);
    return got;
  }, Number(process.env.PIERCE ?? 1.2));
}
