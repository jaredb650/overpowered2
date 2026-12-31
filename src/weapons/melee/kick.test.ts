/**
 * Sparta kick & grounded-enemy head stomp (`F` / `melee` action):
 *  - Weapons + Combat + Kick on real Rapier (makeRange): never draws/swings knife or sword, clears swarms,
 *    plays kick_swing on throw and kick_hit on chest contact, plays stomp_hit immediately on head stomp trigger,
 *    and effortlessly head-stomps ANY grounded opponent (downed ragdoll, rising, crawling prone, legless, collapsed).
 *  - Real EnemyManager + DamageModel: Sparta kick launches humans (and Riot shielders) into immediate flying
 *    ragdolls (`gore.knockdown`), and a follow-up head stomp kills & explodes any grounded enemy's head (`'burst'`).
 *  - Viewmodel Legs: drives swift, violent right-boot kick/stomp poses and weapon dip cleanly.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../characters/archetypes';
import { HumanoidBone as B, type GoreRegion } from '../../characters/rig';
import { KNEE_HOLD_S, KNEE_QUICK_HOLD_S } from './kneeBeat';
import type { CharacterInstance, Ctx, DamageInfo } from '../../core/contracts';
import type { EnemyId, KickMove, MeleeFx, WeaponId } from '../../core/gameplay';
import { EnemyManager } from '../../enemies/EnemyManager';
import { makeCtx } from '../../sandbox/harness';
import { makeRange, type Dummy, type Range } from '../testkit';
import { Kit } from '../viewmodels/kit/kit';
import { Legs } from '../viewmodels/legs';
import { KICK_CAMS, KICK_DEFS, type Cue } from '../viewmodels/kicks';
import { liftShape } from '../../player/CameraRig';
import { isKickSource, kickThrowSpeed } from '../../enemies/damage';
import { KICK_SOURCES as CHATTER_KICKS } from '../../enemies/outpost/chatter/kit';
import { creditRule } from '../../net/world/credit';
import { MOVE } from '../../player/tuning';
import { isMeleeSource } from '../../progression/hardware';
import { arcTimeOf } from './kickArc';
import {
  AXE_KICK, CHAIN, SPINNING_BACK_KICK,
  BACK_KICK,
  FEET_OUT,
  DIVE_KICK,
  FLYING_KNEE,
  FLYING_SIDE_KICK,
  KICK,
  LEG_SWEEP,
  ROUNDHOUSE,
  SLIDE_TACKLE,
  STOMP,
  TORNADO,
  WALL_KICK,
  DASH_KICK,
  GROUND_KNEE,
  GROUND_SIDE_KICK,
  KICK_CONTACT,
  KICK_RULES,
  LEG_REACH,
  VAULT_KICK,
  isCrawlingProne,
  isGroundedOpponent,
  kickSpeedScale,
  timesOf,
  wallKickDir,
} from './Kick';

let r: Range;

beforeAll(async () => {
  r = await makeRange();
});

function setup(weapon: WeaponId = 'smg'): void {
  r.reset();
  r.player.position.set(0, 0, 0);
  r.player.eye.set(0, 1.6, 0);
  r.player.forward.set(0, 0, -1);
  r.player.yaw = 0;
  r.player.velocity.set(0, 0, 0);
  r.player.grounded = true;
  r.player.sliding = false;
  r.player.wallRunning = false;
  r.player.wallSide = 0;
  const loose = r.player as unknown as { state?: string; crouched?: boolean; kickOffWall?: unknown; wallOut?: unknown };
  loose.state = undefined;
  loose.crouched = false;
  loose.kickOffWall = undefined;
  loose.wallOut = undefined;
  r.weapons.give(weapon);
  r.weapons.switchTo(weapon);
  r.run(0.5);
}

function press(action: 'melee' | 'fire' | 'aim'): void {
  r.input.simulate(action, true);
  r.run(1 / 60);
  r.input.simulate(action, false);
}

function makeGroundedDummy(
  x: number,
  z: number,
  mode: 'prone' | 'legless' | 'downed' | 'rising' | 'crouching' = 'prone',
  headY = 0.25,
  health = 50,
): Dummy {
  const d = r.enemies.add(x, z, 100);
  d.health = health;
  d.center.set(x, 0.35, z);
  const headIdx = d.char.rig.bones.findIndex(b => b.name === 'head');
  if (headIdx >= 0) {
    d.char.bones[headIdx]!.position.set(x, headY, z);
    d.char.bones[headIdx]!.updateMatrixWorld(true);
  }
  if (mode === 'prone') {
    (d.char as unknown as { anim: { prone: boolean } }).anim = { prone: true };
  } else if (mode === 'legless') {
    (d.char.severed as Set<GoreRegion>).add('legL');
    (d.char.severed as Set<GoreRegion>).add('legR');
  } else if (mode === 'downed') {
    (d as unknown as { downed: boolean }).downed = true;
  } else if (mode === 'rising') {
    (d as unknown as { rising: number }).rising = 0.4;
  }
  return d;
}

describe('F key Sparta kick and head stomp (Weapons + Combat)', () => {
  it('kicks on F without ever drawing or swinging the knife or sword, playing kick_swing on throw and kick_hit on hit', () => {
    setup('smg');
    const vm = r.ctx.viewmodel as unknown as {
      equip: ReturnType<typeof vi.fn>;
      swing: ReturnType<typeof vi.fn>;
      kick?: ReturnType<typeof vi.fn>;
    };
    const equipSpy = vi.spyOn(vm, 'equip');
    const swingSpy = vi.spyOn(vm, 'swing');
    const audioPlay = vi.spyOn(r.ctx.audio, 'play');
    const kickCalls: { move: KickMove; seconds: number }[] = [];
    vm.kick = vi.fn((move: KickMove, seconds: number) => kickCalls.push({ move, seconds }));

    const target = r.enemies.add(0, -1.6);
    press('melee');
    expect(audioPlay.mock.calls.some(call => call[0] === 'kick_swing')).toBe(true);
    r.run(KICK.impactAt + 0.05);

    expect(kickCalls).toEqual([{ move: 'kick', seconds: KICK.duration }]);
    expect(equipSpy).not.toHaveBeenCalled();
    expect(swingSpy).not.toHaveBeenCalled();
    expect(target.hits).toHaveLength(1);
    expect(target.hits[0]!.source).toBe('kick');
    expect(target.hits[0]!.type).toBe('melee');
    expect(target.hits[0]!.force).toBe(KICK.force);
    expect(audioPlay.mock.calls.some(call => call[0] === 'kick_hit')).toBe(true);

    r.run(0.5);
    expect(r.weapons.current).toBe('smg');
    expect(equipSpy).not.toHaveBeenCalled();
    audioPlay.mockRestore();
  });

  it('plays the move\'s cues (viewmodels/kicks) with the numbers it used inline: on the press, and once on the first hit', () => {
    setup('smg');
    const camKick = vi.spyOn(r.ctx.camera, 'kick');
    const path = vi.fn();
    (r.ctx.camera as { path?: unknown }).path = path;
    const fov = vi.spyOn(r.ctx.camera as unknown as { fovPunch: (d: number, s: number) => void }, 'fovPunch');
    const audioPlay = vi.spyOn(r.ctx.audio, 'play');
    const vm = r.ctx.viewmodel as unknown as { kickHit?: (s: number) => void };
    const hits: number[] = [];
    vm.kickHit = (strength: number) => hits.push(strength);

    r.enemies.add(0, -1.6);
    press('melee');
    expect(audioPlay).toHaveBeenCalledWith('kick_swing', { volume: 1, pitch: 1, pitchJitter: 0.05 });
    // The Sparta kick's cues (ground.ts): the view's own path from the press, a beat just after `chamberEnd`, the hit.
    expect(path).toHaveBeenCalledExactlyOnceWith(KICK_CAMS.kick);
    expect(camKick).not.toHaveBeenCalled();
    expect(fov).not.toHaveBeenCalled();
    expect(hits).toEqual([]);
    r.run(KICK.chamberEnd + 0.02);
    expect(fov).toHaveBeenCalledWith(3.2, 0.12);
    expect(hits).toEqual([]);
    r.run(KICK.impactAt - KICK.chamberEnd + 0.03);
    expect(hits).toEqual([1]);
    const onHit = camKick.mock.calls.filter(c => c[0] === 0.044);
    expect(onHit).toHaveLength(1);
    expect(onHit[0]).toEqual([0.044, 0, 0.012]);
    expect(fov).toHaveBeenCalledWith(5.2, 0.16);
    r.run(0.5);
    expect(hits).toEqual([1]);
    camKick.mockRestore();
    fov.mockRestore();
    audioPlay.mockRestore();
    delete vm.kickHit;
    delete (r.ctx.camera as { path?: unknown }).path;
  });

  it('still kicks on F when knife or sword is equipped, while left click slashes normally', () => {
    setup('knife');
    const target = r.enemies.add(0, -1.3);

    press('melee');
    r.run(KICK.impactAt + 0.05);
    expect(target.hits).toHaveLength(1);
    expect(target.hits[0]!.source).toBe('kick');

    // Wait out kick + cooldown, then verify left click slashes with the equipped knife.
    r.run(KICK.duration + KICK.cooldown + 0.05);
    expect(r.weapons.current).toBe('knife');
    press('fire');
    r.run(0.05);
    expect(target.hits).toHaveLength(2);
    expect(target.hits[1]!.source).toBe('knife');
  });

  it('clears a swarm in a wide front arc and fans flanking enemies outward, ignoring enemies behind or walled off', () => {
    setup('smg');
    const center = r.enemies.add(0, -1.8);
    const leftFlank = r.enemies.add(-1.1, -1.4);
    const rightFlank = r.enemies.add(1.1, -1.4);
    const behind = r.enemies.add(0, 1.4);

    press('melee');
    r.run(KICK.impactAt + 0.05);

    expect(center.hits).toHaveLength(1);
    expect(leftFlank.hits).toHaveLength(1);
    expect(rightFlank.hits).toHaveLength(1);
    expect(behind.hits).toHaveLength(0);

    // Center flies straight back along -Z; flanks fan outward to open breathing room.
    expect(center.hits[0]!.dir.z).toBeLessThan(-0.95);
    expect(leftFlank.hits[0]!.dir.x).toBeLessThan(-0.15);
    expect(rightFlank.hits[0]!.dir.x).toBeGreaterThan(0.15);

    // Enemy behind a wall is not struck even inside reach.
    const wx = 120;
    r.wall(-0.9, 0.3, 'concrete', wx, 2.5);
    r.player.position.set(wx, 0, 0);
    r.player.eye.set(wx, 1.6, 0);
    r.run(KICK.duration + KICK.cooldown + 0.1);
    const walled = r.enemies.add(wx, -1.7);
    press('melee');
    r.run(KICK.impactAt + 0.05);
    expect(walled.hits).toHaveLength(0);
  });

  it('executes a lethal fallback head stomp on compromised grounded opponents when looking down in 3D, never on healthy crouching shooters or full-HP unhurt downed foes', () => {
    for (const mode of ['prone', 'legless', 'downed', 'rising'] as const) {
      setup('smg');
      // Look downward directly toward the grounded enemy at (0, 0.25, -1.6) from eye (0, 1.6, 0).
      r.player.forward.set(0, -1.35, -1.6).normalize();
      const kickCalls: KickMove[] = [];
      (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);
      const audioPlay = vi.spyOn(r.ctx.audio, 'play');

      const grounded = makeGroundedDummy(0, -1.6, mode, 0.25, mode === 'prone' || mode === 'legless' ? 100 : 55);
      if (mode === 'prone' || mode === 'legless') expect(isCrawlingProne(grounded)).toBe(true);
      expect(isGroundedOpponent(grounded, undefined, 0.25)).toBe(true);

      press('melee');
      expect(kickCalls).toEqual(['stomp']);
      // Head stomp sound plays immediately when triggered (not kick_swing).
      expect(audioPlay.mock.calls.some(call => call[0] === 'stomp_hit')).toBe(true);
      expect(audioPlay.mock.calls.some(call => call[0] === 'kick_swing')).toBe(false);
      // Should not connect before heel slams down.
      r.run(0.04);
      expect(grounded.hits).toHaveLength(0);

      // Connects at STOMP.impactAt with lethal head-piercing stomp.
      r.run(STOMP.impactAt);
      expect(grounded.hits).toHaveLength(1);
      const hit = grounded.hits[0]!;
      expect(hit.source).toBe('stomp');
      expect(hit.type).toBe('melee');
      expect(hit.region).toBe('head');
      expect(hit.amount).toBeGreaterThanOrEqual(STOMP.damage);
      expect(hit.dir.y).toBeLessThan(-0.7);
      expect(grounded.alive).toBe(false);
      audioPlay.mockRestore();
    }

    // Healthy crouching soldier (low headY = 0.85, full HP) must NEVER be treated as grounded or stompable!
    setup('smg');
    r.player.forward.set(0, -0.75, -1.6).normalize();
    const kickCalls: KickMove[] = [];
    (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);
    const crouching = makeGroundedDummy(0, -1.6, 'crouching', 0.85, 100);
    expect(isGroundedOpponent(crouching, undefined, 0.85)).toBe(false);
    press('melee');
    expect(kickCalls).toEqual(['kick']);

    // 100%-HP unhurt, non-dazed downed soldier is NOT a free instant stomp (Sparta-kick cheese rejected).
    setup('smg');
    r.player.forward.set(0, -1.35, -1.6).normalize();
    kickCalls.length = 0;
    (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);
    const fullHpDowned = makeGroundedDummy(0, -1.6, 'downed', 0.25, 100);
    expect(isGroundedOpponent(fullHpDowned, undefined, 0.25)).toBe(false);
    press('melee');
    expect(kickCalls).toEqual(['kick']);
  });

  it('allows a fallback head stomp on a burning downed soldier at full health', () => {
    setup('smg');
    r.player.forward.set(0, -1.35, -1.6).normalize();
    const target = makeGroundedDummy(0, -1.6, 'downed', 0.25, 100);
    target.burning = 5;
    press('melee');
    r.run(STOMP.impactAt + 0.05);
    expect(target.hits[0]?.source).toBe('stomp');
  });

  it('requires looking down in 3D to stomp (never hijacking a Sparta kick on underfoot enemies when looking level/up) and yields when single-player executions own finishers', () => {
    // 1) Long reach (2.8 m ahead) looking directly down at a hurt downed skull triggers fallback stomp with forward step-in lunge.
    setup('smg');
    r.player.forward.set(0, -1.35, -2.8).normalize();
    const kickCalls: KickMove[] = [];
    (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);
    const farDowned = makeGroundedDummy(0, -2.8, 'downed', 0.25, 50);
    press('melee');
    expect(kickCalls).toEqual(['stomp']);
    expect(r.player.velocity.z).toBeLessThan(-3);
    r.run(STOMP.impactAt + 0.05);
    expect(farDowned.alive).toBe(false);
    expect(farDowned.hits[0]!.source).toBe('stomp');

    // 2) Underfoot grounded enemy when looking straight ahead or up NEVER hijacks F — executes Sparta kick instead!
    for (const fwd of [new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0.35, -0.94).normalize()]) {
      setup('smg');
      r.player.forward.copy(fwd);
      kickCalls.length = 0;
      (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);
      const underfoot = makeGroundedDummy(0.4, -0.6, 'downed', 0.25, 50);
      press('melee');
      expect(kickCalls).toEqual(['kick']);
      r.run(STOMP.impactAt + 0.05);
      expect(underfoot.hits.every(h => h.source !== 'stomp')).toBe(true);
    }

    // 3) When single-player executions own finishers (`weapons.execOwnsStomp`, nobody offered), Kick NEVER hijacks into stomp.
    setup('smg');
    r.player.forward.set(0, -1.35, -1.6).normalize();
    kickCalls.length = 0;
    (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);
    makeGroundedDummy(0, -1.6, 'downed', 0.25, 50);
    r.weapons.meleeHold = { offer: () => false, begin: vi.fn() };
    r.weapons.execOwnsStomp = true;
    press('melee');
    expect(kickCalls).toEqual(['kick']);
    // 4) A hold with no such claim (the Juggernaut's, in every swarm mode) leaves the plain stomp alone.
    r.weapons.execOwnsStomp = false;
    setup('smg');
    r.player.forward.set(0, -1.35, -1.6).normalize();
    kickCalls.length = 0;
    makeGroundedDummy(0, -1.6, 'downed', 0.25, 50);
    press('melee');
    expect(kickCalls).toEqual(['stomp']);
    r.weapons.meleeHold = null;
  });

  it('does not head-stomp a downed enemy still flying high in midair, and Sparta-kicks a point-blank standing threat ahead', () => {
    setup('smg');
    const kickCalls: KickMove[] = [];
    (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);

    // Airborne / unlanded downed enemy falling past a ledge (head <= 1.3 m above player feet, no floor support under skull)
    // is rejected by both isGroundedOpponent and fallback findStompTarget.
    const unlanded = makeGroundedDummy(0, -1.5, 'downed', 0.25, 50);
    expect(isGroundedOpponent(unlanded, { downed: () => ({ standing: false, landed: false, groundY: 0 }) }, 0.25)).toBe(false);
    expect(isGroundedOpponent(unlanded, { downed: () => ({ standing: false, landed: true, groundY: -3.0 }) }, 0.25)).toBe(false);
    (unlanded as unknown as { airborne: boolean }).airborne = true;
    expect(isGroundedOpponent(unlanded, undefined, 0.25)).toBe(false);
    // Player on a high ledge (y = 5), enemy falling past at y = 5.25 with floor at y = 0: falls through to kick, not stomp!
    setup('smg');
    r.player.position.set(0, 5, 0);
    r.player.eye.set(0, 6.6, 0);
    r.player.forward.set(0, -0.75, -0.66).normalize();
    kickCalls.length = 0;
    (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);
    const fallingPastLedge = makeGroundedDummy(0, -1.5, 'downed', 5.25, 50);
    fallingPastLedge.position.set(0, 5, -1.5);
    fallingPastLedge.center.set(0, 5.25, -1.5);
    press('melee');
    expect(kickCalls).toEqual(['kick']);

    // Reset back to floor for the existing midair & standing threat assertions.
    setup('smg');
    kickCalls.length = 0;
    (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);

    // Midair flying body (head 1.8 m high) is not stomped.
    makeGroundedDummy(0, -1.5, 'downed', 1.8);
    press('melee');
    expect(kickCalls).toEqual(['kick']);

    // Standing enemy point-blank straight ahead wins over a farther grounded enemy when looking level.
    setup('smg');
    kickCalls.length = 0;
    (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);
    const standing = r.enemies.add(0, -1.0);
    makeGroundedDummy(0, -1.9, 'prone');

    press('melee');
    r.run(KICK.impactAt + 0.05);
    expect(kickCalls).toEqual(['kick']);
    expect(standing.hits).toHaveLength(1);
    expect(standing.hits[0]!.source).toBe('kick');
  });

  it('shows SHIELD BROKEN callout and armorBroken hitmarker when kicking a blocking Riot shield', () => {
    setup('smg');
    const shielder = r.enemies.add(0, -1.6);
    const origApply = r.enemies.applyDamage.bind(r.enemies);
    const applySpy = vi.spyOn(r.enemies, 'applyDamage').mockImplementation((enemy, dmg) => {
      if (enemy === shielder && dmg.source === 'kick') {
        return { dealt: 0, killed: false, headshot: false, severed: [], blocked: true, armour: 'broken' };
      }
      return origApply(enemy, dmg);
    });
    const hitMarker = vi.spyOn(r.ctx.hud, 'hitMarker');
    const callout = vi.fn();
    (r.ctx.hud as unknown as { callout?: (text: string) => void }).callout = callout;

    press('melee');
    r.run(KICK.impactAt + 0.05);

    expect(callout).toHaveBeenCalledWith('SHIELD BROKEN');
    expect(hitMarker).toHaveBeenCalledWith('armorBroken');
    applySpy.mockRestore();
    hitMarker.mockRestore();
  });
});

describe('Movement-intertwined martial-arts kicks (Dive, Slide, Roundhouse, Tornado, Wall, Back)', () => {
  it('Dive Kick: homes in, pushes off the chest on contact and refreshes the air kick for chaining', () => {
    setup('smg');
    const kickCalls: KickMove[] = [];
    (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);
    const callout = vi.fn();
    (r.ctx.hud as unknown as { callout?: (text: string) => void }).callout = callout;

    // Airborne jump forward (no keys held: W is the flying side kick) with an enemy inside strike + magnet range ahead.
    r.player.grounded = false;
    r.player.position.set(0, 1.1, 0);
    r.player.eye.set(0, 2.7, 0);
    r.player.velocity.set(0, 2.0, -6);
    const target = r.enemies.add(0.4, -2.0, 200);
    target.center.set(0.4, 1.1, -2.0);

    press('melee');

    expect(kickCalls).toEqual(['diveKick']);
    // Magnet steers toward enemy (+X, -Z) before contact.
    expect(r.player.velocity.x).toBeGreaterThan(1.4);
    expect(r.player.velocity.z).toBeLessThan(-6);

    // Not before the feet reach him: 2 m out, the leg (1 m from the hip) is short of his body.
    r.run(DIVE_KICK.impactAt + 0.02);
    expect(target.hits).toHaveLength(0);
    // Fly in under the homing until the boot lands.
    for (let i = 0; i < 30 && target.hits.length === 0; i++) {
      r.player.position.addScaledVector(r.player.velocity, 1 / 60);
      r.player.eye.set(r.player.position.x, r.player.position.y + 1.6, r.player.position.z);
      r.run(1 / 60);
    }
    expect(target.hits).toHaveLength(1);
    expect(target.hits[0]!.source).toBe('diveKick');
    expect(target.hits[0]!.amount).toBe(DIVE_KICK.damage);
    expect(callout).toHaveBeenCalledWith('DIVE KICK');
    // Homing bent the approach to the right, but the run-up was straight ahead.
    expect(r.player.velocity.x).toBeCloseTo(0);
    expect(r.player.velocity.y).toBeCloseTo(DIVE_KICK.bounceUp);
    expect(r.player.velocity.z).toBeCloseTo(6);

    // Wait out dive kick + cooldown while STILL airborne — enemy bounce refreshed our air kick!
    r.run(DIVE_KICK.duration + DIVE_KICK.cooldown + 0.05);
    r.player.velocity.set(0, -1, -4);
    target.alive = false;
    press('melee');
    expect(kickCalls).toEqual(['diveKick', 'diveKick']);
    // Second dive kick with no enemy lurches forward as a 3rd dash.
    expect(r.player.velocity.z).toBeLessThan(-14);
  });

  it.each([30, 60, 144])('Dive Kick reverses diagonal momentum even when homing brakes to a stop at %i fps', fps => {
    fresh();
    air();
    r.player.velocity.set(8, -3, -6);
    const man = r.enemies.add(0, -0.65, 1000);
    press('melee');
    expect(Math.hypot(r.player.velocity.x, r.player.velocity.z)).toBeCloseTo(0);
    flyUntil(DIVE_KICK.duration, () => man.hits.length > 0, true, fps);
    expect(man.hits).toHaveLength(1);
    expect(r.player.velocity.x).toBeCloseTo(-8);
    expect(r.player.velocity.z).toBeCloseTo(6);
    expect(r.player.velocity.y).toBeCloseTo(DIVE_KICK.bounceUp);
  });

  it.each([30, 60, 144])('Dive Kick stays on the near side and rebounds on close hits at %i fps', fps => {
    for (const [distance, speed, health] of [[0.65, 0, 1], [1.3, 28, 1000], [4, 0, 1000]] as const) {
      const f = fresh();
      air(1.5);
      r.player.velocity.z = -speed;
      const man = r.enemies.add(0, -distance, health);
      press('melee');
      flyUntil(DIVE_KICK.duration, () => man.hits.length > 0, true, fps);
      expect(man.hits, `from ${distance} m at ${speed} m/s`).toHaveLength(1);
      expect(r.player.position.z).toBeGreaterThan(-distance);
      expect(r.player.velocity.z).toBeCloseTo(Math.max(DIVE_KICK.bounceBack, speed));
      expect(r.player.velocity.y).toBeCloseTo(DIVE_KICK.bounceUp);
      const impactZ = r.player.position.z;
      flyUntil(0.1, () => false, true, fps);
      expect(r.player.position.z).toBeGreaterThan(impactZ);
      expect(f.contacts.n).toBe(1);
    }
  });

  it('Dive Kick with only slight drift springs back along the homing path', () => {
    fresh();
    air();
    r.player.velocity.x = 0.1;
    const man = r.enemies.add(1.5, -2, 1000);
    press('melee');
    flyUntil(DIVE_KICK.duration, () => man.hits.length > 0);
    expect(man.hits).toHaveLength(1);
    expect(r.player.velocity.x).toBeCloseTo(-0.6 * DIVE_KICK.bounceBack);
    expect(r.player.velocity.z).toBeCloseTo(0.8 * DIVE_KICK.bounceBack);
  });

  it('Dive Kick reverses a fast sideways run-up even on a late hit after a free lurch', () => {
    fresh();
    air(0.4);
    r.player.velocity.x = -36;
    press('melee');
    const man = r.enemies.add(0, -1, 1000);
    r.run(DIVE_KICK.impactAt + 0.02);
    expect(man.hits).toHaveLength(1);
    expect(r.player.velocity.x).toBeCloseTo(KICK_RULES.keepSpeed.cap);
    expect(r.player.velocity.z).toBeCloseTo(0);
  });

  it('Dive Kick still pushes back if a free lurch meets an enemy directly underneath', () => {
    fresh();
    air(0.4);
    press('melee');
    const man = r.enemies.add(0, 0, 1000);
    r.run(DIVE_KICK.impactAt + 0.02);
    expect(man.hits).toHaveLength(1);
    expect(r.player.velocity.toArray()).toEqual([expect.closeTo(0), DIVE_KICK.bounceUp, DIVE_KICK.bounceBack]);
  });

  it('Dive Kick without enemy acts as a once-per-airtime 3rd-dash forward lurch and resets on landing or wall-run', () => {
    setup('smg');
    const kickCalls: KickMove[] = [];
    (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);

    r.player.grounded = false;
    r.player.position.set(0, 1.4, 0);
    r.player.eye.set(0, 3.0, 0);
    r.player.velocity.set(0, -1.0, -5.0);

    // 1st airborne dive kick with no enemy: aggressive forward air-lurch + lift.
    press('melee');
    expect(kickCalls).toEqual(['diveKick']);
    expect(r.player.velocity.z).toBeLessThanOrEqual(-DIVE_KICK.lurchSpeed + 0.5);
    expect(r.player.velocity.y).toBeGreaterThanOrEqual(DIVE_KICK.lurchLift - 0.1);

    // Wait for cooldown while STILL airborne — air-kick dash charge is spent, so pressing F grants NO extra air-lurch.
    r.run(DIVE_KICK.duration + DIVE_KICK.cooldown + 0.05);
    r.player.velocity.set(0, -3.0, -4.0);
    press('melee');
    expect(r.player.velocity.z).toBeCloseTo(-4.0, 2);
    expect(r.player.velocity.y).toBeCloseTo(-3.0, 2);

    // Touching the ground resets the air-kick lurch charge.
    r.run(DIVE_KICK.duration + DIVE_KICK.cooldown + 0.05);
    r.player.grounded = true;
    r.run(0.05);
    r.player.grounded = false;
    r.player.velocity.set(0, -2.0, -3.0);
    press('melee');
    expect(r.player.velocity.z).toBeLessThanOrEqual(-DIVE_KICK.lurchSpeed + 0.5);
    expect(r.player.velocity.y).toBeGreaterThanOrEqual(DIVE_KICK.lurchLift - 0.1);

    // Starting a wall-run also resets the air-kick lurch charge.
    r.run(DIVE_KICK.duration + DIVE_KICK.cooldown + 0.05);
    r.player.wallRunning = true;
    r.player.wallSide = 1;
    r.run(0.05);
    r.player.wallRunning = false;
    r.player.wallSide = 0;
    r.player.velocity.set(0, -2.0, -2.0);
    press('melee');
    expect(r.player.velocity.z).toBeLessThanOrEqual(-DIVE_KICK.lurchSpeed + 0.5);
    expect(r.player.velocity.y).toBeGreaterThanOrEqual(DIVE_KICK.lurchLift - 0.1);
  });

  it('Slide Tackle: drives one leg forward along the slide, stays in it at speed, and throws them on with SLIDE TACKLE', () => {
    setup('smg');
    const kickCalls: KickMove[] = [];
    (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);
    const callout = vi.fn();
    (r.ctx.hud as unknown as { callout?: (text: string) => void }).callout = callout;

    r.player.sliding = true;
    r.player.velocity.set(0, 0, -10);
    const target = r.enemies.add(0, -1.9, 150);

    press('melee');
    expect(kickCalls).toEqual(['slideTackle']);
    // Carries the slide on, faster.
    expect(r.player.velocity.z).toBeLessThan(-12.5);
    r.run(SLIDE_TACKLE.impactAt + 0.05);
    expect(target.hits).toHaveLength(1);
    expect(target.hits[0]!.source).toBe('slideTackle');
    expect(target.hits[0]!.amount).toBe(SLIDE_TACKLE.damage);
    expect(-target.hits[0]!.dir.z).toBeGreaterThan(0.9);
    expect(callout).toHaveBeenCalledWith('SLIDE TACKLE');
    // Still sliding along, slowed by his weight (he is thrown on ahead, about 11.75 m/s, faster than you now go).
    expect(r.player.velocity.z).toBeLessThan(-5);
    expect(-r.player.velocity.z).toBeLessThan(9.4 * 1.25);
  });

  it('Leg Sweep: crouched + A/D sweeps low toward the strafe side, legs out sideways, with LEG SWEEP', () => {
    for (const [action, expectedMove, sign] of [['left', 'legSweepL', -1], ['right', 'legSweepR', 1]] as const) {
      setup('smg');
      const kickCalls: KickMove[] = [];
      (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);
      const callout = vi.fn();
      (r.ctx.hud as unknown as { callout?: (text: string) => void }).callout = callout;
      (r.player as unknown as { crouched: boolean }).crouched = true;
      // One ahead and one off to the strafe side, inside the boot's arc: the sweep catches both. One past the arc's end
      // (81 degrees off the look; the boot stops near 53 by the window's end) is never touched.
      const ahead = r.enemies.add(0, -1.8, 150);
      const beside = r.enemies.add(sign * 1.3, -1.4, 150);
      const past = r.enemies.add(sign * 1.9, -0.3, 150);
      r.input.simulate(action, true);
      press('melee');
      r.input.simulate(action, false);
      expect(kickCalls).toEqual([expectedMove]);
      expect(r.player.velocity.x * sign).toBeGreaterThan(1.5);
      r.run(LEG_SWEEP.liveEnd + 0.05);
      expect(past.hits).toHaveLength(0);
      for (const t of [ahead, beside]) {
        expect(t.hits).toHaveLength(1);
        expect(t.hits[0]!.source).toBe('legSweep');
        expect(t.hits[0]!.region).toBe('shinL');
        expect(t.hits[0]!.dir.x * sign).toBeGreaterThan(0.8);
      }
      expect(callout).toHaveBeenCalledWith('LEG SWEEP');
    }
    // Crouched with no strafe is still the Sparta kick; strafing standing is still the roundhouse.
    setup('smg');
    const calls: KickMove[] = [];
    (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => calls.push(m);
    (r.player as unknown as { crouched: boolean }).crouched = true;
    press('melee');
    r.run(KICK.duration + KICK.cooldown + 0.05);
    (r.player as unknown as { crouched: boolean }).crouched = false;
    r.input.simulate('left', true);
    press('melee');
    r.input.simulate('left', false);
    expect(calls).toEqual(['kick', 'roundhouseL']);
  });

  it('Roundhouse Kick: grounded side strafing whips enemies strongly sideways in your movement direction', () => {
    for (const [action, expectedMove, expectedSign] of [
      ['left', 'roundhouseL', -1],
      ['right', 'roundhouseR', 1],
    ] as const) {
      setup('smg');
      const kickCalls: KickMove[] = [];
      (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);
      const target = r.enemies.add(0, -1.7, 150);

      r.input.simulate(action, true);
      press('melee');
      r.input.simulate(action, false);

      expect(kickCalls).toEqual([expectedMove]);
      r.run(ROUNDHOUSE.impactAt + 0.05);
      expect(target.hits).toHaveLength(1);
      expect(target.hits[0]!.source).toBe('roundhouse');
      expect(target.hits[0]!.amount).toBe(ROUNDHOUSE.damage);
      expect(target.hits[0]!.dir.x * expectedSign).toBeGreaterThan(0.7);
    }
  });

  it('Tornado Kick: airborne side strafing executes a higher-damage dramatic spinning whip kick with sideways launch and air-kick refresh', () => {
    for (const [action, expectedMove, expectedSign] of [
      ['left', 'tornadoL', -1],
      ['right', 'tornadoR', 1],
    ] as const) {
      setup('smg');
      const kickCalls: KickMove[] = [];
      (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);
      const callout = vi.fn();
      (r.ctx.hud as unknown as { callout?: (text: string) => void }).callout = callout;

      r.player.grounded = false;
      r.player.position.set(0, 1.0, 0);
      r.player.eye.set(0, 2.6, 0);
      r.player.velocity.set(expectedSign * 5, 1, -4);
      const target = r.enemies.add(0, -1.8, 200);
      target.center.set(0, 1.2, -1.8);

      r.input.simulate(action, true);
      press('melee');
      r.input.simulate(action, false);

      expect(kickCalls).toEqual([expectedMove]);
      expect(r.player.velocity.y).toBeGreaterThanOrEqual(TORNADO.lift - 0.1);

      r.run(TORNADO.impactAt + 0.05);
      expect(target.hits).toHaveLength(1);
      expect(target.hits[0]!.source).toBe('tornado');
      expect(target.hits[0]!.amount).toBe(TORNADO.damage);
      expect(TORNADO.damage).toBeGreaterThan(ROUNDHOUSE.damage);
      expect(target.hits[0]!.dir.x * expectedSign).toBeGreaterThan(0.75);
      expect(callout).toHaveBeenCalledWith('TORNADO KICK');
      // Sustains dramatic midair hang on contact.
      expect(r.player.velocity.y).toBeGreaterThanOrEqual(TORNADO.bounceUp - 0.1);
    }
  });

  /** Puts the stub on a wall: a run (wall on `wallSide`) or a climb/cling facing it (wall ahead, normal +Z). */
  function onWall(kind: 'run' | 'climb' | 'cling', wallSide: -1 | 1 = -1): { faces: (THREE.Vector3 | undefined)[] } {
    const p = r.player as unknown as {
      state?: string; wallRunning: boolean; wallSide: number; grounded: boolean;
      wallOut?: (out: THREE.Vector3) => boolean; kickOffWall?: (v: THREE.Vector3, face?: THREE.Vector3) => void;
    };
    const faces: (THREE.Vector3 | undefined)[] = [];
    p.grounded = false;
    p.wallRunning = kind === 'run';
    p.wallSide = kind === 'run' ? wallSide : 0;
    p.state = kind === 'run' ? 'wallrun' : kind;
    // Run: the wall is beside the look (-Z), out of it is away from that side. Climb/cling: the wall is ahead, out is +Z.
    p.wallOut = out => { (kind === 'run' ? out.set(-wallSide, 0, 0) : out.set(0, 0, 1)); return true; };
    p.kickOffWall = (v, face) => { faces.push(face?.clone()); r.player.velocity.copy(v); p.wallRunning = false; p.state = 'air'; };
    r.player.position.set(0, 1.2, 0);
    r.player.eye.set(0, 2.8, 0);
    r.player.velocity.set(0, kind === 'run' ? 0 : 1, kind === 'run' ? -9 : 0);
    return { faces };
  }

  it('Wall Kick off a wall run: nobody near, springs off away from the wall and along the look with lift', () => {
    for (const wallSide of [-1, 1] as const) {
      setup('smg');
      const kickCalls: KickMove[] = [];
      (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);
      const { faces } = onWall('run', wallSide);
      press('melee');
      expect(kickCalls).toHaveLength(1);
      const v = r.player.velocity;
      // Out of the wall (away from its side) and on along the look (-Z), both strongly, with lift.
      expect(v.x * -wallSide).toBeGreaterThan(6);
      expect(-v.z).toBeGreaterThan(6);
      expect(Math.hypot(v.x, v.z)).toBeCloseTo(WALL_KICK.springSpeed, 1);
      expect(v.y).toBeCloseTo(WALL_KICK.lift, 2);
      // Along the look already: the view is not turned.
      expect(faces).toEqual([undefined]);
    }
  });

  it('kicks the door round a hole shot in it, and nothing through a gap a boot goes through', () => {
    for (const [half, met] of [[0.09, true], [0.4, false]] as const) {
      setup('smg');
      r.player.position.set(60, 0, 0); r.player.eye.set(60, 1.6, 0);
      const box = (x: number, y: number, hx: number, hy: number) => r.physics.addStaticBox(new THREE.Vector3(60 + x, y, -1.4), new THREE.Vector3(hx, hy, 0.03), null, 'metal');
      const boxes = [box(-1 - half, 1.5, 1, 1.5), box(1 + half, 1.5, 1, 1.5), box(0, 0.8 - half / 2, half, 0.8 - half / 2), box(0, 2.3 + half / 2, half, 0.7 - half / 2)];
      r.physics.flushQueries();
      const ctx = r.ctx as unknown as { world: unknown }, old = ctx.world, struck: unknown[] = [];
      ctx.world = new Proxy(old as object, { get: (t, k) => (k === 'objects' ? { damageExplosive: (c: unknown) => { struck.push(c); } } : Reflect.get(t, k)) });
      press('melee');
      r.run(0.8);
      ctx.world = old;
      for (const c of boxes) r.physics.world.removeCollider(c, false);
      expect(struck.length > 0, `a hole ${half * 2} m wide`).toBe(met);
    }
  });

  it('Wall Kick homes onto someone on the open side of the wall, never one behind it, and never kicks the wall', () => {
    setup('smg');
    const callout = vi.fn();
    (r.ctx.hud as unknown as { callout?: (text: string) => void }).callout = callout;
    const impacts = r.record.impacts.length;
    onWall('run', -1);
    // Wall on the left (x < 0 is behind it). One man behind the wall's plane, nearer; one out in the open behind-right.
    const hidden = r.enemies.add(-1.5, -2, 200);
    hidden.center.set(-1.5, 1.2, -2);
    const open = r.enemies.add(4, 2, 200);
    open.center.set(4, 1.2, 2);
    press('melee');
    // Homing on the open man (+X, +Z), at homing speed, and the view turned to him (well off the look).
    const v = r.player.velocity;
    expect(v.x).toBeGreaterThan(10);
    expect(v.z).toBeGreaterThan(5);
    for (let i = 0; i < 30 && open.hits.length === 0; i++) {
      r.player.position.addScaledVector(r.player.velocity, 1 / 60);
      r.player.eye.set(r.player.position.x, r.player.position.y + 1.6, r.player.position.z);
      r.run(1 / 60);
    }
    expect(open.hits).toHaveLength(1);
    expect(open.hits[0]!.source).toBe('wallKick');
    expect(open.hits[0]!.amount).toBe(WALL_KICK.damage);
    expect(hidden.hits).toHaveLength(0);
    expect(callout).toHaveBeenCalledWith('WALL KICK');
    expect(r.record.impacts.length).toBe(impacts);
  });

  it('Wall Kick off a climb or a cling: springs back off the wall with lift, turns the view, and homes on a man behind', () => {
    for (const kind of ['climb', 'cling'] as const) {
      setup('smg');
      const kickCalls: KickMove[] = [];
      (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);
      const { faces } = onWall(kind);
      // Climbing, the hands are on the wall (the gun away): F still kicks.
      if (kind === 'climb') r.weapons.occupy(0.8);
      press('melee');
      expect(kickCalls).toHaveLength(1);
      expect(kickCalls[0]).toMatch(/^wallKick[LR]$/);
      const v = r.player.velocity;
      // Facing the wall (look -Z, out is +Z): straight back off it, with lift.
      expect(v.z).toBeGreaterThan(WALL_KICK.springSpeed - 0.5);
      expect(Math.abs(v.x)).toBeLessThan(0.5);
      expect(v.y).toBeCloseTo(WALL_KICK.lift, 2);
      // The view turns round to where you fly.
      expect(faces).toHaveLength(1);
      expect(faces[0]!.z).toBeGreaterThan(0.9);

      // Again with a man behind and to the side: homed on, hit.
      setup('smg');
      onWall(kind);
      if (kind === 'climb') r.weapons.occupy(0.8);
      const t = r.enemies.add(2.5, 4, 200);
      t.center.set(2.5, 1.2, 4);
      press('melee');
      expect(r.player.velocity.x).toBeGreaterThan(5);
      expect(r.player.velocity.z).toBeGreaterThan(8);
      for (let i = 0; i < 30 && t.hits.length === 0; i++) {
        r.player.position.addScaledVector(r.player.velocity, 1 / 60);
        r.player.eye.set(r.player.position.x, r.player.position.y + 1.6, r.player.position.z);
        r.run(1 / 60);
      }
      expect(t.hits).toHaveLength(1);
      expect(t.hits[0]!.source).toBe('wallKick');
    }
  });

  it('Wall Kick with a man to kick always turns the view to him before the leg fires, and throws him away from the wall', () => {
    const cases: { kind: 'run' | 'climb' | 'cling'; x: number; z: number }[] = [
      // Nearly dead ahead along a wall run (well inside the no-target turn angle): it still turns.
      { kind: 'run', x: 1.2, z: -5 },
      // Off to the open side, and behind.
      { kind: 'run', x: 4, z: 2 },
      // Off a climb and a cling: behind and to the side, and straight behind.
      { kind: 'climb', x: 2.5, z: 4 },
      { kind: 'cling', x: 0, z: 5 },
    ];
    for (const c of cases) {
      setup('smg');
      onWall(c.kind, -1);
      if (c.kind === 'climb') r.weapons.occupy(0.8);
      const p = r.player as unknown as { kickOffWall?: (v: THREE.Vector3, face?: THREE.Vector3, turn?: number) => void; wallRunning: boolean; state?: string };
      const turns: { face?: THREE.Vector3; seconds?: number }[] = [];
      p.kickOffWall = (v, face, seconds) => {
        turns.push({ face: face?.clone(), seconds });
        r.player.velocity.copy(v);
        p.wallRunning = false;
        p.state = 'air';
      };
      const t = r.enemies.add(c.x, c.z, 200);
      t.center.set(c.x, 1.2, c.z);
      press('melee');
      expect(turns).toHaveLength(1);
      const face = turns[0]!.face!;
      expect(face).toBeDefined();
      // The view's turn goes to the man, and is done by the chamber's end.
      const h = Math.hypot(c.x, c.z);
      expect(face.x * (c.x / h) + face.z * (c.z / h)).toBeGreaterThan(0.99);
      expect(turns[0]!.seconds!).toBeGreaterThan(0);
      expect(turns[0]!.seconds!).toBeLessThan(WALL_KICK.chamberEnd);
      for (let i = 0; i < 30 && t.hits.length === 0; i++) {
        r.player.position.addScaledVector(r.player.velocity, 1 / 60);
        r.player.eye.set(r.player.position.x, r.player.position.y + 1.6, r.player.position.z);
        r.run(1 / 60);
      }
      expect(t.hits).toHaveLength(1);
      // Thrown on away from the wall: out of it by at least awayMin, and along the line from the player to him.
      const n = c.kind === 'run' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
      const d = t.hits[0]!.dir;
      expect(d.x * n.x + d.z * n.z).toBeGreaterThanOrEqual(WALL_KICK.awayMin - 1e-6);
      expect(d.x * (c.x / h) + d.z * (c.z / h)).toBeGreaterThan(0.5);
    }
  });

  it('wallKickDir: player through the man, plus out of the wall, never into it', () => {
    const n = new THREE.Vector3(1, 0, 0);
    const out = new THREE.Vector3();
    // Straight out from the wall: straight out.
    wallKickDir(3, 0, n, out);
    expect(out.x).toBeCloseTo(1, 6);
    // Along the wall: bent out of it by at least awayMin.
    wallKickDir(0, -4, n, out);
    expect(out.x).toBeGreaterThanOrEqual(WALL_KICK.awayMin - 1e-9);
    expect(out.z).toBeLessThan(-0.9);
    // A man a hair behind the wall's line (the player drifted): still thrown out of it.
    wallKickDir(-0.3, -4, n, out);
    expect(out.x).toBeGreaterThanOrEqual(WALL_KICK.awayMin - 1e-9);
    expect(Math.hypot(out.x, out.z)).toBeCloseTo(1, 9);
    // On top of him: straight out.
    wallKickDir(0, 0, n, out);
    expect(out.x).toBeCloseTo(1, 9);
  });

  it('every move gives its phase times for the animation (timesOf), from its own tuning', () => {
    for (const [move, k] of [
      ['wallKickR', WALL_KICK], ['legSweepL', LEG_SWEEP], ['slideTackle', SLIDE_TACKLE],
      ['flyingSideKick', FLYING_SIDE_KICK], ['flyingKnee', FLYING_KNEE], ['kick', KICK], ['diveKick', DIVE_KICK],
      ['roundhouseR', ROUNDHOUSE], ['tornadoL', TORNADO], ['backKick', BACK_KICK],
    ] as const) {
      const t = timesOf(move);
      expect(t.duration).toBe(k.duration);
      expect(t.chamberEnd).toBe(k.chamberEnd);
      expect(t.impactAt).toBe(k.impactAt);
      expect(t.liveEnd).toBe(k.liveEnd);
      expect(0 < t.impactAt && t.impactAt < t.liveEnd && t.liveEnd < t.duration).toBe(true);
    }
    expect(timesOf('stomp').impactAt).toBe(STOMP.impactAt);
  });

  it('the new moves carry the plan\'s phase times: a wind-up, then the hit 0.03 to 0.05 s after it (plan 3.15)', () => {
    for (const move of ['dashKick', 'vaultKick', 'ledgeKick', 'boostKick', 'groundKnee'] as const) {
      const t = timesOf(move);
      expect(0 < t.chamberEnd && t.chamberEnd < t.impactAt && t.impactAt < t.liveEnd && t.liveEnd <= t.duration).toBe(true);
      const gap = t.impactAt - t.chamberEnd;
      expect(gap).toBeGreaterThanOrEqual(0.03 - 1e-9);
      expect(gap).toBeLessThanOrEqual(0.05 + 1e-9);
    }
  });

  it('Push-Off Back Kick: a backward dash + F kicks pursuers away while the dash carries you off (C21)', () => {
    setup('smg');
    const kickCalls: KickMove[] = [];
    (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);
    const target = r.enemies.add(0, -1.5, 150);

    // A dash straight back from the look (+Z).
    const loose = r.player as unknown as { dashing?: boolean };
    loose.dashing = true;
    r.player.velocity.set(0, 0, 26);
    r.run(1 / 60);
    r.input.simulate('back', true);
    press('melee');
    r.input.simulate('back', false);
    loose.dashing = false;

    expect(kickCalls).toEqual(['backKick']);
    r.run(BACK_KICK.impactAt + 0.05);
    expect(target.hits).toHaveLength(1);
    expect(target.hits[0]!.source).toBe('kick');
    // The dash's speed scale (x1.58 at 26 m/s).
    expect(target.hits[0]!.amount).toBeCloseTo(BACK_KICK.damage * kickSpeedScale(26), 5);
    // Off his chest backward at max(8.5, what the dash kick keeps: 18 or more).
    expect(r.player.velocity.z).toBeGreaterThanOrEqual(18 - 0.01);
    loose.dashing = undefined;
  });
});

// -------------------------------------------------------------------------------------------
// Real EnemyManager + DamageModel integration (Sparta ragdoll + grounded head-stomp burst)
// -------------------------------------------------------------------------------------------

function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!));
  const anim = {
    prone: false,
    flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), breakShield: vi.fn(),
    holdWound: vi.fn(), getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn(),
  };
  return {
    archetype: id, rig, root, bones, severed: new Set(), anim,
    hitFlash: vi.fn(), setBloodiness: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop),
    release: vi.fn(), setLod: vi.fn(),
  } as unknown as CharacterInstance;
}

describe('Air kick variations (W side kick, S knee, no keys dive kick, strafe tornado)', () => {
  /** Airborne, nothing in range, holding `keys`, moving at `vel`: the move F picks. */
  function airPick(keys: ('forward' | 'back' | 'left' | 'right')[], vel = new THREE.Vector3(0, 1, -4)): KickMove[] {
    setup('smg');
    const kickCalls: KickMove[] = [];
    (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => kickCalls.push(m);
    r.player.grounded = false;
    r.player.position.set(0, 1.5, 0);
    r.player.eye.set(0, 3.1, 0);
    r.player.velocity.copy(vel);
    for (const k of keys) r.input.simulate(k, true);
    press('melee');
    for (const k of keys) r.input.simulate(k, false);
    return kickCalls;
  }

  it('picks the side kick on W, the knee on S, the dive kick with no keys and the tornado on a strafe', () => {
    expect(airPick(['forward'])).toEqual(['flyingSideKick']);
    expect(airPick(['back'])).toEqual(['flyingKnee']);
    expect(airPick([])).toEqual(['diveKick']);
    expect(airPick(['left'])).toEqual(['tornadoL']);
    expect(airPick(['right'])).toEqual(['tornadoR']);
    // S + a strafe is the tornado (its own test, unchanged).
    expect(airPick(['back', 'right'])).toEqual(['tornadoR']);
    // W + a strafe: a side kick while you are flying forward, a tornado once the strafe carries you more sideways.
    expect(airPick(['forward', 'right'], new THREE.Vector3(1, 1, -8))).toEqual(['flyingSideKick']);
    expect(airPick(['forward', 'right'], new THREE.Vector3(7, 1, -2))).toEqual(['tornadoR']);
  });

  /** Flies the kick under the player's gravity (the stub has none) and reports how far forward and how high it went. */
  function fly(keys: ('forward' | 'back')[], seconds: number): { forward: number; rise: number; end: number } {
    airPick(keys, new THREE.Vector3(0, -1, -5));
    const p = r.player;
    const y0 = p.position.y;
    const z0 = p.position.z;
    let rise = 0;
    const dt = 1 / 60;
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      if (i > 0) r.run(dt);
      p.velocity.y -= MOVE.gravity * dt;
      p.position.addScaledVector(p.velocity, dt);
      p.eye.set(p.position.x, p.position.y + 1.6, p.position.z);
      rise = Math.max(rise, p.position.y - y0);
    }
    return { forward: z0 - p.position.z, rise, end: p.position.y - y0 };
  }

  /**
   * A free launch from the top of a jump (1.41 m up, `fwd` m/s forward), pressed there and flown under the player's gravity
   * (the stub has none) until the feet are back on the floor: how far it went, its fastest flat speed and when.
   */
  function launch(keys: ('forward' | 'back')[], fwd: number): { forward: number; peak: number; peakAt: number; rise: number } {
    const top = (MOVE.jumpSpeed * MOVE.jumpSpeed) / (2 * MOVE.gravity);
    airPick(keys, new THREE.Vector3(0, 0, -fwd));
    const p = r.player;
    const floor = p.position.y - top;
    const z0 = p.position.z;
    const y0 = p.position.y;
    const dt = 1 / 120;
    let peak = 0;
    let peakAt = 0;
    let rise = 0;
    for (let i = 0; i < 600; i++) {
      if (i > 0) r.run(dt);
      const flatSpeed = Math.hypot(p.velocity.x, p.velocity.z);
      if (flatSpeed > peak + 1e-6) { peak = flatSpeed; peakAt = i * dt; }
      p.velocity.y -= MOVE.gravity * dt;
      p.position.addScaledVector(p.velocity, dt);
      p.eye.set(p.position.x, p.position.y + 1.6, p.position.z);
      rise = Math.max(rise, p.position.y - y0);
      if (p.position.y <= floor) break;
    }
    return { forward: z0 - p.position.z, peak, peakAt, rise };
  }

  it('the side kick bursts far harder than it did, then brakes: it lands only 10 to 30 % past the dive kick (owner, 2026-12-06)', () => {
    for (const fwd of [0, 12.5]) {
      const dive = launch([], fwd);
      const side = launch(['forward'], fwd);
      // 1.4 times the old launch's 23 m/s or more, at once (within 0.05 s of the press).
      expect(side.peak, `run-up ${fwd}`).toBeGreaterThanOrEqual(1.4 * 23);
      expect(side.peakAt).toBeLessThanOrEqual(0.05);
      expect(side.peak).toBeGreaterThan(1.5 * dive.peak);
      // Press to landing: a little further than the dive kick, never twice as far as it was.
      const ratio = side.forward / dive.forward;
      expect(ratio, `run-up ${fwd}: side ${side.forward.toFixed(2)} m, dive ${dive.forward.toFixed(2)} m`).toBeGreaterThanOrEqual(1.1);
      expect(ratio, `run-up ${fwd}: side ${side.forward.toFixed(2)} m, dive ${dive.forward.toFixed(2)} m`).toBeLessThanOrEqual(1.3);
      // Flatter than the dive kick.
      expect(side.rise).toBeLessThan(dive.rise);
    }

    // The free launch is spent: a second side kick in the same airtime keeps your speed.
    r.run(FLYING_SIDE_KICK.duration + FLYING_SIDE_KICK.cooldown);
    r.player.grounded = false;
    r.player.velocity.set(0, -2, -4);
    r.input.simulate('forward', true);
    press('melee');
    r.input.simulate('forward', false);
    expect(r.player.velocity.z).toBeCloseTo(-4, 2);
  });

  it('the knee is a small hop, not a lurch', () => {
    const knee = fly(['back'], FLYING_KNEE.duration);
    const dive = fly([], FLYING_KNEE.duration);
    expect(knee.forward).toBeGreaterThan(1);
    expect(knee.forward).toBeLessThan(dive.forward * 0.5);
  });

  it('Flying Side Kick: homes in a narrower, longer cone, hits harder than the dive kick and throws flat; a hit refreshes the air kick', () => {
    setup('smg');
    const callout = vi.fn();
    (r.ctx.hud as unknown as { callout?: (text: string) => void }).callout = callout;
    r.player.grounded = false;
    r.player.position.set(0, 1.1, 0);
    r.player.eye.set(0, 2.7, 0);
    r.player.velocity.set(0, 1, -6);
    // 8.5 m out: past the dive kick's magnet reach, inside the side kick's.
    const target = r.enemies.add(0.6, -8.5, 300);
    target.center.set(0.6, 1.1, -8.5);
    expect(8.5).toBeGreaterThan(DIVE_KICK.magnetReach);
    r.input.simulate('forward', true);
    press('melee');
    r.input.simulate('forward', false);
    expect(r.player.velocity.z).toBeLessThan(-FLYING_SIDE_KICK.magnetSpeed + 0.5);
    expect(r.player.velocity.x).toBeGreaterThan(0.3);

    // Fly in under the homing until the boot lands.
    for (let i = 0; i < 30 && target.hits.length === 0; i++) {
      r.player.position.addScaledVector(r.player.velocity, 1 / 60);
      r.player.eye.set(r.player.position.x, r.player.position.y + 1.6, r.player.position.z);
      r.run(1 / 60);
    }
    expect(target.hits).toHaveLength(1);
    const hit = target.hits[0]!;
    expect(hit.source).toBe('sideKick');
    expect(hit.amount).toBe(FLYING_SIDE_KICK.damage);
    expect(FLYING_SIDE_KICK.damage).toBeGreaterThan(DIVE_KICK.damage);
    expect(hit.force).toBeGreaterThan(DIVE_KICK.force);
    expect(Math.abs(hit.dir.y)).toBeLessThan(0.05);
    expect(-hit.dir.z).toBeGreaterThan(0.9);
    expect(callout).toHaveBeenCalledWith('FLYING SIDE KICK');
    // Rebound off him, and the air kick is back: the next kick launches again.
    expect(r.player.velocity.y).toBeGreaterThanOrEqual(FLYING_SIDE_KICK.bounceUp - 0.1);
    r.run(FLYING_SIDE_KICK.duration + FLYING_SIDE_KICK.cooldown);
    target.alive = false;
    r.player.velocity.set(0, -1, -3);
    r.input.simulate('forward', true);
    press('melee');
    r.input.simulate('forward', false);
    expect(r.player.velocity.z).toBeLessThanOrEqual(-FLYING_SIDE_KICK.lurchSpeed + 0.5);
  });

  it('a target wide of the side kick\'s narrower cone is not homed on (the dive kick would)', () => {
    for (const keys of [['forward'], []] as const) {
      setup('smg');
      r.player.grounded = false;
      r.player.position.set(0, 1.1, 0);
      r.player.eye.set(0, 2.7, 0);
      r.player.velocity.set(0, 1, -2);
      // About 58 degrees off the look: inside the dive kick's cone (dot 0.48), outside the side kick's (0.62).
      const target = r.enemies.add(-4.3, -2.75, 300);
      target.center.set(-4.3, 1.1, -2.75);
      for (const k of keys) r.input.simulate(k, true);
      press('melee');
      for (const k of keys) r.input.simulate(k, false);
      if (keys.length) expect(r.player.velocity.x).toBeCloseTo(0, 3);
      else expect(r.player.velocity.x).toBeLessThan(-5);
    }
  });

  it('Flying Knee: short magnet, strikes flat along the kick, bounces the player and refreshes the air kick', () => {
    setup('smg');
    const callout = vi.fn();
    (r.ctx.hud as unknown as { callout?: (text: string) => void }).callout = callout;
    r.player.grounded = false;
    r.player.position.set(0, 1.0, 0);
    r.player.eye.set(0, 2.6, 0);
    r.player.velocity.set(0, 0.5, 1.5);
    const target = r.enemies.add(0, -1.6, 300);
    target.center.set(0, 1.2, -1.6);
    r.input.simulate('back', true);
    press('melee');
    r.input.simulate('back', false);
    // The knee lands when it reaches him: fly in under the homing.
    for (let i = 0; i < 30 && target.hits.length === 0; i++) {
      r.player.position.addScaledVector(r.player.velocity, 1 / 60);
      r.player.eye.set(r.player.position.x, r.player.position.y + 1.6, r.player.position.z);
      r.run(1 / 60);
    }
    expect(target.hits).toHaveLength(1);
    const hit = target.hits[0]!;
    // On its own it is the ordinary knee (owner, 2026-12-31).
    expect(hit.source).toBe('kneeSolo');
    expect(hit.amount).toBe(FLYING_KNEE.damage);
    // Blasted backward (owner, 2026-12-05): along the kick, flat, with a little lift.
    expect(-hit.dir.z).toBeGreaterThan(5 * hit.dir.y);
    expect(hit.dir.y).toBeGreaterThan(0);
    expect(callout).toHaveBeenCalledWith('FLYING KNEE');
    expect(r.player.velocity.y).toBeGreaterThanOrEqual(FLYING_KNEE.bounceUp - 0.1);

    // Nothing in reach a moment later: the knee 4.2 m out is homed on, one 6 m out is not.
    for (const [z, homes] of [[-3.8, true], [-6, false]] as const) {
      setup('smg');
      r.player.grounded = false;
      r.player.position.set(0, 1.0, 0);
      r.player.eye.set(0, 2.6, 0);
      r.player.velocity.set(0, 0.5, 0);
      const t = r.enemies.add(0.5, z, 300);
      t.center.set(0.5, 1.1, z);
      r.input.simulate('back', true);
      press('melee');
      r.input.simulate('back', false);
      if (homes) expect(r.player.velocity.x).toBeGreaterThan(1);
      else expect(r.player.velocity.x).toBeCloseTo(0, 3);
    }
  });

  it('counts the new sources as kicks and melee everywhere kicks are listed', () => {
    for (const src of ['sideKick', 'flyingKnee', 'diveKick', 'slideTackle', 'legSweep', 'wallKick']) {
      expect(isKickSource(src)).toBe(true);
      expect(isMeleeSource(src)).toBe(true);
      expect(creditRule(src)).toBe('player');
      expect(CHATTER_KICKS.has(src)).toBe(true);
    }
  });
});

function makeDamageWorld() {
  const player = {
    position: new THREE.Vector3(0, 0, 0),
    eye: new THREE.Vector3(0, 1.6, 0),
    velocity: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, -1),
    grounded: true, alive: true, sliding: false, wallRunning: false, speed: 0,
  };
  const knockdownCalls: { velocity: THREE.Vector3; stumble: unknown; impulse: THREE.Vector3 | null; bone: number | null }[] = [];
  const headshotCalls: { outcome: string; source: string; hadVelocity: boolean }[] = [];
  const gore = {
    wound: vi.fn(() => false),
    headPellets: vi.fn(() => 1),
    sever: vi.fn((char: CharacterInstance, region: GoreRegion) => {
      (char.severed as Set<GoreRegion>).add(region);
      return { regions: [region], stump: new THREE.Vector3() };
    }),
    knockdown: vi.fn((_char: CharacterInstance, opts: { velocity?: THREE.Vector3; stumble?: unknown; impulses?: { bone: number; impulse: THREE.Vector3 }[] }) => {
      knockdownCalls.push({
        velocity: opts.velocity ? opts.velocity.clone() : new THREE.Vector3(),
        stumble: opts.stumble,
        impulse: opts.impulses?.[0]?.impulse ? opts.impulses[0].impulse.clone() : null,
        bone: opts.impulses?.[0]?.bone ?? null,
      });
      return true;
    }),
    downed: vi.fn(() => null),
    handedBack: vi.fn(() => null),
    rouse: vi.fn(),
    sweepFeet: vi.fn(() => true),
    ragdoll: vi.fn(),
    collapse: vi.fn(),
    headshot: vi.fn((_char: CharacterInstance, d: DamageInfo, vel?: THREE.Vector3, outcome?: string) => {
      headshotCalls.push({ outcome: outcome ?? '', source: d.source, hadVelocity: vel !== undefined });
      (_char.severed as Set<GoreRegion>).add('head');
    }),
    gib: vi.fn(),
    slice: vi.fn(),
    blowOut: vi.fn(),
    vaporize: vi.fn(),
    owns: () => false,
  };
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    player: player as unknown as Ctx['player'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: vi.fn(), playOneOf: vi.fn(), startLoop: () => null } as unknown as Ctx['audio'],
  });
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  const manager = new EnemyManager(ctx);
  const spawn = (id: EnemyId, z = -1.6) => {
    const e = manager.spawn(id, new THREE.Vector3(0, 0, z))!;
    e.dist = Math.abs(z);
    e.inView = true;
    return e;
  };
  return { ctx, manager, gore, knockdownCalls, headshotCalls, spawn };
}

describe('DamageModel Sparta kick ragdoll & head stomp skull burst', () => {
  it('launches a standing human trooper straight back into a flying physics ragdoll on Sparta kick', () => {
    const w = makeDamageWorld();
    const trooper = w.spawn('trooper', -1.6);
    const dmg: DamageInfo = {
      amount: KICK.damage,
      type: 'melee',
      point: new THREE.Vector3(0, 1.1, -1.6),
      dir: new THREE.Vector3(0, 0, -1),
      force: KICK.force,
      source: 'kick',
      region: 'chest',
      bone: B.chest,
      severMult: 0,
    };

    const res = w.manager.applyDamage(trooper, dmg);
    expect(res.killed).toBe(false);
    expect(trooper.downed).toBe(true);
    expect(w.knockdownCalls).toHaveLength(1);
    const call = w.knockdownCalls[0]!;
    // Strong backward launch along -Z with upward arc and immediate ragdoll (no stumble delay).
    expect(call.velocity.z).toBeLessThan(-6);
    expect(call.velocity.y).toBeGreaterThan(1.5);
    expect(call.stumble).toBeUndefined();
    expect(call.impulse).not.toBeNull();
    expect(call.impulse!.z).toBeLessThan(-80);
  });

  it('breaks a Riot shielder stance open on front kick so shots land cleanly, and ragdolls on follow-up kick', () => {
    const w = makeDamageWorld();
    const riot = w.spawn('riot', -1.6);
    // Face player (+Z) so a front kick hits the shield.
    riot.yaw = 0;
    const kickDmg: DamageInfo = {
      amount: KICK.damage,
      type: 'melee',
      point: new THREE.Vector3(0, 1.1, -1.4),
      dir: new THREE.Vector3(0, 0, -1),
      force: KICK.force,
      source: 'kick',
      region: 'chest',
      bone: B.chest,
      severMult: 0,
    };

    // Kick #1: breaks the shield stance wide open instead of glitch-ragdolling with shield glued in front.
    const breakRes = w.manager.applyDamage(riot, kickDmg);
    expect(breakRes.blocked).toBe(true);
    expect(breakRes.armour).toBe('broken');
    expect(riot.downed).toBe(false);
    expect(w.knockdownCalls).toHaveLength(0);
    expect(riot.shieldBroken).toBeGreaterThan(2);
    expect(riot.stagger).toBeGreaterThan(2);
    expect(riot.push.z).toBeLessThan(-4);
    expect(riot.char.anim.breakShield).toHaveBeenCalledWith(expect.any(Number));

    // Frontal shot while shield stance is broken bypasses the shield and deals full damage.
    const hpBefore = riot.health;
    const shotDmg: DamageInfo = {
      amount: 25,
      type: 'bullet',
      point: new THREE.Vector3(0, 1.25, -1.4),
      dir: new THREE.Vector3(0, 0, -1),
      force: 12,
      source: 'rifle',
      region: 'chest',
      bone: B.chest,
    };
    const shotRes = w.manager.applyDamage(riot, shotDmg);
    expect(shotRes.blocked).toBe(false);
    expect(shotRes.dealt).toBeGreaterThan(0);
    expect(riot.health).toBeLessThan(hpBefore);

    // Once shieldBroken expires, the Riot cop blocks frontal fire again.
    riot.shieldBroken = 0;
    const blockedShot = w.manager.applyDamage(riot, shotDmg);
    expect(blockedShot.blocked).toBe(true);
    expect(blockedShot.armour).toBe('stopped');

    // Break shield again, then follow up with a second kick -> full Sparta-kick ragdoll launch.
    w.manager.applyDamage(riot, kickDmg);
    expect(riot.shieldBroken).toBeGreaterThan(2);
    const launchRes = w.manager.applyDamage(riot, kickDmg);
    expect(launchRes.blocked).toBe(false);
    expect(riot.downed).toBe(true);
    expect(w.knockdownCalls).toHaveLength(1);
    expect(w.knockdownCalls[0]!.velocity.z).toBeLessThan(-4);
  });

  it('the leg sweep kicks his feet out from under him (no pop, both feet driven along the kick), even underneath a Riot shield', () => {
    const w = makeDamageWorld();
    const riot = w.spawn('riot', -1.6);
    // Riot cop facing straight at us with shield up!
    riot.yaw = 0;
    const sweepDmg: DamageInfo = {
      amount: LEG_SWEEP.damage,
      type: 'melee',
      point: new THREE.Vector3(0, 0.55, -1.6),
      dir: new THREE.Vector3(0, 0, -1),
      force: LEG_SWEEP.force,
      source: 'legSweep',
      region: 'shinL',
      bone: B.thighL,
      severMult: 0,
    };

    const res = w.manager.applyDamage(riot, sweepDmg);
    expect(res.blocked).toBe(false);
    expect(riot.downed).toBe(true);
    expect(w.knockdownCalls).toHaveLength(1);
    const call = w.knockdownCalls[0]!;
    // No pop: the whole body only drifts along the kick (owner, 2026-12-06); the feet are gore's (`sweepFeet`).
    expect(call.velocity.y).toBeLessThanOrEqual(FEET_OUT.sweep.lift + 1e-6);
    expect(call.impulse).toBeNull();
    const sweep = (w.gore as unknown as { sweepFeet: ReturnType<typeof vi.fn> }).sweepFeet;
    expect(sweep).toHaveBeenCalledTimes(1);
    const [, dir, speed] = sweep.mock.calls[0]! as [unknown, THREE.Vector3, number];
    expect(dir.z).toBeLessThan(-0.99);
    expect(speed).toBeGreaterThan(5);
  });

  it('diveKick and tornado scale ragdoll launch speed substantially higher than a grounded Sparta kick', () => {
    const w = makeDamageWorld();
    const tBase = w.spawn('trooper', -1.6);
    const tDive = w.spawn('trooper', -1.6);
    const tTornado = w.spawn('trooper', -1.6);

    // Each kick at its own force (KICK 190, DIVE_KICK 300, TORNADO 290): the throw follows force / base force (plan 3.1).
    const makeKick = (source: string, dir: THREE.Vector3, force: number): DamageInfo => ({
      amount: 30,
      type: 'melee',
      point: new THREE.Vector3(0, 1.1, -1.6),
      dir,
      force,
      source,
      region: 'chest',
      bone: B.chest,
      severMult: 0,
    });

    w.manager.applyDamage(tBase, makeKick('kick', new THREE.Vector3(0, 0, -1), KICK.force));
    w.manager.applyDamage(tDive, makeKick('diveKick', new THREE.Vector3(0, 0, -1), DIVE_KICK.force));
    w.manager.applyDamage(tTornado, makeKick('tornado', new THREE.Vector3(1, 0, 0), TORNADO.force));

    expect(w.knockdownCalls).toHaveLength(3);
    const baseSpeed = w.knockdownCalls[0]!.velocity.length();
    const diveSpeed = w.knockdownCalls[1]!.velocity.length();
    const tornadoSpeed = w.knockdownCalls[2]!.velocity.length();
    expect(diveSpeed).toBeGreaterThan(baseSpeed * 1.3);
    expect(tornadoSpeed).toBeGreaterThan(baseSpeed * 1.35);
    expect(w.knockdownCalls[2]!.velocity.x).toBeGreaterThan(8);
  });

  it('the flying knee blasts a standing man BACKWARD, flat and further than the side kick; the side kick throws flat and farther than the dive kick', () => {
    const w = makeDamageWorld();
    const kneeMan = w.spawn('trooper', -1.6);
    const sideMan = w.spawn('trooper', -1.6);
    const diveMan = w.spawn('trooper', -1.6);
    const hit = (source: string, dir: THREE.Vector3, force: number): DamageInfo => ({
      amount: 30, type: 'melee', point: new THREE.Vector3(0, 1.1, -1.6), dir: dir.normalize(), force, source,
      region: 'chest', bone: B.chest, severMult: 0,
    });
    w.manager.applyDamage(kneeMan, hit('flyingKnee', new THREE.Vector3(0, FLYING_KNEE.lift, -1), FLYING_KNEE.force));
    w.manager.applyDamage(sideMan, hit('sideKick', new THREE.Vector3(0, 0, -1), FLYING_SIDE_KICK.force));
    w.manager.applyDamage(diveMan, hit('diveKick', new THREE.Vector3(0, 0, -1), DIVE_KICK.force));
    expect(w.knockdownCalls).toHaveLength(3);
    const [knee, side, dive] = w.knockdownCalls as [typeof w.knockdownCalls[0], typeof w.knockdownCalls[0], typeof w.knockdownCalls[0]];
    const flat = (v: THREE.Vector3): number => Math.hypot(v.x, v.z);

    // Knee: launch speed and the chest impulse both mostly flat, backward along the kick, and far further than the side kick.
    expect(-knee.velocity.z).toBeGreaterThan(5 * knee.velocity.y);
    // 1.4 times (half again until the side kick was raised to wreck a live man, owner 2026-12-06).
    expect(flat(knee.velocity)).toBeGreaterThan(1.4 * flat(side.velocity));
    expect(flat(knee.impulse!)).toBeGreaterThan(2 * Math.abs(knee.impulse!.y));
    // Side kick: flat and farther than the dive kick.
    expect(flat(side.velocity)).toBeGreaterThan(3 * side.velocity.y);
    expect(-side.velocity.z).toBeGreaterThan(-dive.velocity.z * 1.1);
    expect(side.velocity.y).toBeLessThan(dive.velocity.y);
  });

  it('a lethal flying knee ragdolls the body backward, mostly flat', () => {
    const w = makeDamageWorld();
    const man = w.spawn('trooper', -1.6);
    const ragdoll = w.gore.ragdoll as unknown as ReturnType<typeof vi.fn>;
    w.manager.applyDamage(man, {
      amount: 999, type: 'melee', point: new THREE.Vector3(0, 1.1, -1.6),
      dir: new THREE.Vector3(0, FLYING_KNEE.lift, -1).normalize(), force: FLYING_KNEE.force, source: 'flyingKnee',
      region: 'chest', bone: B.chest, severMult: 0,
    });
    expect(man.alive).toBe(false);
    expect(ragdoll).toHaveBeenCalledTimes(1);
    const o = ragdoll.mock.calls[0]![1] as { impulses: { impulse: THREE.Vector3 }[]; throw?: THREE.Vector3; maxThrow?: number };
    const imp = o.impulses[0]!.impulse;
    expect(Math.hypot(imp.x, imp.z)).toBeGreaterThan(2 * Math.abs(imp.y));
    expect(imp.z).toBeLessThan(0);
    expect(o.throw!.z).toBeLessThan(-20);
    expect(o.maxThrow).toBe(FLYING_KNEE.throwCap);
  });

  it('punts an already-downed enemy further along the floor when kicked again', () => {
    const w = makeDamageWorld();
    const trooper = w.spawn('trooper', -1.6);
    trooper.downed = true;
    const dmg: DamageInfo = {
      amount: KICK.damage,
      type: 'melee',
      point: new THREE.Vector3(0, 0.4, -1.6),
      dir: new THREE.Vector3(0, 0, -1),
      force: KICK.force,
      source: 'kick',
      region: 'chest',
      bone: B.chest,
      severMult: 0,
    };

    w.manager.applyDamage(trooper, dmg);
    expect(w.knockdownCalls).toHaveLength(1);
    expect(w.knockdownCalls[0]!.impulse!.z).toBeLessThan(-150);
    expect(w.knockdownCalls[0]!.impulse!.y).toBeGreaterThan(30);
  });

  it('combos a Sparta-kicked downed trooper directly into a grounded head stomp bursting their head', () => {
    const w = makeDamageWorld();
    const trooper = w.spawn('trooper', -1.5);
    const kickDmg: DamageInfo = {
      amount: KICK.damage,
      type: 'melee',
      point: new THREE.Vector3(0, 1.1, -1.5),
      dir: new THREE.Vector3(0, 0, -1),
      force: KICK.force,
      source: 'kick',
      region: 'chest',
      bone: B.chest,
      severMult: 0,
    };
    w.manager.applyDamage(trooper, kickDmg);
    expect(trooper.alive).toBe(true);
    expect(trooper.downed).toBe(true);

    const stompDmg: DamageInfo = {
      amount: STOMP.damage,
      type: 'melee',
      point: new THREE.Vector3(0, 0.25, -2.2),
      dir: new THREE.Vector3(0, -0.92, -0.39).normalize(),
      force: STOMP.force,
      source: 'stomp',
      region: 'head',
      bone: B.head,
      severMult: 0,
      armorPiercing: true,
      pierces: true,
    };
    const killed = vi.fn();
    w.ctx.events.on('enemy:killed', killed);
    const res = w.manager.applyDamage(trooper, stompDmg);
    expect(killed).toHaveBeenCalledWith(expect.objectContaining({ headshot: false }));
    expect(res.killed).toBe(true);
    expect(res.headshot).toBe(true);
    expect(trooper.alive).toBe(false);
    expect(w.headshotCalls).toEqual([{ outcome: 'burst', source: 'stomp', hadVelocity: false }]);
    expect(trooper.char.severed.has('head')).toBe(true);
  });
});

describe('First-person viewmodel Legs kick & stomp animation', () => {
  it('keeps a planted execution boot level through a high knee bend on either side', () => {
    const mat = new THREE.MeshStandardMaterial();
    const legs = new Legs(new Kit(new Proxy({}, { get: () => mat }) as never));
    const v = () => new THREE.Vector3();
    const out = { hip: v(), knee: v(), ankle: v(), sole: v() };
    const soleUp = v().set(0, 0.65, 0.76).normalize();
    for (const s of [-1, 1]) {
      const boot = legs.root.children[s < 0 ? 2 : 5]!;
      const hip = v().set(s * 0.31, -0.62, -0.17);
      const pole = v().set(s * 0.86, -0.12, -0.53);
      const toe = v().set(-s * 0.16, soleUp.z, -soleUp.y);
      for (let i = 0; i <= 40; i++) {
        const sole = v().set(s * (0.32 - 0.007 * i), 0.08 - 0.004 * i, -0.68 - 0.01 * i);
        legs.poseExecLeg(s < 0 ? 'L' : 'R', hip, sole, pole, toe, out, soleUp);
        expect(out.sole.distanceTo(sole)).toBeLessThan(1e-6);
        expect(v().set(0, 1, 0).applyQuaternion(boot.quaternion).dot(soleUp)).toBeGreaterThan(0.999);
      }
    }
  });

  it('animates all 15 kick moves with finite poses, dual legs on diveKick/slideTackle, one long leg on the sweep, and keeps head-stomp boot clearly inside viewport', () => {
    const mat = new THREE.MeshStandardMaterial();
    const mats = new Proxy({}, { get: () => mat });
    const legs = new Legs(new Kit(mats as never));
    const bootL = legs.root.children[2]!;
    const bootR = legs.root.children[5]!;

    const allMoves: KickMove[] = [
      'kick', 'stomp', 'diveKick', 'slideTackle', 'legSweepL', 'legSweepR',
      'roundhouseL', 'roundhouseR', 'tornadoL', 'tornadoR',
      'wallKickL', 'wallKickR', 'backKick', 'flyingSideKick', 'flyingKnee',
    ];

    for (const move of allMoves) {
      legs.kick(move, timesOf(move).duration);
      expect(legs.kicking).toBe(true);
      legs.update(null, 0, timesOf(move).impactAt);
      expect(legs.root.visible).toBe(true);
      expect(legs.kickDip).toBeGreaterThan(0.5);
      for (const child of legs.root.children) {
        expect(Number.isFinite(child.position.x)).toBe(true);
        expect(Number.isFinite(child.position.y)).toBe(true);
        expect(Number.isFinite(child.position.z)).toBe(true);
      }
      if (move === 'diveKick' || move === 'slideTackle') {
        expect(bootL.visible).toBe(true);
        expect(bootR.visible).toBe(true);
      }
      // The leg sweep is one long leg across the floor (the new ground animation): the sweeping boot only, the other hidden.
      if (move === 'legSweepL' || move === 'legSweepR') {
        expect((move === 'legSweepL' ? bootR : bootL).visible).toBe(true);
        expect((move === 'legSweepL' ? bootL : bootR).visible).toBe(false);
      }
      legs.update(null, 0, 0.60);
      expect(legs.kicking).toBe(false);
      expect(legs.kickDip).toBe(0);
    }

    // Flying side kick: one boot driven out through the middle of the view, sole at the target, toes turned sideways.
    legs.kick('flyingSideKick', FLYING_SIDE_KICK.duration);
    legs.update(null, 0, FLYING_SIDE_KICK.duration * 0.45);
    expect(bootR.visible).toBe(true);
    expect(Math.abs(bootR.position.x)).toBeLessThan(0.12);
    expect(bootR.position.z).toBeLessThan(-0.95);
    const toe = new THREE.Vector3(0, 0, -1).applyQuaternion(bootR.quaternion);
    expect(Math.abs(toe.x)).toBeGreaterThan(0.7);
    legs.update(null, 0, FLYING_SIDE_KICK.duration);

    // Flying knee: the knee rises into the lower middle of the view with the shin folded back under it (after the hit, the
    // left leg gone).
    legs.kick('flyingKnee', FLYING_KNEE.duration);
    legs.update(null, 0, (FLYING_KNEE.impactAt + FLYING_KNEE.holdEnd) / 2);
    const shinR = legs.root.children[4]!;
    expect(shinR.visible).toBe(true);
    expect(legs.root.children[1]!.visible).toBe(false);
    expect(shinR.position.z).toBeLessThan(-0.4);
    expect(shinR.position.y).toBeGreaterThan(-0.3);
    // The boot is below and behind the knee.
    expect(bootR.position.y).toBeLessThan(shinR.position.y - 0.25);
    expect(bootR.position.z).toBeGreaterThan(shinR.position.z + 0.1);
    legs.update(null, 0, FLYING_KNEE.duration);

    // Head stomp visibility check: boot looms in upper-center at hoist and crushes squarely inside lower-center viewport
    // (NOT off-screen below -30° pitch!).
    legs.kick('stomp', STOMP.duration);
    // Hoist peak (~28% through STOMP.duration)
    legs.update(null, 0, STOMP.duration * 0.28);
    expect(bootR.visible).toBe(true);
    expect(bootR.position.y).toBeGreaterThan(0.05);
    expect(bootR.position.z).toBeLessThan(-0.45);
    // Crush hold (~45% through STOMP.duration, right after STOMP.impactAt)
    legs.update(null, 0, STOMP.duration * 0.17);
    expect(bootR.visible).toBe(true);
    expect(bootR.position.y).toBeGreaterThan(-0.35);
    expect(bootR.position.y).toBeLessThan(-0.10);
    expect(bootR.position.z).toBeLessThan(-0.65);
  });
});

// -------------------------------------------------------------------------------------------
// Kicks and parkour (docs/proposals/kick-parkour.md): the picker of 1.3, the rules of 1.4, the moves of 3.5 to 3.9 and 3.14
// -------------------------------------------------------------------------------------------

type Loose = {
  dashing?: boolean; vaulting?: boolean; vaultProgress?: number; mantling?: boolean; mantleProgress?: number; mantleTopY?: number;
  jumpJet?: boolean; jetFuel?: number; crouched?: boolean; state?: string;
  jetBoost?: (s: number) => boolean; refillMoves?: () => void; kickContact?: () => void;
  kickLunge?: (x: number, z: number, s: number, t: number, e?: number) => void;
  hopOver?: (over: THREE.Vector3, top: number) => boolean;
};
const LOOSE_KEYS: (keyof Loose)[] = [
  'dashing', 'vaulting', 'vaultProgress', 'mantling', 'mantleProgress', 'mantleTopY', 'jumpJet', 'jetFuel', 'jetBoost',
  'refillMoves', 'kickContact', 'kickLunge', 'hopOver',
];

/** A fresh range with every optional player field cleared; `refills` counts `refillMoves`, `contacts` `kickContact`. */
function fresh(): { p: Loose; refills: { n: number }; contacts: { n: number }; moves: KickMove[] } {
  const p = r.player as unknown as Loose;
  for (const k of LOOSE_KEYS) delete (p as Record<string, unknown>)[k];
  r.player.forward.set(0, 0, -1);
  setup('smg');
  const refills = { n: 0 };
  const contacts = { n: 0 };
  p.refillMoves = () => { refills.n++; };
  p.kickContact = () => { contacts.n++; };
  const moves: KickMove[] = [];
  (r.ctx.viewmodel as unknown as { kick?: (m: KickMove) => void }).kick = (m: KickMove) => moves.push(m);
  r.ctx.gore = noopGore();
  return { p, refills, contacts, moves };
}

function noopGore(): Ctx['gore'] {
  return new Proxy({}, { get: () => () => undefined }) as unknown as Ctx['gore'];
}

/** Moves the stub by its velocity (with gravity in the air) for up to `seconds`, until `until` is true. */
function flyUntil(seconds: number, until: () => boolean, gravity = true, fps = 60): void {
  const dt = 1 / fps;
  for (let i = 0; i < Math.round(seconds / dt) && !until(); i++) {
    const pl = r.player;
    if (gravity && !pl.grounded) pl.velocity.y -= MOVE.gravity * dt;
    pl.position.addScaledVector(pl.velocity, dt);
    pl.eye.set(pl.position.x, pl.position.y + 1.6, pl.position.z);
    r.run(dt, fps);
  }
}

function pressWith(keys: ('forward' | 'back' | 'left' | 'right' | 'jump')[]): void {
  for (const k of keys) r.input.simulate(k, true);
  press('melee');
  for (const k of keys) r.input.simulate(k, false);
}

/** A kick has just landed: the next one is in a chain. */
function openChain(links = 1): void {
  Object.assign((r.weapons as unknown as { kicker: object }).kicker, { links, linkSince: 0, lastFamily: 'test' });
}

function air(y = 1.5): void {
  r.player.grounded = false;
  r.player.position.set(0, y, 0);
  r.player.eye.set(0, y + 1.6, 0);
}

describe('Kicks and parkour: the picker (plan 1.3), one case a row', () => {
  it('row 1 vault kick, row 2 ledge kick (held), row 3 wall kick', () => {
    let f = fresh();
    f.p.vaulting = true;
    f.p.vaultProgress = 0.3;
    r.run(1 / 60);
    press('melee');
    expect(f.moves).toEqual(['vaultKick']);

    f = fresh();
    f.p.mantling = true;
    f.p.mantleProgress = 0.9;
    f.p.mantleTopY = 2;
    r.run(1 / 60);
    press('melee');
    expect(f.moves).toEqual(['ledgeKick']);

    f = fresh();
    air();
    r.player.wallRunning = true;
    r.player.wallSide = -1;
    press('melee');
    expect(f.moves[0] === 'wallKickL' || f.moves[0] === 'wallKickR').toBe(true);
  });

  it('a vault or a mantle that ended a moment ago still gives its kick; later the normal row', () => {
    let f = fresh();
    f.p.vaulting = true;
    r.run(1 / 60);
    f.p.vaulting = false;
    r.run(0.1);
    press('melee');
    expect(f.moves).toEqual(['vaultKick']);
    f = fresh();
    f.p.vaulting = true;
    r.run(1 / 60);
    f.p.vaulting = false;
    r.run(0.2);
    press('melee');
    expect(f.moves).toEqual(['kick']);

    f = fresh();
    f.p.mantling = true;
    r.run(1 / 60);
    f.p.mantling = false;
    r.run(0.15);
    press('melee');
    expect(f.moves).toEqual(['ledgeKick']);
  });

  it('row 5 slide tackle wins over a dash window; row 6b dash kick; row 6c back kick on the ground only', () => {
    let f = fresh();
    f.p.dashing = true;
    r.player.velocity.set(0, 0, -26);
    r.run(1 / 60);
    r.player.sliding = true;
    press('melee');
    expect(f.moves).toEqual(['slideTackle']);

    f = fresh();
    f.p.dashing = true;
    r.player.velocity.set(0, 0, -26);
    r.run(1 / 60);
    press('melee');
    expect(f.moves).toEqual(['dashKick']);

    f = fresh();
    f.p.dashing = true;
    r.player.velocity.set(0, 0, 26);
    r.run(1 / 60);
    press('melee');
    expect(f.moves).toEqual(['backKick']);

    // A backward dash in the air: S is the flying knee (note under 1.3).
    f = fresh();
    air();
    f.p.dashing = true;
    r.player.velocity.set(0, 0, 26);
    r.run(1 / 60);
    pressWith(['back']);
    expect(f.moves).toEqual(['flyingKnee']);

    // A sideways dash (90 degrees off the look) falls to the rows below by its keys.
    f = fresh();
    f.p.dashing = true;
    r.player.velocity.set(26, 0, 0);
    r.run(1 / 60);
    pressWith(['right']);
    expect(f.moves).toEqual(['roundhouseR']);
  });

  it('the dash window: 0.2 s after a dash is the dash kick, 0.3 s after is the normal row', () => {
    for (const [wait, want] of [[0.2, 'dashKick'], [0.3, 'kick']] as const) {
      const f = fresh();
      f.p.dashing = true;
      r.player.velocity.set(0, 0, -26);
      r.run(1 / 60);
      f.p.dashing = false;
      r.player.velocity.set(0, 0, -13);
      r.run(wait);
      press('melee');
      expect(f.moves).toEqual([want]);
    }
  });

  it('row 7 boost kick (jet, Space held, fuel 0.5 or more) wins over the air rows, W held too', () => {
    let f = fresh();
    air();
    f.p.jumpJet = true;
    f.p.jetFuel = 1;
    f.p.jetBoost = (s: number) => { f.p.jetFuel! -= s; return true; };
    pressWith(['jump', 'forward']);
    expect(f.moves).toEqual(['boostKick']);
    expect(f.p.jetFuel).toBeCloseTo(0.2, 5);

    f = fresh();
    air();
    f.p.jumpJet = true;
    f.p.jetFuel = 0.3;
    f.p.jetBoost = () => false;
    pressWith(['jump', 'forward']);
    expect(f.moves).toEqual(['flyingSideKick']);

    // Without the jet, Space changes nothing.
    f = fresh();
    air();
    pressWith(['jump']);
    expect(f.moves).toEqual(['diveKick']);
  });

  it('rows 8 to 11 in the air; rows 13, 15, 16, 17 on the ground', () => {
    const cases: [boolean, ('forward' | 'back' | 'left' | 'right')[], boolean, KickMove][] = [
      [false, ['left'], false, 'tornadoL'],
      [false, ['forward'], false, 'flyingSideKick'],
      [false, ['back'], false, 'flyingKnee'],
      [false, [], false, 'diveKick'],
      [true, ['right'], true, 'legSweepR'],
      [true, ['left'], false, 'roundhouseL'],
      [true, ['back', 'right'], false, 'roundhouseR'],
      [true, ['back'], false, 'groundKnee'],
      [true, ['forward'], false, 'groundSideKick'],
      [true, [], false, 'kick'],
      // Crouched with W, S or no key uses rows 15 to 18.
      [true, ['back'], true, 'groundKnee'],
      [true, ['forward'], true, 'groundSideKick'],
      [true, [], true, 'kick'],
    ];
    for (const [ground, keys, crouch, want] of cases) {
      const f = fresh();
      if (!ground) air();
      f.p.crouched = crouch;
      pressWith(keys);
      expect(f.moves, `${keys.join('+')} ${ground ? 'ground' : 'air'}${crouch ? ' crouched' : ''}`).toEqual([want]);
    }
  });

  it('row 6a and row 14: the hop over a stunned man with room; a wall behind him gives the normal row', () => {
    for (const wall of [false, true]) {
      const f = fresh();
      const over: THREE.Vector3[] = [];
      f.p.hopOver = (o: THREE.Vector3) => { over.push(o.clone()); return true; };
      const x = wall ? 40 : 0;
      r.player.position.set(x, 0, 0);
      r.player.eye.set(x, 1.6, 0);
      const man = r.enemies.add(x, -2.5, 300);
      (man as unknown as { stagger: number }).stagger = 1;
      if (wall) r.wall(-3.6, 0.4, 'concrete', 40, 2.5);
      r.player.velocity.set(0, 0, -12.5);
      pressWith(['forward']);
      expect(f.moves).toEqual([wall ? 'groundSideKick' : 'hopOver']);
      expect(over.length).toBe(wall ? 0 : 1);
    }
    // A healthy man is not hopped.
    const f = fresh();
    f.p.hopOver = () => true;
    r.enemies.add(0, -2.5, 300);
    r.player.velocity.set(0, 0, -12.5);
    pressWith(['forward']);
    expect(f.moves).toEqual(['groundSideKick']);
  });
});

describe('Kicks and parkour: the rules every landed kick keeps (plan 1.4, 3.1 to 3.4)', () => {
  it('speed scale: x1 at run speed, x1.375 at 21.25, x1.75 from 30', () => {
    expect(kickSpeedScale(8)).toBe(1);
    expect(kickSpeedScale(12.5)).toBe(1);
    expect(kickSpeedScale(21.25)).toBeCloseTo(1.375, 6);
    expect(kickSpeedScale(30)).toBeCloseTo(1.75, 6);
    expect(kickSpeedScale(40)).toBeCloseTo(1.75, 6);
  });

  it('a Sparta kick at 30 m/s does 35 x 1.75 with force 190 x 1.75', () => {
    fresh();
    const man = r.enemies.add(0, -1.6, 1000);
    r.player.velocity.set(0, 0, -30);
    press('melee');
    r.run(KICK.impactAt + 0.03);
    expect(man.hits).toHaveLength(1);
    expect(man.hits[0]!.amount).toBeCloseTo(35 * 1.75, 5);
    expect(man.hits[0]!.force).toBeCloseTo(190 * 1.75, 5);
  });

  it('never slows: for every move and a carry of 8, 12.5, 20 and 28, the flat speed after the hit is at least the carry', () => {
    type Case = { move: KickMove; ground: boolean; keys: ('forward' | 'back' | 'left' | 'right')[]; slide?: boolean };
    const cases: Case[] = [
      { move: 'kick', ground: true, keys: [] },
      { move: 'roundhouseR', ground: true, keys: ['right'] },
      { move: 'slideTackle', ground: true, keys: [], slide: true },
      { move: 'diveKick', ground: false, keys: [] },
      { move: 'flyingSideKick', ground: false, keys: ['forward'] },
      { move: 'flyingKnee', ground: false, keys: ['back'] },
      { move: 'tornadoR', ground: false, keys: ['right'] },
    ];
    for (const c of cases) {
      for (const carry of [8, 12.5, 20, 28]) {
        const f = fresh();
        if (!c.ground) air(0);
        r.player.sliding = c.slide === true;
        // He stands where the move goes: ahead, or to the right for the sideways ones.
        // Each man is struck when the boot reaches him: the roundhouse's arc ends about 33 degrees to the right, so he stands
        // inside it; the tornado flies you right at 7.5 m/s as its boot sweeps right, so he stands ahead and right.
        const man = c.move === 'roundhouseR' ? r.enemies.add(0.6, -1.2, 1e6)
          : c.move === 'tornadoR' ? r.enemies.add(1.6, -1.6, 1e6) : r.enemies.add(0, -1.3, 1e6);
        r.player.velocity.set(0, 0, -carry);
        pressWith(c.keys);
        expect(f.moves[0]).toBe(c.move);
        // The air kicks fly in; the ground kicks strike where they stand.
        if (c.ground) r.run(0.3);
        else flyUntil(0.6, () => man.hits.length > 0, false);
        expect(man.hits.length, `${c.move} at ${carry}`).toBeGreaterThan(0);
        const flat = Math.hypot(r.player.velocity.x, r.player.velocity.z);
        expect(flat, `${c.move} at ${carry}`).toBeGreaterThanOrEqual(carry - 0.01);
      }
    }
  });

  it('one kick through three men refills once; a miss, a wall and a grenade-free swing refill nothing', () => {
    let f = fresh();
    r.enemies.add(0, -1.6, 1000);
    r.enemies.add(-0.9, -1.4, 1000);
    r.enemies.add(0.9, -1.4, 1000);
    press('melee');
    r.run(0.4);
    expect(f.refills.n).toBe(1);
    expect(f.contacts.n).toBe(1);

    f = fresh();
    press('melee');
    r.run(0.4);
    expect(f.refills.n).toBe(0);

    f = fresh();
    r.wall(-1.2, 0.4, 'concrete', 60, 2.5);
    r.player.position.set(60, 0, 0);
    r.player.eye.set(60, 1.6, 0);
    press('melee');
    r.run(0.4);
    expect(f.refills.n).toBe(0);
  });

  it('kicking the dead: every kick but the stomp and the hop punts once with its row of 3.10; a corpse refills nothing', () => {
    const calls: { origin: THREE.Vector3; dir: THREE.Vector3; range: number; cos: number; impulse: number; lift: number }[] = [];
    const gore = {
      punt(o: THREE.Vector3, d: THREE.Vector3, range: number, cos: number, impulse: number, _n: number, _e: number, lift: number, out?: unknown[]) {
        calls.push({ origin: o.clone(), dir: d.clone(), range, cos, impulse, lift });
        out?.push({ point: new THREE.Vector3(0, 0.3, -1.5), normal: new THREE.Vector3(0, 1, 0), handle: 1, bone: 0, region: 'chest', distance: 1 });
        return 1;
      },
    };
    for (const [ground, keys, want] of [
      [true, [], 'kick'], [true, ['right'], 'roundhouseR'], [false, ['forward'], 'flyingSideKick'], [false, ['back'], 'flyingKnee'],
    ] as const) {
      calls.length = 0;
      const f = fresh();
      r.ctx.gore = gore as unknown as Ctx['gore'];
      const watched: KickMove[] = [];
      const kicker = (r.weapons as unknown as { kicker: { flight: unknown } }).kicker;
      const realFlight = kicker.flight;
      kicker.flight = {
        watch() {}, watchCorpse(_h: unknown, m: KickMove) { watched.push(m); }, tick() {}, clear() {},
      };
      if (!ground) air();
      pressWith([...keys]);
      r.run(0.5);
      expect(f.moves).toEqual([want]);
      expect(calls).toHaveLength(1);
      const row = KICK_RULES.corpse.throws[want]!;
      expect(calls[0]!.impulse).toBeCloseTo(KICK_RULES.corpse.impulsePer * row[0], 5);
      expect(calls[0]!.lift).toBe(row[1]);
      expect(calls[0]!.cos).toBe(KICK_RULES.corpse.cosHalf);
      expect(calls[0]!.origin.y).toBeCloseTo(r.player.eye.y - KICK_RULES.corpse.hip, 1);
      expect(watched).toEqual([want]);
      expect(f.refills.n).toBe(0);
      kicker.flight = realFlight;
    }
  });
});

describe('a kick kill (owner, 2026-12-06): the kicker hears kick_kill over the hit and sees the red kill marker', () => {
  const cases: { move: KickMove; ground: boolean; keys: ('forward' | 'back' | 'left' | 'right')[]; at: [number, number] }[] = [
    { move: 'kick', ground: true, keys: [], at: [0, -1.4] },
    { move: 'roundhouseR', ground: true, keys: ['right'], at: [0.6, -1.2] },
    { move: 'diveKick', ground: false, keys: [], at: [0, -1.3] },
    { move: 'flyingKnee', ground: false, keys: ['back'], at: [0, -1.3] },
  ];
  for (const c of cases) {
    for (const kill of [true, false]) {
      it(`${c.move}, ${kill ? 'a kill' : 'a hit he lives through'}`, () => {
        const f = fresh();
        if (!c.ground) air(0);
        const man = r.enemies.add(c.at[0], c.at[1], kill ? 1 : 1e6);
        const marker = vi.spyOn(r.ctx.hud, 'hitMarker');
        r.record.sounds.length = 0;
        pressWith([...c.keys]);
        expect(f.moves[0]).toBe(c.move);
        if (c.ground) r.run(0.4);
        else flyUntil(0.6, () => man.hits.length > 0, false);
        r.run(0.05);
        expect(man.hits.length, c.move).toBeGreaterThan(0);
        const confirms = r.record.sounds.filter(s => s === 'kick_kill').length;
        if (kill) {
          expect(confirms, c.move).toBe(1);
          // Laid over the kick's own hit, not in its place.
          expect(r.record.sounds, c.move).toContain('kick_hit');
          expect(marker).toHaveBeenCalledWith('kill');
        } else {
          expect(confirms, c.move).toBe(0);
          expect(marker).not.toHaveBeenCalledWith('kill');
        }
        marker.mockRestore();
      });
    }
  }
});

describe('the hard kick\'s impact burst (owner, 2026-12-06): the listed kicks and any throw over 18 m/s', () => {
  const cases: { move: KickMove; ground: boolean; keys: ('forward' | 'back' | 'left' | 'right')[]; carry: number; slide?: boolean; burst: boolean }[] = [
    { move: 'flyingKnee', ground: false, keys: ['back'], carry: 0, burst: true },
    { move: 'diveKick', ground: false, keys: [], carry: 0, burst: true },
    { move: 'flyingSideKick', ground: false, keys: ['forward'], carry: 0, burst: true },
    { move: 'kick', ground: true, keys: [], carry: 0, burst: false },
    { move: 'kick', ground: true, keys: [], carry: 28, burst: false },
    { move: 'roundhouseR', ground: true, keys: ['right'], carry: 0, burst: false },
    // The slide tackle throws 15.7 from a run and 20 at speed: only the second bursts.
    { move: 'slideTackle', ground: true, keys: [], carry: 8, slide: true, burst: false },
    { move: 'slideTackle', ground: true, keys: [], carry: 28, slide: true, burst: true },
  ];
  for (const c of cases) {
    it(`${c.move} at ${c.carry} m/s: ${c.burst ? 'a burst' : 'none'}`, () => {
      const f = fresh();
      if (!c.ground) air(0);
      r.player.sliding = c.slide === true;
      const man = c.move === 'roundhouseR' ? r.enemies.add(0.6, -1.2, 1e6) : r.enemies.add(0, -1.3, 1e6);
      const bursts: { at: THREE.Vector3; dir: THREE.Vector3; speed: number }[] = [];
      const realFx = r.ctx.fx;
      const spy = (at: THREE.Vector3, dir: THREE.Vector3, speed: number) => {
        bursts.push({ at: at.clone(), dir: dir.clone(), speed });
        return true;
      };
      r.ctx.fx = new Proxy(realFx, { get: (t, k) => (k === 'kickBurst' ? spy : Reflect.get(t, k)) });
      r.player.velocity.set(0, 0, -c.carry);
      pressWith([...c.keys]);
      expect(f.moves[0]).toBe(c.move);
      if (c.ground) r.run(0.4);
      else flyUntil(0.6, () => man.hits.length > 0, false);
      r.ctx.fx = realFx;
      expect(man.hits.length, c.move).toBeGreaterThan(0);
      expect(bursts.length, `${c.move} at ${c.carry}`).toBe(c.burst ? 1 : 0);
      if (c.burst) {
        // At the contact on him, along the throw, sized by it.
        expect(bursts[0]!.at.distanceTo(man.hits[0]!.point)).toBeLessThan(1e-6);
        expect(bursts[0]!.dir.dot(man.hits[0]!.dir)).toBeGreaterThan(0.99);
        expect(bursts[0]!.speed).toBeGreaterThan(c.move === 'slideTackle' ? 18 : 10);
      }
    });
  }
});

describe('kickingIn: the body-check leaves the men alone while a kick flies in (owner, 2026-12-06)', () => {
  it('is on from the flying side kick\'s press until its boot lands, and off after', () => {
    const f = fresh();
    air(0);
    const man = r.enemies.add(0, -3, 1e6);
    const k = (r.weapons as unknown as { kickingIn: boolean });
    expect(k.kickingIn).toBe(false);
    pressWith(['forward']);
    expect(f.moves[0]).toBe('flyingSideKick');
    expect(k.kickingIn).toBe(true);
    flyUntil(0.6, () => man.hits.length > 0, false);
    expect(man.hits.length).toBeGreaterThan(0);
    expect(k.kickingIn).toBe(false);
  });

  it('the slowed flying knee (owner, 2026-12-06): homes in, waits beside him, and lands at 0.304 s with kickingIn on till then', () => {
    for (const ahead of [1.6, 3.5]) {
      const f = fresh();
      air(0);
      const man = r.enemies.add(0, -ahead, 1e6);
      const k = (r.weapons as unknown as { kickingIn: boolean });
      pressWith(['back']);
      expect(f.moves[0]).toBe('flyingKnee');
      let t = 0;
      let closest = Infinity;
      const dt = 1 / 60;
      for (let i = 0; i < 40 && man.hits.length === 0; i++) {
        expect(k.kickingIn, `${ahead} m at ${t.toFixed(3)} s`).toBe(true);
        const pl = r.player;
        pl.position.addScaledVector(pl.velocity, dt);
        pl.eye.set(pl.position.x, pl.position.y + 1.6, pl.position.z);
        r.run(dt);
        t += dt;
        closest = Math.min(closest, Math.hypot(pl.position.x - man.center.x, pl.position.z - man.center.z));
      }
      expect(man.hits.length, `${ahead} m`).toBeGreaterThan(0);
      expect(man.hits[0]!.source).toBe('kneeSolo');
      // The hit lands when the knee does (the frame it is due), not before.
      expect(t, `${ahead} m`).toBeGreaterThanOrEqual(FLYING_KNEE.impactAt - 1e-9);
      expect(t, `${ahead} m`).toBeLessThanOrEqual(FLYING_KNEE.impactAt + 2 / 60);
      // Carried to him, never into him: no nearer than striking distance.
      expect(closest, `${ahead} m`).toBeGreaterThan(0.45);
      expect(closest, `${ahead} m`).toBeLessThan(0.8);
      expect(k.kickingIn).toBe(false);
      r.run(1);
    }
  });

  it('is off once a kick\'s live window closes on nothing', () => {
    fresh();
    pressWith([]);
    expect((r.weapons as unknown as { kickingIn: boolean }).kickingIn).toBe(true);
    r.run(0.6);
    expect((r.weapons as unknown as { kickingIn: boolean }).kickingIn).toBe(false);
  });
});

describe('the flight tracker\'s clock', () => {
  it('runs on world time: in slow-mo it steps a quarter of the player\'s frame', () => {
    fresh();
    const kicker = (r.weapons as unknown as { kicker: { flight: unknown } }).kicker;
    const realFlight = kicker.flight;
    const steps: number[] = [];
    kicker.flight = { watch() {}, watchCorpse() {}, tick(dt: number) { steps.push(dt); }, clear() {}, watches: () => false };
    r.ctx.time.pushScale('test-slow', 0.25, 0, 0);
    r.run(0.5);
    r.ctx.time.popScale('test-slow');
    kicker.flight = realFlight;
    expect(steps.length).toBeGreaterThan(10);
    const last = steps[steps.length - 1]!;
    expect(r.ctx.time.playerDt).toBeGreaterThan(0);
    expect(last).toBeCloseTo(r.ctx.time.playerDt * 0.25, 3);
  });
});

describe('Kicks and parkour: the moves (plan 3.5 to 3.9, 3.13, 3.14)', () => {
  it('dash kick: a lunge along the dash at 26 or more, a hit keeps max(speed before the dash, 18) and refills once', () => {
    const f = fresh();
    const lunges: number[][] = [];
    f.p.kickLunge = (x, z, s, t, e) => { lunges.push([x, z, s, t, e ?? -1]); };
    r.player.velocity.set(0, 0, -6);
    r.run(1 / 60);
    f.p.dashing = true;
    r.player.velocity.set(0, 0, -26);
    r.run(1 / 60);
    const man = r.enemies.add(0, -3, 1e6);
    press('melee');
    expect(f.moves).toEqual(['dashKick']);
    expect(lunges[0]![2]).toBeGreaterThanOrEqual(26);
    expect(lunges[0]![3]).toBeCloseTo(DASH_KICK.lungeTime, 6);
    f.p.dashing = false;
    flyUntil(0.3, () => man.hits.length > 0, false);
    expect(man.hits).toHaveLength(1);
    expect(man.hits[0]!.source).toBe('kickDash');
    expect(man.hits[0]!.amount).toBeCloseTo(DASH_KICK.damage * kickSpeedScale(26), 5);
    expect(Math.hypot(r.player.velocity.x, r.player.velocity.z)).toBeCloseTo(18, 3);
    expect(f.refills.n).toBe(1);
  });

  it('dash kick: never runs nearer than 1.15 m to the man before the boot lands; a hit keeps at most 24, under his throw', () => {
    for (const before of [6, 28]) {
      const f = fresh();
      r.player.velocity.set(0, 0, -before);
      r.run(1 / 60);
      f.p.dashing = true;
      r.player.velocity.set(0, 0, -26);
      r.run(1 / 60);
      const man = r.enemies.add(0, -2.6, 1e6);
      press('melee');
      expect(f.moves).toEqual(['dashKick']);
      f.p.dashing = false;
      let least = Infinity;
      flyUntil(0.3, () => {
        if (man.hits.length === 0) least = Math.min(least, Math.hypot(man.center.x - r.player.position.x, man.center.z - r.player.position.z));
        return man.hits.length > 0;
      }, false);
      expect(man.hits, `from ${before}`).toHaveLength(1);
      expect(least, `from ${before}`).toBeGreaterThanOrEqual(DASH_KICK.holdShort - 1e-6);
      // Kept: max(speed before the dash, 18), at most 24 (he is thrown at 26).
      expect(Math.hypot(r.player.velocity.x, r.player.velocity.z), `from ${before}`).toBeCloseTo(Math.min(Math.max(before, 18), DASH_KICK.keepMax), 3);
    }
  });

  it('vault kick: hits a man behind cover whose chest is hidden and head is not; the vault speed is untouched', () => {
    const f = fresh();
    f.p.vaulting = true;
    f.p.vaultProgress = 0.2;
    r.run(1 / 60);
    // A box 1.0 m tall between the eye and his chest, his head above it (at x 80: the range's walls stay for good).
    r.physics.addStaticBox(new THREE.Vector3(80, 0.5, -1.4), new THREE.Vector3(1, 0.5, 0.15), null, 'concrete');
    r.physics.flushQueries();
    r.player.position.set(80, 0, 0);
    r.player.eye.set(80, 1.2, 0);
    r.player.velocity.set(0, 0, -9);
    const man = r.enemies.add(80, -2.5, 1e6);
    man.center.set(80, 0.7, -2.5);
    press('melee');
    expect(f.moves).toEqual(['vaultKick']);
    r.run(VAULT_KICK.impactAt + 0.03);
    expect(man.hits).toHaveLength(1);
    expect(man.hits[0]!.source).toBe('kickVault');
    expect(r.player.velocity.z).toBeCloseTo(-9, 6);
    expect(f.refills.n).toBe(1);
  });

  it('ledge kick: the press is held until 0.09 s short of 0.7; a man at the lip is hooked back past you, one further in pushed away', () => {
    for (const [inZ, sign] of [[-0.8, -1], [-2, 1]] as const) {
      const f = fresh();
      f.p.mantling = true;
      f.p.mantleProgress = 0.1;
      f.p.mantleTopY = 1;
      r.player.velocity.set(0, 4, -6);
      r.run(1 / 60);
      const man = r.enemies.add(0, inZ, 1e6, 1);
      man.center.set(0, 2.2, inZ);
      r.player.eye.set(0, 2.2, 0);
      press('melee');
      expect(f.moves).toEqual([]);
      // The mantle climbs 1.0 a second: 0.61 is 0.09 s short of 0.7.
      let started = -1;
      let hitAt = -1;
      for (let i = 0; i < 90 && hitAt < 0; i++) {
        f.p.mantleProgress = Math.min(1, f.p.mantleProgress! + 1 / 60);
        r.run(1 / 60);
        if (started < 0 && f.moves.length) started = f.p.mantleProgress;
        if (man.hits.length) hitAt = f.p.mantleProgress;
      }
      expect(started).toBeGreaterThanOrEqual(0.6);
      expect(started).toBeLessThan(0.64);
      expect(hitAt).toBeGreaterThanOrEqual(0.7);
      expect(man.hits[0]!.source).toBe('kickLedge');
      expect(Math.sign(man.hits[0]!.dir.z)).toBe(-sign);
    }
  });

  it('boost kick: the drive goes 30 or more along the look at 0.1 s, the fuel falls by 0.8', () => {
    const f = fresh();
    air(3);
    r.player.forward.set(0, -0.5, -1).normalize();
    f.p.jumpJet = true;
    f.p.jetFuel = 1;
    f.p.jetBoost = (s: number) => { f.p.jetFuel! -= s; return true; };
    r.input.simulate('jump', true);
    press('melee');
    r.run(0.1);
    r.input.simulate('jump', false);
    expect(f.moves).toEqual(['boostKick']);
    expect(r.player.velocity.dot(r.player.forward)).toBeGreaterThanOrEqual(30);
    expect(f.p.jetFuel).toBeCloseTo(0.2, 5);
  });

  it('ground knee: steps in, strikes up (y 0.9 or more), and opens the early second press into a push, roundhouse or axe kick', () => {
    for (const [keys, follow] of [[['forward'], 'kick'], [[], 'kick'], [['right'], 'roundhouseR'], [['back'], 'axeKick']] as const) {
      const f = fresh();
      const man = r.enemies.add(0, -1.5, 1e6);
      r.player.velocity.set(0, 0, 4);
      pressWith(['back']);
      expect(f.moves).toEqual(['groundKnee']);
      r.run(GROUND_KNEE.impactAt + 1 / 60);
      expect(man.hits).toHaveLength(1);
      expect(man.hits[0]!.source).toBe('kickKnee');
      expect(man.hits[0]!.dir.y).toBeGreaterThanOrEqual(0.9);
      // About 0.13 s of game time after the hit (the hit-stop holds the clock for 0.08 s first): the knee is still
      // running, and the next press is read with the keys held.
      r.run(0.21);
      for (const k of keys) r.input.simulate(k, true);
      const kicker = (r.weapons as unknown as { kicker: { canStart: boolean } }).kicker;
      expect(kicker.canStart, keys.join('+') || 'none').toBe(true);
      press('melee');
      for (const k of keys) r.input.simulate(k, false);
      expect(f.moves).toEqual(['groundKnee', follow]);
    }
  });

  it('S, S, W on contact catches a high juggle then drives down a long narrow lane without the flying knee time effect', () => {
    const f = fresh();
    const man = r.enemies.add(0, -1.5);
    const boom = vi.fn();
    const burst = vi.fn();
    const fx = r.ctx.fx;
    const coop = r.ctx.coop;
    const variants: number[] = [];
    (r.ctx as { coop?: unknown }).coop = { hosting: true };
    const off = r.ctx.events.on('melee:fx', (e: MeleeFx) => { if (e.kind === 'kickBurst') variants.push(e.y); });
    r.ctx.fx = new Proxy(fx, { get: (t, k) => k === 'kneeBoom' ? boom : k === 'kickBurst' ? burst : Reflect.get(t, k) });
    pressWith(['back']);
    r.run(GROUND_KNEE.impactAt + 0.12);
    const hips = new THREE.Vector3(0, 3.7, -1.8);
    const gore = r.ctx.gore;
    r.ctx.gore = {
      downed: (ch: CharacterInstance) => ch === man.char ? { standing: false, landed: false, groundY: 0 } : null,
      centerOf: (ch: CharacterInstance, out: THREE.Vector3) => ch === man.char && !!out.copy(hips),
    } as unknown as Ctx['gore'];
    try {
      pressWith(['back']);
      r.run(AXE_KICK.impactAt + 0.12);
      expect(man.hits[1]?.source).toBe('kickAxe');
      expect(man.hits[1]?.dir.y).toBeLessThan(-0.97);
      hips.y = 1.8;
      const far = r.enemies.add(0, -3.7);
      const flank = r.enemies.add(1.1, -0.8);
      pressWith(['forward']);
      expect(f.moves).toEqual(['groundKnee', 'axeKick', 'spinningBackKick']);
      r.run(SPINNING_BACK_KICK.chamberEnd - 0.025);
      expect(man.hits).toHaveLength(2);
      expect(boom).not.toHaveBeenCalled();
      r.run(0.25);
      expect(man.hits[2]?.source).toBe('kickSpin');
      expect(far.hits[0]?.source).toBe('kickSpin');
      expect(flank.hits).toHaveLength(0);
      expect(boom).toHaveBeenCalledWith(expect.anything(), false);
      expect(burst).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.any(Number), false);
      expect(variants).toEqual([2, 2]);
      expect(r.record.sounds).not.toContain('knee_first_hit');
      expect(r.ctx.time.dt).toBeGreaterThan(0.01);
    } finally {
      off();
      (r.ctx as { coop?: unknown }).coop = coop;
      r.ctx.gore = gore;
      r.ctx.fx = fx;
    }
  });

  it('plants during the turn (or steps back out of a man inside the leg), slides once and ends a leg\'s length from him', () => {
    for (const depth of [0.9, 1.9]) {
      const f = fresh();
      const step = vi.fn();
      f.p.kickLunge = step;
      r.enemies.add(0, -depth, 1e6);
      pressWith(['back']);
      r.run(GROUND_KNEE.impactAt + 0.12);
      pressWith(['back']);
      r.run(AXE_KICK.impactAt + 0.12);
      step.mockClear();
      pressWith(['forward']);
      const k = SPINNING_BACK_KICK;
      r.run(k.slideAt - 0.04);
      expect(f.moves.at(-1)).toBe('spinningBackKick');
      const close = depth < k.stopShort;
      expect(step).toHaveBeenCalledTimes(1);
      const turn = step.mock.calls[0]!;
      if (close) {
        expect([turn[0], turn[1], turn[4]].map(n => n + 0)).toEqual([0, 1, 0]);
        expect(turn[2] * turn[3]).toBeCloseTo(k.stopShort - depth, 6);
        expect(turn[3]).toBe(k.slideAt);
      } else expect(turn.map((n: number) => n + 0)).toEqual([0, -1, 0, k.impactAt, 0]);
      r.run(k.impactAt - k.slideAt + 0.08);
      expect(step).toHaveBeenCalledTimes(2);
      const [x, z, speed, time, exit] = step.mock.calls[1]!;
      expect([x, z, exit].map(n => n + 0)).toEqual([0, close ? 1 : -1, 0]);
      expect(time).toBeGreaterThan(0);
      expect(time).toBeLessThanOrEqual(k.impactAt - k.slideAt);
      const maxTravel = Math.min(Math.abs(depth - k.stopShort), k.slideDistance);
      // Crossing slideAt between frames can cost up to one tick of travel.
      expect(speed * time).toBeGreaterThan(maxTravel - 0.1);
      expect(speed * time).toBeLessThanOrEqual(maxTravel + 1e-6);
    }
  });

  it('misses and expired links keep the ordinary S and W moves', () => {
    const f = fresh();
    pressWith(['back']);
    r.run(0.25);
    pressWith(['back']);
    expect(f.moves).toEqual(['groundKnee']);
    r.run(0.4);
    const man = r.enemies.add(0, -1.5);
    pressWith(['back']);
    r.run(0.25);
    man.alive = false;
    pressWith(['back']);
    r.run(AXE_KICK.impactAt + 0.04);
    pressWith(['forward']);
    expect(f.moves.at(-1)).toBe('axeKick');
    r.run(0.6);
    pressWith(['forward']);
    expect(f.moves.at(-1)).toBe('groundSideKick');
  });

  it('the knock-up chain: a man in the air is homed from 9 m by the dive kick and juggled x1.5; a grounded Sparta launches x1.75', () => {
    // A stand-in gore that has him in the air, hips 2.1 m over the floor.
    const airborne = (man: Dummy, hips: THREE.Vector3) => ({
      downed: (ch: CharacterInstance) => (ch === man.char ? { standing: false, landed: false, groundY: 0 } : null),
      centerOf: (ch: CharacterInstance, out: THREE.Vector3) => (ch === man.char ? (out.copy(hips), true) : false),
    }) as unknown as Ctx['gore'];

    // 9 m out (past the dive kick's 7.2 m reach, inside 7.2 + 2): homed on.
    let f = fresh();
    air(1.2);
    const far = r.enemies.add(0.5, -9, 1e6);
    (far as unknown as { downed: boolean }).downed = true;
    r.ctx.gore = airborne(far, new THREE.Vector3(0.5, 2.1, -9));
    press('melee');
    expect(f.moves).toEqual(['diveKick']);
    expect(r.player.velocity.z).toBeLessThan(-10);
    expect(r.player.velocity.x).toBeGreaterThan(0.3);
    // Struck x1.5 when the feet reach him.
    f = fresh();
    air(1.2);
    const mid = r.enemies.add(0, -4, 1e6);
    (mid as unknown as { downed: boolean }).downed = true;
    r.ctx.gore = airborne(mid, new THREE.Vector3(0, 2.1, -4));
    press('melee');
    flyUntil(0.45, () => mid.hits.length > 0, false);
    expect(mid.hits).toHaveLength(1);
    expect(mid.hits[0]!.amount).toBeCloseTo(DIVE_KICK.damage * 1.5, 5);

    f = fresh();
    const up = r.enemies.add(0, -1.8, 1e6);
    (up as unknown as { downed: boolean }).downed = true;
    r.ctx.gore = airborne(up, new THREE.Vector3(0, 1.5, -1.8));
    press('melee');
    r.run(KICK.impactAt + 0.03);
    expect(f.moves).toEqual(['kick']);
    expect(up.hits).toHaveLength(1);
    expect(up.hits[0]!.amount).toBeCloseTo(KICK.damage * 1.75, 5);
    expect(up.hits[0]!.force).toBeCloseTo(KICK.force * 1.5, 5);
  });

  it('every move\'s times: 0 < chamberEnd < impactAt < liveEnd <= duration, the hit 0.03 to 0.05 s after the chamber (the flying knee: its 112 ms switch)', () => {
    const moves: KickMove[] = ['kick', 'backKick', 'groundKnee', 'roundhouseL', 'roundhouseR', 'stomp', 'slideTackle',
      'legSweepL', 'legSweepR', 'diveKick', 'flyingSideKick', 'flyingKnee', 'tornadoL', 'tornadoR', 'boostKick', 'wallKickL',
      'wallKickR', 'dashKick', 'vaultKick', 'ledgeKick'];
    for (const m of moves) {
      const t = timesOf(m);
      expect(t.chamberEnd, m).toBeGreaterThan(0);
      expect(t.impactAt, m).toBeGreaterThan(t.chamberEnd);
      if (m !== 'stomp') expect(t.liveEnd, m).toBeGreaterThan(t.impactAt);
      expect(t.liveEnd, m).toBeLessThanOrEqual(t.duration);
      // The owner's slowed flying knee (2026-12-06, then 25 % faster): the switch from the left knee to the right's strike takes 112 ms.
      const [lo, hi] = m === 'flyingKnee' ? [0.112, 0.112] : [0.03, 0.05];
      expect(t.impactAt - t.chamberEnd, m).toBeGreaterThanOrEqual(lo - 1e-9);
      expect(t.impactAt - t.chamberEnd, m).toBeLessThanOrEqual(hi + 1e-9);
    }
  });
});

describe('Kicks land only where the foot is (owner playtest 2026-12-05)', () => {
  /** A homing kick flown at a man: `below` metres his chest is under the flight path (the hip line). */
  function homing(move: 'diveKick' | 'flyingSideKick' | 'wallKick' | 'dashKick' | 'boostKick', below: number): number {
    const f = fresh();
    // The hip line at 3.0 (eye 3.7): his chest (centre 1.2 over his feet) is `below` under it.
    const feetY = 3.0 - 1.2 - below;
    // Off the wall's plane for the wall kick (the wall is on the right, out of it is -X).
    const man = r.enemies.add(move === 'wallKick' ? -1.5 : 0, -4, 1e6, feetY);
    air(2.1);
    if (move === 'dashKick') {
      f.p.dashing = true;
      r.player.velocity.set(0, 0, -26);
      r.run(1 / 60);
      f.p.dashing = false;
    } else if (move === 'wallKick') {
      r.player.wallRunning = true;
      r.player.wallSide = 1;
      (r.player as unknown as { wallOut?: (o: THREE.Vector3) => boolean }).wallOut = (o: THREE.Vector3) => (o.set(-1, 0, 0), true);
    } else if (move === 'boostKick') {
      f.p.jumpJet = true;
      f.p.jetFuel = 2;
      f.p.jetBoost = () => true;
      r.player.forward.set(0, 0, -1);
    }
    const keys: ('forward' | 'jump')[] = move === 'flyingSideKick' ? ['forward'] : move === 'boostKick' ? ['jump'] : [];
    for (const k of keys) r.input.simulate(k, true);
    press('melee');
    // A path with no homing down: the body flies straight and level past and over him.
    const level = () => { r.player.velocity.y = 0; return man.hits.length > 0; };
    flyUntil(0.5, level, false);
    for (const k of keys) r.input.simulate(k, false);
    r.player.wallRunning = false;
    (r.player as unknown as { wallOut?: unknown }).wallOut = undefined;
    return man.hits.length;
  }

  for (const move of ['diveKick', 'flyingSideKick', 'wallKick', 'dashKick', 'boostKick'] as const) {
    it(`${move}: a man 2.5 m below the flight path is not hit; a man on the path is`, () => {
      expect(homing(move, 2.5)).toBe(0);
      expect(homing(move, 0)).toBe(1);
    });
  }

  it('the side kick strikes when the foot reaches him: the leg reach + margin + his radius, not before', () => {
    expect(LEG_REACH.flyingSideKick).toBeGreaterThan(0.9);
    const f = fresh();
    air(1.1);
    // Just out of the foot's reach along the look: no hit.
    const man = r.enemies.add(0, -(LEG_REACH.flyingSideKick + KICK_CONTACT.margin + 0.4 + 0.15), 1e6, 0.2);
    pressWith(['forward']);
    r.player.velocity.set(0, 0, 0);
    r.run(FLYING_SIDE_KICK.impactAt + 0.05);
    expect(f.moves).toEqual(['flyingSideKick']);
    expect(man.hits).toHaveLength(0);
    // Within it: a hit.
    const g = fresh();
    air(1.1);
    const near = r.enemies.add(0, -(LEG_REACH.flyingSideKick + KICK_CONTACT.margin + 0.4 - 0.15), 1e6, 0.2);
    pressWith(['forward']);
    r.player.velocity.set(0, 0, 0);
    r.run(FLYING_SIDE_KICK.impactAt + 0.05);
    expect(g.moves).toEqual(['flyingSideKick']);
    expect(near.hits).toHaveLength(1);
  });
});

describe('Cues timed from the hit, the camera lift, and the spring-off\'s timed cues (kick engine, step 3)', () => {
  type Rec = { t: number; kind: 'kick' | 'lift'; a: number; b: number };
  /**
   * A camera that records each kick and lift with the player-clock time it came at (`clock.t`, the end of the frame it came
   * in: `step` adds the frame's `playerDt`, which the kick's hit-stop holds at 0, as it holds the game).
   */
  function recordCamera(): { log: Rec[]; clock: { t: number }; step: () => void } {
    const log: Rec[] = [];
    const clock = { t: 0 };
    (r.ctx as unknown as { camera: unknown }).camera = {
      addTrauma() {}, setZoom() {}, fovPunch() {},
      kick(p: number) { log.push({ t: clock.t, kind: 'kick', a: p, b: 0 }); },
      lift(m: number, s: number) { log.push({ t: clock.t, kind: 'lift', a: m, b: s }); },
    };
    // The frame's own playerDt is known only once the frame ticks: the clock is moved to the end of the frame at its start.
    const step = (): void => {
      const before = r.ctx.time.tick.bind(r.ctx.time);
      const time = r.ctx.time as unknown as { tick: (dt: number) => void };
      time.tick = (dt: number) => { before(dt); clock.t += r.ctx.time.playerDt; };
      try { r.run(1 / 60); } finally { time.tick = before; }
    };
    return { log, clock, step };
  }
  function withCues<T>(move: KickMove, cues: Cue[], body: () => T): T {
    const def = KICK_DEFS[move] as unknown as { cues: readonly Cue[] };
    const old = def.cues;
    def.cues = cues;
    try { return body(); } finally { def.cues = old; }
  }
  const KNEE_CUES: Cue[] = [
    { at: 0, cam: [-0.09, 0, 0], camY: [-0.03, 0.12] },
    { at: 'hit', cam: [0.14, 0, 0] },
    { at: 'hit', afterHit: 0.15, cam: [0.16, 0, 0] },
  ];
  /** A flying knee at a man 1.6 m ahead (`hit`) or at nobody; returns the time of the hit (or -1) and steps 0.6 s. */
  function flyingKnee(hit: boolean, clock: { t: number }, step: () => void): number {
    setup('smg');
    r.player.grounded = false;
    r.player.position.set(0, 1.0, 0);
    r.player.eye.set(0, 2.6, 0);
    r.player.velocity.set(0, 0.5, 1.5);
    const target = hit ? r.enemies.add(0, -1.6, 300) : null;
    target?.center.set(0, 1.2, -1.6);
    clock.t = 0;
    r.input.simulate('back', true);
    r.input.simulate('melee', true);
    step();
    r.input.simulate('melee', false);
    r.input.simulate('back', false);
    let hitAt = -1;
    for (let i = 0; i < 140; i++) {
      r.player.position.addScaledVector(r.player.velocity, r.ctx.time.playerDt);
      r.player.eye.set(r.player.position.x, r.player.position.y + 1.6, r.player.position.z);
      step();
      if (hitAt < 0 && target && target.hits.length > 0) hitAt = clock.t;
    }
    return hitAt;
  }

  it('an afterHit cue plays that long after the hit, even once the move is over, and never on a miss; camY lifts the camera', () => {
    withCues('flyingKnee', KNEE_CUES, () => {
      const { log, clock, step } = recordCamera();
      const hitAt = flyingKnee(true, clock, step);
      expect(hitAt).toBeGreaterThan(0);
      // The press (its first frame): the dip and the drop.
      const first = r.ctx.time.playerDt;
      expect(log.find(x => x.kind === 'kick' && x.a === -0.09)!.t).toBeLessThanOrEqual(first + 1e-9);
      expect(log.find(x => x.kind === 'lift')).toMatchObject({ a: -0.03, b: 0.12 });
      // On the hit, the hit cue; 0.15 s of the player's clock on, the follow (within a frame).
      const onHit = log.find(x => x.kind === 'kick' && x.a === 0.14)!;
      expect(onHit.t).toBeCloseTo(hitAt, 9);
      const follow = log.filter(x => x.kind === 'kick' && x.a === 0.16);
      expect(follow).toHaveLength(1);
      expect(follow[0]!.t - onHit.t).toBeGreaterThanOrEqual(0.15 - 1e-9);
      expect(follow[0]!.t - onHit.t).toBeLessThanOrEqual(0.15 + 1 / 60 + 1e-9);

      // A miss: the press's cues, no hit cue and no follow, however long after.
      log.length = 0;
      expect(flyingKnee(false, clock, step)).toBe(-1);
      expect(log.some(x => x.kind === 'kick' && x.a === -0.09)).toBe(true);
      expect(log.some(x => x.a === 0.14 || x.a === 0.16)).toBe(false);
    });
    // The follow outlives the move: the knee is 0.56 s long and its live window ends at 0.448.
    expect(FLYING_KNEE.liveEnd + 0.15).toBeGreaterThan(FLYING_KNEE.duration);
  });

  it('the spring-off plays its timed cues on time, not only those at 0 (it cancels the move, so it has a clock of its own)', () => {
    withCues('springOff', [{ at: 0, cam: [0.011, 0, 0] }, { at: 0.04, cam: [0.022, 0, 0] }], () => {
      setup('smg');
      const { log, clock, step } = recordCamera();
      const man = r.enemies.add(0, -1.6, 300);
      clock.t = 0;
      r.ctx.events.emit('player:jumped', { double: false, wall: false, enemy: man } as never);
      expect(log.map(x => x.a)).toEqual([0.011]);
      for (let i = 0; i < 6; i++) step();
      const late = log.find(x => x.a === 0.022)!;
      expect(late).toBeDefined();
      expect(late.t).toBeGreaterThanOrEqual(0.04 - 1e-9);
      expect(late.t).toBeLessThanOrEqual(0.04 + 1 / 60 + 1e-9);
      expect(log.filter(x => x.a === 0.022)).toHaveLength(1);
    });
  });

  it('the camera lift is there in the first quarter of its time and eased back by the end', () => {
    expect(liftShape(0)).toBe(0);
    expect(liftShape(0.25)).toBeCloseTo(1, 9);
    expect(liftShape(0.125)).toBeGreaterThan(0.3);
    expect(liftShape(0.6)).toBeGreaterThan(0);
    expect(liftShape(0.6)).toBeLessThan(1);
    expect(liftShape(1)).toBeCloseTo(0, 9);
  });
});

describe('Sweeping kicks strike each man when the boot reaches him (owner playtest 2026-12-05)', () => {
  type Kicker = { timer: number };
  const kicker = (): Kicker => (r.weapons as unknown as { kicker: Kicker }).kicker;
  /** Runs frame by frame, noting the kick's clock when each man is first struck. */
  function hitTimes(men: Dummy[], seconds: number): number[] {
    const at = men.map(() => -1);
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      r.run(1 / 60);
      men.forEach((m, j) => {
        if (at[j]! < 0 && m.hits.length > 0) at[j] = kicker().timer;
      });
    }
    return at;
  }
  const bearingOf = (m: Dummy): number => Math.atan2(m.position.x, -m.position.z);

  it('a right leg sweep strikes the man on its right later than the man ahead, each in the frame the boot passes him, and nobody past the arc', () => {
    setup('smg');
    const loads: number[] = [];
    (r.ctx.viewmodel as unknown as { kickHit?: (s: number) => void }).kickHit = () => loads.push(kicker().timer);
    (r.player as unknown as { crouched: boolean }).crouched = true;
    const ahead = r.enemies.add(0, -1.8, 1e6);
    const right = r.enemies.add(1.1, -1.9, 1e6);
    const past = r.enemies.add(1.9, -0.3, 1e6);
    r.input.simulate('right', true);
    r.input.simulate('melee', true);
    r.run(1 / 60);
    r.input.simulate('melee', false);
    r.input.simulate('right', false);
    const t0 = kicker().timer;
    const before = [ahead.hits.length, right.hits.length, past.hits.length];
    const [tAhead, tRight, tPast] = hitTimes([ahead, right, past], LEG_SWEEP.liveEnd + 0.1);
    // Nothing on the press: no man is struck before the boot is at him.
    expect(t0).toBeLessThan(0.02);
    expect(before).toEqual([0, 0, 0]);
    const want = [arcTimeOf('legSweepR', bearingOf(ahead)), arcTimeOf('legSweepR', bearingOf(right))];
    console.log(`leg sweep R: ahead struck ${tAhead.toFixed(3)} s (boot there ${want[0]!.toFixed(3)}), right 30 deg ${tRight.toFixed(3)} s (boot ${want[1]!.toFixed(3)}); impactAt ${LEG_SWEEP.impactAt}`);
    expect(tAhead).toBeGreaterThanOrEqual(want[0]! - 1e-9);
    expect(tAhead - want[0]!).toBeLessThan(1 / 60 + 1e-6);
    expect(tRight).toBeGreaterThanOrEqual(want[1]! - 1e-9);
    expect(tRight - want[1]!).toBeLessThan(1 / 60 + 1e-6);
    expect(tRight).toBeGreaterThan(tAhead + 1 / 60);
    // Well after the old all-at-once moment, when the boot was still in the bottom-left corner.
    expect(tAhead).toBeGreaterThan(LEG_SWEEP.impactAt + 0.05);
    expect(tPast).toBe(-1);
    expect(past.hits).toHaveLength(0);
    // The leg loads on the first contact, not before.
    expect(loads).toEqual([tAhead]);
    delete (r.ctx.viewmodel as unknown as { kickHit?: unknown }).kickHit;
  });

  it('the leg sweep\'s camera: drops 0.25 m on the press and turns 0.39 rad toward the sweep and 0.095 down, held through the sweep', () => {
    setup('smg');
    const cam = r.ctx.camera as unknown as { lift?: unknown; turn?: unknown };
    const lift = vi.fn();
    const turn = vi.fn();
    cam.lift = lift;
    cam.turn = turn;
    (r.player as unknown as { crouched: boolean }).crouched = true;
    r.input.simulate('right', true);
    press('melee');
    r.input.simulate('right', false);
    expect(lift).toHaveBeenCalledWith(-0.25, 0.56);
    expect(turn).not.toHaveBeenCalled();
    r.run(0.1);
    // Right sweep: the view turns right (yaw -), down (pitch -).
    expect(turn).toHaveBeenCalledWith(-0.095, -0.39, 0.48);
    delete cam.lift;
    delete cam.turn;
  });

  it('a right roundhouse strikes left, ahead, then right as the boot whips across; a man far right of its end is never struck', () => {
    setup('smg');
    const left = r.enemies.add(-0.5, -1.3, 1e6);
    const ahead = r.enemies.add(0, -1.6, 1e6);
    const right = r.enemies.add(0.6, -1.4, 1e6);
    const wide = r.enemies.add(1.4, -0.5, 1e6);
    r.input.simulate('right', true);
    r.input.simulate('melee', true);
    r.run(1 / 60);
    r.input.simulate('melee', false);
    r.input.simulate('right', false);
    const [tl, ta, tr, tw] = hitTimes([left, ahead, right, wide], ROUNDHOUSE.liveEnd + 0.1);
    console.log(`roundhouse R: left -21 deg ${tl.toFixed(3)} s, ahead ${ta.toFixed(3)} s, right 23 deg ${tr.toFixed(3)} s; impactAt ${ROUNDHOUSE.impactAt}`);
    for (const [m, t] of [[left, tl], [ahead, ta], [right, tr]] as const) {
      const want = arcTimeOf('roundhouseR', bearingOf(m));
      expect(t).toBeGreaterThanOrEqual(want - 1e-9);
      expect(t - want).toBeLessThan(1 / 60 + 1e-6);
    }
    expect(tl).toBeLessThanOrEqual(ta);
    expect(tr).toBeGreaterThan(ta);
    expect(tw).toBe(-1);
  });
});

describe('flying knee boom: shockwave, flash, hit-stop, sound, co-op flag', () => {
  it('emits one kneeBoom at contact, plays knee_first_hit, pulses exposure, and sends y = 1 in co-op without slow-mo', () => {
    for (const lethal of [false, true]) {
      const f = fresh();
      air(0);
      const man = r.enemies.add(0, -1.6, lethal ? 10 : 1e6);
      const booms: THREE.Vector3[] = [];
      const pulses: unknown[][] = [];
      const sounds: string[] = [];
      const mfx: MeleeFx[] = [];
      const realFx = r.ctx.fx;
      const realRender = r.ctx.render;
      const realAudio = r.ctx.audio;
      const postProxy = new Proxy(realRender.post, {
        get: (t, k) => (k === 'exposurePulse' ? (...a: unknown[]) => { pulses.push(a); } : Reflect.get(t, k)),
      });
      r.ctx.fx = new Proxy(realFx, {
        get: (t, k) => (k === 'kneeBoom' ? (p: THREE.Vector3) => { booms.push(p.clone()); } : Reflect.get(t, k)),
      });
      r.ctx.render = new Proxy(realRender, {
        get: (t, k) => (k === 'post' ? postProxy : Reflect.get(t, k)),
      });
      r.ctx.audio = new Proxy(realAudio, {
        get: (t, k) => (k === 'play' ? (id: string) => { sounds.push(id); } : Reflect.get(t, k)),
      });
      const realCoop = r.ctx.coop;
      (r.ctx as { coop?: unknown }).coop = { hosting: true };
      const off = r.ctx.events.on('melee:fx', (e: MeleeFx) => { if (e.kind === 'kickBurst') mfx.push({ ...e, a: e.a.clone(), b: e.b.clone(), c: e.c.clone() }); });
      openChain();
      pressWith(['back']);
      expect(f.moves[0]).toBe('flyingKnee');
      flyUntil(0.6, () => man.hits.length > 0, false);
      off();
      (r.ctx as { coop?: unknown }).coop = realCoop;
      r.ctx.fx = realFx;
      r.ctx.render = realRender;
      r.ctx.audio = realAudio;

      expect(man.hits.length).toBe(1);
      expect(booms).toHaveLength(1);
      expect(booms[0]!.distanceTo(man.hits[0]!.point)).toBeLessThan(1e-6);
      expect(pulses).toHaveLength(1);
      expect(pulses[0]!.slice(0, 4)).toEqual([0.4, 0.02, 0.03, 0.09]);
      expect(sounds).toContain('knee_first_hit');
      expect(sounds).toContain('knee_slowmo_undo');
      expect(sounds).toContain('kick_hit');
      expect(r.ctx.time.scale).toBe(1);
      expect(mfx).toHaveLength(1);
      expect(mfx[0]!.y).toBe(1);
      expect(mfx[0]!.x).toBeGreaterThanOrEqual(58);
    }
  });

  it('no other kick emits kneeBoom, knee_first_hit, or exposurePulse', () => {
    const cases: { move: KickMove; ground: boolean; keys: ('forward' | 'back' | 'left' | 'right' | 'jump')[]; ahead: number }[] = [
      { move: 'kick', ground: true, keys: [], ahead: 1.8 },
      { move: 'groundKnee', ground: true, keys: ['back'], ahead: 1.6 },
      { move: 'roundhouseL', ground: true, keys: ['left'], ahead: 1.7 },
      { move: 'flyingSideKick', ground: false, keys: ['forward'], ahead: 2.0 },
      { move: 'diveKick', ground: false, keys: [], ahead: 1.9 },
    ];
    for (const c of cases) {
      const f = fresh();
      if (!c.ground) air(0);
      const man = r.enemies.add(0, -c.ahead, 1e6);
      const booms: THREE.Vector3[] = [];
      const pulses: unknown[][] = [];
      const sounds: string[] = [];
      const realFx = r.ctx.fx;
      const realRender = r.ctx.render;
      const realAudio = r.ctx.audio;
      const postProxy = new Proxy(realRender.post, {
        get: (t, k) => (k === 'exposurePulse' ? (...a: unknown[]) => { pulses.push(a); } : Reflect.get(t, k)),
      });
      r.ctx.fx = new Proxy(realFx, {
        get: (t, k) => (k === 'kneeBoom' ? (p: THREE.Vector3) => { booms.push(p.clone()); } : Reflect.get(t, k)),
      });
      r.ctx.render = new Proxy(realRender, {
        get: (t, k) => (k === 'post' ? postProxy : Reflect.get(t, k)),
      });
      r.ctx.audio = new Proxy(realAudio, {
        get: (t, k) => (k === 'play' ? (id: string) => { sounds.push(id); } : Reflect.get(t, k)),
      });
      pressWith([...c.keys]);
      expect(f.moves[0], c.move).toBe(c.move);
      if (c.ground) r.run(0.4);
      else flyUntil(0.6, () => man.hits.length > 0, false);
      r.ctx.fx = realFx;
      r.ctx.render = realRender;
      r.ctx.audio = realAudio;

      expect(man.hits.length, c.move).toBeGreaterThan(0);
      expect(booms, c.move).toHaveLength(0);
      expect(pulses, c.move).toHaveLength(0);
      expect(sounds.filter(id => id.startsWith('knee_')), c.move).toHaveLength(0);
    }
  });

  it('raises flying knee hit-stop to 0.12 s / 0.16 s while keeping ground knee at 0.08 s / 0.10 s', () => {
    expect(FLYING_KNEE.hitStop).toBe(0.12);
    expect(FLYING_KNEE.killStop).toBe(0.16);
    expect(GROUND_KNEE.hitStop).toBe(0.08);
    expect(GROUND_KNEE.killStop).toBe(0.1);
  });
});

describe('chambered side kicks: timing, homing arrival, and key choice', () => {
  it('never hits or bumps a man before impactAt (flying at 2 m, 4 m, 8 m; grounded at 1.5 m, 3 m)', () => {
    const dt = 1 / 60;
    for (const dist of [2, 4, 8]) {
      const f = fresh();
      air(0);
      const man = r.enemies.add(0, -dist, 1e6);
      const t0 = r.ctx.time.elapsed;
      pressWith(['forward']);
      expect(f.moves[0], `flying ${dist}m`).toBe('flyingSideKick');
      let hitAt = -1;
      const stopClear = LEG_REACH.flyingSideKick * KICK_CONTACT.arrive - 0.12;
      while (r.ctx.time.elapsed - t0 < 0.55) {
        r.run(dt);
        r.player.position.addScaledVector(r.player.velocity, dt);
        r.player.eye.set(r.player.position.x, r.player.position.y + 1.6, r.player.position.z);
        const elapsed = r.ctx.time.elapsed - t0;
        if (elapsed < FLYING_SIDE_KICK.impactAt - 1e-4) {
          expect(man.hits.length, `flying ${dist}m early hit at ${elapsed.toFixed(3)}s`).toBe(0);
          const sep = Math.hypot(man.position.x - r.player.position.x, man.position.z - r.player.position.z);
          expect(sep, `flying ${dist}m early bump at ${elapsed.toFixed(3)}s`).toBeGreaterThanOrEqual(stopClear);
        }
        if (hitAt < 0 && man.hits.length > 0) hitAt = elapsed;
      }
      expect(hitAt, `flying ${dist}m must land`).toBeGreaterThanOrEqual(FLYING_SIDE_KICK.impactAt - 1e-4);
      expect(hitAt, `flying ${dist}m lands promptly`).toBeLessThanOrEqual(FLYING_SIDE_KICK.liveEnd + 0.02);
    }

    for (const dist of [1.5, 3.0]) {
      const f = fresh();
      const man = r.enemies.add(0, -dist, 1e6);
      const t0 = r.ctx.time.elapsed;
      pressWith(['forward']);
      expect(f.moves[0], `ground ${dist}m`).toBe('groundSideKick');
      let hitAt = -1;
      while (r.ctx.time.elapsed - t0 < 0.55) {
        r.run(dt);
        r.player.position.addScaledVector(r.player.velocity, dt);
        r.player.eye.set(r.player.position.x, r.player.position.y + 1.6, r.player.position.z);
        const elapsed = r.ctx.time.elapsed - t0;
        if (elapsed < 0.245 - 1e-4) {
          expect(man.hits.length, `ground ${dist}m early hit at ${elapsed.toFixed(3)}s`).toBe(0);
          const sep = Math.hypot(man.position.x - r.player.position.x, man.position.z - r.player.position.z);
          expect(sep, `ground ${dist}m early bump at ${elapsed.toFixed(3)}s`).toBeGreaterThanOrEqual(1.1);
        }
        if (hitAt < 0 && man.hits.length > 0) hitAt = elapsed;
      }
      expect(hitAt, `ground ${dist}m must land`).toBeGreaterThanOrEqual(0.245 - 1e-4);
      expect(hitAt, `ground ${dist}m lands promptly`).toBeLessThanOrEqual(0.36 + 0.02);
      expect(man.hits[0]!.source).toBe('kickSide');
    }
  });

  it('chooses the right move by keys on ground and in air', () => {
    const pick = (ground: boolean, keys: ('forward' | 'back' | 'left' | 'right')[], opts: { crouch?: boolean; dash?: boolean } = {}) => {
      const f = fresh();
      if (!ground) air(0);
      if (opts.crouch) f.p.crouched = true;
      if (opts.dash) {
        f.p.dashing = true;
        r.player.velocity.set(0, 0, -26);
        r.run(1 / 60);
      }
      pressWith(keys);
      return f.moves[0];
    };
    expect(pick(true, ['forward'])).toBe('groundSideKick');
    expect(pick(true, [])).toBe('kick');
    expect(pick(true, ['back'])).toBe('groundKnee');
    expect(pick(true, ['left'])).toBe('roundhouseL');
    expect(pick(true, ['right'])).toBe('roundhouseR');
    expect(pick(true, ['left'], { crouch: true })).toBe('legSweepL');
    expect(pick(true, ['right'], { crouch: true })).toBe('legSweepR');
    expect(pick(true, ['forward'], { dash: true })).toBe('dashKick');
    expect(pick(false, ['forward'])).toBe('flyingSideKick');
  });

  it('A: grounded side kick with no man in homing reach triggers no lunge and keeps running speed on every frame', () => {
    const dt = 1 / 60;
    const f = fresh();
    const lunges: number[][] = [];
    f.p.kickLunge = (dx, dz, s, t, e) => { lunges.push([dx, dz, s, t, e ?? -1]); };
    const pressSpeed = MOVE.runSpeed; // 12.5 m/s
    r.player.velocity.set(0, 0, -pressSpeed);
    const t0 = r.ctx.time.elapsed;
    r.input.simulate('forward', true);
    press('melee');
    expect(f.moves[0]).toBe('groundSideKick');
    expect(lunges).toHaveLength(0);

    while (r.ctx.time.elapsed - t0 < GROUND_SIDE_KICK.duration + 0.05) {
      r.run(dt);
      r.player.position.addScaledVector(r.player.velocity, dt);
      r.player.eye.set(r.player.position.x, r.player.position.y + 1.6, r.player.position.z);
      const spd = Math.hypot(r.player.velocity.x, r.player.velocity.z);
      expect(Math.abs(spd - pressSpeed), `speed drifted at ${(r.ctx.time.elapsed - t0).toFixed(3)}s`).toBeLessThanOrEqual(0.5);
    }
    expect(lunges).toHaveLength(0);
    r.input.simulate('forward', false);
  });

  it('B: grounded side kick running at 12.5 m/s into a man at 3 m, 4 m, and 5 m stays >= 1.1 m before impactAt, hits at impactAt, and restores 12.5 m/s (hit or miss)', () => {
    const dt = 1 / 60;
    const pressSpeed = MOVE.runSpeed; // 12.5 m/s
    for (const dist of [3, 4, 5]) {
      const f = fresh();
      r.player.velocity.set(0, 0, -pressSpeed);
      const man = r.enemies.add(0, -dist, 1e6);
      const t0 = r.ctx.time.elapsed;
      pressWith(['forward']);
      expect(f.moves[0], `run ${dist}m`).toBe('groundSideKick');
      let hitAt = -1;
      let speedAfterHit = -1;
      while (r.ctx.time.elapsed - t0 < 0.55) {
        r.run(dt);
        r.player.position.addScaledVector(r.player.velocity, dt);
        r.player.eye.set(r.player.position.x, r.player.position.y + 1.6, r.player.position.z);
        const elapsed = r.ctx.time.elapsed - t0;
        if (elapsed < GROUND_SIDE_KICK.impactAt - 1e-4) {
          expect(man.hits.length, `run ${dist}m early hit at ${elapsed.toFixed(3)}s`).toBe(0);
          const sep = Math.hypot(man.position.x - r.player.position.x, man.position.z - r.player.position.z);
          expect(sep, `run ${dist}m early bump at ${elapsed.toFixed(3)}s`).toBeGreaterThanOrEqual(1.1);
        }
        if (hitAt < 0 && man.hits.length > 0) {
          hitAt = elapsed;
          speedAfterHit = Math.hypot(r.player.velocity.x, r.player.velocity.z);
        }
      }
      expect(hitAt, `run ${dist}m must hit at impactAt`).toBeGreaterThanOrEqual(GROUND_SIDE_KICK.impactAt - 1e-4);
      expect(hitAt, `run ${dist}m hits promptly at impactAt`).toBeLessThanOrEqual(GROUND_SIDE_KICK.impactAt + dt + 0.01);
      expect(speedAfterHit, `run ${dist}m restores 12.5 m/s after hit`).toBeCloseTo(pressSpeed, 1);
      expect(man.hits[0]!.source).toBe('kickSide');
    }

    // Running homing miss (target vanishes before impactAt): never left slower than press speed.
    {
      const f = fresh();
      r.player.velocity.set(0, 0, -pressSpeed);
      const man = r.enemies.add(0, -3.0, 1e6);
      pressWith(['forward']);
      expect(f.moves[0]).toBe('groundSideKick');
      r.run(0.10);
      man.alive = false;
      r.run(dt);
      const spd = Math.hypot(r.player.velocity.x, r.player.velocity.z);
      expect(spd).toBeGreaterThanOrEqual(pressSpeed - 0.1);
    }
  });

  it('C: flying side kick keeps 27.2 +/- 1 m/s after a homing hit from both a standing jump and a running jump', () => {
    const dt = 1 / 60;
    for (const [label, pressSpeed] of [['standing', 0], ['running', MOVE.runSpeed]] as const) {
      const f = fresh();
      air(1.2);
      r.player.velocity.set(0, 2.0, -pressSpeed);
      const man = r.enemies.add(0, -6, 1e6);
      const t0 = r.ctx.time.elapsed;
      pressWith(['forward']);
      expect(f.moves[0], label).toBe('flyingSideKick');
      let hitAt = -1;
      let speedAfterHit = -1;
      let vyAfterHit = 0;
      while (r.ctx.time.elapsed - t0 < 0.55) {
        r.run(dt);
        r.player.position.addScaledVector(r.player.velocity, dt);
        r.player.eye.set(r.player.position.x, r.player.position.y + 1.6, r.player.position.z);
        const elapsed = r.ctx.time.elapsed - t0;
        if (elapsed < FLYING_SIDE_KICK.impactAt - 1e-4) {
          expect(man.hits.length, `${label} early hit`).toBe(0);
        }
        if (hitAt < 0 && man.hits.length > 0) {
          hitAt = elapsed;
          speedAfterHit = Math.hypot(r.player.velocity.x, r.player.velocity.z);
          vyAfterHit = r.player.velocity.y;
        }
      }
      expect(hitAt, `${label} must land`).toBeGreaterThanOrEqual(FLYING_SIDE_KICK.impactAt - 1e-4);
      expect(speedAfterHit, `${label} keeps ~27.2 m/s`).toBeGreaterThanOrEqual(26.2);
      expect(speedAfterHit, `${label} keeps ~27.2 m/s`).toBeLessThanOrEqual(28.2);
      expect(vyAfterHit, `${label} keeps bounceUp`).toBeCloseTo(FLYING_SIDE_KICK.bounceUp, 2);
      expect(r.player.velocity.z, `${label} goes along kick`).toBeLessThan(-25);
    }
  });
});

describe('the kick chain (owner, 2026-12-31)', () => {
  const kicker = () => (r.weapons as unknown as { kicker: { chainLinks: number; canStart: boolean } }).kicker;
  /** Gore that has `man` in the air with his hips at `hips`. */
  const lofted = (man: Dummy, hips: THREE.Vector3): Ctx['gore'] => new Proxy({}, {
    get: (_t, k) => k === 'downed' ? (ch: CharacterInstance) => (ch === man.char ? { standing: false, landed: false, groundY: 0 } : null)
      : k === 'centerOf' ? (ch: CharacterInstance, out: THREE.Vector3) => (ch === man.char ? (out.copy(hips), true) : false)
        : () => undefined,
  }) as unknown as Ctx['gore'];
  const flyAlong = (seconds: number, until: () => boolean) => flyUntil(seconds, until, false);

  it('a landed kick lets F cut its recovery short; a missed one runs its length', () => {
    let f = fresh();
    r.enemies.add(0, -1.6, 1e6);
    press('melee');
    r.run(KICK.impactAt + KICK.hitStop + CHAIN.cancelFrom + 0.04);
    expect(kicker().chainLinks).toBe(1);
    press('melee');
    expect(f.moves).toEqual(['kick', 'kick']);

    f = fresh();
    press('melee');
    r.run(KICK.impactAt + CHAIN.cancelFrom + 0.04);
    expect(kicker().canStart).toBe(false);
    press('melee');
    expect(f.moves).toEqual(['kick']);
  });

  it('an early F is kept, with the keys it was pressed with, and thrown as soon as the kick can be cut', () => {
    const f = fresh();
    r.enemies.add(0, -1.6, 1e6);
    press('melee');
    r.run(KICK.impactAt + KICK.hitStop + 0.02);
    pressWith(['right']);
    expect(f.moves).toEqual(['kick']);
    r.run(CHAIN.cancelFrom + 0.05);
    expect(f.moves).toEqual(['kick', 'roundhouseR']);
  });

  it('different kicks build up damage, the same one again does not, and it is over after the window', () => {
    const f = fresh();
    const man = r.enemies.add(0, -1.6, 1e6);
    const callout = vi.fn();
    (r.ctx.hud as unknown as { callout?: (t: string) => void }).callout = callout;
    const next = (keys: ('left' | 'right')[]) => {
      r.player.velocity.set(0, 0, 0);
      pressWith(keys);
      r.run(0.42);
      r.player.velocity.set(0, 0, 0);
    };
    next([]);
    next([]);
    next(['left']);
    expect(f.moves).toEqual(['kick', 'kick', 'roundhouseL']);
    expect(man.hits.map(h => Math.round(h.amount))).toEqual([
      KICK.damage, Math.round(KICK.damage * (1 + CHAIN.step)), Math.round(ROUNDHOUSE.damage * (1 + CHAIN.step)),
    ]);
    expect(callout).toHaveBeenCalledWith('VERBAL WARNING', 'gold');
    expect(callout).toHaveBeenCalledWith('WRITTEN WARNING', 'gold');
    r.run(CHAIN.window);
    expect(kicker().chainLinks).toBe(0);
    next([]);
    expect(man.hits.at(-1)!.amount).toBe(KICK.damage);
  });

  it('A and D in turn keep a man in the air and never kill him; the same side twice sends him', () => {
    const f = fresh();
    const man = r.enemies.add(0, -1.7, 20);
    r.ctx.gore = lofted(man, new THREE.Vector3(0, 1.8, -1.7));
    openChain();
    const swing = (key: 'left' | 'right') => {
      r.player.velocity.set(0, 0, 0);
      r.player.position.set(0, 0, 0);
      r.player.eye.set(0, 1.6, 0);
      pressWith([key]);
      r.run(0.45);
    };
    for (const key of ['left', 'right', 'left'] as const) swing(key);
    expect(man.hits.map(h => h.source)).toEqual(['kickLift', 'kickLift', 'kickLift']);
    expect(man.alive).toBe(true);
    swing('left');
    expect(f.moves).toHaveLength(4);
    expect(man.hits.at(-1)!.source).toBe('roundhouse');
    expect(man.alive).toBe(false);
  });

  it('outside a chain a roundhouse on a man in the air still sends him', () => {
    fresh();
    const man = r.enemies.add(0, -1.7, 1e6);
    r.ctx.gore = lofted(man, new THREE.Vector3(0, 1.8, -1.7));
    pressWith(['left']);
    r.run(0.4);
    expect(man.hits[0]!.source).toBe('roundhouse');
  });

  it('W is the spinning back kick from the third link on, the side kick before it', () => {
    for (const [links, move] of [[1, 'groundSideKick'], [2, 'spinningBackKick']] as const) {
      const f = fresh();
      r.enemies.add(0, -1.8, 1e6);
      openChain(links);
      pressWith(['forward']);
      expect(f.moves).toEqual([move]);
    }
  });

  it('F at a man thrown out of reach runs him down and dash-kicks him in the air; one on the floor is not chased', () => {
    for (const up of [true, false]) {
      const f = fresh();
      const man = r.enemies.add(0, -1.6, 1e6);
      press('melee');
      r.run(KICK.impactAt + KICK.hitStop + CHAIN.cancelFrom + 0.04);
      const hips = new THREE.Vector3(0, 1.9, -5.5);
      man.position.set(0, 0, -5.5);
      man.center.copy(hips);
      (man as unknown as { downed: boolean }).downed = true;
      if (up) r.ctx.gore = lofted(man, hips);
      const lunges: number[] = [];
      f.p.kickLunge = (x: number, z: number, speed: number) => { lunges.push(speed); r.player.velocity.set(x * speed, 0, z * speed); };
      press('melee');
      if (!up) {
        expect(f.moves.at(-1)).toBe('kick');
        continue;
      }
      expect(lunges[0]).toBe(CHAIN.chase.speed);
      // The legs wait until he is nearly in reach.
      expect(f.moves).toEqual(['kick']);
      flyAlong(0.6, () => man.hits.length > 1);
      expect(f.moves).toEqual(['kick', 'dashKick']);
      expect(man.hits[1]!.source).toBe('kickDash');
      expect(Math.hypot(r.player.position.x - hips.x, r.player.position.z - hips.z)).toBeGreaterThan(0.8);
    }
  });

  it('the flying knee: on its own no slow motion and a plain launch; in a chain the beat, short with a gun and long with the katana', () => {
    for (const [linked, blade, hold] of [[false, false, 0], [true, false, KNEE_QUICK_HOLD_S], [true, true, KNEE_HOLD_S]] as const) {
      const f = fresh();
      const weapons = r.weapons as unknown as { kicker: { kneeBeat: { active: boolean; hold: number; abort(): void }; bladeInHand: () => boolean } };
      weapons.kicker.bladeInHand = () => blade;
      air(0);
      const man = r.enemies.add(0, -1.6, 1e6);
      if (linked) openChain();
      pressWith(['back']);
      expect(f.moves).toEqual(['flyingKnee']);
      flyUntil(0.6, () => man.hits.length > 0, false);
      expect(man.hits[0]!.source).toBe(linked ? 'flyingKnee' : 'kneeSolo');
      expect(weapons.kicker.kneeBeat.active).toBe(linked);
      if (linked) expect(weapons.kicker.kneeBeat.hold).toBe(hold);
      weapons.kicker.kneeBeat.abort();
    }
    expect(kickThrowSpeed('kneeSolo', FLYING_KNEE.force)).toBeLessThan(26);
    expect(kickThrowSpeed('flyingKnee', FLYING_KNEE.force)).toBeGreaterThan(140);
  });
  it('a kick cut short hands its leg to the next without a jump, and a leg it does not use drops away', () => {
    const mat = new THREE.MeshStandardMaterial();
    const legs = new Legs(new Kit(new Proxy({}, { get: () => mat }) as never));
    const boots = [legs.root.children[2]!, legs.root.children[5]!];
    for (const next of ['roundhouseR', 'roundhouseL', 'groundKnee'] as const) {
      legs.kick('kick', KICK.duration);
      legs.update(null, 0, KICK.impactAt);
      legs.hit(1);
      legs.update(null, 0, CHAIN.cancelFrom);
      const at = boots[1]!.position.clone();
      legs.kick(next, timesOf(next).duration);
      legs.update(null, 0, 1 / 240);
      expect(boots[1]!.visible, next).toBe(true);
      expect(boots[1]!.position.distanceTo(at), next).toBeLessThan(0.06);
      legs.update(null, 0, 0.1);
      if (next === 'roundhouseR') expect(boots[1]!.visible).toBe(false);
      legs.cancelKick();
    }
  });
});
