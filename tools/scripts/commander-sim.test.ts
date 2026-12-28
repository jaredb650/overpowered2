// The Commander's rounds on the real maps with no browser: the real EnemyManager, squad AI, nav and physics, as overtime-sim.test.ts.
// Only drawing, gore and bullets are stood in for. It answers what a player would ask: do the sappers get their traps set, does a
// man throw the red smoke, does the jammer man move, do the cloakers hide where nothing sees them, do the doors shut and open again.
//
//   CMD_SIM=1 CMD_MAP=killhouse CMD_WAVE=5 CMD_ANSWERS=mortars,sappers CMD_BOT=roam CMD_SECONDS=90 CMD_SEED=7 \
//     nice -n 19 npx vitest run tools/scripts/commander-sim.test.ts --testTimeout=600000
//
// The bot does not shoot unless CMD_BOT=kill. `camp` sits in one place under cover, `roam` walks round the map, `run` runs it, `out`
// stands in the open. Writes tools/out/commander-sim/<name>.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, it } from 'vitest';

const env = process.env;
const on = env.CMD_SIM === '1';

it.skipIf(!on)('plays a round', async () => {
  const map = env.CMD_MAP ?? 'killhouse';
  const seed = Number(env.CMD_SEED ?? 7);
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.location = { search: `?contract=outpost&map=${map}` };
  const gradient = { addColorStop() {} };
  const paint: unknown = new Proxy({}, {
    get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : String(key).endsWith('Gradient') ? () => gradient : () => undefined), set: () => true,
  });
  globals.document = { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) };
  const { mulberry32 } = await import('../../src/core/math');
  Math.random = mulberry32(seed);
  const { createHeadlessGame } = await import('../../src/player/testkit/headless');
  const { World } = await import('../../src/world/World');
  const { EnemyManager } = await import('../../src/enemies/EnemyManager');
  const { noop } = await import('../../src/core/stubs');
  const { soldierOf } = await import('../../src/enemies/outpost');
  const { Route } = await import('../../src/enemies/outpost/routes');

  const fakeCharacter = (id: string): unknown => {
    const root = new THREE.Group();
    const bones = Array.from({ length: 17 }, () => new THREE.Bone());
    for (const b of bones) root.add(b);
    const anim = { posture: 'stand', onFootstep: null, setLocomotion() {}, play: () => 0, flinch() {}, update() {}, disarm() {}, setPosture(p: string) { this.posture = p; } };
    return {
      archetype: id, rig: { height: 1.85, bones: [] }, root, bones, mesh: root, anim, severed: new Set(), props: [], muzzle: null,
      hideLimb() {}, addWound() {}, setBloodiness() {}, hitFlash() {}, attachProp() {}, setBurn() {}, setFrost() {}, setLod() {}, release() { root.removeFromParent(); },
      fracture() { return true; }, isFractured() { return false; },
    };
  };
  const game = await createHeadlessGame(() => {});
  const ctx = game.ctx as unknown as Record<string, any>;
  ctx.render.scene = new THREE.Scene();
  ctx.render.materials = { patch: (m: unknown) => m, world: () => new THREE.MeshBasicMaterial() };
  ctx.render.decals = noop('decals');
  ctx.characters = { spawn: fakeCharacter };
  ctx.hud = noop('hud');
  const pickups: { active: boolean; position: THREE.Vector3; kind: string }[] = [];
  const prog = noop('progression') as Record<string, unknown>;
  ctx.progression = new Proxy(prog, { get: (t, k) => {
    if (k === 'driveables' || k === 'frame') return undefined;
    if (k === 'pickups') return pickups;
    if (k === 'spawnPickup') return (kind: string, at: THREE.Vector3) => pickups.push({ active: true, position: at.clone(), kind });
    return t[k as string];
  } });
  ctx.weapons = noop('weapons');
  ctx.campaign = noop('campaign');
  const log: string[] = [];
  const say = (s: string) => log.push(`${ctx.time.elapsed.toFixed(1)} ${s}`);
  const thrown: { source: string; trail?: string }[] = [];
  const blasts: Record<string, number> = {};
  ctx.combat = {
    spawnProjectile(p: any) { if (p.kind === 'grenade') { thrown.push({ source: p.source, trail: p.trail }); say(`thrown ${p.source} ${p.trail}`); } },
    enemyMuzzle() {}, fireRay() { return null; }, blasting: null,
    explode(_at: unknown, spec: any) { blasts[spec.source] = (blasts[spec.source] ?? 0) + 1; say(`blast ${spec.source}`); },
  };
  const world = new World(game.ctx);
  ctx.world = world;
  await world.build();
  ctx.physics.flushQueries?.();
  const manager = new EnemyManager(game.ctx);
  ctx.enemies = manager;
  const outpost = manager.outpost!;
  const { waves } = outpost as any;
  ctx.waves = waves;
  manager.init(game.ctx);
  const { player } = game;
  player.modifiers.invulnerable = true;
  const c = outpost.commander;
  const route: THREE.Vector3[] = (map === 'office'
    ? [[-20, 0.1, 12], [-8, 0.1, 10], [5, 0.1, 10], [18, 0.1, 10], [18, 0.1, -8], [2, 0.1, -10], [-18, 0.1, -10]]
    : [[0, 0.1, 3], [12, 0.1, 6], [18, 0.1, -12], [0, 0.1, -19], [-18, 0.1, -10], [-14, 0.1, 10]]).map(p => new THREE.Vector3(...(p as [number, number, number])));
  const bot = env.CMD_BOT ?? 'roam';
  const start = env.CMD_AT ? new THREE.Vector3(...(env.CMD_AT.split(',').map(Number) as [number, number, number])) : bot === 'out' && map === 'office' ? new THREE.Vector3(0, 0.1, 34) : route[0]!;
  player.teleport(start, 0);
  manager.reset();
  for (let i = 0; i < 4; i++) pickups.push({ active: true, position: route[(i * 2 + 1) % route.length]!.clone().add(new THREE.Vector3(1, 0, 1)), kind: 'health' });
  waves.start();
  // He knows where this player goes: a few rounds' worth of the bot's route.
  for (let lap = 0; lap < 3; lap++) for (let i = 0; i < route.length; i++) for (let k = 0; k <= 12; k++) {
    const p = route[i]!.clone().lerp(route[(i + 1) % route.length]!, k / 12);
    c.tracker.sample(0.25, p.x, p.y, p.z, bot === 'run' ? 12 : 5, true, world.zoneAt(p)?.name ?? null);
  }
  const wave = Number(env.CMD_WAVE ?? 5);
  for (const id of (env.CMD_ANSWERS ?? 'sappers').split(',')) c.adopt(id as never);
  ctx.events.on('commander:status', (e: any) => say(`chip ${e.flag} ${e.on}`));
  ctx.events.on('commander:defused', (e: any) => say(`defused ${e.kind}`));
  ctx.events.on('comms:line', (l: any) => { if (l.row === -1) say(`radio "${l.text}"`); });
  let cleared = false;
  ctx.events.on('wave:clear', () => { cleared = true; });
  waves.jumpTo(wave);

  const dt = 1 / 60;
  const seconds = Number(env.CMD_SECONDS ?? 90);
  let at = 0;
  let next = 1;
  let killAt = 0;
  let nan = 0;
  let firstTrap = -1;
  let jam = 0;
  let still = 0;
  let cloaked = 0;
  let unseen = 0;
  let last = '';
  let tellAt = 0;
  let pilotAt = 0;
  const broken: Record<string, number> = {};
  ctx.events.on('enemy:broken', (b: any) => { broken[b.fate] = (broken[b.fate] ?? 0) + 1; });
  const exoLog = { arrived: -1, moved: 0, seen: 0, far: 0, attacks: {} as Record<string, number>, y: [] as number[], stuck: 0, offNav: 0, nearest: 99 };
  const exoAt = new THREE.Vector3();
  let exoAttack = '';
  ctx.events.on('commander:bark', (b: any) => say(`HE SAYS ${b.id}`));
  const stages = new Set<string>();
  const ambush = new Set<string>();
  const began = ctx.time.elapsed;
  const speed = bot === 'run' ? 11 : 5;
  const way = { points: [] as THREE.Vector3[], i: 0 };
  while (ctx.time.elapsed - began < seconds && !cleared) {
    // Waits till both are in the room, then walks in by the soldiers' own way.
    if (bot === 'ambush' && c.ambush.room && way.points.length === 0) {
      const { room } = c.ambush;
      const inside = c.cloakers.cloaks.filter(k => c.ambush.inside(room!, k.s.e.position, 0) && k.still).length;
      if (inside === 2) {
        const mid = room!.spots.slice().sort((a, b) => Math.min(...room!.doors.map(d => Math.hypot(b.x - d.x, b.z - d.z))) - Math.min(...room!.doors.map(d => Math.hypot(a.x - d.x, a.z - d.z))))[0]!;
        const path = new Route();
        if (outpost.routes.find(player.position.clone(), mid, path)) for (let i = 0; i < path.count; i++) way.points.push(new THREE.Vector3(path.x[i]!, path.y[i]! + 0.05, path.z[i]!));
        say(`both in, walking to ${mid.toArray().map(v => v.toFixed(1))} by ${way.points.length} points`);
        if (way.points.length === 0) way.points = [mid];
      }
    }
    if (bot === 'ambush' && c.ambush.state === 'shut' && killAt === 0) killAt = ctx.time.elapsed + 4;
    if (bot === 'ambush' && killAt > 0 && ctx.time.elapsed > killAt) {
      killAt = Infinity;
      const victim = c.cloakers.cloaks[0]?.s.e;
      if (victim) (manager as any).model.kill(victim, (manager as any).statusDamage(victim, 'smg', 'true', victim.health * 2 + 1), 'chest', null);
      say(`killed one of them at ${victim?.position.toArray().map((v: number) => v.toFixed(1))}`);
    }
    if (way.points.length > 0 && bot === 'ambush' && way.i < way.points.length) {
      const to = way.points[way.i]!;
      const d = to.clone().sub(player.position);
      if (Math.hypot(d.x, d.z) < 0.4) way.i++;
      else player.teleport(player.position.clone().addScaledVector(d.normalize(), 8 * dt), 0);
    }
    if (bot === 'roam' || bot === 'run' || bot === 'kill') {
      if (way.i >= way.points.length) {
        way.points = [route[next]!];
        way.i = 0;
        next = (next + 1) % route.length;
      }
      const to = way.points[way.i]!;
      const d = to.clone().sub(player.position).setY(0);
      if (d.length() < 0.6) way.i++;
      else player.teleport(player.position.clone().addScaledVector(d.normalize(), speed * dt), Math.atan2(-d.x, -d.z));
    }
    ctx.time.tick(dt);
    player.update();
    player.velocity.set(0, 0, 0);
    manager.update();
    waves.update();
    world.update();
    ctx.input.endFrame();
    at += dt;
    for (const e of manager.alive as any[]) if (Number.isNaN(e.position.x)) nan++;
    if (bot === 'kill' && ctx.time.elapsed > killAt) {
      killAt = ctx.time.elapsed + 1.1;
      const victim = (manager.alive as any[]).filter(e => soldierOf(e)?.fighting && e.hasLos && !c.cloakers.unseen(soldierOf(e)!)).sort((a, b) => a.dist - b.dist)[0];
      if (victim) (manager as any).model.kill(victim, (manager as any).statusDamage(victim, 'smg', 'true', victim.health * 2 + 1), 'chest', null);
    }
    stages.add(c.mortars.stage);
    ambush.add(c.ambush.state);
    if (c.sappers.set > 0 && firstTrap < 0) firstTrap = ctx.time.elapsed - began;
    if (c.jam.jammed) jam += dt;
    for (const k of c.cloakers.cloaks) {
      if (k.on) cloaked += dt;
      if (k.still) still += dt;
      if (c.cloakers.unseen(k.s)) unseen += dt;
    }
    const exo = c.person.exo as any;
    if (exo && exo.onRooftop) {
      if (exoLog.arrived < 0) { exoLog.arrived = +(ctx.time.elapsed - began).toFixed(1); exoAt.copy(exo.position); }
      const step = Math.hypot(exo.position.x - exoAt.x, exo.position.z - exoAt.z);
      exoLog.moved += step;
      if (step < 0.002) exoLog.stuck += dt;
      exoAt.copy(exo.position);
      if (exo.sees) exoLog.seen += dt;
      exoLog.nearest = Math.min(exoLog.nearest, exo.position.distanceTo(player.position));
      if (Number.isNaN(exo.position.x)) nan++;
      const y = +exo.position.y.toFixed(0);
      if (!exoLog.y.includes(y)) exoLog.y.push(y);
      if (exo.attack !== exoAttack) { exoAttack = exo.attack; exoLog.attacks[exo.attack] = (exoLog.attacks[exo.attack] ?? 0) + 1; }
      if (env.CMD_HURT && ctx.time.elapsed > killAt) { killAt = ctx.time.elapsed + 1; exo.applyHullDamage(Number(env.CMD_HURT)); if (exo.health <= 0) exo.triggerDeath(); }
    }
    const pilot = c.person as any;
    if (pilot.pilotUid >= 0 && pilot.body?.alive && ctx.time.elapsed > pilotAt) {
      if (pilotAt === 0) { pilotAt = ctx.time.elapsed + 5; say('he is on his knees'); }
      else (manager as any).model.kill(pilot.body, (manager as any).statusDamage(pilot.body, 'smg', 'true', 999), 'chest', null);
    }
    if (ctx.time.elapsed >= tellAt) {
      tellAt = ctx.time.elapsed + 8;
      say(`-- hostile ${outpost.hostile} | ${c.units.list.map(u => `${u.kind}${u.step}${u.arrived ? '@' : ''} d${u.s.e.dist.toFixed(0)}${u.s.sees ? ' sees' : ''}`).join(', ')}`);
    }
    const now = `${c.mortars.stage}|${c.ambush.state}|${c.sappers.set}|${c.jammer.box ? 'box' : ''}|${c.barricades.count}`;
    if (now !== last) {
      last = now;
      say(`mortar ${c.mortars.stage}, ambush ${c.ambush.state}, traps ${c.sappers.set}/${c.sappers.asked}, jammer ${c.jammer.box ? 'working' : '-'}, shutters ${c.barricades.count}`);
    }
  }
  const out = {
    map, bot, wave, seed, seconds: +(ctx.time.elapsed - began).toFixed(1), describe: c.describe(), firstTrap: +firstTrap.toFixed(1), jammedFor: +jam.toFixed(1),
    cloaked: +cloaked.toFixed(1), still: +still.toFixed(1), unseen: +unseen.toFixed(1), stages: [...stages], ambush: [...ambush], rooms: c.ambush.rooms?.map(r => `${r.doors.length} doors ${r.area} m2 at ${r.doors.map(d => `${d.x.toFixed(1)},${d.y},${d.z.toFixed(1)}`).join(' / ')}`) ?? null,
    exo: exoLog, dead: c.person.dead, desperate: { ...outpost.desperate.stats }, thrown: thrown.filter(t => t.trail === 'marker').length, blasts, nan, phase: waves.phase, takes: (globalThis as any).TAKES ?? [], broken, log,
  };
  mkdirSync('tools/out/commander-sim', { recursive: true });
  writeFileSync(`tools/out/commander-sim/${env.CMD_NAME ?? `${map}-${bot}-${wave}`}.json`, JSON.stringify(out, null, 1));
  expect(nan).toBe(0);
});
