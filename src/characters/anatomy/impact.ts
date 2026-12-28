import { Gore13 } from '../../core/gore13';
/** A gathered crease catches light beside the dark cup. Ride the same strain
 * as the geometry, preserving the weave and the permanent cut underneath. */
export const CONTACT_FOLD = /* glsl */ `
  #ifdef OP2_CONTACT
  float strain = vWoundTilt.w;
  if (strain > 0.0) {
    float pressure = smoothstep(0.09, 0.75, strain);
    float stretch = smoothstep(0.02, 0.16, strain) * (1.0 - smoothstep(0.16, 0.43, strain));
    float soft = 1.0 - 0.6 * (vDetailW.z + vDetailW.w);
    float lint = 0.7 * micro.g + 0.3 * macro.a;
    float crease = stretch * soft * (0.48 + 0.64 * lint);
    sAlb *= 1.0 - 0.74 * pressure + 0.23 * crease;
    sRough = clamp(sRough + 0.17 * pressure - 0.21 * crease, 0.06, 1.0);
    sWoundH += 0.005 * crease - 0.009 * pressure;
  }
  #endif
`;

/**
 * Wound-local tearing on precise surface contacts. Evaluate once after the
 * closest-edge search, in bind space. No new textures, varyings or passes.
 * The angular coordinate wraps a whole number of cells, including the seam.
 */
export const IMPACT_EDGE = /* glsl */ `
  float splitTip = 0.0, splitWall = 0.0, splitSeed = 0.0;
  float unresolved = 0.0;
  #ifdef OP2_PUNCTURE_LINING
  float lining = 0.0, farWall = 0.0;
  #endif
  #ifdef OP2_DISTANCE_MARKS
  // Estimate the pixel footprint before the edge branch. The shorter
  // derivative is less sensitive to steeply angled silhouettes.
  vec3 dx = dFdx(vViewPosition), dy = dFdy(vViewPosition);
  float pixelSpan = sqrt(min(dot(dx, dx), dot(dy, dy)));
  #endif
  if (impactSize > 0.0 && edge < 0.07) {
    vec3 radial = vBind - edgeAt;
    vec3 tangent = normalize(cross(edgeAxis, abs(edgeAxis.y) < 0.9 ? vec3(0,1,0) : vec3(1,0,0)));
    vec2 plane = vec2(dot(radial, tangent), dot(radial, cross(edgeAxis, tangent)));
    float phase = fract(dot(edgeAt, vec3(41.7, 17.23, 69.1)));
    float turn = atan(plane.y, plane.x + 1e-7) * 0.15915494 + phase + 0.5;
    // Eight divergent splits of unequal length. Splitting only a few sectors
    // keeps the silhouette from turning into a gear at the smaller sizes.
    float cell = fract(turn) * 8.0;
    vec2 noise = fract((floor(cell) + phase * 9.0) * vec2(0.618034, 0.754878));
    float notch = abs(fract(cell) - mix(0.29, 0.71, noise.y) + 0.09 * tear);
    #ifdef OP2_CONTACT
    if (strain > 0.0 && edge > 0.0) {
      // Narrow radial furrows gather in cloth. Fade before the edge search's
      // distance limit, and through the rim before it opens.
      float pinch = smoothstep(0.0, 0.01, edge) * (1.0 - smoothstep(0.03, 0.068, edge));
      pinch *= smoothstep(0.025, 0.32, strain) * (0.28 + 0.72 * vDetailW.y);
      float bend = clamp(0.13 * tearBig + edge * (noise.y - 0.5) * 2.3, -0.15, 0.15);
      float line = abs(fract(cell) - 0.5 + bend);
      float furrow = (1.0 - smoothstep(0.03, 0.19 + 0.13 * noise.y, line)) * pinch * smoothstep(0.31, 0.78, noise.x);
      sWoundH -= 0.005 * furrow;
      sAlb *= 1.0 - 0.48 * furrow;
    }
    #endif
    splitSeed = noise.x;
    splitTip = (1.0 - smoothstep(0.0, 0.18 + 0.13 * noise.y, notch)) * smoothstep(0.23, 0.93, noise.x);
    splitWall = (1.0 - smoothstep(0.0, 0.48, notch)) * noise.y;
    float gain = 0.54 + 0.46 * impactWear;
    edge -= min(impactSize, 0.035) * gain * (splitTip * 0.22 + splitWall * 0.17 - 0.05);
    rimWidth = clamp(impactSize * 0.62, 0.008, 0.026);
    funnel = min(impactSize * (0.54 - 0.10 * impactWear), 0.021);
    #ifdef OP2_TORN_SURFACES
    if (tornLayer > 0.0) {
      // Roll a short wall around the actual aperture. Beyond that the folded mesh and
      // weighted interior should show, even when the original mark was a pinhole.
      funnel = 0.0038;
      rimWidth = min(0.022, rimWidth + 0.004);
    }
    #endif
    #ifdef OP2_PUNCTURE_LINING
    // Only extend the wall inside the existing cut.
    if (pinhole && tornLayer == 0.0 && edge < 0.0 && wCooked < 0.01) lining = op2LimbLining(vRegion, impactSize);
    if (lining > 0.0) {
      vec3 lateral = radial - edgeAxis * dot(radial, edgeAxis);
      vec3 across = normalMatrix * (mat3(vSk0, vSk1, vSk2) * lateral);
      farWall = clamp(-dot(across, normalize(vViewPosition)) / max(impactSize, 0.001), -1.0, 1.0);
    }
    #endif
    #ifdef OP2_DISTANCE_MARKS
    // Filter just the saturated fibres. The opening, its wall and all
    // discard decisions must stay at the same world-space contact.
    unresolved = smoothstep(0.33, 1.05, pixelSpan / impactSize);
    rimWidth = min(0.027, rimWidth + unresolved * min(0.016, pixelSpan));
    #endif
  }
`;

/** Wet cut wall, irregular raised crest, and crushed or fraying substrate. */
export const IMPACT_SURFACE = /* glsl */ `
  float d = edge / rimWidth;
  float weave = vDetailW.y;
  float shell = vDetailW.z;
  float fray = 0.32 * tear + 0.24 * tearBig + 0.16 * (micro.g - 0.5);
  float wetEdge = d + fray - 0.38 * splitTip - 0.34 * splitWall;
  float damp = 1.0 - smoothstep(0.27, 1.48 + 0.49 * impactWear, wetEdge);
  float ridge = (1.0 - smoothstep(0.03, 0.45, abs(d - 0.11 + fray * 0.38)));
  float nick = (1.0 - smoothstep(0.14, 1.65, d)) * splitTip;
  float deep = smoothstep(0.01, 0.97, -edge / max(funnel, 0.0001));
  float inside = 1.0 - smoothstep(-0.28, 0.07, d);
  // A darker contact shadow under the lifted fold, with blood at the base.
  vec3 pool = mix(vec3(0.068, 0.0018, 0.0038), vec3(0.205, 0.006, 0.009), grain) * sDried;
  vec3 crease = ${Gore13.solid ? 'mix(vec3(0.17, 0.010, 0.011), vec3(0.085, 0.0048, 0.0055), deep)' : 'mix(vec3(0.028, 0.0016, 0.003), vec3(0.003, 0.0002, 0.0006), deep)'};
  vec3 inner = mix(pool * (0.92 + 0.48 * splitWall), crease, smoothstep(0.0, 0.78, deep + fray * 0.28));
  #ifdef OP2_PUNCTURE_LINING
  if (lining > 0.0) {
    // The near lip casts into the opening. A sliver of the far side
    // catches the light as the arm rotates. Keep fibres fixed to the cut.
    float trench = -edge / impactSize - farWall * 0.44;
    float fold = 1.0 - smoothstep(0.27, 0.80, trench + fray * 0.43 + splitWall * 0.2);
    float filament = smoothstep(0.36, 0.77, micro.a + 0.29 * tear - splitTip * 0.45);
    inner += pool * lining * deep * (0.012 + fold * (0.09 + filament * 0.26)) * (1.0 - unresolved);
  }
  #endif
  vec3 outside = mix(sAlb, pool * (0.45 + 0.63 * grain), damp * 0.96);
  // Fibres run beyond the torn weave. Chipped painted surfaces catch a few
  // narrow glints of steel. Both leave the recessed centre open to the backing.
  float chip = smoothstep(0.26, 0.76, micro.g * 0.5 + 0.52 * splitSeed + tear * 0.37);
  float burr = min(1.0, ridge * (0.16 + 0.72 * chip) + nick * 0.23) * shell;
  float fibre = weave * (ridge * chip + nick * smoothstep(0.45, 0.8, micro.g));
  vec3 scraped = mix(sAlb * 0.16 + vec3(0.016, 0.006, 0.005), vec3(0.34, 0.28, 0.22), chip);
  outside = mix(outside, mix(${Gore13.solid ? 'vec3(0.075, 0.012, 0.012)' : 'vec3(0.022, 0.016, 0.018)'}, scraped, chip * 0.32), shell * damp);
  outside = mix(outside, vec3(0.31, 0.28, 0.25), min(0.75, burr));
  outside = mix(outside, sAlb * 0.52 + vec3(0.11, 0.071, 0.037), min(0.84, fibre));
  vec3 bevel = mix(vec3(0.24, 0.009, 0.012), vec3(0.43, 0.048, 0.027), grain);
  outside = mix(outside, bevel * sDried, ridge * (0.94 - 0.55 * weave) * (1.0 - shell));
  // Tiny fibres and metal chips alias to white on a moving arm. Keep
  // their darker underlying colour as they drop below one pixel.
  outside = mix(outside, pool * (1.06 - 0.65 * shell), unresolved * damp * 0.91);
  sAlb = mix(outside, inner, inside);
  sRough = mix(sRough, mix(0.24 + 0.38 * sDry, 0.60, deep), damp);
  sMetal = mix(sMetal, burr * 0.77, damp);
  sEmis *= 1.0 - damp;
  sWoundH += rimWidth * (1.0 - 0.9 * unresolved) * (ridge * 0.28 + 0.22 * nick - 0.14 * damp - 0.58 * deep - 0.16 * inside);
  sBare = mix(sBare, 0.56 * (1.0 - deep) * (1.0 - sDry * 0.78) * (1.0 - shell), damp);
  sCut = max(sCut, damp * (1.0 - 0.36 * burr));
`;

/** Keep the opening dark even when the light by the eye blows the uniform out. */
export const IMPACT_LIGHT = /* glsl */ `
  #ifdef OP2_CONTACT
  // Keep the recess readable during the brief bright light at contact.
  float shade = smoothstep(0.12, 0.59, vWoundTilt.w);
  reflectedLight.directDiffuse *= 1.0 - 0.72 * shade;
  reflectedLight.directSpecular *= 1.0 - 0.81 * shade;
  #endif
  if (sCut + sFilm > 0.0) {
    float direct = dot(reflectedLight.directDiffuse, vec3(0.2126, 0.7152, 0.0722));
    float alb = max(0.001, dot(material.diffuseColor, vec3(0.2126, 0.7152, 0.0722)));
    float soft = mix(1.0, 1.0 / (1.0 + 0.48 * direct / alb), max(sCut, sFilm * 0.95));
    reflectedLight.directDiffuse *= soft;
    reflectedLight.directSpecular *= soft * (1.0 - 0.62 * sCut);
    reflectedLight.indirectSpecular *= 1.0 - 0.56 * sCut;
  }
`;

/** The film keeps its edge and light response when handed to a detached mesh. */
export const IMPACT_FILM = /* glsl */ `
  #ifdef OP2_RIVULETS
    // Recover an uneven edge from the 256 px coverage map. A thin run leaves
    // the weave visible under it. The thicker middle reflects a narrow light.
    float wick = bCov + ((macro.r - 0.5) * 0.15 + edgeNoise * 1.18) * (1.0 - bCov);
    damp = smoothstep(0.044, 0.60 - 0.08 * hard, wick) * (1.0 - sCoal * 0.75);
    float body = smoothstep(0.08, 0.80, bCov);
    vec3 tint = mix(vec3(0.071, 0.0021, 0.0034), vec3(0.174, 0.004, 0.007), bFresh);
    float grainLift = 0.64 + 0.48 * grain + 0.21 * (micro.b - 0.5);
    stainCol = mix(stainCol * vec3(0.33, 0.23, 0.22), tint * 0.86, body) * grainLift;
    sWoundH += (0.00031 * body + 0.0016 * body * body) * bFresh;
  #elif defined(OP2_LAYERED_WOUNDS) && defined(OP2_SKINNED)
    stainCol *= mix(vec3(0.74, 0.75, 0.80), vec3(0.45, 0.50, 0.57), thick) * (0.85 + grain * 0.3);
    sWoundH += thick * (0.00040 + 0.00044 * micro.a) * (1.0 - sDry);
  #endif
  #if defined(OP2_RIVULETS) || defined(OP2_LAYERED_WOUNDS)
    sFilm = damp;
    sEmis *= 1.0 - damp * 0.86;
  #endif
`;
