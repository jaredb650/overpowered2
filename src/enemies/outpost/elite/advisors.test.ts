/**
 * The Advisors (docs/notes/elite-advisors.md): the keyed moves on a real skeleton, the room checks, the move runner, the
 * hunt's rules, the radio and the team-wiped beats. The world is a stand-in: flat ground, and boxes and holes where asked.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { clipLength, sampleClip, type MoveClip, type MoveOpts } from '../../../characters/animation/moveClip';
import { HumanoidAnimator } from '../../../characters/animation/HumanoidAnimator';
import { archetypeById, rigFor } from '../../../characters/archetypes';
import { HumanoidBone as H } from '../../../characters/rig';
import type { GameEvents } from '../../../core/contracts';
import { EventBus } from '../../../core/events';
import { Enemy } from '../../Enemy';
import { ENEMIES } from '../../data';
import { enlist, Soldier } from '../soldier';
import { advisorCount, advisorRound, eliteRound } from './arrival';
import { advisors, advisorsOf, freshAdvisor } from './advisors';
import { ADVISOR_CLIPS, DIVE_CLIP, KICK_CLIP, PATCH_CLIP, ROLL_CLIP, SMOKE_CLIP, VAULT_CLIP } from './adv/clips';
import { DIVE, KICK, PATCH, SMOKE } from './adv/numbers';
import { arcClear, findLeap, findVault, footing, groundClear, newVault, type PathWorld } from './adv/path';
import { WIPE } from './adv/wipe';
import type { EliteHost, EliteSoldier } from './module';

// ---------------------------------------------------------------------------------------------------------------------------
// A real Advisor skeleton
// ---------------------------------------------------------------------------------------------------------------------------

function skeleton() {
  const def = archetypeById('elite_advisor');
  const rig = rigFor(def);
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((b, i) => {
    bones[i]!.position.set(...b.offset);
    (b.parent >= 0 ? bones[b.parent]! : root).add(bones[i]!);
  });
  const anim = new HumanoidAnimator(bones, rig, def, root, new Set(), () => false);
  anim.setGrip({ socketPos: new THREE.Vector3(0, -0.06, 0.02), socketRot: new THREE.Quaternion(), foregrip: new THREE.Vector3(0, 0, 0.25) });
  const step = (dt = 1 / 60) => {
    anim.update(dt, 0);
    root.updateMatrixWorld(true);
  };
  for (let i = 0; i < 20; i++) step();
  const at = (bone: number) => new THREE.Vector3().setFromMatrixPosition(bones[bone]!.matrixWorld);
  return { anim, root, bones, step, at };
}

const target = new THREE.Vector3(0, 1.7, 5);
const optsFor = (clip: MoveClip): MoveOpts => ({
  target, anchors: { hand: new THREE.Vector3(0, 1.1, 0.5), neck: new THREE.Vector3(0, 1.2, 0.7) }, lift: clip === VAULT_CLIP ? 1.1 : 0,
});

describe('the moves, key by key', () => {
  it('runs forward in time and stays finite between every key', () => {
    const out = new Float64Array(39);
    for (const clip of ADVISOR_CLIPS) {
      for (let i = 1; i < clip.keys.length; i++) expect(clip.keys[i]!.t, `${clip.name} key ${i}`).toBeGreaterThan(clip.keys[i - 1]!.t);
      expect(clip.keys[0]!.t).toBe(0);
      for (let t = 0; t <= clipLength(clip); t += 0.01) {
        sampleClip(clip, t, out);
        expect(out.every(Number.isFinite), `${clip.name} at ${t}`).toBe(true);
      }
    }
  });

  it('passes through its keys and comes to rest at a stop', () => {
    const a = new Float64Array(39), b = new Float64Array(39);
    for (const key of KICK_CLIP.keys) {
      sampleClip(KICK_CLIP, key.t, a);
      expect(a[0]).toBeCloseTo(key.hips[0], 5);
      expect(a[1]).toBeCloseTo(key.hips[1], 5);
      if (!key.stop) continue;
      sampleClip(KICK_CLIP, key.t + 0.002, b);
      expect(Math.abs(b[1]! - a[1]!) / 0.002).toBeLessThan(0.25);
    }
  });

  it('keeps the same clock as the numbers the game uses', () => {
    expect(clipLength(KICK_CLIP)).toBeCloseTo(KICK.end);
    expect(KICK_CLIP.keys.some(k => k.t === KICK.strike)).toBe(true);
    expect(KICK_CLIP.keys.some(k => k.t === KICK.takeoff)).toBe(true);
    expect(clipLength(DIVE_CLIP)).toBeCloseTo(DIVE.end);
    expect(DIVE_CLIP.keys.some(k => k.t === DIVE.touch)).toBe(true);
    expect(DIVE_CLIP.keys.some(k => k.t === DIVE.knee)).toBe(true);
    expect(DIVE.first + (DIVE.shots - 1) * DIVE.gap).toBeLessThanOrEqual(DIVE.touch);
    expect(clipLength(SMOKE_CLIP)).toBeCloseTo(SMOKE.end);
    expect(clipLength(PATCH_CLIP)).toBeCloseTo(PATCH.seconds);
    expect(clipLength(ROLL_CLIP)).toBeCloseTo(0.6);
  });

  it('plays every move on the body without putting any of him under the floor', () => {
    for (const clip of ADVISOR_CLIPS) {
      const body = skeleton();
      body.anim.playMove(clip, optsFor(clip));
      for (let t = 0; t <= clipLength(clip) + 0.2; t += 1 / 60) {
        body.step();
        for (const bone of [H.head, H.hips, H.handL, H.handR, H.footL, H.footR]) {
          const y = body.at(bone).y;
          expect(Number.isFinite(y), `${clip.name} bone ${bone} at ${t.toFixed(2)}`).toBe(true);
          expect(y, `${clip.name} bone ${bone} at ${t.toFixed(2)}`).toBeGreaterThan(-0.02);
        }
      }
    }
  });

  it('puts the boot out at the player at the strike, and his trunk away from it', () => {
    const body = skeleton();
    body.anim.playMove(KICK_CLIP, { target });
    while ((body.anim.move?.t ?? 9) < KICK.strike - 1e-3) body.step(Math.min(1 / 120, KICK.strike - (body.anim.move?.t ?? 0)));
    const foot = body.at(H.footR), hips = body.at(H.hips), head = body.at(H.head);
    expect(foot.z).toBeGreaterThan(0.75);
    expect(foot.y).toBeGreaterThan(0.85);
    expect(head.z).toBeLessThan(foot.z - 0.4);
    expect(hips.y).toBeGreaterThan(0.9);
  });

  it('lays him flat in the dive', () => {
    const body = skeleton();
    body.anim.playMove(DIVE_CLIP, { target });
    for (let t = 0; t < 0.55; t += 1 / 60) body.step();
    const head = body.at(H.head), hips = body.at(H.hips);
    expect(Math.abs(head.y - hips.y)).toBeLessThan(0.4);
    expect(head.x - hips.x).toBeGreaterThan(0.5);
  });

  it('does not slide a planted foot while the root moves under him', () => {
    const body = skeleton();
    body.anim.playMove(KICK_CLIP, { target });
    for (let t = 0; t < 1.15; t += 1 / 60) body.step();
    const was = body.at(H.footR);
    for (let i = 0; i < 6; i++) {
      body.root.position.z += 0.02;
      body.step();
    }
    const now = body.at(H.footR);
    expect(Math.hypot(now.x - was.x, now.z - was.z)).toBeLessThan(0.04);
  });

  it('survives gore reading its speed in the middle of a move (a death in the air)', () => {
    const body = skeleton();
    body.anim.playMove(DIVE_CLIP, { target });
    for (let t = 0; t < 0.4; t += 1 / 60) body.step();
    const t = body.anim.move!.t;
    expect(() => body.anim.update(1 / 90, 0, true)).not.toThrow();
    expect(body.anim.move?.t).toBeCloseTo(t, 9);
    expect(body.anim.move?.clip).toBe(DIVE_CLIP);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Room checks
// ---------------------------------------------------------------------------------------------------------------------------

interface Box { x0: number; x1: number; z0: number; z1: number; h: number }

/** Flat ground at 0, boxes standing on it, and holes in it. */
function ground(boxes: Box[] = [], holes: Omit<Box, 'h'>[] = []): PathWorld {
  const inside = (b: Omit<Box, 'h'>, x: number, z: number) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;
  const top = (x: number, y: number, z: number) => {
    let best = holes.some(h => inside(h, x, z)) ? Number.NaN : 0;
    for (const b of boxes) if (inside(b, x, z) && b.h <= y && !(b.h <= best)) best = b.h;
    return best;
  };
  return {
    wall(from, dir, reach) {
      for (let d = 0; d <= reach; d += 0.02) {
        const x = from.x + dir.x * d, y = from.y + dir.y * d, z = from.z + dir.z * d;
        if (boxes.some(b => inside(b, x, z) && y < b.h)) return d;
      }
      return reach;
    },
    top,
    floor(x, y, z) {
      if (holes.some(h => inside(h, x, z)) || boxes.some(b => inside(b, x, z))) return Number.NaN;
      return y >= 0 ? 0 : Number.NaN;
    },
  };
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

describe('the room checks', () => {
  const wall: Box = { x0: -3, x1: 3, z0: 2, z1: 2.3, h: 3 };
  const waist: Box = { x0: -3, x1: 3, z0: 1.2, z1: 1.8, h: 1.05 };

  it('lets him slide over open floor and never into a wall or off an edge', () => {
    expect(groundClear(ground(), V(0, 0, 0), V(0, 0, 4))).toBe(true);
    expect(groundClear(ground([wall]), V(0, 0, 0), V(0, 0, 4))).toBe(false);
    expect(groundClear(ground([], [{ x0: -3, x1: 3, z0: 3, z1: 6 }]), V(0, 0, 0), V(0, 0, 4))).toBe(false);
    // Ending with a shoulder in the wall is no better than going through it.
    expect(groundClear(ground([wall]), V(0, 0, 0), V(0, 0, 1.85))).toBe(false);
  });

  it('flies over open ground but not through a wall, and only to solid floor', () => {
    expect(arcClear(ground(), V(0, 0, 0), V(0, 0, 4), 0.5)).toBe(true);
    expect(arcClear(ground([wall]), V(0, 0, 0), V(0, 0, 4), 0.5)).toBe(false);
    expect(arcClear(ground([], [{ x0: -3, x1: 3, z0: 3.8, z1: 6 }]), V(0, 0, 0), V(0, 0, 4), 0.5)).toBe(false);
    expect(footing(ground([], [{ x0: -3, x1: 3, z0: 4.2, z1: 6 }]), 0, 0, 4)).toBe(false);
  });

  it('vaults waist cover and nothing taller', () => {
    const v = newVault();
    expect(findVault(ground([waist]), V(0, 0, 0), V(0, 0, 1), v)).toBe(true);
    expect(v.height).toBeCloseTo(1.05);
    expect(v.land.z).toBeGreaterThan(waist.z1 + 0.4);
    expect(v.hand.y).toBeCloseTo(1.05);
    expect(findVault(ground([{ ...waist, h: 2.1 }]), V(0, 0, 0), V(0, 0, 1), v)).toBe(false);
    expect(findVault(ground(), V(0, 0, 0), V(0, 0, 1), v)).toBe(false);
    // Waist cover hard against a wall has nowhere to land.
    expect(findVault(ground([waist, wall]), V(0, 0, 0), V(0, 0, 1), v)).toBe(false);
  });

  it('leaps a hole, and never over cover or across plain floor', () => {
    const out = V(0, 0, 0);
    expect(findLeap(ground([], [{ x0: -5, x1: 5, z0: 1.5, z1: 3 }]), V(0, 0, 0), V(0, 0, 9), out)).toBe(true);
    expect(out.z).toBeGreaterThan(3.2);
    expect(findLeap(ground(), V(0, 0, 0), V(0, 0, 9), out)).toBe(false);
    expect(findLeap(ground([waist]), V(0, 0, 0), V(0, 0, 9), out)).toBe(false);
    // No floor on the far side at all.
    expect(findLeap(ground([], [{ x0: -9, x1: 9, z0: 1.5, z1: 30 }]), V(0, 0, 0), V(0, 0, 9), out)).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// The module on a stand-in Outpost
// ---------------------------------------------------------------------------------------------------------------------------

function fakeBody(uid: number, at: THREE.Vector3): Enemy {
  const e = new Enemy();
  e.uid = uid;
  e.id = 'elite_advisor';
  e.def = ENEMIES.elite_advisor;
  e.alive = true;
  e.health = e.maxHealth = e.def.hp;
  e.position.copy(at);
  e.center.copy(at).y += 1.2;
  e.hasLos = true;
  const bones = Array.from({ length: 17 }, () => new THREE.Bone());
  const anim = {
    playMove: vi.fn(), endMove: vi.fn(), syncMove: vi.fn(), resetFeet: vi.fn(), setPosture: vi.fn(), scriptPosture: vi.fn(), play: vi.fn(), cancelReload: vi.fn(),
    onFootstep: null,
  };
  e.char = { anim, bones, severed: new Set(), archetype: 'elite_advisor', rig: { height: 2 } } as unknown as Enemy['char'];
  return e;
}

function world(places: [number, number][] = [[0, 5]]) {
  const events = new EventBus<GameEvents>();
  const playerSystem = { takeDamage: vi.fn(), launch: vi.fn() };
  const player = {
    position: V(0, 0, 0), eye: V(0, 1.7, 0), chest: V(0, 1.3, 0), velocity: V(0, 0, 0), forward: V(0, 0, 1), alive: true, mount: 'foot', decoy: false,
  };
  const ctx = {
    events,
    player: playerSystem,
    audio: { play: vi.fn() },
    camera: { addTrauma: vi.fn() },
    fx: { dust: vi.fn() },
    gore: { giveBack: vi.fn(), stopBleed: vi.fn() },
    hud: { banner: vi.fn() },
    combat: { spawnProjectile: vi.fn(), enemyMuzzle: vi.fn() },
    characters: {},
    render: {},
    physics: {
      raycastInto(from: THREE.Vector3, dir: THREE.Vector3, reach: number, _group: number, hit: { distance: number }) {
        if (dir.y > -0.9 || from.y > reach) return false;
        hit.distance = from.y;
        return true;
      },
    },
    world: { nav: { groundHeight: () => 0, nearest: (p: THREE.Vector3, _r: number, out: THREE.Vector3) => (out.copy(p), true) } },
  };
  const w = {
    now: 10,
    ctx,
    player,
    telegraphs: { glint: vi.fn() },
    enemies: { knockdown: vi.fn() },
    director: { clearLine: () => true },
  };
  const outpost = {
    commanderDisabled: false,
    commander: { smoke: { pop: vi.fn() } },
    comms: { say: vi.fn(() => -1) },
    soldiers: [] as Soldier[],
    scare: vi.fn(),
    routes: { find: () => false },
    wounds: { revive: vi.fn() },
    suppression: { round: vi.fn() },
  };
  const soldiers: EliteSoldier[] = [];
  const say = vi.fn(() => 1);
  const host = { outpost, w, soldiers, teams: [], round: 16, adaptations: new Set(), adapt: vi.fn(), say } as unknown as EliteHost;
  const module = advisors(host);
  module.init?.();
  const squad = { outpost, name: 'Alpha', members: [] as Soldier[], eliteTeam: null, directed: false, eliteEntry: false, threat: V(0, 0, 0) };
  const men = places.map(([x, z], i) => {
    const s = new Soldier() as unknown as EliteSoldier;
    s.e = fakeBody(100 + i, V(x, 0, z));
    s.e.dist = Math.hypot(x, z);
    s.e.yaw = Math.atan2(-x, -z);
    s.squad = squad as never;
    s.elite = { id: 'elite_advisor', team: null, abandoned: false, aloneSince: -1, special: null, busy: false, tactics: {} as never, survival: { job: 'none' } as never, advisor: freshAdvisor() };
    s.def = { mag: 40, reload: 1.5 } as never;
    s.mag = 40;
    enlist(s.e, s);
    squad.members.push(s);
    soldiers.push(s);
    outpost.soldiers.push(s);
    module.spawned?.(s);
    return s;
  });
  const debug = advisorsOf(host)!;
  const move = module.behaviours!.find(b => b.name === 'advisorMove')!;
  /** The moves only: no thinking, so a test controls what happens. */
  const run = (seconds: number, each?: (t: number) => void, dt = 1 / 60) => {
    for (let t = 0; t < seconds - 1e-9; t += dt) {
      w.now += dt;
      for (const s of men) if (s.e.alive && s.elite.advisor.move.kind !== null) move.frame!(s.e, w as never, dt);
      each?.(t + dt);
    }
  };
  /** The whole module, brain and all. */
  const live = (seconds: number, dt = 1 / 60) => run(seconds, () => module.update!(dt, w.now), dt);
  return { module, host, w, ctx, player, playerSystem, outpost, squad, men, debug, move, run, live, say, events };
}

describe('the flying kick', () => {
  it('hits once for 32 at the strike, throws the player, and lands him on the floor', () => {
    const t = world([[0, 5]]);
    const s = t.men[0]!;
    expect(t.debug.moves.kick(s)).toBe(true);
    expect(t.say).toHaveBeenCalledWith(s, 'advisorKick');
    let airborne = false;
    t.run(1.7, () => { airborne ||= s.e.airborne; });
    expect(airborne).toBe(true);
    expect(t.playerSystem.takeDamage).toHaveBeenCalledTimes(1);
    expect(t.playerSystem.takeDamage.mock.calls[0]![0].amount).toBe(KICK.damage);
    expect(t.playerSystem.launch).toHaveBeenCalledTimes(1);
    expect(s.elite.advisor.move.kind).toBeNull();
    expect(s.e.pinned).toBe(false);
    expect(s.e.airborne).toBe(false);
    expect(s.e.position.y).toBeCloseTo(0);
    expect(s.e.position.z).toBeLessThan(1.6);
    expect(s.e.position.z).toBeGreaterThan(0.5);
  });

  it('misses a player who dashes during the flight, and holds the crouch longer for it', () => {
    const t = world([[0, 5]]);
    const s = t.men[0]!;
    t.debug.moves.kick(s);
    t.run(0.4);
    t.player.position.set(4.5, 0, 0);
    t.run(1.15);
    expect(t.playerSystem.takeDamage).not.toHaveBeenCalled();
    expect(s.elite.advisor.move.kind).toBe('kick');
    t.run(0.3);
    expect(s.elite.advisor.move.kind).toBeNull();
    // He flew where the player was.
    expect(Math.abs(s.e.position.x)).toBeLessThan(0.5);
  });

  it('is called off by a stagger, and by enough damage during the tell', () => {
    const a = world([[0, 5]]);
    a.debug.moves.kick(a.men[0]!);
    a.run(0.2);
    a.men[0]!.e.stagger = 0.6;
    a.run(0.05);
    expect(a.men[0]!.elite.advisor.move.kind).toBeNull();
    const b = world([[0, 5]]);
    const s = b.men[0]!;
    b.debug.moves.kick(s);
    b.run(0.2);
    b.module.hit!(s, { type: 'bullet', source: 'harrow', dir: V(0, 0, 1) } as never, { dealt: 95 } as never);
    expect(s.elite.advisor.move.kind).toBeNull();
    expect(s.e.stagger).toBeGreaterThan(0);
    b.run(1.2);
    expect(b.playerSystem.takeDamage).not.toHaveBeenCalled();
  });

  it('is knocked out of the air by a heavy hit', () => {
    const t = world([[0, 5]]);
    const s = t.men[0]!;
    t.debug.moves.kick(s);
    t.run(0.75);
    expect(s.e.airborne).toBe(true);
    t.module.hit!(s, { type: 'bullet', source: 'harrow', dir: V(0, 0, -1) } as never, { dealt: 60 } as never);
    expect(t.w.enemies.knockdown).toHaveBeenCalledTimes(1);
    expect(s.elite.advisor.move.kind).toBeNull();
    expect(s.e.pinned).toBe(false);
  });

  it('has a cooldown of his own and a lockout for the whole team', () => {
    const t = world([[0, 5], [5, 0.01]]);
    // Nobody looking at either of them: both want to.
    t.player.forward.set(-1, 0, 0);
    t.live(0.5);
    const kicking = () => t.men.filter(s => s.elite.advisor.move.kind === 'kick').length;
    expect(kicking()).toBe(1);
    const first = t.men.find(s => s.elite.advisor.move.kind === 'kick')!;
    expect(first.elite.advisor.kickAt - t.w.now).toBeGreaterThan(KICK.cooldown - 0.6);
    const cell = t.debug.hunt.cell(t.squad as never);
    expect(cell.kickAt - t.w.now).toBeGreaterThan(KICK.teamLock - 0.6);
  });
});

describe('the dive', () => {
  it('goes sideways, fires its eight rounds with no spread between them, and ends 3.5 to 4.5 m away', () => {
    const t = world([[0, 11]]);
    const s = t.men[0]!;
    expect(t.debug.moves.dive(s, 1)).toBe(true);
    expect(t.say).toHaveBeenCalledWith(s, 'advisorDive');
    t.run(1.8);
    expect(t.ctx.combat.spawnProjectile).toHaveBeenCalledTimes(DIVE.shots);
    const moved = Math.hypot(s.e.position.x, s.e.position.z - 11);
    expect(moved).toBeGreaterThanOrEqual(3.4);
    expect(moved).toBeLessThanOrEqual(4.6);
    expect(Math.abs(s.e.position.z - 11)).toBeLessThan(0.2);
    expect(s.elite.advisor.move.kind).toBeNull();
    // He is getting up from it for the rest of the move: no dodge or shot before then.
    expect(s.elite.advisor.recoverUntil).toBeGreaterThan(10);
  });
});

describe('under the crosshair', () => {
  it('rolls when he is far and slips when he is close, then cannot again for a while', () => {
    for (const [far, kind] of [[14, 'roll'], [7, 'slip']] as const) {
      const t = world([[0, far]]);
      const s = t.men[0]!;
      s.e.aimedAt = 0.3;
      s.elite.advisor.diveAt = 1e9;
      s.elite.advisor.smokes = 0;
      t.live(0.3);
      expect(s.elite.advisor.move.kind).toBe(kind);
      expect(s.elite.advisor.dodgeAt - t.w.now).toBeGreaterThan(2);
    }
  });
});

describe('smoke', () => {
  it('drops a cloud in front of him and says so, and the team waits before another', () => {
    const t = world([[0, 11]]);
    const s = t.men[0]!;
    expect(t.debug.moves.smoke(s)).toBe(true);
    expect(t.say).toHaveBeenCalledWith(s, 'advisorSmoke');
    t.run(0.9);
    expect(t.outpost.commander.smoke.pop).toHaveBeenCalledTimes(1);
    expect(s.elite.advisor.smokes).toBe(1);
    expect(t.debug.hunt.cell(t.squad as never).smokeAt - t.w.now).toBeGreaterThan(12);
  });
});

describe('the one with the injector', () => {
  it('is one man a team, and heals a hurt teammate who takes a knee for it', () => {
    const t = world([[0, 9], [0.9, 9]]);
    const [medic, hurt] = t.men as [EliteSoldier, EliteSoldier];
    expect(medic.elite.advisor.medic).toBe(true);
    expect(hurt.elite.advisor.medic).toBe(false);
    hurt.e.health = hurt.e.maxHealth * 0.3;
    expect(t.debug.moves.patch(medic, hurt)).toBe(true);
    expect(hurt.elite.advisor.patched).toBe(true);
    t.run(1.5);
    expect(hurt.e.health).toBeCloseTo(hurt.e.maxHealth * (0.3 + PATCH.heal));
    expect(hurt.elite.advisor.patched).toBe(false);
    expect(medic.elite.advisor.move.kind).toBeNull();
  });
});

describe('their own men and nobody else', () => {
  it('takes no orders, gives no squad to anyone and keeps its own casualties', () => {
    const t = world([[0, 20]]);
    expect(t.squad.directed).toBe(true);
    expect(t.squad.eliteEntry).toBe(true);
    expect(t.module.squadThink!(t.squad as never, { type: 'advisors' } as never, 0)).toBe(true);
    expect(t.module.squadThink!(t.squad as never, null, 0)).toBe(true);
    expect(t.module.squadThink!({ members: [] } as never, { type: 'phalanx' } as never, 0)).toBe(false);
    expect(t.module.claimCasualty!(t.men[0]!, 0)).toBe(true);
    const other = new Soldier();
    expect(t.module.claimCasualty!(other, 0)).toBe(false);
    // Picked by the ordinary rescue for a garrison man: he drops it.
    const garrison = new Soldier();
    t.men[0]!.patient = garrison;
    garrison.rescuer = t.men[0]!;
    t.module.update!(1 / 60, t.w.now);
    expect(t.men[0]!.patient).toBeNull();
    expect(garrison.rescuer).toBeNull();
  });

  it('strolls in when nothing threatens him, and stops the moment something does', () => {
    const t = world([[0, 18]]);
    const s = t.men[0]!;
    const walk = t.module.behaviours!.find(b => b.name === 'advisorHunt')!;
    s.elite.advisor.diveAt = 1e9;
    s.elite.advisor.smokes = 0;
    t.live(0.5);
    walk.frame!(s.e, t.w as never, 1 / 60);
    expect(s.elite.advisor.gait).toBe('swagger');
    expect(s.elite.advisor.swaggering).toBe(true);
    s.e.aimedAt = 0.1;
    walk.frame!(s.e, t.w as never, 1 / 60);
    expect(s.elite.advisor.swaggering).toBe(false);
    expect(s.elite.advisor.gait).not.toBe('swagger');
  });
});

describe('beside the survival side', () => {
  it('starts no move while he has a fire to put out, and drops the one he was in', () => {
    const t = world([[0, 11]]);
    const s = t.men[0]!;
    s.elite.survival.job = 'roll';
    expect(t.debug.moves.able(s)).toBe(false);
    s.elite.survival.job = 'none';
    expect(t.debug.moves.dive(s, 1)).toBe(true);
    t.run(0.3);
    s.elite.survival.job = 'doomed';
    t.run(0.05);
    expect(s.elite.advisor.move.kind).toBeNull();
  });
});

describe('a team dying', () => {
  it('says when one is left, then plays the three beats when he goes', () => {
    const t = world([[0, 20], [4, 20]]);
    const garrison = new Soldier();
    garrison.e = fakeBody(900, V(2, 0, 18));
    t.outpost.soldiers.push(garrison);
    const [a, b] = t.men as [EliteSoldier, EliteSoldier];
    const gone = (s: EliteSoldier) => {
      s.e.alive = false;
      const list = t.host.soldiers as EliteSoldier[];
      list.splice(list.indexOf(s), 1);
      t.outpost.soldiers.splice(t.outpost.soldiers.indexOf(s), 1);
      t.module.removed!(s);
    };
    gone(a);
    t.live(0.3);
    expect(t.say).toHaveBeenCalledWith(b, 'advisorLast', true);
    gone(b);
    t.events.emit('elite:teamWiped', { team: 'advisors', squad: 'Alpha' });
    t.say.mockClear();
    t.live(WIPE.banner + 0.1);
    expect(t.ctx.hud.banner).toHaveBeenCalledWith('ADVISOR TEAM ELIMINATED', expect.any(String), expect.any(String));
    t.live(WIPE.garrison);
    expect(t.outpost.scare).toHaveBeenCalledWith(garrison, expect.any(Number));
    expect(t.outpost.comms.say).toHaveBeenCalledWith('fear', garrison, null, { force: true });
    t.live(WIPE.rally);
    expect(t.say).toHaveBeenCalledWith(null, 'advisorTeamWiped', true);
  });
});

describe('when they come', () => {
  it('is round 16, then every third round that has no boss, three men and from 22 four, one team at a time', () => {
    const rounds = Array.from({ length: 30 }, (_, i) => i + 11).filter(advisorRound);
    expect(rounds[0]).toBe(16);
    for (const r of rounds) expect((r - 16) % 3).toBe(0);
    expect(advisorCount(16)).toBe(3);
    expect(advisorCount(22)).toBe(4);
    for (let r = 11; r <= 40; r++) {
      const teams = eliteRound(r, 60, () => 0.5).teams.filter(x => x.type === 'advisors');
      expect(teams.length).toBe(advisorRound(r) ? 1 : 0);
      for (const team of teams) expect(team.members.every(m => m === 'elite_advisor')).toBe(true);
    }
  });
});
