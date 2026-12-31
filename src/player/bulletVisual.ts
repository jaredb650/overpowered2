import * as THREE from 'three';
import type { AmmoLoad } from '../core/contracts';

export type RoundFinish = AmmoLoad | 'raufoss';

// Macro models use metres, with the point of contact at the origin and the heel at -length on Z.
// Keep range independent of length so the camera doesn't cancel out the difference in caliber.
export interface Model {
  length: number;
  range: number;
  wake: number;
  spin: boolean;
  build: (finish?: RoundFinish) => THREE.Group;
}

const copper = 0xffa264, brass = 0xfac165, steel = 0xc5d0da, lead = 0x544e49, blued = 0x394452;
const red = 0xe74b27, black = 0x282731, gold = 0xffbe36;

// Distance from heel (fraction of length), fraction of bore radius, surface color.
type Ring = [number, number, number];

/** One draw for the whole turned surface, including the recessed base, grooves and colored bands. */
function turned(length: number, diameter: number, rings: Ring[], rifled = false, segments = 72): THREE.Group {
  const points = rings.map(([t, r]) => new THREE.Vector2(r * diameter / 2, (t - 1) * length));
  const geo = new THREE.LatheGeometry(points, segments);
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const [t, r, paint] = rings[i % rings.length];
    const roll = Math.atan2(pos.getX(i), pos.getZ(i)) + 0.78 * t;
    const score = rifled && r >= 0.94 ? Math.max(0, Math.cos(6 * roll)) ** 8 : 0;
    const depth = 1 - 0.026 * score;
    pos.setXYZ(i, pos.getX(i) * depth, pos.getY(i), pos.getZ(i) * depth);
    color.setHex(paint).multiplyScalar(1 - 0.46 * score).toArray(colors, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (rifled) geo.computeVertexNormals();
  geo.rotateX(Math.PI / 2);
  const material = new THREE.MeshStandardMaterial({ metalness: 0.38, roughness: 0.34, vertexColors: true });
  return new THREE.Group().add(new THREE.Mesh(geo, material));
}

type Nose = 'ball' | 'flat' | 'magnum' | 'spitzer' | 'match';

function jacket(length: number, diameter: number, range: number, nose: Nose, metal = copper): Model {
  const rifle = nose === 'spitzer' || nose === 'match';
  return { length, range, wake: diameter / 0.026, spin: true, build(finish) {
    const tip = finish === 'ap' ? black : finish === 'api' ? red : finish === 'raufoss' ? 0x578555 : metal;
    const heel = rifle ? 0.79 : 0.91;
    const rings: Ring[] = [
      [0.018, 0, lead], [0.018, 0.55, lead], [0.014, 0.56, metal], [0, 0.6, metal],
      [0, heel, metal], [0.012, heel + 0.04, metal], [rifle ? 0.105 : 0.05, 1, metal],
      [0.205, 1, metal], [0.214, 0.95, finish === 'plusP' ? gold : lead],
      [0.246, 0.95, finish === 'plusP' ? gold : lead], [0.255, 1, metal],
    ];
    if (nose === 'match') {
      rings.push([0.36, 1, metal], [0.37, 0.96, lead], [0.392, 0.96, lead], [0.4, 1, metal]);
    }
    if (rifle) {
      rings.push([nose === 'match' ? 0.45 : 0.5, 1, metal], [0.59, 0.96, metal],
        [0.68, 0.86, metal], [0.77, 0.7, metal], [0.83, 0.56, metal], [0.835, 0.547, tip]);
    } else {
      rings.push([0.53, 1, metal], [0.61, 0.985, metal], [0.69, 0.94, metal], [0.7, 0.93, tip]);
    }
    if (finish === 'hp') {
      const lip = rifle ? 0.32 : 0.69;
      rings.push([0.98, lip + 0.05, metal], [1, lip, metal], [1, lip * 0.72, metal],
        [0.98, lip * 0.68, black], [0.85, 0, black]);
    } else if (rifle) {
      rings.push([0.94, 0.23, tip], [0.995, 0.055, tip], [1, 0.035, tip], [1, 0, tip]);
    } else if (nose === 'ball') {
      rings.push([0.8, 0.81, tip], [0.89, 0.64, tip], [0.95, 0.45, tip], [0.989, 0.23, tip], [1, 0, tip]);
    } else {
      const face = nose === 'magnum' ? 0.68 : 0.5;
      rings.push([0.8, 0.85, tip], [0.98, face + 0.06, tip], [1, face, tip], [1, 0, tip]);
    }
    return turned(length, diameter, rings, true);
  } };
}

/** Fired projectiles only. The sabot has already fallen away from the penetrator. */
function dart(length: number, diameter: number, range: number, span: number, type: 'steel' | 'tungsten' | 'heavy' = 'steel'): Model {
  const heavy = type === 'heavy';
  return { length, range, wake: span / 0.044, spin: false, build(finish) {
    const cap = finish === 'raufoss' ? red : heavy ? steel : type === 'tungsten' ? blued : steel;
    // The Sabot's is black tungsten to its ground steel point, with the bright grooves the petals gripped it by.
    const rod = heavy ? blued : steel;
    const dart = turned(length, diameter, [
      [0, 0, blued], [0, 1, blued], [0.04, 1, blued], [0.05, 0.77, rod],
      [0.25, 0.77, rod], [0.26, 1, heavy ? steel : brass], [0.29, 1, heavy ? steel : brass], [0.3, 0.79, rod],
      [0.65, 0.79, rod], [0.66, 0.9, blued], [0.69, 0.9, blued], [0.7, 1, cap],
      [0.74, 1, cap], [0.98, 0.12, cap], [1, 0, steel],
    ], false, heavy ? 48 : 16);
    // Swept tail vanes. The same four blades are instanced across a whole flechette fan.
    const blade = new THREE.Shape();
    blade.moveTo(0, 0);
    blade.lineTo(span / 2, 0);
    blade.lineTo(span / 2, length * 0.065);
    blade.lineTo(0, length * 0.27);
    const thickness = diameter * 0.14;
    const fin = new THREE.ExtrudeGeometry(blade, { depth: thickness, bevelEnabled: false });
    fin.translate(0, 0, -thickness / 2).rotateX(Math.PI / 2).translate(0, 0, -length);
    const mat = new THREE.MeshStandardMaterial({ color: heavy ? blued : steel, metalness: 0.44, roughness: 0.35 });
    for (let i = 0; i < 4; i++) {
      const mesh = new THREE.Mesh(fin, mat);
      mesh.rotation.z = (i + 0.5) * Math.PI / 2;
      dart.add(mesh);
    }
    return dart;
  } };
}

/** Hyper Mag's Heat Slug. The exposed core runs through a pair of separated copper
 * collars and ends in a flat button. The suppressed Ghost keeps the metalwork cold. */
function heatSlug(ghost = false): Model {
  const length = 0.064, diameter = 0.039;
  const metal = ghost ? steel : copper;
  return { length, range: 0.22, wake: 1.25, spin: true, build() {
    const body = turned(length, diameter, [
      [0.06, 0, black], [0.06, 0.54, black], [0.02, 0.56, brass], [0, 0.73, brass],
      [0, 0.87, blued], [0.04, 0.98, blued], [0.13, 0.98, blued], [0.15, 0.82, black],
      [0.2, 0.82, black], [0.22, 1, metal], [0.32, 1, metal], [0.34, 0.8, black],
      [0.41, 0.8, black], [0.43, 1, metal], [0.56, 1, metal], [0.58, 0.95, blued],
      [0.68, 0.95, blued], [0.7, 0.93, metal], [0.84, 0.81, metal], [0.91, 0.65, metal],
      [0.92, 0.53, brass], [0.92, 0, black],
    ], true);
    const core = new THREE.LatheGeometry([
      [0, 0.04], [0.47, 0.04], [0.47, 0.1], [0.87, 0.15], [0.87, 0.47],
      [0.47, 0.55], [0.47, 0.96], [0.39, 1], [0, 1],
    ].map(([r, t]) => new THREE.Vector2(r * diameter / 2, (t - 1) * length)), 48);
    const insert = new THREE.Mesh(core.rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({
      color: ghost ? blued : gold, emissive: ghost ? 0 : 0xff6819, emissiveIntensity: 2.4,
      metalness: 0.42, roughness: 0.29,
    }));
    insert.name = 'bullet.hyperCore';
    return body.add(insert);
  } };
}

function slug(length: number, diameter: number, range: number): Model {
  return { length, range, wake: diameter / 0.034, spin: true, build: () => turned(length, diameter, [
    [0.09, 0, lead], [0, 0.75, lead], [0, 0.97, steel], [0.03, 1, steel], [0.23, 1, steel],
    [0.24, 0.9, lead], [0.3, 0.9, lead], [0.31, 1, brass], [0.41, 1, brass], [0.42, 0.96, steel],
    [0.79, 0.96, steel], [0.91, 0.87, steel], [0.99, 0.64, steel], [1, 0.56, steel], [1, 0, steel],
  ], true) };
}

// The 23 mm Mattock slug has a deep skirt, raised ribs and a broad lead dome.
const mattockSlug: Model = {
  length: 0.077, range: 0.235, wake: 1.65, spin: true, build() {
    const rings: Ring[] = [[0.22, 0, black], [0, 0.7, lead], [0, 0.95, steel], [0.04, 1, steel], [0.11, 1, steel]];
    for (const t of [0.14, 0.31, 0.48]) {
      rings.push([t, 0.87, lead], [t + 0.05, 0.87, lead], [t + 0.07, 1, steel], [t + 0.14, 1, steel]);
    }
    rings.push([0.67, 0.91, copper], [0.73, 0.91, copper], [0.74, 0.9, lead],
      [0.87, 0.79, lead], [0.96, 0.57, lead], [1, 0.34, lead], [1, 0, lead]);
    return turned(mattockSlug.length, 0.057, rings, true);
  },
};

/** Steel solid shot with a stepped cap and two copper driving bands. Explosive shells have
 * a painted body and a separate fuze. A scab load has a much wider, softer nose. */
function cannon(length: number, diameter: number, range: number, type: 'solid' | 'core' | 'scab' | 'he' | 'flak' | 'artillery'): Model {
  const fused = type === 'he' || type === 'flak' || type === 'artillery';
  const body = fused ? 0x65704c : blued;
  const band = type === 'flak' ? red : fused ? gold : type === 'core' ? black : 0xe8e9dc;
  const cap = type === 'core' ? 0x71798a : steel;
  const rings: Ring[] = [
    [0.028, 0, black], [0.028, 0.45, black], [0.02, 0.47, brass], [0, 0.5, brass],
    [0, 0.78, body], [0.02, 0.85, body], [0.115, 0.94, body],
    [0.12, 1, copper], [0.18, 1, copper], [0.185, 0.95, lead], [0.205, 0.95, lead],
    [0.21, 1, copper], [0.25, 1, copper], [0.255, 0.94, body], [0.46, 0.94, body],
    [0.465, 0.94, band], [0.51, 0.94, band], [0.515, 0.94, body], [0.59, 0.94, body],
    [0.6, 0.91, black], [0.61, 0.91, black],
  ];
  if (type === 'flak') {
    rings.push([0.62, 0.93, body], [0.79, 0.84, body], [0.8, 0.85, brass], [0.84, 0.85, brass],
      [0.85, 0.78, blued], [0.93, 0.69, blued], [0.94, 0.54, steel], [1, 0.49, steel]);
  } else if (fused) {
    rings.push([0.62, 0.93, body], [0.72, 0.86, body], [0.86, 0.56, body],
      [0.865, 0.55, brass], [0.9, 0.55, brass], [0.91, 0.45, steel], [0.99, 0.31, steel], [1, 0.25, steel]);
  } else if (type === 'scab') {
    rings.push([0.62, 0.92, copper], [0.88, 0.91, copper], [0.97, 0.8, copper], [1, 0.62, lead]);
  } else {
    rings.push([0.62, 0.93, cap], [0.69, 0.9, cap], [0.79, 0.76, cap], [0.88, 0.54, cap],
      [0.94, 0.33, cap], [0.996, 0.084, cap], [1, 0.066, cap]);
  }
  rings.push([1, 0, rings[rings.length - 1][2]]);
  return { length, range, wake: diameter / 0.035, spin: true, build: () => turned(length, diameter, rings, true) };
}

function solidRound(length: number, diameter: number, range: number, rings: Ring[]): Model {
  return { length, range, wake: diameter / 0.026, spin: true, build: () => turned(length, diameter, rings, true) };
}

export const rounds = {
  pistol: jacket(0.029, 0.019, 0.195, 'ball'),
  compact: jacket(0.025, 0.017, 0.195, 'ball', 0xe68f57),
  subsonic: jacket(0.033, 0.02, 0.2, 'flat'),
  revolver: jacket(0.041, 0.025, 0.205, 'magnum', brass),
  magnum: jacket(0.045, 0.028, 0.21, 'flat'),
  hyper: heatSlug(),
  ghost: heatSlug(true),
  carbine: jacket(0.046, 0.014, 0.22, 'spitzer'),
  hyperburst: jacket(0.052, 0.014, 0.22, 'match', brass),
  rifle: jacket(0.074, 0.023, 0.22, 'spitzer'),
  service: jacket(0.087, 0.026, 0.23, 'match', 0xe99151),
  // The rotary's bursting load has a capped nose. Iron Storm stacks against a recessed heel.
  rotary: solidRound(0.075, 0.024, 0.22, [
    [0.03, 0, blued], [0, 0.76, copper], [0.08, 1, copper], [0.21, 1, copper],
    [0.22, 0.93, black], [0.26, 0.93, black], [0.27, 1, brass], [0.49, 1, brass],
    [0.51, 0.99, red], [0.59, 0.95, red], [0.6, 0.94, steel], [0.74, 0.78, steel],
    [0.89, 0.47, steel], [0.9, 0.44, red], [1, 0.16, red], [1, 0, red],
  ]),
  stacked: solidRound(0.042, 0.016, 0.22, [
    [0.25, 0, black], [0, 0.79, blued], [0, 1, brass], [0.13, 1, brass], [0.16, 0.86, blued],
    [0.36, 0.86, blued], [0.38, 1, brass], [0.46, 1, brass], [0.47, 0.96, steel],
    [0.63, 0.93, steel], [0.79, 0.71, steel], [0.96, 0.29, steel], [1, 0.18, steel], [1, 0, steel],
  ]),
  heavy: jacket(0.124, 0.036, 0.265, 'match'),
  fifty: jacket(0.145, 0.041, 0.29, 'match', brass),
  slug: slug(0.057, 0.043, 0.215),
  mattockSlug,
  needle: dart(0.057, 0.004, 0.22, 0.013),
  flechette: dart(0.085, 0.006, 0.32, 0.019),
  bodkin: dart(0.115, 0.008, 0.3, 0.026),
  bodkinTungsten: dart(0.126, 0.009, 0.3, 0.026, 'tungsten'),
  sabot: dart(0.273, 0.021, 0.47, 0.076, 'heavy'),
  auger: cannon(0.211, 0.069, 0.38, 'solid'),
  tungsten: cannon(0.226, 0.069, 0.4, 'core'),
  scab: cannon(0.182, 0.069, 0.35, 'scab'),
  shell: cannon(0.192, 0.069, 0.37, 'he'),
  flak: cannon(0.192, 0.069, 0.37, 'flak'),
  howitzer: cannon(0.315, 0.115, 0.55, 'artillery'),
};

/** A camera-facing strip in the local flight axis. The two edges curl independently
 * as condensation spreads. Normal alpha blending keeps it grey even against darkness.
 * Replay time drives the turbulence while the world's particle clock is stopped. */
export function vapor(clock: THREE.IUniform<number>, fade: THREE.IUniform<number>, size: number, opacity: number) {
  const length = size * 0.52;
  const strip = new THREE.PlaneGeometry(0.097 * size, length, 1, 24);
  strip.translate(0, length / 2, 0).rotateX(-Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    uniforms: { clock, fade, opacity: { value: opacity } },
    vertexShader: /* glsl */ `
      varying vec3 coords;
      void main() {
        mat4 mv = modelViewMatrix;
        float seed = 0.;
        #ifdef USE_INSTANCING
          mv *= instanceMatrix;
          seed = float(gl_InstanceID) * 13.17;
        #endif
        vec3 axis = mv[2].xyz;
        vec3 side = cross(axis, mv[3].xyz);
        side /= max(length(side), 0.00001);
        float width = 0.18 + 0.82 * sqrt(uv.y);
        vec3 v = mv[3].xyz + axis * position.z + side * position.x * width;
        gl_Position = projectionMatrix * vec4(v, 1.);
        coords = vec3(uv.x * 2. - 1., uv.y, seed);
      }`,
    fragmentShader: /* glsl */ `
      uniform float clock, fade, opacity;
      varying vec3 coords;
      float hash(vec2 p) {
        vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973));
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f*f*(3.-2.*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), f.x),
                   mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
      }
      void main() {
        float x = coords.x, t = coords.y;
        vec2 p = vec2(t * 17. - clock * 7., x * 2.5 + coords.z);
        float eddy = noise(p + clock * 0.8);
        float fine = noise(p * 3.1 + eddy * 1.7);
        float curl = (eddy - 0.5) * 0.66 + (fine - 0.5) * 0.26;
        float d = x + curl * (0.58 + t);
        float rim = abs(d) - (0.37 - 0.23 * t);
        float mist = exp(-5. * d*d) * (0.37 + 0.48 * fine);
        float wisp = exp(-68. * rim*rim) * (0.26 + 0.41 * eddy);
        float a = (mist + wisp) * smoothstep(0., 0.012, t) * (1. - smoothstep(.02, 1., t));
        a *= (1. - smoothstep(.66, 1., abs(x))) * smoothstep(t * .72, .85, fine * .38 + eddy * .62);
        gl_FragColor = vec4(vec3(.68, .75, .81), a * opacity * fade);
      }`,
  });
  const mesh = new THREE.Mesh(strip, material);
  mesh.name = 'bullet.vapor';
  return mesh;
}

/** Rolled copper jacket, six uneven folded petals and an exposed lead core.
 * One vertex-coloured mesh for the entire spent pellet batch. Local +Z is the nose. */
export function mushroom(radius: number, half: number, capacity: number) {
  const profile = [
    [0, -1, 0x754128], [0.85, -1, 0xd77c39], [1, -0.85, 0xffb25e],
    [0.94, -0.67, 0x7a3922], [1, -0.52, 0xf09a49], [1, 0.18, 0xc56126],
    [1.32, 0.12, 0x94401e], [1.68, -0.12, 0xc26e38], [1.87, 0, 0xffb454],
    [1.8, 0.41, 0xffcd89], [1.39, 0.72, 0xd16a32], [1.03, 0.78, 0x713119],
    [0.98, 0.76, 0x504841], [0.88, 0.89, 0xbdb4a2], [0.59, 1, 0xddd6c6], [0, 0.93, 0x887d74],
  ];
  const geometry = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r * radius, z * half)), 48);
  const pos = geometry.getAttribute('position');
  const colors = [];
  for (let i = 0; i < pos.count; i++) {
    const j = i % profile.length;
    const a = Math.floor(i / profile.length) * Math.PI / 24;
    const fold = Math.pow(0.5 + 0.5 * Math.cos(6 * a + 0.35 * Math.sin(3 * a)), 3);
    const skirt = Math.max(0, 1 - Math.abs(j - 8) / 4);
    const r = 1 - skirt * (0.32 * fold + 0.065 * Math.sin(3 * a));
    pos.setXYZ(i, pos.getX(i) * r, pos.getY(i) + half * skirt * (0.28 * fold + 0.12 * Math.cos(5 * a)), pos.getZ(i) * r);
    const c = new THREE.Color(profile[j][2]).multiplyScalar(1 - skirt * fold * 0.53);
    colors.push(c.r, c.g, c.b);
  }
  geometry.rotateX(Math.PI / 2);
  geometry.computeVertexNormals();
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({
    vertexColors: true, metalness: 0.52, roughness: 0.31, emissive: 0x421908,
  }), capacity);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return mesh;
}
