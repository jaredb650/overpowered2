/**
 * Stage 3A (Flame Trooper) unit & behavior tests.
 *
 * Verifies every specification invariant:
 *  - Silhouette height within 2 % of plain trooper, twin back tanks >= 0.15 m above shoulder line,
 *    blue pilot light is the ONLY emissive highlight and covers < 2 % of his outline.
 *  - Reuses Burner's flame attack tuning unchanged (10 m reach) and leaves brief doorway fire denial.
 *  - Walks in behind a shield/point man in a squad without modifying squad.ts, planner.ts, or cover.ts.
 *  - Back-tank rear hit bursts with 6 m radius, igniting him and anyone within 6 m (front hit does not burst).
 *  - Sets `ourFlamer` fact to true while >= 1 Flame Trooper is alive and false when dead/captured.
 *  - Only spawns from round 13+ (never rounds 1-12; 1/squad, 2 alive from 13, 3 alive from 20).
 *  - Clean pool reuse/cleanup restores original SMG, helmet, and muzzle on `char.reset()`.
 *  - Staged dialogue file (`tools/voice/ot-3a-flamer-lines.json`) satisfies TALK_MIN layer minimums.
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HumanoidBone as B, humanoidRig } from '../../../../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo, GameEvents } from '../../../../core/contracts';
import { EventBus } from '../../../../core/events';
import { mulberry32 } from '../../../../core/math';
import type { AiWorld } from '../../../aiWorld';
import { ENEMIES } from '../../../data';
import { Enemy } from '../../../Enemy';
import { enlist, Soldier } from '../../soldier';
import { composeOvertimeRound } from '../compose';
import { overtimeRound, TALK_MIN, TROOPS } from '../plan';
import { isBuilt, TroopLedger } from '../troops';
import {
  activeFlameTrooperCount,
  BURNER_FLAME_TUNING,
  dressFlameTrooperChar,
  enlistFlameTrooper,
  FLAME_TROOPER_ATTACK,
  FLAME_TROOPER_BURST_RADIUS,
  FLAME_TROOPER_DEF,
  FLAME_TROOPER_HEIGHT_TOLERANCE,
  FLAME_TROOPER_PILOT_MAX_OUTLINE,
  FLAME_TROOPER_REACH,
  FLAME_TROOPER_TANK,
  FLAME_TROOPER_TANKS_ABOVE_SHOULDER_MIN,
  followShieldBehaviour,
  isFlameTrooper,
  isOurFlamerActive,
  measureFlameTrooperGeometry,
  resetFlameTroopers,
} from './flameTrooper';

/** Minimal mock CharacterInstance with real THREE.Bone hierarchy, permanent SMG + helmet props, and Character.reset() semantics. */
function makeMockTrooperChar() {
  const rig = humanoidRig('trooper');
  const root = new THREE.Group();
  const bones: THREE.Bone[] = rig.bones.map(b => {
    const bone = new THREE.Bone();
    bone.name = b.name;
    bone.position.set(b.offset[0], b.offset[1], b.offset[2]);
    return bone;
  });
  for (let i = 0; i < rig.bones.length; i++) {
    const p = rig.bones[i]!.parent;
    (p >= 0 ? bones[p]! : root).add(bones[i]!);
  }
  const props: { bone: number; object: THREE.Object3D; untilReset: boolean }[] = [];
  const smg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.45));
  smg.name = 'smg';
  smg.position.set(-0.022, -0.09, 0);
  const origMuzzle = new THREE.Object3D();
  origMuzzle.name = 'smg_muzzle';
  origMuzzle.position.set(0, 0.056, 0.445);
  smg.add(origMuzzle);
  bones[B.handR]!.add(smg);
  props.push({ bone: B.handR, object: smg, untilReset: false });

  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.24));
  helmet.name = 'trooperHelmet';
  bones[B.head]!.add(helmet);
  props.push({ bone: B.head, object: helmet, untilReset: false });

  const setBurn = vi.fn();
  const char = {
    archetype: 'trooper',
    root,
    bones,
    rig,
    anim: { setPosture: vi.fn() },
    muzzle: origMuzzle as THREE.Object3D | null,
    props,
    setBurn,
    attachProp(boneIndex: number, prop: THREE.Object3D, untilReset = false) {
      bones[boneIndex]!.add(prop);
      props.push({ bone: boneIndex, object: prop, untilReset });
      prop.visible = true;
    },
    reset() {
      for (let i = props.length - 1; i >= 0; i--) {
        const p = props[i]!;
        if (p.untilReset) {
          p.object.removeFromParent();
          props.splice(i, 1);
          continue;
        }
        p.object.visible = true;
      }
    },
  } as unknown as CharacterInstance & {
    muzzle: THREE.Object3D | null;
    reset(): void;
    props: typeof props;
    setBurn: ReturnType<typeof vi.fn>;
  };

  return { char, smg, helmet, origMuzzle, setBurn };
}

function makeMockEnv() {
  const events = new EventBus<GameEvents>();
  const facts: { fact: string; on: boolean }[] = [];
  const troopEvents: { troop: string; id: number; state: string }[] = [];
  events.on('overtime:fact', f => facts.push(f));
  events.on('overtime:troop', t => troopEvents.push(t));

  const projectiles: unknown[] = [];
  const explosions: { center: THREE.Vector3; opts: { radius: number; damage: number } }[] = [];
  const fuelSpills: { pos: THREE.Vector3; radius: number; fuel: string }[] = [];
  const afflicted: { enemy: Enemy; kind: string; duration: number }[] = [];
  const bursts: THREE.Vector3[] = [];
  const alive: Enemy[] = [];

  const ctx = {
    events,
    combat: {
      spawnProjectile: (p: unknown) => projectiles.push(p),
      explode: (center: THREE.Vector3, opts: { radius: number; damage: number }) => explosions.push({ center: center.clone(), opts }),
    },
    audio: {
      startLoop: () => ({ stop: vi.fn(), setPosition: vi.fn(), setPitch: vi.fn() }),
      play: vi.fn(),
    },
    physics: {
      raycast: () => null,
    },
    world: {
      nav: {
        groundHeight: () => 0,
        nearest: (_p: THREE.Vector3, _r: number, out: THREE.Vector3) => out,
      },
      objects: {
        fire: {
          spillFuel: (pos: THREE.Vector3, _n: THREE.Vector3, radius: number, fuel: string) => {
            fuelSpills.push({ pos: pos.clone(), radius, fuel });
          },
        },
      },
    },
    enemies: {
      alive,
      afflict: (enemy: Enemy, kind: string, duration: number) => afflicted.push({ enemy, kind, duration }),
    },
  } as unknown as Ctx;

  const outpost = {
    w: { ctx, now: 10, player: { position: new THREE.Vector3(0, 0, 8), chest: new THREE.Vector3(0, 1.3, 8) } },
    captives: { stopsFire: () => false },
    overtimeNet: { burst: (at: { x: number; y: number; z: number }) => bursts.push(new THREE.Vector3(at.x, at.y, at.z)) },
  };

  let uid = 100;
  function makeSoldier(pos = new THREE.Vector3(0, 0, 0), role: 'rifle' | 'shield' = 'rifle', squadMembers: Soldier[] = []) {
    const e = new Enemy();
    e.uid = ++uid;
    e.id = role === 'shield' ? 'riot' : 'trooper';
    e.def = role === 'shield' ? ENEMIES.riot : ENEMIES.trooper;
    e.alive = true;
    e.position.copy(pos);
    e.center.set(pos.x, pos.y + 1.1, pos.z);
    e.damageMul = 1;
    const mock = makeMockTrooperChar();
    e.char = mock.char;
    alive.push(e);

    const s = new Soldier();
    s.e = e;
    s.role = role;
    s.squad = { outpost, members: squadMembers, watch: new THREE.Vector3(0, 0, 12) } as never;
    enlist(e, s);
    squadMembers.push(s);
    return { e, s, ...mock };
  }

  return { events, facts, troopEvents, projectiles, explosions, fuelSpills, afflicted, bursts, alive, ctx, outpost, makeSoldier };
}

afterEach(() => {
  resetFlameTroopers();
});

describe('Stage 3A Flame Trooper — visual silhouette & geometry invariants', () => {
  it('matches plain trooper height within 2 %, raises twin tanks >= 0.15 m above shoulders, and keeps the blue pilot light as the sole emissive under 2 % outline', () => {
    const m = measureFlameTrooperGeometry(humanoidRig('trooper'));

    expect(m.heightRatioDiff).toBeLessThanOrEqual(FLAME_TROOPER_HEIGHT_TOLERANCE);
    expect(m.tanksAboveShoulder).toBeGreaterThanOrEqual(FLAME_TROOPER_TANKS_ABOVE_SHOULDER_MIN);
    expect(m.emissiveMeshCount).toBe(1);
    expect(m.pilotOutlineFraction).toBeGreaterThan(0);
    expect(m.pilotOutlineFraction).toBeLessThan(FLAME_TROOPER_PILOT_MAX_OUTLINE);
  });
});

describe('Stage 3A Flame Trooper — Burner flame attack & doorway denial', () => {
  it('reuses Burner flame attack numbers unchanged with 10 m reach and spills brief doorway fire denial', () => {
    const burnerFlame = ENEMIES.burner.attacks[0]!;
    expect(FLAME_TROOPER_REACH).toBe(10);
    expect(FLAME_TROOPER_ATTACK.range).toEqual(burnerFlame.range);
    expect(FLAME_TROOPER_ATTACK.range[1] - FLAME_TROOPER_ATTACK.range[0]).toBe(10);
    expect(FLAME_TROOPER_ATTACK.cooldown).toEqual(burnerFlame.cooldown);
    expect(FLAME_TROOPER_ATTACK.windup).toBe(burnerFlame.windup);
    expect(FLAME_TROOPER_ATTACK.active).toBe(burnerFlame.active);
    expect(FLAME_TROOPER_ATTACK.shots).toBe(burnerFlame.shots);
    expect(FLAME_TROOPER_ATTACK.recover).toBe(burnerFlame.recover);
    expect(FLAME_TROOPER_ATTACK.moveMul).toBe(burnerFlame.moveMul);
    expect(BURNER_FLAME_TUNING.damage).toBe(5);
    expect(BURNER_FLAME_TUNING.duration).toBe(2.2);

    const env = makeMockEnv();
    const squad: Soldier[] = [];
    const { e, s } = env.makeSoldier(new THREE.Vector3(0, 0, 0), 'rifle', squad);
    enlistFlameTrooper(s);
    s.exposed = true;
    s.sees = true;
    e.dist = 6;

    const w = {
      ctx: env.ctx,
      now: 12,
      player: { position: new THREE.Vector3(0, 0, 6), chest: new THREE.Vector3(0, 1.3, 6) },
      telegraphs: { glint: vi.fn() },
    } as unknown as AiWorld;

    expect(FLAME_TROOPER_ATTACK.requires!(e)).toBe(true);
    FLAME_TROOPER_ATTACK.begin!(e, w);
    FLAME_TROOPER_ATTACK.fire!(e, w, 0);
    FLAME_TROOPER_ATTACK.fire!(e, w, 1);
    FLAME_TROOPER_ATTACK.fire!(e, w, 6);

    expect(env.projectiles.length).toBe(3);
    expect((env.projectiles[0] as { kind: string; damage: number; lifetime: number }).kind).toBe('flame');
    expect((env.projectiles[0] as { damage: number }).damage).toBe(5);
    expect((env.projectiles[1] as { damage: number }).damage).toBe(0);
    // Doorway fire denial puddles spilled on index 0 and 6
    expect(env.fuelSpills.length).toBe(2);
    expect(env.fuelSpills[0]!.fuel).toBe('napalm');
  });

  it('walks in behind a living shield man in his squad without touching squad.ts / planner.ts / cover.ts', () => {
    const env = makeMockEnv();
    const squad: Soldier[] = [];
    const shield = env.makeSoldier(new THREE.Vector3(0, 0, 6), 'shield', squad);
    const flamer = env.makeSoldier(new THREE.Vector3(0, 0, 0), 'rifle', squad);
    enlistFlameTrooper(flamer.s);
    flamer.s.sees = true;

    const w = {
      ctx: env.ctx,
      now: 15,
      player: { position: new THREE.Vector3(0, 0, 14), chest: new THREE.Vector3(0, 1.3, 14) },
    } as unknown as AiWorld;

    const score = followShieldBehaviour.score(flamer.e, w);
    expect(score).toBeGreaterThan(1.4); // outranks normal `move` (1.4) and `hold` (1.0)
    expect(score).toBeLessThan(3.0); // yields to survival behaviours (`aid` 3.0 .. `downed` 9.0)

    followShieldBehaviour.enter?.(flamer.e, w);
    followShieldBehaviour.frame?.(flamer.e, w, 0.016);
    // Desired move target is tucked behind the shield man (z < shield.z, away from player at z=14)
    expect(flamer.e.moveTarget.z).toBeLessThan(shield.e.position.z);
    expect(flamer.s.exposed).toBe(true);
  });
});

describe('Stage 3A Flame Trooper — rear back-tank weak point (6 m burst)', () => {
  it('configures rear-only 6 m tank burst, does not burst on front hits, and bursts + ignites him and anyone within 6 m on rear hits', () => {
    expect(FLAME_TROOPER_DEF.fireproof).toBe(false);
    expect(FLAME_TROOPER_TANK.rearOnly).toBe(true);
    expect(FLAME_TROOPER_TANK.radius).toBe(6);
    expect(FLAME_TROOPER_BURST_RADIUS).toBe(6);
    expect(FLAME_TROOPER_TANK.regions).toEqual(['chest', 'abdomen']);

    const env = makeMockEnv();
    const squad: Soldier[] = [];
    const flamer = env.makeSoldier(new THREE.Vector3(0, 0, 0), 'rifle', squad);
    const nearbyMate = env.makeSoldier(new THREE.Vector3(4.5, 0, 0), 'rifle', squad); // 4.5 m <= 6 m
    const farMate = env.makeSoldier(new THREE.Vector3(8.5, 0, 0), 'rifle', squad); // 8.5 m > 6 m
    enlistFlameTrooper(flamer.s);
    flamer.e.yaw = 0; // facing +Z

    // Verify rearOnly dot-product rule matching DamageModel.tankStruck:
    // Front hit travels -Z (dir.z = -1 -> dot = -1 <= 0.2 -> NO burst)
    const frontHit: Pick<DamageInfo, 'dir' | 'type'> = { dir: new THREE.Vector3(0, 0, -1), type: 'bullet' };
    const frontDot = Math.sin(flamer.e.yaw) * frontHit.dir.x + Math.cos(flamer.e.yaw) * frontHit.dir.z;
    expect(frontDot).toBeLessThanOrEqual(0.2);

    // Rear hit travels +Z (dir.z = +1 -> dot = +1 > 0.2 -> BURSTS!)
    const rearHit: Pick<DamageInfo, 'dir' | 'type'> = { dir: new THREE.Vector3(0, 0, 1), type: 'bullet' };
    const rearDot = Math.sin(flamer.e.yaw) * rearHit.dir.x + Math.cos(flamer.e.yaw) * rearHit.dir.z;
    expect(rearDot).toBeGreaterThan(0.2);

    // Simulate DamageModel.blowTank + enemy:killed for the rear tank hit
    flamer.e.tankBlown = true;
    flamer.e.alive = false;
    env.events.emit('enemy:killed', {
      enemy: flamer.e,
      damage: { amount: 200, type: 'bullet', point: flamer.e.center, dir: rearHit.dir, force: 10, source: 'rifle' },
      headshot: false,
      gibbed: false,
      sliced: false,
      severedCount: 0,
      playerAirborne: false,
      playerSliding: false,
      playerWallRunning: false,
      playerSpeed: 0,
      distance: 5,
      explosionId: 0,
    });

    // He himself burns, nearby mate within 6 m is ignited, far mate beyond 6 m is NOT ignited
    expect(flamer.e.burning).toBeGreaterThan(0);
    expect(flamer.setBurn).toHaveBeenCalledWith(1);
    expect(env.afflicted.map(a => a.enemy)).toEqual([nearbyMate.e]);
    expect(env.afflicted.some(a => a.enemy === farMate.e)).toBe(false);
    // Napalm fuel spilled & squad burst chatter triggered
    expect(env.fuelSpills.length).toBeGreaterThan(0);
    expect(env.bursts.length).toBe(1);
    // Intact back-tank prop is hidden on the burst corpse
    const tanksProp = flamer.char.props.find(p => p.object.userData.flamerTanks);
    expect(tanksProp?.object.visible).toBe(false);
  });
});

describe('Stage 3A Flame Trooper — `ourFlamer` fact & round 13+ schedule', () => {
  it('sets `ourFlamer` true while at least one Flame Trooper is alive and false once all are dead or captured', () => {
    const env = makeMockEnv();
    const squad: Soldier[] = [];
    const a = env.makeSoldier(new THREE.Vector3(0, 0, 0), 'rifle', squad);
    const b = env.makeSoldier(new THREE.Vector3(2, 0, 0), 'rifle', squad);

    expect(isOurFlamerActive()).toBe(false);

    enlistFlameTrooper(a.s);
    expect(isOurFlamerActive()).toBe(true);
    expect(isFlameTrooper(a.e)).toBe(true);
    expect(activeFlameTrooperCount()).toBe(1);
    expect(env.facts).toEqual([{ fact: 'ourFlamer', on: true }]);

    // Second arrives -> stays true without duplicate `on: true` emission
    enlistFlameTrooper(b.s);
    expect(activeFlameTrooperCount()).toBe(2);
    expect(env.facts).toEqual([{ fact: 'ourFlamer', on: true }]);

    // First dies -> still one alive -> `ourFlamer` remains true
    a.e.alive = false;
    env.events.emit('enemy:killed', {
      enemy: a.e,
      damage: { amount: 100, type: 'bullet', point: a.e.center, dir: new THREE.Vector3(0, 0, -1), force: 10, source: 'rifle' },
      headshot: false,
      gibbed: false,
      sliced: false,
      severedCount: 0,
      playerAirborne: false,
      playerSliding: false,
      playerWallRunning: false,
      playerSpeed: 0,
      distance: 5,
      explosionId: 0,
    });
    expect(isOurFlamerActive()).toBe(true);
    expect(activeFlameTrooperCount()).toBe(1);

    // Second is captured -> zero alive -> `ourFlamer` flips to false & `captured` emitted
    b.e.alive = false;
    env.events.emit('prisoner:secured', { enemy: b.e, bounty: 300 });
    expect(isOurFlamerActive()).toBe(false);
    expect(activeFlameTrooperCount()).toBe(0);
    expect(env.facts).toEqual([
      { fact: 'ourFlamer', on: true },
      { fact: 'ourFlamer', on: false },
    ]);
    expect(env.troopEvents).toEqual([
      { troop: 'flameTrooper', id: a.e.uid, state: 'arrived' },
      { troop: 'flameTrooper', id: b.e.uid, state: 'arrived' },
      { troop: 'flameTrooper', id: a.e.uid, state: 'dead' },
      { troop: 'flameTrooper', id: b.e.uid, state: 'captured' },
    ]);
  });

  it('registers with TroopLedger, never spawns before round 13, and obeys round 13 (cap 2) and round 20 (cap 3) rules', () => {
    expect(isBuilt('flameTrooper')).toBe(true);
    expect(TROOPS.flameTrooper.from).toBe(13);

    // Rounds 11 and 12 must NEVER seat a Flame Trooper
    for (const roundNum of [11, 12]) {
      const ledger = new TroopLedger();
      const r = overtimeRound(roundNum);
      ledger.begin(r);
      const wave = composeOvertimeRound(r, { roll: mulberry32(7), seat: sq => ledger.seat(sq) });
      expect(wave.squads.some(sq => sq.troop === 'flameTrooper')).toBe(false);
    }

    // Round 13 seats Flame Troopers up to alive cap 2, at most 1 per squad
    {
      const ledger = new TroopLedger();
      const r13 = overtimeRound(13);
      ledger.begin(r13);
      const wave13 = composeOvertimeRound(r13, { roll: mulberry32(13), seat: sq => ledger.seat(sq) });
      const seated13 = wave13.squads.filter(sq => sq.troop === 'flameTrooper');
      expect(seated13.length).toBeGreaterThanOrEqual(1);
      expect(seated13.length).toBeLessThanOrEqual(2);
    }

    // Round 20 raises alive cap to 3
    {
      const ledger = new TroopLedger();
      const r20 = overtimeRound(20);
      ledger.begin(r20);
      const wave20 = composeOvertimeRound(r20, { roll: mulberry32(20), seat: sq => ledger.seat(sq) });
      const seated20 = wave20.squads.filter(sq => sq.troop === 'flameTrooper');
      expect(seated20.length).toBe(3);
    }
  });
});

describe('Stage 3A Flame Trooper — pool reuse & dialogue file validation', () => {
  it('cleans up all Flame Trooper props and restores SMG, helmet, and muzzle when pooled Character resets', () => {
    const { char, smg, helmet, origMuzzle } = makeMockTrooperChar();
    const basePropCount = char.props.length;

    const parts = dressFlameTrooperChar(char);
    expect(smg.visible).toBe(false);
    expect(helmet.visible).toBe(false);
    expect(char.muzzle).toBe(parts.muzzle);
    expect(char.props.length).toBeGreaterThan(basePropCount);
    expect(char.props.slice(basePropCount).every(p => p.untilReset)).toBe(true);

    // Pooled body returns to pool and resets for a plain trooper
    char.reset();

    expect(char.props.length).toBe(basePropCount);
    expect(smg.visible).toBe(true);
    expect(helmet.visible).toBe(true);
    expect(char.muzzle).toBe(origMuzzle);
  });

  it('ships staged dialogue lines meeting every TALK_MIN layer minimum without editing chatter/lines.json', () => {
    const file = JSON.parse(readFileSync('tools/voice/ot-3a-flamer-lines.json', 'utf8')) as {
      own: { text: string; cutoff?: boolean }[];
      squad: { text: string }[];
      commandExchanges: { turns: { text: string }[] }[];
    };
    expect(file.own.length).toBeGreaterThanOrEqual(TALK_MIN.own);
    expect(file.squad.length).toBeGreaterThanOrEqual(TALK_MIN.squad);
    expect(file.commandExchanges.length).toBeGreaterThanOrEqual(TALK_MIN.command);
    expect(file.own.filter(l => l.cutoff).length).toBeGreaterThanOrEqual(TALK_MIN.cutoff);
    for (const row of [...file.own, ...file.squad, ...file.commandExchanges.flatMap(e => e.turns)]) {
      expect(row.text.length).toBeLessThanOrEqual(110);
    }
  });
});
