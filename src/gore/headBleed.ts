/** Additional blood from an exposed head wound. The ordinary hit and entry/exit
 * trails still belong to BloodField. Start this part only once the game knows
 * the original head survived the outcome roll. */
import * as THREE from 'three';
import { HumanoidBone as B } from '../characters/rig';
import type { CharacterInstance, Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore14 } from '../core/gore14';
import type { BloodField } from './blood';
import { fractureRadii, rimHeight, sectionDistance, type CranialCut } from './cranial';
import type { PourField } from './pour';
import type { SpurtField } from './spurt';
import type { SurfaceBloodField } from './surfaceBlood';

const V = THREE.Vector3;
const front = new V(0, 0, 1), up = new V(0, 1, 0);
const at = new V(), dir = new V(), flow = new V(), local = new V(), side = new V();
const rotation = new THREE.Quaternion();

export interface HeadBloodFields {
  blood: Pick<BloodField, 'fan' | 'spray' | 'splatterAlong' | 'bleed' | 'drip'>;
  spurts: Pick<SpurtField, 'start' | 'stop'>;
  pours: Pick<PourField, 'feed'>;
  surface: Pick<SurfaceBloodField, 'bleedWound'>;
  heavy: (char: CharacterInstance) => void;
}

interface Opening {
  point: THREE.Vector3;
  axis: THREE.Vector3;
  cut?: CranialCut;
  power: number;
  corpse: boolean;
}

export class HeadBleed {
  private pending?: Opening;
  private jet = 0;
  private jetUntil = 0;
  private last = -Infinity;
  private lastPower = 0;
  private until = 0;
  private next = 0;
  private readonly rim: THREE.Vector3[] = [];
  private readonly centre = new V();
  private readonly normal = new V();
  private lastSpill = -Infinity;

  constructor(private readonly ctx: Ctx, private readonly fields: HeadBloodFields, private readonly char: CharacterInstance) {}

  /** Pellets arriving together share the largest opening's effect. */
  queue(point: THREE.Vector3, axis: THREE.Vector3, power: number, corpse: boolean, cut?: CranialCut): void {
    if (this.pending && this.pending.power > power) return;
    // The last cut can replace the first cut's rim even during the same frame.
    // Keep the live hit's pressure if the remaining pellets hit the new corpse.
    if (this.pending && !this.pending.corpse) corpse = false;
    this.pending = { point: point.clone(), axis: axis.clone().normalize(), power, corpse, cut };
  }

  private measure(cut: CranialCut, scale: number, cuts: readonly CranialCut[]): void {
    this.centre.copy(cut.centre);
    this.normal.copy(cut.half).normalize();
    rotation.setFromUnitVectors(front, this.normal);
    const radii = fractureRadii(this.char.mesh, cut, scale, rotation);
    let count = 0;
    for (let i = 0; i < 12; i++) {
      const j = (i + (this.normal.x < 0 ? 8 : 10)) % 12;
      const a = 2 * Math.PI * j / 12;
      const r = radii[Math.round(j * radii.length / 12) % radii.length]! * 0.98;
      local.set(Math.cos(a) * r, Math.sin(a) * r, 0.003 * scale).applyQuaternion(rotation);
      local.addScaledVector(this.normal, rimHeight(cut, local)).add(cut.centre);
      // A second break can leave part of this rim in empty space.
      if (cuts.some(other => other !== cut && other.section && sectionDistance(other, local) > 0)) continue;
      (this.rim[count++] ??= new V()).copy(local);
    }
    this.rim.length = count;
  }

  /** Called after posing the body, even when outside the near geometry budget. */
  impact(head: THREE.Bone, scale: number, cuts: readonly CranialCut[], near: boolean): void {
    const hit = this.pending;
    if (!hit) return;
    this.pending = undefined;
    const now = this.ctx.time.elapsed, { fx } = this.ctx, char = this.char;
    const { blood, spurts, surface } = this.fields;
    const { cut, corpse, power } = hit;
    const major = !!cut?.section;
    const wet = power * (corpse ? 0.68 : 1);
    const repeat = now - this.last < 0.12 && power <= this.lastPower;
    const m = head.matrixWorld;
    if (major) {
      this.measure(cut, scale, cuts);
      this.until = Math.max(this.until, now + (corpse ? 5 : 12));
      this.next = now + 0.05;
    }
    if (power >= 0.8) this.fields.heavy(char);
    at.copy(hit.point).applyMatrix4(m);
    dir.copy(hit.axis).transformDirection(m);
    if (!repeat) {
      this.last = now;
      this.lastPower = power;
      // headBurst is the liquid particle recipe only. The fitted head and
      // loose fragments are owned by FacialTrauma and stay in place.
      if (major && !corpse && near) fx.headBurst(at, dir);
      else if (wet >= 0.5 && near) fx.bloodJet(at, dir, wet);
      else fx.bloodHit(at, dir, wet);
      if (near && power >= 0.55 && Gore14.globs) {
        // The head's own blood: up and out with the break, and a heavier part that only falls out of it (gore 14).
        fx.globBurst?.(at, side.copy(dir).addScaledVector(up, 0.45).normalize(), {
          count: Math.round((major ? 11 : 4) * wet), speed: 5, slow: 0.4, size: major ? 0.023 : 0.017, spread: 0.85, up: 1, width: 0.05, seconds: 0.08, tone: 0.5,
        });
        if (major) fx.globBurst?.(at, dir, { count: Math.ceil(6 * wet), speed: 1.7, slow: 0.4, size: 0.026, spread: 1, up: 0.2, width: 0.05, seconds: 0.3, stretch: 0.4, leave: 0.08, lobes: 5 });
      }
      if (near && power >= 0.55) fx.bloodMist(at, 0.29 * wet, 'headburst');
      if (DevFlags.hitBlood) {
        if (power >= 0.65) blood.fan(at, dir, 1.55 * wet, 0.08);
        blood.splatterAlong(at, dir, Math.ceil(5 * wet), 3 + 5 * wet, 0.6 * wet);
        blood.spray(at, dir, Math.ceil((near ? 24 : 6) * wet), 3 + 4 * wet, 0.48, 0.045 * wet);
      }
    }
    char.setBloodiness(Math.max(char.bloodiness ?? 0, wet * 0.68));
    // Surface soaks start on retained skin. The centre of the cut can be empty.
    if (major) {
      if (!this.rim.length) return;
      local.copy(this.rim[0]!);
      side.subVectors(local, this.centre).normalize();
      // A severed vessel follows the edge across the face. Keep the
      // narrow jet clear of the recess and the heavier falling drops.
      side.projectOnPlane(this.normal).normalize();
      flow.copy(this.normal).addScaledVector(side, 1.18).normalize();
    } else {
      local.copy(hit.point);
      flow.copy(hit.axis);
    }
    at.copy(local).applyMatrix4(m);
    dir.copy(flow).transformDirection(m);
    const seconds = (corpse ? 10 : 22) * power;
    surface.bleedWound(char, { bone: B.head, point: at, normal: dir,
      tier: power >= 0.65 ? 3 : 2, zone: major ? 'cranialRim' : 'faceTear',
      duration: seconds, withSpurt: false, soak: 0.65 + power * 0.48, soakMost: 0.098 * scale });
    if (major && this.rim.length > 1) {
      at.copy(this.rim[this.rim.length >> 1]!).applyMatrix4(m);
      surface.bleedWound(char, { bone: B.head, point: at, tier: 3, zone: 'cranialRimFar',
        duration: seconds * 0.8, withSpurt: false, soak: 0.85, soakMost: 0.085 * scale });
      if (near && !repeat) blood.bleed(head, at, seconds * 0.65, 0.105, char.root);
    }
    if (repeat || !near || !DevFlags.bloodFlow || power < 0.55) return;
    // One pulsing source per face. Keep a stronger ongoing pulse when a
    // smaller wound opens. A new section can remove the old anchor entirely.
    const end = now + (corpse ? 1.25 : 3.7) * power;
    if (!major && this.jetUntil >= end) return;
    if (this.jet) spurts.stop(this.jet);
    this.jetUntil = Math.max(end, this.jetUntil);
    this.jet = spurts.start(head, local, flow, char.root, this.jetUntil - now, wet * 1.13, 0.34, major ? 0.26 : 0.19);
  }

  /** Follow gravity across the rim as the head rolls. Each released fold pulls
   * a short splash off the low edge. Later the drops slow to a trickle. */
  drain(matrix: THREE.Matrix4, spill: boolean): void {
    const now = this.ctx.time.elapsed;
    if (!this.rim.length || now >= this.until || !DevFlags.bloodFlow || (!spill && now < this.next)) return;
    const e = matrix.elements;
    let low = this.rim[0]!, height = Infinity;
    for (const p of this.rim) {
      const y = p.x * e[1]! + p.y * e[5]! + p.z * e[9]!;
      if (y < height) { height = y; low = p; }
    }
    at.copy(low).applyMatrix4(matrix);
    dir.subVectors(low, this.centre).normalize().addScaledVector(this.normal, 0.45).transformDirection(matrix);
    const fresh = Math.min(1, (this.until - now) / 9);
    const blood = this.fields.blood;
    if (spill && now - this.lastSpill > 0.045) {
      this.lastSpill = now;
      this.ctx.fx.bloodHit(at, dir, 0.56);
      if (DevFlags.hitBlood) blood.spray(at, dir, 8, 2.2, 0.53, 0.026);
    }
    if (now < this.next) return;
    // Feed the same capped stream and floor pool as the skin runoff. As flow
    // falls, the stream breaks into beads, then individual drops take over.
    if (fresh > 0.35) {
      this.fields.pours.feed(this.char, this.char.bones[B.head]!, B.head, low.x, low.y, low.z, 0.16 * fresh, 3);
    }
    dir.multiplyScalar(0.28 + fresh * 0.53);
    dir.y -= 0.38;
    blood.drip(at, dir, 0.88 + fresh * 0.64);
    this.next = now + 0.052 + 0.29 * (1 - fresh) ** 2;
  }

  stop(): void {
    if (this.jet) this.fields.spurts.stop(this.jet);
    this.jet = 0;
    this.pending = undefined;
    this.until = 0;
  }
}
