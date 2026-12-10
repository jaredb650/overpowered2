// Kicks in co-op (docs/proposals/kick-parkour.md 4.5, 4.7 and the K3 finish line of 4.8): a dash kick, a wall splat, a
// bowl, a juggle (ground knee, jump, side kick in the air) and the ground knee into a Sparta kick, done by real F presses, first by the guest, then by the host. Two
// pages over the loopback transport, a Crucible match (the Test Range has no co-op), troopers placed by the host with their
// AI off. Read from both screens: each hit's source and amount as the host applied it, the host's man's health, whether
// each man went down on both screens, and how long each was held to a wall on both screens.
//
//   OP2_NO_HMR=1 npx vite --port 5324 --strictPort
//   node tools/shot.mjs --port 5324 --w 960 --h 600 --wait 500 --timeout 600 --script tools/scripts/coop-kicks.mjs \
//     --out tools/out/coop/kicks/kicks.png
//
// KICKS_ROUND=guest or host runs one round. KICKS_ONLY=splat,bowl runs some scenes. Pictures: the splat on both screens.
import { writeFileSync } from 'node:fs';
import { calm, inMatch, kit, startParty } from './coop-kit.mjs';

const ONLY = (process.env.KICKS_ONLY ?? '').split(',').filter(Boolean);
const ROUND = process.env.KICKS_ROUND ?? '';

// ---------------------------------------------------------------------------------------------
// In the page
// ---------------------------------------------------------------------------------------------

/** Every page: what happened to the men by uid, every frame, and (on the host) every hit it applied. Idempotent. */
const recorder = () => {
  const { ctx } = window.__op2;
  if (!window.__kk) {
    const K = window.__kk = { uids: [], hits: [], men: {}, t0: 0, firstHit: -1, autopilot: [] };
    ctx.events.on('enemy:hit', e => {
      if (!K.uids.includes(e.enemy.uid)) return;
      K.hits.push({ man: K.uids.indexOf(e.enemy.uid), t: +(ctx.time.elapsed - K.t0).toFixed(3), source: e.damage.source, amount: +e.damage.amount.toFixed(1) });
    });
    const tick = () => {
      const now = ctx.time.elapsed;
      const walls = ctx.enemies.model?.walls;
      for (const uid of K.uids) {
        const e = ctx.enemies.alive.find(x => x.uid === uid) ?? ctx.enemies.all?.find?.(x => x.uid === uid);
        const m = K.men[uid] ??= { downed: false, held: 0, seen: false, alive: true, health: null };
        // Gone from the living once seen: killed (a dead man is down too).
        if (!e) { if (m.seen && m.alive) { m.alive = false; m.downed = true; m.health = 0; } continue; }
        m.seen = true;
        if (e.downed) m.downed = true;
        m.alive = e.alive;
        m.health = Math.round(e.health);
        if (walls?.pointOf?.(e)) m.held += ctx.time.dt;
      }
      // A trace of this page's player for 2.5 s from the mark (KICKS_TRACE), to see a scene that missed.
      if (K.trace && now - K.t0 < 2.5) {
        const P = ctx.player;
        K.trace.push([+(now - K.t0).toFixed(2), P.state, ctx.weapons.kicker?.mode ?? null, +P.position.x.toFixed(2), +P.position.y.toFixed(2), +P.position.z.toFixed(2), +P.speed.toFixed(1), P.grounded]);
      }
      if (K.trace && K.uids.length && now - K.t0 < 2.5) {
        const e0 = ctx.enemies.alive.find(x => x.uid === K.uids[0]);
        const c = new ctx.player.position.constructor();
        const ok = e0 ? (ctx.gore.centerOf?.(e0.char, c) || (c.copy(e0.center), true)) : false;
        if (ok) (K.path ??= []).push([+(now - K.t0).toFixed(2), +c.x.toFixed(2), +c.y.toFixed(2), +c.z.toFixed(2)]);
      }
      const fl = ctx.weapons.kicker?.flight;
      if (fl && K.trace) for (const f of fl.slots) if (f.active && f.hasVel) {
        const sp = f.vel.length();
        if (!(K.flyPeak?.speed >= sp)) K.flyPeak = { speed: +sp.toFixed(2), at: f.prev.toArray().map(n => +n.toFixed(2)), flown: +f.flown.toFixed(2), t: +(now - K.t0).toFixed(2) };
      }
      // The kicker's own first landed hit (Kick counts it; a guest's claim makes no enemy:hit here), for the timed presses.
      const kicker = ctx.weapons.kicker;
      if (K.firstHit < 0 && kicker && kicker.hitCount > 0 && kicker.mode) K.firstHit = now;
      for (const s of K.autopilot) {
        if (s.done || K.firstHit < 0 || now < K.firstHit + s.dt) continue;
        if (s.action === 'flick') { ctx.player.yaw += Math.PI; s.done = true; continue; }
        if (!s.down) { if (s.hold) ctx.input.simulate(s.hold, true); ctx.input.simulate(s.action, true); s.down = true; }
        else { ctx.input.simulate(s.action, false); if (s.hold) ctx.input.simulate(s.hold, false); s.done = true; }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
};

/** Starts a scene's record on a page: these uids, the clock from now, the timed presses. */
const mark = ([uids, steps, trace]) => {
  const { ctx } = window.__op2; const K = window.__kk;
  K.uids = uids; K.hits = []; K.men = {}; K.t0 = ctx.time.elapsed; K.firstHit = -1; K.trace = trace ? [] : null; K.flyPeak = null; K.path = [];
  // How each man stands at the mark: anything a former life of a pooled enemy could leave on him.
  K.flags = uids.map(id => {
    const e = ctx.enemies.alive.find(x => x.uid === id);
    if (!e) return null;
    const w = ctx.enemies.model?.walls;
    return { pinned: e.pinned, frozen: e.frozen, entrance: e.entrance, stagger: +(e.stagger ?? 0).toFixed(2), downed: e.downed, airborne: e.airborne,
      carried: e.carried, physical: e.physical, rising: e.rising, wall: !!w?.pointOf?.(e), push: [+e.push.x.toFixed(2), +e.push.z.toFixed(2)],
      gore: !!ctx.gore.downed(e.char), mass: e.def.mass };
  });
  K.autopilot = (steps ?? []).map(([dt, action, hold]) => ({ dt, action, hold, down: false, done: false }));
  const kicker = ctx.weapons.kicker;
  if (kicker) kicker.hitCount = 0;
};

const readK = () => {
  const { ctx } = window.__op2; const K = window.__kk;
  // The kicker's flight tracker (kickFlight.ts): bodies watched, bowled, splatted, and the fastest it saw one go.
  const fl = ctx.weapons.kicker?.flight;
  return { hits: K.hits, men: K.men, hosting: !!ctx.coop?.hosting, trace: K.trace, path: K.path, flags: K.flags, flight: fl ? { ...fl.stats } : null, flyPeak: K.flyPeak ?? null };
};

/** Host: the men of a scene, AI off, at flat points (y found on the floor), facing `face`. Returns their uids. */
const placeMen = ([points, y0, face]) => {
  const { ctx } = window.__op2; const V = ctx.player.position.constructor;
  const uids = [];
  for (const [x, z] of points) {
    // From just above the lane's floor: a ray from high up lands on whatever hangs over it.
    const hit = ctx.physics.raycast(new V(x, y0 + 1.5, z), new V(0, -1, 0), 4, 1);
    const p = new V(x, (hit ? hit.point.y : y0) + 0.05, z);
    const e = ctx.enemies.spawn('trooper', p);
    if (!e) continue;
    e.attacks = []; e.behaviours = []; e.mode = 'hold'; e.face = 'lock'; e.dummy = true; e.barkAt = Infinity;
    // Facing the kicker, as the range's men face the player: how a man falls depends on which way he faces.
    e.yaw = Math.atan2(face[0] - x, face[1] - z);
    uids.push(e.uid);
  }
  return uids;
};

/** The kicker at a flat point facing `yaw`, standing, invulnerable, two dash charges. */
const stand = ([x, z, yaw, y0]) => {
  const { ctx, game } = window.__op2; const V = ctx.player.position.constructor;
  if (game.state !== 'playing') game.setState('playing');
  for (const a of ['forward', 'back', 'left', 'right', 'jump', 'dash', 'slide', 'melee', 'fire']) ctx.input.simulate(a, false);
  const hit = ctx.physics.raycast(new V(x, y0 + 1.5, z), new V(0, -1, 0), 4, 1);
  ctx.player.teleport(new V(x, (hit ? hit.point.y : y0) + 0.1, z), yaw);
  ctx.player.velocity.set(0, 0, 0);
  ctx.player.pitch = 0;
  ctx.player.dashCharges = 2;
  ctx.player.modifiers.invulnerable = true;
};

const sim = ([action, on]) => window.__op2.ctx.input.simulate(action, on);

/**
 * Host: a lane from a point near the first spawn (on a grid `grid` m round it; 0: the spawn alone) along one of 32 headings,
 * flat floor all the way, its far end `lo` to `hi` m off. `wall`: the end must be a real wall, met at the same distance at
 * three heights and a metre either side (not a post or a low crate). The best by flatness and length, or null.
 */
const findLane = ([needWall, lo, hi, grid]) => {
  const { ctx } = window.__op2; const V = ctx.player.position.constructor;
  const s = ctx.world.playerSpawns[0];
  const y0 = s.position.y;
  const floorAt = (x, z) => ctx.physics.raycast(new V(x, y0 + 1.5, z), new V(0, -1, 0), 4, 1);
  let best = null;
  const offs = grid > 0 ? [-grid, -grid / 2, 0, grid / 2, grid] : [0];
  for (const ox of offs) for (const oz of offs) {
    const f0 = floorAt(s.position.x + ox, s.position.z + oz);
    if (!f0 || Math.abs(f0.point.y - y0) > 0.3) continue;
    const from = new V(s.position.x + ox, y0 + 1, s.position.z + oz);
    for (let i = 0; i < 32; i++) {
      const yaw = s.yaw + (i / 32) * Math.PI * 2;
      const dir = new V(-Math.sin(yaw), 0, -Math.cos(yaw));
      const hit = ctx.physics.raycast(from, dir, 60, 1);
      const d = hit ? hit.distance : 60;
      if (needWall) {
        if (!hit || d < lo || d > hi || Math.abs(hit.normal.y) > 0.3) continue;
        const sideV = new V(-dir.z, 0, dir.x);
        let wall = true;
        for (const up of [-0.6, 0, 0.8]) for (const off of [-1, 0, 1]) {
          const q = from.clone().addScaledVector(sideV, off); q.y += up;
          const w = ctx.physics.raycast(q, dir, 60, 1);
          if (!w || Math.abs(w.distance - d) > 0.35 || Math.abs(w.normal.y) > 0.3) wall = false;
        }
        if (!wall) continue;
      } else if (d < lo) continue;
      const end = Math.min(d, hi);
      let flat = true;
      for (let a = 0.5; a < end - 0.5 && flat; a += 0.5) {
        const q = from.clone().addScaledVector(dir, a);
        const f = floorAt(q.x, q.z);
        if (!f || Math.abs(f.point.y - y0) > 0.25) flat = false;
      }
      if (!flat) continue;
      const score = -Math.hypot(ox, oz) * 0.1 + end;
      if (!best || score > best.score) best = { score, d: end, yaw, dir: dir.toArray(), origin: [from.x, y0, from.z] };
    }
  }
  return best;
};

// ---------------------------------------------------------------------------------------------
// The scenes: men along the lane (metres from its start, metres to the side), the kicker, and the presses
// ---------------------------------------------------------------------------------------------

/**
 * `men`: [along, side] each. `from`: where the kicker stands (along). `play(page, tap, sleep)`: the presses. `steps`: presses
 * made in the kicker's page, timed from its first landed hit ([seconds, action, key held]). `wait`: ms to watch after.
 * `want(host, kicker, watcher)`: the checks.
 */
const SCENES = [
  { id: 'dash', men: [[9, 0]], from: 2, wait: 2500,
    async play(p, tap, sleep) {
      await p.evaluate(sim, ['forward', true]); await sleep(250);
      await tap('dash'); await sleep(32); await tap('melee');
      await sleep(300); await p.evaluate(sim, ['forward', false]);
    },
    want: (r, ok) => {
      ok(r.sources.includes('kickDash'), `the host applied the dash kick (${r.sources.join(', ')})`);
      ok(r.down[0].host && r.down[0].guest, `the man went down on both screens (host ${r.down[0].host}, guest ${r.down[0].guest})`);
    } },
  { id: 'splat', wall: true, men: [['wall-3.0', 0]], from: 'wall-4.5', wait: 3000, shot: 700,
    async play(p, tap) { await tap('melee'); },
    want: (r, ok) => {
      ok(r.sources.includes('kick') && r.sources.includes('wallSplat'), `the host applied the kick and the splat (${r.sources.join(', ')})`);
      const [h, g] = [r.held[0].host, r.held[0].guest];
      ok(h >= 0.8 && h <= 1.25, `held to the wall on the host ${h.toFixed(2)} s`);
      ok(g >= 0.8 && g <= 1.25, `held to the wall on the guest ${g.toFixed(2)} s`);
    } },
  { id: 'bowl', men: [[7, 0], [11, -0.25], [11.8, 0], [12.6, 0.25]], from: 1, wait: 3000,
    async play(p, tap, sleep) {
      await p.evaluate(sim, ['forward', true]); await sleep(200);
      await tap('jump'); await sleep(120); await tap('melee');
      await sleep(700); await p.evaluate(sim, ['forward', false]);
    },
    want: (r, ok) => {
      const bowls = r.sources.filter(s => s === 'bodyBowl').length;
      ok(r.sources.includes('sideKick') && bowls >= 1, `the host applied the side kick and ${bowls} bowl hits (${r.sources.join(', ')})`);
      const both = r.down.slice(1).filter(d => d.host && d.guest).length;
      ok(both >= 2, `${both} of the three behind went down on both screens`);
    } },
  // The juggle (C14) since the flying knee blasts a man away (owner, 2026-12-05): the ground knee (S + F) pops him up, a jump
  // 0.45 s after its hit, then W + F 0.13 s later: the flying side kick on a man in the air, x1.5 (`JUGGLE`).
  { id: 'juggle', men: [[3.6, 0]], from: 2, wait: 3000,
    steps: [[0.45, 'jump'], [0.58, 'melee', 'forward']],
    async play(p, tap, sleep) {
      await p.evaluate(sim, ['back', true]); await sleep(150);
      await tap('melee'); await p.evaluate(sim, ['back', false]);
    },
    want: (r, ok) => {
      const air = r.hits.find(x => x.source === 'sideKick');
      ok(r.sources.includes('kickKnee') && !!air, `the host applied the ground knee and the side kick in the air (${r.sources.join(', ')})`);
      ok(!!air && air.amount >= 85 * 1.5 - 0.5, `the side kick on the man in the air took the juggle bonus (${air ? air.amount : 'none'} of 85 x 1.5)`);
      ok(r.down[0].host && r.down[0].guest, `the man went down on both screens (host ${r.down[0].host}, guest ${r.down[0].guest})`);
    } },
  { id: 'knee', men: [[3.6, 0]], from: 2, wait: 2500,
    steps: [[0.13, 'melee', 'forward']],
    async play(p, tap, sleep) {
      await p.evaluate(sim, ['back', true]); await sleep(150);
      await tap('melee'); await p.evaluate(sim, ['back', false]);
    },
    want: (r, ok) => {
      ok(r.sources.includes('kickKnee') && r.sources.includes('kick'), `the host applied the knee and the Sparta kick (${r.sources.join(', ')})`);
      ok(r.down[0].host && r.down[0].guest, `the man went down on both screens (host ${r.down[0].host}, guest ${r.down[0].guest})`);
    } },
  { id: 'groundSide', men: [[4.4, 0]], from: 2, wait: 2500, shot: 480, shotRound: 'host',
    async play(p, tap, sleep) {
      await p.evaluate(sim, ['forward', true]); await sleep(120);
      await tap('melee'); await sleep(40);
      await p.evaluate(sim, ['forward', false]);
    },
    want: (r, ok) => {
      ok(r.sources.includes('kickSide'), `the host applied the grounded side kick (${r.sources.join(', ')})`);
      ok(r.down[0].host && r.down[0].guest, `the man went down on both screens (host ${r.down[0].host}, guest ${r.down[0].guest})`);
    } },
];

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], failed: [], screenshots: [], rounds: {} };
  const { progress } = kit(outDir, 'kicks', out, sleep);
  const save = () => writeFileSync(`${outDir}/kicks.json`, JSON.stringify(out, null, 2));
  const until = async (page, fn, arg, timeout = 8000) => {
    const end = Date.now() + timeout;
    for (;;) {
      const v = await page.evaluate(fn, arg);
      if (v) return v;
      if (Date.now() > end) return null;
      await sleep(40);
    }
  };
  try {
    const party = await startParty(host, { players: 2, mode: 'crucible', out, progress, sleep });
    await inMatch(party.pages, party.mode.contract);
    await calm(host);
    await host.evaluate(() => { const w = window.__op2.ctx.waves; w.reset(); w.phase = 'intermission'; w.nextWaveIn = 1e9; });
    const guest = party.guest;
    // Two lanes on flat open floor: a long one (18 to 30 m) for the moving kicks, and one ending at a real wall 7 to 12 m off
    // for the splat, looked for from points round the spawn (the arena's open middle has no wall in reach).
    const lane = await host.evaluate(findLane, [false, 18, 30, 0]);
    const wallLane = await host.evaluate(findLane, [true, 7, 12, 30]);
    out.lane = lane;
    out.wallLane = wallLane;
    if (!lane || !wallLane) throw new Error(`no lane found (open ${!!lane}, wall ${!!wallLane})`);
    const along = (L, a) => (typeof a === 'string' ? L.d - 0.35 - Number(a.slice(5)) : a);
    const P = (L, a, side = 0) => [L.origin[0] + L.dir[0] * along(L, a) - L.dir[2] * side, L.origin[2] + L.dir[2] * along(L, a) + L.dir[0] * side];
    for (const page of party.pages) await page.evaluate(recorder);
    // The other player stands off to the side, out of the lane, watching it.
    const rounds = [
      { name: 'guest', kicker: guest, watcher: host },
      { name: 'host', kicker: host, watcher: guest },
    ];
    for (const round of rounds) {
      if (ROUND && round.name !== ROUND) continue;
      out.rounds[round.name] = {};
      for (const scene of SCENES) {
        if (ONLY.length && !ONLY.includes(scene.id)) continue;
        progress(`${round.name} kicks: ${scene.id}`);
        await calm(host);
        for (const page of party.pages) await until(page, () => window.__op2.ctx.enemies.alive.length === 0);
        // Each scene on clean floors: the dead of the scenes before cleared from every screen (bodies are each screen's own,
        // and a full set of ragdolls changes how the next one falls). KICKS_KEEP=1 keeps them.
        const bodies = [];
        for (const page of party.pages) bodies.push(await page.evaluate(keep => {
          const g = window.__op2.ctx.gore; const n = g.bodies?.length ?? null;
          if (!keep) g.clear();
          return n;
        }, !!process.env.KICKS_KEEP));
        // The men, relative to the lane (`wall-3.3`: 3.3 m short of the wall).
        const L = scene.wall ? wallLane : lane;
        const uids = await host.evaluate(placeMen, [scene.men.map(([a, s]) => P(L, a, s)), L.origin[1], P(L, scene.from)]);
        await until(guest, ids => ids.every(id => window.__op2.ctx.enemies.alive.some(e => e.uid === id)), uids);
        const from = P(L, scene.from);
        await round.kicker.evaluate(stand, [from[0], from[1], L.yaw, L.origin[1]]);
        const side = P(L, along(L, scene.from) + 2, -4);
        const mid = P(L, along(L, scene.from) + 1.5, 0);
        const watchYaw = scene.id === 'groundSide'
          ? Math.atan2(-(mid[0] - side[0]), -(mid[1] - side[1]))
          : L.yaw + Math.PI / 2;
        await round.watcher.evaluate(stand, [side[0], side[1], watchYaw, L.origin[1]]);
        // Poses cross 20 times a second: the host must have the kicker where they stand before a claim.
        await sleep(900);
        for (const page of party.pages) await page.evaluate(mark, [uids, page === round.kicker ? scene.steps : [], page === round.kicker && !!process.env.KICKS_TRACE]);
        const tap = async a => { await round.kicker.evaluate(sim, [a, true]); await sleep(32); await round.kicker.evaluate(sim, [a, false]); };
        const started = Date.now();
        await scene.play(round.kicker, tap, sleep);
        if (scene.shot && round.name === (scene.shotRound ?? 'guest')) {
          await sleep(Math.max(0, scene.shot - (Date.now() - started)));
          const a = `${outDir}/kicks-${scene.id}-host.png`, b = `${outDir}/kicks-${scene.id}-guest.png`;
          await Promise.all([host.screenshot({ path: a }), guest.screenshot({ path: b })]);
          out.screenshots.push(a, b);
        }
        await sleep(Math.max(0, scene.wait - (Date.now() - started)));
        const [h, g] = [await host.evaluate(readK), await guest.evaluate(readK)];
        const r = {
          hits: h.hits, sources: h.hits.map(x => x.source),
          health: uids.map(id => h.men[id]?.health ?? null),
          down: uids.map(id => ({ host: !!h.men[id]?.downed, guest: !!g.men[id]?.downed })),
          held: uids.map(id => ({ host: h.men[id]?.held ?? 0, guest: g.men[id]?.held ?? 0 })),
          guestHits: g.hits.map(x => x.source),
          hitsBy: h.hits.map(x => `${x.man}:${x.source}`),
          bodiesBefore: bodies,
          flags: { host: h.flags, guest: g.flags },
          flight: (round.kicker === host ? h : g).flight,
          ...(process.env.KICKS_TRACE ? { trace: (round.kicker === host ? h : g).trace?.filter((_, i) => i % 4 === 0), flyPeak: (round.kicker === host ? h : g).flyPeak, path: (round.kicker === host ? h : g).path?.filter((_, i) => i % 3 === 0) } : {}),
          men: await host.evaluate(ids => window.__op2.ctx.enemies.alive.filter(e => ids.includes(e.uid)).map(e => [+e.position.x.toFixed(2), +e.position.y.toFixed(2), +e.position.z.toFixed(2), +e.center.y.toFixed(2), e.def.id ?? e.kind]), uids),
        };
        const failed = [];
        const ok = (cond, msg) => {
          const line = `${round.name} kicks / ${scene.id}: ${msg}`;
          if (cond) out.checks.push(line); else { out.failed.push(line); failed.push(msg); }
        };
        scene.want(r, ok);
        out.rounds[round.name][scene.id] = { ...r, held: r.held.map(x => ({ host: +x.host.toFixed(2), guest: +x.guest.toFixed(2) })), failed };
        progress(`  ${failed.length ? `FAILED: ${failed.join(' | ')}` : 'ok'} (${r.sources.join(', ')}; health ${r.health.join(', ')})`);
        save();
      }
    }
  } catch (error) {
    out.errors.push(String(error?.stack ?? error));
  }
  save();
  return { checks: out.checks, failed: out.failed, errors: out.errors, rounds: out.rounds, lane: out.lane };
}
