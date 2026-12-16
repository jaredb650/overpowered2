import { type Object3D, Vector3 } from 'three';
import { CG, type Ctx, type RayHit } from '../../core/contracts';
import type { Film, WetContacts } from '../../gore/wetContact';
import type { VehicleModelRig } from './models';
import type { DriveVehicleDef, VehiclePhysicsState } from './types';

const down = new Vector3(0, -1, 0), up = new Vector3(0, 1, 0);
const point = new Vector3(), normal = new Vector3(), origin = new Vector3(), along = new Vector3(), across = new Vector3();
const road: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0, surface: 'concrete', collider: null };
const turn = 2 * Math.PI, lug = turn / 12;

class Tire {
  x = 0;
  y = 0;
  z = 0;
  spin = 0;
  phase = 0;
  arc = 0;
  ink = 0;
  until = -1;
  source?: Film;
  serial = -1;
  constructor(readonly xOffset: number, readonly zOffset: number, readonly model?: Object3D) {}
}

/** Distance alone cannot distinguish rolling from locking the tires on
 * a skid. Retain the wet sector around each wheel in model spin space.
 * Tracked rigs have no rotating tire object and leave a continuous belt. */
export class WetTread {
  private readonly tires: Tire[] = [];
  private active = false;
  private epoch = -1;
  private at = -1;

  constructor(def: DriveVehicleDef, rig: Pick<VehicleModelRig, 'wheelsRear'> & Partial<Pick<VehicleModelRig, 'wheelsFront'>>,
    private readonly width: number) {
    if (def.category === 'tracked') {
      for (const sign of [-1, 1]) this.tires.push(new Tire(sign * def.halfWidth * 0.8, -0.71 * def.halfLength));
    } else if (def.category === 'wheeled' || def.category === 'moto') {
      for (const w of [...(rig.wheelsFront ?? []), ...rig.wheelsRear]) this.tires.push(new Tire(w.position.x, w.position.z, w));
    }
  }

  reset(): void {
    this.active = false;
  }

  update(ctx: Ctx, state: VehiclePhysicsState, wet: WetContacts): void {
    const motion = wet.motion!;
    const now = ctx.time.elapsed;
    if (now < this.at || motion.epoch !== this.epoch) this.reset();
    this.at = now;
    this.epoch = motion.epoch;
    const at = state.position, y = state.groundY;
    const sin = Math.sin(state.yaw), cos = Math.cos(state.yaw);
    const owner = wet.id(this);
    for (const w of this.tires) {
      const x = at.x + cos * w.xOffset + sin * w.zOffset, z = at.z - sin * w.xOffset + cos * w.zOffset;
      const dx = x - w.x, dz = z - w.z, travel = Math.hypot(dx, dz);
      const spin = state.wheelSpin, angle = spin - w.spin;
      if (this.active && travel < 0.135 && Math.abs(y - w.y) < 0.14) continue;
      const gap = !this.active || travel > 2.2 || Math.abs(y - w.y) > 0.28;
      w.x = x; w.y = y; w.z = z; w.spin = spin;
      if (gap || now >= w.until) { w.ink = 0; w.source = undefined; }
      if (gap || travel < 0.05) continue;

      // Reject a dry segment without a ray. Test a second point for a
      // narrow spill at speed, then confirm the actual wheel's support.
      const mid = spin - angle * 0.5;
      const residual = mid - w.phase;
      const phase = residual - turn * Math.round(residual / turn);
      const half = w.arc * 0.5 + 0.15;
      const touch = w.ink > 0.024 && (!w.model || Math.abs(phase) < half + Math.abs(angle) * 0.5);
      let t = 0.5;
      let film = wet.find(owner, point.set(x - dx * t, y, z - dz * t), up, null, 0, 0.055);
      if (!film && travel > 0.32) {
        t = 0.08;
        film = wet.find(owner, point.set(x - dx * t, y, z - dz * t), up, null, 0, 0.055);
      }
      if (!film && !touch) continue;
      if (!film) t = w.model && Math.abs(angle) > 0.25 ? Math.min(0.95, Math.max(0.05, 0.5 + phase / angle)) : 0.5;
      if (!motion.road()) continue;
      // Begin below the parked hull even while it is still coasting.
      origin.set(x - dx * t, y + 0.072, z - dz * t);
      if (!ctx.physics.raycastInto(origin, down, 0.18, CG.World, road) || road.normal.y < 0.78 ||
          Math.abs(road.point.y - y) > 0.12) {
        w.ink = 0;
        w.source = undefined;
        continue;
      }
      if (film && film.contains(road.point, road.normal, road.collider)) {
        if (film.generation >= 4) continue;
        const same = film === w.source && film.serial === w.serial;
        const dose = Math.min(0.65 - w.ink, film.remaining, same ? 0.048 : 0.42);
        if (dose <= 0.01) continue;
        film.remaining -= dose;
        w.ink += dose * 0.86;
        motion.stats.spent += dose;
        motion.stats.carried += dose * 0.86;
        motion.stats.wheels++;
        w.source = film;
        w.serial = film.serial;
        w.until = Math.min(film.until, now + 7);
        w.arc = Math.min(Math.PI * 1.1, (same ? w.arc : 0.32) + Math.abs(angle));
        w.phase = spin - Math.sign(angle) * (w.arc * 0.5 - 0.27);
        ctx.render.decals.disturbPool?.(road.point.x, road.point.y, road.point.z, dx, dz, true);
        if (w.model && (!same || w.arc < 2.8) && motion.road(1)) this.coat(ctx, w.model, spin - angle * t, Math.min(1, w.ink * 2.4));
        continue;
      }
      if (!touch || (w.source?.serial === w.serial && w.source.contains(road.point, road.normal, road.collider))) continue;
      // The imprint follows real travel, including a side skid or reverse.
      along.set(dx, 0, dz).projectOnPlane(road.normal).normalize();
      const slide = !w.model || Math.abs(angle) < travel * 0.7;
      if (!motion.road(slide ? 1 : 2)) continue;
      const length = slide ? travel : Math.min(0.28, Math.max(0.12, travel * 0.86));
      const strength = Math.min(1, Math.sqrt(w.ink * 2.12));
      const spent = Math.min(w.ink, 0.025 + w.ink * (slide ? 0.16 : 0.25));
      w.ink -= spent;
      const support = road.collider?.parent() ? wet.anchor(road.collider) : null;
      const rub = ctx.render.decals.rub!;
      if (slide) {
        rub.call(ctx.render.decals, road.point, road.normal, along, length, this.width, strength, support, true);
      } else {
        // Opposing staggered tread blocks leave a gap through the middle.
        across.crossVectors(road.normal, along);
        for (const side of [-1, 1]) {
          point.copy(road.point).addScaledVector(across, side * this.width * 0.29).addScaledVector(along, side * length * 0.095);
          normal.copy(across).addScaledVector(along, side * 0.43).normalize();
          rub.call(ctx.render.decals, point, road.normal, normal, this.width * 0.72, length * 0.71, strength, support, true);
        }
      }
      motion.stats.tracks++;
      motion.stats.spent += spent;
      if (w.source?.serial === w.serial) {
        const mark = wet.impression(owner, road.point, road.normal, along, length * 0.4, this.width * 0.48,
          spent * 0.76, support, w.source);
        if (mark) motion.stats.carried += mark.remaining;
      }
    }
    this.active = true;
  }

  /** The model's twelve raised blocks are centred at 96% of the radius,
   * with alternating lateral offsets. Draw in wheel space so a stained
   * tread rides up off the road instead of sliding around the sidewall. */
  private coat(ctx: Ctx, wheel: Object3D, spin: number, strength: number): void {
    const radius = wheel.position.y;
    if (!(radius > 0.18 && radius < 1)) return;
    const i = Math.round((Math.PI - spin) / lug);
    normal.set(0, Math.cos(i * lug), Math.sin(i * lug));
    point.copy(normal).multiplyScalar(radius * 1.025);
    point.x = this.width * ((i & 1) ? -0.17 : 0.17);
    ctx.render.decals.rub!(point, normal, along.set(1, 0, 0), this.width * 1.43, radius * 0.24, strength, wheel, true);
  }
}
