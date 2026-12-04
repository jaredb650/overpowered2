// Trigger for a tools/sheet.mjs motion sheet of one Tallow zombie on the Crucible map (--live). Clears the field, stands one
// TALLOW_TYPE (default spitter) TALLOW_DIST m ahead (default 12) with AI on, three husks beside a Howler for it to ward, and
// returns once its first attack starts its wind-up, so the sheet opens on the throw.
//   TALLOW_TYPE=spitter node tools/sheet.mjs --live --port <yours> --url "/?contract=crucible&autostart=1" \
//     --script tools/scripts/tallow-sheet.mjs --every 100 --out tools/out/<you>/spitter-sheet.png --dpr 2 --w 1440 --h 900
const TYPE = process.env.TALLOW_TYPE ?? 'spitter';
const DIST = Number(process.env.TALLOW_DIST ?? 12);
export default async function run(page) {
  await page.waitForFunction(() => globalThis.__op2?.game?.state === 'playing' && globalThis.__op2.ctx.waves, null, { timeout: 120000 });
  await page.evaluate(([TYPE, DIST]) => {
    const { ctx } = window.__op2;
    ctx.waves.nextWaveIn = 1e9;
    for (const e of [...ctx.enemies.alive]) ctx.enemies.applyDamage(e, { amount: 1e5, type: 'true', point: e.center.clone(), dir: e.center.clone().set(0, 1, 0), force: 0, source: 'test' });
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    p.pitch = -0.08;
    const V = p.position.constructor;
    const f = new V(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const r = new V(f.z, 0, -f.x);
    const put = (id, d, side) => {
      const at = p.position.clone().addScaledVector(f, d).addScaledVector(r, side);
      at.y = ctx.world.nav.groundHeight(at.x, at.y + 3, at.z);
      return ctx.enemies.spawn(id, at);
    };
    window.__ts = put(TYPE, DIST, 0.5);
    if (TYPE === 'howler') for (let i = 0; i < 3; i++) put('husk', DIST - 3, (i - 1) * 2.2);
  }, [TYPE, DIST]);
  await page.waitForFunction(() => window.__ts.attackPhase === 'windup' || window.__ts.ward > 0 || window.__op2.ctx.enemies.alive.some(e => e.ward > 0), null, { timeout: 20000 }).catch(() => {});
}
