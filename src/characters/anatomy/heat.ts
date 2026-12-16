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

/** Uneven shrinkage pushes up ridges just ahead of the char front. Use
 * the same distance bias as the patch underneath. The fire simulation
 * owns how far the front got. No age noise or changes on cooling. */
export const HEAT_BUCKLE = /* glsl */ `
#ifdef OP2_RESPONSE_HEAT
{
  float extent = op2Extra(OP2_RESPONSE_PARAMS).z;
  if (extent > 0.001 && extent <= 1.0 && aMat.g < 0.5) {
    vec4 source = op2Extra(OP2_FIRE_HEAT - 1);
    float path = source.w > 0.5 ? 0.21 + 0.72 * min(1.0, distance(position, source.xyz) / OP2_FIRE_REACH) : 0.5;
    float corrugation = sin(dot(position, vec3(92.,53.,-58.))) * cos(dot(position, vec3(-31.,80.,43.)));
    float depth = extent * 1.45 - 0.2 - path + corrugation * 0.092;
    float swell = smoothstep(-0.19, 0.01, depth) * (1.0 - smoothstep(0.05, 0.27, depth));
    float contracted = smoothstep(0.04,0.35,depth);
    transformed += normal * ((0.007 + 0.006 * corrugation) * swell - (0.004 + 0.003 * corrugation) * contracted);
  }
}
#endif
`;

/** Follow existing fissures. The pale ridges that roll back at the front
 * change into hollow pits after their thin crust has fallen away. */
export const HEAT_SCALES = /* glsl */ `
#ifdef OP2_RESPONSE_HEAT
    if (vapor == 0.0 && charred > 0.0 && flesh > 0.0) {
      float grain = 0.68 * macro.r + 0.32 * micro.a;
      float flakes = macro.a - 0.5 + (micro.a - 0.5) * 0.05;
      float collar = 1.0 - smoothstep(0.0,0.062,abs(flakes - 0.067));
      float shell = smoothstep(0.02,0.09,flakes) * smoothstep(0.32,0.67,grain);
      float rolled = smoothstep(-0.08,0.03,behind) * (1.0 - smoothstep(0.11,0.32,behind));
      float shed = smoothstep(0.44,0.56,behind + grain * 0.4) * shell;
      float rim = collar * smoothstep(0.45,0.68,grain + 0.18 * rolled);
      float scale = charred * flesh * (1.0 - vDetailW.z);
      float dust = rim * scale * (1.0 - 0.46 * heat);
      sAlb = mix(sAlb, vec3(0.006,0.004,0.003), shed * scale);
      sAlb += vec3(0.083,0.075,0.063) * dust;
      sWoundH += (0.003 * rim + 0.004 * rolled * shell - 0.003 * shed) * scale;
      sGlow += vec3(0.91,0.117,0.009) * rolled * heat * rim * scale;
      sCoal *= 1.0 - 0.17 * dust;
    }
#endif
`;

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
      #ifdef OP2_RESPONSE_HEAT
      // Lift the end first, then roll it back to the attachment. The
      // direction is fixed in the original strip, even when it swings.
      float fold = sin(dot(position + retreat, vec3(173.,49.,82.)) + 3.9 * aFibre.y);
      float lift = smoothstep(0.0, 0.15, dose) * (1.0 - smoothstep(0.15,0.43,dose));
      float draw = dry * (0.69 + 0.091 * fold);
      transformed += retreat * draw + normal * (curl * t * (dry * t + (0.93 + 0.63 * fold) * lift));
      #else
      transformed += retreat * (dry * 0.58) + normal * (curl * dry * t * t);
      #endif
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
    bool fixedWall = vSub == 0 || vSub == 7 || vSub == 10 || vSub == 15 || rigid;
    float freeEnd = vSub == 9 ? 4.0 * t * (1.0 - t) : t;
    float grain = 0.63 * micro.a + 0.37 * macro.r;
    float depth = ((vSub >= 4 && vSub <= 7) || vSub == 15) ? 0.14 : 0.0;
    float thin = vSub == 2 ? 0.19 : vSub == 8 ? 0.09 : 0.0;
    // Keep short strands continuous until the centre lets go. A large
    // noise term can leave individual pixels floating beyond a lost end.
    float fray = (grain - 0.5) * (depth > 0.0 ? 0.06 : 0.16);
    #ifdef OP2_RESPONSE_HEAT
    // The tips of a fold break away in narrow bites. Keep the value
    // constant down its length so no disconnected patch can survive.
    float notch = fract(sin(floor(vFibre.y * 10.0) * 14.1 + 0.3) * 171.0);
    if (vSub == 8 || vSub == 3 || vSub == 1) fray -= 0.13 * notch * freeEnd;
    #endif
    float left = 0.81 + depth - thin - 0.43 * freeEnd + fray - vFire.y;
    if (!fixedWall && left <= 0.0) discard;
    float dry = smoothstep(0.0, 0.25, vFire.y);
    float coal = smoothstep(0.03, 0.4, vFire.y + dry * ((grain - 0.5) * 0.31 - depth * 0.58 + thin));
    float front = 0.09 + 0.46 * smoothstep(0.09, 0.85, vFire.y);
    float lip = fixedWall ? 1.0 - smoothstep(0.0, 0.081, abs(t - front + (grain - 0.5) * 0.53))
                          : 1.0 - smoothstep(0.0, 0.075, left);
    float ash = max(lip, crack) * (0.46 + 0.54 * micro.r);
    vec3 crust = mix(vec3(0.012, 0.007, 0.006), vec3(0.065, 0.032, 0.016), grain);
    #ifdef OP2_RESPONSE_HEAT
    float ridge = smoothstep(0.32,0.67,grain) * lip;
    sHeight += 0.0027 * ridge * coal;
    crust += vec3(0.14,0.092,0.053) * ridge;
    #endif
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
