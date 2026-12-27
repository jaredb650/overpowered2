import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import { archetypeById, rigFor } from '../characters/archetypes';
import { readModelHeader } from '../characters/format';
import { HumanoidBone as H } from '../characters/rig';
import type { FireNote, MeleeFx } from '../core/gameplay';
import { heldModel } from '../weapons/heldModel';
import { KICK_RULES } from '../weapons/melee/kickData';
import type { ViewDef } from '../weapons/viewmodels/def';
import { Kit } from '../weapons/viewmodels/kit/kit';
import type { VmMaterials } from '../weapons/viewmodels/kit/materials';
import { buildDef } from '../weapons/viewmodels/models';
import type { LobbyPlayer } from './lobby';
import { DOING, INTERPOLATION_MS, MOVES, type Pose } from './pose';
import { RemotePlayer } from './remote';
import { stubGame } from './world/sharedkit';

const sockets = readModelHeader(readFileSync('public/assets/characters/bailiff.bin')).meta.sockets;
const kit = new Kit({
  hard: new THREE.MeshStandardMaterial(), glass: new THREE.MeshStandardMaterial(), decal: new THREE.MeshStandardMaterial(),
  decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
  glow: (color: number) => new THREE.MeshBasicMaterial({ color }),
} as unknown as VmMaterials);
const vm = { allDefs: {} as Record<string, ViewDef> };
beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
  });
  for (const id of ['smg', 'shotgun', 'sword', 'greatsword', 'shear']) buildDef(kit, id, vm.allDefs);
});
afterAll(() => vi.unstubAllGlobals());

function friend(weapon: string) {
  const { ctx } = stubGame();
  const def = archetypeById('bailiff'), rig = rigFor(def), root = new THREE.Group();
  const bones = rig.bones.map(b => {
    const bone = new THREE.Bone();
    bone.position.fromArray(b.offset);
    return bone;
  });
  rig.bones.forEach((b, i) => (b.parent >= 0 ? bones[b.parent]! : root).add(bones[i]!));
  const anim = new HumanoidAnimator(bones, rig, def, root, new Set(), () => false);
  const char = { root, bones, anim, mesh: new THREE.Mesh(), release: vi.fn() };
  const arm = vi.fn((_, _kit, stance) => anim.setStance(stance));
  Object.assign(ctx, {
    characters: { spawn: () => char, arm, sockets: () => sockets },
    viewmodel: vm, render: { scene: new THREE.Scene() },
  });
  const player = new RemotePlayer(ctx, { name: 'Friend', slot: 1 } as LobbyPlayer);
  const p: Pose = { weapon, seq: 0, move: 'walk', yaw: 0, pitch: 0, position: [0, 0, 0], velocity: [0, 0, 0] };
  let time = 0;
  const tick = (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      time += 1000 / 60;
      player.push({ ...p, seq: ++p.seq }, time);
      player.update(time + INTERPOLATION_MS, 1 / 60);
    }
  };
  const palm = (name: 'handR' | 'handL') => {
    const socket = sockets[name]!;
    return new THREE.Vector3(...socket.pos).applyMatrix4(bones[socket.bone]!.matrixWorld);
  };
  const foot = (left = false) => bones[left ? H.footL : H.footR]!.getWorldPosition(new THREE.Vector3());
  const muzzle = (left = false) => player.muzzle(new THREE.Vector3(), left);
  const models = () => root.children.filter(c => !(c instanceof THREE.Bone));
  tick(30);
  return { player, ctx, bones, p, tick, palm, foot, muzzle, models, arm, char };
}

describe('the co-op Bailiff', () => {
  it.each(['smg', 'shotgun', 'sword', 'greatsword'] as const)('keeps the two %s contacts and the actual muzzle through motion', id => {
    const { player, p, palm, muzzle, tick, models } = friend(id);
    const held = heldModel(vm, id)!;
    expect(held.support).toBeTruthy();
    const root = models()[0]!;
    p.position = [3, 1.2, -7];
    p.yaw = 1.32;
    p.flags = DOING.ads;
    for (const move of ['walk', 'sprint', 'crouch', 'slide', 'airborne', 'wallrunR', 'jet'] as const) {
      p.move = move;
      for (const pitch of [-1.55, -1.1, -0.4, 0, 0.4, 1.1, 1.55]) {
        p.pitch = pitch;
        tick(8);
        expect(root.localToWorld(new THREE.Vector3()).distanceTo(palm('handR'))).toBeLessThan(0.001);
        expect(root.localToWorld(held.support!.clone()).distanceTo(palm('handL')), move + pitch).toBeLessThan(0.002);
        expect(root.localToWorld(held.muzzle.clone()).distanceTo(muzzle())).toBeLessThan(0.001);
        if (id === 'smg' || id === 'shotgun') {
          expect(new THREE.Vector3(0, 0, -1).transformDirection(root.matrixWorld).dot(player.forward)).toBeCloseTo(1, 5);
        }
      }
    }
    player.dispose();
    expect(root.parent).toBeNull();
  });

  it.each(['sword', 'greatsword'] as const)('keeps the support palm on the %s through the cuts', id => {
    const { player, models, p, palm, tick } = friend(id);
    const root = models()[0]!, contact = heldModel(vm, id)!.support!;
    for (const move of ['light1', 'light2', 'light3', 'heavyUp', 'heavyThrust', 'heavyOverhead', 'spin', 'flurry']) {
      player.gesture('heavy', { move, duration: 0.4 });
      for (let frame = 0; frame < 24; frame++) {
        p.pitch = Math.sin(frame / 4) * 0.75;
        tick();
        const distance = root.localToWorld(contact.clone()).distanceTo(palm('handL'));
        expect(distance, move + ' frame ' + frame).toBeLessThan(0.002);
      }
    }
    player.dispose();
  });

  it('raises the sights, recoils and releases the supporting hand only for the reload', () => {
    const { player, tick, p, palm, muzzle } = friend('smg');
    const hip = muzzle().y;
    p.flags = DOING.ads;
    tick(18);
    const aim = muzzle().y;
    expect(aim - hip).toBeGreaterThan(0.10);
    player.gesture('shoot');
    tick();
    expect(muzzle().y - aim).toBeGreaterThan(0.025);
    tick(30);
    const grip = palm('handL');
    player.watcher.reload('smg', 1, true, 0, false);
    tick(16);
    expect(palm('handL').y).toBeLessThan(grip.y - 0.3);
    tick(48);
    expect(palm('handL').distanceTo(grip)).toBeLessThan(0.05);
    player.dispose();
  });

  it('updates the exact kit on mod changes, alternates hands and cleans up on a missing weapon', () => {
    const { player, ctx, tick, p, muzzle, models, arm } = friend('shear');
    const first = models()[0]!, bare = muzzle();
    p.mods = ['shearLong', 'shearCan'];
    tick();
    expect(first.parent).toBeNull();
    expect(muzzle().z).toBeLessThan(bare.z - 0.12);
    p.mods = [...p.mods];
    tick();
    expect(arm).toHaveBeenCalledTimes(2);
    p.weapon = 'smg-ak';
    p.mods = ['smgAkimbo'];
    tick();
    expect(models()).toHaveLength(2);
    const right = muzzle(), left = muzzle(true);
    expect(right.x - left.x).toBeGreaterThan(0.34);
    ctx.fx.shellCasing = vi.fn();
    player.watcher.fire('smg', player.eye, player.forward, { kind: 'gun', left: true, barrel: 0, rays: 1, seed: 0 } as FireNote);
    const shot = vi.mocked(ctx.combat.fireRay).mock.calls.at(-1)![2];
    expect(shot.tracerFrom?.distanceTo(left)).toBeLessThan(0.001);
    tick();
    expect(muzzle(true).distanceTo(left)).toBeGreaterThan(0.05);
    expect(muzzle().distanceTo(right)).toBeLessThan(0.02);
    p.weapon = 'unknown';
    tick();
    expect(models()).toHaveLength(0);
    expect(arm.mock.lastCall![1]).toEqual([{ model: 'smg', socket: 'handR' }]);
    player.dispose();
  });

  it('follows the actual left jab, right cross, hooks and uppercut from swing notes', () => {
    const { player, tick, palm } = friend('fists');
    function punch(move: string) {
      const note = { kind: 'swing', swing: { move, duration: 0.4, heavy: move !== 'light1', sound: '', pitch: 1, energy: false } } as FireNote;
      player.watcher.fire('fists', new THREE.Vector3(), new THREE.Vector3(0, 0, -1), note);
      tick(5);
      const load = palm('handR');
      tick(5);
      const left = palm('handL'), right = palm('handR');
      tick(18);
      return { load, left, right };
    }
    const jab = punch('light1'), cross = punch('heavyUp');
    expect(jab.left.z).toBeLessThan(jab.right.z - 0.26);
    expect(cross.right.z).toBeLessThan(cross.left.z - 0.24);
    expect(punch('heavyLeft').left.z).toBeLessThan(-0.5);
    expect(punch('heavyRight').load.x).toBeGreaterThan(cross.load.x + 0.1);
    expect(punch('heavyThrust').load.y).toBeLessThan(cross.load.y - 0.2);
    player.dispose();
  });

  it('changes the blade path with guard, cut direction, chop and thrust', () => {
    const { player, p, tick, muzzle } = friend('sword');
    const idle = muzzle();
    p.flags = DOING.guard;
    tick(16);
    expect(muzzle().distanceTo(idle)).toBeGreaterThan(0.5);
    p.flags = 0;
    tick(16);
    function hit(move: string) {
      player.gesture('swing', { move, duration: 0.5 });
      tick(13);
      const tip = muzzle();
      tick(20);
      return tip;
    }
    expect(hit('light2').x - hit('light1').x).toBeGreaterThan(0.8);
    expect(hit('heavyOverhead').y).toBeLessThan(hit('heavyUp').y - 0.6);
    expect(hit('stab1').z).toBeLessThan(idle.z - 0.26);
    player.dispose();
  });

  it('strikes with the boot, slides feet first, tucks in the air and hides kit while hanging or down', () => {
    const { player, tick, foot, p, bones, models } = friend('smg');
    player.watcher.meleeFx({ kind: 'kick', look: 'kick', a: new THREE.Vector3(), b: new THREE.Vector3(), x: 10, y: 2 } as MeleeFx);
    tick(6);
    expect(foot().z).toBeLessThan(-0.7);
    expect(foot().y).toBeGreaterThan(0.92);
    tick(24);
    expect(foot().y).toBeLessThan(0.18);
    p.move = 'slide';
    tick(25);
    expect(bones[H.hips]!.position.y).toBeLessThan(0.36);
    expect(foot().z).toBeLessThan(foot(true).z - 0.35);
    p.move = 'airborne';
    p.velocity = [0, 6, 0];
    tick(22);
    expect(foot(true).y).toBeGreaterThan(0.45);
    p.velocity = [0, -7, 0];
    tick(10);
    expect(foot(true).y).toBeLessThan(0.3);
    for (const move of MOVES) {
      p.move = move;
      tick(12);
      expect(models()[0]!.visible).toBe(!['revive', 'downed', 'hang', 'pipe', 'mantle', 'roll'].includes(move));
    }
    // A landing roll: the hips go right over, low, with the boots off the floor and never through it, and he stands up out of it.
    p.velocity = [0, 0, 14];
    p.move = 'roll';
    const up = new THREE.Vector3();
    let over = 1, low = 9;
    for (let i = 0; i < 28; i++) {
      tick();
      over = Math.min(over, up.set(0, 1, 0).applyQuaternion(bones[H.hips]!.quaternion).y);
      if (i > 5) low = Math.min(low, foot().y, foot(true).y);
    }
    expect(over).toBeLessThan(-0.9);
    expect(low).toBeGreaterThan(-0.02);
    p.move = 'sprint';
    tick(24);
    expect(up.set(0, 1, 0).applyQuaternion(bones[H.hips]!.quaternion).y).toBeGreaterThan(0.9);
    expect(bones[H.hips]!.position.y).toBeGreaterThan(0.7);
    for (const move of Object.keys(KICK_RULES.corpse.throws)) {
      player.gesture('kick', { move });
      tick(7);
      expect(bones.every(b => b.matrixWorld.elements.every(Number.isFinite))).toBe(true);
    }
    player.dispose();
  });
});
