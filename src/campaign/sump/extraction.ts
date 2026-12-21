/** Kettle extraction. The Packmule loads through its port (+X) door, so it holds nose west. */
import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { TiamatModel } from '../../allies/tiamat/model';
import type { TiamatExfilWaveState } from './tiamatSector';
import type { Ctx } from '../../core/contracts';
import { clamp, lerp, smoothstep } from '../../core/math';
import { Airframe, EngineSound } from '../../progression/callins/airframe';
import { DOOR } from '../../progression/callins/heliData';
import { ModelBuilder, ModelMaterials } from '../../progression/modelkit';
import { pipe } from '../../vehicles/aero';
import { UTILITY_AIRFRAME } from '../../vehicles/utilityModel';
import { BORE, EXFIL_PATH, SUMP_KETTLE_PLACES } from '../../world/map/sumpKettle/plan';

const HOLD = EXFIL_PATH[EXFIL_PATH.length - 1]!;
const COLLAR = EXFIL_PATH[EXFIL_PATH.length - 2]!;
const SILL = SUMP_KETTLE_PLACES.exfilRampSill.at;
const HINGE = 1.33;
const FLOOR = HOLD[1] - 1;
const REACH = SILL[2] - HOLD[2] - HINGE;
const DROP = FLOOR - SILL[1];
const PITCH = Math.atan2(DROP, REACH);
const LENGTH = Math.hypot(REACH, DROP);
const HALF = 1.55;
const THICKNESS = 0.16;

/** The broad map zone includes open air under the ship. Allow a boot on the edge and capsule skin on the incline. */
export function onExtractionRamp(feet: THREE.Vector3): boolean {
  if (Math.abs(feet.x - SILL[0]) > HALF + 0.18 || feet.z > SILL[2] + 0.25 || feet.z < HOLD[2] - 1) return false;
  const floor = SILL[1] + DROP * clamp((SILL[2] - feet.z) / REACH);
  return feet.y >= floor - 0.18 && feet.y <= floor + 0.36;
}

function buildRamp(materials: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  // Local +Z points downhill. The hinge stays put as the deck telescopes out of the belly.
  const outline = new THREE.Shape();
  outline.moveTo(-HALF, 0);
  outline.lineTo(HALF, 0);
  outline.lineTo(HALF, LENGTH - 0.2);
  outline.lineTo(HALF - 0.2, LENGTH);
  outline.lineTo(0.2 - HALF, LENGTH);
  outline.lineTo(-HALF, LENGTH - 0.2);
  outline.closePath();
  b.solid(new THREE.ExtrudeGeometry(outline, {
    depth: THICKNESS - 0.04, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1,
  }), '#435362', { at: [0, -0.02, 0], rot: [Math.PI / 2, 0, 0] });
  for (let i = 1; i < 19; i++) {
    b.box(2.6, 0.022, 0.054, '#222d38', { at: [0, 0.01, i * LENGTH / 19] });
  }
  for (const side of [-1, 1]) {
    const x = side * (HALF - 0.09);
    b.box(0.18, 0.24, LENGTH - 0.24, '#202b34', { at: [x, -0.036, LENGTH / 2 - 0.12] });
    b.glow(new THREE.BoxGeometry(0.05, 0.02, LENGTH - 0.36), '#6bffdc', 2.3, { at: [x, 0.09, LENGTH / 2 - 0.12] });
    b.solid(pipe([[x, 0, 0], [x, 0.94, 0.32], [x, 0.87, 1.13], [x, 0.04, 2.5]], 0.052), '#f5b24a');
    for (const z of [1.45, 2.95, 4.45]) {
      b.glow(new THREE.BoxGeometry(0.81, 0.015, 0.115), '#8dffe6', 1.5,
        { at: [side * 0.34, 0.03, z], rot: [0, -side * 0.52, 0] });
    }
  }
  b.glow(new THREE.BoxGeometry(2.6, 0.065, 0.07), '#ffc156', 2.5, { at: [0, -0.035, LENGTH] });
  const ramp = materials.group(b, materials.nearby);
  ramp.name = 'Packmule ramp';
  ramp.position.set(HINGE, -1, 0);
  ramp.rotation.set(PITCH, Math.PI / 2, 0, 'YXZ');
  return ramp;
}

/** A single translucent shaft, fading to zero before the floor. The actual spill uses the game's light pool. */
function searchlight() {
  const geo = new THREE.CylinderGeometry(0.16, 3.1, 16, 20, 8, true).translate(0, -8, 0);
  const pos = geo.getAttribute('position');
  const colors = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  for (let i = 0; i < pos.count; i++) {
    const v = (1 + pos.getY(i) / 16) ** 3;
    colors.setXYZ(i, v * 0.52, v * 0.81, v);
  }
  geo.setAttribute('color', colors);
  const cone = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.21, blending: THREE.AdditiveBlending,
    depthWrite: false, toneMapped: false, fog: false,
  }));
  cone.position.set(0, -1.14, 3.6);
  return cone;
}

export class SumpExtraction {
  private farewell?: TiamatModel;
  private rimLight?: number;
  private readonly ship?: Airframe<'door'>;
  private readonly materials?: ModelMaterials;
  private readonly ramp?: THREE.Group;
  private readonly beam?: ReturnType<typeof searchlight>;
  private readonly engine?: EngineSound;
  private readonly lamp?: number;
  private readonly cabin?: number;
  private readonly deck: RAPIER.Collider[] = [];
  private readonly point = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private clock = 0;
  private wash = 0;
  private escape = 0;
  private disposed = false;

  constructor(private readonly ctx: Ctx) {
    const render = ctx.render;
    if (render?.scene?.isScene !== true || typeof render.materials?.patch !== 'function') return;
    const materials = this.materials = new ModelMaterials(ctx);
    const ship = this.ship = new Airframe(materials, render.scene, {
      ...UTILITY_AIRFRAME,
      build(b) {
        UTILITY_AIRFRAME.build(b);
        b.cyl(0.22, 0.18, 0.23, 12, '#292f36', { at: [0, -1.02, 3.6] });
        b.glow(new THREE.CircleGeometry(0.16, 16), '#cdfaff', 6, { at: [0, -1.14, 3.6], rot: [Math.PI / 2, 0, 0] });
        for (const z of [-1.44, 1.75]) {
          b.glow(new THREE.BoxGeometry(0.06, 1.57, 0.055), '#ffbd49', 3.5, { at: [1.41, -0.08, z] });
        }
      },
    });
    this.ramp = buildRamp(materials);
    this.beam = searchlight();
    ship.root.add(this.ramp, this.beam);
    this.lamp = render.lights?.addFixture?.({ position: this.point, intensity: 0, color: '#b4e6ff', radius: 13 });
    this.cabin = render.lights?.addFixture?.({ position: this.point, intensity: 0, color: '#ffad56', radius: 6 });
    if (ctx.audio?.has?.('heli_rotor_loop') && typeof ctx.audio.startLoop === 'function' && ctx.player?.eye) {
      this.engine = new EngineSound(ctx, { ...DOOR.engine, near: 20, far: 130 });
      this.engine.start(0.7);
    }
  }

  private setDeck(ready: boolean): void {
    const physics = this.ctx.physics;
    if (ready === (this.deck.length > 0) || !physics?.addStaticBox) return;
    if (!ready) {
      for (const c of this.deck) if (c?.isValid?.()) physics.world.removeCollider(c, true);
      this.deck.length = 0;
      return;
    }
    const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), PITCH);
    const center = new THREE.Vector3(0, -THICKNESS / 2, LENGTH / 2).applyQuaternion(rotation);
    center.add(this.point.set(HOLD[0], FLOOR, HOLD[2] + HINGE));
    this.deck.push(
      physics.addStaticBox(center, new THREE.Vector3(HALF, THICKNESS / 2, LENGTH / 2), rotation, 'metal'),
      physics.addStaticBox(new THREE.Vector3(HOLD[0], FLOOR - 0.07, HOLD[2]), new THREE.Vector3(HALF, 0.07, HINGE), null, 'metal'),
    );
  }

  update(dt: number, position: THREE.Vector3, progress: number, boarded: boolean, wave?: TiamatExfilWaveState | null): void {
    if (this.disposed) return;
    this.clock += dt;
    if (boarded || this.escape > 0) this.escape += dt;
    this.setDeck(progress >= 1 && !boarded && this.escape === 0);
    if (!this.ship || !this.ramp || !this.beam) return;

    const t = this.escape;
    const root = this.ship.root;
    const p = root.position.copy(position);
    // The path is for the centre of the ship. Delay the last sideways move until the 8.2 m
    // rotor clears the collar, then brake to zero vertical speed as the ramp locks level.
    const leg = 1 - (1 - progress) * (EXFIL_PATH.length - 1);
    if (leg > 0 && leg < 1) {
      p.z = lerp(COLLAR[2], HOLD[2], smoothstep(0.32, 1, leg));
      const brake = clamp((leg - 0.62) / 0.38);
      p.y = lerp(p.y, HOLD[1], brake * brake);
    }
    const approach = 1 - smoothstep(0.51, 0.9, progress);
    let yaw = -Math.PI / 2 - 1.2 * approach;
    let roll = 0.065 * Math.sin(this.clock * 1.9) * approach;
    let pitch = 0.045 * approach + 0.008 * Math.sin(this.clock * 2.8);
    if (t > 0) {
      // Follow the two Kettle flyby shots. Pull the tail inside the shaft before crossing the Lid,
      // turn in the climb, then gain forward speed only once clear of the Rim.
      const climb = smoothstep(0, 5.25, t);
      const turn = smoothstep(1.4, 5.1, t);
      // Accelerate into the second camera's pan, then hold 23.65 m/s. Letting it catch up
      // would put the camera inside the rotor disc halfway through the shot.
      const run = Math.max(0, t - 4.25);
      const cruise = Math.max(0, run - 2.15);
      const east = 5.5 * (run * run - cruise * cruise);
      p.y = lerp(HOLD[1], BORE.y1 + 6, climb);
      p.z = lerp(HOLD[2], -2, smoothstep(0, 1.95, t));
      p.x = HOLD[0] + east;
      p.z += 0.18 * east;
      yaw += 2.95 * turn;
      roll += Math.sin(turn * Math.PI) * 0.19 - 0.22 * smoothstep(4.6, 6.5, t);
      pitch += 0.14 * smoothstep(4.7, 6.1, t);
    }
    root.rotation.set(pitch, yaw, roll, 'YXZ');
    root.visible = true;
    this.ship.update(dt);
    // On the surface he is an actor. Don't deploy a second ally or bind AI to the underground navmesh.
    if (wave && this.materials && this.ctx.characters && t > 0 && t < 17) {
      if (!this.farewell) {
        this.farewell = new TiamatModel(this.materials, this.ctx);
        this.ctx.render.scene.add(this.farewell.root);
        this.rimLight = this.ctx.render.lights.addFixture?.({
          position: wave.position.clone().add(this.point.set(3, 4, 2)), color: 0xffbf91, intensity: 105, radius: 10,
        });
      }
      wave.setTalking(t > 8 && t < 18);
      wave.applyToModel(this.farewell, dt, p);
    } else if (wave) wave.update(dt, p);
    const extension = smoothstep(0.69, 0.96, progress) * (1 - smoothstep(0.12, 1.05, t));
    this.ramp.visible = extension > 0;
    this.ramp.scale.z = Math.max(0.001, extension);

    const lights = this.ctx.render.lights;
    this.beam.rotation.z = 0.31 + 0.16 * Math.sin(this.clock * 1.5);
    if (this.lamp !== undefined) {
      this.point.set(0, -4, 0).applyQuaternion(this.beam.quaternion).add(this.beam.position).applyQuaternion(root.quaternion).add(p);
      lights.setFixtureIntensity?.(this.lamp, 105, this.point);
    }
    if (this.cabin !== undefined) {
      this.ship.mount('door', this.point);
      lights.setFixtureIntensity?.(this.cabin, 13, this.point);
    }
    this.engine?.update(p, 0.47, dt, this.ctx.render.camera?.position, 0.93 + 0.14 * smoothstep(0, 0.8, t));

    // Keep successive gusts moving out around the floor. One emission per tick even after a hitch.
    this.wash -= dt;
    if (this.wash <= 0 && p.y < 25) {
      this.wash = 0.1;
      const a = this.clock * 15;
      this.direction.set(Math.cos(a), 0.13, Math.sin(a));
      this.point.set(p.x + 5 * this.direction.x, 0.12, p.z + 5 * this.direction.z);
      this.ctx.fx?.dust?.(this.point, this.direction, 2.4 * (1 - smoothstep(17, 25, p.y)));
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.setDeck(false);
    this.engine?.stop(0.35);
    const lights = this.ctx.render?.lights;
    if (this.lamp !== undefined) lights.removeFixture?.(this.lamp);
    if (this.cabin !== undefined) lights.removeFixture?.(this.cabin);
    if (this.rimLight !== undefined) lights.removeFixture?.(this.rimLight);
    this.farewell?.root.removeFromParent();
    this.farewell?.dispose();
    this.ship?.capture().release();
    // The translucent rotor disc material belongs to Airframe and is shared by all aircraft.
    this.materials?.solid.dispose();
    this.materials?.glow.dispose();
    this.materials?.nearby.dispose();
    this.beam?.material.dispose();
  }
}
