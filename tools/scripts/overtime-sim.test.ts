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
import { it } from 'vitest';

const rounds = (process.env.OT_ROUNDS ?? '11,14,20,26,30').split(',').map(Number);
const seed = Number(process.env.OT_SEED ?? 7);
const map = process.env.OT_MAP ?? 'killhouse';
const scenario = process.env.OT_SCENARIO ?? 'rounds';
const ROUND_CAP = Number(process.env.OT_ROUND_CAP ?? 420);

it.skipIf(!process.env.OT_SIM)('overtime rounds in the headless sim', async () => {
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
  ctx.progression = noop('progression');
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

  if (process.env.OT_TRAP) ctx.events.on('enemy:spawned', (ev: any) => {
    const p = ev.enemy.position;
    let x = p.x;
    if (Object.getOwnPropertyDescriptor(p, 'x')?.get) return;
    Object.defineProperty(p, 'x', { configurable: true, get: () => x, set: (v: number) => { if (Number.isNaN(v) && !Number.isNaN(x)) { console.error('NaN set', new Error().stack?.split('\n').slice(1, 9).join('\n')); } x = v; } });
  });
  let lastKill = 0;
  ctx.events.on('enemy:killed', () => { lastKill = ctx.time.elapsed; });
  let clearedAt = -1;
  ctx.events.on('wave:clear', () => { clearedAt = ctx.time.elapsed; });
  const arrivals: { way: string; men: number }[] = [];
  ctx.events.on('overtime:arrival', (e: { way: string; men: number }) => arrivals.push({ way: e.way, men: e.men }));
  const retiredSeen: Record<string, number> = {};

  function step(): void {
    // The bot holds its spot, as outpost-sim's stations do: a shoved stand-in player's speed goes NaN, and men touching it follow.
    player.teleport(centre, 0);
    ctx.time.tick(dt);
    player.update();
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
    if (Math.random() < 0.9) manager.applyDamage(best, damage(best, best.health + 1) as never);
  }

  function runRound(n: number): Record<string, unknown> {
    const ot = waves.overtimeLoop;
    waves.jumpTo(n);
    clearedAt = -1;
    arrivals.length = 0;
    lastKill = ctx.time.elapsed;
    const start = ctx.time.elapsed;
    // Drills: per squad, when it first had contact, and whether a drill was running within 3 s of it.
    const contact = new Map<any, { at: number; drilled: boolean; size: number }>();
    let lastHostileZeroAt = -1;
    let maxFighting = 0;
    const nanSeen = new Set<number>();
    const nanMen = new Set<number>();
    let frames = 0;
    while (ctx.time.elapsed - start < ROUND_CAP) {
      step();
      frames++;
      bot();
      const now = ctx.time.elapsed;
      maxFighting = Math.max(maxFighting, outpost.hostile);
    for (const e of manager.alive as any[]) if (Number.isNaN(e.position.x)) nanMen.add(e.uid);
    if (process.env.OT_DEBUG) for (const e of manager.alive as any[]) if (Number.isNaN(e.position.x) && !nanSeen.has(e.uid)) { nanSeen.add(e.uid); console.error('NaN', now.toFixed(2), e.id, e.uid, e.mode, e.behaviour?.name, soldierOf(e)?.task, soldierOf(e)?.stage, e.velocity.toArray(), e.groundY); }
      if (waves.wave === n && waves.phase !== 'intermission' && ot.allIn && outpost.hostile === 0 && lastHostileZeroAt < 0) lastHostileZeroAt = now;
      if (outpost.hostile > 0) lastHostileZeroAt = -1;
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
      clearDelay: clearedAt >= 0 && lastHostileZeroAt >= 0 ? +(clearedAt - lastHostileZeroAt).toFixed(2) : null,
      longestWait: +s.longestWait.toFixed(2), fallbacks: s.fallbacks,
      squads: arrivals.length, ways: shares, wantShares: r.shares,
      bigSquads: big.length, bigDrilled: big.filter(c => c.drilled).length,
      item9: s.item9Rolled, nanMen: nanMen.size,
      left: clearedAt >= 0 ? [] : manager.alive.map((e: any) => ({ id: e.id, pinned: e.pinned, hp: Math.round(e.health), at: e.position.toArray().map((v: number) => +v.toFixed(1)), sur: soldierOf(e)?.surrendered, fate: soldierOf(e)?.fate, mode: e.mode })),
      phase: waves.phase, allIn: ot.allIn, hostile: outpost.hostile, prisoners: outpost.prisoners, queued: manager.queued,
    };
  }

  mkdirSync('tools/out/ot-1b', { recursive: true });
  const out: unknown[] = [];

  if (scenario === 'retire') {
    // Round 10, every answer and trick fielded, everything laid that can be laid between waves.
    const c = outpost.commander;
    waves.jumpTo(10);
    step();
    for (const a of ADAPTATIONS) c.adopt(a.id);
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
    const line = { scenario, before, after, surrender: outpost.doctrine.surrender, radioSilence: outpost.doctrine.radioSilence };
    console.log(JSON.stringify(line));
    out.push(line);
    const r11 = runRound(11);
    console.log(JSON.stringify({ ...r11, retiredSeenDuring11: retiredSeen }));
    out.push({ ...r11, retiredSeenDuring11: retiredSeen });
  } else {
    if (!process.env.OT_PLAIN) waves.enterOvertime();
    for (const n of rounds) {
      const line = runRound(n);
      console.log(JSON.stringify(line));
      out.push(line);
    }
  }
  writeFileSync(`tools/out/ot-1b/sim-${scenario}-${map}-${seed}.json`, JSON.stringify(out, null, 1));

});
