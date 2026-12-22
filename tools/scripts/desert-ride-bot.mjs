// Desert Raid, on wheels: a bot on the turret plays the ride in, the wall, or the way out, with pictures and a log of what was there.
// RIDE_FOR=<seconds> RIDE_EVERY=<seconds between pictures> RIDE_SKILL=0..1 (how much of the time it is on target)
// RIDE_GOD=1 no damage   RIDE_QUIST=1 Quist captured   RIDE_ARCH=0 it never shoots the arch   RIDE_LOOK=aft|fore: hold the camera, do not aim
//
//   node tools/shot.mjs --port <yours> --url "/?contract=desert_raid&autostart=1&beat=exfil" --script tools/scripts/desert-ride-bot.mjs --out tools/out/you/chase.png --w 1200 --h 750 --wait 200 --timeout 400
export default async function rideBot(page, h) {
  const env = process.env, total = Number(env.RIDE_FOR ?? 60), every = Number(env.RIDE_EVERY ?? 3);
  for (let i = 0; i < 240 && !(await page.evaluate(() => window.__op2?.campaign?.runner?.describe?.()?.beat)); i++) await h.sleep(150);
  await page.evaluate(o => {
    const op = window.__op2, dr = op.desertRaid, { ctx } = op, cv = dr.convoy;
    if (o.quist) { dr.quistCaptured = true; cv.setQuistCaptured(true); }
    const st = window.__ride = { t0: ctx.time.elapsed, fire: false, seen: [], hurt: {}, dmg: 0, minHull: 999, gaps: [], empty: 0, longest: 0, events: [], air: 0, deaths: 0 };
    const feed = ctx.hud.feed.bind(ctx.hud);
    ctx.hud.feed = (t, c) => { st.events.push([+(ctx.time.elapsed - st.t0).toFixed(1), t]); return feed(t, c); };
    const speak = op.campaign.ui.speak.bind(op.campaign.ui);
    op.campaign.ui.speak = (l, d) => { st.events.push([+(ctx.time.elapsed - st.t0).toFixed(1), 'SAY ' + l.id.replace('mission.desert_raid.', '')]); return speak(l, d); };
    const sig = op.campaign.runner.signal.bind(op.campaign.runner);
    op.campaign.runner.signal = n => { st.events.push([+(ctx.time.elapsed - st.t0).toFixed(1), 'SIG ' + n]); return sig(n); };
    const hurt = cv.damageConvoyHull.bind(cv);
    cv.damageConvoyHull = (a, f, s) => { st.hurt[s] = Math.round((st.hurt[s] ?? 0) + a); st.dmg += a; if (!o.god) hurt(a, f, s); };
    const isDown = ctx.input.isDown.bind(ctx.input);
    ctx.input.isDown = a => (a === 'fire' && cv.mounted ? st.fire : isDown(a));
    let wob = 0, tgt = null, hold = 0;
    ctx.render.beforeDraw?.add?.(() => {
      const dt = ctx.time.dt;
      if (op.campaign.runner.state === 'down') st.deaths = 1;
      if (!cv.mounted || dt <= 0) { st.fire = false; return; }
      st.minHull = Math.min(st.minHull, cv.hull);
      const eye = cv._turretPivot, near = cv.bandits.filter(b => b.alive && b.position.distanceTo(eye) < 90);
      const rig = cv.hauler;
      const any = near.length > 0 || rig.fighting;
      st.empty = any ? 0 : st.empty + dt; st.longest = Math.max(st.longest, st.empty);
      if (rig.fighting) st.gaps.push(+rig.gap.toFixed(1));
      if (o.look) { cv.setAim(cv.getTruckYaw() + (o.look === 'aft' ? Math.PI : 0), o.pitch ?? -0.03); return; }
      hold -= dt;
      const V = eye.constructor, at = new V();
      if (hold <= 0) {
        hold = 0.5 + Math.random() * 0.5;
        tgt = null;
        if (rig.fighting && (rig.state === 'needle' && o.arch)) tgt = { arch: true };
        else if (rig.fighting && (rig.move !== 'none' || near.length === 0 || Math.random() < 0.7)) {
          const open = p => !rig.broken.has(p) && (p !== 'driver' || rig.broken.has('plate'));
          const want = rig.move === 'charge' ? ['grille', 'tyreFL', 'tyreFR'] : rig.move === 'broadside' ? [rig.side < 0 ? 'tubesL' : 'tubesR'] : rig.move === 'plough' ? ['plough'] : ['driver', 'plate', 'gun', 'tank', 'tyreFR', 'grille'];
          tgt = { part: want.find(open) ?? 'grille' };
        } else if (near.length) tgt = { b: near.sort((a, b) => (b.plan === 'board') - (a.plan === 'board') || a.position.distanceTo(eye) - b.position.distanceTo(eye))[0] };
        else { const e = ctx.enemies.alive.filter(e => e.alive && e.position.distanceTo(eye) < 130).sort((a, b) => a.position.distanceTo(eye) - b.position.distanceTo(eye))[0]; if (e) tgt = { e }; }
        wob = (1 - o.skill) * 0.07;
        st.wx = (Math.random() - 0.5) * wob * 2; st.wy = (Math.random() - 0.5) * wob;
      }
      if (!tgt || (tgt.b && !tgt.b.alive) || (tgt.e && !tgt.e.alive)) { st.fire = false; hold = Math.min(hold, 0.15); return; }
      if (tgt.arch) at.set(6, 19.5, 338); else if (tgt.part) rig.partAt(tgt.part, at); else if (tgt.b) at.copy(tgt.b.center); else at.copy(tgt.e.center);
      const d = at.sub(eye), flat = Math.hypot(d.x, d.z);
      cv.setAim(Math.atan2(-d.x, -d.z) + st.wx, Math.atan2(d.y - 0.1, flat) + st.wy);
      st.fire = true;
    });
  }, { god: env.RIDE_GOD === '1', quist: env.RIDE_QUIST === '1', skill: Number(env.RIDE_SKILL ?? 0.8), arch: env.RIDE_ARCH !== '0', look: env.RIDE_LOOK ?? '', pitch: env.RIDE_PITCH ? Number(env.RIDE_PITCH) : undefined });
  if (env.RIDE_ENDING === '1') {
    await h.sleep(3500);
    await page.evaluate(() => window.__op2.campaign.runner.signal('dr:exfil_clear'));
  }
  const log = [];
  for (let t = 0; t <= total; t += every) {
    await h.shot('t' + String(Math.round(t)).padStart(3, '0'));
    const row = await page.evaluate(() => {
      const { ctx } = window.__op2, d = window.__op2.campaign.runner.describe(), cv = window.__op2.desertRaid.convoy, p = ctx.player.position, r = cv.hauler;
      return { t: +(ctx.time.elapsed - window.__ride.t0).toFixed(1), beat: d.beat, st: d.state, ph: cv.phase, at: [p.x, p.y, p.z].map(n => +n.toFixed(1)).join(' '), hull: Math.round(cv.hull), raiders: cv.bandits.map(b => `${b.kind[0]}${b.plan[0]}${Math.round(b.position.distanceTo(p))}`).join(' '),
        men: ctx.enemies.alive.length, rig: r.state === 'away' ? '' : `${r.state} ${r.move}${r.tell ? '?' : ''} gap${r.gap.toFixed(0)} lat${r.lat.toFixed(0)} hp${Math.round(r.frame)} off:${[...r.broken].join(',')}`, fps: Math.round(window.__op2.stats?.().fps ?? 0) };
    });
    log.push(Object.values(row).join(' | '));
    if (row.st === 'won') break;
    await h.sleep(every * 1000 - 120);
  }
  const s = await page.evaluate(() => { const r = window.__ride; return { hurt: r.hurt, dmg: Math.round(r.dmg), minHull: Math.round(r.minHull), longestEmpty: +r.longest.toFixed(1), gap: r.gaps.length ? [Math.min(...r.gaps), Math.max(...r.gaps)] : null, deaths: window.__op2.campaign.runner.deaths, killed: window.__op2.desertRaid.convoy.banditVehiclesDestroyed, events: r.events.map(e => e.join(' ')) }; });
  const left = await page.evaluate(() => {
    const d = window.__op2.ctx.world.objects.destruction, out = {};
    for (const c of d.allClusters()) { const k = (c.tag ?? c.kind).replace(/[.\d_].*/, ''); const o = out[k] ??= [0, 0, 0]; o[0]++; if (c.collapsed || !c.intactCount) o[1]++; o[2] += c.intactCount; }
    return out;
  });
  return { log, left: JSON.stringify(left), ...s };
}
