/** Close-up lighting and exhaust for the occupied Packmule seat. Everything here lives on the ride clock. */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';

const NOISE = /* glsl */ `
float hash(vec2 p) {
  vec3 v = fract(p.xyx * vec3(.1031, .103, .0973));
  v += dot(v, v.yzx + 33.33);
  return fract((v.x + v.y) * v.z);
}
float noise2(vec2 p) {
  vec2 f = fract(p), i = floor(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), f.x),
             mix(hash(i + vec2(0,1)), hash(i + vec2(1)), f.x), f.y);
}
float turbulence(vec2 p) {
  mat2 m = mat2(1.6, 1.23, -1.23, 1.6);
  float n = .54 * noise2(p);
  p = m * p; n += .27 * noise2(p);
  p = m * p; n += .13 * noise2(p);
  return n + .06 * noise2(m * p);
}
`;

// The flash stays on the muzzle as the aircraft banks. A short white centre blooms inside
// a torn orange envelope. Each pulse opens out a little further as its centre dies away.
const FLASH = /* glsl */ `
uniform float flash;
uniform float pulse;
uniform float age;
varying vec2 vUv;
${NOISE}
void main() {
  vec2 p = (vUv - .5) * vec2(1.85, 2.45);
  p.x += .055 * sin(pulse * 3.74);
  p.y -= age * .6;
  vec2 flow = p * 5.6 + vec2(pulse * 17., -age * 16.);
  float n = turbulence(flow);
  float r = length(p);
  vec2 sweep = vec2(cos(pulse * 2.4), sin(pulse * 2.4));
  float fold = turbulence(flow * .51 + sweep * 2. - age * 20.);
  float rim = .085 + .62 * n * n + .19 * fold + 1.6 * age;
  float fire = 1. - smoothstep(.0, rim, r);
  float streak = exp(-abs(p.y) * 58. - abs(p.x) * 4.);
  // A pair of ragged, lateral sheets reads across the dark silhouette even on a single frame.
  float jets = exp(-abs(p.y - .32 * abs(p.x) + (n - .5) * .22) * 18. - abs(p.x) * 3.6);
  float sparks = 0.;
  for (int i = 0; i < 3; i++) {
    vec2 id = vec2(float(i), pulse);
    float angle = .8 * hash(id) - .18;
    vec2 dir = vec2(cos(angle) * sign(hash(id.yx + 1.3) - .5), sin(angle));
    vec2 d = p - dir * (.17 + (age * 6. + .18) * hash(id + 3.));
    sparks += max(0., 1. - abs(dot(d, dir)) * 20. - abs(dot(d, vec2(-dir.y, dir.x))) * 145.);
  }
  vec3 color = vec3(5.2, 1.14, .095) * fire * (.55 + n)
             + vec3(8.5, 6.5, 3.) * fire * fire
             + vec3(1.1, .31, .045) * (streak + .32 * exp(-r * 4.8))
             + vec3(4.3, 1.38, .13) * (jets * n * 1.4 + sparks * .62);
  float fade = 1. - smoothstep(.62, .90, length((vUv - .5) * 2.));
  gl_FragColor = vec4(color * flash * fade, 1.);
}
`;

// A small ring of billboards in the slipstream. They curl off both sides of the drum,
// drift aft and fade to cool grey. A fresh flash lights the nearest folds from within.
const SMOKE = /* glsl */ `
uniform float flash;
uniform float heat;
varying vec2 vUv;
varying vec3 vPuff;
${NOISE}
void main() {
  vec2 p = (vUv - .5) * 2.;
  float t = vPuff.x;
  vec2 q = p * 2.1 + vPuff.y;
  float warp = turbulence(q - t * 1.6);
  float n = turbulence(q * 1.7 + warp * 3.5 + vec2(t, -t * 2.));
  float edge = length(p) + (.5 - warp) * .65;
  float density = (1. - smoothstep(.05, .9, edge)) * smoothstep(.18, .8, n);
  float light = (flash * 1.85 + heat * .24) * exp(-t * 6.);
  vec3 c = mix(vec3(.075, .09, .13), vec3(.44, .48, .53), n)
         + vec3(1., .43, .105) * light;
  gl_FragColor = vec4(c, density * vPuff.z * (1. - smoothstep(.08, 1., t)));
}
`;

const PUFFS = 40;
const LIFE = 0.78;

function smokeLayer(uniforms: Record<string, THREE.IUniform>) {
  const geo = new THREE.PlaneGeometry();
  const puff = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 3).fill(-10), 3);
  geo.setAttribute('puff', puff.setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float clock;
      attribute vec3 puff;
      varying vec2 vUv;
      varying vec3 vPuff;
      void main() {
        float t = (clock - puff.x) / ${LIFE};
        if (t >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
        float seed = puff.y;
        float side = sign(sin(seed));
        float curl = sin(seed * 2. + t * 5.);
        bool cooling = puff.z < .4;
        float away = (cooling ? .11 : .22) * (1. - exp(-t * 12.));
        vec3 origin = vec3(side * (.026 + away) + .09 * t * curl - 1.15 * t * t,
          .045 + t * (.18 + .15 * sin(seed * 3.)) + .06 * t * curl,
          (cooling ? -.6 : -1.04) + t * .34);
        float size = (cooling ? .12 : .24) + t * (.78 + .18 * curl);
        if (cooling) {
          float wave = puff.x * 11. + t * 5.;
          origin = vec3(.042 * sin(wave) - .83 * t * t, .063 + t * .51 + .042 * sin(wave * .7), -1.11 + .18 * t);
          size = .05 + t * .27;
        }
        float a = seed + side * t * 1.55;
        vec2 offset = mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy;
        vec4 mv = modelViewMatrix * vec4(origin, 1.);
        mv.xy += offset * size;
        gl_Position = projectionMatrix * mv;
        vUv = uv;
        vPuff = vec3(t, seed, puff.z);
      }
    `,
    fragmentShader: SMOKE,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, PUFFS);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return { mesh, puff };
}

// Let the cold paint take the sky colour. Heat spreads back from the tips and the dark
// bands stay legible. The same pulse that lights the smoke catches the edges of the cover.
function finish(ctx: Ctx, heat: THREE.IUniform, flash: THREE.IUniform): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.58, roughness: 0.48 });
  mat.onBeforeCompile = shader => {
    shader.uniforms.gunHeat = heat;
    shader.uniforms.gunFlash = flash;
    shader.vertexShader = 'varying vec3 gunPos;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      gunPos = position;
    `);
    shader.fragmentShader = 'varying vec3 gunPos; uniform float gunHeat, gunFlash;\n' +
      shader.fragmentShader.replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        float along = -gunPos.z;
        float tube = 1. - smoothstep(.073, .077, length(gunPos.xy));
        float hot = gunHeat * smoothstep(.49 - gunHeat * .39, .83, along) * tube;
        // Vary the colour across each tube so the rotating faces still separate at full heat.
        float shoulder = abs(dot(normal, normalize(vViewPosition)));
        float streak = fract(sin(dot(floor(gunPos.xy * 1200.), vec2(12.3, 43.2))) * 381.71);
        float rim = pow(max(0., 1. - shoulder), 3.);
        totalEmissiveRadiance += diffuseColor.rgb * (1. - hot * .87) * (.57 + rim * .54 + .09 * streak);
        totalEmissiveRadiance += vec3(1.92, .205 * hot, .007 * hot) * hot * hot * (.16 + 3.2 * shoulder);
        totalEmissiveRadiance += vec3(1., .36, .06) * gunFlash * (.12 + max(along, 0.))
                                   * (diffuseColor.rgb + .24 * rim);
      `);
  };
  return ctx.render.materials.patch(mat);
}

/** The same segmented glass as the handheld rotary. Repaint only when the reading changes. */
class HeatGauge {
  private readonly canvas = document.createElement('canvas');
  private readonly texture = new THREE.CanvasTexture(this.canvas);
  readonly screen = new THREE.Mesh(new THREE.PlaneGeometry(0.098, 0.043),
    new THREE.MeshBasicMaterial({ map: this.texture, fog: false, toneMapped: false }));
  private last = -1;

  constructor() {
    this.canvas.width = 256;
    this.canvas.height = 112;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.screen.rotation.x = -0.55;
    this.screen.position.set(0, 0.054, 0.238);
    this.update(0);
  }

  update(heat: number): void {
    const percent = Math.round(heat * 100);
    if (percent === this.last) return;
    this.last = percent;
    const lit = Math.ceil(percent * 0.12);
    const g = this.canvas.getContext('2d')!;
    g.fillStyle = '#090b0c';
    g.fillRect(0, 0, 256, 112);
    g.fillStyle = lit > 9 ? '#df7865' : '#b3b9ba';
    g.font = 'bold 43px monospace';
    g.fillText('HEAT', 9, 44);
    g.textAlign = 'right';
    g.fillText(percent + '%', 247, 44);
    g.textAlign = 'left';
    for (let i = 0; i < 12; i++) {
      g.fillStyle = i >= lit ? '#282b2d' : i < 9 ? '#999fa1' : '#d75a45';
      g.fillRect(10 + i * 20, 58, 15, 45);
    }
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.screen.removeFromParent();
    this.screen.geometry.dispose();
    this.screen.material.dispose();
    this.texture.dispose();
  }
}

export class DoorGunEffects {
  /** Keep the seat's four shader programs resident across boarding and retries.
   * The scene compiler traverses hidden children, including the instanced smoke. */
  static warm(ctx: Ctx): void {
    const root = new THREE.Group();
    root.visible = false;
    const effects = new DoorGunEffects(ctx, root);
    root.add(new THREE.Mesh(effects.burst.geometry, effects.metal));
    ctx.render.scene.add(root);
  }

  private readonly uniforms = {
    heat: { value: 0 }, flash: { value: 0 }, clock: { value: 0 }, age: { value: 1 }, pulse: { value: 0 },
  };
  private readonly smoke = smokeLayer(this.uniforms);
  private readonly burst = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.73), new THREE.ShaderMaterial({
    uniforms: this.uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(0., 0., 0., 1.);
        mv.xy += position.xy;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: FLASH,
  }));
  private readonly gauge = typeof document === 'undefined' ? null : new HeatGauge();
  private readonly metal: THREE.MeshStandardMaterial;
  private readonly original = new Map<THREE.Mesh, THREE.Material>();
  private emitted = 0;
  private nextWisp = 0;

  constructor(ctx: Ctx, root: THREE.Group) {
    const { heat, flash } = this.uniforms;
    this.metal = finish(ctx, heat, flash);
    root.traverse(o => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
        this.original.set(o, o.material);
        o.material = this.metal;
      }
    });
    if (this.gauge) root.add(this.gauge.screen);
    this.burst.position.set(0, 0.063, -1.11);
    this.burst.renderOrder = 6;
    this.burst.visible = this.smoke.mesh.visible = false;
    root.add(this.burst, this.smoke.mesh);
  }

  private emit(strength: number): void {
    const { puff } = this.smoke;
    const { clock } = this.uniforms;
    this.smoke.mesh.visible = true;
    puff.setXYZ(this.emitted % PUFFS, clock.value, (this.emitted * 3.53 + 0.5) % 127, strength);
    puff.needsUpdate = true;
    this.emitted++;
    this.nextWisp = clock.value + 0.024;
  }

  update(dt: number, shots: number, pulse: boolean): void {
    const { heat, flash, clock, age } = this.uniforms;
    clock.value += dt;
    age.value = pulse ? 0 : age.value + dt;
    if (shots) heat.value = Math.min(1, heat.value + shots / 78);
    else if (age.value > 0.12) heat.value = Math.max(0, heat.value - dt * 0.31);
    this.gauge?.update(heat.value);
    if (pulse) {
      this.uniforms.pulse.value++;
      this.emit(0.54);
    } else if (heat.value > 0.16 && clock.value > this.nextWisp) {
      this.emit(0.32 * heat.value);
    } else if (clock.value > this.nextWisp + LIFE) {
      this.smoke.mesh.visible = false;
    }
    flash.value = Math.pow(Math.max(0, 1 - age.value / 0.061), 1.35);
    this.burst.visible = flash.value > 0;
  }

  dispose(): void {
    for (const [mesh, material] of this.original) mesh.material = material;
    this.metal.dispose();
    this.gauge?.dispose();
    for (const mesh of [this.burst, this.smoke.mesh]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.smoke.mesh.dispose();
  }
}
