// What are the soldiers' bodies doing while they fight? A bot plays Endless Humans on a frozen clock and every frame it writes down
// each soldier's posture next to whether he is firing, throwing or striking. Run it on two builds to compare them.
//
//   SP_LABEL=new node tools/shot.mjs --port <yours> --url "/?contract=outpost&autostart=1" --wait 0 --timeout 600 --quiet --w 480 --h 270 \
//     --script tools/scripts/soldier-postures.mjs --out tools/out/<you>/postures.png
//
// Settings: SP_SECONDS of play (default 150), SP_WALL real seconds at most (60), SP_SEED, SP_WAVE (start there, default 4), SP_LABEL. Writes <outDir>/postures.<label>.json.
// `firingInFear` must be 0: frames with an attack under way, and shots, from a man in a fear posture.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as steady from './lib/steady.mjs';

const SECONDS = Number(process.env.SP_SECONDS ?? 150);
const WALL = Number(process.env.SP_WALL ?? 60);
const LABEL = process.env.SP_LABEL ?? 'run';
const WAVE = Number(process.env.SP_WAVE ?? 4);

export const before = async page => {
  await steady.install(page, { seed: Number(process.env.SP_SEED ?? 1) });
  await page.addInitScript(() => {
    localStorage.setItem('op2.settings.v1', JSON.stringify({ music: 0 }));
    localStorage.setItem('op2.played.v1', '1');
  });
  await page.route(/\/audio\/(voice|chatter)\//, route => route.abort());
};

function install({ wave }) {
  const { ctx, game } = window.__op2;
  const p = ctx.player;
  const FEAR = new Set(['cower', 'cowerPlead', 'cowerHuddle', 'flee', 'fleeDuck', 'breather', 'fleeHurtLeft', 'fleeHurtRight', 'panicRun', 'panicRunLeft', 'panicRunRight', 'tend']);
  p.modifiers.invulnerable = true;
  ctx.weapons.modifiers.bottomlessMag = true;
  ctx.waves.jumpTo?.(wave);
  const rec = { frames: 0, hostileSeconds: 0, shots: 0, firingInFear: 0, shotsInFear: 0, first: null, postures: {}, attacking: {}, open: {}, panicked: {}, wounded: {}, kills: 0 };
  window.__sp = rec;
  const last = new Map();
  const add = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
  ctx.events.on('enemy:killed', () => rec.kills++);
  const inner = game.frame.bind(game);
  let shotAt = 0, aim = 0;
  game.frame = (...a) => {
    const f = rec.frames++;
    if (game.state !== 'playing' && game.state !== 'gameover') game.setState('playing');
    if (ctx.waves.phase === 'intermission' && ctx.waves.nextWaveIn > 1) ctx.waves.nextWaveIn = 1;
    let best = null, bd = 1e9;
    for (const e of ctx.enemies.alive) {
      const d = e.center.distanceToSquared(p.eye);
      if (d < bd && e.hasLos && !e.downed) { best = e; bd = d; }
    }
    // Fires one second in three, at a leg, a belly, a chest or an arm in turn, so men live long enough to be hurt and afraid.
    const on = f % 190 < 60;
    if (f % 190 === 0) aim++;
    if (best) {
      const off = [[-0.75, 0.1], [-0.12, 0], [0.12, 0], [0.12, 0.3]][aim % 4];
      const dx = best.center.x + Math.cos(best.yaw) * off[1] - p.eye.x, dy = best.center.y + off[0] - p.eye.y, dz = best.center.z - Math.sin(best.yaw) * off[1] - p.eye.z;
      p.yaw = Math.atan2(-dx, -dz);
      p.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    }
    ctx.input.simulate('fire', !!best && on);
    const leg = Math.floor(f / 110) % 4;
    ctx.input.simulate('left', leg === 0);
    ctx.input.simulate('right', leg === 2);
    ctx.input.simulate('forward', !best && leg % 2 === 1);
    // Drawn now and then: only what the bodies do is wanted, and drawing is most of a frame.
    const out = inner(f % 30 === 0);
    if (f % 30) ctx.render.scene.updateMatrixWorld();
    let hostile = 0;
    for (const s of ctx.enemies.outpost?.soldiers ?? []) {
      const e = s.e;
      if (!e.alive || e.downed || s.elite) continue;
      const name = e.char.anim.posture?.name;
      hostile += s.fighting ? 1 : 0;
      add(rec.postures, name);
      const fired = s.firedAt !== last.get(s) && s.firedAt > 0;
      last.set(s, s.firedAt);
      if (fired) rec.shots++;
      if (e.attack) add(rec.attacking, name);
      if (FEAR.has(name) && (e.attack || fired)) {
        rec.firingInFear++;
        if (fired) rec.shotsInFear++;
        rec.first ??= { f, name, attack: e.attack?.name, state: s.state };
      }
      if (s.state === 'panicked' && s.fighting) add(rec.panicked, (s.holdout ? 'holdout ' : s.spot ? 'cover ' : 'open ') + (s.task === 'move' ? 'moving ' : '') + name);
      if (s.fighting && !s.spot && s.task === 'hold' && s.state !== 'panicked') add(rec.open, name + (e.dist < 8 ? ' <8' : e.dist < 15 ? ' 8-15' : ' >15'));
      const b = s.injuries;
      if (!b.whole && s.fighting) add(rec.wounded, name);
    }
    if (hostile) rec.hostileSeconds += 0.016;
    return out;
  };
}

export default async function (page, { outDir }) {
  const log = process.env.SP_DEBUG ? m => console.error(m, Date.now() % 1e6) : () => {};
  log('loading');
  await steady.ready(page, { until: "window.__op2?.game?.state === 'playing'", timeout: 180000 });
  await page.evaluate(install, { wave: WAVE });
  log('playing');
  const t0 = Date.now();
  // Bounded by the wall clock as well: SP_WALL real seconds, whatever it has seen by then.
  for (let done = 0; done < SECONDS * 62.5 && Date.now() - t0 < WALL * 1000; done += 100) { await steady.frames(page, 100); log(done); }
  const rec = await page.evaluate(() => window.__sp);
  rec.wall = Math.round((Date.now() - t0) / 1000);
  rec.shotsPerMinute = Math.round(rec.shots / (rec.hostileSeconds / 60));
  writeFileSync(join(outDir, `postures.${LABEL}.json`), JSON.stringify(rec, null, 1));
  return rec;
}
