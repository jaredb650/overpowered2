/**
 * The live half of the Sump's dressing, shared by the Deep Lines and the Kettle: pilot flames and pours, the haze under a
 * lamp, and stencilled paint. Each kind is one mesh and one draw however many a map asks for. Nothing here lights
 * anything, collides, or blinks: flames lean and breathe on slow noise, so a wall of them never strobes.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Ctx } from '../../../core/contracts';
import { canvasTexture, seeded, STENCIL_FONT } from '../../kit/tallowKit/core';

export type P3 = readonly [number, number, number];

/** Fire standing up from `at`, or with `pour` hot tallow falling `h` metres down from it: all the way, or `thin`, gone before it lands. */
export interface Flame { at: P3; w: number; h: number; pour?: boolean | 'thin' }
/** Haze lit by a lamp at `from`, opening to radius `r` at `to`. `lamp` names the switch that puts it out. */
export interface Shaft { from: P3; to: P3; r0: number; r: number; color: number; strength: number; lamp?: number }
/** Paint: letters `h` metres high, centred on `at`, facing `normal`, reading along `right`. `bend` wraps them round a level tank of that radius. */
export interface Stencil { text: string; at: P3; normal: P3; right: P3; h: number; max?: number; color?: string; bend?: number }

const CLOCK = { value: 0 };

function flameMesh(flames: readonly Flame[]): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  const plane = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.index = plane.index;
  g.setAttribute('position', plane.getAttribute('position'));
  g.setAttribute('uv', plane.getAttribute('uv'));
  g.setAttribute('at', new THREE.InstancedBufferAttribute(new Float32Array(flames.flatMap(f => [...f.at])), 3));
  g.setAttribute('size', new THREE.InstancedBufferAttribute(new Float32Array(flames.flatMap(f => [f.w, f.h, f.pour === 'thin' ? 2 : f.pour ? 1 : 0])), 3));
  g.instanceCount = flames.length;
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { t: CLOCK },
    vertexShader: `
      attribute vec3 at; attribute vec3 size; varying vec3 p; varying float seed; varying float far;
      void main() {
        vec3 to = cameraPosition - at;
        vec3 side = normalize(vec3(to.z, 0., -to.x) + vec3(1e-4, 0., 0.));
        float up = size.z > .5 ? uv.y - 1. : uv.y;
        vec3 w = at + side * position.x * size.x + vec3(0., up * size.y, 0.);
        p = vec3(uv, size.z); seed = fract(dot(at, vec3(.37, .71, .53))) * 40.; far = length(to);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
      }`,
    fragmentShader: `
      uniform float t; varying vec3 p; varying float seed; varying float far;
      float hash(vec2 q) { return fract(sin(dot(q, vec2(41.3, 289.1))) * 43758.5); }
      float noise(vec2 q) {
        vec2 i = floor(q), f = fract(q); f = f * f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        float haze = exp(-far * .022), x = p.x * 2. - 1.;
        if (p.z > .5) {
          // Ropes that part and close as they fall, darker and thinner the further they have come.
          float n = noise(vec2(p.x * 4. + seed, p.y * 5. + t * .9 + seed)), m = noise(vec2(seed, p.y * 2.2 + t * .5));
          float at = (m - .5) * .5, wide = (.16 + .5 * p.y * p.y) * (.55 + .9 * n);
          float edge = 1. - smoothstep(wide * .45, wide, abs(x - at * (1. - p.y)));
          gl_FragColor = vec4(mix(vec3(.4, .07, .01), vec3(1.05, .46, .12), n * (.4 + .6 * p.y)) * edge * (p.z > 1.5 ? p.y * p.y * .8 : .35 + .65 * p.y) * haze, 1.);
          return;
        }
        float n = noise(vec2(p.x * 3. + seed, p.y * 2.6 - t * 2.3 + seed)) * .65 + noise(vec2(p.x * 7., p.y * 6. - t * 3.7 + seed)) * .35;
        float lean = (noise(vec2(t * .8 + seed, seed)) - .5) * .5 * p.y;
        float body = (1. - p.y) * sqrt(p.y * 4. + .1) * .62;
        float d = body - abs(x + lean + (n - .5) * .55 * p.y);
        float fire = smoothstep(0., .22, d) * smoothstep(1., .55, p.y + n * .3);
        vec3 c = mix(vec3(1.6, .3, .04), vec3(3.2, 1.9, .7), smoothstep(.12, .5, d));
        c = mix(c, vec3(.25, .5, 1.7), smoothstep(.13, 0., p.y) * .7);
        gl_FragColor = vec4(c * fire * haze, 1.);
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'flames';
  mesh.frustumCulled = false;
  return mesh;
}

const LAMPS = 8;

function shaftMesh(shafts: readonly Shaft[]): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const down = new THREE.Vector3(0, -1, 0), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Color();
  const cones = shafts.map(s => {
    a.set(...s.from);
    b.set(...s.to).sub(a);
    const len = b.length();
    const g = new THREE.CylinderGeometry(s.r0, s.r, len, 20, 1, true).translate(0, -len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(down, b.normalize())).translate(a.x, a.y, a.z);
    c.set(s.color).multiplyScalar(s.strength);
    const n = g.getAttribute('position').count, tint = new Float32Array(n * 3), lamp = new Float32Array(n).fill(s.lamp ?? -1);
    for (let i = 0; i < n; i++) c.toArray(tint, i * 3);
    g.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
    g.setAttribute('lamp', new THREE.BufferAttribute(lamp, 1));
    return g;
  });
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { lit: { value: new Array<number>(LAMPS).fill(1) } },
    vertexShader: `
      attribute vec3 tint; attribute float lamp; uniform float lit[${LAMPS}];
      varying vec3 c; varying vec3 n; varying vec3 v; varying float down;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.);
        c = lamp < -.5 ? tint : tint * lit[int(lamp + .5)];
        n = normal; v = cameraPosition - w.xyz; down = 1. - uv.y;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      varying vec3 c; varying vec3 n; varying vec3 v; varying float down;
      void main() {
        float far = length(v), soft = abs(dot(normalize(n), v / far));
        gl_FragColor = vec4(c * soft * soft * pow(1. - down, 1.6) * smoothstep(.4, 3., far) * exp(-far * .012), 1.);
      }`,
  });
  m.forceSinglePass = true;
  const mesh = new THREE.Mesh(mergeGeometries(cones)!, m);
  for (const g of cones) g.dispose();
  mesh.name = 'lamp-haze';
  return mesh;
}

const SHEET = 2048, ROW = 128;

/** Letters through a plate: one bridge straight across the row, which leaves an N an N, and paint gone thin in spots. */
function spray(c: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, color: string): void {
  const dice = seeded(text.length * 131 + text.charCodeAt(0));
  c.save();
  c.font = `${ROW * 0.84}px ${STENCIL_FONT}`;
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  c.fillStyle = color;
  c.translate(x + w / 2, y + ROW * 0.53);
  c.scale(Math.min(1, (w - 12) / (c.measureText(text).width || 1)), 1);
  c.fillText(text, 0, 0);
  c.restore();
  c.save();
  c.globalCompositeOperation = 'destination-out';
  c.fillRect(x, y + ROW * 0.55, w, ROW * 0.035);
  for (let i = 0; i < w / 9; i++) {
    c.beginPath();
    c.arc(x + dice.range(2, w - 2), y + dice.range(8, ROW - 8), dice.range(0.8, 3.2), 0, 7);
    c.fill();
  }
  c.restore();
}

/** Every word on one sheet and one mesh: 128 pixels to a row, letters cut out by alpha so the steel shows between them. */
function stencilMesh(ctx: Ctx, list: readonly Stencil[]): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  const slots = new Map<string, { x: number; y: number; w: number; text: string; color: string }>();
  let x = 0, y = 0;
  for (const s of list) {
    const color = s.color ?? '#c9c2ae', key = `${s.text}|${color}`;
    if (slots.has(key)) continue;
    const w = Math.min(SHEET, Math.max(128, Math.ceil(s.text.length * 0.5 * ROW)));
    if (x + w > SHEET) { x = 0; y += ROW; }
    slots.set(key, { x, y, w, text: s.text, color });
    x += w;
  }
  const H = THREE.MathUtils.ceilPowerOfTwo(y + ROW);
  const map = canvasTexture(SHEET, H, c => { for (const s of slots.values()) spray(c, s.text, s.x, s.y, s.w, s.color); });
  const parts = list.map(s => {
    const slot = slots.get(`${s.text}|${s.color ?? '#c9c2ae'}`)!;
    const w = Math.min(s.max ?? Infinity, (s.h * slot.w) / ROW);
    const g = new THREE.PlaneGeometry(w, s.h, 1, s.bend ? 6 : 1);
    const pos = g.getAttribute('position'), uv = g.getAttribute('uv'), nor = g.getAttribute('normal');
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, (slot.x + uv.getX(i) * slot.w) / SHEET, 1 - (slot.y + (1 - uv.getY(i)) * ROW) / H);
      if (!s.bend) continue;
      const a = pos.getY(i) / s.bend;
      pos.setXYZ(i, pos.getX(i), Math.sin(a) * s.bend, (Math.cos(a) - 1) * s.bend);
      nor.setXYZ(i, 0, Math.sin(a), Math.cos(a));
    }
    const n = new THREE.Vector3(...s.normal), r = new THREE.Vector3(...s.right);
    const m = new THREE.Matrix4().makeBasis(r, new THREE.Vector3().crossVectors(n, r), n);
    return g.applyMatrix4(m.setPosition(s.at[0] + n.x * 0.006, s.at[1] + n.y * 0.006, s.at[2] + n.z * 0.006));
  });
  const mesh = new THREE.Mesh(mergeGeometries(parts)!, ctx.render.materials.patch(new THREE.MeshStandardMaterial({
    map, alphaTest: 0.35, metalness: 0, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  })));
  for (const g of parts) g.dispose();
  mesh.name = 'stencils';
  mesh.receiveShadow = true;
  return mesh;
}

export interface Stage {
  root: THREE.Group;
  /** How bright each switched lamp's haze is, 0 to 1. */
  lit: number[];
  tick(time: number): void;
  dispose(): void;
}

export function buildStage(ctx: Ctx, name: string, set: { flames: readonly Flame[]; shafts: readonly Shaft[]; stencils: readonly Stencil[] }): Stage {
  const flames = flameMesh(set.flames), shafts = shaftMesh(set.shafts), words = stencilMesh(ctx, set.stencils);
  const root = new THREE.Group();
  root.name = name;
  root.add(words, shafts, flames);
  return {
    root,
    lit: shafts.material.uniforms.lit!.value as number[],
    tick: time => { CLOCK.value = time; },
    dispose: () => {
      words.material.map?.dispose();
      for (const m of [flames, shafts, words]) { m.geometry.dispose(); m.material.dispose(); }
      root.removeFromParent();
    },
  };
}
