import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ModId, WeaponId } from '../core/gameplay';
import { WEAPONS } from './data';
import { heldModel } from './heldModel';
import type { ViewDef } from './viewmodels/def';
import { Kit } from './viewmodels/kit/kit';
import type { VmMaterials } from './viewmodels/kit/materials';
import { buildDef } from './viewmodels/models';
import { restScreens } from './viewmodels/rest';

const ids = (Object.keys(WEAPONS) as WeaponId[]).filter(id => id !== 'fists');
const rig = { allDefs: {} as Record<string, ViewDef> };
let kit: Kit;
const hard = new THREE.MeshStandardMaterial();
const clean = new THREE.MeshStandardMaterial();
hard.userData.clean = clean;
clean.name = 'vm-hard';
const glass = new THREE.MeshStandardMaterial();
const sightGlass = new THREE.MeshStandardMaterial();
sightGlass.userData.held = glass;
const localScope = { value: new THREE.Vector4(0, 0, 0.3, 0.5) };
clean.onBeforeCompile = shader => { shader.uniforms.uScope = localScope; };

function solid(root: THREE.Object3D): THREE.Mesh {
  return (root.children as THREE.Mesh[]).find(m => (m.material as THREE.Material).name === clean.name)!;
}

beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
    }),
  });
  kit = new Kit({
    hard, clean, glass, sightGlass, decal: new THREE.MeshStandardMaterial(),
    decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow(color: number, intensity: number) {
      const m = new THREE.MeshBasicMaterial({ color });
      m.color.multiplyScalar(intensity);
      m.userData.base = m.color.clone();
      return m;
    },
  } as unknown as VmMaterials);
  for (const id of ids) buildDef(kit, id, rig.allDefs);
}, 30000);

afterAll(() => vi.unstubAllGlobals());

describe('held world weapons', () => {
  it('allows unarmed or unavailable rigs', () => {
    expect(heldModel(rig, 'fists')).toBeNull();
    expect(heldModel(undefined, 'smg')).toBeNull();
    expect(heldModel({ allDefs: {} }, 'smg')).toBeNull();
  });

  it.each(ids)('%s points down local -Z from the right palm and follows aim', id => {
    const def = rig.allDefs[id]!;
    const { root, muzzle, support } = heldModel(rig, id)!;
    const meshes = root.children as THREE.Mesh[];
    const box = new THREE.Box3().setFromObject(root, true);
    expect(meshes.length).toBeLessThanOrEqual(6);
    expect(solid(root).geometry.getAttribute('aAlb')).toBeDefined();
    expect(meshes.every(m => m.frustumCulled && m.material !== hard)).toBe(true);
    expect(box.distanceToPoint(new THREE.Vector3())).toBeLessThan(0.015);
    expect(muzzle.z).toBeLessThan(-0.1);
    expect(!!support).toBe(!!def.left);
    if (support) expect(box.distanceToPoint(support)).toBeLessThan(0.04);

    // Check against the authored bind, independently of the adapter and its merged geometry.
    const sockets = def.model.sockets;
    const contact = (name: string) => sockets[name]!.localToWorld(new THREE.Vector3(0, -0.027, -0.062));
    const palm = contact(def.right!.socket);
    const tip = WEAPONS[id].mode === 'melee' ? sockets.tip ?? sockets.muzzle! : sockets.muzzle!;
    const expected = tip.getWorldPosition(new THREE.Vector3()).sub(palm);
    expect(muzzle.distanceTo(expected)).toBeLessThan(0.0001);
    if (support) {
      const left = contact(def.left!.socket);
      if (id === 'satchel') {
        // The detonator is tilted in the off hand, independently of the pack.
        const pivot = def.model.parts.clacker!.position;
        left.sub(pivot).applyEuler(new THREE.Euler(0.14, 0.24, 0)).add(pivot);
      }
      expect(support.distanceTo(left.sub(palm))).toBeLessThan(0.0001);
    }

    const at = new THREE.Vector3(3, 2, -4);
    const aim = new THREE.Vector3(0.8, 0.45, 0.7).normalize();
    root.position.copy(at);
    root.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), aim);
    const end = root.localToWorld(muzzle.clone());
    expect(end.distanceTo(expected.applyQuaternion(root.quaternion).add(at))).toBeLessThan(0.0001);
    expect(end.distanceTo(at.clone().addScaledVector(aim, -muzzle.z))).toBeLessThan(0.25);
  });

  it('does not cut a hole through remote weapons when the local player aims through an optic', () => {
    const mat = solid(heldModel(rig, 'shear')!.root).material as THREE.Material;
    const shader = { uniforms: {} } as THREE.WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.uniforms.uScope!.value.z).toBe(0);
    expect(localScope.value.z).toBe(0.3);
  });

  it('dresses every individual mod without losing its muzzle or loading invisible layers', () => {
    for (const id of ids) {
      const def = rig.allDefs[id]!;
      for (const mod of Object.keys(def.mods ?? {}) as ModId[]) {
        const held = heldModel(rig, id, [mod])!;
        expect(held.muzzle.z, mod).toBeLessThan(-0.1);
        expect(held.root.children.length, mod).toBeLessThanOrEqual(7);
      }
    }
  });

  it('tracks actual moved suppressor, foregrip, pump and alternate chassis sockets', () => {
    const shear = heldModel(rig, 'shear', ['shearLong', 'shearCan'])!;
    expect(shear.muzzle.distanceTo(new THREE.Vector3(-0.018, 0.102, -0.892))).toBeLessThan(1e-6);
    expect(new THREE.Box3().setFromObject(shear.root, true).min.z).toBeCloseTo(-0.888, 2);
    const launcher = heldModel(rig, 'gimlet', ['gimletGl', 'gimletLong', 'gimletCan'])!;
    expect(launcher.muzzle.z).toBeCloseTo(-0.884);
    expect(launcher.support!.distanceTo(new THREE.Vector3(-0.023, 0.013, -0.385))).toBeLessThan(1e-6);
    expect(heldModel(rig, 'quiver', ['quiverSam'])!.support!.z).toBeCloseTo(-0.32);
    expect(heldModel(rig, 'shotgun')!.support!.z).toBeCloseTo(-0.407);
    const awl = heldModel(rig, 'awl', ['awl50', 'awlBarrel'])!;
    expect(awl.muzzle.distanceTo(new THREE.Vector3(-0.02, 0.106, -1.121))).toBeLessThan(1e-6);
  });

  it('follows changing hand binds and leaves a free hand for an akimbo twin', () => {
    expect(heldModel(rig, 'tacker')!.support).toBeNull();
    expect(heldModel(rig, 'tacker', ['tackerStock'])!.support!.z).toBeLessThan(-0.1);
    expect(heldModel(rig, 'sprig', ['sprigSear'])!.support).toBeNull();
    expect(heldModel(rig, 'rivet', ['rivetShield'])!.support!.x).toBeLessThan(-0.1);
    expect(heldModel(rig, 'smg', ['smgAkimbo'])!.support).toBeNull();
  });

  it('leaves the live pose, sockets, lights and shared screens alone', () => {
    const def = buildDef(kit, 'quiver')!;
    const live = { allDefs: { quiver: def } };
    const { root, parts, sockets, glows } = def.model;
    root.visible = false;
    root.position.setScalar(20);
    parts.round0!.position.y = 7;
    sockets.muzzle!.position.x = 8;
    for (const g of Object.values(glows)) g.color.setRGB(8, 9, 10);
    const screens = restScreens();
    const held = heldModel(live, 'quiver', ['quiverSix'])!;
    expect(Math.abs(held.muzzle.x)).toBeLessThan(0.2);
    expect(new THREE.Box3().setFromObject(held.root, true).max.y).toBeLessThan(1);
    expect(root.visible).toBe(false);
    expect(parts.round0!.position.y).toBe(7);
    expect(sockets.muzzle!.position.x).toBe(8);
    expect(Object.values(glows).every(g => g.color.equals(new THREE.Color(8, 9, 10)))).toBe(true);
    expect(restScreens()).toBe(screens);
  });

  it('shares one fit across independent roots and retires evicted buffers only after the last detach', () => {
    const a = heldModel(rig, 'shear', ['shearShort', 'shearCan'])!;
    const b = heldModel(rig, 'shear', ['shearCan', 'shearShort', 'shearCan'])!;
    expect(a.root).not.toBe(b.root);
    expect(a.muzzle).not.toBe(b.muzzle);
    expect(a.support).not.toBe(b.support);
    expect(solid(a.root).geometry).toBe(solid(b.root).geometry);
    const disposed = vi.fn();
    solid(a.root).geometry.addEventListener('dispose', disposed);
    new THREE.Group().add(a.root, b.root);
    for (const id of ids.slice(0, 12)) heldModel(rig, id);
    a.root.removeFromParent();
    expect(disposed).not.toHaveBeenCalled();
    b.root.removeFromParent();
    expect(disposed).toHaveBeenCalledTimes(1);
  });
});
