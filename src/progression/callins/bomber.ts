/**
 * The airstrike's aircraft: the Lancer the player can fly (vehicles/drive/models.ts), wheels up, on one straight pass.
 * It comes in from ahead of the player with its wings spread and its belly doors swinging open, crosses the mark level
 * while the bombs leave it, then sweeps its wings, lights its burners and climbs away.
 */
import * as THREE from 'three';
import { CG, type EmitterHandle, type LoopHandle } from '../../core/contracts';
import { clamp, smoothstep } from '../../core/math';
import { buildVehicleModel, type VehicleModelRig } from '../../vehicles/drive/models';
import { AIRSTRIKE } from '../data';
import { GroundProbe } from './ground';
import type { StrikeKit } from './shared';

const B = AIRSTRIKE.bomber;
/** The model stands on its wheels at its origin: this is its belly above that, where the bombs hang. */
const BELLY = 1;
/** The three bays, metres ahead of the model's origin, front first. */
const BAYS = [4.9, 2.3, -0.3] as const;
const DOORS_OPEN = 1.48;
const WING_SWEEP = 0.78;
const EXHAUSTS: readonly (readonly [number, number, number])[] = [[-2.65, 1.8, -12], [2.65, 1.8, -12]];

const _look = new THREE.Vector3();

/** The level of the map's roofs under the run, for the height the aircraft holds. Read once, as the strike is called. */
function clearOf(probe: GroundProbe, over: THREE.Vector3, heading: THREE.Vector3): number {
  let top = over.y;
  for (let s = -B.look[0]; s <= B.look[1]; s += 16) {
    const h = probe.heightAt(over.x + heading.x * s, over.y + 240, over.z + heading.z * s, 300);
    if (!Number.isNaN(h)) top = Math.max(top, h);
  }
  return clamp(top + B.clear, over.y + B.altitude, over.y + B.ceiling);
}

export class Bomber {
  readonly position = new THREE.Vector3();
  busy = false;
  private readonly rig: VehicleModelRig;
  private readonly over = new THREE.Vector3();
  private readonly run = new THREE.Vector3(1, 0, 0);
  private height = 0;
  private readonly trails: EmitterHandle[] = [];
  private engine: LoopHandle | null = null;
  private burner: LoopHandle | null = null;
  private felt = false;

  constructor(private readonly kit: StrikeKit) {
    this.rig = buildVehicleModel('lancer', kit.materials);
    const { rig } = this;
    if (rig.landingGear) rig.landingGear.visible = false;
    rig.root.visible = false;
    kit.ctx.render.scene.add(rig.root);
  }

  /** Lays out a pass over `point` along `run`. `probe` passes the map's invisible walls. */
  plan(point: THREE.Vector3, run: THREE.Vector3, probe: GroundProbe): void {
    this.busy = true;
    this.felt = false;
    this.over.copy(point);
    this.run.copy(run);
    this.height = clearOf(probe, point, run);
  }

  /** The aircraft at strike time `t`. Level and at one speed for as long as anything leaves it. */
  private at(t: number, out: THREE.Vector3): THREE.Vector3 {
    const early = Math.max(0, B.steadyFrom - t);
    const late = Math.max(0, t - B.awayAt);
    const along = (t - B.overheadAt) * B.speed - early * early * B.brake + late * late * B.burn;
    return out.copy(this.over).addScaledVector(this.run, along).setY(this.height + late * late * B.climb + early * early * 2);
  }

  /** Where a bomb leaves bay `bay` (0 to 2) at strike time `t`, on the left (-1), the right (1) or the middle of the belly. */
  release(t: number, bay: number, side: number, out: THREE.Vector3): THREE.Vector3 {
    this.at(t, out).addScaledVector(this.run, BAYS[bay]!);
    out.x -= this.run.z * side * 0.45;
    out.z += this.run.x * side * 0.45;
    out.y += BELLY;
    return out;
  }

  update(t: number): void {
    const { rig, position } = this;
    const { audio, camera, fx, player } = this.kit.ctx;
    if (t >= B.goneAt) {
      this.leave(1.2);
      return;
    }
    this.at(t, position);
    rig.root.position.copy(position);
    rig.root.lookAt(this.at(t + 0.05, _look));
    const away = smoothstep(B.awayAt, B.awayAt + 1.3, t);
    rig.root.rotateZ(away * B.bank);

    const doors = smoothstep(B.doorsAt, B.doorsAt + 0.8, t) * (1 - smoothstep(B.awayAt, B.awayAt + 1, t));
    for (const door of rig.bombBayDoors ?? []) door.rotation.z = (door.userData.side as number) * doors * DOORS_OPEN;
    if (rig.wingsLeft) rig.wingsLeft.rotation.y = away * WING_SWEEP;
    if (rig.wingsRight) rig.wingsRight.rotation.y = -away * WING_SWEEP;
    for (const glow of rig.boostGlow) {
      glow.visible = true;
      glow.scale.set(1, 1, 0.45 + away * 0.85 + Math.sin(t * 45) * 0.1);
    }

    if (!rig.root.visible) {
      rig.root.visible = true;
      for (const [x, y, z] of EXHAUSTS) this.trails.push(fx.attachEmitter(rig.root, 'smokeTrail', new THREE.Vector3(x, y, z), B.goneAt));
      this.engine = audio.startLoop('jet_engine_loop', { position, volume: 1, pitch: 0.62, doppler: true });
    }
    this.engine?.setPosition(position);
    if (away > 0 && !this.burner) {
      audio.play('veh_afterburner_ignite', { position, volume: 1 });
      this.burner = audio.startLoop('jet_afterburner_loop', { position, volume: 1, pitch: 0.8, doppler: true });
    }
    this.burner?.setPosition(position);
    // 28 metres of aircraft going over: felt once, as it is nearest.
    if (!this.felt && t >= B.steadyFrom) {
      _look.subVectors(player.position, position).setY(0);
      if (_look.dot(this.run) <= 0) {
        this.felt = true;
        camera.addTrauma(0.3 * clamp(1 - _look.length() / 120, 0, 1));
      }
    }
  }

  /** Out of the sky, at the end of its pass or because the strike was cut short. */
  leave(fade = 0.3): void {
    this.rig.root.visible = false;
    for (const trail of this.trails) trail?.stop();
    this.trails.length = 0;
    this.engine?.stop(fade);
    this.burner?.stop(fade);
    this.engine = this.burner = null;
  }
}

/** A player's bombers, built on first use and used again. Two only when one strike is called on top of another. */
const hangars = new WeakMap<StrikeKit, { planes: Bomber[]; sky: GroundProbe }>();

export function bomberFor(kit: StrikeKit): { plane: Bomber; sky: GroundProbe } {
  let hangar = hangars.get(kit);
  if (!hangar) hangars.set(kit, hangar = { planes: [], sky: new GroundProbe(kit.ctx, CG.World | CG.Air) });
  let plane = hangar.planes.find(p => !p.busy);
  if (!plane) hangar.planes.push(plane = new Bomber(kit));
  return { plane, sky: hangar.sky };
}

/** Builds the first one with the map, so calling the strike in does not stall on its model and shaders. */
export function readyBomber(kit: StrikeKit): void {
  bomberFor(kit);
}

