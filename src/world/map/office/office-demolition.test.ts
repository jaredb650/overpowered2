/**
 * The Office against what the player really has (docs/notes/world.md, "The Office comes apart"): satchels thrown by the weapon, one
 * on each support, one press of the trigger; and how much each weapon and call-in may take off the building. The numbers are the
 * owner's: a few explosions leave it standing and wounded, a charge on every support brings it down.
 */
import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CG, PRESSURE_WAVE } from '../../../core/contracts';
import { MORTAR_TUNING } from '../../../frame/shoulders/mortar';
import { MEGA_BLAST } from '../../../fx/recipes/megaBlast';
import { AC130 } from '../../../progression/callins/ac130Data';
import { AIRSTRIKE, WARTHOG } from '../../../progression/data';
import { CHARGES } from '../../../weapons/chargeData';
import { TUNING } from '../../../weapons/data';
import type { Range } from '../../../weapons/testkit';
import type { StructuralNode } from '../../destruction';
import { ofTower } from '../../structuralFrame';

// The map is chosen when the modules load.
vi.hoisted(() => { vi.stubGlobal('location', { search: '?map=office' }); });

let r: Range;
let world: import('../../World').World;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const destruction = () => world.objects.destruction;
const office = () => destruction().getCluster('office')!;
/** The part of the map each member belongs to, as built. */
const members = new Map<string, 'park' | 'tower' | 'office' | 'outside'>();

/** Everything on the game's clock, until what was hit has come to rest. */
function run(seconds: number): void {
  for (let i = 0; i < seconds * 60; i++) {
    r.run(1 / 60);
    destruction().update(1 / 60);
    r.physics.step(1 / 60);
    if (i > 60 && office().frame!.idle && destruction().airborne === 0) break;
  }
}
/** Percent of a part of the map that has gone, by member; one that is partly broken counts by what is missing of it. */
function lost(part: 'park' | 'tower' | 'office' | 'outside'): number {
  const left = new Map<string, number>();
  for (const n of office().nodes) if (n.state === 'intact') left.set(n.origId, (left.get(n.origId) ?? 0) + (n.piece?.fraction ?? 1));
  let gone = 0, all = 0;
  for (const [id, a] of members) if (a === part) { all++; gone += 1 - Math.min(1, left.get(id) ?? 0); }
  return (100 * gone) / all;
}
const towerStands = () => !office().frame!.toppled;
const boom = (at: THREE.Vector3, radius: number, damage: number, source: string) => world.objects.damageExplosivesInRadius(at, radius, damage, source);
/** Where something flying from `from` to `to` meets the map. */
const meets = (from: THREE.Vector3, to: THREE.Vector3) => {
  const way = to.clone().sub(from).normalize(), hit = r.physics.raycast(from, way, 400, CG.World);
  return hit ? hit.point.clone().addScaledVector(way, -0.05) : to;
};
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/** What holds the ground floor's ceiling up, between two lines across the map. */
const supports = (x0: number, x1: number) => office().nodes.filter(n =>
  n.state === 'intact' && n.supportRole === 'load_bearing' && n.half.y > 1 && n.basePos.y - n.half.y < 0.1 && n.basePos.x > x0 && n.basePos.x < x1);
const columns = () => supports(39, 71).filter(n => n.kind === 'column');

/** Walks up to a support on a side it can be hit from and throws a satchel at it, by the weapon. Leaves it stuck there. */
function plant(n: StructuralNode): void {
  const at = V(0, 0, 0), eye = V(0, 0, 0), way = V(0, 0, 0);
  const sides = [V(1, 0, 0), V(-1, 0, 0), V(0, 0, 1), V(0, 0, -1)].filter(s => n.kind === 'column' || Math.abs(s.x) * n.half.x + Math.abs(s.z) * n.half.z < 0.5);
  // Over what stands against it, where something does.
  const clear = [1.3, 2.2].some(y => sides.some(s => {
    at.copy(n.basePos).setY(y);
    eye.copy(at).addScaledVector(s, n.half.x * Math.abs(s.x) + n.half.z * Math.abs(s.z) + 1.4);
    const hit = r.physics.raycast(eye, way.copy(s).negate(), 3, CG.World);
    return !!hit?.collider && destruction().nodeOf(hit.collider) === n;
  }));
  expect(clear, n.id).toBe(true);
  r.player.eye.copy(eye);
  r.player.position.copy(eye).y = 0;
  r.player.forward.subVectors(at, eye).normalize();
  // However many it takes: what one of them does is what is tested here.
  r.weapons.ammo('satchel').mag = 4;
  r.tap('fire');
  // It has landed, and the arm is ready for the next one.
  r.run(0.95);
}
const planted = () => r.combat.projectiles.stickyCount('satchel');
function detonate(): void {
  r.player.eye.set(-12, 1.6, 50);
  r.player.position.set(-12, 0, 50);
  r.tap('aim');
}

beforeAll(async () => {
  const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { World } = await import('../../World');
  r = await (await import('../../../weapons/testkit')).makeRange();
  const { noop } = await import('../../../core/stubs');
  // The loading screen waits for the renderer, and a stand-in that answers everything never answers that.
  Object.assign(r.ctx, { render: { camera: new THREE.PerspectiveCamera(), viewCamera: new THREE.PerspectiveCamera(), post: noop('post'), lights: noop('lights'), decals: noop('decals') } });
  world = new World(r.ctx);
  Object.assign(r.ctx, { world });
  await world.build();
  r.physics.step(1 / 60);
  for (const n of office().nodes) {
    const { x, z } = n.basePos;
    members.set(n.origId, x > 39.5 && Math.abs(z) < 27 ? 'park' : ofTower(office().spec.tower!, n, 2) ? 'tower' : Math.abs(x) < 28.6 && Math.abs(z) < 18.6 ? 'office' : 'outside');
  }
}, 180000);

/** The map whole again, and the same dice. */
function fresh(): void {
  world.reset();
  r.physics.step(1 / 60);
  seed = 7;
}

beforeEach(() => {
  fresh();
  r.reset();
  r.weapons.give('satchel');
  r.weapons.grantMod('satchelDemo');
  r.weapons.fitMod('satchelDemo', true);
  r.weapons.switchTo('satchel');
  r.run(0.5);
});

describe('demolition with satchels', () => {
  it('brings the whole car park down with one on each support and one press of the trigger', () => {
    const legs = columns();
    expect(legs.length).toBe(14);
    expect(legs.length).toBeLessThanOrEqual(TUNING.satchel.maxOut);
    for (const n of legs) plant(n);
    expect(planted()).toBe(legs.length);
    detonate();
    run(30);
    // Floors, columns, ramps, parapets, lamps and the ticket office's roof. A length of ramp that lies on the ground stays there.
    const up = office().nodes.filter(n => n.state === 'intact' && members.get(n.origId) === 'park' && !(n.kind === 'catwalk' && n.anchored) && !/^(post@(48|50)|cabin|hull)/.test(n.origId));
    expect(up.map(n => n.id)).toEqual([]);
    expect(lost('office')).toBe(0);
  });

  /** One on each of these, set off together. Percent of the car park gone, and of the building. */
  const blow = (pick: () => StructuralNode[], seconds = 30): { park: number; office: number } => {
    const list = pick();
    for (const n of list) plant(n);
    expect(planted()).toBe(list.length);
    detonate();
    run(seconds);
    return { park: lost('park'), office: lost('office') };
  };

  it('drops the bays over one or two columns, the side that lost its columns, and the rest once too few are left', () => {
    const one = blow(() => columns().slice(0, 1)).park;
    expect(one).toBeGreaterThan(2);
    expect(one).toBeLessThan(15);
    fresh();
    const three = blow(() => columns().filter(n => n.basePos.x < 41).slice(0, 3)).park;
    expect(three).toBeGreaterThan(one);
    expect(three).toBeLessThan(35);
    fresh();
    const west = () => columns().filter(n => n.basePos.x < 47), side = blow(west).park;
    expect(side).toBeGreaterThan(35);
    expect(side).toBeLessThan(65);
    // The far side of it stands.
    expect(columns().length).toBeGreaterThan(5);
    fresh();
    expect(blow(() => columns().filter((_, i) => i % 2 === 0)).park).toBeGreaterThan(90);
  });

  it('breaks any one column or core wall it is stuck to at the first go, and only opens a hole there', () => {
    const kinds = [columns()[5]!, ...supports(-28.6, 28.6).filter(n => n.kind === 'column'), ...supports(-28.6, 28.6).filter(n => n.id.startsWith('core')).filter((_, i) => i % 4 === 1)];
    for (const { id } of kinds) {
      fresh();
      const n = office().byId.get(id)!;
      plant(n);
      expect(planted(), id).toBe(1);
      detonate();
      run(8);
      expect(office().nodes.filter(c => c.origId === id && c.state === 'intact').map(c => c.id)).toEqual([]);
      expect(lost('office'), id).toBeLessThan(4);
      expect(towerStands()).toBe(true);
    }
  });

  it('a charge on something that goes comes down with it, still armed', () => {
    plant(columns()[5]!);
    const charge = (r.combat.projectiles as unknown as { live: { source: string; position: THREE.Vector3 }[] }).live.find(p => p.source === 'satchel')!;
    const y = charge.position.y;
    expect(y).toBeGreaterThan(1);
    boom(charge.position.clone(), 10.5, 420, 'satchel');
    run(6);
    expect(planted()).toBe(1);
    expect(charge.position.y).toBeLessThan(y - 0.4);
  });

  it('needs the demolition charge for that: plain satchels on the same columns only chip them, and an IED opens a big hole', () => {
    r.weapons.fitMod('satchelDemo', false);
    const plain = blow(() => columns().slice(0, 7));
    expect(plain.park).toBeLessThan(12);
    fresh();
    const holes: number[] = [];
    for (const source of ['satchel_light', 'satchel_ied']) {
      fresh();
      boom(V(-14, 1.2, 17.6), source === 'satchel_ied' ? CHARGES.ied.radius : TUNING.satchel.radius, 420, source);
      run(12);
      holes.push(lost('office'));
      expect(towerStands()).toBe(true);
    }
    expect(holes[0]).toBeLessThan(1);
    expect(holes[1]).toBeGreaterThan(holes[0]! * 3);
    expect(holes[1]).toBeLessThan(15);
  });

  it('drops a wing and the tower with a well placed set, and little with as many thrown about', () => {
    // The core line and the two columns: what the floors of both wings lie on inside.
    const inner = () => supports(-28.6, 28.6).filter(n => n.kind === 'column' || (n.id.startsWith('core') && (Math.abs(n.basePos.z + 6) < 1 || n.basePos.z === -8)));
    expect(inner().length).toBeLessThanOrEqual(TUNING.satchel.maxOut);
    expect(blow(inner, 45).office).toBeGreaterThan(55);
    expect(towerStands()).toBe(false);
    fresh();
    for (let i = 0; i < TUNING.satchel.maxOut; i++) boom(V(-26 + rnd() * 52, 0.06, -16 + rnd() * 32), TUNING.satchel.radius, TUNING.satchel.blast, 'satchel');
    run(30);
    expect(lost('office')).toBeLessThan(8);
    expect(towerStands()).toBe(true);
  });
});

describe('what everything else may take off the building', () => {
  const rocket = (from: THREE.Vector3, to: THREE.Vector3) => boom(meets(from, to), 8, 100, 'rocket');
  const down = (x: number, z: number) => meets(V(x, 60, z), V(x, 50, z));

  it('five rockets round the building: holes, and nothing comes down by itself', () => {
    for (const [a, b] of [[V(-15, 1.6, 30), V(-15, 1.4, 18)], [V(12, 1.6, 30), V(12, 5, 18)], [V(-40, 1.6, 8), V(-28, 2, 6)], [V(5, 1.6, -30), V(5, 1.6, -18)], [V(35, 1.6, 4), V(28, 2, 5)]] as const) {
      rocket(a, b);
      run(3);
    }
    run(12);
    expect(lost('office')).toBeGreaterThan(0.5);
    expect(lost('office')).toBeLessThan(10);
    expect(towerStands()).toBe(true);
  });

  it('the Frame: a Guided Heavy Missile wrecks a section, a mortar rack holes the roof, and its grenade-sized rounds do nothing', () => {
    const near = (out: number) => { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * out; return down(10 + Math.cos(a) * d, 5 + Math.sin(a) * d); };
    // As fx/recipes/megaBlast.ts sends it: the core, then the rings of its pressure wave.
    const missile = (x: number) => {
      const at = down(x, 5);
      boom(at, MEGA_BLAST.killRadius, MEGA_BLAST.coreDamage, 'wireBomb');
      for (const f of [36, 48, 60, 70]) world.objects.damageExplosivesInRadius(at, f, 200, 'wireBomb', PRESSURE_WAVE);
      run(12);
    };
    missile(10);
    expect(lost('office')).toBeGreaterThan(2);
    expect(lost('office')).toBeLessThan(10);
    missile(-16); missile(18);
    expect(lost('office')).toBeLessThan(20);
    expect(towerStands()).toBe(true);
    fresh();
    for (let i = 0; i < MORTAR_TUNING.rack * MORTAR_TUNING.barrage; i++) { boom(near(MORTAR_TUNING.scatter), MORTAR_TUNING.he.radius, MORTAR_TUNING.he.damage, 'frame_mortar_he'); run(0.1); }
    run(12);
    expect(lost('office')).toBeGreaterThan(0.5);
    expect(lost('office')).toBeLessThan(8);
    expect(towerStands()).toBe(true);
    fresh();
    for (let i = 0; i < 288; i++) for (const s of ['frame_mortar_cluster', 'frame_cluster', 'howitzer_cluster']) boom(near(10), 2.4, 70, s);
    for (let i = 0; i < 36; i++) { boom(near(4), 4.5, 90, 'frame_mortar_wp'); boom(near(4), 8, 280, 'frame_twin_he'); boom(near(4), 7.5, 140, 'frame_twin_napalm'); }
    run(6);
    expect(lost('office')).toBe(0);
  });

  it('one airstrike, Warthog or AC-130 pass: a wrecked section in a building that stands', () => {
    /** Share of the roof bays gone in a patch. */
    const roof = (x0: number, x1: number, z0: number, z1: number) => {
      const bays = [...office().cellGroups.values()].filter(([n]) => n!.origId.startsWith('floor') && n!.spec.pos && members.get(n!.origId) === 'office')
        .filter(([n]) => { const p = n!.spec.pos as THREE.Vector3; return p.y > 8 && p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1; });
      return bays.filter(g => g.reduce((s, n) => s + (n.state === 'intact' ? n.piece?.fraction ?? 1 : 0), 0) < 0.5).length / bays.length;
    };
    const check = (name: string, gone: number) => {
      run(15);
      expect(gone, name).toBeGreaterThan(0.4);
      expect(lost('office'), name).toBeGreaterThan(2);
      expect(lost('office'), name).toBeLessThan(20);
      expect(towerStands(), name).toBe(true);
      fresh();
    };
    for (let i = 0; i < AIRSTRIKE.bombs; i++) {
      const out = rnd() * AIRSTRIKE.scatter, a = rnd() * 6.283;
      boom(down(18 + Math.cos(a) * out, 5 + Math.sin(a) * out), AIRSTRIKE.bombRadius, AIRSTRIKE.bombDamage, 'airstrike');
      run(AIRSTRIKE.bombGap);
    }
    boom(down(18, 5).add(V(0, 0.7, 0)), AIRSTRIKE.finaleRadius, 99999, 'airstrike');
    run(8);
    check('airstrike', roof(10, 26, -3, 13));
    for (let i = 0; i < WARTHOG.shells; i++) {
      const along = (i / (WARTHOG.shells - 1) - 0.5) * WARTHOG.length, x = along, z = 5 + (rnd() * 2 - 1) * WARTHOG.scatter;
      boom(meets(V(x - 20, 60, z), V(x, 8.8, z)), WARTHOG.shellRadius, WARTHOG.shellDamage, 'warthog');
      run(WARTHOG.shellGap);
    }
    run(8);
    check('Warthog', roof(-3, 27, 3, 7));
    for (let t = 0; t < 40; t += 0.5) {
      const near = (s: number) => meets(V(138, 190, 111), V(18 + (rnd() * 2 - 1) * s, 4, 6 + (rnd() * 2 - 1) * s));
      for (let k = 0; k < 4; k++) boom(near(2.5), AC130.gatling.radius, AC130.gatling.damage, 'ac130_25mm');
      if (t % 6.5 < 2) boom(near(5), AC130.bofors.he.radius, AC130.bofors.he.damage, 'ac130_40mm');
      if (t % 14 === 4 || t % 14 === 6) boom(near(AC130.howitzer.spread).add(V(0, AC130.howitzer.burstHeight, 0)), AC130.howitzer.radius, AC130.howitzer.damage, 'ac130_105mm');
      run(0.5);
    }
    run(8);
    check('AC-130', roof(12, 24, 0, 12));
  });
});
