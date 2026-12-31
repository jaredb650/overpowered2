// Out of an upstairs window of the Office with its blind still up, for sheet.mjs: he runs, jumps, dashes through blind and glass and looks
// back, so the slats are seen thrown aside and swinging back. SMASH=1 takes the glass out first and he only jumps.
//
//   node tools/sheet.mjs --port <yours> --url "/?contract=crucible&map=office&autostart=1&dev=1" --script tools/scripts/office-blinds.mjs \
//     --frames 60 --every 32 --pick 24 --out tools/out/<you>/blinds.png --video tools/out/<you>/blinds.mp4
export async function before(page) {
  await page.addInitScript(() => localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 2, autoQuality: false })));
}

export default async function blinds(page, { sleep }) {
  for (let i = 0; i < 200 && !(await page.evaluate(() => window.__op2?.game?.state === 'playing')); i++) await sleep(500);
  await page.evaluate(smash => {
    const { ctx } = window.__op2, p = ctx.player, V = (x, y, z) => p.position.clone().set(x, y, z), objects = ctx.world.objects;
    ctx.waves.update = () => {};
    for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw ? ctx.enemies.withdraw(e) : ctx.enemies.despawn(e);
    p.modifiers.invulnerable = true;
    if (smash) for (const x of [-21.6, -21, -20.4]) {
      const hit = ctx.physics.raycast(V(x, 6.2, 17.6), V(0, 0, 1), 1);
      if (hit && objects.isBreakableGlass(hit.collider)) objects.shatterGlass(hit.collider, hit.point, 'test', 0.6);
    }
    p.teleport(V(-21, 4.42, smash ? 14.5 : 15.5), Math.PI);
    p.pitch = 0.1;
    ctx.input.simulate('forward', true);
    const t0 = ctx.time.elapsed;
    let out = 0;
    const step = () => {
      const t = ctx.time.elapsed - t0;
      if (t > 0.1) ctx.input.simulate('jump', true);
      if (t > 0.2 && !smash) ctx.input.simulate('dash', true);
      if (!out && p.position.z > 18.4) { out = t; for (const k of ['forward', 'dash', 'jump']) ctx.input.simulate(k, false); }
      if (out) { p.yaw = Math.PI * (1 + Math.min(1, (t - out) / 0.25)); p.pitch = 0.1 + Math.min(0.35, (t - out) * 0.6); }
      if (t < 4) requestAnimationFrame(step);
    };
    step();
  }, !!process.env.SMASH);
}
