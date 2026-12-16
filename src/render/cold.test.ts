import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import { Renderer } from './Renderer';
import { ViewOccluderBatch } from './viewOccluder';
import { QUALITY } from './quality';

// Use the real prepass and compile code with a recording GL boundary.
function fixture(level = 3, starved = false, parallel = true) {
  const scene = new THREE.Scene(), viewScene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(), viewCamera = new THREE.PerspectiveCamera();
  const occluderCam = new THREE.PerspectiveCamera();
  const compileAsync = vi.fn(async (_root: THREE.Object3D, _cam: THREE.Camera, _target?: THREE.Scene) => {});
  const compile = vi.fn((_root: THREE.Object3D, _cam: THREE.Camera, _target: THREE.Scene) => {});
  const render = vi.fn((_scene: THREE.Scene, _camera: THREE.Camera) => {});
  const depthRange = vi.fn(), info = { render: { frame: 10 } };
  const setRenderTarget = vi.fn();
  const renderer = Object.assign(Object.create(Renderer.prototype), {
    scene, viewScene, camera, viewCamera, occluderCam, occluderBatch: new ViewOccluderBatch(),
    warmedOccluders: new WeakSet(), ensureViewOccTargets() {}, listMode: 'opaque',
    propBatcher: { sync() {} }, patcher: { apply: (m: THREE.Material) => m }, shadows: { async warm() {} },
    sceneTarget: {}, warmPinMats: [], quality: QUALITY[level], dynamicResolution: { starved },
    renderer: { render, compileAsync, compile, extensions: { has: () => parallel }, getRenderTarget: () => null, setRenderTarget, getContext: () => ({ depthRange }), info },
  }) as Renderer;
  const privateRenderer = renderer as unknown as {
    drawViewOccluderDepth(frame: number): void;
    filterList(list: { opaque: { object: THREE.Mesh }[]; transparent: unknown[]; transmissive: unknown[] }): void;
  };
  return { renderer, privateRenderer, scene, viewScene, viewCamera, occluderCam, compileAsync, compile, setRenderTarget, render, info };
}

describe('First impact', () => {
  it.each(['execution', 'stab'])('shares world lighting for %s depth, without admitting other meshes', mode => {
    const { renderer, privateRenderer, occluderCam, compileAsync, render, info } = fixture();
    const body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const other = new THREE.Mesh(new THREE.BoxGeometry());
    const light = new THREE.PointLight();
    light.layers.enable(1);
    const decal = new THREE.Mesh(new THREE.PlaneGeometry());
    decal.layers.set(1);
    let mask = 0;
    compileAsync.mockImplementation(async (_root, camera) => { mask = camera.layers.mask; });
    renderer.warmViewOccluder(body);
    renderer.warmViewOccluder(body);
    expect(compileAsync).toHaveBeenCalledTimes(1);
    expect(occluderCam.layers.mask).toBe(1);
    if (mode === 'execution') renderer.setViewOccluder(body);
    else renderer.setStabOccluder(body);
    render.mockImplementation((_scene, camera) => {
      expect(camera.layers.mask).toBe(mask);
      expect(camera.layers.test(light.layers)).toBe(true);
      expect(camera.layers.test(other.layers)).toBe(false);
      expect(camera.layers.test(body.layers)).toBe(true);
      expect(body.material.colorWrite).toBe(false);
      const list = { opaque: [{ object: decal }, { object: body }], transparent: [{ object: decal }], transmissive: [] };
      privateRenderer.filterList(list);
      expect(list.opaque.map(item => item.object)).toEqual([body]);
      expect(list.transparent).toHaveLength(0);
    });
    privateRenderer.drawViewOccluderDepth(8);
    expect(render).toHaveBeenCalledTimes(1);
    expect(info.render.frame).toBe(10);
    expect(body.material.colorWrite).toBe(true);
    expect(body.layers.mask).toBe(1);
  });

  it('primes only the two matching view variants once, sharing and releasing temporary geometry', async () => {
    const { renderer, scene, viewCamera, viewScene, compile, compileAsync } = fixture();
    const disposed = vi.fn();
    let required = 0;
    compileAsync.mockImplementation(async () => { await Promise.resolve(); required++; });
    compile.mockImplementation((root, camera, target) => {
      expect(required).toBe(2);
      expect(camera).toBe(viewCamera);
      expect(target).toBe(viewScene);
      expect(root.parent?.parent).toBe(scene);
      const mesh = root as THREE.Mesh;
      mesh.geometry.addEventListener('dispose', disposed);
    });
    await renderer.compileScene(true);
    await renderer.compileScene(true);
    const pins = compile.mock.calls.map(c => c[0] as THREE.Mesh);
    expect(pins).toHaveLength(2);
    const [drop, film] = pins;
    expect(drop).toBeInstanceOf(THREE.InstancedMesh);
    expect((drop as THREE.InstancedMesh).instanceColor).toBeTruthy();
    expect(film).not.toBeInstanceOf(THREE.InstancedMesh);
    expect((film.material as THREE.Material).vertexColors).toBe(true);
    expect(drop.geometry).toBe(film.geometry);
    expect(disposed).toHaveBeenCalledTimes(1);
    expect(scene.children).toHaveLength(0);
    expect(viewScene.children).toHaveLength(0);
  });

  it('restores the target and disposes temporary work on failure, then permits retry', async () => {
    const { renderer, scene, compile, setRenderTarget } = fixture();
    const disposed = vi.fn();
    compile.mockImplementationOnce(root => {
      const inst = root as THREE.InstancedMesh;
      inst.geometry.addEventListener('dispose', disposed);
      inst.addEventListener('dispose', disposed);
      throw Error('test link failure');
    });
    await expect(renderer.compileScene(true)).rejects.toThrow('test link failure');
    expect(disposed).toHaveBeenCalledTimes(2);
    expect(scene.children).toHaveLength(0);
    expect(setRenderTarget).toHaveBeenLastCalledWith(null);
    await renderer.compileScene(true);
    expect(compile).toHaveBeenCalledTimes(3);
  });

  it('skips reduced quality, disabled effects, overloaded and synchronous drivers', async () => {
    for (const [level, starved, parallel] of [[0, false, true], [2, true, true], [3, false, false]] as const) {
      const { renderer, compile } = fixture(level, starved, parallel);
      await renderer.compileScene(true);
      expect(compile).not.toHaveBeenCalled();
    }
    for (const [flags, keys] of [[Gore6, ['warm', 'firstPerson']], [DevFlags, ['vmBlood', 'closeSpatter', 'returnSpray', 'warmContacts']]] as const) {
      for (const key of keys) {
        const { renderer, compile } = fixture();
        const old = Reflect.get(flags, key);
        try {
          Reflect.set(flags, key, false);
          await renderer.compileScene(true);
          expect(compile).not.toHaveBeenCalled();
        } finally { Reflect.set(flags, key, old); }
      }
    }
  });
});
