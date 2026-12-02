// Crucible, a live Juggernaut with a crowd round him, the player hosing him with the real Kiln (JB_THERMITE=1 fits the
// thermite mix) until he dies. Logs the clock, his death and every error (including those the frame guard swallows,
// when capture.ts prints them).
const THERMITE = process.env.JB_THERMITE === '1';
const CROWD = Number(process.env.JB_CROWD ?? 6);
const HP = Number(process.env.JB_HP ?? 900);
const WEAPON = process.env.JB_WEAPON ?? 'kiln';
export default async function run(page, h) {
  const errors = [];
  page.on('pageerror', err => errors.push(String(err.stack ?? err).slice(0, 800)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 800)); });
  await page.waitForFunction(() => globalThis.__op2?.game?.state === 'playing' && globalThis.__op2.ctx.waves, null, { timeout: 120000 });
  await page.evaluate(async ([THERMITE, CROWD, HP, WEAPON]) => {
    const { ctx } = window.__op2;
    ctx.waves.nextWaveIn = 1e9;
    for (const e of [...ctx.enemies.alive]) ctx.enemies.applyDamage(e, { amount: 1e5, type: 'true', point: e.center.clone(), dir: e.center.clone().set(0, 1, 0), force: 0, source: 'test' });
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    if (THERMITE) { ctx.weapons.fitted.add('kilnThermite'); ctx.weapons.fittedVersion++; }
    ctx.weapons.give(WEAPON); ctx.weapons.switchTo(WEAPON);
    const V = p.position.constructor;
    const f = new V(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const at = p.position.clone().addScaledVector(f, 9);
    const e = ctx.enemies.spawn('juggernaut', at);
    e.entrance = 'none';
    e.health = HP;
    const kinds = ['husk', 'trooper', 'husk', 'gunner', 'husk', 'brute', 'husk', 'riot'];
    for (let i = 0; i < CROWD; i++) {
      const a = (i / CROWD) * Math.PI * 2;
      const o = ctx.enemies.spawn(kinds[i % kinds.length], at.clone().add(new V(Math.cos(a) * 2.5, 0, Math.sin(a) * 2.5)));
      if (o) o.entrance = 'none';
    }
    window.__jb = { e, log: [] };
    let gibs = 0;
    const gib = ctx.gore.gib.bind(ctx.gore);
    ctx.gore.gib = (c, ...a) => { if (c === e.char) gibs++; return gib(c, ...a); };
    const start = performance.now();
    const tick = () => {
      const t = (performance.now() - start) / 1000;
      if (t < 40) requestAnimationFrame(tick);
      if (e.alive) {
        const c = e.char.bones[2].getWorldPosition(new V());
        const d = c.sub(p.eye);
        p.yaw = Math.atan2(-d.x, -d.z);
        p.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
        ctx.input.simulate('fire', true);
      } else ctx.input.simulate('fire', false);
      window.__jb.log.push([+t.toFixed(2), +ctx.time.slowmo.toFixed(3), e.alive, e.dyingKind, +e.dying.toFixed(2), gibs, +e.health.toFixed(0), +e.burning.toFixed(1), e.burnRate]);
    };
    requestAnimationFrame(tick);
  }, [THERMITE, CROWD, HP, WEAPON]);
  await page.waitForFunction(() => { const L = window.__jb.log; const r = L[L.length - 1]; return r && (r[0] > 39 || (!r[2] && r[5] > 0 && r[1] === 1)); }, null, { timeout: 90000, polling: 250 });
  const res = await page.evaluate(() => {
    const L = window.__jb.log;
    const death = L.findIndex(r => !r[2]);
    return { death: L[death], around: L.slice(Math.max(0, death - 2), death + 3), last: L[L.length - 1], every: L.filter((_, i) => i % 60 === 0).map(r => r.slice(0, 2).concat(r.slice(6))) };
  });
  console.error('[jbk]', JSON.stringify({ THERMITE, errors: [...new Set(errors)].slice(0, 6), ...res }));
  return res;
}
