// A burning Juggernaut killed inside a real Crucible run (every kill listener live): fire ticks (JB_KILL=tick), rounds
// (gun), or the Kiln (kiln). Prints the clock, his death state and every page error.
//   node tools/shot.mjs --port <yours> --url "/?contract=crucible&autostart=1" --script tools/scripts/jugg-burn-crucible.mjs --out tools/out/<you>/jbc.png
const KILL = process.env.JB_KILL ?? 'tick';
const AFTER = Number(process.env.JB_AFTER ?? 2);
export default async function run(page, h) {
  const errors = [];
  page.on('pageerror', err => errors.push(String(err.stack ?? err).slice(0, 600)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 600)); });
  await page.waitForFunction(() => globalThis.__op2?.game?.state === 'playing' && globalThis.__op2.ctx.waves, null, { timeout: 120000 });
  await page.evaluate(async ([KILL, AFTER]) => {
    const { ctx } = window.__op2;
    ctx.waves.nextWaveIn = 1e9;
    for (const e of [...ctx.enemies.alive]) ctx.enemies.applyDamage(e, { amount: 1e5, type: 'true', point: e.center.clone(), dir: e.center.clone().set(0, 1, 0), force: 0, source: 'test' });
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    const V = p.position.constructor;
    const f = new V(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const at = p.position.clone().addScaledVector(f, 14);
    const e = ctx.enemies.spawn('juggernaut', at);
    e.entrance = 'none';
    window.__jb = { e, log: [] };
    let gibs = 0;
    const gib = ctx.gore.gib.bind(ctx.gore);
    ctx.gore.gib = (...a) => { gibs++; return gib(...a); };
    ctx.enemies.afflict(e, 'burn', 30, 'direct');
    if (KILL === 'tick') e.health = 300;
    const chest = () => e.char.bones[2].getWorldPosition(new V());
    const start = performance.now();
    const tick = () => {
      const t = (performance.now() - start) / 1000;
      if (t < AFTER + 10) requestAnimationFrame(tick);
      try {
        if (e.alive && t > AFTER && KILL === 'gun') ctx.enemies.applyDamage(e, { amount: 400, type: 'bullet', point: chest(), dir: f.clone(), force: 5, source: 'smg', bone: 2, region: 'chest' });
        if (e.alive && t > AFTER && KILL === 'rocket') ctx.combat.explode(chest(), { radius: 4, damage: 2000, kind: 'rocket', source: 'rocket', team: 'player' });
        if (e.alive && t > AFTER && KILL === 'head') { const hp = e.char.bones[4].getWorldPosition(new V()); ctx.enemies.applyDamage(e, { amount: 400, type: 'bullet', point: hp, dir: f.clone(), force: 5, source: 'sniper', bone: 4, region: 'head' }); }
        if (e.alive && t > AFTER && KILL === 'ray') { const eye = p.eye.clone(); const d = chest().sub(eye).normalize(); ctx.combat.fireRay(eye, d, { damage: 400, source: 'smg', team: 'player', type: 'bullet', force: 5 }); }
        if (e.alive && t > AFTER && KILL === 'fire') ctx.enemies.applyDamage(e, { amount: 400, type: 'fire', point: chest(), dir: f.clone(), force: 1, source: 'kiln', bone: 2, region: 'chest' });
      } catch (err) { window.__jb.log.push(['threw', String(err.stack).slice(0, 500)]); }
      window.__jb.log.push([+t.toFixed(2), +ctx.time.slowmo.toFixed(3), e.alive, e.dyingKind, +e.dying.toFixed(2), gibs, ctx.enemies.dying?.length]);
    };
    requestAnimationFrame(tick);
  }, [KILL, AFTER]);
  await h.sleep((AFTER + 11) * 1000);
  const res = await page.evaluate(() => {
    const L = window.__jb.log;
    return { threw: L.filter(r => r[0] === 'threw').slice(0, 2), pick: L.filter((r, i) => r[0] !== 'threw' && (i % 30 === 0 || i === L.length - 1)) };
  });
  console.error('[jbc]', JSON.stringify({ KILL, errors: errors.slice(0, 5), ...res }));
  return res;
}
