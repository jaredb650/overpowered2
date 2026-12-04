// The Mattock slug's rules (weapons/mattock.ts SLUG) on the range's open lane (x 37): a file of SLUG_N Troopers (default 5)
// SLUG_GAP m apart from SLUG_D m out (defaults 1.2 and 10), one more standing 1 m beside the second, and a slug fired at the
// first one's chest. Prints which of them died (skewered), who was dazed or knocked flat (the pressure wave and the bowling),
// how far the shooter was pushed back, and, with a wall in the way (SLUG_WALL=1: the range's middle lane, a wall at 20 m, a
// man behind it), whether the slug went through.
const N = Number(process.env.SLUG_N ?? 6);
const GAP = Number(process.env.SLUG_GAP ?? 0.9);
const D = Number(process.env.SLUG_D ?? 10);
const WALL = process.env.SLUG_WALL === '1';

export default async function slug(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.evaluate(({ N, GAP, D, WALL }) => {
    const lab = window.__lab;
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const P = ctx.player;
    P.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    const X = WALL ? 0 : 37;
    P.teleport(new V(X, 0.1, 0), 0);
    const w = ctx.weapons;
    w.give('mattock');
    w.switchTo('mattock');
    for (const id of [...w.fitted]) if (id.startsWith('mattock')) w.fitMod(id, false);
    w.grantMod('mattockSlug');
    w.fitMod('mattockSlug', true);
    w.refillMagazines();
    window.__men = [];
    if (WALL) window.__men.push(lab.spawner.place('trooper', new V(X, 0, -23), 'off'));
    else {
      for (let k = 0; k < N; k++) window.__men.push(lab.spawner.place('trooper', new V(X, 0, -(D + k * GAP)), 'off'));
      // Bystanders, untouched by the round: 0.8 m (knocked flat) and 1.5 m (staggered) beside the file, either side.
      for (const [dx, k] of [[0.8, 1], [-0.8, 3], [1.5, 2], [-1.5, 4]]) window.__men.push(lab.spawner.place('trooper', new V(X + dx, 0, -(D + k * GAP)), 'off'));
      // One standing in its line a metre past the last of the file: bowled over if the slug stops in the file.
      window.__men.push(lab.spawner.place('trooper', new V(X, 0, -(D + (N - 1) * GAP + 1.2)), 'off'));
    }
    // Each man's swell pulses (`Character.cavitate`).
    for (const e of window.__men) {
      if (!e) continue;
      e.__cav = 0;
      const cav = e.char.cavitate?.bind(e.char);
      if (cav) e.char.cavitate = (...a) => { e.__cav++; return cav(...a); };
    }
    // Who was knocked down: every knockdown that took.
    window.__downs = new Set();
    if (!ctx.enemies.__wrappedKnock) {
      const knock = ctx.enemies.knockdown.bind(ctx.enemies);
      ctx.enemies.knockdown = (e, dir, speed) => { const ok = knock(e, dir, speed); if (ok) window.__downs.add(e); return ok; };
      ctx.enemies.__wrappedKnock = true;
    }
    const aimD = WALL ? 23 : D;
    window.__aim = () => {
      P.teleport(new V(X, 0.1, 0), 0);
      P.velocity.set(0, 0, 0);
      P.yaw = 0;
      P.pitch = Math.atan2(1.25 - P.eye.y, aimD);
    };
    window.__aim();
  }, { N, GAP, D, WALL });
  await h.sleep(1200);
  await page.evaluate(() => window.__aim());
  await h.sleep(40);
  const z0 = await page.evaluate(() => window.__op2.ctx.player.position.z);
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
  await h.sleep(30);
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
  await h.sleep(1000);
  // How far the shot moved its shooter, metres (positive: back).
  const moved = await page.evaluate(z0 => window.__op2.ctx.player.position.z - z0, z0);
  await h.shot('slug');
  const men = await page.evaluate(() => window.__men.map((e, i) => ({
    i, alive: e.alive, dazed: +(e.dazeSeconds ?? 0).toFixed(2), down: window.__downs.has(e), cav: e.__cav ?? 0, pos: e.position.toArray().map(x => +x.toFixed(1)),
  })));
  const role = i => i < N ? `file${i}` : ['flat+0.8', 'flat-0.8', 'wave+1.5', 'wave-1.5', 'behind'][i - N] ?? `m${i}`;
  console.log('SLUG', JSON.stringify({ moved: +moved.toFixed(3), killed: men.filter(m => !m.alive).length, men: men.map(m => ({ ...m, role: role(m.i) })) }));
}
