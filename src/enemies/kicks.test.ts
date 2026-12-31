/**
 * The man who is kicked (kicks-and-parkour plan, docs/proposals/kick-parkour.md, K2): the throw by force ratio (3.1), the
 * hop's plant (3.8), the floor kick (3.10), the body-bowl knockdown (3.11), the wall hold (3.12), the juggle (3.13), the
 * ground knee and the launch after it (3.14), the kill throw, and `hoppable`. Through the real damage model and enemy manager,
 * with a stub gore that records what it is asked to do.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidBone as B } from '../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo, RayHit } from '../core/contracts';
import type { EnemyId } from '../core/gameplay';
import { rigInfo } from '../gore/rigInfo';
import { makeCtx } from '../sandbox/harness';
import { FLYING_KILL_SOURCES, packKickWire, unpackKickGore, unpackSplatFromWire, wallSplatterSize } from '../weapons/melee/kickGore';
import { DASH_KICK, FEET_OUT, FLYING_KNEE, FLYING_SIDE_KICK, GROUND_KNEE, GROUND_SIDE_KICK, KICK, KICK_RULES, SPINNING_BACK_KICK, VAULT_KICK, kickSpeedScale } from '../weapons/melee/kickData';
import { EnemyManager } from './EnemyManager';
import type { Enemy } from './Enemy';
import { enlist, Soldier } from './outpost/soldier';

function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!));
  const anim = { flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(), setHurt: vi.fn(), getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn() };
  return { archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop), release: vi.fn(), setLod: vi.fn() } as unknown as CharacterInstance;
}

interface Down { landed: boolean; groundY: number; hips: THREE.Vector3; standing?: boolean }

/** A wall at z = `wallZ` facing +z, for the wall hold's ray. */
function world(wallZ: number | null = null) {
  const knocks: { velocity: THREE.Vector3; maxThrow: number | undefined; impulse: THREE.Vector3 | null }[] = [];
  const flings: { char: CharacterInstance; velocity: THREE.Vector3; keep: number }[] = [];
  const downs = new Map<CharacterInstance, Down>();
  const ragdolls: { throw?: THREE.Vector3; maxThrow?: number }[] = [];
  const carries: number[] = [];
  const alofts: number[] = [];
  const sounds: { id: string; at: THREE.Vector3 | null }[] = [];
  const feet: { dir: THREE.Vector3; speed: number; counter: number }[] = [];
  const heldParts: { part: unknown; vel: THREE.Vector3 }[] = [];
  const bigDecals: { kind: string; size: number; at: THREE.Vector3; normal: THREE.Vector3 }[] = [];
  const runDecals: { size: number }[] = [];
  const gore = {
    sweepFeet: vi.fn((_c: CharacterInstance, dir: THREE.Vector3, speed: number, counter = 0) => { feet.push({ dir: dir.clone(), speed, counter }); return true; }),
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn((_c: CharacterInstance, region: string) => ({ stump: new THREE.Vector3(), regions: [region], limb: { region } })),
    holdPart: vi.fn((part: unknown, _p: unknown, vel?: THREE.Vector3) => { if (vel) heldParts.push({ part, vel: vel.clone() }); }),
    headGoing: vi.fn(() => false),
    downed: vi.fn((c: CharacterInstance) => {
      const d = downs.get(c);
      return d ? { center: d.hips, standing: d.standing === true, led: false, strength: 0, gap: 0, landed: d.landed, groundY: d.groundY } : null;
    }),
    centerOf: vi.fn((c: CharacterInstance, out: THREE.Vector3) => {
      const d = downs.get(c);
      if (!d) return false;
      out.copy(d.hips);
      return true;
    }),
    knockdown: vi.fn((c: CharacterInstance, o: { velocity?: THREE.Vector3; maxThrow?: number; impulses?: { impulse: THREE.Vector3 }[] }) => {
      knocks.push({ velocity: o.velocity ? o.velocity.clone() : new THREE.Vector3(), maxThrow: o.maxThrow, impulse: o.impulses?.[0]?.impulse.clone() ?? null });
      if (!downs.has(c)) downs.set(c, { landed: false, groundY: 0, hips: new THREE.Vector3(0, 1, -2) });
      return true;
    }),
    fling: vi.fn((c: CharacterInstance, impulse: THREE.Vector3, keep = 0) => {
      flings.push({ char: c, velocity: impulse.clone().divideScalar(rigInfo(c.rig).mass), keep });
      return true;
    }),
    rebound: vi.fn(),
    aloft: vi.fn((_c: CharacterInstance, lie: number) => alofts.push(lie)),
    carry: vi.fn((c: CharacterInstance, pull: (p: THREE.Vector3, v: THREE.Vector3) => void) => {
      const d = downs.get(c);
      if (!d) return null;
      const v = new THREE.Vector3();
      pull(d.hips, v);
      carries.push(v.z);
      return d.hips;
    }),
    handedBack: vi.fn(() => null), rouse: vi.fn(),
    ragdoll: vi.fn((_c: CharacterInstance, o: { throw?: THREE.Vector3; maxThrow?: number }) => {
      ragdolls.push({ throw: o.throw?.clone(), maxThrow: o.maxThrow });
    }),
    collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), blowOut: vi.fn(), vaporize: vi.fn(), owns: () => false,
  };
  const physics = {
    raycastInto: (origin: THREE.Vector3, dir: THREE.Vector3, max: number, _mask: number, out: RayHit): boolean => {
      if (wallZ === null || dir.z >= -1e-3) return false;
      const t = (wallZ - origin.z) / dir.z;
      if (t < 0 || t > max) return false;
      out.point.copy(origin).addScaledVector(dir, t);
      out.normal.set(0, 0, 1);
      out.distance = t;
      return true;
    },
  };
  const player = { position: new THREE.Vector3(0, 0, 0), eye: new THREE.Vector3(0, 1.6, 0), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    grounded: true, alive: true, sliding: false, wallRunning: false, speed: 0 };
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'], player: player as unknown as Ctx['player'], physics: physics as unknown as Ctx['physics'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    render: {
      scene: new THREE.Scene(),
      decals: {
        add: vi.fn(),
        big: vi.fn((kind: string, at: THREE.Vector3, normal: THREE.Vector3, size: number) => {
          bigDecals.push({ kind, size, at: at.clone(), normal: normal.clone() });
        }),
        run: vi.fn((_at: THREE.Vector3, _normal: THREE.Vector3, size: number) => { runDecals.push({ size }); }),
      },
    } as unknown as Ctx['render'],
    audio: {
      play: (id: string, o?: { position?: THREE.Vector3 }) => { sounds.push({ id, at: o?.position?.clone() ?? null }); }, playOneOf: () => {}, startLoop: () => null,
    } as unknown as Ctx['audio'],
  });
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  const manager = new EnemyManager(ctx);
  const spawn = (id: EnemyId = 'trooper', z = -2): Enemy => {
    const e = manager.spawn(id, new THREE.Vector3(0, 0, z))!;
    e.dist = Math.abs(z);
    e.inView = true;
    return e;
  };
  /** Puts a living man on gore's floor: down, hips `rise` metres over standing (1.0 over the floor), landed or not. */
  const down = (e: Enemy, rise: number, landed: boolean): void => {
    e.downed = true;
    downs.set(e.char, { landed, groundY: 0, hips: new THREE.Vector3(e.position.x, 1 + rise, e.position.z) });
  };
  /** Gore has him on his muscles but still on his feet (a stumble): `downed` answers, `standing` true. */
  const stumble = (e: Enemy): void => {
    downs.set(e.char, { landed: false, groundY: 0, hips: new THREE.Vector3(e.position.x, 1, e.position.z), standing: true });
  };
  return { ctx, manager, gore, knocks, flings, ragdolls, carries, alofts, spawn, down, stumble, sounds, feet, heldParts, bigDecals, runDecals };
}

const hit = (source: string, dir: THREE.Vector3, force: number, amount = 10, extra: Partial<DamageInfo> = {}): DamageInfo => ({
  amount, type: 'melee', point: new THREE.Vector3(0, 1.1, -2), dir: dir.clone().normalize(), force, source, region: 'chest', bone: B.chest, severMult: 0, ...extra,
});
const flat = (v: THREE.Vector3): number => Math.hypot(v.x, v.z);

describe('plan 3.1: a kick throws by its force over its base force', () => {
  it('a Sparta kick carrying 1.75 times its force throws a trooper 1.75 times as far out, at a cap of 18', () => {
    const w = world();
    w.manager.applyDamage(w.spawn(), hit('kick', new THREE.Vector3(0, 0, -1), KICK.force));
    w.manager.applyDamage(w.spawn('trooper', -2.5), hit('kick', new THREE.Vector3(0, 0, -1), KICK.force * 1.75));
    expect(w.knocks).toHaveLength(2);
    const [slow, fast] = w.knocks;
    expect(flat(fast!.velocity) / flat(slow!.velocity)).toBeCloseTo(1.75, 2);
    expect(fast!.velocity.y).toBeCloseTo(slow!.velocity.y, 5);
    expect(slow!.maxThrow).toBeCloseTo(14, 5);
    expect(fast!.maxThrow).toBeCloseTo(18, 5);
  });

  it('the ratio is clamped: a weaker force throws as the base, a stronger one no more than 1.75', () => {
    const w = world();
    w.manager.applyDamage(w.spawn(), hit('kick', new THREE.Vector3(0, 0, -1), 50));
    w.manager.applyDamage(w.spawn('trooper', -2.5), hit('kick', new THREE.Vector3(0, 0, -1), KICK.force));
    w.manager.applyDamage(w.spawn('trooper', -3), hit('kick', new THREE.Vector3(0, 0, -1), KICK.force * 5));
    expect(flat(w.knocks[0]!.velocity)).toBeCloseTo(flat(w.knocks[1]!.velocity), 5);
    expect(flat(w.knocks[2]!.velocity) / flat(w.knocks[1]!.velocity)).toBeCloseTo(1.75, 2);
  });
});

describe('Elites in steel plate', () => {
  it('take the first boot on their feet and go over to the next, nearer than a man flies; the light ones fly at once', () => {
    const w = world();
    Object.assign(w.ctx, { render: { ...w.ctx.render, materials: { patch: <T>(m: T) => m } } });
    const boot = (): DamageInfo => hit('kick', new THREE.Vector3(0, 0, -1), KICK.force);
    w.manager.applyDamage(w.spawn(), boot());
    const man = flat(w.knocks[0]!.velocity);
    const e = w.spawn('elite_trooper', -2.5);
    w.manager.applyDamage(e, boot());
    expect(w.knocks).toHaveLength(1);
    expect(e.stagger).toBeGreaterThan(0);
    w.manager.applyDamage(e, boot());
    expect(w.knocks).toHaveLength(2);
    expect(flat(w.knocks[1]!.velocity)).toBeLessThan(man * 0.8);
    w.manager.applyDamage(w.spawn('elite_smg', -3), boot());
    expect(w.knocks).toHaveLength(3);
  });
  it('weigh about twice a man of their size as a ragdoll', () => {
    const mass = (id: EnemyId): number => rigInfo(rigFor(archetypeById(id))).mass;
    expect(mass('elite_trooper') / mass('trooper')).toBeGreaterThan(1.9);
    expect(mass('elite_brute') / mass('brute')).toBeGreaterThan(2);
  });
});

describe('plan 3.14: the ground knee and the launch after it', () => {
  it('kickKnee on a standing trooper launches him 8.0 to 8.8 up with about 3 flat, so his boots clear the eye', () => {
    const w = world();
    w.manager.applyDamage(w.spawn(), hit('kickKnee', new THREE.Vector3(0, 1, -0.3), GROUND_KNEE.force));
    const v = w.knocks[0]!.velocity;
    expect(v.y).toBeGreaterThanOrEqual(8.0);
    expect(v.y).toBeLessThanOrEqual(8.8);
    expect(flat(v)).toBeGreaterThan(2.5);
    expect(flat(v)).toBeLessThan(3.5);
  });

  it('keeps a live target on his feet through repeated lead jabs to the head', () => {
    const w = world();
    const e = w.spawn();
    const dir = new THREE.Vector3(0, 0, -1);
    for (let i = 0; i < 2; i++) w.manager.applyDamage(e, hit('fists', dir, 46, 18, { region: 'head', bone: B.head, headshotMult: 1.4 }));
    expect(e.alive).toBe(true);
    expect(w.knocks).toHaveLength(0);
  });

  it('puffs at the impact of blunt hits in proportion to force, skipping edges and bullets', () => {
    const w = world();
    const dust = vi.fn();
    w.ctx.fx = new Proxy(w.ctx.fx, { get: (obj, k) => k === 'dust' ? dust : Reflect.get(obj, k) });
    const dir = new THREE.Vector3(0, 0, -1);
    w.manager.applyDamage(w.spawn(), hit('fists', dir, 46));
    expect(dust).toHaveBeenCalledWith(new THREE.Vector3(0, 1.1, -2), expect.anything(), expect.any(Number));
    w.manager.applyDamage(w.spawn(), hit('kick', dir, 260));
    w.manager.applyDamage(w.spawn(), hit('frame_kick', dir, 2950, 550, { type: 'crush' }));
    w.manager.applyDamage(w.spawn(), hit('sword', dir, 55, 5, { type: 'slash' }));
    w.manager.applyDamage(w.spawn(), hit('smg', dir, 55, 5, { type: 'bullet' }));
    expect(dust).toHaveBeenCalledTimes(3);
    expect(dust.mock.calls[1]![2]).toBeGreaterThan(dust.mock.calls[0]![2]);
    expect(dust.mock.calls[2]![2]).toBeGreaterThan(dust.mock.calls[1]![2]);
  });

  it('the axe staggers standing targets, spikes a ragdoll and arms a single bounce for the heel thrust', () => {
    const w = world();
    const standing = w.spawn();
    const axe = () => hit('kickAxe', new THREE.Vector3(0, -1, -0.08), 185, 14, { region: 'head' });
    w.manager.applyDamage(standing, axe());
    expect(standing.stagger).toBeGreaterThan(0);
    expect(w.knocks).toHaveLength(0);
    expect(w.gore.rebound).not.toHaveBeenCalled();
    const e = w.spawn('trooper', -2.4);
    w.down(e, 2, false);
    w.manager.applyDamage(e, axe());
    expect(w.flings[0]!.velocity.y).toBeLessThan(-15);
    expect(w.gore.rebound).toHaveBeenCalledWith(e.char, expect.any(Number));
    w.manager.applyDamage(e, hit('kickSpin', new THREE.Vector3(0, 0, -1), SPINNING_BACK_KICK.force));
    expect(w.flings[1]!.velocity.z).toBeCloseTo(-19);
    expect(w.flings[1]!.velocity.y).toBeCloseTo(4.2);
    expect(w.gore.rebound).toHaveBeenCalledTimes(1);
  });

  it('limits the back kick launch and contact dust even at full approach speed, on a kill or a surviving target', () => {
    for (const killing of [false, true]) {
      const w = world();
      const e = w.spawn();
      w.down(e, 1, false);
      if (killing) e.health = 1;
      const dust = vi.fn();
      w.ctx.fx = new Proxy(w.ctx.fx, { get: (obj, k) => k === 'dust' ? dust : Reflect.get(obj, k) });
      w.manager.applyDamage(e, hit('kickSpin', new THREE.Vector3(0, 0, -1), SPINNING_BACK_KICK.force * 1.75));
      const launch = killing ? w.ragdolls.find(r => r.throw)?.throw : w.flings[0]?.velocity;
      expect(launch?.length()).toBeCloseTo(23);
      expect(launch?.y).toBeGreaterThan(0);
      expect(dust).toHaveBeenCalledWith(expect.anything(), expect.anything(), 0.24);
    }
  });

  it('a Sparta kick on a man in the air flings him 18 m/s or more flat, and holds him aloft 1.2 s', () => {
    const w = world();
    const e = w.spawn();
    w.down(e, 0.8, false);
    w.manager.applyDamage(e, hit('kick', new THREE.Vector3(0, 0, -1), KICK.force * KICK_RULES.juggle.launchForce));
    expect(w.flings).toHaveLength(1);
    expect(flat(w.flings[0]!.velocity)).toBeGreaterThanOrEqual(18 - 1e-6);
    expect(w.flings[0]!.velocity.y).toBeCloseTo(KICK_RULES.juggle.spartaUp, 5);
    expect(w.alofts).toContain(KICK_RULES.juggle.aloft);
  });

  it('a roundhouse on a man in the air flings him 16 m/s or more flat, 80 % or more of it sideways', () => {
    const w = world();
    const e = w.spawn();
    w.down(e, 0.8, false);
    // The hit's direction as `Kick` gives it: 82 % sideways the way the kick went, 18 % along the look (-z).
    w.manager.applyDamage(e, hit('roundhouse', new THREE.Vector3(0.82, 0, -0.18), 230 * KICK_RULES.juggle.launchForce));
    const v = w.flings[0]!.velocity;
    expect(flat(v)).toBeGreaterThanOrEqual(16 - 1e-6);
    expect(Math.abs(v.x) / flat(v)).toBeGreaterThanOrEqual(0.8);
  });

  it('a knee on a man in the air pops him up again; the cap holds a launch at full speed to 20', () => {
    const w = world();
    const a = w.spawn();
    w.down(a, 0.6, false);
    w.manager.applyDamage(a, hit('kickKnee', new THREE.Vector3(0, 1, -0.3), GROUND_KNEE.force));
    expect(w.flings[0]!.velocity.y).toBeCloseTo(8.4, 1);
    const b = w.spawn('trooper', -3);
    w.down(b, 0.8, false);
    w.manager.applyDamage(b, hit('kick', new THREE.Vector3(0, 0, -1), KICK.force * 1.75 * KICK_RULES.juggle.launchForce));
    expect(w.flings[1]!.velocity.length()).toBeLessThanOrEqual(KICK_RULES.juggle.cap + 1e-6);
  });
});

describe('plan 3.13: the juggle', () => {
  it('a side kick on a man in the air (not landed, hips 0.35 m or more over standing) flings him 16 m/s or more flat', () => {
    const w = world();
    const e = w.spawn();
    w.down(e, 1.0, false);
    w.manager.applyDamage(e, hit('sideKick', new THREE.Vector3(0, 0, -1), 380 * KICK_RULES.juggle.airForce));
    expect(w.flings).toHaveLength(1);
    expect(flat(w.flings[0]!.velocity)).toBeGreaterThanOrEqual(16 - 1e-6);
  });

  it('the same hit on a man who has landed is no juggle: at most the floor kick, well under 16', () => {
    const w = world();
    const e = w.spawn();
    w.down(e, -0.7, true);
    w.manager.applyDamage(e, hit('sideKick', new THREE.Vector3(0, 0, -1), 380));
    for (const f of w.flings) expect(flat(f.velocity)).toBeLessThan(16);
  });

  it('a man only 0.2 m over standing height is not in the air', () => {
    const w = world();
    const e = w.spawn();
    w.down(e, 0.2, false);
    w.manager.applyDamage(e, hit('diveKick', new THREE.Vector3(0, 0, -1), 300));
    expect(w.flings).toHaveLength(0);
  });

  it('the sweep no longer pops a standing man: he drifts along the kick and gore kicks his feet out (owner, 2026-12-06)', () => {
    const w = world();
    w.manager.applyDamage(w.spawn(), hit('legSweep', new THREE.Vector3(1, 0, 0), 220));
    const k = w.knocks[0]!;
    expect(k.velocity.y).toBeLessThanOrEqual(FEET_OUT.sweep.lift + 1e-6);
    expect(k.velocity.x).toBeCloseTo(FEET_OUT.sweep.drift, 5);
    expect(w.feet).toHaveLength(1);
    expect(w.feet[0]!.dir.x).toBeCloseTo(1, 5);
    expect(w.feet[0]!.speed).toBeCloseTo(FEET_OUT.sweep.feet, 5);
  });

  it('the ledge kick hooking him at the lip kicks his feet out over it, no pop; pushing him further in is a throw as before', () => {
    const w = world();
    const back = new THREE.Vector3(0.3, 0, 1).normalize();
    w.manager.applyDamage(w.spawn(), hit('kickLedge', back, 230, 10, { region: 'shinL', bone: B.shinL }));
    const hook = w.knocks[0]!;
    expect(hook.velocity.y).toBeLessThanOrEqual(FEET_OUT.hook.lift + 1e-6);
    expect(Math.hypot(hook.velocity.x, hook.velocity.z)).toBeCloseTo(FEET_OUT.hook.drift, 4);
    expect(w.feet).toHaveLength(1);
    expect(w.feet[0]!.dir.z).toBeGreaterThan(0.9);
    // Struck at the chest further in: the push throw, no feet.
    w.manager.applyDamage(w.spawn('trooper', -3), hit('kickLedge', new THREE.Vector3(0, 0, -1), 230));
    expect(w.feet).toHaveLength(1);
    expect(-w.knocks[1]!.velocity.z).toBeGreaterThan(5);
  });
});

describe('plan 3.10: a living man lying on the floor slides off along the kick', () => {
  it('a Sparta kick on a landed man flings him at the floor table x 0.7 (6.3 m/s), lifted 0.22', () => {
    const w = world();
    const e = w.spawn();
    w.down(e, -0.7, true);
    w.manager.applyDamage(e, hit('kick', new THREE.Vector3(0, 0, -1), KICK.force));
    expect(w.flings).toHaveLength(1);
    const v = w.flings[0]!.velocity;
    expect(v.length()).toBeCloseTo(9 * 0.7, 3);
    expect(v.y / flat(v)).toBeCloseTo(0.22, 3);
    expect(w.flings[0]!.keep).toBeCloseTo(0.2, 5);
  });

  it('a man down but still falling (not landed, not high) takes only the push on his body', () => {
    const w = world();
    const e = w.spawn();
    w.down(e, 0.1, false);
    w.manager.applyDamage(e, hit('kick', new THREE.Vector3(0, 0, -1), KICK.force));
    expect(w.flings).toHaveLength(0);
  });
});

describe('the kill throw: every kick throws what it kills whole', () => {
  it('a killing Sparta kick hands gore a whole-body throw along the kick, capped at 14', () => {
    const w = world();
    const e = w.spawn();
    e.health = 1;
    w.manager.applyDamage(e, hit('kick', new THREE.Vector3(0, 0, -1), KICK.force, 500));
    const r = w.ragdolls.find(o => o.throw);
    expect(r).toBeDefined();
    expect(r!.throw!.z).toBeLessThan(-7);
    expect(r!.maxThrow).toBeCloseTo(14, 5);
  });

  it('a killing juggle throws the corpse as the juggle would have', () => {
    const w = world();
    const e = w.spawn();
    w.down(e, 1.0, false);
    e.health = 1;
    w.manager.applyDamage(e, hit('diveKick', new THREE.Vector3(0, 0, -1), 300, 500));
    const r = w.ragdolls.find(o => o.throw);
    expect(r).toBeDefined();
    expect(flat(r!.throw!)).toBeGreaterThanOrEqual(16 - 1e-6);
  });
});

describe('plan 3.8: the hop\'s plant (kickHop)', () => {
  it('on a hostile staggered man: 20 damage, at least 0.9 s more stagger, shoved back the way the player came, no knockdown', () => {
    const w = world();
    const e = w.spawn();
    const health = e.health;
    w.manager.applyDamage(e, hit('kickHop', new THREE.Vector3(0, 0, -1), 0, 20));
    expect(e.health).toBeCloseTo(health - 20, 3);
    expect(e.stagger).toBeGreaterThanOrEqual(0.9);
    expect(e.push.z).toBeGreaterThan(0);
    expect(w.knocks).toHaveLength(0);
    expect(e.downed).toBe(false);
  });

  it('on a surrendered, cowering or cuffed man: nothing at all (health, fate, cuffs)', () => {
    const w = world();
    for (const set of [(s: Soldier) => { s.surrendered = true; s.fate = 'surrender'; }, (s: Soldier) => { s.corner = 'cower'; }, (s: Soldier) => { s.cuffed = true; }]) {
      const e = w.spawn();
      const s = new Soldier();
      set(s);
      enlist(e, s);
      const before = { health: e.health, fate: s.fate, cuffed: s.cuffed, surrendered: s.surrendered, stagger: e.stagger };
      const res = w.manager.applyDamage(e, hit('kickHop', new THREE.Vector3(0, 0, -1), 0, 20));
      expect(res.dealt).toBe(0);
      expect({ health: e.health, fate: s.fate, cuffed: s.cuffed, surrendered: s.surrendered, stagger: e.stagger }).toEqual(before);
    }
  });
});

describe('plan 3.11: a body bowled into a man knocks him down', () => {
  it('a bodyBowl hit is a real knockdown along the flight at 0.6 of the body\'s speed (from the force)', () => {
    const w = world();
    const e = w.spawn();
    // A body at 12 m/s: force 400 + 40 x 5 = 600.
    w.manager.applyDamage(e, hit('bodyBowl', new THREE.Vector3(0, 0.25, -1), 600, 35, { type: 'crush' }));
    expect(e.downed).toBe(true);
    expect(w.knocks).toHaveLength(1);
    expect(flat(w.knocks[0]!.velocity)).toBeCloseTo(12 * KICK_RULES.bowl.knock, 1);
    expect(w.knocks[0]!.velocity.z).toBeLessThan(0);
  });

  it('a machine takes the damage and is not knocked down', () => {
    const w = world();
    const e = w.spawn('drone');
    const health = e.health;
    w.manager.applyDamage(e, hit('bodyBowl', new THREE.Vector3(0, 0.25, -1), 600, 5, { type: 'crush' }));
    expect(e.health).toBeLessThan(health);
    expect(w.knocks).toHaveLength(0);
  });
});

describe('plan 3.12: a man splatted on a wall is held there', () => {
  it('a wallSplat hit finds the wall, carries him each tick for 1.0 s, then lets him lie 0.9 s', () => {
    const w = world(-3);
    const e = w.spawn('trooper', -2.5);
    w.down(e, 0, false);
    w.manager.applyDamage(e, hit('wallSplat', new THREE.Vector3(0, 0, -1), 120, 10, { type: 'crush' }));
    const walls = w.manager.model.walls;
    expect(walls.holding(e)).toBe(true);
    expect(walls.pointOf(e)!.z).toBeCloseTo(-3 + KICK_RULES.splat.standoff, 5);
    const dt = 1 / 60;
    let ticks = 0;
    while (walls.holding(e) && ticks < 200) {
      walls.tick(dt);
      ticks++;
    }
    // About a second of carrying, every tick held, then the lie.
    expect(w.carries.length).toBeGreaterThanOrEqual(58);
    expect(w.carries.length).toBeLessThanOrEqual(61);
    expect(w.alofts[w.alofts.length - 1]).toBeCloseTo(KICK_RULES.splat.lie, 5);
    expect(w.alofts.filter(l => l === KICK_RULES.splat.hold).length).toBe(w.carries.length);
  });

  it('no wall along the hit on this screen: no stick', () => {
    const w = world(null);
    const e = w.spawn();
    w.down(e, 0, false);
    w.manager.applyDamage(e, hit('wallSplat', new THREE.Vector3(0, 0, -1), 120, 10, { type: 'crush' }));
    expect(w.manager.model.walls.holding(e)).toBe(false);
  });

  it('a man killed while stuck is let go at once, with no lie', () => {
    const w = world(-3);
    const e = w.spawn('trooper', -2.5);
    w.down(e, 0, false);
    w.manager.applyDamage(e, hit('wallSplat', new THREE.Vector3(0, 0, -1), 120, 10, { type: 'crush' }));
    w.manager.model.walls.tick(1 / 60);
    e.alive = false;
    const before = w.alofts.length;
    w.manager.model.walls.tick(1 / 60);
    expect(w.manager.model.walls.holding(e)).toBe(false);
    expect(w.alofts.length).toBe(before);
  });
});

describe('hoppable (plan 3.8)', () => {
  it('a staggered or kneeling man is; a healthy, lying, burning or held one is not', () => {
    const w = world();
    const e = w.spawn();
    expect(w.manager.hoppable(e)).toBe(false);
    e.stagger = 0.5;
    expect(w.manager.hoppable(e)).toBe(true);
    e.stagger = 0.2;
    expect(w.manager.hoppable(e)).toBe(false);
    e.shieldBroken = 1;
    expect(w.manager.hoppable(e)).toBe(true);
    e.burning = 2;
    expect(w.manager.hoppable(e)).toBe(false);
    e.burning = 0;
    e.carried = true;
    expect(w.manager.hoppable(e)).toBe(false);
    e.carried = false;
    e.downed = true;
    expect(w.manager.hoppable(e)).toBe(false);
    e.downed = false;
    e.shieldBroken = 0;
    const s = new Soldier();
    s.surrendered = true;
    enlist(e, s);
    expect(w.manager.hoppable(e)).toBe(true);
    s.executing = 'neck';
    expect(w.manager.hoppable(e)).toBe(false);
    expect(w.manager.hoppable(w.spawn('drone'))).toBe(false);
  });
});

describe('the flying knee blasts a man BACKWARD (owner, 2026-12-05)', () => {
  /** The flying knee's strike way from Kick.ts: flat along the kick with `lift` up. */
  const kneeDir = new THREE.Vector3(0, FLYING_KNEE.lift, -1);
  /** The speed gore will throw at: the launch held to its cap. */
  const thrown = (k: { velocity: THREE.Vector3; maxThrow: number | undefined }): number => Math.min(k.velocity.length(), k.maxThrow ?? Infinity);

  it('on a standing trooper: comically hard, about 150 m/s (145 to 155), mostly flat along the kick, the strongest throw of any kick by far', () => {
    const w = world();
    w.manager.applyDamage(w.spawn(), hit('flyingKnee', kneeDir, FLYING_KNEE.force));
    w.manager.applyDamage(w.spawn('trooper', -2.5), hit('sideKick', new THREE.Vector3(0, 0, -1), FLYING_SIDE_KICK.force));
    w.manager.applyDamage(w.spawn('trooper', -3), hit('kickKnee', new THREE.Vector3(0, 1, -0.3), GROUND_KNEE.force));
    const [knee, side, ground] = w.knocks as [typeof w.knocks[0], typeof w.knocks[0], typeof w.knocks[0]];
    // 150 m/s (owner, 2026-12-06: "150 meters per second"; was 60.3, earlier 43.4 / 23.8).
    expect(thrown(knee)).toBeGreaterThanOrEqual(145);
    expect(thrown(knee)).toBeLessThanOrEqual(155 + 1e-6);
    expect(knee.maxThrow).toBe(FLYING_KNEE.throwCap);
    // Backward along the kick (-z here), with a little lift (flat launch arc).
    expect(-knee.velocity.z).toBeGreaterThan(15 * knee.velocity.y);
    expect(knee.velocity.y).toBeGreaterThan(1.0);
    expect(knee.velocity.y).toBeLessThan(10.0);
    // The blow on his chest is mostly flat too.
    expect(flat(knee.impulse!)).toBeGreaterThan(2 * Math.abs(knee.impulse!.y));
    // Far further than the side kick: ~9 times.
    expect(thrown(knee)).toBeGreaterThan(8 * thrown(side));
    // The ground knee is unchanged: it still pops him up (the combo set-up).
    expect(ground.velocity.y).toBeGreaterThan(2 * flat(ground.velocity));
  });

  it('a killing flying knee throws the corpse the same: flat, about 150 m/s, under its own cap', () => {
    const w = world();
    const e = w.spawn();
    e.health = 1;
    w.manager.applyDamage(e, hit('flyingKnee', kneeDir, FLYING_KNEE.force, 500));
    const r = w.ragdolls.find(o => o.throw)!;
    expect(r).toBeDefined();
    expect(r.maxThrow).toBe(FLYING_KNEE.throwCap);
    expect(Math.min(r.throw!.length(), r.maxThrow!)).toBeGreaterThanOrEqual(145);
    expect(Math.min(r.throw!.length(), r.maxThrow!)).toBeLessThanOrEqual(155 + 1e-6);
    expect(flat(r.throw!)).toBeGreaterThan(15 * r.throw!.y);
  });

  it('a body on the floor is thrown by its row of the dead-body table: 32 m/s, lifted 0.12', () => {
    expect(KICK_RULES.corpse.throws.flyingKnee).toEqual([32, 0.12]);
    const w = world();
    const e = w.spawn();
    w.down(e, -0.7, true);
    e.health = 1;
    w.manager.applyDamage(e, hit('flyingKnee', kneeDir, FLYING_KNEE.force, 500));
    const r = w.ragdolls.find(o => o.throw)!;
    expect(r.throw!.length()).toBeCloseTo(32, 1);
    expect(flat(r.throw!)).toBeGreaterThan(5 * r.throw!.y);
  });

  it('the juggle still applies: on a man in the air it flings him flat, harder than the juggle\'s 20 cap, at most its own', () => {
    const w = world();
    const e = w.spawn();
    w.down(e, 1.0, false);
    w.manager.applyDamage(e, hit('flyingKnee', kneeDir, FLYING_KNEE.force * KICK_RULES.juggle.airForce));
    expect(w.flings).toHaveLength(1);
    const v = w.flings[0]!.velocity;
    expect(flat(v)).toBeGreaterThan(KICK_RULES.juggle.cap);
    expect(v.length()).toBeLessThanOrEqual(FLYING_KNEE.throwCap + 1e-6);
    expect(-v.z).toBeGreaterThan(5 * v.y);
  });
});

describe('the dash and vault kicks throw him clear (owner, 2026-12-05: the player ran or landed through him)', () => {
  const thrown = (k: { velocity: THREE.Vector3; maxThrow: number | undefined }): number => Math.min(k.velocity.length(), k.maxThrow ?? Infinity);

  it('the dash kick throws a trooper at its own cap 26, faster than the 24 the player may keep', () => {
    const w = world();
    // The dash kick's force carries its speed scale (it counts at least 26 m/s).
    w.manager.applyDamage(w.spawn(), hit('kickDash', new THREE.Vector3(0, 0, -1), DASH_KICK.force * kickSpeedScale(26)));
    const k = w.knocks[0]!;
    expect(k.maxThrow).toBe(DASH_KICK.throwCap);
    expect(thrown(k)).toBeCloseTo(26, 5);
    expect(thrown(k)).toBeGreaterThan(DASH_KICK.keepMax + 1);
    expect(-k.velocity.z).toBeGreaterThan(5 * k.velocity.y);
  });

  it('the vault kick throws a trooper about 22.5 m/s flat, above the side kick\'s 17, under its own cap 24', () => {
    const w = world();
    w.manager.applyDamage(w.spawn(), hit('kickVault', new THREE.Vector3(0, 0, -1), VAULT_KICK.force));
    w.manager.applyDamage(w.spawn('trooper', -2.5), hit('sideKick', new THREE.Vector3(0, 0, -1), FLYING_SIDE_KICK.force));
    const [vault, side] = w.knocks as [typeof w.knocks[0], typeof w.knocks[0]];
    expect(vault.maxThrow).toBe(VAULT_KICK.throwCap);
    expect(thrown(vault)).toBeGreaterThanOrEqual(22);
    expect(thrown(vault)).toBeGreaterThan(thrown(side) * 1.3);
    expect(-vault.velocity.z).toBeGreaterThan(5 * vault.velocity.y);
  });

  it('a kill on a man stumbling on his feet (gore has him, standing) is thrown as a standing man, not by the floor table', () => {
    const w = world();
    const e = w.spawn();
    w.stumble(e);
    e.health = 1;
    w.manager.applyDamage(e, hit('kickVault', new THREE.Vector3(0, 0, -1), VAULT_KICK.force, 500));
    const r = w.ragdolls.find(o => o.throw)!;
    expect(r.maxThrow).toBe(VAULT_KICK.throwCap);
    expect(r.throw!.length()).toBeGreaterThanOrEqual(22);
  });
});

describe('a kick kill: the dying man grunts the owner\'s kick grunt from his head, in place of his dying line (owner, 2026-12-06)', () => {
  const ids = (w: ReturnType<typeof world>) => w.sounds.map(s => s.id);
  // A wall splat that kills him gibs him (owner, 2026-12-06): no grunt from a head that is gone. Its own test, below.
  it.each(['kick', 'sideKick', 'flyingKnee', 'tornado', 'bodyBowl', 'kickHop'])('%s', source => {
    const w = world();
    const e = w.spawn();
    w.manager.applyDamage(e, hit(source, new THREE.Vector3(0, 0, -1), 300, 1e5));
    expect(e.alive).toBe(false);
    const grunts = w.sounds.filter(s => s.id === 'kick_kill_grunt');
    expect(grunts, source).toHaveLength(1);
    expect(ids(w), source).not.toContain('vox_dying_human');
    // From his head bone.
    const head = e.char.bones[B.head]!.getWorldPosition(new THREE.Vector3());
    expect(grunts[0]!.at, source).not.toBeNull();
    expect(grunts[0]!.at!.distanceTo(head)).toBeLessThan(1e-6);
  });

  it('a round that kills him: his own dying line, no kick grunt', () => {
    const w = world();
    const e = w.spawn();
    w.manager.applyDamage(e, hit('smg', new THREE.Vector3(0, 0, -1), 20, 1e5, { type: 'bullet' }));
    expect(e.alive).toBe(false);
    expect(ids(w)).toContain('vox_dying_human');
    expect(ids(w)).not.toContain('kick_kill_grunt');
  });

  it('a kick that leaves him alive: no grunt of a dying man', () => {
    const w = world();
    const e = w.spawn();
    w.manager.applyDamage(e, hit('kick', new THREE.Vector3(0, 0, -1), 300, 5));
    expect(e.alive).toBe(true);
    expect(ids(w)).not.toContain('kick_kill_grunt');
  });

  it('a husk kicked dead keeps its own dying sound', () => {
    const w = world();
    const e = w.spawn('husk');
    w.manager.applyDamage(e, hit('kick', new THREE.Vector3(0, 0, -1), 300, 1e5));
    expect(ids(w)).not.toContain('kick_kill_grunt');
  });
});

describe('a flying kick that kills tears him apart (owner, 2026-12-06; weapons/melee/kickGore.ts)', () => {
  /** What gore was asked to do to him, by the outcome the damage model found. */
  function killWith(source: string, n = 24) {
    const w = world();
    const out: { kind: string; limbs: number; blowOut: number; headshot: number; sever: number; watched: boolean; ragdolled: boolean }[] = [];
    for (let i = 0; i < n; i++) {
      const e = w.spawn('trooper', -2 - i * 0.01);
      w.gore.blowOut.mockClear();
      w.gore.headshot.mockClear();
      w.gore.sever.mockClear();
      w.gore.ragdoll.mockClear();
      w.manager.applyDamage(e, hit(source, new THREE.Vector3(0, 0, -1), 400, 1e5));
      expect(e.alive).toBe(false);
      const g = unpackKickGore(w.manager.model.foundKill.kickGore);
      out.push({
        kind: g?.kind ?? 'none', limbs: g?.limbs ?? 0,
        blowOut: w.gore.blowOut.mock.calls.length, headshot: w.gore.headshot.mock.calls.length, sever: w.gore.sever.mock.calls.length,
        watched: w.manager.model.kickKills.watches(e.char), ragdolled: w.gore.ragdoll.mock.calls.length === 1,
      });
    }
    return out;
  }
  const bits = (n: number): number => { let c = 0; for (let b = n; b; b &= b - 1) c++; return c; };

  it.each([...FLYING_KILL_SOURCES])('%s: every kill gets exactly one outcome, and gore does that outcome to him', source => {
    const all = killWith(source);
    for (const o of all) {
      expect(o.kind, source).not.toBe('none');
      // Thrown by the kick as before, and watched in flight (its trail, and the wall that gibs him).
      expect(o.ragdolled).toBe(true);
      expect(o.watched).toBe(true);
      expect(o.blowOut, `${source} ${o.kind}`).toBe(o.kind === 'chest' || o.kind === 'mix' ? 1 : 0);
      expect(o.headshot, `${source} ${o.kind}`).toBe(o.kind === 'head' ? 1 : 0);
      expect(o.sever, `${source} ${o.kind}`).toBe(bits(o.limbs));
      if (o.kind === 'limbs') expect([1, 2]).toContain(bits(o.limbs));
      if (o.kind === 'mix') expect(bits(o.limbs)).toBe(1);
    }
  });

  it('the head burst is a full burst', () => {
    const w = world();
    let seen = 0;
    for (let i = 0; i < 40 && seen === 0; i++) {
      const e = w.spawn('trooper', -2);
      w.manager.applyDamage(e, hit('flyingKnee', new THREE.Vector3(0, 0, -1), 400, 1e5));
      if (unpackKickGore(w.manager.model.foundKill.kickGore)?.kind === 'head') {
        seen++;
        expect(w.gore.headshot.mock.calls.at(-1)![3]).toBe('burst');
      }
    }
    expect(seen).toBe(1);
  });

  it('a flying kick he lives through, and a ground kick that kills him: no gore, no watch', () => {
    const w = world();
    const live = w.spawn();
    w.manager.applyDamage(live, hit('flyingKnee', new THREE.Vector3(0, 0, -1), 400, 5));
    expect(live.alive).toBe(true);
    const dead = w.spawn('trooper', -2.5);
    w.manager.applyDamage(dead, hit('kick', new THREE.Vector3(0, 0, -1), 300, 1e5));
    expect(dead.alive).toBe(false);
    expect(w.manager.model.foundKill.kickGore ?? 0).toBe(0);
    expect(w.gore.blowOut).not.toHaveBeenCalled();
    expect(w.gore.headshot).not.toHaveBeenCalled();
    expect(w.gore.sever).not.toHaveBeenCalled();
    expect(w.manager.model.kickKills.watches(live.char)).toBe(false);
    expect(w.manager.model.kickKills.watches(dead.char)).toBe(false);
  });

  it('a guest shown the host\'s kill does what the host found, not its own roll', () => {
    const w = world();
    const e = w.spawn();
    const d = hit('sideKick', new THREE.Vector3(0, 0, -1), 400, 1e5);
    w.manager.model.killShown(e, d, { blast: null, shatter: false, heavyHead: false, kickGore: 3 /* chest */ });
    expect(w.gore.blowOut).toHaveBeenCalledTimes(1);
    expect(w.gore.headshot).not.toHaveBeenCalled();
    expect(w.gore.sever).not.toHaveBeenCalled();
  });

  it('no gib is ever produced by a lethal wallSplat at any speed, and non-lethal splats on the living stay unchanged', () => {
    const w = world(-6);
    const gibbedFlags: boolean[] = [];
    w.ctx.events.on('enemy:killed', ev => gibbedFlags.push(ev.gibbed));
    for (const speed of [8, 15, 24, 35, 45]) {
      const e = w.spawn('trooper', -5.5);
      w.manager.applyDamage(e, hit('wallSplat', new THREE.Vector3(0, 0, -1), speed * 10, 1e5, { type: 'crush' }));
      expect(e.alive).toBe(false);
    }
    expect(w.gore.gib).not.toHaveBeenCalled();
    expect(gibbedFlags).toEqual([false, false, false, false, false]);

    // A non-lethal splat on a living man leaves him alive, held to the wall, with no extra gore or big sheet decal.
    const bigBefore = w.bigDecals.length;
    const severBefore = w.gore.sever.mock.calls.length;
    const headBefore = w.gore.headshot.mock.calls.length;
    const live = w.spawn('trooper', -5.5);
    w.down(live, 0, false);
    w.manager.applyDamage(live, hit('wallSplat', new THREE.Vector3(0, 0, -1), 180, 10, { type: 'crush' }));
    expect(live.alive).toBe(true);
    expect(w.gore.gib).not.toHaveBeenCalled();
    expect(w.bigDecals.length).toBe(bigBefore);
    expect(w.gore.sever.mock.calls.length).toBe(severBefore);
    expect(w.gore.headshot.mock.calls.length).toBe(headBefore);
    expect(w.manager.model.walls.holding(live)).toBe(true);
  });

  it('a wall splat under 12 m/s produces big wall splatter only (no head burst, no limb sever, no gib)', () => {
    const w = world(-6);
    const e = w.spawn('trooper', -5.5);
    w.manager.applyDamage(e, hit('wallSplat', new THREE.Vector3(0, 0, -1), 100 /* 10 m/s */, 1e5, { type: 'crush' }));
    expect(e.alive).toBe(false);
    expect(w.gore.gib).not.toHaveBeenCalled();
    expect(w.gore.headshot).not.toHaveBeenCalled();
    expect(w.gore.sever).not.toHaveBeenCalled();
    expect(w.bigDecals.some(d => d.kind === 'sheet' && Math.abs(d.size - wallSplatterSize(10)) < 1e-4)).toBe(true);
    expect(w.runDecals.length).toBeGreaterThanOrEqual(2);
  });

  it('12–28 m/s produces exactly one extra wound, and never bursts a head that is already gone', () => {
    const w = world(-6);
    for (let i = 0; i < 20; i++) {
      w.gore.headshot.mockClear();
      w.gore.sever.mockClear();
      const e = w.spawn('trooper', -5.5);
      w.manager.applyDamage(e, hit('wallSplat', new THREE.Vector3(0, 0, -1), 200 /* 20 m/s */, 1e5, { type: 'crush' }));
      const total = w.gore.headshot.mock.calls.length + w.gore.sever.mock.calls.length;
      expect(total).toBe(1);
      expect(w.gore.gib).not.toHaveBeenCalled();
    }

    // With the head already gone, 12–28 m/s never calls headshot and always severs exactly one limb.
    for (let i = 0; i < 12; i++) {
      w.gore.headshot.mockClear();
      w.gore.sever.mockClear();
      const e = w.spawn('trooper', -5.5);
      (e.char.severed as Set<string>).add('head');
      w.manager.applyDamage(e, hit('wallSplat', new THREE.Vector3(0, 0, -1), 200, 1e5, { type: 'crush' }));
      expect(w.gore.headshot).not.toHaveBeenCalled();
      expect(w.gore.sever).toHaveBeenCalledTimes(1);
    }
  });

  it('28 m/s and up bursts a remaining head, knocks off limbs or splits torso, bounces pieces off the wall, and splatter grows with speed', () => {
    const w = world(-6);
    const sizes: number[] = [];
    for (const speed of [10, 22, 43]) {
      w.bigDecals.length = 0;
      const e = w.spawn('trooper', -5.5);
      w.manager.applyDamage(e, hit('wallSplat', new THREE.Vector3(0, 0, -1), speed * 10, 1e5, { type: 'crush' }));
      const sheet = w.bigDecals.find(d => d.kind === 'sheet')!;
      expect(sheet).toBeDefined();
      sizes.push(sheet.size);
    }
    expect(sizes[0]!).toBeCloseTo(1.0, 2);
    expect(sizes[1]!).toBeGreaterThan(sizes[0]!);
    expect(sizes[2]!).toBeCloseTo(2.5, 2);
    expect(sizes[2]!).toBeGreaterThan(sizes[1]!);

    // High-speed splats always burst an intact head and bounce severed limbs/halves off the wall (+z normal).
    w.heldParts.length = 0;
    for (let i = 0; i < 15; i++) {
      w.gore.headshot.mockClear();
      w.gore.sever.mockClear();
      const e = w.spawn('trooper', -5.5);
      w.manager.applyDamage(e, hit('wallSplat', new THREE.Vector3(0, 0, -1), 430 /* 43 m/s */, 1e5, { type: 'crush' }));
      expect(w.gore.headshot).toHaveBeenCalledTimes(1);
      expect(w.gore.headshot.mock.calls[0]![3]).toBe('burst');
      expect(w.gore.sever.mock.calls.length).toBeGreaterThanOrEqual(1);
      expect(w.gore.gib).not.toHaveBeenCalled();
    }
    expect(w.heldParts.length).toBeGreaterThan(0);
    for (const p of w.heldParts) {
      // Wall normal is (0, 0, +1): bounced velocity must point away from the wall (+z), never through it.
      expect(p.vel.z).toBeGreaterThan(0);
    }
  });

  it('a flying-kick-killed body splats on the wall without gibbing, trails blood in flight, and syncs to co-op guests', () => {
    const w = world(-6);
    const trails: number[] = [];
    const splatEvents: { uid: number; speed: number; splat: number }[] = [];
    w.ctx.events.on('kick:splat', ev => splatEvents.push({ uid: ev.uid, speed: ev.speed, splat: ev.splat }));
    const e = w.spawn();
    w.manager.applyDamage(e, hit('flyingKnee', new THREE.Vector3(0, 0, -1), 400, 1e5));
    expect(e.alive).toBe(false);
    // Clear kill-time gore spies so we measure only the wall splat's effects.
    w.gore.headshot.mockClear();
    w.gore.sever.mockClear();
    w.gore.gib.mockClear();
    w.bigDecals.length = 0;
    w.heldParts.length = 0;
    const none = (): void => {};
    (w.ctx as unknown as { fx: unknown }).fx = {
      gibTrail: () => trails.push(1), bloodDrip: none, bloodHit: none, bloodSpray: none, bloodPuff: none, bloodJet: none,
    };
    const hips = new THREE.Vector3(0, 1, -2);
    w.gore.centerOf.mockImplementation((_c: CharacterInstance, out: THREE.Vector3) => { out.copy(hips); return true; });
    const kills = w.manager.model.kickKills;
    expect(kills.watches(e.char)).toBe(true);
    const dt = 1 / 60;
    for (let i = 0; i < 30 && kills.watches(e.char); i++) {
      kills.tick(dt);
      hips.z -= 40 * dt;
    }
    expect(w.gore.gib).not.toHaveBeenCalled();
    expect(kills.stats.gibs).toBe(0);
    expect(kills.stats.splats).toBe(1);
    expect(kills.stats.lastSplatterSize).toBeCloseTo(2.5, 1);
    expect(w.bigDecals.some(d => d.kind === 'sheet')).toBe(true);
    expect(trails.length).toBeGreaterThan(0);
    expect(splatEvents).toHaveLength(1);
    expect(splatEvents[0]!.uid).toBe(e.uid);
    for (const p of w.heldParts) expect(p.vel.z).toBeGreaterThan(0);

    // Co-op guest: applies host's exact splat outcome on `killShown` (wallSplat) and via `kickKills.applyRemote`.
    const gw = world(-6);
    const ge = gw.spawn('trooper', -5.5);
    const hostSplat = { head: true, limbs: 0b0101 /* armL + legL */, split: false };
    gw.manager.model.killShown(
      ge,
      hit('wallSplat', new THREE.Vector3(0, 0, -1), 350, 1e5, { type: 'crush' }),
      { blast: null, shatter: false, heavyHead: false, kickGore: packKickWire(null, hostSplat) },
    );
    expect(unpackSplatFromWire(gw.manager.model.foundKill.kickGore)).toEqual(hostSplat);
    expect(gw.gore.gib).not.toHaveBeenCalled();
    expect(gw.gore.headshot).toHaveBeenCalledTimes(1);
    expect(gw.gore.sever).toHaveBeenCalledTimes(2);
    expect(gw.gore.sever.mock.calls.map(c => c[1])).toEqual(['armL', 'legL']);

    // Guest `kickKills.applyRemote` applies exact split outcome from host without rolling locally.
    const ge2 = gw.spawn('trooper', -5.5);
    gw.gore.headshot.mockClear();
    gw.gore.sever.mockClear();
    gw.bigDecals.length = 0;
    gw.manager.model.kickKills.watch(ge2.char, ge2.uid, ge2.def.severAt);
    gw.manager.model.kickKills.applyRemote(
      ge2.uid,
      new THREE.Vector3(0, 1.2, -6),
      new THREE.Vector3(0, 0, 1),
      42,
      { head: true, limbs: 0, split: true },
    );
    expect(gw.gore.gib).not.toHaveBeenCalled();
    expect(gw.gore.headshot).toHaveBeenCalledTimes(1);
    expect(gw.gore.sever).toHaveBeenCalledTimes(1);
    expect(gw.gore.sever.mock.calls[0]![1]).toBe('abdomen');
    expect(gw.bigDecals.some(d => d.kind === 'sheet' && Math.abs(d.size - 2.5) < 1e-4)).toBe(true);
  });
});

describe('grounded side kick (kickSide) throw power and kill path', () => {
  it('throws a standing trooper harder than Sparta (~1.3x distance => ~1.14x speed) and less than flying side kick', () => {
    const w = world();
    w.manager.applyDamage(w.spawn('trooper', -2), hit('kick', new THREE.Vector3(0, 0, -1), KICK.force));
    w.manager.applyDamage(w.spawn('trooper', -2.5), hit('kickSide', new THREE.Vector3(0, 0, -1), GROUND_SIDE_KICK.force));
    w.manager.applyDamage(w.spawn('trooper', -3), hit('sideKick', new THREE.Vector3(0, 0, -1), FLYING_SIDE_KICK.force));
    expect(w.knocks).toHaveLength(3);
    const vSparta = flat(w.knocks[0]!.velocity);
    const vGroundSide = flat(w.knocks[1]!.velocity);
    const vFlyingSide = flat(w.knocks[2]!.velocity);
    // Sliding distance scales ~ v^2, so speed ratio ~ sqrt(1.3) = 1.14 gives ~1.3x distance.
    const ratio = vGroundSide / vSparta;
    expect(ratio).toBeGreaterThanOrEqual(1.10);
    expect(ratio).toBeLessThanOrEqual(1.22);
    expect(vGroundSide).toBeLessThan(vFlyingSide);
  });

  it('follows the Sparta kick kill path (not flying kick kill gore)', () => {
    expect(FLYING_KILL_SOURCES.has('kickSide')).toBe(false);
    expect(FLYING_KILL_SOURCES.has('kick')).toBe(false);
    expect(FLYING_KILL_SOURCES.has('sideKick')).toBe(true);
  });
});

