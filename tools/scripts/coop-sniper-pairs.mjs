// Co-op proof: The Crucible's sniper pairs as a guest sees them (src/enemies/swarmPair.ts): the same bodies and plates, and the beam up
// only just before the shot while the Spotter lives, all the time once he is dead.
//
//   node tools/shot.mjs --port <port> --w 1280 --h 720 --wait 500 --timeout 400 --script tools/scripts/coop-sniper-pairs.mjs --out <dir>/pairs.png
import { kit, live, startParty } from './coop-kit.mjs';

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [], facts: {} };
  const { check, progress, shot } = kit(outDir, 'coop-sniper-pairs', out, sleep);
  const party = await startParty(host, { transport: process.env.COOP_NET ?? 'loop', players: 2, mode: 'crucible', progress, sleep, out });
  try {
    await live(party, { enemies: 2 });
    const { guest, pages } = party;
    progress('a pair');
    await host.evaluate(async () => {
      const { ctx } = window.__op2, m = ctx.enemies;
      ctx.waves.update = () => {};
      for (const e of [...m.alive]) m.despawn(e);
      const { preloadPairs } = await import('/src/enemies/outpost/variants/index.ts');
      await preloadPairs(ctx);
      for (let i = 0; i < 3; i++) m.spawner.spawnPack(['sniper', 'trooper']);
    });
    await Promise.all(pages.map(p => p.evaluate(() => {
      const { ctx } = window.__op2, open = new Map();
      window.__aims = [];
      ctx.player.takeDamage = () => {};
      (function tick() {
        const now = performance.now();
        for (const e of ctx.enemies.alive) if (e.id === 'sniper') {
          let a = open.get(e.uid);
          if (e.attack?.name === 'snipe' && e.attackPhase === 'windup') { if (!a) open.set(e.uid, (a = { t: now, on: 0 })); if (e.laser >= 0 && !a.on) a.on = now; a.end = now; }
          else if (a) { window.__aims.push({ aim: Math.round(a.end - a.t), beam: a.on ? Math.round(a.end - a.on) : 0 }); open.delete(e.uid); }
        }
        requestAnimationFrame(tick);
      })();
    })));
    await sleep(25000);
    const who = () => Promise.all(pages.map(p => p.evaluate(() => window.__op2.ctx.enemies.alive.map(e => `${e.id}:${e.variantCode}:${e.char.archetype}:${e.plates.length}`).sort())));
    const [h, g] = await who();
    check(h.length === 6 && h.every(x => !x.includes(':0:')) && JSON.stringify(h) === JSON.stringify(g), 'The guest sees the same men, dressed the same', { h, g });
    const full = a => a.filter(x => x.aim > 1000);
    const lit = (await Promise.all(pages.map(p => p.evaluate(() => window.__aims.splice(0))))).map(full);
    check(lit.every(a => a.length > 0 && a.filter(x => x.beam < 750).length >= a.length * 0.6), 'With his Spotter there his beam shows only just before the shot, on both screens', lit);
    await shot(guest, 'guest');
    await host.evaluate(() => { const m = window.__op2.ctx.enemies; for (const e of [...m.alive]) if (e.id === 'trooper') m.applyDamage(e, { amount: 9000, type: 'bullet', point: e.center.clone(), dir: window.__op2.ctx.player.forward.clone(), force: 5, source: 'harrow', region: 'head', bone: 4 }); });
    await sleep(4000);
    await Promise.all(pages.map(p => p.evaluate(() => { window.__aims.length = 0; })));
    await sleep(15000);
    const alone = (await Promise.all(pages.map(p => p.evaluate(() => window.__aims)))).map(full);
    check(alone.every(a => a.length > 0 && a.every(x => x.beam > 1000)), 'Without him it is up the whole time he aims, on both screens', alone);
  } finally {
    await party.close?.();
  }
  return out;
}
