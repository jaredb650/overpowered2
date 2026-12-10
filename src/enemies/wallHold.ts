/**
 * A living man kicked into a wall sticks to it (kicks-and-parkour plan, docs/proposals/kick-parkour.md, 3.12). The kick's
 * flight tracker (weapons/melee/kickFlight.ts) sends a `wallSplat` hit; the damage model, **on every screen and from the hit
 * alone**, finds its own wall (a ray from this screen's copy of his chest along the hit's direction, `splat.probe` metres)
 * and holds him there here: each frame his chest is sprung to the point `splat.standoff` off the wall at the height he hit
 * (`GoreSystem.carry`, the Bellows' spring and lift), most of his weight taken off so his legs hang, and `aloft` keeps him
 * from getting up. After `splat.hold` seconds he
 * is let go and lies `splat.lie` more: he slides down the wall. Killed while stuck, he is let go at once and falls as a corpse.
 *
 * No wall found on this screen (his copy is somewhere else): no stick, the hit's damage and blood only.
 */
import * as THREE from 'three';
import { CG, type Ctx, type RayHit } from '../core/contracts';
import { KICK_RULES } from '../weapons/melee/kickData';
import type { Enemy } from './Enemy';

const SPLAT = KICK_RULES.splat;
const SLOTS = 8;
/** The held bone is the chest, this far over the hips `centerOf` gives. */
const CHEST_OVER_HIPS = 0.3;
/**
 * Share of gravity taken off the body while it is held. The plan said all of it, but then nothing hangs: on the range his
 * legs, still turning from the throw, floated up over his head and he was stuck to the wall upside down. With some weight
 * left on them the legs hang, and the chest is held up by the spring and a lift that builds against the weight, as the
 * Bellows' carry does (`WALL_LIFT_GAIN`, m/s² per metre of sag per second, within `WALL_LIFT_MIN` to `WALL_LIFT_MAX`).
 */
export const WALL_FLOAT = 0.6;
export const WALL_LIFT_GAIN = 70;
export const WALL_LIFT_MIN = -12;
export const WALL_LIFT_MAX = 40;

interface Hold {
  enemy: Enemy | null;
  uid: number;
  left: number;
  lift: number;
  readonly at: THREE.Vector3;
}

export class WallHolds {
  private readonly slots: Hold[] = Array.from({ length: SLOTS }, () => ({ enemy: null, uid: 0, left: 0, lift: 0, at: new THREE.Vector3() }));
  private readonly from = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly ray: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
  private current: Hold | null = null;
  private stepDt = 1 / 60;
  private readonly pull = (position: THREE.Vector3, velocity: THREE.Vector3): void => this.spring(position, velocity);
  /** Ticks a man has been held, all told: for the tests and the probes. */
  held = 0;

  constructor(private readonly ctx: Pick<Ctx, 'gore' | 'physics'> & Partial<Pick<Ctx, 'world'>>) {}

  /** Whether this man is stuck to a wall now. */
  holding(e: Enemy): boolean {
    for (const h of this.slots) if (h.enemy === e && h.uid === e.uid) return true;
    return false;
  }

  /** Where he is held, or null. */
  pointOf(e: Enemy): THREE.Vector3 | null {
    for (const h of this.slots) if (h.enemy === e && h.uid === e.uid) return h.at;
    return null;
  }

  /**
   * Sticks a man gore has down to the wall along `dir` from his chest, if this screen finds one within `splat.probe`
   * metres. False with no wall, or no body to hold.
   */
  start(e: Enemy, dir: THREE.Vector3): boolean {
    const { gore, physics } = this.ctx;
    if (!e.alive || !gore.downed(e.char) || !gore.centerOf?.(e.char, this.from) || !physics?.raycastInto) return false;
    const d = this.dir.set(dir.x, 0, dir.z);
    if (d.lengthSq() < 1e-6) return false;
    d.normalize();
    const ray = this.ray;
    // From a little behind the chest, so a body already pressed into the wall still finds it.
    this.from.addScaledVector(d, -0.3);
    if (!physics.raycastInto(this.from, d, SPLAT.probe + 0.3, CG.World, ray) || Math.abs(ray.normal.y) >= SPLAT.wallNormalY) return false;
    if (this.ctx.world?.objects?.isBreakableGlass?.(ray.collider)) return false;
    let slot: Hold | null = null;
    for (const h of this.slots) if (h.enemy === e) slot = h;
    if (!slot) for (const h of this.slots) if (!h.enemy && !slot) slot = h;
    if (!slot) {
      slot = this.slots[0]!;
      for (const h of this.slots) if (h.left < slot.left) slot = h;
    }
    slot.enemy = e;
    slot.uid = e.uid;
    slot.left = SPLAT.hold;
    slot.lift = 0;
    slot.at.copy(ray.point).addScaledVector(ray.normal, SPLAT.standoff);
    slot.at.y = this.from.y + CHEST_OVER_HIPS;
    return true;
  }

  /** One frame of world time. */
  tick(dt: number): void {
    if (dt <= 0) return;
    const gore = this.ctx.gore;
    for (const h of this.slots) {
      const e = h.enemy;
      if (!e) continue;
      // Dead, gone back to his pool, or no longer gore's: let go at once, and nothing more is done to the body.
      if (!e.alive || e.uid !== h.uid || !gore.downed(e.char)) {
        h.enemy = null;
        continue;
      }
      h.left -= dt;
      if (h.left <= 0) {
        gore.aloft?.(e.char, SPLAT.lie);
        h.enemy = null;
        continue;
      }
      gore.aloft?.(e.char, SPLAT.hold);
      this.current = h;
      this.stepDt = dt;
      const at = gore.carry?.(e.char, this.pull, SPLAT.share, WALL_FLOAT) ?? null;
      this.current = null;
      if (!at) h.enemy = null;
      else this.held++;
    }
  }

  clear(): void {
    for (const h of this.slots) h.enemy = null;
    this.held = 0;
  }

  /** The spring on his chest: toward the point off the wall, damped (the Bellows' carry numbers). */
  private spring(position: THREE.Vector3, velocity: THREE.Vector3): void {
    const h = this.current;
    if (!h) return;
    const dt = this.stepDt;
    const k = SPLAT.spring;
    const c = SPLAT.damping;
    const dy = h.at.y - position.y;
    h.lift = Math.min(WALL_LIFT_MAX, Math.max(WALL_LIFT_MIN, h.lift + dy * WALL_LIFT_GAIN * dt));
    velocity.x += ((h.at.x - position.x) * k - velocity.x * c) * dt;
    velocity.y += (dy * k - velocity.y * c + h.lift) * dt;
    velocity.z += ((h.at.z - position.z) * k - velocity.z * c) * dt;
  }
}
