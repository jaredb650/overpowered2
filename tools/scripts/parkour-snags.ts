/**
 * The snag finder: a bot throws itself at the walls, windows, posts and ledges of a real map and counts every time the
 * movement takes a run away from it. Numbers to compare before and after a change to the parkour, not a verdict on feel.
 *
 *   node tools/scripts/parkour-snags.mjs [map] [attempts] [seed]
 *
 * Each attempt stands the player on the nav near something solid, aims at it (straight for a climb, along it for a wall
 * run), and holds W with a jump and sometimes a second one. It reports, per attempt kind:
 *   bonk      the head stopped by something overhead while rising, and how far out the way round it was
 *   dead      a hit in the air that took more than half the flat speed, by how high it was on the body
 *   climbs    what a wall climb started on: how tall and how wide the face really is
 *   runs      what ended each wall run, and how long it had lasted
 */
import * as THREE from 'three';
import { writeFileSync } from 'node:fs';

let map = 'office', attempts = 3000, seed = 7;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

const g = globalThis as Record<string, unknown>;
const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : key === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : key === 'createImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : key === 'createLinearGradient' || key === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => undefined), set: () => true });
g.document = { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) };

interface Attempt { kind: string; from: number[]; yaw: number; tags: string[]; gained: number; path?: number[][] }

export async function main(args: string[]): Promise<void> {
  map = args[0] ?? map;
  attempts = Number(args[1] ?? attempts);
  seed = Number(args[2] ?? seed);
  g.location = { search: `?map=${map}`, href: 'http://x/', hostname: 'x' };
  const { World } = await import('../../src/world/World');
  const { createHeadlessGame } = await import('../../src/player/testkit/headless');
  const game = await createHeadlessGame(() => {});
  const ctx = game.ctx as unknown as Record<string, any>;
  ctx.weapons = { occupy() {} };
  const world = new World(game.ctx);
  ctx.world = world;
  await world.build();
  ctx.physics.flushQueries();
  const player = game.player as any;
  const input = game.input as any;
  const nav = (world as any).navGraph;
  const nodes: THREE.Vector3[] = [];
  const n: any = nav;
  const count: number = n.nodeCount;
  const at = new THREE.Vector3();
  const b = (world as any).bounds;
  // Places to stand: random points on the nav.
  for (let i = 0; i < 60000 && nodes.length < 6000; i++) {
    at.set(b.min.x + rnd() * (b.max.x - b.min.x), b.min.y + rnd() * (b.max.y - b.min.y), b.min.z + rnd() * (b.max.z - b.min.z));
    const out = new THREE.Vector3();
    if (nav.nearest(at, 2.5, out)) nodes.push(out);
  }
  console.log(map, 'nav nodes', count, 'stands', nodes.length);

  const DOWN = new THREE.Vector3(0, -1, 0);
  const ray = (from: THREE.Vector3, dir: THREE.Vector3, len: number) => {
    const hit = { toi: 0, normal: new THREE.Vector3(), point: new THREE.Vector3(), collider: null };
    return player.body.castRay(from, dir, len, hit) ? hit : null;
  };
  const o = new THREE.Vector3(), d = new THREE.Vector3();
  /** How tall the face is over the feet and how wide, sampled with rays into it. */
  function faceSize(pos: THREE.Vector3, nx: number, nz: number): { up: number; down: number; wide: number; fill: number } {
    const there = (x: number, y: number, z: number) => {
      o.set(x, y, z); d.set(-nx, 0, -nz);
      const h = ray(o, d, 0.85);
      return !!h && h.toi > 0.02 && h.normal.x * nx + h.normal.z * nz > 0.8;
    };
    let up = 0;
    while (up < 6 && there(pos.x, pos.y + up + 0.1, pos.z)) up += 0.1;
    let wide = 0;
    for (const s of [-1, 1]) for (let w = 0.1; w <= 1.5; w += 0.1) { if (!there(pos.x + nz * w * s, pos.y + 1, pos.z - nx * w * s)) break; wide += 0.1; }
    let fill = 0, all = 0;
    for (let y = 0.3; y <= 2.15; y += 0.3) for (const w of [-0.35, 0, 0.35]) { all++; if (there(pos.x + nz * w, pos.y + y, pos.z - nx * w)) fill++; }
    return { up, down: 0, wide, fill: fill / all };
  }

  const log: Attempt[] = [];
  const runs: number[] = [];
  const trail: string[] = [];
  const ticks: string[] = [];
  if (process.env.SNAG_WHY) {
    const f = (v: THREE.Vector3) => v.toArray().map(x => x.toFixed(2)).join(',');
    for (const name of ['moveAndCollide', 'clipAgainst', 'turnWallCorner', 'tryStepUp', 'startClimb', 'startWallRun', 'wallCorner', 'tryMantle', 'applySoftCap']) {
      const old = player[name].bind(player);
      player[name] = (...a: unknown[]) => { const r = old(...a); if (name !== 'tryMantle' || r) ticks.push(`${name} ${a[0] instanceof THREE.Vector3 ? 'n ' + f(a[0]) : ''} -> ${typeof r === 'object' ? '' : r} v ${f(player.v)} lane ${player.laneLeft.toFixed(2)}`); return r; };
    }
  }
  let shown = 0;
  let cur: Attempt;
  const tally = new Map<string, number>();
  /** Once an attempt: a head held against a ceiling is one bonk, not one a tick. */
  const tag = (s: string) => { if (cur.tags.includes(s)) return; cur.tags.push(s); tally.set(`${cur.kind} ${s}`, (tally.get(`${cur.kind} ${s}`) ?? 0) + 1); };

  const clip = player.clipAgainst.bind(player);
  player.clipAgainst = (nn: THREE.Vector3, planes: number) => {
    const v = player.v as THREE.Vector3;
    const vy = v.y, s = Math.hypot(v.x, v.z), pos = player.pos as THREE.Vector3;
    const hy = player.hit.point.y - pos.y;
    const nx = nn.x, ny = nn.y, nz = nn.z;
    const r = clip(nn, planes);
    if (player.grounded) return r;
    const after = Math.hypot(v.x, v.z);
    if (ny < -0.3 && vy > 3) {
      // How far out, away from what it is on or from the hit, would have cleared it?
      let best = 9;
      for (let a = 0; a < 16; a++) {
        const ax = Math.cos(a * Math.PI / 8), az = Math.sin(a * Math.PI / 8);
        for (let k = 0.1; k < best && k <= 1.2; k += 0.1) {
          const hit = { toi: 0, normal: new THREE.Vector3(), point: new THREE.Vector3(), collider: null };
          if (player.body.sweep(pos, player.height, d.set(ax * k, 0, az * k), hit)) break;
          o.set(pos.x + ax * k, pos.y, pos.z + az * k);
          if (!player.body.sweep(o, player.height, d.set(0, 0.6, 0), hit)) { best = k; break; }
        }
      }
      tag(best <= 0.75 ? `bonk:small-lip` : best <= 1.2 ? 'bonk:deep-lip' : 'bonk:ceiling');
      if (best <= 0.75 && process.env.SNAG_WHY === 'LIP' && shown++ < 25) console.log('LIP', player.state, 'k', best.toFixed(1), 'vy', vy.toFixed(1), 'v', v.toArray().map((x: number) => x.toFixed(1)).join(','), 'n', [nx, ny, nz].map(x => x.toFixed(2)).join(','), 'hy', hy.toFixed(2), 'at', pos.toArray().map((x: number) => x.toFixed(2)).join(','), 'slip', player.slipLeft.toFixed(2), 'jet', player.dashT, 'climbT', player.climbT.toFixed(2), 'trail', trail.slice(-3).join(' | '));
      if (best <= 0.75) tag(`lipout:${best.toFixed(1)}`);
    } else if (s > 7 && after < s * 0.5 && Math.abs(ny) < 0.3) {
      // Head-on into a wall is a wall. A lip or a sill with open air over the hit is a snag.
      const over = (h: number) => { o.set(pos.x, pos.y + h, pos.z); d.set(-nx, 0, -nz); return !ray(o, d, 1.1); };
      const where = hy < 0.5 ? 'feet' : hy < 1.2 ? 'waist' : 'head';
      const open = hy < 0.5 ? over(0.55) && over(1.1) && over(1.7) : hy >= 1.2 ? over(0.1) && over(0.6) && over(1.0) : over(1.75);
      if (open && process.env.SNAG_WHY === 'DEAD' && shown++ < 20) {
        const tops = [0.5, 0.6, 0.75, 0.9].map(k => { o.set(pos.x - nx * k, pos.y + 2.25, pos.z - nz * k); const h = ray(o, DOWN, 2.25); return h ? (h.toi < 0.02 ? 'in' : (h.point.y - pos.y).toFixed(2)) : '-'; });
        const into = -(player.wishX * nx + player.wishZ * nz);
        console.log('DEAD', where, player.state, 'hy', hy.toFixed(2), 'n', [nx, ny, nz].map(x => x.toFixed(2)).join(','), 'was', s.toFixed(1), 'vy', vy.toFixed(1), 'into', into.toFixed(2), 'tops', tops.join(' '), 'at', pos.toArray().map((x: number) => x.toFixed(2)).join(','), 'fwd', player.fwd);
      }
      tag(`dead:${where}:${open ? 'SNAG' : 'wall'}`);
    }
    return r;
  };
  const startClimb = player.startClimb.bind(player);
  player.startClimb = (nn: THREE.Vector3) => {
    const nl = Math.hypot(nn.x, nn.z);
    const f = faceSize(player.pos, nn.x / nl, nn.z / nl);
    // A wall is there from the knees to over the head and most of a body wide; a square pillar is one. (The probe that decides is the game's own; this
    // one is the ruler it is measured with, so it is kept apart from it.)
    const real = f.fill > 0.6 && f.wide >= 0.55;
    tag(real ? 'climb:wall' : `climb:BOGUS`);
    if (!real && process.env.SNAG_WHY === 'BOGUS' && shown++ < 25) console.log('BOGUS', 'up', f.up.toFixed(1), 'wide', f.wide.toFixed(1), 'fill', f.fill.toFixed(2), 'n', nn.toArray().map((x: number) => x.toFixed(2)).join(','), 'at', player.pos.toArray().map((x: number) => x.toFixed(2)).join(','));
    if (!real) tag(`bogus:up${f.up.toFixed(0)}wide${f.wide.toFixed(0)}`);
    startClimb(nn);
  };
  const endRun = player.endWallRun.bind(player);
  player.endWallRun = () => {
    if (player.wallRunning) {
      const T = player.wallRunT as number;
      const push = player.hasWish && player.wishX * player.wallN.x + player.wishZ * player.wallN.z > 0.7;
      const why = player.grounded || new Error().stack!.includes('.land') ? 'ground' : T > 1.79 ? 'time' : player.speed < 5 ? 'STALLED' : player.wallLostT > 0.045 ? 'edge'
        : player.mantling ? 'mantle' : player.hanging ? 'hang' : push ? 'pushoff' : new Error().stack!.includes('handleJump') ? 'jumped'
          : new Error().stack!.includes('wallStick') ? 'other' : 'into-climb';
      tag(`run:${why}`);
      if (process.env.SNAG_WHY === why && shown++ < 14) {
        console.log(why, 'T', T.toFixed(2), 'at', player.pos.toArray().map((x: number) => x.toFixed(2)).join(','), 'was', trail.slice(-4).join(' | '), 'n', player.wallN.toArray().map((x: number) => x.toFixed(2)).join(','), 'hit', player.hit.normal.toArray().map((x: number) => x.toFixed(2)).join(','), 'hy', (player.hit.point.y - player.pos.y).toFixed(2), 'lane', player.laneLeft.toFixed(2), 'gap', player.laneGap.toFixed(2), 'from', cur.from.map(x => x.toFixed(2)).join(','), 'yaw', cur.yaw.toFixed(3));
        console.log('   by', new Error().stack!.split('\n').slice(2, 7).map(l => l.trim().split(' ')[1]).join(' < '));
        console.log('   ', ticks.slice(-14).join('\n    '));
      }
      runs.push(T);
    }
    endRun();
  };
  for (const [ev, name] of [['player:mantle', 'mantle'], ['player:vault', 'vault']] as const) game.ctx.events.on(ev, () => { if (cur) tag(name); });

  const kinds = ['climb', 'run'] as const;
  const keys = ['forward', 'left', 'right', 'jump', 'slide', 'dash'];
  let done = 0;
  for (let tries = 0; done < attempts && tries < attempts * 20; tries++) {
    const p = nodes[Math.floor(rnd() * nodes.length)]!;
    // Something solid within reach?
    const a = rnd() * Math.PI * 2;
    o.set(p.x, p.y + 1, p.z);
    const hit = ray(o, d.set(-Math.sin(a), 0, -Math.cos(a)), 9);
    if (!hit || hit.toi < 2 || Math.abs(hit.normal.y) > 0.3) continue;
    const kind = kinds[done % 2]!;
    const nx = hit.normal.x, nz = hit.normal.z;
    const face = Math.atan2(nx, nz);
    const side = rnd() < 0.5 ? 1 : -1;
    const yaw = kind === 'climb' ? face + (rnd() - 0.5) * 0.5 : face + side * (0.95 + rnd() * 0.35);
    // For a wall run the approach must actually meet a wall.
    const h2 = ray(o.set(p.x, p.y + 1, p.z), d.set(-Math.sin(yaw), 0, -Math.cos(yaw)), 14);
    if (!h2 || h2.toi < 2.5) continue;
    done++;
    for (const k of keys) input.simulate(k, false);
    input.consumeLook();
    player.reset();
    player.teleport(new THREE.Vector3(p.x, p.y + 0.05, p.z), yaw);
    cur = { kind, from: [p.x, p.y, p.z], yaw, tags: [], gained: 0 };
    for (let i = 0; i < 4; i++) game.frame(1 / 60);
    const y0 = player.pos.y;
    let top = y0;
    input.simulate('forward', true);
    const jumpAt = 2 + rnd() * 3;
    let jumped = false, second = false, t = 0, air = 0;
    const secondAt = 0.3 + rnd() * 0.5, wants2 = rnd() < 0.5;
    for (; t < 3.2; t += 1 / 60) {
      const dist = ray(o.set(player.pos.x, player.pos.y + 1, player.pos.z), d.set(-Math.sin(yaw), 0, -Math.cos(yaw)), 14)?.toi ?? 14;
      if (!jumped && player.grounded && dist < jumpAt) { input.simulate('jump', true); jumped = true; air = 0; }
      else if (jumped && wants2 && !second && air > secondAt && !player.grounded) { input.simulate('jump', true); second = true; }
      else input.simulate('jump', false);
      if (jumped) air += 1 / 60;
      game.frame(1 / 60);
      trail.push(`${player.state} ${player.speed.toFixed(1)}/${player.v.y.toFixed(1)}`);
      if (player.grounded || player.hanging) top = Math.max(top, player.pos.y);
      if (jumped && air > 0.5 && player.grounded) break;
    }
    cur.gained = top - y0;
    if (cur.gained > 1) tag('got-up');
    log.push(cur);
  }
  const rows = [...tally].sort((x, y) => (x[0] < y[0] ? -1 : 1));
  console.log(`${done} attempts`);
  for (const [k, v] of rows) if (!/lipout|bogus:/.test(k)) console.log(`${String(v).padStart(6)}  ${k}`);
  console.log(rows.filter(([k]) => /lipout/.test(k)).map(([k, v]) => `${k.split(':')[1]}x${v}`).join(' '));
  runs.sort((x, y) => x - y);
  console.log(`wall runs ${runs.length}, median ${runs[runs.length >> 1]?.toFixed(2)} s, under 0.3 s ${runs.filter(r => r < 0.3).length}`);
  const out = process.env.SNAG_OUT ?? `tools/out/parkour-flow/snags-${map}.json`;
  writeFileSync(out, JSON.stringify({ tally: Object.fromEntries(rows), log }, null, 0));
}
