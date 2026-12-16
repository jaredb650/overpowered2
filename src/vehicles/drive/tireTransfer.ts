import { Vector3 } from 'three';
import { CG, type Ctx, type RayHit } from '../../core/contracts';
import { DevFlags } from '../../core/devflags';
import { Gore6 } from '../../core/gore6';
import { wetFields } from '../../gore/wetBindings';
import { WetTread } from './wetTread';
import type { VehicleModelRig } from './models';
import type { DriveVehicleDef, VehiclePhysicsState } from './types';

const down = new Vector3(0, -1, 0);
const origin = new Vector3();
const floor: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0, surface: 'concrete', collider: null };
const CARRY = 2.55;

class Contact {
  x = 0;
  y = 0;
  z = 0;
  ink = 0;
  last = -1;
  constructor(readonly lateral: number, readonly rear: number) {}
}

/** Use individual rolling contacts when a wet field is bound. The
 * fallback keeps the original cosmetic carry on the rearmost axle. */
export class TireTransfer {
  private readonly wheels: Contact[] = [];
  private readonly width: number;
  private active = false;
  private readonly tread?: WetTread;

  constructor(def: DriveVehicleDef, rig: Pick<VehicleModelRig, 'wheelsRear'>) {
    this.width = def.category === 'tracked' ? 0.53 : def.category === 'moto' ? 0.12 : Math.min(0.265, def.halfWidth * 0.18);
    if (Gore6.transfer) this.tread = new WetTread(def, rig, this.width);
    if (def.category === 'tracked') {
      for (const sign of [-1, 1]) this.wheels.push(new Contact(sign * def.halfWidth * 0.8, -0.71 * def.halfLength));
    } else if (def.category === 'wheeled' || def.category === 'moto') {
      for (const w of rig.wheelsRear) {
        const { x, z } = w.position;
        if (!rig.wheelsRear.some(other => other.position.x === x && other.position.z < z)) this.wheels.push(new Contact(x, z));
      }
    }
  }

  update(ctx: Ctx, state: VehiclePhysicsState): void {
    if (!this.wheels.length) return;
    const at = state.position;
    const eye = ctx.render?.camera?.position;
    if (!DevFlags.tireTransfer || !state.grounded || !ctx.gore?.wetAt || !ctx.render?.decals?.tireMark ||
        !eye || at.distanceToSquared(eye) > 36 * 36) {
      this.active = false;
      this.tread?.reset();
      return;
    }
    const wet = this.tread && wetFields.get(ctx.physics);
    if (wet?.motion && ctx.render.decals.rub) {
      this.tread!.update(ctx, state, wet);
      return;
    }
    const now = ctx.time.elapsed, y = state.groundY;
    const s = Math.sin(state.yaw), c = Math.cos(state.yaw);
    for (const w of this.wheels) {
      const x = at.x + c * w.lateral + s * w.rear, z = at.z - s * w.lateral + c * w.rear;
      const dx = x - w.x, dz = z - w.z, travel = dx * dx + dz * dz;
      if (this.active && travel < 0.16 ** 2 && Math.abs(y - w.y) < 0.14) continue;
      if (!this.active || travel > 2.2 ** 2 || Math.abs(y - w.y) > 0.28) {
        w.ink = 0;
        w.x = x; w.y = y; w.z = z;
        continue;
      }
      if (now - w.last > 2 || now < w.last) w.ink = 0;
      // Midpoint samples also catch a pool narrower than one frame at speed.
      const midX = x - dx * 0.5, midZ = z - dz * 0.5;
      const soaked = ctx.gore.wetAt(midX, y, midZ, 0.12) || (travel > 0.4 ** 2 && ctx.gore.wetAt(x, y, z, 0.12));
      if (!soaked && w.ink > 0 && travel < 0.38 ** 2) continue;
      w.x = x; w.y = y; w.z = z;
      if (!soaked && w.ink <= 0) continue;
      // The chassis centre alone does not guarantee road under this tire.
      origin.set(midX, y + 0.32, midZ);
      if (!ctx.physics.raycastInto(origin, down, 0.62, CG.World, floor) || floor.normal.y < 0.78 ||
          Math.abs(floor.point.y - y) > 0.12) {
        w.ink = 0;
        continue;
      }
      if (soaked) {
        w.ink = CARRY;
        w.last = now;
        ctx.render.decals.disturbPool?.(midX, floor.point.y, midZ, dx, dz, true);
      } else {
        const len = Math.sqrt(travel);
        const span = Math.min(1, w.ink / len);
        ctx.render.decals.tireMark(floor.point, floor.normal, dx * span, dz * span, this.width, 1 - w.ink / CARRY);
        w.ink -= len;
      }
    }
    this.active = true;
  }
}
