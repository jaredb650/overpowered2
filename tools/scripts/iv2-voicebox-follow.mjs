// Implants v2 proof: Voice Box recruits follow the player (flow field), stop near him, and shoot a visible enemy.
//   node tools/sheet.mjs --port <p> --url "/?map=range&dev=1" --script tools/scripts/iv2-voicebox-follow.mjs --frames 24 --every 450 --out <png>
// The player is walked away down the range at 3 m/s with the camera looking back at the recruits; ARM_LOG=1 prints positions.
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
    const { enlist } = await import('/src/enemies/outpost/soldier.ts');
    implantCheat(ctx.progression.loadout, 'voiceBox', 'fit');
    lab.flags.gibbing = false;
    ctx.player.teleport(new V(0, 0.1, 13), 0);
    const recruits = [];
    for (const x of [-1.5, 1.5]) {
      const e = lab.spawner.place('trooper', new V(x, 0, 6), 'off');
      enlist(e, { surrendered: true, fate: 'surrender', morale: 10 });
      recruits.push(e);
    }
    const foe = lab.spawner.place('brute', new V(7, 0, -6), 'off');
    foe.health = foe.maxHealth = 3000;
    window.__recruits = recruits;
    window.__foe = foe;
    const hw = ctx.progression.hardware;
    return recruits.map(e => !!hw.tryCommandeerSurrendered(e)).join(',') + ' recruits=' + hw.recruits.length;
  });
  console.error(info);
  await h.sleep(300);
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const p = ctx.player;
    let z = 13, last = performance.now();
    const step = () => {
      const now = performance.now();
      z = Math.max(-14, z - 3 * Math.min(0.05, (now - last) / 1000));
      last = now;
      p.teleport(new V(0, 0.1, z), 0);
      // Looking back over the shoulder at the recruits, a little toward the enemy.
      p.yaw = Math.PI - 0.35;
      p.pitch = -0.2;
      window.__walk = requestAnimationFrame(step);
    };
    step();
  });
  if (!process.env.ARM_LOG) return;
  for (let i = 0; i < 16; i++) {
    await h.sleep(1000);
    console.error(await page.evaluate(() => JSON.stringify({ p: +window.__op2.ctx.player.position.z.toFixed(1), r: window.__recruits.map(e => [e.alive, +e.position.x.toFixed(1), +e.position.z.toFixed(1), e.mode, e.face].join(':')), foe: Math.round(window.__foe.health) })));
  }
}
