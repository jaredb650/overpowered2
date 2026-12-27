/**
 * Real steps for the in-between (`DevFlags.recovery` 'between'; docs/notes/gore.md, "The in-between"). A man on his feet is a
 * weight on two legs. The weight tips over the foot that carries it, faster the further it is off it, and the only things
 * that can stop it are the push of the feet on the ground and a foot put down where it is heading. Where the feet and hips go
 * comes from here; the animation keeps everything above them.
 *
 * Nothing here counts steps, runs out on a clock or rolls dice. He goes down when no foot reaches far enough to carry him, or
 * when the legs that reach cannot hold him up. What a wound or a concussion does to that is in `temper` (between.ts).
 *
 * Horizontal places are world x and z of the point that is over the middle of his feet when he stands at rest.
 */
import * as THREE from 'three';
import { clamp, damp, lerp, smoothstep } from '../core/math';

/** How a man in this shape steps. Lengths are metres for a man-sized body. */
export interface Gait {
  /** Seconds from losing his balance to lifting a foot. */
  late: number;
  /** Seconds a middling step takes. */
  swing: number;
  /** How far from under his hips he can put a foot. */
  reach: number;
  /** How far his weight may be off a foot before it cannot push him back. */
  ankle: number;
  /** What one good leg holds up, in his own weight. */
  legs: number;
  /** How far off the place he meant a foot lands. */
  miss: number;
  /** How far he misjudges where his own weight is. */
  sway: number;
  /** How fast his head carries him off whatever he wants, m/s. */
  roll: number;
  /** How high a stepping foot lifts. */
  lift: number;
  /** Seconds he waits on two feet before he puts them back where they belong. */
  pause: number;
  /** At rest, how far a foot goes looking for a better place. */
  search: number;
  /** How tall he stands on them: his hips over his ankles, in leg lengths. */
  tall: number;
  /** The least room between his ankles, sideways. */
  wide: number;
  /** What coming up against a wall does to his knees: how fast he drops for each m/s he hit it at. */
  jar: number;
  /** How unlike each other his steps are, in time and height, 0..1. */
  vary: number;
}

/** What he stands on. */
export interface Ground {
  /** The floor under a point, near height `y`; NaN with none in reach of a step. */
  floor(x: number, y: number, z: number): number;
  /** How much of the way from one point to another is clear at the height of a shin, 0..1. */
  way(x0: number, z0: number, x1: number, z1: number, y: number): number;
}

/** A wall or cover that takes some of him (`brace.ts`): its plane n·p = c, n toward him. */
export interface Prop {
  nx: number;
  nz: number;
  c: number;
  /** How near it his weight comes before it pushes back, metres, and the most it can, m/s². 0: there is none. */
  stand: number;
  force: number;
  /** How far over onto it he lets his weight go, metres. */
  lean: number;
  /** How much of him it has, 0..1. */
  load: number;
}

export const FootworkTuning = {
  /** How a wall gives under him: rate, 1/s, and damping; how much of what slides along it goes, 1/s; and what it takes off his legs, in his weight. */
  propRate: 9,
  propDamping: 1.4,
  propRub: 2.6,
  /** The most his whole body on it pushes back, m/s². */
  propBody: 28,
  propLegs: 0.4,
  /** How fast a man tips over his feet, 1/s: a grown one's under real gravity, not the ragdoll's heavier one. */
  tip: 3.1,
  /** A shove takes this many seconds to go from where it struck to all of him. */
  shove: 0.07,
  /** Share of the speed his owner staggers him at that is a shove, and the least change of it that is a new one. */
  tow: 0.27,
  towFrom: 0.35,
  /** Speed knocked into him, m/s, that has him mind his feet: standing, and on the move. */
  from: 0.12,
  fromMoving: 0.75,
  /** The furthest his hips go down to reach the foot that carries him, and to keep the other one on the floor as well. */
  drop: 0.26,
  both: 0.1,
  /** How far they sink under a load his legs cannot hold, before he has lost them. */
  sink: 0.36,
  /** The boot: its sole under the ankle, the heel behind it and the ball ahead of it. */
  sole: 0.06,
  heel: 0.11,
  ball: 0.1,
  /** The fastest a stepping foot goes over the ground, m/s, against how fast it goes on the whole. */
  foot: 5,
  peak: 1.875,
  /** What catching speed costs the legs, in his weight per (m/s)², and how fast an overloaded leg folds, m/s². */
  brake: 0.2,
  fold: 8,
  /** The most room between his ankles sideways. */
  wide: 0.8,
  /** Knocked over the foot he stands on, the other goes across in front of it or behind it: this far off it, and this far past. */
  clear: 0.3,
  cross: 0.3,
  /** He would rather not: how much further off the mark the other foot may be, and the room a passing foot leaves a leg. */
  uncross: 0.05,
  pass: 0.17,
  /** The feet are where they belong within this. */
  home: 0.07,
  /** What is left of his roll between one lurch and the next: he never quite stands. */
  drift: 0.45,
  /** The fastest he goes where he wants to on these legs, m/s. */
  walk: 1.15,
};

const poly = (p: Float64Array, u: number): number => p[0]! + u * (p[1]! + u * (p[2]! + u * (p[3]! + u * (p[4]! + u * p[5]!))));

/** The least jerky way to `to` in `T`, there at rest; from `from` at rest, or from `u` along the last one. */
function way(p: Float64Array, u: number, from: number, to: number, T: number): void {
  let x = from;
  let v = 0;
  let a = 0;
  if (Number.isNaN(from)) {
    x = poly(p, u);
    v = p[1]! + u * (2 * p[2]! + u * (3 * p[3]! + u * (4 * p[4]! + u * 5 * p[5]!)));
    a = 2 * p[2]! + u * (6 * p[3]! + u * (12 * p[4]! + u * 20 * p[5]!));
  }
  const d = to - x;
  p[0] = x;
  p[1] = v;
  p[2] = a / 2;
  p[3] = (20 * d - 12 * v * T - 3 * a * T * T) / (2 * T ** 3);
  p[4] = (-30 * d + 16 * v * T + 3 * a * T * T) / (2 * T ** 4);
  p[5] = (12 * d - 6 * v * T - a * T * T) / (2 * T ** 5);
}

class Foot {
  /** The ankle's place, and the floor under it. */
  x = 0;
  y = 0;
  z = 0;
  /** Which way he faced as it was put down: it still points as it does for a man who faces there. */
  yaw = 0;
  /** Off the ground: seconds into its step and how long the step takes. */
  air = false;
  t = 0;
  T = 0.3;
  /** How high the ankle is over where it stands, and the toe's dip, radians. */
  up = 0;
  dip = 0;
  /** How high this step goes, against his usual. */
  high = 1;
  fromX = 0;
  fromY = 0;
  fromZ = 0;
  fromYaw = 0;
  toX = 0;
  toY = 0;
  toZ = 0;
  toYaw = 0;
  /** Its way there from where it was when that was last settled, as smooth as a hand's: powers of the time since. */
  private readonly px = new Float64Array(6);
  private readonly pz = new Float64Array(6);
  private since = 0;
  /** Which side of the other leg it passes on. */
  side = 1;
  wide = 0;
  /** This step goes across the other leg: 1 in front of it, -1 behind it. */
  crossing = 0;

  /** Takes a new way to `to`, from where it is and as it is moving. */
  plan(first: boolean): void {
    const left = Math.max(this.T - this.t, 1 / 60);
    const u = this.t - this.since;
    way(this.px, u, first ? this.fromX : NaN, this.toX, left);
    way(this.pz, u, first ? this.fromZ : NaN, this.toZ, left);
    this.since = this.t;
  }

  /** Along its way. */
  go(): void {
    const u = this.t - this.since;
    this.x = poly(this.px, u);
    this.z = poly(this.pz, u);
  }

  /** Where it was meant to go when the floor under it was last looked for. */
  askX = Infinity;
  askZ = Infinity;
  /** How far off this step lands. */
  missX = 0;
  missZ = 0;
  /** How good the leg is, 0..1. */
  leg = 1;
  /** Share of his weight on it. */
  load = 0.5;
  /** Where it belongs, from the middle of both, in his own axes. */
  homeX = 0;
  homeZ = 0;
  /** Where it has gone looking for a better one. */
  seekX = 0;
  seekZ = 0;
}

export class Footwork {
  /** His weight, over the ground, and its speed. */
  x = 0;
  z = 0;
  vx = 0;
  vz = 0;
  /** The left foot, then the right. */
  readonly feet = [new Foot(), new Foot()] as const;
  /** It has the legs, and how far they are its own by now, 0 the animation's to 1. */
  active = false;
  on = 0;
  /** Why his legs no longer carry him. */
  lost: 'momentum' | 'sunk' | null = null;
  /** Metres his hips are down: reaching for a foot, and folding under a load. */
  drop = 0;
  sink = 0;
  /** Where his weight is heading, against the middle of his feet, metres: the lean, the arms and his balance read it. */
  offX = 0;
  offZ = 0;
  /** Steps taken since it had the legs, for tests and proofs. */
  steps = 0;
  /** Which way he faces. */
  yaw = 0;
  /** Where he wants to go, m/s. */
  wantX = 0;
  wantZ = 0;

  /** What he is braced on, or null. */
  prop: Prop | null = null;
  /** He is up against it already. */
  private met = false;
  /** He is resting on it: he does not go looking for a better place for his feet, and his head carries him off less. */
  resting = false;
  /** Where he means to go to reach it, m/s. */
  seekX = 0;
  seekZ = 0;

  /** How fast the last shove sent him, m/s: his own stumbling never counts as being thrown. */
  hurled = 0;

  private pendX = 0;
  private pendZ = 0;
  private sinkV = 0;
  private due = 0;
  private rest = 0;
  private since = 0;
  private clock = 0;
  private floorY = 0;
  private shift = -1;
  private last = -1;
  private seek = 0.6;
  private balX = 0;
  private balZ = 0;
  /** Where his head has him going, whatever he wants, and the two together, m/s. */
  private rollX = 0;
  private rollZ = 0;
  private goX = 0;
  private goZ = 0;
  private seed: number;

  constructor(seed: number, readonly scale = 1) {
    this.seed = Math.imul(seed + 1, 0x9e3779b1) >>> 1 || 1;
    this.clock = this.rand() * 40;
  }

  private rand(): number {
    this.seed = Math.imul(this.seed, 48271) % 2147483647;
    if (this.seed <= 0) this.seed += 2147483646;
    return this.seed / 2147483647;
  }

  /** Something gave him this much speed. */
  shove(x: number, z: number): void {
    this.pendX += x;
    this.pendZ += z;
    this.since = 0;
    this.hurled = this.shoved;
  }

  /** A knee gave: he drops at this speed until his legs stop him. */
  buckle(speed: number): void {
    this.sinkV = Math.max(this.sinkV, speed * this.scale);
    this.since = 0;
  }

  /** His legs are still the animation's, and it was not enough to change that: he walks it off. */
  settleShove(dt: number): void {
    const k = Math.exp(-5 * dt);
    this.pendX *= k;
    this.pendZ *= k;
    this.sinkV = 0;
  }

  /** A knee has given and he has not stopped dropping. */
  get buckling(): boolean {
    return this.sinkV > 0;
  }

  /** The speed knocked into him that has not reached all of him yet. */
  get shoved(): number {
    return Math.hypot(this.pendX, this.pendZ);
  }

  /** It takes the legs over from the animation as they stand: `lifted` is the foot in the air, or -1. */
  take(x: number, z: number, vx: number, vz: number, lifted: number, gait: Gait): void {
    this.active = true;
    this.lost = null;
    this.x = x;
    this.z = z;
    this.vx = vx;
    this.vz = vz;
    this.drop = this.sink = this.due = this.rest = 0;
    this.steps = 0;
    this.shift = this.last = -1;
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i]!;
      f.air = false;
      f.up = f.dip = f.seekX = f.seekZ = 0;
      f.load = 0.5;
      if (i === lifted) this.lift(i, gait, gait.swing * 0.8);
    }
  }

  /** The animation has the legs back. */
  release(): void {
    this.active = false;
    this.hurled = 0;
    this.sinkV = 0;
  }

  /** One frame. `vigour` is what is left of his strength, 0..1. */
  update(dt: number, gait: Gait, vigour: number, ground: Ground, floorY: number, legLength: number, hipHeight: number): void {
    const t = FootworkTuning;
    const s = this.scale;
    const w = t.tip / Math.sqrt(s);
    this.clock += dt;
    this.floorY = floorY;
    this.since += dt;
    this.rest += dt;
    const k = 1 - Math.exp(-dt / t.shove);
    this.vx += this.pendX * k;
    this.vz += this.pendZ * k;
    this.pendX *= 1 - k;
    this.pendZ *= 1 - k;
    this.misjudge(gait.sway * s, gait.roll * (this.resting ? 0.12 : 1));
    this.lean(dt, gait.jar);
    const goX = this.goX = this.wantX + this.rollX + this.seekX;
    const goZ = this.goZ = this.wantZ + this.rollZ + this.seekZ;

    const [L, R] = this.feet;
    const up = L.air ? 0 : R.air ? 1 : -1;
    // Where his weight is heading, as he feels it.
    let ex = this.x + this.vx / w + this.balX;
    let ez = this.z + this.vz / w + this.balZ;
    const prop = this.prop;
    if (prop && prop.load > 0.02) {
      // What of that is into the wall is the wall's to stop, and no foot has to go there for it.
      const over = Math.min(0, ex * prop.nx + ez * prop.nz - prop.c - prop.stand);
      const k = Math.min(1, prop.load * 3);
      ex -= prop.nx * over * k;
      ez -= prop.nz * over * k;
    }
    // The middle of what he stands on, off a leg that hurts.
    const share = clamp(0.5 + 0.42 * (L.leg - R.leg), 0.1, 0.9);
    let cx = up === 0 ? R.x : up === 1 ? L.x : lerp(R.x, L.x, share);
    let cz = up === 0 ? R.z : up === 1 ? L.z : lerp(R.z, L.z, share);
    if (up < 0 && this.shift >= 0) {
      const stand = this.feet[1 - this.shift]!;
      cx = stand.x;
      cz = stand.z;
    }
    if (prop && prop.lean > 0) {
      // Resting, he lets his weight go over onto it.
      cx -= prop.nx * prop.lean;
      cz -= prop.nz * prop.lean;
    }
    const mx = (L.x + R.x) / 2;
    const mz = (L.z + R.z) / 2;
    this.offX = this.x + this.vx / w - (up < 0 ? mx : cx);
    this.offZ = this.z + this.vz / w - (up < 0 ? mz : cz);

    // The push of his feet: past where he is heading, to bring him back over the middle; never further out than they reach.
    const want = Math.hypot(goX, goZ);
    // To get anywhere he has to go past the foot on that side.
    const apart = up < 0 ? Math.abs((L.x - R.x) * goX + (L.z - R.z) * goZ) / 2 / Math.max(want, 1e-3) : 0;
    const lead = want > 0.05 ? (gait.ankle * s + 0.06 * s + 0.12 * want + apart) / want : 0;
    const qx = ex + 1.3 * (ex - cx - goX * lead);
    const qz = ez + 1.3 * (ez - cz - goZ * lead);
    const push = this.press(qx, qz, gait.ankle * s);
    const c = Math.cosh(w * dt);
    const h = Math.sinh(w * dt);
    const dx = this.x - push.x;
    const dz = this.z - push.z;
    this.x = push.x + dx * c + (this.vx / w) * h;
    this.z = push.z + dz * c + (this.vz / w) * h;
    this.vx = dx * w * h + this.vx * c;
    this.vz = dz * w * h + this.vz * c;

    // Off the ground he can push on, so far: past `late` a foot has to go there.
    const near = this.press(ex, ez, gait.ankle * s * 0.92);
    const out = Math.hypot(ex - near.x, ez - near.z);
    if (up >= 0) this.swing(dt, up, gait, ground, floorY, w, ex, ez);
    else {
      this.due = out > 0.015 * s ? this.due + dt : Math.max(0, this.due - 2 * dt);
      const late = gait.late * (this.steps > 0 && this.rest < 0.5 ? 0.3 : 1);
      const far = this.stretched(legLength, hipHeight);
      if (this.due >= late || (far >= 0 && out > 0)) this.begin(gait, ground, floorY, w, ex, ez);
      else if (far >= 0) this.step(far, gait, ground, floorY, w, ex, ez);
      else if (out <= 0.015 * s && want < 0.1) this.settle(gait, ground, floorY, w, ex, ez);
      else this.shift = -1;
    }
    this.carry(dt, gait, vigour, legLength, hipHeight);
  }

  /** The wall pushes back, as far as what he has on it can: his weight comes to rest against it and does not bounce. */
  private lean(dt: number, jar: number): void {
    const p = this.prop;
    if (!p) {
      this.met = false;
      return;
    }
    const t = FootworkTuning;
    const deep = p.stand - (this.x * p.nx + this.z * p.nz - p.c);
    const vn = this.vx * p.nx + this.vz * p.nz;
    // Too much for the arm that met it, the rest of him comes up against it.
    const most = lerp(p.force, Math.max(p.force, t.propBody), smoothstep(0.06, 0.16, deep / this.scale));
    const push = p.force > 0 && deep > 0 ? clamp(t.propRate * t.propRate * deep - 2 * t.propDamping * t.propRate * vn, 0, most) : 0;
    if (push > 0 && !this.met) this.buckle(Math.max(0, -vn - 0.25) * jar);
    this.met = push > 0 || (this.met && deep > -0.12 * this.scale);
    this.vx += p.nx * push * dt;
    this.vz += p.nz * push * dt;
    p.load = damp(p.load, clamp(push / 3.2), push > 0 ? 18 : 7, dt);
    const rub = 1 - Math.exp(-t.propRub * p.load * dt);
    const along = this.vx * -p.nz + this.vz * p.nx;
    this.vx -= -p.nz * along * rub;
    this.vz -= p.nx * along * rub;
  }

  /** Nearest place on what he stands on that can push, `ankle` around each foot, a bad leg taking only what it can. */
  private press(x: number, z: number, ankle: number): { x: number; z: number } {
    const [L, R] = this.feet;
    let u = L.air ? 0 : 1;
    if (!L.air && !R.air) {
      const dx = L.x - R.x;
      const dz = L.z - R.z;
      const len = dx * dx + dz * dz;
      u = len > 1e-6 ? clamp(((x - R.x) * dx + (z - R.z) * dz) / len) : 0.5;
      const low = Math.max(0, 1 - R.leg * 1.6);
      const high = Math.min(1, L.leg * 1.6);
      u = low < high ? clamp(u, low, high) : (low + high) / 2;
    }
    L.load = u;
    R.load = 1 - u;
    _p.x = lerp(R.x, L.x, u);
    _p.z = lerp(R.z, L.z, u);
    const ox = x - _p.x;
    const oz = z - _p.z;
    const off = Math.hypot(ox, oz);
    const cut = off > ankle ? ankle / off : 1;
    _p.x += ox * cut;
    _p.z += oz * cut;
    return _p;
  }

  /** How far his hips have to come down to reach the floor through foot `f`, up on its ball if he has gone past it. */
  private reaching(f: Foot, x: number, z: number, leg: number, hips: number): number {
    const hip = hips + this.floorY - f.y;
    const dx = x - f.x;
    const dz = z - f.z;
    const d = Math.hypot(dx, dz);
    const flat = d < leg ? Math.sqrt(leg * leg - d * d) : 0;
    if (flat >= hip || d < 1e-4) return hip - flat;
    const ball = FootworkTuning.ball * this.scale * 0.8 * (0.6 + (0.4 * (dx * Math.sin(f.yaw) + dz * Math.cos(f.yaw))) / d);
    const near = Math.max(0, d - ball);
    return hip - Math.min(hip, near < leg ? Math.sqrt(leg * leg - near * near) + ball : 0);
  }

  /** The planted foot he has left behind further than he would keep it there, or -1. */
  private stretched(leg: number, hip: number): number {
    let worst = -1;
    let most = FootworkTuning.both * this.scale * 0.8;
    for (let i = 0; i < 2; i++) {
      const low = this.reaching(this.feet[i]!, this.x, this.z, leg, hip);
      if (low > most) {
        most = low;
        worst = i;
      }
    }
    return worst;
  }

  /** The foot whose step catches the most of him goes. */
  private begin(gait: Gait, ground: Ground, floorY: number, w: number, ex: number, ez: number): void {
    let best = 0;
    let least = Infinity;
    for (let i = 0; i < 2; i++) {
      const stand = this.feet[1 - i]!;
      const T = this.time(i, gait, 0.45);
      this.aim(i, gait, w, T, ex, ez);
      // What is left between where he will be heading and what he will then stand on.
      const gx = _aim.toX - stand.x;
      const gz = _aim.toZ - stand.z;
      const len = Math.max(gx * gx + gz * gz, 1e-6);
      const u = clamp(((_aim.x - stand.x) * gx + (_aim.z - stand.z) * gz) / len);
      let cost = Math.hypot(_aim.x - stand.x - gx * u, _aim.z - stand.z - gz * u);
      // He stands on the good leg, and does not hop on one foot if the other will do.
      cost += (1 - stand.leg) * 0.35 * this.scale + (i === this.last && this.rest < 0.4 ? 0.14 * this.scale : 0) + (this.feet[i]!.crossing !== 0 ? FootworkTuning.uncross * this.scale : 0);
      if (cost < least) {
        least = cost;
        best = i;
      }
    }
    this.step(best, gait, ground, floorY, w, ex, ez);
  }

  private step(i: number, gait: Gait, ground: Ground, floorY: number, w: number, ex: number, ez: number): void {
    this.aim(i, gait, w, this.time(i, gait, 0.45), ex, ez);
    const f = this.feet[i]!;
    this.lift(i, gait, this.time(i, gait, Math.hypot(_aim.toX - f.x, _aim.toZ - f.z) / this.scale));
    this.land(i, ground, floorY, ex, ez, w, gait);
    this.steps++;
  }

  private lift(i: number, gait: Gait, T: number): void {
    const f = this.feet[i]!;
    f.air = true;
    f.t = 0;
    f.T = T;
    f.fromX = f.toX = f.x;
    f.fromY = f.toY = f.y;
    f.fromZ = f.toZ = f.z;
    f.fromYaw = f.toYaw = f.yaw;
    f.askX = f.askZ = Infinity;
    const a = this.rand() * Math.PI * 2;
    const r = gait.miss * this.scale * Math.sqrt(this.rand());
    f.missX = Math.cos(a) * r;
    f.missZ = Math.sin(a) * r;
    // No two alike: a drag, a stab at it, a high one. Never quicker than he planned, or it would come down short, by his other foot.
    const odd = (this.rand() * 2 - 1) * gait.vary;
    f.T *= 1 + 0.22 * Math.max(odd, 0);
    f.high = 1 + 0.8 * odd;
    f.wide = 0;
    f.plan(true);
    this.last = i;
    this.due = 0;
    this.shift = -1;
  }

  /** A longer step takes longer; standing on the bad leg he is off it as fast as he can be, and the bad one drags. */
  private time(i: number, gait: Gait, length: number): number {
    const hurry = lerp(0.62, 1, this.feet[1 - i]!.leg) * lerp(1.25, 1, this.feet[i]!.leg);
    return Math.max(gait.swing * hurry * (0.72 + 0.62 * Math.min(length, 0.9)) * Math.sqrt(this.scale), (FootworkTuning.peak * Math.min(length, 1) * this.scale) / FootworkTuning.foot);
  }

  /**
   * Where foot `i` has to come down in `left` seconds: under where his weight will be heading by then. Into `_aim`, with
   * that place, `x` and `z`.
   */
  private aim(i: number, gait: Gait, w: number, left: number, ex: number, ez: number): void {
    const s = this.scale;
    const t = FootworkTuning;
    const stand = this.feet[1 - i]!;
    const f = this.feet[i]!;
    // He pushes back with the foot he stands on all the while, as far as it goes.
    const ankle = gait.ankle * s;
    let ox = ex - stand.x;
    let oz = ez - stand.z;
    const off = Math.hypot(ox, oz);
    const held = off > ankle ? ankle / off : 1;
    const grow = Math.exp(w * left);
    const qx = stand.x + ox * held;
    const qz = stand.z + oz * held;
    _aim.x = qx + (ex - qx) * grow;
    _aim.z = qz + (ez - qz) * grow;
    const c = Math.cosh(w * left);
    const h = Math.sinh(w * left) / w;
    const px = qx + (this.x - qx) * c + this.vx * h;
    const pz = qz + (this.z - qz) * c + this.vz * h;
    // Going somewhere, he lets it run on; stopping, the foot goes a little past.
    ox = _aim.x - stand.x;
    oz = _aim.z - stand.z;
    const d = Math.hypot(ox, oz) || 1;
    const going = 1 / (Math.exp(w * gait.swing) - 1);
    const past = Math.min(0.045 * s, d * 0.15) / d;
    let tx = _aim.x + ox * past - this.goX * gait.swing * going + f.missX;
    let tz = _aim.z + oz * past - this.goZ * gait.swing * going + f.missZ;
    // On its own side of the other foot.
    const cos = Math.cos(this.yaw);
    const sin = Math.sin(this.yaw);
    const side = i === 0 ? 1 : -1;
    tx -= stand.x;
    tz -= stand.z;
    let across = (tx * cos - tz * sin) * side;
    let along = tx * sin + tz * cos;
    // Going across the other leg is settled as it lifts: in front of it, behind it, or not at all.
    if (!f.air) {
      const over = across < -0.08 * s && Math.abs(along) < -across * 1.5;
      f.crossing = !over ? 0 : (Math.abs(along) > 0.08 * s ? along : (f.x - stand.x) * sin + (f.z - stand.z) * cos) >= 0 ? 1 : -1;
    }
    if (f.crossing !== 0) {
      along = f.crossing * Math.max(along * f.crossing, t.clear * s);
      across = clamp(across, -t.cross * s, t.wide * s);
    } else across = clamp(across, gait.wide * s, t.wide * s);
    across *= side;
    tx = stand.x + across * cos + along * sin;
    tz = stand.z - across * sin + along * cos;
    // And no further from under him than he can put it, which a bad leg can less.
    const reach = gait.reach * s * lerp(0.6, 1, f.leg);
    ox = tx - px;
    oz = tz - pz;
    const far = Math.hypot(ox, oz);
    if (far > reach) {
      tx = px + (ox * reach) / far;
      tz = pz + (oz * reach) / far;
    }
    // Never onto the other foot.
    ox = tx - stand.x;
    oz = tz - stand.z;
    const room = Math.hypot(ox, oz);
    if (room < gait.wide * s) {
      const k = (gait.wide * s) / Math.max(room, 1e-3);
      tx = stand.x + ox * k;
      tz = stand.z + oz * k;
    }
    _aim.toX = tx;
    _aim.toZ = tz;
  }

  /** Takes up the last `aim` for a foot in the air, if the floor and the walls there let it. */
  private land(i: number, ground: Ground, floorY: number, ex: number, ez: number, w: number, gait: Gait): void {
    const f = this.feet[i]!;
    this.aim(i, gait, w, Math.max(f.T - f.t, 0), ex, ez);
    if (Math.hypot(_aim.toX - f.askX, _aim.toZ - f.askZ) < 0.025) return;
    f.askX = _aim.toX;
    f.askZ = _aim.toZ;
    // As far as a foot gets in that time, and no further.
    const dx = _aim.toX - f.fromX;
    const dz = _aim.toZ - f.fromZ;
    const k = Math.min(1, (FootworkTuning.foot * f.T) / (FootworkTuning.peak * Math.max(Math.hypot(dx, dz), 1e-3)));
    this.put(f, this.feet[1 - i]!, f.fromX + dx * k, f.fromZ + dz * k, ground, floorY);
    f.toYaw = this.yaw;
  }

  /** The nearest place to there, toward the foot he stands on, that has a floor and no wall before it. */
  private put(f: Foot, stand: Foot, x: number, z: number, ground: Ground, floorY: number): void {
    this.find(f, stand, x, z, ground, floorY);
    // The side of the other leg it is going by on, as long as it is not beside it yet.
    if (f.t <= 0 || Math.hypot(f.x - stand.x, f.z - stand.z) > FootworkTuning.pass * this.scale) {
      const off = (stand.x - f.x) * (f.toZ - f.z) - (stand.z - f.z) * (f.toX - f.x);
      f.side = Math.abs(off) > 1e-4 ? Math.sign(off) : f === this.feet[0] ? -1 : 1;
    }
    f.plan(f.t <= 0);
  }

  private find(f: Foot, stand: Foot, x: number, z: number, ground: Ground, floorY: number): void {
    const free = ground.way(this.x, this.z, x, z, floorY);
    if (free < 1) {
      const d = Math.hypot(x - this.x, z - this.z);
      const k = Math.max(0, free - (0.13 * this.scale) / Math.max(d, 0.01));
      x = lerp(this.x, x, k);
      z = lerp(this.z, z, k);
    }
    for (let n = 0; n < 4; n++) {
      const back = n * 0.28;
      const tx = lerp(x, stand.x, back);
      const tz = lerp(z, stand.z, back);
      const y = ground.floor(tx, stand.y, tz);
      if (Number.isNaN(y)) continue;
      f.toX = tx;
      f.toY = y;
      f.toZ = tz;
      return;
    }
    f.toX = f.fromX;
    f.toY = f.fromY;
    f.toZ = f.fromZ;
  }

  private swing(dt: number, i: number, gait: Gait, ground: Ground, floorY: number, w: number, ex: number, ez: number): void {
    const f = this.feet[i]!;
    f.t += dt;
    const u = clamp(f.t / f.T);
    // He goes on correcting it for the first part of the way: the worse he is, the sooner it is on its way for good.
    if (this.shift !== i && u < clamp(0.62 - 2.2 * gait.miss, 0.12, 0.62)) this.land(i, ground, floorY, ex, ez, w, gait);
    const e = u * u * (3 - 2 * u);
    f.go();
    this.pass(f, this.feet[1 - i]!, dt);
    f.yaw = f.fromYaw + Math.atan2(Math.sin(f.toYaw - f.fromYaw), Math.cos(f.toYaw - f.fromYaw)) * e;
    const long = Math.hypot(f.toX - f.fromX, f.toZ - f.fromZ);
    const high = gait.lift * this.scale * lerp(0.45, 1, f.leg) * clamp(0.62 + long / (0.5 * this.scale));
    // Up onto a higher floor early, down onto a lower one late.
    f.y = lerp(f.fromY, f.toY, f.toY > f.fromY ? smoothstep(0, 0.55, u) : smoothstep(0.45, 1, u));
    f.up = high * f.high * Math.sin(Math.PI * Math.pow(u, 0.85));
    f.dip = 0.5 * Math.sin(Math.PI * Math.min(1, u * 1.7)) * clamp(long / (0.5 * this.scale)) - 0.18 * smoothstep(0.55, 0.85, u) * (1 - smoothstep(0.92, 1, u));
    if (f.t < f.T) return;
    f.air = false;
    f.x = f.toX;
    f.y = f.toY;
    f.z = f.toZ;
    f.yaw = f.toYaw;
    f.up = f.dip = 0;
    this.rest = 0;
    this.shift = -1;
  }

  /** Round the leg he stands on, not through it. */
  private pass(f: Foot, stand: Foot, dt: number): void {
    const dx = f.toX - f.fromX;
    const dz = f.toZ - f.fromZ;
    const len = Math.max(Math.hypot(dx, dz), 1e-3);
    const room = FootworkTuning.pass * this.scale;
    const rx = f.x - stand.x;
    const rz = f.z - stand.z;
    const along = (rx * dx + rz * dz) / len;
    const near = len > room && Math.abs(along) < room;
    const over = near ? Math.max(0, Math.sqrt(room * room - along * along) - (f.side * (rz * dx - rx * dz)) / len) : 0;
    f.wide = damp(f.wide, Math.min(over, 2 * room) * f.side, 22, dt);
    f.x -= (dz / len) * f.wide;
    f.z += (dx / len) * f.wide;
  }

  /** At rest: a foot that is not where it belongs is put there, once his weight is on the other one. */
  private settle(gait: Gait, ground: Ground, floorY: number, w: number, ex: number, ez: number): void {
    if (this.shift < 0) {
      if (this.rest < gait.pause || this.since < gait.pause) return;
      if (gait.search > 0 && !this.resting && this.rest > this.seek) {
        const f = this.feet[this.last === 0 ? 1 : 0]!;
        f.seekX = (this.rand() - 0.5) * 2 * gait.search * this.scale;
        f.seekZ = (this.rand() - 0.5) * 2 * gait.search * this.scale;
        this.seek = 0.9 + 1.4 * this.rand();
      }
      // Leaning on something, a foot stays where it is until it is well out of place.
      let worst = FootworkTuning.home * this.scale * (this.resting ? 3.2 : 1);
      for (let i = 0; i < 2; i++) {
        const off = this.astray(i);
        if (off <= worst) continue;
        worst = off;
        this.shift = i;
      }
      this.due = 0;
      return;
    }
    const i = this.shift;
    const stand = this.feet[1 - i]!;
    // Leaning over onto it takes a moment: that is the shift of weight before a step.
    if (Math.hypot(ex - stand.x, ez - stand.z) > gait.ankle * this.scale * 0.8 && this.rest < gait.pause + 0.9) return;
    const f = this.feet[i]!;
    const [hx, hz] = this.belongs(i);
    f.crossing = 0;
    this.lift(i, gait, this.time(i, gait, Math.hypot(hx - f.x, hz - f.z) / this.scale) * 1.25);
    this.put(f, stand, hx + f.missX, hz + f.missZ, ground, floorY);
    f.toYaw = this.yaw;
    this.shift = i;
    this.steps++;
  }

  /** Where a foot belongs: about the middle of both as they are, so he stands where he has ended up. */
  belongs(i: number): readonly [number, number] {
    const f = this.feet[i]!;
    const o = this.feet[1 - i]!;
    const cos = Math.cos(this.yaw);
    const sin = Math.sin(this.yaw);
    const x = f.homeX + f.seekX - o.homeX - o.seekX;
    const z = f.homeZ + f.seekZ - o.homeZ - o.seekZ;
    _home[0] = o.x + x * cos + z * sin;
    _home[1] = o.z - x * sin + z * cos;
    return _home;
  }

  /** How far a foot is from where it belongs, its turn counted in. */
  astray(i: number): number {
    const f = this.feet[i]!;
    const [x, z] = this.belongs(i);
    const turn = this.yaw - f.yaw;
    return Math.hypot(x - f.x, z - f.z) + Math.max(0, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) - 0.25) * 0.3;
  }

  /** On two feet that are where they belong, going nowhere. */
  get still(): boolean {
    const [L, R] = this.feet;
    return !L.air && !R.air && this.shift < 0 && this.shoved < 0.05 && this.sink < 0.02 && Math.hypot(this.vx, this.vz) < 0.12
      && Math.max(this.astray(0), this.astray(1)) < FootworkTuning.home * this.scale * 1.3;
  }

  /** On two feet and in hand, whatever they are doing. */
  get caught(): boolean {
    return !this.feet[0].air && !this.feet[1].air && this.shoved < 0.05 && this.due <= 0;
  }

  /** What the legs do under him: how low he has to go to reach the ground with them, and whether they hold. */
  private carry(dt: number, gait: Gait, vigour: number, leg: number, hip: number): void {
    const t = FootworkTuning;
    const s = this.scale;
    let need = Infinity;
    let both = 0;
    let holds = 0;
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i]!;
      if (f.air) continue;
      const low = this.reaching(f, this.x, this.z, leg, hip);
      need = Math.min(need, low);
      both = Math.max(both, low);
      if (low < t.drop * s) holds += f.leg;
    }
    // About to come down on the other one, that one counts: his hips are on their way down to it before it lands.
    for (const f of this.feet) {
      if (!f.air) continue;
      const d = Math.hypot(this.x - f.toX, this.z - f.toZ);
      const low = hip + this.floorY - f.toY - (d < leg ? Math.sqrt(leg * leg - d * d) : 0);
      both = Math.max(both, low * smoothstep(0.35, 0.8, f.t / f.T));
      if (f.T - f.t < 0.07) need = Math.min(need, low);
    }
    this.drop = damp(this.drop, clamp(Math.max(need, Math.min(both, t.both * s)), 0, t.drop * s), 14, dt);
    const load = 1 + t.brake * (this.vx * this.vx + this.vz * this.vz);
    const hold = gait.legs * holds * (0.6 + 0.4 * clamp(vigour)) + (this.prop ? t.propLegs * this.prop.load : 0);
    this.sinkV = Math.max(this.sinkV + (load - hold) * t.fold * s * dt, -0.55 * s);
    this.sink += this.sinkV * dt;
    if (this.sink <= 0) this.sink = this.sinkV = 0;
    if (need > t.drop * s) this.lost = 'momentum';
    else if (this.sink > t.sink * s) this.lost = 'sunk';
  }

  /** Where he thinks his weight is, less where it is: it wanders, slowly, and never in the same round twice. */
  private misjudge(size: number, roll: number): void {
    if (size <= 0 && roll <= 0) {
      this.balX = this.balZ = this.rollX = this.rollZ = 0;
      return;
    }
    const c = this.clock;
    const swell = 0.55 + 0.45 * Math.sin(0.83 * c + 1.1 * Math.sin(0.31 * c));
    this.balX = size * swell * Math.sin(1.13 * c + 1.4 * Math.sin(0.37 * c));
    this.balZ = size * swell * Math.sin(0.89 * c + 2 + 1.7 * Math.sin(0.43 * c + 1));
    // It carries him off as well: a lurch one way, a shuffle, a lurch another.
    const t = FootworkTuning;
    const go = roll * lerp(t.drift, 1, smoothstep(-0.7, 0.5, Math.sin(0.97 * c + 1.3 * Math.sin(0.41 * c + 2))));
    const way = 2.6 * Math.sin(0.43 * c) + 1.9 * Math.sin(0.27 * c + 1);
    this.rollX = go * Math.sin(this.yaw + way);
    this.rollZ = go * Math.cos(this.yaw + way);
  }
}

const _p = { x: 0, z: 0 };
const _aim = { x: 0, z: 0, toX: 0, toZ: 0 };
const _home: [number, number] = [0, 0];

const _to = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _m = new THREE.Matrix4();

/**
 * Two bones from a hip to an ankle, the knee toward `pole`, all in the world: the turns of a thigh and a shin that hang
 * straight down when unturned. A leg that does not reach points there, straight; gives back how far it falls short.
 */
export function bendLeg(hip: THREE.Vector3, ankle: THREE.Vector3, pole: THREE.Vector3, upper: number, lower: number, thigh: THREE.Quaternion, shin: THREE.Quaternion): number {
  _to.copy(ankle).sub(hip);
  const far = Math.max(_to.length(), 1e-4);
  _to.divideScalar(far);
  const d = clamp(far, Math.abs(upper - lower) + 0.05, (upper + lower) * 0.997);
  _pole.copy(pole).addScaledVector(_to, -pole.dot(_to));
  if (_pole.lengthSq() < 1e-6) _pole.set(0, 1, 0);
  _pole.normalize();
  const open = Math.acos(clamp((upper * upper + d * d - lower * lower) / (2 * upper * d), -1, 1));
  const shut = Math.acos(clamp((lower * lower + d * d - upper * upper) / (2 * lower * d), -1, 1));
  _x.crossVectors(_pole, _to).normalize();
  for (const [q, a] of [[thigh, open], [shin, -shut]] as const) {
    _y.copy(_to).multiplyScalar(-Math.cos(a)).addScaledVector(_pole, -Math.sin(a));
    q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z.crossVectors(_x, _y)));
  }
  return far - d;
}
