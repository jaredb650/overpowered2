// The swordsmen of Overtime in the real game (docs/notes/duelists.md), fought by a bot on the Test Range:
//
//   WHO=retainer PLAY=fence SECS=25 node tools/shot.mjs --port <PORT> --url "/?map=range" --script tools/scripts/duel-live.mjs \
//     --out tools/out/<job>/fence.png --timeout 200
//
// PLAY=fence   parries every blow on time and cuts him while he reels (EXEC=1: and executes him when he kneels)
//      guard   holds the guard up and never parries      mash  swings without stopping
//      guns    holds fire with GUN from GAP metres        rocket  a rocket every 1.2 s, at him (AT=wall: at the floor beside him)
//      stand   does nothing                               kick    kicks him
//      spam    taps the parry button six times a second and nothing else
//      human   presses as a person does: EYES=glint sees the glint and reacts (REACT s, give or take), EYES=swing goes by the
//              sword itself; the button is held for a person's length of time (HOLD=a,b), KEEP metres off him. `human` in the line: what came of each
// SHOTS=n     that many pictures over the run, `<out>-<k>.png`. MORTAL=1: the player can be hurt. Prints one JSON line.
const env = (k, d) => process.env[k] ?? d;
const O = {
  who: env('WHO', 'retainer'), play: env('PLAY', 'fence'), secs: Number(env('SECS', '20')), gun: env('GUN', 'smg'), gap: Number(env('GAP', '9')),
  blade: env('BLADE', 'sword'), at: env('AT', 'him'), exec: env('EXEC', '0') === '1', mortal: env('MORTAL', '0') === '1', both: env('BOTH', '0') === '1',
  second: env('SECOND', '0') === '1',
  eyes: env('EYES', 'glint'), react: Number(env('REACT', '0.25')), hold: env('HOLD', '0.08,0.34').split(',').map(Number), keep: Number(env('KEEP', '3.4')),
};
const SHOTS = Number(env('SHOTS', '6'));

export default async function duel(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.evaluate(async O => {
    const lab = window.__lab, { ctx } = window.__op2, P = ctx.player, V = P.position.constructor;
    // The bodies load on request, as Overtime asks for them.
    await ctx.characters.load(['ot_retainer', 'ot_incumbent']);
    lab.settings.god = false;
    P.modifiers.invulnerable = false;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    P.teleport(new V(0, 0.1, 5), 0);
    lab.draw(O.play === 'guns' ? O.gun : O.play === 'rocket' ? 'rocket' : O.play === 'fists' ? 'fists' : O.blade);
    const one = id => lab.spawner.duelist(id, 'on', new V(id === 'retainer' ? -1 : 2, 0, O.both ? -9 : -7));
    const duels = O.both ? [one('retainer'), one('incumbent')] : [one(O.who)];
    if (!duels[0]) { console.error('[duel] no body'); return; }
    const m = window.__duels, input = ctx.input;
    const log = (window.__duel = { t0: ctx.time.elapsed, events: [], stats: m.stats, minHp: 1e9, hurt: 0, frames: [], done: null });
    if (O.second) for (const d of duels) { d.e.health = d.e.maxHealth * 0.5; d.fencer.hurt(d.e.health); }
    const t = () => +(ctx.time.elapsed - log.t0).toFixed(2);
    let held = {}, lastState = '', hpWas = P.health;
    const down = (a, on) => { if (!!held[a] !== on) { input.simulate(a, on); held[a] = on; } };
    const tap = {};
    const press = (a, s = 0.04) => { if (!tap[a]) { down(a, true); tap[a] = ctx.time.elapsed + s; } };
    let nextTap = 0, rocketAt = 0;
    // A person: sees something, presses a moment later, and lets go when his finger does.
    const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(6.283 * Math.random());
    log.human = [];
    let due = null, pressedAt = -9, heldFor = 0;
    if (O.play === 'human') for (const d of duels) {
      const { tell, deliver } = d;
      d.tell = crush => {
        tell.call(d, crush);
        if (O.eyes === 'glint') due = ctx.time.elapsed + Math.max(0.15, Math.min(0.45, O.react + gauss() * 0.045));
        else {
          const next = d.fencer.data?.strikes?.find(k => k.at > d.fencer.t);
          if (next) due = ctx.time.elapsed + Math.max(0, next.at - d.fencer.t - 0.11 + gauss() * 0.07);
        }
      };
      d.deliver = (p, id, from) => {
        const met = deliver.call(d, p, id, from);
        log.human.push([id.replace('duel_', ''), met, +(ctx.time.elapsed - pressedAt).toFixed(3), +heldFor.toFixed(2)]);
        return met;
      };
    }
    const tick = () => {
      requestAnimationFrame(tick);
      const now = ctx.time.elapsed;
      for (const a in tap) if (now >= tap[a]) { down(a, false); delete tap[a]; }
      log.frames.push(ctx.time.realDt);
      if (P.health < hpWas - 0.01) { log.hurt += hpWas - P.health; log.events.push([t(), 'hurt', +(hpWas - P.health).toFixed(0)]); }
      if (!O.mortal && P.health < 60) P.heal(100, false);
      hpWas = P.health;
      const d = duels.find(x => x.e.alive && !x.dead);
      if (!d) { log.done ??= t(); for (const a in held) down(a, false); return; }
      const f = d.fencer, e = d.e;
      const s = f.state === 'act' ? f.act : f.state;
      if (s !== lastState) { log.events.push([t(), s, +(e.position.distanceTo(P.position)).toFixed(1), Math.round(e.health), Math.round(f.composure)]); lastState = s; }
      // Look at him.
      const aim = d.e.center.clone();
      if (O.play === 'rocket' && O.at === 'wall') { aim.copy(e.position); aim.x += 1.9; }
      const to = aim.sub(P.eye);
      if (!e.scriptedNpc) { P.yaw = Math.atan2(-to.x, -to.z); P.pitch = Math.atan2(to.y, Math.hypot(to.x, to.z)); }
      const dist = Math.hypot(e.position.x - P.position.x, e.position.z - P.position.z);
      if (O.play === 'fence') {
        const strikes = f.data?.strikes ?? [];
        const next = strikes.find(k => k.at > f.t);
        const soon = next && next.at - f.t < 0.12 && next.at - f.t > 0.02 && dist < next.reach + 1.4;
        const iai = (f.act === 'iai' && f.t < 0.1) || (f.state === 'draw' && f.t > f.hold - 0.1);
        const rush = f.state === 'charge' && dist < 3;
        if (soon || iai || rush) press('aim', 0.05);
        else if (f.kneeling && O.exec) { down('forward', dist > 1.7); if (dist < 2.4) press('melee', 0.06); }
        else if (f.open) { down('forward', dist > 2.2); if (now > nextTap) { press('fire', 0.03); nextTap = now + 0.27; } }
        else down('forward', dist > 3.4);
      } else if (O.play === 'human') {
        if (due !== null && now >= due) {
          due = null;
          pressedAt = now;
          heldFor = O.hold[0] + Math.random() * (O.hold[1] - O.hold[0]);
          delete tap.aim;
          press('aim', heldFor);
        } else if (f.open && !tap.aim) { down('forward', dist > 2.2); if (now > nextTap) { press('fire', 0.05); nextTap = now + 0.34; } }
        else { down('forward', dist > O.keep + 1); down('back', dist < O.keep - 1.5); }
      } else if (O.play === 'spam') { down('forward', dist > 3); if (now > nextTap) { press('aim', 0.05); nextTap = now + 0.16; } }
      else if (O.play === 'guard') { down('aim', true); down('forward', dist > 3); }
      else if (O.play === 'mash') { down('forward', dist > 2.2); if (now > nextTap) { press('fire', 0.03); nextTap = now + 0.25; } }
      else if (O.play === 'kick') { down('forward', dist > 2); if (now > nextTap && dist < 2.6) { press('melee', 0.05); nextTap = now + 1; } }
      else if (O.play === 'guns') { if (/mattock|shotgun|deuce|sabot|sprig|judge/.test(O.gun)) { if (now > nextTap) { press('fire', 0.04); nextTap = now + 0.18; } } else down('fire', true); down('back', dist < O.gap); down('left', Math.sin(now * 0.9) > 0.3); down('right', Math.sin(now * 0.9) < -0.3); ctx.weapons.refillMagazines?.(); }
      else if (O.play === 'rocket' && now > rocketAt) { press('fire', 0.06); rocketAt = now + 1.2; ctx.weapons.refillMagazines?.(); }
    };
    requestAnimationFrame(tick);
  }, O);
  const base = Math.max(1, SHOTS);
  for (let k = 0; k < base; k++) {
    await h.sleep((O.secs * 1000) / base);
    if (SHOTS) await h.shot(`${O.who}-${O.play}-${k}`);
    if (await page.evaluate(() => window.__duel?.done !== null && window.__duel?.done !== undefined) && k > 0) break;
  }
  const r = await page.evaluate(() => {
    const l = window.__duel, m = window.__duels;
    if (!l) return null;
    const f = l.frames.slice(60).sort((a, b) => a - b);
    const d = m.duels[0];
    return {
      done: l.done, stats: l.stats, hurt: Math.round(l.hurt), hp: d ? Math.round(d.e.health) : 0, comp: d ? Math.round(d.fencer.composure) : 0,
      plates: d ? d.e.plates.filter(p => p.hp > 0).length : 0, ms: { p50: +(f[f.length >> 1] * 1000).toFixed(1), p99: +(f[Math.floor(f.length * 0.99)] * 1000).toFixed(1) },
      where: d && (() => {
        const { ctx } = window.__op2, P = ctx.player.position, e = d.e, V = P.constructor, out = new V();
        const flow = ctx.world.nav.flowDirection(e.position, out);
        return { him: e.position.toArray().map(x => +x.toFixed(1)), you: P.toArray().map(x => +x.toFixed(1)), mode: e.mode, face: e.face, pace: +e.pace.toFixed(2), v: +Math.hypot(e.velocity.x, e.velocity.z).toFixed(2), los: e.hasLos, path: +(e.pathDist ?? 0).toFixed(1), nav: +ctx.world.nav.pathDistance(e.position).toFixed(1), flow, dir: out.toArray().map(x => +x.toFixed(2)), stuck: e.stuck, walk: { ...d.fencer.walk }, sense: { ...d.sense }, ground: ctx.world.nav.groundHeight(P.x, P.y + 0.5, P.z) };
      })(),
      human: l.human?.length ? {
        n: l.human.length, share: Object.fromEntries(['parry', 'block', 'broken', 'hit', 'miss'].map(k => [k, l.human.filter(h => h[1] === k).length])),
        each: l.human.map(h => h.join(' ')),
      } : undefined,
      events: l.events.slice(0, 160).map(e => e.join(' ')),
    };
  });
  console.log(`[duel] ${JSON.stringify(r)}`);
  return r;
}
