// Every satchel charge as it lies in the world, side by side on the Test Range floor, seen from over them, and the claymore's face.
//   node tools/shot.mjs --port <yours> --dpr 2 --w 1440 --h 900 --url "/?map=range&dev=1" --script tools/scripts/satchel-ground.mjs --out tools/out/satchel/ground.png
export default async function ground(page, h) {
  for (let i = 0; i < 100 && !(await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')); i++) await h.sleep(100);
  await page.evaluate(() => {
    const { ctx } = window.__op2, v = ctx.player.position.clone();
    ctx.weapons.setHolstered(true);
    const kinds = [undefined, 'demo', 'mine', 'claymore', 'shaped', 'tankmine', 'ied'];
    kinds.forEach((charge, i) => ctx.combat.spawnProjectile({
      origin: v.clone().set(-2.1 + i * 0.7, 0.5, 5), velocity: v.clone().set(0, -9, charge === 'claymore' ? 0.6 : -0.01), kind: 'shell', team: 'player', damage: 1, source: 'satchel', gravity: 0,
      lifetime: 14, sticky: true, trail: 'none', charge, explosion: { radius: 1, damage: 1, kind: 'barrel' },
    }));
  });
  const look = (px, py, pz, tx, ty, tz) => page.evaluate(([px, py, pz, tx, ty, tz]) => {
    const { player } = window.__op2.ctx;
    player.teleport(player.position.clone().set(px, py, pz));
    const dx = tx - px, dy = ty - (py + 1.6), dz = tz - pz;
    player.yaw = Math.atan2(-dx, -dz);
    player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  }, [px, py, pz, tx, ty, tz]);
  await look(0, 0, 6.6, 0, 0, 5);
  await h.sleep(1500);
  await h.shot('over');
  await look(0.2, 0, 6.1, 0, 0.1, 5);
  await h.sleep(300);
  await h.shot('near');
}
