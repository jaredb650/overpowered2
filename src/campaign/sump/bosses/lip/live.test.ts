import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidAnimator } from '../../../../characters/animation/HumanoidAnimator';
import { HumanoidBone as B } from '../../../../characters/rig';
import type { DamageInfo } from '../../../../core/contracts';
import { Enemy } from '../../../../enemies/Enemy';
import { ENEMIES } from '../../../../enemies/data';
import { PlayerSense, type AiWorld } from '../../../../enemies/aiWorld';
import { Juggernaut } from '../../../../enemies/bosses';
import { TestDummy } from '../../../../gore/testDummy';
import { mountLipBoss } from './live';
import { DRILL, DRILL_TIME, RAM_TIME } from './moves';

const noop = () => {};
function duel() {
  const e = new Enemy();
  e.id = 'juggernaut';
  e.def = ENEMIES.juggernaut;
  e.isBoss = e.hasLos = e.alive = true;
  e.health = e.maxHealth = e.def.hp;
  e.armor = 1000;
  e.attacks = e.def.attacks;
  const def = archetypeById(e.id);
  e.char = new TestDummy(rigFor(def));
  const p = new PlayerSense();
  p.position.z = 18;
  const takeDamage = vi.fn(), raycast = vi.fn((): unknown => null);
  const warnings = {
    zone: vi.fn(), lane: vi.fn(() => 2), releaseLane: vi.fn(), acquireLaser: () => 3, releaseLaser: vi.fn(),
    aimLaser: vi.fn(), glint: vi.fn(),
  };
  const w = {
    ctx: {
      time: { playerDt: 0.02 }, camera: { addTrauma: noop }, audio: { play: noop },
      fx: { sparks: noop, smoke: noop, ring: noop }, render: { decals: { add: noop }, post: { chromatic: noop } },
      player: { takeDamage, launch: noop, vaulting: true },
      physics: { radialImpulse: noop, raycast },
      world: { nav: { groundHeight: () => 0, flowDirection: () => true, linkAhead: noop, nearest: () => false } },
    },
    player: p, now: 0, director: { clearLine: () => true }, enemies: { alive: [e] }, telegraphs: warnings,
  } as unknown as AiWorld;
  const handle = mountLipBoss(w.ctx, e);
  const boss = e.boss!;
  function run(seconds: number) {
    for (let t = 0; t < seconds - 1e-8; t += 0.02) {
      const dt = Math.min(0.02, seconds - t);
      w.now += dt;
      boss.drive?.(e, w, dt);
      e.center.copy(e.position).y += 2;
      handle.update(dt);
    }
  }
  function brace() {
    p.grounded = false;
    run(4.5);
    expect(warnings.lane).toHaveBeenCalledOnce();
    p.grounded = true;
  }
  const damage = (n: number) => boss.filter(e, w, n, {} as DamageInfo, 'chest');
  return { handle, boss, w, e, p, warnings, takeDamage, raycast, run, brace, damage };
}

describe('The Lip survivor', () => {
  it('marks three successive impacts before striking and never retargets a sidestep', () => {
    const { run, p, warnings, takeDamage } = duel();
    run(2.05);
    expect(warnings.zone.mock.calls.map(([at]) => at.z)).toEqual([6, 12, 18]);
    expect(warnings.zone.mock.calls.map(([, , delay]) => delay)).toEqual([DRILL_TIME, DRILL_TIME + 0.26, DRILL_TIME + 0.52]);
    run(1.3);
    expect(takeDamage).not.toHaveBeenCalled();
    p.position.x = 4;
    run(0.5);
    expect(takeDamage).not.toHaveBeenCalled();
  });

  it('hurts grounded feet at the last ring, then drops each ram victim only once', () => {
    const { run, warnings, takeDamage, damage } = duel();
    run(3.55);
    expect(takeDamage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ amount: 24 }));
    run(2.8);
    expect(warnings.lane).toHaveBeenCalledWith(expect.anything(), 0, 25.1, 3.7, RAM_TIME, expect.anything());
    expect(takeDamage).toHaveBeenCalledTimes(2);
    expect(takeDamage.mock.lastCall![0].amount).toBe(32);
    run(0.5);
    expect(damage(50)).toBe(50);
  });

  it('lets a jump beat the drills and a dodge beat the fixed rush, leaving 1.75 s to punish', () => {
    const { brace, run, p, e, takeDamage, damage, warnings } = duel();
    brace();
    p.position.x = 5;
    run(2.25);
    expect(takeDamage).not.toHaveBeenCalled();
    expect(e.position.x).toBeCloseTo(0);
    expect(e.position.z).toBeCloseTo(23, 1);
    expect(warnings.releaseLaser).toHaveBeenCalledWith(3);
    expect(damage(50)).toBe(80);
    expect(damage(5000)).toBeCloseTo(e.maxHealth * 0.05);
    run(1.83);
    expect(damage(50)).toBe(50);
  });

  it('jams at cover before contact and vents for longer than a miss', () => {
    const { brace, raycast, run, takeDamage, damage, e } = duel();
    brace();
    raycast.mockReturnValue({ point: new THREE.Vector3(0, 1, 1) });
    run(3.1);
    expect(takeDamage).not.toHaveBeenCalled();
    expect(e.position.z).toBe(0);
    expect(damage(50)).toBe(80);
    run(0.65);
    expect(damage(50)).toBe(50);
  });

  it('keeps the armor stages, shortens the chain for a missing bit and returns legless finishers to the brain', () => {
    const { boss, w, e, p, warnings, run } = duel();
    expect(boss).toBeInstanceOf(Juggernaut);
    e.armor = 300;
    boss.onPlateLost!(e, w);
    expect(boss.phase).toBe(2);
    e.maim.offArm = false;
    e.maim.arms = 1;
    p.grounded = false;
    run(2.1);
    expect(warnings.zone).toHaveBeenCalledTimes(3);
    expect(e.char.bones[B.foreArmL]!.children.at(-1)!.visible).toBe(false);
    e.maim.legs = 0;
    run(0.1);
    expect(boss.drive).toBeUndefined();
    expect(e.attacks.map(a => a.name)).toEqual(['pummel']);
  });

  it('cancels the chain if the last bit is shot off during the hoist', () => {
    const { run, e, takeDamage, damage } = duel();
    run(2.4);
    e.maim.arms = 0;
    e.maim.offArm = e.maim.gunArm = false;
    run(1.25);
    expect(takeDamage).not.toHaveBeenCalled();
    expect(damage(50)).toBe(80);
  });

  it('keeps execution deaths intact and cancels the armed rush', () => {
    const { boss, w, brace, e, warnings } = duel();
    brace();
    boss.onDeath(e, w, { source: 'execute_deadWeight' } as DamageInfo);
    expect(boss.holdDeathPose).toBe(true);
    expect(warnings.releaseLaser).toHaveBeenCalledExactlyOnceWith(3);
    expect(warnings.releaseLane).toHaveBeenCalledExactlyOnceWith(2);
  });

  it('releases pending warnings and detaches the kit exactly once when the section clears', () => {
    const { handle, brace, e, warnings } = duel();
    brace();
    const bone = e.char.bones[B.foreArmR]!;
    const count = bone.children.length;
    handle.dispose();
    handle.dispose();
    expect(warnings.releaseLane).toHaveBeenCalledExactlyOnceWith(2);
    expect(warnings.releaseLaser).toHaveBeenCalledExactlyOnceWith(3);
    expect(bone.children.length).toBe(count - 1);
  });

  it('hoists the real Juggernaut wrists above the helmet, then plants both bits at road level', () => {
    const { e } = duel();
    const { bones, rig, root } = e.char;
    const anim = new HumanoidAnimator(bones, rig, archetypeById(e.id), root, new Set(), () => false);
    anim.playMove(DRILL);
    const at = (b: number) => bones[b]!.getWorldPosition(new THREE.Vector3());
    for (let i = 0; i < 69; i++) anim.update(0.01, 0);
    expect(at(B.handL).y).toBeGreaterThan(at(B.head).y);
    for (let i = 69; i < 96; i++) anim.update(0.01, 0);
    for (const forearm of [B.foreArmL, B.foreArmR]) {
      const socket = bones[forearm]!.children.at(-1)!;
      const tip = socket.localToWorld(new THREE.Vector3(0, 0.9, 0));
      expect(Math.abs(tip.y)).toBeLessThan(0.1);
      expect(tip.z).toBeGreaterThan(0.9);
    }
  });
});
