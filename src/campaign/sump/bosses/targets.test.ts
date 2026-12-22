import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, WorldObjects } from '../../../core/contracts';
import { Physics } from '../../../physics/Physics';
import type { MisprintWinch } from '../../../world/kit/tallowKit';
import { MisprintBossController } from './misprint/controller';
import { RemainderBossController, type ArmSide } from './remainder/controller';
import { createRemainderModel } from './remainder/model';
import { SumpTargets } from './targets';

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

async function rig(kettle: boolean) {
  const physics = await Physics.create();
  const oldHit = vi.fn(() => false);
  const oldBlast = vi.fn();
  const objects = { colliderHitHandler: oldHit, blastHandler: oldBlast } as unknown as WorldObjects;
  const ctx = { physics, world: { objects }, render: {} } as unknown as Ctx;
  const targets = new SumpTargets(ctx, kettle);
  function shot(from: THREE.Vector3, aim: THREE.Vector3, amount: number) {
    const hit = physics.raycast(from, aim.clone().sub(from).normalize(), 90);
    return !!hit?.collider && objects.colliderHitHandler!(hit.collider, amount, 'harrow');
  }
  return { physics, targets, objects, shot, oldHit, oldBlast };
}

describe('Sump weapon colliders', () => {
  it('tracks the live shutter, respects occlusion and leaves no collider or hook behind on retry', async () => {
    const { physics, targets, objects, oldHit, oldBlast, shot } = await rig(false);
    const boss = new MisprintBossController();
    boss.startEncounter();
    boss.update(3.3);
    const weakspot = new THREE.Object3D();
    weakspot.position.set(0, 7, -16);
    const winch = { weakspot } as MisprintWinch;
    const kind = boss.findNearestSurvivingWinch()!;
    function sync() {
      targets.syncWinches(boss, { [kind]: winch });
      physics.step(1 / 60);
    }
    sync();
    const eye = v(0, 1.6, 0);
    expect(shot(eye, weakspot.position, 6000)).toBe(true);
    expect(boss.survivingWinchCount).toBe(3);
    boss.damageBody(boss.maxHp * 2);
    expect(boss.getOpenWinch()).toBe(kind);
    sync();
    const wall = physics.addStaticBox(v(0, 4, -8), v(2, 6, 0.4), null, 'metal');
    physics.step(1 / 60);
    expect(shot(eye, weakspot.position, 6000)).toBe(false);
    objects.blastHandler!(eye, 30, 6000, 'rocket');
    expect(boss.survivingWinchCount).toBe(3);
    expect(oldHit).toHaveBeenCalledOnce();
    expect(oldBlast).toHaveBeenCalledOnce();
    physics.world.removeCollider(wall, false);
    weakspot.position.x = 6;
    sync();
    expect(shot(eye, v(0, 7, -16), 6000)).toBe(false);
    expect(shot(eye, weakspot.position, 6000)).toBe(true);
    expect(boss.survivingWinchCount).toBe(2);
    targets.dispose();
    expect(objects.colliderHitHandler).toBe(oldHit);
    expect(objects.blastHandler).toBe(oldBlast);
    expect(physics.world.colliders.len()).toBe(0);
    physics.world.free();
  });

  it('cuts the animated arms with world rays and cannot multiply a blast across adjacent links', async () => {
    const { physics, targets, objects, shot } = await rig(true);
    const model = createRemainderModel();
    const boss = new RemainderBossController({ animSink: model });
    boss.wake();
    function step(seconds: number) {
      for (let i = 0; i < Math.round(seconds * 30); i++) {
        boss.update(1 / 30);
        model.update(1 / 30);
      }
      targets.syncKettle(boss, model, []);
      physics.step(1 / 60);
    }
    step(4.2);
    for (const idx of [0, 1, 2] as const) {
      for (let i = 0; i < 24 && boss.getIntakeView(idx).state !== 'gaping'; i++) step(0.5);
      expect(boss.getIntakeView(idx).state).toBe('gaping');
      const p = model.socketWorld('maw' + (idx + 1), v())!;
      const eye = p.clone().setY(0).normalize().multiplyScalar(18).setY(1.6);
      expect(shot(eye, p, 5000)).toBe(true);
      expect(boss.getIntakeView(idx).health).toBe(0);
      step(0.1);
    }
    step(3.5);
    expect(boss.getPhase()).toBe('arrears');
    const knot = (side: ArmSide) => model.socketWorld('arm' + side + '_04', v())!;
    const before = boss.getArmView('L').health;
    objects.blastHandler!(knot('L'), 6, 300, 'rocket');
    expect(boss.getArmView('L').health).toBe(before - 300);
    for (const side of ['L', 'R'] as const) {
      const p = knot(side);
      expect(shot(p.clone().setY(0).normalize().multiplyScalar(24).setY(1.6), p, 1100)).toBe(true);
      step(0.3);
    }
    expect(boss.getPhase()).toBe('open_lid');
    for (const i of [0, 1] as const) {
      const p = boss.getBrakeView(i).position;
      expect(shot(p.clone().setY(0).normalize().multiplyScalar(31).setY(13), p, 800)).toBe(true);
    }
    step(4.2);
    expect(boss.isBoreAirstrikeUnlocked()).toBe(true);
    expect(shot(v(0, 13.6, 30), model.socketWorld('core', v())!, 4000)).toBe(true);
    expect(boss.getPhase()).toBe('dead');
    targets.dispose();
    model.dispose();
    expect(physics.world.colliders.len()).toBe(0);
    physics.world.free();
  });
});
