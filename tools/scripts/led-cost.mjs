// What it costs to have N enemies on their muscles and still fighting (gore overhaul 2, stage 4a), on the Test Range, in
// real time on the real card. Troopers with their AI on (moving and shooting at an invulnerable player), measured for
// COST_FRAMES frames:
//
//   COST_N=8 COST_MODE=led node tools/shot.mjs --port <yours> --url "/?map=range" --w 1440 --h 900 --dpr 2 --wait 0 \
//     --script tools/scripts/led-cost.mjs --out tools/out/<you>/cost.png
//
// COST_MODE:
//   anim  the baseline: every Trooper on its animation, as an unhurt enemy is
//   led   every Trooper kept on its muscles, led by its AI and loosened (strength held at COST_STRENGTH, 0.7): taken with
//         no hit (`stumble: { budget: 1, led: true, keep: true }`, the call stage 4b's always-physical bodies make) and
//         taken again if it is ever handed back or gets up
// COST_THROTTLE: Chrome's CPU throttle (2 is about the owner's M1 laptop for this game). COST_HIT=1: a light round into
// each chest every 30 frames. Prints medians per frame: the physics step, gore's update, the enemies' update, the game's
// whole CPU time, and the time between frames.
const N = Number(process.env.COST_N ?? 8);
const MODE = process.env.COST_MODE ?? 'led';
const FRAMES = Number(process.env.COST_FRAMES ?? 600);
const THROTTLE = Number(process.env.COST_THROTTLE ?? 1);
const STRENGTH = Number(process.env.COST_STRENGTH ?? 0.7);
const HIT = process.env.COST_HIT === '1';

export default async function ledCost(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(500);
  }
  if (THROTTLE > 1) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  }
  await page.bringToFront();
  const result = await page.evaluate(async ({ N, MODE, FRAMES, STRENGTH, HIT }) => {
    const lab = window.__lab;
    const { ctx, game } = window.__op2;
    const V = ctx.player.position.constructor;
    const frame = () => new Promise(r => requestAnimationFrame(r));
    lab.settings.progression = false;
    lab.flags.progression = false;
    lab.flags.gibbing = false;
    lab.settings.overlay = false;
    ctx.player.modifiers.invulnerable = true;
    const gore = await import('/src/gore/index.ts');
    Object.assign(gore.GoreTuning, { maxStanding: 64, maxKnockdowns: 64, maxStumbles: 64, maxRagdolls: 64 });
    ctx.enemies.killAll('lab');
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    if (lab.paused) lab.togglePause();
    ctx.player.teleport(new V(0, 0.1, 12), 0);
    await frame();
    const cols = Math.min(N, 8);
    const es = [];
    for (let i = 0; i < N; i++) {
      const col = i % cols, row = Math.floor(i / cols);
      es.push(lab.spawner.place('trooper', new V((col - (cols - 1) / 2) * 2.2, 0, -2 - row * 2.5), 'on'));
    }
    ctx.player.yaw = 0;
    ctx.player.pitch = -0.05;
    for (let i = 0; i < 60; i++) await frame();

    // The timers.
    let goreMs = 0, enemyMs = 0;
    const gu = ctx.gore.update.bind(ctx.gore);
    ctx.gore.update = (...a) => { const t = performance.now(); const r = gu(...a); goreMs += performance.now() - t; return r; };
    const eu = ctx.enemies.update.bind(ctx.enemies);
    ctx.enemies.update = (...a) => { const t = performance.now(); const r = eu(...a); enemyMs += performance.now() - t; return r; };

    const take = e => {
      if (!e.alive || e.downed || e.physical || e.airborne || e.rising > 0 || ctx.gore.downed(e.char)) return false;
      const v = new V(e.velocity.x + e.reel.x + e.push.x, 0, e.velocity.z + e.reel.z + e.push.z);
      if (!ctx.gore.knockdown(e.char, { velocity: v, stumble: { seconds: 1, budget: 1, led: true, keep: true }, hurt: 0.6, lie: 0.8, rise: 1.6 })) return false;
      e.physical = true;
      e.riseSeconds = 1.6;
      e.dazeSeconds = 0.5;
      return true;
    };
    const rows = [];
    let shots = 0;
    const real = ctx.combat.spawnProjectile;
    ctx.combat.spawnProjectile = function (o, ...rest) { if (o?.team === 'enemy') shots++; return real.call(this, o, ...rest); };
    let last = performance.now();
    let taken = 0;
    for (let f = 0; f < FRAMES; f++) {
      for (const e of es) {
        if (e.alive) e.health = e.maxHealth;
        if (MODE !== 'led') continue;
        if (take(e)) taken++;
        const stand = ctx.gore.owned.get(e.char)?.rag?.muscle?.collapse?.stand;
        if (stand?.led) stand.budget = STRENGTH;
      }
      if (HIT && f % 30 === 15) {
        for (const e of es) {
          if (!e.alive) continue;
          const bone = e.char.rig.bones.findIndex(b => b.region === 'chest');
          const point = new V().setFromMatrixPosition(e.char.bones[Math.max(bone, 0)].matrixWorld);
          ctx.enemies.applyDamage(e, { amount: 1, type: 'bullet', point, dir: new V(0, 0, -1), force: 12, source: 'test', region: 'chest', bone });
        }
      }
      goreMs = 0; enemyMs = 0;
      await frame();
      const now = performance.now();
      let led = 0, down = 0, gap = 0;
      for (const e of es) {
        const b = ctx.gore.downed(e.char);
        if (b?.led) { led++; gap = Math.max(gap, b.gap); } else if (b) down++;
      }
      const s = game.stats();
      rows.push({ step: ctx.physics.stepMs ?? 0, gore: goreMs, enemies: enemyMs, cpu: s.cpuMs ?? 0, between: now - last, led, down, gap });
      last = now;
    }
    const col = k => rows.map(r => r[k]).sort((a, b) => a - b);
    const med = k => +col(k)[Math.floor(rows.length / 2)].toFixed(3);
    const p95 = k => +col(k)[Math.floor(rows.length * 0.95)].toFixed(3);
    const mean = k => +(rows.reduce((a, r) => a + r[k], 0) / rows.length).toFixed(3);
    return {
      frames: rows.length, taken, shots,
      stepMs: { med: med('step'), p95: p95('step') }, goreMs: { med: med('gore'), p95: p95('gore') }, enemiesMs: { med: med('enemies'), p95: p95('enemies') },
      physicsPlusGore: +(med('step') + med('gore')).toFixed(3), cpuMs: { med: med('cpu'), p95: p95('cpu') }, betweenMs: { med: med('between'), p95: p95('between') },
      ledMean: mean('led'), downMean: mean('down'), gapMax: +Math.max(...rows.map(r => r.gap)).toFixed(3),
    };
  }, { N, MODE, FRAMES, STRENGTH, HIT });
  return { n: N, mode: MODE, throttle: THROTTLE, hit: HIT, ...result };
}
