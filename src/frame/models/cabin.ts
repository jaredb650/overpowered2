import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, lerp, smoothstep } from '../../core/math';
import type { ModelMaterials } from '../../progression/modelkit';
import { ACROSS, AMBER, BRASS, DARK, frameBuilder, GUNMETAL, IRON, OBSIDIAN, PLATE, prism, RED, STEEL, type FramePalette } from './shared';

/**
 * The cab as it is seen, and walked into, through the open rear hatch: 3 m deep, with the cage the pilot ends up sitting in.
 *
 * The solid hull starts 7 cm behind the hatch, so there is no room for a cab. This one is real geometry drawn through the
 * opening: the vertex shader squeezes its depth into those 7 cm and the fragment shader keeps only what a line of sight
 * through the opening reaches. A picture with parallax stretches at its edges as soon as the eye moves to the side; this
 * cannot. Once the pilot's eye is through the opening (`StandIn.enterCabin`) the hull is hidden and the same meshes use their
 * own depth. Nothing runs before the ignition, so every screen in here is off.
 */

/** Torso space, like the hatch. The plane of the opening, ahead of every chassis's bulkhead (`fitBulkhead` ends at 1.83). */
export const GATE = 1.9;
/** The pilot's eye once seated: the cage, the seat and the consoles are all placed from here. */
export const SEATED = new THREE.Vector3(0, 1.62, -0.25);
const FLOOR = 0.5;
/** Share of the true depth kept behind the opening. The far wall must stay nearer than the hull at any distance. */
export const SQUEEZE = 0.02;

const VERT = `
  uniform mat4 toBay;
  uniform vec4 gate;   // the opening's plane in view space
  uniform float inside;
  varying vec3 at, facing, paint;
  varying vec2 st;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.);
    at = (toBay * world).xyz;
    facing = mat3(toBay) * mat3(modelMatrix) * normal;
    #ifdef USE_COLOR
      paint = color;
    #endif
    st = uv;
    vec4 v = viewMatrix * world;
    gl_Position = projectionMatrix * v;
    // Depth of the opening along this same line of sight. It is linear in the vertex, so it interpolates exactly.
    float face = projectionMatrix[2][2] * v.z - projectionMatrix[3][2] * dot(gate.xyz, v.xyz) / gate.w;
    gl_Position.z = mix(mix(face, gl_Position.z, ${SQUEEZE}), gl_Position.z, inside);
  }`;

const COMMON = `
  uniform vec3 eye;
  uniform vec2 lamps;  // work lamps from the door forward, doorway
  uniform float inside;
  varying vec3 at, facing, paint;
  varying vec2 st;
  const vec3 WHITE = vec3(.72, .87, 1.), WARM = vec3(1., .55, .16);
  void through() {
    if (inside > .5) return;
    vec3 ray = at - eye;
    float k = (${GATE.toFixed(2)} - eye.z) / ray.z;
    vec2 p = eye.xy + ray.xy * k;
    if (eye.z <= ${GATE.toFixed(2)} || k < 0. || k > 1. || abs(p.x) > .735 || p.y < .5 || p.y > 2.22) discard;
  }
  // Work lamps come up one after another from the door to the seat.
  float strip(float z) { return smoothstep(0., .12, lamps.x * 1.12 - clamp((1.9 - z) / 3.1, 0., 1.)); }`;

const METAL = `${COMMON}
  uniform sampler2D grain;
  void main() {
    through();
    vec3 N = normalize(facing), V = normalize(eye - at);
    float wear = texture2D(grain, st * 1.6).r;
    vec3 base = (paint * 1.5 + .011) * (.62 + .62 * wear);
    // Every lamp is a strip: light comes from its nearest point. The roof trough first, as far as the seat.
    float along = clamp(at.z, -.15, 1.8);
    vec3 q = vec3(0., 2.25, along) - at;
    float d = dot(q, q), on = strip(along);
    vec3 L = q * inversesqrt(d + 1e-4);
    vec3 light = WHITE * on * (max(0., dot(N, L)) + .1) / (.34 + d * .95) * 4.8;
    vec3 shine = WHITE * on * pow(max(0., dot(N, normalize(L + V))), 26.) * wear * .5 / (.3 + d);
    // Two floor strips.
    float s = at.x < 0. ? -1. : 1.;
    q = vec3(s * .68, ${(FLOOR + 0.07).toFixed(2)}, max(along, .05)) - at;
    d = dot(q, q);
    light += WARM * on * (max(0., dot(N, normalize(q))) + .12) / (.03 + d * 4.) * .75;
    // What falls in from the lit doorway.
    q = vec3(0., 1.3, 2.7) - at;
    d = dot(q, q);
    L = normalize(q);
    light += vec3(1., .66, .3) * lamps.y * max(0., dot(N, L)) / (.4 + d * 1.1) * 3.;
    shine += vec3(1., .66, .3) * lamps.y * pow(max(0., dot(N, normalize(L + V))), 18.) * wear * .35 / (.5 + d);
    // Corners.
    vec2 room = vec2(1.16 - abs(at.x), min(at.y - ${FLOOR.toFixed(2)}, 2.4 - at.y));
    float shade = mix(.34, 1., smoothstep(0., .34, room.x)) * mix(.42, 1., smoothstep(-.02, .3, room.y));
    gl_FragColor = vec4((base * light + shine) * shade, 1.);
  }`;

const LAMP = `${COMMON}
  void main() {
    through();
    // The standby lights ahead of the seat are on batteries, and turned down.
    gl_FragColor = vec4(paint * (at.z < -.3 ? .3 : strip(at.z)), 1.);
  }`;

/** Nothing is running yet: black glass, with the lamps behind the pilot mirrored in it. */
const GLASS = `${COMMON}
  void main() {
    through();
    vec3 R = reflect(normalize(at - eye), normalize(facing));
    vec3 roof = at + R * max(0., (2.27 - at.y) / max(R.y, 1e-3));
    float trough = smoothstep(.09, .03, abs(roof.x)) * step(.1, roof.z) * step(roof.z, 1.85) * step(.3, fract(roof.z * 3.33 + .1)) * step(0., R.y);
    vec2 door = at.xy + R.xy * max(0., (2.3 - at.z) / max(R.z, 1e-3));
    vec2 jamb = abs(abs(door - vec2(0., 1.36)) - vec2(.62, 0.));
    float frame = smoothstep(.07, .02, jamb.x) * step(jamb.y, .62) * step(0., R.z);
    gl_FragColor = vec4(vec3(.0016, .002, .0026) + WHITE * trough * strip(roof.z) * .11 + WARM * frame * lamps.y * .09, 1.);
  }`;

const inverse = new THREE.Matrix4();
const normal = new THREE.Vector3();

/** One set per body, kept through repaints so no program is ever compiled twice. */
export class CabinOptics {
  private readonly shared = {
    toBay: { value: new THREE.Matrix4() }, gate: { value: new THREE.Vector4(0, 0, 1, 1) }, inside: { value: 0 },
    eye: { value: new THREE.Vector3() }, lamps: { value: new THREE.Vector2() },
  };
  readonly metal: THREE.ShaderMaterial;
  readonly lamp = this.material(LAMP);
  readonly glass = this.material(GLASS, false);

  constructor(grain: THREE.Texture | null) {
    this.metal = this.material(METAL, true, { grain: { value: grain } });
  }

  private material(fragmentShader: string, vertexColors = true, more: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({ vertexColors, vertexShader: VERT, fragmentShader, uniforms: { ...this.shared, ...more } });
  }

  get lamps(): THREE.Vector2 { return this.shared.lamps.value; }
  get inside(): boolean { return this.shared.inside.value === 1; }
  set inside(on: boolean) { this.shared.inside.value = on ? 1 : 0; }

  /** The hull's and the camera's own matrices of the frame being drawn. */
  aim(bay: THREE.Matrix4, camera: THREE.Camera): void {
    const u = this.shared;
    u.toBay.value.copy(bay).invert();
    u.eye.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(u.toBay.value);
    // The plane z = GATE of the hull, in view space.
    inverse.multiplyMatrices(camera.matrixWorldInverse, bay);
    normal.set(0, 0, 1).transformDirection(inverse);
    const p = u.eye.value.z - GATE;
    u.gate.value.set(normal.x, normal.y, normal.z, Math.max(p, 1e-3));
  }
}

function shell(b: ReturnType<typeof frameBuilder>): void {
  // Deck, walls and roof, closed all the way forward: two chassis have no roof of their own over the seat.
  b.box(2.4, 0.06, 3.4, DARK, { at: [0, FLOOR - 0.03, 0.3] });
  b.box(2.4, 0.06, 3.4, IRON, { at: [0, 2.43, 0.3] });
  for (const s of [-1, 1]) {
    b.box(0.06, 2, 3.4, GUNMETAL, { at: [s * 1.19, 1.46, 0.3] });
    // The footwell under the sill, with a pair of pedals.
    b.solid(prism([[-0.16, -0.05], [0.16, -0.05], [0.13, 0.05], [-0.13, 0.05]], 0.24, 0.02), IRON, { at: [s * 0.24, 0.68, -1.02], rot: [0.6, 0, 0] });
    b.cyl(0.022, 0.022, 0.4, 8, BRASS, { at: [s * 0.24, 0.62, -1.16], rot: [1.2, 0, 0] });
  }
  b.box(2.4, 0.7, 0.05, OBSIDIAN, { at: [0, 0.7, -1.36], rot: [-0.24, 0, 0] });
  // Four hoop frames. Their chamfered corners make a tunnel of octagons that shrinks towards the seat.
  for (const z of [1.62, 1.16, 0.7, 0.27]) {
    for (const s of [-1, 1]) {
      b.solid(prism([[-0.07, -0.72], [0.06, -0.72], [0.06, 0.72], [-0.07, 0.62]], 0.13, 0.022), PLATE, { at: [s * 1.1, 1.33, z], rot: [0, s < 0 ? Math.PI : 0, 0] });
      b.solid(prism([[-0.3, -0.06], [0.3, -0.06], [0.25, 0.06], [-0.25, 0.06]], 0.13, 0.022), PLATE, { at: [s * 0.93, 2.2, z], rot: [0, 0, -s * 0.78] });
      b.solid(prism([[-0.2, -0.05], [0.2, -0.05], [0.15, 0.05], [-0.15, 0.05]], 0.13, 0.02), IRON, { at: [s * 1.0, 0.6, z], rot: [0, 0, s * 0.78] });
      b.cyl(0.026, 0.026, 0.16, 8, BRASS, { at: [s * 1.02, 1.5, z], rot: [Math.PI / 2, 0, 0] });
      b.cyl(0.026, 0.026, 0.16, 8, BRASS, { at: [s * 1.02, 1.02, z], rot: [Math.PI / 2, 0, 0] });
    }
    b.solid(prism([[-0.76, -0.07], [0.76, -0.07], [0.7, 0.06], [-0.7, 0.06]], 0.13, 0.022), PLATE, { at: [0, 2.35, z] });
  }
  // Grating over the deck and the rails the seat rides in on.
  for (let i = 0; i < 17; i++) b.box(1.16, 0.018, 0.03, IRON, { at: [0, FLOOR + 0.014, 1.86 - i * 0.1] });
  for (const s of [-1, 1]) {
    b.solid(prism([[-0.03, 0], [0.03, 0], [0.018, 0.045], [-0.018, 0.045]], 1.95, 0.006), STEEL, { at: [s * 0.2, FLOOR + 0.02, 0.86] });
    b.box(0.1, 0.05, 2.1, GUNMETAL, { at: [s * 0.68, FLOOR + 0.02, 0.86] });
    for (let i = 0; i < 7; i++) b.glow(new THREE.BoxGeometry(0.022, 0.012, 0.2), AMBER, 3, { at: [s * 0.68, FLOOR + 0.052, 1.76 - i * 0.28] });
  }
  // Roof: a conduit bundle, the lamp trough and a switch panel over the seat.
  for (let i = 0; i < 4; i++) b.cyl(0.026 + (i % 2) * 0.01, 0.026 + (i % 2) * 0.01, 1.9, 8, i === 1 ? '#4a2a20' : i === 3 ? GUNMETAL : IRON, { at: [0.3 + i * 0.085, 2.27, 0.95], rot: [Math.PI / 2, 0, 0] });
  b.solid(prism([[-0.13, 0], [0.13, 0], [0.1, 0.08], [-0.1, 0.08]], 1.9, 0.014), OBSIDIAN, { at: [0, 2.28, 0.98] });
  for (let i = 0; i < 6; i++) b.glow(new THREE.BoxGeometry(0.05, 0.01, 0.22), '#cfe6ff', 3.2, { at: [0, 2.272, 1.74 - i * 0.3] });
  b.solid(prism([[-0.3, -0.16], [0.3, -0.16], [0.26, 0.16], [-0.26, 0.16]], 0.06, 0.018), GUNMETAL, { at: [-0.42, 2.25, 0.44], rot: [1.25, 0, 0] });
  for (let i = 0; i < 10; i++) {
    const x = -0.6 + (i % 5) * 0.09, y = i < 5 ? 0 : 1;
    b.box(0.026, 0.05, 0.03, i % 3 ? STEEL : BRASS, { at: [x, 2.205 + y * 0.028, 0.49 - y * 0.11], rot: [1.25, 0, 0] });
    b.glow(new THREE.BoxGeometry(0.03, 0.012, 0.012), i % 4 === 1 ? RED : AMBER, 3, { at: [x, 2.196 + y * 0.028, 0.535 - y * 0.11] });
  }
  // Stowage and switchgear between the frames, no two bays alike.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const z = 1.39 - i * 0.45, tall = (i + (s > 0 ? 1 : 0)) % 2;
      b.solid(prism([[-0.15, -0.3], [0.15, -0.3], [0.17, -0.26], [0.17, 0.26], [0.13, 0.3], [-0.13, 0.3], [-0.17, 0.26], [-0.17, -0.26]], 0.16, 0.02),
        tall ? OBSIDIAN : GUNMETAL, { at: [s * 1.1, tall ? 1.55 : 1.06, z], rot: ACROSS });
      for (let k = 0; k < 5; k++) b.box(0.012, 0.018, 0.22, k % 2 ? IRON : STEEL, { at: [s * 1.008, (tall ? 1.42 : 0.92) + k * 0.045, z] });
      for (let k = 0; k < 3; k++) b.glow(new THREE.BoxGeometry(0.012, 0.022, 0.034), k === i ? AMBER : '#52e5b0', 2.6, { at: [s * 1.006, tall ? 1.74 : 1.25, z - 0.08 + k * 0.07] });
      if (!tall) b.cyl(0.075, 0.075, 0.46, 14, i === 1 ? '#7a2d1d' : STEEL, { at: [s * 1.06, 1.68, z] });
      else b.cyl(0.05, 0.05, 0.4, 12, BRASS, { at: [s * 1.08, 0.98, z] });
    }
    // Looms sag from frame to frame on their way to the consoles.
    for (let c = 0; c < 4; c++) {
      const y = 1.96 - c * 0.07, points: THREE.Vector3[] = [new THREE.Vector3(s * 0.98, y, 1.9)];
      for (const z of [1.62, 1.39, 1.16, 0.93, 0.7, 0.48, 0.27]) {
        const hang = z === 1.39 || z === 0.93 || z === 0.48;
        points.push(new THREE.Vector3(s * (hang ? 0.95 : 1.0), y - (hang ? 0.09 + c * 0.03 : 0), z));
      }
      points.push(new THREE.Vector3(s * 1.0, y - 0.12, -0.1), new THREE.Vector3(s * (0.98 - c * 0.02), 1.5, -0.62), new THREE.Vector3(s * (0.84 - c * 0.05), 1.12, -0.84));
      b.solid(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 40, 0.017 + (c % 2) * 0.007, 6), c === 1 ? '#4a2a20' : c === 2 ? GUNMETAL : IRON);
    }
  }
}

/** The instrument rack as it stands before power-up (`instruments.ts`), and its dead screens. */
function rack(b: ReturnType<typeof frameBuilder>, glass: (w: number, h: number, at: [number, number, number], rot: [number, number, number]) => void): void {
  const { y, z } = SEATED;
  for (const s of [-1, 1]) {
    const tilt: [number, number, number] = [-0.3, -s * 0.34, 0];
    b.solid(prism([[-0.27, -0.17], [0.27, -0.17], [0.29, -0.13], [0.29, 0.13], [0.24, 0.17], [-0.24, 0.17], [-0.29, 0.13], [-0.29, -0.13]], 0.15, 0.018),
      OBSIDIAN, { at: [s * 0.64, y - 0.39, z - 0.68], rot: tilt });
    b.solid(prism([[-0.3, -0.018], [0.3, -0.018], [0.27, 0.018], [-0.27, 0.018]], 0.12, 0.008), PLATE, { at: [s * 0.63, y - 0.215, z - 0.62], rot: tilt });
    glass(0.34, 0.2, [s * 0.66, y - 0.385, z - 0.588], tilt);
    b.cyl(0.078, 0.084, 0.05, 20, STEEL, { at: [s * 0.43, y - 0.36, z - 0.62], rot: [Math.PI / 2 - 0.3, 0, s * 0.34] });
    b.cyl(0.066, 0.066, 0.06, 20, DARK, { at: [s * 0.43, y - 0.36, z - 0.615], rot: [Math.PI / 2 - 0.3, 0, s * 0.34] });
    b.glow(new THREE.BoxGeometry(0.006, 0.05, 0.006), AMBER, 2.4, { at: [s * 0.43 - 0.014, y - 0.38, z - 0.58], rot: [-0.3, 0, 0.7] });
    b.box(0.22, 0.44, 0.07, IRON, { at: [s * 0.68, y - 0.78, z - 0.78] });
    for (const k of [-1, 1]) b.cyl(0.018, 0.018, 0.5, 8, STEEL, { at: [s * 0.68 + k * 0.14, y - 0.78, z - 0.74] });
    // Gauge pillar.
    b.solid(prism([[-0.05, -0.42], [0.05, -0.42], [0.05, 0.42], [-0.05, 0.42]], 0.08, 0.014), IRON, { at: [s * 0.93, y + 0.02, z - 0.68], rot: [0, -s * 0.7, 0] });
    for (const k of [0, 1]) {
      b.box(0.15, 0.1, 0.07, OBSIDIAN, { at: [s * 0.88, y + 0.06 - k * 0.13, z - 0.65], rot: [0, -s * 0.7, 0] });
      glass(0.12, 0.07, [s * 0.86, y + 0.06 - k * 0.13, z - 0.619], [0, -s * 0.7, 0]);
    }
  }
  b.solid(prism([[-0.27, -0.1], [0.27, -0.1], [0.25, 0.1], [-0.25, 0.1]], 0.08, 0.016), IRON, { at: [0, y - 0.5, z - 0.7], rot: [-0.3, 0, 0] });
  for (let i = -2; i <= 2; i++) {
    b.cyl(0.02, 0.022, 0.03, 10, STEEL, { at: [i * 0.085, y - 0.5, z - 0.65], rot: [Math.PI / 2 - 0.3, 0, 0] });
    b.cyl(0.007, 0.008, 0.06, 8, i === -2 ? '#a2341c' : STEEL, { at: [i * 0.085, y - 0.52, z - 0.62], rot: [Math.PI / 2 + 0.5, 0, 0] });
    b.glow(new THREE.BoxGeometry(0.03, 0.01, 0.01), AMBER, 2.2, { at: [i * 0.085, y - 0.448, z - 0.662] });
  }
}

/** Origin on the deck under the seated eye. `+z` is its back. */
function chair(b: ReturnType<typeof frameBuilder>): void {
  const back = 0.33;
  // Slewing ring and post.
  b.cyl(0.3, 0.34, 0.07, 20, IRON, { at: [0, 0.055, 0.1] });
  b.cyl(0.24, 0.26, 0.05, 20, BRASS, { at: [0, 0.115, 0.1] });
  b.cyl(0.1, 0.12, 0.3, 14, STEEL, { at: [0, 0.27, 0.1] });
  b.cyl(0.03, 0.03, 0.46, 8, STEEL, { at: [0, 0.36, 0.34], rot: [-0.3, 0, 0] });
  b.solid(prism([[-0.24, -0.28], [0.24, -0.28], [0.29, 0.1], [0.24, 0.26], [-0.24, 0.26], [-0.29, 0.1]], 0.11, 0.03), GUNMETAL, { at: [0, 0.45, 0.06], rot: [Math.PI / 2, 0, 0] });
  b.solid(prism([[-0.2, -0.24], [0.2, -0.24], [0.22, 0.2], [-0.22, 0.2]], 0.07, 0.025), OBSIDIAN, { at: [0, 0.53, 0.03], rot: [Math.PI / 2, 0, 0] });
  // Back shell: waisted, with a raised spine, two bolsters and a slotted headrest on posts.
  b.solid(prism([[-0.2, -0.36], [0.2, -0.36], [0.25, -0.24], [0.21, 0.02], [0.29, 0.27], [0.21, 0.4], [-0.21, 0.4], [-0.29, 0.27], [-0.21, 0.02], [-0.25, -0.24]], 0.1, 0.028),
    GUNMETAL, { at: [0, 0.86, back], rot: [0.08, 0, 0] });
  b.solid(prism([[-0.055, -0.32], [0.055, -0.32], [0.1, 0.2], [0.05, 0.33], [-0.05, 0.33], [-0.1, 0.2]], 0.07, 0.022), PLATE, { at: [0, 0.86, back + 0.075], rot: [0.08, 0, 0] });
  for (let i = 0; i < 5; i++) b.solid(prism([[-0.035, -0.02], [0.035, -0.02], [0.026, 0.02], [-0.026, 0.02]], 0.05, 0.008), IRON, { at: [0, 0.66 + i * 0.095, back + 0.115 + i * 0.006] });
  b.solid(prism([[-0.19, -0.32], [0.19, -0.32], [0.17, 0.34], [-0.17, 0.34]], 0.07, 0.03), OBSIDIAN, { at: [0, 0.86, back - 0.07], rot: [0.08, 0, 0] });
  for (const s of [-1, 1]) {
    b.solid(prism([[-0.05, -0.28], [0.04, -0.28], [0.06, 0.16], [0, 0.26], [-0.05, 0.2]], 0.16, 0.025), OBSIDIAN, { at: [s * 0.25, 0.84, back - 0.04], rot: [0.08, s < 0 ? Math.PI : 0, 0] });
    b.cyl(0.013, 0.013, 0.16, 8, STEEL, { at: [s * 0.075, 1.27, back + 0.02] });
    // Harness: over the shoulder from its reel, buckle hanging loose down the front.
    const strap = new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.07, 1.0, back + 0.13), new THREE.Vector3(s * 0.1, 1.24, back + 0.07),
      new THREE.Vector3(s * 0.12, 1.27, back - 0.05), new THREE.Vector3(s * 0.14, 1.05, back - 0.15), new THREE.Vector3(s * 0.17, 0.74, back - 0.17)]);
    b.solid(new THREE.TubeGeometry(strap, 16, 0.018, 5), '#8a6a34');
    b.box(0.06, 0.05, 0.035, BRASS, { at: [s * 0.17, 0.74, back - 0.17] });
    // Armrest, grip and trigger.
    b.solid(prism([[-0.24, -0.03], [0.2, -0.03], [0.16, 0.04], [-0.24, 0.04]], 0.09, 0.016), GUNMETAL, { at: [s * 0.35, 0.72, 0.02], rot: ACROSS });
    b.cyl(0.02, 0.02, 0.22, 8, STEEL, { at: [s * 0.32, 0.6, 0.18], rot: [0, 0, s * 0.5] });
    b.cyl(0.02, 0.026, 0.13, 10, OBSIDIAN, { at: [s * 0.35, 0.82, -0.17], rot: [0.2, 0, 0] });
    b.box(0.045, 0.04, 0.05, RED, { at: [s * 0.35, 0.9, -0.185] });
  }
  b.solid(prism([[-0.12, -0.09], [0.12, -0.09], [0.15, 0.02], [0.11, 0.1], [-0.11, 0.1], [-0.15, 0.02]], 0.1, 0.026), GUNMETAL, { at: [0, 1.4, back] });
  b.solid(prism([[-0.09, -0.06], [0.09, -0.06], [0.08, 0.06], [-0.08, 0.06]], 0.04, 0.014), OBSIDIAN, { at: [0, 1.4, back - 0.06] });
  b.box(0.12, 0.022, 0.02, IRON, { at: [0, 1.41, back + 0.055] });
  b.glow(new THREE.BoxGeometry(0.11, 0.014, 0.012), AMBER, 3, { at: [0, 1.36, back + 0.056] });
  b.cyl(0.05, 0.05, 0.16, 12, BRASS, { at: [0, 0.98, back + 0.14], rot: [0, 0, Math.PI / 2] });
}

export class Cabin {
  readonly root = new THREE.Group();
  /** Swung aside to leave the gangway free; `sit` brings it under the pilot. */
  private readonly seat = new THREE.Group();
  private readonly cage = new THREE.Group();
  private readonly shields: THREE.Mesh[] = [];
  private readonly owned: THREE.BufferGeometry[] = [];

  constructor(private readonly materials: ModelMaterials, paint: FramePalette, readonly optics: CabinOptics) {
    this.root.name = 'frame.cabin';
    this.seat.name = 'frame.chair';
    this.root.visible = false;
    const panes: THREE.BufferGeometry[] = [];
    const pane = (w: number, h: number, at: [number, number, number], rot: [number, number, number]) => {
      panes.push(new THREE.PlaneGeometry(w, h).applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)).setPosition(...at)));
    };
    const room = frameBuilder(paint), chairs = frameBuilder(paint);
    shell(room);
    rack(room, pane);
    chair(chairs);
    this.fill(this.root, room);
    this.fill(this.seat, chairs);
    // The same pane as `Windshield`, a few centimetres larger so its edge stays behind the cage.
    pane(2.6, 1.6, [0, SEATED.y + 0.035, SEATED.z - 0.87], [0, 0, 0]);
    this.piece(this.root, mergeGeometries(panes), optics.glass);
    for (const g of panes) g.dispose();
    this.cage.position.copy(SEATED);
    this.root.add(this.seat, this.cage);
    this.sit(0);
  }

  private add(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.onBeforeRender = this.aim;
    parent.add(mesh);
    return mesh;
  }

  private fill(parent: THREE.Object3D, b: ReturnType<typeof frameBuilder>): void {
    this.piece(parent, b.solidGeometry(), this.optics.metal);
    this.piece(parent, b.glowGeometry(), this.optics.lamp);
  }

  private piece(parent: THREE.Object3D, geometry: THREE.BufferGeometry | null, material: THREE.Material): void {
    if (!geometry) return;
    this.owned.push(geometry);
    this.add(parent, geometry, material);
  }

  // The camera that draws, not the one of the last update: a frame's lag here would make the whole cab swim.
  private readonly aim = (_r: unknown, _s: unknown, camera: THREE.Camera): void => {
    this.optics.aim(this.root.matrixWorld, camera);
  };

  /** The equipped chassis's own cage (`StandIn.cockpit`), from the very same buffers. */
  fit(cages: readonly (THREE.Group | undefined)[], shields: THREE.Group): void {
    this.cage.clear();
    this.shields.length = 0;
    for (const group of cages) group?.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      const mesh = this.add(this.cage, o.geometry, o.material === this.materials.glow ? this.optics.lamp : this.optics.metal);
      if (o.parent === shields) this.shields.push(mesh);
    });
    this.sit(0);
  }

  /** 0 swung aside and waiting, 1 locked under the pilot with the glare shields down, as the startup finds them. */
  sit(t: number): void {
    const turn = 1 - smoothstep(0, 0.82, t);
    this.seat.position.set(-0.3 * turn, FLOOR, SEATED.z + 0.12 * turn);
    this.seat.rotation.y = 0.62 * turn;
    for (const m of this.shields) m.position.y = lerp(0.02, -0.176, smoothstep(0.35, 0.9, t));
  }

  /** `open` is the hatch's own progress, so the lamps run forward as the plates part and go out as they shut. */
  light(open: number): void {
    this.optics.lamps.set(clamp((open - 0.2) / 0.75), smoothstep(0.23, 0.76, open));
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const g of this.owned) g.dispose();
  }
}
