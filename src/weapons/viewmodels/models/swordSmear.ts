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
  /** Optional minimum tip speed in view space (m/s) before the ribbon appears; unset draws at any speed. */
  minSpeed?: number;
  /** 0..1 blood coating on newly sampled ribbon segments (0 = clean/white/original color, 1 = bloody after passing through flesh). */
  blood?: number;
}

/** The energy blade's trail, as it always was. */
export const ENERGY_TRAIL: SmearLook = { color: [0.18, 0.7, 2.0], life: 0.11, width: 1, bright: 1, blood: 0 };
/** Distinct steel blade motion-blur looks per slash weight/charge. */
export type SteelSmearStyle = 'light' | 'stab' | 'heavy' | 'heavyCharged' | 'special';

const STEEL_SMEAR_STYLES: Readonly<Record<SteelSmearStyle, Omit<SmearLook, 'bright'>>> = {
  light: { color: [1.12, 1.20, 1.32], life: 0.036, width: 0.30, minSpeed: 7 },
  stab: { color: [1.20, 1.28, 1.40], life: 0.034, width: 0.22, minSpeed: 4 },
  heavy: { color: [1.48, 1.34, 1.12], life: 0.062, width: 0.50, minSpeed: 4.5 },
  heavyCharged: { color: [1.98, 1.56, 0.96], life: 0.088, width: 0.68, minSpeed: 3.5 },
  special: { color: [1.22, 1.45, 1.70], life: 0.058, width: 0.48, minSpeed: 5 },
};

/**
 * The steel blade's ribbon: tuned dynamically per slash type via `setSteelSmearStyle`, gated by tip speed and active cut
 * phase. Kept narrow toward the tip so fast cuts read as metallic motion blur instead of a white wash across the screen.
 */
export const STEEL_TRAIL: SmearLook = { ...STEEL_SMEAR_STYLES.light, bright: 0, blood: 0 };

/** Turns the steel blade's smear on during fast cutting strokes and off during load, hold, set and rest. */
export function setSteelSmear(bright: number, blood = 0): void {
  STEEL_TRAIL.bright = bright;
  STEEL_TRAIL.blood = blood;
}

/** Configures the steel blade's smear style (colour, life, width, speed gate), active brightness, and bloodiness in one zero-alloc call. */
export function setSteelSmearStyle(style: SteelSmearStyle, bright: number, blood = 0): void {
  const preset = STEEL_SMEAR_STYLES[style];
  STEEL_TRAIL.color = preset.color;
  STEEL_TRAIL.life = preset.life;
  STEEL_TRAIL.width = preset.width;
  STEEL_TRAIL.minSpeed = preset.minSpeed;
  STEEL_TRAIL.bright = bright;
  STEEL_TRAIL.blood = blood;
}

/** A blade the ribbon can follow: its object, and its root and tip in that object's frame. The first one shown is used. */
export interface SmearBlade {
  obj: THREE.Object3D;
  root: THREE.Vector3;
  tip: THREE.Vector3;
}

/** The most points the ribbon holds (room for subdivided arcs on fast cuts). */
const MAX = 48;
/** Minimum ribbon lifetime (s) when bloody so the pre-hit clean half and post-hit bloody half read together across hit-drag. */
const BLOOD_MIN_LIFE = 0.105;
const FANS = 4;
/** Steps across a fan, from position A to position B. */
const FAN_STEPS = 32;
const GLINTS = 4;

const _tw = new THREE.Vector3();
/** A glint's four corners, as signs. */
const CORNERS = [-1, -1, 1, -1, 1, 1, -1, 1] as const;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _mr = new THREE.Vector3();
const _mt = new THREE.Vector3();
const _dirA = new THREE.Vector3();
const _dirB = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _qArc = new THREE.Quaternion();

function additive(vertex: string, fragment: string, uniforms: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms, vertexShader: vertex, fragmentShader: fragment,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
}

/** Premultiplied alpha: alpha 0 is pure additive (clean trail), alpha > 0 lays down rich dark arterial blood. */
function premultiplied(vertex: string, fragment: string, uniforms: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms, vertexShader: vertex, fragmentShader: fragment,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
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
  attribute float aAlong;
  varying float vAlong;
  varying float vFade;
  varying vec3 vColor;
  void main() {
    vFade = aFade;
    vAlong = aAlong;
    vColor = aColor;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const FADE_FRAG = /* glsl */ `
  varying float vFade;
  varying vec3 vColor;
  varying float vAlong;
  void main() {
    #ifdef CRESCENT
    float feather = smoothstep(0.08, 0.9, vAlong) * (1.0 - smoothstep(0.93, 1.0, vAlong));
    float rim = smoothstep(0.8, 0.95, vAlong);
    gl_FragColor = vec4(vColor * vFade * vFade * feather * (0.34 + rim), 1.0);
    #else
    gl_FragColor = vec4(vColor * vFade * vFade, 1.0);
    #endif
  }`;

export class SwordSmear {
  /** Everything the smear draws: add it next to the model, in the view scene. */
  readonly group = new THREE.Group();
  private readonly look: SmearLook = { ...STEEL_TRAIL, color: [...STEEL_TRAIL.color] as [number, number, number] };
  // The ribbon: points kept in the camera's frame, newest first: root, tip, when, per-sample gain, color, and blood.
  private readonly ribbon: THREE.Mesh;
  private readonly rPos = new Float32Array(MAX * 2 * 3);
  private readonly rFade = new Float32Array(MAX * 2);
  private readonly rAcross = new Float32Array(MAX * 2);
  private readonly rCol = new Float32Array(MAX * 2 * 3);
  private readonly rBlood = new Float32Array(MAX * 2);
  private readonly rPosAttr: THREE.BufferAttribute;
  private readonly rFadeAttr: THREE.BufferAttribute;
  private readonly rColAttr: THREE.BufferAttribute;
  private readonly rBloodAttr: THREE.BufferAttribute;
  private readonly root: THREE.Vector3[] = [];
  private readonly tip: THREE.Vector3[] = [];
  private readonly when: number[] = [];
  private readonly gain: number[] = [];
  private readonly blood: number[] = [];
  private readonly colR: number[] = [];
  private readonly colG: number[] = [];
  private readonly colB: number[] = [];
  private source: SmearBlade | null = null;
  // The fans: FAN_STEPS + 1 lines from root to tip each, two points a line.
  private readonly fans: THREE.Mesh;
  private readonly fPos = new Float32Array(FANS * (FAN_STEPS + 1) * 2 * 3);
  private readonly fFade = new Float32Array(FANS * (FAN_STEPS + 1) * 2);
  private readonly fCol = new Float32Array(FANS * (FAN_STEPS + 1) * 2 * 3);
  private readonly fPosAttr: THREE.BufferAttribute;
  private readonly fFadeAttr: THREE.BufferAttribute;
  private readonly fColAttr: THREE.BufferAttribute;
  private readonly fanBorn = new Float64Array(FANS).fill(-1e9);
  private readonly fanLook: SmearLook[] = [];
  private readonly fanShape = new Float32Array(FANS * (FAN_STEPS + 1) * 2 * 3);
  private nextFan = 0;
  // The glints: one quad each.
  private readonly glints: THREE.Mesh;
  private readonly gPos = new Float32Array(GLINTS * 4 * 3);
  private readonly gCorner = new Float32Array(GLINTS * 4 * 2);
  private readonly gFade = new Float32Array(GLINTS * 4);
  private readonly gPosAttr: THREE.BufferAttribute;
  private readonly gFadeAttr: THREE.BufferAttribute;
  private readonly glintAt: THREE.Vector3[] = [];
  private readonly glintSize = new Float32Array(GLINTS);
  private readonly glintBorn = new Float64Array(GLINTS).fill(-1e9);
  private readonly glintLife = new Float32Array(GLINTS).fill(0.1);
  private nextGlint = 0;
  private hookedScene: THREE.Scene | null = null;
  private syncedAt = -1;

  constructor(
    private readonly blades: readonly SmearBlade[],
    private readonly clock: { t: number },
    private readonly fanStyle: 'flat' | 'crescent' = 'flat',
  ) {
    // The ribbon.
    const idx: number[] = [];
    for (let i = 0; i < MAX; i++) {
      this.rAcross[i * 2] = 0;
      this.rAcross[i * 2 + 1] = 1;
    }
    for (let i = 0; i < MAX - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    const pAttr = new THREE.BufferAttribute(this.rPos, 3).setUsage(THREE.DynamicDrawUsage);
    const fAttr = new THREE.BufferAttribute(this.rFade, 1).setUsage(THREE.DynamicDrawUsage);
    const cAttr = new THREE.BufferAttribute(this.rCol, 3).setUsage(THREE.DynamicDrawUsage);
    const bAttr = new THREE.BufferAttribute(this.rBlood, 1).setUsage(THREE.DynamicDrawUsage);
    this.rPosAttr = pAttr;
    this.rFadeAttr = fAttr;
    this.rColAttr = cAttr;
    this.rBloodAttr = bAttr;
    g.setAttribute('position', pAttr);
    g.setAttribute('aFade', fAttr);
    g.setAttribute('aAcross', new THREE.BufferAttribute(this.rAcross, 1));
    g.setAttribute('aColor', cAttr);
    g.setAttribute('aBlood', bAttr);
    g.setIndex(idx);
    g.setDrawRange(0, 0);
    const mat = premultiplied(/* glsl */ `
      attribute float aFade;
      attribute float aAcross;
      attribute vec3 aColor;
      attribute float aBlood;
      varying float vFade;
      varying float vAcross;
      varying vec3 vColor;
      varying float vBlood;
      void main() {
        vFade = aFade;
        vAcross = aAcross;
        vColor = aColor;
        vBlood = aBlood;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`, /* glsl */ `
      varying float vFade;
      varying float vAcross;
      varying vec3 vColor;
      varying float vBlood;
      void main() {
        float t = vFade * vFade;
        float across = clamp(vAcross, 0.0, 1.0);
        float edgeCore = pow(across, 2.2);
        float feather = smoothstep(0.0, 0.85, across);
        float streak = 0.86 + 0.14 * sin(across * 28.0 + vFade * 16.0);
        float blade = (0.28 * feather + 0.72 * edgeCore) * streak;
        vec3 glint = mix(vColor, vec3(1.0), 0.35) * (pow(across, 6.0) * 0.55);
        vec3 cleanRgb = (vColor * blade + glint) * t;

        // Post-entry bloody segment: deep arterial crimson wake with a glossy bright-red leading edge.
        float b = clamp(vBlood, 0.0, 1.0);
        float bStreak = 0.78 + 0.22 * sin(across * 36.0 - vFade * 20.0);
        float bShape = (0.42 * feather + 0.58 * pow(across, 1.5)) * bStreak;
        float bFade = pow(clamp(vFade, 0.0, 1.0), 1.25);
        float bloodAlpha = clamp(bShape * bFade * 0.92 * b, 0.0, 0.90);
        vec3 bloodCol = mix(vec3(0.46, 0.006, 0.007), vec3(0.96, 0.024, 0.018), pow(across, 3.2));
        vec3 bloodRgb = bloodCol * bloodAlpha + vec3(0.48, 0.012, 0.009) * pow(across, 5.0) * bFade * b;

        gl_FragColor = vec4(mix(cleanRgb, bloodRgb, b), bloodAlpha);
      }`);
    this.ribbon = eyeMesh(g, mat, 'bladeTrail');
    this.ribbon.onBeforeRender = (_r, scene, camera) => {
      this.hookScene(scene);
      if (this.syncedAt !== this.clock.t) this.drawRibbon(camera, pAttr, fAttr, cAttr, bAttr, g);
      else this.ribbon.matrixWorld.copy(camera.matrixWorld);
    };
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
    this.fPosAttr = fpA;
    this.fFadeAttr = ffA;
    this.fColAttr = fcA;
    fg.setAttribute('position', fpA);
    fg.setAttribute('aFade', ffA);
    const along = new Float32Array(this.fFade.length);
    for (let i = 1; i < along.length; i += 2) along[i] = 1;
    fg.setAttribute('aAlong', new THREE.BufferAttribute(along, 1));
    fg.setAttribute('aColor', fcA);
    fg.setIndex(fIdx);
    const fanMaterial = additive(FADE_VERT, FADE_FRAG);
    if (fanStyle === 'crescent') fanMaterial.defines.CRESCENT = 1;
    this.fans = eyeMesh(fg, fanMaterial, 'bladeFans');
    this.fans.onBeforeRender = (_r, scene, camera) => {
      this.hookScene(scene);
      this.fans.matrixWorld.copy(camera.matrixWorld);
      if (this.syncedAt !== this.clock.t) this.drawFans(fpA, ffA, fcA);
    };
    this.group.add(this.fans);
    for (let i = 0; i < FANS; i++) this.fanLook.push({ ...STEEL_TRAIL });

    // The glints: a four-pointed star on a quad facing the eye.
    const gIdx: number[] = [];
    for (let i = 0; i < GLINTS; i++) gIdx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    const gg = new THREE.BufferGeometry();
    const gpA = new THREE.BufferAttribute(this.gPos, 3).setUsage(THREE.DynamicDrawUsage);
    const gfA = new THREE.BufferAttribute(this.gFade, 1).setUsage(THREE.DynamicDrawUsage);
    this.gPosAttr = gpA;
    this.gFadeAttr = gfA;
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
    this.glints.onBeforeRender = (_r, scene, camera) => {
      this.hookScene(scene);
      this.glints.matrixWorld.copy(camera.matrixWorld);
      if (this.syncedAt !== this.clock.t) this.drawGlints(gpA, gfA);
    };
    this.group.add(this.glints);
  }

  /**
   * Hooks `scene.onBeforeRender` once so ribbon, fan and glint buffers update after `scene.updateMatrixWorld()` and
   * `camera.updateMatrixWorld()` but *before* Three.js uploads vertex buffers in `projectObject()`. This eliminates
   * the one-frame lag between the blade and its smear.
   */
  private hookScene(scene: THREE.Scene | null): void {
    if (!scene || scene === this.hookedScene) return;
    this.hookedScene = scene;
    const prev = scene.onBeforeRender;
    scene.onBeforeRender = (renderer, s, camera, geometry, material, group) => {
      prev.call(s, renderer, s, camera, geometry, material, group);
      if (!this.group.parent || !this.shown(this.group)) return;
      this.syncedAt = this.clock.t;
      this.drawRibbon(camera, this.rPosAttr, this.rFadeAttr, this.rColAttr, this.rBloodAttr, this.ribbon.geometry);
      this.fans.matrixWorld.copy(camera.matrixWorld);
      this.drawFans(this.fPosAttr, this.fFadeAttr, this.fColAttr);
      this.glints.matrixWorld.copy(camera.matrixWorld);
      this.drawGlints(this.gPosAttr, this.gFadeAttr);
    };
  }

  /** The ribbon's look from now on: call each frame with what the clip wants. */
  follow(look: SmearLook): void {
    const l = this.look;
    l.color = look.color;
    l.life = look.life;
    l.width = look.width;
    l.bright = look.bright;
    l.minSpeed = look.minSpeed;
    l.blood = look.blood ?? 0;
    if (!this.hookedScene && this.group.parent) {
      let cur: THREE.Object3D | null = this.group.parent;
      while (cur.parent) cur = cur.parent;
      if ((cur as THREE.Scene).isScene) this.hookScene(cur as THREE.Scene);
    }
  }

  /** The blade's root and tip in view space, as last drawn. False before the first frame drawn. */
  where(root: THREE.Vector3, tip: THREE.Vector3): boolean {
    if (this.when.length === 0) return false;
    root.copy(this.root[0]!);
    tip.copy(this.tip[0]!);
    return true;
  }

  /** One fan between blade position A and position B, in view space. The newest of four; the oldest is dropped. */
  fan(
    rootA: THREE.Vector3, tipA: THREE.Vector3, rootB: THREE.Vector3, tipB: THREE.Vector3, look: SmearLook,
    sample?: (u: number, root: THREE.Vector3, tip: THREE.Vector3) => void,
  ): void {
    const f = this.nextFan;
    this.nextFan = (f + 1) % FANS;
    this.fanBorn[f] = this.clock.t;
    Object.assign(this.fanLook[f]!, look);
    // Swing a full-length blade between the two samples. Interpolating both endpoints
    // on straight lines collapses the tip toward the middle of a wide deflection.
    _dirA.subVectors(tipA, rootA);
    _dirB.subVectors(tipB, rootB);
    const lenA = _dirA.length(), lenB = _dirB.length();
    const angle = _dirA.angleTo(_dirB);
    _axis.crossVectors(_dirA, _dirB).normalize();
    _dirA.normalize();
    for (let i = 0; i <= FAN_STEPS; i++) {
      const s = i / FAN_STEPS;
      const k = (f * (FAN_STEPS + 1) + i) * 6;
      // The root end of each line moves less than the tip, so the fan opens like a cut. `width` shortens it from the tip.
      if (sample) {
        sample(s, _a, _b);
      } else {
        _a.lerpVectors(rootA, rootB, s);
        if (this.fanStyle === 'crescent' && _axis.lengthSq() > 0) {
          _b.copy(_dirA).applyAxisAngle(_axis, angle * s).multiplyScalar(lenA + (lenB - lenA) * s).add(_a);
        } else _b.lerpVectors(tipA, tipB, s);
      }
      _a.lerp(_b, 1 - look.width);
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

  private pushSample(
    rSrc: THREE.Vector3, tSrc: THREE.Vector3, whenVal: number, gainVal: number,
    rColVal: number, gColVal: number, bColVal: number, bloodVal: number,
  ): void {
    const { root, tip, when, gain, blood, colR, colG, colB } = this;
    const r = root.length >= MAX ? root.pop()! : new THREE.Vector3();
    const t = tip.length >= MAX ? tip.pop()! : new THREE.Vector3();
    if (when.length >= MAX) {
      when.pop();
      gain.pop();
      blood.pop();
      colR.pop();
      colG.pop();
      colB.pop();
    }
    r.copy(rSrc);
    t.copy(tSrc);
    root.unshift(r);
    tip.unshift(t);
    when.unshift(whenVal);
    gain.unshift(gainVal);
    blood.unshift(bloodVal);
    colR.unshift(rColVal);
    colG.unshift(gColVal);
    colB.unshift(bColVal);
  }

  private drawRibbon(
    camera: THREE.Camera, pAttr: THREE.BufferAttribute, fAttr: THREE.BufferAttribute,
    cAttr: THREE.BufferAttribute, bAttr: THREE.BufferAttribute, g: THREE.BufferGeometry,
  ): void {
    const { root, tip, when, gain, blood, colR, colG, colB, look } = this;
    const pos = this.rPos;
    const fade = this.rFade;
    const col = this.rCol;
    const bArr = this.rBlood;
    const now = this.clock.t;
    const minSpeed = look.minSpeed ?? 0;
    const curBlood = Math.max(0, Math.min(1, look.blood ?? 0));
    const cR = minSpeed > 0 ? look.color[0] : look.color[0] * look.bright;
    const cG = minSpeed > 0 ? look.color[1] : look.color[1] * look.bright;
    const cB = minSpeed > 0 ? look.color[2] : look.color[2] * look.bright;
    this.ribbon.matrixWorld.copy(camera.matrixWorld);
    let blade: SmearBlade | null = null;
    for (const b of this.blades) if (this.shown(b.obj)) { blade = b; break; }
    // A different blade (the energy blade fitted or taken off) starts a new ribbon.
    if (blade !== this.source) {
      this.source = blade;
      when.length = 0;
      gain.length = 0;
      blood.length = 0;
      colR.length = 0;
      colG.length = 0;
      colB.length = 0;
    }
    // Drawn twice a frame (a shadow or a second pass) is still one sample.
    if (blade && (when.length === 0 || now - when[0]! > 0.004 || now < when[0]!)) {
      _a.copy(blade.root).applyMatrix4(blade.obj.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      _b.copy(blade.tip).applyMatrix4(blade.obj.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      let gSample = look.bright;
      const dt = when.length > 0 ? now - when[0]! : 0;
      const dist = when.length > 0 ? _b.distanceTo(tip[0]!) : 0;
      if (minSpeed > 0) {
        const speed = dt > 1e-4 && dt < 0.2 ? dist / dt : 0;
        // Relax the speed gate slightly while bloody so hit-drag never drops the bloody follow-through trail.
        const effMinSpeed = curBlood > 0.01 ? minSpeed * 0.4 : minSpeed;
        const u = Math.max(0, Math.min(1, (speed - effMinSpeed * 0.85) / (effMinSpeed * 1.15)));
        gSample = look.bright * (u * u * (3 - 2 * u));
      }
      // Subdivide fast sweeping strokes along a circular arc so 60-85 deg/frame cuts stay smooth instead of faceted.
      if (when.length > 0 && dt > 1e-4 && dt < 0.08 && dist > 0.06 && (gSample > 0.01 || (gain[0] ?? 0) > 0.01)) {
        const prevR = root[0]!;
        const prevT = tip[0]!;
        const prevWhen = when[0]!;
        const prevGain = gain[0] ?? 0;
        const prevBlood = blood[0] ?? 0;
        const prevCR = colR[0] ?? cR;
        const prevCG = colG[0] ?? cG;
        const prevCB = colB[0] ?? cB;
        _dirA.subVectors(prevT, prevR);
        _dirB.subVectors(_b, _a);
        const lenA = _dirA.length();
        const lenB = _dirB.length();
        if (lenA > 1e-4 && lenB > 1e-4) {
          _dirA.divideScalar(lenA);
          _dirB.divideScalar(lenB);
          const dot = Math.max(-1, Math.min(1, _dirA.dot(_dirB)));
          const angle = Math.acos(dot);
          if (angle > 0.05 && angle < Math.PI - 0.05) {
            _axis.crossVectors(_dirA, _dirB).normalize();
            const steps = Math.min(6, Math.max(2, Math.ceil(angle / 0.14)));
            for (let s = 1; s < steps; s++) {
              const f = s / steps;
              _mr.lerpVectors(prevR, _a, f);
              _qArc.setFromAxisAngle(_axis, angle * f);
              _mt.copy(_dirA).applyQuaternion(_qArc).multiplyScalar(lenA + (lenB - lenA) * f).add(_mr);
              this.pushSample(
                _mr, _mt, prevWhen + dt * f, prevGain + (gSample - prevGain) * f,
                prevCR + (cR - prevCR) * f, prevCG + (cG - prevCG) * f, prevCB + (cB - prevCB) * f,
                prevBlood + (curBlood - prevBlood) * f,
              );
            }
          }
        }
      }
      this.pushSample(_a, _b, now, gSample, cR, cG, cB, curBlood);
    }

    let count = 0;
    if (minSpeed > 0) {
      // Steel smear: brightest at tip and leading edge, fading to nothing at root and tail; only fast cuts leave a mark.
      // When any live sample is bloody, keep the ribbon alive across hit-drag so the clean pre-entry half and bloody
      // post-entry half stay clearly visible together.
      const maxBloodLife = Math.max(look.life, BLOOD_MIN_LIFE);
      let hasBlood = curBlood > 0.01;
      if (!hasBlood) {
        for (let i = 0; i < when.length; i++) {
          const dtSample = now - when[i]!;
          if (dtSample >= maxBloodLife || dtSample < 0) break;
          if (blood[i]! > 0.01) { hasBlood = true; break; }
        }
      }
      const effLife = hasBlood ? maxBloodLife : look.life;
      const bloodWidth = Math.max(look.width, 0.48);
      let any = false;
      for (let i = 0; i < when.length; i++) {
        const age = (now - when[i]!) / effLife;
        if (age >= 1 || age < 0 || !blade) break;
        const k = Math.pow(1 - age, 1.35) * (gain[i] ?? 0);
        if (k > 1e-4) any = true;
        const b = blood[i] ?? 0;
        const w = look.width + (bloodWidth - look.width) * b;
        if (w >= 1) root[i]!.toArray(pos, i * 6);
        else _a.lerpVectors(tip[i]!, root[i]!, w).toArray(pos, i * 6);
        tip[i]!.toArray(pos, i * 6 + 3);
        fade[i * 2] = 0;
        fade[i * 2 + 1] = k;
        const sr = colR[i] ?? cR;
        const sg = colG[i] ?? cG;
        const sb = colB[i] ?? cB;
        const co = i * 6;
        col[co] = sr; col[co + 1] = sg; col[co + 2] = sb;
        col[co + 3] = sr; col[co + 4] = sg; col[co + 5] = sb;
        bArr[i * 2] = b;
        bArr[i * 2 + 1] = b;
        count = i + 1;
      }
      if (!any) count = 0;
    } else {
      // Energy blade trail: exact original formula.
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
          const sr = colR[i] ?? cR;
          const sg = colG[i] ?? cG;
          const sb = colB[i] ?? cB;
          const b = blood[i] ?? 0;
          const co = i * 6;
          col[co] = sr; col[co + 1] = sg; col[co + 2] = sb;
          col[co + 3] = sr; col[co + 4] = sg; col[co + 5] = sb;
          bArr[i * 2] = b;
          bArr[i * 2 + 1] = b;
          count = i + 1;
        }
      }
    }
    g.setDrawRange(0, Math.max(0, count - 1) * 6);
    pAttr.needsUpdate = true;
    fAttr.needsUpdate = true;
    cAttr.needsUpdate = true;
    bAttr.needsUpdate = true;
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
        const tail = this.fanStyle === 'crescent' ? 0.1 : 0.25;
        const k = live * (tail + (1 - tail) * (i / FAN_STEPS));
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
