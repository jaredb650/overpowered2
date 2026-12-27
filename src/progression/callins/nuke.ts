/**
 * Tactical Nuke. Siren, a white streak from orbit that goes through any roof to burst on the true ground under the mark, the screen goes to white, and a shock front crosses the whole map
 * killing whatever it reaches. It does not end there: the mushroom cloud stands for over a minute and the sky stays
 * burnt, so the player keeps fighting inside what they did.
 *
 * The aftermath outlives the strike, so it belongs to NukeAftermath, which the manager keeps across strikes.
 */
import * as THREE from 'three';
import { MISSION_ID } from '../../campaign/select';
import type { SceneLook } from '../../render/look';
import { CG, type Ctx, type DamageInfo, type LoopHandle, type RadialBand } from '../../core/contracts';
import type { EnemyInstance } from '../../core/gameplay';
import { clamp, lerp, mulberry32, rand, smoothstep, TAU } from '../../core/math';
import { DevFlags } from '../../core/devflags';
import { dice, sheltered } from '../../gore/nukeRemains';
import { bandScale, fateAt, Fallout as F, frontAt, throwSpeed, type Fate } from './nukeBands';
import { NUKE as N } from '../data';
import { BodyQuery } from './bodies';
import { GroundRing } from './ground';
import { everyone, type Strike, type StrikeKit, type StrikeOrder } from './shared';

const HOLDFAST = MISSION_ID === 'foreclosure';
const HARBOUR_FRONT = { speed: N.holdfastFrontSpeed, liftWreckage: true };
// Pressure waves number up from 1. Splinters reserve -1 for a fresh slot.
let nextNukeBand = -1;

/** A 32 KiB tile of overlapping, differently sized billows. Bake the ridges once
 * on mission load so the dock closeup takes four filtered samples per pixel. */
function billows(): THREE.Data3DTexture {
  const n = 32, mask = n - 1;
  const field = new Uint8Array(n ** 3);
  const random = mulberry32(7742);
  for (let z = 0; z < n; z += 8) for (let y = 0; y < n; y += 8) for (let x = 0; x < n; x += 8) {
    const cx = x + random() * 5, cy = y + random() * 5, cz = z + random() * 5;
    const radius = 5.5 + 2.5 * random();
    for (let k = z - 8; k <= z + 13; k++) for (let j = y - 8; j <= y + 13; j++) {
      const row = ((k & mask) * n + (j & mask)) * n;
      const yz = (k - cz) ** 2 + (j - cy) ** 2;
      if (yz >= radius * radius) continue;
      for (let i = x - 8; i <= x + 13; i++) {
        const density = 1 - (yz + (i - cx) ** 2) / (radius * radius);
        const index = row + (i & mask);
        if (density > 0) field[index] = Math.max(field[index]!, Math.round(255 * density));
      }
    }
  }
  const t = new THREE.Data3DTexture(field, n, n, n);
  t.format = THREE.RedFormat;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const NOISE = /* glsl */ `
float nHash(vec3 p) { return fract(sin(dot(p, vec3(17.1, 113.7, 53.3))) * 43758.5453); }
float nNoise(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(nHash(i), nHash(i + vec3(1, 0, 0)), f.x), mix(nHash(i + vec3(0, 1, 0)), nHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(nHash(i + vec3(0, 0, 1)), nHash(i + vec3(1, 0, 1)), f.x), mix(nHash(i + vec3(0, 1, 1)), nHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float nFbm(vec3 p) { return nNoise(p) * 0.55 + nNoise(p * 2.1) * 0.3 + nNoise(p * 4.3) * 0.15; }
`;

const CLOUD_VERT = /* glsl */ `
#ifdef HOLDFAST
uniform highp sampler3D tBillows;
#endif
uniform float uTime;
uniform float uScale;
varying vec3 vLocal;
varying vec3 vN;
varying vec3 vView;
varying float vLump;
${NOISE}
void main() {
  vec3 p = position;
  // Billows boil upward along the column, then the whole shape rolls slowly.
  vec3 q = p * 0.055 + vec3(0.0, -uTime * 0.28, 0.0);
  float lump = nFbm(q);
  vLump = lump;
#ifdef HOLDFAST
  // Keep the foot buried as the outer rolls lift away from the apron.
  float foot = 1.0 - smoothstep(8.0, 26.0, p.y);
  vec3 roll = p * 0.013 + vec3(0.0, -uTime * 0.046, 0.0);
  float puff = texture(tBillows, roll).r;
  p.xz *= 1.0 + foot * (lump - 0.5) * 0.65;
  p += normal * ((puff - 0.5) * 8.0 + (lump - 0.45) * 17.0) * smoothstep(-10.0, 2.0, p.y);
#else
  p += normal * (lump - 0.42) * 26.0;
  ${DevFlags.nukeBodies ? `// Let the cap boil overhead without putting the camera inside an opaque incandescent skirt.
  float apron = (1.0 - smoothstep(20.,76.,position.y)) * (1. - smoothstep(${F.growFrom},${F.growTo},uTime));
  p.xz *= 1.0 - apron * .88;
  p.y += apron * 7.0;` : ''}
#endif
  vLocal = p;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vN = normalize(normalMatrix * normal);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const CLOUD_FRAG = /* glsl */ `
precision highp float;
#ifdef HOLDFAST
uniform highp sampler3D tBillows;
#endif
uniform float uHeat;
uniform float uFade;
uniform float uTime;
varying vec3 vLocal;
varying vec3 vN;
varying vec3 vView;
varying float vLump;
float bayer(vec2 p) {
  vec2 i = mod(floor(p), 4.0);
  float v = mod(i.x * 2.0 + i.y * 3.0, 4.0) + mod(i.x + i.y * 2.0, 2.0) * 4.0 + mod(i.x * 3.0 + i.y, 3.0) * 2.0;
  return fract(v / 11.0);
}
void main() {
  // Dissolves with a screen-door so it can stay opaque and sort correctly against everything else.
  if (uFade < 1.0 && bayer(gl_FragCoord.xy) > uFade) discard;
#ifdef HOLDFAST
  // Carry the fine eddies up the column faster than the broad rolls.
  vec3 q = vLocal * 0.013 + vec3(0.0, -uTime * 0.046, 0.0);
  float roll = texture(tBillows, q).r;
  vec3 curls = q.zxy * 2.71 + vec3(vLump, roll, -uTime * 0.057) * 0.32;
  float curl = texture(tBillows, curls).r;
  float fine = texture(tBillows, curls.yzx * 3.08 + 0.12 * curl).r;
  float density = roll * 0.48 + curl * 0.28 + fine * 0.16 + vLump * 0.08;
  // Light the outward lobes, leaving shaded cavities and a hot core underneath.
  float slope = roll - texture(tBillows, q + vec3(-0.045, 0.066, 0.021)).r;
  float edge = 1.0 - abs(dot(normalize(vN), normalize(vView)));
  float shade = smoothstep(0.18, 0.94, density + 0.33 * slope);
  vec3 smoke = mix(vec3(0.016, 0.011, 0.019), vec3(0.26, 0.17, 0.14), shade);
  float heat = uHeat + 0.72 * (0.51 - density) + 0.35 * (0.5 - vLump);
  heat += 0.09 * (1.0 - smoothstep(2.0, 25.0, vLocal.y));
  vec3 fire = vec3(2.3, 0.36, 0.03) * smoothstep(0.34, 0.85, heat);
  fire += vec3(6.0, 3.3, 1.3) * smoothstep(0.76, 1.1, heat);
  vec3 c = smoke + fire * smoothstep(0.0, 0.26, uHeat);
  c += vec3(0.5, 0.14, 0.035) * edge * edge * (0.2 + uHeat) * shade;
  float feather = smoothstep(0.1, 0.53, density + 0.8 * (1.0 - edge));
  gl_FragColor = vec4(c, mix(0.18, 1.0, feather));
#else
  float h = clamp(vLocal.y / 170.0, 0.0, 1.0);
  float crease = smoothstep(0.34, 0.62, vLump);
  // Fire lives in the folds and at the base of the cap. It cools from white to rust to soot.
  vec3 white = vec3(1.0, 0.94, 0.82) * 14.0;
  vec3 orange = vec3(1.0, 0.36, 0.06) * 7.0;
  vec3 rust = vec3(0.32, 0.075, 0.03);
  vec3 soot = vec3(0.045, 0.036, 0.04);
  float cool = clamp(1.0 - uHeat, 0.0, 1.0);
  vec3 fire = mix(white, orange, smoothstep(0.0, 0.3, cool));
  fire = mix(fire, rust, smoothstep(0.25, 0.75, cool));
  vec3 c = mix(soot + rust * 0.4 * (1.0 - h), fire, (1.0 - crease) * (1.0 - cool * 0.72) + uHeat * 0.4);
  float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vView))), 2.0);
  c += vec3(1.0, 0.4, 0.15) * rim * (0.6 * uHeat + 0.04);
  gl_FragColor = vec4(c, 1.0);
#endif
}`;

const FRONT_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vView;
varying float vY;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vView = -mv.xyz;
  vY = position.y;
  gl_Position = projectionMatrix * mv;
}`;

const FRONT_FRAG = /* glsl */ `
precision highp float;
uniform float uPower;
#ifdef HOLDFAST
uniform float uHeight;
#endif
varying vec3 vN;
varying vec3 vView;
varying float vY;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), normalize(vView)));
#ifdef HOLDFAST
  // A thin incandescent foot and the much fainter condensation wall above.
  // Keep the bright part a few metres high as the arch crosses the harbour,
  // so a slab can read in silhouette all the way through its tumble.
  float y = vY * uHeight;
  float wall = pow(f, 4.0) * 1.15;
  float base = (1.0 - smoothstep(0.15, 2.8, y)) * 2.1 + 0.26 * exp(-y * 0.26);
#else
  float wall = pow(f, 3.0) * 3.5;
  float base = smoothstep(0.32, 0.0, vY) * 2.6;
#endif
  vec3 c = mix(vec3(1.0, 0.55, 0.25), vec3(1.0, 0.95, 0.88), f) * (wall + base);
  gl_FragColor = vec4(c * uPower, 1.0);
}`;

export const nukeFrontMaterial = (): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  vertexShader: FRONT_VERT, fragmentShader: FRONT_FRAG, uniforms: { uPower: { value: 1 }, uHeight: { value: 0 } },
  defines: HOLDFAST ? { HOLDFAST: 1 } : {},
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false,
});

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

const SKY_FRAG = /* glsl */ `
precision highp float;
uniform float uAmount;
uniform vec3 uZero;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 horizon = vec3(0.62, 0.17, 0.045);
  vec3 band = vec3(0.26, 0.055, 0.03);
  vec3 zenith = vec3(0.045, 0.012, 0.016);
  vec3 c = mix(horizon, band, 1.0 - exp(-h * 6.0));
  c = mix(c, zenith, 1.0 - exp(-h * 2.1));
  // Hotter under ground zero, so the sky points at what happened.
  float toward = pow(max(dot(normalize(d.xz + 1e-4), uZero.xz), 0.0), 3.0);
  c += vec3(0.5, 0.14, 0.02) * toward * exp(-h * 5.0);
  gl_FragColor = vec4(c, uAmount);
}`;

const ASH_VERT = /* glsl */ `
attribute vec3 aSeed;
uniform float uTime;
uniform vec3 uCenter;
uniform float uAmount;
varying float vGlow;
void main() {
  // Wraps around the player, so a few hundred flakes fill the whole map.
  const float BOX = 70.0;
  vec3 p = aSeed * BOX;
  p.y -= uTime * (2.2 + aSeed.x * 1.7);
  p.x += sin(uTime * 0.6 + aSeed.y * 12.0) * 2.5;
  p.z += cos(uTime * 0.5 + aSeed.z * 12.0) * 2.5;
  p = mod(p - uCenter + BOX * 0.5, BOX) - BOX * 0.5 + uCenter;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vGlow = fract(aSeed.x * 7.3) > 0.82 ? 1.0 : 0.0;
  gl_PointSize = clamp(180.0 / -mv.z, 1.0, 9.0) * uAmount;
  gl_Position = projectionMatrix * mv;
}`;

const ASH_FRAG = /* glsl */ `
precision highp float;
uniform float uAmount;
varying float vGlow;
void main() {
  if (length(gl_PointCoord - 0.5) > 0.5) discard;
  vec3 c = mix(vec3(0.05, 0.045, 0.05), vec3(3.2, 0.8, 0.2), vGlow);
  gl_FragColor = vec4(c, uAmount);
}`;

const EMBER_LIGHT = new THREE.Color(1, 0.3, 0.09);

function cloudGeometry(): THREE.BufferGeometry {
  const profile: [number, number][] = [
    [14, 36], [13, 60], [14, 82], [20, 100], [36, 112], [58, 118], [76, 128],
    [83, 142], [78, 156], [62, 167], [38, 174], [14, 178], [0, 179],
  ];
  if (HOLDFAST) profile.unshift([48, -12], [54, -4], [53, 2], [47, 6], [37, 7], [31, 12], [22, 14], [17, 21]);
  else profile.unshift([66, 0], [44, 3], [26, 8], [17, 18]);
  const points = profile.map(([x, y]) => new THREE.Vector2(x, y));
  const curve = new THREE.SplineCurve(points);
  const geo = new THREE.LatheGeometry(curve.getPoints(HOLDFAST ? 112 : 72), HOLDFAST ? 104 : 56);
  // The lathe's analytic normals meet across its seam, even under displacement.
  if (!HOLDFAST) geo.computeVertexNormals();
  return geo;
}

/** Things a nuke leaves behind: the cloud, the sky, the ash. Survives the strike, not the run. */
export class NukeAftermath {
  private readonly cloud: THREE.Mesh;
  private readonly cloudMat: THREE.ShaderMaterial;
  private readonly sky: THREE.Mesh;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly ash: THREE.Points;
  private readonly ashMat: THREE.ShaderMaterial;
  /** The world's directional light, on the renderer but not in its contract. Absent in headless sandboxes. */
  private readonly moon: THREE.DirectionalLight | undefined;
  private readonly moonColor = new THREE.Color();
  private moonIntensity = 1;
  private age = -1;

  constructor(private readonly ctx: Ctx) {
    this.cloudMat = new THREE.ShaderMaterial({
      vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG,
      defines: HOLDFAST ? { HOLDFAST: 1 } : {},
      uniforms: { uTime: { value: 0 }, uHeat: { value: 1 }, uFade: { value: 1 }, uScale: { value: 1 } },
      // Drawn after the volumetric fog, which would otherwise bleach a dark cloud to tan at this distance.
      transparent: true, depthWrite: true, toneMapped: false, fog: false, side: THREE.DoubleSide,
    });
    if (HOLDFAST) this.cloudMat.uniforms.tBillows = { value: billows() };
    this.cloud = new THREE.Mesh(cloudGeometry(), this.cloudMat);
    this.cloud.frustumCulled = false;
    this.cloud.visible = false;
    ctx.render.scene.add(this.cloud);

    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
      uniforms: { uAmount: { value: 0 }, uZero: { value: new THREE.Vector3(1, 0, 0) } },
      side: THREE.BackSide, transparent: true, depthWrite: false, toneMapped: false, fog: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.visible = false;
    this.sky.renderOrder = -10;
    ctx.render.scene.add(this.sky);

    const count = 700;
    const seeds = new Float32Array(count * 3);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
    this.ashMat = new THREE.ShaderMaterial({
      vertexShader: ASH_VERT, fragmentShader: ASH_FRAG,
      uniforms: { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uAmount: { value: 0 } },
      transparent: true, depthWrite: false, toneMapped: false, fog: false,
    });
    this.ash = new THREE.Points(geo, this.ashMat);
    this.ash.frustumCulled = false;
    this.ash.visible = false;
    ctx.render.scene.add(this.ash);

    this.moon = (ctx.render as unknown as { moon?: THREE.DirectionalLight }).moon;
    if (this.moon) {
      this.moonColor.copy(this.moon.color);
      this.moonIntensity = this.moon.intensity;
    }
  }

  get materials(): THREE.ShaderMaterial[] {
    return [this.cloudMat, this.skyMat, this.ashMat];
  }

  /** The blast. Everything starts at full heat, on this frame. */
  begin(zero: THREE.Vector3): void {
    this.age = 0;
    this.cloud.position.copy(zero);
    // The courier route passes under the gantry. A hit on its roof must
    // still kick the dust up from the salt floor below.
    if (HOLDFAST) this.cloud.position.y = Math.min(0, zero.y);
    this.cloud.scale.set(0.2, 0.05, 0.2);
    // Keep the clock and origin. Draw the first billows on a later white
    // frame, so the volume upload does not compete with the sweep and kills.
    this.cloud.visible = this.sky.visible = this.ash.visible = HOLDFAST || !DevFlags.nukeBodies;
    const z = this.skyMat.uniforms.uZero!.value as THREE.Vector3;
    z.subVectors(zero, this.ctx.player.position).setY(0).normalize();
  }

  update(dt: number): void {
    if (this.age < 0) return;
    this.age += dt;
    const t = this.age;
    if (t >= F.revealCloud) this.cloud.visible = this.sky.visible = this.ash.visible = true;
    const u = this.cloudMat.uniforms;
    u.uTime!.value = t;
    // Fast out of the ground, then the stem keeps climbing slowly for the rest of its life.
    const rise = 1 - Math.exp(-t * 0.5);
    const grow = 0.05 + 0.95 * rise;
    const wide = 0.2 + 0.8 * (1 - Math.exp(-t * 0.75));
    this.cloud.scale.set(wide * 1.25, grow * 1.5, wide * 1.25);
    this.cloud.rotation.y = t * 0.015;
    u.uHeat!.value = Math.exp(-t * 0.1);
    u.uFade!.value = 1 - smoothstep(N.cloudLife - 15, N.cloudLife, t);

    const sky = 1 - smoothstep(N.skyHold, N.skyHold + N.skyFade, t);
    this.skyMat.uniforms.uAmount!.value = 0.92 * smoothstep(0, 1.5, t) * sky;
    this.ashMat.uniforms.uTime!.value = t;
    this.ashMat.uniforms.uAmount!.value = smoothstep(2, 6, t) * sky;
    (this.ashMat.uniforms.uCenter!.value as THREE.Vector3).copy(this.ctx.player.position);
    this.burnMoon(smoothstep(0, 1.5, t) * sky);

    if (t >= N.cloudLife && sky <= 0) this.clear();
  }

  /** The moonlight turns the colour of the sky, so the map itself looks burnt and not just the air above it. */
  private burnMoon(amount: number): void {
    if (!this.moon) return;
    // A map's own sun is set after this is built, and has to come back when the sky clears.
    // shortcut: a map lit by its preset alone still gets the default moon back; read the preset here once those maps may change.
    const sun = (this.ctx.render as { look?: SceneLook }).look?.sun;
    if (sun) this.moon.color.setRGB(...sun.color);
    else this.moon.color.copy(this.moonColor);
    this.moon.color.lerp(EMBER_LIGHT, amount);
    this.moon.intensity = (sun?.intensity ?? this.moonIntensity) * (1 + amount * 0.5);
  }

  clear(): void {
    this.age = -1;
    this.burnMoon(0);
    this.cloud.visible = false;
    this.sky.visible = false;
    this.ash.visible = false;
  }
}

const _up = new THREE.Vector3(0, 1, 0);
const _down = new THREE.Vector3(0, -1, 0);
const _from = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _p = new THREE.Vector3();

/** How long the visible streak is in the sky before impact. */
const MISSILE_SECONDS = 2.8;
const MISSILE_SPEED = 170;
/** Size of the hole it makes in a roof on its way through, as a blast's radius. */
const PIERCE = 4;

/** The ground under a mark, once everything that can move, break or come down is out of the way. `out` keeps the mark if there is none. */
export function trueGround(ctx: Ctx, mark: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.copy(mark);
  const { objects } = ctx.world ?? {};
  if (!objects?.comesApart) return out;
  const hit = ctx.physics.raycast(_from.copy(mark).setY(mark.y + 0.3), _down, 250, CG.World, c => !objects.comesApart!(c));
  if (hit && hit.distance > 0.01) out.y = hit.point.y;
  return out;
}

export class Nuke implements Strike {
  private t = 0;
  private launched = false;
  private detonatedAt = -1;
  private frontRadius = 0;
  private elapsed = 0;
  private scale = 1;
  private readonly fates = new Map<number, Fate>();
  private readonly hit = new Set<number>();
  private readonly priority = new Map<number, number>();
  private readonly rank = (a: EnemyInstance, b: EnemyInstance) => this.priority.get(a.uid)! - this.priority.get(b.uid)!;
  private lastCount = 7;
  private done = false;
  private playerHit = false;
  private launchAt = Infinity;
  private readonly launchVelocity = new THREE.Vector3();
  private readonly standing = new Set<number>();
  private readonly swept = new Set<number>();
  private readonly heroes: EnemyInstance[] = [];
  private readonly bySight = (a: EnemyInstance, b: EnemyInstance) =>
    this.priority.get(a.uid)! * (0.5 + dice(a.uid)) - this.priority.get(b.uid)! * (0.5 + dice(b.uid));
  private readonly zero = new THREE.Vector3();
  readonly where = this.zero;
  /** Where the player put it, which may be a roof. The burst is on the ground below. */
  private readonly mark = new THREE.Vector3();
  private holed = -Infinity;
  private readonly ring: GroundRing;
  private siren: LoopHandle | null = null;
  private readonly front: THREE.Mesh;
  private readonly frontMat: THREE.ShaderMaterial;
  private readonly near: EnemyInstance[] = [];
  private readonly blast: DamageInfo = {
    amount: 999999, type: 'true', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 90, source: 'nuke',
  };
  private readonly bodies: BodyQuery;
  private readonly band: RadialBand = { id: --nextNukeBand, inner: 0, outer: 0, top: 2.3 };
  private wakeIn = 0;

  constructor(private readonly kit: StrikeKit, order: StrikeOrder, private readonly aftermath: NukeAftermath) {
    const { ctx, probe } = kit;
    this.zero.copy(order.point);
    this.mark.copy(order.point);
    this.ring = new GroundRing(ctx);
    this.ring.setColor('#ff3020', 1.8);
    this.frontMat = nukeFrontMaterial();
    this.front = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 16, 0, TAU, 0, Math.PI / 2), this.frontMat);
    this.front.frustumCulled = false;
    this.front.visible = false;
    ctx.render.scene.add(this.front);
    this.bodies = new BodyQuery(ctx);

    ctx.audio.play('walkietalkie_fire');
    this.siren = ctx.audio.startLoop('siren_loop', { unaffectedByTime: true });
    ctx.audio.play('nuke_siren', { unaffectedByTime: true });
    everyone(kit).banner('TACTICAL NUKE INBOUND', `DETONATION IN ${N.sirenTime}`, '#ff2a2a');
  }

  update(dt: number): boolean {
    this.t += dt;
    const { audio } = this.kit.ctx;
    const hud = everyone(this.kit);

    if (this.detonatedAt < 0) {
      const left = Math.ceil(N.sirenTime - this.t);
      if (left !== this.lastCount && left > 0) {
        this.lastCount = left;
        audio.play('wave_tick', { unaffectedByTime: true });
        hud.banner('TACTICAL NUKE INBOUND', `DETONATION IN ${left}`, '#ff2a2a');
      }
      this.ring.show(this.mark, 90);
      this.ring.setOpacity(0.5 + Math.sin(this.t * 10) * 0.4);
      this.ring.tick(this.t);
      if (!this.launched && this.t >= N.sirenTime - MISSILE_SECONDS) this.launch();
      // World time could stall the missile in SLOWMO, so the blast keeps its appointment.
      if (this.t >= N.sirenTime + 0.5) this.detonate(this.zero);
      return false;
    }

    // The siren keeps real time. After impact the harbour's wall, loose bodies,
    // camera and structural sweeps must cross each other on simulation time.
    return this.expand(HOLDFAST ? this.kit.ctx.time.dt : dt);
  }

  private launch(): void {
    this.launched = true;
    this.kit.ctx.audio.play('nuke_incoming', { unaffectedByTime: true });
    // The harbour's own finale is staged where it always was.
    if (!HOLDFAST) trueGround(this.kit.ctx, this.mark, this.zero);
    _from.copy(this.zero).setY(this.zero.y + MISSILE_SECONDS * MISSILE_SPEED);
    _vel.set(0, -MISSILE_SPEED, 0);
    this.kit.ordnance.launch('nuke', _from, _vel, p => this.detonate(p), null,
      HOLDFAST ? null : { floor: this.zero.y, through: p => this.pierce(p) });
  }

  /** The missile goes through a roof or a floor on its way down: a hole, and what comes out of it. */
  private pierce(p: THREE.Vector3): void {
    if (Math.abs(this.holed - p.y) < 1) return;
    this.holed = p.y;
    const { audio, camera, fx, world } = this.kit.ctx;
    fx.dust(p, _up, 4);
    fx.smoke(p, '#9a9184', 5, 1.4);
    fx.sparks(p, _up, 24, '#ffb060');
    audio.play('concrete_destroyed', { position: p, volume: 1, pitch: 0.8 });
    camera.addTrauma(0.35);
    if (!this.kit.cosmetic) world?.objects?.blastFrame?.(p, PIERCE, 'nuke');
  }

  private detonate(p: THREE.Vector3): void {
    if (this.detonatedAt >= 0) return;
    const { audio, camera, fx, render, time } = this.kit.ctx;
    this.detonatedAt = this.t;
    this.zero.copy(p);
    if (HOLDFAST) this.zero.y = Math.min(0, p.y);
    this.kit.ordnance.clear();
    this.siren?.stop(0.05);
    this.siren = null;
    this.ring.hide();

    audio.play('nuke_blast', { unaffectedByTime: true });
    audio.play('nuke_tail', { unaffectedByTime: true, delay: 0.4 });
    const reveal = DevFlags.nukeBodies && !HOLDFAST;
    render.post.flash('#ffffff', N.whiteout, HOLDFAST ? N.holdfastWhiteoutSeconds : reveal ? F.white : N.whiteoutSeconds);
    if (reveal) render.post.exposurePulse?.(F.exposure, 0, F.glareHold, F.glareFade, 0xffda9e, 0.016);
    render.post.chromatic(reveal ? 0.04 : 2, HOLDFAST ? 0.85 : reveal ? F.white : 1.6);
    render.post.radialBlur(1, HOLDFAST ? 0.66 : reveal ? F.white : 1.1);
    render.lights.flash(p, '#ffe8c0', 400, 260, reveal ? F.glareHold : 1.4);
    camera.fovPunch(reveal ? 7 : 24, 1.4);
    camera.addTrauma(1);
    if (!reveal) time.hitStop(0.16, 0.02);
    if (!reveal) {
      fx.explosion(p, { radius: 60, kind: 'nuke', scale: 4, externalFront: HOLDFAST });
      if (!HOLDFAST) fx.ring(p, _up, '#ffffff', 120);
      fx.heatShimmer(p, 90, 6);
    }
    this.front.position.copy(this.zero);
    this.front.visible = !reveal;
    this.aftermath.begin(p);
    if (DevFlags.nukeBodies) this.light();
    if (!this.kit.cosmetic) {
      this.kit.ctx.world?.objects?.nukeSweep?.(this.zero, 360, HOLDFAST ? HARBOUR_FRONT : undefined);
      this.kit.ctx.campaign?.signal?.('nuke:detonated');
      this.kit.ctx.events?.emit?.('nuke:detonated', { position: this.zero.clone() });
      if (DevFlags.nukeBodies) {
        for (const e of this.near) {
          if (e.alive && this.fates.get(e.uid) === 'A') this.strike(e, e.center.distanceTo(this.zero), 'A');
        }
      }
    }
  }

  /** Sample cover before the buildings start to break. Damage stays on the caller's existing path. */
  private light(): void {
    const { ctx, cosmetic } = this.kit;
    const { enemies, render, world, gore } = ctx;
    const bounds = world?.bounds;
    if (bounds?.isBox3) this.scale = bandScale(Math.max(bounds.max.x-bounds.min.x, bounds.max.z-bounds.min.z));
    const count = enemies.query(this.zero, F.ignite * this.scale, this.near);
    if (count) {
      render.camera.getWorldDirection(_from);
      for (let i = 0; i < count; i++) {
        const e = this.near[i]!;
        _dir.subVectors(e.center, render.camera.position);
        this.priority.set(e.uid, _dir.lengthSq() * (_dir.normalize().dot(_from) > 0.55 ? 1 : 9));
      }
      this.near.length = count;
      this.near.sort(this.rank);
      let detailed = 0;
      for (const e of this.near) {
        if (!e.alive || e.isBoss) continue;
        const distance = e.center.distanceTo(this.zero);
        const blocked = sheltered(ctx, e.center, this.zero);
        const fate = fateAt(distance, this.scale, blocked);
        this.fates.set(e.uid, fate);
        if (fate === 'B' && !e.machine && !blocked) this.heroes.push(e);
        if (blocked) continue;
        _dir.subVectors(e.center, this.zero);
        gore.nuclear?.light(e.char, e.uid, fate, _dir, detailed++ < F.full, e.machine, false, e, ctx.coop?.hosting !== false);
        if (!cosmetic && fate !== 'A' && !e.machine) enemies.afflict(e, 'daze', distance / F.initialSpeed);
      }
    }
    this.heroes.sort(this.bySight);
    const keep = Math.min(F.heroes, Math.round(this.heroes.length / F.perHero));
    for (let i = 0; i < keep; i++) this.standing.add(this.heroes[i]!.uid);
    gore?.nuclearGround?.(this.zero, this.scale);
  }

  private strike(e: EnemyInstance, distance: number, fate?: Fate): void {
    if (DevFlags.nukeBodies && !e.isBoss) {
      if (this.hit.has(e.uid)) return;
      this.hit.add(e.uid);
    }
    this.blast.nukeBand = fate;
    this.blast.nukeStand = fate === 'B' && this.standing.has(e.uid);
    this.blast.point.copy(e.center);
    this.blast.dir.subVectors(e.center, this.zero).setY(0).normalize().setY(F.lift).normalize();
    this.blast.gib = distance < N.gibRadius;
    e.velocity.copy(this.blast.dir).multiplyScalar(throwSpeed(distance));
    this.blast.nukeSpeed = fate ? e.velocity.length() : undefined;
    this.kit.ctx.enemies.applyDamage(e, this.blast);
  }

  /** Only the pressure wave moves wreckage, hurls the player and kills sheltered enemies. */
  private expand(dt: number): boolean {
    if (dt <= 0) return false;
    const { enemies, fx, player, render } = this.kit.ctx;
    const prev = this.frontRadius;
    const reveal = DevFlags.nukeBodies && !HOLDFAST;
    if (reveal && this.elapsed === 0) {
      // Put the particle upload on the following white frame, clear of the sweep and instant kills.
      fx.explosion(this.zero, { radius: 60, kind: 'nuke', scale: 4, externalFront: true, revealBodies: true });
    }
    const before = this.elapsed;
    this.elapsed += dt;
    const grow = reveal ? smoothstep(F.growFrom, F.growTo, this.elapsed) : 1;
    if (reveal && before < F.growTo && this.elapsed >= F.growTo) fx.heatShimmer(this.zero, 90, 6 - this.elapsed);
    if (this.elapsed >= this.launchAt) {
      player.launch(this.launchVelocity);
      const { camera } = this.kit.ctx;
      camera.kick(0.08, 0, 0.06);
      // The first light holds the lens steady so the bodies read. The punch it gave up lands with the throw.
      camera.fovPunch(24, 1.4);
      camera.addTrauma(1);
      this.launchAt = Infinity;
    }
    if (prev >= N.maxRadius) return this.launchAt === Infinity;
    this.frontRadius = Math.min(N.maxRadius, HOLDFAST ? this.elapsed * HARBOUR_FRONT.speed
      : DevFlags.nukeBodies ? frontAt(this.elapsed) : this.elapsed * N.frontSpeed);
    const r = this.frontRadius;
    if (this.elapsed >= F.bindStart) this.front.visible = true;
    this.front.scale.set(r, r * 0.26, r);
    this.frontMat.uniforms.uHeight!.value = this.front.scale.y;
    this.frontMat.uniforms.uPower!.value = clamp(1.3 - r / N.maxRadius) * lerp(0.11, 1, grow);

    const count = enemies.query(this.zero, r, this.near);
    for (let i = 0; i < count; i++) {
      const e = this.near[i]!;
      if (!e.alive) continue;
      const fate = DevFlags.nukeBodies && !e.isBoss ? this.fates.get(e.uid) ?? 'E' : undefined;
      if (!this.kit.cosmetic || !DevFlags.nukeBodies) this.strike(e, e.center.distanceTo(this.zero), fate);
    }
    this.launchBodies(prev, r, dt);

    if (!this.playerHit && player.position.distanceTo(this.zero) <= r) {
      this.playerHit = true;
      this.hitPlayer();
    }

    // Scattered dust and scorch along the ring as it passes.
    for (let i = 0; i < 3; i++) {
      const a = rand(0, TAU);
      _p.set(this.zero.x + Math.cos(a) * r, this.zero.y, this.zero.z + Math.sin(a) * r);
      const h = this.kit.probe.heightAt(_p.x, this.zero.y + 40, _p.z, 90);
      if (Number.isNaN(h)) continue;
      _p.y = h;
      fx.smoke(_p, '#3a2a26', rand(6, 12) * lerp(0.09, 1, grow), 2.4);
      if (i === 0) render.decals.add('scorch', _p, _up, rand(6, 12), a);
    }

    if (r >= N.maxRadius) {
      this.front.visible = false;
      this.done = this.launchAt === Infinity;
    }
    return this.done;
  }

  /** Corpses and limbs take their shove from a band that travels with the front. */
  private launchBodies(prev: number, r: number, dt: number): void {
    const { physics } = this.kit.ctx;
    if (HOLDFAST && physics.radialBand) {
      // The world listeners also know about sleeping, instanced debris which
      // has no body to find in a Rapier query. Never push a second time here.
      this.band.inner = prev;
      this.band.outer = r;
      physics.radialBand(this.zero, N.maxRadius, 360, this.band);
      return;
    }
    this.wakeIn -= dt;
    if (this.wakeIn <= 0) {
      this.wakeIn = 0.1;
      this.bodies.wake(this.zero, r + N.wakeAhead, 1);
    }
    for (const body of this.bodies.run(this.zero, r)) {
      const p = body.translation();
      _dir.set(p.x - this.zero.x, 0, p.z - this.zero.z);
      const d = _dir.length();
      // Only what the front is passing right now. The ball query returns the whole disc.
      if (DevFlags.nukeBodies) {
        // A fast part can ride the slow front. Catch newly created drops just
        // behind the ring, without pushing any part twice.
        if (d < prev - N.wakeAhead || this.swept.has(body.handle)) continue;
        // Fresh chains are born at launch velocity and may be a step behind the ring.
        if (d < prev) {
          const v = body.linvel();
          if (v.x * _dir.x + v.z * _dir.z > 10 * d) continue;
        }
        this.swept.add(body.handle);
      } else if (d < prev) continue;
      _dir.divideScalar(Math.max(d, 0.1));
      const k = lerp(N.throwNear, N.throwFar, clamp(d / N.throwFalloff)) * body.mass();
      body.applyImpulse({ x: _dir.x * k, y: k * 0.6, z: _dir.z * k }, true);
    }
  }

  private hitPlayer(): void {
    const { audio, camera, player, render } = this.kit.ctx;
    _dir.subVectors(player.position, this.zero).setY(0);
    const d = _dir.length();
    _dir.divideScalar(Math.max(d, 0.1));
    const shove = 34 - Math.min(d, 200) * 0.09;
    this.launchVelocity.set(_dir.x * shove, 15, _dir.z * shove);
    if (DevFlags.nukeBodies && !HOLDFAST) {
      player.launch(_vel.copy(_dir).multiplyScalar(F.playerShove).setY(0.5));
      this.launchAt = this.elapsed + F.playerDelay;
    } else {
      player.launch(this.launchVelocity);
      camera.kick(0.08, 0, 0.06);
    }
    camera.addTrauma(1);
    render.post.flash('#ffb060', HOLDFAST ? 0.38 : DevFlags.nukeBodies ? 0.08 : 1.2,
      HOLDFAST ? 0.33 : DevFlags.nukeBodies ? 0.25 : 0.8);
    audio.play('explosion_debris');
  }

  dispose(): void {
    const { render } = this.kit.ctx;
    this.siren?.stop(0.1);
    this.siren = null;
    render.scene.remove(this.front);
    this.front.geometry.dispose();
    this.frontMat.dispose();
    this.ring.dispose();
  }
}
