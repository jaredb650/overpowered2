// How often does a cornered man shoot himself in a run of Endless Humans? The gore-balance bot (gore-balance.mjs) plays the
// game's own waves to round 10 on a frozen clock, and this counts every cornered man (outpost/flight.ts `corner`): what the
// weights were (`cornerWeights(cornerFacts(...))`), what he did, and so the expected number of `self` reactions over the run.
//
//   SELF_CHASE=1 BAL_SEED=2 node tools/shot.mjs --port <yours> --url "/?contract=outpost&autostart=1" --wait 0 --timeout 3600 \
//     --quiet --script tools/scripts/self-rate.mjs --out tools/out/<you>/self.png
//
// SELF_CHASE=1: the bot does not shoot a running man; it walks at the nearest one instead, so it corners men the way a player
// hunting runners does (an upper bound). Without it the bot shoots whatever is nearest and in sight, runners included (a lower
// bound: most broken men die running). Writes <outDir>/self-rate.<label>.json.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

// gore-balance.mjs reads its settings when it loads: set this run's defaults (all ten rounds) first, then load it.
process.env.BAL_WAVES ??= '10';
process.env.BAL_FRAMES ??= '160000';
const load = () => import('./gore-balance.mjs');

export const before = async page => (await load()).before(page);

const CHASE = process.env.SELF_CHASE === '1';

const TRACK = `
  const { ctx, game } = window.__op2;
  const flight = await import('/src/enemies/outpost/flight.ts');
  const o = ctx.enemies.outpost;
  const p = ctx.player;
  const rec = window.__self = { corners: [], expected: 0, broke: 0, selves: 0, chase: ${CHASE} };
  const seenAt = new Map();
  const broke = new Set();
  const inner = game.frame.bind(game);
  game.frame = (...a) => {
    if (rec.chase && game.state === 'playing') {
      // The nearest running man: walk at him and hold fire, so he is caught (CORNERED, CAUGHT_SECONDS) and not shot.
      let run = null, rd = 1e9, other = false;
      for (const s of o.soldiers) {
        const e = s.e;
        if (!e?.alive) continue;
        const d = e.center.distanceToSquared(p.eye);
        if (s.fate === 'flee' && s.corner === 'none' && !s.released) { if (d < rd) { run = e; rd = d; } }
        else if (e.hasLos && d < 30 * 30) other = true;
      }
      if (run && !other) {
        const dx = run.center.x - p.eye.x, dy = run.center.y - p.eye.y, dz = run.center.z - p.eye.z;
        p.yaw = Math.atan2(-dx, -dz);
        p.pitch = Math.atan2(dy, Math.hypot(dx, dz));
        ctx.input.simulate('fire', false);
        for (const k of ['left', 'back', 'right']) ctx.input.simulate(k, false);
        ctx.input.simulate('forward', rd > 9);
      }
    }
    for (let i = 0; i < o.soldiers.length; i++) {
      const s = o.soldiers[i];
      if (!s.e) continue;
      if (s.fate === 'flee' && !s.released && !broke.has(s.e.uid)) { broke.add(s.e.uid); rec.broke++; }
      if (s.cornerAt > 0 && seenAt.get(i) !== s.cornerAt) {
        seenAt.set(i, s.cornerAt);
        const now = o.w.now;
        if (now - s.cornerAt > 0.5) continue;
        const timeout = s.fledAt >= 0 && now - s.fledAt > flight.FLEE_LIMIT;
        const f = flight.cornerFacts(o, s, timeout);
        const w = flight.cornerWeights(f);
        let total = 0;
        for (const r of flight.REACTIONS) total += w[r];
        const pSelf = total > 0 ? w.self / total : 0;
        rec.expected += pSelf;
        const did = s.corner !== 'none' ? s.corner : s.fake ? 'fake' : s.fate === 'surrender' ? 'surrender' : 'fight';
        if (did === 'self') rec.selves++;
        rec.corners.push({ t: Math.round(now), wave: ctx.waves?.wave, timeout, morale: Math.round(s.morale), pistol: f.pistol, executed: f.executed, dist: Math.round(s.e.dist), pSelf: Math.round(pSelf * 1000) / 1000, did, f });
      }
    }
    return inner(...a);
  };
`;

export default async function (page, h) {
  process.env.BAL_EVAL = TRACK;
  const label = process.env.BAL_LABEL ?? 'run';
  const res = await (await load()).default(page, h);
  const self = await page.evaluate(() => window.__self);
  const out = {
    label, chase: CHASE, seed: res.seed, ended: res.ended, wavesCleared: res.wavesCleared, gameSeconds: res.gameSeconds, kills: res.kills,
    menSeen: res.men?.seen, broke: self.broke, corners: self.corners.length,
    cornersSeen: self.corners.filter(c => !c.timeout).length,
    eligible: self.corners.filter(c => c.pSelf > 0).length,
    expectedSelf: Math.round(self.expected * 100) / 100, selves: self.selves,
    reactions: self.corners.reduce((m, c) => ((m[c.did] = (m[c.did] ?? 0) + 1), m), {}),
    list: self.corners,
  };
  writeFileSync(join(h.outDir, `self-rate.${label}.json`), JSON.stringify(out, null, 1));
  return out;
}
