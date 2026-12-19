/**
 * The Packmule's cabin for the menu: the real airframe from `vehicles/utilityModel.ts`, the real M134 on its pintle,
 * and what the menu adds to make it lived in: a radio and instrument panel on the forward bulkhead, two grab straps
 * that swing with the airframe, and the lights. The low sun comes in through the door and flickers as the rotor
 * blades cross it.
 *
 * Its materials are plain three.js. The world's are lit from the map's light volume, which this scene is not in.
 */
import * as THREE from 'three';
import { ModelBuilder } from '../../progression/modelkit';
import { UTILITY_AIRFRAME } from '../../vehicles/utilityModel';
import { M134 } from '../../vehicles/guns';
import { SUN_DIR, SKY } from './outside';
import { cabinMarkings, fitCabin, parkedFeed } from './cabinDetail';

/** The pintle, from the airframe's own mounts. */
const MOUNT = UTILITY_AIRFRAME.mounts.door;
/** The gun parked swung forward along the fuselage, the way a door gun is stowed: its barrel cluster reads from behind. Level, so its pintle stands straight on the pedestal. */
const GUN_YAW = -2.75;
const GUN_PITCH = 0;
/** Blade passes a second as the shadow is seen. The real rate strobes at a menu's frame rate, so this is the rate a camera shutter would show. */
const FLICKER_HZ = 5.3;
const SUN_LUX = 5.5;

/** The door opening in the aircraft's frame, as the sun sees it: the plane it lies in, and its edges. */
const DOOR = { x: 1.3, back: -1.45, front: 1.75, floor: -1, top: 0.92, soft: 0.05 } as const;

// The library keeps a skin while any instance still uses the archetype. Reopening the
// menu must not chain the same shader declarations onto that cached material again.
const doorMaterials = new WeakSet<THREE.Material>();

/**
 * There are no shadow maps here, so the cabin would be lit by the low sun straight through its own walls. This gives the
 * sun the door's shape instead: a point inside the cabin is in sunlight only if the line from it toward the sun leaves
 * through the doorway. That puts a patch of sun on the floor and the far wall, and the rest of the cabin in shade, for
 * a few instructions. Chains onto any hook the material already has.
 */
export function sunThroughDoor<T extends THREE.Material>(material: T, cabin = false): T {
  if (doorMaterials.has(material)) return material;
  doorMaterials.add(material);
  const prev = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    prev.call(material, shader, renderer);
    shader.uniforms.uSunDir = { value: SUN_DIR };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDoorWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvDoorWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vDoorWorld;
uniform vec3 uSunDir;
float op2Door(vec3 p) {
  if (p.x > ${DOOR.x.toFixed(2)}) return 1.0;
  vec3 h = p + uSunDir * ((${DOOR.x.toFixed(2)} - p.x) / max(uSunDir.x, 1e-3));
  float k = ${DOOR.soft.toFixed(3)};
  float z = smoothstep(${DOOR.back.toFixed(2)} - k, ${DOOR.back.toFixed(2)} + k, h.z) * (1.0 - smoothstep(${DOOR.front.toFixed(2)} - k, ${DOOR.front.toFixed(2)} + k, h.z));
  float y = smoothstep(${DOOR.floor.toFixed(2)} - k, ${DOOR.floor.toFixed(2)} + k, h.y) * (1.0 - smoothstep(${DOOR.top.toFixed(2)} - k, ${DOOR.top.toFixed(2)} + k, h.y));
  return z * y;
}`)
      .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= op2Door(vDoorWorld);');
    if (cabin) {
      // Fixed cabin-space contact shade. No shadow map, extra texture or per-frame pass.
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        vec3 p = vDoorWorld;
        vec3 grain = fract(p * vec3(211.36, 273.19, 241.71));
        grain += dot(grain, grain.yzx + 31.2);
        float grit = fract((grain.x + grain.y) * grain.z);
        float shade = 1.0;
        // Tight canvas weave and stitched bands on the bench pads. Fade the thread at grazing angles.
        vec2 cloth = vec2(p.x + p.y, p.z) * 175.0;
        vec2 footprint = fwidth(cloth);
        if (p.x < -0.654 && p.y > -0.51 && p.y < 0.28) {
          vec2 yarn = sin(6.283 * cloth) * (1.0 - smoothstep(vec2(0.22), vec2(0.6), footprint));
          shade *= 0.85 + 0.12 * (yarn.x + yarn.y);
          shade *= 0.57 + 0.43 * smoothstep(-1.12, -0.94, p.x);
        }
        if (p.z > 1.7 && p.z < 1.83 && p.y < -0.57) {
          shade *= 0.55 + 0.45 * smoothstep(-0.99, -0.88, p.y);
          shade *= 0.55 + 0.45 * smoothstep(0.0, 0.066, -0.57 - p.y);
        }
        if (p.y < -0.985) {
          vec2 d = abs(p.xz - vec2(-0.095, 2.064)) - vec2(0.45, 0.28);
          shade *= 0.21 + 0.79 * smoothstep(0.0, 0.26, length(max(d, 0.0)));
          shade *= 0.32 + 0.68 * smoothstep(-0.78, -0.48, p.x);
          // Soft grounding for the seated contractor and his planted boot.
          shade *= 0.18 + 0.82 * smoothstep(0.0, 1.0, length((p.xz - vec2(0.96, 1.5)) * vec2(2.55, 2.0)));
          shade *= 0.16 + 0.84 * smoothstep(0.0, 1.0, length((p.xz - vec2(0.76, 0.99)) * vec2(6.4, 4.0)));
          // Raised lozenges in the nonslip deck paint, fading below pixel scale.
          vec2 tread = p.xz * vec2(27.0, 19.0);
          float aa = max(length(fwidth(tread)), 0.01);
          float ridge = dot(abs(fract(tread) - 0.5), vec2(1.0, 1.7));
          shade *= 1.0 - 0.34 * (1.0 - smoothstep(0.32-aa, 0.32+aa, ridge)) * (1.0 - smoothstep(0.3, 0.8, aa));
        }
        if (p.z > 2.4) {
          shade *= 0.43 + 0.57 * smoothstep(0.0, 0.3, min(1.26 - abs(p.x), 1.0 - abs(p.y)));
          shade *= 0.54 + 0.46 * smoothstep(0.0, 0.13, abs(p.x - 0.63));
        }
        diffuseColor.rgb *= shade * (0.83 + 0.34 * grit);
      `);
    }
  };
  material.customProgramCacheKey = () => `${prevKey.call(material)}:door${cabin ? ':cabin' : ''}`;
  material.needsUpdate = true;
  return material;
}

const STRAP_TOPS: readonly [number, number, number][] = [[0.82, 0.86, -0.25], [0.82, 0.86, 0.55]];
const STRAP_LENGTH = 0.46;

interface Strap {
  pivot: THREE.Group;
  /** Angle and rate about X and Z. */
  ax: number; vx: number; az: number; vz: number;
}

export class Cabin {
  readonly root = new THREE.Group();
  readonly sun = new THREE.DirectionalLight(SKY.sun, SUN_LUX);
  private readonly fill: THREE.HemisphereLight;
  /** The red work light in the roof: enough to show the seats and the far wall, so the cabin reads as a cabin. */
  private readonly redLight = new THREE.PointLight(0xff2a18, 2.6, 4.6, 2);
  /** Skylight scattered through the opening, catching the visor and the edge of the seats. */
  private readonly doorLight = new THREE.PointLight(0xb7dbff, 4.8, 5.4, 2);
  private readonly panelLight = new THREE.PointLight(0x5cf0c8, 0.35, 2.4, 2);
  private readonly straps: Strap[] = [];
  private readonly owned: { dispose(): void }[] = [];

  constructor() {
    const solid = sunThroughDoor(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.25, roughness: 0.58 }), true);
    const gunMat = sunThroughDoor(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.42 }));
    const glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    this.owned.push(solid, gunMat, glow);

    const body = new ModelBuilder(true);
    UTILITY_AIRFRAME.build(body);
    fitCabin(body);
    this.console(body);
    this.fittings(body);
    this.addMerged(body, solid, glow);
    const markings = cabinMarkings();
    if (markings) {
      this.root.add(markings.mesh);
      this.owned.push(markings.mesh.geometry, markings.mesh.material, markings.map);
    }

    const gun = new ModelBuilder(true);
    M134.build(gun);
    M134.moving(gun);
    parkedFeed(gun);
    const gunGroup = new THREE.Group();
    this.addMerged(gun, gunMat, glow, gunGroup);
    // The parked gun feeds from the cabin side. Keep the chute, can and receiver together.
    gunGroup.name = 'menu:doorGun';
    gunGroup.scale.x = -1;
    gunGroup.position.set(MOUNT[0], MOUNT[1] + 0.05, MOUNT[2]);
    gunGroup.rotation.order = 'YXZ';
    gunGroup.rotation.set(GUN_PITCH, GUN_YAW, 0);
    this.root.add(gunGroup);

    // Grab straps from the roof rail, each a pivot so it can swing.
    const strapGeo = new THREE.BoxGeometry(0.035, STRAP_LENGTH, 0.008).translate(0, -STRAP_LENGTH / 2, 0);
    const loopGeo = new THREE.TorusGeometry(0.045, 0.008, 10, 32).translate(0, -STRAP_LENGTH - 0.04, 0);
    const strapMat = sunThroughDoor(new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.9 }));
    this.owned.push(strapGeo, loopGeo, strapMat);
    for (const [x, y, z] of STRAP_TOPS) {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, z);
      pivot.add(new THREE.Mesh(strapGeo, strapMat), new THREE.Mesh(loopGeo, strapMat));
      this.root.add(pivot);
      this.straps.push({ pivot, ax: 0, vx: 0, az: 0, vz: 0 });
    }

    // The sun is far off: a directional light, aimed through the door.
    this.sun.position.copy(SUN_DIR).multiplyScalar(10);
    this.sun.target.position.set(0, 0, 0);
    this.fill = new THREE.HemisphereLight(SKY.high.clone().multiplyScalar(9), new THREE.Color(0.03, 0.035, 0.05), 0.75);
    this.redLight.position.set(-0.58, 0.61, 0.65);
    this.doorLight.position.set(1.15, 0.44, -0.41);
    this.panelLight.position.set(-0.2, 0.19, 1.97);
    this.root.add(this.sun, this.sun.target, this.fill, this.redLight, this.panelLight, this.doorLight);
  }

  private addMerged(b: ModelBuilder, solid: THREE.Material, glow: THREE.Material, parent: THREE.Object3D = this.root): void {
    const s = b.solidGeometry();
    const g = b.glowGeometry();
    if (s) {
      parent.add(new THREE.Mesh(s, solid));
      this.owned.push(s);
    }
    if (g) {
      parent.add(new THREE.Mesh(g, glow));
      this.owned.push(g);
    }
  }

  /** Radio stack and a strip of small instruments on the forward bulkhead, inside face at z 2.45. */
  private console(b: ModelBuilder): void {
    const z = 2.42;
    // A lining over the bulkhead: its face and the nose's end cap share a plane, and they fight where both are seen.
    b.box(2.5, 1.96, 0.03, '#23292e', { at: [0, 0, 2.475] });
    b.box(1.1, 0.5, 0.08, '#1b2024', { at: [-0.25, 0.25, z] });
    b.box(0.5, 0.36, 0.1, '#15191c', { at: [-0.85, -0.35, z] });
    for (const x of [-0.755, 0.255]) for (const y of [0.054, 0.446]) {
      b.cyl(0.012, 0.012, 0.015, 6, '#98aaaa', { at: [x, y, z - 0.044], rot: [Math.PI / 2, 0, 0] });
    }
    // Recessed glass with a luminous scale, metal rim and independently angled needle.
    const faces: readonly [number, number, string][] = [
      [-0.62, 0.36, '#3fbf98'], [-0.44, 0.36, '#3fbf98'], [-0.26, 0.36, '#c98a3a'], [-0.08, 0.36, '#3fbf98'], [0.1, 0.36, '#5aa8c8'],
      [-0.55, 0.16, '#3fbf98'], [-0.33, 0.16, '#3fbf98'], [-0.11, 0.16, '#5aa8c8'],
    ];
    faces.forEach(([x, y, c], i) => {
      b.cyl(0.058, 0.058, 0.047, 24, '#0b0e10', { at: [x, y, z - 0.04], rot: [Math.PI / 2, 0, 0] });
      b.solid(new THREE.TorusGeometry(0.051, 0.006, 6, 24), '#828d95', { at: [x, y, z - 0.064] });
      b.glow(new THREE.CircleGeometry(0.045, 24), c, 0.11, { at: [x, y, z - 0.065], rot: [0, Math.PI, 0] });
      for (let tick = -5; tick <= 5; tick++) {
        const a = tick * 0.46;
        b.glow(new THREE.PlaneGeometry(0.003, tick % 2 ? 0.007 : 0.012), tick === 5 ? '#e64825' : c, 1.4,
          { at: [x + Math.sin(a) * 0.035, y + Math.cos(a) * 0.035, z - 0.066], rot: [0, Math.PI, a] });
      }
      const a = Math.sin(i * 1.3 + 0.3) * 1.7;
      b.glow(new THREE.PlaneGeometry(0.004, 0.038), '#ffe3c2', 1.5, { at: [x + 0.012 * Math.sin(a), y + 0.012 * Math.cos(a), z - 0.067], rot: [0, Math.PI, a] });
      b.cyl(0.006, 0.006, 0.01, 8, '#afb0a0', { at: [x, y, z - 0.067], rot: [Math.PI / 2, 0, 0] });
    });
    // A bank of guarded switches and a recessed radio with two tuning knobs.
    for (let i = 0; i < 4; i++) {
      const x = 0.02 + i * 0.052;
      b.box(0.041, 0.078, 0.023, '#06090c', { at: [x, 0.153, 2.37] });
      b.box(0.023, 0.048, 0.025, i === 2 ? '#ae3627' : '#9b9c86', { at: [x, 0.153, 2.35], rot: [i === 2 ? -0.32 : 0.32, 0, 0] });
      b.glow(new THREE.PlaneGeometry(0.019, 0.007), '#f99846', 1.2, { at: [x, 0.211, 2.373], rot: [0, Math.PI, 0] });
    }
    b.box(0.39, 0.162, 0.052, '#0b1115', { at: [-0.862, -0.37, 2.358] });
    for (const x of [-1.007, -0.717]) b.cyl(0.03, 0.034, 0.046, 14, '#5e6469', { at: [x, -0.377, 2.32], rot: [Math.PI / 2, 0, 0] });
    for (let i = 0; i < 12; i++) {
      const h = 0.018 + 0.024 * (1 + Math.sin(i * 2.6));
      b.glow(new THREE.PlaneGeometry(0.009, h), i > 9 ? '#ffb04a' : '#3fbf98', 1.4, { at: [-0.95 + i * 0.016, -0.4 + h / 2, 2.331], rot: [0, Math.PI, 0] });
    }
    for (let i = 0; i < 5; i++) b.glow(new THREE.PlaneGeometry(0.012, 0.012), i === 2 ? '#ff4a30' : '#ffb04a', 1.8, { at: [-0.98 + i * 0.05, -0.24, z - 0.055], rot: [0, Math.PI, 0] });
  }

  /**
   * What makes the doorway an aircraft's: a black rubber seal down the forward post, a yellow grab handle on its inside
   * face, a row of rivets, hazard striping along the sill, and a pedestal under the door gun's pintle so the gun stands
   * on the sill and does not hang in the air.
   */
  private fittings(b: ModelBuilder): void {
    const post = 1.75;
    b.box(0.13, 1.94, 0.025, '#0d0f11', { at: [1.33, 0, post - 0.01] });
    // A channel behind the grab handle, with rubber grips and flanged ends.
    b.box(0.134, 1.93, 0.08, '#3a464d', { at: [1.17, 0, post + 0.012] });
    for (const y of [-0.18, 0.42]) b.cyl(0.025, 0.025, 0.045, 14, '#818c8d', { at: [1.18, y, post - 0.072] });
    for (let i = 0; i < 20; i++) b.cyl(0.02, 0.02, 0.009, 14, '#232827', { at: [1.18, 0.19 + 0.0098 * i, post - 0.07] });
    // The handle: a bar standing off the post on two feet.
    b.cyl(0.016, 0.016, 0.62, 18, '#d9a21a', { at: [1.18, 0.12, post - 0.07] });
    for (const y of [-0.17, 0.41]) b.box(0.03, 0.03, 0.07, '#111417', { at: [1.18, y, post - 0.035] });
    for (let i = 0; i < 9; i++) b.cyl(0.008, 0.008, 0.012, 6, '#5b666c', { at: [1.25, -0.85 + i * 0.21, post - 0.007], rot: [Math.PI / 2, 0, 0] });
    // Hazard stripes on the sill's top face, along the door.
    const back = -1.45;
    const length = post - back;
    b.box(0.07, 0.006, length, '#121416', { at: [1.31, -0.937, (post + back) / 2] });
    for (let z = back + 0.06; z < post - 0.05; z += 0.16) b.box(0.065, 0.008, 0.07, '#d9a21a', { at: [1.31, -0.935, z], rot: [0, 0.6, 0] });
    // The pedestal: straight down from the pintle to a foot bolted over the sill edge.
    const [mx, , mz] = MOUNT;
    b.cyl(0.055, 0.065, 0.5, 20, '#1e2328', { at: [mx, -0.69, mz] });
    for (const y of [-0.51, -0.535, -0.86, -0.9]) {
      b.cyl(0.081, 0.081, 0.021, 20, '#47545b', { at: [mx, y, mz] });
    }
    b.cyl(0.062, 0.065, 0.146, 20, '#d89c32', { at: [mx, -0.648, mz] });
    for (let i = 0; i < 4; i++) b.cyl(0.067, 0.067, 0.016, 20, '#191e23', { at: [mx, -0.6 - 0.032 * i, mz] });
    b.box(0.26, 0.05, 0.22, '#1e2328', { at: [mx - 0.08, -0.915, mz] });
    b.box(0.04, 0.16, 0.2, '#1e2328', { at: [mx + 0.03, -1.01, mz] });
  }

  /**
   * `t` in seconds. `sway` is the airframe's roll and pitch, which the straps answer as pendulums. `still` holds the
   * light steady and the straps hanging.
   */
  update(t: number, dt: number, sway: THREE.Vector2, still: boolean): void {
    // Rotor shadow: a soft dip in the sunlight as each blade crosses the sun.
    const phase = (t * FLICKER_HZ) % 1;
    const blade = still ? 0 : Math.exp(-((phase - 0.5) ** 2) / 0.012);
    this.sun.intensity = SUN_LUX * (1 - 0.42 * blade);
    // Instruments breathe a little, as a dimmer and a supply would.
    this.panelLight.intensity = 0.56 + (still ? 0 : Math.sin(t * 0.7) * 0.03);
    for (const s of this.straps) {
      if (still) {
        s.pivot.rotation.set(0.04, 0, -0.03);
        continue;
      }
      // A damped pendulum driven by the airframe: when it rolls, the strap lags behind.
      const k = 22, c = 1.6;
      s.vx += (-k * (s.ax + sway.y * 1.6) - c * s.vx) * dt;
      s.vz += (-k * (s.az - sway.x * 1.6) - c * s.vz) * dt;
      s.ax += s.vx * dt;
      s.az += s.vz * dt;
      s.pivot.rotation.set(s.ax, 0, s.az);
    }
  }

  dispose(): void {
    for (const o of this.owned) o.dispose();
    this.sun.dispose();
    this.fill.dispose();
    this.doorLight.dispose();
    this.redLight.dispose();
    this.panelLight.dispose();
  }
}

