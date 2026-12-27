/**
 * The Office coming apart (docs/notes/world.md, "The Office comes apart"): what holds what, what a blast does and does not do,
 * and that a flat office is still a map. The building is the real one, on Rapier, with the real nav sample.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CG, type Ctx } from '../../../core/contracts';
import type { StructuralNode } from '../../destruction';
import type { NavKeeper } from '../../navKeeper';
import { ofTower } from '../../structuralFrame';

let world: import('../../World').World;
let plan: typeof import('./plan');
let physics: Ctx['physics'];
let game: { ctx: Ctx };
let player: { readonly position: THREE.Vector3; teleport(at: THREE.Vector3, yaw: number): void };
let whole: { drawn: number[]; colliders: number; nodes: number; nav: number; spawns: number[][] };

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const HUB = V(5, 0, 10);
const destruction = () => world.objects.destruction;
const office = () => destruction().getCluster('office')!;
const keeper = () => (world as unknown as { keeper: NavKeeper }).keeper;
const nodes = (kind: string) => office().nodes.filter(n => n.id.startsWith(kind));
const standing = (kind: string) => nodes(kind).filter(n => n.state === 'intact');

/** The building on its own clock, without the rest of the game. */
function run(seconds: number): void {
  for (let i = 0; i < seconds * 60; i++) {
    destruction().update(1 / 60);
    world.objects.doors!.update(1 / 60);
    physics.step(1 / 60);
    if (i > 60 && office().frame!.idle && destruction().activeDynamicBodies === 0) break;
  }
}
const route = (from: THREE.Vector3, to: THREE.Vector3): number => {
  world.navGraph.setTarget(to);
  world.navGraph.settle();
  return world.navGraph.pathDistance(from);
};
const colliders = (): number => { let n = 0; physics.world.forEachCollider(() => { n++; }); return n; };
/** Every triangle the still map draws, boiled down to a number a mesh. */
const drawn = (): number[] => (office().frame as unknown as { skin: { meshes: { mesh: THREE.Mesh | null }[] } }).skin.meshes.map(({ mesh }) => {
  let sum = 0;
  if (mesh) for (const i of mesh.geometry.index!.array) sum = (Math.imul(sum, 31) + i) | 0;
  return sum;
});
/** Takes members away as a blast would, without the blast. */
const remove = (list: StructuralNode[]): void => {
  const frame = office().frame as unknown as { shed(n: StructuralNode, from: null): void };
  for (const n of list) frame.shed(n, null);
};
/** A standing player fits all the way along this line, stepping over what a step takes. */
const fits = (a: THREE.Vector3, b: THREE.Vector3): boolean =>
  !physics.sweepCapsule(a, 0.45, 0.42, b.clone().sub(a), CG.World);

beforeAll(async () => {
  vi.stubGlobal('location', { search: '?map=office' });
  const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { World } = await import('../../World');
  const { createHeadlessGame } = await import('../../../player/testkit/headless');
  plan = await import('./plan');
  const headless = await createHeadlessGame(() => {});
  game = headless;
  (game.ctx as unknown as { weapons: unknown }).weapons = { occupy: () => {} };
  physics = game.ctx.physics;
  // Out on the street: rubble waits for whoever stands in it.
  player = headless.player as unknown as typeof player;
  player.teleport(V(-12, 0.02, 50), 0);
  world = new World(game.ctx);
  (game.ctx as Ctx).world = world;
  await world.build();
  physics.step(1 / 60);
  whole = { drawn: drawn(), colliders: colliders(), nodes: office().nodes.length, nav: world.navGraph.nodeCount, spawns: world.spawnPoints.map(s => s.position.toArray()) };
}, 180000);

afterEach(() => { world.reset(); physics.step(1 / 60); });

describe('the Office comes apart', () => {
  it('stands as built, with every part carried', () => {
    run(1);
    expect(office().nodes.filter(n => n.state !== 'intact')).toEqual([]);
    expect(standing('facade').length).toBeGreaterThan(200);
    expect(standing('floor').length).toBeGreaterThan(200);
  });

  it('ignores grenades, launcher grenades and rifle rounds', () => {
    const wall = standing('partition')[0]!;
    for (const source of ['grenade', 'mgl', 'frag']) for (let i = 0; i < 20; i++) destruction().blast(wall.basePos, 8, 200, source);
    for (let i = 0; i < 60; i++) office().frame!.hit(standing('facade')[0]!, 40, 'rifle', standing('facade')[0]!.basePos);
    run(1);
    expect(drawn()).toEqual(whole.drawn);
    expect(office().nodes.length).toBe(whole.nodes);
    expect(office().nodes.every(n => n.state === 'intact' && n.hp === n.maxHp)).toBe(true);
  });

  it('loses nothing to any shotgun or rifle, Hellfire rounds or not, and only what they hit to the big bores', async () => {
    const { WEAPONS } = await import('../../../weapons/data');
    // A partition, an outer bay, a core wall and a column, shot in the middle of the side that faces out.
    const targets = () => ['partition', 'facade', 'core', 'column'].map(kind => standing(kind).find(n => n.basePos.x < 28 && n.basePos.y < 4 && !n.isFractureCell)!);
    const at = (n: StructuralNode) => destruction().surface(n, n.basePos.clone().add(V(n.half.x < n.half.z ? 3 : 0, 0, n.half.x < n.half.z ? 0 : 3)), V(0, 0, 0)).clone();
    /** `rounds` as Combat lands them: each marks the wall, and a bursting one goes off there as well. */
    const shoot = (n: StructuralNode, rounds: number, damage: number, source: string, blast = 0) => {
      const p = at(n);
      for (let i = 0; i < rounds; i++) {
        const live = office().nodes.find(c => c.state === 'intact' && c.origId === n.origId && destruction().distanceTo(c, p) < 0.15);
        if (live) world.objects.damageExplosive((live as unknown as { collider: RAPIER.Collider }).collider, damage, source, p);
        if (blast) world.objects.damageExplosivesInRadius(p, blast, damage, source);
      }
    };
    for (const id of ['shotgun', 'thresher', 'deuce', 'billhook', 'mattock', 'ultramag', 'awl', 'furrow', 'buzzsaw', 'metalstorm'] as const) {
      const gun = WEAPONS[id];
      for (const n of targets()) {
        shoot(n, gun.magSize * gun.pellets * 3, gun.damage, id);
        shoot(n, gun.magSize * gun.pellets, gun.damage * 1.25, id, 2);
      }
    }
    // Nor do the server racks a stray round sets off, one after another. A gas line is another matter.
    for (const n of targets()) for (let i = 0; i < 24; i++) world.objects.damageExplosivesInRadius(at(n), 5, 100, 'barrel');
    run(1);
    expect(office().nodes.length).toBe(whole.nodes);
    expect(office().nodes.every(n => n.state === 'intact' && n.hp === n.maxHp)).toBe(true);

    for (const n of targets()) {
      shoot(n, WEAPONS.sabot.magSize * 3, WEAPONS.sabot.damage, 'sabot');
      shoot(n, WEAPONS.autocannon.magSize * 3, WEAPONS.autocannon.damage, 'autocannon', 5);
    }
    run(12);
    const lost = new Set(office().nodes.filter(n => n.state !== 'intact').map(n => n.origId));
    expect(lost.size).toBeGreaterThan(1);
    expect(lost.size).toBeLessThan(16);
    expect(nodes('floor').filter(n => n.state !== 'intact' && !n.isFractureCell).length).toBeLessThan(4);
  });

  it('opens a hole a player and the nav go through with one rocket', () => {
    const outside = V(-15, 0, 21), inside = V(-15, 0, 14.5);
    const before = route(outside, inside);
    destruction().blast(V(-15, 1.3, 18.3), 8, 100, 'rocket');
    run(1);
    // What was broken out has left the hole, not wedged in it.
    expect(office().nodes.filter(n => n.state === 'falling' && n.basePos.y > 2 && n.mesh!.position.y > n.basePos.y - 0.4).map(n => n.id)).toEqual([]);
    run(7);
    const ways = [-1, -0.5, 0, 0.5, 1].filter(dx => fits(V(-15 + dx, 1.3, 20), V(-15 + dx, 1.3, 16.4)));
    expect(ways.length).toBeGreaterThan(0);
    keeper().finish();
    expect(route(outside, inside)).toBeLessThan(before / 2);
    // One rocket is one hole: the building stands.
    expect(standing('facade').length).toBeGreaterThan(nodes('facade').length * 0.8);
    expect(nodes('floor').filter(n => n.state !== 'intact').length).toBeLessThan(8);
  });

  it('drops a floor when the walls and columns under it go, and not when its partitions do', () => {
    const under = (n: StructuralNode) => n.basePos.y < 4 && n.basePos.x < -14 && n.basePos.z > -7;
    remove(standing('partition').filter(under));
    run(6);
    const floor = () => office().nodes.filter(n => n.id.startsWith('floor') && n.basePos.y < 5 && n.basePos.x < -18 && n.basePos.z > 2 && n.state === 'intact').length;
    const had = floor();
    expect(had).toBeGreaterThan(4);
    expect(nodes('floor').every(n => n.state === 'intact')).toBe(true);
    remove(office().nodes.filter(n => n.state === 'intact' && n.supportRole === 'load_bearing' && under(n)));
    run(12);
    expect(floor()).toBe(0);
    // The far wing never noticed.
    expect(office().nodes.filter(n => n.basePos.x > 14 && n.state !== 'intact')).toEqual([]);
  });

  it('keeps its tower while the east wing goes, and loses it with the west', () => {
    const { frame } = office(), carriers = () => ['facade', 'core', 'column'].flatMap(standing).filter(n => n.basePos.y < 9), high = () => office().nodes.filter(n => n.state === 'intact' && ofTower(office().spec.tower!, n, 2));
    const all = high().length;
    expect(all).toBeGreaterThan(700);
    remove(carriers().filter(n => n.basePos.x > 4));
    run(12);
    expect(frame!.toppled).toBe(false);
    expect(high().length).toBe(all);
    remove(carriers().filter(n => n.basePos.x < -4));
    run(24);
    expect(frame!.toppled).toBe(true);
    expect(frame!.idle).toBe(true);
    expect(high().map(n => n.id)).toEqual([]);
    // It lies inside the map, out over the open plaza, and none of it hangs in the air.
    const { min, max } = world.bounds, rubble = frame!.breaks().rubble;
    expect(rubble.every(([x, , z]) => x > min.x && x < max.x && z > min.z && z < max.z)).toBe(true);
    // Which 170 pieces are kept is chance, so ask for no more than well clear of the front wall (z 18).
    expect(rubble.some(([, y, z]) => y < 0.5 && z > 21)).toBe(true);
    expect(destruction().activeDynamicBodies).toBe(0);
    world.reset();
    physics.step(1 / 60);
    expect(high().length).toBe(all);
    expect(frame!.toppled).toBe(false);
    expect(colliders()).toBe(whole.colliders);
  }, 60000);

  it('breaks its tower at the storey that loses its supports: everything above it goes, a room blown open is only a hole', () => {
    const t = office().spec.tower!, storey = (n: number) => office().nodes.filter(m => m.state === 'intact' && m.supportRole === 'load_bearing' && ofTower(t, m, n) && !ofTower(t, m, n + 1));
    // Two rockets on the ninth floor open it to the sky and leave the tower standing.
    for (const x of [-14, -10]) destruction().blast(V(x, plan.towerY(8) + 1.6, -5.4), 8, 100, 'rocket');
    run(6);
    expect(office().frame!.toppled).toBe(false);
    expect(office().nodes.filter(n => n.state !== 'intact' && ofTower(t, n, 9)).length).toBeGreaterThan(1);
    world.reset();
    physics.step(1 / 60);
    // Four in ten of a storey's supports gone: it holds. Then the rest of them.
    const level = 6, list = storey(level), some = list.filter((_, i) => i % 5 < 2);
    remove(some);
    run(6);
    expect(office().frame!.toppled).toBe(false);
    remove(storey(level).filter((_, i) => i % 3 < 2));
    run(24);
    expect(office().frame!.toppled).toBe(true);
    expect(office().nodes.filter(n => n.state === 'intact' && ofTower(t, n, level + 1)).map(n => n.id)).toEqual([]);
    // Nothing that stood on those floors was left behind in the air.
    expect(world.objects.props.props.filter(p => p.swept).length).toBeGreaterThan(100);
    world.reset();
    physics.step(1 / 60);
    expect(world.objects.props.props.every(p => p.alive && !p.swept)).toBe(true);
    expect(colliders()).toBe(whole.colliders);
  }, 60000);

  it('drops what hangs on the outside with the wall that holds it', () => {
    const { ESCAPE, CANOPY, BRIDGE } = plan;
    // The part, by its kind and a point in it, and where the wall behind it goes.
    const cases: [string, THREE.Vector3, (p: THREE.Vector3) => boolean][] = [
      ['deck', V((CANOPY.x0 + CANOPY.x1) / 2, CANOPY.top - 0.1, CANOPY.z0 + 2), p => p.z > 17 && p.x > 0 && p.x < 10 && p.y > 3],
      ['deck', V((ESCAPE.land1[0] + ESCAPE.land1[1]) / 2, 4.3, (ESCAPE.z0 + ESCAPE.z1) / 2), p => p.z < -17 && p.x > 8 && p.x < 20 && p.y < 4.4],
      ['deck', V(-30, 4.35, 10), p => p.x < -27 && p.z > 4 && p.z < 16 && p.y < 5],
      // The sign goes with the post on either roof.
      ['sign', V(34, 12, -13.6), p => p.x > 40.4 && p.x < 41 && Math.abs(p.z + 13.6) < 0.2 && p.y > 9],
      ['sign', V(34, 12, -13.6), p => p.x > 26.7 && p.x < 27.4 && Math.abs(p.z + 13.6) < 0.2 && p.y > 9],
      ['floor', V(34, BRIDGE.roof - 0.1, -10), p => p.x > 29 && p.x < 39 && p.z > -9 && p.y > 4.5 && p.y < 5.4],
      ['deck', V(43, 11.9, -5), p => p.x < 41 && p.z > -10 && p.z < -2 && p.y > 9],
    ];
    for (const [kind, at, where] of cases) {
      const part = nodes(kind).reduce((a, b) => (destruction().distanceTo(a, at) <= destruction().distanceTo(b, at) ? a : b));
      expect(destruction().distanceTo(part, at), part.id).toBeLessThan(0.5);
      // Bays away from it make no difference.
      remove(standing('facade').filter(n => n.basePos.distanceTo(at) > 24 && n.basePos.y > 5).slice(0, 3));
      run(1);
      expect(part.state, part.id).toBe('intact');
      remove(office().nodes.filter(n => n !== part && n.state === 'intact' && where(n.basePos)));
      run(8);
      expect(office().byId.get(part.id)?.state ?? 'gone', part.id).not.toBe('intact');
      world.reset();
      physics.step(1 / 60);
      expect(colliders(), part.id).toBe(whole.colliders);
    }
  }, 60000);

  it('stands every column of the car park over the one below, off the slab and up to the next', () => {
    const { PARK, LV } = plan, columns = nodes('column').filter(n => n.basePos.x > PARK.x0 - 0.5);
    const at = (n: StructuralNode) => [n.basePos.x, n.basePos.z, n.half.x, n.half.z].map(v => +v.toFixed(3)).join();
    const [low, high] = [columns.filter(n => n.basePos.y < LV.f2), columns.filter(n => n.basePos.y > LV.f2)];
    expect(low.length).toBe(14);
    expect(high.map(at).sort()).toEqual(low.map(at).sort());
    for (const n of high) expect([n.basePos.y - n.half.y, n.basePos.y + n.half.y].map(v => +v.toFixed(3))).toEqual([LV.f2, LV.roof - 0.4]);
    // Round the edge, all as far in from the edge of the slab.
    const inset = (v: number, a: number, b: number) => +Math.min(v - a, b - v).toFixed(3);
    for (const n of low.filter(n => n.half.x < 0.35)) {
      const x = inset(n.basePos.x, PARK.x0, PARK.x1), z = inset(n.basePos.z, PARK.z0, PARK.z1);
      expect([x, z > 5 ? x : z]).toEqual([0.45, 0.45]);
    }
  });

  it('hangs the billboard clear of both parapets, with the poster at its full 11.6 by 5.6 m', async () => {
    const { SIGN: S } = await import('./parkour'), coping = plan.PARAPET + 0.1;
    expect([S.x1 - S.x0, S.y1 - S.y0].map(v => +v.toFixed(2))).toEqual([13.2, 6.4]);
    // As it is drawn, both faces.
    const poster = new THREE.Box3();
    for (const { mesh } of (office().frame as unknown as { skin: { meshes: { mesh: THREE.Mesh | null }[] } }).skin.meshes) if (mesh?.name.startsWith('hoarding:')) poster.expandByObject(mesh, true);
    const size = poster.getSize(V(0, 0, 0));
    expect([size.x, size.y].map(v => +v.toFixed(2))).toEqual([11.6, 5.63]);
    expect(poster.min.y).toBeGreaterThan(coping + 0.5);
    expect(poster.min.x).toBeGreaterThan(S.x0 + 0.5);
    expect(poster.max.x).toBeLessThan(S.x1 - 0.5);
    // Air under the face over either parapet, and between the girder's ends and the parapets' sides.
    expect(S.y0).toBeGreaterThan(coping + 0.15);
    for (const x of [S.x0 + 0.1, 28, 28.25, 40, S.x1 - 0.1]) for (const z of [-0.14, 0, 0.14]) {
      const hit = physics.raycast(V(x, S.y0 - 0.01, S.z + z), V(0, -1, 0), 6, CG.World)!;
      expect(hit.point.y, `under the sign at ${x}`).toBeLessThan(coping + 0.01);
    }
    for (const [x, way] of [[S.girder.x0 - 0.01, -1], [S.girder.x1 + 0.01, 1]] as const) {
      const hit = physics.raycast(V(x, S.girder.y0 + 0.1, S.z), V(way, 0, 0), 3, CG.World)!;
      expect(hit.distance).toBeGreaterThan(0.15);
    }
  });

  it('takes the whole car park down with its columns, and leaves a length of ramp to walk on', () => {
    const { PARK } = plan, park = (n: StructuralNode) => n.basePos.x > PARK.x0 - 0.5;
    // One column is the bays over it, and no more.
    remove(standing('column').filter(n => park(n) && n.basePos.y < 4 && Math.hypot(n.basePos.x - 46, n.basePos.z) < 1));
    run(6);
    const lost = new Set(nodes('floor').filter(n => park(n) && n.state !== 'intact').map(n => n.origId)).size;
    expect(lost).toBeGreaterThan(2);
    expect(lost).toBeLessThan(14);
    for (let i = 0; i < 3; i++) destruction().blast(V(PARK.ramp1.x, 1.6, 5), 8, 100, 'rocket');
    run(8);
    const { wrecks } = office().frame!.breaks();
    expect(wrecks.filter(w => w[0].startsWith('ramp')).length).toBeGreaterThan(0);
    remove(standing('column').filter(n => park(n) && n.basePos.y < 4));
    run(16);
    expect(['floor', 'column', 'parapet'].flatMap(k => standing(k as StructuralNode['kind'])).filter(park)).toEqual([]);
    // The building next door still stands.
    expect(standing('facade').length).toBeGreaterThan(nodes('facade').length * 0.95);
  }, 60000);

  it('loses the length of ramp a charge is on and the ones below that hung from it, and the scaffold bays over the legs it takes', () => {
    const charge = (x: number, y: number, z: number) => { destruction().blast(V(x, y, z), 10.5, 420, 'satchel'); run(6); };
    const ids = (kind: string) => standing(kind).map(n => n.id);
    const [foot, low, hit, ...above] = nodes('ramp').sort((a, b) => a.basePos.y - b.basePos.y);
    charge(hit!.basePos.x, hit!.basePos.y + 0.3, hit!.basePos.z);
    expect(ids('ramp')).toContain(foot!.id);
    expect(ids('ramp')).not.toContain(low!.id);
    expect(ids('ramp')).not.toContain(hit!.id);
    expect(ids('ramp')).toContain(above.at(-1)!.id);
    const bays = () => standing('deck').filter(n => n.basePos.x < -28.6 && n.basePos.x > -31.6).map(n => n.basePos.z);
    expect(bays()).toContain(10);
    charge(-30, 0.1, 10);
    expect(bays().filter(z => z > 5)).toEqual([]);
    expect(bays().length).toBeGreaterThan(3);
    // They lie on their sides out in the yard, and do not sit back up against the wall.
    const bay = (office().frame as unknown as { lying: { at: THREE.Vector3; wreck?: { id: string; turn: THREE.Quaternion } }[] }).lying
      .filter(l => l.wreck?.id.startsWith('deck') && l.at.x < -28);
    expect(bay.length).toBeGreaterThan(0);
    expect(bay.filter(l => l.wreck!.turn.angleTo(new THREE.Quaternion()) < 1 || l.at.x > -31).map(l => [l.wreck!.id, l.at.x])).toEqual([]);
  });

  it('puts out a fire with the floor it burns on', () => {
    const { fire } = world.objects, floor = standing('floor').find(n => n.basePos.y > 3 && n.basePos.y < 5 && Math.hypot(n.basePos.x + 14, n.basePos.z - 4) < 4)!;
    const top = floor.basePos.clone().setY(floor.basePos.y + floor.half.y + 0.05);
    fire.spillFuel(top, V(0, 1, 0), 1, 'oil', 0.9);
    fire.addHeat(top, 1.5, 5);
    expect(fire.activeCount).toBeGreaterThan(0);
    remove([floor]);
    expect(fire.activeCount).toBe(0);
  });

  it('leaves the ticket office lying whole, on what still holds it, until a rocket clears it away', () => {
    const wrecks = () => office().frame!.breaks().wrecks.map(w => w[0].split('@')[0]!);
    const rocket = (x: number, y: number, z: number) => { destruction().blast(V(x, y, z), 8, 100, 'rocket'); run(4); };
    // The roof comes to rest on its posts and the booth, and does not outlast them.
    rocket(51, 3.3, 23);
    expect(wrecks()).toEqual(['deck']);
    remove([...standing('post'), ...standing('cabin')].filter(n => n.basePos.z > 20 && n.basePos.x < 57));
    run(1);
    expect(wrecks()).toEqual([]);
    for (let i = 0; i < 2; i++) rocket(62.3, 2, 24.5);
    expect(wrecks()).toEqual(['cabin']);
    const [id, x, y, z] = office().frame!.breaks().wrecks[0]!;
    rocket(x, y, z);
    expect(office().frame!.breaks().wrecks.map(w => w[0])).not.toContain(id);
  });

  it('has the street under every storey of it, for a nuke to go through to', async () => {
    const { trueGround } = await import('../../../progression/callins/nuke');
    for (const [x, y, z] of [[-16, 57.5, -12], [-22, 57.5, -8], [10, 9, 0], [40, 5, -5], [0, 4.4, 5]] as const) {
      expect(trueGround({ physics, world } as unknown as Ctx, V(x, y, z), V(0, 0, 0)).y, `${x},${y},${z}`).toBeLessThan(0.6);
    }
  });

  it('is gone as the wave of a nuke passes, not seconds after it', () => {
    destruction().nukeSweep(V(0, 0, 0), 340);
    const left = () => office().nodes.filter(n => n.state === 'intact').length, all = left();
    run(0.5);
    expect(left()).toBeLessThan(all * 0.2);
    run(0.4);
    expect(left()).toBe(0);
    expect(destruction().activeDynamicBodies).toBeGreaterThan(30);
  });

  it('flattens to rubble that is still a map, and comes back exactly', () => {
    destruction().nukeSweep(V(0, 0, 0), 340);
    run(30);
    const cluster = office(), frame = cluster.frame!;
    // Nothing is left hanging: what stands, stands by the same rules as the day it was built.
    expect(frame.idle).toBe(true);
    expect(cluster.nodes.filter(n => n.state === 'tilting' || n.state === 'falling')).toEqual([]);
    expect(standing('floor').filter(n => n.basePos.y > 3)).toEqual([]);
    // No collider is left behind by a piece that has gone.
    const orphans: string[] = [];
    for (const n of cluster.nodes) {
      const { collider } = n as unknown as { collider: RAPIER.Collider | null };
      if (n.state !== 'intact' && collider?.isValid() && collider.isEnabled()) orphans.push(n.id);
    }
    expect(orphans).toEqual([]);
    // Nor a pile of rubble or a door.
    expect(frame.breaks().rubble.filter(([x, y, z, cubic]) => y > 3 && cubic > 0.35 && x < plan.PARK.x1 && x > plan.B.x0 && Math.abs(z) < plan.B.z1)).toEqual([]);
    expect(world.objects.doors!.doors.flatMap(d => d.leaves).filter(l => l.count)).toEqual([]);

    keeper().finish();
    const { navGraph } = world;
    for (const e of plan.ENTRANCES) expect(route(V(e[0], e[1], e[2]), V(-20, 0, -10)), e.join()).toBeLessThan(400);
    const p = V(0, 0, 0);
    for (const s of world.spawnPoints.filter(s => s.kind === 'ground')) expect(navGraph.nearest(s.position, 2, p), s.position.toArray().join()).toBe(true);
    // The ground itself: a chair may well have come to rest on the spot.
    const furniture = new Set<unknown>(world.objects.props.props.map(p => p.collider?.handle));
    for (const s of world.pickupSpots) {
      const hit = physics.raycast(s.clone().setY(s.y + 1), V(0, -1, 0), 2, CG.World, c => !furniture.has(c.handle));
      expect(Math.abs((hit?.point.y ?? NaN) - s.y), s.toArray().join()).toBeLessThan(0.7);
    }

    world.reset();
    physics.step(1 / 60);
    expect(drawn()).toEqual(whole.drawn);
    expect(office().nodes.length).toBe(whole.nodes);
    expect(office().nodes.every(n => n.state === 'intact' && n.hp === n.maxHp)).toBe(true);
    expect(colliders()).toBe(whole.colliders);
    expect(world.navGraph.nodeCount).toBe(whole.nav);
    expect(world.spawnPoints.map(s => s.position.toArray())).toEqual(whole.spawns);
  });

  it('leaves nothing in the air once the building has gone, tells the squads, and puts it all back', () => {
    const { props } = world.objects, { parts } = props, heard = vi.fn();
    const carriers = (world.objects as unknown as { carriers: { update(): void; count: number } }).carriers;
    const off = (world.objects as unknown as { ctx: Ctx }).ctx.events.on('world:coverGone', heard);
    const inside = (p: THREE.Vector3) => p.x > plan.B.x0 - 1 && p.x < plan.B.x1 + 1 && Math.abs(p.z) < plan.B.z1 + 1;
    // The panes, hung lamps and signs all know what holds them.
    expect(carriers.count).toBeGreaterThan(900);
    remove([...office().nodes]);
    for (let i = 0; i < 16 * 60; i++) { destruction().update(1 / 60); carriers.update(); props.update(1 / 60); physics.step(1 / 60); }
    expect(heard).toHaveBeenCalled();
    const under = (p: THREE.Vector3, own: RAPIER.Collider | null = null) => physics.raycast(p, V(0, -1, 0), 40, CG.World, c => c !== own)?.distance ?? 99;
    expect(props.props.filter(p => p.alive && p.kind === 'pane' && inside(p.p) && p.p.y > 1).length).toBe(0);
    // From its middle: one that landed on its head has its foot, where `p` is, in the air.
    const held = (o: (typeof props.props)[number]) => {
      const { half, cy } = o.def, down = half.reduce((h, r, i) => h + Math.abs(V(0, 0, 0).setComponent(i, r).applyQuaternion(o.q).y), 0);
      return under(V(0, cy, 0).applyQuaternion(o.q).add(o.p), o.collider) - down;
    };
    expect(props.props.filter(p => p.alive && inside(p.p) && held(p) > 1.2).map(p => [p.kind, p.p.y])).toEqual([]);
    // Shelves on the ground floor may stand; what was fixed above it or stood upstairs may not.
    expect(parts.parts.filter(p => p.state < 3 && inside(p.c) && p.item.anchor.y > 1.3).map(p => [p.spec.stuff, p.c.toArray(), p.item.anchor.toArray()])).toEqual([]);
    expect(parts.parts.filter(p => p.state === 4 && inside(p.p) && under(p.p) > p.half.length() + 0.4).length).toBe(0);
    off?.();
    world.reset();
    physics.step(1 / 60);
    expect(props.props.every(p => p.alive && p.p.y === p.spec.y)).toBe(true);
    expect(parts.parts.every(p => p.state === 0)).toBe(true);
    expect(colliders()).toBe(whole.colliders);
  });

  it('breaks the same way twice, and a fresh map takes on the broken state', () => {
    const attack = () => {
      destruction().blast(V(-15, 1.3, 18.3), 8, 100, 'rocket');
      destruction().blast(V(20, 4.2, 6), 10.5, 420, 'satchel');
      destruction().blast(V(-28.6, 3.4, 8), 8, 100, 'rocket');
      run(12);
      return destruction().structuralBreaks();
    };
    const first = attack();
    world.reset();
    const second = attack();
    expect(second.office!.cuts).toEqual(first.office!.cuts);
    expect([...second.office!.gone].sort()).toEqual([...first.office!.gone].sort());
    expect(first.office!.wrecks.length).toBeGreaterThan(0);
    world.reset();
    destruction().applyBreaks(JSON.parse(JSON.stringify(first)) as typeof first);
    const again = destruction().structuralBreaks().office!;
    expect([...again.gone].sort()).toEqual([...first.office!.gone].sort());
    expect(again.wrecks).toEqual(first.office!.wrecks);
  });

  it('puts the whole map back under a run that goes on, twice, and leaves nobody and nothing inside it', () => {
    const { ctx } = game;
    const at = (x: number, y: number, z: number) => ({ position: V(x, y, z), groundY: y, groundSampleAt: new THREE.Vector2(), char: {} });
    const floor = standing('floor').find(n => n.basePos.y > 3 && n.basePos.y < 5 && n.basePos.x < 20 && Math.hypot(n.basePos.x - 14, n.basePos.z - 4) < 4)!.basePos.clone();
    const wall = standing('core')[2]!.basePos.clone();
    let laid: (THREE.Vector3 | null)[] = [];
    for (let time = 0; time < 2; time++) {
      destruction().nukeSweep(V(0, 0, 0), 340);
      run(40);
      keeper().finish();
      expect(standing('floor')).toEqual([]);
      // In a wall, in the lift shaft, in a floor, on a heap that is about to go, and one out in the street who is fine.
      const men = [at(wall.x, 0, wall.z), at(4, 0, -16), at(floor.x, floor.y - 0.9, floor.z), at(-12, 0.02, 48)];
      const crate = { position: V(wall.x, 0.1, wall.z), active: true };
      Object.assign(ctx.render, { decals: { clear: () => {}, add: () => {}, stampScorchFloor: () => {} } });
      Object.assign(ctx, {
        enemies: { alive: men, debris: { clear: () => {} } }, progression: { pickups: [crate] },
        gore: { resettle: (place: (p: THREE.Vector3) => THREE.Vector3 | null) => { laid = [V(wall.x, 0.1, wall.z), V(-12, 1.4, 48), V(-12, 0.05, 48)].map(p => place(p)?.clone() ?? null); } },
      });
      player.teleport(V(floor.x, floor.y - 0.9, floor.z), 0);
      world.restore();
      expect(drawn()).toEqual(whole.drawn);
      expect(colliders()).toBe(whole.colliders);
      expect(office().nodes.length).toBe(whole.nodes);
      expect(office().nodes.every(n => n.state === 'intact')).toBe(true);
      expect(world.navGraph.nodeCount).toBe(whole.nav);
      expect(world.spawnPoints.map(s => s.position.toArray())).toEqual(whole.spawns);
      const near = V(0, 0, 0);
      for (const p of [...men.map(m => m.position), player.position, crate.position]) {
        expect(world.blocked(p), p.toArray().join()).toBe(false);
        expect(world.navGraph.nearest(p, 1.3, near), p.toArray().join()).toBe(true);
      }
      expect(men[3]!.position.toArray()).toEqual([-12, 0.02, 48]);
      expect(world.blocked(laid[0]!, 0.15, 0.5)).toBe(false);
      expect(laid[1]!.y).toBeLessThan(0.1);
      expect(laid[2]).toBeNull();
    }
    player.teleport(V(-12, 0.02, 50), 0);
  }, 60000);
});

describe('what stands outside on its own', () => {
  /** All of the world's own things on the game's clock: what a lost piece carried comes down with it. */
  const live = (seconds: number): void => {
    const time = game.ctx.time as unknown as { dt: number; elapsed: number };
    for (let i = 0; i < seconds * 60; i++) { time.dt = 1 / 60; time.elapsed += 1 / 60; world.objects.update(); physics.step(1 / 60); }
    time.dt = 0;
  };
  const boom = (x: number, y: number, z: number, source = 'rocket') => world.objects.damageExplosivesInRadius(V(x, y, z), source === 'satchel' ? 10.5 : 8, source === 'satchel' ? 420 : 100, source);
  const untouched = () => { world.reset(); physics.step(1 / 60); return colliders() === whole.colliders && JSON.stringify(drawn()) === JSON.stringify(whole.drawn); };

  it('lamp posts and gate masts go over to one rocket, and their light goes out', () => {
    type Lamp = { light: { position: THREE.Vector3; intensity: number }; full: number };
    const lamps = (world.objects.props as unknown as { parts: { lamps: Lamp[] } }).parts.lamps;
    const posts = standing('post').filter(n => n.half.y > 2.9 && n.basePos.y < 5); // the sign's two stand on the roofs
    expect(posts.length).toBe(16);
    const lit = posts.map(p => lamps.find(l => Math.abs(l.light.position.y - p.basePos.y * 2) < 1.5 && Math.hypot(l.light.position.x - p.basePos.x, l.light.position.z - p.basePos.z) < 3.4)!);
    expect(new Set(lit).size).toBe(16);
    for (const p of posts) boom(p.basePos.x + 0.4, 0.4, p.basePos.z);
    live(2);
    expect(posts.filter(p => p.state === 'intact')).toEqual([]);
    for (const l of lit) expect(l.light.intensity).toBeLessThan(l.full * 0.3);
    expect(untouched()).toBe(true);
    for (const l of lit) expect(l.light.intensity).toBe(l.full);
  });

  it('the lamps on the car park\'s roof stand on it, go over with a rocket and go out', () => {
    type Lamp = { light: { position: THREE.Vector3; intensity: number }; full: number };
    const lamps = (world.objects.props as unknown as { parts: { lamps: Lamp[] } }).parts.lamps, { PARK, LV } = plan;
    const posts = standing('post').filter(n => n.basePos.x > PARK.x0 + 1 && n.basePos.y > LV.roof && n.half.y > 2.5);
    expect(posts.length).toBe(4);
    for (const p of posts) expect(p.basePos.y - p.half.y).toBeCloseTo(LV.roof, 2);
    const lit = posts.map(p => lamps.find(l => l.light.position.y > LV.roof + 3 && Math.hypot(l.light.position.x - p.basePos.x, l.light.position.z - p.basePos.z) < 1.5)!);
    expect(new Set(lit).size).toBe(4);
    for (const p of posts) boom(p.basePos.x + 0.4, LV.roof + 0.6, p.basePos.z);
    live(2);
    expect(posts.filter(p => p.state === 'intact')).toEqual([]);
    for (const l of lit) expect(l.light.intensity).toBeLessThan(l.full * 0.3);
    expect(untouched()).toBe(true);
  });

  type Item = { mid: THREE.Vector3; parts: { state: number; spec: { stuff: string } }[] };
  const things = (x: number, z: number, reach: number) => (world.objects.props as unknown as { parts: { items: Item[] } }).parts.items.filter(i => i.mid.y < 4 && Math.hypot(i.mid.x - x, i.mid.z - z) < reach);
  /** How many parts have come away. */
  const off = (items: Item[]) => items.flatMap(i => i.parts).filter(p => p.state > 2).length;

  it('the shelter loses its glass, its roof and the notices on it; the fountain rim, bins, benches, bollards and crates break one by one', () => {
    const shelter = things(-37, 48.5, 3.4), rim = things(plan.FOUNTAIN.x, plan.FOUNTAIN.z, 5.3);
    expect(shelter.map(i => i.parts.length).sort()).toEqual([1, 1, 6]);
    expect(rim.length).toBe(48);
    boom(-36, 0.6, 47.6);
    boom(0.6, 0.5, 36);
    live(1);
    expect(off(shelter)).toBeGreaterThanOrEqual(7);
    // A gap to walk through, not the whole ring.
    expect(off(rim)).toBeGreaterThan(4);
    expect(off(rim)).toBeLessThan(16);
    for (const [x, z, reach, count] of [[16, 38.6, 0.5, 7], [22, 30, 0.5, 11], [23, 35.5, 0.4, 1], [21, 45.4, 1.1, 1], [-56.3, 6, 3, 3], [-43.2, 0.6, 0.6, 6]] as const) {
      const there = things(x, z, reach);
      expect(there.reduce((n, i) => n + i.parts.length, 0), `${x},${z}`).toBe(count);
      boom(there[0]!.mid.x, 0.5, there[0]!.mid.z + 1);
      if (count === 3 && reach > 1) boom(-56, 0.5, 7);
      live(0.2);
      expect(off(there), `${x},${z}`).toBe(count);
    }
    expect(untouched()).toBe(true);
    expect(off([...shelter, ...rim])).toBe(0);
  });

  it('everything of steel or concrete out there goes to two rockets, and nothing is left standing on what went', () => {
    const { x0, x1, z0, z1 } = plan.PARK;
    const out = office().nodes.filter(n => ['hull', 'cabin', 'pier', 'post'].some(k => n.id.startsWith(k)) && n.basePos.y < 5
      && !(n.basePos.x > x0 && n.basePos.x < x1 && n.basePos.z > z0 && n.basePos.z < z1));
    // Six lamps, ten masts, the canopy's post and fin, two at the ticket office; the pen's wall in six; two dumpsters, five condensers, five
    // crates, two readers; the booth, two plant boxes, two enclosures, and the dock's two blocks with its cages.
    expect(out.length).toBe(20 + 6 + 14 + 8);
    for (let i = 0; i < 2; i++) { for (const n of out) boom(n.basePos.x + n.half.x, 0.5, n.basePos.z); live(0.3); }
    live(2);
    expect(out.filter(n => n.state === 'intact').map(n => n.id)).toEqual([]);
    expect(standing('deck').filter(n => Math.hypot(n.basePos.x - 13.3, n.basePos.z + 24.2) < 1)).toEqual([]);
    // They lie on their sides, instead of rocking and sitting down again as if nothing had happened. The pen's slab is ground: it stays.
    // How many crumble instead is down to the dice; a fallen roof (`deck`) does lie flat, and a post may lean on it.
    const lying = (office().frame as unknown as { lying: { wreck?: { id: string; turn: THREE.Quaternion } }[] }).lying;
    const wrecks = lying.flatMap(l => (l.wreck && !l.wreck.id.startsWith('deck') ? [l.wreck] : []));
    expect(wrecks.length).toBeGreaterThan(15);
    expect(wrecks.filter(w => w.turn.angleTo(new THREE.Quaternion()) < 0.2).map(w => w.id)).toEqual([]);
    expect(physics.raycast(V(-37, 2, -7), V(0, -1, 0), 4)!.point.y).toBeCloseTo(0.25, 2);
    expect(untouched()).toBe(true);
  });
});
