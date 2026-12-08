// A bot that plays Endless Humans with the player's own keys: it aims with a reaction delay and a little error, strafes,
// dashes, walks the soldiers' own routes to men it cannot see, falls back when hurt, throws grenades and kicks. It cannot
// die: a death is counted (with what did it) and it is put back on full health with two seconds of grace, so a run measures
// how deadly the fight is without ending. Everything it sees is written down per round on `window.__eb`.
//
// Used by tools/scripts/elite-play.mjs (measured rounds) and elite-showcase.mjs (video).
//
// cfg: { style: 'mixed'|'headshot'|'explosive'|'melee'|'fire'|'camp'|'rounds', react: s, error: degrees, turn: rad/s,
//        loadout: weapon ids, grenades, armour, mortal: false }

export const DEFAULTS = { style: 'mixed', react: 0.28, error: 0.7, turn: 9, ease: 14, grenades: 4, armour: 50, hideAt: 42, eliteBias: 3 };

export async function install(page, cfg = {}) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__op2.ctx.enemies?.outpost, null, { timeout: 240000 });
  await page.evaluate(driver, { ...DEFAULTS, ...cfg });
}

/** Runs in the page. */
async function driver(cfg) {
  const op = window.__op2;
  const { ctx, game } = op;
  const V = ctx.player.position.constructor;
  const o = ctx.enemies.outpost;
  const routesMod = await import('/src/enemies/outpost/routes.ts');
  const tacMod = await import('/src/enemies/outpost/elite/tactics.ts').catch(() => null);
  const route = new routesMod.Route();
  const player = ctx.player;
  const input = ctx.input;

  const LOADOUTS = {
    mixed: ['harrow', 'thresher', 'rocket', 'sword', 'flail'],
    headshot: ['harrow', 'thresher', 'awl', 'sword'],
    explosive: ['harrow', 'thresher', 'rocket', 'mgl', 'sword'],
    melee: ['harrow', 'thresher', 'rocket', 'sword'],
    fire: ['harrow', 'thresher', 'rocket', 'kiln', 'sword'],
    camp: ['harrow', 'thresher', 'rocket', 'flail', 'sword'],
    vertical: ['harrow', 'thresher', 'rocket', 'flail', 'sword'],
    air: ['harrow', 'thresher', 'rocket', 'sword', 'flail'],
    rounds: ['harrow', 'thresher', 'piledriver', 'sabot', 'rocket'],
  };
  const loadout = cfg.loadout ?? LOADOUTS[cfg.style] ?? LOADOUTS.mixed;
  const arm = () => {
    ctx.weapons.setLoadout(loadout, cfg.grenades);
  };
  arm();

  const bot = (window.__eb = {
    on: true, cfg, rounds: [], cur: null, warnings: {}, notes: [], adaptLog: [], cheats: [], recent: [], frames: 0,
    state: { target: null, mode: 'seek' },
  });

  const now = () => ctx.time.elapsed;
  const unitOf = e => e?.def?.id ?? e?.id ?? 'unknown';
  const isElite = e => typeof unitOf(e) === 'string' && unitOf(e).startsWith('elite_');
  const soldier = e => o.soldiers.find(s => s.e === e) ?? null;
  const inc = (obj, key, by = 1) => { obj[key] = (obj[key] ?? 0) + by; };
  const R = () => bot.cur;

  const newRound = wave => ({
    wave, t0: now(), t1: null, deaths: [], hurt: {}, hurtTotal: 0, shots: {}, hits: { elite: 0, garrison: 0 }, kills: {}, killsBy: {},
    eliteKillHits: {}, headshots: 0, teams: [], wiped: [], abandoned: 0, spawned: {}, events: {}, said: {}, advisorMoves: {},
    peakElites: 0, peakHostile: 0, stalls: [], offNav: [], forced: null, grenades: 0, melee: 0, minDist: {},
  });

  const hitsOn = new WeakMap();
  const on = (name, fn) => ctx.events.on(name, fn);
  on('wave:start', w => { bot.cur = newRound(w.wave); bot.rounds.push(bot.cur); resupply(); });
  on('wave:clear', w => { const r = R(); if (r && r.wave === w.wave) r.t1 = now(); });
  on('weapon:fired', w => { if (R()) inc(R().shots, w.weapon); });
  on('enemy:hit', h => {
    const r = R();
    if (!r) return;
    const e = h.enemy;
    if (h.damage.source === 'burn') return;
    if (isElite(e)) r.hits.elite++; else r.hits.garrison++;
    hitsOn.set(e, (hitsOn.get(e) ?? 0) + 1);
  });
  on('enemy:killed', k => {
    const r = R();
    if (!r) return;
    const u = unitOf(k.enemy);
    inc(r.kills, u);
    inc(r.killsBy, k.damage?.source ?? '?');
    if (k.headshot) r.headshots++;
    if (isElite(k.enemy)) (r.eliteKillHits[u] ??= []).push(hitsOn.get(k.enemy) ?? 0);
  });
  on('player:damaged', d => {
    const r = R();
    if (!r) return;
    r.hurtTotal += d.amount;
    inc(r.hurt, d.type, d.amount);
  });
  on('elite:team', t => R()?.teams.push({ type: t.team, men: t.men, at: Math.round(now() - R().t0) }));
  on('elite:teamWiped', t => R()?.wiped.push({ type: t.team, at: Math.round(now() - R().t0) }));
  on('elite:abandoned', () => { if (R()) R().abandoned++; });
  on('elite:spawned', s => {
    const r = R();
    if (!r) return;
    inc(r.spawned, s.unit);
    // The specialty is claimed as he enlists, before this event.
    const special = soldier(s.enemy)?.elite?.special;
    if (special) (r.specials ??= []).push(special);
  });
  on('elite:adapt', a => bot.adaptLog.push({ what: a.what, on: a.on, round: a.round, at: Math.round(now()) }));
  for (const name of ['elite:fire', 'elite:roll', 'elite:foam', 'elite:mercy', 'elite:deserter', 'elite:rescue', 'elite:minigun', 'elite:advisorMove']) {
    on(name, p => {
      const r = R();
      if (!r) return;
      const kind = p?.phase ?? p?.step ?? p?.what ?? p?.move ?? '';
      inc(r.events, `${name.slice(6)}${kind ? ':' + kind : ''}`);
    });
  }
  on('comms:line', l => { const r = R(); if (r && l.enemy && isElite(l.enemy)) inc(r.said, l.concept ?? l.key ?? 'line'); });
  // Why a rescue was called off, and what set off a "player's flash".
  const survivalMod = await import('/src/enemies/outpost/elite/survival.ts');
  const sv = survivalMod.survivalOf(o.elite.modules);
  bot.aborts = [];
  bot.flashes = [];
  on('elite:rescue', p => {
    if (!sv || p.what !== 'abort') return;
    const r = sv.rescue.active.find(a => a.casualty?.e === p.enemy);
    if (!r) return;
    const d = r.dragger, c = r.casualty;
    bot.aborts.push({
      wave: R()?.wave, phase: r.phase, secs: +(now() - r.startedAt).toFixed(1), inPhase: +(now() - r.since).toFixed(1),
      screen: !!r.screen, smoke: r.smokeAt >= 0, dragHealth: d ? +(d.e.health / d.e.maxHealth).toFixed(2) : null, dragDown: d ? !!(d.downed || d.e.downed || !d.e.alive) : null,
      job: d?.elite?.survival?.job, ragdoll: !!c.e.downed, gap: d ? +d.e.position.distanceTo(c.e.position).toFixed(1) : null,
      playerToCas: +c.e.position.distanceTo(player.position).toFixed(1), playerToDrag: d ? +d.e.position.distanceTo(player.position).toFixed(1) : null,
    });
  });
  on('flashbang:bang', b => bot.flashes.push({ wave: R()?.wave, returned: b.returned, d: +b.position.distanceTo(player.position).toFixed(1) }));
  on('weapon:flash', () => bot.flashes.push({ wave: R()?.wave, weapon: true }));
  const origWarn = console.warn.bind(console);
  console.warn = (...a) => { inc(bot.warnings, String(a[0]).slice(0, 160)); origWarn(...a); };

  // A death is counted, not suffered.
  const heart = player.secondHeartHook;
  let graceUntil = 0;
  const lastHurtBy = { source: '?' };
  const take = player.takeDamage;
  player.takeDamage = function hurt(d) {
    lastHurtBy.source = d.source ?? d.type;
    return take.call(this, d);
  };
  player.secondHeartHook = () => {
    if (heart?.()) return true;
    if (cfg.mortal) return false;
    const r = R();
    r?.deaths.push({ by: lastHurtBy.source, at: Math.round((now() - r.t0) * 10) / 10 });
    player.health = player.maxHealth;
    player.modifiers.invulnerable = true;
    graceUntil = now() + 2;
    return true;
  };

  function resupply() {
    ctx.weapons.addAmmo(1);
    ctx.weapons.refillMagazines?.();
    ctx.weapons.grenades = cfg.grenades;
    player.health = player.maxHealth;
    if (cfg.armour) player.addArmor(cfg.armour);
  }

  // ------------------------------------------------------------------------------------------- senses
  const from = new V(), to = new V(), dir = new V(), tmp = new V();
  const bonesOf = new WeakMap();
  const bone = (e, region) => {
    const char = e.char;
    let m = bonesOf.get(char);
    if (!m) {
      const defs = char.rig?.bones ?? [];
      m = { head: defs.findIndex(b => b.region === 'head' && b.hit), chest: defs.findIndex(b => b.region === 'chest' && b.hit) };
      bonesOf.set(char, m);
    }
    return m[region];
  };
  const point = (e, region, out) => {
    const i = bone(e, region);
    if (i >= 0 && e.char.bones[i]) {
      e.char.bones[i].getWorldPosition(out);
      if (region === 'head') out.y += 0.07;
      return out;
    }
    return out.copy(e.position).setY(e.position.y + (region === 'head' ? 1.65 : 1.15));
  };
  const clear = (a, b) => {
    dir.subVectors(b, a);
    const d = dir.length();
    if (d < 0.01) return true;
    dir.multiplyScalar(1 / d);
    return !ctx.physics.raycast(a, dir, d - 0.15);
  };

  const machineAt = v => v.paintCenter ?? v.center ?? v.position ?? null;
  const view = new Map();
  let senseAt = 0;
  const sense = () => {
    if (now() < senseAt) return;
    senseAt = now() + 0.12;
    view.clear();
    for (const e of ctx.enemies.alive) {
      const s = soldier(e);
      if (s?.surrendered) continue;
      const head = point(e, 'head', to);
      const seesHead = clear(player.eye, head);
      const seesChest = clear(player.eye, point(e, 'chest', tmp));
      view.set(e, { seen: seesHead || seesChest, head: seesHead, chest: seesChest, d: e.position.distanceTo(player.position), downed: !!s?.downed });
    }
    // Aircraft and tanks, and the Captured Frame boss (not in the enemy list).
    const machines = [...(ctx.enemies.vehicles?.live ?? []), ...(o.waves.overtimeLoop?.capturedFrames?.frames ?? [])];
    for (const v of machines) {
      if (!v.alive || v.retired) continue;
      const p = machineAt(v);
      if (!p) continue;
      // Its own hull is not cover: look a little short of its middle.
      tmp.copy(p).lerp(player.eye, Math.min(0.4, 3.5 / Math.max(1, p.distanceTo(player.eye))));
      const seen = clear(player.eye, tmp);
      view.set(v, { seen, head: false, chest: seen, d: p.distanceTo(player.position), vehicle: true });
    }
  };

  // ------------------------------------------------------------------------------------------- choosing
  let target = null, acquired = 0, aimHead = false, errX = 0, errY = 0, errAt = 0;
  const score = (e, v) => {
    let s = v.d;
    if (!v.seen) s += 100;
    if (v.downed) s += 60;
    if (v.vehicle) s += 15;
    if (e.attackPhase && e.attackPhase !== 'idle') s -= 5;
    if (isElite(e)) s -= cfg.eliteBias;
    if (unitOf(e) === 'elite_brute' || unitOf(e) === 'elite_advisor') s -= 8;
    if (e === target) s -= 4;
    return s;
  };
  const choose = () => {
    let best = null, bestS = Infinity;
    for (const [e, v] of view) {
      if (!v.vehicle && !ctx.enemies.alive.includes(e)) continue;
      const s = score(e, v);
      if (s < bestS) { bestS = s; best = e; }
    }
    if (best !== target) {
      target = best;
      acquired = now();
      aimHead = cfg.style === 'headshot' ? true : Math.random() < 0.3;
    }
  };

  // ------------------------------------------------------------------------------------------- acting
  const held = new Set();
  const hold = (k, down) => {
    if (down === held.has(k)) return;
    if (down) held.add(k); else held.delete(k);
    input.simulate(k, down);
  };
  const taps = [];
  const tap = (k, frames = 3) => { if (!held.has(k)) { hold(k, true); taps.push([k, frames]); } };
  const releaseTaps = () => {
    for (let i = taps.length - 1; i >= 0; i--) if (--taps[i][1] <= 0) { hold(taps[i][0], false); taps.splice(i, 1); }
  };
  const stopAll = () => { for (const k of [...held]) hold(k, false); taps.length = 0; };

  let switchAt = 0, grenadeAt = 0, meleeAt = 0, dashAt = 0, jumpAt = 0, strafeDir = 1, strafeAt = 0, trigger = 0;
  const ammoOf = id => { const a = ctx.weapons.ammo(id); return a.mag + a.reserve; };
  const wantWeapon = (e, v) => {
    const has = id => loadout.includes(id) && (id === 'sword' || ammoOf(id) > 0);
    const d = v?.d ?? 20;
    if (v?.vehicle) return has('rocket') ? 'rocket' : has('sabot') ? 'sabot' : 'harrow';
    let cluster = 0;
    if (e) for (const [x, vx] of view) if (x !== e && !vx.vehicle && vx.seen && x.position.distanceTo(e.position) < 4) cluster++;
    const bearer = e && unitOf(e) === 'elite_riot';
    switch (cfg.style) {
      case 'melee': return d < 11 && has('sword') ? 'sword' : has('harrow') ? 'harrow' : 'thresher';
      case 'fire': return d < 11 && has('kiln') ? 'kiln' : has('harrow') ? 'harrow' : 'thresher';
      case 'headshot': return d < 6 && has('thresher') ? 'thresher' : d > 28 && has('awl') ? 'awl' : has('harrow') ? 'harrow' : 'thresher';
      case 'explosive':
        if (d > 7 && has('mgl') && d < 30) return 'mgl';
        if (d > 8 && has('rocket')) return 'rocket';
        return d < 7 && has('thresher') ? 'thresher' : 'harrow';
      case 'rounds':
        if (bearer && has('sabot')) return 'sabot';
        if (d < 7 && has('thresher')) return 'thresher';
        return has('piledriver') ? 'piledriver' : has('harrow') ? 'harrow' : 'sabot';
      default:
        if ((cluster >= 2 || bearer) && d > 9 && d < 40 && has('rocket')) return 'rocket';
        if (d < 7 && has('thresher')) return 'thresher';
        if (has('harrow')) return 'harrow';
        return has('flail') ? 'flail' : has('thresher') ? 'thresher' : 'sword';
    }
  };

  const aimAt = (p, dt) => {
    const dx = p.x - player.eye.x, dy = p.y - player.eye.y, dz = p.z - player.eye.z;
    const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
    let ey = yaw + errX - player.yaw;
    ey = Math.atan2(Math.sin(ey), Math.cos(ey));
    const ep = pitch + errY - player.pitch;
    const max = cfg.turn * dt;
    const k = Math.min(1, dt * cfg.ease);
    player.yaw += Math.max(-max, Math.min(max, ey * k));
    player.pitch += Math.max(-max, Math.min(max, ep * k));
    return Math.hypot(ey, ep);
  };

  // Where to walk: the soldiers' own route graph.
  const walk = { goal: new V(), points: 0, i: 0, at: 0, fail: 0 };
  const walkTo = goal => {
    if (walk.points && walk.goal.distanceTo(goal) < 2 && now() < walk.at) return;
    walk.goal.copy(goal);
    walk.at = now() + 1.5;
    from.copy(player.position); from.y += 0.1;
    to.copy(goal); to.y += 0.1;
    if (o.routes.find(from, to, route, null, 120000) && route.count >= 2) { walk.points = route.count; walk.i = 1; walk.fail = 0; }
    else { walk.points = 0; walk.fail++; }
  };
  const waypoint = out => {
    const p = player.position;
    if (!walk.points) return out.copy(walk.goal);
    while (walk.i < route.count - 1 && Math.hypot(route.x[walk.i] - p.x, route.z[walk.i] - p.z) < 0.9 && Math.abs(route.y[walk.i] - p.y) < 1.2) walk.i++;
    return out.set(route.x[walk.i], route.y[walk.i], route.z[walk.i]);
  };
  /** Holds the keys that move toward `p`, whatever way the aim looks. */
  const steer = p => {
    const dx = p.x - player.position.x, dz = p.z - player.position.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.2) return move(0, 0);
    const f = (-Math.sin(player.yaw) * dx - Math.cos(player.yaw) * dz) / len;
    const r = (Math.cos(player.yaw) * dx - Math.sin(player.yaw) * dz) / len;
    move(f > 0.35 ? 1 : f < -0.35 ? -1 : 0, r > 0.35 ? 1 : r < -0.35 ? -1 : 0);
  };
  const move = (f, r) => {
    hold('forward', f > 0); hold('back', f < 0); hold('right', r > 0); hold('left', r < 0);
  };

  // Cover: a place near by that nobody in view of me can see.
  let hide = null, hideUntil = 0;
  const findCover = () => {
    const nav = ctx.world.nav;
    const p = player.position;
    let best = null, bestD = Infinity;
    const foes = [...view].filter(([, v]) => v.seen && !v.vehicle).slice(0, 5).map(([e]) => point(e, 'head', new V()));
    if (!foes.length) return null;
    for (let i = 0; i < 90; i++) {
      const k = Math.floor(Math.random() * nav.nodeCount);
      const n = new V(nav.px[k], nav.py[k], nav.pz[k]);
      const d = n.distanceTo(p);
      if (d > 16 || d >= bestD || Math.abs(n.y - p.y) > 2) continue;
      const eye = n.clone(); eye.y += 1.5;
      if (foes.some(f => clear(f, eye))) continue;
      best = n; bestD = d;
    }
    return best;
  };

  // A high perch to hold, for the habit of fighting from height.
  const perch = () => {
    const nav = ctx.world.nav;
    const p = player.position;
    const floor = nav.groundHeight(p.x, p.y + 0.5, p.z);
    const options = [];
    for (let k = 0; k < nav.nodeCount; k += 3) if (nav.py[k] > floor + 2.5 && nav.py[k] < floor + 6) options.push(k);
    options.sort((a, b) => Math.hypot(nav.px[a] - p.x, nav.pz[a] - p.z) - Math.hypot(nav.px[b] - p.x, nav.pz[b] - p.z));
    from.copy(p); from.y += 0.1;
    for (let i = 0; i < Math.min(options.length, 200); i += 7) {
      const k = options[i];
      to.set(nav.px[k], nav.py[k] + 0.1, nav.pz[k]);
      if (o.routes.find(from, to, route, null, 200000)) { walk.points = 0; return new V(nav.px[k], nav.py[k], nav.pz[k]); }
    }
    return null;
  };
  // A round already under way gets its call too, so two rounds are enough to read the habit.
  let callAt = now() + 15;
  on('wave:start', () => { callAt = now() + 15; });

  // The bot's own stalls.
  let lastPos = player.position.clone(), lastPosAt = 0, unstickUntil = 0, unstickDir = 1;
  const campSpot = player.position.clone();

  // Nobody seen for a long while (the bot cannot find its way): it is put where it can see the nearest of them, and that is
  // written down, so a round only counts as stuck if the men cannot be seen from anywhere near them.
  let sawAt = now();
  const hop = () => {
    const nav = ctx.world.nav;
    let best = null, bestD = Infinity;
    for (const e of ctx.enemies.alive) {
      if (soldier(e)?.surrendered) continue;
      const d = e.position.distanceTo(player.position);
      if (d < bestD) { bestD = d; best = e; }
    }
    if (!best) return;
    const chest = point(best, 'chest', new V());
    const order = [];
    for (let k = 0; k < nav.nodeCount; k++) {
      const d = Math.hypot(nav.px[k] - best.position.x, nav.pz[k] - best.position.z);
      if (d > 4 && d < 16 && Math.abs(nav.py[k] - best.position.y) < 3) order.push(k);
    }
    for (let i = 0; i < 300 && order.length; i++) {
      const k = order[Math.floor(Math.random() * order.length)];
      const at = new V(nav.px[k], nav.py[k], nav.pz[k]);
      const eye = at.clone(); eye.y += 1.6;
      if (!clear(eye, chest)) continue;
      player.teleport(at, Math.atan2(-(chest.x - at.x), -(chest.z - at.z)));
      walk.points = 0;
      bot.notes.push(`wave ${R()?.wave} t=${Math.round(now() - R().t0)}: put in sight of ${unitOf(best)} at ${best.position.toArray().map(v => Math.round(v))}`);
      return;
    }
    bot.notes.push(`wave ${R()?.wave}: NOWHERE near ${unitOf(best)} at ${best.position.toArray().map(v => +v.toFixed(1))} can see him (${soldier(best)?.task}, ${best.behaviour?.name})`);
  };

  // ------------------------------------------------------------------------------------------- what is stuck
  const track = new Map();
  let watchAt = 0;
  const nav = ctx.world.nav;
  const describe = s => {
    const e = s.e;
    const p = e.position;
    const ground = nav.groundHeight(p.x, p.y + 1, p.z);
    from.copy(player.position); from.y += 0.1;
    to.copy(p); to.y += 0.1;
    const reach = o.routes.find(from, to, route, null, 400000);
    walk.points = 0;
    let tac = null;
    if (s.elite && tacMod) {
      const t = s.elite.tactics;
      const team = s.elite.team;
      const brain = team ? tacMod.tacticsOf(o.elite)?.tac.brains.get(team.serial) : null;
      const goalReach = t.hasGoal ? o.routes.find(from.copy(p).setY(p.y + 0.1), to.copy(t.goal).setY(t.goal.y + 0.1), route, null, 400000) : null;
      walk.points = 0;
      tac = {
        slot: t.kind, goal: t.hasGoal ? t.goal.toArray().map(v => +v.toFixed(1)) : null, left: t.hasGoal ? +t.goal.distanceTo(p).toFixed(1) : null,
        direct: t.direct, noRoute: t.noRoute, pts: t.route.count, next: t.route.next, stalls: t.stalls, mode: e.mode, pace: +(e.pace ?? 0).toFixed(2), speed: +Math.hypot(e.velocity.x, e.velocity.z).toFixed(2),
        phase: brain?.phase ?? null, anchor: brain?.anchor === s, toAnchor: brain?.anchor ? +brain.anchor.e.position.distanceTo(p).toFixed(1) : null,
        men: team?.members.length, goalReach, target: e.moveTarget.toArray().map(v => +v.toFixed(1)), attack: e.attack?.name ?? null,
      };
    }
    return {
      tac,
      unit: unitOf(e), at: [p.x, p.y, p.z].map(v => Math.round(v * 10) / 10), ground: Number.isNaN(ground) ? 'none' : Math.round(ground * 10) / 10,
      behaviour: e.behaviour?.id ?? e.behaviour?.name ?? null, task: s.task, fighting: s.fighting, downed: s.downed, fate: s.fate, surrendered: s.surrendered,
      job: s.elite?.survival?.job ?? null, special: s.elite?.special ?? null, dist: Math.round(p.distanceTo(player.position)), reach,
      sees: s.sees, health: Math.round(e.health), squad: s.squad?.name,
    };
  };
  bot.describeAll = () => o.soldiers.filter(s => ctx.enemies.alive.includes(s.e)).map(describe);
  const watch = () => {
    if (now() < watchAt) return;
    watchAt = now() + 2;
    const r = R();
    if (!r) return;
    // Bodies heaped on each other: pairs of standing men nearer than 0.55 m, as a share of the men sampled.
    for (const [key, list] of [['elite', o.elite.soldiers], ['garrison', o.soldiers.filter(s => !s.elite)]]) {
      const up = list.filter(s => ctx.enemies.alive.includes(s.e) && !s.downed && !s.surrendered && !s.e.airborne && !s.e.pinned);
      const h = (r.heaps ??= {})[key] ??= { men: 0, close: 0, worst: [] };
      h.men += up.length;
      for (let i = 0; i < up.length; i++) for (let j = i + 1; j < up.length; j++) {
        const a = up[i].e.position, b = up[j].e.position;
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d < 0.55 && Math.abs(a.y - b.y) < 1) {
          h.close++;
          if (h.worst.length < 6 && d < 0.3) h.worst.push({ d: +d.toFixed(2), at: [+a.x.toFixed(1), +a.y.toFixed(1), +a.z.toFixed(1)], a: `${unitOf(up[i].e)}:${up[i].e.behaviour?.name}`, b: `${unitOf(up[j].e)}:${up[j].e.behaviour?.name}`, ja: up[i].elite?.tactics?.kind, jb: up[j].elite?.tactics?.kind });
        }
      }
    }
    r.peakElites = Math.max(r.peakElites, o.elite.soldiers.length);
    r.peakHostile = Math.max(r.peakHostile, o.hostile);
    for (const s of o.soldiers) {
      if (!ctx.enemies.alive.includes(s.e) || s.surrendered) continue;
      const p = s.e.position;
      let t = track.get(s);
      if (!t) { t = { p: p.clone(), at: now(), seenAt: now(), flagged: false, off: 0 }; track.set(s, t); }
      const v = view.get(s.e);
      if (v?.seen) t.seenAt = now();
      if (p.distanceTo(t.p) > 0.8) { t.p.copy(p); t.at = now(); t.flagged = false; t.walked = false; }
      // An Elite told to walk who has not got a metre in 12 s: jammed, whether he is seen or not.
      if (s.elite && !t.walked && now() - t.at > 12 && s.e.behaviour?.name === 'eliteForm' && s.e.mode === 'point' && !s.e.attack) {
        t.walked = true;
        (r.eliteStalls ??= []).push({ at: Math.round(now() - r.t0), ...describe(s) });
      }
      // Far under or over any floor, for long: not on the field.
      const ground = nav.groundHeight(p.x, p.y + 0.6, p.z);
      const airborne = s.e.airborne;
      if ((Number.isNaN(ground) || Math.abs(p.y - ground) > 1.6) && !airborne) t.off += 2; else t.off = 0;
      if (t.off === 12) r.offNav.push({ at: Math.round(now() - r.t0), ...describe(s) });
      if (!t.flagged && now() - t.at > 40 && now() - t.seenAt > 40) {
        t.flagged = true;
        r.stalls.push({ at: Math.round(now() - r.t0), ...describe(s) });
      }
    }
  };

  // ------------------------------------------------------------------------------------------- the frame
  const aimPointV = new V(), wp = new V();
  let last = performance.now();
  const tick = stamp => {
    if (!bot.on) { stopAll(); return; }
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, (stamp - last) / 1000);
    last = stamp;
    if (game.state !== 'playing' || !player.alive || bot.paused) { stopAll(); return; }
    bot.frames++;
    if (graceUntil && now() > graceUntil) { player.modifiers.invulnerable = false; graceUntil = 0; }
    releaseTaps();
    sense();
    watch();
    choose();
    const t = now();
    const v = target ? view.get(target) : null;
    if (v?.seen || !target || cfg.hop === 0) sawAt = t;
    else if (t - sawAt > (cfg.hop ?? 30) && ctx.waves.phase !== 'intermission' && ctx.enemies.queued === 0) { sawAt = t; hop(); }

    if (t > errAt) {
      errAt = t + 0.25;
      const e = (cfg.error * Math.PI) / 180;
      errX = (Math.random() - 0.5) * 2 * e;
      errY = (Math.random() - 0.5) * 2 * e;
    }

    // Weapon.
    const want = wantWeapon(target, v);
    if (want && ctx.weapons.current !== want && t > switchAt) { switchAt = t + 0.9; ctx.weapons.switchTo(want); }
    const current = ctx.weapons.current;
    const a = ctx.weapons.ammo(current);
    const melee = current === 'sword';
    if (!melee && a.mag === 0 && a.reserve > 0 && !ctx.weapons.reloading) tap('reload');
    if (loadout.every(id => id === 'sword' || ammoOf(id) < 5)) ctx.weapons.addAmmo(0.5);
    if (v?.vehicle && loadout.includes('rocket') && ammoOf('rocket') < 1) { ctx.weapons.addAmmo(1); bot.notes.push(`wave ${R()?.wave}: rockets refilled for a machine`); }

    // Aim and shoot.
    let fire = false;
    if (target && v?.seen) {
      if (v.vehicle) aimPointV.copy(machineAt(target));
      else point(target, (aimHead && v.head) || !v.chest ? 'head' : 'chest', aimPointV);
      if ((current === 'rocket' || current === 'mgl') && !v.vehicle) aimPointV.y = target.position.y + (current === 'mgl' ? 0.5 + v.d * v.d * 0.0016 : 0.35);
      const off = aimAt(aimPointV, dt);
      const radius = v.vehicle ? 1.2 : aimHead ? 0.11 : 0.24;
      const ready = t - acquired > cfg.react && off < Math.max(0.012, Math.atan2(radius, v.d));
      if (melee) fire = v.d < 3.4 && off < 0.4 && t - acquired > cfg.react;
      else if (current === 'kiln') fire = v.d < 12 && off < 0.12 && ready !== undefined && t - acquired > cfg.react;
      else if (current === 'rocket' || current === 'mgl') fire = ready && v.d > 6.5;
      else fire = ready;
    }
    if (ctx.weapons.reloading && !melee) fire = false;
    const auto = current === 'harrow' || current === 'flail' || current === 'thresher' || current === 'piledriver' || current === 'kiln' || current === 'smg';
    trigger = (trigger + 1) % (melee ? 24 : 8);
    hold('fire', fire && (auto ? true : trigger < 2));

    // Kick or execute what is at arm's length.
    if (v && !v.vehicle && v.d < 2.3 && t > meleeAt && !melee) { meleeAt = t + 1.1; tap('melee'); if (R()) R().melee++; }
    if (melee && v && !v.vehicle && v.d < 2.6 && t > meleeAt) { meleeAt = t + 1.6; tap('melee'); if (R()) R().melee++; }

    // Grenades at clusters.
    const every = cfg.style === 'explosive' ? 4 : 11;
    if (v && v.seen && !v.vehicle && v.d > 8 && v.d < 22 && t > grenadeAt && ctx.weapons.grenades > 0) {
      let near = 0;
      for (const [x, vx] of view) if (!vx.vehicle && x.position.distanceTo(target.position) < 4.5) near++;
      if (near >= (cfg.style === 'explosive' ? 1 : 3)) { grenadeAt = t + every; tap('grenade', 4); if (R()) R().grenades++; }
    }

    // Move.
    if (t - lastPosAt > 1) {
      const moving = held.has('forward') || held.has('back') || held.has('left') || held.has('right');
      if (moving && lastPos.distanceTo(player.position) < 0.35) { unstickUntil = t + 0.8; unstickDir = Math.random() < 0.5 ? -1 : 1; tap('jump'); walk.points = 0; }
      lastPos.copy(player.position);
      lastPosAt = t;
    }
    if (t < unstickUntil) { move(-1, unstickDir); return; }

    const hurt = player.health < cfg.hideAt;
    if (hurt && !hide && cfg.style !== 'melee') { hide = findCover(); hideUntil = t + 6; walk.points = 0; }
    if (hide && (t > hideUntil || player.health > 80)) hide = null;

    if (cfg.style === 'air' && callAt && t > callAt && v?.seen) {
      callAt = 0;
      ctx.progression.grantCallIn('airstrike');
      setTimeout(() => { input.simulate('streak', true); setTimeout(() => input.simulate('streak', false), 80); }, 50);
      setTimeout(() => { input.simulate('fire', true); setTimeout(() => input.simulate('fire', false), 80); }, 900);
    }
    if (cfg.style === 'vertical' && !bot.perch && t > 3) bot.perch = perch() ?? campSpot.clone();
    if (cfg.style === 'vertical' && bot.perch) {
      if (player.position.distanceTo(bot.perch) > 2.5) { walkTo(bot.perch); const p = waypoint(wp); if (!v?.seen) aimAt(tmp.set(p.x, p.y + 1.4, p.z), dt); steer(p); }
      else { if (t > strafeAt) { strafeAt = t + 0.8; strafeDir = -strafeDir; } move(0, strafeDir); if (t > jumpAt) { jumpAt = t + 1.5; tap('jump'); } }
    } else if (cfg.style === 'camp') {
      // Holds one spot and a few paces round it.
      if (player.position.distanceTo(campSpot) > 3.5) { walkTo(campSpot); steer(waypoint(wp)); }
      else {
        if (t > strafeAt) { strafeAt = t + 0.6 + Math.random(); strafeDir = Math.random() < 0.5 ? -1 : 1; }
        move(0, Math.random() < 0.5 ? strafeDir : 0);
        hold('slide', v?.seen && player.health < 70);
      }
    } else if (hide) {
      if (player.position.distanceTo(hide) > 1) {
        walkTo(hide);
        const p = waypoint(wp);
        if (!v?.seen) aimAt(tmp.set(p.x, p.y + 1.4, p.z), dt);
        steer(p);
        if (t > dashAt) { dashAt = t + 2.5; tap('dash'); }
      } else move(0, 0);
    } else if (target && v?.seen && !v.vehicle) {
      const near = melee || current === 'kiln';
      const wantMin = near ? 0 : 5, wantMax = near ? 2 : cfg.style === 'headshot' ? 30 : 17;
      if (t > strafeAt) { strafeAt = t + 0.5 + Math.random(); strafeDir = Math.random() < 0.5 ? -1 : 1; }
      if (v.d > wantMax) { walkTo(target.position); const p = waypoint(wp); steer(p); }
      else move(v.d < wantMin ? -1 : 0, strafeDir);
      if (t > dashAt && (near ? v.d > 5 && v.d < 14 : Math.random() < 0.5)) { dashAt = t + 2.5 + Math.random() * 2; tap('dash'); }
      if (t > jumpAt) { jumpAt = t + 3 + Math.random() * 4; if (Math.random() < 0.4) tap('jump'); }
    } else if (target) {
      walkTo(!v?.vehicle ? target.position : target.paintCenter ? tmp.set(target.paintCenter.x, player.position.y, target.paintCenter.z) : player.position);
      const p = waypoint(wp);
      if (!v?.seen) aimAt(tmp.set(p.x, p.y + 1.45, p.z), dt);
      steer(p);
      if (t > dashAt && v && v.d > 20) { dashAt = t + 3; tap('dash'); }
    } else {
      // Nobody: stroll about.
      move(0, 0);
    }
  };
  requestAnimationFrame(tick);
  bot.arm = arm;
  bot.resupply = resupply;
  bot.stop = () => { bot.on = false; stopAll(); player.takeDamage = take; player.secondHeartHook = heart; };
  // A round may already be running when the bot is let in.
  if (!bot.cur && ctx.waves.wave > 0) { bot.cur = newRound(ctx.waves.wave); bot.rounds.push(bot.cur); resupply(); }
}
