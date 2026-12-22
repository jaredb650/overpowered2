// Desert Raid: what breaking things looks like. Stands the player in front of a thing, hits it, and takes pictures as it goes.
//   BREAK=mud,tin,stall,tower,yard,tent,arch node tools/shot.mjs --port <yours> --url "/?contract=desert_raid&autostart=1&beat=the_warren" --script tools/scripts/desert-break.mjs --out tools/out/you/break.png --timeout 200
const CASES = {
  mud: { at: [9, 0, 28], look: [16, 2.6, 28], hits: [[13.2, 1.6, 28.6, 'gun'], [13.2, 1.5, 27, 'gun'], [13.4, 1.6, 28, 'blast']] },
  tin: { at: [-6, 0, 10.5], look: [-14, 2, 8], hits: [[-11.3, 1.6, 8.6, 'gun'], [-11.3, 1.2, 7, 'gun'], [-13, 1.2, 8, 'blast']] },
  stall: { at: [-1.5, 0, 28.5], look: [-7.2, 1.2, 28.5], hits: [[-7, 1, 28.5, 'gun'], [-7, 0.9, 28.5, 'blast']] },
  yard: { at: [16, 0, 40], look: [23.8, 1, 47], hits: [[22.6, 1.1, 47, 'gun'], [24.6, 1.2, 47, 'gun'], [23.8, 0.8, 47.2, 'blast']] },
  tower: { at: [6, 0, 74], look: [16, 5, 60.5], hits: [[14.05, 2, 62.3, 'gun'], [14.05, 2, 62.3, 'gun'], [14.05, 2, 62.3, 'gun'], [17.95, 2, 62.3, 'gun'], [17.95, 2, 62.3, 'gun'], [17.95, 2, 62.3, 'gun']] },
  arch: { at: [2, 0, 372], look: [6, 9, 338], hits: [[6, 18, 338, 'big'], [18, 7, 338, 'big'], [-6, 7, 338, 'big']] },
};
export default async function (page, { sleep, shot }) {
  for (let i = 0; i < 240; i++) { if (await page.evaluate(() => window.__op2?.campaign?.runner?.describe?.()?.beat)) break; await sleep(250); }
  await sleep(1500);
  const out = {};
  for (const name of (process.env.BREAK ?? Object.keys(CASES).join(',')).split(',')) {
    const c = CASES[name];
    await page.evaluate(async c => {
      const { ctx } = window.__op2, p = ctx.player, { groundY } = await import('/src/world/map/desert/land.ts');
      p.takeDamage = () => 0;
      for (const e of [...ctx.enemies.alive]) e.position.set(150, -40, 0);
      const y = groundY(c.at[0], c.at[2]);
      p.teleport(p.position.clone().set(c.at[0], y + 0.05, c.at[2]));
      const dx = c.look[0] - c.at[0], dy = c.look[1] - 1.62, dz = c.look[2] - c.at[2];
      p.yaw = Math.atan2(-dx, -dz); p.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    }, c);
    await sleep(500);
    await shot(`${name}-0`);
    let n = 0;
    for (const [x, y, z, kind] of c.hits) {
      await page.evaluate(async ([x, y, z, kind]) => {
        const { ctx } = window.__op2, { groundY } = await import('/src/world/map/desert/land.ts'), at = ctx.player.position.clone().set(x, y + groundY(x, z), z);
        const d = ctx.world.objects.destruction, dir = at.clone().sub(ctx.player.eye).normalize();
        if (kind === 'gun') {
          const hit = ctx.physics.raycast(ctx.player.eye.clone(), dir, 90);
          if (hit) { ctx.fx.impact(hit.point, hit.normal, 'metal'); d.damageCollider(hit.collider, 220, 'piledriver', hit.point); }
        } else {
          const r = kind === 'big' ? 7 : 3.6;
          ctx.fx.explosion(at, { radius: r, kind: 'rocket' });
          d.blast(at, r, kind === 'big' ? 1600 : 420, 'satchel');
        }
      }, [x, y, z, kind]);
      await sleep(kind === 'gun' ? 350 : 500);
      if (kind !== 'gun' || n === 1) await shot(`${name}-${++n}`); else n++;
    }
    await sleep(2200);
    await shot(`${name}-9`);
    out[name] = await page.evaluate(() => ({ fps: Math.round(window.__op2.stats().fps), cpuMs: window.__op2.stats().cpuMs }));
  }
  return out;
}
