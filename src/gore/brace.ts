/**
 * A wall or cover beside a man in the in-between (`DevFlags.recovery` 'between'; docs/notes/gore.md, "The in-between", "Walls and
 * cover"). Knocked toward one he puts a hand out to it, takes it on his shoulder or comes up against it with his back, and it
 * takes some of his weight: `Footwork` reads `prop`. Badly hurt or concussed, he makes for one near him by himself and rests
 * on it a while. Only a surface that is there and stands still; his hand stays where he put it until his arm no longer
 * reaches, and then he takes a new hold. No clock ends a catch: it is over when his weight comes off the wall.
 */
import * as THREE from 'three';
import { CG, type PhysicsSystem, type RayHit } from '../core/contracts';
import { clamp, damp, lerp, smoothstep } from '../core/math';
import type { Condition } from './between';
import type { Prop } from './footwork';

export const BraceTuning = {
  /** Seconds between looks round, and how far: to catch himself, and to go and lean. */
  every: 0.09,
  reach: 0.95,
  seek: 1.5,
  /** Heights the rays go out at, over his floor: his chest, and his hip. */
  high: 1.2,
  low: 0.72,
  /** The top of cover he can put a hand on, over his floor. */
  top: [0.68, 1.22] as const,
  /** Metres his weight is from the wall when it holds him: on a straight arm as he meets it, on his hand, his shoulder, his back. */
  meet: 0.64,
  hand: 0.46,
  shoulder: 0.37,
  back: 0.37,
  rail: 0.37,
  /**
   * His place in the game keeps 0.32 m off a wall, so there his body does the rest: his hips go on over to it until they are this
   * far off, on his shoulder and on his back, his feet where they are.
   */
  hips: { shoulder: 0.25, back: 0.17 },
  /** The most each pushes back, m/s². */
  force: { hand: 7, top: 7, shoulder: 16, back: 28 },
  /** He puts a hand out when his weight is heading this fast at the wall, m/s, or would be on it in `soon` s. */
  from: 0.22,
  soon: 0.55,
  /** Worse off than this he looks for something to lean on: `Condition` hurt and woozy. How fast he goes to it, m/s. */
  hurt: 0.4,
  woozy: 0.45,
  pace: 0.42,
  /** Seconds he rests on it and seconds before he does again, least and most. */
  rest: [3.5, 8] as const,
  again: [2.5, 6] as const,
  /** Seconds a hand takes to a new hold, how high it lifts off on the way, and how far past its arm it holds on. */
  swing: 0.2,
  lift: 0.05,
  slip: 0.06,
  /** How far his trunk goes over onto the wall, radians, at rest on it and as he hits it. */
  lean: 0.1,
  hitLean: 0.1,
  /** Of a hunch he had, what his back on the wall takes off: he slumps there, he is not hung from it. */
  straighten: 0.62,
  /** Seconds a hand takes to a wall and back off it. */
  grab: 0.2,
  let: 0.42,
};

export type BraceKind = 'hand' | 'top' | 'shoulder' | 'back';

/** One surface found. */
interface Face {
  kind: BraceKind;
  nx: number;
  nz: number;
  /** Its plane: n·p = c. */
  c: number;
  /** Height of its top over the floor, or Infinity. */
  top: number;
  score: number;
}

const DIRS = 8;

export class Brace {
  kind: BraceKind | null = null;
  /** How much he is at it, 0..1, eased, and how much of his weight is on it. */
  on = 0;
  /** He is leaning there of his own will. */
  resting = false;
  /** The hand: where it is on the surface, and how much of the arm that has. */
  readonly palm = new THREE.Vector3();
  readonly normal = new THREE.Vector3(0, 0, 1);
  grab = 0;
  /** Where he means to go to lean, m/s. */
  goX = 0;
  goZ = 0;
  /** What the wall does for his weight: `Footwork.prop`. */
  readonly prop: Prop = { nx: 0, nz: 1, c: 0, stand: 0.4, force: 0, lean: 0, load: 0 };
  /** Catches and holds so far, for tests and proofs. */
  catches = 0;
  holds = 0;

  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private swing = 1;
  private lookIn = 0;
  private until = 0;
  private cool: number;
  private clock = 0;
  private held = false;
  private seed: number;
  private readonly best: Face = { kind: 'hand', nx: 0, nz: 1, c: 0, top: Infinity, score: 0 };

  constructor(private readonly physics: PhysicsSystem, seed: number, private readonly scale: number) {
    this.seed = Math.imul(seed + 13, 0x9e3779b1) >>> 1 || 1;
    this.cool = this.rand() * 1.5;
  }

  private rand(): number {
    this.seed = Math.imul(this.seed, 48271) % 2147483647;
    if (this.seed <= 0) this.seed += 2147483646;
    return this.seed / 2147483647;
  }

  /** A round while he leans there knocks him off it: he has to find it again. */
  hit(): void {
    if (!this.resting) return;
    this.resting = false;
    this.cool = this.clock + 0.6;
  }

  /**
   * One frame. His weight is at `x`, `z` over a floor at `y`, going `vx`, `vz`; he faces `yaw`; `off` is how far his weight is off
   * his feet. `arm` is what his free arm is worth, 0..1 (0: none, or a shield on it), `shoulder` where it hangs from.
   */
  update(dt: number, x: number, y: number, z: number, vx: number, vz: number, yaw: number, off: number, busy: boolean, { hurt, woozy }: Condition, arm: number, shoulder: THREE.Vector3, armLength: number): void {
    const t = BraceTuning;
    const s = this.scale;
    this.clock += dt;
    this.lookIn -= dt;
    const bad = hurt > t.hurt || woozy > t.woozy;
    if (this.resting && (busy || !bad || this.clock > this.until)) {
      this.resting = false;
      this.cool = this.clock + lerp(t.again[0], t.again[1], this.rand());
    }
    if (this.lookIn <= 0) {
      this.lookIn = t.every;
      const seeks = bad && !busy && !this.resting && this.clock > this.cool;
      this.look(x, y, z, vx, vz, yaw, arm, this.resting || seeks);
      if (seeks && this.kind && off < 0.25) {
        this.resting = true;
        this.until = this.clock + lerp(t.rest[0], t.rest[1], this.rand()) * lerp(0.8, 1.3, Math.max(hurt, woozy));
      }
    }
    this.goX = this.goZ = 0;
    const p = this.prop;
    const gap = this.kind ? x * p.nx + z * p.nz - p.c : Infinity;
    const into = -(vx * p.nx + vz * p.nz);
    const catching = this.kind !== null && (gap < p.stand + 0.05 || (into > t.from && (gap - p.stand) / into < t.soon));
    if (this.kind && this.resting && gap > p.stand) {
      const pace = t.pace * clamp((gap - p.stand) / 0.15, 0.25, 1);
      this.goX = -p.nx * pace;
      this.goZ = -p.nz * pace;
    }
    if (catching && !this.held && !this.resting) this.catches++;
    this.held = catching;
    const want = this.kind && (catching || (this.resting && gap < t.reach)) ? 1 : 0;
    this.on = damp(this.on, want, want > this.on ? 12 : 5, dt);
    if (!this.kind) {
      p.force = p.lean = 0;
      this.release(dt);
      return;
    }
    p.force = (this.kind === 'hand' || this.kind === 'top' ? t.force[this.kind] * arm : t.force[this.kind]) * this.on;
    p.lean = this.resting ? 0.09 * s * this.on : 0;
    this.hand(dt, x, y, z, yaw, arm, shoulder, armLength, want > 0, hurt);
  }

  /** The body has gone, or his legs are the animation's again. */
  clear(dt: number): void {
    this.kind = null;
    this.resting = this.held = false;
    this.goX = this.goZ = this.prop.force = this.prop.lean = this.prop.load = 0;
    this.on = damp(this.on, 0, 6, dt);
    this.release(dt);
  }

  private release(dt: number): void {
    this.grab = Math.max(0, this.grab - dt / BraceTuning.let);
    if (this.grab <= 0) this.swing = 1;
  }

  /** The hand: out to the wall ahead of him, planted, and moved on when his arm no longer reaches it. */
  private hand(dt: number, x: number, y: number, z: number, yaw: number, arm: number, shoulder: THREE.Vector3, length: number, want: boolean, hurt: number): void {
    const t = BraceTuning;
    const s = this.scale;
    const p = this.prop;
    // On his shoulder, badly hurt, that hand has a wound to mind. On his back it lies flat on the wall by his hip.
    const near = this.kind !== 'back' || this.resting || p.load > 0.04 || x * p.nx + z * p.nz - p.c < p.stand;
    const own = arm > 0.3 && want && near && !(this.kind === 'shoulder' && hurt > 0.5);
    if (own) {
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      _want.copy(shoulder);
      const d = _want.x * p.nx + _want.z * p.nz - p.c;
      _want.x -= p.nx * d;
      _want.z -= p.nz * d;
      if (this.kind === 'top') {
        _want.y = y + this.topY;
        _want.x -= p.nx * 0.09 * s;
        _want.z -= p.nz * 0.09 * s;
      } else if (this.kind === 'back') {
        _want.x += fz * 0.12 * s;
        _want.z += -fx * 0.12 * s;
        _want.y = y + 0.9 * s;
      } else _want.y = shoulder.y - (this.kind === 'hand' ? 0.1 : 0.3) * s;
      if (this.kind !== 'top') {
        // As far down the wall as his arm goes, slightly bent.
        const flat = Math.hypot(_want.x - shoulder.x, _want.z - shoulder.z);
        const drop = Math.sqrt(Math.max(0, (length * 0.86) ** 2 - flat * flat));
        _want.y = Math.max(_want.y, shoulder.y - drop);
      }
      // Never further than he reaches: the wall is not there yet.
      if (_want.distanceTo(shoulder) < length + t.slip * s) {
        const lost = this.palm.distanceTo(shoulder) > length + t.slip * s || Math.abs(this.palm.x * p.nx + this.palm.z * p.nz - p.c) > 0.14 * s;
        const far = this.palm.distanceTo(_want) > 0.42 * s;
        if (this.grab <= 0) {
          this.palm.copy(_want);
          this.normal.set(this.kind === 'top' ? 0 : p.nx, this.kind === 'top' ? 1 : 0, this.kind === 'top' ? 0 : p.nz);
          this.swing = 1;
          this.holds++;
        } else if (this.swing >= 1 && (lost || far)) {
          this.from.copy(this.palm);
          this.to.copy(_want);
          this.swing = 0;
          this.holds++;
          this.normal.set(this.kind === 'top' ? 0 : p.nx, this.kind === 'top' ? 1 : 0, this.kind === 'top' ? 0 : p.nz);
        }
        this.grab = Math.min(1, this.grab + dt / t.grab);
      } else if (this.palm.distanceTo(shoulder) > length + t.slip * s) this.release(dt);
    } else this.release(dt);
    if (this.swing < 1) {
      this.swing = Math.min(1, this.swing + dt / t.swing);
      this.palm.lerpVectors(this.from, this.to, smoothstep(0, 1, this.swing)).addScaledVector(this.normal, Math.sin(Math.PI * this.swing) * t.lift * s);
    }
  }

  private topY = 1;

  /** The best thing to hold on to round him, into `kind` and `prop`. */
  private look(x: number, y: number, z: number, vx: number, vz: number, yaw: number, arm: number, seeks: boolean): void {
    const t = BraceTuning;
    const s = this.scale;
    const b = this.best;
    b.score = 0;
    const reach = (seeks ? t.seek : t.reach) * s;
    const speed = Math.hypot(vx, vz);
    for (let i = 0; i < DIRS; i++) {
      const a = yaw + (i * Math.PI * 2) / DIRS;
      const dx = Math.sin(a), dz = Math.cos(a);
      // Where he is not going is no use to him, unless he is looking for somewhere to rest.
      const heading = speed > 0.05 ? (dx * vx + dz * vz) / speed : 0;
      if (!seeks && this.kind === null && heading * speed < t.from * 0.7) continue;
      _from.set(x, y + t.low * s, z);
      _dir.set(dx, 0, dz);
      if (!this.physics.raycastInto(_from, _dir, reach, CG.World, _hit) || !still(_hit) || Math.abs(_hit.normal.y) > 0.25) continue;
      const nl = Math.hypot(_hit.normal.x, _hit.normal.z) || 1;
      const nx = _hit.normal.x / nl, nz = _hit.normal.z / nl;
      const c = _hit.point.x * nx + _hit.point.z * nz;
      const gap = x * nx + z * nz - c;
      if (gap < 0.02 || gap > reach) continue;
      _from.y = y + t.high * s;
      const tall = this.physics.raycastInto(_from, _dir, _hit.distance + 0.12 * s, CG.World, _hit2) && still(_hit2);
      // Which side of him it is on, in his own axes: ahead, and to his left.
      const ahead = -(nx * Math.sin(yaw) + nz * Math.cos(yaw));
      const left = -(nx * Math.cos(yaw) - nz * Math.sin(yaw));
      let kind: BraceKind;
      let top = Infinity;
      if (!tall) {
        _from.set(x - nx * (gap + 0.1 * s), y + t.top[1] * s + 0.05, z - nz * (gap + 0.1 * s));
        if (!this.physics.raycastInto(_from, DOWN, (t.top[1] - t.top[0]) * s + 0.05, CG.World, _hit2) || _hit2.normal.y < 0.9 || !still(_hit2)) continue;
        top = _hit2.point.y - y;
        if (arm < 0.3 || (ahead < -0.5 && left < 0.3) || left < -0.75) continue;
        kind = 'top';
      } else if (ahead < -0.6) kind = 'back';
      else if (ahead > 0.35 && arm > 0.3) kind = 'hand';
      else if (left > 0.3 && arm > 0.3 && !seeks) kind = 'hand';
      else kind = 'shoulder';
      // Near, on his way, and the one he has already.
      const same = this.kind === kind && nx * this.prop.nx + nz * this.prop.nz > 0.95;
      const score = 1 + (reach - gap) + 1.2 * Math.max(0, -(nx * vx + nz * vz)) + (same ? 0.6 : 0) + (seeks && kind !== 'hand' ? 0.25 : 0);
      if (score <= b.score) continue;
      b.score = score;
      b.kind = kind;
      b.nx = nx;
      b.nz = nz;
      b.c = c;
      b.top = top;
    }
    if (b.score <= 0) {
      this.kind = null;
      this.prop.load = 0;
      return;
    }
    const p = this.prop;
    this.kind = b.kind;
    p.nx = b.nx;
    p.nz = b.nz;
    p.c = b.c;
    p.stand = (b.kind === 'hand' ? t.hand : b.kind === 'top' ? t.rail : b.kind === 'shoulder' ? t.shoulder : t.back) * s;
    this.topY = b.top;
  }

  /** How far his hips go on over to the wall, metres, with his weight `gap` off it. */
  press(gap: number): number {
    if (this.kind !== 'back' && this.kind !== 'shoulder') return 0;
    return Math.max(0, Math.min(0.24, gap / this.scale - BraceTuning.hips[this.kind])) * this.scale * this.on * (this.resting ? 1 : clamp(this.prop.load * 2.5));
  }

  /** How far his trunk goes over onto it, radians. `hunch`: how far it is bent away from it; a man on his back straightens against the wall. */
  tilt(hunch: number): number {
    const t = BraceTuning;
    if (this.kind === null) return 0;
    const lean = (this.resting ? t.lean : 0) + t.hitLean * clamp(this.prop.load);
    return this.on * (this.kind === 'back' ? Math.max(0, hunch) * t.straighten * (this.resting ? 1 : clamp(this.prop.load * 2)) + lean * 0.5 : lean);
  }
}

/** Fixed to the world: nothing that rolls, swings or falls takes a man's weight. */
function still(hit: RayHit): boolean {
  const c = hit.collider;
  if (!c || c.isSensor()) return false;
  const body = c.parent();
  return !body || body.isFixed();
}

const DOWN = new THREE.Vector3(0, -1, 0);
const _from = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _want = new THREE.Vector3();
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _hit2: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

const _u = new THREE.Vector3();
const _w = new THREE.Vector3();
const _e = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);

/**
 * An arm from a shoulder to a wrist, in the frame of what it hangs from. `upper` and `fore` are the bones' own lengths and ways
 * at rest, `to` the wrist from the shoulder and `pole` where the elbow should point, both in that frame. The elbow is a hinge
 * about X, as the ragdoll's is. Gives the two bones' turns.
 */
export function bendArm(upper: THREE.Vector3, fore: THREE.Vector3, to: THREE.Vector3, pole: THREE.Vector3, upperQ: THREE.Quaternion, foreQ: THREE.Quaternion): void {
  const d = to.length();
  // How bent for that reach: the span shortens as it folds.
  let lo = 0.08, hi = 2.4;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (_u.copy(fore).applyQuaternion(_q.setFromAxisAngle(X, -mid)).add(upper).length() > d) lo = mid;
    else hi = mid;
  }
  foreQ.setFromAxisAngle(X, -(lo + hi) / 2);
  _u.copy(fore).applyQuaternion(foreQ).add(upper).normalize();
  _w.copy(to).normalize();
  upperQ.setFromUnitVectors(_u, _w);
  // Turned about the line to the wrist until the elbow is on the side it belongs.
  _e.copy(upper).applyQuaternion(upperQ);
  _e.addScaledVector(_w, -_e.dot(_w));
  _p.copy(pole).addScaledVector(_w, -pole.dot(_w));
  if (_e.lengthSq() < 1e-8 || _p.lengthSq() < 1e-8) return;
  const a = Math.atan2(_u.crossVectors(_e, _p).dot(_w), _e.dot(_p));
  upperQ.premultiply(_q.setFromAxisAngle(_w, a));
}

const _fx = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _f = new THREE.Vector3();
const _n = new THREE.Vector3();
const _rest = new THREE.Quaternion();

/** A hand's turn that has its fingers along `fingers` and its palm facing `palm`. `offset`: the hand from its elbow at rest, `side` 1 the left. */
export function layPalm(out: THREE.Quaternion, offset: THREE.Vector3, side: 1 | -1, fingers: THREE.Vector3, palm: THREE.Vector3): THREE.Quaternion {
  // At rest it points down its fingers and faces in (`palmFrame`, HumanoidAnimator.ts).
  _f.copy(offset).normalize();
  _n.set(-side, 0, 0).addScaledVector(_f, side * _f.x).normalize();
  _rest.setFromRotationMatrix(_m.makeBasis(_f, _n, _fx.crossVectors(_f, _n)));
  _f.copy(fingers).addScaledVector(palm, -fingers.dot(palm)).normalize();
  return out.setFromRotationMatrix(_m.makeBasis(_f, palm, _fx.crossVectors(_f, palm))).multiply(_rest.invert());
}
