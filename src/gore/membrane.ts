/** Object-locked folds and wet highlights on the existing spill geometry.
 * A free piece uses its local position. A bending strand uses a continuous
 * cylindrical coordinate so neither its seam nor its motion slides the film. */
import type { MeshPhysicalMaterial } from 'three';
import { DryTuning, FleshClock } from './cooked';
import { Gore11 } from '../core/gore11';
import { Gore8 } from '../core/gore8';
import { Gore4 } from '../core/gore4';
import { deformOrgan } from './organInertia';

export function membrane(material: MeshPhysicalMaterial, tube: boolean, fragment = false): void {
  const prior = material.onBeforeCompile;
  material.customProgramCacheKey = () => fragment ? 'op2:bowel' : tube ? 'op2:membrane:tube' : 'op2:membrane:loose';
  material.onBeforeCompile = (shader, renderer) => {
    prior.call(material, shader, renderer);
    const varying = 'varying vec3 vMembrane;';
    const injured = !tube && Gore8.organs;
    const attr = fragment ? 'attribute vec3 aFold;' : tube ? 'attribute vec4 aFold;' : '';
    const coord = fragment ? 'aFold' : tube ? 'aFold.xyz' : 'position * 1.32 + vec3(0.0, float(gl_InstanceID) * 1.69, 0.0)';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + varying + '\n' + attr)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vMembrane = ' + coord + ';');
    if (injured && Gore11.shape) {
      shader.vertexShader = shader.vertexShader.replace('vMembrane = ' + coord + ';',
        'vMembrane = ' + coord + ';\n if (aOrganDamage.w < -0.5) vMembrane = aOrganDamage.xyz * 1.32;');
    }
    if (!tube) shader.vertexShader = deformOrgan(shader.vertexShader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + varying + (injured ? '\nvarying vec2 vOrganCut;' : ''))
      .replace('#include <color_fragment>', /* glsl */ `
        #include <color_fragment>
        vec3 mp = vMembrane;
        // Make fine ridges disappear gracefully when the piece is only
        // a handful of pixels wide. The broad stain remains at a distance.
        float mFilter = 1.0 - smoothstep(${tube ? '0.075, 0.48' : '0.045, 0.26'}, length(fwidth(mp)));
        float mFold = dot(mp, vec3(4.5, 2.3, -3.1)) + 0.83 * sin(dot(mp, vec3(2.7, 3.4, 4.1)));
        float mGrain = sin(dot(mp, vec3(13.0, 8.7, -10.1)) + 1.74 * sin(mFold));
        float mSide = dot(mp, vec3(${tube ? '0.76, 0.014, 0.82' : '0.76, 0.15, 0.82'})) + 0.19 * sin(mFold) + 0.056 * mGrain;
        float mBand = 1.0 - smoothstep(0.06, 0.85, abs(mSide));
        float mFork = abs(sin(mFold * 1.3 + mGrain * 0.62 + mp.z * 3.4));
        float mVessel = (1.0 - smoothstep(0.014, 0.083, abs(mSide))) * mFilter;
        mVessel = max(mVessel, (1.0 - smoothstep(0.025, 0.18, mFork)) * mBand * mFilter * (0.58 + 0.27 * mGrain));
        float mPucker = sin(mFold * 3.0 + mGrain * 0.73) * 0.5 + 0.5;
        float mWet = mBand * 0.61 + 0.27 * mPucker * mFilter;
        ${injured ? `// The opening is narrower than the surrounding collapse. Its
        // pulled lip interrupts the veins and darkens toward the cavity.
        float wound = 0.0, rim = 0.0, pit = 0.0, rift = 0.0;
        if (vOrganCut.y > 0.0) {
          // Warp three crossing folds independently. A single sine leaves
          // a regular zipper on a rotating piece, especially in slow motion.
          vec3 knots = sin(mp.zxy * vec3(17.6, 23.8, 11.3) - mp.yzx * 9.3 + mFold);
          vec3 strand = sin(mp * vec3(27.7, 32.9, 24.7) + 2.4 * knots.yzx + 1.25 * mGrain);
          float crease = dot(strand, vec3(0.36, 0.41, 0.23));
          vec3 detail = sin(mp.yzx * vec3(72.3, 81.2, 69.5) - mp.zxy * 24.1 + 2.7 * strand.zxy);
          rift = dot(detail, vec3(0.23, 0.37, 0.4)) * mFilter;
          float edge = vOrganCut.x + (0.041 * mGrain + 0.108 * crease + 0.05 * rift) * mFilter;
          float weight = min(1.0, vOrganCut.y);
          wound = smoothstep(0.57, 0.64, edge) * weight;
          rim = (1.0 - smoothstep(0.009, 0.085, abs(edge - 0.59))) * weight;
          pit = smoothstep(0.63, 0.87, edge) * weight;
          mVessel *= 1.0 - wound;
          mWet = mix(mWet, 0.26 + 0.16 * mPucker, wound) + 0.29 * rim;
        }` : ''}
        diffuseColor.rgb *= mix(vec3(${tube ? '1.08, 1.0, 0.94' : '0.91, 0.81, 0.72'}), vec3(0.47, 0.10, 0.18), mWet);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.48, 0.09, 0.16), mVessel);
        diffuseColor.rgb *= 1.0 + (0.16 * mGrain - 0.07 * mPucker) * mFilter;
        ${injured ? `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.093,0.002,0.007) *
          (0.76 + 0.28 * rift + 0.19 * mGrain) * (1.0 - 0.82 * pit), wound);
        diffuseColor.rgb += rim * vec3(0.23, 0.031, 0.014) * (0.76 + 0.51 * rift);
        totalEmissiveRadiance *= 1.0 - 0.92 * wound;
        ${Gore11.shape ? `// A fitted wall uses the actual inward layer. The
        // shallow fibres glisten, and the floor of the cavity stays dark.
        if (vOrganCut.y > 1.0) {
          float depth = vOrganCut.y - 1.0;
          float fibre = smoothstep(0.15, 0.92, rift + 0.38 * mGrain + 0.19);
          float shallow = 1.0 - smoothstep(0.22, 0.92, depth);
          float lobe = smoothstep(0.11, 0.30, depth);
          vec3 lining = mix(vec3(0.082,0.003,0.008), vec3(0.32,0.022,0.023), shallow);
          lining *= 0.68 + 0.45 * fibre + 0.19 * mGrain;
          diffuseColor.rgb = mix(diffuseColor.rgb, lining, lobe);
          totalEmissiveRadiance += lining * (0.19 + 0.12 * shallow) * lobe;
          pit *= 0.88 - 0.43 * shallow;
        }` : ''}` : ''}
      `)
      // Insert before the cooked/dry blend. A charred instance stays matt.
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(0.34, 0.14, mWet);')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        #include <normal_fragment_maps>
        float mHeight = (${tube ? '0.00076 * mVessel + 0.00064 * mPucker + 0.00023 * mGrain' : '0.00052 * mVessel + 0.0004 * mPucker + 0.00015 * mGrain'}) * mFilter;
        ${injured ? 'mHeight += (0.00062 * rim + wound * (0.00052 * rift - 0.00087) - 0.0015 * pit) * mFilter;' : ''}
        vec3 mX = dFdx(-vViewPosition), mY = dFdy(-vViewPosition);
        vec3 mR = cross(mY, normal), mS = cross(normal, mX);
        float mD = dot(mX, mR);
        vec3 mDelta = sign(mD) * (dFdx(mHeight) * mR + dFdy(mHeight) * mS);
        normal = normalize(normal - mDelta / max(0.00000001, abs(mD)));
      `)
      .replace('#include <clearcoat_normal_fragment_maps>', /* glsl */ `
        #include <clearcoat_normal_fragment_maps>
        #ifdef USE_CLEARCOAT
          clearcoatNormal = normalize(mix(clearcoatNormal, normal, 0.72));
        #endif
      `);
    if (injured) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_fragment>', `
        #include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= 1.0 - 0.84 * pit;
        #endif`);
    }
    if (tube && !fragment && Gore4.aging) {
      shader.uniforms.uFleshNow = FleshClock;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vWetTime;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWetTime = aFold.w;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vWetTime;\nuniform float uFleshNow;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float mDry = smoothstep(${DryTuning.from.toFixed(1)}, ${(DryTuning.from + DryTuning.over).toFixed(1)}, uFleshNow - vWetTime);
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.49, 0.29, 0.28), mDry);
        `)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
          material.roughness = mix(material.roughness, 0.58, mDry);
          #ifdef USE_CLEARCOAT
            material.clearcoat *= 1.0 - 0.85 * mDry;
          #endif
        `)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 1.0 - 0.74 * mDry;');
    }
  };
}
