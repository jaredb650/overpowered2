import * as THREE from 'three';
import type { Ctx, LoopHandle, SeatView } from '../core/contracts';
import { clamp, lerp, smoothstep, wrapAngle } from '../core/math';
import { HANDS } from '../weapons/viewmodels/poses';
import { EDGE, LIP, RAIL } from './models/hatch';
import type { StandIn } from './cockpit';

const up = new THREE.Vector3(0, 1, 0);
const at = new THREE.Vector3(), delta = new THREE.Vector3(), prev = new THREE.Vector3();
const palm = new THREE.Vector3(), fingers = new THREE.Vector3(), hand = new THREE.Vector3();
const inv = new THREE.Quaternion(), rotation = new THREE.Euler();

/** Shared by the actual vehicle, the co-op puppet and the PvP replica. */
export class HatchDrive {
  private age = 0;
  private duration = 0;
  private from = 0;
  private servo?: LoopHandle | null;
  private lamp?: number;
  private readonly lampPosition = new THREE.Vector3();
  open = false;

  constructor(private readonly ctx: Ctx, readonly body: StandIn) {}

  reset(): void {
    this.servo?.stop(0.04);
    this.servo = null;
    this.extinguish();
    this.open = false;
    this.duration = 0;
    this.body.hatch.pose(0);
  }

  private extinguish(): void {
    if (this.lamp !== undefined) this.ctx.render.lights.removeFixture?.(this.lamp);
    this.lamp = undefined;
  }

  move(open: boolean, burst = false): void {
    if (this.open === open) return;
    this.open = open;
    this.age = 0;
    this.duration = open ? (burst ? 0.6 : 0.7) : 0.23;
    this.from = this.body.hatch.progress;
    const { audio, fx } = this.ctx;
    this.body.torso.getWorldPosition(at);
    if (open) {
      audio.play('frame_latch', { position: at, pitch: burst ? 1.18 : 0.88 });
      audio.play('frame_vent', { position: at, volume: burst ? 1 : 0.56 });
      for (const s of [-1, 1]) {
        this.body.torso.localToWorld(at.set(s * 0.8, 2.13, 2.64));
        fx.smoke(at, '#d2e8f4', burst ? 0.63 : 0.52, 0.42);
        if (burst) fx.sparks(at, up, 5, '#ffb45c');
      }
    }
    this.servo?.stop(0.04);
    this.servo = audio.startLoop('frame_servo_loop', { position: at, pitch: open ? 0.82 : 1.22, volume: 0.28 });
    this.tick(0);
  }

  /** If E was pressed the instant the pad lit, finish deploying the step
   * before the fingers land. Keep the same plate order. */
  readyStep(): void {
    if (!this.duration || !this.open) return;
    const t = this.age / this.duration;
    this.duration = Math.min(this.duration, 0.41 / (1 - t));
    this.age = t * this.duration;
  }

  tick(dt: number): void {
    if (this.lamp !== undefined) {
      this.body.torso.localToWorld(this.lampPosition.set(0, 1.24, 2.76));
      this.ctx.render.lights.setFixtureIntensity?.(this.lamp, 2.9 * smoothstep(0.23, 0.76, this.body.hatch.progress), this.lampPosition);
    }
    if (!this.duration) return;
    this.age += dt;
    const t = clamp(this.age / this.duration);
    const kick = this.duration === 0.6;
    const travel = kick ? 0.064 + t * 0.936 : t;
    this.body.hatch.pose(this.open ? lerp(this.from, 1, travel) : this.from * (1 - t));
    if (this.open && t >= 0.31 && t - dt / this.duration < 0.31) {
      this.body.torso.localToWorld(this.lampPosition.set(0, 1.24, 2.76));
      if (this.lamp === undefined) this.lamp = this.ctx.render.lights?.addFixture?.({
        position: this.lampPosition, color: 0xffb251, intensity: 0.4, radius: 1.9,
      });
    }
    if (!this.open && t >= 0.63 && t - dt / this.duration < 0.63) {
      this.ctx.audio.play('frame_lock', { volume: 0.56, pitch: 0.8 });
    }
    if (t >= 1) {
      this.duration = 0;
      if (!this.open) this.extinguish();
      this.servo?.stop(0.07);
      this.servo = null;
      this.body.torso.localToWorld(at.set(0, 1, 2.64));
      this.ctx.audio.play(this.open ? 'frame_land' : 'frame_latch', { position: at, volume: this.open ? 0.24 : 0.9 });
    }
  }
}

/** The approach goes round the hull in the horizontal plane. The pull and duck
 * follow the actual tilted torso, including the much lower mission kneel. */
export class Boarding {
  private readonly view: SeatView = { position: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, shake: 0.1 };
  private readonly start = new THREE.Vector3();
  private readonly origin = new THREE.Vector3();
  private readonly back = new THREE.Vector3();
  // The shadow of the four seals closes across the view after the pilot
  // has passed the step. The ignition pane takes over at full occlusion.
  private readonly closure = { value: 0 };
  private readonly shade = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: { closure: this.closure },
    vertexShader: `varying vec2 screen;
      void main() { screen = position.xy; gl_Position = vec4(screen, 0., 1.); }`,
    fragmentShader: `varying vec2 screen;
      uniform float closure;
      void main() {
        vec2 p = abs(screen);
        float edge = max(p.y + p.x * .16, p.x * .4);
        float aperture = 1.18 - 1.3 * closure;
        float shadow = smoothstep(aperture - .15, aperture, edge);
        gl_FragColor = vec4(0., 0., 0., max(shadow, closure * .65));
      }`,
  }));
  private age = 0;
  private angle = 0;
  private yaw = 0;
  private pitch = 0;
  private facing = 0;
  private radius = 0;
  private approach = 0;
  private short = false;
  private hands = false;
  active = false;

  constructor(private readonly ctx: Ctx) {
    this.shade.position.z = -0.08;
    this.shade.renderOrder = 10000;
    this.shade.frustumCulled = false;
  }

  begin(drive: HatchDrive, yaw: number): void {
    const { player, render, weapons, camera } = this.ctx;
    const torso = drive.body.torso;
    this.age = 0;
    this.active = true;
    this.origin.copy(player.position);
    this.start.copy(render.camera.position);
    this.yaw = render.camera.rotation.y;
    this.pitch = render.camera.rotation.x;
    this.facing = yaw;
    torso.getWorldPosition(this.back);
    delta.subVectors(this.start, this.back);
    this.radius = Math.hypot(delta.x, delta.z);
    this.angle = wrapAngle(Math.atan2(delta.x, delta.z) - yaw);
    this.approach = 0.2 + Math.abs(this.angle) * 0.045;
    this.short = !this.clear(torso);
    if (this.short) {
      this.angle -= Math.sign(this.angle) * 2 * Math.PI;
      this.short = Math.abs(this.angle) > 4.3 || !this.clear(torso);
    }
    player.park(this.origin, true);
    player.boardingFrame = true;
    weapons.setHolstered(true);
    this.view.position.copy(this.start);
    this.view.yaw = this.yaw;
    this.view.pitch = this.pitch;
    this.view.roll = 0;
    camera.setSeat(this.view);
    this.shade.visible = false;
    this.closure.value = 0;
    render.viewScene.add(this.shade);
    drive.move(true);
    drive.readyStep();
  }

  private clear(torso: THREE.Group): boolean {
    prev.copy(this.start);
    for (let i = 1; i <= 56; ++i) {
      this.path(torso, (this.approach + 0.9) * i / 56, at);
      if (this.ctx.physics.sweepCapsule(prev, 0.165, 0.01, delta.subVectors(at, prev))) return false;
      prev.copy(at);
    }
    return true;
  }

  private path(torso: THREE.Group, age: number, out: THREE.Vector3): void {
    const t = age - this.approach;
    const reach = smoothstep(0, 0.21, t), pull = smoothstep(0.29, 0.59, t), duck = smoothstep(0.5, 0.775, t);
    const dip = Math.sin(Math.PI * smoothstep(0.19, 0.37, t));
    torso.localToWorld(out.set(-0.085 * pull + 0.14 * duck, LIP - 0.6 + 0.53 * reach - 0.094 * dip + 0.98 * pull - 0.16 * duck,
      EDGE + 1.12 - 0.47 * reach - 0.35 * pull - 1.34 * duck));
    if (t >= 0) return;
    const u = smoothstep(0, this.approach, age);
    const a = this.facing + this.angle * (1 - u);
    const r = lerp(this.radius, Math.hypot(out.x - this.back.x, out.z - this.back.z), u)
      + Math.min(1, Math.abs(this.angle)) * Math.sin(Math.PI * u) * 0.94;
    out.set(this.back.x + Math.sin(a) * r, lerp(this.start.y, out.y, u), this.back.z + Math.cos(a) * r);
  }

  /** Returns true only on the frame the seat can take over. */
  tick(dt: number, drive: HatchDrive): boolean {
    const { player, audio } = this.ctx;
    this.age += dt;
    const t = this.age - this.approach;
    const v = this.view;
    const torso = drive.body.torso;
    const u = smoothstep(0, this.approach, this.age);
    if (this.short) {
      v.pitch = this.pitch - 0.23 * smoothstep(0, 0.38, this.age);
    } else {
      this.path(torso, this.age, v.position);
      const pull = smoothstep(0.26, 0.61, t), duck = smoothstep(0.55, 0.88, t);
      v.yaw = this.facing + wrapAngle(this.yaw - this.facing - this.angle) * (1 - smoothstep(0, 0.16, this.age))
        + this.angle * (1 - u) + 0.31 * Math.sin(Math.PI * duck);
      v.pitch = lerp(this.pitch, 0.56, u) - 0.29 * smoothstep(0, 0.21, t) - 0.49 * pull + 0.16 * duck;
      v.roll = 0.089 * Math.sin(Math.PI * pull) - 0.068 * Math.sin(Math.PI * duck);
      at.copy(v.position).y -= 1.6 - 0.38 * duck;
      player.carry(at);
      player.yaw = v.yaw;
      if (t >= 0) this.grip(torso, t);
      if (t >= 0.215 && t - dt < 0.215) audio.play('frame_latch', { pitch: 1.3, volume: 0.46 });
      if (t >= 0.53 && t - dt < 0.53) audio.play('frame_land', { pitch: 1.3, volume: 0.34 });
    }
    const close = this.short ? this.age - 0.21 : t - 0.67;
    if (close >= 0) drive.move(false);
    this.shade.visible = close > 0;
    this.closure.value = smoothstep(0, 0.205, close);
    if (close < 0.24) return false;
    this.release(false);
    return true;
  }

  private grip(torso: THREE.Group, t: number): void {
    const h = this.ctx.viewmodel.execHands;
    if (!h || typeof h.R?.shown !== 'boolean') return;
    if (!this.hands) { h.own(true); this.hands = true; }
    const v = this.view;
    inv.setFromEuler(rotation.set(v.pitch, v.yaw, v.roll, 'YXZ')).invert();
    const scale = Math.tan(this.ctx.render.viewCamera.fov * Math.PI / 360) / Math.tan(this.ctx.render.camera.fov * Math.PI / 360);
    for (let s = -1; s <= 1; s += 2) {
      const target = s < 0 ? h.L : h.R;
      const reach = smoothstep(s < 0 ? 0 : 0.03, s < 0 ? 0.194 : 0.226, t);
      const rail = s > 0 ? smoothstep(0.39, 0.588, t) : 0;
      const release = s > 0 ? smoothstep(0.61, 0.72, t) : smoothstep(0.41, 0.55, t);
      target.shown = release < 1;
      if (!target.shown) continue;
      torso.localToWorld(hand.set(s * (0.32 + 0.217 * rail), LIP + 0.027 + 0.87 * rail, EDGE + 0.016 - (EDGE - RAIL) * rail));
      hand.sub(v.position).applyQuaternion(inv);
      // Match the two projections, keeping the wrist within the arm solver's reach.
      hand.x *= scale;
      hand.y *= scale;
      hand.multiplyScalar(0.462 / Math.max(0.23, -hand.z));
      hand.lerp(at.set(s * 0.26, -0.43, -0.31), 1 - reach + release);
      hand.y += 0.055 * Math.sin(Math.PI * reach) + 0.15 * Math.sin(Math.PI * rail);
      palm.set(-0.2 * rail, -1 + rail, -0.28 - 0.72 * rail).normalize();
      fingers.set(-s * (0.08 + rail), 0.28 * (1 - rail), -1 + rail).normalize();
      h.setHand(s < 0 ? 'L' : 'R', hand, palm, fingers);
      const curl = smoothstep(0.74, 1, reach) * (1 - Math.sin(Math.PI * rail)) * (0.82 + 0.17 * rail);
      for (let i = 0; i < target.pose.length; ++i) target.pose[i] = lerp(HANDS.open[i]!, HANDS.foregrip[i]!, curl);
    }
    h.solve(this.ctx.time.playerElapsed);
  }

  release(cancel = true): void {
    if (!this.active) return;
    this.active = false;
    const { camera, player, weapons, viewmodel } = this.ctx;
    player.boardingFrame = false;
    this.shade.removeFromParent();
    if (this.hands) viewmodel.execHands?.own(false);
    this.hands = false;
    camera.setSeat(null);
    if (cancel) {
      if (player.parked) {
        player.unpark(0);
        player.teleport(this.origin, this.yaw);
      }
      weapons.setHolstered(false);
    }
  }
}
