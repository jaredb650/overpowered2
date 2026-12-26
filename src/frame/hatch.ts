import * as THREE from 'three';
import type { Ctx, LoopHandle, SeatView } from '../core/contracts';
import { clamp, lerp, smoothstep, wrapAngle } from '../core/math';
import { HANDS } from '../weapons/viewmodels/poses';
import { GATE, SEATED } from './models/cabin';
import { EDGE, LIP, RAIL } from './models/hatch';
import type { StandIn } from './cockpit';

const up = new THREE.Vector3(0, 1, 0);
const at = new THREE.Vector3(), delta = new THREE.Vector3(), prev = new THREE.Vector3();
const palm = new THREE.Vector3(), fingers = new THREE.Vector3(), hand = new THREE.Vector3();
const inv = new THREE.Quaternion(), rotation = new THREE.Euler();

/** Seconds after a pilot has taken over that the vents blow clear. */
const BREATH = 0.9;

/** Shared by the actual vehicle, the co-op puppet and the PvP replica. */
export class HatchDrive {
  private age = 0;
  private duration = 0;
  private from = 0;
  private servo?: LoopHandle | null;
  private lamp?: number;
  private awake = Infinity;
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

  /** The reactor's first breath, for everybody who can see the machine wake. */
  private exhale(): void {
    for (const s of [-1, 1]) {
      this.body.torso.localToWorld(at.set(s * 1.2, 0.5, 2.1));
      this.ctx.fx.smoke(at, '#c9d6dd', 0.8, 0.7);
      this.ctx.fx.sparks(at, up, 4, '#ffb45c');
    }
    this.ctx.audio.play('frame_vent', { position: at, pitch: 0.8, volume: 0.5 });
  }

  tick(dt: number): void {
    const { awake } = this.body;
    if (awake >= BREATH && this.awake < BREATH) this.exhale();
    this.awake = awake;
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

/** Seconds after the approach: when the hatch is told to shut behind the pilot, and when the seat takes over. The Open
 * Frame has a reactor behind its seat and no way past it, so its climb ends in the gate. */
const CAB = { shut: 0.9, done: 1.18 }, OPEN = { shut: 0.67, done: 0.91 };

/** The same moments of somebody else's climb, from the rear: what a PvP screen shows of it. */
export const REMOTE_CLIMB = { shut: 0.2 + CAB.shut, done: 0.2 + CAB.done };

/** The approach goes round the hull in the horizontal plane. The pull, the step over the sill and the turn into the seat
 * follow the actual tilted torso, including the much lower mission kneel. */
export class Boarding {
  private readonly view: SeatView = { position: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, shake: 0.1 };
  private readonly start = new THREE.Vector3();
  private readonly origin = new THREE.Vector3();
  private readonly back = new THREE.Vector3();
  // The last of the light goes with the hatch. The ignition pane takes over at full occlusion.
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
  private body?: StandIn;
  private when = CAB;
  /** The eye's own depth in the torso. */
  private depth = 0;
  active = false;

  constructor(private readonly ctx: Ctx) {
    this.shade.position.z = -0.08;
    this.shade.renderOrder = 10000;
    this.shade.frustumCulled = false;
  }

  begin(drive: HatchDrive, yaw: number): void {
    const { player, render, weapons, camera } = this.ctx;
    const torso = drive.body.torso;
    this.body = drive.body;
    this.when = drive.body.hatch.gate ? OPEN : CAB;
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
    // Past the sill the way leads through the machine itself.
    const end = this.approach + (this.when === CAB ? 0.74 : 0.9);
    prev.copy(this.start);
    for (let i = 1; i <= 56; ++i) {
      this.path(torso, end * i / 56, at);
      if (this.ctx.physics.sweepCapsule(prev, 0.165, 0.01, delta.subVectors(at, prev))) return false;
      prev.copy(at);
    }
    return true;
  }

  private path(torso: THREE.Group, age: number, out: THREE.Vector3): void {
    const t = age - this.approach;
    const reach = smoothstep(0, 0.21, t), pull = smoothstep(0.29, 0.59, t);
    const dip = Math.sin(Math.PI * smoothstep(0.19, 0.37, t));
    out.set(-0.085 * pull, LIP - 0.6 + 0.53 * reach - 0.094 * dip + 0.98 * pull, EDGE + 1.12 - 0.47 * reach - 0.35 * pull);
    if (this.when === OPEN) {
      const duck = smoothstep(0.5, 0.775, t);
      out.x += 0.14 * duck;
      out.y -= 0.16 * duck;
      out.z -= 1.34 * duck;
    } else {
      // Under the lintel, past the right of the chair, and down into it as it swings home.
      const step = smoothstep(0.42, 1.1, t), aside = smoothstep(0.58, 0.86, t) * (1 - smoothstep(0.96, 1.14, t));
      out.lerp(SEATED, step);
      out.x += 0.42 * aside;
      out.y += 0.1 * aside - 0.05 * Math.sin(Math.PI * smoothstep(1.0, this.when.done, t));
    }
    this.depth = out.z;
    torso.localToWorld(out);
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
      const cab = this.when === CAB, cabin = drive.body.hatch.cabin;
      const pull = smoothstep(0.26, 0.61, t), duck = smoothstep(0.55, 0.88, t);
      const glance = cab ? smoothstep(0.5, 1.06, t) : duck;
      v.yaw = this.facing + wrapAngle(this.yaw - this.facing - this.angle) * (1 - smoothstep(0, 0.16, this.age))
        + this.angle * (1 - u) + 0.31 * Math.sin(Math.PI * glance);
      v.pitch = lerp(this.pitch, 0.56, u) - 0.29 * smoothstep(0, 0.21, t) - 0.49 * pull
        + (cab ? (torso.rotation.x + 0.22) * smoothstep(0.7, 1.08, t) : 0.16 * duck);
      v.roll = 0.089 * Math.sin(Math.PI * pull) - 0.068 * Math.sin(Math.PI * glance);
      at.copy(v.position).y -= 1.6 - 0.38 * duck;
      player.carry(at);
      player.yaw = v.yaw;
      if (t >= 0) this.grip(torso, t);
      if (cab) {
        drive.body.enterCabin(this.depth < GATE + 0.14);
        cabin.sit(clamp((t - 0.96) / 0.17));
      }
      if (t >= 0.215 && t - dt < 0.215) audio.play('frame_latch', { pitch: 1.3, volume: 0.46 });
      if (t >= 0.53 && t - dt < 0.53) audio.play('frame_land', { pitch: 1.3, volume: 0.34 });
    }
    const now = this.short ? this.age : t, when = this.short ? { shut: 0.21, done: 0.45 } : this.when;
    if (now >= when.shut) drive.move(false);
    const dark = smoothstep(when.done - (this.short || when === OPEN ? 0.24 : 0.14), when.done - 0.03, now);
    this.shade.visible = dark > 0;
    this.closure.value = dark;
    if (now < when.done) return false;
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
    this.body?.enterCabin(false);
    this.body?.hatch.cabin.sit(0);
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
