// The Tallow zombies on the Crucible map (or any map): one type at a time, a few of it 14 m ahead with AI on, the player
// invulnerable. Takes a still the moment one of them is mid-attack, and prints which model each body wears, the attacks it
// started and every page error.
//   TALLOW_TYPE=spitter node tools/shot.mjs --port <yours> --url "/?contract=crucible&autostart=1" \
//     --script tools/scripts/tallow-crucible.mjs --out tools/out/<you>/spitter.png --dpr 2 --w 1440 --h 900 --wait 500
// TALLOW_COUNT (default 3), TALLOW_SECONDS (default 14), TALLOW_DIST (default 14). TALLOW_WALL=1 stands the player near a wall.
const TYPE = process.env.TALLOW_TYPE ?? 'spitter';
const COUNT = Number(process.env.TALLOW_COUNT ?? 3);
const SECONDS = Number(process.env.TALLOW_SECONDS ?? 14);
const DIST = Number(process.env.TALLOW_DIST ?? 14);
const TALLOW = ['turned_bailiff', 'hound', 'spitter', 'bloater', 'lurker', 'howler', 'butcher'];

export default async function run(page, h) {
  const errors = [];
  page.on('pageerror', err => errors.push(String(err.stack ?? err).slice(0, 600)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 600)); });
  await page.waitForFunction(() => globalThis.__op2?.game?.state === 'playing' && globalThis.__op2.ctx.waves, null, { timeout: 120000 });
  const setup = await page.evaluate(async ([TYPE, COUNT, DIST, TALLOW]) => {
    const { ctx } = window.__op2;
    ctx.waves.nextWaveIn = 1e9;
    for (const e of [...ctx.enemies.alive]) ctx.enemies.applyDamage(e, { amount: 1e5, type: 'true', point: e.center.clone(), dir: e.center.clone().set(0, 1, 0), force: 0, source: 'test' });
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    const V = p.position.constructor;
    const f = new V(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const r = new V(f.z, 0, -f.x);
    const loaded = Object.fromEntries(TALLOW.map(id => [id, ctx.characters.has?.(id) ?? null]));
    // Some husks around them: the Howler wards its neighbours, the Bloater's blast and the acid reach them.
    const bodies = [];
    for (let i = 0; i < COUNT; i++) {
      const at = p.position.clone().addScaledVector(f, DIST + (i % 2) * 3).addScaledVector(r, (i - (COUNT - 1) / 2) * 3);
      at.y = ctx.world.nav.groundHeight(at.x, at.y + 3, at.z);
      const e = ctx.enemies.spawn(TYPE, at);
      if (e) bodies.push(e);
    }
    if (TYPE === 'howler') for (let i = 0; i < 3; i++) {
      const at = p.position.clone().addScaledVector(f, DIST - 4).addScaledVector(r, (i - 1) * 2.5);
      at.y = ctx.world.nav.groundHeight(at.x, at.y + 3, at.z);
      ctx.enemies.spawn('husk', at);
    }
    window.__tc = { bodies, attacks: [], phases: new Set() };
    const t0 = ctx.time.elapsed;
    const tick = () => {
      requestAnimationFrame(tick);
      for (const e of bodies) {
        if (e.attack && e.attackPhase !== 'idle') {
          const last = window.__tc.attacks[window.__tc.attacks.length - 1];
          if (!last || last.uid !== e.uid || last.name !== e.attack.name || ctx.time.elapsed - last.t > 0.9) {
            window.__tc.attacks.push({ uid: e.uid, name: e.attack.name, t: +(ctx.time.elapsed - t0).toFixed(2) });
          }
          window.__tc.phases.add(e.attackPhase);
        }
      }
    };
    requestAnimationFrame(tick);
    return {
      loaded,
      spawned: bodies.map(e => ({ uid: e.uid, id: e.id, model: e.char.archetype, hp: Math.round(e.health) })),
    };
  }, [TYPE, COUNT, DIST, TALLOW]);

  // The still: the first moment a body is in an attack's wind-up or swing, and still alive.
  let shotAt = null;
  const start = Date.now();
  while (Date.now() - start < SECONDS * 1000) {
    const mid = await page.evaluate(() => window.__tc.bodies.some(e => e.alive && e.attack && (e.attackPhase === 'windup' || e.attackPhase === 'active')));
    if (mid && shotAt === null) {
      // Look at it: turn the camera onto the attacker.
      await page.evaluate(() => {
        const { ctx } = window.__op2;
        const e = window.__tc.bodies.find(b => b.alive && b.attack && b.attackPhase !== 'idle');
        const p = ctx.player;
        const dx = e.center.x - p.eye.x, dz = e.center.z - p.eye.z, dy = e.center.y - p.eye.y;
        p.yaw = Math.atan2(-dx, -dz);
        p.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      });
      await h.sleep(120);
      shotAt = (Date.now() - start) / 1000;
      await h.shot('attack');
    }
    await h.sleep(100);
  }
  const res = await page.evaluate(() => ({
    attacks: window.__tc.attacks.slice(0, 20),
    phases: [...window.__tc.phases],
    alive: window.__tc.bodies.filter(e => e.alive).length,
    wards: window.__op2.ctx.enemies.alive.filter(e => (e.ward ?? 0) > 0).length,
  }));
  const out = { type: TYPE, ...setup, ...res, shotAt, errors: errors.slice(0, 8) };
  console.error('[tallow]', JSON.stringify(out));
  return out;
}
