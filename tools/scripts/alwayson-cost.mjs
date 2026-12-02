// What the nearest few always on their bodies cost (gore overhaul 2, stage 4b), in a real fight on the real card:
//
//   node tools/shot.mjs --port <yours> --url "/?contract=crucible&autostart=1" --w 1440 --h 900 --dpr 2 --wait 2000 \
//     --timeout 900 --script tools/scripts/alwayson-cost.mjs --out tools/out/<you>/ao-cost.png
//   (Endless Humans: --url "/?contract=outpost&autostart=1")
//
// The player cannot be hurt and stands still, looking at the nearest enemy; the mode's own waves come at them, and the crowd
// is kept up to COST_CROWD (default 18) by spawning the mode's own kinds 7 to 14 m off in front of the player. An SMG round
// goes into the nearest enemy every 6 frames, with health kept up, so bodies are hit and loosened as in play. For each
// count in COST_COUNTS (default 0,4,8,16,0: the "Physical bodies" setting) it runs COST_FRAMES frames (default 600) and
// prints medians a frame: the physics step, gore's update, the enemies' update, the game's whole CPU time, the time between
// frames, and how many bodies were on their muscles. COST_THROTTLE=2: Chrome's CPU throttle (about the owner's M1 laptop).
const COUNTS = (process.env.COST_COUNTS ?? '0,4,8,16,0').split(',').map(Number);
const FRAMES = Number(process.env.COST_FRAMES ?? 600);
const CROWD = Number(process.env.COST_CROWD ?? 18);
const THROTTLE = Number(process.env.COST_THROTTLE ?? 1);

export default async function aoCost(page, h) {
  await page.waitForFunction(() => globalThis.__op2?.game?.state === 'playing' && globalThis.__op2.ctx.enemies, null, { timeout: 120000 });
  if (THROTTLE > 1) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  }
  await page.bringToFront();
  return page.evaluate(async ({ COUNTS, FRAMES, CROWD }) => {
    const { ctx, game } = window.__op2;
    const V = ctx.player.position.constructor;
    const ao = await import('/src/enemies/alwaysOn.ts');
    const { WEAPONS } = await import('/src/weapons/data.ts');
    const frame = () => new Promise(r => requestAnimationFrame(r));
    ctx.player.modifiers.invulnerable = true;
    const contract = new URLSearchParams(location.search).get('contract');
    const kinds = contract === 'crucible' ? ['husk', 'husk', 'trooper', 'husk', 'brute'] : ['trooper', 'gunner', 'trooper', 'trooper'];
    let goreMs = 0, enemyMs = 0;
    const gu = ctx.gore.update.bind(ctx.gore);
    ctx.gore.update = (...a) => { const t = performance.now(); const r = gu(...a); goreMs += performance.now() - t; return r; };
    const eu = ctx.enemies.update.bind(ctx.enemies);
    ctx.enemies.update = (...a) => { const t = performance.now(); const r = eu(...a); enemyMs += performance.now() - t; return r; };
    const smg = WEAPONS.smg ?? WEAPONS.rivet;
    let spawnAt = 0;
    const results = [];
    for (const count of COUNTS) {
      ao.AlwaysOnTuning.count = count;
      const rows = [];
      let last = performance.now();
      for (let f = 0; f < FRAMES + 60; f++) {
        const alive = ctx.enemies.alive.filter(e => e.alive);
        // Keep the crowd up, in front of the player, with the mode's own kinds.
        if (alive.length < CROWD && f >= spawnAt) {
          spawnAt = f + 10;
          const a = (Math.random() - 0.5) * 1.6;
          const d = 7 + Math.random() * 7;
          const p = ctx.player.position;
          const fw = ctx.player.forward;
          const yaw = Math.atan2(fw.x, fw.z) + a;
          ctx.enemies.spawn(kinds[Math.floor(Math.random() * kinds.length)], new V(p.x + Math.sin(yaw) * d, p.y, p.z + Math.cos(yaw) * d));
        }
        let near = null, best = Infinity;
        for (const e of alive) {
          e.health = Math.max(e.health, e.maxHealth * 0.6);
          const d = e.position.distanceTo(ctx.player.position);
          if (d < best && !e.downed) { best = d; near = e; }
        }
        if (near) {
          const aim = new V(near.position.x, near.position.y + 1.1, near.position.z).sub(ctx.player.eye);
          ctx.player.yaw = Math.atan2(-aim.x, -aim.z);
          ctx.player.pitch = Math.atan2(aim.y, Math.hypot(aim.x, aim.z)) * 0.5;
          if (f % 6 === 0) {
            const bone = Math.max(0, near.char.rig.bones.findIndex(b => b.region === 'chest'));
            const point = new V().setFromMatrixPosition(near.char.bones[bone].matrixWorld);
            ctx.enemies.applyDamage(near, { amount: 5, type: 'bullet', point, dir: point.clone().sub(ctx.player.eye).normalize(), force: smg.force ?? 20, source: 'smg', region: 'chest', bone });
          }
        }
        goreMs = 0; enemyMs = 0;
        await frame();
        const now = performance.now();
        if (f >= 60) {
          let physical = 0, down = 0;
          for (const e of ctx.enemies.alive) { if (e.physical) physical++; if (e.downed) down++; }
          const s = game.stats();
          rows.push({ step: ctx.physics.stepMs ?? 0, gore: goreMs, enemies: enemyMs, cpu: s.cpuMs ?? 0, between: now - last, physical, down, alive: ctx.enemies.alive.length });
        }
        last = now;
      }
      const col = k => rows.map(r => r[k]).sort((a, b) => a - b);
      const med = k => +col(k)[Math.floor(rows.length / 2)].toFixed(3);
      const p95 = k => +col(k)[Math.floor(rows.length * 0.95)].toFixed(3);
      const mean = k => +(rows.reduce((a, r) => a + r[k], 0) / rows.length).toFixed(2);
      results.push({
        count, physicalMean: mean('physical'), aliveMean: mean('alive'), downMean: mean('down'),
        step: med('step'), gore: med('gore'), enemies: med('enemies'), sum: +(med('step') + med('gore') + med('enemies')).toFixed(3),
        stepP95: p95('step'), cpu: med('cpu'), cpuP95: p95('cpu'), between: med('between'),
      });
    }
    return { contract, results };
  }, { COUNTS, FRAMES, CROWD });
}
