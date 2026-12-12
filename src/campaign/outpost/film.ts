/** Silent cast for the Outpost films. No vehicle AI, combat bodies or gameplay events. */
import * as THREE from 'three';
import type { Character } from '../../characters/Character';
import type { CharacterInstance, Ctx, EmitterHandle } from '../../core/contracts';
import { smoothstep } from '../../core/math';
import { Airframe, EngineSound } from '../../progression/callins/airframe';
import { DOOR } from '../../progression/callins/heliData';
import { ModelMaterials } from '../../progression/modelkit';
import { Smoker } from '../../ui/backdrop/smoker';
import { Gun, M134 } from '../../vehicles/guns';
import { UTILITY_AIRFRAME } from '../../vehicles/utilityModel';
import type { Shot } from '../types';

// The camera has its own rail. Fly the hull along the tangent of its arc so it banks across the frame.
const flights = {
  inbound: new THREE.QuadraticBezierCurve3(new THREE.Vector3(-109, 49, 194), new THREE.Vector3(-85, 41, 144), new THREE.Vector3(-39, 32, 92)),
  boarding: new THREE.QuadraticBezierCurve3(new THREE.Vector3(72, 32, 97), new THREE.Vector3(39, 32, 82.5), new THREE.Vector3(6, 32, 68)),
  leaving: new THREE.QuadraticBezierCurve3(new THREE.Vector3(-47, 14, 58), new THREE.Vector3(4, 22, 80), new THREE.Vector3(62, 32, 116)),
};
const RUN_SPEED = 4.8;
const _pos = new THREE.Vector3();
const _nose = new THREE.Vector3();
const _pivot = new THREE.Vector3();

export class OutpostFilm {
  private readonly materials: ModelMaterials;
  private readonly heli: Airframe<'door'>;
  private readonly gun: Gun;
  private passenger: Smoker | null = null;
  private readonly sway = new THREE.Vector2();
  private lamp?: number;
  private engine: EngineSound | null = null;
  private fire: EmitterHandle | null = null;
  private readonly squad: CharacterInstance[] = [];

  constructor(private readonly ctx: Ctx) {
    this.materials = new ModelMaterials(ctx);
    // A little sky fill keeps the hull readable above the map's light volume.
    this.materials.solid.emissive.set('#202a34');
    this.heli = new Airframe(this.materials, ctx.render.scene, UTILITY_AIRFRAME);
    this.gun = new Gun(this.materials, ctx.render.scene, M134);
  }

  cut(action: Shot['outpost']): void {
    this.clear();
    const { ctx, heli } = this;
    if (action === 'scramble') {
      if (!ctx.characters.has?.('trooper')) return;
      for (let i = 0; i < 5; i++) {
        const man = ctx.characters.spawn('trooper');
        ctx.render.scene.add(man.root);
        man.anim.setLocomotion({ speed: RUN_SPEED, moveX: 0, moveZ: 1, aimPitch: 0.1, aimYaw: 0, grounded: true });
        this.squad.push(man);
      }
    } else if (action === 'crash') {
      heli.root.visible = true;
      heli.root.position.set(-32, -1.6, 86);
      heli.root.rotation.set(0.12, -1.29, -0.93, 'YXZ');
      heli.setRotor(0, false);
      heli.setRotor(1, false);
      this.fire = ctx.fx.attachEmitter(heli.root, 'burning', _pos.set(0, 1.6, -2));
      ctx.fx.embers(_pos.set(-30, 0, 87), 24, 2);
      ctx.fx.smoke(_pos, 0x54453e, 2, 2.2);
      ctx.render.lights.flash(_pos, 0xff6422, 45, 10, 2);
    } else if (action && action in flights) {
      heli.setRotor(0, true);
      heli.setRotor(1, true);
      this.engine = new EngineSound(ctx, DOOR.engine);
      this.engine.start(0.3);
    }
  }

  /** Late joiners can enter this shot while the contractor model is still loading. */
  private board(): void {
    const { ctx } = this;
    if (!ctx.characters.has?.('contractor')) return;
    const body = ctx.characters.spawn('contractor') as Character;
    this.passenger = new Smoker(body, null);
    this.heli.root.add(body.root);
    ctx.render.scene.add(this.passenger.cigar);
    this.lamp = ctx.render.lights.addFixture?.({ position: new THREE.Vector3(), color: 0xff7658, intensity: 14, radius: 4 });
  }

  frame(shot: Shot, u: number, eye: THREE.Vector3, dt: number): void {
    const { outpost } = shot;
    for (let i = 0; i < this.squad.length; i++) {
      const man = this.squad[i]!;
      // Stagger two files coming through the open gate. The camera backs away between them.
      man.root.position.set((i % 2 ? -1 : 1) * (1.2 + i * 0.42), 0, 8 + RUN_SPEED * shot.seconds * u - 1.6 * i);
      man.anim.update(dt, 0);
    }
    if (outpost !== 'inbound' && outpost !== 'boarding' && outpost !== 'leaving') return;
    const path = flights[outpost];
    path.getPoint(u, _pos);
    path.getTangent(u, _nose);
    const roll = (outpost === 'inbound' ? 0.24 : -0.16) * Math.sin(Math.PI * u);
    this.heli.fly(_pos, _nose, roll);
    this.heli.update(dt);
    if (outpost === 'boarding' && !this.passenger) this.board();
    if (this.passenger) {
      this.heli.root.updateMatrixWorld(true);
      const look = smoothstep(0.48, 0.78, u);
      this.passenger.update({ hand: 0, draw: 0, ember: 0.4, exhale: 0, look, shift: look }, u * shot.seconds, this.sway.set(roll, 0));
      if (this.lamp !== undefined) {
        _pivot.set(1.88, 0.64, 0.61).applyMatrix4(this.heli.root.matrixWorld);
        this.ctx.render.lights.setFixtureIntensity?.(this.lamp, 14, _pivot);
      }
    }
    this.heli.mount('door', _pivot);
    const yaw = Math.atan2(-_nose.x, -_nose.z) + Math.PI / 2;
    this.gun.snap(yaw, -0.36);
    this.gun.point(_pivot, yaw, -0.36, dt);
    const gain = outpost === 'leaving' ? 0.4 * (1 - smoothstep(0.2, 1, u)) : 0.32;
    this.engine?.update(_pos, gain, dt, eye);
  }

  private clear(): void {
    if (this.passenger) {
      this.passenger.cigar.removeFromParent();
      this.passenger.dispose();
      this.passenger.body.release();
      this.passenger = null;
    }
    if (this.lamp !== undefined) this.ctx.render.lights.removeFixture?.(this.lamp);
    this.lamp = undefined;
    this.engine?.stop(0.25);
    this.engine = null;
    this.fire?.stop();
    this.fire = null;
    this.heli.hide();
    this.gun.hide();
    for (const man of this.squad) man.release();
    this.squad.length = 0;
  }

  dispose(): void {
    this.clear();
    this.heli.root.removeFromParent();
    this.heli.root.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    this.gun.dispose();
    this.materials.glow.dispose();
    this.materials.solid.dispose();
    this.materials.nearby.dispose();
  }
}
