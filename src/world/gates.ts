/**
 * Security gates (docs/notes/world.md, "The security gates"): pairs of glass wings between cabinets. They swing out of the way of
 * anything that walks, dashes or falls towards them, away from it, and swing shut behind it. They never hold anyone: the wings have
 * no part in what bodies collide with, and every game moves its own from the bodies it sees. What breaks is furniture
 * (world/furniture.ts), so that is the host's to say in co-op.
 *
 * Staff pass on a green arrow, and the dead still hold valid passes. A player is a visitor: a red cross and a chirp, until the
 * gates give up on them.
 */
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import type { PropLink } from './breakables';
import type { Furniture } from './furniture';

export interface GateSpec {
  /** The middle of the lane on the floor. A lane runs along z. */
  x: number;
  y: number;
  z: number;
  /** Half the lane's width, and the length of a wing. */
  half: number;
  wing: number;
  /** Each wing's parts, written in a frame whose origin is its hinge. `side` 1: it reaches towards +x. */
  wings: { parts: readonly number[]; side: number }[];
  /** The green arrows on the cabinets. A red cross is behind each. */
  go: readonly number[];
}

export const GateTuning = {
  /** How far the wings turn, and how fast they get there (1/s). */
  open: 1.5, quick: 24,
  /** The closing spring and its damping: through the middle and back, about a second in all. */
  spring: 62, damp: 5.2,
  /** Seconds ahead of a moving body that the wings are out of its way, and the most metres that may be. */
  ahead: 0.12, far: 4,
  /** Seconds a cross shows, seconds between alarms, and the alarms before the gates give up for the run. */
  cross: 1.6, again: 25, alarms: 3,
};

interface Gate { spec: GateSpec; angle: number; speed: number; way: number; cross: number; held: boolean }
const _p = new THREE.Vector3();

export class Gates {
  net: PropLink | null = null;
  readonly gates: Gate[];
  readonly stats = { opened: 0, alarms: 0 };
  private time = 0;
  private quietUntil = 0;
  private second = -1;

  constructor(private readonly ctx: Ctx, specs: readonly GateSpec[], private readonly parts: Furniture) {
    this.gates = specs.map(spec => ({ spec, angle: 0, speed: 0, way: 1, cross: 0, held: false }));
  }

  update(dt: number): void {
    if (!this.gates.length || dt <= 0) return;
    this.time += dt;
    const { player, enemies } = this.ctx;
    for (const g of this.gates) {
      let from = 0, visitor = false;
      if (player?.alive && player.position instanceof THREE.Vector3) visitor = !!(from = this.near(g, player.position, player.velocity));
      if (this.net?.remotes) for (const r of this.net.remotes.values()) {
        const n = r.char.root.visible ? this.near(g, r.char.root.position) : 0;
        if (n) { visitor = true; from ||= n; }
      }
      const alive = enemies?.alive;
      for (let i = 0; !from && alive && i < alive.length; i++) from = this.near(g, alive[i]!.position, alive[i]!.velocity);
      this.swing(g, from, visitor, dt);
    }
    if (this.second >= 0 && this.time >= this.second) { this.second = -1; this.chirp(1.25); }
  }

  /** 0, or which side of the gate a body in its way is on. */
  private near(g: Gate, p: THREE.Vector3, v?: THREE.Vector3): number {
    const s = g.spec, dz = p.z - s.z;
    if (Math.abs(p.x - s.x) > s.half + 0.3 || p.y < s.y - 0.6 || p.y > s.y + 2.2) return 0;
    // One whose speed is not known gets half a metre more.
    const coming = v ? Math.max(0, -Math.sign(dz) * v.z) * GateTuning.ahead : 0.5;
    return Math.abs(dz) < s.wing + 0.3 + Math.min(GateTuning.far, coming) ? Math.sign(dz) || 1 : 0;
  }

  private swing(g: Gate, from: number, visitor: boolean, dt: number): void {
    const moving = g.angle !== 0;
    if (from) {
      if (!g.held) {
        // Still swinging, it goes on the way it is.
        g.way = Math.abs(g.angle) > 0.35 ? Math.sign(g.angle) : -from;
        this.opened(g, visitor);
      }
      g.angle += (g.way * GateTuning.open - g.angle) * (1 - Math.exp(-dt * GateTuning.quick));
      g.speed = 0;
    } else if (g.angle || g.speed) {
      for (let t = dt; t > 0; t -= 1 / 60) {
        const h = Math.min(t, 1 / 60);
        g.speed += (-g.angle * GateTuning.spring - g.speed * GateTuning.damp) * h;
        g.angle += g.speed * h;
      }
      if (Math.abs(g.angle) < 0.004 && Math.abs(g.speed) < 0.03) g.angle = g.speed = 0;
    }
    g.held = from !== 0;
    if (g.held || g.angle || g.speed || moving) for (const w of g.spec.wings) for (const id of w.parts) this.parts.turn(id, -w.side * g.angle);
    if (g.cross && this.time >= g.cross) {
      g.cross = 0;
      for (const id of g.spec.go) this.parts.show(id, true);
    }
  }

  private opened(g: Gate, visitor: boolean): void {
    if (!g.spec.wings.some(w => w.parts.some(id => this.parts.whole(id)))) return;
    this.stats.opened++;
    const at = _p.set(g.spec.x, g.spec.y + 0.7, g.spec.z);
    this.ctx.audio.play('cuff_click', { position: at, pitch: 0.75, volume: 0.45, pitchJitter: 0.08 });
    if (!visitor || this.stats.alarms >= GateTuning.alarms || !g.spec.go.some(id => this.parts.whole(id))) return;
    g.cross = this.time + GateTuning.cross;
    for (const id of g.spec.go) this.parts.show(id, false);
    if (this.time < this.quietUntil) return;
    this.quietUntil = this.time + GateTuning.again;
    this.stats.alarms++;
    this.second = this.time + 0.16;
    this.bell.copy(at);
    this.chirp(1);
    this.ctx.render?.lights?.flash(at, 0xff2a1c, 9, 3.5, 0.5);
  }

  private readonly bell = new THREE.Vector3();
  private chirp(pitch: number): void {
    this.ctx.audio.play('camera_beep', { position: this.bell, pitch, volume: 0.6 });
  }

  reset(): void {
    for (const g of this.gates) {
      g.angle = g.speed = g.cross = 0;
      g.held = false;
      for (const w of g.spec.wings) for (const id of w.parts) this.parts.turn(id, 0);
      for (const id of g.spec.go) this.parts.show(id, true);
    }
    this.stats.opened = this.stats.alarms = 0;
    this.quietUntil = this.time;
    this.second = -1;
  }
}
