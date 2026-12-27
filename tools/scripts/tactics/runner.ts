/**
 * Deterministic headless simulation runner for the Stage 2A Tactics Measuring Kit.
 *
 * Uses the real `World`, `Player`, `EnemyManager`, `Outpost`, Rapier physics, nav graph, and real
 * projectile/ray ballistics (adapted from `tools/scripts/human-bench.ts` and `overtime-sim.test.ts`).
 * Two calls to `runTacticsSim` with identical options produce bit-for-bit identical metrics.
 */
import * as THREE from 'three';
import type { TacticsRunOptions, TacticsRunResult } from './types';

const PLAYER_RADIUS = 0.45;
const WHIZZ_RADIUS = 3.0;
const MAX_HEALTH = 100;
const REGEN = 5;
const REGEN_DELAY = 3;
const FIXED_DT = 1 / 60;

interface SimRound {
  origin: THREE.Vector3;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  damage: number;
  source: string;
  left: number;
  whizzed: boolean;
  gravity: number;
  fuse: number;
  explosion: { radius: number; damage: number; kind: string; team?: string; source?: string } | null;
  kind: string;
}

function installHeadlessDom(map: string): void {
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.location = { search: `?contract=outpost&map=${map}` };
  if (!globals.document) {
    const gradient = { addColorStop() {} };
    const paint: unknown = new Proxy(
      {},
      {
        get: (_, key) =>
          key === 'measureText'
            ? () => ({ width: 100 })
            : String(key).endsWith('Gradient')
              ? () => gradient
              : () => undefined,
        set: () => true,
      },
    );
    globals.document = {
      createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }),
    };
  }
}

function fakeCharacter(id: string): unknown {
  const root = new THREE.Group();
  const bones = Array.from({ length: 17 }, () => new THREE.Bone());
  for (const b of bones) root.add(b);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0.2, 1.42, 0.55);
  root.add(muzzle);
  const anim = {
    posture: 'stand',
    onFootstep: null,
    setLocomotion() {},
    play: () => 0,
    flinch() {},
    update() {},
    disarm() {},
    rearm() {},
    setPosture(p: string) {
      this.posture = p;
    },
  };
  return {
    archetype: id,
    rig: { height: 1.85, bones: [] },
    root,
    bones,
    mesh: root,
    anim,
    severed: new Set(),
    props: [],
    muzzle,
    hideLimb() {},
    addWound() {},
    setBloodiness() {},
    hitFlash() {},
    attachProp() {},
    setBurn() {},
    setFrost() {},
    setLod() {},
    release() {
      root.removeFromParent();
    },
    fracture() {
      return true;
    },
    isFractured() {
      return false;
    },
  };
}

/**
 * Detects whether the immediate caller of `Math.random()` is Three.js's internal `generateUUID()`.
 *
 * Three.js lazily caches shared `BufferGeometry` / `Material` / `Texture` instances (such as
 * `Sprite`'s shared geometry and `armor.ts` plate geometry) on the first run in a process, and
 * each construction invokes `generateUUID()` (4 `Math.random()` draws). Routing `generateUUID()`
 * onto its own PRNG keeps the gameplay PRNG stream bit-for-bit identical across both fresh
 * processes and consecutive in-process runs without modifying engine source files.
 */
function isThreeUuidCall(): boolean {
  const errCtor = Error as unknown as {
    prepareStackTrace?: (err: Error, callsites: { getFunctionName?: () => string | null }[]) => unknown;
    stackTraceLimit?: number;
    captureStackTrace?: (target: object, ctor?: unknown) => void;
  };
  if (typeof errCtor.captureStackTrace !== 'function') return false;
  const prevPrepare = errCtor.prepareStackTrace;
  const prevLimit = errCtor.stackTraceLimit;
  const holder: { stack?: unknown } = {};
  try {
    errCtor.stackTraceLimit = 2;
    errCtor.prepareStackTrace = (_err, callsites) => callsites[1]?.getFunctionName?.() === 'generateUUID';
    errCtor.captureStackTrace(holder, isThreeUuidCall);
    return holder.stack === true;
  } finally {
    errCtor.prepareStackTrace = prevPrepare;
    errCtor.stackTraceLimit = prevLimit;
  }
}

function makeIsolatedRandom(simRng: () => number, uuidRng: () => number): () => number {
  return () => (isThreeUuidCall() ? uuidRng() : simRng());
}

/**
 * Executes a single deterministic headless simulation run for `(map, round, bot, seed, duration)`.
 */
export async function runTacticsSim(opts: TacticsRunOptions): Promise<TacticsRunResult> {
  installHeadlessDom(opts.map);

  const origRandom = Math.random;
  const { mulberry32 } = await import('../../../src/core/math');

  const { ACTIVE, pickContract } = await import('../../../src/contracts/select');
  const picked = pickContract('outpost', opts.map);
  ACTIVE.def = picked.def;
  ACTIVE.map = picked.map;
  ACTIVE.ranked = picked.ranked;

  const { createHeadlessGame } = await import('../../../src/player/testkit/headless');
  const { World } = await import('../../../src/world/World');
  const { EnemyManager } = await import('../../../src/enemies/EnemyManager');
  const { noop } = await import('../../../src/core/stubs');
  const { EXPLOSIONS } = await import('../../../src/weapons/data');
  const { CG } = await import('../../../src/core/contracts');
  const { MAX_SQUAD } = await import('../../../src/enemies/outpost/doctrine');
  const { setSquadCap } = await import('../../../src/enemies/outpost/squad');
  const { resetAirRadio } = await import('../../../src/enemies/outpost/chatter/airRadio');
  const { FIRST_OT_ROUND } = await import('../../../src/enemies/outpost/overtime/plan');

  const { uniqueDoors } = await import('./world');
  const { ScriptedBot, BOT_WEAPON } = await import('./bots');
  const { TacticsCollector } = await import('./metrics');

  // Seed world build separately; we re-seed the exact simulation PRNG right after `manager.init()`
  // so lazy first-load texture/material caches never shift the combat RNG stream across runs.
  Math.random = makeIsolatedRandom(
    mulberry32((opts.seed ^ 0x9e3779b9) >>> 0),
    mulberry32((opts.seed ^ 0x85ebca6b) >>> 0),
  );

  // Reset module-level state that could leak across runs in the same process.
  setSquadCap(MAX_SQUAD);
  resetAirRadio();

  const game = await createHeadlessGame(() => {});
  const ctx = game.ctx as unknown as Record<string, any>;
  ctx.render.scene = new THREE.Scene();
  ctx.render.materials = { patch: (m: unknown) => m, world: () => new THREE.MeshBasicMaterial() };
  ctx.render.decals = noop('decals');
  ctx.characters = { spawn: fakeCharacter };
  ctx.hud = noop('hud');
  // Ensure `driveables` and `frame` read as undefined so soldiers never read NaN vehicle velocity.
  const prog = noop('progression') as Record<string, unknown>;
  ctx.progression = new Proxy(prog, {
    get: (t, k) => (k === 'driveables' || k === 'frame' || k === 'frameOccupied' ? undefined : t[k as string]),
  });
  const baseWeapons = noop('weapons') as Record<string, unknown>;
  const weaponState = {
    current: BOT_WEAPON[opts.bot],
    fitted: new Set<string>(opts.bot === 'sword' ? ['swordEnergy'] : []),
  };
  ctx.weapons = new Proxy(baseWeapons, {
    get: (t, k) => {
      if (k === 'current') return weaponState.current;
      if (k === 'fitted') return weaponState.fitted;
      return t[k as string];
    },
  });
  ctx.campaign = noop('campaign');

  const player = game.player;
  const rounds: SimRound[] = [];
  const hit = {
    point: new THREE.Vector3(),
    normal: new THREE.Vector3(),
    distance: 0,
    surface: 'concrete',
    collider: null,
  };
  const dirTmp = new THREE.Vector3();
  const endTmp = new THREE.Vector3();

  let now = 0;
  let health = MAX_HEALTH;
  let lastHurt = -99;
  let collector: InstanceType<typeof TacticsCollector> | null = null;

  function capsuleDist(a: THREE.Vector3, b: THREE.Vector3): { d: number; at: number } {
    const top = player.eye;
    const p = player.position;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const ex = top.x - p.x;
    const ey = top.y - p.y;
    const ez = top.z - p.z;
    const rx = a.x - p.x;
    const ry = a.y - p.y;
    const rz = a.z - p.z;
    const A = dx * dx + dy * dy + dz * dz;
    const E = ex * ex + ey * ey + ez * ez;
    const F = ex * rx + ey * ry + ez * rz;
    const C = dx * rx + dy * ry + dz * rz;
    const B = dx * ex + dy * ey + dz * ez;
    const den = A * E - B * B;
    let s = den > 1e-9 ? Math.min(1, Math.max(0, (B * F - C * E) / den)) : 0;
    let t = E > 1e-9 ? (B * s + F) / E : 0;
    if (t < 0) {
      t = 0;
      s = A > 1e-9 ? Math.min(1, Math.max(0, -C / A)) : 0;
    } else if (t > 1) {
      t = 1;
      s = A > 1e-9 ? Math.min(1, Math.max(0, (B - C) / A)) : 0;
    }
    const qx = a.x + dx * s - (p.x + ex * t);
    const qy = a.y + dy * s - (p.y + ey * t);
    const qz = a.z + dz * s - (p.z + ez * t);
    return { d: Math.hypot(qx, qy, qz), at: s };
  }

  const hurt = (amount: number, source: string, from: THREE.Vector3): void => {
    health -= amount;
    lastHurt = now;
    collector?.recordPlayerDamage(amount, source, from, now);
    ctx.events.emit('player:damaged', { amount, from, type: 'bullet' });
    if (health <= 0) {
      collector?.recordPlayerDeath();
      health = MAX_HEALTH;
    }
  };

  function blast(
    center: THREE.Vector3,
    spec: { radius: number; damage: number; kind: string; team?: string; source?: string },
    source: string,
  ): void {
    if (spec.team === 'player') return;
    const def = (EXPLOSIONS as Record<string, { edgeDamage?: number; ignoresCover?: boolean }>)[spec.kind] ?? {
      edgeDamage: 0.3,
    };
    const near = player.position.clone().setY(Math.min(Math.max(center.y, player.position.y), player.eye.y));
    const d = near.distanceTo(center);
    if (d > spec.radius) return;
    dirTmp.subVectors(near, center);
    if (d > 0.05) {
      dirTmp.divideScalar(d);
      if (!def.ignoresCover && ctx.physics.raycastInto(center, dirTmp, d, CG.World, hit)) return;
    }
    const edge = def.edgeDamage ?? 0.3;
    const amount = spec.damage * (1 - (d / spec.radius) * (1 - edge));
    hurt(amount, source, center);
  }

  ctx.combat = {
    spawnProjectile(p: any) {
      const src = String(p.source ?? 'rifle');
      if (p.kind === 'grenade') {
        if (src !== 'smoke') {
          const fuse = Number(p.fuse ?? 1.4);
          const g = Number(p.gravity ?? -19);
          const estLand = p.origin
            .clone()
            .addScaledVector(p.velocity, Math.min(fuse, 1.3))
            .add(new THREE.Vector3(0, 0.5 * g * Math.min(fuse, 1.3) ** 2, 0));
          estLand.y = Math.max(0.2, estLand.y);
          collector?.recordEnemyGrenade(src === 'flashbang' ? 'flash' : 'frag', estLand, now);
        }
      } else {
        collector?.recordEnemyShot(p.origin, src, now);
      }
      rounds.push({
        origin: p.origin.clone(),
        pos: p.origin.clone(),
        vel: p.velocity.clone(),
        damage: Number(p.damage ?? 0),
        source: src,
        left: Number(p.fuse ?? p.lifetime ?? 2.5),
        whizzed: false,
        gravity: Number(p.gravity ?? 0),
        fuse: Number(p.fuse ?? 0),
        explosion: p.explosion ?? null,
        kind: String(p.kind ?? 'bullet'),
      });
    },
    enemyMuzzle() {},
    explode(at: THREE.Vector3, spec: any) {
      const src = String(spec.source ?? spec.kind ?? 'blast');
      if (src === 'flashbang' || src === 'frag' || src === 'grenade') {
        collector?.recordEnemyGrenade(src === 'flashbang' ? 'flash' : 'frag', at, now);
      }
      blast(at, spec, src);
    },
    fireRay(from: THREE.Vector3, dir: THREE.Vector3, spec: any) {
      const src = String(spec.source ?? 'rifle');
      collector?.recordEnemyShot(from, src, now);
      const max = Number(spec.maxDistance ?? 240);
      const wall = ctx.physics.raycastInto(from, dir, max, CG.World, hit);
      endTmp.copy(from).addScaledVector(dir, wall ? hit.distance : max);
      const c = capsuleDist(from, endTmp);
      if (c.d < PLAYER_RADIUS) {
        hurt(Number(spec.damage ?? 0), src, from);
      } else if (c.d < WHIZZ_RADIUS) {
        collector?.recordNearMiss(now);
      }
      return null;
    },
  };

  function flyRounds(dt: number): void {
    for (let i = rounds.length - 1; i >= 0; i--) {
      const r = rounds[i]!;
      r.left -= dt;
      r.vel.y += r.gravity * dt;
      const speed = r.vel.length();
      const step = speed * dt;
      if (speed > 1e-5) {
        dirTmp.copy(r.vel).divideScalar(speed);
      } else {
        dirTmp.set(0, -1, 0);
      }
      const isGrenade = r.kind === 'grenade';
      const wall = step > 1e-5 && ctx.physics.raycastInto(r.pos, dirTmp, step, CG.World, hit);
      endTmp.copy(r.pos).addScaledVector(dirTmp, wall ? hit.distance : step);
      const c = isGrenade ? null : capsuleDist(r.pos, endTmp);
      if (c && c.d < PLAYER_RADIUS) {
        if (r.explosion) blast(endTmp, r.explosion, r.source);
        else hurt(r.damage, r.source, r.origin);
        rounds.splice(i, 1);
        continue;
      }
      if (c && !r.whizzed && c.d < WHIZZ_RADIUS) {
        r.whizzed = true;
        collector?.recordNearMiss(now);
      }
      if (wall) {
        if (isGrenade) {
          r.pos.copy(hit.point).addScaledVector(hit.normal, 0.1);
          r.vel.multiplyScalar(0.25);
          r.vel.y = Math.abs(r.vel.y) * 0.3;
        } else {
          if (r.explosion) blast(hit.point.clone().addScaledVector(hit.normal, 0.2), r.explosion, r.source);
          rounds.splice(i, 1);
          continue;
        }
      } else {
        r.pos.copy(endTmp);
      }
      if (r.left <= 0) {
        if (r.explosion) {
          if (isGrenade && r.source !== 'smoke') {
            collector?.recordEnemyGrenade(r.source === 'flashbang' ? 'flash' : 'frag', r.pos, now);
          }
          blast(r.pos, r.explosion, r.source);
        }
        rounds.splice(i, 1);
      }
    }
  }

  try {
    const world = new World(game.ctx);
    ctx.world = world;
    await world.build();
    ctx.physics.flushQueries?.();

    const manager = new EnemyManager(game.ctx);
    ctx.enemies = manager;
    const outpost = manager.outpost!;
    const waves = outpost.waves;
    ctx.waves = waves;
    manager.init(game.ctx);

    // Deterministic combat PRNG starts cleanly here, after one-time map/material/sprite caches.
    Math.random = makeIsolatedRandom(
      mulberry32(opts.seed),
      mulberry32((opts.seed ^ 0xc2b2ae35) >>> 0),
    );

    const rawDoors =
      ((world as unknown as { spec?: { plan?: { doors?: readonly import('../../../src/enemies/outpost/squad').Door[] } } }).spec?.plan?.doors) ??
      outpost.doors;
    const doors = uniqueDoors(rawDoors);
    collector = new TacticsCollector({
      ctx: game.ctx,
      world,
      player,
      manager,
      outpost,
      bot: opts.bot,
      doors,
      duration: opts.duration,
      baselineSwordKpm: opts.baselineSwordKpm,
      baselineDamagePerManMin: opts.baselineDamagePerManMin,
      measureThinkMs: opts.measureThinkMs,
    });

    const bot = new ScriptedBot({
      ctx: game.ctx,
      world,
      player,
      manager,
      outpost,
      map: opts.map,
      bot: opts.bot,
      doors,
      isUnderPressure: t => collector!.isUnderPressure(t),
      onThroughThinHit: (_enemy, t) => collector!.recordThroughThinHit(t),
    });

    // Keep bot weapon state synced on `ctx.weapons`
    weaponState.current = bot.weaponState.current;
    weaponState.fitted = bot.weaponState.fitted;

    player.modifiers.invulnerable = true;
    bot.spawn();
    manager.reset();
    waves.start();
    if (opts.round >= FIRST_OT_ROUND) {
      waves.enterOvertime();
      waves.jumpTo(opts.round);
    } else if (opts.round > 1) {
      waves.jumpTo(opts.round);
    }

    const census = (globalThis as any).__census;
    census?.attach({ ctx, world, player, manager, outpost, waves, soldierOf: (await import('../../../src/enemies/outpost')).soldierOf });
    const totalFrames = Math.max(1, Math.round(opts.duration / FIXED_DT));
    const lastValidPlayer = player.position.clone();
    let emptyAfterCombatS = 0;
    let sawHostiles = false;

    for (let f = 0; f < totalFrames; f++) {
      now = ctx.time.elapsed;
      if (now - lastHurt >= REGEN_DELAY) {
        health = Math.min(MAX_HEALTH, health + REGEN * FIXED_DT);
      }

      bot.tick(FIXED_DT, now);
      game.frame(FIXED_DT);

      if (
        !Number.isFinite(player.position.x) ||
        !Number.isFinite(player.position.y) ||
        !Number.isFinite(player.position.z) ||
        !Number.isFinite(player.velocity.x)
      ) {
        collector.recordNanPlayer();
        player.velocity.set(0, 0, 0);
        player.teleport(lastValidPlayer, player.yaw);
      } else {
        lastValidPlayer.copy(player.position);
      }

      world.update();
      waves.update();
      manager.update();
      flyRounds(FIXED_DT);

      // Guard enemy NaN coordinates
      for (const e of manager.alive) {
        if (!Number.isFinite(e.position.x) || !Number.isFinite(e.position.y) || !Number.isFinite(e.position.z)) {
          collector.recordNanMan();
        }
      }

      collector.tick(FIXED_DT, ctx.time.elapsed);
      census?.tick(FIXED_DT, ctx.time.elapsed);
      if (census?.continuous) { if (waves.wave > census.lastRound || (waves.wave >= census.lastRound && waves.phase === 'intermission')) break; continue; }

      // End cleanly once all soldiers in this round have spawned and been neutralized (plus 2 s grace).
      const hostile = outpost.hostile;
      if (hostile > 0) sawHostiles = true;
      const otAllIn = opts.round < FIRST_OT_ROUND || waves.overtimeLoop.allIn;
      if (sawHostiles && hostile === 0 && manager.queued === 0 && otAllIn && ctx.time.elapsed > 12) {
        emptyAfterCombatS += FIXED_DT;
        if (emptyAfterCombatS >= 2.0) break;
      } else {
        emptyAfterCombatS = 0;
      }
    }

    const metrics = collector.finalize(ctx.time.elapsed);
    return {
      map: opts.map,
      round: opts.round,
      bot: opts.bot,
      seed: opts.seed,
      duration: opts.duration,
      metrics,
    };
  } finally {
    collector?.dispose();
    Math.random = origRandom;
    try {
      ctx.physics?.world?.free?.();
    } catch {
      // ignore rapier free errors on shutdown
    }
  }
}
