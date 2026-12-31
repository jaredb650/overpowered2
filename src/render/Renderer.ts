import * as THREE from 'three';
import { rendererModel } from '../core/perfDevice';
import { Gore6 } from '../core/gore6';
import { DevFlags } from '../core/devflags';
import type { Ctx, DecalSystem, DynamicLights, LightVolumeBakeInput, MaterialLibrary, PostFx, RenderSystem } from '../core/contracts';
import { createEngineUniforms, VIEW_DEPTH_MAX, type EngineUniforms } from './engine';
import { reportShaderFailure } from './shaderDiagnostics';
import { diagnostics } from '../core/diagnostics';
import { graphicsProfile, QUALITY, savedQuality, type GraphicsProfile, type QualityPreset } from './quality';
import { MaterialPatcher } from './materials/patch';
import { WorldMaterials } from './materials/MaterialLibrary';
import type { BakedSet } from './materials/TextureBaker';
import { loadSafeDecals } from './materials/safeDecals';
import { DynamicLightPool } from './DynamicLightPool';
import { Decals } from './Decals';
import { decalSound } from './decalSound';
import { CRATER_ATLAS } from './craterAtlas';
import type { SceneLook } from './look';
import { Sky, SUN_DIRECTION, type Atmosphere } from './Sky';
import { loadEnvironment } from './skyEnvironment';
import { contextLost, requireContext, shaderFailureStage, waitForGpu, watchContext } from './contextHealth';
import { safeGraphics } from '../core/safeGraphics';
import { MoonShadows, type ShadowPassKind } from './MoonShadows';
import { PostState } from './post/PostState';
import { Bloom } from './post/Bloom';
import { Composite } from './post/Composite';
import { Gtao } from './post/Gtao';
import { Fog, type FogSettings } from './post/Fog';
import { Combine } from './post/Combine';
import { Ssr } from './post/Ssr';
import { LightVolume } from './lightvolume/LightVolume';
import { AlreadyInShade, HiddenByWorld } from './culling';
import { ShaderQueue } from './shaderQueue';
import { anyPiece, ballOf, drawnOverAll, FlatPass, isPlacedPieces, materialFor } from './drawList';
import { FullscreenPass } from './fullscreen';
import { DynamicResolution } from './DynamicResolution';
import { EmissiveLines } from './EmissiveLines';
import { XRay } from './XRay';
import { PropBatcher } from './PropBatcher';
import { PlateMotion } from './PlateMotion';
import { stabProjection, ViewOccluderBatch } from './viewOccluder';
import { paintedPlate } from '../characters/plateFinish';
import { gearMaterial } from '../gore/gearBlood';
import { warmFrameGrab } from '../fx/layers/frameGrab';

type ListMode = 'all' | 'opaque' | 'decals' | 'transparent' | 'shadowStatic' | 'shadowDynamic' | 'xray' | 'occluder';

interface RenderItem {
  object: THREE.Object3D;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  group: THREE.GeometryGroup | null;
}
interface RenderList {
  opaque: RenderItem[];
  transmissive: RenderItem[];
  transparent: RenderItem[];
  sort(a: unknown, b: unknown): void;
}

/** Device pixels per canvas pixel that stretch without a visible beat, cheapest last. */
const STRETCHES = [1, 1.5, 2, 3, 4] as const;

/**
 * A scene drawn in place of the world, such as the main menu's background. It gets bloom and the composite (tone
 * mapping, grade, vignette, grain) and nothing that reads the world: no shadows, light volume, AO, fog, SSR or decals.
 * Its materials must not be patched by `materials.patch`, which lights from the world's volume and camera.
 */
export interface Backdrop {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** True when nothing moves: it is drawn a few times, then the canvas keeps the picture until a resize. */
  still: boolean;
}

/**
 * World frames drawn before a backdrop may take over. The first ones are where FX and the characters compile and
 * draw their warm-ups, and those have to land before a run, not on its first frame.
 */
const BACKDROP_AFTER = 3;
/** A still backdrop is redrawn this many times after it is set or the canvas changes, then left alone. */
const STILL_DRAWS = 3;

/** Sizes stay even so half-resolution targets line up exactly with the area they cover. */
const even = (v: number): number => Math.max(2, Math.round(v / 2) * 2);
const INVALIDATE_DEPTH = [0x8d00 /* DEPTH_ATTACHMENT */];
const INVALIDATE_COLOR = [0x8ce0 /* COLOR_ATTACHMENT0 */];
/** Isolated layers so single-purpose passes skip traversing the rest of the world. */
const DECAL_LAYER = 1;
const XRAY_LAYER = 4;
const OCCLUDER_LAYER = 5;
// Every world light also reaches the decal layer. Seeing those lights gives Three
// the same program keys as the world pass, including the first wounded skin and
// interior. The occluder list admits only the collected meshes and writes no colour.
const OCCLUDER_MASK = (1 << OCCLUDER_LAYER) | (Gore6.occlusion ? 1 << DECAL_LAYER : 0);
const NOOP_MATRIX_WORLD = (): void => {};
const PROTO_UPDATE_MATRIX_WORLD = THREE.Object3D.prototype.updateMatrixWorld;

// Only shader features matter on these compile-only meshes. The plate uses
// the real finish with a placeholder uniform, leaving every GearSlot free.
function contactPins(ctx: Ctx, geometry: THREE.BufferGeometry, tex: THREE.Texture) {
  const plate = gearMaterial(ctx);
  plate.userData.gear = { tex, size: new THREE.Vector2(1, 1) };
  const batch = new THREE.InstancedMesh(geometry, plate, 1);
  const single: THREE.Mesh = new THREE.Mesh(geometry, plate);
  batch.add(single);
  // ysplit.ts's gash, helmet interior and strands, in order of first use.
  const split = [
    new THREE.MeshPhysicalMaterial({ vertexColors: true, clearcoat: 1, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ side: THREE.BackSide }),
    new THREE.MeshPhysicalMaterial({ clearcoat: 1 }),
  ];
  return { batch, single, split };
}

/**
 * Restores world depth on uncovered victim pixels after rendering world -> victim depth -> viewmodel inside the
 * single MSAA sceneTarget: anywhere the viewmodel beat the prepass depth keeps its [0, VIEW_DEPTH_MAX] depth,
 * and every other pixel keeps the original world depth for decals, AO, fog, SSR, and transparents.
 */
const VIEW_OCC_DEPTH_FIX_FRAG = /* glsl */ `
uniform sampler2D tWorld;
uniform sampler2D tPre;
uniform sampler2D tAfter;
out vec4 outColor;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float dAfter = texelFetch(tAfter, p, 0).r;
  float dPre = texelFetch(tPre, p, 0).r;
  outColor = vec4(0.0);
  gl_FragDepth = dAfter < dPre ? dAfter : texelFetch(tWorld, p, 0).r;
}
`;


const _viewProjection = new THREE.Matrix4();
const _seen = new THREE.Sphere();

/** `?cull=0` draws everything in view, hidden or not, to compare. */
const CULL = typeof location === 'undefined' || !/[?&]cull=0/.test(location.search);
/** Moving things in view from which it pays to ask which of them the world hides. */
const HIDE_FROM = 40;

/** Whether every part of a mesh with several materials is drawn, and drawn solid, so that they can go as one. */
function wholeOpaque(mesh: THREE.Mesh, g: THREE.BufferGeometry): boolean {
  const { material } = mesh;
  if (!Array.isArray(material)) return false;
  let covered = 0;
  for (const part of g.groups) {
    const m = material[part.materialIndex ?? 0];
    if (!m || !m.visible || m.transparent) return false;
    covered += part.count;
  }
  return covered === (g.index ?? g.attributes.position)?.count;
}

function isDrawn(o: THREE.Object3D): boolean {
  return (o as THREE.Mesh).isMesh === true || (o as THREE.Points).isPoints === true || (o as THREE.Line).isLine === true || (o as THREE.Sprite).isSprite === true;
}
export class Renderer implements RenderSystem {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(80, 16 / 9, 0.1, 3600);
  readonly viewScene = new THREE.Scene();
  readonly viewCamera = new THREE.PerspectiveCamera(58, 16 / 9, 0.01, 12);
  readonly materials: MaterialLibrary;
  readonly post: PostFx;
  readonly lights: DynamicLights;
  decals!: DecalSystem;
  readonly moon = new THREE.DirectionalLight(0xffffff, 1);

  private readonly engine: EngineUniforms;
  readonly wetFocus: THREE.Vector4;
  private readonly patcher: MaterialPatcher;
  private readonly pool: DynamicLightPool;
  private readonly worldMaterials: WorldMaterials;
  private decalSystem!: Decals;
  private readonly postState = new PostState();
  private sky!: Sky;
  private readonly shadows: MoonShadows;
  private readonly bloom = new Bloom();
  private readonly composite = new Composite();
  private readonly viewMoon = new THREE.DirectionalLight(0xffffff, 1);
  private readonly gtao: Gtao;
  private readonly fogPass: Fog;
  private readonly combine = new Combine();
  private readonly ssr = new Ssr();
  private readonly emissiveLines = new EmissiveLines();
  private readonly xray = new XRay();
  private readonly propBatcher = new PropBatcher();
  private readonly plateMotion = new PlateMotion();
  private worldStatic: THREE.Object3D | null = null;
  readonly volume: LightVolume;
  /** Live fog tuning. The world can change this per zone. */
  readonly fog: FogSettings;
  /** Per-pass switches, for measuring each pass and for the sandbox. */
  readonly passes = { ao: true, fog: true, bloom: true, shadows: true, decals: true, ssr: true, hide: CULL, shade: CULL };
  private readonly tanHalf = new THREE.Vector2();
  /** The baked decal atlas, for inspection. */
  decalAtlas!: BakedSet;
  /** Automatic resolution scaling. Set `.enabled = false` to pin the preset's resolution. */
  dynamicResolution = new DynamicResolution();
  /** Drawn instead of the world while set. See `Backdrop`. */
  backdrop: Backdrop | null = null;
  private backdropDraws = 0;
  private lastBackdrop: Backdrop | null = null;

  private ctx: Ctx | null = null;
  private sceneTarget!: THREE.WebGLRenderTarget;
  /** Single-sampled colour after the world pass, with the world depth attached for the transparent pass. */
  private hdrTarget!: THREE.WebGLRenderTarget;
  /** Depthless alias of `hdrTarget`, so Combine and X-ray never attach or store the depth buffer. */
  private hdrColorOnly!: THREE.WebGLRenderTarget;
  private depthCopy!: THREE.WebGLRenderTarget;
  /** Writes into the resolved scene colour, so decals get AO and fog like the surface under them. */
  private decalTarget!: THREE.WebGLRenderTarget;
  /** Allocated size of the full-resolution targets. */
  private fullWidth = 2;
  private fullHeight = 2;
  /** The part of them in use, which dynamic resolution moves. */
  private width = 2;
  private height = 2;
  cssHeight = 1;
  private readonly depthRegion = new THREE.Box2(new THREE.Vector2(), new THREE.Vector2());
  private quality: QualityPreset;
  readonly softwareRendering: boolean;
  readonly graphicsProfile: GraphicsProfile;
  private listMode: ListMode = 'all';
  private readonly visibleWorldLights: THREE.Object3D[] = [];
  private readonly visibleViewLights: THREE.Object3D[] = [];
  private readonly visibleDynamicShadowCasters: THREE.Object3D[] = [];
  /** Everything visible that is drawn, gathered with the matrices, without the frozen level and the prop batches. */
  private readonly drawables: THREE.Object3D[] = [];
  private readonly drawn: THREE.Object3D[] = [];
  private readonly shadowed: THREE.Object3D[] = [];
  private readonly flat = new FlatPass();
  private readonly hidden: HiddenByWorld;
  private readonly shade: AlreadyInShade;
  readonly shaders: ShaderQueue;
  private readonly eye = new THREE.Vector3();
  /** Left out last frame, for the performance panel and the proofs. */
  readonly skipped = { hidden: 0, shaded: 0 };
  private readonly cachedWorldTrans: THREE.Object3D[] = [];
  private readonly cachedViewTrans: THREE.Object3D[] = [];
  private transCapture: THREE.Object3D[] | null = null;
  private frames = 0;
  private lastCalls = 0;
  private lastTriangles = 0;
  private fallbackClock = new THREE.Timer();
  /** Execution-only victim subtree whose opaque meshes hide viewmodel pixels behind them. */
  private viewOccluderRoot: THREE.Object3D | null = null;
  private stabRoot: THREE.Object3D | null = null;
  private stabDepthScale = 1;
  private occWorldDepth: THREE.WebGLRenderTarget | null = null;
  private occPreDepth: THREE.WebGLRenderTarget | null = null;
  private viewOccDepthFix: FullscreenPass | null = null;
  private readonly occluderCam = new THREE.PerspectiveCamera();
  private readonly occluderBatch = new ViewOccluderBatch();

  constructor(canvas: HTMLCanvasElement, powerPreference: WebGLPowerPreference = 'high-performance') {
    diagnostics?.progress('webgl');
    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference,
    });
    watchContext(this.renderer.getContext());
    // Select before creating lights, shadows and render targets. Previously even a saved
    // Low preset allocated High buffers first, then replaced them when the HUD started.
    this.graphicsProfile = graphicsProfile(rendererModel(this.renderer.getContext()), navigator.hardwareConcurrency,
      (navigator as Navigator & { deviceMemory?: number }).deviceMemory);
    this.softwareRendering = this.graphicsProfile.gpu === 'Software';
    this.quality = QUALITY[savedQuality(this.graphicsProfile.level)]!;
    if (diagnostics) {
      Object.assign(diagnostics.info, { gpu: this.graphicsProfile.gpu, quality: this.qualityLevel });
      diagnostics.progress('targets');
      this.renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
        const stage = shaderFailureStage(gl, vertex, fragment);
        reportShaderFailure(gl, program, vertex, fragment, stage);
      };
    }
    this.renderer.autoClear = false;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.info.autoReset = false;
    this.renderer.setClearColor(0x000000, 0);

    // Every light in the world scene also illuminates the isolated decals layer.
    const baseAdd = THREE.Object3D.prototype.add;
    this.scene.add = (...objects: THREE.Object3D[]) => {
      for (const obj of objects) {
        obj.traverse(c => {
          if ((c as THREE.Light).isLight) c.layers.enable(DECAL_LAYER);
        });
        baseAdd.call(this.scene, obj);
      }
      return this.scene;
    };

    this.engine = createEngineUniforms();
    this.wetFocus = this.engine.opWetFocus.value;
    this.pool = new DynamicLightPool(this.scene, this.viewScene);
    this.lights = this.pool;
    this.pool.setCount(this.quality.dynamicLights);

    this.patcher = new MaterialPatcher(
      { ...this.engine, opActiveLights: this.pool.opActiveLights, opPoolLights: this.pool.opPoolLights },
      this.quality.shadowTaps,
    );
    this.worldMaterials = new WorldMaterials(this.renderer, this.patcher, {
      opNoise: this.engine.opNoise, opViewPass: this.engine.opViewPass, opTime: this.engine.opTime, opRain: this.engine.opRain,
    }, this.textureScale);
    this.materials = this.worldMaterials;
    this.post = this.postState;

    this.volume = new LightVolume(this.engine);
    this.fogPass = new Fog(this.engine);
    this.fog = this.fogPass.settings;
    this.gtao = new Gtao(this.engine);
    this.gtao.configure(this.quality.aoSlices, this.quality.aoSteps);
    this.ssr.configure(this.quality.ssrSteps);
    this.fogPass.configure(this.quality.fogSteps, this.pool.fogPosition, this.pool.fogColor, this.pool.opActiveLights);

    this.hidden = new HiddenByWorld(this.renderer);
    this.shaders = new ShaderQueue(this.renderer);
    this.shade = new AlreadyInShade(this.renderer);
    this.shadows = new MoonShadows(this.engine, this.shade);
    this.shadows.setSizes(this.quality.shadowStatic, this.quality.shadowDynamic);

    this.moon.color.setRGB(0.7, 0.79, 1.0);
    this.moon.intensity = 2.2;
    this.engine.opMoonDir.value.set(...SUN_DIRECTION.night).normalize();
    this.engine.opMoonColor.value.copy(this.moon.color).multiplyScalar(this.moon.intensity);
    this.moon.position.copy(this.engine.opMoonDir.value).multiplyScalar(100);
    this.moon.matrixAutoUpdate = false;
    this.moon.updateMatrix();
    this.moon.target.matrixAutoUpdate = false;
    this.moon.target.updateMatrix();
    this.scene.add(this.moon, this.moon.target, this.propBatcher.group);
    this.viewMoon.color.copy(this.moon.color);
    this.viewMoon.intensity = this.moon.intensity;
    this.viewScene.add(this.viewMoon, this.viewMoon.target);

    // A frame renders these scenes several times. render() updates their matrices once, up front.
    // Disabling matrixAutoUpdate on the roots also prevents Three's force=true cascade into frozen static subtrees.
    this.scene.matrixAutoUpdate = false;
    this.scene.matrixWorldAutoUpdate = false;
    this.viewScene.matrixAutoUpdate = false;
    this.viewScene.matrixWorldAutoUpdate = false;
    this.occluderCam.matrixAutoUpdate = false;
    this.occluderCam.matrixWorldAutoUpdate = false;

    this.hookRenderList(this.scene);
    this.hookRenderList(this.viewScene);

    this.resize();
    addEventListener('resize', this.resize);
  }

  registerBatchedProp(mesh: THREE.Mesh): void {
    this.propBatcher.register(mesh);
  }

  rockPlate(mesh: THREE.Mesh, point: THREE.Vector3, normal: THREE.Vector3, wear: number, worn: boolean): void {
    if (!this.ctx) return;
    this.plateMotion.kick(mesh, point, normal, wear, worn, this.ctx.time.elapsed);
  }

  unregisterBatchedProp(mesh: THREE.Mesh): void {
    this.propBatcher.unregister(mesh);
  }

  get contextLost(): boolean { return contextLost(this.renderer.getContext()); }

  /** Build the sheet before the world. The map chooses its reflection texture during world setup. */
  async ready(): Promise<void> {
    // Sized by the quality the player last chose, so a machine on Low or Medium never holds the full sheet (89 MB).
    diagnostics?.progress('materials');
    this.worldMaterials.sheetScale = this.quality.decalSheet;
    this.decalAtlas = safeGraphics
      ? await loadSafeDecals(Math.min(8, this.renderer.capabilities.getMaxAnisotropy()))
      : await this.worldMaterials.bakeAll();
    // Drain the large sheet before adding map work to the same GPU queue.
    diagnostics?.progress('gpu-fence');
    await waitForGpu(this.renderer.getContext() as WebGL2RenderingContext);
    this.decalSystem = new Decals(this.patcher, this.decalAtlas);
    this.decals = this.decalSystem;
    this.decalSystem.mesh.layers.set(DECAL_LAYER);
    this.scene.add(this.decalSystem.mesh);
    const saved = this.quality;
    this.decalSystem.floor.tileLimit = this.decalSystem.scorchFloor.tileLimit = saved.bloodTiles;
    this.decalSystem.setCraterLimit(saved.craters);
    // Not waited for: until it arrives a blast's mark is simply not seen.
    void this.loadCraterAtlas(saved.craterFull);

    diagnostics?.progress('sky');
    this.sky = new Sky(this.engine, safeGraphics);
    this.sky.mesh.matrixAutoUpdate = false;
    this.sky.mesh.updateMatrix();
    this.scene.add(this.sky.mesh);
    // Standalone model viewers have no World.build to select an atmosphere.
    if (new URLSearchParams(location.search).has('sandbox')) await this.prepareEnvironment('night');
  }

  private environmentPreset?: Atmosphere;
  async prepareEnvironment(preset: Atmosphere): Promise<void> {
    if (this.environmentPreset === preset) return;
    this.environmentPreset = preset;
    diagnostics?.progress('environment');
    const map = await loadEnvironment(preset);
    if (!map) diagnostics?.warn('environment');
    if (this.environmentPreset !== preset || this.contextLost) {
      map?.dispose();
      return;
    }
    this.scene.environment?.dispose();
    this.scene.environment = this.viewScene.environment = map;
    this.sky.setEnvironment(map);
  }

  init(ctx: Ctx): void {
    this.ctx = ctx;
    this.decalSystem.onSpawn = decalSound(ctx);
    // Game resets its update list on a new run, and the renderer is not in that list.
    ctx.events.on('run:start', () => this.reset());
  }

  setSceneExposure(scale: number): void {
    this.composite.exposure = scale * (this.look?.exposure ?? 1);
  }

  setBakedLightScale(scale: number): void {
    this.engine.opBakedLightScale.value = scale;
  }

  reset(): void {
    this.setSceneExposure(1);
    this.setBakedLightScale(1);
    this.plateMotion.clear();
    this.decalSystem.clear();
    this.pool.clear();
    this.postState.setGrade('default', 0);
    this.postState.setSpeed(0);
    this.postState.setLowHealth(0);
    this.xray.clear();
    this.viewOccluderRoot = null;
    this.stabRoot = null;
  }

  /** While set (execution scenes only), opaque meshes under `root` hide viewmodel pixels behind them. */
  setViewOccluder(root: THREE.Object3D | null): void {
    this.viewOccluderRoot = root;
  }

  setStabOccluder(root: THREE.Object3D | null, depthScale = 1): void {
    this.stabRoot = root;
    this.stabDepthScale = depthScale;
  }

  private readonly warmedOccluders = new WeakSet<THREE.Object3D>();
  private pendingSplit?: THREE.Mesh;

  /**
   * The victim may wear unbatched kit only seen in the depth prepass. Start
   * those compiles and the depth fix in the background once per root, using
   * the same camera layers and target as drawViewOccluderDepth.
   */
  warmViewOccluder(root: THREE.Object3D, materialsOnly = false): void {
    const fresh = !this.warmedOccluders.has(root);
    // The same actor may have been focused before the player drew the sword.
    const split = !materialsOnly && this.pendingSplit && this.ctx?.weapons.current === 'sword' && DevFlags.executions &&
      !this.dynamicResolution.starved ? this.pendingSplit : null;
    if (!fresh && !split) return;
    const { renderer } = this;
    const keepTarget = renderer.getRenderTarget();
    const cam = this.occluderCam;
    const keepMask = cam.layers.mask;
    try {
      if (!materialsOnly) this.ensureViewOccTargets();
      cam.layers.mask = OCCLUDER_MASK;
      renderer.setRenderTarget(this.sceneTarget);
      if (fresh) {
        if (!materialsOnly) this.warmedOccluders.add(root);
        void renderer.compileAsync(root, cam, this.scene).catch(() => {});
        if (!materialsOnly) void this.viewOccDepthFix?.compile(renderer, this.depthCopy).catch(() => {});
      }
      if (split) {
        renderer.compile(split, this.camera, this.scene);
        this.pendingSplit = undefined;
      }
    } finally {
      cam.layers.mask = keepMask;
      renderer.setRenderTarget(keepTarget);
    }
  }

  get viewOccluder(): THREE.Object3D | null {
    return this.viewOccluderRoot;
  }

  /** Switches sky dome, directional sun/moon, PMREM reflections, baked sky irradiance, and fog haze. */
  setAtmosphere(preset: Atmosphere, sun?: readonly [number, number, number], gain = 1): void {
    if (preset === 'day') {
      this.moon.color.setRGB(1.0, 0.965, 0.91);
      this.moon.intensity = 3.5;
      this.volume.skyZenith = [0.30, 0.44, 0.66];
      this.volume.skyHorizon = [0.64, 0.72, 0.82];
      this.fog.density = 0.0016;
      this.fog.bakedGain = 0.65;
      this.fog.moonGain = 0.9;
    } else if (preset === 'overcast') {
      this.moon.color.setRGB(0.84, 0.88, 0.93);
      this.moon.intensity = 2.45;
      this.volume.skyZenith = [0.22, 0.245, 0.28];
      this.volume.skyHorizon = [0.39, 0.41, 0.44];
      this.fog.density = 0.0029;
      this.fog.bakedGain = 1.2;
      this.fog.moonGain = 2.2;
    } else if (preset === 'harbour') {
      this.moon.color.setRGB(1.0, 0.655, 0.37);
      this.moon.intensity = 2.75;
      this.volume.skyZenith = [0.135, 0.205, 0.326];
      this.volume.skyHorizon = [0.46, 0.275, 0.272];
      this.fog.density = 0.00445;
      this.fog.bakedGain = 1.36;
      this.fog.moonGain = 1.82;
    } else if (preset === 'dawn' || preset === 'canyon') {
      this.moon.color.setRGB(1.0, 0.79, 0.54);
      this.moon.intensity = 3.2;
      this.volume.skyZenith = [0.22, 0.27, 0.38];
      this.volume.skyHorizon = [0.68, 0.43, 0.24];
      this.fog.density = 0.0044;
      this.fog.bakedGain = 1.25;
      this.fog.moonGain = 2.6;
    } else {
      this.moon.color.setRGB(0.7, 0.79, 1.0);
      this.moon.intensity = 2.2;
      this.volume.skyZenith = [0.05, 0.068, 0.108];
      this.volume.skyHorizon = [0.135, 0.175, 0.225];
      this.fog.density = 0.007;
      this.fog.bakedGain = 1.6;
      this.fog.moonGain = 3.5;
    }
    if (gain !== 1) {
      this.moon.intensity *= gain;
      const { skyZenith: z, skyHorizon: h } = this.volume;
      this.volume.skyZenith = [z[0] * gain, z[1] * gain, z[2] * gain];
      this.volume.skyHorizon = [h[0] * gain, h[1] * gain, h[2] * gain];
    }
    this.engine.opMoonDir.value.set(...(sun ?? SUN_DIRECTION[preset])).normalize();
    this.applyMoon();
    this.sky?.setAtmosphere(preset);
  }

  private applyMoon(): void {
    this.engine.opMoonColor.value.copy(this.moon.color).multiplyScalar(this.moon.intensity);
    this.moon.position.copy(this.engine.opMoonDir.value).multiplyScalar(100);
    this.moon.updateMatrix();
    this.moon.updateMatrixWorld();
    this.viewMoon.color.copy(this.moon.color);
    this.viewMoon.intensity = this.moon.intensity;
  }

  readonly textureScale = safeGraphics ? 0.5 : 1;

  look: SceneLook | undefined;

  /** A map's own light and air over its preset. Call after `setAtmosphere` and before the light bake. */
  setLook(look: SceneLook | undefined): void {
    this.look = look;
    if (look?.sun) {
      this.moon.color.setRGB(...look.sun.color);
      this.moon.intensity = look.sun.intensity;
      this.engine.opMoonDir.value.set(...look.sun.dir).normalize();
      this.applyMoon();
    }
    if (look?.sky) {
      this.volume.skyZenith = [...look.sky.zenith];
      this.volume.skyHorizon = [...look.sky.horizon];
    }
    Object.assign(this.fog, look?.fog);
    this.sky?.tint.set(...(look?.skyTint ?? [1, 1, 1] as const));
    this.gtao.planar = !!look;
    this.gtao.setRoom(this.quality.ssrSteps > 0 ? look?.roomShadow ?? 0 : 0);
    this.ssr.smear = !!look?.wet;
    this.engine.opRain.value = look?.rain ?? 1;
    this.engine.opSunAir.value = look?.sunAir ?? 0.22;
    this.setSceneExposure(1);
  }

  highlight(meshes: readonly THREE.Object3D[], color: THREE.ColorRepresentation, strength = 1, visibleFill = 0): void {
    this.xray.add(meshes, color, strength, visibleFill);
  }

  sweep(origin: THREE.Vector3, color: THREE.ColorRepresentation, speed: number, reach: number): void {
    this.xray.sweep(origin, color, speed, reach);
  }

  /**
   * three sorts its render list once per render() and offers no way to draw a subset, but opaque
   * and transparent must be separate passes here: transparent things need this frame's depth and sit on
   * top of the fog. Wrapping sort() on the cached list gives that split without forking the renderer.
   */
  private hookRenderList(scene: THREE.Scene): void {
    const list = this.renderer.renderLists.get(scene, 0) as unknown as RenderList;
    const sort = list.sort;
    list.sort = (a, b) => {
      this.filterList(list, scene);
      sort(a, b);
    };
  }

  private filterList(list: RenderList, scene: THREE.Scene): void {
    const camera = scene === this.viewScene ? this.viewCamera : this.camera;
    const emptyDraw = (o: THREE.Object3D): boolean => {
      if ((o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).count === 0) return true;
      const g = (o as THREE.Mesh).geometry;
      if (g === undefined) return false;
      if (g.drawRange.count === 0) return true;
      return g.index !== null ? g.index.count === 0 : (g.attributes.position?.count ?? 0) === 0;
    };
    switch (this.listMode) {
      case 'opaque': {
        const cap = this.transCapture;
        if (cap !== null) {
          const decalMesh = this.decalSystem?.mesh;
          for (let i = 0, l = list.transparent.length; i < l; i++) {
            const o = list.transparent[i]!.object;
            if (o !== decalMesh && !emptyDraw(o) && cap[cap.length - 1] !== o) cap.push(o);
          }
          for (let i = 0, l = list.transmissive.length; i < l; i++) {
            const o = list.transmissive[i]!.object;
            if (o !== decalMesh && !emptyDraw(o) && !cap.includes(o)) cap.push(o);
          }
        }
        list.transparent.length = 0;
        list.transmissive.length = 0;
        let n = 0;
        for (const item of list.opaque) {
          const o = item.object;
          if (o.userData.shadowOnly === true || emptyDraw(o)) continue;
          item.material = materialFor(item.material, o, item.geometry);
          if (this.shaders.has(item.material, o, scene, camera)) list.opaque[n++] = item;
        }
        list.opaque.length = n;
        break;
      }
      case 'decals': {
        list.opaque.length = 0;
        list.transmissive.length = 0;
        const mesh = this.decalSystem.mesh;
        let n = 0;
        for (const item of list.transparent) if (item.object === mesh) list.transparent[n++] = item;
        list.transparent.length = n;
        break;
      }
      case 'transparent': {
        list.opaque.length = 0;
        // Transmission would re-render the opaque list. Glass here is plain alpha blending.
        for (const item of list.transmissive) list.transparent.push(item);
        list.transmissive.length = 0;
        const mesh = this.decalSystem.mesh;
        let n = 0;
        for (const item of list.transparent) {
          const o = item.object;
          if (o === mesh || emptyDraw(o)) continue;
          item.material = materialFor(item.material, o, item.geometry);
          if (this.shaders.has(item.material, o, scene, camera)) list.transparent[n++] = item;
        }
        list.transparent.length = n;
        break;
      }
      case 'xray': {
        const lit = this.xray.current!;
        let n = 0;
        for (const item of list.opaque) if (lit.has(item.object) && !emptyDraw(item.object)) list.opaque[n++] = item;
        list.opaque.length = n;
        for (const item of list.transparent) if (lit.has(item.object) && !emptyDraw(item.object)) list.opaque.push(item);
        list.transparent.length = 0;
        list.transmissive.length = 0;
        break;
      }
      case 'occluder': {
        const set = this.occluderBatch.meshSet;
        let n = 0;
        for (const item of list.opaque) if (set.has(item.object) && !emptyDraw(item.object)) list.opaque[n++] = item;
        list.opaque.length = n;
        list.transparent.length = 0;
        list.transmissive.length = 0;
        break;
      }
      case 'shadowStatic':
      case 'shadowDynamic': {
        list.transparent.length = 0;
        list.transmissive.length = 0;
        const wantStatic = this.listMode === 'shadowStatic';
        const { depthMaterial } = this.shadows;
        let n = 0;
        for (const item of list.opaque) {
          const o = item.object;
          if (!o.castShadow || (o.userData.staticShadow === true) !== wantStatic || emptyDraw(o)) continue;
          // Skin, cloth and cut faces of one mesh are one shape to the sun: one draw where its materials would each have had one.
          if (n > 0 && item.group && list.opaque[n - 1]!.object === o && list.opaque[n - 1]!.group === null) continue;
          if (item.group && wholeOpaque(o as THREE.Mesh, item.geometry)) item.group = null;
          item.material = materialFor(depthMaterial, o, item.geometry);
          list.opaque[n++] = item;
        }
        list.opaque.length = n;
        break;
      }
      default:
        break;
    }
  }

  private readonly resize = (): void => {
    if (this.contextLost) return;
    const cssW = Math.max(innerWidth, 1);
    const cssH = Math.max(innerHeight, 1);
    this.cssHeight = cssH;
    // The canvas is the preset's pixel budget, not the screen: Retina would otherwise ask an M1 for 5 megapixels.
    // The page compositor stretches it to the display in one step, and each pixel of the final pass stays lined up
    // with the image it reads. Only whole ratios are allowed. At 1.8x, say, the bilinear stretch sharpens and
    // softens in a repeating pattern, which grain and wet floors show as a faint grid.
    const dpr = devicePixelRatio || 1;
    // Software rasterizers pay for every composited pixel even at minimum dynamic resolution.
    const budget = this.softwareRendering && this.quality === QUALITY[0] ? 640 * 360 : this.quality.maxPixels;
    const fits = (d: number) => cssW * cssH * (dpr / d) ** 2 <= budget;
    const density = dpr / (STRETCHES.find(fits) ?? Math.ceil(dpr * Math.sqrt(cssW * cssH / budget)));
    this.renderer.setDrawingBufferSize(even(cssW * density), even(cssH * density), 1);
    // Resizing clears the canvas, so a still backdrop has to be drawn again.
    this.backdropDraws = 0;
    const aspect = cssW / cssH;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.viewCamera.aspect = aspect;
    this.viewCamera.updateProjectionMatrix();
    this.allocateTargets();
  };

  private allocateTargets(): void {
    const { width: w, height: h } = this.renderer.domElement;
    this.fullWidth = w;
    this.fullHeight = h;
    this.engine.opTargetSize.value.set(w, h);
    this.sceneTarget?.dispose();
    this.hdrTarget?.dispose();
    this.hdrColorOnly?.dispose();
    this.depthCopy?.dispose();
    this.decalTarget?.dispose();
    if (this.occWorldDepth) {
      this.occWorldDepth.depthTexture?.dispose();
      this.occWorldDepth.dispose();
      this.occWorldDepth = null;
    }
    if (this.occPreDepth) {
      this.occPreDepth.depthTexture?.dispose();
      this.occPreDepth.dispose();
      this.occPreDepth = null;
    }

    const hdr = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    // Nothing reads hdrTarget's alpha channel (sceneTarget carries reflectivity in .a for SSR), so packed
    // R11F_G11F_B10F halves full-res HDR VRAM and bandwidth across Combine, Transparents, XRay, Bloom, SSR, and Composite.
    const hdrRgb = { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    const depth = new THREE.DepthTexture(w, h, THREE.FloatType);
    depth.format = THREE.DepthFormat;
    depth.minFilter = depth.magFilter = THREE.NearestFilter;
    this.sceneTarget = new THREE.WebGLRenderTarget(w, h, { ...hdr, samples: this.quality.msaa, depthTexture: depth, depthBuffer: true });
    this.hdrTarget = new THREE.WebGLRenderTarget(w, h, { ...hdrRgb, depthTexture: depth, depthBuffer: true });
    this.hdrColorOnly = new THREE.WebGLRenderTarget(w, h, { ...hdrRgb, depthBuffer: false });
    this.hdrColorOnly.texture.dispose();
    this.hdrColorOnly.texture = this.hdrTarget.texture;

    const copy = new THREE.DepthTexture(w, h, THREE.FloatType);
    copy.format = THREE.DepthFormat;
    copy.minFilter = copy.magFilter = THREE.NearestFilter;
    this.depthCopy = new THREE.WebGLRenderTarget(w, h, {
      format: THREE.RedFormat, type: THREE.UnsignedByteType, depthTexture: copy, depthBuffer: true, generateMipmaps: false,
    });
    this.decalTarget = new THREE.WebGLRenderTarget(w, h, { ...hdr, depthBuffer: false });
    this.decalTarget.texture.dispose();
    this.decalTarget.texture = this.sceneTarget.texture;
    this.bloom.resize(w, h, this.quality.bloomLevels);
    this.gtao.resize(w, h);
    this.fogPass.resize(w, h);
    this.ssr.resize(w, h);
    // copyTextureToTexture finds framebuffers through the target that owns each depth texture, and aliased
    // color-only targets must be set up up front so their first bind cannot lazily re-allocate the shared texture.
    this.renderer.initRenderTarget(this.sceneTarget);
    this.renderer.initRenderTarget(this.hdrTarget);
    this.renderer.initRenderTarget(this.hdrColorOnly);
    this.renderer.initRenderTarget(this.decalTarget);
    this.renderer.initRenderTarget(this.depthCopy);
    this.applyResolution();
  }

  /** Moves every pass to the current dynamic scale. Nothing here touches a GPU resource, so a step cannot hitch. */
  private applyResolution(): void {
    const scale = this.dynamicResolution.scale;
    const w = even(this.fullWidth * scale);
    const h = even(this.fullHeight * scale);
    this.width = w;
    this.height = h;
    for (const t of [this.sceneTarget, this.hdrTarget, this.hdrColorOnly, this.decalTarget, this.depthCopy]) t.viewport.set(0, 0, w, h);
    if (this.occWorldDepth) this.occWorldDepth.viewport.set(0, 0, w, h);
    if (this.occPreDepth) this.occPreDepth.viewport.set(0, 0, w, h);
    this.depthRegion.max.set(w, h);
    this.bloom.setArea(w, h);
    this.gtao.setArea(w, h);
    this.fogPass.setArea(w, h);
    this.ssr.setArea(w, h);
    this.combine.setArea(this.gtao.depth);
    this.composite.setArea(this.hdrTarget, this.bloom.outputTarget, this.quality.msaa === 0);
  }

  get depthTexture(): THREE.DepthTexture | null {
    return this.depthCopy?.depthTexture ?? null;
  }

  /** The baked light again, in the workers, after a lamp went out. */
  relight(): Promise<void> {
    return this.volume.relight();
  }

  async bakeLightVolume(input: LightVolumeBakeInput): Promise<void> {
    diagnostics?.progress('light-bake');
    requireContext(this.renderer.getContext());
    this.scene.updateMatrixWorld();
    this.scene.traverse(o => {
      if ((o as THREE.Light).isLight) o.layers.enable(DECAL_LAYER);
      if ((o as THREE.Mesh).isMesh && o.castShadow && !(o as THREE.SkinnedMesh).isSkinnedMesh && !o.userData.dynamicShadow) {
        o.userData.staticShadow = true;
      }
    });
    this.shadows.setBounds(input.bounds);
    this.emissiveLines.attach(this.scene, this.quality.msaa === 0);
    // Freeze the merged static level geometry so updateMatrixWorld() skips its entire subtree every frame.
    this.worldStatic = null;
    this.scene.traverse(o => {
      if (o.name === 'world-static') {
        let purelyStatic = true;
        o.traverse(c => {
          c.matrixAutoUpdate = false;
          c.updateMatrix();
          if (c.userData.dynamicShadow || c.layers.isEnabled(DECAL_LAYER) || c.layers.isEnabled(XRAY_LAYER) || (c as THREE.Light).isLight) {
            purelyStatic = false;
          }
        });
        o.updateMatrixWorld(true);
        o.traverse(c => {
          c.updateMatrixWorld = NOOP_MATRIX_WORLD;
        });
        if (purelyStatic) this.worldStatic = o;
      }
    });
    this.worldMaterials.releaseScratch();
    this.propBatcher.sync(this.scene, this.camera);
    warmFrameGrab(this.renderer, this.hdrTarget);
    const keepTarget = this.renderer.getRenderTarget();
    try {
      await Promise.all([
        this.volume.bake(input),
        this.compileScene(true),
        this.gtao.warm(this.renderer),
        this.fogPass.warm(this.renderer),
        this.quality.ssrSteps ? this.ssr.warm(this.renderer) : undefined,
        this.combine.warm(this.renderer, this.hdrTarget),
        this.bloom.warm(this.renderer),
        this.composite.warm(this.renderer),
        this.decalSystem?.floor.warm(this.renderer),
        this.decalSystem?.scorchFloor.warm(this.renderer),
        this.xray.warm(this.renderer, this.hdrColorOnly, this.camera),
      ]);
    } finally {
      this.renderer.setRenderTarget(keepTarget);
    }
  }

  private readonly warmPinMats: THREE.Material[] = [];
  private dropPin?: THREE.Material;
  private filmPin?: THREE.Material;
  private warmPinTex: THREE.DataTexture | null = null;
  private permutationsWarmed = false;
  private shadowsWarmed = false;

  /**
   * Pre-compiles scene, viewmodel, shadow depth, and runtime combat/vehicle/debris shader permutations
   * against the HDR scene target so gameplay frames never stall linking new shaders.
   */
  async compileScene(includePermutations = false): Promise<void> {
    requireContext(this.renderer.getContext());
    this.scene.updateMatrixWorld();
    this.propBatcher.sync(this.scene, this.camera);
    const keepTarget = this.renderer.getRenderTarget();
    let warmGroup: THREE.Group | null = null;
    let warmGeo: THREE.BufferGeometry | null = null;
    let warmSkinned: THREE.SkinnedMesh | null = null;
    const warmInsts: THREE.InstancedMesh[] = [];
    const warmView: THREE.Mesh[] = [];
    let contacts: ReturnType<typeof contactPins> | undefined;
    const doPerms = includePermutations && !this.permutationsWarmed;
    if (doPerms) {
      warmGeo = new THREE.BufferGeometry();
      warmGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
      warmGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
      warmGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(6), 2));
      warmGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array([1, 1, 1, 1, 1, 1, 1, 1, 1]), 3));
      warmGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(12), 4));
      warmGeo.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4));
      if (!this.warmPinTex) {
        this.warmPinTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
        this.warmPinTex.needsUpdate = true;
      }
      const warmTex = this.warmPinTex;
      if (this.warmPinMats.length === 0) {
        this.warmPinMats.push(
          new THREE.MeshBasicMaterial(),
          new THREE.MeshBasicMaterial({ transparent: true }),
          new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
          new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
          new THREE.MeshStandardMaterial(),
          new THREE.MeshStandardMaterial({ map: warmTex }),
          new THREE.MeshStandardMaterial({ vertexColors: true }),
          new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true }),
          new THREE.MeshStandardMaterial({ map: warmTex, bumpMap: warmTex, vertexColors: true }),
          new THREE.MeshStandardMaterial({ map: warmTex, bumpMap: warmTex, roughnessMap: warmTex, vertexColors: true }),
          new THREE.MeshStandardMaterial({ transparent: true }),
          // Reinforcements wear batched plates, and a detached plate uses the same finish unbatched.
          this.patcher.apply(paintedPlate()),
          this.dropPin = this.patcher.apply(new THREE.MeshStandardMaterial()),
          this.filmPin = this.patcher.apply(new THREE.MeshStandardMaterial({ vertexColors: true })),
          this.patcher.apply(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide })),
          this.patcher.apply(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })),
          this.patcher.apply(new THREE.MeshPhysicalMaterial({ map: warmTex, vertexColors: true, clearcoat: 0.4 })),
        );
      }
      // A close hit puts instanced drops and a vertex-coloured film on the
      // hands. Their materials already exist here, but the view has its own
      // lights. Reuse the two dummy meshes without adding them to the rig.
      const background = DevFlags.warmContacts && !this.dynamicResolution.starved
        && this.renderer.extensions.has('KHR_parallel_shader_compile');
      const warmReturns = background && Gore6.warm && Gore6.firstPerson && DevFlags.vmBlood
        && DevFlags.closeSpatter && DevFlags.returnSpray;
      // Campaign casts already prepare their own wet plates in GearBlood.warm.
      if (background && Gore6.gearWarm && this.ctx && !this.ctx.campaign?.warmup) {
        contacts = contactPins(this.ctx, warmGeo, warmTex);
        warmInsts.push(contacts.batch);
      }
      warmGroup = new THREE.Group();
      // compile() visits every material in an array. Sharing the first three
      // basic pins across the three mesh types saves six UUID allocations,
      // exactly the two meshes and four materials used for the extra links.
      const pins = contacts ? [this.warmPinMats.slice(0, 3), ...this.warmPinMats.slice(3)] : this.warmPinMats;
      for (const mat of pins) {
        const mesh = new THREE.Mesh(warmGeo, mat);
        warmGroup.add(mesh);
        const inst = new THREE.InstancedMesh(warmGeo, mat, 1);
        warmInsts.push(inst);
        warmGroup.add(inst);
        const instColor = new THREE.InstancedMesh(warmGeo, mat, 1);
        instColor.setColorAt(0, new THREE.Color(1, 1, 1));
        warmInsts.push(instColor);
        warmGroup.add(instColor);
        if (warmReturns && mat === this.dropPin) warmView.push(instColor);
        // GearResidue draws unconnected beads on Low. Only the higher
        // presets join them with the vertex-coloured film.
        if (warmReturns && this.qualityLevel > 0 && mat === this.filmPin) warmView.push(mesh);
      }
      warmSkinned = new THREE.SkinnedMesh(warmGeo, this.warmPinMats[2]!);
      const bone = new THREE.Bone();
      warmSkinned.add(bone);
      warmSkinned.bind(new THREE.Skeleton([bone]));
      warmGroup.add(warmSkinned);
      this.scene.add(warmGroup);
    }
    try {
      this.renderer.setRenderTarget(this.sceneTarget);
      const pScene = this.renderer.compileAsync(this.scene, this.camera);
      const pView = this.renderer.compileAsync(this.viewScene, this.viewCamera);
      this.renderer.setRenderTarget(keepTarget);
      const doShadows = !this.shadowsWarmed;
      await Promise.all([
        pScene,
        pView,
        doShadows ? this.shadows.warm(this.renderer, this.scene) : Promise.resolve(),
      ]);
      if (warmView.length) {
        // Start the links behind the required batch. compileAsync would also
        // poll and wait for them. The rig only needs them on first contact.
        this.renderer.setRenderTarget(this.sceneTarget);
        for (const mesh of warmView) this.renderer.compile(mesh, this.viewCamera, this.viewScene);
      }
      if (contacts) {
        const { batch, single, split } = contacts;
        // The batch and the individual depth draw share world lights. Submit
        // only those two programs, without drawing or polling for completion.
        this.renderer.setRenderTarget(this.sceneTarget);
        this.renderer.compile(batch, this.camera, this.scene);
        // compile() reads geometry attributes, never uploads them. Reuse
        // this plain mesh on first sword focus, outside the loading path.
        single.removeFromParent();
        single.material = split;
        this.warmPinMats.push(batch.material, ...split);
        this.pendingSplit = single;
      }
      if (doPerms) this.permutationsWarmed = true;
      if (doShadows) this.shadowsWarmed = true;
    } finally {
      this.renderer.setRenderTarget(keepTarget);
      if (warmGroup) this.scene.remove(warmGroup);
      warmSkinned?.skeleton.dispose();
      for (const inst of warmInsts) inst.dispose();
      warmGeo?.dispose();
    }
  }

  get qualityLevel(): number { return QUALITY.indexOf(this.quality); }
  get ambientOcclusion(): boolean { return this.quality.ao && this.passes.ao; }

  setAdaptive(enabled: boolean): void {
    if (this.dynamicResolution.enabled === enabled) return;
    const scaled = this.dynamicResolution.scale !== 1;
    // Discard old timings and cooldowns. Restore the selected preset's full viewport immediately.
    this.dynamicResolution = new DynamicResolution(enabled);
    if (scaled) this.applyResolution();
  }

  setQuality(level: number): void {
    const next = QUALITY[Math.min(Math.max(Math.round(level), 0), QUALITY.length - 1)]!;
    if (next === this.quality) return;
    const lightsChanged = next.dynamicLights !== this.quality.dynamicLights;
    this.quality = next;
    this.patcher.setShadowTaps(next.shadowTaps);
    this.shadows.setSizes(next.shadowStatic, next.shadowDynamic);
    if (lightsChanged) this.pool.setCount(next.dynamicLights);
    this.gtao.setRoom(next.ssrSteps > 0 ? this.look?.roomShadow ?? 0 : 0);
    this.gtao.configure(next.aoSlices, next.aoSteps);
    this.ssr.configure(next.ssrSteps);
    this.fogPass.configure(next.fogSteps, this.pool.fogPosition, this.pool.fogColor, this.pool.opActiveLights);
    this.emissiveLines.setVisible(next.msaa === 0);
    if (this.decalSystem) {
      this.decalSystem.floor.tileLimit = next.bloodTiles;
      this.decalSystem.scorchFloor.tileLimit = next.bloodTiles;
      if (!safeGraphics && next.decalSheet !== this.worldMaterials.sheetScale) void this.resizeSheet(next.decalSheet);
      this.decalSystem.setCraterLimit(next.craters);
      if (next.craterFull !== this.craterFull) void this.loadCraterAtlas(next.craterFull);
    }
    this.resize();
    // Kick off parallel shader pre-compilation for any newly selected GTAO/post variant.
    void Promise.all([
      this.gtao.warm(this.renderer),
      next.ssrSteps ? this.ssr.warm(this.renderer) : undefined,
      this.combine.warm(this.renderer, this.hdrTarget),
      this.composite.warm(this.renderer),
    ]).catch(() => {});
  }

  private sheetJob = 0;
  private craterJob = 0;
  private craterFull: boolean | null = null;
  private craterTexture: THREE.Texture | null = null;

  /**
   * The crater atlas (`craterAtlas.ts`): one WebP, decoded off the main thread into an ImageBitmap, uploaded with its
   * mips before the first blast needs it. Low and Medium load the half-size file. A second call while one is under way wins.
   */
  private async loadCraterAtlas(full: boolean): Promise<void> {
    this.craterFull = full;
    const job = ++this.craterJob;
    const url = `${import.meta.env.BASE_URL}${full ? CRATER_ATLAS.file : CRATER_ATLAS.fileLow}`;
    try {
      const loader = new THREE.ImageBitmapLoader();
      loader.setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const bitmap = await loader.loadAsync(url);
      if (job !== this.craterJob || this.contextLost) {
        bitmap.close();
        return;
      }
      const tex = new THREE.Texture(bitmap);
      tex.name = 'craterAtlas';
      tex.flipY = false;
      tex.premultiplyAlpha = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      tex.needsUpdate = true;
      this.renderer.initTexture(tex);
      const old = this.craterTexture;
      this.craterTexture = tex;
      this.decalSystem?.setCraterAtlas(tex);
      if (old) {
        (old.image as ImageBitmap | undefined)?.close?.();
        old.dispose();
      }
    } catch (err) {
      console.warn('crater atlas failed to load', err);
    }
  }

  /**
   * The decal sheet at another size, for a quality level that asks for one. Baked in the background (its shaders compile
   * off the main thread) and swapped in when ready; a second change while one is under way wins.
   */
  private async resizeSheet(scale: number): Promise<void> {
    const job = ++this.sheetJob;
    const next = await this.worldMaterials.bakeSheet(scale);
    if (job !== this.sheetJob) {
      next.dispose();
      return;
    }
    const old = this.decalAtlas;
    this.decalAtlas = next;
    this.decalSystem.setAtlas(next);
    old.dispose();
  }

  /** Width of the decal sheet in use, in pixels: 2048 at full size. */
  get decalSheetWidth(): number {
    return (this.decalAtlas?.albedo.image as { width?: number } | undefined)?.width ?? 0;
  }

  /** Internal render size after quality and dynamic resolution. */
  renderSize(): { width: number; height: number; scale: number } {
    return { width: this.width, height: this.height, scale: this.dynamicResolution.scale };
  }

  /** Re-renders the cached whole-map shadow once, after the static world changes. */
  refreshStaticShadows(): void {
    this.shadows.invalidateStatic();
  }

  /**
   * Isolated cost of each post pass in milliseconds: every pass is repeated between GPU syncs and
   * the best round is kept, so it stays usable on a busy machine. Call between frames. Timer queries
   * cannot do this here: under ANGLE on Metal each one reads about 6 ms whatever the pass does.
   */
  measurePasses(rounds = 6, repeats = 8): Record<string, number> {
    const { renderer, camera } = this;
    const px = new Uint8Array(4);
    // Reading a target nothing has touched returns at once, so the sync is a real draw queued behind
    // the work, read back from its own one-pixel target.
    const probe = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    const tick = new FullscreenPass('out vec4 c; void main() { c = vec4(1.0); }', {});
    const sync = () => {
      tick.render(renderer, probe);
      renderer.readRenderTargetPixels(probe, 0, 0, 1, 1, px);
    };
    const time = (run: () => void): number => {
      let best = Infinity;
      for (let r = 0; r < rounds; r++) {
        sync();
        const start = performance.now();
        for (let i = 0; i < repeats; i++) run();
        sync();
        best = Math.min(best, (performance.now() - start) / repeats);
      }
      return Number(best.toFixed(3));
    };
    const depth = this.depthCopy.depthTexture!;
    const half = this.gtao.depth.texture;
    const empty = time(() => undefined);
    const results: Record<string, number> = {
      syncFloor: empty,
      depthPrep: time(() => this.gtao.renderDepth(renderer, depth, camera)),
      ao: time(() => this.gtao.renderAo(renderer, this.tanHalf)),
      fog: time(() => this.fogPass.render(renderer, half, camera, this.tanHalf, this.engine.opTime.value)),
      ssr: time(() => this.ssr.render(renderer, half, this.sceneTarget.texture, this.bloom.output, camera, this.tanHalf)),
      combine: time(() => this.combine.render(renderer, this.hdrColorOnly, this.sceneTarget.texture, depth, half, this.gtao.texture, this.fogPass.texture, this.ssr.texture, camera, 1, 1, 1)),
      bloom: time(() => this.bloom.render(renderer, this.hdrTarget)),
      composite: time(() => this.composite.render(renderer, this.hdrTarget.texture, this.bloom.output, this.width, this.height, 1, this.postState)),
    };
    let post = 0;
    for (const k of Object.keys(results)) if (k !== 'syncFloor') post += results[k]!;
    results.postTotal = Number(post.toFixed(3));
    probe.dispose();
    tick.dispose();
    return results;
  }

  drawCalls(): number {
    return this.lastCalls;
  }

  triangles(): number {
    return this.lastTriangles;
  }

  private drawXRay(realDt: number, worldFrame: number): void {
    const { renderer, scene, camera, xray, worldStatic } = this;
    const depth = this.depthCopy.depthTexture!;
    xray.drawSweep(renderer, this.hdrColorOnly, depth, camera, realDt);
    renderer.setRenderTarget(this.hdrColorOnly);
    scene.overrideMaterial = xray.material;
    this.listMode = 'xray';
    const prevMask = camera.layers.mask;
    camera.layers.set(XRAY_LAYER);
    if (worldStatic) worldStatic.visible = false;
    while (xray.next(depth, camera)) {
      const lit = xray.current!;
      for (const o of lit) o.layers.enable(XRAY_LAYER);
      const saved = renderer.info.render.frame;
      renderer.info.render.frame = worldFrame - 1;
      renderer.render(scene, camera);
      renderer.info.render.frame = saved;
      for (const o of lit) o.layers.disable(XRAY_LAYER);
    }
    if (worldStatic) worldStatic.visible = true;
    camera.layers.mask = prevMask;
    this.listMode = 'all';
    scene.overrideMaterial = null;
  }

  /** Lazily allocates execution-only depth-save targets and depth-fixup pass on first use. */
  private ensureViewOccTargets(): void {
    if (this.occWorldDepth && this.occPreDepth) return;
    const w = this.fullWidth;
    const h = this.fullHeight;
    const makeDepth = (): THREE.WebGLRenderTarget => {
      const dt = new THREE.DepthTexture(w, h, THREE.FloatType);
      dt.format = THREE.DepthFormat;
      dt.minFilter = dt.magFilter = THREE.NearestFilter;
      const rt = new THREE.WebGLRenderTarget(w, h, {
        format: THREE.RedFormat, type: THREE.UnsignedByteType, depthTexture: dt, depthBuffer: true, generateMipmaps: false,
      });
      rt.viewport.set(0, 0, this.width, this.height);
      this.renderer.initRenderTarget(rt);
      return rt;
    };
    this.occWorldDepth = makeDepth();
    this.occPreDepth = makeDepth();
    if (!this.viewOccDepthFix) {
      this.viewOccDepthFix = new FullscreenPass(VIEW_OCC_DEPTH_FIX_FRAG, {
        tWorld: { value: this.occWorldDepth.depthTexture },
        tPre: { value: this.occPreDepth.depthTexture },
        tAfter: { value: this.sceneTarget.depthTexture },
      });
      this.viewOccDepthFix.material.colorWrite = false;
      this.viewOccDepthFix.material.depthTest = true;
      this.viewOccDepthFix.material.depthFunc = THREE.AlwaysDepth;
      this.viewOccDepthFix.material.depthWrite = true;
    } else {
      this.viewOccDepthFix.uniforms.tWorld!.value = this.occWorldDepth.depthTexture;
      this.viewOccDepthFix.uniforms.tPre!.value = this.occPreDepth.depthTexture;
      this.viewOccDepthFix.uniforms.tAfter!.value = this.sceneTarget.depthTexture;
    }
  }

  /** Blits sceneTarget's active depth buffer (multisampled on Ultra, single-sampled otherwise) into `dst` without resolving color. */
  private blitSceneDepthTo(dst: THREE.WebGLRenderTarget): void {
    const { renderer } = this;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const state = renderer.state as THREE.WebGLState & {
      bindFramebuffer(target: number, framebuffer: WebGLFramebuffer | null): boolean;
    };
    const srcProps = renderer.properties.get(this.sceneTarget) as {
      __webglMultisampledFramebuffer?: WebGLFramebuffer;
      __webglFramebuffer?: WebGLFramebuffer;
    };
    const dstProps = renderer.properties.get(dst) as { __webglFramebuffer?: WebGLFramebuffer };
    const srcFbo = srcProps.__webglMultisampledFramebuffer ?? srcProps.__webglFramebuffer;
    const dstFbo = dstProps.__webglFramebuffer;
    if (!srcFbo || !dstFbo) return;
    const scissorOn = gl.isEnabled(gl.SCISSOR_TEST);
    if (scissorOn) gl.disable(gl.SCISSOR_TEST);
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, srcFbo);
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dstFbo);
    gl.blitFramebuffer(0, 0, this.width, this.height, 0, 0, this.width, this.height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    state.bindFramebuffer(gl.FRAMEBUFFER, srcFbo);
    if (scissorOn) gl.enable(gl.SCISSOR_TEST);
  }

  /**
   * Draws only the victim's visible opaque meshes depth-only into [0, VIEW_DEPTH_MAX] using the victim's
   * own materials (preserving wound displacement, skin/anatomy cutouts, and face settings), the world camera's pose,
   * and the viewmodel depth encoding.
   */
  private drawViewOccluderDepth(worldFrame: number): void {
    const root = this.viewOccluderRoot ?? this.stabRoot;
    if (!root) return;
    const batch = this.occluderBatch;
    if (batch.collect(root) === 0) return;

    const { renderer, scene, camera, viewCamera, worldStatic } = this;
    const cam = this.occluderCam;
    cam.matrixWorld.copy(camera.matrixWorld);
    cam.matrixWorldInverse.copy(camera.matrixWorldInverse);
    cam.position.setFromMatrixPosition(camera.matrixWorld);
    if (this.viewOccluderRoot) {
      cam.projectionMatrix.copy(viewCamera.projectionMatrix);
      cam.projectionMatrixInverse.copy(viewCamera.projectionMatrixInverse);
    } else {
      stabProjection(cam.projectionMatrix, camera.projectionMatrix, viewCamera.projectionMatrix, this.stabDepthScale);
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    }
    cam.layers.mask = OCCLUDER_MASK;

    const prevMode = this.listMode;
    const savedFrame = renderer.info.render.frame;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    this.listMode = 'occluder';
    if (worldStatic) worldStatic.visible = false;
    batch.beginDepthOnly(OCCLUDER_LAYER, 1, 2);
    try {
      gl.depthRange(0, VIEW_DEPTH_MAX);
      renderer.info.render.frame = worldFrame - 1;
      renderer.render(scene, cam);
    } finally {
      renderer.info.render.frame = savedFrame;
      gl.depthRange(0, 1);
      batch.endDepthOnly(OCCLUDER_LAYER);
      if (worldStatic) worldStatic.visible = true;
      this.listMode = prevMode;
    }
  }

  private drawShadow = (kind: ShadowPassKind, camera: THREE.Camera): void => {
    const dynamic = kind === 'dynamic';
    this.listMode = dynamic ? 'shadowDynamic' : 'shadowStatic';
    if (dynamic) {
      const casters = this.inTheSun(camera);
      if (casters.length > 0) this.flat.render(this.renderer, this.scene, camera, this.visibleWorldLights, casters);
    } else {
      this.renderer.render(this.scene, camera);
    }
    this.listMode = 'all';
  };

  /** Finish the normal world warm-up, then put the first menu frame on the canvas before boot ends. */
  async drawInitialBackdrop(): Promise<void> {
    if (!this.backdrop) return;
    for (let i = this.frames; i < BACKDROP_AFTER; i++) this.render();
    this.render();
    await waitForGpu(this.renderer.getContext() as WebGL2RenderingContext);
  }

  /** Draws `backdrop` through bloom and the composite only. A still one stops drawing once the canvas holds it. */
  private renderBackdrop(b: Backdrop): void {
    const { renderer } = this;
    if (b !== this.lastBackdrop) {
      this.lastBackdrop = b;
      this.backdropDraws = 0;
    }
    // Counted only while still, so a backdrop that goes still later is drawn in its still state before it stops.
    if (!b.still) this.backdropDraws = 0;
    else if (this.backdropDraws >= STILL_DRAWS) return;
    else this.backdropDraws++;
    this.fallbackClock.update();
    const realDt = this.ctx ? this.ctx.time.realDt : Math.min(this.fallbackClock.getDelta(), 0.05);
    const time = this.ctx ? this.ctx.time.realElapsed : this.fallbackClock.getElapsed();
    if (this.dynamicResolution.update(this.ctx?.time.displayDt || realDt)) this.applyResolution();
    renderer.info.reset();
    this.postState.update(realDt);
    // The scene target is the size of the HDR one and resolves its own MSAA, so bloom and the composite read it directly.
    renderer.setRenderTarget(this.sceneTarget);
    renderer.clear(true, true, false);
    renderer.render(b.scene, b.camera);
    if (this.passes.bloom) this.bloom.render(renderer, this.sceneTarget);
    this.composite.render(renderer, this.sceneTarget.texture, this.bloom.output, this.width, this.height, time, this.postState);
    this.lastCalls = renderer.info.render.calls;
    this.lastTriangles = renderer.info.render.triangles;
  }

  /** Run as a frame is drawn, after the scene's world matrices are up to date and before anything goes to the GPU. */
  readonly beforeDraw = new Set<() => void>();

  /**
   * A frame that is not drawn (a test page between its drawn frames, core/proofmode.ts). Everything in render() that game
   * code reads or that counts time still happens: the scenes' world matrices, the live lights' lifetimes, the post
   * effects' pulses, and the one-frame X-ray list is dropped. Nothing is sent to the GPU.
   */
  settle(): void {
    const { scene, camera, viewScene, viewCamera } = this;
    if (camera.parent === null) camera.updateMatrixWorld();
    if (viewCamera.parent === null) viewCamera.updateMatrixWorld();
    scene.updateMatrixWorld();
    viewScene.updateMatrixWorld();
    if (!this.ctx) return;
    this.pool.update(this.ctx.time.dt, camera, viewCamera);
    this.postState.update(this.ctx.time.realDt);
    this.xray.clear();
  }

  /** Collects visible lights and dynamic shadow casters under a node with a custom `updateMatrixWorld` override. */
  private collectSubtreeDynamic(obj: THREE.Object3D, lightsOut: THREE.Object3D[], castersOut: THREE.Object3D[] | null): void {
    if (!obj.visible) return;
    if (castersOut && obj.userData.autoBatch) this.propBatcher.collect(obj);
    if ((obj as THREE.Light).isLight) lightsOut.push(obj);
    if (castersOut !== null && obj.castShadow && obj.userData.staticShadow !== true && (obj as THREE.Mesh).isMesh) {
      castersOut.push(obj);
    }
    if (castersOut !== null && isDrawn(obj)) this.drawables.push(obj);
    const children = obj.children;
    for (let i = 0, l = children.length; i < l; i++) {
      this.collectSubtreeDynamic(children[i]!, lightsOut, castersOut);
    }
  }

  /**
   * Updates world matrices only for visible subtrees (skipping frozen `worldStatic` and hidden pools/rigs),
   * propagating `matrixWorldNeedsUpdate` to skipped hidden nodes so they stay exact when later shown,
   * while collecting visible lights and dynamic shadow casters in the same single pass.
   */
  private updateVisibleMatrices(
    obj: THREE.Object3D,
    force: boolean,
    lightsOut: THREE.Object3D[],
    castersOut: THREE.Object3D[] | null,
  ): void {
    if (!obj.visible) {
      if (force) obj.matrixWorldNeedsUpdate = true;
      return;
    }
    // Prop transforms are already in world space. syncCollected() emits their current
    // shadow casters after updating the instances.
    if (obj === this.worldStatic || obj === this.propBatcher.group) return;
    if (obj.updateMatrixWorld !== PROTO_UPDATE_MATRIX_WORLD) {
      obj.updateMatrixWorld(force);
      this.collectSubtreeDynamic(obj, lightsOut, castersOut);
      return;
    }
    if (castersOut && obj.userData.autoBatch) this.propBatcher.collect(obj);
    if ((obj as THREE.Light).isLight) lightsOut.push(obj);
    if (castersOut !== null && obj.castShadow && obj.userData.staticShadow !== true && (obj as THREE.Mesh).isMesh) {
      castersOut.push(obj);
    }
    if (castersOut !== null && isDrawn(obj)) this.drawables.push(obj);
    if (obj.matrixAutoUpdate) obj.updateMatrix();
    if (obj.matrixWorldNeedsUpdate || force) {
      if (obj.matrixWorldAutoUpdate) {
        if (obj.parent === null) obj.matrixWorld.copy(obj.matrix);
        else obj.matrixWorld.multiplyMatrices(obj.parent.matrixWorld, obj.matrix);
      }
      obj.matrixWorldNeedsUpdate = false;
      force = true;
    }
    const children = obj.children;
    for (let i = 0, l = children.length; i < l; i++) {
      const child = children[i]!;
      if (child.matrixWorldAutoUpdate || force) {
        this.updateVisibleMatrices(child, force, lightsOut, castersOut);
      } else if (child.visible) {
        this.collectSubtreeDynamic(child, lightsOut, castersOut);
      }
    }
  }

  /** Iterates root children directly so external wrappers on `scene.updateMatrixWorld` never bypass light collection. */
  private updateSceneMatrices(
    root: THREE.Scene,
    lightsOut: THREE.Object3D[],
    castersOut: THREE.Object3D[] | null,
  ): void {
    lightsOut.length = 0;
    if (castersOut !== null) castersOut.length = this.drawables.length = 0;
    const children = root.children;
    for (let i = 0, l = children.length; i < l; i++) {
      this.updateVisibleMatrices(children[i]!, false, lightsOut, castersOut);
    }
  }

  /** What of `drawables` is drawn into the world: not what is wholly behind the world already (`culling.ts`). */
  private inSight(): readonly THREE.Object3D[] {
    const { drawables, drawn, hidden, eye, frustum } = this;
    this.skipped.hidden = 0;
    if (!this.passes.hide) return drawables;
    frustum.setFromProjectionMatrix(_viewProjection.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    drawn.length = 0;
    for (let i = 0, l = drawables.length; i < l; i++) {
      const o = drawables[i]!;
      if (isPlacedPieces(o)) {
        if (anyPiece(o as THREE.InstancedMesh, this.canSee)) drawn.push(o);
        else this.skipped.hidden++;
        continue;
      }
      const ball = drawnOverAll(o) ? null : ballOf(o);
      if (ball && hidden.test(ball.center.x, ball.center.y, ball.center.z, ball.radius, eye)) this.skipped.hidden++;
      else drawn.push(o);
    }
    return drawn;
  }

  private readonly frustum = new THREE.Frustum();
  /** A ball in view and not known to be hidden. */
  private readonly canSee = (x: number, y: number, z: number, radius: number): boolean => {
    _seen.center.set(x, y, z);
    _seen.radius = radius;
    return this.frustum.intersectsSphere(_seen) && !this.hidden.test(x, y, z, radius, this.eye);
  };

  private readonly canShade = (x: number, y: number, z: number, radius: number): boolean => !this.shade.test(x, y, z, radius);

  /** What of the moving casters can throw a shadow at all: not what stands in the still world's shadow. */
  private inTheSun(camera: THREE.Camera): readonly THREE.Object3D[] {
    const { shade, shadowed } = this, casters = this.visibleDynamicShadowCasters, on = this.passes.shade;
    shadowed.length = 0;
    this.skipped.shaded = 0;
    for (let i = 0, l = casters.length; i < l; i++) {
      const o = casters[i]!;
      if (!o.layers.test(camera.layers)) continue;
      const ball = on ? ballOf(o) : null;
      const lit = !on || (isPlacedPieces(o) ? anyPiece(o as THREE.InstancedMesh, this.canShade)
        : !ball || !shade.test(ball.center.x, ball.center.y, ball.center.z, ball.radius));
      if (lit) shadowed.push(o);
      else this.skipped.shaded++;
    }
    return shadowed;
  }

  private readonly decalOnly: THREE.Object3D[] = [];

  render(): void {
    requireContext(this.renderer.getContext());
    if (!this.plateMotion.active || !this.ctx) return this.renderFrame();
    try {
      this.plateMotion.begin(this.ctx.time.elapsed);
      this.renderFrame();
    } finally {
      this.plateMotion.end();
    }
  }

  private drawWorld(things: readonly THREE.Object3D[]): void {
    this.whole[0] = this.worldStatic;
    this.whole[1] = this.propBatcher.group;
    this.flat.render(this.renderer, this.scene, this.camera, this.visibleWorldLights, things, this.whole);
  }

  private readonly whole: (THREE.Object3D | null)[] = [null, null];

  private renderFrame(): void {
    if (this.backdrop && this.frames >= BACKDROP_AFTER) {
      this.renderBackdrop(this.backdrop);
      return;
    }
    this.lastBackdrop = null;
    const { renderer, scene, camera, viewScene, viewCamera, engine } = this;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    this.fallbackClock.update();
    const realDt = this.ctx ? this.ctx.time.realDt : Math.min(this.fallbackClock.getDelta(), 0.05);
    const worldDt = this.ctx ? this.ctx.time.dt : realDt;
    const time = this.ctx ? this.ctx.time.realElapsed : this.fallbackClock.getElapsed();

    if (this.dynamicResolution.update(this.ctx?.time.displayDt || realDt)) this.applyResolution();

    renderer.info.reset();
    if (camera.parent === null) camera.updateMatrixWorld();
    if (viewCamera.parent === null) viewCamera.updateMatrixWorld();
    this.hidden.poll();
    this.shade.poll(renderer);
    this.shaders.on = this.ctx?.game?.state === 'playing';
    this.shaders.start(this.sceneTarget);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.propBatcher.beginFrame();
    this.updateSceneMatrices(scene, this.visibleWorldLights, this.visibleDynamicShadowCasters);
    // What must sit exactly on something that moved this frame (a charge on a body or a vehicle) is put there now.
    for (const settle of this.beforeDraw) settle();
    this.propBatcher.syncCollected(scene, camera, this.visibleDynamicShadowCasters);
    this.updateSceneMatrices(viewScene, this.visibleViewLights, null);
    engine.opCamToWorld.value.copy(camera.matrixWorld);
    engine.opTime.value = time;
    this.sky.update(time);
    this.pool.update(worldDt, camera, viewCamera);
    this.postState.update(realDt);

    // Directional lights are stored in eye space, so the viewmodel's moon must match the world's.
    this.viewMoon.position.copy(engine.opMoonDir.value).transformDirection(camera.matrixWorldInverse).transformDirection(viewCamera.matrixWorld).multiplyScalar(10);
    this.viewMoon.target.position.set(0, 0, 0);
    this.viewMoon.target.position.setFromMatrixPosition(viewCamera.matrixWorld);
    this.viewMoon.position.add(this.viewMoon.target.position);
    this.viewMoon.updateMatrixWorld();
    this.viewMoon.target.updateMatrixWorld();

    engine.opShadowAmount.value = this.passes.shadows ? 1 : 0;
    const baseFrame = renderer.info.render.frame;
    if (this.passes.shadows) this.shadows.update(renderer, camera, scene, this.drawShadow);
    const shadowRan = renderer.info.render.frame > baseFrame;
    let worldFrame = renderer.info.render.frame;

    // Viewmodel first, in a sliver of the depth range, then the world in the same target. One MSAA
    // surface and one resolve serve both, and the tiler never shades world pixels behind the gun.
    // During an execution or a stab, all three passes (opaque world -> victim
    // depth prepass -> opaque viewmodel) still share `sceneTarget`'s single MSAA surface and resolve,
    // preserving full 4x MSAA on Ultra while hiding viewmodel pixels behind the victim's real geometry.
    const sight = this.inSight();
    const occlude = (this.viewOccluderRoot !== null || this.stabRoot !== null) && viewScene.visible;
    if (occlude) this.ensureViewOccTargets();
    const target = this.sceneTarget;
    renderer.setRenderTarget(target);
    renderer.clear(true, true, false);
    this.listMode = 'opaque';
    this.cachedWorldTrans.length = 0;
    this.cachedViewTrans.length = 0;
    let viewFrame: number;
    if (occlude) {
      const samples = target.samples;
      target.samples = 0;
      try {
        this.transCapture = this.cachedWorldTrans;
        if (shadowRan) {
          const saved = renderer.info.render.frame;
          renderer.info.render.frame = worldFrame - 1;
          this.drawWorld(sight);
          renderer.info.render.frame = saved;
        } else {
          this.drawWorld(sight);
          worldFrame = renderer.info.render.frame;
        }
        this.transCapture = null;
        this.blitSceneDepthTo(this.occWorldDepth!);
        renderer.state.buffers.depth.setMask(true);
        renderer.clear(false, true, false);
        this.drawViewOccluderDepth(worldFrame);
        this.blitSceneDepthTo(this.occPreDepth!);
      } finally {
        this.transCapture = null;
        target.samples = samples;
      }
      gl.depthRange(0, VIEW_DEPTH_MAX);
      engine.opViewPass.value = 1;
      this.transCapture = this.cachedViewTrans;
      renderer.render(viewScene, viewCamera);
      this.transCapture = null;
      viewFrame = renderer.info.render.frame;
      engine.opViewPass.value = 0;
      gl.depthRange(0, 1);
      this.viewOccDepthFix!.render(renderer, this.depthCopy, true);
      requireContext(gl);
      renderer.copyTextureToTexture(this.depthCopy.depthTexture!, this.sceneTarget.depthTexture!, this.depthRegion);
    } else {
      // three resolves and invalidates at the end of every render(). Hiding the sample count for this
      // one call keeps the multisampled colour alive for the world pass that follows.
      const samples = target.samples;
      target.samples = 0;
      gl.depthRange(0, VIEW_DEPTH_MAX);
      engine.opViewPass.value = 1;
      this.transCapture = this.cachedViewTrans;
      renderer.render(viewScene, viewCamera);
      this.transCapture = null;
      viewFrame = renderer.info.render.frame;
      engine.opViewPass.value = 0;
      gl.depthRange(0, 1);
      target.samples = samples;
      this.transCapture = this.cachedWorldTrans;
      if (shadowRan) {
        // Reuse the dynamic shadow pass's frame counter so WebGLObjects skips re-updating skeletons and buffers.
        const saved = renderer.info.render.frame;
        renderer.info.render.frame = worldFrame - 1;
        this.drawWorld(sight);
        renderer.info.render.frame = saved;
      } else {
        this.drawWorld(sight);
        worldFrame = renderer.info.render.frame;
      }
      this.transCapture = null;
      requireContext(gl);
      renderer.copyTextureToTexture(this.sceneTarget.depthTexture!, this.depthCopy.depthTexture!, this.depthRegion);
    }

    if (this.passes.hide && this.drawables.length > HIDE_FROM) this.hidden.capture(renderer, this.depthCopy.depthTexture!, this.width, this.height, camera, this.skipped.hidden);
    else this.hidden.reset();
    // Dried stains and charred scorch footprints go into floor tiles before the decals are drawn.
    this.decalSystem.floor.flush(renderer);
    this.decalSystem.scorchFloor.flush(renderer);
    this.decalSystem.update(this.ctx ? this.ctx.time.elapsed : time, this.depthCopy.depthTexture!, camera);
    if (this.passes.decals && this.decalSystem.mesh.count > 0) {
      renderer.setRenderTarget(this.decalTarget);
      this.listMode = 'decals';
      const prevMask = camera.layers.mask;
      camera.layers.set(DECAL_LAYER);
      this.decalOnly[0] = this.decalSystem.mesh;
      this.flat.render(renderer, scene, camera, this.visibleWorldLights, this.decalOnly);
      camera.layers.mask = prevMask;
    }

    // AO and fog work from depth alone, so they run before anything transparent is drawn.
    const q = this.quality;
    const depth = this.depthCopy.depthTexture!;
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    this.tanHalf.set(t * camera.aspect, t);
    const aoOn = this.ambientOcclusion;
    const fogOn = q.fog && this.passes.fog;
    const ssrOn = q.ssrSteps > 0 && this.passes.ssr && this.frames > 0;
    if (aoOn || fogOn || ssrOn) this.gtao.renderDepth(renderer, depth, camera);
    if (aoOn) this.gtao.renderAo(renderer, this.tanHalf);
    if (fogOn) this.fogPass.render(renderer, this.gtao.depth.texture, camera, this.tanHalf, time);
    if (ssrOn) this.ssr.render(renderer, this.gtao.depth.texture, this.sceneTarget.texture, this.hdrTarget.texture, camera, this.tanHalf);
    // Render Combine directly into hdrTarget (which shares sceneTarget's depth attachment while Combine reads depthCopy),
    // so Combine + Transparent stay in one TBDR tile pass without storing and reloading hdrTarget's RGBA16F buffer.
    this.combine.render(renderer, this.hdrTarget, this.sceneTarget.texture, depth, this.gtao.depth.texture, this.gtao.texture, this.fogPass.texture, this.ssr.texture, camera, aoOn ? 1 : 0, fogOn ? 1 : 0, ssrOn ? this.look?.wet ?? 1 : 0);

    // Transparent pass into the resolved image, against the world's depth (already bound in hdrTarget).
    engine.opFogTex.value = this.fogPass.texture;
    renderer.setRenderTarget(this.hdrTarget);
    this.listMode = 'transparent';
    const savedTransparent = renderer.info.render.frame;
    if (this.cachedWorldTrans.length > 0) {
      renderer.info.render.frame = worldFrame - 1;
      this.flat.render(renderer, scene, camera, this.visibleWorldLights, this.cachedWorldTrans);
    }
    if (occlude) this.drawViewOccluderDepth(worldFrame);
    if (this.cachedViewTrans.length > 0) {
      renderer.info.render.frame = viewFrame - 1;
      gl.depthRange(0, VIEW_DEPTH_MAX);
      engine.opViewPass.value = 1;
      this.flat.render(renderer, viewScene, viewCamera, this.visibleViewLights, this.cachedViewTrans);
      engine.opViewPass.value = 0;
      gl.depthRange(0, 1);
    }
    renderer.info.render.frame = savedTransparent;
    this.listMode = 'all';
    // Nothing reads hdrTarget's hardware depth attachment after transparents; discard it to save a TBDR depth store.
    gl.invalidateFramebuffer(gl.FRAMEBUFFER, INVALIDATE_DEPTH);

    if (this.xray.busy) this.drawXRay(realDt, worldFrame);

    if (this.passes.bloom) this.bloom.render(renderer, this.hdrTarget);
    this.composite.render(renderer, this.hdrTarget.texture, this.bloom.output, this.width, this.height, time, this.postState);

    if (q.ssrSteps > 0) this.ssr.endFrame(camera, this.hdrTarget);
    this.frames++;
    this.lastCalls = renderer.info.render.calls;
    this.lastTriangles = renderer.info.render.triangles;
  }
}
