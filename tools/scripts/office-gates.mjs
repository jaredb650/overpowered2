// The lobby's security gates in motion, for sheet.mjs: GATE=player walks through a lane, turns and dashes back through another.
// GATE=enemy stands on the staff side while three men come through at the player.
//
//   GATE=player OP2_SHOT_SLOTS=3 node tools/sheet.mjs --port <yours> --url "/?contract=crucible&map=office&autostart=1&dev=1" \
//     --script tools/scripts/office-gates.mjs --frames 150 --every 32 --pick 24 --out tools/out/<you>/gates.png --video tools/out/<you>/gates.mp4
//
// Shot up and blown up: SHOOT=gates or SHOOT=gatesblast with office-shootout.mjs.
export async function before(page) {
  await page.addInitScript(() => localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 2, autoQuality: false })));
}

export default async function gates(page, { sleep }) {
  for (let i = 0; i < 200 && !(await page.evaluate(() => window.__op2?.game?.state === 'playing')); i++) await sleep(500);
  await page.evaluate(kind => {
    const { ctx } = window.__op2, p = ctx.player, V = (x, y, z) => p.position.clone().set(x, y, z);
    ctx.waves.update = () => {};
    for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw ? ctx.enemies.withdraw(e) : ctx.enemies.despawn(e);
    p.modifiers.invulnerable = true;
    if (kind === 'enemy') {
      p.teleport(V(9.9, 0.05, -1.2), Math.PI);
      p.pitch = -0.16;
      for (const [x, z] of [[9.2, 8.2], [10.9, 9.6], [12.5, 11]]) ctx.enemies.spawn('husk', V(x, 0.1, z));
      return;
    }
    p.teleport(V(9.25, 0.05, 9.6), 0);
    p.pitch = -0.2;
    ctx.input.simulate('forward', true);
    const t0 = ctx.time.elapsed;
    let dashed = false;
    const step = () => {
      const t = ctx.time.elapsed - t0;
      if (p.position.z < 0.6 && !p.__turned) { p.__turned = t; ctx.input.simulate('forward', false); }
      if (p.__turned) {
        const k = Math.min(1, (t - p.__turned) / 0.6), s = k * k * (3 - 2 * k);
        if (!dashed) p.yaw = Math.PI * 1.02 * s;
        if (k === 1 && !dashed && t - p.__turned > 1.5) {
          dashed = true;
          p.teleport(V(10.75, 0.05, p.position.z), Math.PI);
          p.pitch = -0.2;
          ctx.input.simulate('forward', true);
          ctx.input.simulate('dash', true);
        }
        if (dashed && p.position.z > 9) { ctx.input.simulate('forward', false); ctx.input.simulate('dash', false); return; }
      }
      requestAnimationFrame(step);
    };
    step();
  }, process.env.GATE ?? 'player');
}
