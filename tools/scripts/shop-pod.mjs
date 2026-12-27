// The shop pod (progression/pickups/shopPod.ts): how it looks falling, opening and open, its mark on the minimap, and that its
// landing breaks nothing: `broke` lists every blast that reached the map's objects and must stay empty. `tight` lists the spots it avoids.
//   node tools/shot.mjs --port 5262 --url "/?autostart=1&contract=outpost" --script tools/scripts/shop-pod.mjs --wait 500 --timeout 240 --dpr 2 --w 1440 --h 900 --out tools/out/shop-pod/pod.png
export default async function shopPod(page, h) {

  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing' && !!window.__op2.ctx.contracts.shop)) break;
    await h.sleep(250);
  }
  const out = await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.waves.wave = 4;
    ctx.waves.phase = 'intermission';
    ctx.waves.nextWaveIn = 900;
    ctx.player.modifiers && (ctx.player.modifiers.invulnerable = true);
    for (const e of [...ctx.enemies.alive]) e.health = 0;
    // What a blast does to the world, by the one door every blast uses.
    const objects = ctx.world.objects;
    window.broke = [];
    const was = objects.damageExplosivesInRadius.bind(objects);
    objects.damageExplosivesInRadius = (c, r, d, s, k) => { window.broke.push(s); return was(c, r, d, s, k); };
    const pods = ctx.progression.pods;
    // Every spot the map offers: how much room a man-high ring around it has.
    const spots = ctx.world.pickupSpots.map(s => {
      let room = 9;
      for (let i = 0; i < 16; i++) for (const y of [0.5, 1.2, 2.4]) room = Math.min(room, pods.probe.clearance(s.x, s.y + y, s.z, Math.cos(i / 16 * 6.2832), 0, Math.sin(i / 16 * 6.2832), 9));
      return { at: [s.x, s.y, s.z].map(n => +n.toFixed(1)), sky: pods.probe.headroom(s.x, s.y + 1, s.z, 150) >= 150, room: +room.toFixed(2) };
    }).filter(s => s.sky);
    pods.call();
    window.at = pods.entries.find(e => e.active).position.clone();
    return { spots: spots.length, tight: spots.filter(s => s.room < 1.5), at: window.at.toArray() };
  });
  const look = (dist, turn, up) => page.evaluate(async ([dist, turn, up]) => {
    const { ctx } = window.__op2, P = ctx.player, s = window.at;
    for (let k = 0; k < 8; k++) {
      const a = turn + k * Math.PI / 4;
      const p = s.clone();
      p.x += Math.sin(a) * dist; p.z += Math.cos(a) * dist; p.y += 0.3;
      if (ctx.progression.pods.probe.clearance(s.x, s.y + 1.6, s.z, Math.sin(a), 0, Math.cos(a), dist + 1) < dist + 1) continue;
      P.teleport(p, a);
      P.pitch = up;
      for (let i = 0; i < 20; i++) await new Promise(r => requestAnimationFrame(r));
      if (Math.abs(P.position.y - s.y) < 1) return k;
    }
    return -1;
  }, [dist, turn, up]);
  const phase = (test) => page.evaluate(async src => {
    const pods = window.__op2.ctx.progression.pods, f = new Function('p', `return ${src}`);
    delete pods.update;
    for (let i = 0; i < 3000; i++) {
      const p = pods.pods.find(q => q.phase !== 'spent');
      if (p && f(p)) { pods.update = () => {}; return p.phase; }
      await new Promise(r => requestAnimationFrame(r));
    }
    return 'never';
  }, test);
  out.from = await look(9, 0, 0.12);
  await phase(`p.phase === 'falling' && p.group.position.y - p.entry.position.y < 9`);
  await h.shot('falling');
  await phase(`p.phase === 'landed' && p.timer > 0.95`);
  await h.sleep(500);
  await h.shot('opening');
  await phase(`p.phase === 'open' && p.timer > 1.5`);
  await h.sleep(1500);
  await h.shot('open');
  await page.evaluate(() => delete window.__op2.ctx.progression.pods.update);
  await look(5.4, 0, 0.12);
  await h.sleep(300);
  await h.shot('near');
  const yaw = await page.evaluate(() => window.__op2.ctx.progression.pods.pods.find(p => p.phase === 'open').group.rotation.y);
  await look(2.7, yaw, 0);
  await h.sleep(300);
  await h.shot('counter');
  // Without the gun: each of the three counters, each pier, and the whole of it.
  await page.evaluate(() => { document.querySelectorAll('.hud, #hud').forEach(e => { e.style.opacity = 0; }); window.__op2.ctx.render.viewScene.visible = false; });
  for (const [name, dist, turn, up] of [['bay-0', 2.5, 0, -0.06], ['bay-1', 2.5, 2.0944, -0.06], ['bay-2', 2.5, 4.1888, -0.06],
    ['pier-0', 3.1, 1.0472, 0], ['pier-1', 3.1, 3.1416, 0], ['pier-2', 3.1, 5.236, 0], ['whole', 6.2, 0.45, 0.2]]) {
    await look(dist, yaw + turn, up);
    await h.sleep(250);
    await h.shot(name);
  }
  out.tris = await page.evaluate(() => {
    let n = 0, draws = 0;
    window.__op2.ctx.progression.pods.pods.find(p => p.phase === 'open').group.traverse(o => { if (o.isMesh) { draws++; n += (o.geometry.index ?? o.geometry.attributes.position).count / 3; } });
    return { n, draws };
  });
  await look(26, 0.5, 0.05);
  await h.sleep(300);
  await h.shot('far');
  out.broke = await page.evaluate(() => window.broke);
  await look(3, yaw, 0);
  await h.sleep(200);
  await h.press('KeyE', 80);
  await h.sleep(1200);
  out.screen = await page.evaluate(() => window.__op2.ctx.hud.screens.name);
  console.log(JSON.stringify(out, null, 1));
  return out;
}
