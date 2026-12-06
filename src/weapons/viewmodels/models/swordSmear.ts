/**
 * The katana's light and motion marks in first person, drawn in the eye's frame so they hang where the blade passed in view:
 *
 * - `follow(look)`: the ribbon behind the moving blade, between the blade's root (10 cm out from the guard) and its tip over
 *   the last `look.life` seconds. Call it each frame with the look wanted now; the blade is sampled as it is drawn.
 * - `fan(rootA, tipA, rootB, tipB, look)`: one fan between two blade positions (in view space, metres), for a blade that
 *   jumps in one frame. Pool of four; the oldest goes first.
 * - `glint(at, size, ms)`: a short bright star at a point (view space), `size` metres across, for `ms` milliseconds. Pool of four.
 * - `where(root, tip)`: the blade's root and tip in view space as last drawn, to start a fan from.
 *
 * Built from the energy blade's swing trail (once in sword.ts), which it still draws: the energy blade follows with
 * `ENERGY_TRAIL`. The steel blade follows with `STEEL_TRAIL`, whose `bright` is 0, so it draws nothing until a clip turns
 * it up. Kept beside the model, not in it, so the shop's studio clone of the model carries none of it. Everything ages on
 * the viewmodel's clock (`clock.t`, set each frame), so a pause holds it where it is.
 */
import * as THREE from 'three';

/** How a mark looks: linear colour (past 1 for the bloom), seconds it lasts, share of the blade it covers from the tip, and a gain. */
export interface SmearLook {
  color: readonly [number, number, number];
  life: number;
  width: number;
  bright: number;
}

/** The energy blade's trail, as it always was. */
export const ENERGY_TRAIL: SmearLook = { color: [0.18, 0.7, 2.0], life: 0.11, width: 1, bright: 1 };
/** The steel blade's ribbon: warm white, off until a clip turns `bright` up. */
export const STEEL_TRAIL: SmearLook = { color: [1.6, 1.45, 1.25], life: 0.09, width: 1, bright: 0 };

/** A blade the ribbon can follow: its object, and its root and tip in that object's frame. The first one shown is used. */
export interface SmearBlade {
  obj: THREE.Object3D;
  root: THREE.Vector3;
  tip: THREE.Vector3;
}

/** The most points the ribbon holds. */
const MAX = 18;
const FANS = 4;
/** Steps across a fan, from position A to position B. */
const FAN_STEPS = 6;
const GLINTS = 4;

const _tw = new THREE.Vector3();
/** A glint's four corners, as signs. */
const CORNERS = [-1, -1, 1, -1, 1, 1, -1, 1] as const;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

function additive(vertex: string, fragment: string, uniforms: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms, vertexShader: vertex, fragmentShader: fragment,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
}

/** A mesh in the eye's frame: its matrix is the camera's, set as it is drawn. */
function eyeMesh(g: THREE.BufferGeometry, mat: THREE.Material, name: string): THREE.Mesh {
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorldAutoUpdate = false;
  return mesh;
}

const FADE_VERT = /* glsl */ `
  attribute float aFade;
  attribute vec3 aColor;
  varying float vFade;
  varying vec3 vColor;
  void main() {
    vFade = aFade;
    vColor = aColor;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const FADE_FRAG = /* glsl */ `
  varying float vFade;
  varying vec3 vColor;
  void main() { gl_FragColor = vec4(vColor * vFade * vFade, 1.0); }`;

export class SwordSmear {
  /** Everything the smear draws: add it next to the model, in the view scene. */
  readonly group = new THREE.Group();
  private readonly look: SmearLook = { ...STEEL_TRAIL, color: [...STEEL_TRAIL.color] as [number, number, number] };
  // The ribbon: points kept in the camera's frame, newest first: root, tip, and when.
  private readonly ribbon: THREE.Mesh;
  private readonly rPos = new Float32Array(MAX * 2 * 3);
  private readonly rFade = new Float32Array(MAX * 2);
  private readonly rColor: THREE.Vector3;
  private readonly root: THREE.Vector3[] = [];
  private readonly tip: THREE.Vector3[] = [];
  private readonly when: number[] = [];
  private source: SmearBlade | null = null;
  // The fans: FAN_STEPS + 1 lines from root to tip each, two points a line.
  private readonly fans: THREE.Mesh;
  private readonly fPos = new Float32Array(FANS * (FAN_STEPS + 1) * 2 * 3);
  private readonly fFade = new Float32Array(FANS * (FAN_STEPS + 1) * 2);
  private readonly fCol = new Float32Array(FANS * (FAN_STEPS + 1) * 2 * 3);
  private readonly fanBorn = new Float64Array(FANS).fill(-1e9);
  private readonly fanLook: SmearLook[] = [];
  private readonly fanShape = new Float32Array(FANS * (FAN_STEPS + 1) * 2 * 3);
  private nextFan = 0;
  // The glints: one quad each.
  private readonly glints: THREE.Mesh;
  private readonly gPos = new Float32Array(GLINTS * 4 * 3);
  private readonly gCorner = new Float32Array(GLINTS * 4 * 2);
  private readonly gFade = new Float32Array(GLINTS * 4);
  private readonly glintAt: THREE.Vector3[] = [];
  private readonly glintSize = new Float32Array(GLINTS);
  private readonly glintBorn = new Float64Array(GLINTS).fill(-1e9);
  private readonly glintLife = new Float32Array(GLINTS).fill(0.1);
  private nextGlint = 0;

  constructor(private readonly blades: readonly SmearBlade[], private readonly clock: { t: number }) {
    // The ribbon.
    const idx: number[] = [];
    for (let i = 0; i < MAX - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    const pAttr = new THREE.BufferAttribute(this.rPos, 3).setUsage(THREE.DynamicDrawUsage);
    const fAttr = new THREE.BufferAttribute(this.rFade, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', pAttr);
    g.setAttribute('aFade', fAttr);
    g.setIndex(idx);
    g.setDrawRange(0, 0);
    this.rColor = new THREE.Vector3();
    const mat = additive(/* glsl */ `
      attribute float aFade;
      varying float vFade;
      void main() {
        vFade = aFade;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`, /* glsl */ `
      uniform vec3 uColor;
      varying float vFade;
      void main() { gl_FragColor = vec4(uColor * vFade * vFade, 1.0); }`, { uColor: { value: this.rColor } });
    this.ribbon = eyeMesh(g, mat, 'bladeTrail');
    this.ribbon.onBeforeRender = (_r, _s, camera) => this.drawRibbon(camera, pAttr, fAttr, g);
    this.group.add(this.ribbon);

    // The fans.
    const fIdx: number[] = [];
    for (let f = 0; f < FANS; f++) for (let i = 0; i < FAN_STEPS; i++) {
      const a = (f * (FAN_STEPS + 1) + i) * 2;
      fIdx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    const fg = new THREE.BufferGeometry();
    const fpA = new THREE.BufferAttribute(this.fPos, 3).setUsage(THREE.DynamicDrawUsage);
    const ffA = new THREE.BufferAttribute(this.fFade, 1).setUsage(THREE.DynamicDrawUsage);
    const fcA = new THREE.BufferAttribute(this.fCol, 3).setUsage(THREE.DynamicDrawUsage);
    fg.setAttribute('position', fpA);
    fg.setAttribute('aFade', ffA);
    fg.setAttribute('aColor', fcA);
    fg.setIndex(fIdx);
    this.fans = eyeMesh(fg, additive(FADE_VERT, FADE_FRAG), 'bladeFans');
    this.fans.onBeforeRender = (_r, _s, camera) => {
      this.fans.matrixWorld.copy(camera.matrixWorld);
      this.drawFans(fpA, ffA, fcA);
    };
    this.group.add(this.fans);
    for (let i = 0; i < FANS; i++) this.fanLook.push({ ...STEEL_TRAIL });

    // The glints: a four-pointed star on a quad facing the eye.
    const gIdx: number[] = [];
    for (let i = 0; i < GLINTS; i++) gIdx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    const gg = new THREE.BufferGeometry();
    const gpA = new THREE.BufferAttribute(this.gPos, 3).setUsage(THREE.DynamicDrawUsage);
    const gfA = new THREE.BufferAttribute(this.gFade, 1).setUsage(THREE.DynamicDrawUsage);
    gg.setAttribute('position', gpA);
    gg.setAttribute('aCorner', new THREE.BufferAttribute(this.gCorner, 2));
    gg.setAttribute('aFade', gfA);
    gg.setIndex(gIdx);
    for (let i = 0; i < GLINTS; i++) {
      this.gCorner.set(CORNERS, i * 8);
      this.glintAt.push(new THREE.Vector3());
    }
    this.glints = eyeMesh(gg, additive(/* glsl */ `
      attribute vec2 aCorner;
      attribute float aFade;
      varying vec2 vCorner;
      varying float vFade;
      void main() {
        vCorner = aCorner;
        vFade = aFade;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`, /* glsl */ `
      varying vec2 vCorner;
      varying float vFade;
      void main() {
        vec2 q = abs(vCorner);
        float star = max(exp(-q.x * 22.0) * (1.0 - q.y), exp(-q.y * 22.0) * (1.0 - q.x)) + exp(-dot(q, q) * 14.0) * 0.6;
        gl_FragColor = vec4(vec3(2.4, 2.3, 2.1) * star * vFade, 1.0);
      }`), 'bladeGlints');
    this.glints.renderOrder = 5;
    this.glints.onBeforeRender = (_r, _s, camera) => {
      this.glints.matrixWorld.copy(camera.matrixWorld);
      this.drawGlints(gpA, gfA);
    };
    this.group.add(this.glints);
  }

  /** The ribbon's look from now on: call each frame with what the clip wants. */
  follow(look: SmearLook): void {
    const l = this.look;
    l.color = look.color;
    l.life = look.life;
    l.width = look.width;
    l.bright = look.bright;
  }

  /** The blade's root and tip in view space, as last drawn. False before the first frame drawn. */
  where(root: THREE.Vector3, tip: THREE.Vector3): boolean {
    if (this.when.length === 0) return false;
    root.copy(this.root[0]!);
    tip.copy(this.tip[0]!);
    return true;
  }

  /** One fan between blade position A and position B, in view space. The newest of four; the oldest is dropped. */
  fan(rootA: THREE.Vector3, tipA: THREE.Vector3, rootB: THREE.Vector3, tipB: THREE.Vector3, look: SmearLook): void {
    const f = this.nextFan;
    this.nextFan = (f + 1) % FANS;
    this.fanBorn[f] = this.clock.t;
    Object.assign(this.fanLook[f]!, look);
    for (let i = 0; i <= FAN_STEPS; i++) {
      const s = i / FAN_STEPS;
      const k = (f * (FAN_STEPS + 1) + i) * 6;
      // The root end of each line moves less than the tip, so the fan opens like a cut. `width` shortens it from the tip.
      _b.lerpVectors(tipA, tipB, s);
      _a.lerpVectors(rootA, rootB, s).lerp(_b, 1 - look.width);
      _a.toArray(this.fanShape, k);
      _b.toArray(this.fanShape, k + 3);
    }
  }

  /** A short bright star at `at` (view space), `size` metres across, for `ms` milliseconds. */
  glint(at: THREE.Vector3, size: number, ms: number): void {
    const g = this.nextGlint;
    this.nextGlint = (g + 1) % GLINTS;
    this.glintAt[g]!.copy(at);
    this.glintSize[g] = size;
    this.glintBorn[g] = this.clock.t;
    this.glintLife[g] = Math.max(0.001, ms / 1000);
  }

  private shown(o: THREE.Object3D | null): boolean {
    for (; o; o = o.parent) if (!o.visible) return false;
    return true;
  }

  private drawRibbon(camera: THREE.Camera, pAttr: THREE.BufferAttribute, fAttr: THREE.BufferAttribute, g: THREE.BufferGeometry): void {
    const { root, tip, when, look } = this;
    const pos = this.rPos;
    const fade = this.rFade;
    const now = this.clock.t;
    this.ribbon.matrixWorld.copy(camera.matrixWorld);
    let blade: SmearBlade | null = null;
    for (const b of this.blades) if (this.shown(b.obj)) { blade = b; break; }
    // A different blade (the energy blade fitted or taken off) starts a new ribbon.
    if (blade !== this.source) {
      this.source = blade;
      when.length = 0;
    }
    // Drawn twice a frame (a shadow or a second pass) is still one sample.
    if (blade && (when.length === 0 || now - when[0]! > 0.004 || now < when[0]!)) {
      const r = (root.length >= MAX ? root.pop()! : new THREE.Vector3());
      const t = (tip.length >= MAX ? tip.pop()! : new THREE.Vector3());
      if (when.length >= MAX) when.pop();
      r.copy(blade.root).applyMatrix4(blade.obj.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      t.copy(blade.tip).applyMatrix4(blade.obj.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      root.unshift(r);
      tip.unshift(t);
      when.unshift(now);
    }
    this.rColor.set(look.color[0] * look.bright, look.color[1] * look.bright, look.color[2] * look.bright);
    let count = 0;
    if (look.bright > 0) {
      for (let i = 0; i < when.length; i++) {
        const age = (now - when[i]!) / look.life;
        if (age >= 1 || age < 0 || !blade) break;
        // A blade at rest leaves nothing: only a point the tip has moved well away from shows.
        _tw.subVectors(tip[i]!, tip[0]!);
        const k = (1 - age) * Math.min(1, _tw.length() / 0.12) * (i === 0 ? 0 : 1);
        if (look.width >= 1) root[i]!.toArray(pos, i * 6);
        else _a.lerpVectors(tip[i]!, root[i]!, look.width).toArray(pos, i * 6);
        tip[i]!.toArray(pos, i * 6 + 3);
        fade[i * 2] = k * 0.15;
        fade[i * 2 + 1] = k;
        count = i + 1;
      }
    }
    g.setDrawRange(0, Math.max(0, count - 1) * 6);
    pAttr.needsUpdate = true;
    fAttr.needsUpdate = true;
  }

  private drawFans(pA: THREE.BufferAttribute, fA: THREE.BufferAttribute, cA: THREE.BufferAttribute): void {
    const now = this.clock.t;
    let alive = 0;
    for (let f = 0; f < FANS; f++) {
      const look = this.fanLook[f]!;
      const age = (now - this.fanBorn[f]!) / Math.max(0.001, look.life);
      const live = age >= 0 && age < 1 ? 1 - age : 0;
      if (live > 0) alive++;
      for (let i = 0; i <= FAN_STEPS; i++) {
        const v = (f * (FAN_STEPS + 1) + i) * 2;
        // Brightest at the blade's new place (B), fading back toward where it left.
        const k = live * (0.25 + 0.75 * (i / FAN_STEPS));
        for (let j = 0; j < 6; j++) this.fPos[v * 3 + j] = this.fanShape[v * 3 + j]!;
        this.fFade[v] = k * 0.2;
        this.fFade[v + 1] = k;
        for (let e = 0; e < 2; e++) {
          this.fCol[(v + e) * 3] = look.color[0] * look.bright;
          this.fCol[(v + e) * 3 + 1] = look.color[1] * look.bright;
          this.fCol[(v + e) * 3 + 2] = look.color[2] * look.bright;
        }
      }
    }
    this.fans.geometry.setDrawRange(0, alive > 0 ? Infinity : 0);
    pA.needsUpdate = true;
    fA.needsUpdate = true;
    cA.needsUpdate = true;
  }

  private drawGlints(pA: THREE.BufferAttribute, fA: THREE.BufferAttribute): void {
    const now = this.clock.t;
    let live = 0;
    for (let g = 0; g < GLINTS; g++) {
      const age = (now - this.glintBorn[g]!) / this.glintLife[g]!;
      // Up fast, down slower: a flash.
      const k = age >= 0 && age < 1 ? Math.min(1, age * 5) * (1 - age) * 1.6 : 0;
      const at = this.glintAt[g]!;
      if (k > 0) live++;
      const h = (this.glintSize[g]! / 2) * (0.6 + 0.4 * Math.min(1, age * 3));
      for (let c = 0; c < 4; c++) {
        const o = (g * 4 + c) * 3;
        this.gPos[o] = at.x + CORNERS[c * 2]! * h;
        this.gPos[o + 1] = at.y + CORNERS[c * 2 + 1]! * h;
        this.gPos[o + 2] = at.z;
        this.gFade[g * 4 + c] = k;
      }
    }
    // Nothing alive: nothing drawn (a draw of zero indices is skipped).
    this.glints.geometry.setDrawRange(0, live > 0 ? Infinity : 0);
    pA.needsUpdate = true;
    fA.needsUpdate = true;
  }
}
