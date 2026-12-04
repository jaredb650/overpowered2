// The Mattock slug's rules (weapons/mattock.ts SLUG) on the range's open lane (x 37): a file of SLUG_N Troopers (default 5)
// SLUG_GAP m apart from SLUG_D m out (defaults 1.2 and 10), one more standing 1 m beside the second, and a slug fired at the
// first one's chest. Prints which of them died (skewered), who was dazed or knocked flat (the pressure wave and the bowling),
// how far the shooter was pushed back, and, with a wall in the way (SLUG_WALL=1: the range's middle lane, a wall at 20 m, a
// man behind it), whether the slug went through.
const N = Number(process.env.SLUG_N ?? 5);
const GAP = Number(process.env.SLUG_GAP ?? 1.2);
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
      window.__men.push(lab.spawner.place('trooper', new V(X + 1, 0, -(D + GAP)), 'off'));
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
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
  await h.sleep(30);
  const v = await page.evaluate(() => { const p = window.__op2.ctx.player; return Math.hypot(p.velocity.x, p.velocity.z) * Math.sign(-p.velocity.z || 1) * -1; });
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
  await h.sleep(300);
  await h.shot('slug');
  const men = await page.evaluate(() => window.__men.map((e, i) => ({
    i, alive: e.alive, dazed: +(e.dazeSeconds ?? 0).toFixed(2), down: !!(e.knockedDown ?? e.downed ?? e.fallen), pos: e.position.toArray().map(x => +x.toFixed(1)),
  })));
  console.log('SLUG', JSON.stringify({ push: +v.toFixed(2), men }));
}
