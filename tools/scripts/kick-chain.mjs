// Trigger for tools/sheet.mjs (a strip), tools/shot.mjs (numbers) or tools/clip.mjs (film with sound): the kick chain (owner,
// 2026-12-31; `CHAIN` in src/weapons/melee/kickData.ts) on the Test Range with real F presses. Built on kick-parkour.mjs.
//
//   CHAIN=lift node tools/sheet.mjs --port <yours> --url "/?map=range" --script tools/scripts/kick-chain.mjs \
//     --frames 180 --every 16 --pick 30 --w 960 --h 600 --out tools/out/<you>/lift.png
//   CHAIN=lift CHAIN_MEASURE=1 node tools/shot.mjs --port <yours> --url "/?map=range" --script tools/scripts/kick-chain.mjs ...
//
// CHAIN = lift (S, A, D, A, then no keys), chase (Sparta, F, F: run down twice), spin (S, A, W), axe (S, S, W), crowd (three men
// round you: no keys, A, D), knee (S, jump, S: the flying knee in a chain, a gun in hand), kneeBlade (the same with the katana),
// kneeSolo (jump, S). CHAIN_HEALTH=<n>: every man's health (default 400).
// A press comes `wait` s after the hit before it, as a player's would; the view follows the man as a player's does.
import { makePg, prelude } from './kick-parkour.mjs';

export const ROUTES = {
  lift: { men: [[0, 4.4]], steps: [['back'], ['left', 0.10], ['right', 0.10], ['left', 0.10], [null, 0.12]] },
  chase: { men: [[0, 4.4]], steps: [[null], [null, 0.16], [null, 0.2]] },
  spin: { men: [[0, 4.4]], steps: [['back'], ['left', 0.10], ['forward', 0.10]] },
  axe: { men: [[0, 4.4]], steps: [['back'], ['back', 0.10], ['forward', 0.10]] },
  crowd: { men: [[0, 4.3], [-2.6, 3.2], [2.0, 3.6]], steps: [[null], ['left', 0.1], ['right', 0.1]], still: true },
  knee: { men: [[0, 4.4]], steps: [['back'], ['jump', 0.14], ['back', 0.30]] },
  kneeBlade: { men: [[0, 4.4]], weapon: 'sword', steps: [['back'], ['jump', 0.14], ['back', 0.30]] },
  // One kick at a man, for looking at it (CHAIN_CLEAN=1 hides the lab's and the game's overlays).
  oneSparta: { men: [[0, 4.2]], steps: [[null]] },
  oneSide: { men: [[0, 3.6]], steps: [['forward']] },
  oneKnee: { men: [[0, 4.2]], steps: [['back']] },
  oneDive: { men: [[0, 1.8]], steps: [['jump'], [null, 0.15]] },
  oneFlySide: { men: [[0, 0]], steps: [['jump'], ['forward', 0.15]] },
  oneRound: { men: [[0, 4.1]], steps: [['left']] },
  oneTornado: { men: [[0, 3.6]], steps: [['jump'], ['left', 0.12]] },
  oneAxe: { men: [[0, 4.4]], steps: [['back'], ['back', 0.10]] },
  oneSpin: { men: [[0, 4.4]], steps: [['back'], ['back', 0.10], ['forward', 0.10]] },
  kneeSolo: { men: [[0, 4.4]], steps: [['jump'], ['back', 0.2]] },
};

/** In the page: presses each step on its moment and keeps the view on the man. */
export function drive({ steps, still }) {
  const { ctx } = window.__op2;
  const P = ctx.player;
  const kp = window.kp;
  const run = window.kc = { i: 0, from: ctx.time.elapsed, hits: 0, calls: [], down: [], slow: [], moves: [] };
  const say = ctx.hud.callout?.bind(ctx.hud);
  if (say && !ctx.hud.kcWrapped) {
    ctx.hud.kcWrapped = true;
    ctx.hud.callout = (t, tone) => { window.kc.calls.push([+(ctx.time.elapsed - kp.t0).toFixed(2), t]); say(t, tone); };
  }
  let last = null;
  const step = () => {
    if (window.kc !== run) return;
    requestAnimationFrame(step);
    const now = ctx.time.elapsed;
    const k = ctx.weapons.kicker;
    if (k.mode !== last) { last = k.mode; if (last) run.moves.push([+(now - kp.t0).toFixed(2), last]); }
    if (ctx.time.scale < 0.5) run.slow.push(performance.now());
    // Let a press go after two frames.
    for (const d of run.down) if (d.left-- === 0) { ctx.input.simulate(d.key, false); if (d.hold) ctx.input.simulate(d.hold, false); }
    run.down = run.down.filter(d => d.left >= 0);
    if (kp.hits.length > run.hits) { run.hits = kp.hits.length; run.from = now; }
    const s = steps[run.i];
    const need = run.needed ?? 0;
    if (s && run.hits >= need && now - run.from >= (s[1] ?? 0)) {
      if (s[0] === 'jump') {
        ctx.input.simulate('jump', true);
        run.down.push({ key: 'jump', left: 6 });
      } else {
        if (s[0]) ctx.input.simulate(s[0], true);
        ctx.input.simulate('melee', true);
        run.down.push({ key: 'melee', hold: s[0], left: 3 });
        run.needed = kp.hits.length + 1;
      }
      run.i++;
    }
    // The view on the man struck last (the first, before any), as a player's is.
    const man = kp.men[kp.hits.length ? kp.hits[kp.hits.length - 1].man : 0];
    if (!man || still || ctx.time.scale < 0.5) return;
    const c = kp.chest(man);
    const dx = c.x - P.eye.x; const dy = c.y - P.eye.y; const dz = c.z - P.eye.z;
    const flat = Math.hypot(dx, dz);
    if (flat < 0.5) return;
    let dyaw = Math.atan2(-dx, -dz) - P.yaw;
    while (dyaw > Math.PI) dyaw -= 2 * Math.PI;
    while (dyaw < -Math.PI) dyaw += 2 * Math.PI;
    P.yaw += dyaw * 0.14;
    P.pitch += (Math.max(-0.55, Math.min(0.3, Math.atan2(dy, flat) - 0.06)) - P.pitch) * 0.14;
  };
  requestAnimationFrame(step);
}

export default async function kickChain(page, h) {
  const name = process.env.CHAIN ?? 'lift';
  const route = ROUTES[name];
  if (!route) throw new Error(`CHAIN must be one of ${Object.keys(ROUTES).join(', ')}`);
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.evaluate(n => { window.kpHealth = n; }, Number(process.env.CHAIN_HEALTH ?? 400));
  await page.evaluate(prelude);
  const pg = await makePg(page, h, false);
  if (route.weapon) {
    await pg.ev(w => { const W = window.__op2.ctx.weapons; W.give(w); W.switchTo(w); }, route.weapon);
    await h.sleep(600);
  }
  await pg.ev(men => { window.pg.put(0, 6, -0.08); for (const [x, z] of men) window.kp.man(x, z); }, route.men);
  await h.sleep(3000);
  if (process.env.CHAIN_CLEAN) {
    await pg.ev(() => {
      const s = document.createElement('style');
      s.textContent = 'body > *:not(canvas) { opacity: 0 !important; } canvas { opacity: 1 !important; }';
      document.head.appendChild(s);
    });
  }
  await pg.ev(() => window.kp.mark());
  await page.evaluate(drive, route);
  if (!process.env.CHAIN_MEASURE) return { name };
  await h.sleep(Number(process.env.CHAIN_MS ?? 4500));
  return page.evaluate(n => {
    const kp = window.kp;
    const heights = {};
    for (const row of kp.log) if (row.kick) (heights[row.kick] ??= []).push(row.men[0][1]);
    return {
      name: n, moves: window.kc.moves, calls: window.kc.calls,
      slowMs: window.kc.slow.length ? Math.round(window.kc.slow.at(-1) - window.kc.slow[0]) : 0,
      hits: kp.hits.map(x => ({ t: x.t, man: x.man, source: x.source, amount: x.amount })), kills: kp.kills,
      health: kp.men.map(e => +e.health.toFixed(0)),
      path: kp.log.filter((_, i) => i % 6 === 0).map(r => `${r.t} me ${r.x},${r.z} him ${r.men[0].slice(0, 3)}`),
    };
  }, name);
}
