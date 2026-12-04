// Are they afraid of the flamethrower? Endless Humans on the Kill House, the talk bot (chatter-talk.mjs) holding one gun the whole
// run: FIRE_GUN=kiln (the flamethrower), kiln with FIRE_THERMITE=1, or a rifle (FIRE_GUN=harrow) to compare. Logs what the men did
// about it (outpost/fireFear.ts) and what they said (chatter/fire.ts, notice.ts):
//
//   fire lines heard     noticing the hose or thermite, a friend catching fire, begging, "Kill him now!" and its answers
//   surrenders, routs    `enemy:broken` by fate; fall-backs: the squads' "fallback" drills and lines
//   distance             every second, the mean distance from the player of fighting men who see him, and the share inside the
//                        hose's line (fireFear.ts `KEEP`)
//   pushes               "Kill him now!" rushes ordered (`squad:fireRush`), orders stopped at the line, men who backed off
//
//   FIRE_GUN=kiln FIRE_THERMITE=1 TALK_SEED=1 TALK_SECONDS=300 TALK_NEAR=5 TALK_FAR=10 node tools/shot.mjs --port <yours> \
//     --url "/?map=killhouse&autostart=1" --script tools/scripts/chatter-fire.mjs --wait 500 --timeout 600 --w 1280 --h 720 \
//     --out tools/out/chatter-fire/probe/kiln-thermite-s1.png
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import talk, { before as talkBefore } from './chatter-talk.mjs';

const GUN = process.env.FIRE_GUN ?? 'kiln';
const THERMITE = process.env.FIRE_THERMITE === '1';
const tag = process.env.TALK_TAG ?? `${GUN}${THERMITE ? '-thermite' : ''}-s${process.env.TALK_SEED ?? 1}`;

export const before = talkBefore;

/** In the page: the loadout, and the watch on what the men do. */
function arm({ gun, thermite }) {
  const { ctx } = window.__op2;
  const w = ctx.weapons;
  w.setLoadout([gun], 4);
  if (gun !== w.current) w.switchTo(gun);
  if (thermite) {
    w.grantMod('kilnThermite');
    w.fitMod('kilnThermite', true);
  }
  const o = ctx.enemies.outpost;
  const watch = { broken: { flee: 0, surrender: 0 }, rushes: 0, drills: {}, dist: [], inside: 0, samples: 0, fallbackLines: 0, t0: ctx.time.elapsed };
  window.__fire = watch;
  ctx.events.on('enemy:broken', b => { watch.broken[b.fate]++; });
  ctx.events.on('squad:fireRush', () => { watch.rushes++; });
  ctx.events.on('squad:drill', d => { watch.drills[d.drill] = (watch.drills[d.drill] ?? 0) + 1; });
  ctx.events.on('comms:line', l => { if (l.kind === 'fallback') watch.fallbackLines++; });
  const p = ctx.player;
  const sample = () => {
    if (watch.stop) return;
    let sum = 0, n = 0, inside = 0;
    for (const s of o.soldiers) {
      if (s.fighting && s.e.alive) {
        watch.men = (watch.men ?? 0) + 1;
        if (s.fireLevel > 0) watch.facing = (watch.facing ?? 0) + 1;
        if (s.sees || s.e.hasLos) watch.los = (watch.los ?? 0) + 1;
        watch.morale = (watch.morale ?? 0) + s.morale;
      }
      if (!s.fighting || !s.e.alive || !(s.sees || s.e.hasLos)) continue;
      const d = s.e.position.distanceTo(p.position);
      if (d > 45) continue;
      sum += d;
      n++;
      if (d < 14) inside++;
    }
    if (n > 0) {
      watch.dist.push(+(sum / n).toFixed(1));
      watch.inside += inside;
      watch.samples += n;
    }
    setTimeout(sample, 1000);
  };
  setTimeout(sample, 1000);
  return { current: w.current, thermite: w.fitted.has('kilnThermite') };
}

export default async function fire(page, h) {
  const started = Date.now();
  let ok = false;
  while (!ok && Date.now() - started < 120000) {
    await page.evaluate(() => { const g = window.__op2?.game; if (g?.state === 'paused') g.setState('playing'); }).catch(() => {});
    ok = await page.evaluate(() => window.__op2?.game?.state === 'playing' && !!window.__op2?.ctx?.enemies?.outpost?.comms).catch(() => false);
    if (!ok) await h.sleep(300);
  }
  if (!ok) return { booted: false };
  const armed = await page.evaluate(arm, { gun: GUN, thermite: THERMITE });
  const summary = await talk(page, h);
  const watch = await page.evaluate(() => {
    const w = window.__fire;
    w.stop = true;
    const o = window.__op2.ctx.enemies.outpost;
    return { ...w, stats: { ...o.fireStats }, talk: { ...o.comms.talk.fire.stats }, returns: { ...o.comms.talk.returns.stats }, held: window.__op2.ctx.weapons.current };
  });
  const data = JSON.parse(await import('node:fs').then(fs => fs.readFileSync(join(h.outDir, `talk-${process.env.TALK_TAG ?? `endless-s${process.env.TALK_SEED ?? 1}`}.json`), 'utf8')));
  const heard = data.lines.filter(l => l.played);
  const FIRE_KINDS = new Set(['fireWatch', 'fireWatchReply', 'fireBeg', 'fireRush', 'fireRefuse', 'fireForce', 'fireGo']);
  const isFireRow = l => FIRE_KINDS.has(l.kind) || /\.(fire|therm|burned)\./.test(l.row ?? '');
  const fireHeard = heard.filter(isFireRow);
  const mean = a => (a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : null);
  const out = {
    gun: GUN, thermite: THERMITE, armed, held: watch.held, seconds: summary.seconds, wave: summary.wave, kills: summary.bot?.kills,
    fireLinesSaid: data.lines.filter(isFireRow).length, fireLinesHeard: fireHeard.length,
    fireKinds: Object.entries(fireHeard.reduce((m, l) => ((m[l.kind] = (m[l.kind] ?? 0) + 1), m), {})),
    fireExamples: [...new Set(fireHeard.map(l => `${l.kind}: ${l.text}`))].slice(0, 25),
    surrenders: watch.broken.surrender, routs: watch.broken.flee, fallbackDrills: watch.drills.retreat ?? 0, fallbackLines: watch.fallbackLines,
    rushDrills: watch.drills.rush ?? 0, fireRushes: watch.rushes,
    meanDistanceSeeing: mean(watch.dist), shareInsideHoseLine: +(watch.inside / Math.max(1, watch.samples)).toFixed(3),
    menSamples: watch.men ?? 0, facingHose: watch.facing ?? 0, withSight: watch.los ?? 0, meanMorale: +((watch.morale ?? 0) / Math.max(1, watch.men ?? 0)).toFixed(1),
    fireStats: watch.stats, fireTalk: watch.talk, linesHeardPerMinute: summary.heardPerMinute,
  };
  writeFileSync(join(h.outDir, `fire-${tag}.json`), JSON.stringify(out, null, 1));
  return out;
}
