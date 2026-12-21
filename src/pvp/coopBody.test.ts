import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import { archetypeById, rigFor } from '../characters/archetypes';
import { readModelHeader } from '../characters/format';
import type { CharacterLibrary } from '../core/contracts';
import { S2C_SNAPSHOT } from '../net/pvpWire';
import { heldModel } from '../weapons/heldModel';
import type { ViewDef } from '../weapons/viewmodels/def';
import { Kit } from '../weapons/viewmodels/kit/kit';
import type { VmMaterials } from '../weapons/viewmodels/kit/materials';
import { buildDef } from '../weapons/viewmodels/models';
import { RemotePlayerManager } from './hitboxes';
import { PVP_PLAYER_FLAG as F, type PvpPlayerSnapshot } from './types';

const sockets = readModelHeader(readFileSync('public/assets/characters/bailiff.bin')).meta.sockets;
afterEach(() => vi.unstubAllGlobals());

function setup(bot: boolean) {
  const scene = new THREE.Scene(), root = new THREE.Group();
  const def = archetypeById('bailiff'), rig = rigFor(def);
  const bones = rig.bones.map(b => {
    const bone = new THREE.Bone();
    bone.position.fromArray(b.offset);
    return bone;
  });
  rig.bones.forEach((b, i) => (b.parent >= 0 ? bones[b.parent]! : root).add(bones[i]!));
  const anim = new HumanoidAnimator(bones, rig, def, root, new Set(), () => false);
  const original = new THREE.MeshStandardMaterial();
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), original);
  root.add(mesh);
  const char = { root, mesh, bones, anim, rig, archetype: def.id, setLod: vi.fn(), release: vi.fn(() => root.removeFromParent()) };
  const spawn = vi.fn(() => char);
  const characters = {
    spawn, sockets: () => sockets,
    arm: (_char: unknown, _kit: unknown, stance: typeof def.stance) => anim.setStance(stance),
  } as unknown as CharacterLibrary;

  vi.stubGlobal('document', {
    createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
  });
  const hard = new THREE.MeshStandardMaterial();
  const kit = new Kit({
    hard, glass: hard, decal: hard, decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow: (color: number) => new THREE.MeshBasicMaterial({ color }),
  } as unknown as VmMaterials);
  const viewmodel = { allDefs: {} as Record<string, ViewDef> };
  for (const id of ['smg', 'shotgun']) buildDef(kit, id, viewmodel.allDefs);
  const manager = new RemotePlayerManager(scene, { characters, viewmodel, createCanvas: () => null });
  const camera = new THREE.Vector3();
  const s: PvpPlayerSnapshot = {
    slot: 1, team: 1, flags: F.alive | (bot ? F.bot : 0), pos: [0, 0, -4], vel: [0, 0, 0],
    yaw: 0.52, pitch: 0.2, hp: 150, armor: 0, weaponId: 'smg', vehicleSlot: -1, vehicleSeat: 0,
  };
  let tick = 0;
  function frame() {
    manager.applySnapshot({ op: S2C_SNAPSHOT, tick: ++tick, timeMs: tick * 50, ackSeq: 0, players: [s], vehicles: [] });
    manager.update(0.05, camera, tick * 50 + 100);
    scene.updateMatrixWorld(true);
  }
  function palm(hand: 'handR' | 'handL') {
    const socket = sockets[hand]!;
    return new THREE.Vector3(...socket.pos).applyMatrix4(bones[socket.bone]!.matrixWorld);
  }
  function checkBody(id: 'smg' | 'shotgun') {
    for (let i = 0; i < 20; i++) frame();
    expect(spawn).toHaveBeenCalledExactlyOnceWith('bailiff', 'player');
    expect(char.release).not.toHaveBeenCalled();
    expect(root.parent).toBeTruthy();
    const visible = new Set<THREE.Object3D>();
    scene.traverseVisible(o => visible.add(o));
    expect(visible.has(mesh)).toBe(true);
    expect(manager.root.getObjectByName('pvp-torso-' + s.team)).toBeUndefined();
    const models = root.children.filter(c => c !== mesh && !(c instanceof THREE.Bone));
    expect(models).toHaveLength(1);
    const weapon = models[0]!, held = heldModel(viewmodel, id)!;
    expect(visible.has(weapon)).toBe(true);
    expect(weapon.getWorldPosition(new THREE.Vector3()).distanceTo(palm('handR'))).toBeLessThan(0.001);
    expect(weapon.localToWorld(held.support!.clone()).distanceTo(palm('handL'))).toBeLessThan(0.002);
    const muzzle = manager.get(s.slot)!.muzzle(new THREE.Vector3());
    expect(weapon.localToWorld(held.muzzle.clone()).distanceTo(muzzle)).toBeLessThan(0.001);
    return weapon;
  }
  return { manager, s, camera, char, original, frame, checkBody, spawn };
}

// Include shader-based tints as well as the standard material colour.
function colors(material: THREE.MeshStandardMaterial) {
  const shader = { uniforms: {} as Record<string, THREE.IUniform>, fragmentShader: '#include <common>\ndiffuseColor.rgb = sAlb;' };
  material.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  return [material.color, ...Object.values(shader.uniforms).map(u => u.value)]
    .filter(c => c instanceof THREE.Color).map(c => c.getHex());
}

it.each([false, true])('keeps the armed Bailiff at 80 m and releases it on exit (bot=%s)', bot => {
  const { manager, s, camera, char, original, frame, checkBody, spawn } = setup(bot);
  try {
    const smg = checkBody('smg');
    const first = colors(char.mesh.material);
    s.team = 2;
    frame();
    expect(colors(char.mesh.material)).not.toEqual(first);
    camera.z = 76;
    frame();
    expect(char.root.parent).toBe(manager.root);
    expect(char.mesh.visible).toBe(true);
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(smg.parent).toBeNull();
    expect((manager.root.getObjectByName('pvp-weapon-rifle') as THREE.InstancedMesh).count).toBe(1);
    camera.z = 0;
    const close = checkBody('smg');
    s.weaponId = 'shotgun';
    frame();
    const drawn = manager.get(s.slot)!.held!.root;
    const lowered = drawn.position.y;
    const shotgun = checkBody('shotgun');
    expect(shotgun).toBe(drawn);
    expect(shotgun.position.y - lowered).toBeGreaterThan(0.1);
    expect(close.parent).toBeNull();
    if (bot) {
      s.flags &= ~F.alive;
      frame();
    } else manager.remove(s.slot);
    expect(char.release).toHaveBeenCalledOnce();
    expect(char.mesh.material).toBe(original);
    expect(shotgun.parent).toBeNull();
  } finally {
    manager.dispose();
  }
  expect(char.release).toHaveBeenCalledOnce();
});

it('releases the body in a vehicle, restores it on exit and hides the local slot', () => {
  const { manager, s, char, frame, checkBody, spawn } = setup(false);
  try {
    const smg = checkBody('smg');
    s.vehicleSlot = 0;
    frame();
    expect(char.root.parent).toBeNull();
    expect(smg.parent).toBeNull();
    s.vehicleSlot = -1;
    frame();
    expect(spawn).toHaveBeenCalledTimes(2);
    expect(char.root.parent).toBe(manager.root);
    manager.setLocal(s.slot, s.team, false);
    frame();
    expect(char.root.parent).toBeNull();
    expect(char.release).toHaveBeenCalledTimes(2);
  } finally {
    manager.dispose();
  }
});
