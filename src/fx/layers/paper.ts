import * as THREE from 'three';
import { InstanceRing } from '../gpu/ring';
import type { FxUniforms } from './shared';
import type { MaterialLibrary } from '../../core/contracts';

/**
 * Loose sheets, tufts of stuffing and leaves (each its tree's colour). Thrown, they brake hard in the air, then rock and slide their way down like paper does and lie
 * where they land. All of it is worked out in the vertex shader from the throw, so a hundred sheets cost one draw and no frame work.
 * They are solid and lit by the room (the shared material patch), so they never glow in a dark corner.
 */
export const PaperTuning = { cap: 1200, drag: 2.6, fall: { sheet: 0.95, tuft: 0.55, leaf: 1.15 }, /** Some sheets drop, some float: times 0.75 to 1.65. Alike, a drawerful came down as one clump that seemed to hang. */ pace: [0.75, 0.9], life: 45, perFrame: 48, leavesPerFrame: 96 };

export type PaperKind = 'sheet' | 'tuft' | 'leaf';

const PARS = /* glsl */ `
attribute vec4 aP, aV, aR, aK;
uniform float uTime;
varying vec3 vPaper;
varying vec2 vSheet;
varying float vTuft;
vec3 paperTurn(vec3 v, vec3 axis, float a) { float s = sin(a), c = cos(a); return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c); }
`;
/** aP start, birth. aV throw, life. aR landing time, floor, seed, size. aK tint, kind. */
const NORMAL = /* glsl */ `
float pAge = uTime - aP.w, pT = clamp(pAge, 0.0, aR.x), pSeed = aR.z;
float pLive = step(0.0, pAge) * (1.0 - smoothstep(aV.w - 1.0, aV.w, pAge));
// It rocks about one level axis while it falls and lies flat at the end.
float pAir = smoothstep(0.0, 0.5, aR.x - pT), pRate = 3.6 + pSeed * 2.4;
float pRock = sin(pT * pRate + pSeed * 40.0) * 0.95 * pAir + (1.0 - smoothstep(0.0, 0.7, pT)) * 5.0 * (pSeed - 0.3);
float pYaw = pSeed * 6.283 + pT * (pSeed - 0.5) * 2.2;
vec3 pAxis = vec3(cos(pYaw), 0.0, sin(pYaw));
float pCurl = (0.12 + 0.5 * pAir) * (fract(pSeed * 7.0) - 0.35);
vec3 objectNormal = normalize(vec3(-pCurl * position.x * 2.0, 1.0, 0.0));
objectNormal = paperTurn(objectNormal, vec3(0.0, 1.0, 0.0), -pYaw);
objectNormal = paperTurn(objectNormal, pAxis, pRock);
`;
const POSITION = /* glsl */ `
float pF = (1.0 - exp(-${PaperTuning.drag.toFixed(1)} * pT)) / ${PaperTuning.drag.toFixed(1)};
float pTuft = step(0.5, aK.w) * step(aK.w, 1.5);
float pFall = aK.w > 1.5 ? ${PaperTuning.fall.leaf} : pTuft > 0.5 ? ${PaperTuning.fall.tuft} : ${PaperTuning.fall.sheet} * (${PaperTuning.pace[0]} + ${PaperTuning.pace[1]} * pSeed);
vec3 pAt = aP.xyz + aV.xyz * pF;
pAt.y = max(aR.y + 0.004 + pSeed * 0.012, pAt.y - pFall * (pT - pF));
pAt.xz += vec2(-pAxis.z, pAxis.x) * cos(pT * pRate + pSeed * 40.0) * (aK.w > 1.5 ? 0.34 : 0.16) * pAir * min(1.0, pT * 2.0);
vec3 transformed = vec3(position.x * (aK.w > 0.5 ? 1.0 : 0.707), pCurl * position.x * position.x * 0.8 + (pTuft > 0.5 ? 0.7 * (0.35 - dot(position.xz, position.xz)) : 0.0), position.z);
transformed = paperTurn(transformed, vec3(0.0, 1.0, 0.0), -pYaw);
transformed = pAt + paperTurn(transformed, pAxis, pRock) * aR.w * pLive;
vPaper = aK.rgb;
vSheet = position.xz + 0.5;
vTuft = aK.w;
`;

/** Seconds until a sheet thrown at `vy` from `height` above the floor lies on it. */
export function paperLanding(height: number, vy: number, fall: number): number {
  const k = PaperTuning.drag;
  let t = Math.max(0.05, height / fall);
  // y(t) flattens to a straight line, so a few steps settle it.
  for (let i = 0; i < 6; i++) t = Math.max(0.05, (height + (vy + fall) * (1 - Math.exp(-k * t)) / k) / fall);
  return t;
}

export class PaperLayer {
  readonly ring: InstanceRing;
  private inFrame = 0;

  constructor(scene: THREE.Scene, uniforms: FxUniforms, materials?: MaterialLibrary) {
    const base = new THREE.PlaneGeometry(1, 1, 4, 2).rotateX(-Math.PI / 2);
    base.deleteAttribute('uv');
    const ring = this.ring = new InstanceRing(base, PaperTuning.cap, ['aP', 'aV', 'aR', 'aK']);
    const material = new THREE.MeshStandardMaterial({ roughness: 0.92, side: THREE.DoubleSide });
    material.name = 'fx.paper';
    material.onBeforeCompile = shader => {
      shader.uniforms.uTime = uniforms.uTime;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${PARS}`)
        .replace('#include <beginnormal_vertex>', NORMAL).replace('#include <begin_vertex>', POSITION);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPaper;\nvarying vec2 vSheet;\nvarying float vTuft;')
        .replace('#include <color_fragment>', /* glsl */ `
          vec3 paper = vPaper;
          if (vTuft < 0.5) {
            // Typed lines, a heading and a margin. At a distance they average out.
            vec2 m = step(vec2(0.12, 0.09), vSheet) * step(vSheet, vec2(0.88, 0.93));
            float line = step(0.55, fract(vSheet.y * 17.0)) * step(vSheet.x, 0.62 + 0.26 * fract(sin(floor(vSheet.y * 17.0) * 12.9) * 437.0));
            paper *= 1.0 - 0.5 * line * m.x * m.y * (1.0 - smoothstep(0.02, 0.06, fwidth(vSheet.y)));
          } else if (vTuft > 1.5) {
            // A pointed blade with a midrib, one half in its own shade.
            vec2 l = vSheet - 0.5;
            if (abs(l.x) > 0.34 * cos(l.y * 3.1416) * (1.0 - 0.7 * l.y)) discard;
            paper *= (l.x > 0.0 ? 1.12 : 0.78) + 0.4 * (1.0 - smoothstep(0.0, 0.05, abs(l.x)));
          } else if (distance(vSheet, vec2(0.5)) > 0.36 + 0.13 * sin(atan(vSheet.y - 0.5, vSheet.x - 0.5) * 5.0)) discard;
          diffuseColor.rgb = paper;`);
    };
    const mesh = ring.object = new THREE.Mesh(ring.geometry, (materials?.patch?.(material) as THREE.Material | undefined) ?? material);
    mesh.name = 'fx.paper';
    mesh.frustumCulled = mesh.visible = mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }

  add(birth: number, at: THREE.Vector3, vel: THREE.Vector3, floor: number, kind: PaperKind, tint?: readonly [number, number, number]): void {
    const tuft = kind === 'tuft', leaf = kind === 'leaf';
    if (this.inFrame++ >= (leaf ? PaperTuning.leavesPerFrame : PaperTuning.perFrame)) return;
    const seed = Math.random(), fall = PaperTuning.fall[kind] * (tuft || leaf ? 1 : PaperTuning.pace[0]! + PaperTuning.pace[1]! * seed), land = paperLanding(Math.max(0, at.y - floor), vel.y, fall);
    const life = land + PaperTuning.life * (0.7 + Math.random() * 0.3), d = this.ring.data, i = this.ring.alloc(birth + life);
    at.toArray(d, i);
    d[i + 3] = birth;
    vel.toArray(d, i + 4);
    d[i + 7] = life;
    d[i + 8] = land;
    d[i + 9] = floor;
    d[i + 10] = seed;
    d[i + 11] = leaf ? 0.09 + Math.random() * 0.08 : tuft ? 0.035 + Math.random() * 0.055 : 0.3;
    // Mostly white forms, some carbon copies in yellow and pink.
    const c = tuft ? 0 : Math.random(), g = 0.68 + Math.random() * 0.12;
    d[i + 12] = g;
    d[i + 13] = g * (c > 0.93 ? 0.66 : c > 0.84 ? 0.9 : 0.98);
    d[i + 14] = g * (c > 0.93 ? 0.68 : c > 0.84 ? 0.52 : 0.92);
    if (leaf && tint) {
      const v = 0.6 + Math.random() * 0.7;
      for (let k = 0; k < 3; k++) d[i + 12 + k] = tint[k]! * v;
    }
    d[i + 15] = leaf ? 2 : tuft ? 1 : 0;
  }

  sync(now: number): void {
    this.inFrame = 0;
    this.ring.sync(now);
  }
}
