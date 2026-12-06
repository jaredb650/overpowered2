// How far each air kick throws a LIVE trooper (owner, 2026-12-06: the flying side kick must "fuck dudes up"), on the Test
// Range through tools/shot.mjs: the flying side kick, dive kick, flying knee, boost, dash and vault kicks, each on a fresh
// trooper with LIVE_HEALTH (default 400, so he lives), and for the side kick a file of three behind him (does he bowl them?).
// Per move: the chest's flat distance from where it was at the press to where it lies 2.5 s later, and its peak speed
// (3-frame mean, m/s).
//
//   node tools/shot.mjs --port <yours> --url "/?map=range" --w 960 --h 600 --timeout 600 --script tools/scripts/live-throws.mjs \
//     --out tools/out/<you>/live.png          (LIVE_ONLY=side,dive ... for some)
import { SCENES, makePg, prelude, KEYS_HELD } from './kick-parkour.mjs';

/** An air kick: a trooper `far` ahead, a jump (6.5 m/s up), then the key and F 0.16 s later (tools/scripts/air-kicks.mjs). */
const air = (key, far, file = false, run = false) => async (h, pg) => {
  await pg.ev(a => {
    const start = a.run ? 10 : 8;
    pg.put(0, start, -0.08);
    const kp = window.kp;
    kp.man(0, start - a.far);
    // The file behind him: three men, 3, 3.8 and 4.6 m on past him.
    if (a.file) for (const d of [3, 3.8, 4.6]) kp.man(d === 3.8 ? -0.25 : 0.25, start - a.far - d);
  }, { far, file, run });
  await h.sleep(3000);
  await pg.ev(() => window.kp.mark());
  if (run) {
    // A run-in: W for 0.25 s, then the jump, as a player comes at him (the press comes up close, at speed).
    await pg.sim('forward', true);
    await h.sleep(250);
    await pg.tap('jump');
    await h.sleep(130);
    await pg.sim('forward', false);
  } else {
    await pg.ev(() => {
      const P = window.__op2.ctx.player;
      P.launch(new P.velocity.constructor(0, 6.5, 0));
    });
    await h.sleep(160);
  }
  if (key) await pg.sim(key, true);
  await pg.tap('melee');
  await h.sleep(250);
  if (key) await pg.sim(key, false);
};

const MOVES = {
  sideOpen: air('forward', 8),
  side: air('forward', 8, true),
  sideRun: air('forward', 5, true, true),
  // kick-parkour.mjs's bowl: a run-in, the jump and F with him 1.3 m off, so the body reaches him before the boot does.
  sideClose: SCENES.bowl,
  dive: air(null, 4.5),
  diveRun: air(null, 5, false, true),
  knee: air('back', 2.6),
  kneeRun: air('back', 5, false, true),
  boost: SCENES.boost,
  dash: SCENES.dash,
  vault: SCENES.vaultOpen,
};

export default async function liveThrows(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.evaluate(n => {
    window.kpHealth = n;
    window.__op2.ctx.player.modifiers.invulnerable = true;
  }, Number(process.env.LIVE_HEALTH ?? 400));
  await page.evaluate(prelude);
  const pg = await makePg(page, h, false);
  const only = (process.env.LIVE_ONLY ?? '').split(',').filter(Boolean);
  const out = {};
  for (const [name, scene] of Object.entries(MOVES)) {
    if (only.length && !only.includes(name)) continue;
    await page.evaluate(() => {
      const { ctx } = window.__op2;
      const kp = window.kp;
      ctx.enemies.reset();
      window.__lab.spawner.clearBodies();
      kp.men.length = 0; kp.hits.length = 0; kp.kills.length = 0; kp.log.length = 0; kp.gore.length = 0;
      const P = ctx.player;
      P.velocity.set(0, 0, 0);
      P.jumpJet = false;
    });
    await scene(h, pg);
    for (const k of KEYS_HELD) await pg.sim(k, false);
    await h.sleep(2600);
    out[name] = await page.evaluate(() => {
      const kp = window.kp;
      const log = kp.log;
      const m0 = kp.m0[0];
      const end = log[log.length - 1];
      let peak = 0;
      for (let i = 3; i < log.length; i++) {
        const a = log[i - 3].men[0], b = log[i].men[0];
        const dt = log[i].t - log[i - 3].t;
        if (dt > 0) peak = Math.max(peak, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / dt);
      }
      return {
        hits: kp.hits.map(x => `${x.man}:${x.source}:${x.amount}`),
        alive: kp.men[0]?.alive ?? null,
        moved: +Math.hypot(end.men[0][0] - m0.x, end.men[0][2] - m0.z).toFixed(2),
        peak: +peak.toFixed(1),
        bowled: kp.hits.filter(x => x.source === 'bodyBowl').length,
        gore: kp.gore.filter(g => g.man === 0).map(g => `${g.fn} v=${g.velocity} cap=${g.maxThrow}`),
      };
    });
  }
  return out;
}
