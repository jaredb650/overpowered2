import * as THREE from 'three';
import type { AlreadyInShade } from './culling';
import { shareAcrossMeshes } from './drawList';
import type { EngineUniforms } from './engine';

/** Drawn into the static shadow map and nowhere else. */
export const SHADOW_ONLY_LAYER = 9;
const LIGHT_DEPTH = 900;
const DYNAMIC_HALF = 34;

const _center = new THREE.Vector3();
const _target = new THREE.Vector3();
const _bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
const _light = new THREE.Vector3();
const INVALIDATE_COLOR = [0x8ce0 /* COLOR_ATTACHMENT0 */];

function makeMap(size: number): THREE.WebGLRenderTarget {
  const depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedShortType);
  depthTexture.format = THREE.DepthFormat;
  depthTexture.compareFunction = THREE.LessEqualCompare;
  depthTexture.magFilter = depthTexture.minFilter = THREE.LinearFilter;
  // three always attaches a colour buffer, so it may as well be the smallest one there is.
  return new THREE.WebGLRenderTarget(size, size, {
    format: THREE.RedFormat, type: THREE.UnsignedByteType, depthTexture, depthBuffer: true,
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false,
  });
}

export type ShadowPassKind = 'static' | 'dynamic';

/**
 * Moon shadows in two layers. The whole map is rendered once into a big static map and never again.
 * Every frame, only things that move are drawn into a small map that follows the player, and shaders
 * take the darker of the two. World geometry therefore costs nothing per frame.
 */
export class MoonShadows {
  private staticMap: THREE.WebGLRenderTarget | null = null;
  private dynamicMap: THREE.WebGLRenderTarget | null = null;
  private readonly staticCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, LIGHT_DEPTH);
  private readonly dynamicCamera = new THREE.OrthographicCamera(-DYNAMIC_HALF, DYNAMIC_HALF, DYNAMIC_HALF, -DYNAMIC_HALF, 1, LIGHT_DEPTH);
  /** What every caster is drawn with. The renderer puts it on them as it filters them (`Renderer.filterList`). */
  readonly depthMaterial = shareAcrossMeshes(new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 }));
  private bounds = new THREE.Box3(new THREE.Vector3(-170, -10, -170), new THREE.Vector3(170, 60, 170));
  private staticDirty = false;

  constructor(private readonly engine: EngineUniforms, private readonly shade?: AlreadyInShade) {
    this.staticCamera.layers.enable(SHADOW_ONLY_LAYER);
  }

  /** Static shadow map as a comparison sampler, for the fog march. */
  get staticTexture(): THREE.DepthTexture | null {
    return this.staticMap?.depthTexture ?? null;
  }

  setSizes(staticSize: number, dynamicSize: number): void {
    if (this.staticMap?.width !== staticSize) {
      this.staticMap?.dispose();
      this.staticMap = makeMap(staticSize);
      this.staticDirty = true;
    }
    if ((this.dynamicMap?.width ?? 0) !== dynamicSize) {
      this.dynamicMap?.dispose();
      this.dynamicMap = dynamicSize > 0 ? makeMap(dynamicSize) : null;
    }
    this.engine.opShadowS.value = this.staticMap!.depthTexture;
    this.engine.opShadowD.value = this.dynamicMap?.depthTexture ?? null;
  }

  setBounds(bounds: THREE.Box3): void {
    this.bounds.copy(bounds);
    this.staticDirty = true;
  }

  /** Requests one re-render of the static layer, after the map changes. */
  invalidateStatic(): void {
    this.staticDirty = true;
  }

  private place(cam: THREE.OrthographicCamera, center: THREE.Vector3): void {
    _light.copy(this.engine.opMoonDir.value);
    cam.position.copy(center).addScaledVector(_light, LIGHT_DEPTH * 0.5);
    cam.up.set(0, 1, 0);
    cam.lookAt(center);
    cam.updateMatrixWorld();
  }

  /** Runs the passes this frame needs. `draw` renders the scene with a caster filter into the current target. */
  update(renderer: THREE.WebGLRenderer, mainCamera: THREE.Camera, scene: THREE.Scene, draw: (kind: ShadowPassKind, camera: THREE.Camera) => void): void {
    const gl = renderer.getContext() as WebGL2RenderingContext | null;
    const canInvalidate = typeof gl?.invalidateFramebuffer === 'function';

    if (this.staticDirty && this.staticMap) {
      this.staticDirty = false;
      const size = this.bounds.getSize(_target);
      const half = Math.hypot(size.x, size.y, size.z) * 0.5;
      this.bounds.getCenter(_center);
      const cam = this.staticCamera;
      cam.left = -half;
      cam.right = half;
      cam.top = half;
      cam.bottom = -half;
      cam.updateProjectionMatrix();
      this.place(cam, _center);
      renderer.setRenderTarget(this.staticMap);
      if (canInvalidate) gl.invalidateFramebuffer(gl.FRAMEBUFFER, INVALIDATE_COLOR);
      renderer.clear(false, true, false);
      draw('static', cam);
      if (canInvalidate) gl.invalidateFramebuffer(gl.FRAMEBUFFER, INVALIDATE_COLOR);
      this.engine.opShadowMatS.value.copy(_bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
      const texel = (half * 2) / this.staticMap.width;
      this.shade?.capture(renderer, this.staticMap, cam, this.engine.opShadowMatS.value);
      this.engine.opShadowInfo.value.x = 1 / this.staticMap.width;
      this.engine.opShadowInfo.value.z = texel;
    }

    if (this.dynamicMap) {
      const cam = this.dynamicCamera;
      // Snap the centre to whole texels in light space, or moving the camera crawls every shadow edge.
      const texel = (DYNAMIC_HALF * 2) / this.dynamicMap.width;
      _center.setFromMatrixPosition(mainCamera.matrixWorld);
      _light.copy(this.engine.opMoonDir.value);
      // Orthonormal light-space right/up basis matching cam.lookAt(center) with up=(0,1,0).
      let rx = _light.z, rz = -_light.x;
      const rl = Math.hypot(rx, rz);
      if (rl > 1e-6) { rx /= rl; rz /= rl; } else { rx = 1; rz = 0; }
      const ux = -_light.y * rx, uy = _light.z * rx - _light.x * rz, uz = -_light.y * rz;
      const ul = Math.hypot(ux, uy, uz) || 1;
      const uxn = ux / ul, uyn = uy / ul, uzn = uz / ul;
      const cx = _center.x * rx + _center.z * rz;
      const cy = _center.x * uxn + _center.y * uyn + _center.z * uzn;
      const cz = _center.x * _light.x + _center.y * _light.y + _center.z * _light.z;
      const sx = Math.round(cx / texel) * texel;
      const sy = Math.round(cy / texel) * texel;
      _target.set(
        sx * rx + sy * uxn + cz * _light.x,
        sy * uyn + cz * _light.y,
        sx * rz + sy * uzn + cz * _light.z,
      );
      this.place(cam, _target);
      renderer.setRenderTarget(this.dynamicMap);
      if (canInvalidate) gl.invalidateFramebuffer(gl.FRAMEBUFFER, INVALIDATE_COLOR);
      renderer.clear(false, true, false);
      draw('dynamic', cam);
      if (canInvalidate) gl.invalidateFramebuffer(gl.FRAMEBUFFER, INVALIDATE_COLOR);
      this.engine.opShadowMatD.value.copy(_bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
      this.engine.opShadowInfo.value.y = 1 / this.dynamicMap.width;
      this.engine.opShadowInfo.value.w = texel;
    } else {
      // A zero matrix puts every point outside the map, so the shader's range check fails.
      this.engine.opShadowMatD.value.set(0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, 1);
      this.engine.opShadowInfo.value.y = 0;
    }
  }

  /** Pre-compiles plain, instanced, and skinned shadow depth shaders so shadow passes never hitch mid-run. */
  async warm(renderer: THREE.WebGLRenderer, scene: THREE.Scene): Promise<void> {
    const target = this.dynamicMap ?? this.staticMap;
    if (!target) return;
    const keep = renderer.getRenderTarget();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    // The normal attribute participates in Three's program key, even for depth-only draws.
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(9), 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(12), 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4));
    const warmScene = new THREE.Scene();
    warmScene.add(new THREE.Mesh(geo, this.depthMaterial));
    const inst = new THREE.InstancedMesh(geo, this.depthMaterial, 1);
    warmScene.add(inst);
    const instColor = new THREE.InstancedMesh(geo, this.depthMaterial, 1);
    instColor.setColorAt(0, new THREE.Color(1, 1, 1));
    warmScene.add(instColor);
    const skinned = new THREE.SkinnedMesh(geo, this.depthMaterial);
    const bone = new THREE.Bone();
    skinned.add(bone);
    skinned.bind(new THREE.Skeleton([bone]));
    warmScene.add(skinned);
    renderer.setRenderTarget(target);
    const job = renderer.compileAsync(warmScene, this.dynamicCamera, scene);
    renderer.setRenderTarget(keep);
    try {
      await job;
    } finally {
      skinned.skeleton.dispose();
      inst.dispose();
      instColor.dispose();
      geo.dispose();
    }
  }

  dispose(): void {
    this.staticMap?.dispose();
    this.dynamicMap?.dispose();
    this.depthMaterial.dispose();
  }
}
