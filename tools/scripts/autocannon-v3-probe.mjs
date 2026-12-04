// Numbers for one autocannon shot in the real Crucible, at the hip and in the scope: the camera's pitch over the player's aim,
// the FOV, and the time between shots with the trigger held down. Prints JSON; takes a still at the shot and 0.45 s on.
//   node tools/shot.mjs --port <yours> --url "/?autostart=1" --script tools/scripts/autocannon-v3-probe.mjs --wait 3000 \
//     --timeout 200 --w 1440 --h 900 --out tools/out/<you>/probe.png
export default async function probe(page, h) {
  for (let i = 0; i < 240 && !(await page.evaluate(() => window.__op2?.game?.state === 'playing')); i++) await h.sleep(250);
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const P = ctx.player;
    ctx.waves.update = () => {};
    P.takeDamage = () => {};
    delete ctx.enemies.update;
    for (const e of [...ctx.enemies.alive]) e.health = 0;
    ctx.enemies.killAll?.('bench');
    P.teleport(ctx.world.playerSpawns[0].position.clone(), 0);
    P.pitch = 0;
    const w = ctx.weapons;
    w.aimHold = true;
    w.give('autocannon');
    w.switchTo('autocannon');
    w.refillMagazines();
    window.ac = {
      async record(seconds) {
        const t = ctx.time, cam = ctx.render.camera, out = [];
        const end = t.playerElapsed + seconds, start = t.playerElapsed;
        ctx.input.simulate('fire', true);
        while (t.playerElapsed < end) {
          await new Promise(r => requestAnimationFrame(r));
          if (t.playerElapsed - start > 0.03) ctx.input.simulate('fire', false);
          out.push([+(t.playerElapsed - start).toFixed(3), +((cam.rotation.x - P.pitch) * 1000).toFixed(1), +cam.fov.toFixed(2)]);
        }
        return out;
      },
      /** Clicks every other frame for `seconds` and notes each shot (the viewmodel's fire): the gun's real refire. */
      async held(seconds) {
        const t = ctx.time, shots = [], vm = ctx.viewmodel, fire = vm.fire.bind(vm);
        ctx.weapons.refillMagazines();
        const start = t.playerElapsed;
        vm.fire = (...args) => { shots.push(+(t.playerElapsed - start).toFixed(3)); return fire(...args); };
        let down = false;
        while (t.playerElapsed - start < seconds) {
          down = !down;
          ctx.input.simulate('fire', down);
          await new Promise(r => requestAnimationFrame(r));
        }
        ctx.input.simulate('fire', false);
        vm.fire = fire;
        return shots;
      },
    };
  });
  await h.sleep(1500);
  const out = {};
  out.hip = await page.evaluate(() => window.ac.record(0.5));
  await h.sleep(800);
  await page.evaluate(() => window.__op2.ctx.input.simulate('aim', true));
  await h.sleep(1000);
  out.scoped = await page.evaluate(() => window.__op2.ctx.weapons.scoped);
  out.scope = await page.evaluate(() => window.ac.record(0.5));
  await page.evaluate(() => window.__op2.ctx.input.simulate('aim', false));
  await h.sleep(800);
  out.held = await page.evaluate(() => window.ac.held(1.0));
  console.log('PROBE ' + JSON.stringify(out));
}
