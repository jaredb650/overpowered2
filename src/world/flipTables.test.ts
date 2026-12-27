/** Tables thrown over for cover (flipTables.ts): the real table on a real floor, with the real rounds. The Office's own: map/office/office-tables.test.ts. */
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import { WEAPONS } from '../weapons/data';
import { damageKept, loadBudget, makeBudget, passWall } from '../weapons/penetration';
import { makeRange, type Range } from '../weapons/testkit';
import { Breakables } from './breakables';
import { FlipTuning, Tables } from './flipTables';
import { FurnitureSet } from './furniture';
import { Kit } from './kit/kit';
import type { Builder } from './map/office/build';
import { flipTable, loose } from './map/office/props';
import type { BreakableSpec } from './map/spec';
import { NavGraph } from './nav';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A floor 24 m square with one table in the middle, a binder on it, a chair on each long side and a wall 3 m east of its end. */
async function room(yaw = 0, wallAt?: number) {
  const r: Range = await makeRange();
  r.reset();
  const ctx = r.ctx as Ctx, kit = new Kit(r.physics), set = new FurnitureSet(), dust = vi.fn(), sounds = r.record.sounds;
  ctx.fx = new Proxy({ dust }, { get: (t, k) => (k in t ? t : ctx0)[k as never] }) as never;
  const b = { k: kit, get g() { return kit.geo; }, spec: { furniture: set } } as unknown as Builder;
  flipTable(b, 0, 0, 0, yaw, 'meeting');
  loose(b, 0.3, 0.77, 0, 0, { stuff: 'paper', light: true }, () => b.g.use('plaster').box(0, 0.1, 0, 0.1, 0.1, 0.1));
  const chairs: BreakableSpec[] = [{ kind: 'chair', x: -0.6, y: 0, z: 1, yaw: 0 }, { kind: 'chair', x: 0.6, y: 0, z: -1, yaw: 0 }];
  r.physics.addStaticBox(V(0, -0.5, 0), V(12, 0.5, 12), null, 'concrete');
  if (wallAt !== undefined) r.physics.addStaticBox(V(0, 1.5, wallAt), V(6, 1.5, 0.1), null, 'concrete');
  r.physics.flushQueries();
  const nav = new NavGraph(r.physics);
  await nav.build(new THREE.Box3(V(-10, -1, -10), V(10, 5, 10)), [], V(0, 0, 6), async () => {});
  const props = new Breakables(ctx, chairs, () => new THREE.MeshBasicMaterial(), () => {}, set);
  props.parts.finish();
  props.attach(nav);
  const tables = new Tables(ctx, set.tables, props);
  tables.attach(nav);
  r.physics.flushQueries();
  r.player.position.set(0, 0, 40);
  const heard: string[] = [];
  for (const what of ['table:flipped', 'table:broken', 'world:coverGone'] as const) ctx.events.on(what, () => heard.push(what));
  const run = (seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds * 60); i++) { tables.update(1 / 60); props.update(1 / 60); r.physics.world.step(); each?.(); } r.physics.flushQueries(); };
  const ray = (from: THREE.Vector3, to: THREE.Vector3) => r.physics.raycast(from, to.clone().sub(from).normalize(), from.distanceTo(to), undefined, c => !props.isLight(c));
  return { r, ctx, props, tables, t: tables.list[0]!, nav, run, ray, heard, sounds, dust };
}
const ctx0 = new Proxy({}, { get: () => () => undefined });
/** The lowest and highest point of what is still on it, in its own height. */
const span = (s: Awaited<ReturnType<typeof room>>): [number, number] => {
  let lo = Infinity, hi = -Infinity;
  const v = V(0, 0, 0);
  for (const p of s.t.item.parts) if (s.props.parts.on(p)) for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1).multiply(p.half).applyQuaternion(p.q).add(p.p);
    lo = Math.min(lo, v.y); hi = Math.max(hi, v.y);
  }
  return [lo, hi];
};

describe('a table thrown over', () => {
  let s: Awaited<ReturnType<typeof room>>;
  beforeEach(async () => { s = await room(); });

  it('is gripped from the side away from the threat, and never by its ends', () => {
    const out = V(0, 0, 0);
    expect(s.tables.grip(s.t, V(1, 1.6, 8), out)).toBe(true);
    expect(out.toArray()).toEqual([0, 0, -(s.t.depth / 2 + FlipTuning.grip)].map(n => expect.closeTo(n, 5)));
    expect(s.tables.grip(s.t, V(-3, 1.6, -8), out)).toBe(true);
    expect(out.z).toBeCloseTo(s.t.depth / 2 + FlipTuning.grip);
    for (const deg of [0, 20, 160, 180, 200, 340]) expect(s.tables.grip(s.t, V(Math.cos((deg * Math.PI) / 180) * 9, 1.6, Math.sin((deg * Math.PI) / 180) * 9), out), `${deg}`).toBe(false);
    for (const deg of [30, 90, 150, 210, 330]) expect(s.tables.grip(s.t, V(Math.cos((deg * Math.PI) / 180) * 9, 1.6, Math.sin((deg * Math.PI) / 180) * 9), out), `${deg}`).toBe(true);
  });

  it('stays where it is with no room for its top, and goes the other way', async () => {
    const w = await room(0, 1.15), out = V(0, 0, 0);
    expect(w.tables.grip(w.t, V(0, 1.6, 8), out)).toBe(false);
    expect(w.tables.flip(w.t, V(0, 0, -1))).toBe(false);
    expect([w.t.state, w.heard]).toEqual(['standing', []]);
    expect(w.tables.flip(w.t, V(0, 0, 0.9))).toBe(true);
  });

  it('is on its edge in 0.45 s, on the floor all the way, a wall about a metre high with its legs to the men', () => {
    expect(s.tables.flip(s.t, V(0.2, 0, -1))).toBe(true);
    expect([s.t.state, s.heard, s.t.facing.toArray()]).toEqual(['falling', ['table:flipped'], [0, 0, 1]]);
    const angles: number[] = [];
    s.run(0.4, () => {
      expect(span(s)[0]).toBeGreaterThan(-0.03);
      expect(span(s)[0]).toBeLessThan(0.03);
      angles.push(2 * Math.acos(Math.min(1, Math.abs(s.t.item.q.w))));
    });
    // It gathers speed.
    expect(angles[5]! - angles[2]!).toBeLessThan((angles[22]! - angles[19]!) / 2);
    expect(s.t.state).toBe('falling');
    s.run(0.1);
    expect(s.t.state).toBe('down');
    s.run(0.8);
    expect(s.t.busy).toBe(false);
    const [lo, hi] = span(s);
    expect(lo).toBeCloseTo(0, 2);
    expect(hi).toBeGreaterThan(1);
    expect(hi).toBeLessThan(1.1);
    expect(s.sounds).toEqual(expect.arrayContaining(['metal_clang', 'door_kick', 'body_fall_concrete']));
    expect(s.dust).toHaveBeenCalled();
    // The top's face looks at the threat, solid from the floor up and open over it.
    for (const y of [0.05, 0.5, 1]) expect(s.ray(V(0.4, y, 4), V(0.4, y, -4))!.point.z).toBeCloseTo(s.t.reach, 1);
    expect(s.ray(V(0.4, 1.15, 4), V(0.4, 1.15, -4))).toBeNull();
    // Two men behind it, a metre apart, with nothing where they are.
    expect(s.t.shelter.length).toBe(2);
    expect(s.t.shelter[0]!.distanceTo(s.t.shelter[1]!)).toBeCloseTo(1);
    for (const p of s.t.shelter) {
      expect(s.t.reach - p.z).toBeGreaterThan(0.55);
      expect(s.t.reach - p.z).toBeLessThan(0.7);
      expect(s.r.physics.overlapCapsule(p.clone().setY(0.6), 0.25, 0.3)).toBe(false);
    }
  });

  it('goes over the same way however it is turned', async () => {
    for (const yaw of [0.6, Math.PI / 2, 2.8]) {
      const w = await room(yaw), back = V(0, 0, -1).applyAxisAngle(V(0, 1, 0), yaw);
      expect(w.tables.flip(w.t, back)).toBe(true);
      w.run(1.2);
      expect(w.t.facing.distanceTo(back.clone().negate())).toBeLessThan(1e-6);
      expect(span(w)[0]).toBeCloseTo(0, 1);
      const face = back.clone().multiplyScalar(-w.t.reach);
      expect(w.t.wallAt.clone().setY(0).distanceTo(face)).toBeCloseTo(FlipTuning.thick / 2, 2);
    }
  });

  it('slides off what stood on it and knocks over the chair it comes down on', () => {
    const chair = s.props.props[0]!, at = chair.p.clone();
    s.tables.flip(s.t, V(0, 0, -1));
    s.run(1.6);
    expect(chair.p.distanceTo(at)).toBeGreaterThan(0.3);
    // In front of it, not among the men.
    expect(chair.p.z).toBeGreaterThan(s.t.reach + 0.2);
    const book = s.props.parts.items[1]!.parts[0]!;
    expect(book.p.y).toBeLessThan(0.4);
  });

  it('opens the floor it stood on and shuts the line of its top on the nav', () => {
    const open = (x: number, z: number) => { const n = s.nav.openNear(V(x, 0, z), 0.75); return n >= 0 && Math.abs(s.nav.px[n]! - x) < 0.01 && Math.abs(s.nav.pz[n]! - z) < 0.01; };
    expect([open(0.5, 0.5), open(0.5, -0.5), open(0.5, 1.5)]).toEqual([false, false, true]);
    const { revision } = s.nav;
    s.tables.flip(s.t, V(0, 0, -1));
    expect([open(0.5, 0.5), open(0.5, -0.5), open(0.5, 1.5), open(-0.5, 1.5)]).toEqual([true, true, false, false]);
    s.tables.struck(s.t, s.t.item.parts[0]!, 1e4, V(0, 0, -1), false);
    expect([open(0.5, 1.5), open(-0.5, 1.5), s.nav.revision]).toEqual([true, true, revision]);
  });

  it('shoulders the player out of its way, never through the floor or into the air, and is solid once he is clear', () => {
    const { player } = s.r, v = player.velocity as THREE.Vector3;
    for (const [z, way] of [[0.8, 1], [1.4, 1]] as const) {
      s.tables.reset(); s.props.reset();
      player.position.set(0.3, 0, z);
      v.set(0, 0, 0);
      (player as { push: (d: THREE.Vector3) => void }).push = d => { v.add(d); };
      s.tables.flip(s.t, V(0, 0, -1));
      let most = 0;
      s.run(1.5, () => { most = Math.max(most, v.length()); expect(v.y).toBe(0); player.position.addScaledVector(v, 1 / 60); v.multiplyScalar(0.8); });
      expect(way * (player.position.z - s.t.reach)).toBeGreaterThan(0.35);
      expect(most).toBeLessThanOrEqual(FlipTuning.shoulder + 1e-6);
      expect(s.t.held).toBe(true);
      expect(s.ray(V(0.3, 0.5, 4), V(0.3, 0.5, -4))).not.toBeNull();
    }
    // Pinned against it he is never shut in: it lets him through until he is out.
    s.tables.reset(); s.props.reset();
    player.position.set(0.3, 0, 1.2);
    (player as { push: (d: THREE.Vector3) => void }).push = () => {};
    s.tables.flip(s.t, V(0, 0, -1));
    s.run(1.5);
    expect([s.t.state, s.t.held]).toEqual(['down', false]);
    player.position.set(0, 0, 40);
    s.run(0.1);
    expect(s.t.held).toBe(true);
  });

  it('stops pistols, SMGs and pellets, and lets a rifle round through weaker', () => {
    s.tables.flip(s.t, V(0, 0, -1));
    s.run(1.2);
    const from = V(0.3, 0.6, 4), dir = V(0, 0, -1), exit = V(0, 0, 0);
    const hit = s.r.physics.raycast(from, dir, 9, undefined, c => !s.props.isLight(c))!;
    expect(s.props.finishAt(hit.collider!, hit.point)).toBe('wood');
    const through = (gun: keyof typeof WEAPONS) => { const b = loadBudget(makeBudget(), WEAPONS[gun].penetration, WEAPONS[gun].bodyCost); return passWall(s.r.physics, b, hit, dir, exit) ? damageKept(b) : 0; };
    for (const gun of ['smg', 'rivet', 'sprig', 'tacker', 'judge', 'shotgun', 'deuce', 'thresher'] as const) expect(through(gun), gun).toBe(0);
    for (const gun of ['harrow', 'shear', 'awl', 'flail'] as const) { expect(through(gun), gun).toBeGreaterThan(0.6); expect(through(gun), gun).toBeLessThan(0.95); }
  });

  it('loses its boards, holds on its steel to the last, and then is in pieces with nothing left to hide behind', () => {
    s.tables.flip(s.t, V(0, 0, -1));
    s.run(1.2);
    s.r.player.position.set(0.3, 0, 5);
    s.heard.length = 0;
    const shoot = () => { const hit = s.ray(V(0.3, 0.6, 4), V(0.3, 0.6, -4)); if (hit) s.props.hit(hit.collider, 25, 'smg', hit.point); return hit; };
    let rounds = 0;
    while (s.t.state === 'down' && rounds < 99) {
      const hit = shoot();
      rounds++;
      if (s.t.state === 'down') expect(hit!.point.z).toBeCloseTo(s.t.reach, 1);
      if (rounds === 4) { expect([...s.t.boards].filter(p => !s.props.parts.on(p)).length).toBe(1); expect(s.heard).toEqual([]); }
    }
    expect(rounds).toBe(Math.ceil(FlipTuning.hp / 25));
    expect(rounds * 25).toBeGreaterThanOrEqual(350);
    expect(rounds * 25).toBeLessThanOrEqual(500);
    expect(s.heard).toEqual(['table:broken', 'world:coverGone']);
    s.run(1.8);
    expect(shoot()).toBeNull();
    expect(s.t.item.parts.some(p => s.props.parts.on(p))).toBe(false);
    // Nothing lies there standing up, looking like cover.
    for (const p of s.t.item.parts) if (p.state === 4) expect(p.p.y).toBeLessThan(0.45);
  });

  it('goes at once in a blast, but not in the breath of one behind a wall', () => {
    s.tables.flip(s.t, V(0, 0, -1));
    s.run(1.2);
    s.props.blast(V(0, 0.5, 5.5), 4.6, 60, 'frag');
    expect(s.t.state).toBe('down');
    s.props.blast(V(0, 0.5, 3), 5, 175, 'frag');
    expect(s.t.state).toBe('broken');
  });

  it('is ordinary furniture until then: shot apart where it stands, it is nobody\'s cover', () => {
    const leg = s.t.item.parts[0]!;
    for (let i = 0; i < 3; i++) s.props.parts.hitById(leg.id, 100, V(0, 1.6, 5));
    expect(s.t.state).toBe('broken');
    expect(s.heard).not.toContain('table:broken');
    expect(s.tables.grip(s.t, V(0, 1.6, 8), V(0, 0, 0))).toBe(false);
    expect(s.tables.flip(s.t, V(0, 0, -1))).toBe(false);
    for (const p of s.t.item.parts) s.props.parts.hitById(p.id, 500, V(0, 1.6, 5));
    // Nothing of it is left: its floor is free.
    expect(s.nav.openNear(V(0.5, 0, 0.5), 0.1)).toBeGreaterThanOrEqual(0);
  });

  it('stands as it was after a reset, from any state, and can go again', () => {
    const home = s.t.item.parts.map(p => p.p.clone()), blocked = s.nav.blocked.slice();
    const states = [0.2, 1.2, 1.2].map((seconds, i) => {
      expect(s.tables.flip(s.t, V(0, 0, i % 2 ? 1 : -1))).toBe(true);
      s.run(seconds);
      if (i === 2) s.tables.struck(s.t, s.t.item.parts[0]!, 1e4, V(0, 0, -1), false);
      const was = s.t.state;
      s.tables.reset(); s.props.reset();
      s.r.physics.flushQueries();
      expect([s.t.state, s.t.busy, s.t.shelter.length]).toEqual(['standing', false, 0]);
      s.t.item.parts.forEach((p, k) => expect(p.p.distanceTo(home[k]!)).toBeLessThan(1e-5));
      expect([...s.nav.blocked]).toEqual([...blocked]);
      expect(s.ray(V(0.9, 3, 0.2), V(0.9, 0.1, 0.2))!.collider!.handle).toBe(s.t.box.handle);
      expect(s.ray(V(-0.8, 0.95, 4), V(-0.8, 0.95, -4)) === null).toBe(true);
      return was;
    });
    expect(states).toEqual(['falling', 'down', 'broken']);
  });
});
