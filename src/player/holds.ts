/**
 * Where the hands and boots are in the world while the body is on something: a wall, a lip, a pole, the top of a post.
 *
 * `moveAnim.ts` says when a hand is on a move and how much of it (its weights are on the screen's clock). This says on what:
 * a point on the real surface, the way the back of the hand faces and the way the fingers run. The first-person rig turns that
 * into the view every frame (`viewmodels/bodyView.ts`), so a hand on a wall stays on the wall whatever the view does, and
 * goes out of the picture when the player looks away from it.
 *
 * Hands climb by holding on. A hold is a fixed point in the world: the body goes up past it, and the hand lets go and reaches
 * for the next one when it has been left behind. Contacts that slide (a palm down a wall, a glove round a pole) ride with the
 * body instead.
 */
import * as THREE from 'three';
import type { BodyHolds, LimbHold } from '../core/contracts';
import { clamp, lerp, smoothstep } from '../core/math';
import { newSweepHit, type CapsuleWorld } from './collide';
import type { Player } from './Player';
import { MOVE } from './tuning';

const UP = new THREE.Vector3(0, 1, 0);
/** Seconds a hand or a boot takes to its next hold, and how far off the surface it swings on the way, metres. */
const REACH = 0.1;
const LIFT = 0.11;
/** Heights over the feet: where a climbing hand takes hold, and where it lets go. */
const GRAB = 2.08;
const LET_GO = 1.12;
/** A hand along a lip moves on when it is this far from where it hangs best. */
const SHIMMY_SLACK = 0.26;

class Limb implements LimbHold {
  readonly p = new THREE.Vector3();
  readonly back = new THREE.Vector3(0, 1, 0);
  readonly along = new THREE.Vector3(0, 0, -1);
  curl = 0;
  on = false;
  keep = false;
  /** The hold it is on or going to. A new one is a reach. */
  private key = NaN;
  private t = 1;
  private time = REACH;
  private lift = LIFT;
  /** Where the reach started, from the body, so that a hand let go of travels with it. */
  private readonly from = new THREE.Vector3();
  private readonly fromBack = new THREE.Vector3();
  private readonly fromAlong = new THREE.Vector3();
  private fromCurl = 0;
  readonly goal = new THREE.Vector3();
  readonly goalBack = new THREE.Vector3();
  readonly goalAlong = new THREE.Vector3();
  private goalCurl = 0;

  /** On a hold this frame: `goal*` is where. A key not seen last frame is reached for over `time` seconds, `lift` off it. */
  hold(key: number, curl: number, time = REACH, lift = LIFT): void {
    this.goalCurl = curl;
    if (key === this.key && this.on) return;
    this.key = key;
    this.keep = false;
    this.time = time;
    this.lift = lift;
    if (this.on) this.t = 0;
    else {
      // Nothing held the limb: it comes to the hold with the weight of the move, from just off it.
      this.t = 1;
      this.on = true;
    }
  }

  /** Remembers where a reach starts. Called before the goal moves, with the body where it was. */
  mark(body: THREE.Vector3): void {
    if (this.t > 0) return;
    this.from.copy(this.p).sub(body);
    this.fromBack.copy(this.back);
    this.fromAlong.copy(this.along);
    this.fromCurl = this.curl;
  }

  step(dt: number, body: THREE.Vector3): void {
    if (!this.on) return;
    if (this.t === 0) this.mark(body);
    this.t = Math.min(1, this.t + dt / this.time);
    if (this.t >= 1) {
      this.p.copy(this.goal);
      this.back.copy(this.goalBack);
      this.along.copy(this.goalAlong);
      this.curl = this.goalCurl;
      return;
    }
    // Off quickly, there early: the hand is on the hold for the last of it, not arriving as the next one starts.
    const k = 1 - (1 - this.t) ** 3;
    this.p.copy(this.from).add(body).lerp(this.goal, k).addScaledVector(this.goalBack, this.lift * Math.sin(Math.PI * k));
    this.back.copy(this.fromBack).lerp(this.goalBack, k).normalize();
    this.along.copy(this.fromAlong).lerp(this.goalAlong, k).normalize();
    // The fingers open to let go and close on the hold.
    this.curl = lerp(this.fromCurl, this.goalCurl, k) * (1 - 0.75 * Math.sin(Math.PI * k));
  }

  off(): void {
    this.on = false;
    this.key = NaN;
    this.t = 1;
  }
}

type Mode = '' | 'climb' | 'cling' | 'wallrun' | 'hang' | 'pipe' | 'mantle' | 'perch';

export class Holds implements BodyHolds {
  readonly handL = new Limb();
  readonly handR = new Limb();
  readonly footL = new Limb();
  readonly footR = new Limb();
  readonly hip = new THREE.Vector3();
  readonly side = new THREE.Vector3(1, 0, 0);

  private readonly limbs = [this.handL, this.handR, this.footL, this.footR];
  private readonly hit = newSweepHit();
  private readonly o = new THREE.Vector3();
  private readonly d = new THREE.Vector3();
  /** Out of the surface, along it to the right as the body faces it, and the point on it level with the feet. */
  private readonly n = new THREE.Vector3();
  private readonly r = new THREE.Vector3();
  private readonly at = new THREE.Vector3();
  private mode: Mode = '';
  private keys = 0;
  /** Heights of the climbing holds, and the lateral place of the ones along a lip. */
  private readonly y = [0, 0, 0, 0];
  private readonly x = [0, 0];
  private readonly lipFrom = new THREE.Vector3();
  private step = 0;
  /** Looking along the wall: +1 to the right of facing it, -1 to the left, 0 at it or away. The hand goes on it ahead of the look. */
  private zone = 0;

  constructor(private readonly world: () => CapsuleWorld) {}

  reset(): void {
    this.mode = '';
    for (const l of this.limbs) l.off();
  }

  /** Frame's end, with `player.position` where the picture has it. */
  update(dt: number, p: Player): void {
    const mode: Mode = !p.alive || p.parked ? '' : p.mantling ? 'mantle' : p.hanging ? 'hang' : p.pipeClimbing ? 'pipe'
      : p.climbing ? 'climb' : p.clinging ? 'cling' : p.wallRunning ? 'wallrun' : p.perching ? 'perch' : '';
    const fresh = mode !== this.mode;
    this.mode = mode;
    // A move that is over leaves the hands where they were, in the world, while its weight fades: they push off what they held.
    if (mode === '') {
      this.side.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    } else {
      switch (mode) {
        case 'climb': this.wall(p, p.climbNormal); this.climb(p, fresh); break;
        case 'cling': this.wall(p, p.climbNormal); this.cling(); break;
        case 'wallrun': this.wall(p, p.wallNormal); this.run(p); break;
        case 'hang': this.wall(p, p.hangNormal); this.hang(p, fresh); break;
        case 'pipe': this.pole(p, fresh); break;
        case 'mantle': this.mantle(p, fresh); break;
        case 'perch': this.perch(p, fresh); break;
      }
      this.side.copy(this.r);
    }
    this.hip.copy(p.position);
    this.hip.y += Math.min(0.95, p.eye.y - p.position.y - 0.45);
    for (const l of this.limbs) l.step(dt, p.position);
  }

  // --- Surfaces --------------------------------------------------------------------------------------------------

  /** The face with flat normal `n`: its frame, and the point on it nearest the body, whatever stands proud or set back. */
  private wall(p: Player, n: THREE.Vector3): void {
    this.n.set(n.x, 0, n.z).normalize();
    // To the right with the back to the open: up crossed with out of the wall.
    this.r.set(this.n.z, 0, -this.n.x);
    this.at.copy(p.position).addScaledVector(this.n, -(MOVE.radius + MOVE.skin));
    const along = -Math.sin(p.yaw) * this.r.x - Math.cos(p.yaw) * this.r.z;
    // It takes a real turn to move the hand and a real turn back: glancing about leaves it where it is.
    if (Math.abs(along) > 0.68) this.zone = Math.sign(along);
    else if (Math.abs(along) < 0.45) this.zone = 0;
  }

  /** The surface behind `goal` seen from the body's side, within `reach`: a hand goes on what is there, not on the plane. */
  private press(l: Limb, reach: number): void {
    this.o.copy(l.goal).addScaledVector(this.n, 0.35);
    this.d.copy(this.n).negate();
    if (this.world().castRay(this.o, this.d, 0.35 + reach, this.hit) && this.hit.toi > 0.02) l.goal.copy(this.hit.point);
  }

  /** A palm or a sole flat on the face: at `along` metres to the right of the body and `up` over the feet. */
  private flat(l: Limb, along: number, y: number, lean = 0.2): void {
    l.goal.copy(this.at).addScaledVector(this.r, along);
    l.goal.y = y;
    l.goalBack.copy(this.n);
    l.goalAlong.copy(UP).addScaledVector(this.r, -Math.sign(along) * lean).normalize();
  }

  // --- Moves -----------------------------------------------------------------------------------------------------

  /**
   * Hand over hand, one pull a step: the hand of this step reaches high and takes hold, and the body goes up past the other.
   * The boots push up the wall under it the same way, crosswise.
   */
  private climb(p: Player, fresh: boolean): void {
    const feet = p.position.y;
    const step = Math.floor(clamp(p.climbProgress) * MOVE.climbSteps - 1e-6);
    // Going up fast off the jump, the reach is for where the body will be.
    const lead = clamp(p.velocity.y, 0, 12) * 0.032;
    if (fresh) {
      // The free hand is up there first. The other has a gun to be rid of, and takes the second pull.
      this.y[0] = feet + GRAB + 0.12 + lead;
      this.y[1] = feet + 1.72;
      this.y[2] = feet + 0.3;
      this.y[3] = feet + 0.62;
      this.keys += 4;
      this.step = 0;
    } else if (step !== this.step) {
      this.step = step;
      // Odd steps are the right hand's, with the left boot, and even ones the left's. With a sheath in the right, all are the left's.
      const hand = step % 2 === 0 || p.oneHanded ? 0 : 1;
      this.y[hand] = feet + GRAB + 0.05 + lead;
      this.y[2 + (1 - hand)] = feet + 0.72;
      this.keys += 2;
    }
    this.climbLimbs(p, 0.21, 0.17, 0, 0.08);
  }

  private readonly key = [0, 0, 0, 0];

  private climbLimbs(p: Player, hands: number, boots: number, curl: number, time: number): void {
    const feet = p.position.y;
    for (let i = 0; i < 4; i++) {
      const l = this.limbs[i]!;
      const hand = i < 2;
      // Left behind (a lip gave the climb another pull, a long carry off the jump): on to the next hold.
      if (hand ? this.y[i]! < feet + 0.35 : this.y[i]! < feet - 0.35) this.y[i] = hand ? feet + GRAB : feet + 0.6;
      const key = Math.round(this.y[i]! * 1000);
      const s = i % 2 === 0 ? -1 : 1;
      this.flat(l, s * (hand ? hands : boots), this.y[i]!, hand ? 0.2 : 0);
      if (!hand) l.goalAlong.copy(UP);
      this.press(l, 0.5);
      if (key !== this.key[i]) this.key[i] = key;
      l.hold(key, curl, time, hand ? LIFT : 0.07);
    }
  }

  /** Both palms flat and the boots braced, sliding down with the body. */
  private cling(): void {
    const y = this.at.y;
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1;
      const l = this.limbs[i]!;
      // The hand on the wall's side of the look, set down ahead of it. A new place is a reach, not a slide.
      const ahead = this.zone === -s;
      this.flat(l, ahead ? this.zone * 0.52 : s * 0.25, y + (ahead ? 1.42 : 1.52 + s * 0.05), ahead ? -0.5 : 0.28);
      this.press(l, 0.3);
      l.hold(-10 - i - (ahead ? 4 : 0), 0, 0.14);
      const f = this.limbs[2 + i]!;
      this.flat(f, s * 0.17, y + 0.38 + (i === 0 ? 0.24 : 0), 0);
      this.press(f, 0.3);
      f.hold(-12 - i, 0, 0.12, 0.05);
    }
  }

  /** The hand on the wall's side runs along it, a little ahead of the shoulder. The boots stride up it. */
  private run(p: Player): void {
    // Along the way of the run, not to the right of the wall.
    const v = p.velocity;
    const way = v.x * this.r.x + v.z * this.r.z >= 0 ? 1 : -1;
    const ph = p.stridePhase * Math.PI;
    for (let i = 0; i < 2; i++) {
      const l = this.limbs[i]!;
      l.goal.copy(this.at).addScaledVector(this.r, way * (0.5 + 0.05 * Math.cos(ph)));
      l.goal.y += 1.4 + 0.03 * Math.sin(ph * 2) - p.wallFatigue * 0.14;
      l.goalBack.copy(this.n);
      l.goalAlong.copy(this.r).multiplyScalar(way * 0.8).addScaledVector(UP, 0.6).normalize();
      this.press(l, 0.5);
      l.hold(-20 - i, 0, 0.09, 0.04);
      // Half a stride apart: down on the wall ahead, back past the hip, and through again off it.
      const u = (p.stridePhase / 2 + i / 2) % 1;
      const stance = u < 0.55;
      const k = stance ? u / 0.55 : (u - 0.55) / 0.45;
      const f = this.limbs[2 + i]!;
      f.goal.copy(this.at).addScaledVector(this.r, way * lerp(stance ? 0.62 : -0.5, stance ? -0.5 : 0.62, k))
        .addScaledVector(this.n, stance ? 0 : 0.26 * Math.sin(Math.PI * k));
      f.goal.y += 0.16 + i * 0.16 + (stance ? 0 : 0.12 * Math.sin(Math.PI * k));
      f.goalBack.copy(this.n);
      f.goalAlong.copy(this.r).multiplyScalar(way).addScaledVector(UP, 0.35).normalize();
      f.hold(-22 - i, 0, 0.06, 0);
    }
  }

  /** Fingers over the lip. Along it they go hand over hand, each fixed to the stone until the body has gone past it. */
  private hang(p: Player, fresh: boolean): void {
    const top = p.hangTopY;
    if (fresh) {
      this.lipFrom.copy(this.at);
      this.x[0] = -0.24;
      this.x[1] = 0.24;
      this.keys += 2;
    }
    // Metres the body is along the lip from where it caught it, so a hold can be a place on it.
    const s = (this.at.x - this.lipFrom.x) * this.r.x + (this.at.z - this.lipFrom.z) * this.r.z;
    for (let i = 0; i < 2; i++) {
      const rest = this.zone === (i === 0 ? 1 : -1) ? this.zone * 0.5 : i === 0 ? -0.24 : 0.24;
      const off = this.x[i]! - s - rest;
      if (Math.abs(off) > (Math.abs(off) > 1.2 ? 0 : SHIMMY_SLACK)) {
        this.x[i] = s + rest - Math.sign(off) * SHIMMY_SLACK * 0.92;
        this.keys++;
        this.key[i] = -100 - this.keys;
      }
      const l = this.limbs[i]!;
      l.goal.copy(this.at).addScaledVector(this.r, this.x[i]! - s).addScaledVector(this.n, -0.045);
      l.goal.y = top - 0.005;
      // Over the edge: the palm on the stone, the wrist under it.
      l.goalBack.copy(UP).multiplyScalar(0.82).addScaledVector(this.n, 0.58).normalize();
      l.goalAlong.copy(this.n).multiplyScalar(-0.86).addScaledVector(UP, 0.5).normalize();
      l.hold(fresh ? (this.key[i] = -100 - this.keys - i * 0.5) : this.key[i]!, 0.6, 0.13, 0.08);
      const f = this.limbs[2 + i]!;
      this.flat(f, (i === 0 ? -1 : 1) * 0.17, this.at.y + 0.3 + i * 0.22, 0);
      this.press(f, 0.4);
      f.hold(-30 - i, 0, 0.16, 0.06);
    }
  }

  /** The surface of the pole at `y`, on the side of it `turn` radians round from the body: where a hand or a boot closes on it. */
  private round(l: Limb, p: Player, turn: number, y: number): void {
    const out = p.pipeNormal;
    const c = Math.cos(turn), s = Math.sin(turn);
    const dx = out.x * c - out.z * s, dz = out.x * s + out.z * c;
    const far = p.pipeRadius + 0.3;
    const x = p.pipeCentre.x, z = p.pipeCentre.z;
    this.o.set(x + dx * far, y, z + dz * far);
    this.d.set(-dx, 0, -dz);
    if (this.world().castRay(this.o, this.d, far, this.hit) && this.hit.toi > 0.02) {
      l.goal.copy(this.hit.point);
      l.goalBack.set(this.hit.normal.x, 0, this.hit.normal.z).normalize();
    } else {
      l.goal.set(x + dx * p.pipeRadius * 0.7, y, z + dz * p.pipeRadius * 0.7);
      l.goalBack.set(dx, 0, dz);
    }
    // Round the far side of it, away from the body.
    const w = Math.sign(turn);
    l.goalAlong.set(-l.goalBack.z * w, 0, l.goalBack.x * w);
    if (l.goalAlong.x * out.x + l.goalAlong.z * out.z > 0) l.goalAlong.negate();
  }

  /**
   * A fist closed round a thin one, as on a rope: the back of the hand to the body, the fingers across the front of it and round
   * the side. (Round the far side, where a real hand also goes, they would be drawn over the pole and look like nothing.) Maps
   * give a lamp post a square box fatter than the post that is seen, so the fist closes on the middle and not on the box.
   */
  private fist(l: Limb, p: Player, side: number, y: number): void {
    const near = Math.min(0.055, p.pipeRadius * 0.5);
    l.goal.set(p.pipeCentre.x, y, p.pipeCentre.z).addScaledVector(this.n, near);
    l.goalBack.copy(this.n).addScaledVector(this.r, side * 0.32).normalize();
    l.goalAlong.copy(this.r).multiplyScalar(-side).addScaledVector(UP, 0.42).normalize();
  }

  /**
   * Hands closed round it, one over the other, the knees and boots clamping it below. A thin one is a grip. One too fat to
   * close a hand on is hugged, a palm on either side.
   */
  private pole(p: Player, fresh: boolean): void {
    const out = p.pipeNormal;
    this.n.set(out.x, 0, out.z).normalize();
    this.r.set(this.n.z, 0, -this.n.x);
    this.at.copy(p.position);
    const feet = p.position.y;
    const width = p.pipeRadius * Math.SQRT2;
    const thin = 1 - smoothstep(0.3, 0.5, width);
    const curl = thin > 0.5 ? 1 : 0.12;
    const up = p.pipeVy > 0.5;
    if (fresh) {
      this.y[0] = feet + 1.5;
      this.y[1] = feet + 1.86;
      this.y[2] = feet + 0.24;
      this.y[3] = feet + 0.5;
      this.keys++;
    }
    for (let i = 0; i < 4; i++) {
      const l = this.limbs[i]!;
      const hand = i < 2;
      if (up) {
        // Held until it is left behind, then the next one, over the other hand.
        const other = this.y[hand ? 1 - i : 5 - i]!;
        if (hand && this.y[i]! < feet + LET_GO) this.y[i] = Math.max(feet + 1.92, p.oneHanded ? 0 : other + 0.3);
        if (!hand && this.y[i]! < feet + 0.02) this.y[i] = Math.max(feet + 0.62, other + 0.18);
      } else {
        // Holding on or sliding: the gloves ride with the body, near the chest.
        // On one too fat to grip, a palm flat on the front of it, at the chest: reached round, it is all sleeve.
        const rest = hand ? (thin > 0.5 ? (i === 0 ? 1.44 : 1.74) : 1.3) : (i === 2 ? 0.24 : 0.5);
        const y = this.y[i]! - feet;
        this.y[i] = feet + (Math.abs(y - rest) > (thin > 0.5 ? 0.5 : 0.05) || p.pipeVy < -0.5 ? rest : y);
      }
      // As the body faces the pole, its right is the pole's `r` side: the turn from `out` toward it.
      const s = i % 2 === 0 ? 1 : -1;
      if (hand && thin > 0.5) this.fist(l, p, -s, this.y[i]!);
      else this.round(l, p, s * (!hand ? 0.75 : up ? 0.95 : 0.42), this.y[i]!);
      // On the front of it the fingers point up, not round.
      if (hand && thin <= 0.5 && !up) l.goalAlong.copy(UP).addScaledVector(this.r, s * 0.25).normalize();
      const sliding = p.pipeVy < -0.5 || !up;
      const key = sliding ? -40 - i : Math.round(this.y[i]! * 1000) + 0.25;
      if (!hand) l.goalAlong.copy(UP).addScaledVector(this.n, -0.25).normalize();
      l.hold(key, hand ? curl : 0, hand ? 0.11 : 0.12, hand ? 0.09 : 0.05);
    }
  }

  /** A hand on the edge of the ledge, where it is, until the body is up over it. The other joins it on a post. */
  private mantle(p: Player, fresh: boolean): void {
    if (fresh) {
      const from = p.mantleFace;
      this.n.set(-from.dirX, 0, -from.dirZ);
      this.r.set(this.n.z, 0, -this.n.x);
      this.at.set(from.x, p.mantleTopY, from.z);
      const post = from.post;
      for (let i = 0; i < 2; i++) {
        const s = i === 0 ? -1 : 1;
        const l = this.limbs[i]!;
        l.goal.copy(this.at).addScaledVector(this.r, s * (post ? 0.09 : 0.27)).addScaledVector(this.n, -0.06);
        l.goalBack.copy(UP);
        l.goalAlong.copy(this.n).negate().addScaledVector(this.r, -s * 0.25).normalize();
        l.hold(-200 - ++this.keys, 0.4, 0.07, 0.05);
        l.keep = true;
      }
    }
    // The knee comes up and the boot goes on the edge, then the other trails after it.
    const t = p.mantleProgress;
    for (let i = 0; i < 2; i++) {
      const f = this.limbs[2 + i]!;
      const up = smoothstep(i === 1 ? 0.25 : 0.55, i === 1 ? 0.7 : 1, t);
      f.goal.copy(this.at).addScaledVector(this.r, (i === 0 ? -1 : 1) * 0.15).addScaledVector(this.n, lerp(0.02, -0.12, up));
      f.goal.y = lerp(p.position.y + 0.35, p.mantleTopY, up);
      f.goalBack.copy(this.n).lerp(UP, up).normalize();
      f.goalAlong.copy(UP).lerp(this.d.copy(this.n).negate(), up).normalize();
      f.hold(-50 - i, 0, 0.08, 0.04);
    }
  }

  /** Boots side by side on the end of the post, and a hand down on it between them as the weight comes on. */
  private perch(p: Player, fresh: boolean): void {
    if (fresh) {
      // Facing the way he came over it. The body stays square to that while the head looks round.
      this.r.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
      this.n.set(Math.sin(p.yaw), 0, Math.cos(p.yaw));
    }
    this.at.set(p.position.x, p.perchTopY, p.position.z);
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1;
      const l = this.limbs[i]!;
      l.goal.copy(this.at).addScaledVector(this.r, s * 0.05).addScaledVector(this.n, -0.05);
      l.goalBack.copy(UP);
      l.goalAlong.copy(this.n).negate();
      l.hold(-60 - i, 0.5, 0.09, 0.05);
      const f = this.limbs[2 + i]!;
      f.goal.copy(this.at).addScaledVector(this.r, s * 0.1).addScaledVector(this.n, -0.02);
      f.goalBack.copy(UP);
      f.goalAlong.copy(this.n).negate().addScaledVector(this.r, s * 0.3).normalize();
      f.hold(-62 - i, 0, 0.1, 0.05);
    }
  }
}
