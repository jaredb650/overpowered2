import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { S2C_SNAPSHOT, S2C_WEAPON_KIT } from '../net/pvpWire';
import type { ViewDef } from '../weapons/viewmodels/def';
import { Kit } from '../weapons/viewmodels/kit/kit';
import type { VmMaterials } from '../weapons/viewmodels/kit/materials';
import { buildDef } from '../weapons/viewmodels/models';
import { RemotePlayerManager } from './hitboxes';
import { RemoteKits } from './remoteKit';
import { PVP_PLAYER_FLAG as F, type PvpPlayerSnapshot } from './types';

const rig = { allDefs: {} as Record<string, ViewDef> };
const hard = new THREE.MeshStandardMaterial();
const kit = new Kit({
  hard, glass: hard, decal: hard, decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
  glow(color: number) {
    const m = new THREE.MeshBasicMaterial({ color });
    m.userData.base = m.color.clone();
    return m;
  },
} as unknown as VmMaterials);

let manager: RemotePlayerManager;
function setup(viewmodel?: unknown) {
  const onShot = vi.fn();
  manager = new RemotePlayerManager(new THREE.Scene(), { viewmodel, onShot });
  let tick = 0;
  const camera = new THREE.Vector3();
  const s: PvpPlayerSnapshot = { slot: 1, team: 1, flags: F.alive, pos: [0, 0, 0], vel: [0, 0, 0], yaw: 0,
    pitch: 0, hp: 150, armor: 0, weaponId: 'smg', vehicleSlot: -1, vehicleSeat: 0 };
  function frame(patch: Partial<PvpPlayerSnapshot> = {}, dt = 1 / 60) {
    Object.assign(s, patch);
    tick++;
    manager.applySnapshot({ op: S2C_SNAPSHOT, tick, timeMs: tick * 50, ackSeq: 0, players: [s], vehicles: [] });
    manager.update(dt, camera, tick * 50 + 100);
    return manager.get(1)!;
  }
  const mesh = (part: string) => manager.root.getObjectByName('pvp-' + part) as THREE.InstancedMesh;
  function point(part: string, i = 0): THREE.Vector3 {
    const matrix = new THREE.Matrix4();
    mesh(part + '-1').getMatrixAt(i, matrix);
    return new THREE.Vector3().setFromMatrixPosition(matrix);
  }
  return { frame, camera, mesh, point, onShot };
}
afterEach(() => {
  vi.unstubAllGlobals();
  manager.dispose();
});

describe('remote player animation', () => {
  it('draws the sampled weapon on the same frame as its flags and drops stale firing', () => {
    const { frame, onShot } = setup();
    const p = frame({ weaponId: 'greatsword', flags: F.alive | F.firing });
    frame({ weaponId: 'smg', flags: F.alive });
    manager.update(0, null, 155);
    expect(p.weaponId).toBe('greatsword');
    expect(onShot).not.toHaveBeenCalled();
    frame({ flags: F.alive | F.firing });
    expect(onShot).toHaveBeenCalledOnce();
    manager.update(0.3, null, 900);
    expect(onShot).toHaveBeenCalledOnce();
    expect(manager.lights.every(l => !l.intensity)).toBe(true);
  });

  it('lowers the old gun into a buffered swap before raising its replacement', () => {
    const { frame, mesh } = setup();
    const p = frame();
    frame({ weaponId: 'judge' });
    manager.update(0.2, null, 170);
    expect(p.weaponId).toBe('smg');
    expect(p.motion.draw).toBeGreaterThan(0.9);
    expect(mesh('weapon-rifle').count).toBe(1);
    manager.update(0.01, null, 180);
    expect(p.weaponId).toBe('judge');
    expect(mesh('weapon-rifle').count).toBe(0);
    expect(mesh('weapon-pistol').count).toBe(1);
    expect(p.motion.draw).toBeGreaterThan(0.8);
    frame({}, 0.6);
    expect(p.motion.draw).toBe(0);
  });

  it('reaches for each shell until a tube reload ends', () => {
    const { frame, point } = setup();
    frame({ flags: F.alive | F.reloading, weaponId: 'shotgun' }, 0.16);
    const port = point('glove');
    frame({}, 0.11);
    const shell = point('glove');
    frame({}, 0.17);
    expect(point('glove').distanceTo(port)).toBeLessThan(0.03);
    expect(port.distanceTo(shell)).toBeGreaterThan(0.15);
    frame({ flags: F.alive }, 0.4);
    expect(point('glove').z).toBeLessThan(port.z - 0.09);
  });

  it('plays a miss once per new sequence, including wrap, and never fires a gun for a kick', () => {
    const { frame, onShot, point } = setup();
    const p = frame({ meleeKind: 'kick', meleeSeq: 255, flags: F.alive | F.firing });
    const standing = point('boot', 1);
    frame({}, 0.12);
    expect(point('boot', 1).z).toBeLessThan(standing.z - 0.75);
    expect(point('boot', 1).y).toBeGreaterThan(0.9);
    expect(onShot).not.toHaveBeenCalled();
    frame({ flags: F.alive }, 0.3);
    frame();
    expect(p.motion.action).toBeNull();
    frame({ meleeSeq: 0 });
    expect(p.motion.action).toBe('kick');
    expect(p.motion.variant).toBe(2);
    expect(manager.lights.every(l => !l.intensity)).toBe(true);
  });

  it('alternates fists, guards, and never draws the fallback blade for fists', () => {
    const { frame, point, mesh, onShot } = setup();
    frame({ weaponId: 'fists', flags: F.alive | F.blocking });
    const high = point('glove');
    frame({ flags: F.alive | F.firing, meleeKind: 'light', meleeSeq: 1 });
    frame({}, 0.095);
    expect(point('glove').z).toBeLessThan(point('glove', 1).z - 0.33);
    frame({ meleeSeq: 2 });
    frame({}, 0.095);
    expect(point('glove', 1).z).toBeLessThan(point('glove').z - 0.33);
    frame({}, 0.25);
    expect(point('glove').y).toBeLessThan(high.y);
    expect(mesh('weapon-blade').count).toBe(0);
    expect(onShot).not.toHaveBeenCalled();
  });

  it('plants feet along the local travel axis, tucks in the air, absorbs landing and extends into a slide', () => {
    const { frame, point } = setup();
    const p = frame({ yaw: Math.PI / 2, vel: [0, 0, -7] }, 0);
    expect(p.motion.lateral).toBeCloseTo(1);
    expect(p.motion.forward).toBeCloseTo(0);
    const first = point('boot').z;
    frame({}, 0.18);
    expect(point('boot').z).toBeGreaterThan(first + 0.2);
    frame({ flags: F.alive | F.airborne, vel: [0, 8, 0] }, 0.16);
    expect(point('boot').y).toBeGreaterThan(0.35);
    frame({ vel: [0, -9, 0] }, 0.15);
    frame({ flags: F.alive, vel: [0, 0, 0] }, 0.05);
    const landed = point('pelvis').y;
    frame({}, 0.29);
    expect(point('pelvis').y - landed).toBeGreaterThan(0.06);
    frame({ flags: F.alive | F.slide, yaw: 0 }, 0.23);
    expect(point('boot').z).toBeLessThan(-0.77);
    expect(point('helmet').y).toBeLessThan(0.7);
  });

  it('tracks both real grip sockets through aim, recoil, reload and fitted weapon changes', () => {
    const { frame, point, camera, mesh, onShot } = setup(rig);
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({}) }) });
    buildDef(kit, 'smg', rig.allDefs);
    const p = frame({ pos: [1, 0, -4], yaw: 0.52 });
    function contact() {
      const held = p.held!;
      const matrix = held.root.matrix;
      expect(point('glove', 1).distanceTo(new THREE.Vector3().setFromMatrixPosition(matrix))).toBeLessThan(0.001);
      expect(point('glove').distanceTo(held.support!.clone().applyMatrix4(matrix))).toBeLessThan(0.001);
      expect(p.muzzlePoint.distanceTo(held.muzzle.clone().applyMatrix4(matrix))).toBeLessThan(0.001);
    }
    contact();
    const initial = p.held!;
    const hip = point('glove', 1);
    frame({ flags: F.alive | F.ads }, 0.2);
    expect(point('glove', 1).y).toBeGreaterThan(hip.y + 0.16);
    frame({ flags: F.alive | F.ads | F.firing, pitch: 0.25 });
    contact();
    expect(onShot).toHaveBeenCalledOnce();
    expect(manager.lights[0].position.distanceTo(p.muzzlePoint)).toBeLessThan(0.001);
    frame({ flags: F.alive | F.reloading | F.firing, pitch: 0 }, 0.34);
    expect(point('glove').y).toBeLessThan(point('glove', 1).y - 0.14);
    expect(onShot).toHaveBeenCalledOnce();
    frame({ flags: F.alive }, 0.48);
    contact();
    expect(p.held).toBe(initial);
    new RemoteKits().receive({ op: S2C_WEAPON_KIT, slot: 1, guns: [{ weapon: 'smg', mods: ['suppressor'] }] }, manager);
    frame();
    contact();
    expect(initial.root.parent).toBeNull();
    expect(p.held!.muzzle.z).toBeLessThan(initial.muzzle.z);
    for (const pitch of [-1.4, -0.85, 0.85, 1.4]) {
      frame({ pitch, flags: F.alive | F.ads | F.slide });
      contact();
    }
    const fitted = p.held!;
    camera.z = 80;
    frame();
    expect(fitted.root.parent).toBeNull();
    expect(mesh('weapon-rifle').count).toBe(1);
    camera.z = 0;
    frame();
    const back = p.held!;
    expect(mesh('weapon-rifle').count).toBe(0);
    frame({ weaponId: 'fists' });
    expect(back.root.parent).toBeNull();
    expect(p.held).toBeNull();
    expect(p.motion.draw).toBeGreaterThan(0.5);
  });

  it('fires alternating akimbo barrels, keeps both palms attached and releases both models at distance', () => {
    const { frame, point, camera, mesh, onShot } = setup(rig);
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({}) }) });
    buildDef(kit, 'smg', rig.allDefs);
    const p = frame();
    const kits = new RemoteKits();
    kits.receive({ op: S2C_WEAPON_KIT, slot: 1, guns: [{ weapon: 'smg', mods: ['smgAkimbo'] }] }, manager);
    frame({ flags: F.alive | F.firing });
    const right = p.held!, left = p.heldLeft!;
    expect(left.root.parent).toBe(manager.root);
    expect(p.muzzlePoint.distanceTo(right.muzzle.clone().applyMatrix4(right.root.matrix))).toBeLessThan(0.001);
    frame({}, 0.08);
    expect(onShot).toHaveBeenCalledTimes(2);
    expect(p.muzzlePoint.distanceTo(left.muzzle.clone().applyMatrix4(left.root.matrix))).toBeLessThan(0.001);
    for (const pitch of [-1.3, 0.1, 1.3]) {
      frame({ pitch, flags: F.alive | F.reloading });
      expect(point('glove').distanceTo(point('glove', 1))).toBeGreaterThan(0.34);
      expect(point('glove').distanceTo(new THREE.Vector3().setFromMatrixPosition(left.root.matrix))).toBeLessThan(0.001);
      expect(point('glove', 1).distanceTo(new THREE.Vector3().setFromMatrixPosition(right.root.matrix))).toBeLessThan(0.001);
    }
    camera.z = 60;
    frame();
    expect(left.root.parent).toBeNull();
    expect(right.root.parent).toBeNull();
    expect(mesh('weapon-rifle').count).toBe(2);
    kits.receive({ op: S2C_WEAPON_KIT, slot: 1, guns: [] }, manager);
    camera.z = 0;
    frame();
    expect(p.heldLeft).toBeNull();
    expect(p.held).toBeTruthy();
  });

  it.each(['sword', 'greatsword', 'shovel'] as const)('keeps both hands on the %s through swing and guard', weaponId => {
    const { frame, point, onShot } = setup(rig);
    buildDef(kit, weaponId, rig.allDefs);
    const p = frame({ weaponId, flags: F.alive | F.blocking });
    const held = p.held!;
    const rest = p.muzzlePoint.clone();
    let reach = 0;
    for (const meleeKind of ['light', 'heavy', 'lunge'] as const) {
      frame({ meleeKind, meleeSeq: p.motion.variant + 1, flags: F.alive | F.firing });
      for (let i = 0; i < 50; i++) {
        frame();
        reach = Math.max(reach, rest.distanceTo(p.muzzlePoint));
        expect(point('glove', 1).distanceTo(new THREE.Vector3().setFromMatrixPosition(held.root.matrix))).toBeLessThan(0.001);
        expect(point('glove').distanceTo(held.support!.clone().applyMatrix4(held.root.matrix))).toBeLessThan(0.001);
      }
    }
    expect(reach).toBeGreaterThan(1);
    expect(onShot).not.toHaveBeenCalled();
    manager.remove(1);
    expect(held.root.parent).toBeNull();
  });
});
