/**
 * The Gaff's hook on a body (hook.ts), on the real EnemyManager, Outpost, damage model and executions; stand-ins for the body,
 * gore, the floor, the player and the hands, as in executions.test.ts.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidBone as HB } from '../characters/rig';
import { ACTIVE, pickContract, type ActiveContract } from '../contracts/select';
import type { CharacterInstance, Ctx } from '../core/contracts';
import type { EnemyId, HookStep } from '../core/gameplay';
import { makeCtx } from '../sandbox/harness';
import { EnemyManager } from './EnemyManager';
import { armoured } from './hook';
import type { Outpost } from './outpost';
import { allowedScenes } from './outpost/executions/pick';
import type { Executions } from './outpost/executions';
import { SCENES } from './outpost/executions/registry';
import { GAFF_IDS, type PickFacts } from './outpost/executions/scene';
import type { Soldier } from './outpost/soldier';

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
  const anim = { flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(), getUp: vi.fn(), setLocomotion: vi.fn(),
    update: vi.fn(), setPosture: vi.fn(), scriptPosture: vi.fn(), blendFrom: vi.fn() };
  return { archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), setBurn: vi.fn(), setFrost: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop), release: vi.fn(), setLod: vi.fn(), hideLimb: vi.fn(), addWound: vi.fn() } as unknown as CharacterInstance;
}

/** A player: parked means untouchable, then `grace` seconds more, as Player.takeDamage has it. */
function standInPlayer(ctx: { events: Ctx['events'] }) {
  const p = {
    position: new THREE.Vector3(0, 0, 6), eye: new THREE.Vector3(0, 1.62, 6), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    yaw: 0, pitch: 0, health: 40, maxHealth: 100, armor: 20, armorCap: 200, alive: true, state: 'ground', parked: false, grace: 0,
    grounded: true, sliding: false, wallRunning: false, speed: 0, crouched: false, interceptor: null as unknown,
    park(feet: THREE.Vector3) { p.parked = true; p.position.copy(feet); },
    unpark(g: number) { p.parked = false; p.grace = g; },
    carry(feet: THREE.Vector3) { if (!p.parked) return; p.position.copy(feet); p.eye.copy(feet); p.eye.y += 1.62; },
    teleport(at: THREE.Vector3) { p.position.copy(at); },
    heal(n: number) { p.health = Math.min(p.maxHealth, p.health + n); },
    addArmor(n: number) { p.armor = Math.min(p.armorCap, p.armor + n); },
    takeDamage(d: { amount: number }) {
      if (p.parked || p.grace > 0) return;
      p.health -= d.amount;
      ctx.events.emit('player:damaged', { amount: d.amount, type: 'bullet' });
    },
  };
  return p;
}

/** A flat floor at y 0 and nothing else. */
const physics = {
  raycast: (o: THREE.Vector3, d: THREE.Vector3) => (d.y < -0.5 ? { distance: o.y, point: new THREE.Vector3(o.x, 0, o.z), normal: new THREE.Vector3(0, 1, 0) } : null),
  raycastInto: (o: THREE.Vector3, d: THREE.Vector3, max: number, _mask: number, out: { distance: number; point: THREE.Vector3 }) => {
    // The floor at y 0, and only within the ray's length.
    if (d.y >= 0) return false;
    const t = o.y / -d.y;
    if (t > max) return false;
    out.distance = t;
    out.point.set(o.x + d.x * t, 0, o.z + d.z * t);
    return true;
  },
  overlapCapsule: () => false,
  sweepCapsule: () => null,
  radialListeners: new Set(), bandListeners: new Set(), preStep: new Set(),
};

/** The two-hand layer as the core drives it (the rig's real one needs a renderer). */
function standInHands() {
  const side = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), pose: new Float32Array(20), trigger: 0, shown: false });
  const bone = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
  const arm = { bones: [bone(), bone(), bone(), bone()] };
  return {
    owns: false, L: side(), R: side(), endL: new THREE.Vector3(0, -2, 0), endR: new THREE.Vector3(0, -2, 0),
    own(on: boolean) { this.owns = on; },
    setProp: vi.fn(), setHand: vi.fn(), solve: vi.fn(), propShown: () => false, prop: vi.fn(), arm: () => arm,
    /** Which hands were drawn on a frame of the scene (the late solve), each frame. */
    drawn: [] as string[],
  };
}

let saved: ActiveContract;
beforeAll(() => {
  saved = { ...ACTIVE };
  Object.assign(ACTIVE, pickContract('outpost', null));
});
afterAll(() => {
  Object.assign(ACTIVE, saved);
});

function game() {
  const gore = { wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown: vi.fn(() => false), downed: vi.fn((): unknown => null),
    handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), blowOut: vi.fn(),
    vaporize: vi.fn(), owns: () => false, fling: vi.fn(() => true), giveBack: vi.fn(() => true) };
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: () => {}, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
    physics: physics as unknown as Ctx['physics'],
  });
  const player = standInPlayer(ctx);
  (ctx as { player: unknown }).player = player;
  const hands = standInHands();
  const weapons = { current: 'gaff', setHolstered: vi.fn(), meleeHold: null as unknown };
  (ctx as { weapons: unknown }).weapons = weapons;
  (ctx as { viewmodel: unknown }).viewmodel = { execHands: hands, holster: vi.fn(), spatter: vi.fn(), toView: (w: THREE.Vector3, o: THREE.Vector3) => o.copy(w) };
  (ctx as { progression: unknown }).progression = { isActive: () => false, award: vi.fn() };
  const hud = { follow: vi.fn(() => () => {}), feed: vi.fn(), hold: vi.fn(), marker: vi.fn(() => () => {}), callout: vi.fn(), seat: vi.fn() };
  (ctx as { hud: unknown }).hud = hud;
  const manager = new EnemyManager(ctx);
  const o = manager.outpost as Outpost;
  o.init();
  const x = o.executions as Executions;
  const w = (manager as unknown as { w: { now: number } }).w;
  const at = new THREE.Vector3(0, 0, 4);
  const man = (id: EnemyId = 'trooper', where = at): Soldier => {
    const squad = o.muster(1, where.clone());
    const e = o.enlistInto(squad, id, where.clone())!;
    // Face the player at +Z (enlistInto defaults toward the origin, which puts his back to the player at z = 6).
    e.yaw = 0;
    return o.soldierOf(e)!;
  };
  /** One frame of player time: the system's update, then its late part as the renderer would call it. */
  const frame = (dt = 1 / 60) => {
    ctx.time.dt = ctx.time.playerDt = dt;
    ctx.time.elapsed += dt;
    ctx.time.playerElapsed += dt;
    ctx.time.frame++;
    w.now = ctx.time.elapsed;
    // What the AI knows of the player (prisoners.ts reads it), as EnemyManager.update refreshes it each frame.
    (manager as unknown as { sensePlayer(): void }).sensePlayer();
    if (player.grace > 0) player.grace = Math.max(0, player.grace - dt);
    x.update();
    (x as unknown as { late(): void }).late();
    if (hands.owns) hands.drawn.push(`${hands.L.shown ? 'L' : '-'}${hands.R.shown ? 'R' : '-'}`);
  };
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) frame(); };
  const events: Record<string, number> = {};
  for (const name of ['enemy:killed', 'enemy:executed', 'execution:start', 'execution:kill', 'execution:end', 'prisoner:refused'] as const) {
    events[name] = 0;
    ctx.events.on(name, () => { events[name]!++; });
  }
  return { ctx, manager, o, x, player, weapons, hands, hud, man, frame, run, events, gore };
}

const DIR = new THREE.Vector3(0, 0, -1);
const at = new THREE.Vector3(), along = new THREE.Vector3();

/** The hook in his chest from the front, as the harpoon would call it. */
function bite(g: ReturnType<typeof game>, s: Soldier) {
  const e = s.e;
  return g.manager.hooks.bite(e, e.center.clone().add(new THREE.Vector3(0, 0.05, 0.15)), DIR, 'chest', HB.chest);
}
/** The trigger held (or not) for up to `seconds`: the weapon's step, then the frame. */
function reel(g: ReturnType<typeof game>, seconds: number, held = true): HookStep {
  for (let t = 0; t < seconds; t += 1 / 60) {
    const step = g.manager.hooks.step(1 / 60, held, g.player.eye, at, along);
    if (step !== 'on') return step;
    g.frame();
  }
  return 'on';
}

describe('the grapple hook', () => {
  it('reels an ordinary man in, unhurt, to an execution that kills him once', () => {
    const g = game();
    const s = g.man('trooper', new THREE.Vector3(0, 0, -10));
    const health = s.e.health;
    expect(bite(g, s)).toBe('haul');
    expect(s.e.scriptedNpc).toBe(true);
    expect(s.e.health).toBe(health);
    expect(reel(g, 1.2)).toBe('executed');
    expect(g.x.active).toBe(true);
    expect(GAFF_IDS).toContain(s.executing);
    // The player has not moved: he came to them.
    expect(g.player.position.z).toBeCloseTo(6);
    g.run(2.6);
    expect(s.e.alive).toBe(false);
    expect(g.events['enemy:killed']).toBe(1);
    expect(g.events['execution:kill']).toBe(1);
    expect(g.player.parked).toBe(false);
    expect(g.player.health).toBeGreaterThan(40);
  });

  it('every one of the four plays through on him', () => {
    for (const id of GAFF_IDS) {
      const g = game();
      g.x.force = id;
      const s = g.man('trooper', new THREE.Vector3(0.5, 0, -2));
      bite(g, s);
      expect(reel(g, 1.5), id).toBe('executed');
      expect(s.executing).toBe(id);
      g.run(2.6);
      expect(s.e.alive, id).toBe(false);
      expect(g.events['enemy:killed'], id).toBe(1);
      expect(g.hands.owns, id).toBe(false);
    }
  });

  it('takes a riot shield away first, and only then the man', () => {
    const g = game();
    const s = g.man('riot', new THREE.Vector3(0, 0, -4));
    expect(s.e.shield).toBe(true);
    const health = s.e.health;
    expect(bite(g, s)).toBe('shield');
    expect(reel(g, 0.3, false)).toBe('on');
    expect(s.e.shield).toBe(true);
    expect(reel(g, 0.3)).toBe('torn');
    expect(s.e.shield).toBe(false);
    expect(s.e.alive).toBe(true);
    expect(s.e.health).toBe(health);
    expect(s.e.scriptedNpc).toBe(false);
    expect(bite(g, s)).toBe('haul');
  });

  it('tears one plate a throw off a heavy man, and hauls him only once he is bare and nearly dead', () => {
    const g = game();
    const s = g.man('brute', new THREE.Vector3(0, 0, -4));
    const e = s.e;
    expect(armoured(e as never)).toBe(true);
    const live = () => e.plates.filter(p => p.hp > 0).length;
    const all = live();
    expect(all).toBeGreaterThan(2);
    const armour = e.armor;
    expect(bite(g, s)).toBe('plate');
    expect(reel(g, 0.3)).toBe('torn');
    expect(live()).toBe(all - 1);
    expect(e.armor).toBeLessThan(armour);
    expect(e.health).toBe(e.maxHealth);
    for (let i = 1; i < all; i++) {
      expect(bite(g, s)).toBe('plate');
      reel(g, 0.3);
    }
    expect(live()).toBe(0);
    expect(bite(g, s)).toBe('tow');
    e.health = e.maxHealth * 0.3;
    expect(bite(g, s)).toBe('haul');
    expect(reel(g, 1.5)).toBe('executed');
  });

  it('holds him on the line while the player is off the ground, and takes him as they land', () => {
    const g = game();
    const s = g.man('trooper', new THREE.Vector3(0, 0, -2));
    bite(g, s);
    g.player.position.y = 3;
    g.player.eye.y = 4.62;
    expect(reel(g, 0.9)).toBe('on');
    expect(s.e.alive).toBe(true);
    g.player.position.y = 0;
    g.player.eye.y = 1.62;
    expect(reel(g, 0.6)).toBe('executed');
  });

  it('lets him go whole when the line is cut, and he works himself loose when nobody reels', () => {
    const g = game();
    const s = g.man('trooper', new THREE.Vector3(0, 0, -8));
    bite(g, s);
    reel(g, 0.1);
    g.manager.hooks.drop();
    expect(s.e.scriptedNpc || s.e.carried || s.e.pinned).toBe(false);
    expect(s.e.alive).toBe(true);
    const t = g.man('trooper', new THREE.Vector3(2, 0, -8));
    bite(g, t);
    expect(reel(g, 6, false)).toBe('lost');
    expect(t.e.scriptedNpc).toBe(false);
  });

  it('bowls over whoever is in the way', () => {
    const g = game();
    const s = g.man('trooper', new THREE.Vector3(0, 0, -10));
    const other = g.man('trooper', new THREE.Vector3(0.2, 0, -3));
    const down = vi.spyOn(g.manager, 'knockdown').mockReturnValue(true);
    bite(g, s);
    reel(g, 1.2);
    expect(down).toHaveBeenCalledOnce();
    expect(down.mock.calls[0]![0]).toBe(other.e);
  });

  it('stays an ordinary harpoon in co-op, and on people a mission has in hand', () => {
    const g = game();
    const s = g.man('trooper', new THREE.Vector3(0, 0, -4));
    s.e.scriptedNpc = true;
    expect(bite(g, s)).toBeNull();
    s.e.scriptedNpc = false;
    (g.ctx as { coop: unknown }).coop = { world: {}, hosting: true };
    expect(bite(g, s)).toBeNull();
  });

  it('its scenes are only for a man on the hook, and the ripcord only with the hook in his trunk', () => {
    const f = (o: Partial<PickFacts>): PickFacts => ({ body: 'stand', state: 'hurt', headWhole: true, armR: true, armL: true, lane: true, weapon: 'gaff', type: 'trooper', legs: true, ...o });
    expect(allowedScenes(SCENES, f({})).some(s => s.haul)).toBe(false);
    expect(allowedScenes(SCENES, f({ hauled: true, hookInTrunk: true })).map(s => s.id).sort()).toEqual([...GAFF_IDS].sort());
    expect(allowedScenes(SCENES, f({ hauled: true, hookInTrunk: false })).map(s => s.id)).not.toContain('gaffRipcord');
    // Always something, whoever he is.
    expect(allowedScenes(SCENES, f({ hauled: true, hookInTrunk: true, type: 'brute' })).length).toBeGreaterThan(0);
  });
});
