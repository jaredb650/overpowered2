// Overtime rounds (Endless Humans past round 10) on the real map with no browser: real EnemyManager, squad AI, transports,
// paratroopers, Rapier and nav, as tools/scripts/outpost-sim.ts. Only rendering, gore and bullets are stood in for.
// Proves piece 1B's finish line: men at once, men in, bodies alive, ways in, nobody from thin air, clear time, gaps, drills.
//
//   OT_SIM=1 OT_ROUNDS=11,14,20,26,30 OT_SEED=7 OT_MAP=killhouse nice -n 19 npx vitest run tools/scripts/overtime-sim.test.ts --testTimeout=3600000
//   OT_SCENARIO=retire: fields every Commander answer and trick on round 10, lays them, hands over, and checks none is left
// A Vitest file (skipped without OT_SIM) because the chatter loads its tables with Vite's `import.meta.glob`, which tsx lacks.
//
// The bot stands in the middle and shoots whoever it can see (as outpost-sim's "spree"); if nobody has fallen for 12 s it finds
// the nearest man wherever he is, so a round always ends (the waves are under test, not the bot's aim). One JSON line a round.
import { mkdirSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, it } from 'vitest';

type Line = Record<string, any>;

/** Builds the map once per file (its contract and map are read at import) and plays the rounds. One JSON line a round. */
async function simulate(rounds: readonly number[], seed: number, map: string, scenario: string, ROUND_CAP: number, withHooks = false): Promise<Line[]> {
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.location = { search: `?contract=outpost&map=${map}` };
  const gradient = { addColorStop() {} };
  const paint: unknown = new Proxy({}, {
    get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : String(key).endsWith('Gradient') ? () => gradient : () => undefined),
    set: () => true,
  });
  globals.document = { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) };

  const { mulberry32 } = await import('../../src/core/math');
  Math.random = mulberry32(seed);
  const { createHeadlessGame } = await import('../../src/player/testkit/headless');
  const { World } = await import('../../src/world/World');
  const { EnemyManager } = await import('../../src/enemies/EnemyManager');
  const { noop } = await import('../../src/core/stubs');
  const { soldierOf } = await import('../../src/enemies/outpost');
  const { overtimeRound } = await import('../../src/enemies/outpost/overtime/plan');
  const { retiredLeft } = await import('../../src/enemies/outpost/overtime/retire');
  const { ADAPTATIONS, TRICKS } = await import('../../src/enemies/commander/adaptations');

  function fakeCharacter(id: string): unknown {
    const root = new THREE.Group();
    const bones = Array.from({ length: 17 }, () => new THREE.Bone());
    for (const b of bones) root.add(b);
    const anim = {
      posture: 'stand', onFootstep: null, setLocomotion() {}, play: () => 0, flinch() {}, update() {}, disarm() {},
      setPosture(p: string) { this.posture = p; },
    };
    return {
      archetype: id, rig: { height: 1.85, bones: [] }, root, bones, mesh: root, anim, severed: new Set(), props: [], muzzle: null,
      hideLimb() {}, addWound() {}, setBloodiness() {}, hitFlash() {}, attachProp() {}, setBurn() {}, setFrost() {}, setLod() {}, release() { root.removeFromParent(); },
      fracture() { return true; }, isFractured() { return false; },
    };
  }

  const game = await createHeadlessGame(() => {});
  const ctx = game.ctx as unknown as Record<string, any>;
  ctx.render.scene = new THREE.Scene();
  ctx.render.materials = { patch: (m: unknown) => m };
  ctx.render.decals = noop('decals');
  ctx.characters = { spawn: fakeCharacter };
  ctx.hud = noop('hud');
  // The stand-in answers every property: the AI then reads a player vehicle (`driveables.active`) with no velocity, and the NaN
  // spreads to every man who touches the player. So no vehicle and no Frame.
  const prog = noop('progression') as Record<string, unknown>;
  ctx.progression = new Proxy(prog, { get: (t, k) => (k === 'driveables' || k === 'frame' ? undefined : t[k as string]) });
  ctx.weapons = noop('weapons');
  ctx.campaign = noop('campaign');
  ctx.combat = { spawnProjectile() {}, enemyMuzzle() {}, explode() {}, fireRay() { return null; } };

  const world = new World(game.ctx);
  ctx.world = world;
  await world.build();
  ctx.physics.flushQueries?.();
  const manager = new EnemyManager(game.ctx);
  ctx.enemies = manager;
  const waves = manager.outpost!.waves;
  ctx.waves = waves;
  manager.init(game.ctx);
  const player = game.player;
  player.modifiers.invulnerable = true;
  const outpost = manager.outpost!;
  const centre = map === 'office' ? new THREE.Vector3(5, 0.1, 10) : new THREE.Vector3(0, 0.1, 3);
  player.teleport(centre, 0);
  manager.reset();
  waves.start();

  const dt = 1 / 60;
  const damage = (e: any, amount: number) => ({
    amount, type: 'bullet', point: e.center.clone(), dir: e.center.clone().sub(player.eye).normalize(), force: 0, source: 'smg', region: 'chest',
  });

  let nanPlayer = 0;
  let lastKill = 0;
  ctx.events.on('enemy:killed', () => { lastKill = ctx.time.elapsed; });
  let clearedAt = -1;
  ctx.events.on('wave:clear', () => { clearedAt = ctx.time.elapsed; });
  const arrivals: { way: string; men: number }[] = [];
  ctx.events.on('overtime:arrival', (e: { way: string; men: number }) => arrivals.push({ way: e.way, men: e.men }));
  const retiredSeen: Record<string, number> = {};
  let orders = 0;
  ctx.events.on('commander:order', () => { orders++; });

  function step(): void {
    // The bot holds its spot, as outpost-sim's stations do: a shoved stand-in player's speed goes NaN, and men touching it follow.
    player.teleport(centre, 0);
    ctx.time.tick(dt);
    player.update();
    // Its speed goes NaN in the headless harness once men shove it, and contact turns that into NaN men: a still bot has none.
    if (!Number.isFinite(player.velocity.x + player.velocity.z)) nanPlayer++;
    player.velocity.set(0, 0, 0);
    manager.update();
    waves.update();
    world.update();
    ctx.input.endFrame();
  }

  let fireClock = 0;
  function bot(): void {
    fireClock -= dt;
    if (fireClock > 0) return;
    const now = ctx.time.elapsed;
    let best: any = null, bestD = 45;
    for (const e of manager.alive) {
      const s = soldierOf(e);
      if (!e.hasLos || e.dist >= bestD || e.pinned) continue;
      if (s?.surrendered && now - (s.surrenderedAt ?? 0) < 8) continue;
      best = e;
      bestD = e.dist;
    }
    // Nobody down for a while: whoever is nearest, wherever (the sweep). Men on ropes and canopies are left to land.
    if (!best && now - lastKill > 12) {
      let d = Infinity;
      for (const e of manager.alive) {
        if (e.pinned) continue;
        const k = e.position.distanceTo(player.position);
        if (k < d) { d = k; best = e; }
      }
    }
    if (!best) return;
    fireClock = 0.16;
    ctx.events.emit('weapon:fired', { weapon: 'smg', origin: player.eye.clone(), dir: best.center.clone().sub(player.eye).normalize() });
    // A killing shot: a wounding one goes through the stagger code, which turns the harness's stand-in bones into NaN positions.
    // Straight through the model's kill (as `killAll` does), so plates and shields do not turn the shot.
    if (Math.random() < 0.9) {
      const m = manager as any;
      m.model.kill(best, m.statusDamage(best, 'smg', 'true', best.health * 2 + 1), 'chest', null);
    }
  }

  // Stage 2's hooks, exercised: hold every squad for the round's first 3 s, put rope squads on the second hover mark when it is
  // free, and count what the squad and man hooks are told.
  const hooked = { squads: 0, men: 0, leaders: 0, radios: 0, firstOut: -1, placed: 0, roundAt: 0 };
  if (withHooks) waves.overtimeLoop.addHooks({
    round: () => { hooked.roundAt = ctx.time.elapsed; hooked.firstOut = -1; },
    holdsArrivals: () => ctx.time.elapsed - hooked.roundAt < 3,
    place: (_sq, way, marks) => (way === 'rope' && marks ? { mark: marks.hover[1]!.id } : null),
    squad: () => { hooked.squads++; if (hooked.firstOut < 0) hooked.firstOut = ctx.time.elapsed - hooked.roundAt; },
    man: (_s, _os, seat) => { hooked.men++; if (seat === 'leader') hooked.leaders++; if (seat === 'radio') hooked.radios++; },
  });
  ctx.events.on('overtime:arrival', (e: { mark: string | null }) => { if (withHooks && e.mark === marksOf()?.hover[1]?.id) hooked.placed++; });
  const marksOf = () => (waves.overtimeLoop as any).marks as { hover: { id: string }[] } | null;

  function runRound(n: number): Record<string, unknown> {
    const ot = waves.overtimeLoop;
    for (const k of ['squads', 'men', 'leaders', 'radios', 'placed'] as const) hooked[k] = 0;
    waves.jumpTo(n);
    clearedAt = -1;
    arrivals.length = 0;
    lastKill = ctx.time.elapsed;
    const start = ctx.time.elapsed;
    // Drills: per squad, when it first had contact, and whether a drill was running within 3 s of it.
    const contact = new Map<any, { at: number; drilled: boolean; size: number }>();
    let lastHostileAt = start;
    orders = 0;
    let maxFighting = 0;
    const nanMen = new Set<number>();
    let frames = 0;
    while (ctx.time.elapsed - start < ROUND_CAP) {
      step();
      frames++;
      bot();
      const now = ctx.time.elapsed;
      maxFighting = Math.max(maxFighting, outpost.hostile);
    for (const e of manager.alive as any[]) if (Number.isNaN(e.position.x)) nanMen.add(e.uid);
      // The last frame anyone was still fighting (or still to come, including Stage 4/6/7 bosses/machines holding clear): the clear is measured from the frame after it.
      if (clearedAt < 0 && (outpost.hostile > 0 || !ot.allIn || ot.tankDrops.holdsClear || ot.hooks.some(h => h.holdsClear?.()))) lastHostileAt = now;
      for (const q of outpost.squads) {
        if (q.seenAt <= start) continue;
        let c = contact.get(q);
        if (!c) contact.set(q, (c = { at: q.seenAt, drilled: false, size: q.strength }));
        c.size = Math.max(c.size, q.strength);
        if (!c.drilled && q.drill !== null && now - c.at <= 3) c.drilled = true;
      }
      if (scenario === 'retire' && frames % 30 === 0) for (const [k, v] of Object.entries(retiredLeft(outpost.commander))) retiredSeen[k] = Math.max(retiredSeen[k] ?? 0, v as number);
      if (clearedAt >= 0) break;
    }
    const r = overtimeRound(n);
    const s = ot.stats;
    const entered = s.entered.gate + s.entered.rope + s.entered.parachute;
    const big = [...contact.values()].filter(c => c.size >= 8);
    const shares = { gate: 0, rope: 0, parachute: 0 } as Record<string, number>;
    for (const a of arrivals) shares[a.way]++;
    return {
      round: n, seed, map,
      men: r.men, entered, lostAboard: s.lostAboard, atOnce: r.atOnce, peakHostile: s.peakHostile, maxFighting, peakAlive: s.peakAlive,
      unbound: s.unbound, cleared: clearedAt >= 0, seconds: +(ctx.time.elapsed - start).toFixed(1),
      clearDelay: clearedAt >= 0 ? +(clearedAt - lastHostileAt).toFixed(2) : null, commanderOrders: orders,
      longestWait: +s.longestWait.toFixed(2), fallbacks: s.fallbacks,
      squads: arrivals.length, ways: shares, wantShares: r.shares,
      bigSquads: big.length, bigDrilled: big.filter(c => c.drilled).length,
      item9: s.item9Rolled, nanMen: nanMen.size, nanPlayer, queuedDrift: s.queuedDrift, lateBinds: s.lateBinds,
      hooks: withHooks ? { ...hooked } : null,
      left: clearedAt >= 0 ? [] : manager.alive.map((e: any) => ({ id: e.id, pinned: e.pinned, hp: Math.round(e.health), at: e.position.toArray().map((v: number) => +v.toFixed(1)), sur: soldierOf(e)?.surrendered, fate: soldierOf(e)?.fate, mode: e.mode, air: e.airborne, downed: e.downed, carried: e.carried, beh: e.behaviour?.name, task: soldierOf(e)?.task, stage: soldierOf(e)?.stage, dying: e.dying, health: e.health, ground: e.groundY, vs: e.verticalSpeed })),
      phase: waves.phase, allIn: ot.allIn, hostile: outpost.hostile, prisoners: outpost.prisoners, queued: manager.queued,
    };
  }

  mkdirSync('tools/out/ot-1b', { recursive: true });
  const out: Line[] = [];

  if (scenario === 'retire') {
    // Round 10, every answer and trick fielded, everything laid that can be laid between waves.
    const c = outpost.commander;
    waves.jumpTo(10);
    step();
    // Everything but `noSurrender`, so his ordered false surrender is what turned surrender off, and the handover turns it back on.
    for (const a of ADAPTATIONS) if (a.id !== 'noSurrender') c.adopt(a.id);
    const surrenderBefore = outpost.doctrine.surrender;
    for (const t of TRICKS) (c as any).tricks.add(t.id);
    c.traps.layout(3);
    c.barricades.drop(2);
    c.mortars.chooseSite();
    for (let i = 0; i < 120; i++) step();
    const before = retiredLeft(c);
    for (const e of [...manager.alive]) manager.applyDamage(e, damage(e, 9999) as never);
    for (let i = 0; i < 60; i++) step();
    waves.enterOvertime();
    const after = retiredLeft(c);
    const line = { scenario, before, after, surrenderBefore, surrender: outpost.doctrine.surrender, radioSilence: outpost.doctrine.radioSilence };
    console.log(JSON.stringify(line));
    out.push(line);
    const r11 = runRound(11);
    console.log(JSON.stringify({ ...r11, retiredSeenDuring11: retiredSeen }));
    out.push({ ...r11, retiredSeenDuring11: retiredSeen });
  } else {
    waves.enterOvertime();
    for (const n of rounds) {
      const line = runRound(n);
      console.log(JSON.stringify(line));
      out.push(line);
    }
  }
  writeFileSync(`tools/out/ot-1b/sim-${scenario}-${map}-${seed}.json`, JSON.stringify(out, null, 1));
  return out;
}

/** Piece 1B's finish line for one simulated round. */
function holds(r: Line): void {
  const at = `round ${r.round} seed ${r.seed} ${r.map}`;
  expect(r.entered, at).toBe(r.men);
  expect(r.unbound, at).toBe(0);
  expect(r.nanMen, at).toBe(0);
  expect(r.peakHostile, at).toBeLessThanOrEqual(r.atOnce);
  expect(r.peakAlive, at).toBeLessThanOrEqual(48);
  expect(r.cleared, at).toBe(true);
  expect(r.clearDelay, at).toBeLessThanOrEqual(10);
  expect(r.longestWait, at).toBeLessThanOrEqual(20);
  expect(r.commanderOrders, at).toBe(0);
  expect(r.queuedDrift, at).toBe(0);
  expect(r.lateBinds, at).toBe(0);
}

// Opt-in: any rounds, seeds and map, every round held to the finish line (a broken invariant fails the run).
it.skipIf(!process.env.OT_SIM)('overtime rounds in the headless sim (probe)', async () => {
  const rounds = (process.env.OT_ROUNDS ?? '11,14,20,26,30').split(',').map(Number);
  const scenario = process.env.OT_SCENARIO ?? 'rounds';
  const out = await simulate(rounds, Number(process.env.OT_SEED ?? 7), process.env.OT_MAP ?? 'killhouse', scenario, Number(process.env.OT_ROUND_CAP ?? 900));
  if (scenario === 'retire') {
    expect(Object.keys(out[0]!.before).length).toBeGreaterThan(20);
    expect(out[0]!.after).toEqual({});
    expect(out[0]!.surrender).toBe(true);
    expect(out[1]!.retiredSeenDuring11).toEqual({});
    holds(out[1]!);
  } else for (const r of out) holds(r);
});

// Always on: one forced round on the real Kill House, held to piece 1B's finish line (a few seconds).
it.skipIf(!!process.env.OT_SIM)('a forced round 26 brings its men by gate, rope and canopy, under the caps, and clears', async () => {
  const [r] = await simulate([26], 7, 'killhouse', 'rounds', 600, true);
  holds(r!);
  expect(r!.ways.rope).toBeGreaterThan(0);
  expect(r!.ways.parachute).toBeGreaterThan(0);
  // Stage 2's hooks: held 3 s, every squad and man reported, a leader and a radio man in every regular squad, rope on the asked mark.
  const h = r!.hooks;
  expect(h.firstOut).toBeGreaterThanOrEqual(3);
  expect(h.squads).toBe(r!.squads);
  expect(h.men).toBe(r!.men);
  expect(h.leaders).toBe(r!.squads);
  expect(h.radios).toBeGreaterThanOrEqual(r!.squads - 1);
  expect(h.placed).toBeGreaterThan(0);
}, 120000);
