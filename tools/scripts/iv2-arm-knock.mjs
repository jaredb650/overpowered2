// Implants v2 proof: a Hydraulic Arm melee hit knocks a living soldier flat, flung along the strike, and he gets up.
//   node tools/sheet.mjs --port <p> --url "/?map=range&dev=1" --script tools/scripts/iv2-arm-knock.mjs --frames 24 --every 120 --out <png>
// Set window.__corpse = true (via --eval in before) to let the sword kill him; window.__armOff for no arm. Pass ?arm=0 in the eval to run it without the arm for comparison (window.__armOff).
export default async function run(page, h) {
  for (let i = 0; i < 180; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(500);
  }
  const info = await page.evaluate(async () => {
    const lab = window.__lab;
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const { implantCheat } = await import('/src/lab/implants.ts');
    if (!window.__armOff) implantCheat(ctx.progression.loadout, 'hydraulicArm', 'fit');
    lab.flags.gibbing = false;
    ctx.player.teleport(new V(0, 0.1, 13), 0);
    ctx.player.yaw = 0;
    ctx.player.pitch = -0.05;
    const e = lab.spawner.place('trooper', new V(0, 0, 11.3), 'off');
    if (!window.__corpse) { e.health = e.maxHealth = 3000; }
    window.__victim = e;
    ctx.weapons.switchTo('sword');
    return { fitted: ctx.progression.loadout.fitted.has('hydraulicArm'), spawned: !!e };
  });
  console.error(JSON.stringify(info));
  await h.sleep(600);
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
  await h.sleep(100);
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
  // Let the blow land, then a camera that stands 5 m to his side and watches him for the flight and the get-up.
  await h.sleep(450);
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const follow = () => {
      const e = window.__victim;
      const p = ctx.player;
      const x = e.position.x + 5, z = e.position.z + 1.5;
      p.teleport(new V(x, 0.1, z), 0);
      const dx = e.position.x - x, dz = e.position.z - z, dy = e.position.y + 0.5 - p.eye.y;
      p.yaw = Math.atan2(-dx, -dz);
      p.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      window.__follow = requestAnimationFrame(follow);
    };
    follow();
  });
  if (!process.env.ARM_LOG) return;
  const log = [];
  for (let i = 0; i < 12; i++) {
    await h.sleep(350);
    log.push(await page.evaluate(() => {
      const e = window.__victim;
      return { t: window.__op2.ctx.time.elapsed.toFixed(2), alive: e.alive, downed: e.downed, z: +e.position.z.toFixed(2), hp: Math.round(e.health) };
    }));
  }
  console.error(JSON.stringify(log));
}
