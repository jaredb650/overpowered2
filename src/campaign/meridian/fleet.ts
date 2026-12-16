import { Vector3 } from 'three';
import type { Ctx } from '../../core/contracts';
import type { FrameLoadout } from '../../frame/loadout';
import type { Frame } from '../../frame/seat';
import type { CallInManager } from '../../progression/callins/manager';
import type { DriveableVehicle } from '../../vehicles/drive/vehicle';
import { RUNWAY } from '../../world/map/annex/plan';
import type { Drill } from './course';

const parking = new Vector3(88, 0, -24);
const bay = new Vector3(88, 0, -200);
const outside = ({ x, y, z }: Vector3) => y < -2 || y > 100 || x < RUNWAY.x0 - 3 || x > RUNWAY.x1 + 3 ||
  z > RUNWAY.z1 + 4 || z < RUNWAY.z0 - 5;

/** Seat transitions belong to the real rigs. Only an entry from the index or a lost machine needs staging. */
export class Fleet {
  private vehicle?: DriveableVehicle;
  private frame?: Frame;
  private boarded = false;
  private left = false;
  private right = false;
  private heat = 0;
  private rounds = 0;
  private tubes = 0;
  private smoke = 0;

  constructor(private readonly ctx: Ctx) {}

  private get air() {
    return (this.ctx.progression as unknown as { callInsManager: CallInManager }).callInsManager;
  }

  get tripod() { return this.air.emplacements.all[0]; }

  get marker(): Vector3 | undefined {
    if (this.vehicle && !this.vehicle.occupied) return this.vehicle.position;
    if (this.frame?.parked) return this.frame.walker.feet;
    return undefined;
  }

  clear(): void {
    this.vehicle = this.frame = undefined;
    this.boarded = false;
  }

  leave(): void {
    this.vehicle?.exit(true);
    if (this.vehicle) this.air.driveables.clearUnoccupied();
    this.frame?.clear();
    this.clear();
  }

  enter(d: Drill, custom?: FrameLoadout): void {
    const { id } = d;
    this.left = this.right = false;
    if (id === 'mount') this.tripod?.clear();
    if (d.ride && !this.vehicle) {
      const v = this.vehicle = this.air.driveables.spawn(d.ride, parking.clone(), Math.PI);
      if (id === 'drive' || id === 'gunner' || id === 'bail' || id === 'egress') v.board(id === 'bail' ? 1 : 0);
    }
    if (d.chapter === 12) {
      if (!this.frame) {
        this.frame = this.air.frame;
        if (id === 'frame') this.frame.deploy(bay.clone(), 0, custom);
        else this.frame.board(bay.clone(), 0);
      }
      const guns = this.frame.guns;
      this.heat = guns.rotary.heat.value;
      this.rounds = guns.cannon.mag.ammo;
      this.tubes = guns.pod.ammo;
      if (id === 'smoke') guns.smoke.reset();
      this.smoke = guns.smoke.count;
    }
    this.boarded = !!(this.vehicle?.occupied || this.frame?.occupied || (id === 'unmount' && this.tripod?.occupant === 'player'));
  }

  /** A driver may walk away or lose the hull. Reset just this drill, even if it started in the second seat. */
  lost(d: Drill): boolean {
    const v = this.vehicle, f = this.frame;
    if (d.id === 'pod' && f && !f.guns.podOnline) return true;
    if (v && (!v.alive || outside(v.position))) return true;
    if (f && (!(f.parked || f.occupied) || outside(f.walker.feet))) return true;
    const abandoned = this.marker;
    return !!abandoned && abandoned.distanceToSquared(this.ctx.player.position) > 32 * 32;
  }

  get needsBoard(): boolean { return !this.boarded; }

  tick(d: Drill): boolean {
    const id = d.id;
    if (id === 'mount' || id === 'unmount') {
      const gun = this.tripod;
      if (!gun) return false;
      if (gun.destroyed) { gun.clear(); this.boarded = false; }
      if (gun.occupant === 'player') this.boarded = true;
      return id === 'mount' ? gun.occupant === 'player' && gun.shooting : this.boarded && gun.occupant !== 'player';
    }
    const v = this.vehicle;
    if (v?.alive) {
      if (!v.occupied) return this.boarded && (id === 'bail' || id === 'egress');
      this.boarded = true;
      switch (id) {
        case 'jackal': return v.seatIndex === 0;
        case 'drive': return v.position.z <= -65;
        case 'moto': return v.velocity.y > 4;
        case 'bastion': return v.deployed;
        case 'hornet': return v.isCountermeasureActive;
        case 'warthog': return !v.phys.vtolMode;
        case 'raptor': return v.phys.cobraTimer > 0;
        case 'lancer': return v.phys.dumpBurnTimer > 0;
        case 'valkyrie': case 'gunner': return v.seatIndex === 1 && v.primaryCooling;
        case 'viper': return v.phys.hopCooldown > 0;
        case 'rotor': return v.position.y > 7;
        case 'flight': return v.position.y > 6 && v.position.z < -32;
      }
    }
    const f = this.frame;
    if (!f) return false;
    if (!f.occupied) return id === 'park' && this.boarded && f.parked;
    this.boarded = true;
    const { guns, walker } = f;
    switch (id) {
      case 'frame': return true;
      case 'boost': return walker.charging > 0 || walker.assaultBoosting;
      case 'fists': return f.striking;
      case 'arms':
        this.left ||= guns.rotary.heat.value > this.heat;
        this.right ||= guns.cannon.mag.ammo < this.rounds;
        this.heat = guns.rotary.heat.value;
        this.rounds = guns.cannon.mag.ammo;
        return this.left && this.right;
      case 'pod': {
        const launched = guns.pod.ammo < this.tubes;
        this.tubes = guns.pod.ammo;
        return launched;
      }
      case 'smoke': {
        const fired = guns.smoke.count < this.smoke;
        this.smoke = guns.smoke.count;
        return fired;
      }
      default: return false;
    }
  }
}
