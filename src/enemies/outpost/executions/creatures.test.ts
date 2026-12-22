/**
 * Executions on the swarm's creatures: a real EnemyManager with no Outpost and the Juggernaut's system attached, as in the
 * Sump and the Crucible. Stand-ins only for the body, gore, the floor, the player and the hands.
 */
import * as THREE from 'three';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../characters/archetypes';
import { HumanoidBone as HB } from '../../../characters/rig';
import { ACTIVE, pickContract } from '../../../contracts/select';
import type { CharacterInstance, Ctx, DamageInfo } from '../../../core/contracts';
import type { EnemyId } from '../../../core/gameplay';
import { makeCtx } from '../../../sandbox/harness';
import { noop } from '../../../core/stubs';
import { ENEMIES } from '../../data';
import type { Enemy } from '../../Enemy';
import { EnemyManager } from '../../EnemyManager';
import { soldierOf } from '../soldier';
import { CREATURE_FIT, CREATURE_SCENES, CreatureHost, executingOn, standIn } from './creatures';
import { placeholder } from './placeholder';
import { EXEC_IDS, type ExecId, type ExecScene } from './scene';

const HELD: readonly EnemyId[] = ['hound', 'juggernaut', 'misprint', 'titan', 'damaged_titan', 'remainder', 'skitter'];

function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  root.updateMatrixWorld(true);
  const calls = new Proxy({} as Record<string, unknown>, { get: (t, k: string) => (t[k] ??= k === 'recoveryPose' || k === 'crawling' || k === 'dazed' ? undefined : vi.fn()) });
  return { archetype: id, rig, root, bones, severed: new Set(), anim: calls, hitFlash: vi.fn(), setBloodiness: vi.fn(), setBurn: vi.fn(), setFrost: vi.fn(),
    isFractured: () => false, attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop), release: vi.fn(), setLod: vi.fn(), hideLimb: vi.fn(), addWound: vi.fn(),
    setEmber: vi.fn(), setBurnOrigin: vi.fn() } as unknown as CharacterInstance;
}

function game(contract: 'sump' | 'sump_works' | 'crucible') {
  Object.assign(ACTIVE, pickContract(contract, null));
  let down = false;
  const body = { led: false, standing: false, landed: true, groundY: 0 };
  const holdDown = vi.fn();
  const gore = new Proxy({ owns: () => false, wound: () => false, sever: () => null, handedBack: () => null, rising: () => false,
    downed: () => (down ? body : null), holdDown } as Record<string, unknown>,
  { get: (t, k: string) => (t[k] ??= vi.fn(() => null)) });
  const explode = vi.fn();
  const ray = (o: THREE.Vector3, d: THREE.Vector3, max: number, _m: number, out: { distance: number; point: THREE.Vector3 }) => {
    const t = d.y < 0 ? o.y / -d.y : Infinity;
    if (t > max) return false;
    out.distance = t;
    out.point.set(o.x + d.x * t, 0, o.z + d.z * t);
    return true;
  };
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: () => {}, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
    physics: { raycast: () => null, raycastInto: ray, overlapCapsule: () => false, sweepCapsule: () => null, radialListeners: new Set(), bandListeners: new Set(), preStep: new Set() } as unknown as Ctx['physics'],
  });
  const player = {
    position: new THREE.Vector3(0, 0, 6), eye: new THREE.Vector3(0, 1.62, 6), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    yaw: 0, pitch: 0, health: 40, maxHealth: 100, armor: 20, armorCap: 200, alive: true, state: 'ground', parked: false, grace: 0,
    grounded: true, sliding: false, wallRunning: false, speed: 0, crouched: false, interceptor: null, airAssassinateExec: null as unknown,
    park(feet: THREE.Vector3) { player.parked = true; player.position.copy(feet); },
    unpark(g: number) { player.parked = false; player.grace = g; },
    carry(feet: THREE.Vector3) { player.position.copy(feet); player.eye.copy(feet); player.eye.y += 1.62; },
    teleport: vi.fn(), heal(n: number) { player.health += n; }, addArmor(n: number) { player.armor += n; }, takeDamage: vi.fn(),
  };
  const side = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), pose: new Float32Array(20), trigger: 0, shown: false });
  const bone = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
  const arm = { bones: [bone(), bone(), bone(), bone()] };
  const hands = { owns: false, L: side(), R: side(), endL: new THREE.Vector3(0, -2, 0), endR: new THREE.Vector3(0, -2, 0), own(on: boolean) { hands.owns = on; },
    setProp: vi.fn(), setHand: vi.fn(), solve: vi.fn(), propShown: () => false, prop: vi.fn(), arm: () => arm };
  const weapons = { current: 'smg', setHolstered: vi.fn(), meleeHold: null as { offer(): boolean } | null, execOwnsStomp: false, instinctExec: null as unknown };
  Object.assign(ctx, {
    player, weapons, combat: { explode }, progression: { isActive: () => false },
    viewmodel: { execHands: hands, toView: (w: THREE.Vector3, o: THREE.Vector3) => o.copy(w) },
    hud: { follow: vi.fn(() => () => {}), feed: vi.fn(), hold: vi.fn(), marker: vi.fn(() => () => {}), callout: vi.fn(), seat: vi.fn() },
  });
  const manager = new EnemyManager(ctx);
  (manager as unknown as { telegraphs: unknown }).telegraphs = noop('telegraphs');
  const x = manager.executions;
  // The order EnemyManager.init runs them in.
  x.init();
  manager.juggernautExecutions.init();
  x.scenes = EXEC_IDS.map(id => (id === 'stomp' ? { ...placeholder(id), bodies: ['floor', 'downed'] as const } : placeholder(id)));
  const w = (manager as unknown as { w: { now: number } }).w;
  const spawn = (id: EnemyId): Enemy => {
    const e = manager.spawn(id, new THREE.Vector3(0, 0, 4.4))! as Enemy;
    Object.assign(e, { entrance: 'none', yaw: 0, airborne: false, perched: false });
    e.char.root.position.copy(e.position);
    e.char.root.updateMatrixWorld(true);
    e.center.copy(e.position).setY(1);
    return e;
  };
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      Object.assign(ctx.time, { dt: 1 / 60, playerDt: 1 / 60 });
      ctx.time.elapsed += 1 / 60;
      ctx.time.playerElapsed += 1 / 60;
      ctx.time.frame++;
      w.now = ctx.time.elapsed;
      x.update();
      (x as unknown as { late(): void }).late();
    }
  };
  /** Gore has it on its back on the floor, or on its feet again. */
  const lie = (on = true) => {
    down = on;
    for (const e of manager.alive) {
      const hips = e.char.bones[HB.hips]!;
      hips.position.y = on ? 0.2 : e.char.rig.bones[HB.hips]!.offset[1];
      hips.rotation.x = on ? -Math.PI / 2 : 0;
      e.char.root.updateMatrixWorld(true);
    }
  };
  return { ctx, manager, x, player, weapons, hands, spawn, run, explode, lie, body, holdDown };
}

const saved = { ...ACTIVE };
afterAll(() => { Object.assign(ACTIVE, saved); });

describe('executions on creatures', () => {
  let g: ReturnType<typeof game>;
  beforeEach(() => { g = game('sump'); });

  it('are there with no Outpost, chained by the Juggernaut, and leave the plain stomp to the kick', () => {
    expect(g.manager.outpost).toBeNull();
    expect(g.weapons.meleeHold).not.toBe(g.x.hold);
    expect(g.weapons.execOwnsStomp).toBe(false);
    expect(g.weapons.instinctExec).toBeNull();
    expect(g.player.airAssassinateExec).toBeNull();
    const e = g.spawn('husk');
    e.health = e.maxHealth * 0.5;
    g.lie();
    g.run(0.2);
    // Through the Juggernaut's own wrapper, as the F key asks.
    expect(g.weapons.meleeHold!.offer()).toBe(true);
  });

  it.each(['husk', 'spitter', 'butcher', 'bloater', 'howler', 'lurker', 'turned_bailiff', 'clone_haywire', 'bomber', 'burner'] as const)(
    'stomps a hurt %s on the floor, in the Crucible too, for health and armour', id => {
      g = game('crucible');
      const e = g.spawn(id);
      e.health = e.maxHealth * 0.5;
      g.lie();
      g.run(0.2);
      expect(g.x.focused?.e === e).toBe(true);
      expect(g.x.startOn(standIn(e), 'stomp')).toBe(true);
      expect(executingOn(e)).toBe(true);
      expect(soldierOf(e)).toBeUndefined();
      g.run(0.8);
      expect(e.alive).toBe(false);
      expect(executingOn(e)).toBe(false);
      expect(g.player.health).toBeGreaterThan(40);
      expect(g.player.armor).toBeGreaterThan(20);
      expect(g.player.parked).toBe(false);
      expect(g.hands.owns).toBe(false);
      expect(g.explode).not.toHaveBeenCalled();
    });

  it('keeps the gates: healthy, scripted, pinned, carried, perched and airborne are no targets', () => {
    const e = g.spawn('husk');
    g.lie();
    g.run(0.2);
    expect(g.x.focused).toBeNull();
    e.health = e.maxHealth * 0.5;
    g.run(0.2);
    expect(g.x.focused?.e === e).toBe(true);
    for (const key of ['scriptedNpc', 'pinned', 'carried'] as const) {
      e[key] = true;
      g.run(0.2);
      expect(g.x.focused, key).toBeNull();
      e[key] = false;
    }
    g.lie(false);
    e.health = e.maxHealth * 0.3;
    e.airborne = true;
    g.run(0.2);
    expect(g.x.focused).toBeNull();
    e.airborne = false;
    g.run(0.2);
    expect(g.x.focused?.e === e).toBe(true);
    // A lurker on its ceiling, a howler on its ledge: still coming in.
    e.entrance = 'perched' as Enemy['entrance'];
    g.run(0.2);
    expect(g.x.focused).toBeNull();
  });

  it.each(HELD)('never a %s', id => {
    const e = g.spawn(id);
    e.health = e.maxHealth * 0.1;
    g.lie();
    g.run(0.2);
    expect(g.x.focused).toBeNull();
  });

  it('the allowlist: the Sump gets its table, the Crucible the stomp alone, and a new scene reaches nobody', () => {
    const scenes = [...EXEC_IDS, 'brandNew' as ExecId].map(id => ({ id }) as ExecScene);
    const ids = (contract: 'sump' | 'sump_works' | 'crucible', id: EnemyId) => {
      Object.assign(ACTIVE, pickContract(contract, null));
      return new CreatureHost(g.x.w, g.manager).scenesFor(id, scenes).map(s => s.id);
    };
    for (const id of Object.keys(CREATURE_SCENES) as EnemyId[]) {
      expect(ids('crucible', id)).toEqual(['stomp']);
      expect(new Set(ids('sump_works', id))).toEqual(new Set(['stomp', ...CREATURE_SCENES[id]!]));
    }
    expect(ids('sump', 'husk').length).toBeGreaterThan(1);
    expect(ids('sump', 'trooper')).toEqual(['stomp']);
  });

  it('the table: no grenade near a tank, no back takedown on the butcher or the bloater, no held-back body', () => {
    for (const [id, list] of Object.entries(CREATURE_SCENES) as [EnemyId, readonly ExecId[]][]) {
      expect(HELD).not.toContain(id);
      if (ENEMIES[id].tank) expect(list).not.toContain('grenade');
      if (id === 'butcher' || id === 'bloater') expect(list.filter(s => s.startsWith('takedown'))).toEqual([]);
    }
    for (const id of Object.keys(CREATURE_FIT) as EnemyId[]) expect(HELD).not.toContain(id);
  });

  it('an execution never bursts a tank; any other death still does', () => {
    const kill = (source: string, victim: boolean) => {
      const e = g.spawn('bloater');
      if (victim) standIn(e).executing = 'stomp';
      const at = e.center.clone();
      const d: DamageInfo = { amount: 1e5, type: 'melee', point: at, dir: new THREE.Vector3(0, 0, -1), force: 1, source: source as DamageInfo['source'], region: 'head', bone: HB.head };
      vi.spyOn(Math, 'random').mockReturnValue(0);
      g.manager.model.kill(e, d, 'head', null);
      vi.restoreAllMocks();
    };
    kill('execute_stomp', true);
    expect(g.explode).not.toHaveBeenCalled();
    kill('melee', false);
    expect(g.explode).toHaveBeenCalledTimes(1);
    // Caught in the blast of someone else's execution.
    kill('execute_grenade', false);
    expect(g.explode).toHaveBeenCalledTimes(2);
  });

  /** A stomp on a lurker whose head goes `metres` away from the player, evenly, before the boot lands. */
  const topple = (metres: number) => {
    const e = g.spawn('lurker');
    e.health = e.maxHealth * 0.5;
    g.lie();
    g.run(0.2);
    expect(g.x.startOn(standIn(e), 'stomp')).toBe(true);
    g.run(1 / 60);
    const head = e.char.bones[HB.head]!.getWorldPosition(new THREE.Vector3());
    const off = head.sub(g.player.position).setY(0).normalize().multiplyScalar(metres / 18);
    const from = g.player.position.clone();
    for (let i = 0; i < 18 && executingOn(e); i++) {
      e.char.root.position.add(off);
      e.char.root.updateMatrixWorld(true);
      g.run(1 / 60);
    }
    g.run(0.8);
    return { e, went: g.player.position.distanceTo(from) };
  };

  it('goes with a head that topples away, and still lets a body go that leaves for good', () => {
    const near = topple(0.85);
    expect(near.e.alive).toBe(false);
    expect(g.player.health).toBeGreaterThan(40);
    g = game('sump');
    const far = topple(3);
    expect(far.e.alive).toBe(true);
    expect(g.player.health).toBe(40);
  });

  it('has hold of a body on the floor for its scene, and lets go of it when the body falls away all the same', () => {
    const e = g.spawn('lurker');
    e.health = e.maxHealth * 0.5;
    g.lie();
    g.run(0.2);
    expect(g.holdDown).not.toHaveBeenCalled();
    expect(g.x.startOn(standIn(e), 'stomp')).toBe(true);
    expect(g.holdDown.mock.calls).toEqual([[e.char, true]]);
    // Off a ledge: no floor under it. No kill, no reward, its own again.
    g.body.landed = false;
    g.run(0.05);
    expect(executingOn(e)).toBe(false);
    expect(e.alive).toBe(true);
    expect(g.player.health).toBe(40);
    expect(g.holdDown).toHaveBeenLastCalledWith(e.char, false);
  });
});
