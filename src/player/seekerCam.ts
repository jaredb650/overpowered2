import { MathUtils, Vector3 } from 'three';
import type { SeekerFlight } from '../weapons/seeker';
import type { CameraClear } from './bulletCam';

const UP = new Vector3(0, 1, 0);
/** Metres before the first man the ride begins, and the seconds from there to him, from one head to the next, and after the last. */
export const LEAD = 8;
export const APPROACH = 0.75;
export const LEG = 0.62;
export const TAIL = 1.5;
/** Metres the lens keeps from every head on the way. */
export const HEAD_ROOM = 0.68;
const smooth = (u: number): number => MathUtils.smoothstep(u, 0, 1);

/**
 * The lens that rides a seeking dart (weapons/seeker.ts) through its men: over its shoulder on the way in, then holding beside it and a
 * little behind its turns, so each bend is seen as a bend, slowing into every head and quick between them. Past the last it lets the dart go
 * and swings out to the side to watch all of them drop. It also sets the dart's pace: `advance` flies it.
 */
export class SeekerCam {
  readonly eye = new Vector3();
  readonly look = new Vector3();
  readonly up = new Vector3(0, 1, 0);
  fov = 46;
  seconds = 0;
  private leg = 0;
  private tail = -1;
  private readonly side = new Vector3();
  private readonly lag = new Vector3();
  private readonly wantEye = new Vector3();
  private readonly wantLook = new Vector3();
  private readonly mid = new Vector3();
  private readonly far = new Vector3();
  private hand = 1;
  private opened = false;

  constructor(private readonly flight: SeekerFlight, private readonly clear: CameraClear) {
    const r = flight.route;
    this.lag.copy(r.dir);
    this.side.copy(r.dir).cross(UP).normalize();
    // The side the first bend turns away from, so the dart swings across the picture and not out of it.
    if (r.count > 1) this.hand = this.mid.subVectors(r.at[1]!, r.at[0]!).dot(this.side) > 0 ? -1 : 1;
    // In front of the shooter, not inside his gun; a near man is met from as far as there is.
    const run = r.from.distanceTo(r.at[0]!);
    if (run > LEAD) r.from.lerp(r.at[0]!, 1 - LEAD / run);
    this.advance(0);
  }

  /** The dart is still in the picture. */
  get flying(): boolean {
    return this.tail < 0.12;
  }

  /** Moves the dart and the lens on. False when the ride is over. */
  advance(dt: number): boolean {
    this.seconds += dt;
    const { flight } = this;
    const r = flight.route;
    const first = flight.met < 0;
    if (this.tail < 0) {
      this.leg += dt / (first ? APPROACH : LEG);
      // Quick away from one head, slow into the next.
      const u = Math.min(1, this.leg);
      const k = first ? u * (1.35 - 0.35 * u) : u * (1.7 - 0.7 * u);
      if (u >= 1) {
        flight.fly(1);
        this.leg = 0;
        if (flight.met >= r.count - 1) this.open();
      } else flight.fly(k);
    } else {
      this.tail += dt;
      flight.at.addScaledVector(flight.way, dt * 7);
    }
    this.place(dt);
    return this.tail < TAIL;
  }

  /** How fast the world runs now: all but still on the way, then let go for the fall. */
  worldScale(): number {
    return this.tail < 0 ? 0.05 : 0.08 + 0.3 * smooth(this.tail / 0.8);
  }

  private open(): void {
    this.tail = 0;
    const r = this.flight.route;
    this.mid.set(0, 0, 0);
    for (let i = 0; i < r.count; i++) this.mid.add(r.at[i]!);
    this.mid.multiplyScalar(1 / r.count);
    let wide = 0;
    for (let i = 0; i < r.count; i++) wide = Math.max(wide, this.mid.distanceTo(r.at[i]!));
    // Out to whichever side is open, back toward the shooter a little.
    for (const s of [this.hand, -this.hand]) {
      this.far.copy(this.mid).addScaledVector(this.side, s * (2.5 + wide)).addScaledVector(r.dir, -1.4 - 0.4 * wide);
      this.far.y += 0.45;
      if (this.clear(this.mid, this.far)) { this.opened = true; return; }
    }
  }

  private place(dt: number): void {
    const { flight, eye, look } = this;
    const at = flight.at, way = flight.way;
    const snap = this.seconds === 0;
    // The lens follows the way it was going a moment ago: what is left between the two is the turn.
    this.lag.lerp(way, snap ? 1 : 1 - Math.exp(-dt * 4.2)).normalize();
    const near = flight.met < 0 ? smooth(this.leg) : 1;
    const back = MathUtils.lerp(0.62, 0.95, near), out = MathUtils.lerp(0.2, 0.72, near) * this.hand;
    this.wantEye.copy(at).addScaledVector(this.lag, -back).addScaledVector(this.side, out);
    this.wantEye.y += MathUtils.lerp(0.15, 0.3, near);
    this.roundHeads();
    this.wantLook.copy(at).addScaledVector(way, 0.55);
    this.fov = MathUtils.lerp(44, 50, near);
    if (this.tail >= 0 && this.opened) {
      const k = smooth(this.tail / 0.7);
      this.wantEye.lerp(this.far, k);
      this.mid.y -= dt * 0.22;
      this.wantLook.lerp(this.mid, k);
      this.fov = MathUtils.lerp(56, 50, k);
    }
    // Never through a wall: pull in along the line to the dart.
    for (let i = 0; i < 4 && !this.clear(at, this.wantEye); i++) this.wantEye.lerp(at, 0.35);
    eye.lerp(this.wantEye, snap ? 1 : 1 - Math.exp(-dt * 13));
    look.lerp(this.wantLook, snap ? 1 : 1 - Math.exp(-dt * 16));
    this.roundHeads(eye);
    // Bank into the turn.
    const turn = this.mid2.copy(this.lag).cross(way).y;
    this.up.copy(UP).addScaledVector(this.side, MathUtils.clamp(-turn * 0.55, -0.3, 0.3) * (this.tail >= 0 ? 0 : 1)).normalize();
  }

  /** Round every man it is to meet, never through his helmet. */
  private roundHeads(p = this.wantEye): void {
    const r = this.flight.route;
    for (let i = 0; i < r.count; i++) {
      const away = this.mid2.subVectors(p, r.at[i]!);
      const d = away.length();
      if (d < HEAD_ROOM && d > 1e-3) p.addScaledVector(away, (HEAD_ROOM - d) / d);
    }
  }

  private readonly mid2 = new Vector3();
}
