// What the kick and the dive do to a player who stands still: damage, how far the kick throws him, and how far each move
// carries the Advisor. Several tries each.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&autostart=1" --wait 1000 --timeout 400 \
//     --script tools/scripts/elite-advisor-numbers.mjs --out tools/out/<you>/numbers.png
import stage from './elite-advisor-stage.mjs';

export default async function (page, h) {
  const out = { kick: [], dive: [] };
  process.env.ADV_CLIP = '1';
  for (const move of ['kick', 'dive']) {
    process.env.ADV_MOVE = move;
    process.env.ADV_VIEW = 'player';
    for (let i = 0; i < 3; i++) {
      if (i > 0 || move === 'dive') {
        await page.evaluate(() => window.__op2.ctx.enemies.killAll('lab'));
        await h.sleep(300);
      }
      await stage(page, h);
      const before = await page.evaluate(move => {
        const { ctx } = window.__op2;
        const A = window.__adv;
        ctx.player.modifiers.invulnerable = false;
        ctx.player.heal?.(1000);
        ctx.player.addArmor?.(1000);
        const s = A.soldiers[0];
        const m = A.debug.moves;
        const at = ctx.player.position.clone();
        const n = window.__n = { at, hits: 0, damage: 0, from: s.e.position.clone(), far: 0 };
        // Raw damage as it arrives, before the armour takes its share.
        if (!window.__listening) {
          window.__listening = true;
          ctx.events.on('player:damaged', d => { window.__n.hits++; window.__n.damage += d.amount; });
        }
        n.hits = n.damage = 0;
        const ok = move === 'kick' ? m.kick(s) : m.dive(s, window.__side);
        return { ok };
      }, move);
      for (let k = 0; k < 30; k++) {
        await h.sleep(80);
        await page.evaluate(() => {
          const { ctx } = window.__op2;
          const n = window.__n;
          n.far = Math.max(n.far, Math.hypot(ctx.player.position.x - n.at.x, ctx.player.position.z - n.at.z));
        });
      }
      out[move].push(await page.evaluate(before => {
        const { ctx } = window.__op2;
        const n = window.__n;
        const e = window.__adv.soldiers[0].e;
        ctx.player.modifiers.invulnerable = true;
        return {
          started: before.ok, hits: n.hits, damage: +n.damage.toFixed(1), thrown: +n.far.toFixed(2),
          carried: +Math.hypot(e.position.x - n.from.x, e.position.z - n.from.z).toFixed(2),
        };
      }, before));
    }
  }
  return out;
}
