import * as THREE from 'three';
import type { DynamicLights } from '../core/contracts';
import { clamp } from '../core/math';
import { BLACK_SECONDS, DISPLAY_SECONDS } from './ignition';

const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

/** A depth-tested panel behind the brow, pillars and sill. The camera feed is the
 * world already rendered through the opening. No extra camera or scene copy. */
export class Windshield {
  private readonly signal = new THREE.Vector4();
  private readonly lamp = new THREE.Vector3();
  private fixture?: number;
  readonly pane = new THREE.Mesh(new THREE.PlaneGeometry(2.54, 1.46), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { signal: { value: this.signal } },
    vertexShader: `
      varying vec2 glass;
      void main() {
        glass = uv * 2. - 1.;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 glass;
      uniform vec4 signal; // sync time, raster height, strike, interference
      void main() {
        vec2 p = glass;
        float t = signal.x, y = abs(p.y);
        float edge = smoothstep(.7, 1., max(abs(p.x), y));
        float line = floor(p.y * 170.);
        float noise = fract(sin(line * 12.63 + floor(t * 33.)) * 43758.54);
        float aperture = signal.y + signal.w * .018 * (noise - .5);
        float open = smoothstep(-.009, .009, aperture - y);
        float roll = p.y - (1.2 - t * 2.7);
        float sweep = exp(-abs(roll) * 19.);
        float rows = .5 + .5 * sin(p.y * 1068.);
        float fade = 1. - smoothstep(.63, 1., t);
        // Cold glass retains a faint oblique reflection even with the tube off.
        vec3 off = vec3(.005, .011, .016) * (1.2 + .65*p.y - .8*edge);
        off += vec3(.006, .01, .012) * smoothstep(.31, .34, p.y + p.x*.52);
        float haze = signal.w * (.19 + .2*rows + .12*noise + .19*edge);
        vec3 light = vec3(.35, 1., .87);
        float beam = signal.z * (1. - smoothstep(.0, .14, abs(p.x) - t*6.));
        float glow = beam * (3.8*exp(-y*295.) + .27*exp(-y*22.));
        glow += signal.w * (.32*sweep + .13*exp(-abs(y-aperture)*100.));
        vec3 rgb = mix(off, vec3(.035,.16,.18), open) + light * glow;
        gl_FragColor = vec4(rgb, mix(fade, haze, open));
      }`,
  }));

  constructor(private readonly lights: DynamicLights) {
    this.pane.name = 'frame.windshield';
    this.pane.position.set(0, .035, -.855);
    this.pane.visible = false;
    this.pane.renderOrder = 1;
  }

  /** One light envelope for the world-space cage and the separately drawn instrument rack. */
  get spill(): number {
    return this.pane.visible ? this.signal.z * .55 + this.signal.w * Math.max(0, this.signal.y) : 0;
  }

  update(cab: THREE.Group, progress: number): void {
    if (progress >= 1 || !cab.visible) {
      this.hide();
      return;
    }
    this.pane.visible = true;
    const t = clamp((progress * DISPLAY_SECONDS - BLACK_SECONDS) / (DISPLAY_SECONDS - BLACK_SECONDS));
    if (reduced?.matches) {
      this.signal.set(.63 + .37 * t, -.04, 0, 0);
    } else {
      // Horizontal strike, partial lock, brief signal loss, then a full raster.
      const strike = clamp(t / .055) * clamp((.29 - t) / .14);
      const aperture = -.04 + .89 * clamp((t - .14) / .22)
        - .78 * clamp((t - .4) / .075) + 1.01 * clamp((t - .49) / .17);
      this.signal.set(t, aperture, strike, clamp((1 - t) / .38));
    }
    if (this.spill > 0) {
      const position = this.lamp.set(0, .24 - .5 * t, -.51).applyQuaternion(cab.quaternion).add(cab.position);
      const intensity = 5 * this.spill;
      if (this.fixture === undefined) {
        this.fixture = this.lights.addFixture?.({ position, color: 0x79ffed, intensity, radius: 1.55 });
      } else this.lights.setFixtureIntensity?.(this.fixture, intensity, position);
    } else this.releaseLight();
  }

  private releaseLight(): void {
    if (this.fixture !== undefined) this.lights.removeFixture?.(this.fixture);
    this.fixture = undefined;
  }

  hide(): void {
    this.pane.visible = false;
    this.releaseLight();
  }
}
