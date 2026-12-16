import { DevFlags } from '../../core/devflags';
import { Gore5 } from '../../core/gore5';
import { ROWS } from './garment';
import type { LooseEdge } from './looseMaterial';

/** The previous fire and opening switches still select their original treatment. */
export function heatEnabled(): boolean {
  return Gore5.heat && DevFlags.fire && DevFlags.burnAway && DevFlags.burnLook &&
    DevFlags.underSkin && DevFlags.layeredWounds && DevFlags.tornSurfaces;
}

/** Use the inside mesh's existing aIn input. Signed millimetres from a free
 * vertex to its own attachment, or to the chord between two attachments.
 * The chord tightens a bowed span without dragging its ends together.
 * Built with the fitted strips, independent of the live spring positions. */
export function heatPull(p: ArrayLike<number>, edges: readonly LooseEdge[]): Int8Array {
  const pull = new Int8Array(p.length);
  const aim = (v: number, a: number, b = a, t = 0) => {
    for (let i = 0; i < 3; i++) {
      const delta = p[3 * a + i]! * (1 - t) + p[3 * b + i]! * t - p[3 * v + i]!;
      pull[3 * v + i] = Math.round(Math.max(-127, Math.min(127, delta * 1000)));
    }
  };
  for (const edge of edges) {
    if (edge.hems) for (const hem of edge.hems) {
      for (let i = 1; i < ROWS * 3; i++) if (i % ROWS) aim(hem.start + i, hem.start + i - i % ROWS);
    }
    if (edge.spans) for (const { first, width, rows, side, thread } of edge.spans) {
      // The rows of folds run down each rail. Bands run across it.
      const stride = side === undefined ? 1 : width;
      const freeRows = side === 0 ? rows - 1 : rows;
      for (let c = 0; c < width; c++) {
        const root = first + c * (side === undefined ? rows : 1);
        const end = side === 0 ? root + (rows - 1) * stride : root;
        for (let j = 1; j < freeRows; j++) aim(root + j * stride, root, end, j / (rows - 1));
      }
      // The fringe shares the third row of the rim's first rail.
      if (thread !== undefined) for (let j = 0; j < 6; j++) aim(thread + j, first);
    }
  }
  return pull;
}

/** Only the fitted layers use this part of the fire front. Their thin ends
 * dry ahead of the skin, then tighten. Cooling changes the finish alone. */
export const HEAT_VERTEX = /* glsl */ `
#ifdef OP2_TEAR_HEAT
  if (heated) {
    float dose = max(smoothstep(-0.23, 0.46, behind), smoothstep(0.0, OP2_OPEN_SKIN, fire));
    vFire.y = dose;
    #ifdef OP2_TISSUE
    // Leave a rigid lip, either end of a bridge and the inset wall pinned.
    bool metal = vSub == 1 && aFibre.z > 1.5 && aFibre.z < 2.5;
    // A patch with no fitted edges aliases aIn to aFibre.
    if (!metal && any(notEqual(aIn, aFibre)) && ((vSub >= 1 && vSub <= 6) || vSub == 8 || vSub == 9)) {
      float t = vSub == 9 ? 4.0 * aFibre.x * (1.0 - aFibre.x) : aFibre.x;
      float dry = smoothstep(0.02, 0.52, dose);
      vec3 retreat = aIn * 0.001;
      float curl = min(length(retreat) * 0.44, vSub == 8 ? 0.014 : 0.005);
      transformed += retreat * (dry * 0.58) + normal * (curl * dry * t * t);
    }
    #endif
  }
#endif
`;

/** The attached wall holds until its skin is gone. Fringes, folds and
 * strands recede from the free ends in that order. Heat can go out at any
 * point and leave a shortened, dull strip in place. */
export const HEAT_LAYER = /* glsl */ `
#ifdef OP2_TEAR_HEAT
  if (heated && vFire.y > 0.0) {
    bool rigid = (vSub == 1 || vSub == 10) && vFibre.z > 1.5 && vFibre.z < 2.5;
    bool fixedWall = vSub == 0 || vSub == 7 || vSub == 10 || rigid;
    float freeEnd = vSub == 9 ? 4.0 * t * (1.0 - t) : t;
    float grain = 0.63 * micro.a + 0.37 * macro.r;
    float depth = vSub >= 4 && vSub <= 7 ? 0.14 : 0.0;
    float thin = vSub == 2 ? 0.19 : vSub == 8 ? 0.09 : 0.0;
    // Keep short strands continuous until the centre lets go. A large
    // noise term can leave individual pixels floating beyond a lost end.
    float fray = (grain - 0.5) * (depth > 0.0 ? 0.06 : 0.16);
    float left = 0.81 + depth - thin - 0.43 * freeEnd + fray - vFire.y;
    if (!fixedWall && left <= 0.0) discard;
    float dry = smoothstep(0.0, 0.25, vFire.y);
    float coal = smoothstep(0.03, 0.4, vFire.y + dry * ((grain - 0.5) * 0.31 - depth * 0.58 + thin));
    float front = 0.09 + 0.46 * smoothstep(0.09, 0.85, vFire.y);
    float lip = fixedWall ? 1.0 - smoothstep(0.0, 0.081, abs(t - front + (grain - 0.5) * 0.53))
                          : 1.0 - smoothstep(0.0, 0.075, left);
    float ash = max(lip, crack) * (0.46 + 0.54 * micro.r);
    vec3 crust = mix(vec3(0.012, 0.007, 0.006), vec3(0.065, 0.032, 0.016), grain);
    crust += vec3(0.162, 0.149, 0.13) * ash * (1.0 - sHeat);
    sAlb = mix(sAlb, crust, coal);
    sHeight += coal * (0.0014 * lip - 0.0011 * crack);
    sRough = mix(sRough, rigid ? 0.62 : 0.91, dry);
    sChar = max(sChar, coal);
    if (!rigid && sHeat > 0.0) {
      float pulse = 0.75 + 0.25 * sin(uHeatTime * 8.0 + dot(vBind, vec3(184.0, 49.0, 107.0)));
      float fleck = smoothstep(0.23, 0.65, micro.r * 0.58 + macro.a * 0.42);
      sGlow += vec3(0.93, 0.103, 0.009) * (lip + 0.11 * crack) * coal * sHeat * pulse * fleck;
    }
  }
#endif
`;

/** Apply after the film and the contact family. Keep the full opening as
 * its edge cooks, including when only the far side has caught fire. */
export const HEAT_RIM = /* glsl */ `
#ifdef OP2_TEAR_HEAT
    if (tornLayer > 0.0 && rimDose > 0.0 && ring > 0.0) {
      float d = edge / rimWidth;
      float dry = smoothstep(0.0, 0.24, rimDose) * ring;
      float coal = smoothstep(0.06, 0.44, rimDose) * ring;
      float vein = 0.61 * micro.a + 0.39 * macro.r;
      float lip = 1.0 - smoothstep(0.0, 0.16, abs(d + (vein - 0.5) * 0.87 - 0.23 * splitTip));
      float flake = max(lip, splitWall) * smoothstep(0.28, 0.67, vein);
      vec3 crust = mix(vec3(0.007, 0.005, 0.004), vec3(0.046, 0.026, 0.015), vein);
      sAlb = mix(sAlb, crust + vec3(0.102, 0.083, 0.071) * flake * (1.0 - rimHeat), coal);
      sRough = mix(sRough, 0.91, dry);
      sFilm *= 1.0 - dry;
      sBare *= 1.0 - dry;
      sCoal = max(sCoal, coal);
      sWoundH += coal * (0.0015 * flake - 0.0008 * splitWall);
      sGlow += vec3(0.79, 0.085, 0.007) * rimHeat * coal * flake * (1.0 - sPlate);
    }
#endif
`;
