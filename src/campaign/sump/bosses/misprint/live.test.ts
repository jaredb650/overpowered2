import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { misprintRig, MisprintBone as B } from '../../../../characters/rig';
import type { CharacterInstance, Ctx, PlayerDamage } from '../../../../core/contracts';
import { noop } from '../../../../core/stubs';
import { EnemyManager } from '../../../../enemies/EnemyManager';
import { makeCtx } from '../../../../sandbox/harness';
import { MisprintBossController } from './controller';
import { mountMisprint } from './live';

function encounter(intro = false, directorStarted = false) {
  const rig = misprintRig('misprint');
  const root = new THREE.Group();
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach(({ parent, offset }, i) => {
    bones[i]!.position.fromArray(offset);
    (parent < 0 ? root : bones[parent]!).add(bones[i]!);
  });
  const severed = new Set<string>();
  const restoreLimb = vi.fn(() => severed.clear());
  const char = {
    root, bones, rig, severed, restoreLimb, archetype: 'misprint', anim: noop('anim'),
    isFractured: () => false, setLod: vi.fn(), setBloodiness: vi.fn(), hitFlash: vi.fn(), release: vi.fn(), setFrost: vi.fn(),
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop),
  } as unknown as CharacterInstance;
  const takeDamage = vi.fn((_hit: PlayerDamage) => {});
  const player = {
    position: new THREE.Vector3(0, 0, 5.8), eye: new THREE.Vector3(0, 1.6, 5.8),
    forward: new THREE.Vector3(0, 0, -1), velocity: new THREE.Vector3(), grounded: true,
    alive: true, speed: 0, takeDamage, launch: vi.fn(),
  };
  const slice = vi.fn();
  const ctx = makeCtx({
    player: player as unknown as Ctx['player'],
    characters: { spawn: () => char } as unknown as Ctx['characters'],
    audio: { play: vi.fn(), playOneOf: vi.fn(), startLoop: () => null } as unknown as Ctx['audio'],
    gore: {
      wound: () => false, owns: () => false, downed: () => null, handedBack: () => null,
      sever: (_c: unknown, region: string) => {
        severed.add(region);
        return { regions: [region], stump: new THREE.Vector3() };
      }, slice, alight: vi.fn(), burnOn: vi.fn(),
    } as unknown as Ctx['gore'],
  });
  Object.assign(ctx, { progression: { isActive: () => false }, combat: noop('combat') });
  const manager = new EnemyManager(ctx);
  const zone = vi.fn(), lane = vi.fn(() => 0);
  Object.assign(manager, { telegraphs: { zone, lane, releaseLane: vi.fn(), glint: vi.fn(), update: vi.fn() } });
  ctx.enemies = manager;
  const enemy = manager.spawn('misprint', new THREE.Vector3(0, 0, 3))!;
  const onSignal = vi.fn(), onRestoreLimb = vi.fn(), onMoveEnd = vi.fn();
  const boss = new MisprintBossController({
    startInCombat: !intro, hooks: { onSignal, onRestoreLimb, onMoveEnd },
    config: { repairCooldown: 999, feedCooldown: 999, tetherCooldown: 999 },
  });
  if (directorStarted) boss.startEncounter();
  const live = mountMisprint(ctx, enemy, boss);
  const advance = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      ctx.time.tick(1 / 60);
      manager.update();
      boss.update(ctx.time.dt, player.position);
      live.update(ctx.time.dt);
    }
  };
  const shoot = (amount: number) => manager.applyDamage(enemy, {
    amount, type: 'bullet', source: 'smg', force: 1, region: 'chest', bone: B.chest,
    point: enemy.center.clone(), dir: new THREE.Vector3(0, 0, -1),
  });
  return { play: vi.mocked(ctx.audio.play), boss, char, enemy, manager, advance, shoot, zone, lane, player, takeDamage, slice, onSignal,
    onMoveEnd, onRestoreLimb, restoreLimb, live };
}

describe('Misprint in EnemyManager', () => {
  it.each([false, true])('voices the drop once and ignores immune hits (director started = %s)', directorStarted => {
    const { play, shoot, advance } = encounter(true, directorStarted);
    advance(0.5);
    shoot(150);
    const calls = () => play.mock.calls.map(([id]) => id);
    expect(calls().filter(id => id === 'sump_misprint_wake')).toHaveLength(1);
    expect(calls()).not.toContain('sump_misprint_hurt');
    advance(2.8);
    shoot(150);
    expect(calls()).toContain('sump_misprint_hurt');
  });

  it('plays the cable warning before launch, then the split on its death mark', () => {
    const { advance, boss, manager, play, player } = encounter();
    player.position.set(-10, 0, 3);
    const cues = () => play.mock.calls.map(([id]) => id);
    advance(0.05);
    expect(boss.triggerTetherSling()).toBe(true);
    advance(0.8);
    expect(cues()).toContain('sump_misprint_sling');
    expect(cues()).not.toContain('sump_misprint_fly');
    advance(0.2);
    expect(cues()).toContain('sump_misprint_fly');
    manager.killAll('test');
    advance(1);
    expect(cues()).toContain('sump_misprint_die');
    expect(cues()).not.toContain('boss_death');
    expect(cues()).not.toContain('sump_misprint_split');
    advance(2);
    expect(cues().filter(id => id === 'sump_misprint_split')).toHaveLength(1);
  });

  it('holds the intro, all three HP locks and missed-shutter healing, then splits and signals once', () => {
    const { boss, char, enemy, manager, advance, shoot, slice, onSignal, onMoveEnd, live } = encounter(true);
    advance(1);
    expect(char.root.position.y).toBeGreaterThan(2);
    shoot(5000);
    expect(enemy.health).toBe(boss.maxHp);
    advance(2.2);
    expect(char.root.position.y).toBe(0);
    shoot(5000);
    const first = boss.getOpenWinch()!;
    boss.damageWinch(first, 250);
    advance(10.2);
    expect(enemy.health).toBe(3400);
    expect(boss.getWinch(first).hp).toBe(450);
    expect(onMoveEnd.mock.calls.filter(([name]) => name === 'collapse')).toHaveLength(1);
    advance(1.8);
    for (const floor of [3000, 1800, 600]) {
      shoot(5000);
      enemy.health = 1; // even external damage cannot bypass the controller on the next hit
      shoot(5000);
      expect(enemy.health).toBe(floor);
      expect(enemy.alive).toBe(true);
      boss.damageWinch(boss.getOpenWinch()!, 700);
      shoot(5000);
      expect(enemy.health).toBe(floor);
      advance(1.75);
    }
    shoot(5000);
    expect(boss.phase).toBe('dying');
    expect(manager.bossDying).toBe(true);
    advance(2);
    expect(onSignal).not.toHaveBeenCalled();
    expect(slice).not.toHaveBeenCalled();
    advance(2);
    expect(onSignal).toHaveBeenCalledExactlyOnceWith('sump:misprint_down');
    expect(slice).toHaveBeenCalledOnce();
    expect(manager.bossDying).toBe(false);
    live.dispose();
  });

  it('completes even when a forced kill bypasses damage during a shutter window', () => {
    const { boss, manager, shoot, advance, onSignal, slice } = encounter();
    shoot(5000);
    expect(boss.phase).toBe('collapsed');
    manager.killAll('test');
    advance(4);
    expect(boss.isDead).toBe(true);
    expect(boss.getOpenWinch()).toBeNull();
    expect(boss.survivingWinchCount).toBe(0);
    expect(onSignal).toHaveBeenCalledExactlyOnceWith('sump:misprint_down');
    expect(slice).toHaveBeenCalledOnce();
  });

  it('animates a warned swing, lets a player dodge, and hits a player who stays', () => {
    const { advance, player, takeDamage, char, zone, boss } = encounter();
    advance(1.18);
    expect(zone).toHaveBeenCalledOnce();
    expect(boss.currentMove).toBe('fist_drag_swing');
    expect(char.bones[B.upperArmR]!.rotation.x).toBeGreaterThan(0.5);
    expect(takeDamage).not.toHaveBeenCalled();
    player.position.z += 6;
    advance(0.6);
    expect(takeDamage).not.toHaveBeenCalled();
    player.position.z -= 6;
    advance(2.2);
    expect(takeDamage.mock.calls[0]?.[0]).toMatchObject({ source: 'misprint', type: 'crush' });
    expect(player.launch).toHaveBeenCalled();
  });

  it('sweeps the warned lane once, including when the character crosses several metres in a step', () => {
    const { advance, boss, player, takeDamage, lane, live } = encounter();
    player.position.set(-10, 0, 3);
    advance(0.05);
    expect(boss.triggerTetherSling()).toBe(true);
    expect(lane).toHaveBeenCalledOnce();
    advance(0.8);
    expect(takeDamage).not.toHaveBeenCalled();
    boss.update(0.62, player.position);
    live.update(0.62);
    advance(1);
    expect(takeDamage).toHaveBeenCalledOnce();
    expect(takeDamage.mock.calls[0]![0].amount).toBe(45);
  });

  it.each([false, true])('checks echo grab again on release (dash away = %s)', escape => {
    const { boss, advance, takeDamage, player } = encounter();
    for (let i = 0; i < 60 && !boss.holdingTarget; i++) advance(0.1);
    expect(boss.holdingTarget).toBe(true);
    takeDamage.mockClear();
    if (escape) player.position.x += 5;
    advance(1);
    expect(takeDamage).toHaveBeenCalledTimes(escape ? 0 : 1);
    if (!escape) expect(takeDamage.mock.calls[0]![0].amount).toBe(36);
  });

  it('withdraws its own periodic FEED drops and leaves the mission squads alone', () => {
    const { boss, advance, manager, enemy, shoot } = encounter();
    advance(0.05);
    const spawn = vi.spyOn(manager, 'spawn');
    const ids = [22, 23, 24];
    const drops = ids.map(uid => ({ id: 'clone_haywire', uid } as typeof enemy));
    spawn.mockImplementation(() => drops[spawn.mock.calls.length - 1]!);
    expect(boss.triggerFeedCall()).toBe(true);
    advance(1.25);
    const spawned = spawn.mock.calls.length;
    expect(spawned).toBeGreaterThanOrEqual(2);
    const squad = { uid: 25, id: 'clone_haywire' } as typeof enemy;
    manager.alive.push(squad, ...drops.slice(0, spawned));
    const withdraw = vi.spyOn(manager, 'withdraw').mockImplementation(() => {});
    for (let i = 0; i < 3; i++) {
      shoot(5000);
      boss.damageWinch(boss.getOpenWinch()!, 700);
      boss.update(1.7, new THREE.Vector3(0, 0, 8));
    }
    shoot(5000);
    expect(withdraw).toHaveBeenCalledTimes(spawned);
    expect(withdraw).not.toHaveBeenCalledWith(squad);
  });

  it('mirrors repair healing, restores missing pools and preserves director hooks', () => {
    const { advance, boss, shoot, enemy, manager, restoreLimb, onRestoreLimb } = encounter();
    advance(0.05);
    shoot(300);
    manager.model.sever(enemy, 'armR', {
      amount: 1, type: 'slash', source: 'katana', force: 1, point: enemy.center, dir: new THREE.Vector3(0, 0, 1),
    }, null);
    expect(enemy.limbHp.has('armR')).toBe(false);
    expect(boss.triggerRepairStitch()).toBe(true);
    advance(3.7);
    expect(enemy.health).toBe(4000);
    expect(restoreLimb).toHaveBeenCalledWith(B.upperArmR);
    expect(onRestoreLimb).toHaveBeenCalledOnce();
    expect(enemy.limbHp.get('armR')).toBeGreaterThan(0);
    expect(enemy.maim.gunArm).toBe(true);
  });
});
