/**
 * The Office, built for real (Rapier, the nav sample) and held to what both survival modes need of it: a budget, every entrance and
 * every room on one connected nav, the supply pod's spots under open sky, and the floors joined more than one way.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { type Action, CG, type Ctx } from '../../../core/contracts';
import type { AiWorld } from '../../../enemies/aiWorld';

type WorldT = import('../../World').World;
type Plan = typeof import('./plan');
type Rig = ReturnType<typeof import('../outpost/proof').rigOf>;
type Parkour = typeof import('./parkour');

let world: WorldT;
let plan: Plan;
let physics: Ctx['physics'];
let rig: Rig;
let parkour: Parkour;

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const DOWN = V(0, -1, 0);

beforeAll(async () => {
  vi.stubGlobal('location', { search: '?map=office' });
  const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { World } = await import('../../World');
  const { createHeadlessGame } = await import('../../../player/testkit/headless');
  plan = await import('./plan');
  parkour = await import('./parkour');
  const proof = await import('../outpost/proof');
  const game = await createHeadlessGame(() => {});
  (game.ctx as unknown as { weapons: unknown }).weapons = { occupy: () => {} };
  physics = game.ctx.physics;
  world = new World(game.ctx);
  (game.ctx as Ctx).world = world;
  await world.build();
  rig = proof.rigOf(game);
  (physics as unknown as { flushQueries(): void }).flushQueries();
}, 180000);

const nav = () => world.navGraph;
const route = (from: THREE.Vector3, to: THREE.Vector3): number => {
  nav().setTarget(to);
  nav().settle();
  return nav().pathDistance(from);
};
const onNav = (p: THREE.Vector3, r = 1.5): boolean => {
  const out = V(0, 0, 0);
  return nav().nearest(V(p.x, p.y + 0.1, p.z), 3, out) && Math.hypot(out.x - p.x, out.z - p.z) < r && Math.abs(out.y - p.y) < 0.5;
};

describe('The Office', () => {
  it('is registered and inside the budget', () => {
    const r = world.report;
    expect(world.def.id).toBe('office');
    console.info('office', JSON.stringify({ triangles: r.triangles, colliders: r.colliders, lights: r.lights, meshes: r.meshes, nav: nav().nodeCount, links: r.navLinks }));
    // The furniture is built of the parts it breaks into (world/furniture.ts), about 240,000 of these; the signs are 25,000 more, and
    // the tower's eleven floors 190,000 with what is on them. A third of all this is behind walls from anywhere.
    expect(r.triangles as number).toBeLessThan(630000);
    expect(r.colliders as number).toBeLessThan(2400); // walls and floors stand in bays that can come down one by one
    // Baked into the light volume: they cost map load (about a millisecond each), nothing a frame.
    expect(r.lights as number).toBeLessThan(290);
  });

  it('keeps the ways through the furnished rooms clear', () => {
    // The nav charges for cells beside furniture, so straight is up to 1.6 times the distance; round through the corridors is far more.
    // Between the doors of the copy room, from the tower's lift to both ways into its lobby, down the middle of the waiting room and from its one door to the other.
    const ways = [[V(-9, 0, -7.5), V(-12.5, 0, -12)], [V(-12.5, 0, -12), V(-10.5, 0, -16)], [V(-16, 4.4, -12.5), V(-18, 4.4, -7.5)], [V(-12.5, 4.4, -12.5), V(-9, 4.4, -7.5)]] as const;
    for (const [a, c] of [...ways, [V(-9, 0, 9.8), V(-9, 0, 17)], [V(-12.8, 0, 13), V(-5.2, 0, 13)]] as const) expect(route(a, c), `${a.toArray()} to ${c.toArray()}`).toBeLessThan(a.distanceTo(c) * 1.6 + 0.6);
  });

  it('keeps shaded characters lit in both settings and gives the daytime map more fill', async () => {
    const { loadMap } = await import('../maps');
    const original = location.search;
    try {
      location.search = '?map=office&time=night';
      const night = await loadMap('office');
      location.search = '?map=office&time=day';
      const day = await loadMap('office');
      expect(day.atmosphere).toBe('day');
      expect(night.atmosphere ?? 'night').toBe('night');
      for (const i of [0, 1, 2]) {
        expect(night.ambientFloor?.[i]).toBeGreaterThan(0.25);
        expect(day.ambientFloor?.[i]).toBeGreaterThan(night.ambientFloor![i]);
      }
    } finally {
      location.search = original;
    }
  });

  it('keeps ground entrances clear at the feet, shoulders and overhead', () => {
    const axes = [V(1, 0, 0), V(-1, 0, 0), V(0, 0, 1), V(0, 0, -1)];
    for (const { position: p } of world.spawnPoints.filter(p => p.kind === 'ground')) {
      const start = V(p.x, p.y + 0.1, p.z);
      const label = p.toArray().join();
      expect(physics.raycast(start, UP, 2.15, CG.World), label).toBeNull();
      for (const dir of axes) for (const h of [0.45, 1.6]) {
        expect(physics.raycast(V(p.x, p.y + h, p.z), dir, 0.7, CG.World), label).toBeNull();
      }
    }
  });

  it('puts every entrance and every room on one nav, reachable from the lobby both ways', () => {
    const hub = V(5, 0, 10);
    const lost: string[] = [];
    for (const s of world.spawnPoints.filter(p => p.kind === 'ground')) {
      if (!onNav(s.position)) lost.push(`entrance ${s.position.toArray()} off the nav`);
      else if (!(route(s.position, hub) < 400)) lost.push(`entrance ${s.position.toArray()} cannot reach the lobby`);
      else if (!(route(hub, s.position) < 400)) lost.push(`the lobby cannot reach entrance ${s.position.toArray()}`);
    }
    for (const r of plan.ROOMS) {
      // The tower's stairs have only a landing at their door.
      const landing = /stair-t/.test(r.id), c = V(landing ? r.x0 + 1.5 : (r.x0 + r.x1) / 2, plan.floorY(r.floor), landing ? r.z0 + 2.5 : (r.z0 + r.z1) / 2);
      const out = V(0, 0, 0);
      // The room's middle may hold furniture: any node in the room will do.
      if (!nav().nearest(V(c.x, c.y + 0.1, c.z), Math.min(r.x1 - r.x0, r.z1 - r.z0) / 2, out) || Math.abs(out.y - c.y) > 0.5) { lost.push(`${r.id} has no nav`); continue; }
      if (!(route(out, hub) < 400)) lost.push(`${r.id} cannot reach the lobby`);
    }
    expect(lost).toEqual([]);
  });

  it('keeps the flyers over open sky and the pickups on a floor', () => {
    for (const s of world.spawnPoints.filter(p => p.kind === 'air')) expect(physics.raycast(s.position, UP, 30, CG.World), s.position.toArray().join()).toBeNull();
    for (const p of world.pickupSpots) {
      const hit = physics.raycast(V(p.x, p.y + 1, p.z), DOWN, 2, CG.World);
      expect(hit, p.toArray().join()).not.toBeNull();
      expect(Math.abs(hit!.point.y - p.y), p.toArray().join()).toBeLessThan(0.1);
    }
  });

  it('gives the supply pod open sky over every outdoor spot, with one in reach of anywhere', () => {
    const open = world.pickupSpots.filter(p => physics.raycast(V(p.x, p.y + 1, p.z), UP, 60, CG.World) === null);
    expect(open.length).toBe(plan.PICKUPS_OUT.length);
    for (const p of plan.PICKUPS_OUT) expect(open.some(o => o.distanceTo(V(p[0], p[1], p[2])) < 0.01), p.join()).toBe(true);
    // Every room's middle is within a run of one: the pod's farthest is 110 m (SUPPLY.far).
    for (const r of plan.ROOMS) {
      const c = V((r.x0 + r.x1) / 2, plan.floorY(r.floor), (r.z0 + r.z1) / 2);
      expect(Math.min(...open.map(o => o.distanceTo(c))), r.id).toBeLessThan(60);
    }
  });

  it('joins the floors more than one way', () => {
    const up = V(11.5, plan.LV.f2, 8), roof = V(0, plan.LV.roof, 10), lobby = V(5, 0, 10);
    expect(onNav(up)).toBe(true);
    expect(onNav(roof)).toBe(true);
    expect(route(lobby, up)).toBeLessThan(120);
    expect(route(up, roof)).toBeLessThan(100);
    // The car park's deck reaches the open office over the skybridge.
    expect(route(V(47, plan.LV.f2, 0), up)).toBeLessThan(120);
    expect(route(V(60, plan.LV.roof, 4), lobby)).toBeLessThan(200);
  });

  describe('working doors and water', () => {
    const flush = () => (physics as unknown as { flushQueries(): void }).flushQueries();
    const tick = (n = 1) => {
      for (let i = 0; i < n; i++) {
        world.objects.doors!.update(1 / 60);
        world.objects.water!.update(1 / 60);
        rig.step();
      }
    };
    const press = () => {
      rig.input.simulate('interact', true);
      tick();
      rig.input.simulate('interact', false);
      tick(35);
    };
    const copyDoor = (x = -9.6, y = 1.4) => physics.raycast(V(x, y, -4.8), V(0, 0, -1), 2, CG.World);
    function shoot(x: number, y: number, source = 'test') {
      const hit = copyDoor(x, y)!;
      world.objects.damageExplosive(hit.collider, 25, source, hit.point);
      tick();
    }

    it('blocks a scripted NPC at the closed copy-room door and keeps a leap under the floor above', async () => {
      const { Enemy } = await import('../../../enemies/Enemy');
      const { ENEMIES } = await import('../../../enemies/data');
      const { leapTo, moveToPose, updateMovement } = await import('../../../enemies/movement');
      const { humanoidRig } = await import('../../../characters/rig');
      const { TestDummy } = await import('../../../gore/testDummy');
      const { placeRecovery } = await import('../../../characters/bodyCollision');
      const w = { ctx: rig.ctx, enemies: {} } as unknown as AiWorld;
      const e = new Enemy();
      e.def = ENEMIES.trooper;
      e.char = new TestDummy(humanoidRig('human'));
      const doors = world.objects.doors!;
      doors.reset();
      flush();
      const start = V(-9.6, 0, -4.55);
      const target = V(-9.6, 0, -6.65);
      e.position.copy(start);
      const stop = copyDoor()!.point.z;
      moveToPose(e, w, target);
      expect(e.position.z).toBeGreaterThan(stop + 0.25);
      const stand = target.clone().setY(plan.LV.f2);
      expect(placeRecovery(physics, e.position.clone().setY(0.3), e.char.rig.height, stand)).toBe(true);
      expect(stand.z).toBeGreaterThan(stop);
      expect(stand.y).toBeCloseTo(0, 2);
      e.position.copy(start);
      leapTo(e, start.clone().setY(plan.LV.f2), 0.75);
      for (let i = 0; e.airborne && i < 120; i++) {
        updateMovement(e, w, 1 / 60, [e]);
        expect(e.position.y + e.char.rig.height).toBeLessThanOrEqual(plan.CEIL.g + 0.01);
      }
      expect(e.airborne).toBe(false);
      expect(e.position.y).toBeCloseTo(0, 2);
      for (const door of doors.doors) doors.adopt([door.id, 1, -1, -1], true);
      tick();
      moveToPose(e, w, target);
      expect(e.position.distanceTo(target)).toBeLessThan(0.01);
      doors.reset();
      flush();
    });

    it('keeps every door clear of fixed props on both sides, including the two ends of the bridge', () => {
      const doors = world.objects.doors!;
      doors.reset();
      for (const d of doors.doors) doors.adopt([d.id, 1, -1, -1], true);
      tick();
      // Every doorway in the plan, the bridge's far end, and the two lift hatches.
      expect(doors.doors.length).toBe(plan.DOOR_WALLS.reduce((n, w) => n + w.holes.filter(h => h.kind === 'door' && h.y1 - (h.y0 ?? w.y0) > 2).length, 0) + 1 + plan.HATCHES.length);
      for (const d of doors.doors) {
        for (const y of [-0.78, 0.26]) for (const offset of [-0.38, 0, 0.38]) {
          const a = d.center.clone().addScaledVector(d.normal, -1.1).addScaledVector(d.across, offset);
          a.y += y;
          const hit = physics.raycast(a, d.normal, 2.2, CG.World);
          expect(hit?.point.toArray(), 'obstructed doorway at ' + d.center.toArray()).toBeUndefined();
        }
      }
      doors.reset();
      flush();
    });

    it('opens and closes with interact and waits for a clear threshold while latched', () => {
      world.objects.doors!.reset();
      rig.player.reset();
      rig.player.teleport(V(-9.6, 0.02, -4.55), 0);
      tick(5);
      expect(copyDoor()).toBeTruthy();
      press();
      expect(copyDoor()).toBeNull();
      press();
      expect(copyDoor()).toBeTruthy();
      press();
      expect(copyDoor()).toBeNull();
      rig.player.teleport(V(-9.4, 0.02, -5.85), 0);
      tick(3);
      press();
      expect(copyDoor()).toBeNull();
      rig.player.teleport(V(-9.4, 0.02, -4.5), 0);
      tick(35);
      expect(copyDoor()).toBeTruthy();
    });

    it('times the catch to contact, distinguishes breaks and limits the clatter from a whole doorway', () => {
      const doors = world.objects.doors!, audio = rig.ctx.audio;
      const sounds: string[] = [], landings: number[] = [];
      let frame = 0;
      const play = (id: string) => {
        sounds.push(id);
        if (id === 'door_land') landings.push(frame);
      };
      rig.ctx.audio = Object.create(audio, { play: { value: play } });
      try {
        doors.reset();
        rig.player.reset();
        rig.player.teleport(V(-9.6, 0.02, -4.55), 0);
        tick(5);
        press();
        expect(sounds.filter(id => id.startsWith('door_'))).toEqual(['door_open', 'door_hinge']);
        rig.player.teleport(V(-9.4, 0.02, -5.85), 0);
        tick(3);
        press();
        expect(sounds).not.toContain('door_close');
        rig.player.teleport(V(-9.4, 0.02, -4.5), 0);
        tick(35);
        expect(sounds.filter(id => id === 'door_close')).toHaveLength(1);
        shoot(-9.55, 1.5);
        shoot(-9.1, 1.15);
        expect(sounds.filter(id => id === 'door_hit' || id === 'door_latch')).toEqual(['door_hit', 'door_latch']);
        doors.reset();
        flush();
        world.objects.damageExplosivesInRadius(V(-9, 1.4, -6), 2.8, 200, 'test');
        for (; frame < 120; frame++) tick();
        expect(sounds.filter(id => id === 'door_split')).toHaveLength(1);
        expect(landings.length).toBeGreaterThan(0);
        for (let i = 1; i < landings.length; i++) expect(landings[i]! - landings[i - 1]!).toBeGreaterThanOrEqual(7);
        expect(sounds).not.toContain('wood_crunch');
        expect(sounds).not.toContain('wood_destroyed');
        expect(sounds).not.toContain('machine_clang');
      } finally {
        rig.ctx.audio = audio;
        doors.reset();
        flush();
      }
    });

    it('breaks the latch on a kick, rebounds independently, settles ajar and pushes through both ways', () => {
      const doors = world.objects.doors!, d = doors.doors[1]!;
      const left = d.leaves[0]!, right = d.leaves[1]!;
      doors.reset();
      rig.player.reset();
      rig.player.teleport(V(-9.2, 0.02, -4.5), 0);
      tick(5);
      shoot(-9.6, 1.4, 'kick');
      expect(left.speed).toBeLessThan(right.speed);
      expect(right.speed).toBeLessThan(0);
      tick(9);
      expect(copyDoor()?.point).toBeUndefined();
      expect(left.angle).toBeLessThan(-1.15);
      expect(left.speed).toBeGreaterThan(0);
      tick(120);
      expect(left.speed).toBe(0);
      expect(Math.abs(left.angle)).toBeGreaterThan(0.1);
      expect(left.live[left.latch]).toBe(0);
      expect(left.angle).not.toBeCloseTo(right.angle, 1);
      const ajar = d.state();
      for (const sign of [-1, 1]) {
        doors.adopt(ajar, true);
        rig.player.teleport(V(-9, 0.02, -6 - 1.8 * sign), sign === -1 ? 0 : Math.PI);
        tick(6);
        rig.input.simulate('forward', true);
        tick(42);
        rig.input.simulate('forward', false);
        expect(sign * (rig.player.position.z + 6)).toBeGreaterThan(1.2);
        expect(left.live[left.latch]).toBe(0);
      }
      doors.reset();
    });

    it('splinters around the hit and pushes a loose leaf back from the opposite side', () => {
      const doors = world.objects.doors!, d = doors.doors[1]!, l = d.leaves[0]!;
      doors.reset();
      rig.player.reset();
      rig.player.teleport(V(-9.2, 0.02, -4.5), 0);
      tick(4);
      shoot(-9.55, 1.5);
      expect(l.angle).toBe(0);
      expect(copyDoor(-9.55, 1.5)?.point).toBeUndefined();
      expect(copyDoor(-9.55, 1.9)?.point).toBeDefined();
      expect(l.count).toBeLessThan(l.live.length);
      const count = (name: string) => (doors.mesh.getObjectByName(name) as THREE.InstancedMesh).count;
      expect(count('Door • splinters')).toBeGreaterThan(10);
      expect(count('Door • sawdust')).toBeGreaterThan(0);
      shoot(-9.1, 1.15);
      expect(l.speed).toBeLessThan(-3);
      tick(140);
      expect(count('Door • splinters')).toBe(0);
      expect(count('Door • sawdust')).toBe(0);
      const back = V(0.6, 0.85, -0.04).applyQuaternion(l.rotation).add(l.pivot);
      doors.hit(l.collider, 28, 'test', back);
      tick();
      expect(l.speed).toBeGreaterThan(0);
      doors.reset();
      flush();
      expect(l.angle).toBe(0);
      expect(l.speed).toBe(0);
      expect(l.count).toBe(l.live.length);
      expect(copyDoor(-9.1, 1.15)?.point).toBeDefined();
    });

    it('lets an approaching enemy push through a closed door on its route', () => {
      const doors = world.objects.doors!, enemies = rig.ctx.enemies;
      doors.reset();
      flush();
      expect(copyDoor()).toBeTruthy();
      try {
        rig.ctx.enemies = { alive: [{ position: V(-9, 0, -7) }] } as unknown as Ctx['enemies'];
        for (let i = 0; i < 18; i++) doors.update(1 / 60);
        flush();
        expect(copyDoor()).toBeNull();
      } finally {
        rig.ctx.enemies = enemies;
        doors.reset();
        flush();
      }
    });

    it('loses actual collision at the hit, then sheds a leaf on losing both hinges, blasts and resets', () => {
      const doors = world.objects.doors!;
      doors.reset();
      flush();
      shoot(-9.6, 1.4);
      expect(copyDoor()).toBeNull();
      expect(copyDoor(-9.6, 2)).toBeTruthy();
      shoot(-10.04, 0.5);
      expect(copyDoor(-9.6, 2)).toBeTruthy();
      shoot(-10.04, 2.2);
      expect(copyDoor(-9.6, 2)).toBeNull();
      expect(doors.mesh.children.filter(m => m.name === 'Door • broken timber').length).toBeGreaterThan(0);
      expect(copyDoor(-8.5)).toBeTruthy();
      world.objects.damageExplosivesInRadius(V(-8.5, 1.4, -6), 2, 200, 'test');
      tick();
      expect(copyDoor(-8.5)).toBeNull();
      const boards = doors.mesh.children.filter(m => m.name === 'Door • broken timber');
      expect(boards.length).toBeGreaterThan(4);
      const start = boards.map(m => m.position.clone());
      tick(14);
      expect(boards.some((m, i) => m.position.distanceTo(start[i]!) > 0.1)).toBe(true);
      world.reset();
      expect(doors.mesh.getObjectByName('Door • broken timber')).toBeUndefined();
      flush();
      expect(copyDoor()).toBeTruthy();
      expect(copyDoor(-8.5)).toBeTruthy();
    });

    it('allows a run straight through the fountain, clears blood and dries on leaving', () => {
      const water = world.objects.water!, cleanBlood = vi.fn();
      const old = rig.ctx.viewmodel;
      rig.ctx.viewmodel = { cleanBlood } as unknown as Ctx['viewmodel'];
      const blade = { bloody: true };
      Object.assign(rig.ctx.weapons, { katanaSheath: blade });
      rig.player.reset();
      rig.player.teleport(V(5, 0.04, 41), 0);
      tick(6);
      expect(water.washing).toBe(false);
      rig.input.simulate('forward', true);
      tick(90);
      rig.input.simulate('forward', false);
      expect(rig.player.position.z).toBeLessThan(28.5);
      expect(cleanBlood).toHaveBeenCalledWith('wash');
      expect(blade.bloody).toBe(false);
      expect(water.washing).toBe(false);
      expect(water.wetness).toBeGreaterThan(0.8);
      water.update(15);
      expect(water.wetness).toBe(0);
      rig.ctx.viewmodel = old;
    });
  });

  describe('the breakables', () => {
    const props = () => world.objects.props;
    const step = (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) props().update(1 / 60); };
    const of = (kind: string) => props().props.filter(p => p.kind === kind);
    const booms: { radius: number; damage: number }[] = [];

    it('places every kind, in a budget of draws', () => {
      const kinds = new Set(props().props.map(p => p.kind));
      for (const k of ['monitor', 'chair', 'plant', 'divider', 'pane', 'copier', 'rack', 'cooler', 'extinguisher', 'vending', 'microwave', 'generator', 'gasline']) {
        expect(kinds.has(k as never), k).toBe(true);
      }
      expect(props().count).toBeGreaterThan(300);
      let meshes = 0;
      props().root.traverse(o => { if ((o as THREE.InstancedMesh).isInstancedMesh && !o.name.startsWith('debris')) meshes++; });
      expect(meshes).toBeLessThan(45);
      console.info('breakables', JSON.stringify({ props: props().count, meshes, panes: of('pane').length, chairs: of('chair').length }));
    });

    it('breaks a monitor on a round: its collider goes, its wreck stays', () => {
      const m = of('monitor')[0]!;
      const collider = m.collider!;
      expect(world.objects.damageExplosive(collider, 5, 'test')).toBe(false);
      expect(m.alive).toBe(true);
      world.objects.damageExplosive(collider, 20, 'test');
      expect(m.alive).toBe(false);
      expect(m.collider).toBeNull();
    });

    it('shatters a storefront pane and opens the nav through it', () => {
      const pane = of('pane').find(p => Math.abs(p.spec.z - plan.B.z1) < 0.1 && p.spec.y < 2)!;
      const before = Array.from(nav().blocked).reduce((a, b) => a + b, 0);
      world.objects.damageExplosive(pane.collider!, 50, 'test');
      expect(pane.alive).toBe(false);
      expect(Array.from(nav().blocked).reduce((a, b) => a + b, 0)).toBeLessThan(before);
    });

    it('chains: one server rack takes the row with it, and every blast is a real one', () => {
      const off = (world as unknown as { ctx: Ctx }).ctx;
      const listener = (e: { radius: number; damage: number }) => booms.push(e);
      off.events.on('world:explosion', listener);
      const racks = of('rack').filter(p => p.spec.y === 0);
      const first = racks[0]!;
      world.objects.damageExplosivesInRadius(first.p.clone().setY(1), 1.5, 1000, 'test');
      step(4);
      const down = racks.filter(p => !p.alive).length;
      expect(down).toBeGreaterThan(racks.length * 0.8);
      expect(booms.length).toBeGreaterThanOrEqual(down);
      expect(booms.every(b => b.radius >= 2 && b.damage >= 20)).toBe(true);
      // The burnt racks still stand: their colliders and their nav blocks stay.
      expect(racks.every(p => p.alive || p.collider)).toBe(true);
    });

    it('sets off the gas line valve by valve, and not the server room through its wall', () => {
      world.objects.reset();
      const yard = of('gasline').filter(p => p.spec.x < -28);
      const racks = of('rack').filter(p => p.spec.y === 0);
      world.objects.damageExplosive(yard[0]!.collider!, 100, 'test');
      step(3);
      expect(yard.every(p => !p.alive)).toBe(true);
      expect(racks.every(p => p.alive)).toBe(true);
    });

    it('caps the chairs that tumble at once, and settles them', () => {
      const chairs = of('chair').filter(p => p.alive && p.collider);
      for (const c of chairs.slice(0, 40)) world.objects.damageExplosive(c.collider!, 5, 'test');
      const moving = (props() as unknown as { moving: unknown[] }).moving.length;
      expect(moving).toBeLessThanOrEqual(24);
      for (let t = 0; t < 8; t += 1 / 60) { physics.step(1 / 60); props().update(1 / 60); }
      expect((props() as unknown as { moving: unknown[] }).moving.length).toBe(0);
      expect(chairs.slice(0, 40).every(c => c.collider)).toBe(true);
    });

    it('puts everything back on a new run', () => {
      world.objects.reset();
      expect(props().props.every(p => p.alive && p.collider)).toBe(true);
    });
  });

  // -----------------------------------------------------------------------------------------------
  // The parkour lines, played: the real Player, keys pressed as a person would.
  // -----------------------------------------------------------------------------------------------
  describe('the parkour lines', () => {
    const ALL: readonly Action[] = ['forward', 'back', 'left', 'right', 'jump', 'dash', 'slide'];
    type Body = Rig['player'] & { climbing: boolean; clinging: boolean; position: THREE.Vector3; yaw: number };
    const body = () => rig.player as Body;
    const frames = (n: number) => { for (let i = 0; i < n; i++) rig.step(); };
    const hold = (a: Action, down = true) => rig.input.simulate(a, down);
    const tap = (a: Action) => { hold(a); rig.step(); hold(a, false); };
    const until = (done: () => boolean, seconds: number): boolean => {
      for (let t = 0; t < seconds; t += 1 / 60) { if (done()) return true; rig.step(); }
      return done();
    };
    const face = (x: number, z: number) => { const p = body().position; body().yaw = Math.atan2(-(x - p.x), -(z - p.z)); };
    function place(x: number, y: number, z: number, lx: number, lz: number): void {
      for (const a of ALL) hold(a, false);
      rig.input.consumeLook();
      rig.player.reset();
      rig.player.teleport(V(x, y + 0.05, z), 0);
      face(lx, lz);
      frames(6);
    }
    /** Runs toward (x, z) with W held, steering, pressing jump once when `jumpAt` says so, until `done`. */
    function run(x: number, z: number, jumpAt: () => boolean, done: () => boolean, seconds = 4, second?: () => boolean): void {
      hold('forward');
      let jumped = false, again = false;
      until(() => {
        face(x, z);
        if (!jumped && jumpAt()) { tap('jump'); jumped = true; }
        else if (jumped && !again && second?.()) { tap('jump'); again = true; }
        return done();
      }, seconds);
      hold('forward', false);
    }
    /** A jump at the face ahead with W held: the climb, and the mantle at its top. */
    function climbAhead(seconds = 3): void {
      hold('forward');
      tap('jump');
      until(() => body().climbing, 1);
      until(() => !body().climbing && !body().clinging && body().grounded, seconds);
      hold('forward', false);
    }
    const on = (y: number) => Math.abs(body().position.y - y) < 0.25 && body().grounded;

    const landed = (name: string, y: number) => expect(on(y), name + ' ' + body().position.toArray().map(v => v.toFixed(2))).toBe(true);

    it('takes the car park shortcut from the flowerbed to the ticket roof and both parking levels', () => {
      place(55.2, 0.9, 27.86, 55.2, 20);
      climbAhead();
      landed('ticket roof', 3.24);
      place(55.2, 3.24, 21.8, 55.2, 15);
      run(55.2, 15, () => true, () => body().position.z < 19.25 && body().grounded);
      landed('deck', plan.LV.f2);
      place(56.7, 3.24, 23.4, 61, 23.4);
      climbAhead();
      landed('first enclosure', 5.72);
      place(60, 5.72, 23.4, 64, 23.4);
      run(64, 23.4, () => true, () => on(7.86));
      landed('upper enclosure', 7.86);
      place(62.35, 7.86, 21.8, 62.35, 14);
      run(62.35, 14, () => true, () => body().position.z < 19.25 && body().grounded);
      landed('garage roof', plan.LV.roof);
    });

    it('crosses the service yard from the pallets over the container to the scaffold', () => {
      place(-43.4, 1.08, 0.55, -37, 0.55);
      run(-37, 0.55, () => true, () => on(2.58));
      landed('container', 2.58);
      place(-39, 2.58, 0.55, -29, 0.55);
      run(-29, 0.55, () => body().position.x > -36.35, () => body().position.x > -31.6 && body().grounded);
      landed('scaffold', 2.2);
    });

    it('jumps from the loading dock through the gap in the fire escape railing', () => {
      place(13.3, 1.02, -27.2, 13.3, -19);
      run(13.3, -19, () => true, () => on(3.13));
      landed('parcel cages', 3.13);
      place(13.3, 3.13, -24.6, 13.3, -19);
      run(13.3, -19, () => body().position.z > -23.8, () => body().position.z > -21 && body().grounded);
      landed('fire escape', plan.LV.f2);
    });

    it('climbs the plaza: planter, canopy, gondola, in at the broken window', () => {
      // Off the planter, up the fin under the canopy's east end.
      place(12.2, 0.9, 20.3, 0, 20.3);
      climbAhead();
      expect(on(plan.CANOPY.top), `canopy, at ${body().position.toArray().map(v => v.toFixed(2))}`).toBe(true);
      // Along the canopy and over the 2 m gap onto the gondola.
      place(6, plan.CANOPY.top, 21.4, 20, 18.9);
      run(16, 18.9, () => body().position.x > 10.3, () => body().position.x > 14 && body().grounded, 4);
      expect(on(parkour.GONDOLA.y), `gondola, at ${body().position.toArray().map(v => v.toFixed(2))}`).toBe(true);
      // In over the sill.
      run(20, 15, () => body().position.z < 18.6, () => body().position.z < 17 && body().grounded, 4);
      expect(body().position.z < 17.4 && body().position.y < plan.LV.f2 + 1.3, `inside, at ${body().position.toArray().map(v => v.toFixed(2))}`).toBe(true);
    });

    it('climbs the scaffold to the Director\'s bay and to the roof', () => {
      const S = parkour.SCAFFOLD, x = (S.x0 + S.x1) / 2;
      place(S.x0 - 1.2, 0, 1, S.x1, 1);
      climbAhead();
      expect(on(2.2), `T1, at ${body().position.toArray().map(v => v.toFixed(2))}`).toBe(true);
      // Up the end of the third tier, a jump and a climb.
      place(x, 2.2, -1.2, x, -6);
      climbAhead(4);
      expect(on(6.6), `T3, at ${body().position.toArray().map(v => v.toFixed(2))}`).toBe(true);
      // Down to the first floor's run and in at the bay.
      place(x, 6.6, -6, x, -12);
      run(x, -12, () => false, () => body().position.z < -11 && body().grounded, 4);
      run(-26, -12, () => false, () => body().position.x > -26.5, 4);
      expect(on(plan.LV.f2), `bay, at ${body().position.toArray().map(v => v.toFixed(2))}`).toBe(true);
      // From the third tier up the wall to the roof.
      place(S.x1 - 0.5, 6.6, -5, S.x1 + 3, -5);
      climbAhead(4);
      expect(body().position.y, `roof, at ${body().position.toArray().map(v => v.toFixed(2))}`).toBeGreaterThan(plan.LV.roof - 0.1);
    });

    it('runs the sign across the gap to the car park roof, which a plain jump cannot cross', () => {
      const S = parkour.SIGN;
      // A run and one jump well away from the sign falls into the lane.
      place(18, plan.LV.roof, 2, 40, 2);
      run(46, 2, () => body().position.x > 26.6, () => body().grounded && body().position.x > 29.5, 4);
      expect(body().position.y, 'a plain jump falls').toBeLessThan(plan.LV.f2 + 0.5);
      // Along either face of the sign: a jump over the parapet, then strafing into the wall as the run takes.
      for (const side of [1, -1]) {
        const z = S.z + side * 0.7, into = side > 0 ? 'left' : 'right';
        place(18, plan.LV.roof, z, 46, z);
        let ran = false, jumped = false, again = false, f = 0;
        const trace: string[] = [];
        hold('forward');
        until(() => {
          const p = body().position;
          face(46, z);
          if (!jumped && p.x > 26.6) { tap('jump'); jumped = true; hold(into); }
          if (jumped && !again && p.x > 38) { tap('jump'); again = true; }
          if (f++ % 6 === 0) trace.push(`${p.toArray().map(v => v.toFixed(1)).join(',')} g${+body().grounded} w${+body().wallRunning}`);
          ran ||= body().wallRunning;
          return body().grounded && p.x > 30;
        }, 5);
        hold('forward', false);
        hold(into, false);
        expect(ran, `wall ran, side ${side}: ${trace.join(' | ')}`).toBe(true);
        // The roof or what stands on it: clipping the parapet's edge can throw him up onto the stair head.
        expect(body().position.y > plan.LV.roof - 0.1 && body().position.x > plan.PARK.x0, `car park roof, side ${side}, at ${body().position.toArray().map(v => v.toFixed(2))}`).toBe(true);
      }
    });

    it('reaches the perch on the tower from the AC unit', () => {
      place(-17, 11, -2.6, -17, -7);
      climbAhead();
      expect(on(parkour.PERCH.y), `perch, at ${body().position.toArray().map(v => v.toFixed(2))}`).toBe(true);
    });
  });

  it('lets a round find every sign on a wall before the wall behind it', () => {
    const { items } = world.objects.props.parts as unknown as { items: { q: THREE.Quaternion; mid: THREE.Vector3; skin: number; whole: { handle: number }[] }[] };
    const signs = items.filter(i => i.skin), out = V(0, 0, 0);
    expect(signs.length).toBeGreaterThan(100);
    const lost = signs.filter(i => {
      out.set(0, 0, 1).applyQuaternion(i.q);
      const hit = physics.raycast(i.mid.clone().addScaledVector(out, 0.45), out.clone().negate(), 0.6, CG.World);
      return !i.whole.some(c => c.handle === hit?.collider?.handle);
    });
    expect(lost.map(i => i.mid.toArray().map(v => v.toFixed(2)).join())).toEqual([]);
  });

  it('stops sheltering a man once the furniture he hides behind is shot away, and shelters him again after a reset', async () => {
    const { CoverMap } = await import('../../../enemies/outpost/cover');
    const cover = new CoverMap(physics), f = world.objects.props.parts, gone: THREE.Vector3[] = [];
    (world as unknown as { ctx: Ctx }).ctx.events.on('world:coverGone', c => gone.push(c.position.clone()));
    // The records room's cabinets, from the front.
    const cabinet = f.items.filter(i => i.whole.length && i.mid.distanceTo(V(-12, 0.7, -1.4)) < 1.5)[0]!;
    const out = V(0, 0, 1).applyQuaternion(cabinet.q), man = cabinet.mid.clone().addScaledVector(out, -0.1).setY(0), foe = cabinet.mid.clone().addScaledVector(out, 4);
    const spot = { position: man } as unknown as import('../../../enemies/outpost/cover').CoverSpot;
    man.addScaledVector(out, 0.0);
    const flush = () => (physics as unknown as { flushQueries(): void }).flushQueries();
    expect(cover.protectedFrom(spot, foe)).toBe(true);
    for (const p of cabinet.parts) f.hitById(p.id, 5000, foe);
    flush();
    expect(gone.length).toBeGreaterThan(0);
    expect(cover.protectedFrom(spot, foe)).toBe(false);
    world.objects.reset();
    flush();
    expect(cover.protectedFrom(spot, foe)).toBe(true);
  });
});
