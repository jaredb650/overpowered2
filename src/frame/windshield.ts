import * as THREE from 'three';
import type { DynamicLights } from '../core/contracts';
import { clamp } from '../core/math';
import { FlashSetting } from '../render/post/PostState';
import { BEATS, BLACK_SECONDS, DISPLAY_SECONDS, EQUIPMENT_SECONDS, IGNITION_SECONDS, ONLINE_SECONDS, RELAYS } from './ignition';
import { selfTest, SHEET, SHEET_SECONDS } from './models/selfTest';

const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
/** Nothing sweeps, shakes or types: the startup only fades. */
export const calmStartup = (): boolean => !!reduced?.matches;

/** Glass coordinates of the text, -1..1: clear of the sight, the shields, the gauge pillars and the minimap. */
const COLUMN = { x: 0.2, w: 0.42, y: -0.36, h: 0.84 }, BANNER = { w: 0.5, y: 0.19, h: 0.34 };
const glsl = (n: number) => n.toFixed(5);

const GLASS = `
  varying vec2 glass;
  uniform vec4 signal; // sync time, raster height, strike, interference
  uniform float clock, calm, soft;
  uniform sampler2D art;
  const vec3 GREEN = vec3(.323, 1., .597), AMBER = vec3(1., .462, .08);
  float hash(float n) { return fract(sin(n * 12.63) * 43758.54); }

  /** Tube off, strike, raster, tearing and lock. Premultiplied. */
  vec4 feed(vec2 p) {
    float t = signal.x, y = abs(p.y);
    float edge = smoothstep(.7, 1., max(abs(p.x), y));
    float line = floor(p.y * 170.);
    float noise = hash(line + floor(t * 33.) * 7.);
    float aperture = signal.y + signal.w * .018 * (noise - .5);
    float open = smoothstep(-.009, .009, aperture - y);
    float rows = .5 + .5 * sin(p.y * 1068.);
    float fade = 1. - smoothstep(.63, 1., t);
    // Cold glass retains a faint oblique reflection even with the tube off.
    vec3 off = vec3(.005, .011, .016) * (1.2 + .65*p.y - .8*edge);
    off += vec3(.006, .01, .012) * smoothstep(.31, .34, p.y + p.x*.52);
    // The lock runs out from the middle: behind it the picture is already sharp.
    float lock = (t - .74) * 4.6, sharp = smoothstep(-.02, .02, lock - y);
    float haze = signal.w * (.19 + .2*rows + .12*noise + .19*edge) * (1. - sharp);
    vec3 light = vec3(.35, 1., .87);
    float beam = signal.z * (1. - smoothstep(.0, .14, abs(p.x) - (t - .1)*8.));
    float glow = beam * (3.8*exp(-y*295.) + .27*exp(-y*22.));
    glow += signal.w * .13*exp(-abs(y-aperture)*100.);
    glow += .9 * exp(-abs(lock - y)*70.) * step(0., lock) * (1. - .8*soft);
    vec4 c = vec4(mix(off, vec3(.035,.16,.18), open), mix(fade, haze, open));
    c.rgb = c.rgb * c.a + light * glow * (1. - calm);

    // Torn slabs of the picture slide past each other until the lock reaches them, with one slow roll of the frame.
    float slab = floor((p.y + .04*hash(floor(t*9.))) * 11.), beat = floor(t * 9.);
    float width = (1. - t) * 1.5 * hash(slab*3. + beat);
    float centre = 2.4 * (hash(slab + beat*5.) - .5) + (t * 3. - fract(t * 9.) * .3) * (hash(slab*7.) - .5);
    float torn = step(abs(p.x - centre), width * .55) * step(.42, hash(slab*2. + beat*3.));
    float roll = smoothstep(.09, .07, abs(p.y - (1.35 - t*3.4)));
    float lost = max(torn, roll) * open * (1. - sharp) * step(.2, t) * (1. - calm);
    float snow = hash(floor(p.x*90.) + line*3.7 + beat*11.);
    vec3 slip = light * (.015 + .1*snow*snow*rows + .1*smoothstep(.02, .0, abs(abs(p.x - centre) - width*.55)));
    return mix(c, vec4(slip, .86), lost * .9);
  }

  /** One tube of text. \`uv\` on the sheet, \`off\` seconds since it was switched off. Premultiplied. */
  vec4 tube(vec2 uv, float off, float level) {
    // The three guns do not quite converge.
    vec3 g = texture2D(art, uv).rgb;
    vec3 l = texture2D(art, uv - vec2(.0011, 0.)).rgb, r = texture2D(art, uv + vec2(.0011, 0.)).rgb;
    vec3 halo = texture2D(art, uv, 3.6).rgb;
    // The moment is one number a cell: blended with its neighbour it would light the edges early.
    float moment = texelFetch(art, ivec2(uv * vec2(textureSize(art, 0))), 0).b;
    float age = clock - moment * ${glsl(SHEET_SECONDS)};
    float on = step(.003, moment) * mix(step(0., age), smoothstep(0., .3, age), calm);
    vec3 ink = GREEN * vec3(l.r, g.r, r.r) + AMBER * vec3(l.g, g.g, r.g) + vec3(.3*max(0., l.r - g.r), 0., .34*max(0., r.r - g.r));
    vec3 aura = GREEN * halo.r + AMBER * halo.g;
    // The beam lights the whole cell, the phosphor then falls back to its steady level.
    vec3 write = (halo.g > halo.r ? AMBER : GREEN) * exp(-max(age, 0.) * 26.) * .55;
    vec3 c = ink * (1.25 + 2.2*exp(-max(age, 0.) * 7.)) + aura * .3 + write * (1. - calm);
    c *= .74 + .26 * sin(glass.y * 1068.);
    float gone = off < 0. ? 1. : exp(-off * 15.);
    return vec4(c * on * gone, clamp((halo.r + halo.g) * 1.5, 0., .75) * on * gone) * level;
  }

  void main() {
    vec2 p = glass;
    vec4 c = signal.x < 1. ? feed(p) : vec4(0.);

    // Calibration grid: a ring runs out over the glass and leaves its lines glowing for a moment.
    float d = length(vec2(p.x * 1.74, p.y)), ring = (clock - .56) * 2.5;
    if (calm < .5 && ring > d && clock < 1.7) {
      vec2 g = vec2(p.x * 1.74, p.y) * 5.;
      vec2 w = fwidth(g), a = abs(fract(g + .5) - .5) / w;
      float net = max(1. - min(a.x, a.y), 0.) * .5 + (1. - smoothstep(1., 2., max(a.x, a.y))) * .8;
      c.rgb += GREEN * (net * exp(-(ring - d) * 3.4) * .5 + exp(-(ring - d) * 40.) * .16) * smoothstep(.12, .3, d) * (1. - .6*soft);
    }

    float side = abs(p.x);
    vec2 q = vec2((p.x < 0. ? p.x + ${glsl(COLUMN.x + COLUMN.w)} : p.x - ${glsl(COLUMN.x)}) / ${glsl(COLUMN.w)}, (p.y - (${glsl(COLUMN.y)})) / ${glsl(COLUMN.h)});
    // Both columns warm up from a line, and go out from the top down.
    float open = mix(smoothstep(.36, .5, clock), 1., calm);
    vec2 s = vec2(q.x, .5 + (q.y - .5) / max(open, .01));
    if (q.x > 0. && q.x < 1. && s.y > 0. && s.y < 1.) {
      float off = clock - ${glsl(ONLINE_SECONDS - 0.2)} - (1. - q.y) * .16;
      vec2 uv = vec2(q.x * .5 + (p.x < 0. ? 0. : .5), 1. - (1. - s.y) * ${glsl(SHEET.column[1] / SHEET.h)});
      vec4 text = tube(uv, off, 1.);
      text.rgb += GREEN * exp(-abs(q.y - .5) * 90.) * smoothstep(.5, .4, abs(q.x - .5)) * (1. - open) * step(.36, clock) * 1.2;
      vec2 rim = smoothstep(vec2(0.), vec2(.05), q) * smoothstep(vec2(0.), vec2(.05), 1. - q);
      // Smoked glass behind it, so it reads against a bright sky as well.
      text.a = max(text.a, .56 * rim.x * rim.y * open * (1. - smoothstep(0., .12, off)));
      c = text + c * (1. - text.a);
    }

    // The last word warms up from a line and collapses to one.
    q = vec2(p.x / ${glsl(BANNER.w)} + .5, (p.y - ${glsl(BANNER.y)}) / ${glsl(BANNER.h)});
    float since = clock - ${glsl(ONLINE_SECONDS)}, left = ${glsl(IGNITION_SECONDS - 0.03)} - clock;
    open = mix(smoothstep(-.02, .11, since) * smoothstep(0., .09, left), 1., calm);
    s = vec2(q.x, .5 + (q.y - .5) / max(open, .01));
    if (since > 0. && left > 0. && q.x > 0. && q.x < 1. && s.y > 0. && s.y < 1.) {
      vec2 uv = vec2(q.x * .5, 1. - (${glsl(SHEET.bannerTop / SHEET.h)} + (1. - s.y) * ${glsl(SHEET.banner[1] / SHEET.h)}));
      vec4 text = tube(uv, -1., mix(1., smoothstep(0., .15, since) * smoothstep(0., .15, left), calm));
      text.rgb += GREEN * exp(-abs(q.y - .5) * 60.) * smoothstep(.5, .3, abs(q.x - .5)) * (1. - open) * 1.6;
      vec2 rim = smoothstep(vec2(0.), vec2(.2), q) * smoothstep(vec2(0.), vec2(.2), 1. - q);
      text.a = max(text.a, .4 * rim.x * rim.y * open);
      c = text + c * (1. - text.a);
    }
    gl_FragColor = c;
  }`;

/** A depth-tested panel behind the brow, pillars and sill, and the startup's light in the cab. The camera feed is the
 * world already rendered through the opening. No extra camera or scene copy. It runs until the machine is online. */
export class Windshield {
  private readonly signal = new THREE.Vector4();
  private readonly spot = new THREE.Vector3();
  private readonly clock = { value: 0 };
  private readonly calm = { value: 0 };
  private readonly soft = { value: 0 };
  /** The tube's own light, and the one that beats and runs with the relays. */
  private readonly lamps: { id?: number; color: number }[] = [{ color: 0 }, { color: 0 }];
  private pulse = 0;
  readonly pane = new THREE.Mesh(new THREE.PlaneGeometry(2.54, 1.46), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, premultipliedAlpha: true,
    uniforms: { signal: { value: this.signal }, clock: this.clock, calm: this.calm, soft: this.soft, art: { value: null } },
    vertexShader: `
      varying vec2 glass;
      void main() {
        glass = uv * 2. - 1.;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: GLASS,
  }));

  constructor(private readonly lights: DynamicLights) {
    this.pane.name = 'frame.windshield';
    this.pane.position.set(0, .035, -.855);
    // After the light beams and smoke outside, which would shine through the dead glass.
    this.pane.renderOrder = 90;
    this.pane.visible = false;
  }

  /** One light envelope for the world-space cage and the separately drawn instrument rack. */
  get spill(): number {
    if (!this.pane.visible) return 0;
    return this.clock.value < DISPLAY_SECONDS ? this.signal.z * .55 + this.signal.w * Math.max(0, this.signal.y) : this.pulse * .22;
  }

  /** `display` runs over the first 0.7 s, `ignition` over the instrument check after it. A seat that starts with a finished
   * display has no windscreen, and gets none of this. */
  update(cab: THREE.Group, display: number, ignition: number): void {
    if (display >= 1 && (ignition >= 1 || !this.pane.visible) || !cab.visible) {
      this.hide();
      return;
    }
    this.pane.visible = true;
    this.pane.material.uniforms.art!.value ??= selfTest();
    const time = this.clock.value = display < 1 ? display * DISPLAY_SECONDS : DISPLAY_SECONDS + ignition * EQUIPMENT_SECONDS;
    const calm = calmStartup(), soft = calm || FlashSetting.reduced;
    this.calm.value = +calm;
    this.soft.value = +soft;
    const t = clamp((time - BLACK_SECONDS) / (DISPLAY_SECONDS - BLACK_SECONDS));
    if (calm) {
      this.signal.set(.63 + .37 * t, -.04, 0, 0);
    } else {
      // Horizontal strike, partial lock, brief signal loss, then a full raster. The soft one opens once and stays open.
      const strike = clamp((t - .1) / .05) * clamp((.34 - t) / .12) * (soft ? .3 : 1);
      const aperture = soft ? -.04 + 1.12 * clamp((t - .19) / .5) : -.04 + .89 * clamp((t - .19) / .17)
        - .78 * clamp((t - .4) / .075) + 1.01 * clamp((t - .49) / .17);
      this.signal.set(t, aperture, strike, t < 1 ? clamp((1 - t) / .38) : 0);
    }
    this.pulse = 0;
    this.lamp(cab, 0, 0x79ffed, time < DISPLAY_SECONDS ? 5 * this.spill : 0, this.spot.set(0, .24 - .5 * t, -.51));
    this.run(cab, time, soft ? .4 : 1);
  }

  /** The second light: low in front of the pilot for the heartbeats, then up one side of the cab with each relay. */
  private run(cab: THREE.Group, time: number, level: number): void {
    if (time < DISPLAY_SECONDS) {
      let beat = 0;
      for (const at of BEATS) if (time > at) beat += Math.min(1, (time - at) / .05) * Math.exp(-8 * Math.max(0, time - at - .05));
      this.lamp(cab, 1, 0xff4a1c, 8 * beat * level, this.spot.set(0, -.1, -.3));
      return;
    }
    let last = -1;
    while (last < RELAYS.length - 1 && time >= RELAYS[last + 1]!) last++;
    const online = time - ONLINE_SECONDS;
    const age = online >= 0 ? online : last < 0 ? 9 : time - RELAYS[last]!;
    this.pulse = Math.min(1, age / .04) * Math.exp(-age * 7) * level;
    const climb = clamp(age / .3), side = last === RELAYS.length - 1 ? 0 : last % 2 ? 1 : -1;
    if (online >= 0) this.spot.set(0, .4, -.36);
    else this.spot.set(side * (.95 - .6 * climb * climb), -.45 + climb, -.38);
    this.lamp(cab, 1, online >= 0 ? 0x9affcb : 0xffa648, 9 * Math.exp(-age * 4) * Math.min(1, age / .04) * level, this.spot);
  }

  private lamp(cab: THREE.Group, slot: number, color: number, intensity: number, at: THREE.Vector3): void {
    const lamp = this.lamps[slot]!;
    if (lamp.id !== undefined && (intensity < .01 || lamp.color !== color)) {
      this.lights.removeFixture?.(lamp.id);
      lamp.id = undefined;
    }
    if (intensity < .01) return;
    at.applyQuaternion(cab.quaternion).add(cab.position);
    if (lamp.id !== undefined) this.lights.setFixtureIntensity?.(lamp.id, intensity, at);
    else {
      lamp.id = this.lights.addFixture?.({ position: at, color, intensity, radius: 1.55 });
      lamp.color = color;
    }
  }

  hide(): void {
    this.pane.visible = false;
    for (const lamp of this.lamps) {
      if (lamp.id !== undefined) this.lights.removeFixture?.(lamp.id);
      lamp.id = undefined;
    }
  }
}
