import type RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { CG, type CharacterInstance, type Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore4 } from '../core/gore4';
import { BloodTuning, type BloodField } from './blood';
import type { Rag } from './rag';
import { WetPairs, type ContactArea } from './wetPairs';

interface SlidingBody {
  char: CharacterInstance;
  dry: number;
  smearLeft: number;
}

class Stroke {
  at = -1;
  age = -1;
  area?: ContactArea;
  floor?: RAPIER.Collider;
  readonly previous = new Vector3();
  readonly start = new Vector3();
  readonly normal = new Vector3();
  readonly slip = new Vector3();
  distance = 0;
}

const point = new Vector3(), slip = new Vector3(), step = new Vector3(), axis = new Vector3();
const start = new Vector3(), center = new Vector3(), across = new Vector3(), corner = new Vector3();
const projection = { point: new Vector3(), isInside: false };

function supported(c: RAPIER.Collider, p: Vector3): boolean {
  return !!c.projectPoint(p, false, projection) && p.distanceToSquared(projection.point) < 0.003 ** 2;
}

/** Test the decal against the very same collider. A high walkway cannot
 * intercept a ray, nor can a floor below the lip complete a broken stroke. */
function fits(c: RAPIER.Collider, a: Vector3, b: Vector3, n: Vector3, halfWidth: number): boolean {
  across.crossVectors(n, axis).multiplyScalar(halfWidth);
  return supported(c, center) &&
    supported(c, corner.copy(a).add(across)) && supported(c, corner.copy(a).sub(across)) &&
    supported(c, corner.copy(b).add(across)) && supported(c, corner.copy(b).sub(across));
}

/** Keep following one loaded capsule until it lifts. It has its own
 * probe cursor so local wet prints and transfers keep their own turn. */
export class DragContact {
  private readonly pairs = new WetPairs();
  private readonly strokes = new WeakMap<Rag, Stroke>();
  private frame = -1;
  private probes = 0;
  private checks = 0;
  private stamps = 0;

  update(body: SlidingBody, rag: Rag, ctx: Ctx, blood: BloodField): void {
    const { char } = body, { elapsed: now, dt } = ctx.time;
    // Only broad body film can feed this trail. Individual fresh wounds
    // and newly wet palms keep their own shorter prints in WetContacts.
    const wet = Math.sqrt(char.bloodiness ?? 0) * BloodTuning.amount * (Gore4.aging ? 1 - 1.5 * body.dry : 1);
    if (!(wet > 0.08) || body.smearLeft <= 0 || dt <= 0 || !DevFlags.bigBlood || !ctx.render?.decals?.rub ||
        !rag.active || rag.massSpeed < 0.48 || rag.muscle?.standing || ctx.render.qualityLevel === 0 || ctx.render.dynamicResolution?.starved ||
        (ctx.player?.eye && rag.center.distanceToSquared(ctx.player.eye) > 18 ** 2)) return;
    const low = ctx.render.qualityLevel === 1;
    if (this.frame !== now) {
      this.frame = now;
      this.probes = low ? 6 : 12;
      this.checks = low ? 12 : 24;
      this.stamps = low ? 1 : 3;
    }
    let stroke = this.strokes.get(rag);
    if (!this.checks || !this.stamps || (!this.probes && !stroke?.floor)) return;
    this.pairs.register(char, rag, rag.uid, now, true);
    const chain = this.pairs.pending[0];
    if (!chain) return;
    const old = stroke?.area;
    // A rendered frame can run without a physics step. The rag ages
    // only on a real step, so a missed probe still breaks continuity.
    if (stroke?.floor && old?.chain === chain && now - stroke.at <= 0.055 && Math.abs(rag.age - stroke.age - dt) < 0.0001) {
      this.checks--;
      if (this.pairs.loaded(old, stroke.floor) && this.sliding(old, ctx)) {
        this.advance(stroke, body, ctx, blood, Math.min(1, wet), low);
        this.pairs.end();
        return;
      }
    }
    if (stroke) stroke.floor = undefined;
    // The trunk is first in rag order. Rotate the remaining probes so
    // an elbow or a thigh can take over when the body turns on its side.
    const areas = chain.areas, count = Math.min(areas.length, low ? 3 : 5);
    for (let i = 0; i < count && this.probes && this.checks >= 4; i++) {
      if (chain.cursor < 3 || chain.cursor >= areas.length) chain.cursor = 3;
      const area = areas[i < 3 ? i : chain.cursor++]!;
      this.probes--;
      this.pairs.probe(area, false);
      this.checks -= this.pairs.checked;
      if (!this.sliding(area, ctx)) continue;
      if (!stroke) this.strokes.set(rag, stroke = new Stroke());
      const { normal, other } = this.pairs.world;
      stroke.at = now;
      stroke.age = rag.age;
      stroke.area = area;
      stroke.floor = other!;
      stroke.previous.copy(point);
      stroke.start.copy(point);
      stroke.normal.copy(normal);
      stroke.slip.copy(slip);
      stroke.distance = 0;
      break;
    }
    this.pairs.end();
  }

  private sliding(area: ContactArea, ctx: Ctx): boolean {
    const { other, a, b, normal } = this.pairs.world;
    if (!other || normal.y < 0.7 || !(other.collisionGroups() >>> 16 & CG.World)) return false;
    const gap = step.subVectors(a, b).dot(normal);
    if (Math.abs(gap) > 0.009) return false;
    const support = other.parent();
    // A closed door or parked prop can still move without a dynamic
    // body. Its local impressions already travel with WetContacts.
    if ((support && !support.isFixed()) || ctx.world?.objects?.unstableSupport?.(other)) return false;
    // A flat capsule alternates which end carries the largest impulse.
    // Follow the middle only when its skin is on this same loaded face.
    // Otherwise the low end owns the stroke.
    area.collider.translation(point);
    const height = step.subVectors(point, b).dot(normal);
    if (Math.abs(height - area.collider.radius()) < 0.008) point.addScaledVector(normal, -height);
    else point.copy(a).addScaledVector(normal, -gap);
    if (!supported(other, point)) return false;
    // A rolling capsule's centre moves even when the skin has no slip.
    area.chain.rag.partFor(area.bone).body.velocityAtPoint(point, slip);
    return slip.projectOnPlane(normal).lengthSq() > 0.38 ** 2;
  }

  private advance(s: Stroke, body: SlidingBody, ctx: Ctx, blood: BloodField, wet: number, low: boolean): void {
    const { normal } = this.pairs.world;
    const dt = ctx.time.elapsed - s.at;
    s.at = ctx.time.elapsed;
    s.age = s.area!.chain.rag.age;
    step.subVectors(point, s.previous);
    const travel = step.length();
    // Manifolds can switch capsule ends without the skin travelling
    // between them. Reject jumps, changes of face and transfers across air.
    const reach = Math.min(0.32, Math.max(s.slip.length(), slip.length()) * dt * 1.5 + 0.006);
    if (travel > reach || s.normal.dot(normal) < 0.998 || Math.abs(step.dot(normal)) > 0.005 ||
        Math.max(step.dot(s.slip), step.dot(slip)) < travel * 0.15) {
      s.start.copy(point);
      s.distance = 0;
    } else if (travel > 0.0001) {
      axis.subVectors(s.previous, s.start);
      if (axis.dot(step) < axis.length() * travel * 0.95) {
        // Finish at the corner before reversing or taking a new tangent.
        if (s.distance > 0.012) this.mark(s, s.previous, body, ctx, blood, wet, low);
        s.start.copy(s.previous);
        s.distance = 0;
      }
      s.distance += travel;
      if (s.distance >= (low ? 0.25 : 0.16)) this.mark(s, point, body, ctx, blood, wet, low);
    }
    s.normal.copy(normal);
    s.previous.copy(point);
    s.slip.copy(slip);
  }

  private mark(s: Stroke, end: Vector3, body: SlidingBody, ctx: Ctx, blood: BloodField, wet: number, low: boolean): void {
    if (!this.stamps || body.smearLeft <= 0) return;
    const { normal, load } = this.pairs.world;
    const area = s.area!;
    axis.subVectors(end, s.start).projectOnPlane(normal);
    const span = axis.length();
    axis.normalize();
    start.copy(end).addScaledVector(axis, -span);
    center.copy(start).lerp(end, 0.5);
    const mass = area.chain.rag.partFor(area.bone).mass;
    const pressure = Math.min(1, load / Math.max(0.02, ctx.time.dt * mass * 6));
    const ink = wet * (0.62 + 0.38 * pressure) * (0.4 + 0.6 * Math.min(1, body.smearLeft / 6));
    const width = Math.min(0.17, span * 0.58, area.collider.radius() * (0.65 + ink * 0.7));
    this.stamps--;
    if (span > 0.06 && fits(s.floor!, start, end, normal, width * 1.4)) {
      // rub's broken cloth texture includes a 1.54x longitudinal
      // margin. Bound even the transparent quad by observed travel.
      const decals = ctx.render.decals;
      decals.rub!(center, normal, axis, span / 1.54, width, ink, null, true);
      if (!low && ink > 0.2) {
        // Keep the compressed wet centre joined between the frayed edges.
        const seed = Math.abs(center.x * 13.7 + center.z * 23.9) % 1;
        decals.runoff?.(start, normal, span, width * ink * 0.53, seed, axis);
      }
      blood.slideFilm(center, normal, axis, span, width, ink, body.char);
      body.smearLeft = Math.max(0, body.smearLeft - Math.max(0.5, s.distance / BloodTuning.smearSpacing) / wet);
      // Overlap only the rear of the next mark where cloth has passed.
      s.start.copy(center);
    } else s.start.copy(end);
    s.distance = 0;
  }
}
