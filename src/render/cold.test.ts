import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import { Renderer } from './Renderer';
import { MaterialPatcher, type PatcherUniforms } from './materials/patch';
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
    renderer: { render, compileAsync, compile, extensions: { has: () => parallel }, getRenderTarget: () => null, setRenderTarget, getContext: () => ({ depthRange, isContextLost: () => false }), info },
  }) as Renderer;
  const privateRenderer = renderer as unknown as {
    drawViewOccluderDepth(frame: number): void;
    filterList(list: { opaque: { object: THREE.Mesh }[]; transparent: unknown[]; transmissive: unknown[] }): void;
  };
  return { renderer, privateRenderer, scene, viewScene, viewCamera, occluderCam, compileAsync, compile, setRenderTarget, render, info };
}

function openWorld(level = 3, starved = false, parallel = true) {
  const f = fixture(level, starved, parallel);
  const patcher = new MaterialPatcher({} as PatcherUniforms);
  const weapons = { current: 'smg' };
  const campaign: { warmup?: object } = {};
  Object.assign(f.renderer, {
    ctx: { render: f.renderer, weapons, campaign }, patcher, materials: { patch: patcher.apply.bind(patcher) },
  });
  return { ...f, weapons, campaign };
}

describe('First menu frame', () => {
  it('warms the remaining world frames and waits for the cabin to finish on the GPU', async () => {
    const { renderer } = fixture();
    const sync = {};
    const gl = {
      isContextLost: () => false, SYNC_GPU_COMMANDS_COMPLETE: 1, TIMEOUT_EXPIRED: 2,
      fenceSync: vi.fn(() => sync), flush: vi.fn(), deleteSync: vi.fn(),
      clientWaitSync: vi.fn().mockReturnValueOnce(2).mockReturnValue(3),
    };
    const render = vi.fn();
    Object.assign(renderer, { frames: 1, render, backdrop: {}, renderer: { getContext: () => gl } });
    const ready = renderer.drawInitialBackdrop();
    expect(render).toHaveBeenCalledTimes(3);
    expect(gl.fenceSync).toHaveBeenCalledAfter(render);
    expect(gl.flush).toHaveBeenCalledOnce();
    expect(gl.clientWaitSync).toHaveBeenCalledWith(sync, 0, 0);
    expect(gl.deleteSync).not.toHaveBeenCalled();
    await ready;
    expect(gl.deleteSync).toHaveBeenCalledWith(sync);
  });
});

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

  it('prepares just the instanced view drop once on Low', async () => {
    const { renderer, viewCamera, viewScene, compile } = fixture(0);
    await renderer.compileScene(true);
    await renderer.compileScene(true);
    expect(compile).toHaveBeenCalledTimes(1);
    const [drop, camera, target] = compile.mock.calls[0]!;
    expect(camera).toBe(viewCamera);
    expect(target).toBe(viewScene);
    expect(drop).toBeInstanceOf(THREE.InstancedMesh);
    expect((drop as THREE.InstancedMesh).instanceColor).toBeTruthy();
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

  it.each([0, 3])('at quality %i submits both wet plates, then the three split programs only on sword focus', async level => {
    const { renderer, weapons, scene, compile, compileAsync, setRenderTarget, render } = openWorld(level);
    const bootCalls = level === 0 ? 2 : 3; // No first-person film on Low.
    let loose: THREE.Mesh | undefined;
    const released = vi.fn();
    let required = 0;
    compileAsync.mockImplementation(async () => { await Promise.resolve(); required++; });
    compile.mockImplementation((root, camera, target) => {
      if (target !== scene) return;
      expect(camera).toBe(renderer.camera);
      expect(root.parent).toBeNull();
      if (!loose) {
        expect(required).toBe(2);
        const batch = root as THREE.InstancedMesh;
        expect(batch).toBeInstanceOf(THREE.InstancedMesh);
        expect(batch.instanceColor).toBeNull();
        const plate = batch.material as THREE.MeshStandardMaterial;
        expect(plate.customProgramCacheKey()).toBe('op2::op2-gear-blood');
        expect(plate.side).toBe(THREE.DoubleSide);
        expect(plate.vertexColors).toBe(true);
        expect(plate.userData.gear.tex.image.width).toBe(1);
        loose = batch.children[0] as THREE.Mesh;
        expect(loose.material).toBe(plate);
        expect(loose.geometry).toBe(batch.geometry);
        expect(loose.geometry.hasAttribute('normal')).toBe(true);
        batch.addEventListener('dispose', released);
        batch.geometry.addEventListener('dispose', released);
      } else {
        expect(root).toBe(loose);
        const [gash, lining, strand] = loose.material as THREE.Material[];
        expect(gash).toMatchObject({ clearcoat: 1, side: THREE.DoubleSide, vertexColors: true });
        expect(lining).toMatchObject({ type: 'MeshStandardMaterial', side: THREE.BackSide });
        expect(strand).toMatchObject({ clearcoat: 1, side: THREE.FrontSide, vertexColors: false });
      }
    });
    await renderer.compileScene(true);
    await renderer.compileScene(true);
    expect(loose).toBeDefined();
    expect(released).toHaveBeenCalledTimes(2);
    expect(compile).toHaveBeenCalledTimes(bootCalls);
    expect(scene.children).toHaveLength(0);
    const root = new THREE.Group();
    renderer.warmViewOccluder(root);
    weapons.current = 'sword';
    Object.assign(renderer.dynamicResolution, { starved: true });
    renderer.warmViewOccluder(root);
    expect(compile).toHaveBeenCalledTimes(bootCalls);
    Object.assign(renderer.dynamicResolution, { starved: false });
    Object.assign(renderer, { quality: QUALITY[0] });
    renderer.warmViewOccluder(root);
    expect(compile).toHaveBeenCalledTimes(bootCalls + 1);
    Object.assign(renderer, { quality: QUALITY[3] });
    renderer.warmViewOccluder(root);
    renderer.warmViewOccluder(new THREE.Group());
    expect(compile).toHaveBeenCalledTimes(bootCalls + 1);
    expect(setRenderTarget).toHaveBeenLastCalledWith(null);
    expect(render).not.toHaveBeenCalled();
  });

  it.each([0, 3])('at quality %i retains every required permutation and the random stream before and after boot', async level => {
    const sample = async (enabled: boolean) => {
      const { renderer, scene, compileAsync, compile } = openWorld(level);
      const previous = Gore6.gearWarm;
      Gore6.gearWarm = enabled;
      const random = vi.spyOn(Math, 'random');
      const variants: string[] = [];
      let atSubmit = 0;
      compileAsync.mockImplementation(async root => {
        if (root !== scene) return;
        atSubmit = random.mock.calls.length;
        root.traverse(o => {
          if (!(o instanceof THREE.Mesh)) return;
          const mode = o instanceof THREE.SkinnedMesh ? 'skin' : o instanceof THREE.InstancedMesh ? (o.instanceColor ? 'coloured' : 'batch') : 'plain';
          for (const m of [o.material].flat()) {
            variants.push([mode, m.type, m.side, m.transparent, m.vertexColors, m.flatShading, !!m.map, !!m.bumpMap,
              !!m.roughnessMap, m.clearcoat, m.customProgramCacheKey()].join('|'));
          }
        });
      });
      try {
        await renderer.compileScene(true);
        expect(atSubmit).toBeGreaterThan(0);
        expect(compile.mock.calls.filter(c => c[2] === scene)).toHaveLength(enabled ? 1 : 0);
        return { atSubmit, after: random.mock.calls.length, variants: variants.sort() };
      } finally {
        random.mockRestore();
        Gore6.gearWarm = previous;
      }
    };
    expect(await sample(true)).toEqual(await sample(false));
  });

  it('leaves campaign plate preparation, overloaded and synchronous drivers alone', async () => {
    for (const [level, starved, parallel, cast] of [[0, true, true, false], [0, false, false, false],
      [0, false, true, true], [3, true, true, false],
      [2, false, false, false], [3, false, true, true]] as const) {
      const { renderer, scene, weapons, campaign, compile } = openWorld(level, starved, parallel);
      if (cast) campaign.warmup = { characters: new Set(['trooper']) };
      weapons.current = 'sword';
      await renderer.compileScene(true);
      renderer.warmViewOccluder(new THREE.Group());
      expect(compile.mock.calls.filter(c => c[2] === scene)).toHaveLength(0);
    }
  });

  it('does not prepare equipment when contact preparation is disabled', async () => {
    const { renderer, weapons, compile } = openWorld();
    const previous = DevFlags.warmContacts;
    try {
      DevFlags.warmContacts = false;
      await renderer.compileScene(true);
      weapons.current = 'sword';
      renderer.warmViewOccluder(new THREE.Group());
      expect(compile).not.toHaveBeenCalled();
    } finally { DevFlags.warmContacts = previous; }
  });

  it('skips first-person links for disabled effects, overloaded and synchronous drivers', async () => {
    for (const [level, starved, parallel] of [[0, true, true], [0, false, false], [2, true, true], [3, false, false]] as const) {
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
