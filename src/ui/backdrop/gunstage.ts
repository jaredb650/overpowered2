/**
 * Procurement's floating gun studio: the gun in focus over a dark studio backdrop, drawn by the renderer in place of the world
 * (`Renderer.backdrop`) while the menu is up. Clones the first-person model at rest so it shares geometry and materials.
 *
 * When a mod is hovered, the gun eases smoothly to a slot viewing angle (sights slightly from above, muzzle and barrel side-on)
 * and holds there; otherwise it drifts gently around a three-quarter side profile so it is never edge-on. Roll is always zero.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Ctx } from '../../core/contracts';
import type { ModId, WeaponId } from '../../core/gameplay';
import type { Backdrop } from '../../render/Renderer';
import type { ModDef } from '../../weapons/mods';
import type { ViewDef } from '../../weapons/viewmodels/def';
import { dressModel, restingModel } from '../../weapons/viewmodels/rest';
import { slotViewAngle, type GunPose } from '../screens/catalogue';

interface RendererHook {
  backdrop: Backdrop | null;
  renderer?: THREE.WebGLRenderer;
}

/** Screen area reserved for the floating gun, as fractions of the viewport from top-left. */
export interface StageArea {
  x: number;
  y: number;
  w: number;
  h: number;
  spanW?: number;
  spanH?: number;
}

/** Default open area: right of the sidebar, above the Weapons card. */
const DEFAULT_AREA: StageArea = { x: 0.65, y: 0.34, w: 0.68, h: 0.56 };
const FOV = 26;
/** Share of the area's width the gun spans when framed. */
const SPAN_W = 0.64;
/** Extra margin kept around the measured build so lens perspective and the slot-view tilt never touch the area edge. */
const FIT_MARGIN = 1.04;
/** Upper bound on the share of the area's height so tall guns and akimbo twins never clip into text. */
const SPAN_H = 0.78;
/** Exponential ease speed (1/s) when turning toward a hovered slot's viewing angle. */
const EASE = 7.0;

interface CachedGun {
  root: THREE.Object3D;
  /** Visible stock gun bounding length (along barrel/width) and height, ignoring hidden mod parts. */
  length: number;
  height: number;
  size: number;
}

/** Measures the world-space bounding box of currently visible meshes inside `root`. */
function visibleBounds(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();
  const walk = (obj: THREE.Object3D) => {
    if (!obj.visible) return;
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      if (mesh.geometry.boundingBox) {
        tmp.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
        box.union(tmp);
      }
    }
    for (const child of obj.children) walk(child);
  };
  walk(root);
  return box;
}

/** Half extents of the visible meshes under `root`, measured in `frame`'s local space, about `frame`'s origin. */
function visibleHalfExtents(root: THREE.Object3D, frame: THREE.Object3D): THREE.Vector3 {
  frame.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(frame.matrixWorld).invert();
  const m = new THREE.Matrix4();
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();
  const walk = (obj: THREE.Object3D) => {
    if (!obj.visible) return;
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      if (mesh.geometry.boundingBox) {
        m.multiplyMatrices(inv, mesh.matrixWorld);
        tmp.copy(mesh.geometry.boundingBox).applyMatrix4(m);
        box.union(tmp);
      }
    }
    for (const child of obj.children) walk(child);
  };
  walk(root);
  if (box.isEmpty()) return new THREE.Vector3();
  return new THREE.Vector3(
    Math.max(Math.abs(box.min.x), Math.abs(box.max.x)),
    Math.max(Math.abs(box.min.y), Math.abs(box.max.y)),
    Math.max(Math.abs(box.min.z), Math.abs(box.max.z)),
  );
}

/** Guns whose left side is the one to see, shown muzzle to the left: the Sabot's darts and the Auger's tray of rounds hang on it. */
const LEFT_FACED: ReadonlySet<WeaponId> = new Set<WeaponId>(['sabot', 'auger']);

export class GunStage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.01, 50);
  private readonly hook: Backdrop = { scene: this.scene, camera: this.camera, still: false };
  private readonly turntable = new THREE.Group();
  private readonly clones = new Map<WeaponId, CachedGun>();
  private shown: WeaponId | null = null;
  private area: StageArea = { ...DEFAULT_AREA };
  private bgTex: THREE.CanvasTexture | null = null;
  private env: THREE.WebGLRenderTarget | null = null;
  private on = false;
  /** Akimbo is in the set shown: a second gun lies under the first (`twin`). */
  private twinOn = false;
  /** Current turntable yaw (offset from side-on `-PI/2`) and pitch (positive tilts top toward camera). Roll is always 0. */
  private yaw = 0;
  private pitch = 0.14;
  private driftTime = 0;
  /** Locked viewing angle while hovering a mod slot; null returns to slow gentle drift. */
  private targetPose: GunPose | null = null;
  private lastW = 0;
  private lastH = 0;
  /** Camera distance now and where it is easing to (a hovered mod can add parts, e.g. a long magazine, that change the fit). */
  private dist = 4;
  private distTarget = 4;
  /** Half extents of the build shown, in the turntable's own space (what `frame` fits). */
  private fit = new THREE.Vector3(0.2, 0.08, 0.2);

  constructor(private readonly ctx: Ctx) {
    this.setBackdrop();
    const key = new THREE.DirectionalLight(0xfff1de, 3.2);
    key.position.set(-1.2, 1.6, 2);
    const rim = new THREE.DirectionalLight(0x8fd4ff, 2.2);
    rim.position.set(1.5, 0.8, -2);
    const under = new THREE.DirectionalLight(0xffb070, 0.5);
    under.position.set(0.4, -1.2, 1);
    this.scene.add(key, rim, under, new THREE.AmbientLight(0x9db0bd, 0.25), this.turntable);
    this.turntable.rotation.order = 'XYZ';
    this.turntable.rotation.set(this.pitch, -Math.PI / 2, 0);
  }

  private get renderHook(): RendererHook {
    return this.ctx.render as unknown as RendererHook;
  }

  get active(): boolean { return this.on; }

  /** Puts the studio up in place of the world, or takes it down. */
  set active(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    if (on) this.environment();
    const hook = this.renderHook;
    if (on) hook.backdrop = this.hook;
    else if (hook.backdrop === this.hook) hook.backdrop = null;
  }

  /** Positions and sizes the floating gun inside a screen area (fractions of viewport width/height). */
  setArea(area: StageArea = DEFAULT_AREA): void {
    const changed = Math.abs(area.x - this.area.x) > 0.002
      || Math.abs(area.y - this.area.y) > 0.002
      || Math.abs(area.w - this.area.w) > 0.002
      || Math.abs(area.h - this.area.h) > 0.002
      || (area.spanW ?? SPAN_W) !== (this.area.spanW ?? SPAN_W)
      || (area.spanH ?? SPAN_H) !== (this.area.spanH ?? SPAN_H);
    if (!changed) return;
    this.area = { ...area };
    this.lastW = 0;
    this.lastH = 0;
    this.setBackdrop();
    this.aspect();
    if (this.shown) {
      const c = this.clones.get(this.shown);
      if (c) this.frame(c);
    }
  }

  /** Eases the gun to an angle showing `slot` and holds it there; null resumes gentle drift. */
  focusSlot(slot: NonNullable<ModDef['slot']> | 'free' | null): void {
    this.targetPose = slot ? slotViewAngle(slot) : null;
  }

  /** Current turntable angles (read-only, for browser proofs and telemetry). */
  get pose(): { yaw: number; pitch: number; roll: number } {
    return { yaw: this.yaw, pitch: this.pitch, roll: this.turntable.rotation.z };
  }

  /** The gun on the turntable, with `mods` fitted on it (and its other mods off). */
  show(id: WeaponId, mods: ReadonlySet<ModId>): void {
    const def = this.defs()[id];
    if (!def) return;
    const prevShown = this.shown;
    this.twinOn = mods.has(`${id}Akimbo` as ModId);
    const c = this.clone(id, def);
    if (this.shown !== id) {
      this.turntable.clear();
      this.turntable.add(c.root);
      this.shown = id;
      this.driftTime = 0;
      if (!this.targetPose) {
        this.yaw = 0;
        this.pitch = 0.14;
      }
    }
    dressModel(c.root, def, mods);
    this.twin();
    // Fit the build as dressed (long magazines, shields, a twin gun), not the stock gun, so nothing runs out of its area.
    this.fit.copy(visibleHalfExtents(c.root, this.turntable));
    this.frame(c, this.shown !== prevShown);
  }

  update(dt: number): void {
    if (!this.on) return;
    const step = Math.min(Math.max(dt, 0), 0.1);
    const k = 1 - Math.exp(-step * EASE);
    if (this.targetPose) {
      this.yaw += (this.targetPose.yaw - this.yaw) * k;
      this.pitch += (this.targetPose.pitch - this.pitch) * k;
    } else {
      this.driftTime += step;
      const driftYaw = Math.sin(this.driftTime * 0.52) * 0.34;
      const driftPitch = 0.14 + Math.cos(this.driftTime * 0.34) * 0.035;
      this.yaw += (driftYaw - this.yaw) * Math.min(1, k * 0.6);
      this.pitch += (driftPitch - this.pitch) * Math.min(1, k * 0.6);
    }
    this.twin();
    if (Math.abs(this.dist - this.distTarget) > 1e-4) {
      this.dist += (this.distTarget - this.dist) * k;
      this.camera.position.set(0, 0, this.dist);
      this.camera.lookAt(0, 0, 0);
    }
    // Side on, muzzle to the right, tilted purely toward/away from viewer; never roll or twist.
    this.turntable.rotation.x = this.pitch;
    this.turntable.rotation.y = (this.shown && LEFT_FACED.has(this.shown) ? Math.PI : 0) - Math.PI / 2 + this.yaw;
    this.turntable.rotation.z = 0;
    if (this.aspect() && this.shown) {
      const c = this.clones.get(this.shown);
      if (c) this.frame(c);
    }
  }

  /**
   * Akimbo: a copy of the gun on the turntable beside it and lower, so side on it shows under the first and the turntable never
   * hides one behind the other. Its parts show and sit as the gun's do, so it wears the same mods.
   */
  private twin(): void {
    const cached = this.shown ? this.clones.get(this.shown) : undefined;
    if (!cached) return;
    const holder = cached.root;
    const gun = holder.children[0]!;
    let copy = holder.children[1];
    if (!this.twinOn) {
      if (copy) holder.remove(copy);
      holder.position.y = 0;
      return;
    }
    if (!copy) {
      const size = cached.length;
      copy = gun.clone();
      copy.position.x += size * 0.2;
      copy.position.y -= size * 0.26;
      holder.add(copy);
      holder.position.y = size * 0.08;
    }
    const from: THREE.Object3D[] = [];
    gun.traverse(o => { from.push(o); });
    let i = 0;
    copy.traverse(o => {
      const src = from[i++];
      if (!src || o === copy) return;
      o.visible = src.visible;
      o.position.copy(src.position);
      o.quaternion.copy(src.quaternion);
    });
  }

  private defs(): Record<string, ViewDef> {
    return (this.ctx.viewmodel as unknown as { allDefs?: Record<string, ViewDef> }).allDefs ?? {};
  }

  /** The model at rest, cloned once and centred on its visible stock geometry so hidden mod parts never shrink it. */
  private clone(id: WeaponId, def: ViewDef): CachedGun {
    const have = this.clones.get(id);
    if (have) return have;
    const base = restingModel(id, def);
    dressModel(base.root, def, new Set());
    const vis = visibleBounds(base.root);
    let length = base.size;
    let height = base.size * 0.45;
    if (!vis.isEmpty()) {
      const sz = vis.getSize(new THREE.Vector3());
      const centre = vis.getCenter(new THREE.Vector3());
      // Re-centre on the visible stock gun (hidden suppressors/magazines no longer bias the pivot).
      base.root.children[0]!.position.sub(centre);
      length = Math.max(sz.z, sz.x, 0.08);
      height = Math.max(sz.y, length * 0.28);
    }
    const out: CachedGun = { root: base.root, length, height, size: Math.max(length, height) };
    this.clones.set(id, out);
    return out;
  }

  /**
   * Frames the build as dressed (`this.fit`) inside its area: `spanW`/`spanH` of the area's width/height at most, with room for
   * the nearest face (perspective) and for the slot-view tilt. `snap` jumps the camera there; otherwise `update` eases it.
   */
  private frame(_c: CachedGun, snap = true): void {
    this.aspect();
    const halfH = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const halfW = halfH * this.camera.aspect;
    const spanW = this.area.spanW ?? SPAN_W;
    const spanH = this.area.spanH ?? SPAN_H;
    const f = this.fit;
    const halfLen = Math.max(f.x, f.z, 0.04);
    const depth = Math.min(f.x, f.z);
    // Turning (drift reaches ~0.34 rad of yaw) swings some depth sideways the same way.
    // The tallest tilt a slot view uses is ~0.35 rad: part of the gun's depth then stands up on screen.
    const halfUp = (f.y + depth * 0.35) * FIT_MARGIN;
    const distW = ((halfLen + depth * 0.34) * FIT_MARGIN) / (halfW * this.area.w * spanW);
    const distH = halfUp / (halfH * this.area.h * spanH);
    this.distTarget = Math.max(distW, distH) + depth;
    if (snap) this.dist = this.distTarget;
    this.camera.position.set(0, 0, this.dist);
    this.camera.lookAt(0, 0, 0);
  }

  /** Updates canvas aspect and lens shift to place the gun at `this.area`. Returns true if dimensions changed. */
  private aspect(): boolean {
    const w = typeof innerWidth === 'number' ? innerWidth : 1440;
    const h = typeof innerHeight === 'number' ? innerHeight : 900;
    const c = this.camera;
    if (w !== this.lastW || h !== this.lastH || !c.view) {
      this.lastW = w;
      this.lastH = h;
      c.aspect = w / h;
      c.setViewOffset(w, h, (0.5 - this.area.x) * w, (0.5 - this.area.y) * h, w, h);
      return true;
    }
    return false;
  }

  private setBackdrop(): void {
    if (this.bgTex) {
      this.bgTex.dispose();
      this.bgTex = null;
    }
    const bg = backdropTexture(this.area.x, this.area.y);
    if (bg instanceof THREE.CanvasTexture) this.bgTex = bg;
    this.scene.background = bg;
  }

  /** A studio's reflections, so the steel and the chrome have something in them. Made once, the first time it is shown. */
  private environment(): void {
    const renderer = this.renderHook.renderer;
    if (this.env || !renderer) return;
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.env = pmrem.fromScene(new RoomEnvironment(), 0.04);
    pmrem.dispose();
    this.scene.environment = this.env.texture;
    this.scene.environmentIntensity = 0.85;
  }
}

/** Near black at the edges, a dim steel pool behind the gun. */
function backdropTexture(spotX: number, spotY: number): THREE.Texture | THREE.Color {
  if (typeof document === 'undefined') return new THREE.Color(0x07090c);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 144;
  const g = canvas.getContext('2d')!;
  const grad = g.createRadialGradient(256 * spotX, 144 * spotY, 4, 256 * spotX, 144 * spotY, 175);
  grad.addColorStop(0, '#26313b');
  grad.addColorStop(0.45, '#10161c');
  grad.addColorStop(1, '#040507');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 144);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
