// Co-op proof: a guest's Mortar Rack barrages on the host's screen. The six shells of an HE barrage land in the same places
// on both, the host takes the damage (nothing refused), and a barrage cut short by leaving the Frame flies as many shells there.
//   node tools/shot.mjs --port <yours> --timeout 200 --script tools/scripts/coop-mortar.mjs --out tools/out/<you>/coop-mortar.png
import { kit, live, startParty } from './coop-kit.mjs';

export default async function (host, { sleep, outDir }) {
  const out = { checks: [], errors: [], consoleErrors: [], screenshots: [] };
  const { check, progress, shot } = kit(outDir, 'coop-mortar', out, sleep);
  const party = await startParty(host, { mode: 'crucible', players: 2, out, progress, sleep });
  await live(party, { enemies: 1 });
  const guest = party.pages[1];
  for (const page of [host, guest]) await page.evaluate(() => {
    const { ctx } = window.__op2;
    window.__hits = [];
    window.__thumps = 0;
    const explode = ctx.combat.explode.bind(ctx.combat);
    ctx.combat.explode = (p, spec) => {
      if (spec.source?.startsWith('frame_mortar')) window.__hits.push([+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), !!spec.cosmetic]);
      return explode(p, spec);
    };
    const play = ctx.audio.play.bind(ctx.audio);
    ctx.audio.play = (id, o) => { if (id === 'mgl_shot') window.__thumps++; return play(id, o); };
  });
  await guest.evaluate(() => {
    const { ctx, game } = window.__op2;
    const s = ctx.world.playerSpawns[0];
    ctx.progression.frame.board(s.position.clone(), s.yaw, Infinity, false, { shoulders: ['mortarRack'] });
    if (game.state !== 'playing') game.setState('playing');
  });
  await sleep(1200);
  const key = down => guest.evaluate(d => window.__op2.ctx.input.simulate('grenade', d), down);
  const read = async () => ({ guest: await guest.evaluate(() => ({ hits: window.__hits, thumps: window.__thumps })), host: await host.evaluate(() => ({ hits: window.__hits, thumps: window.__thumps })) });
  const clear = () => Promise.all([host, guest].map(p => p.evaluate(() => { window.__hits = []; window.__thumps = 0; })));
  const barrage = async leaveAfter => {
    await clear();
    await key(true);
    await sleep(300);
    await key(false);
    if (leaveAfter) { await sleep(leaveAfter); await guest.evaluate(() => window.__op2.ctx.progression.frame.leave(true)); }
    await sleep(2600);
    if (!leaveAfter) await shot(host, 'host-view');
    await sleep(2600);
    return read();
  };

  out.whole = await barrage(0);
  const { guest: g, host: h } = out.whole;
  const apart = g.hits.map((p, i) => h.hits[i] ? Math.hypot(p[0] - h.hits[i][0], p[1] - h.hits[i][1], p[2] - h.hits[i][2]) : Infinity);
  check(g.hits.length === 6 && h.hits.length === 6 && h.hits.every(p => p[3]), 'six shells land on both screens, the host drawing a copy', out.whole);
  check(Math.max(...apart) < 0.1, 'in the same six places', apart);
  check(h.thumps === 6, 'the host hears six tubes', h.thumps);

  // Five barrages of cluster are more blasts than anything a Frame did before: the host takes every claim.
  await guest.evaluate(() => { window.__op2.ctx.progression.frame.guns.shoulders[0].clock.roundIndex = 2; });
  await clear();
  for (let i = 0; i < 4; i++) { await key(true); await sleep(250); await key(false); await sleep(800); }
  await sleep(4000);
  out.cluster = await read().then(r => ({ guest: r.guest.hits.length, host: r.host.hits.length }));
  check(out.cluster.guest === 576 && out.cluster.host === 576, 'four cluster barrages, 576 bomblets on both', out.cluster);
  out.refused = await host.evaluate(() => { const v = window.__op2.ctx.coop?.world?.validator ?? window.__op2.ctx.coop?.world?.context?.validator; return v ? { refused: v.refused, clamped: v.clamped } : null; });
  check(!!out.refused && !out.refused.refused.flood && !out.refused.clamped, 'the host refused no claim as too many and cut none', out.refused);

  await guest.evaluate(() => { window.__op2.ctx.progression.frame.guns.shoulders[0].clock.roundIndex = 0; });
  out.cut = await barrage(180);
  check(out.cut.guest.hits.length > 0 && out.cut.guest.hits.length < 6 && out.cut.host.hits.length === out.cut.guest.hits.length,
    'leaving the Frame mid-barrage stops it on both screens at the same shell', { guest: out.cut.guest.hits.length, host: out.cut.host.hits.length });
  return out;
}
