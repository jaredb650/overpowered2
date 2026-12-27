/**
 * The Office's night rain: streaks in a box that travels with the camera and the small rings they raise where they land, in one
 * draw. Never under a roof: a drop that would fall through one lands on it, until that piece of it comes down. Fewer on Medium and
 * none on Low.
 */
import * as THREE from 'three';
import { mulberry32 } from '../../../core/math';
import type { Ctx } from '../../../core/contracts';
import type { DestructionManager } from '../../destruction';
import type { Kit } from '../../kit/kit';
import { createPlumes } from '../../kit/plume';
import type { Scenery } from '../spec';
import { B, BRIDGE, CANOPY, LV, PARK, TOWER, type Rect } from './plan';

const BOX = new THREE.Vector3(25, 13, 25);
const DROPS = 5200, SHARE = [0, 0.4, 1, 1];

/** Every roof over the map and its height, tallest first: a point under several takes the first. */
export const ROOFS: readonly (Rect & { y: number })[] = [
  { x0: TOWER.x0 - 0.3, x1: TOWER.x1 + 0.3, z0: TOWER.z0 - 0.3, z1: TOWER.z1 + 0.3, y: TOWER.top },
  { x0: B.x0 - 0.4, x1: B.x1 + 0.4, z0: B.z0 - 0.4, z1: B.z1 + 0.4, y: LV.roof },
  { x0: PARK.x0 - 0.3, x1: PARK.x1 + 0.3, z0: PARK.z0 - 0.3, z1: PARK.z1 + 0.3, y: LV.roof },
  { x0: BRIDGE.x0, x1: BRIDGE.x1, z0: BRIDGE.z0 - 0.4, z1: BRIDGE.z1 + 0.4, y: BRIDGE.roof },
  { x0: CANOPY.x0, x1: CANOPY.x1, z0: CANOPY.z0, z1: CANOPY.z1, y: CANOPY.top },
  { x0: -40, x1: -34, z0: 47.2, z1: 49, y: 2.6 },
];

const CELL = 0.5, WET = 0.015;
const AREA = {
  x0: Math.min(...ROOFS.map(r => r.x0)), z0: Math.min(...ROOFS.map(r => r.z0)),
  nx: 0, nz: 0,
};
AREA.nx = Math.ceil((Math.max(...ROOFS.map(r => r.x1)) - AREA.x0) / CELL);
AREA.nz = Math.ceil((Math.max(...ROOFS.map(r => r.z1)) - AREA.z0) / CELL);

/** How high rain lands on every half metre of the site. Where a piece has gone it is read again from what still stands. */
export class RoofMap {
  readonly tops = new Float32Array(AREA.nx * AREA.nz);
  readonly texture = new THREE.DataTexture(this.tops, AREA.nx, AREA.nz, THREE.RedFormat, THREE.FloatType);
  private readonly whole: Float32Array;
  private readonly stale = new Set<number>();
  private readonly off: () => void;
  private next = 0;

  constructor(private readonly destruction: Pick<DestructionManager, 'onRelease' | 'getCluster'>) {
    for (let j = 0; j < AREA.nz; j++) for (let i = 0; i < AREA.nx; i++) {
      const x = AREA.x0 + (i + 0.5) * CELL, z = AREA.z0 + (j + 0.5) * CELL;
      this.tops[j * AREA.nx + i] = ROOFS.find(r => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1)?.y ?? WET;
    }
    this.whole = this.tops.slice();
    this.texture.needsUpdate = true;
    this.off = destruction.onRelease((_, n) => this.cells(n, c => this.stale.add(c)));
  }

  /** The half metres under a piece. */
  private cells(n: { basePos: THREE.Vector3; half: THREE.Vector3; baseQuat: THREE.Quaternion }, fn: (cell: number) => void): void {
    // Beams and braces lie at angles; the box round them is near enough for rain.
    _axis.set(1, 0, 0).applyQuaternion(n.baseQuat);
    let hx = Math.abs(_axis.x) * n.half.x, hz = Math.abs(_axis.z) * n.half.x;
    _axis.set(0, 1, 0).applyQuaternion(n.baseQuat);
    hx += Math.abs(_axis.x) * n.half.y; hz += Math.abs(_axis.z) * n.half.y;
    _axis.set(0, 0, 1).applyQuaternion(n.baseQuat);
    hx += Math.abs(_axis.x) * n.half.z; hz += Math.abs(_axis.z) * n.half.z;
    const i0 = Math.max(0, Math.floor((n.basePos.x - hx - AREA.x0) / CELL)), i1 = Math.min(AREA.nx, Math.ceil((n.basePos.x + hx - AREA.x0) / CELL));
    const j0 = Math.max(0, Math.floor((n.basePos.z - hz - AREA.z0) / CELL)), j1 = Math.min(AREA.nz, Math.ceil((n.basePos.z + hz - AREA.z0) / CELL));
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) fn(j * AREA.nx + i);
  }

  /** At most four times a second, and only after something came down. */
  update(dt: number): void {
    this.next -= dt;
    if (!this.stale.size || this.next > 0) return;
    this.next = 0.25;
    for (const c of this.stale) this.tops[c] = WET;
    for (const n of this.destruction.getCluster('office')?.nodes ?? []) {
      if (n.state !== 'intact') continue;
      const top = n.basePos.y + n.half.y;
      this.cells(n, c => { if (this.stale.has(c) && this.tops[c]! < top) this.tops[c] = top; });
    }
    this.stale.clear();
    this.texture.needsUpdate = true;
  }

  reset(): void {
    this.stale.clear();
    this.tops.set(this.whole);
    this.texture.needsUpdate = true;
  }

  dispose(): void { this.off(); this.texture.dispose(); }
}
const _axis = new THREE.Vector3();

function createRain(roofs: RoofMap): { mesh: THREE.Mesh; geometry: THREE.InstancedBufferGeometry; update: (time: number) => void; dispose: () => void } {
  const rng = mulberry32(0x7a1), at = new Float32Array(DROPS * 4);
  // Every third is a ring on the ground. Interleaved, so a cheaper level draws the same mix.
  for (let i = 0; i < DROPS; i++) at.set([rng() * BOX.x, rng() * BOX.y, rng() * BOX.z, i % 3 ? rng() : -rng()], i * 4);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute('drop', new THREE.InstancedBufferAttribute(at, 4));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      t: { value: 0 }, box: { value: BOX },
      roofs: { value: roofs.texture }, area: { value: new THREE.Vector4(AREA.x0, AREA.z0, AREA.nx * CELL, AREA.nz * CELL) },
    },
    vertexShader: `
      attribute vec4 drop;
      uniform float t;
      uniform vec3 box;
      uniform sampler2D roofs;
      uniform vec4 area;
      varying vec2 at;
      varying vec2 ink;
      float land(vec2 p){
        vec2 at = (p - area.xy) / area.zw;
        return any(lessThan(at, vec2(0.))) || any(greaterThan(at, vec2(1.))) ? .015 : texture2D(roofs, at).r;
      }
      void main(){
        float flat_ = step(drop.w, 0.), s = abs(drop.w);
        vec3 fall = vec3(1.1, -11. - 3. * s, .5), p = drop.xyz, half_ = box * .5;
        at = vec2(position.x, position.y);
        vec4 v;
        if(flat_ < .5){
          p = mod(p + fall * t - cameraPosition + half_, box) - half_;
          float d = length(p.xz), top;
          p += cameraPosition;
          top = land(p.xz);
          vec3 a = (viewMatrix * vec4(p, 1.)).xyz, b = (viewMatrix * vec4(p - fall * (.032 + .02 * s), 1.)).xyz;
          vec2 dir = normalize(b.xy / -b.z - a.xy / -a.z + 1e-5);
          v = vec4(mix(a, b, position.y), 1.);
          // At least a pixel or so wide: a thinner streak would only flicker.
          v.xy += vec2(-dir.y, dir.x) * position.x * max(.003, -a.z * .0007);
          ink = vec2(p.y > top ? smoothstep(1.5, 4.5, d) * (1. - smoothstep(9., 12.5, d)) * (.5 + .5 * s) * .8 : 0., 0.);
        } else {
          float beat = t * (2.2 + s) + s * 40., life = fract(beat), n = floor(beat);
          p.xz += vec2(fract(sin(n * 12.98 + s * 91.) * 437.5), fract(sin(n * 78.23 + s * 53.) * 437.5)) * box.xz;
          p.xz = mod(p.xz - cameraPosition.xz + half_.xz, box.xz) - half_.xz;
          float d = length(p.xz), size = .015 + .06 * life;
          p.xz += cameraPosition.xz;
          p.y = land(p.xz);
          at.y = position.y * 2. - 1.;
          v = viewMatrix * vec4(p.x + at.x * size, p.y, p.z + at.y * size, 1.);
          ink = vec2((1. - life) * (1. - smoothstep(8., 12.5, d)) * step(p.y, cameraPosition.y) * .5, 1.);
        }
        gl_Position = ink.x > .002 ? projectionMatrix * v : vec4(2., 2., 2., 1.);
      }`,
    fragmentShader: `
      varying vec2 at;
      varying vec2 ink;
      void main(){
        float a = ink.y > .5 ? smoothstep(.55, .85, length(vec2(at.x, at.y))) * (1. - smoothstep(.85, 1., length(vec2(at.x, at.y))))
                             : (1. - abs(at.x)) * smoothstep(0., .25, at.y) * (1. - at.y * .8);
        a *= ink.x;
        gl_FragColor = vec4(vec3(.42, .52, .64) * a, a * .35);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'rain';
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return { mesh, geometry, update: time => { material.uniforms.t!.value = time; }, dispose: () => { geometry.dispose(); material.dispose(); } };
}

/** Steam on both settings, rain at night. */
export function createWeather(k: Kit, ctx: Ctx, day: boolean, destruction: DestructionManager): Scenery {
  const root = new THREE.Group(), steam = createPlumes(k), roofs = day ? null : new RoofMap(destruction), rain = roofs && createRain(roofs);
  root.add(steam.mesh);
  if (rain) root.add(rain.mesh);
  return {
    root,
    update: (time, dt) => {
      steam.update(time);
      if (!rain) return;
      roofs!.update(dt);
      const share = SHARE[ctx.render.qualityLevel ?? 2] ?? 1;
      rain.geometry.instanceCount = Math.floor(DROPS * share);
      rain.mesh.visible = share > 0;
      // Wrapped long before a float in the shader runs out of steps.
      rain.update(time % 3400);
    },
    reset: () => roofs?.reset(),
    dispose: () => { steam.dispose(); rain?.dispose(); roofs?.dispose(); },
  };
}
