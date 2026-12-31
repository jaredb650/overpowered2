// Every weapon as the other players see it (src/weapons/watch.ts, src/net/world/remoteFire.ts). Three pages in one match: one
// player fires each weapon, load and special; a second stands beside them and a third watches from across the room. On the
// two watchers the script counts what was drawn and heard (the same fx, decal, light and sound calls the shooter's own game
// made) and compares where things ended. It runs twice: the host firing with two guests watching, then a guest firing with the
// host and the other guest watching. For every weapon a screenshot pair: the shooter's view and the watcher's at one moment.
//
//   OP2_NO_HMR=1 npx vite --port 5360 --strictPort
//   node tools/shot.mjs --port 5360 --dpr 2 --w 1440 --h 900 --wait 500 --timeout 1500 \
//     --script tools/scripts/coop-fx-matrix.mjs --out /home/jared/jared/overpowered2/tools/out/coop/weapons-fx/matrix.png
//
// FX_NET='lag:120,jitter:40,loss:0.05' runs it on a bad network. FX_ONLY=lance,shotgun runs some cases, FX_ROUND=host or
// guest one round. FX_SHOTS=0 skips the screenshots (the second, guest-firing round takes none).
import { writeFileSync } from 'node:fs';
import { calm, inMatch, kit, startParty } from './coop-kit.mjs';

const NET = process.env.FX_NET ?? '';
const ONLY = (process.env.FX_ONLY ?? '').split(',').filter(Boolean);
const SHOTS = process.env.FX_SHOTS !== '0';
const ROUND = process.env.FX_ROUND ?? '';
const TAG = NET ? 'bad' : 'clean';

// ---------------------------------------------------------------------------------------------
// In the page
// ---------------------------------------------------------------------------------------------

/** Wraps the page's fx, decals, lights and audio so every call is counted, with where it was. Idempotent. */
const record = () => {
  const { ctx } = window.__op2;
  if (window.__fx) { window.__fx.reset(); return; }
  const log = { fx: {}, sounds: {}, soundDelays: {}, loops: {}, decals: {}, lights: 0, points: {}, flat: [], flashes: {}, tracers: {} };
  const R = window.__fx = {
    log,
    reset() { log.fx = {}; log.sounds = {}; log.soundDelays = {}; log.loops = {}; log.decals = {}; log.lights = 0; log.points = {}; log.flat = []; log.flashes = {}; log.tracers = {}; },
  };
  const at = (name, v) => { if (v && typeof v.x === 'number') (log.points[name] ??= []).push([+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)]); };
  const fx = ctx.fx;
  // What ends somewhere: the point that matters is the far end.
  const ENDS = { tracer: 1, beam: 1, arc: 1 };
  for (const name of ['tracer', 'beam', 'arc', 'ring', 'thrust', 'sparks', 'embers', 'impact', 'muzzleFlash', 'shellCasing', 'explosion', 'burst', 'slash',
    'slugImpact', 'augerImpact', 'heatShimmer', 'smoke', 'dust', 'hose', 'napalm', 'napalmSplash', 'kilnSplash', 'kilnPatch', 'dashStreaks', 'flame', 'inhale', 'bloodHit', 'bloodJet', 'bloodMist',
    'bulletHalves', 'frostShatter', 'dragonBreath']) {
    const real = fx[name];
    if (typeof real !== 'function') continue;
    fx[name] = (...args) => {
      log.fx[name] = (log.fx[name] ?? 0) + 1;
      // Which flash: a mod can change its shape (the Hyper Mag's compensator).
      if (name === 'muzzleFlash') log.flashes[args[2]] = (log.flashes[args[2]] ?? 0) + 1;
      if (name === 'tracer') log.tracers[args[2]] = (log.tracers[args[2]] ?? 0) + 1;
      if (name !== 'hose' && name !== 'napalm') at(name, args[ENDS[name] ? 1 : 0]);
      return real.apply(fx, args);
    };
  }
  // Flechettes standing in walls and stakes standing in them: counted as they are stuck.
  const needles = ctx.combat.needles, stickN = needles.stick;
  needles.stick = (...args) => { log.fx.needle = (log.fx.needle ?? 0) + 1; return stickN.apply(needles, args); };
  const visuals = ctx.combat.projectiles.visuals, stickS = visuals.stick;
  visuals.stick = (...args) => { log.fx.stake = (log.fx.stake ?? 0) + 1; at('stake', args[0]); return stickS.apply(visuals, args); };
  // A blast whose wall of air travels (the thermobaric rocket): each band it throws, and each round that flies as one.
  const physics = ctx.physics, band = physics.radialBand;
  if (band) physics.radialBand = (...args) => { log.fx.waveBand = (log.fx.waveBand ?? 0) + 1; return band.apply(physics, args); };
  const rounds = ctx.combat.projectiles, spawnR = rounds.spawn;
  rounds.spawn = (...args) => {
    if (args[0]?.thermo) log.fx.thermoRound = (log.fx.thermoRound ?? 0) + 1;
    if (args[0]?.bunker) log.fx.bunkerRound = (log.fx.bunkerRound ?? 0) + 1;
    return spawnR.apply(rounds, args);
  };
  const decals = ctx.render.decals, add = decals.add;
  decals.add = (...args) => { log.decals[args[0]] = (log.decals[args[0]] ?? 0) + 1; at(`decal:${args[0]}`, args[1]); return add.apply(decals, args); };
  const lights = ctx.render.lights, flash = lights.flash;
  lights.flash = (...args) => { log.lights++; return flash.apply(lights, args); };
  // A Delayed fuse's motor throwing a body: counted as gore is asked, on the shooter's screen and on a watcher's copy alike.
  const gore = ctx.gore, thrust = gore?.thrustBone;
  if (typeof thrust === 'function') gore.thrustBone = (...args) => { log.fx.thrustBone = (log.fx.thrustBone ?? 0) + 1; return thrust.apply(gore, args); };
  // Spotter paint told to the others (a new mark, or one about to run out there).
  const world = ctx.coop?.world, spotted = world?.spotted;
  if (typeof spotted === 'function') world.spotted = (...args) => { log.fx.spotSent = (log.fx.spotSent ?? 0) + 1; return spotted.apply(world, args); };
  const audio = ctx.audio, play = audio.play, loop = audio.startLoop;
  audio.play = (id, options) => {
    log.sounds[id] = (log.sounds[id] ?? 0) + 1;
    if (options?.delay !== undefined) (log.soundDelays[id] ??= []).push(options.delay);
    // A sound with no place is in the listener's head: a watcher must hear none of a friend's gun that way.
    if (!options?.position) log.flat.push(id);
    return play.call(audio, id, options);
  };
  audio.startLoop = (id, options) => {
    log.loops[id] = (log.loops[id] ?? 0) + 1;
    if (!options?.position) log.flat.push(`loop:${id}`);
    return loop.call(audio, id, options);
  };
};

const read = () => {
  const { ctx } = window.__op2;
  if (!window.__hitBones) { window.__hitBones = []; ctx.events.on('enemy:hit', e => window.__hitBones.push([e.damage.source, e.damage.bone ?? -1])); }
  const fxw = ctx.coop.world.weaponFx;
  const remotes = [...ctx.coop.remotes.values()].map(r => ({ slot: r.player.slot, beaming: r.watcher.beaming, giant: r.watcher.giantAt?.toArray().map(n => +n.toFixed(2)) ?? null,
    holding: r.watcher.holding, held: r.watcher.held, lit: r.watcher.lit, pouring: r.watcher.pouring,
    carrying: r.watcher.carrying, carriedUid: r.watcher.carriedUid, drawing: r.watcher.drawing }));
  return { hosting: !!ctx.coop.hosting, globs: ctx.combat.flames.watched, log: JSON.parse(JSON.stringify(window.__fx.log)), sent: { ...fxw.sent }, drawn: { ...fxw.drawn }, watched: { ...fxw.watched }, remotes,
    projectiles: ctx.combat.projectiles.active.filter(p => p.cosmetic).length, own: ctx.combat.projectiles.active.filter(p => !p.cosmetic).length,
    hitBones: window.__hitBones.slice(-4),
    enemies: ctx.enemies.alive.map(e => ({ uid: e.uid, health: e.health, maxHealth: e.maxHealth, shield: !!e.shield, burning: e.burning, openings: e.char.openings ?? 0, severed: [...e.char.severed].sort(),
      // Gashes in its wound list (WoundKind.gash, 3): the katana's cut along the blade's line (gore/bladeGash.ts).
      gashes: (() => { const b = e.char.book; let n = 0; for (let i = 0; i < (b?.count ?? 0); i++) if (b.kind(i) === 3) n++; return n; })() })),
    // The gore of it (katana cuts, 2026-12-06): loose limbs and sliced pieces, and the bodies gore has, each with what is off it.
    gore: (() => { const st = ctx.gore.stats(); return { limbs: st.limbs, halves: st.halves,
      bodies: [...(ctx.gore.owned?.keys() ?? [])].map(c => ({ severed: [...c.severed].sort(), openings: c.openings ?? 0 })) }; })() };
};

/** Puts the player at `at` looking at `look`, standing still, invulnerable, playing. */
const place = ([at, look]) => {
  const { ctx, game } = window.__op2; const V = ctx.player.position.constructor;
  const p = new V(...at), l = new V(...look);
  const yaw = Math.atan2(-(l.x - p.x), -(l.z - p.z));
  ctx.player.teleport(p, yaw);
  ctx.player.velocity.set(0, 0, 0);
  const eye = p.clone(); eye.y += 1.62;
  ctx.player.yaw = yaw;
  ctx.player.pitch = Math.atan2(l.y - eye.y, Math.hypot(l.x - eye.x, l.z - eye.z));
  ctx.player.modifiers.invulnerable = true;
  if (game.state !== 'playing') game.setState('playing');
};

/** The gun in hand with these mods and no others of its own, magazines full, ready to fire. `set`: the case's own switches. */
const arm = ([weapon, mods, set, startWith]) => {
  const { ctx, game } = window.__op2; const w = ctx.weapons;
  if (game.state !== 'playing') game.setState('playing');
  ctx.combat.projectiles.clearStickies?.();
  for (const action of ['fire', 'aim', 'reload', 'grenade', 'stim']) ctx.input.simulate(action, false);
  w.give(weapon);
  if (startWith) w.give(startWith);
  w.switchTo(startWith ?? weapon);
  for (const id of [...w.fitted]) w.fitMod(id, false);
  for (const id of mods) { w.grantMod(id); w.fitMod(id, true); }
  w.refillMagazines();
  w.modifiers.bottomlessMag = set.mag === undefined;
  w.altLoaded.clear();
  if (set.alt) w.altLoaded.add(weapon);
  if (weapon === 'lance' && (w.lance.mode === 'ball') !== !!set.ball) w.lance.toggle();
  if (set.grenades) w.addGrenades(4);
  if (set.mag !== undefined) w.slots[weapon].ammo.mag = set.mag;
  if (set.hurt) ctx.player.health = 40;
  window.__case = set;
};

/** After the draw: what needs the gun up first. */
const ready = ([weapon, set]) => {
  const { ctx } = window.__op2; const w = ctx.weapons;
  if (set.launcher && !w.glUp) w.raiseLauncher(true);
  const def = w.slots[weapon].def;
  const tactical = set.mag > 0 ? def.tacticalReload : undefined;
  const reloadDuration = def.reloadTime * (tactical?.scale ?? 1);
  return {
    current: w.current, drawn: w.drawLeft <= 0, sounds: def.sounds.map(s => s.id), akimbo: w.akimbo,
    reloadCues: (tactical?.foley ?? def.reloadFoley).map(([at, id]) => [id, at * reloadDuration]),
    emptyReloadCues: def.reloadFoley.map(c => c[1]),
  };
};

// Put the switch just after a periodic kit check. Hold fire through the real draw and release on the first shot.
const switchAndFire = weapon => {
  const { ctx } = window.__op2;
  const shots = ctx.coop.world.shots;
  shots.kitIn = 0.4;
  const off = ctx.events.on('weapon:fired', event => {
    if (event.weapon !== weapon) return;
    window.__fx.kitInAtShot = shots.kitIn;
    ctx.input.simulate('fire', false);
    off();
  });
  window.__fx.kitInAtShot = null;
  ctx.weapons.switchTo(weapon);
  ctx.input.simulate('fire', true);
};

/**
 * Enemy shots at the player from 14 m ahead, `times` ms from now, a little left and right in turn and aimed at the chest: for
 * the katana's guard to cut (the same shots as tools/scripts/katana-range.mjs).
 */
const incomingShots = times => {
  const { ctx } = window.__op2;
  const P = ctx.player;
  times.forEach((t, i) => setTimeout(() => {
    const from = P.eye.clone().addScaledVector(P.forward, 14);
    from.x += i % 2 ? -0.4 : 0.5;
    from.y += 0.2;
    const to = P.eye.clone();
    to.y -= 0.35;
    ctx.combat.fireRay(from, to.sub(from).normalize(), { damage: 12, source: 'trooper', team: 'enemy', tracer: 'enemy' });
  }, t));
};
/**
 * The same shots, fired on the host's own page by its enemy code (Combat.fireRay, team 'enemy') at the shooter as the host
 * has them: so they go the real way, the host's enemyRay to every screen's tracer and, for a guest, the `hurt` its own
 * guard cuts. `slot`: the shooter's.
 */
const incomingNet = ([times, slot]) => {
  const { ctx } = window.__op2;
  const at = () => {
    if (ctx.coop.lobby.me.slot === slot) return { eye: ctx.player.eye, forward: ctx.player.forward };
    const r = [...ctx.coop.remotes.values()].find(r => r.player.slot === slot);
    return r ? { eye: r.eye, forward: r.forward } : null;
  };
  times.forEach((t, i) => setTimeout(() => {
    const them = at();
    if (!them) return;
    const from = them.eye.clone().addScaledVector(them.forward, 14);
    from.x += i % 2 ? -0.4 : 0.5;
    from.y += 0.2;
    const to = them.eye.clone();
    to.y -= 0.35;
    ctx.combat.fireRay(from, to.sub(from).normalize(), { damage: 12, source: 'trooper', team: 'enemy', tracer: 'enemy' });
  }, t));
};
const hold = ([action, on]) => {
  const { ctx, game } = window.__op2;
  if (game.state !== 'playing') game.setState('playing');
  if (action === 'stab') {
    // The light thrust reads Back on the frame that consumes the fire release.
    if (on) ctx.input.simulate('back', true);
    ctx.input.simulate('fire', on);
    if (!on) requestAnimationFrame(() => ctx.input.simulate('back', false));
  } else ctx.input.simulate(action, on);
};
/** Presses `action` for a frame or two every `every` ms until stopped: a semi-auto fired over and over. */
const pump = ([action, every]) => {
  const { ctx } = window.__op2;
  clearInterval(window.__pump);
  const press = () => { ctx.input.simulate(action, true); setTimeout(() => ctx.input.simulate(action, false), 50); };
  press();
  window.__pump = setInterval(press, every);
};
const unpump = action => { clearInterval(window.__pump); window.__op2.ctx.input.simulate(action, false); };

// ---------------------------------------------------------------------------------------------
// The cases
// ---------------------------------------------------------------------------------------------

const near = (a, b, tol) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= tol;
/** The share of `mine` that has one of `theirs` within `tol` metres. */
const matched = (mine, theirs, tol) => mine.length === 0 ? 1 : mine.filter(p => theirs.some(q => near(p, q, tol))).length / mine.length;
const sum = o => Object.values(o ?? {}).reduce((a, b) => a + b, 0);
const n = (o, k) => o?.[k] ?? 0;
const checkThrustFx = (s, w, ok) => {
  alike(s, w, ok, { same: ['thrust'], ends: ['thrust'], tol: 0.05 });
  for (const k of ['ring', 'dashStreaks']) {
    ok(!n(s.log.fx, k) && !n(w.log.fx, k), `no ${k} on a thrust`, { shooter: s.log.fx, watcher: w.log.fx });
  }
};

/**
 * What a watcher must have of the shooter's own record. `same`: fx calls counted on both, equal within a tenth (a shot in
 * flight when the count was read). `ends`: fx calls whose end points must be where the shooter's were. `sounds`: heard as
 * many times as the shooter heard them, from the world.
 */
const alike = (s, w, ok, { same = [], ends = [], sounds = [], decals = [], tol = 0.8, slack = 0.12 }) => {
  for (const name of same) {
    const a = n(s.log.fx, name), b = n(w.log.fx, name);
    ok(a > 0 && Math.abs(a - b) <= Math.max(1, a * slack), `${name}: as many as the shooter's own (${a} and ${b})`, { shooter: a, watcher: b });
  }
  for (const name of ends) {
    const a = s.log.points[name] ?? [], b = w.log.points[name] ?? [];
    const share = matched(a, b, tol);
    ok(a.length > 0 && share >= 0.9, `${name}: ends where the shooter's ends (${Math.round(share * 100)}% of ${a.length} within ${tol} m)`, { share, shooter: a.slice(0, 4), watcher: b.slice(0, 4) });
  }
  for (const name of decals) {
    const a = n(s.log.decals, name), b = n(w.log.decals, name);
    ok(a > 0 && Math.abs(a - b) <= Math.max(1, a * slack), `${name} decals: as many as the shooter's (${a} and ${b})`, { shooter: a, watcher: b });
  }
  for (const id of sounds) {
    const a = n(s.log.sounds, id) + n(s.log.loops, id), b = n(w.log.sounds, id) + n(w.log.loops, id);
    ok(a > 0 && Math.abs(a - b) <= Math.max(1, a * slack), `${id}: heard as often as the shooter hears it (${a} and ${b})`, { shooter: a, watcher: b });
  }
};

/** A hitscan gun: every round, flash and casing, the report, and where each round ended. */
const gun = (extra = {}) => function (s, w, ok, info) {
  ok(w.drawn.fire === s.sent.fire && s.sent.fire > 0, `every shot arrived (${s.sent.fire} sent, ${w.drawn.fire} drawn)`, { sent: s.sent, drawn: w.drawn });
  // `noImpact`: a round that stops in the lane's bodies and never meets a wall (the AUGER's Scab rounds) draws no wall impact.
  alike(s, w, ok, { same: ['tracer', 'muzzleFlash', ...(extra.noImpact ? [] : ['impact']), ...(extra.same ?? [])], ends: ['tracer', ...(extra.ends ?? [])], sounds: extra.sounds ?? info.sounds, decals: extra.decals ?? ['bullet'], tol: extra.tol });
  if (extra.casing !== false) alike(s, w, ok, { same: ['shellCasing'] });
  extra.more?.(s, w, ok, info);
};
/** The AUGER: a gun's checks, the fragment cones drawn on the watcher (none for the Scab, which stops in the first body), the host's crack. */
const augerCase = (cones = true) => gun({
  noImpact: !cones,
  more(s, w, ok) {
    if (cones) ok(w.watched.spall >= 1, 'a fragment cone is drawn on the watcher', w.watched);
    else ok(w.watched.spall === 0, 'the Scab round stops in the body: no cone', w.watched);
    if (w.hosting) ok(w.watched.augerWaves >= s.sent.fire, 'the host waves a guest\'s round', w.watched);
    else ok(w.watched.augerWaves === 0, 'a guest gives no crack of its own', w.watched);
  },
});
const firstShot = (flash, report) => gun({
  more(s, w, ok, info) {
    ok(s.sent.fire === 1 && info.kitInAtShot > 0, 'exactly one shot fired before the next periodic kit check', info.kitInAtShot);
    ok(n(w.log.flashes, flash) === 1 && sum(w.log.flashes) === 1, 'first shot has the fitted muzzle flash', w.log.flashes);
    if (report) ok(n(w.log.sounds, report) === 1, 'first shot has the suppressed report', w.log.sounds);
  },
});

function reload(s, w, ok, info) {
  ok(w.watched.reloads === 1 && w.drawn.reload === 1, 'their reload is one gesture on the watcher', w.watched);
  const delays = info.reloadCues.every(([id, at]) => w.log.soundDelays[id]?.some(d => Math.abs(d - at) < 0.001));
  ok(delays, 'the gun’s own reload cues are scheduled at its reload times', { want: info.reloadCues, heard: w.log.soundDelays });
  const extra = info.emptyReloadCues.filter(id => !info.reloadCues.some(cue => cue[0] === id));
  ok(extra.every(id => n(w.log.sounds, id) === 0), 'no empty-reload sound leaks into a tactical reload', { extra, heard: w.log.sounds });
}

/** A gun whose round flies: the flash and report, and a copy of each projectile that ends where the shooter's blew up. */
const launcher = (extra = {}) => function (s, w, ok, info) {
  ok(w.drawn.round === s.sent.round && s.sent.round > 0, `every projectile arrived (${s.sent.round} sent, ${w.drawn.round} drawn)`, { sent: s.sent, drawn: w.drawn });
  ok(w.projectiles === 0, 'no copy is left flying', w.projectiles);
  alike(s, w, ok, { same: ['muzzleFlash', ...(extra.same ?? [])], ends: extra.ends ?? ['explosion'], sounds: extra.sounds ?? info.sounds, decals: extra.decals ?? [], tol: extra.tol ?? 1.5 });
  extra.more?.(s, w, ok, info);
};

/** A blade or a club: every swing, everything it drew in the air, and its sound from the swinger. */
const melee = (s, w, ok) => {
  ok(w.watched.swings === s.sent.fire && w.watched.swings >= 2, `every swing arrived (${s.sent.fire} and ${w.watched.swings})`, w.watched);
  ok(w.drawn.mfx === s.sent.mfx, `everything the swings drew in the air arrived (${s.sent.mfx} and ${w.drawn.mfx})`, { sent: s.sent, drawn: w.drawn });
  ok(sum(w.log.sounds) >= w.watched.swings, 'each swing is heard from them', w.log.sounds);
};
/** Rounds that go to a head the gun locked (a fan, the smart aim, Gun Kata): each arrives, and ends where the shooter's ended. */
const aimed = (what, more) => function (s, w, ok) {
  ok(s.sent.fire >= 2 && w.drawn.fire === s.sent.fire, `every ${what} arrived (${s.sent.fire} sent, ${w.drawn.fire} drawn)`, { sent: s.sent, drawn: w.drawn });
  alike(s, w, ok, { same: ['tracer', 'muzzleFlash'], ends: ['tracer'], tol: 1.2, slack: 0.2 });
  more?.(s, w, ok);
};

/**
 * `fire`: { hold: ms } the trigger held; { kata: ms } Gun Kata set off; { pump: every, ms } pressed over and over; { charge: true } held to a full Lance
 * charge and let go; { tap: ms }. `action`: the button (default fire). `shotAt`: ms after the trigger goes down that the
 * screenshots are taken. `set`: switches for `arm`. `dummies`: bodies in the lane (`dummyAt` metres out, 7 unset; `frail`: on 1 health; `plates`: an armour kit they wear, `rifle`).
 */
const CASES = [
  { id: 'lance-rail', weapon: 'lance', dummies: 3, fire: { tap: 60 }, settle: 1300, shotAt: 100,
    expect(s, w, ok) {
      ok(w.watched.rails === 1, 'the rail shot is a rail shot on the watcher', w.watched);
      alike(s, w, ok, { same: ['beam', 'arc', 'ring'], ends: ['beam'], sounds: ['lance_thunder', 'railgun_fire', 'railgun_beam'] });
      ok(n(w.log.fx, 'explosion') >= 3, 'a plasma burst at each body (the shooter\'s booms)', w.log.fx);
    } },
  { id: 'lance-beam', weapon: 'lance', fire: { charge: true }, settle: 2700, during: 'beam',
    expect(s, w, ok) {
      ok(w.watched.beams === 1, 'the beam starts on the watcher', w.watched);
      ok(w.mid?.remotes.some(r => r.beaming), 'it is pouring while the shooter\'s pours', w.mid?.remotes);
      ok(!w.remotes.some(r => r.beaming), 'and has stopped at the end', w.remotes);
      alike(s, w, ok, { sounds: ['lance_beam_loop', 'orbital_beam_loop', 'lance_thunder', 'orbital_strike', 'railgun_beam'], decals: ['scorch', 'crack'], ends: ['decal:scorch'], tol: 1.5, slack: 0.5 });
      alike(s, w, ok, { same: ['arc', 'heatShimmer'], slack: 0.35 });
      ok(n(w.log.fx, 'sparks') >= n(s.log.fx, 'sparks') * 0.5 && n(w.log.fx, 'sparks') >= 10, `the end of it sparks, tick by tick (${n(s.log.fx, 'sparks')} and ${n(w.log.fx, 'sparks')})`, w.log.fx);
      ok(w.log.lights >= s.log.lights * 0.7 && w.log.lights > 5, `its light at the wall, tick by tick (${s.log.lights} and ${w.log.lights})`, w.log.lights);
    } },
  { id: 'lance-overcharge', weapon: 'lance', mods: ['lanceOvercharge'], fire: { overcharge: true }, settle: 3700, during: 'beam',
    expect(s, w, ok) {
      ok(w.watched.beams === 1, 'the overcharge beam starts on the watcher', w.watched);
      ok(w.mid?.remotes.some(r => r.beaming), 'it is pouring while the shooter\'s pours', w.mid?.remotes);
      ok(!w.remotes.some(r => r.beaming), 'and has stopped at the end', w.remotes);
      alike(s, w, ok, { sounds: ['lance_beam_loop', 'orbital_beam_loop', 'lance_thunder', 'orbital_strike'], decals: ['scorch'], tol: 1.8, slack: 0.5 });
      ok(n(w.log.fx, 'sparks') >= 10, `overcharge sparks at the wall (${n(w.log.fx, 'sparks')})`, w.log.fx);
    } },
  { id: 'lance-prism', weapon: 'lance', mods: ['lancePrism'], fire: { charge: true }, settle: 2700, during: 'beam',
    expect(s, w, ok) {
      ok(w.watched.beams === 1, 'the prism fan starts on the watcher', w.watched);
      ok(w.mid?.remotes.some(r => r.beaming), 'it is pouring while the shooter\'s pours', w.mid?.remotes);
      ok(!w.remotes.some(r => r.beaming), 'and has stopped at the end', w.remotes);
      alike(s, w, ok, { sounds: ['lance_beam_loop', 'lance_thunder'], decals: ['scorch'], tol: 2.0, slack: 0.5 });
    } },
  { id: 'lance-ball', weapon: 'lance', set: { ball: true }, fire: { tap: 60 }, settle: 1700, shotAt: 150,
    expect(s, w, ok) {
      ok(w.watched.balls === 1 && w.drawn.round === 1, 'the ball leaves as a ball, and flies as a projectile', { watched: w.watched, drawn: w.drawn });
      alike(s, w, ok, { ends: ['explosion'], sounds: ['lance_plasma'], tol: 1 });
    } },
  { id: 'lance-sticky', weapon: 'lance', mods: ['lanceSticky'], set: { ball: true }, fire: { tap: 60 }, settle: 2400, shotAt: 150,
    expect(s, w, ok) {
      ok(w.watched.balls === 1 && w.drawn.round === 1, 'the sticky ball leaves as a ball and flies on the watcher', { watched: w.watched, drawn: w.drawn });
      alike(s, w, ok, { ends: ['explosion'], sounds: ['lance_plasma'], tol: 1.5 });
    } },
  { id: 'lance-arc', weapon: 'lance', mods: ['lanceArc'], set: { ball: true }, dummies: 2, tough: true, fire: { tap: 60 }, settle: 1800, shotAt: 150,
    expect(s, w, ok) {
      ok(w.watched.balls === 1 && w.drawn.round === 1, 'the arc ball leaves and flies on the watcher', { watched: w.watched, drawn: w.drawn });
      alike(s, w, ok, { sounds: ['lance_plasma'], tol: 1.5 });
    } },
  { id: 'lance-implosion', weapon: 'lance', mods: ['lanceImplosion'], set: { ball: true }, fire: { tap: 60 }, settle: 2500, shotAt: 150,
    expect(s, w, ok) {
      ok(w.watched.balls === 1 && w.drawn.round === 1, 'the implosion ball leaves and flies on the watcher', { watched: w.watched, drawn: w.drawn });
      alike(s, w, ok, { ends: ['explosion'], sounds: ['lance_plasma', 'lance_implode_pop'], tol: 1.5, slack: 0.5 });
    } },
  { id: 'lance-giant', weapon: 'lance', set: { ball: true }, fire: { charge: true }, settle: 3600, during: 'giant',
    expect(s, w, ok) {
      ok(w.watched.giants === 1, 'the giant ball starts on the watcher', w.watched);
      ok(w.mid?.remotes.some(r => r.giant), 'it is in flight while the shooter\'s flies', w.mid?.remotes);
      ok(w.watched.giantLands === 1 && !w.remotes.some(r => r.giant), 'it goes off when the shooter\'s does', { watched: w.watched, remotes: w.remotes });
      alike(s, w, ok, { same: ['ring', 'explosion'], sounds: ['lance_giant', 'lance_nova', 'lance_giant_loop'], slack: 0.3 });
      // The nova's own bursts are scattered at random on each screen: the blast itself is where the shooter's was.
      const mine = (s.log.points.explosion ?? [])[0], theirs = w.log.points.explosion ?? [];
      ok(!!mine && theirs.some(q => near(mine, q, 1.5)), 'the nova goes off where the shooter\'s did', { mine, theirs });
    } },
  { id: 'lance-overgiant', weapon: 'lance', mods: ['lanceOvercharge'], set: { ball: true }, fire: { overcharge: true }, settle: 4200, during: 'giant',
    expect(s, w, ok) {
      ok(w.watched.giants === 1, 'the overcharged giant ball starts on the watcher', w.watched);
      ok(w.mid?.remotes.some(r => r.giant), 'it is in flight while the shooter\'s flies', w.mid?.remotes);
      ok(w.watched.giantLands === 1 && !w.remotes.some(r => r.giant), 'it detonates on the watcher when the shooter\'s does', { watched: w.watched, remotes: w.remotes });
      alike(s, w, ok, { same: ['ring', 'explosion'], sounds: ['lance_giant', 'lance_nova', 'lance_giant_loop'], slack: 0.35 });
    } },
  { id: 'lance-combo-plain', weapon: 'lance', fire: { combo: 'plain' }, settle: 2200, shotAt: 220,
    expect(s, w, ok) {
      ok(n(w.log.fx, 'explosion') >= 1 && n(w.log.fx, 'ring') >= 4, 'plain midair combo nova draws rings and explosion on the watcher', w.log.fx);
      alike(s, w, ok, { ends: ['explosion'], sounds: ['lance_combo'], tol: 2.5, slack: 0.5 });
    } },
  { id: 'lance-combo-sticky', weapon: 'lance', mods: ['lanceSticky'], fire: { combo: 'sticky' }, settle: 2800, shotAt: 220,
    expect(s, w, ok) {
      ok(n(w.log.fx, 'explosion') >= 5 && n(w.log.fx, 'ring') >= 4, 'sticky cluster shatter and its scatter sub-orbs draw rings and blasts on the watcher', w.log.fx);
      alike(s, w, ok, { sounds: ['lance_combo'], tol: 2.5, slack: 0.5 });
    } },
  { id: 'lance-combo-arc', weapon: 'lance', mods: ['lanceArc'], dummies: 2, tough: true, fire: { combo: 'arc' }, settle: 3200, shotAt: 280,
    expect(s, w, ok) {
      ok(n(w.log.fx, 'explosion') >= 1 && n(w.log.fx, 'arc') >= 20, 'arc lightning storm crackles across the room on the watcher', w.log.fx);
      alike(s, w, ok, { sounds: ['lance_combo', 'lance_arc'], tol: 2.5, slack: 0.6 });
    } },
  { id: 'lance-combo-implosion', weapon: 'lance', mods: ['lanceImplosion'], dummies: 2, tough: true, fire: { combo: 'implosion' }, settle: 3200, shotAt: 700,
    expect(s, w, ok) {
      ok(n(w.log.fx, 'ring') >= 4 && n(w.log.fx, 'arc') >= 10, 'super-singularity pull and collapse nova render on the watcher', w.log.fx);
      alike(s, w, ok, { sounds: ['lance_implode_pull', 'lance_implode_pop'], tol: 2.5, slack: 0.6 });
    } },
  { id: 'lance-combo-overcharge', weapon: 'lance', mods: ['lanceOvercharge', 'lanceStorage'], fire: { combo: 'overcharge' }, settle: 3800, shotAt: 250,
    expect(s, w, ok) {
      ok(n(w.log.fx, 'explosion') >= 1 && n(w.log.fx, 'ring') >= 5, 'overcharged combo nova renders its extra shock rings on the watcher', w.log.fx);
      alike(s, w, ok, { ends: ['explosion'], sounds: ['lance_combo'], tol: 2.5, slack: 0.5 });
    } },
  { id: 'lance-charge', weapon: 'lance', fire: { chargeTo: 0.5 }, cancel: 'reload', cancelHold: 420, settle: 700,
    expect(s, w, ok) {
      ok(n(w.log.fx, 'inhale') > 0 && n(w.log.loops, 'railgun_charge_loop') === 1, 'the charge is seen and heard at their muzzle', { fx: w.log.fx, loops: w.log.loops });
    } },

  { id: 'smg', weapon: 'smg', fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun() },
  { id: 'smg-suppressed', weapon: 'smg', mods: ['suppressor'], fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun({ sounds: ['smg_suppressed_shot'] }) },
  { id: 'smg-akimbo', weapon: 'smg', mods: ['smgAkimbo'], fire: { hold: 700 }, settle: 700, shotAt: 400,
    expect: gun({ more(s, w, ok) {
      const flashes = w.log.points.muzzleFlash ?? [];
      const apart = flashes.some(a => flashes.some(b => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.2));
      ok(apart, 'the flashes leave two muzzles, a hand apart', flashes.slice(0, 6));
    } }) },
  { id: 'smg-light', weapon: 'smg', mods: ['smgLight'], fire: { hold: 300 }, settle: 900, shotAt: 250,
    expect(s, w, ok) { ok(w.remotes.some(r => r.lit), 'their weapon light is lit on the watcher', w.remotes); } },
  { id: 'gimlet', weapon: 'gimlet', mods: ['gimletCan'], fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun() },
  { id: 'gimlet-long', weapon: 'gimlet', mods: ['gimletLong'], fire: { hold: 700 }, settle: 900, shotAt: 120, expect: gun() },
  { id: 'gimlet-launcher', weapon: 'gimlet', mods: ['gimletGl'], set: { launcher: true }, fire: { pump: 900, ms: 2400 }, settle: 2800, shotAt: 1500, expect: launcher({ sounds: ['launcher_thump'] }) },
  { id: 'harrow', weapon: 'harrow', fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun() },
  { id: 'harrow-api', weapon: 'harrow', mods: ['harrowApi'], fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun({ more(s, w, ok) { ok(n(w.log.fx, 'sparks') >= s.sent.fire, 'API sparks where the rounds land', w.log.fx); } }) },
  { id: 'harrow-short', weapon: 'harrow', mods: ['harrowShort'], fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun({ more(s, w, ok) { ok((w.log.flashes.carbineShort ?? 0) >= 1, 'concussive short-barrel flash on watcher', w.log.flashes); } }) },
  { id: 'harrow-long', weapon: 'harrow', mods: ['harrowLong'], fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun({ more(s, w, ok) { ok((w.log.tracers.scoutLong ?? 0) >= 1, 'long-barrel tracer on watcher', w.log.tracers); } }) },
  { id: 'harrow-can', weapon: 'harrow', mods: ['harrowCan'], fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun({ sounds: ['harrow2_suppressed_shot'], more(s, w, ok) { ok((w.log.flashes.suppressed ?? 0) >= 1, 'suppressed flash on watcher', w.log.flashes); } }) },
  // Short barrel + suppressor: the suppressed shot and flash, from the can on the short barrel's muzzle.
  { id: 'harrow-short-can', weapon: 'harrow', mods: ['harrowShort', 'harrowCan'], fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun({ sounds: ['harrow2_suppressed_shot'], more(s, w, ok) { ok((w.log.flashes.suppressed ?? 0) >= 1 && !(w.log.flashes.carbineShort ?? 0), 'suppressed flash on watcher, no short-barrel blast', w.log.flashes); } }) },
  // The SD barrel: suppressed by itself, at the short barrel's rate.
  { id: 'harrow-sd', weapon: 'harrow', mods: ['harrowSd'], fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun({ sounds: ['harrow2_suppressed_shot'], more(s, w, ok) { ok((w.log.flashes.suppressed ?? 0) >= 1 && !(w.log.flashes.carbineShort ?? 0), 'suppressed flash on watcher, no short-barrel blast', w.log.flashes); } }) },
  { id: 'harrow-switch-sd', weapon: 'harrow', mods: ['harrowSd'], startWith: 'smg', fire: { afterSwitch: true }, settle: 700,
    expect: firstShot('suppressed', 'harrow2_suppressed_shot') },
  { id: 'harrow-switch-can', weapon: 'harrow', mods: ['harrowCan'], startWith: 'smg', fire: { afterSwitch: true }, settle: 700,
    expect: firstShot('suppressed', 'harrow2_suppressed_shot') },
  { id: 'harrow-switch-short', weapon: 'harrow', mods: ['harrowShort'], startWith: 'smg', fire: { afterSwitch: true }, settle: 700,
    expect: firstShot('carbineShort') },
  { id: 'harrow-bolt', weapon: 'harrow', mods: ['harrowBolt'], fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun() },
  // The integrated sight and the polymer stock change nothing a watcher sees: the Harrow fires and lands as the bare gun.
  { id: 'harrow-isight', weapon: 'harrow', mods: ['harrowIsight', 'harrowPoly'], fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun() },
  // So does the Flat Top.
  { id: 'harrow-flat-top', weapon: 'harrow', mods: ['harrowFlatTop', 'reddot'], fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun() },
  // The calibre conversions: heard and seen as the SMG's and the Gimlet's rounds, loud and through a can.
  { id: 'harrow-9mm', weapon: 'harrow', mods: ['harrow9mm', 'harrowShort'], fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun({ sounds: ['smg_shot'] }) },
  { id: 'harrow-556', weapon: 'harrow', mods: ['harrow556', 'harrowForend'], fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun({ sounds: ['gimlet_shot'] }) },
  { id: 'harrow-556-can', weapon: 'harrow', mods: ['harrow556', 'harrowCan'], fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun({ sounds: ['gimlet_suppressed_shot'] }) },
  { id: 'harrow-isight-long', weapon: 'harrow', mods: ['harrowIsight', 'harrowLong', 'harrowStock'], fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun({ more(s, w, ok) { ok((w.log.tracers.scoutLong ?? 0) >= 1, 'long-barrel tracer on watcher', w.log.tracers); } }) },
  { id: 'shear', weapon: 'shear', fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun() },
  { id: 'bodkin-oicw', weapon: 'bodkin', mods: ['bodkinOicw'], set: { launcher: true }, fire: { pump: 700, ms: 1800 }, settle: 2400, shotAt: 1000, expect: launcher({ sounds: ['bodkin_oicw_shot'] }) },
  { id: 'flail', weapon: 'flail', fire: { hold: 700 }, settle: 700, shotAt: 400, expect: gun() },
  { id: 'shotgun', weapon: 'shotgun', fire: { pump: 650, ms: 1500 }, settle: 900, shotAt: 120, expect: gun({ casing: false }) },
  { id: 'shotgun-flechette', weapon: 'shotgun', mods: ['shotgunFlechette'], fire: { pump: 650, ms: 1500 }, settle: 900, shotAt: 120,
    expect: gun({ casing: false, same: ['needle'] }) },
  { id: 'shotgun-choke', weapon: 'shotgun', mods: ['shotgunChoke'], fire: { pump: 650, ms: 800 }, settle: 900, shotAt: 120, expect: gun({ casing: false, tol: 0.5 }) },
  // The Mattock (docs/proposals/mattock.md): a slow pump, so one shot a second; each load and the parts that change what is drawn.
  { id: 'mattock', weapon: 'mattock', fire: { pump: 1100, ms: 2400 }, settle: 1200, shotAt: 120, expect: gun({ casing: false }) },
  // The slug's own tracer (fx/recipes/mattockSlug.ts: hot streak, white head, heat, smoke, bent air) on the watcher; its wave's
  // knockdowns are the host's (the host waves a guest's slug); its blast is the shooter's, a guest's sent as blast claims.
  { id: 'mattock-slug', weapon: 'mattock', mods: ['mattockSlug'], fire: { pump: 1100, ms: 2400 }, settle: 1200, shotAt: 120, expect: gun({ casing: false, noImpact: true, same: ['slugImpact'], ends: ['slugImpact'], more(s, w, ok) {
    ok((w.log.tracers.mattockSlug ?? 0) >= s.sent.fire, 'the slug\'s own tracer on the watcher', w.log.tracers);
    if (w.hosting) ok(w.watched.slugWaves >= s.sent.fire, 'the host waves a guest\'s slug', w.watched);
    else ok(w.watched.slugWaves === 0, 'a guest waves nobody', w.watched);
  } }) },
  { id: 'mattock-rubber', weapon: 'mattock', mods: ['mattockRubber'], fire: { pump: 1100, ms: 2400 }, settle: 1200, shotAt: 120, expect: gun({ casing: false }) },
  { id: 'mattock-flash', weapon: 'mattock', mods: ['mattockFlash'], fire: { pump: 1100, ms: 2400 }, settle: 1400, shotAt: 120,
    expect: gun({ casing: false, more(s, w, ok) { ok(w.watched.flashBursts >= s.sent.fire, 'the flash shell bursts where it lands on the watcher', w.watched); } }) },
  { id: 'mattock-dragon', weapon: 'mattock', mods: ['mattockDragon'], fire: { pump: 1100, ms: 2400 }, settle: 1200, shotAt: 120, expect: gun({ casing: false }) },
  { id: 'mattock-flechette', weapon: 'mattock', mods: ['mattockFlechette'], fire: { pump: 1100, ms: 2400 }, settle: 1200, shotAt: 120,
    expect: gun({ casing: false, same: ['needle'] }) },
  { id: 'mattock-sawn', weapon: 'mattock', mods: ['mattockSawn'], fire: { pump: 1100, ms: 2400 }, settle: 1200, shotAt: 120, expect: gun({ casing: false }) },
  { id: 'mattock-long', weapon: 'mattock', mods: ['mattockLong'], fire: { pump: 1100, ms: 2400 }, settle: 1200, shotAt: 120, expect: gun({ casing: false, tol: 0.5 }) },
  { id: 'mattock-brake', weapon: 'mattock', mods: ['mattockBrake'], fire: { pump: 1100, ms: 2400 }, settle: 1200, shotAt: 120, expect: gun({ casing: false }) },
  // The duckbill: the flat fan of pellets (the row's ellipse, drawn from the same seed) must land where the shooter's did.
  { id: 'mattock-duckbill', weapon: 'mattock', mods: ['mattockDuckbill'], fire: { pump: 1100, ms: 2400 }, settle: 1200, shotAt: 120, expect: gun({ casing: false }) },
  // The Pound of Flesh: the beam's pellets, from the same seed in its tight cone, must land where the shooter's did; and the
  // owner's build (long barrel, the choke, 140 darts) with them.
  { id: 'mattock-pound', weapon: 'mattock', mods: ['mattockPound'], fire: { pump: 1100, ms: 2400 }, settle: 1200, shotAt: 120, expect: gun({ casing: false }) },
  { id: 'mattock-pound-build', weapon: 'mattock', mods: ['mattockLong', 'mattockPound', 'mattockFlechette'], fire: { pump: 1100, ms: 2400 }, settle: 1200, shotAt: 120, expect: gun({ casing: false }) },
  { id: 'mattock-grease', weapon: 'mattock', mods: ['mattockGrease'], fire: { pump: 850, ms: 1800 }, settle: 1000, shotAt: 120, expect: gun({ casing: false }) },
  // The AUGER (docs/proposals/auger.md section 4): one round a 0.7 s through two bodies in the lane, a cone of fragments out of
  // each body it leaves (drawn on every screen from the shooter's seed), and the crack beside its path given by the host (so
  // only a host watching a guest's round counts it). Its loads: the Tungsten core further through, the Scab rounds stopping.
  { id: 'auger', weapon: 'auger', dummies: 2, fire: { pump: 800, ms: 2400 }, settle: 1200, shotAt: 120, expect: augerCase() },
  { id: 'auger-tungsten', weapon: 'auger', mods: ['augerTungsten'], dummies: 2, fire: { pump: 800, ms: 2400 }, settle: 1200, shotAt: 120, expect: augerCase() },
  { id: 'auger-scab', weapon: 'auger', mods: ['augerScab'], dummies: 2, fire: { pump: 800, ms: 2400 }, settle: 1200, shotAt: 120, expect: augerCase(false) },
  // Bipod: the shooter stands still, so the faster braced rate; what is drawn is the plain round's.
  { id: 'auger-bipod', weapon: 'auger', mods: ['augerBipod'], fire: { pump: 600, ms: 2400 }, settle: 1200, shotAt: 120, expect: gun() },
  { id: 'thresher', weapon: 'thresher', fire: { hold: 800 }, settle: 800, shotAt: 400, expect: gun() },
  { id: 'deuce', weapon: 'deuce', set: { mag: 2 }, fire: { tap: 80 }, settle: 900, shotAt: 120, expect: gun({ casing: false }) },
  { id: 'deuce-both', weapon: 'deuce', set: { mag: 2 }, action: 'aim', fire: { tap: 80 }, settle: 900, shotAt: 120, expect: gun({ casing: false, same: [] }) },
  { id: 'deuce-quad-both', weapon: 'deuce', mods: ['deuceQuad'], set: { mag: 4 }, action: 'aim', fire: { tap: 80 }, settle: 900, shotAt: 120, expect: gun({ casing: false, same: [] }) },
  { id: 'rocket', weapon: 'rocket', fire: { pump: 800, ms: 2600 }, settle: 2400, shotAt: 1500, expect: launcher() },
  { id: 'rocket-laser', weapon: 'rocket', before: 'aim', fire: { pump: 800, ms: 2600 }, settle: 2400, shotAt: 1500, after: 'aim',
    expect: launcher({ more(s, w, ok) {
      ok(n(w.log.fx, 'beam') >= 5, `their laser line is drawn while the sight is up (${n(s.log.fx, 'beam')} frames and ${n(w.log.fx, 'beam')})`, n(w.log.fx, 'beam'));
    } }) },
  // The thermobaric round: on every screen the blunt banded rocket, its own crack where a rocket has its boom, the blast
  // where the shooter's went off, and the wall of air travelling out and throwing what lies loose as it passes.
  { id: 'rocket-thermo', weapon: 'rocket', mods: ['rocketThermo'], set: { alt: true }, dummies: 3, fire: { tap: 80 }, settle: 2600, shotAt: 330,
    expect: launcher({ more(s, w, ok) {
      alike(s, w, ok, { sounds: ['autocannon_blast', 'tank_cannon'] });
      ok(n(w.log.sounds, 'rocket_explosion') === 0, 'it is not heard as a plain rocket', w.log.sounds);
      ok(n(w.log.fx, 'thermoRound') === n(s.log.fx, 'thermoRound') && n(w.log.fx, 'thermoRound') >= 1, `the round flies as a thermobaric round (${n(s.log.fx, 'thermoRound')} and ${n(w.log.fx, 'thermoRound')})`, w.log.fx);
      ok(n(w.log.fx, 'waveBand') >= 10, `its wall of air travels on the watcher, band by band (${n(s.log.fx, 'waveBand')} on the shooter's, ${n(w.log.fx, 'waveBand')} here)`, w.log.fx);
    } }) },
  { id: 'rocket-tandem', weapon: 'rocket', mods: ['rocketTandem'], set: { alt: true }, dummies: 1, fire: { tap: 80 }, settle: 2000, shotAt: 260,
    expect: launcher({ more(s, w, ok) {
      ok(n(w.log.sounds, 'impact_armor') >= 1, 'tandem precursor armour-strip crack is heard on the watcher', w.log.sounds);
      ok(n(w.log.fx, 'ring') >= 1, 'tandem precursor ring is seen on the watcher', w.log.fx);
    } }) },
  { id: 'rocket-airburst', weapon: 'rocket', mods: ['rocketAirburst'], fire: { tap: 340 }, settle: 2000, shotAt: 640,
    expect: launcher({ more(s, w, ok) {
      ok(n(w.log.fx, 'ring') >= 1, 'airburst shock ring is seen on the watcher', w.log.fx);
      ok(n(w.log.fx, 'tracer') >= 4, `airburst downward shrapnel tracers are seen (${n(s.log.fx, 'tracer')} and ${n(w.log.fx, 'tracer')})`, w.log.fx);
    } }) },
  { id: 'rocket-twin', weapon: 'rocket', mods: ['rocketTwin'], set: { mag: 2 }, fire: { pump: 280, ms: 650 }, settle: 2200, shotAt: 420,
    expect: launcher({ more(s, w, ok) {
      ok(s.sent.round >= 2 && w.drawn.round === s.sent.round, `both twin-tube rockets fired and arrived (${s.sent.round} and ${w.drawn.round})`, { sent: s.sent, drawn: w.drawn });
    } }) },
  { id: 'rocket-siege', weapon: 'rocket', mods: ['rocketSiege'], fire: { tap: 80 }, settle: 3000, shotAt: 420,
    expect: launcher({ more(s, w, ok) {
      ok(s.sent.round >= 1 && w.drawn.round === s.sent.round, `the siege rocket left and arrived (${s.sent.round} and ${w.drawn.round})`, { sent: s.sent, drawn: w.drawn });
      ok(n(w.log.sounds, 'hellfire_rocket_blast') >= 1, 'its own blast is heard on the watcher', w.log.sounds);
      ok(n(w.log.sounds, 'rocket_explosion') === 0, 'it is not heard as a plain rocket', w.log.sounds);
    } }) },
  { id: 'rocket-bunker', weapon: 'rocket', mods: ['rocketBunker'], set: { alt: true }, fire: { tap: 80 }, settle: 2200, shotAt: 360,
    expect: launcher({ more(s, w, ok) {
      ok(n(w.log.fx, 'bunkerRound') === n(s.log.fx, 'bunkerRound') && n(w.log.fx, 'bunkerRound') >= 1, `the round flies as a bunker-buster (${n(s.log.fx, 'bunkerRound')} and ${n(w.log.fx, 'bunkerRound')})`, w.log.fx);
    } }) },
  { id: 'rocket-booster', weapon: 'rocket', mods: ['rocketBooster'], fire: { tap: 80 }, settle: 2200, shotAt: 160,
    expect: launcher({ more(s, w, ok) {
      ok(n(w.log.fx, 'ring') >= 1 && n(w.log.fx, 'sparks') >= 2, 'amplified recoilless booster backblast is seen on the watcher', w.log.fx);
    } }) },
  { id: 'rocket-tripwire', weapon: 'rocket', mods: ['rocketTripwire'], set: { alt: true }, fire: { tap: 80 }, settle: 1600, shotAt: 1200,
    expect(s, w, ok, info) {
      ok(w.drawn.round === s.sent.round && s.sent.round >= 1, `tripwire rocket arrived (${s.sent.round} sent, ${w.drawn.round} drawn)`, { sent: s.sent, drawn: w.drawn });
      alike(s, w, ok, { same: ['muzzleFlash'], sounds: [...info.sounds, 'mgl_stick', 'stake_beep'] });
      ok(n(w.log.fx, 'beam') >= 3, `armed tripwire laser beam is drawn on the watcher (${n(s.log.fx, 'beam')} and ${n(w.log.fx, 'beam')})`, w.log.fx);
    } },
  // The satchel's charges: thrown at the wall or the floor, then set off by right click (`then`). What stands on its own is the copy's own light and beam.
  ...[['satchel-demo', 'satchelDemo', {}], ['satchel-mine', 'satchelMine', {}], ['satchel-claymore', 'satchelClaymore', { tracer: 20 }], ['satchel-shaped', 'satchelShaped', { beam: 3 }], ['satchel-tankmine', 'satchelTankMine', { beam: 1 }]].map(([id, mod, least]) => (
    { id, weapon: 'satchel', mods: [mod], fire: { tap: 80 }, then: { at: 2600, action: 'aim' }, settle: 1600, shotAt: 1800, expect(s, w, ok) {
      ok(s.sent.round >= 1 && w.drawn.round === s.sent.round, `the charge arrived (${s.sent.round} sent, ${w.drawn.round} drawn)`, { sent: s.sent, drawn: w.drawn });
      ok(w.projectiles === 0, 'no copy is left lying there', w.projectiles);
      ok(n(w.log.fx, 'explosion') >= 1 && n(w.log.fx, 'explosion') === n(s.log.fx, 'explosion'), `it went off on both (${n(s.log.fx, 'explosion')} and ${n(w.log.fx, 'explosion')})`, w.log.fx);
      for (const [k, v] of Object.entries(least)) ok(n(w.log.fx, k) >= v && n(s.log.fx, k) >= v, `${k} is drawn on both (${n(s.log.fx, k)} and ${n(w.log.fx, k)})`, w.log.fx);
    } })),
  // `flat`: a mega-blast's booms and rubble are all round whoever hears them, quieter the farther off (fx/recipes/megaBlast.ts).
  { id: 'satchel-ied', flat: /^(explosion_|vehicle_explode|concrete_crumble)/, weapon: 'satchel', mods: ['satchelIed'], fire: { hold: 1800 }, then: [{ at: 2600, action: 'aim' }, { at: 3500, action: 'aim' }], settle: 3500, shotAt: 1700, expect(s, w, ok) {
    ok(s.sent.round >= 1 && w.drawn.round === s.sent.round, `the IED arrived (${s.sent.round} sent, ${w.drawn.round} drawn)`, { sent: s.sent, drawn: w.drawn });
    ok(n(w.log.sounds, 'phone_ring') === 1 && n(s.log.sounds, 'phone_ring') === 1, 'it rings on both screens', w.log.sounds);
    ok(n(w.log.fx, 'explosion') >= 1, 'it went off on the watcher', w.log.fx);
    ok(w.projectiles === 0, 'no copy is left lying there', w.projectiles);
  } },
  { id: 'quiver-salvo', weapon: 'quiver', action: 'aim', fire: { tap: 80 }, settle: 3200, shotAt: 700, expect: launcher({ tol: 3 }) },
  { id: 'quiver-cluster', weapon: 'quiver', mods: ['quiverCluster'], dummies: 2, tough: true, fire: { hold: 600 }, settle: 3400, shotAt: 950,
    expect(s, w, ok) {
      ok(w.drawn.round === s.sent.round && s.sent.round >= 4, `every cluster missile arrived (${s.sent.round} sent, ${w.drawn.round} drawn)`, { sent: s.sent, drawn: w.drawn });
      ok(w.projectiles === 0, 'no copy is left flying', w.projectiles);
      ok(n(w.log.fx, 'ring') >= 2, `standoff pop rings drawn on watcher (${n(w.log.fx, 'ring')})`, w.log.fx);
      ok(n(w.log.fx, 'explosion') >= 6, `bomblet explosions ripple on watcher (${n(s.log.fx, 'explosion')} and ${n(w.log.fx, 'explosion')})`, w.log.fx);
    } },
  { id: 'quiver-tandem', weapon: 'quiver', mods: ['quiverTandem'], dummies: 2, tough: true, fire: { hold: 600 }, settle: 3600, shotAt: 1050,
    expect(s, w, ok) {
      ok(w.drawn.round === s.sent.round && s.sent.round >= 4, `every tandem missile arrived (${s.sent.round} sent, ${w.drawn.round} drawn)`, { sent: s.sent, drawn: w.drawn });
      ok(w.projectiles === 0, 'no copy is left flying', w.projectiles);
      ok(n(w.log.fx, 'beam') >= 4 && n(w.log.fx, 'tracer') >= 2 && n(w.log.fx, 'sparks') >= 2, `copper-white AP jet beams, needles and spall sparks drawn on watcher (${n(w.log.fx, 'beam')} beams, ${n(w.log.fx, 'tracer')} tracers, ${n(w.log.fx, 'sparks')} sparks)`, w.log.fx);
    } },
  { id: 'quiver-flechette', weapon: 'quiver', mods: ['quiverFlechette'], dummies: 2, tough: true, fire: { hold: 600 }, settle: 2800, shotAt: 850,
    expect(s, w, ok) {
      ok(w.drawn.round === s.sent.round && s.sent.round >= 4, `every flechette missile arrived (${s.sent.round} sent, ${w.drawn.round} drawn)`, { sent: s.sent, drawn: w.drawn });
      ok(w.projectiles === 0, 'no copy is left flying', w.projectiles);
      ok(n(w.log.fx, 'ring') >= 2 && n(w.log.fx, 'tracer') >= 20, `canister pop and dart cone tracers drawn on watcher (${n(w.log.fx, 'ring')} rings, ${n(w.log.fx, 'tracer')} tracers)`, w.log.fx);
    } },
  { id: 'quiver-fuse', weapon: 'quiver', mods: ['quiverFuse'], dummies: 1, tough: true, fire: { hold: 450 }, settle: 3800, shotAt: 1100,
    expect(s, w, ok) {
      ok(w.drawn.round === s.sent.round && s.sent.round >= 4, `every delayed-fuse missile arrived (${s.sent.round} sent, ${w.drawn.round} drawn)`, { sent: s.sent, drawn: w.drawn });
      ok(w.projectiles === 0, 'no copy is left flying', w.projectiles);
      ok(n(w.log.fx, 'explosion') >= 2, `delayed blasts detonate on watcher (${n(s.log.fx, 'explosion')} and ${n(w.log.fx, 'explosion')})`, w.log.fx);
      ok(n(w.log.fx, 'thrustBone') >= 10, `the burning motor throws the watcher's copy of the body (${n(s.log.fx, 'thrustBone')} pushes there, ${n(w.log.fx, 'thrustBone')} here)`, w.log.fx);
    } },
  { id: 'quiver-micro', weapon: 'quiver', mods: ['quiverMicro'], fire: { hold: 700 }, settle: 2800, shotAt: 450,
    expect: launcher({ tol: 3, more(s, w, ok) {
      ok(s.sent.round >= 6, `full-auto micro stream launches rapid salvo (${s.sent.round} rounds)`, s.sent);
    } }) },
  { id: 'quiver-sam', weapon: 'quiver', mods: ['quiverSam'], set: { mag: 1 }, fire: { hold: 350 }, settle: 2600, shotAt: 450,
    expect: launcher({ tol: 3, more(s, w, ok) {
      ok(s.sent.round === 1, `SAM fires one big missile (${s.sent.round})`, s.sent);
    } }) },
  { id: 'quiver-mirv', weapon: 'quiver', mods: ['quiverMirv'], dummies: 1, tough: true, fire: { hold: 600 }, settle: 3400, shotAt: 950,
    expect(s, w, ok) {
      ok(w.drawn.round === s.sent.round && s.sent.round >= 4, `every MIRV bus arrived (${s.sent.round} sent, ${w.drawn.round} drawn)`, { sent: s.sent, drawn: w.drawn });
      ok(w.projectiles === 0, 'no copy is left flying', w.projectiles);
      ok(n(w.log.fx, 'ring') >= 2 && n(w.log.fx, 'explosion') >= 6, `MIRV split rings and converging child blasts drawn on watcher (${n(w.log.fx, 'ring')} rings, ${n(w.log.fx, 'explosion')} blasts)`, w.log.fx);
    } },
  { id: 'quiver-braid', weapon: 'quiver', mods: ['quiverBraid'], action: 'aim', fire: { tap: 80 }, settle: 3000, shotAt: 650,
    expect(s, w, ok) {
      ok(w.drawn.round === s.sent.round && s.sent.round >= 4, `every braided missile arrived (${s.sent.round} sent, ${w.drawn.round} drawn)`, { sent: s.sent, drawn: w.drawn });
      ok(w.projectiles === 0, 'no copy is left flying', w.projectiles);
      ok(n(w.log.fx, 'explosion') >= 1, `braided breaching blast drawn on watcher (${n(w.log.fx, 'explosion')})`, w.log.fx);
    } },
  { id: 'quiver-airburst', weapon: 'quiver', mods: ['quiverAirburst'], action: 'aim', fire: { tap: 80 }, settle: 3000, shotAt: 650,
    expect(s, w, ok) {
      ok(w.drawn.round === s.sent.round && s.sent.round >= 4, `every airburst missile arrived (${s.sent.round} sent, ${w.drawn.round} drawn)`, { sent: s.sent, drawn: w.drawn });
      ok(w.projectiles === 0, 'no copy is left flying', w.projectiles);
      ok(n(w.log.fx, 'tracer') >= 16, `overhead airburst shrapnel tracers drawn on watcher (${n(w.log.fx, 'tracer')})`, w.log.fx);
    } },
  { id: 'quiver-spotter', weapon: 'quiver', mods: ['quiverSpotter', 'quiverSix'], dummies: 2, tough: true, fire: { hold: 900 }, settle: 3400, shotAt: 700,
    expect(s, w, ok) {
      ok(w.drawn.round === s.sent.round && s.sent.round === 6, `six-tube salvo arrived (${s.sent.round} sent, ${w.drawn.round} drawn)`, { sent: s.sent, drawn: w.drawn });
      ok(w.drawn.loop >= 1, `spotter paint synced to watcher (${w.drawn.loop} loop events)`, w.drawn);
      // Six marks on two bodies and the release re-marking them: told once a body, not once a mark.
      ok(n(s.log.fx, 'spotSent') >= 1 && n(s.log.fx, 'spotSent') <= 3, `a re-mark is not sent again while the others' copy has time left (${n(s.log.fx, 'spotSent')} spot marks sent for 2 bodies)`, s.log.fx);
      ok(w.projectiles === 0, 'no copy is left flying', w.projectiles);
    } },
  { id: 'quiver-micro-mirv', weapon: 'quiver', mods: ['quiverMicro', 'quiverMirv'], dummies: 2, tough: true, fire: { hold: 420 }, settle: 3200, shotAt: 700,
    expect(s, w, ok) {
      ok(w.drawn.round === s.sent.round && s.sent.round >= 3, `micro MIRV stream arrived (${s.sent.round} sent, ${w.drawn.round} drawn)`, { sent: s.sent, drawn: w.drawn });
      ok(w.projectiles === 0, 'no nano rocket copy left flying', w.projectiles);
      ok(n(w.log.fx, 'ring') >= 4 && n(w.log.fx, 'sparks') >= 6, `nano split rings and sparkling pops drawn on watcher (${n(w.log.fx, 'ring')} rings, ${n(w.log.fx, 'sparks')} sparks)`, w.log.fx);
    } },
  { id: 'quiver-sam-top', weapon: 'quiver', mods: ['quiverSam', 'quiverTop'], set: { mag: 1 }, dummies: 1, tough: true, fire: { hold: 450 }, settle: 3000, shotAt: 550,
    expect(s, w, ok) {
      ok(w.drawn.round === s.sent.round && s.sent.round === 1, `SAM top-attack round arrived (${s.sent.round} sent, ${w.drawn.round} drawn)`, { sent: s.sent, drawn: w.drawn });
      ok(w.projectiles === 0, 'no SAM copy left flying', w.projectiles);
      ok(n(w.log.fx, 'explosion') >= 1, `SAM top-attack blast drawn on watcher (${n(w.log.fx, 'explosion')})`, w.log.fx);
    } },
  { id: 'quiver-sam-airburst', weapon: 'quiver', mods: ['quiverSam', 'quiverAirburst'], set: { mag: 1 }, action: 'aim', fire: { tap: 80 }, settle: 2800, shotAt: 450,
    expect(s, w, ok) {
      ok(w.drawn.round === s.sent.round && s.sent.round === 1, `SAM airburst round arrived (${s.sent.round} sent, ${w.drawn.round} drawn)`, { sent: s.sent, drawn: w.drawn });
      ok(w.projectiles === 0, 'no SAM flak copy left flying', w.projectiles);
      ok(n(w.log.fx, 'tracer') >= 16, `SAM overhead flak tracers drawn on watcher (${n(w.log.fx, 'tracer')})`, w.log.fx);
    } },
  // The Quiver's second batch (2026-12-22): each new mod once, and a warhead under every helix charge. `sees`: what the watcher
  // must have drawn, at least so many times. The last number is the rounds sent (a chain's hops are rounds of their own).
  ...[
    ['thermo', ['quiverThermo'], false, { explosion: 3, ring: 4 }, 4],
    ['napalm', ['quiverNapalm'], false, { napalmSplash: 6, explosion: 3 }, 4],
    ['arc', ['quiverArc'], false, { arc: 4, ring: 6 }, 4],
    ['cryo', ['quiverCryo'], false, { frostShatter: 4, smoke: 10 }, 4],
    ['gravity', ['quiverGravity'], false, { inhale: 4, arc: 2 }, 4],
    ['acid', ['quiverAcid'], false, { ring: 6, explosion: 3 }, 4],
    ['skim', ['quiverSkim'], false, { explosion: 3, dust: 3 }, 4],
    ['ram', ['quiverRam'], false, { explosion: 3 }, 4],
    ['wire', ['quiverWire', 'quiverRing'], true, { ring: 1, explosion: 2 }, 4],
    ['chain', ['quiverChain'], false, { explosion: 5 }, 5],
    ['volley', ['quiverVolley', 'quiverLine'], true, { explosion: 3 }, 4],
    ['scorch', ['quiverScorch'], false, { dragonBreath: 1, explosion: 3 }, 4],
    ['kicker', ['quiverKicker'], false, { explosion: 3, ring: 2 }, 4],
    ['sky-tandem', ['quiverTandem', 'quiverAirburst'], true, { beam: 6, ring: 6 }, 4],
    ['sky-flechette', ['quiverFlechette', 'quiverAirburst'], true, { tracer: 80 }, 4],
    ['sky-arc', ['quiverArc', 'quiverAirburst'], true, { arc: 20 }, 4],
    ['braid-cryo', ['quiverCryo', 'quiverBraid'], true, { frostShatter: 2, smoke: 12 }, 4],
    ['braid-fuse', ['quiverFuse', 'quiverBraid'], true, { sparks: 30, explosion: 1 }, 4],
    ['ring-napalm', ['quiverNapalm', 'quiverRing'], true, { napalmSplash: 8, dragonBreath: 3 }, 4],
    ['line-gravity', ['quiverGravity', 'quiverLine'], true, { inhale: 6 }, 4],
    ['jumbo-thermo', ['quiverSam', 'quiverThermo'], false, { smoke: 40, explosion: 1 }, 1],
    ['jumbo-cryo', ['quiverSam', 'quiverCryo'], false, { frostShatter: 6 }, 1],
  ].map(([id, mods, right, sees, rounds]) => ({
    id: `quiver-${id}`, weapon: 'quiver', mods, dummies: 2, tough: true, ...(mods.includes('quiverSam') ? { set: { mag: 1 } } : {}),
    ...(right ? { action: 'aim', fire: { tap: 80 } } : { fire: { hold: 600 } }), settle: 4800, shotAt: 950,
    expect(s, w, ok) {
      ok(w.drawn.round === s.sent.round && s.sent.round >= rounds, `every missile arrived (${s.sent.round} sent, ${w.drawn.round} drawn)`, { sent: s.sent, drawn: w.drawn });
      ok(w.projectiles === 0, 'no copy is left flying', w.projectiles);
      for (const [name, least] of Object.entries(sees)) ok(n(w.log.fx, name) >= least, `${name} on the watcher (${n(s.log.fx, name)} there, ${n(w.log.fx, name)} here, at least ${least})`, w.log.fx);
    },
  })),
  { id: 'sabot', weapon: 'sabot', fire: { pump: 600, ms: 1300 }, settle: 800, shotAt: 120, expect: gun({ casing: false }) },
  { id: 'sabot-raufoss', weapon: 'sabot', mods: ['raufoss'], fire: { tap: 80 }, settle: 900, shotAt: 120,
    expect(s, w, ok) {
      ok(w.watched.raufoss === 1, 'the round is a Raufoss round on the watcher', w.watched);
      alike(s, w, ok, { same: ['burst', 'ring', 'embers'], ends: ['burst'], sounds: ['cannon_burst'], decals: ['scorch'], slack: 0.2 });
    } },
  // Its mods of 2026-12-31: the accelerator's crack and faster dart, the burning dart, the dart that turns, the second dart on letting go.
  { id: 'sabot-coil', weapon: 'sabot', mods: ['sabotCoil', 'sabotCan'], fire: { tap: 80 }, settle: 1100, shotAt: 120, expect: gun({ casing: false }) },
  { id: 'sabot-pyro', weapon: 'sabot', mods: ['sabotPyro'], fire: { tap: 80 }, settle: 1100, shotAt: 120, expect: gun({ casing: false }) },
  // It ends in a man, so there is no wall to mark: what counts is that every screen drew it bending as often.
  { id: 'sabot-fins', weapon: 'sabot', mods: ['sabotFins'], dummies: 2, fire: { tap: 80 }, settle: 1100, shotAt: 120,
    expect(s, w, ok) {
      ok(s.log.tracers.dart >= 2 && w.log.tracers.dart === s.log.tracers.dart, `the dart bends as often (${s.log.tracers.dart} and ${w.log.tracers.dart})`, w.log.tracers);
      alike(s, w, ok, { same: ['muzzleFlash'], ends: ['tracer'], sounds: ['sabot_shot'], slack: 0.2 });
    } },
  { id: 'sabot-binary', weapon: 'sabot', mods: ['sabotBinary'], fire: { tap: 80 }, settle: 1100, shotAt: 120, expect: gun({ casing: false }) },
  { id: 'awl', weapon: 'awl', mods: ['awlBarrel'], fire: { tap: 80 }, settle: 1100, shotAt: 120, expect: gun({ casing: false }) },
  // The Furrow (docs/proposals/furrow-rifle.md section 5): a shot, the long barrel's wake, and both reloads.
  { id: 'furrow', weapon: 'furrow', fire: { tap: 80 }, settle: 1300, shotAt: 120, expect: gun({ casing: false }) },
  { id: 'furrow-long', weapon: 'furrow', mods: ['furrowLong'], fire: { tap: 80 }, settle: 1300, shotAt: 120, expect: gun({ casing: false }) },
  // Its bayonet (weapons/bayonet.ts): hold R, then a tap of fire is the stab, held and let go it is the charge. Each is a swing on
  // their body with its sound; the charge also sends the dash's streaks and its sound (melee:fx), as the katana's dash does.
  { id: 'furrow-stab', weapon: 'furrow', mods: ['furrowBayonet'], before: 'reload', beforeMs: 550, fire: { tap: 80 }, settle: 900, shotAt: 160,
    expect(s, w, ok) {
      ok(s.sent.fire >= 1 && w.watched.swings === s.sent.fire, `the stab arrives as a swing (${s.sent.fire} sent, ${w.watched.swings} seen)`, { sent: s.sent, watched: w.watched });
      ok(n(w.log.sounds, 'furrow_bayonet_stab') >= 1, 'the stab is heard from them', w.log.sounds);
      ok(n(w.log.fx, 'tracer') === 0 && n(w.log.fx, 'muzzleFlash') === 0, 'and it is no shot: no round, no flash', w.log.fx);
    } },
  { id: 'furrow-charge', weapon: 'furrow', mods: ['furrowBayonet'], before: 'reload', beforeMs: 550, fire: { hold: 650 }, settle: 1400, shotAt: 250,
    expect(s, w, ok) {
      ok(s.sent.fire >= 1 && w.watched.swings === s.sent.fire, `the charge arrives as a swing (${s.sent.fire} sent, ${w.watched.swings} seen)`, { sent: s.sent, watched: w.watched });
      ok(s.sent.mfx >= 2 && w.drawn.mfx === s.sent.mfx, `its streaks and dash sound arrived (${s.sent.mfx} sent, ${w.drawn.mfx} drawn)`, { sent: s.sent, drawn: w.drawn });
      ok(n(w.log.fx, 'dashStreaks') >= 1, 'at least one row of dash streaks', w.log.fx);
      ok(n(w.log.sounds, 'furrow_bayonet_stab') >= 1 && n(w.log.sounds, 'blade_dash') >= 1, 'the thrust and the dash are heard from them', w.log.sounds);
      ok(n(w.log.fx, 'tracer') === 0 && n(w.log.fx, 'muzzleFlash') === 0, 'and it is no shot: no round, no flash', w.log.fx);
    } },
  { id: 'autocannon', weapon: 'autocannon', fire: { pump: 500, ms: 2200 }, settle: 2000, shotAt: 1300, expect: launcher() },
  { id: 'autocannon-flak', weapon: 'autocannon', mods: ['autocannonFlak'], fire: { pump: 500, ms: 2200 }, settle: 2000, shotAt: 1300,
    expect: launcher({ more(s, w, ok) {
      // A ring a burst (the shell's trail leaves rings too, fewer on a copy that a late word cut short).
      ok(n(w.log.fx, 'ring') >= s.sent.round, `each shell\'s air burst and its ring (${s.sent.round} shells, ${n(w.log.fx, 'ring')} rings)`, w.log.fx);
      ok(n(w.log.fx, 'tracer') >= 10, `the fragments\' tracers (${n(s.log.fx, 'tracer')} and ${n(w.log.fx, 'tracer')})`, w.log.fx);
    } }) },
  { id: 'sword', weapon: 'sword', fire: { pump: 500, ms: 1400 }, settle: 700, shotAt: 150,
    expect(s, w, ok) {
      ok(w.watched.swings === s.sent.fire && w.watched.swings >= 2, `every swing arrived (${s.sent.fire} and ${w.watched.swings})`, w.watched);
      alike(s, w, ok, { same: ['slash'], ends: ['slash'], sounds: ['katana_swing_light'], tol: 0.05 });
    } },
  { id: 'sword-energy', weapon: 'sword', mods: ['swordEnergy'], fire: { pump: 500, ms: 1400 }, settle: 700, shotAt: 150,
    expect(s, w, ok) {
      alike(s, w, ok, { same: ['slash'], ends: ['slash'], sounds: ['katana_energy_swing', 'katana_swing_light'], tol: 0.05 });
    } },
  { id: 'sword-stab', weapon: 'sword', action: 'stab', fire: { tap: 80 }, settle: 900, shotAt: 150,
    expect(s, w, ok) {
      checkThrustFx(s, w, ok);
      ok(w.watched.swings >= 1, 'the stab arrives', w.watched);
      alike(s, w, ok, { sounds: ['katana_stab'] });
    } },
  // A stab that kills (melee/stabSink.ts StabHold): one frail body 2.6 m out. The shooter holds it on the blade until the
  // pull-out; every watcher is told (`hold`), holds the same dead body on their blade's line, and at the pull-out (`pull`)
  // sees the blood jet out of the wound, and the body comes off the blade. The tear is heard with the chop at the contact
  // (`katana_stab_in_out_kill`, the swinger's melee `sound`), on both screens, once.
  { id: 'sword-stab-kill', weapon: 'sword', action: 'stab', dummies: 1, dummyAt: 2.6, frail: true, fire: { tap: 80 }, settle: 1200, shotAt: 150,
    expect(s, w, ok) {
      checkThrustFx(s, w, ok);
      ok(s.enemies.length === 0 || s.enemies.every(e => e.health <= 0), 'the stab killed the body', s.enemies);
      ok(n(s.log.fx, 'bloodJet') >= 1 && n(s.log.sounds, 'katana_stab_in_out_kill') === 1, 'the shooter\'s pull-out jet, and the chop and tear once', { fx: s.log.fx, sounds: s.log.sounds });
      ok(w.watched.stabHolds === 1, `the hold arrived (${w.watched.stabHolds})`, w.watched);
      ok(w.watched.stabHeld >= 1, `the watcher held the dead body on the blade (${w.watched.stabHeld} frames)`, w.watched);
      ok(w.watched.pulls === 1, `the pull-out arrived (${w.watched.pulls})`, w.watched);
      ok(n(w.log.fx, 'bloodJet') >= 1, 'the watcher sees the pull-out\'s blood jet', w.log.fx);
      ok(n(w.log.sounds, 'katana_stab_in_out_kill') === 1, 'and hears the chop and tear once', w.log.sounds);
    } },
  // The flurry held on the blade (melee/stabSink.ts FLURRY_SINK): slash, stab, stab at a husk on 215 health, so the slash and
  // the stab leave him standing and a flurry stab kills him. The flurry's stabs 1 to 5 are the chop alone, its last the chop
  // and the one pull-out; the body is held on every screen (`hold`, with the flurry's seconds) to the last stab's `pull`. No
  // katana move sets off the kicks' impact burst.
  { id: 'sword-flurry-hold', weapon: 'sword', dummies: 1, dummyAt: 2.0, hp: 215, fire: { seq: [['fire', 300], ['stab', 300], ['stab', 0]] }, settle: 1600, shotAt: 1150,
    expect(s, w, ok) {
      checkThrustFx(s, w, ok);
      const chops = log => n(log.sounds, 'katana_flurry_hit') + n(log.sounds, 'katana_flurry_hit_kill');
      ok(s.enemies.length === 0 || s.enemies.every(e => e.health <= 0), 'the flurry killed him', s.enemies);
      ok(chops(s.log) >= 1 && chops(s.log) <= 5 && n(s.log.sounds, 'katana_stab_in_out_kill') === 1, `the shooter: ${chops(s.log)} chops, then the last stab's chop and pull-out once`, s.log.sounds);
      ok(chops(w.log) === chops(s.log) && n(w.log.sounds, 'katana_stab_in_out_kill') === 1, `the watcher hears the same (${chops(w.log)} chops)`, w.log.sounds);
      ok(w.watched.stabHolds === 1, `the hold arrived (${w.watched.stabHolds})`, w.watched);
      ok(w.watched.stabHeld >= 3, `the watcher held the body on the blade (${w.watched.stabHeld} frames)`, w.watched);
      ok(w.watched.pulls >= 1, `the flurry's pull-out arrived (${w.watched.pulls})`, w.watched);
      ok(w.watched.kickBursts === 0, 'no kick burst', w.watched);
      ok(w.gore.limbs === s.gore.limbs, `the same loose parts (${s.gore.limbs} and ${w.gore.limbs})`, { shooter: s.gore, watcher: w.gore });
      // Every stab its own hole (two openings each), the ones into the held body too (`stab`): the same on every screen.
      const holes = page => page.gore.bodies.reduce((m, b) => Math.max(m, b.openings), 0);
      ok(holes(s) >= 10, `the shooter's body has a hole a stab (${holes(s)} openings)`, s.gore);
      ok(holes(w) === holes(s), `the watcher's body has the same (${holes(w)} and ${holes(s)})`, { shooter: s.gore, watcher: w.gore });
      ok(w.watched.corpseStabs >= 1, `the stabs into the held body arrived (${w.watched.corpseStabs})`, w.watched);
    } },
  // The flurry on a man it does not kill: six stabs, six holes in six places (FLURRY_SPREAD), on every screen.
  { id: 'sword-flurry-holes', weapon: 'sword', dummies: 1, dummyAt: 2.0, tough: true, fire: { seq: [['fire', 300], ['stab', 300], ['stab', 0]] }, settle: 1400, shotAt: 1150,
    expect(s, w, ok) {
      checkThrustFx(s, w, ok);
      const opened = page => page.enemies.reduce((m, e) => Math.max(m, e.openings), 0);
      ok(opened(s) >= 12, `the shooter's man has six holes (${opened(s)} openings, two a hole)`, { enemies: s.enemies, hits: s.hitBones });
      ok(opened(w) === opened(s), `the watcher's has the same (${opened(w)} and ${opened(s)})`, { shooter: s.enemies, watcher: w.enemies });
    } },
  // The stab's hole (gore/stabHole.ts): a stab into a body that lives bores a slot through his trunk on every screen, from the
  // hit each screen already gets (its source, bone, point and line).
  { id: 'sword-stab-hole', weapon: 'sword', action: 'stab', dummies: 1, dummyAt: 2.0, tough: true, fire: { tap: 80 }, settle: 1400, shotAt: 1300,
    expect(s, w, ok) {
      checkThrustFx(s, w, ok);
      const opened = page => page.enemies.reduce((m, e) => Math.max(m, e.openings), 0);
      ok(opened(s) >= 2, `the shooter's body has the hole (${opened(s)} openings)`, { enemies: s.enemies, hits: s.hitBones });
      ok(opened(w) === opened(s), `the watcher's body has the same (${opened(w)} and ${opened(s)})`, { shooter: s.enemies, watcher: w.enemies });
    } },
  // A cut that kills (gore/cutRoute.ts): whatever the swing takes at the neck or a joint comes off by the host's sever events,
  // and the slice is the host's word. Every screen ends with the same parts off and the same number of pieces.
  { id: 'sword-cut', weapon: 'sword', dummies: 1, dummyAt: 2.0, frail: true, fire: { tap: 80 }, settle: 1400, shotAt: 700,
    expect(s, w, ok) {
      const off = page => page.gore.bodies.map(b => b.severed.join('+')).sort().join(' | ');
      ok(s.gore.bodies.length + s.gore.halves > 0, `the shooter killed it (${s.gore.bodies.length} bodies, ${s.gore.halves} pieces)`, s.gore);
      ok(off(w) === off(s), `the same parts off on both screens (${off(s) || 'none'} and ${off(w) || 'none'})`, { shooter: s.gore, watcher: w.gore });
      ok(w.gore.limbs === s.gore.limbs, `the same loose parts (${s.gore.limbs} and ${w.gore.limbs})`, { shooter: s.gore, watcher: w.gore });
      ok((w.gore.halves > 0) === (s.gore.halves > 0), `sliced on both or neither (${s.gore.halves} and ${w.gore.halves} pieces)`, { shooter: s.gore, watcher: w.gore });
    } },
  // A swing that cuts nothing off (gore/bladeGash.ts): a gash along the blade's line on the body, from the plane in the hit
  // every screen gets.
  { id: 'sword-gash', weapon: 'sword', dummies: 1, dummyAt: 2.0, tough: true, fire: { tap: 80 }, settle: 1200, shotAt: 900,
    expect(s, w, ok) {
      const cuts = page => page.enemies.reduce((m, e) => Math.max(m, e.gashes), 0);
      ok(cuts(s) >= 1, `the shooter's body has the gash (${cuts(s)})`, s.enemies);
      ok(cuts(w) === cuts(s), `the watcher's body has the same (${cuts(w)} and ${cuts(s)})`, { shooter: s.enemies, watcher: w.enemies });
    } },
  // The same, a level cut through the neck (`fire.neck`): the head comes off whole on every screen, nothing is sliced.
  { id: 'sword-neck', weapon: 'sword', dummies: 1, dummyAt: 2.0, frail: true, fire: { neck: true, tap: 20 }, settle: 1400, shotAt: 500,
    expect(s, w, ok) {
      const heads = page => page.gore.bodies.filter(b => b.severed.includes('head')).length;
      // Bodies of earlier rounds stay: counted on both screens alike.
      ok(heads(s) >= 1, `the shooter's body lost its head (${heads(s)} headless)`, s.gore);
      ok(heads(w) === heads(s), `so did the watcher's (${heads(w)} and ${heads(s)})`, { shooter: s.gore, watcher: w.gore });
      ok(w.gore.limbs === s.gore.limbs, `the same loose parts (${s.gore.limbs} and ${w.gore.limbs})`, { shooter: s.gore, watcher: w.gore });
    } },
  // A cut that kills through armour (gore/armourCut.ts): a husk in the rifleman's plate carrier and helmet, cut down through
  // both by the shooter's own strike (`fire.neck: 'plates'`). The host bursts each plate the plane crosses and sends which (`plates`, ahead of its cuts); every screen bursts its
  // own copy's (a guest's copy of a plated man wears only the helmet, matched by bone): the plate-off sound and the shards.
  { id: 'sword-armor-break', weapon: 'sword', dummies: 1, dummyAt: 2.0, frail: true, plates: 'rifle', fire: { neck: 'plates', tap: 20 }, settle: 1400, shotAt: 260,
    expect(s, w, ok) {
      const off = page => n(page.log.sounds, 'armor_plate_off');
      ok(s.gore.bodies.length + s.gore.halves > 0, `the shooter killed it (${s.gore.bodies.length} bodies, ${s.gore.halves} pieces)`, s.gore);
      ok(off(s) >= 1, `the shooter's plates burst (${off(s)} plate-off sounds)`, s.log.sounds);
      ok(off(w) >= 1, `the watcher's burst too (${off(w)} plate-off sounds)`, w.log.sounds);
      ok(n(w.log.fx, 'ring') >= 1 && n(w.log.fx, 'sparks') >= 1, 'with the break\'s ring and sparks', w.log.fx);
    } },
  // A level cut at the elbows, across the belly (`fire.neck: 'elbow'`): the forearms off by the host's sever events and the
  // trunk sliced, on every screen.
  { id: 'sword-combined', weapon: 'sword', dummies: 1, dummyAt: 2.0, frail: true, fire: { neck: 'elbow', tap: 20 }, settle: 1400, shotAt: 500,
    expect(s, w, ok) {
      const arms = page => page.gore.limbs;
      ok(s.gore.halves > 0, `the shooter's trunk was sliced (${s.gore.halves} pieces)`, s.gore);
      ok(w.gore.halves > 0, `so was the watcher's (${w.gore.halves} pieces)`, w.gore);
      ok(arms(w) === arms(s) && arms(s) >= 1, `the same loose parts on both screens (${arms(s)} and ${arms(w)})`, { shooter: s.gore, watcher: w.gore });
    } },
  // The guard (docs/proposals/katana-animation.md section 4): right click held, a stab and then the guard; five shots from
  // ahead are cut in front of the shooter's eyes. The watchers see the guard held up (the pose's guard bit), and at each cut
  // the sparks and the shot's two halves where it was cut, and hear it there.
  { id: 'sword-guard', weapon: 'sword', action: 'aim', fire: { hold: 1700 }, incoming: [450, 600, 750, 900, 1050], settle: 700, shotAt: 760,
    expect(s, w, ok) {
      const cuts = n(s.log.fx, 'bulletHalves');
      ok(cuts >= 4, `the shooter's guard cut the shots (${cuts} of 5)`, s.log.fx);
      ok(w.watched.guards >= 1, 'their guard came up on this screen', w.watched);
      ok(w.watched.deflects === cuts, `every cut arrived (${cuts} cut, ${w.watched.deflects} drawn)`, w.watched);
      // The halves and the sparks are drawn together (melee/show.ts deflectFx); sparks are not compared, as the parry's
      // returned shot and the lane's walls throw their own.
      alike(s, w, ok, { same: ['bulletHalves'], ends: ['bulletHalves'], tol: 0.05 });
      ok(n(w.log.fx, 'sparks') >= cuts, `sparks at every cut (${n(w.log.fx, 'sparks')} for ${cuts})`, w.log.fx);
      const heard = id => n(w.log.sounds, id);
      ok(heard('katana_deflect_block') + heard('katana_deflect_parry') === cuts, `each cut heard at the cut (${heard('katana_deflect_block')} blocks, ${heard('katana_deflect_parry')} parries)`, w.log.sounds);
      ok(heard('katana_guard_raise') >= 1, 'the guard\'s raise heard from them', w.log.sounds);
    } },
  // The guard under real enemy fire: the host's enemy code fires at the shooter, so each shot goes the real way to every
  // screen (the host's enemyRay, the `ray` every guest draws, the `hurt` a guest's own guard cuts). Every screen's tracer of
  // a cut shot ends at the cut, where the shooter's sparks and halves are, never in the body behind it.
  { id: 'sword-guard-net', weapon: 'sword', action: 'aim', fire: { hold: 1900 }, incomingNet: [500, 650, 800, 950, 1100], settle: 700, shotAt: 860,
    expect(s, w, ok, info) {
      const cuts = n(s.log.fx, 'bulletHalves');
      ok(cuts >= 4, `the shooter's guard cut the host's shots (${cuts} of 5)`, s.log.fx);
      const eye = info.eye;
      const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      const halves = s.log.points.bulletHalves ?? [];
      const nearest = p => Math.min(...halves.map(h => d(h, p)));
      // The body: from the feet to the eye.
      const inBody = p => { const t = Math.max(0, Math.min(1, (p[1] - (eye[1] - 1.62)) / 1.62)); return Math.hypot(p[0] - eye[0], p[2] - eye[2]) < 0.3 && t > 0 && t < 1; };
      const atShooter = log => (log.points.tracer ?? []).filter(p => d(p, eye) < 1.3);
      const mine = atShooter(s.log);
      ok(mine.length >= cuts && mine.every(p => nearest(p) < 0.03), `the shooter's own tracers end at its cuts (${mine.length}, worst ${Math.max(0, ...mine.map(nearest)).toFixed(3)} m)`, mine);
      const theirs = atShooter(w.log);
      ok(theirs.length >= cuts, `every cut shot drawn here ends at the shooter (${theirs.length} for ${cuts})`, w.log.points.tracer);
      ok(theirs.every(p => nearest(p) < 0.12), `each ends at the cut, not the body (worst ${Math.max(0, ...theirs.map(nearest)).toFixed(3)} m from a cut)`, { theirs, halves });
      ok(![...mine, ...theirs].some(inBody), 'no tracer ends inside the shooter\'s body', { mine, theirs });
      ok(w.watched.deflects === cuts, `every cut arrived (${cuts} cut, ${w.watched.deflects} drawn)`, w.watched);
    } },
  { id: 'judge', weapon: 'judge', fire: { pump: 550, ms: 1300 }, settle: 700, shotAt: 120, expect: gun({ casing: false }) },
  { id: 'rivet', weapon: 'rivet', fire: { pump: 180, ms: 900 }, settle: 700, shotAt: 200, expect: gun() },
  { id: 'ultramag', weapon: 'ultramag', mods: ['ultramagCan'], fire: { pump: 450, ms: 1200 }, settle: 700, shotAt: 120, expect: gun({ sounds: ['ultramag_suppressed_shot'] }) },
  // The Hyper Mag Rebarrel (bare, compensator, suppressor): Heat Slug wake, V-wake from the comp ports, and ghost round through the can.
  { id: 'ultramag-hyper', weapon: 'ultramag', mods: ['ultramagHyper'], fire: { pump: 600, ms: 1500 }, settle: 900, shotAt: 60,
    expect: gun({ sounds: ['ultramag_hyper_shot'], more(s, w, ok) {
      ok((w.log.flashes.hypermag ?? 0) === s.sent.fire, 'the flash is the Hyper Mag ring for every shot', w.log.flashes);
      ok((w.log.tracers.heatSlug ?? 0) >= s.sent.fire && (w.log.tracers.heatSlug ?? 0) === n(w.log.fx, 'tracer'), 'every watcher tracer is the Heat Slug', w.log.tracers);
      ok((s.log.tracers.heatSlug ?? 0) >= s.sent.fire && (s.log.tracers.heatSlug ?? 0) === n(s.log.fx, 'tracer'), 'and the shooter\'s own is the same one', s.log.tracers);
    } }) },
  { id: 'ultramag-hyper-comp', weapon: 'ultramag', mods: ['ultramagHyper', 'ultramagComp'], fire: { pump: 600, ms: 1500 }, settle: 900, shotAt: 35,
    expect: gun({ sounds: ['ultramag_hyper_shot'], more(s, w, ok) {
      ok((w.log.flashes.hypercomp ?? 0) === s.sent.fire && !w.log.flashes.hypermag, 'the flash is the compensator\'s, out of its ports, for every shot', w.log.flashes);
      ok((s.log.flashes.hypercomp ?? 0) === s.sent.fire, 'and the shooter\'s own is the same one', s.log.flashes);
      ok((w.log.tracers.heatSlugComp ?? 0) >= s.sent.fire && (w.log.tracers.heatSlugComp ?? 0) === n(w.log.fx, 'tracer'), 'every watcher tracer is the compensator V Heat Slug', w.log.tracers);
      ok((s.log.tracers.heatSlugComp ?? 0) >= s.sent.fire && (s.log.tracers.heatSlugComp ?? 0) === n(s.log.fx, 'tracer'), 'and the shooter\'s own is the same one', s.log.tracers);
    } }) },
  { id: 'ultramag-hyper-can', weapon: 'ultramag', mods: ['ultramagHyper', 'ultramagCan'], fire: { pump: 600, ms: 1500 }, settle: 900, shotAt: 60,
    expect: gun({ sounds: ['ultramag_suppressed_shot'], more(s, w, ok) {
      ok((w.log.flashes.suppressed ?? 0) === s.sent.fire && !w.log.flashes.hypermag, 'the flash is suppressed for every shot', w.log.flashes);
      ok((w.log.tracers.heatGhost ?? 0) >= s.sent.fire && (w.log.tracers.heatGhost ?? 0) === n(w.log.fx, 'tracer'), 'every watcher tracer is the ghost Heat Slug', w.log.tracers);
      ok((s.log.tracers.heatGhost ?? 0) >= s.sent.fire && (s.log.tracers.heatGhost ?? 0) === n(s.log.fx, 'tracer'), 'and the shooter\'s own is the same one', s.log.tracers);
    } }) },
  { id: 'autoraffica', weapon: 'autoraffica', fire: { pump: 500, ms: 1200 }, settle: 700, shotAt: 150, expect: gun() },
  { id: 'tacker', weapon: 'tacker', fire: { hold: 650 }, settle: 700, shotAt: 350, expect: gun() },
  { id: 'tacker-suppressed', weapon: 'tacker', mods: ['tackerCan'], fire: { hold: 650 }, settle: 700, shotAt: 350, expect: gun({ sounds: ['tacker_suppressed_shot'] }) },
  // Shredder needles: 1,750 a minute, the thin 'needle' tracer, the flechette rifle's crack under the report, needles in the wall.
  { id: 'tacker-needle', weapon: 'tacker', mods: ['tackerNeedle'], fire: { hold: 650 }, settle: 700, shotAt: 350,
    expect: gun({ sounds: ['tacker_shot', 'bodkin_shot'], same: ['needle'], more(s, w, ok) {
      ok(n(w.log.tracers, 'needle') > 0 && n(w.log.tracers, 'needle') === n(s.log.tracers, 'needle') && n(w.log.tracers, 'pistol') === 0,
        'every round is drawn with the needle tracer on the watcher', { shooter: s.log.tracers, watcher: w.log.tracers });
    } }) },
  // The SPRIG (docs/proposals/sprig.md, section 4): semi, a pull each, straight down the aim with the pistol pop; with the Auto Sear
  // full auto at 1,200 a minute, every round scattered in the shooter's cone from the seed on the note, its big star and short report.
  { id: 'sprig', weapon: 'sprig', fire: { pump: 150, ms: 1200 }, settle: 700, shotAt: 150, expect: gun({ sounds: ['sprig_shot'], more(s, w, ok) {
    ok(n(w.log.flashes, 'pistol') === s.sent.fire && !w.log.flashes.sprigAuto, 'every semi round has the pistol pop on the watcher', w.log.flashes);
  } }) },
  { id: 'sprig-sear', weapon: 'sprig', mods: ['sprigSear'], fire: { hold: 650 }, settle: 700, shotAt: 350,
    expect: gun({ sounds: ['sprig_shot_auto'], more(s, w, ok) {
      ok(s.sent.fire >= 12, 'full auto: twelve or more rounds in 0.65 s', s.sent);
      ok(n(w.log.flashes, 'sprigAuto') === s.sent.fire, 'every round has the big star on the watcher', w.log.flashes);
      const ends = new Set((w.log.points.tracer ?? []).map(p => p.join(',')));
      ok(ends.size >= Math.min(s.sent.fire, 6), 'the watcher\'s tracers fan out: they do not run down one line', { distinct: ends.size, rounds: s.sent.fire });
    } }) },
  { id: 'sprig-sear-can', weapon: 'sprig', mods: ['sprigSear', 'sprigCan'], fire: { hold: 650 }, settle: 700, shotAt: 350,
    expect: gun({ sounds: ['sprig_suppressed_shot'], more(s, w, ok) {
      ok(n(w.log.flashes, 'suppressed') === s.sent.fire && !w.log.flashes.sprigAuto, 'through the can, full auto keeps the small suppressed flash', w.log.flashes);
    } }) },
  // The Trommel is heard a round at a time on every screen (weapons/trommelSound.ts): one dry round each, the wet one last.
  { id: 'trommel', weapon: 'buzzsaw', fire: { hold: 2200 }, settle: 900, shotAt: 1900,
    expect: gun({ same: ['burst'], ends: ['burst'], sounds: ['trommel_shot', 'trommel_shot_last', 'minigun_spinup', 'minigun_spindown'], tol: 0.6, more(s, w, ok) {
      ok(w.watched.whines >= 2, `the barrels are heard to spin up and to run down (${w.watched.whines} whines)`, w.watched);
    } }) },
  { id: 'trommel-12mm', weapon: 'buzzsaw', mods: ['trommel12'], fire: { hold: 2200 }, settle: 900, shotAt: 1900, expect: gun({ sounds: ['trommel_shot', 'trommel_shot_last'], tol: 0.6 }) },
  { id: 'trommel-motor', weapon: 'buzzsaw', mods: ['trommelMotor'], fire: { hold: 1600 }, settle: 900, shotAt: 1300,
    expect: gun({ same: ['burst'], ends: ['burst'], sounds: ['trommel_shot', 'trommel_shot_last', 'minigun_spinup', 'minigun_spindown'], tol: 0.6, more(s, w, ok) {
      ok(w.watched.whines >= 2, `the overdrive motor is heard to spin up and run down (${w.watched.whines} whines)`, w.watched);
      ok(s.sent.fire >= 28, `the overdrive motor reaches faster rate sooner (${s.sent.fire} rounds in 1.6 s)`, s.sent);
    } }) },
  { id: 'trommel-pack', weapon: 'buzzsaw', mods: ['trommelPack', 'trommelSight'], set: { mag: 10 }, fire: { hold: 2200 }, settle: 900, shotAt: 1900,
    expect: gun({ same: ['burst'], ends: ['burst'], sounds: ['trommel_shot', 'trommel_shot_last', 'minigun_spinup', 'minigun_spindown'], tol: 0.6, more(s, w, ok) {
      ok(s.sent.fire >= 20, `the backpack feeds straight through a small mag (${s.sent.fire} rounds)`, s.sent);
      ok(w.watched.reloads === 0, 'the ammo backpack never reloads', w.watched);
    } }) },
  { id: 'trommel-gear', weapon: 'buzzsaw', mods: ['trommelGear', 'trommelHolo'], fire: { hold: 2200 }, settle: 900, shotAt: 1900,
    expect: gun({ same: ['burst'], ends: ['burst'], sounds: ['trommel_shot', 'trommel_shot_last'], tol: 0.6 }) },
  { id: 'trommel-ap', weapon: 'buzzsaw', mods: ['trommelAp'], fire: { hold: 2200 }, settle: 900, shotAt: 1900,
    expect: gun({ same: ['burst'], ends: ['burst'], sounds: ['trommel_shot', 'trommel_shot_last'], tol: 0.6, more(s, w, ok) {
      ok(n(w.log.tracers, 'ap') >= 20, 'the rounds have AP\'s cold streak on the watcher', w.log.tracers);
    } }) },
  // Every fifth round burns on the watcher too, and both clusters flash.
  { id: 'trommel-twin', weapon: 'buzzsaw', mods: ['trommelTwin', 'trommelTracer', 'trommelGear'], fire: { hold: 2200 }, settle: 900, shotAt: 1900,
    expect: gun({ same: ['burst'], ends: ['burst'], sounds: ['trommel_shot', 'trommel_shot_last', 'minigun_spinup', 'minigun_spindown'], tol: 0.6, more(s, w, ok) {
      ok(s.sent.fire >= 70, `the twin fires twice the rounds (${s.sent.fire} in 2.2 s)`, s.sent);
      const burning = n(w.log.tracers, 'trommelTracer');
      ok(burning > 0 && Math.abs(burning - s.sent.fire / 5) <= 2, `every fifth round burns on the watcher (${burning} of ${s.sent.fire})`, w.log.tracers);
    } }) },
  { id: 'piledriver', weapon: 'piledriver', fire: { hold: 800 }, settle: 800, shotAt: 450, expect: gun() },
  { id: 'piledriver-raufoss', weapon: 'piledriver', set: { alt: true }, fire: { hold: 500 }, settle: 900, shotAt: 350,
    expect(s, w, ok) {
      ok(w.watched.raufoss >= 2, 'the rounds are Raufoss rounds on the watcher', w.watched);
      alike(s, w, ok, { same: ['burst', 'ring'], ends: ['burst'], sounds: ['cannon_burst'], slack: 0.2 });
    } },
  { id: 'kiln', weapon: 'kiln', fire: { hold: 1800 }, settle: 3200, shotAt: 1300, during: 'hose',
    expect(s, w, ok) {
      ok(w.mid?.remotes.some(r => r.pouring) && w.mid.globs > 3, 'their stream pours while the shooter\'s does', w.mid);
      ok(!w.remotes.some(r => r.pouring), 'and stops when they let go', w.remotes);
      alike(s, w, ok, { sounds: ['flame_ignite', 'flame_hose_loop', 'flame_stop'] });
      ok(n(w.log.fx, 'hose') > 20 && n(w.log.fx, 'napalmSplash') >= 3 && n(w.log.fx, 'napalm') > 20, 'the hose, its splashes and burning pools are drawn', w.log.fx);
      ok(matched(s.log.points.napalmSplash ?? [], w.log.points.napalmSplash ?? [], 2.5) >= 0.6, 'the napalm lands about where the shooter\'s lands', { s: (s.log.points.napalmSplash ?? []).slice(0, 4), w: (w.log.points.napalmSplash ?? []).slice(0, 4) });
      ok(n(w.log.decals, 'scorch') >= 1, 'it scorches', w.log.decals);
    } },
  // The Bellows (weapon id `autoclave`): its shockwave into three bodies, and its carry of one, which every screen carries too.
  { id: 'bellows-blast', weapon: 'autoclave', dummies: 3, tough: true, fire: { tap: 80 }, settle: 2200, shotAt: 150,
    expect(s, w, ok) {
      ok(s.sent.fire >= 1 && w.drawn.fire === s.sent.fire, `the shockwave arrived (${s.sent.fire} sent, ${w.drawn.fire} drawn)`, { sent: s.sent, drawn: w.drawn });
      ok(w.watched.punts >= 1, 'it is drawn from their muzzle by a Bellows of their own', w.watched);
      ok(['slam_impact', 'launcher_thump', 'jump_pad'].every(id => n(w.log.sounds, id) >= 1), 'and heard from them', w.log.sounds);
      ok(n(w.log.fx, 'heatShimmer') >= 3 && w.log.lights >= 1, 'with the bend in the air down its cone and its flash of light', { fx: w.log.fx, lights: w.log.lights });
      const moved = e => s.enemies.some(a => a.uid === e.uid);
      ok(w.enemies.length === s.enemies.length && w.enemies.every(moved), 'the same bodies are there on both screens after it', { shooter: s.enemies.length, watcher: w.enemies.length });
    } },
  { id: 'bellows-carry', weapon: 'autoclave', dummies: 1, action: 'aim', fire: { hold: 2400 }, settle: 1800, shotAt: 1600, during: 'carry',
    expect(s, w, ok) {
      ok(w.watched.grabs >= 4, `they say it carries, a few times a second (${w.watched.grabs})`, w.watched);
      ok(w.mid?.remotes.some(r => r.drawing), 'their beam is drawn while they carry', w.mid?.remotes);
      ok(w.mid?.remotes.some(r => r.carrying && r.carriedUid > 0), 'and this screen carries the same enemy with them', w.mid?.remotes);
      ok(!w.remotes.some(r => r.carrying || r.drawing), 'until they let go', w.remotes);
      ok(n(w.log.loops, 'railgun_charge_loop') >= 1, 'its hum is heard from their gun', w.log.loops);
      ok(w.enemies.length === 1 && s.enemies.length === 1, 'the body is alive on both screens: carried, not killed', { shooter: s.enemies, watcher: w.enemies });
    } },
  { id: 'kiln-nozzle', weapon: 'kiln', mods: ['kilnNozzle'], fire: { hold: 1800 }, settle: 3200, shotAt: 1300, during: 'hose',
    expect(s, w, ok) {
      ok(w.mid?.remotes.some(r => r.pouring) && w.mid.globs > 3, 'their nozzle stream pours while the shooter\'s does', w.mid);
      ok(!w.remotes.some(r => r.pouring), 'and stops when they let go', w.remotes);
      alike(s, w, ok, { sounds: ['flame_ignite', 'flame_hose_loop', 'flame_stop'] });
      ok(n(w.log.fx, 'hose') > 20 && n(w.log.fx, 'napalmSplash') >= 3, 'the hose and its splashes are drawn', w.log.fx);
      ok(matched(s.log.points.napalmSplash ?? [], w.log.points.napalmSplash ?? [], 2.5) >= 0.6, 'the long stream lands about where the shooter\'s lands', { s: (s.log.points.napalmSplash ?? []).slice(0, 4), w: (w.log.points.napalmSplash ?? []).slice(0, 4) });
      ok(n(w.log.decals, 'scorch') >= 1, 'it scorches', w.log.decals);
    } },
  { id: 'kiln-gel', weapon: 'kiln', mods: ['kilnGel'], fire: { hold: 1800 }, settle: 3200, shotAt: 1300, during: 'hose',
    expect(s, w, ok) {
      ok(w.mid?.remotes.some(r => r.pouring) && w.mid.globs > 3, 'their gel stream pours while the shooter\'s does', w.mid);
      ok(!w.remotes.some(r => r.pouring), 'and stops when they let go', w.remotes);
      alike(s, w, ok, { sounds: ['flame_ignite', 'flame_hose_loop', 'flame_stop'] });
      ok(n(w.log.fx, 'hose') > 20 && n(w.log.fx, 'napalmSplash') >= 3 && n(w.log.fx, 'kilnSplash') >= 3 && n(w.log.fx, 'kilnPatch') > 15, 'the gel hose, splatters and tarred pools are drawn', w.log.fx);
      ok(matched(s.log.points.napalmSplash ?? [], w.log.points.napalmSplash ?? [], 2.5) >= 0.6, 'the heavy gel lands about where the shooter\'s lands', { s: (s.log.points.napalmSplash ?? []).slice(0, 4), w: (w.log.points.napalmSplash ?? []).slice(0, 4) });
      ok(n(w.log.decals, 'scorch') >= 1, 'it scorches', w.log.decals);
    } },
  { id: 'kiln-thermite', weapon: 'kiln', mods: ['kilnThermite'], fire: { hold: 1800 }, settle: 3200, shotAt: 1300, during: 'hose',
    expect(s, w, ok) {
      ok(w.mid?.remotes.some(r => r.pouring) && w.mid.globs > 3, 'their thermite stream pours while the shooter\'s does', w.mid);
      ok(!w.remotes.some(r => r.pouring), 'and stops when they let go', w.remotes);
      alike(s, w, ok, { sounds: ['flame_ignite', 'flame_hose_loop', 'flame_stop'] });
      ok(n(w.log.fx, 'hose') > 20 && n(w.log.fx, 'napalmSplash') >= 3 && n(w.log.fx, 'kilnSplash') >= 3 && n(w.log.fx, 'kilnPatch') > 15, 'the thermite hose, spark bursts and sizzling pools are drawn', w.log.fx);
      ok(n(w.log.sounds, 'char_sizzle') >= 1, 'the watcher hears the thermite pools sizzle in 3D', w.log.sounds);
      ok(matched(s.log.points.napalmSplash ?? [], w.log.points.napalmSplash ?? [], 2.5) >= 0.6, 'the thermite lands about where the shooter\'s lands', { s: (s.log.points.napalmSplash ?? []).slice(0, 4), w: (w.log.points.napalmSplash ?? []).slice(0, 4) });
      ok(n(w.log.decals, 'scorch') >= 1, 'it scorches', w.log.decals);
    } },
  { id: 'kiln-tank', weapon: 'kiln', mods: ['kilnTank'], set: { mag: 10 }, fire: { hold: 1800 }, settle: 3200, shotAt: 1300, during: 'hose',
    expect(s, w, ok) {
      ok(w.mid?.remotes.some(r => r.pouring) && w.mid.globs > 3, 'their pack-fed stream pours continuously past a small mag', w.mid);
      ok(!w.remotes.some(r => r.pouring), 'and stops when they let go', w.remotes);
      ok(w.watched.reloads === 0, 'the pack tank never reloads', w.watched);
      alike(s, w, ok, { sounds: ['flame_ignite', 'flame_hose_loop', 'flame_stop'] });
      ok(n(w.log.fx, 'hose') > 20 && n(w.log.fx, 'napalmSplash') >= 3, 'the hose and its splashes are drawn', w.log.fx);
      ok(n(w.log.decals, 'scorch') >= 1, 'it scorches', w.log.decals);
    } },
  { id: 'stakegun', weapon: 'stakegun', fire: { pump: 700, ms: 1500 }, settle: 1200, shotAt: 150,
    expect: launcher({ same: ['stake'], ends: ['stake'], sounds: ['stake_hit_wall'], decals: ['crack'], tol: 0.6 }) },
  { id: 'stakegun-bolt', weapon: 'stakegun', set: { alt: true }, fire: { tap: 80 }, settle: 3000, shotAt: 600,
    expect: launcher({ ends: ['explosion'], sounds: ['stake_hit_wall'], more(s, w, ok) {
      // On a slow link the copy sticks later and goes off on time, so it has fewer beeps left to give.
      const want = NET ? 1 : n(s.log.sounds, 'stake_beep') - 1;
      ok(n(w.log.sounds, 'stake_beep') >= want && w.log.lights >= want, `the bolt beeps and blinks (${n(s.log.sounds, 'stake_beep')} and ${n(w.log.sounds, 'stake_beep')})`, w.log.sounds);
    } }) },
  { id: 'grenade', weapon: 'smg', set: { grenades: true }, action: 'grenade', fire: { hold: 500 }, settle: 3200, shotAt: 900,
    expect(s, w, ok) {
      ok(w.drawn.round === 1, 'the thrown grenade flies on the watcher', w.drawn);
      alike(s, w, ok, { ends: ['explosion'], sounds: ['grenade_throw'], tol: 2.5 });
      ok(n(w.log.sounds, 'grenade_bounce') >= 1 || n(s.log.sounds, 'grenade_bounce') === 0, 'it is heard to bounce', w.log.sounds);
    } },
  // ---- fix-hits: what the first matrix left to unit tests (checklist C15) ---------------------------------------------
  // A kick (kicks-and-parkour 3.10, melee:fx kind kick): F with a gun in hand, a husk shot dead 1.5 m ahead of the kicker on
  // every screen. Each watcher punts its own copy of the body with the kicker's numbers and hears the kick from them; the
  // kicking leg is not drawn on a friend (C17).
  { id: 'kick', weapon: 'smg', action: 'melee', dummies: 1, deadAt: 1.5, fire: { tap: 60 }, settle: 1200, shotAt: 260,
    expect(s, w, ok) {
      ok(s.sent.mfx >= 1 && w.drawn.mfx === s.sent.mfx, `the kick arrived (${s.sent.mfx} sent, ${w.drawn.mfx} drawn)`, { sent: s.sent, drawn: w.drawn });
      ok(w.watched.kicks === 1, `one kick heard from them (${w.watched.kicks})`, w.watched);
      ok(w.watched.kickPunts >= 1, `the dead body on this screen was thrown (${w.watched.kickPunts})`, w.watched);
      ok(n(w.log.sounds, 'kick_swing') >= 1 && n(w.log.sounds, 'kick_hit') >= 1, 'the swing and the thud are heard from them', w.log.sounds);
      ok(n(w.log.fx, 'tracer') === 0 && n(w.log.fx, 'muzzleFlash') === 0, 'and it is no shot: no round, no flash', w.log.fx);
      ok(w.enemies.length === 0, 'nothing alive was made or hurt', w.enemies);
    } },
  { id: 'knife', weapon: 'knife', fire: { pump: 500, ms: 1400 }, settle: 700, shotAt: 150, expect: melee },
  { id: 'crowbar', weapon: 'crowbar', fire: { pump: 600, ms: 1500 }, settle: 700, shotAt: 150, expect: melee },
  { id: 'shovel', weapon: 'shovel', fire: { pump: 600, ms: 1500 }, settle: 700, shotAt: 150, expect: melee },
  { id: 'baton', weapon: 'baton', fire: { pump: 500, ms: 1400 }, settle: 700, shotAt: 150, expect: melee },
  { id: 'judge-fan', weapon: 'judge', dummies: 3, tough: true, action: 'aim', fire: { hold: 1900 }, settle: 1600, shotAt: 2150,
    expect: aimed('fanned shot') },
  { id: 'smart-aim', weapon: 'autoraffica', dummies: 3, tough: true, prep: 'smart', fire: { hold: 900 }, settle: 900, shotAt: 600,
    expect: aimed('smart round') },
  { id: 'gun-kata', weapon: 'rivet', mods: ['rivetAkimbo'], dummies: 3, tough: true, fire: { kata: 1500 }, settle: 900, shotAt: 400,
    expect: aimed('kata round', (s, w, ok) => {
      const flashes = w.log.points.muzzleFlash ?? [];
      ok(flashes.some(a => flashes.some(b => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.2)), 'the kata fires from both hands', flashes.slice(0, 6));
    }) },
  { id: 'quiver-painted', weapon: 'quiver', dummies: 3, tough: true, action: 'aim', fire: { hold: 1500 }, settle: 3400, shotAt: 1900,
    expect: launcher({ tol: 3, more(s, w, ok) {
      ok(s.sent.round >= 2, `the painted salvo is more than one missile (${s.sent.round})`, s.sent);
    } }) },
  { id: 'stake-in-body', weapon: 'stakegun', dummies: 1, tough: true, fire: { pump: 700, ms: 1500 }, settle: 1300, shotAt: 150,
    expect(s, w, ok) {
      ok(w.drawn.round === s.sent.round && s.sent.round >= 2, `every stake arrived (${s.sent.round} sent, ${w.drawn.round} drawn)`, { sent: s.sent, drawn: w.drawn });
      ok(w.projectiles === 0, 'no copy is left flying', w.projectiles);
      // A stake that stops in a living body on the shooter's screen stops there for a watcher: none stands in the wall behind.
      ok(n(w.log.fx, 'stake') === n(s.log.fx, 'stake'), `as many stakes stand in the wall as on the shooter's screen (${n(s.log.fx, 'stake')} and ${n(w.log.fx, 'stake')})`, { shooter: s.log.fx, watcher: w.log.fx });
    } },
  { id: 'perk-tracer', weapon: 'smg', prep: 'bloodthirst', fire: { hold: 700 }, settle: 700, shotAt: 400,
    expect: gun({ more(s, w, ok) {
      ok(w.watched.perkTracers >= s.sent.fire && s.sent.fire > 0, `every round is drawn in the perk's colour (${s.sent.fire} shots, ${w.watched.perkTracers} coloured)`, w.watched);
    } }) },
  { id: 'reload', weapon: 'smg', set: { mag: 5 }, action: 'reload', fire: { tap: 80 }, settle: 1500, shotAt: 300, expect: reload },
  { id: 'reload-harrow-empty', weapon: 'harrow', set: { mag: 0 }, action: 'reload', fire: { tap: 80 }, settle: 1500, shotAt: 350, expect: reload },
  { id: 'reload-harrow-tactical', weapon: 'harrow', set: { mag: 12 }, action: 'reload', fire: { tap: 80 }, settle: 1400, shotAt: 300, expect: reload },
  // Shot dry with a full strip in reserve: the row's own 1.9 s strip reload and its five cues.
  { id: 'furrow-reload-strip', weapon: 'furrow', set: { mag: 0 }, action: 'reload', fire: { tap: 80 }, settle: 2400, shotAt: 400, expect: reload },
  // Three in the magazine: two single rounds through the open action (weapons/data.ts shellReloadPlan), 1.52 s, opened and shut.
  { id: 'furrow-reload-rounds', weapon: 'furrow', set: { mag: 3 }, action: 'reload', fire: { tap: 80 }, settle: 2000, shotAt: 400,
    expect(s, w, ok) {
      ok(w.watched.reloads === 1 && w.drawn.reload === 1, 'their reload is one gesture on the watcher', w.watched);
      // 0.4 s open, 0.36 s a round, 0.4 s shut: the bolt opens at 0.1, the rounds seat at 0.4 + (i + 0.72) x 0.36, it shuts at 1.30.
      const want = [['awl_bolt_open', 0.1], ['reload_shell_in', 0.6592], ['reload_shell_in', 1.0192], ['awl_bolt_close', 1.3]];
      const heard = want.every(([id, at]) => w.log.soundDelays[id]?.some(d => Math.abs(d - at) < 0.002));
      ok(heard, 'the single rounds, the bolt opened and the bolt shut are scheduled at the shooter\'s times', { want, heard: w.log.soundDelays });
      ok(['furrow_clip_seat', 'furrow_clip_strip', 'furrow_clip_ping'].every(id => n(w.log.sounds, id) === 0), 'no strip sound leaks into a single-round reload', w.log.sounds);
    } },
  { id: 'stim', weapon: 'smg', set: { hurt: true }, action: 'stim', fire: { tap: 80 }, settle: 1500, shotAt: 300,
    expect(s, w, ok) {
      ok(w.watched.stims >= 1 && n(w.log.sounds, 'stim_click') >= 1, 'their stim is a gesture and a click on the watcher', { watched: w.watched, sounds: w.log.sounds });
    } },
  // Riot shield shatter (shield-rules-v3): two rapid Billhook slugs shatter the shield with zero outer-pellet scatter
  // onto exposed gun hand/legs; host & guests both hear riot_shield_break, see shield === false, and keep the soldier
  // alive at full health with both arms intact.
  { id: 'shield-shatter', weapon: 'billhook', mods: ['billhookSlug'], set: { mag: 4 },
    dummies: 1, dummyId: 'riot', dummyAt: 4.5, fire: { seq: [['fire', 280], ['fire', 0]] }, settle: 1000, shotAt: 360,
    expect(s, w, ok) {
      ok(n(w.log.sounds, 'riot_shield_break') >= 1, 'the watcher hears riot_shield_break when the shield shatters', w.log.sounds);
      ok(s.enemies.length === 1 && s.enemies[0].shield === false, 'shield is shattered on the shooter screen', s.enemies);
      ok(w.enemies.length === 1 && w.enemies[0].shield === false, 'shield is shattered on the watcher screen', w.enemies);
      ok(w.enemies[0]?.severed.length === 0, 'shattering the shield takes off no arm on the watcher', w.enemies);
      ok(w.enemies[0]?.health === w.enemies[0]?.maxHealth, 'shattering the shield leaves the soldier at full health', w.enemies);
    } },
];

// ---------------------------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------------------------

const delta = (after, before) => {
  const out = JSON.parse(JSON.stringify(after));
  for (const key of ['sent', 'drawn', 'watched']) for (const k of Object.keys(out[key])) if (typeof out[key][k] === 'number') out[key][k] -= before[key][k] ?? 0;
  return out;
};

export default async function (host, { sleep, outDir }) {
  const out = { net: NET || 'clean', errors: [], checks: [], screenshots: [], cases: {}, failed: [], bytes: {} };
  const { progress } = kit(outDir, 'fx', out, sleep);
  const save = () => writeFileSync(`${outDir}/matrix-${TAG}.json`, JSON.stringify(out, null, 2));
  /** Polls `fn` on `page` until it is truthy. */
  const until = async (page, fn, arg, timeout = 20000) => {
    const end = Date.now() + timeout;
    for (;;) {
      const value = await page.evaluate(fn, arg);
      if (value) return value;
      if (Date.now() > end) return null;
      await sleep(40);
    }
  };
  try {
    const party = await startParty(host, { players: 3, mode: 'crucible', net: NET || undefined, out, progress, sleep });
    await inMatch(party.pages, party.mode.contract);
    await calm(host);
    const [g1, g2] = party.guests;
    // A lane across the open floor: the shooter fires down it at a wall, with room for a watcher beside and one far off.
    const lane = await host.evaluate(() => {
      const { ctx } = window.__op2; const V = ctx.player.position.constructor;
      const s = ctx.world.playerSpawns[0];
      let best = null;
      for (let i = 0; i < 32; i++) {
        const yaw = s.yaw + (i / 32) * Math.PI * 2;
        const dir = new V(-Math.sin(yaw), 0, -Math.cos(yaw));
        const eye = s.position.clone(); eye.y += 1.62;
        const hit = ctx.physics.raycast(eye, dir, 80, 1);
        const d = hit ? hit.distance : 80;
        // Far enough for a flight, near enough for a napalm arc's wall and a shotgun's pattern to be on screen.
        const score = d >= 16 && d <= 30 ? 100 - Math.abs(d - 22) : -Math.abs(d - 22);
        if (!best || score > best.score) best = { score, d, yaw, dir: dir.toArray(), origin: s.position.toArray() };
      }
      return best;
    });
    out.lane = lane;
    const P = (along, side, up = 0) => [lane.origin[0] + lane.dir[0] * along + lane.dir[2] * -side, lane.origin[1] + up, lane.origin[2] + lane.dir[2] * along + lane.dir[0] * side];
    const target = P(lane.d, 0, 1.5);
    // Calm for good: no waves, so nothing wanders into the lane.
    await host.evaluate(() => { const w = window.__op2.ctx.waves; w.reset(); w.phase = 'intermission'; w.nextWaveIn = 1e9; });

    const rounds = [
      { name: 'host fires', shooter: host, beside: g1, far: g2, shots: SHOTS },
      { name: 'guest fires', shooter: g1, beside: host, far: g2, shots: false },
    ];
    for (const round of rounds) {
      if (ROUND && !round.name.startsWith(ROUND)) continue;
      const { shooter, beside, far } = round;
      const key = round.name.replace(' ', '-');
      out.cases[key] = {};
      const stand = async () => {
        await shooter.evaluate(place, [P(0, 0), target]);
        await beside.evaluate(place, [P(-2.4, 2.2), P(9, -0.6, 1.2)]);
        await far.evaluate(place, [P(Math.min(lane.d - 4, 13), -6.5), P(1, 0, 1.3)]);
      };
      await stand();
      await sleep(600);
      for (const c of CASES) {
        if (ONLY.length && !ONLY.some(o => c.id.startsWith(o))) continue;
        progress(`${round.name}: ${c.id}`);
        const set = c.set ?? {};
        const action = c.action ?? 'fire';
        // Bodies in the lane, for what strikes bodies; none otherwise, so walls take it.
        await calm(host);
        for (const page of party.pages) await page.evaluate(() => window.__op2.ctx.combat.projectiles.clearStickies?.());
        if (c.dummies) {
          await host.evaluate(async ([count, pts, tough, plates, dummyId, faceAt]) => {
            const { ctx } = window.__op2; const V = ctx.player.position.constructor;
            // `plates: 'rifle'`: each wears the rifleman's plate carrier and helmet (enemies/wounds/armour.ts).
            const kit = plates ? (await import('/src/enemies/wounds/armour.ts')).ARMOUR[plates] : null;
            for (let i = 0; i < count; i++) {
              const e = ctx.enemies.spawn(dummyId, new V(...pts[i]));
              if (e && kit) ctx.enemies.fitPlates(e, kit);
              if (e && faceAt) e.yaw = Math.atan2(faceAt[0] - pts[i][0], faceAt[2] - pts[i][2]);
              if (e) { e.behaviours = []; e.attacks = []; e.mode = 'hold'; e.dummy = true; if (tough === true) { e.health = e.maxHealth = 1e6; for (const region of e.limbHp.keys()) e.limbHp.set(region, 1e9); } }
              // `frail`: one blow kills it (a stab kill's case). A number: that much health, no limb comes off.
              if (e && tough === 'frail') e.health = 1;
              if (e && typeof tough === 'number') { e.health = e.maxHealth = tough; for (const region of e.limbHp.keys()) e.limbHp.set(region, 1e9); }
            }
          }, [c.dummies, c.tough === true && !c.dummyAt ? Array.from({ length: c.dummies }, (_, i) => P(8, (i - (c.dummies - 1) / 2) * 1.6))
            : c.deadAt ? Array.from({ length: c.dummies }, (_, i) => P(c.deadAt + i * 0.6, 0)) : Array.from({ length: c.dummies }, (_, i) => P((c.dummyAt ?? 7) + i * 2.5, 0)),
            c.hp ?? (c.tough === true ? true : c.frail ? 'frail' : false), c.plates ?? null, c.dummyId ?? 'husk', c.dummyId === 'riot' ? P(0, 0) : null]);
          // Exactly these: a man the last case left standing (`tough`) can still be on a guest's screen a moment after the host
          // took him away, and the shooter would aim at his chest (`sword-flurry-holes` then `sword-stab-hole`).
          for (const page of party.guests) await until(page, count => window.__op2.ctx.enemies.alive.length === count, c.dummies);
          // A guest's copy wears its plates once the host's state says so (net/world/replicas.ts).
          if (c.plates) for (const page of party.guests) await until(page, () => window.__op2.ctx.enemies.alive.some(e => e.plates.some(p => p.hp > 0)));
          // `deadAt`: the bodies are shot dead by the host, and every screen has its own dead body there before the case.
          if (c.deadAt) {
            await host.evaluate(() => {
              const { ctx } = window.__op2; const V = ctx.player.position.constructor;
              for (const e of [...ctx.enemies.alive]) ctx.enemies.applyDamage(e, { amount: 1e5, type: 'bullet', point: e.center.clone(), dir: new V(0, -0.2, 1).normalize(), force: 10, source: 'smg', region: 'chest', bone: 2 });
            });
            for (const page of party.pages) await until(page, () => window.__op2.ctx.enemies.alive.length === 0);
            await sleep(1500);
          }
          out.dummies = await host.evaluate(() => window.__op2.ctx.enemies.alive.map(e => e.center.toArray().map(n => +n.toFixed(2))));
          if (c.plates) out.plated = await Promise.all(party.pages.map(page => page.evaluate(() => window.__op2.ctx.enemies.alive.map(e => e.plates.filter(p => p.hp > 0).length))));
        }
        await shooter.evaluate(arm, [c.weapon, c.mods ?? [], set, c.startWith]);
        await stand();
        // The gun is up, the watchers know what it is, and the last case's effects are gone.
        await until(shooter, weapon => { const w = window.__op2.ctx.weapons; return w.current === weapon && w.drawLeft <= 0 && !w.reloading; }, c.startWith ?? c.weapon);
        // Bodies in the lane: the shooter looks at the chest of the nearest, as this screen has it.
        if (c.dummies) await shooter.evaluate(() => {
          const { ctx } = window.__op2;
          let best = null;
          for (const e of ctx.enemies.alive) if (!best || e.center.distanceToSquared(ctx.player.eye) < best.center.distanceToSquared(ctx.player.eye)) best = e;
          if (!best) return;
          const d = best.center.clone().sub(ctx.player.eye);
          ctx.player.yaw = Math.atan2(-d.x, -d.z); ctx.player.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
        });
        // A sheathed katana turns the first press into a draw slash, even with Back held.
        if (action === 'stab' || c.fire?.seq?.some(([press]) => press === 'stab')) {
          await shooter.evaluate(() => { window.__op2.ctx.weapons.katanaSheath.state = 'drawn'; });
        }
        const info = await shooter.evaluate(ready, [c.weapon, set]);
        const mods = c.startWith ? [] : c.mods ?? [];
        for (const page of [beside, far]) {
          const synced = await until(page, ([weapon, mods, slot]) => {
            const r = [...window.__op2.ctx.coop.remotes.values()].find(r => r.player.slot === slot);
            return r && r.watcher.holding === weapon && mods.every(m => r.watcher.has(m));
          }, [c.startWith ?? c.weapon, mods, await shooter.evaluate(() => window.__op2.ctx.coop.lobby.me.slot)], 8000);
          if (c.startWith && !synced) throw new Error(`Watcher did not see ${c.startWith} before the switch`);
        }
        if (set.launcher) await until(shooter, () => window.__op2.ctx.weapons.drawLeft <= 0);
        // The case's own switch on the shooter: the Autoraffica's smart aim on, or a perk that colours its rounds.
        if (c.prep) await shooter.evaluate(what => {
          const { ctx } = window.__op2;
          if (what === 'smart') ctx.weapons.smartOn = true;
          else ctx.progression.grant(what);
        }, c.prep);
        if (c.before) { await shooter.evaluate(hold, [c.before, true]); await sleep(c.beforeMs ?? 120); await shooter.evaluate(hold, [c.before, false]); await sleep(200); }
        await sleep(500);
        if (c.weapon === 'kiln') for (const page of party.pages) await page.evaluate(() => window.__op2.ctx.combat.flames.clear());
        for (const page of party.pages) await page.evaluate(record);
        const before = await Promise.all(party.pages.map(p => p.evaluate(read)));
        const fire = c.fire;
        let mids = null;
        const pair = async () => {
          if (!round.shots) return;
          const a = `${outDir}/${c.id}-shooter-${TAG}.png`, b = `${outDir}/${c.id}-watcher-${TAG}.png`, d = `${outDir}/${c.id}-far-${TAG}.png`;
          await Promise.all([shooter.screenshot({ path: a, timeout: 120000 }), beside.screenshot({ path: b, timeout: 120000 }), far.screenshot({ path: d, timeout: 120000 })]);
          out.screenshots.push(a, b, d);
        };
        const started = Date.now();
        if (fire.afterSwitch) {
          await shooter.evaluate(switchAndFire, c.weapon);
          info.kitInAtShot = await until(shooter, () => {
            const kitIn = window.__fx.kitInAtShot;
            return kitIn === null ? null : { kitIn };
          }, undefined, 3000).then(found => found?.kitIn);
        } else if (fire.combo) {
          // Spawn a live player plasma ball straight down the shooter's aim 10 m ahead (same path as a ball shot) and shoot it midair!
          const mode = fire.combo;
          if (mode === 'overcharge') {
            // Bank an Overbeam in Storage, then spawn the ball and click once to blast it with the Overbeam.
            await shooter.evaluate(hold, ['fire', true]);
            await until(shooter, () => window.__op2.ctx.weapons.lance.overchargeReady);
            await shooter.evaluate(hold, ['fire', false]);
            await sleep(80);
          }
          await shooter.evaluate(variant => {
            const { ctx } = window.__op2;
            const origin = ctx.player.eye.clone().addScaledVector(ctx.player.forward, 10);
            const velocity = ctx.player.forward.clone().multiplyScalar(8);
            ctx.combat.spawnProjectile({
              origin, velocity, kind: 'plasma', team: 'player', damage: 60, source: 'lance',
              trail: 'plasma', size: 0.28, lifetime: 3,
              sticky: variant === 'sticky', fuse: variant === 'sticky' ? 1.0 : 0,
              lanceMod: variant === 'arc' ? 'arc' : variant === 'implosion' ? 'implosion' : undefined,
              explosion: { radius: 2.2, damage: 40, kind: 'plasmaBurst', scale: 0.7 },
            });
          }, mode);
          await sleep(120);
          await shooter.evaluate(hold, ['fire', true]);
          await sleep(80);
          await shooter.evaluate(hold, ['fire', false]);
          await sleep(c.shotAt ?? 220);
          await pair();
        } else if (fire.pump) await shooter.evaluate(pump, [action, fire.pump]);
        else if (fire.seq) {
          // Presses one after another, each `ms` after the last (a katana combo).
          for (const [press, ms] of fire.seq) {
            await shooter.evaluate(hold, [press, true]); await sleep(60);
            await shooter.evaluate(hold, [press, false]); await sleep(ms);
          }
        } else if (fire.kata) out.kata = await shooter.evaluate(() => window.__op2.ctx.weapons.kata());
        else if (fire.neck) out.neck = await shooter.evaluate(at => {
          // A katana kill cut level through the nearest body's neck, by the shooter's own strike (a claim on a guest), so the
          // cut's route (gore/cutRoute.ts) is known: the head off by a sever, and no slice.
          const { ctx } = window.__op2; const V = ctx.player.position.constructor;
          let e = null;
          for (const x of ctx.enemies.alive) if (!e || x.center.distanceToSquared(ctx.player.eye) < e.center.distanceToSquared(ctx.player.eye)) e = x;
          if (!e) return 'no body';
          e.char.root.updateMatrixWorld(true);
          // `at`: true the neck (bone 3); 'elbow' level with the left elbow (bone 6), across the belly; 'plates' below.
          const neck = new V().setFromMatrixPosition(e.char.bones[at === 'elbow' ? 6 : 3].matrixWorld);
          const dir = neck.clone().sub(ctx.player.eye).setY(0).normalize();
          const o = ctx.combat.strikeOptions('slash', 'sword');
          o.slicePlaneNormal = new V(0, 1, 0);
          o.force = 15;
          o.severMult = 1;
          if (at === 'plates') {
            // 'plates': a cut down his middle, left from right in his own frame whichever way he faces, a little off upright,
            // so its plane crosses the plate carrier and the helmet (gore/armourCut.ts) and slices the trunk.
            const chest = new V().setFromMatrixPosition(e.char.bones[2].matrixWorld);
            o.slicePlaneNormal = new V(Math.cos(e.yaw), 0.05, -Math.sin(e.yaw)).normalize();
            const r = ctx.combat.strike(e, chest, dir.clone().negate(), dir, 2, 'chest', 500, o);
            return { killed: r.killed, severed: r.severed };
          }
          const res = at === 'elbow'
            ? ctx.combat.strike(e, new V(e.center.x, neck.y, e.center.z).addScaledVector(dir, -0.12), dir.clone().negate(), dir, 1, 'abdomen', 500, o)
            : ctx.combat.strike(e, neck.clone().addScaledVector(dir, -0.05), dir.clone().negate(), dir, 3, 'head', 500, o);
          return { killed: res.killed, severed: res.severed };
        }, fire.neck);
        else await shooter.evaluate(hold, [action, true]);
        if (c.incoming) await shooter.evaluate(incomingShots, c.incoming);
        if (c.incomingNet) {
          info.eye = await shooter.evaluate(() => window.__op2.ctx.player.eye.toArray());
          await host.evaluate(incomingNet, [c.incomingNet, await shooter.evaluate(() => window.__op2.ctx.coop.lobby.me.slot)]);
        }
        const shotAt = async () => { await sleep(Math.max(0, (c.shotAt ?? 200) - (Date.now() - started))); };
        if (fire.afterSwitch) {
          await pair();
        } else if (fire.combo) {
          // Handled above.
        } else if (fire.chargeTo) {
          // A charge under way, not let go: the watchers see it gather for a moment, then it is cancelled.
          await until(shooter, level => window.__op2.ctx.weapons.charge >= level, fire.chargeTo);
          await sleep(350);
          await pair();
          await shooter.evaluate(hold, [c.cancel, true]); await sleep(c.cancelHold ?? 120); await shooter.evaluate(hold, [c.cancel, false]);
          await shooter.evaluate(hold, [action, false]);
        } else if (fire.charge || fire.overcharge) {
          if (fire.overcharge) await until(shooter, () => window.__op2.ctx.weapons.lance.overchargeReady);
          else await until(shooter, () => window.__op2.ctx.weapons.charge >= 1);
          await shooter.evaluate(hold, [action, false]);
          // The shot is under way on the shooter: read the watchers a moment into it, and take the pictures then.
          await until(shooter, kind => { const l = window.__op2.ctx.weapons.lance; return kind === 'beam' ? l.beaming : !!l.giantAt; }, c.during);
          // Each watcher is read once the shot is under way there too (on a slow link the word takes two hops to the other guest).
          await sleep(250);
          await Promise.all([beside, far].map(page => until(page, kind => [...window.__op2.ctx.coop.remotes.values()].some(r => kind === 'beam' ? r.watcher.beaming : !!r.watcher.giantAt), c.during, 1500)));
          mids = await Promise.all(party.pages.map(p => p.evaluate(read)));
          await pair();
        } else if (fire.seq) {
          await shotAt();
          await pair();
        } else if (fire.kata) {
          await shotAt();
          await pair();
          await sleep(Math.max(0, fire.kata - (Date.now() - started)));
        } else if (fire.pump) {
          await shotAt();
          await pair();
          await sleep(Math.max(0, fire.ms - (Date.now() - started)));
          await shooter.evaluate(unpump, action);
        } else if (fire.hold) {
          await shotAt();
          if (c.during) mids = await Promise.all(party.pages.map(p => p.evaluate(read)));
          await pair();
          await sleep(Math.max(0, fire.hold - (Date.now() - started)));
          if (c.cancel) { await shooter.evaluate(hold, [c.cancel, true]); await sleep(80); await shooter.evaluate(hold, [c.cancel, false]); }
          await shooter.evaluate(hold, [action, false]);
        } else {
          await sleep(fire.tap);
          await shooter.evaluate(hold, [action, false]);
          await shotAt();
          await pair();
        }
        // `then`: more presses, each `at` ms after the first (a planted charge's right click).
        for (const next of [c.then ?? []].flat()) {
          await sleep(Math.max(0, next.at - (Date.now() - started)));
          await shooter.evaluate(hold, [next.action, true]);
          await sleep(80);
          await shooter.evaluate(hold, [next.action, false]);
        }
        await sleep(c.settle + (NET ? 500 : 0));
        if (c.prep === 'smart') await shooter.evaluate(() => { window.__op2.ctx.weapons.smartOn = false; });
        // A perk granted for a case ends with the case: Bloodthirst's bottomless magazine made the reload case that follows
        // a reload that never happens (nothing to reload), on the shooter's own screen as on the watchers'.
        else if (c.prep) await shooter.evaluate(what => window.__op2.ctx.progression.perks.stop(what), c.prep);
        if (c.after) { await shooter.evaluate(hold, [c.after, true]); await sleep(120); await shooter.evaluate(hold, [c.after, false]); }
        const after = await Promise.all(party.pages.map(p => p.evaluate(read)));
        const of = page => { const i = party.pages.indexOf(page); const d = delta(after[i], before[i]); if (mids) d.mid = mids[i]; return d; };
        const s = of(shooter);
        const result = { shooter: { sent: s.sent, fx: s.log.fx, sounds: s.log.sounds, decals: s.log.decals }, watchers: {}, failed: [], bytes: s.sent.bytes };
        for (const [name, page] of [['beside', beside], ['far', far]]) {
          const w = of(page);
          const ok = (condition, message, detail) => {
            const line = `${round.name} / ${c.id} / ${name}: ${message}`;
            if (condition) out.checks.push(line);
            else { result.failed.push({ line, detail }); out.failed.push({ line, detail }); }
          };
          c.expect(s, w, ok, info);
          // What holds for every weapon: nothing of a friend's gun plays in the watcher's own head, the watcher sent nothing
          // of its own, and nothing drawn hurt or lit anything on the watcher's copy of the enemies.
          // (Not a weapon's: the team's slow-mo coming and going, which Gun Kata starts, and the watcher's own perk running out.)
          const flat = w.log.flat.filter(id => !/^(ui_|music|hit_|kill_|headshot|loop:amb|amb_|step|foot|land|wind|heartbeat|loop:wind|loop:music|time_warp_|perk_)/.test(id) && !c.flat?.test(id));
          ok(flat.length === 0, 'no sound of the friend\'s weapon is unplaced', flat);
          ok(sum(w.sent) - w.sent.bytes - w.sent.held === 0, 'the watcher sent nothing of its own', w.sent);
          result.watchers[name] = { drawn: w.drawn, watched: w.watched, fx: w.log.fx, decals: w.log.decals, sounds: w.log.sounds, soundDelays: w.log.soundDelays, flashes: w.log.flashes, loops: w.log.loops, lights: w.log.lights };
        }
        out.cases[key][c.id] = result;
        out.bytes[`${key}/${c.id}`] = { bytes: s.sent.bytes, events: s.sent.fire + s.sent.round + s.sent.loop + s.sent.mfx + s.sent.reload, ms: Date.now() - started };
        progress(`  ${result.failed.length ? `FAILED ${result.failed.length}: ${result.failed.map(f => f.line.split(': ').slice(1).join(': ')).join(' | ')}` : 'ok'} (${s.sent.bytes} bytes sent)`);
        save();
      }
    }
  } catch (error) {
    out.errors.push(String(error?.stack ?? error));
  }
  save();
  return { checks: out.checks.length, failed: out.failed.map(f => f.line), errors: out.errors, screenshots: out.screenshots.length };
}
