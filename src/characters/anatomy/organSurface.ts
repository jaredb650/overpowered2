import { Organ, Part } from './build';
import { Gore13 } from '../../core/gore13';

// The paired lungs, heart, liver and stomach in addOrgans all carry a
// shrink vector pointing 30% of the way to their own centre. These parts
// never use the muscle strands, so their local position can ride along
// without another varying. Unlike longitude it has no seam at the poles.
const soft = `vPart == ${Part.organ} && vSub >= ${Organ.lungL} && vSub <= ${Organ.stomach}`;
export const ORGAN_COORDS = /* glsl */ `
  if (${soft}) vFibre = aIn * (-1.0 / 0.3);
`;

// Branches fork off a curved main vessel rather than following a contour
// of the texture. Width, relief and gloss die together at each tip. Keep
// the inherited char and drying paths downstream of this material.
export const ORGAN_SURFACE = /* glsl */ `
  if (${soft}) {
    float distEye = length(vViewPosition);
    float nearFace = 1.0 - smoothstep(0.65, 2.15, distEye);
    if (nearFace > 0.0) {
      bool upright = vSub <= ${Organ.heart};
      vec2 p = upright ? vFibre.xy : vFibre.yx;
      float side = (vSub == ${Organ.lungR} || vSub == ${Organ.stomach}) ? -1.0 : 1.0;
      float phase = float(vSub) * 2.19;
      p.x = p.x * side + 0.26 * vFibre.z;
      p.y += 0.18 * vFibre.z;
      float bend = sin(42.0 * p.y + phase) * 0.006 + 0.19 * p.y;
      bend += (0.00135 + p.y * 0.004) * sin(178.0 * p.y - 54.0 * vFibre.z + 2.0 * phase);
      float warp = (macro.a - 0.5) * 0.0042 + (micro.a - 0.5) * 0.00064;
      float x = p.x - bend + warp;
      float run = abs(x);
      float station = p.y + run * (0.49 + 2.7 * run) + warp + 0.003 * sin(p.x * 97.0 + phase);
      station += 0.0013 * sin(238.0 * p.x - 83.0 * station - phase);
      float interval = upright ? 0.028 : 0.023;
      float fork = station / interval + 0.4 * step(x, 0.0) + phase;
      float row = floor(fork + 0.5);
      float lengthwise = (fork - row) * interval;
      float span = 0.035 + 0.014 * sin(row * 3.74 + phase);
      float taper = 1.0 - smoothstep(0.003, span, run);
      float twig = abs(lengthwise - (run - span * 0.4) * 0.82);
      float split = smoothstep(span * 0.3, span * 0.49, run);
      float d = min(abs(lengthwise), twig + (1.0 - split) * 0.014);
      float core = 0.00105 + 0.00065 * smoothstep(-0.06, 0.04, p.y);
      float width = (0.00020 + 0.00095 * taper) * (twig < abs(lengthwise) ? 0.57 : 1.0);
      float pixel = clamp(0.001 * distEye, 0.00027, 0.0015);
      float rim = min(run - core, d - width + 0.005 * (1.0 - smoothstep(0.0, 0.21, taper)));
      float vessel = 1.0 - smoothstep(-pixel, pixel, rim);
      float crest = 1.0 - smoothstep(0.0, 0.0016, abs(rim + 0.0002));
      float sheath = 1.0 - smoothstep(0.0, 0.0034, abs(rim - 0.0007));
      float network = nearFace * (1.0 - sChar);
      vec3 coat = ${Gore13.solid ? 'vec3(vTint.rg, max(vTint.b, vTint.g * 0.92))' : 'vTint'} * (0.73 + 0.46 * macro.a + 0.19 * fibre.r);
      coat *= 1.0 - 0.16 * veins;
      coat = mix(coat, coat * vec3(0.38, 0.10, 0.23), 0.81 * vessel);
      coat += vec3(0.115, 0.035, 0.023) * sheath * (1.0 - vessel) * (0.43 + 0.57 * fibre.a);
      sAlb = mix(sAlb, coat, network);
      sHeight = mix(sHeight, sHeight * 0.32 + 0.00052 * vessel + 0.00028 * crest, network);
      sRough = mix(sRough, 0.265 - 0.076 * crest + 0.065 * (micro.a - 0.5), network);
    }
  }
`;
