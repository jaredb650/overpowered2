import { Matrix4, Vector3 } from 'three';
import type { PerspectiveCamera } from 'three';
import type { WoundAttachment, WoundHit } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import { clamp, smoothstep } from '../core/math';
import { Family } from '../gore/damageFamily';
import type { FxUniforms } from './layers/shared';

export const CONTACT_SITES = 3;
const LIFE = 0.192;
const NEARBY_SQ = 0.6 * 0.6;

class Site {
  body?: WoundAttachment;
  epoch?: number;
  bone = -1;
  readonly local = new Vector3();
  born = -Infinity;
  radius = 0;
}

const local = new Vector3(), view = new Vector3(), inverse = new Matrix4();

/**
 * Keep nearby releases apart at the fresh mark. Keep only a bone-local
 * point, never the planner's scratch hit. A volley may share a site on one
 * bone, but a second surface can move independently even on the same tick.
 */
export class ContactVisibility {
  private readonly sites = Array.from({ length: CONTACT_SITES }, () => new Site());
  private until = -Infinity;
  private readonly source = new Vector3();
  private hitAt = -Infinity;
  private burstAt = -Infinity;
  private fan = 0;

  constructor(private readonly uniforms: FxUniforms) {}

  get active(): boolean { return this.until !== -Infinity; }

  strike(hit: WoundHit, body: WoundAttachment, eye: Vector3, now: number): void {
    if (hit.family !== Family.rapid && hit.family !== Family.spread && hit.family !== Family.heavy) return;
    const bone = body.bones[hit.bone];
    const distance = hit.point.distanceTo(eye);
    if (!bone || !(hit.radius > 0) || distance >= 8) return;
    // A single hit already has a readable flash. Only a volley from the
    // same patch of air needs the wider bloom response, even if its marks
    // later merge into one site or recoil with two separate actors.
    if (Gore6.clarity && this.hitAt === now && this.source.distanceToSquared(hit.point) < NEARBY_SQ) this.burstAt = now;
    this.source.copy(hit.point);
    this.hitAt = now;
    this.fan = (1 - smoothstep(4, 8, distance)) * (this.fan > 0 ? -1 : 1);
    const bind = body.mesh?.skeleton?.boneInverses[hit.bone];
    if (bind && hit.surface?.part === -1) local.copy(hit.surface.point).applyMatrix4(bind);
    else local.copy(hit.point).applyMatrix4(inverse.copy(bone.matrixWorld).invert());

    let slot = this.sites[0]!;
    const radius = clamp(0.048 + hit.radius * 2.3, 0.06, 0.145);
    for (const s of this.sites) {
      if (s.born < slot.born) slot = s;
      if (s.body !== body || s.epoch !== body.epoch || s.bone !== hit.bone || s.born !== now) continue;
      const d = s.local.distanceTo(local);
      if (d > Math.max(radius, s.radius) * 0.9) continue;
      // Enclose nearby pellets without making a row of circular holes.
      const r = Math.max(s.radius, radius, (s.radius + radius + d) * 0.5);
      if (r > s.radius) s.local.lerp(local, Math.min(1, (r - s.radius) / Math.max(d, 1e-6)));
      s.radius = Math.min(0.19, r);
      return;
    }
    slot.born = now;
    slot.body = body;
    slot.epoch = body.epoch;
    slot.bone = hit.bone;
    slot.local.copy(local);
    slot.radius = radius;
    this.until = now + LIFE;
  }

  /** Alternate neighbouring air-only splashes. An exit can be on the
   * reverse of the torso. Ignore distant releases and later ticks. */
  fanAt(point: Vector3, now: number): number {
    return now === this.hitAt && this.source.distanceToSquared(point) < NEARBY_SQ ? this.fan : 0;
  }

  /** Only for a confirmation fired on the same tick as the mark. */
  atCenter(camera: PerspectiveCamera, now: number): boolean {
    if (now !== this.hitAt || Math.abs(this.fan) < 0.9) return false;
    view.copy(this.source).applyMatrix4(camera.matrixWorldInverse);
    if (view.z > -0.2) return false;
    view.applyMatrix4(camera.projectionMatrix);
    return Math.abs(view.x * camera.aspect) < 0.08 && Math.abs(view.y) < 0.08;
  }

  /** Called after the scene's bone matrices and camera have settled. */
  project(camera: PerspectiveCamera, width: number, height: number, now: number): void {
    if (this.until === -Infinity) return;
    if (now >= this.until) return this.clear();
    const u = this.uniforms;
    let count = 0, burst = false;
    for (const s of this.sites) {
      const age = now - s.born;
      if (!s.body || age < 0 || age >= LIFE || s.epoch !== s.body.epoch) continue;
      const bone = s.body.bones[s.bone];
      if (!bone) continue;
      view.copy(s.local).applyMatrix4(bone.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      const depth = -view.z;
      if (depth < 0.20 || depth >= 8) continue;
      view.applyMatrix4(camera.projectionMatrix);
      const x = (view.x + 1) * width * 0.5, y = (view.y + 1) * height * 0.5;
      const r = clamp(s.radius * camera.projectionMatrix.elements[5] * height * 0.5 / depth, 4, height * 0.12);
      if (x < -r || x > width + r || y < -r || y > height + r) continue;
      if (s.born === this.burstAt) burst = true;
      const off = count * 4, data = u.uContactSites.value;
      data[off] = x;
      data[off + 1] = y;
      data[off + 2] = 1 / (r * r);
      data[off + 3] = (1 - smoothstep(4, 8, depth)) * (1 - smoothstep(0.111, LIFE, age));
      u.uContactDepth.value[count++] = depth;
    }
    u.uContactCount.value = count;
    u.uContactBurst.value = burst;
    // The first-person bloom radius is independent of target distance.
    u.uContactDepth.value[3] = 100 / (height * height);
  }

  clear(): void {
    this.until = -Infinity;
    this.hitAt = this.burstAt = -Infinity;
    this.fan = 0;
    this.uniforms.uContactCount.value = 0;
    this.uniforms.uContactBurst.value = false;
    for (const s of this.sites) {
      s.body = undefined;
      s.born = -Infinity;
    }
  }
}

export const CONTACT_UNIFORMS = Gore6.contact && DevFlags.compression ? /* glsl */ `
#define OP2_FRESH_CONTACT
uniform vec4 uContactSites[${CONTACT_SITES}];
uniform vec4 uContactDepth;
uniform int uContactCount;
uniform bool uContactBurst;
` : '';

/** Compare projected distance only on the overlapping depth slice. No
 * extra pass or texture. The mask is shared by all active bursts on screen,
 * including particles from earlier hits. The strongest contact wins. */
export const CONTACT_FRAGMENT = CONTACT_UNIFORMS ? /* glsl */ `
${CONTACT_UNIFORMS}
float op2Parting(vec2 fold) {
  float part = 0.0;
  for (int i = 0; i < ${CONTACT_SITES}; i++) {
    if (i >= uContactCount) break;
    vec4 site = uContactSites[i];
    vec2 d = gl_FragCoord.xy - site.xy;
    d += d.yx * fold;
    float weight = 1.0;
    #ifdef OP2_CONTACT_VIEW
      // Glare spreads well beyond the bright tip in the bloom pass.
      float r2 = dot(d, d) * uContactDepth.w;
    #else
      #ifdef OP2_CONTACT_LINE
        // Even a tiny point can receive light from adjacent lines. Use half
        // the flare radius as the minimum, retaining the world depth test.
        float r2 = dot(d, d) * (uContactBurst ? min(site.z, 4.0 * uContactDepth.w) : site.z);
      #else
        float r2 = dot(d, d) * site.z;
      #endif
      float dz = uContactDepth[i] - 1.0 / gl_FragCoord.w;
      weight = 1.0 - smoothstep(1.45, 2.05, abs(dz));
    #endif
    #ifdef OP2_CONTACT_FLASH
      // Keep the slope for a second, wider falloff on the brightest cores.
      if (uContactBurst) {
        part = max(part, site.w * (1.0 - 0.5 * r2));
        continue;
      }
    #endif
    part = max(part, site.w * weight * (1.0 - smoothstep(0.055, 1.0, r2)));
  }
  return part;
}
float op2Parting() { return op2Parting(vec2(0.0)); }
` : '';
