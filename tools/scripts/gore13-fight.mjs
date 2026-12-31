// A rough fight on the Test Range: live men in waves, every kind of gun, grenades and a blade, for TICKS frames on a fixed clock.
// Answers with any error, the slowest frames, and what was left hanging. &gore13=0 for the old build.
export { before } from './gore13.mjs';
export default async function fight(page) {
  const o = { ticks: +(process.env.TICKS ?? 2400), arch: (process.env.ARCH ?? 'trooper,husk,brute,elite_trooper,riot').split(',') };
  await page.waitForFunction(() => window.__op2?.game.state === 'playing' && !!window.__lab, null, { timeout: 125000 });
  return page.evaluate(async o => {
    const { ctx, game } = window.__op2, lab = window.__lab, p = ctx.player, V = p.eye.constructor;
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    lab.settings.overlay = lab.settings.progression = false;
    p.modifiers.invulnerable = true;
    ctx.enemies.reset(); lab.spawner.clearBodies();
    p.teleport(new V(0, 0.1, 9), 0);
    const guns = ['shotgun', 'harrow', 'smg', 'judge', 'sword', 'mattock', 'autocannon', 'sabot', 'rocket', 'deuce', 'trommel'].filter(g => { try { ctx.weapons.give(g); return true; } catch { return false; } });
    const men = [], times = [], errors = [], most = { flaps: 0, live: 0, free: 0 };
    let kills = 0;
    ctx.events.on('enemy:killed', () => { kills++; });
    for (let n = 0; n < o.ticks; n++) {
      if (n % 90 === 0 && men.filter(e => e.alive).length < 10) for (let i = 0; i < 3; i++) { const e = lab.spawner.place(o.arch[(n / 90 + i) % o.arch.length], new V((i - 1) * 2.2 + Math.sin(n) * 2, 0, 3 - (n % 3)), 'on'); if (e) men.push(e); }
      if (n % 240 === 0) { ctx.weapons.switchTo(guns[(n / 240) % guns.length]); ctx.weapons.refillMagazines(); }
      if (n % 60 === 0) ctx.weapons.refillMagazines();
      const target = men.filter(e => e.alive).sort((a, b) => a.position.distanceToSquared(p.eye) - b.position.distanceToSquared(p.eye))[0];
      if (target) {
        const b = target.char.bones[[2, 4, 11, 5][Math.floor(n / 50) % 4]], t = new V().setFromMatrixPosition(b.matrixWorld).sub(p.eye);
        p.yaw = Math.atan2(-t.x, -t.z); p.pitch = Math.atan2(t.y, Math.hypot(t.x, t.z));
      }
      ctx.input.simulate('fire', n % 14 < 6);
      if (n % 400 === 200) ctx.input.simulate('grenade', true); if (n % 400 === 203) ctx.input.simulate('grenade', false);
      const t = performance.now();
      try { tick(1 / 60); frame(true); } catch (e) { errors.push(`${n}: ${e.stack?.slice(0, 400)}`); if (errors.length > 4) break; }
      times.push(performance.now() - t);
      const s = ctx.gore.flaps?.stats; if (s) { most.flaps = Math.max(most.flaps, s.count); most.live = Math.max(most.live, s.live); most.free = Math.max(most.free, s.free); }
      if (n % 30 === 0) await new Promise(f => setTimeout(f));
    }
    const s = [...times].sort((a, b) => a - b), q = f => +s[Math.floor(s.length * f)].toFixed(1);
    return { kills, spawned: men.length, errors, cpu: { median: q(0.5), p95: q(0.95), p99: q(0.99), max: +s.at(-1).toFixed(1) }, most, gore: ctx.gore.stats(), gl: ctx.render.renderer.getContext().getError(), guns };
  }, o);
}
