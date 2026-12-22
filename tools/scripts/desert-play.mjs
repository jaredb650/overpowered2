// Plays Desert Raid's sections on foot (the Warren to the plane) with the player's own legs and guns, and writes down everything that
// looks like a glitch. It walks the soldiers' own routes, shoots what it can see, and where it has to cheat it says so under `cheats`.
//
//   PLAY=the_warren,pump_yard,high_terraces,salt_cave,the_plane node tools/shot.mjs --port <yours> \
//     --url "/?contract=desert_raid&autostart=1&beat=the_warren" --script tools/scripts/desert-play.mjs --out tools/out/you/play.png --w 1200 --h 750 --wait 500 --timeout 900 --quiet
//
//   PLAY         the beats to play, in order; start the URL at the first of them. It stops when the last one is left.
//   PLAY_HP=1    the player takes damage as written: `deaths` and `low` (lowest health) say how fair it is. Without it the damage is only
//                counted (`hurt`, `by`).
//   PLAY_RUSH=1  runs the route without stopping to shoot: what a player who sprints past everything does to the script.
//   PLAY_QUIST   capture | shoot | talk | near | far: what to do with Quist at the tail (default capture)
//   PLAY_EVERY   seconds between pictures (default 5)
//   PLAY_SKILL   0..1: how good a shot the bot is (default 0.6): misses, and a pause before each new man.
const BEATS = (process.env.PLAY ?? 'the_warren,pump_yard,high_terraces,salt_cave,the_plane').split(',');
const OPT = {
  hp: process.env.PLAY_HP === '1', rush: process.env.PLAY_RUSH === '1', quist: process.env.PLAY_QUIST ?? 'capture', skill: Number(process.env.PLAY_SKILL ?? 0.6),
};

/** The way through, a point at a time: x, y, z, and how near counts. */
const WAY = {
  the_warren: [[6, 0, 47], [11, 0, 37], [11.5, 0, 26], [10.5, 0, 18.5], [3, 0, 9], [4, 0, 0], [2, 0, -9], [0, 0, -13]],
  pump_yard: [[0, 0, -20], [-6, 0, -24], [-4, 0, -30], [-16, 0, -28], [-9, -2.1, -28], [-1, -5.5, -28], [0, -5.5, -36], [0, -5.5, -46], [0, -5.5, -56], [0, -5.5, -66], [0, -5.5, -76], [11.5, -5.5, -78], [11.4, -5.5, -81], [5, -2.6, -81], [-1, 0, -81]],
  high_terraces: [[0, 0, -90], [0, 3.6, -104], [0, 3.6, -116], [0, 3.6, -126], [0, 0, -139], [0, 0, -147]],
  salt_cave: [[0, -2.5, -158], [0, -2.5, -168], [0, -2.5, -178], [0, -2.5, -190], [0, 0, -202], [0, 0, -206]],
  the_plane: [[0, 0, -210], [0, 1.5, -219], [0, 1.5, -230], [0, 1.5, -237], [0, 1.5, -245], [0, 1.5, -250.5]],
};

function driver([ways, opt]) {
  const op = window.__op2, { ctx } = op, V = ctx.player.position.constructor;
  const runner = op.campaign.runner, host = op.campaign.host;
  const bot = (window.__bot = { on: true, log: [], cheats: [], odd: [], beats: {}, leg: 0, beat: null, clock: 0, stop: false });
  const r1 = n => Math.round(n * 10) / 10, at = p => [r1(p.x), r1(p.y), r1(p.z)];
  const note = (kind, what) => bot.log.push(`${bot.clock.toFixed(1)} ${bot.beat} ${kind}: ${what}`);
  const odd = (what, key = what) => { if (!bot.oddSeen.has(key)) { bot.oddSeen.add(key); bot.odd.push(`${bot.clock.toFixed(1)} ${bot.beat}: ${what}`); } };
  bot.oddSeen = new Set();
  const a = new V(), b = new V(), dir = new V(), down = new V(0, -1, 0);
  const hold = (k, on = true) => ctx.input.simulate(k, on);
  const stopKeys = () => { for (const k of ['forward', 'back', 'fire', 'left', 'right', 'jump', 'interact', 'melee', 'grenade', 'dash', 'stim']) hold(k, false); };
  bot.release = stopKeys;

  // ---- ears ----
  const signal = runner.signal.bind(runner);
  runner.signal = name => { note('signal', name); return signal(name); };
  const hostSquad = host.squad.bind(host);
  host.squad = (o, m) => { note('squad', `${o.tag} x${o.men.length} at ${m.at}`); return hostSquad(o, m); };
  const obj = host.objectives.bind(host);
  let lastObj = '';
  host.objectives = list => { const t = list.map(o => (o.done ? '[x]' : '[ ]') + o.text).join(' | '); if (t !== lastObj) { lastObj = t; note('objective', t); } return obj(list); };
  const ui = op.campaign.ui, speak = ui.speak.bind(ui);
  let talking = null;
  ui.speak = (line, done) => {
    if (talking) odd(`"${line.id.split('raid.')[1]}" starts over "${talking.split('raid.')[1]}"`);
    talking = line.id;
    note('says', line.id.split('raid.')[1]);
    return speak(line, () => { if (talking === line.id) talking = null; done(); });
  };
  const hush = ui.hush.bind(ui);
  ui.hush = () => { if (talking) note('cut', talking.split('raid.')[1]); talking = null; return hush(); };
  const feed = ctx.hud.feed.bind(ctx.hud);
  ctx.hud.feed = (t, c) => { note('feed', t); return feed(t, c); };
  const banner = ctx.hud.banner.bind(ctx.hud);
  ctx.hud.banner = (...x) => { note('banner', x[0]); return banner(...x); };

  const see = (from, x, y, z, slack = 0.7) => {
    dir.set(x - from.x, y - from.y, z - from.z);
    const far = dir.length();
    if (far < 0.5) return true;
    dir.divideScalar(far);
    const hit = ctx.physics.raycast(from, dir, far);
    return !hit || hit.distance > far - slack;
  };
  const inView = (x, y, z) => {
    const p = ctx.player, dx = x - p.eye.x, dz = z - p.eye.z;
    return Math.abs(Math.atan2(Math.sin(Math.atan2(-dx, -dz) - p.yaw), Math.cos(Math.atan2(-dx, -dz) - p.yaw))) < 0.75;
  };
  const men = new Map();
  ctx.events.on('enemy:spawned', ({ enemy: e }) => {
    queueMicrotask(() => {
      const p = ctx.player, d = e.position.distanceTo(p.position), tag = host.tagOf.get(e.uid) ?? '-';
      const s = bot.beats[bot.beat]; if (s) s.spawned++;
      men.set(e.uid, { tag, id: e.id, was: null, still: 0, air: 0, born: bot.clock });
      if (!e.scriptedNpc && d < 45 && e.position.y > -20 && inView(e.position.x, e.position.y + 1, e.position.z) && see(p.eye, e.position.x, e.position.y + 1.2, e.position.z)) odd(`${e.id} (${tag}) appears in plain sight ${r1(d)} m away at ${at(e.position)}`, `sight ${tag}`);
    });
  });
  ctx.events.on('enemy:killed', ({ enemy: e, damage }) => {
    const s = bot.beats[bot.beat]; if (!s) return;
    const by = /^ally/.test(damage?.source ?? '') ? 'ally' : /structural|crush|hazard|flood|tower/.test(`${damage?.source}${damage?.type}`) ? `world:${damage.source}` : 'player';
    s.kills[by] = (s.kills[by] ?? 0) + 1;
    men.delete(e.uid);
  });

  // ---- the body ----
  const FLOOR = 1e5;
  const real = ctx.player.takeDamage;
  ctx.player.takeDamage = function hurt(d) {
    const s = bot.beats[bot.beat];
    if (s) { s.hurt += d.amount ?? 0; const k = d.source ?? d.type; s.by[k] = Math.round((s.by[k] ?? 0) + (d.amount ?? 0)); }
    return real.call(this, opt.hp ? d : { ...d, amount: 0 });
  };

  let route = null, target = null, pause = 0, shake = 0, legClock = 0, lastPos = null, still = 0, reroute = 0, strafe = 1, strafeAt = 0;
  import('/src/enemies/outpost/routes.ts').then(m => { route = new m.Route(); });
  const newRoute = (x, y, z) => {
    a.copy(ctx.player.position); a.y += 0.1;
    bot.i = 1;
    return ctx.enemies.outpost.routes.find(a, b.set(x, y + 0.1, z), route) ? route.count : 0;
  };
  const walkTo = (x, y, z) => {
    const p = ctx.player.position;
    if (reroute <= 0) { bot.points = route ? newRoute(x, y, z) : 0; reroute = 1.5; }
    let tx = x, tz = z;
    if (bot.points > 1) {
      while (bot.i < route.count && Math.hypot(route.x[bot.i] - p.x, route.z[bot.i] - p.z) < 0.9) bot.i++;
      if (bot.i < route.count) { tx = route.x[bot.i]; tz = route.z[bot.i]; } else reroute = 0;
    }
    ctx.player.yaw = Math.atan2(-(tx - p.x), -(tz - p.z));
    ctx.player.pitch = 0;
    hold('forward', true);
  };
  const pick = () => {
    let best = null, score = Infinity;
    const eye = ctx.player.eye;
    for (const e of ctx.enemies.alive) {
      if (e.scriptedNpc || e.nonHostile || e.surrendered) continue;
      const d = e.center.distanceTo(eye);
      if (d > 60) continue;
      if (!see(eye, e.center.x, e.center.y, e.center.z) && !see(eye, e.center.x, e.center.y + 0.5, e.center.z)) continue;
      if (d < score) { score = d; best = e; }
    }
    return best;
  };
  const quistJob = dt => {
    const sp = op.desertRaid?.setpieces, p = ctx.player;
    if (!sp || sp.quistState === 'inactive') return false;
    const q = sp.quistPosition, d = q.distanceTo(p.position);
    if (bot.qs !== sp.quistState) { bot.qs = sp.quistState; note('quist', `${sp.quistState} (${r1(d)} m)`); }
    if (!['speech', 'wait_tail', 'grenade_warning', 'suicide_draw', 'suicide_temple'].includes(sp.quistState)) return false;
    if (target) return false;
    const dx = q.x - p.eye.x, dz = q.z - p.eye.z;
    p.yaw = Math.atan2(-dx, -dz); p.pitch = Math.atan2(q.y + 1.3 - p.eye.y, Math.hypot(dx, dz));
    bot.qt = (bot.qt ?? 0) + dt;
    const want = opt.quist;
    const range = want === 'far' ? 10.5 : want === 'near' ? 4.5 : 2.2;
    hold('forward', d > range && want !== 'far');
    if (sp.quistState === 'wait_tail') { hold('forward', true); return true; }
    if (want === 'capture') hold('interact', d < 3.4);
    if (want === 'talk') hold('interact', bot.qt % 3 < 0.15);
    if (want === 'talk' && bot.qt > 9) hold('fire', (bot.pulse = !bot.pulse));
    if (want === 'shoot' && bot.qt > 2) hold('fire', (bot.pulse = !bot.pulse));
    if (want === 'far') { hold('back', d < 11); }
    if (want === 'near' && sp.quistState === 'grenade_warning') { hold('forward', false); hold('back', true); hold('dash', (bot.pulse = !bot.pulse)); }
    return true;
  };

  let last = performance.now(), sampleIn = 0;
  const tick = now => {
    requestAnimationFrame(tick);
    const dt = Math.min((now - last) / 1000, 0.25); last = now;
    if (op.game.state !== 'playing' && op.game.state !== 'dead') return;
    bot.clock += dt;
    const beat = runner.beat?.id ?? 'none', p = ctx.player;
    if (beat !== bot.beat) { bot.beat = beat; bot.leg = 0; legClock = 0; still = 0; reroute = 0; note('BEAT', beat); }
    const s = (bot.beats[beat] ??= { seconds: 0, hurt: 0, by: {}, spawned: 0, kills: {}, most: 0, quiet: 0, longestQuiet: 0, low: 999, deaths: 0, slow: 0 });
    s.seconds += dt; s.most = Math.max(s.most, ctx.enemies.alive.length); if (dt > 0.034) s.slow++;
    if (p.alive) s.low = Math.min(s.low, Math.round(p.health));
    if (!p.alive) { stopKeys(); bot.shy = false; legClock = 0; return; }
    if (p.position.y < -12) odd(`the player fell out of the world at ${at(p.position)}`);
    // ---- who is standing on nothing, buried, or stuck ----
    sampleIn -= dt;
    if (sampleIn <= 0) {
      sampleIn = 0.5;
      for (const e of ctx.enemies.alive) {
        const m = men.get(e.uid); if (!m || e.scriptedNpc || e.pinned || e.airborne || e.downed) continue;
        const floor = ctx.physics.raycast(b.copy(e.position).setY(e.position.y + 0.7), down, 30);
        const gap = floor ? floor.distance - 0.7 : 99;
        if (gap > 0.6 && Math.abs(e.velocity.y) < 0.5) m.air++; else m.air = 0;
        if (m.air === 3) odd(`${e.id} (${m.tag}) stands on nothing at ${at(e.position)}, floor ${gap > 90 ? 'none' : `${r1(gap)} m below`}`, `air ${e.uid}`);
        if (e.position.y < -7.5) odd(`${e.id} (${m.tag}) is under the world at ${at(e.position)}`, `under ${e.uid}`);
      }
    }
    if (!bot.on || !route) return;
    reroute -= dt; strafeAt -= dt;
    if (strafeAt <= 0) { strafe = Math.random() < 0.5 ? -1 : 1; strafeAt = 0.8 + Math.random(); }
    const seen = opt.rush ? null : pick();
    if (seen !== target) { target = seen; pause = seen ? 0.15 + (1 - opt.skill) * 0.5 : 0; }
    if (p.parked) { stopKeys(); return; }
    if (seen) s.quiet = 0; else { s.quiet += dt; s.longestQuiet = Math.max(s.longestQuiet, Math.round(s.quiet)); }
    const { weapons } = ctx, ammo = weapons.ammo(weapons.current);
    if (ammo.mag === 0 && ammo.reserve > 0) { hold('reload', (bot.rp = !bot.rp)); } else hold('reload', false);
    if (ammo.mag === 0 && ammo.reserve === 0) { const other = [...weapons.owned].find(w => { const n = weapons.ammo(w); return w !== 'knife' && w !== 'satchel' && n.mag + n.reserve > 0; }); if (other) weapons.switchTo(other); else odd('out of ammunition for everything'); }
    // Hurt, he does what a person does: a stim if he has one, and back the way he came, jinking, until it has come back.
    if (opt.hp) {
      const was = bot.shy;
      bot.shy = p.health < 48 ? true : p.health > 88 ? false : bot.shy;
      hold('stim', bot.shy && !was && (bot.prick = !bot.prick));
      if (bot.shy) {
        if (!was) { bot.shyFor = 0; s.shy = (s.shy ?? 0) + 1; }
        bot.shyFor += dt;
        const way = ways[beat], home = way?.[Math.max(0, bot.leg - (bot.shyFor > 3 ? 2 : 1))];
        if (home && bot.shyFor < 9) { hold('fire', false); hold('left', strafe < 0); hold('right', strafe > 0); hold('dash', Math.floor(bot.clock * 2.2) % 3 === 0); walkTo(...home); return; }
      }
      hold('dash', !!seen && Math.floor(bot.clock * 1.4) % 4 === 0);
    }
    if (target) {
      const e = target, d = e.center.distanceTo(p.eye);
      pause -= dt; shake += dt * 7;
      const miss = (1 - opt.skill) * 0.022;
      const dx = e.center.x - p.eye.x, dy = e.center.y + 0.25 - p.eye.y, dz = e.center.z - p.eye.z;
      p.yaw = Math.atan2(-dx, -dz) + Math.sin(shake) * miss; p.pitch = Math.atan2(dy, Math.hypot(dx, dz)) + Math.cos(shake * 1.3) * miss;
      // The machine gun runs on a held trigger. Anything else wants a pull a shot.
      const auto = weapons.current === 'flail' || weapons.current === 'piledriver';
      hold('fire', pause <= 0 && ammo.mag > 0 && (auto || (bot.pull = !bot.pull)));
      // A shield does not care about bullets: close with it, kick it open, or put a grenade behind it.
      bot.on1 = bot.on1uid === e.uid ? (bot.on1 ?? 0) + dt : 0; bot.on1uid = e.uid;
      const stubborn = bot.on1 > 2.5;
      hold('forward', stubborn && d > 1.6);
      hold('melee', stubborn && d < 2.6 && (bot.kick = !bot.kick));
      hold('grenade', stubborn && d > 6 && Math.floor(bot.on1 * 2) % 9 === 0);
      if (bot.on1 > 40) { odd(`${e.id} (${host.tagOf.get(e.uid)}) could not be killed in 40 s at ${at(e.position)}, health ${Math.round(e.health)}`, `stub ${e.uid}`); }
      hold('left', d > 6 && strafe < 0); hold('right', d > 6 && strafe > 0);
      legClock += dt * 0.2;
      return;
    }
    hold('fire', false); hold('left', false); hold('right', false); hold('melee', false); hold('grenade', false);
    if (weapons.current !== 'flail') { const f = weapons.ammo('flail'); if (weapons.owned.has('flail') && f.mag + f.reserve > 0) weapons.switchTo('flail'); }
    if (beat === 'the_plane' && quistJob(dt)) return;
    const way = ways[beat];
    if (!way) { stopKeys(); return; }
    const leg = way[Math.min(bot.leg, way.length - 1)];
    if (Math.hypot(leg[0] - p.position.x, leg[2] - p.position.z) < 2.6 && Math.abs(leg[1] - p.position.y) < 1.8) {
      if (bot.leg < way.length - 1) { bot.leg++; legClock = 0; reroute = 0; still = 0; }
      else { hold('forward', false); legClock += dt; }
    } else { walkTo(...leg); legClock += dt; }
    // Shoved or drawn off the route by the fight: go on from the point of it he is nearest to.
    if (legClock > 9 && !bot.relocated) {
      let near = bot.leg, best = Infinity;
      way.forEach((w, i) => { const d = Math.hypot(w[0] - p.position.x, (w[1] - p.position.y) * 3, w[2] - p.position.z); if (d < best) { best = d; near = i; } });
      bot.relocated = true; if (near !== bot.leg) { bot.leg = near; legClock = 0; reroute = 0; }
    }
    if (legClock < 1) bot.relocated = false;
    // ---- stuck ----
    if (!lastPos || Math.hypot(p.position.x - lastPos[0], p.position.z - lastPos[1]) > 0.5) { lastPos = [p.position.x, p.position.z]; still = 0; }
    else {
      still += dt;
      hold('jump', still > 1.2 && Math.floor(still * 4) % 4 === 0);
      if (still > 2.5 && still < 4) hold(strafe > 0 ? 'left' : 'right', true);
    }
    // At the last point of the plane there is nothing to walk to: a shut door or a man left alive holds the run up, and that is worth seeing.
    if (legClock > (bot.leg >= way.length - 1 ? 45 : 22)) {
      const n = Math.min(bot.leg + 1, way.length - 1), t = way[n];
      bot.cheats.push(`${bot.clock.toFixed(1)} ${beat}: stuck at ${at(p.position)} on the way to ${leg}; put at ${t} (left: ${JSON.stringify(runner.describe().tags)})`);
      if (bot.leg >= way.length - 1) bot.gaveUp = true;
      p.teleport(new V(t[0], t[1] + 0.1, t[2]), p.yaw);
      bot.leg = n; legClock = 0; still = 0; reroute = 0;
    }
  };
  requestAnimationFrame(tick);
}

export default async function desertPlay(page, h) {
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
  page.on('console', m => { if (m.type() === 'error' || (m.type() === 'warning' && /campaign|desert|mission/i.test(m.text()))) errors.push(m.text().slice(0, 300)); });
  const read = () => page.evaluate(() => { const d = window.__op2?.campaign?.runner?.describe?.(); return d ? { beat: d.beat, state: d.state } : null; });
  for (let i = 0; i < 240 && !(await read())?.beat; i++) await h.sleep(250);
  await page.evaluate(driver, [WAY, OPT]);
  const every = Number(process.env.PLAY_EVERY ?? 5) * 1000;
  let n = 0, next = Date.now(), over = 0;
  const seen = new Set();
  const until = Date.now() + Number(process.env.PLAY_LIMIT ?? 780) * 1000;
  while (Date.now() < until) {
    await h.sleep(500);
    const d = await read();
    if (!d) continue;
    seen.add(d.beat);
    if (d.state === 'down') {
      await page.evaluate(() => { const b = window.__bot.beats[window.__bot.beat]; b.deaths++; window.__bot.log.push(`${window.__bot.clock.toFixed(1)} ${window.__bot.beat} DIED`); });
      await h.shot(`${String(n++).padStart(2, '0')}-${d.beat}-died`);
      await h.sleep(1200);
      await page.evaluate(() => { window.__bot.release(); window.__bot.leg = 0; window.__op2.campaign.redeploy(); });
      over++;
      if (over > 12) break;
      continue;
    }
    if (!BEATS.includes(d.beat) && [...seen].some(b => BEATS.includes(b))) break;
    if (Date.now() >= next) { next = Date.now() + every; await h.shot(`${String(n++).padStart(2, '0')}-${d.beat}`); }
    if (await page.evaluate(() => window.__bot.gaveUp === true)) { await h.shot(`${String(n++).padStart(2, '0')}-gave-up`); break; }
  }
  const out = await page.evaluate(() => { const { log, cheats, odd, beats } = window.__bot; for (const b of Object.values(beats)) { b.seconds = Math.round(b.seconds); b.hurt = Math.round(b.hurt); delete b.quiet; } return { beats, cheats, odd, log, end: window.__op2.campaign.runner.describe() }; });
  return { ...out, errors };
}
