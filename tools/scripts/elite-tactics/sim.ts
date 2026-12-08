/**
 * Elite tactics measured headless: the real map, Rapier, nav, EnemyManager and Outpost in Overtime, Elite teams deployed,
 * and a scripted, untouchable player (adapted from tools/scripts/tactics/runner.ts). Run through
 * `npx vitest run tools/scripts/elite-tactics-sim.test.ts` (OP2_ELITE_SIM=full for the long numbers).
 */
import * as THREE from 'three';
import type { EliteTeamId } from '../../../src/enemies/outpost/elite/plan';
import type { Soldier } from '../../../src/enemies/outpost/soldier';

export type SimMap = 'killhouse' | 'office';
/**
 * `open` stands in a yard while teams walk in; `kite` backs off and circles; `room` holds an indoor room; `upstairs` holds
 * a first-floor room, so they have to come up the stairs; `flee` shows himself, then runs off out of sight.
 */
export type Scenario = 'open' | 'kite' | 'room' | 'upstairs' | 'flee';

export interface SimOptions {
  map: SimMap;
  scenario: Scenario;
  seed: number;
  seconds: number;
  teams: readonly EliteTeamId[];
  /** Adaptations switched on from the start. */
  adapt?: readonly string[];
  /** Called each frame with the world, for a test's own probes. */
  each?: (sim: SimHandle, t: number) => void;
}

export interface SimHandle {
  ctx: any;
  outpost: any;
  manager: any;
  player: any;
  tac: any;
  habits: any;
  rounds: { origin: THREE.Vector3; vel: THREE.Vector3; source: string; shooter: unknown; kind: string; at: number }[];
}

export interface SimResult {
  map: SimMap;
  scenario: Scenario;
  seed: number;
  /** Samples of a shotgunner behind a living shield beyond 10 m, and those inside 2.5 m behind it. */
  shelterSamples: number;
  shelterGood: number;
  shelterDist: number;
  /** The same, leaving out the 3 s after a fan, while they run back to their places. */
  settledSamples: number;
  settledGood: number;
  /** Closings (the shield first inside 10 m with the player seen) and those where a shotgun got out to a side. */
  contacts: number;
  fanned: number;
  /** Enemy rounds fired, and those whose line passed through a friend short of the player. */
  rounds: number;
  friendly: number;
  /** Men who wanted to move and did not for 4 s. */
  stuck: number;
  /** Worst share of the non-sheltered men walking within 2 m behind another (a conga line), sampled. */
  conga: number;
  entries: number;
  inRoom: number;
  thinkMs: number;
  /** 99th percentile of a frame's cost (module and formation behaviour), and the worst frame. */
  p99Ms: number;
  maxThinkMs: number;
  elites: number;
  stats: Record<string, number>;
  nan: number;
}

const FIXED_DT = 1 / 60;

function installHeadlessDom(map: string): void {
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.location = { search: `?contract=outpost&map=${map}` };
  if (!globals.document) {
    const gradient = { addColorStop() {} };
    const paint: unknown = new Proxy({}, {
      get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : String(key).endsWith('Gradient') ? () => gradient : () => undefined),
      set: () => true,
    });
    globals.document = { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) };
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
    posture: 'stand', onFootstep: null, setLocomotion() {}, play: () => 0, flinch() {}, update() {}, disarm() {}, rearm() {},
    setPosture(p: string) { this.posture = p; },
  };
  return {
    archetype: id, rig: { height: 1.85, bones: [] }, root, bones, mesh: root, anim, severed: new Set(), props: [], muzzle,
    hideLimb() {}, addWound() {}, setBloodiness() {}, hitFlash() {}, attachProp() {}, setBurn() {}, setFrost() {}, setLod() {},
    release() { root.removeFromParent(); }, fracture() { return true; }, isFractured() { return false; },
  };
}

export async function runEliteSim(opts: SimOptions): Promise<SimResult> {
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
  const { CG } = await import('../../../src/core/contracts');
  const { setSquadCap } = await import('../../../src/enemies/outpost/squad');
  const { resetAirRadio } = await import('../../../src/enemies/outpost/chatter/airRadio');
  const { tacticsOf } = await import('../../../src/enemies/outpost/elite/tactics');
  const { ELITE_TEAMS } = await import('../../../src/enemies/outpost/elite/plan');

  Math.random = mulberry32((opts.seed ^ 0x9e3779b9) >>> 0);
  setSquadCap(8);
  resetAirRadio();
  const game = await createHeadlessGame(() => {});
  const ctx = game.ctx as unknown as Record<string, any>;
  ctx.render.scene = new THREE.Scene();
  ctx.render.materials = { patch: (m: unknown) => m };
  ctx.render.decals = noop('decals');
  ctx.characters = { spawn: fakeCharacter };
  ctx.hud = noop('hud');
  const prog = noop('progression') as Record<string, unknown>;
  ctx.progression = new Proxy(prog, { get: (t, k) => (k === 'driveables' || k === 'frame' ? undefined : t[k as string]) });
  const weapons = noop('weapons') as Record<string, unknown>;
  ctx.weapons = new Proxy(weapons, { get: (t, k) => (k === 'current' ? 'harrow' : k === 'fitted' ? new Set() : t[k as string]) });
  ctx.campaign = noop('campaign');
  const player = game.player;
  const rounds: SimHandle['rounds'] = [];
  const pending: { at: THREE.Vector3; vel: THREE.Vector3; fuse: number; source: string }[] = [];
  let now = 0;
  const playerFrags: { position: THREE.Vector3; fuse: number; speed: number }[] = [];
  ctx.combat = {
    spawnProjectile(p: any) {
      if (p.kind === 'grenade') {
        pending.push({ at: p.origin.clone(), vel: p.velocity.clone(), fuse: Number(p.fuse ?? 1.5), source: String(p.source) });
        return;
      }
      rounds.push({ origin: p.origin.clone(), vel: p.velocity.clone(), source: String(p.source), shooter: p.shooter, kind: String(p.kind), at: now });
    },
    enemyMuzzle() {},
    explode() {},
    fireRay(from: THREE.Vector3, dir: THREE.Vector3, spec: any) {
      rounds.push({ origin: from.clone(), vel: dir.clone(), source: String(spec.source), shooter: spec.shooter, kind: 'ray', at: now });
      return null;
    },
    listPlayerGrenades(out: { position: THREE.Vector3; fuse: number; speed: number }[]) {
      let n = 0;
      for (const f of playerFrags) {
        if (n >= out.length) break;
        out[n]!.position.copy(f.position);
        out[n]!.fuse = f.fuse;
        out[n]!.speed = f.speed;
        n++;
      }
      return n;
    },
    takePlayerGrenade(at: THREE.Vector3, reach: number) {
      for (let i = 0; i < playerFrags.length; i++) {
        if (playerFrags[i]!.position.distanceTo(at) <= reach) {
          const fuse = playerFrags[i]!.fuse;
          playerFrags.splice(i, 1);
          return fuse;
        }
      }
      return -1;
    },
    playerFrags,
  };

  try {
    const world = new World(game.ctx);
    ctx.world = world;
    await world.build();
    ctx.physics.flushQueries?.();
    const manager = new EnemyManager(game.ctx);
    ctx.enemies = manager;
    const outpost = manager.outpost!;
    ctx.waves = outpost.waves;
    manager.init(game.ctx);
    manager.reset();
    outpost.waves.enterOvertime();
    (outpost.waves as any).wave = 12;
    Math.random = mulberry32(opts.seed);
    player.modifiers.invulnerable = true;
    const debug = tacticsOf(outpost.elite)!;

    const nav = world.nav as any;
    const rng = mulberry32((opts.seed * 7919) >>> 0);
    const nodes: THREE.Vector3[] = [];
    for (let i = 0; i < nav.nodeCount; i += 3) {
      if (Math.abs(nav.py[i]) < 0.3 && nav.clearance[i] >= 2) nodes.push(new THREE.Vector3(nav.px[i], nav.py[i], nav.pz[i]));
    }
    const hit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete' as const, collider: null };
    const from = new THREE.Vector3(), dir = new THREE.Vector3();
    const clear = (a: THREE.Vector3, b: THREE.Vector3): boolean => {
      from.set(a.x, a.y + 1.4, a.z);
      dir.set(b.x - a.x, b.y - a.y, b.z - a.z);
      const d = dir.length();
      dir.divideScalar(d);
      return !ctx.physics.raycastInto(from, dir, d, CG.World, hit);
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)]!;
    const outdoorAt = (p: THREE.Vector3): boolean => outpost.platoon.graph.roomAt(p)?.isIndoorRoom !== true;

    // Where he stands, and where each team comes from: clear lines for the open fight, an indoor room for the room one.
    let home: THREE.Vector3 | null = null;
    const spawns: THREE.Vector3[] = [];
    const { Route } = await import('../../../src/enemies/outpost/routes');
    const probe = new Route();
    const up = opts.scenario === 'upstairs';
    if (opts.scenario === 'room' || up) {
      const rooms = outpost.platoon.graph.rooms.filter((r: any) => r.isIndoorRoom && r.exits.length >= 2 && (up ? r.bounds.min.y > 3.5 : r.bounds.min.y < 1) && (r.bounds.max.x - r.bounds.min.x) * (r.bounds.max.z - r.bounds.min.z) >= 60);
      const room = pick<any>(rooms);
      const c = room.center.clone();
      c.y = up ? room.bounds.min.y + 0.1 : 0.2;
      if (nav.nearest(c, 6, c) && (!up || c.y > 3.5)) home = c;
      for (let tries = 0; tries < 4000 && spawns.length < opts.teams.length; tries++) {
        const s = pick(nodes);
        const d = s.distanceTo(home!);
        if (d < 16 || d > (up ? 45 : 30) || !outdoorAt(s)) continue;
        if (!outpost.routes.find(s, home!, probe, null)) continue;
        spawns.push(s);
      }
    } else {
      for (let tries = 0; tries < 20000 && (!home || spawns.length < opts.teams.length); tries++) {
        const p: THREE.Vector3 = home ?? pick(nodes);
        if (!outdoorAt(p)) continue;
        const s = pick(nodes);
        const d = s.distanceTo(p);
        if (d < 22 || d > 34 || !clear(s, p) || !outdoorAt(s)) continue;
        if (!home) home = p;
        if (spawns.every(o => o.distanceTo(s) > 6)) spawns.push(s);
        if (tries > 4000 && spawns.length === 0) home = null;
      }
    }
    if (!home || spawns.length === 0) throw new Error(`no ground for ${opts.scenario} on ${opts.map} seed ${opts.seed}`);
    player.teleport(home, Math.atan2(-(spawns[0]!.x - home.x), -(spawns[0]!.z - home.z)));

    for (let i = 0; i < opts.teams.length; i++) {
      const at = spawns[i % spawns.length]!;
      const places: THREE.Vector3[] = [];
      for (let k = 0; k < ELITE_TEAMS[opts.teams[i]!].members.length; k++) {
        const p = at.clone().add(new THREE.Vector3((k % 3) - 1, 0, Math.floor(k / 3) - 0.5).multiplyScalar(1.1));
        if (!nav.nearest(p, 3, p)) p.copy(at);
        places.push(p);
      }
      outpost.elite.deploy(opts.teams[i]!, places);
      const team = outpost.elite.teams[outpost.elite.teams.length - 1];
      team.squad.adopt(home, ctx.time.elapsed);
    }
    for (const id of opts.adapt ?? []) outpost.elite.adapt(id as never, true);

    // Cost of the module: its update, and the formation behaviour's think and frame.
    let spent = 0, worst = 0, frameSpent = 0;
    const costs: number[] = [];
    const module = outpost.elite.modules[1] as any;
    const update = module.update.bind(module);
    module.update = (dt: number, t: number) => {
      const a = performance.now();
      update(dt, t);
      frameSpent += performance.now() - a;
    };
    for (const b of module.behaviours) {
      for (const key of ['think', 'frame'] as const) {
        const f = b[key]?.bind(b);
        if (!f) continue;
        b[key] = (...args: unknown[]) => {
          const a = performance.now();
          (f as (...x: unknown[]) => void)(...args);
          frameSpent += performance.now() - a;
        };
      }
    }

    const handle: SimHandle = { ctx, outpost, manager, player, tac: debug.tac, habits: debug.habits, rounds };
    const result: SimResult = {
      map: opts.map, scenario: opts.scenario, seed: opts.seed, shelterSamples: 0, shelterGood: 0, shelterDist: 0, settledSamples: 0, settledGood: 0, contacts: 0, fanned: 0,
      rounds: 0, friendly: 0, stuck: 0, conga: 0, entries: 0, inRoom: 0, thinkMs: 0, p99Ms: 0, maxThinkMs: 0, elites: outpost.elite.soldiers.length,
      stats: {}, nan: 0,
    };
    const route = new Route();
    let flee: THREE.Vector3 | null = null;
    let kiteFor = 0;
    const lastSeen = new Map<number, { at: number; pos: THREE.Vector3 }>();
    const contact = new Map<number, { open: boolean; at: number; done: boolean }>();
    const fannedAt = new Map<number, number>();
    const walk = (to: THREE.Vector3, speed: number, dt: number): void => {
      if (route.count === 0 || route.done) outpost.routes.find(player.position, to, route, null);
      if (route.count === 0) return;
      while (!route.done && Math.hypot(route.x[route.next]! - player.position.x, route.z[route.next]! - player.position.z) < 0.6) route.next++;
      if (route.done) return;
      const p = player.position.clone();
      const dx = route.x[route.next]! - p.x, dz = route.z[route.next]! - p.z;
      const d = Math.hypot(dx, dz) || 1;
      p.x += (dx / d) * speed * dt;
      p.z += (dz / d) * speed * dt;
      const g = nav.groundHeight(p.x, p.y + 1, p.z);
      if (!Number.isNaN(g)) p.y = g;
      player.teleport(p, Math.atan2(-dx, -dz));
    };

    const frames = Math.round(opts.seconds / FIXED_DT);
    let sampleAt = 0;
    for (let f = 0; f < frames; f++) {
      now = ctx.time.elapsed;
      // The player.
      if (opts.scenario === 'kite') {
        kiteFor -= FIXED_DT;
        if (!flee || kiteFor <= 0 || player.position.distanceTo(flee) < 1) {
          for (let tries = 0; tries < 200; tries++) {
            const n = pick(nodes);
            const d = n.distanceTo(player.position);
            if (d > 8 && d < 18 && outdoorAt(n)) { flee = n; break; }
          }
          route.clear();
          kiteFor = 6;
        }
        if (flee) walk(flee, 4.2, FIXED_DT);
      } else if (opts.scenario === 'flee') {
        if (now > 7) {
          if (!flee) {
            for (let tries = 0; tries < 400; tries++) {
              const n = pick(nodes);
              const d = n.distanceTo(player.position);
              if (d > 22 && d < 40 && !clear(n, spawns[0]!)) { flee = n; break; }
            }
            route.clear();
          }
          if (flee && player.position.distanceTo(flee) > 1.2) walk(flee, 6.5, FIXED_DT);
        }
      }
      game.frame(FIXED_DT);
      world.update();
      frameSpent = 0;
      manager.update();
      spent += frameSpent;
      if (f > 30) {
        costs.push(frameSpent);
        if (frameSpent > worst) worst = frameSpent;
      }
      // Enemy grenades fall, then go off (a flash too).
      for (let i = pending.length - 1; i >= 0; i--) {
        const g = pending[i]!;
        g.fuse -= FIXED_DT;
        g.vel.y -= 22 * FIXED_DT;
        const next = g.at.clone().addScaledVector(g.vel, FIXED_DT);
        if (next.y < 0.1) { next.y = 0.1; g.vel.set(0, 0, 0); }
        g.at.copy(next);
        if (g.fuse <= 0) pending.splice(i, 1);
      }
      for (const fr of playerFrags) fr.fuse -= FIXED_DT;
      for (let i = playerFrags.length - 1; i >= 0; i--) if (playerFrags[i]!.fuse <= 0) playerFrags.splice(i, 1);
      opts.each?.(handle, now);

      // Friendly hits: any round whose line passes within a body of another man before it reaches him.
      while (rounds.length > result.rounds) {
        const r = rounds[result.rounds]!;
        result.rounds++;
        const v = r.vel.clone().normalize();
        const reach = Math.min(40, r.origin.distanceTo(player.position));
        for (const s of outpost.soldiers) {
          if (s.e === r.shooter || !s.e.alive) continue;
          const c = s.e.position.clone();
          c.y += 1.1;
          const to = c.sub(r.origin);
          const along = to.dot(v);
          if (along < 0.4 || along > reach - 0.5) continue;
          const off = to.addScaledVector(v, -along);
          if (Math.hypot(off.x, off.z) < 0.4 && Math.abs(off.y) < 0.85) {
            result.friendly++;
            break;
          }
        }
      }

      for (const e of manager.alive) if (!Number.isFinite(e.position.x + e.position.y + e.position.z)) result.nan++;

      if (now < sampleAt) continue;
      sampleAt = now + 0.1;
      const settled = now > 5;
      for (const team of outpost.elite.teams) {
        const b = debug.tac.brains.get(team.serial);
        if (!b || !b.anchor) continue;
        const bearer: Soldier | undefined = team.members.find((s: Soldier) => s.elite!.id === 'elite_riot' && s.fighting && s.e.shield);
        if (bearer) {
          const bp = bearer.e.position;
          const dist = Math.hypot(player.position.x - bp.x, player.position.z - bp.z);
          const ux = (player.position.x - bp.x) / (dist || 1), uz = (player.position.z - bp.z) / (dist || 1);
          const guns = team.members.filter((s: Soldier) => s.elite!.id === 'elite_gunner' && s.fighting);
          if (b.phase === 'fan') fannedAt.set(team.serial, now);
          if (settled && dist > 10 && b.phase !== 'fan' && b.phase !== 'scatter' && b.phase !== 'hide') {
            const back = now - (fannedAt.get(team.serial) ?? -99) < 3;
            for (const g of guns) {
              const gx = g.e.position.x - bp.x, gz = g.e.position.z - bp.z;
              const d = Math.hypot(gx, gz);
              const front = (gx * ux + gz * uz) / (d || 1);
              result.shelterSamples++;
              result.shelterDist += d;
              // Behind: not on the player's side of him.
              if (d <= 2.6 && front < 0.2) result.shelterGood++;
              if (!back) {
                result.settledSamples++;
                if (d <= 2.6 && front < 0.2) result.settledGood++;
              }
            }
          }
          let c = contact.get(team.serial);
          if (!c) contact.set(team.serial, c = { open: false, at: 0, done: false });
          if (dist > 13) c.open = false;
          // A contact is the shield first inside 10 m with him in sight, not while they are still stacked on a door.
          if (!c.open && dist <= 10 && b.seeing && guns.length > 0 && b.phase !== 'stack' && b.phase !== 'throw') {
            c.open = true;
            c.done = false;
            c.at = now;
            result.contacts++;
          }
          if (c.open && !c.done && now - c.at < 4) {
            const out = guns.some((g: Soldier) => {
              const gx = g.e.position.x - bp.x, gz = g.e.position.z - bp.z;
              return Math.abs(gx * -uz + gz * ux) >= 2.2;
            });
            if (out) {
              c.done = true;
              result.fanned++;
            }
          }
        }
        // Stuck: wants to be somewhere else and has not moved in 4 s.
        for (const s of team.members as Soldier[]) {
          const t = s.elite!.tactics;
          if (!s.fighting || !t.hasGoal || s.e.position.distanceTo(t.goal) < 2.5 || s.e.attack) {
            lastSeen.delete(s.e.uid);
            continue;
          }
          const seen = lastSeen.get(s.e.uid);
          if (!seen) lastSeen.set(s.e.uid, { at: now, pos: s.e.position.clone() });
          else if (s.e.position.distanceTo(seen.pos) > 0.8) { seen.at = now; seen.pos.copy(s.e.position); }
          else if (now - seen.at > 4) {
            result.stuck++;
            lastSeen.delete(s.e.uid);
          }
        }
        // Conga: men not tucked behind a shield walking right in another's footsteps.
        const walkers = (team.members as Soldier[]).filter(s => s.fighting && s.elite!.tactics.kind !== 'shelter' && Math.hypot(s.e.velocity.x, s.e.velocity.z) > 1.5);
        if (walkers.length >= 3) {
          let following = 0;
          for (const s of walkers) {
            const v = s.e.velocity;
            const l = Math.hypot(v.x, v.z);
            if (walkers.some(m => m !== s && m.e.position.distanceTo(s.e.position) < 2.2 &&
              ((m.e.position.x - s.e.position.x) * v.x + (m.e.position.z - s.e.position.z) * v.z) / l > 0.9 &&
              (m.e.velocity.x * v.x + m.e.velocity.z * v.z) / (l * (Math.hypot(m.e.velocity.x, m.e.velocity.z) || 1)) > 0.85)) following++;
          }
          result.conga = Math.max(result.conga, following / walkers.length);
        }
      }
      if ((opts.scenario === 'room' || opts.scenario === 'upstairs') && now > 8) {
        const room = outpost.platoon.graph.roomAt(player.position);
        if (room && outpost.elite.soldiers.some((s: Soldier) => room.bounds.containsPoint(s.e.position))) result.inRoom = 1;
      }
    }
    result.thinkMs = spent / frames;
    result.maxThinkMs = worst;
    costs.sort((a, b) => a - b);
    result.p99Ms = costs[Math.floor(costs.length * 0.99)] ?? 0;
    result.stats = { ...debug.tac.stats };
    result.entries = debug.tac.stats.entries;
    return result;
  } finally {
    Math.random = origRandom;
    try {
      ctx.physics?.world?.free?.();
    } catch {
      // Rapier may already be gone.
    }
  }
}

export function line(r: SimResult): string {
  const pct = (a: number, b: number) => (b === 0 ? '-' : `${Math.round((a / b) * 100)}%`);
  return `${r.map.padEnd(9)} ${r.scenario.padEnd(5)} s${r.seed} men ${r.elites} | shelter ${pct(r.shelterGood, r.shelterSamples)} settled ${pct(r.settledGood, r.settledSamples)} (${r.shelterSamples}, avg ${(r.shelterDist / Math.max(1, r.shelterSamples)).toFixed(2)} m)`
    + ` | fan ${r.fanned}/${r.contacts} | rounds ${r.rounds} friendly ${r.friendly} | stuck ${r.stuck} deadlock ${r.stats.deadlocks} | conga ${r.conga.toFixed(2)}`
    + ` | think ${r.thinkMs.toFixed(3)} ms (p99 ${r.p99Ms.toFixed(2)}, max ${r.maxThinkMs.toFixed(2)}) | entries ${r.entries} inRoom ${r.inRoom} | nan ${r.nan}`;
}
