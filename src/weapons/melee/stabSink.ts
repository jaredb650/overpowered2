/**
 * The katana's stab run into a body (owner, 2026-12-05: "an actual thrust: you're stabbing through them and you pull your
 * blade out of them"). Melee hides most of the blade inside the body it met (Rig.setSink), and at the pull-out blood comes
 * out of the wound along the blade's line with a wet tear, and the blade comes back bloodier.
 *
 * Every time here is a share of the stab move, so the clip's own timing (models/swordClip.ts: the thrust out, held, ripped
 * back) can be matched by changing three numbers in this one place. The flurry's last stab and the cleave in the floor keep
 * Melee's SINK.
 */
import * as THREE from 'three';
import type { CharacterInstance, CorpseHit, Ctx, DamageInfo } from '../../core/contracts';
import { clamp, rand } from '../../core/math';
import { STAB_HOLE, isStabBone } from '../../gore/stabHole';
import { HumanoidBone as H, type GoreRegion } from '../../characters/rig';
import { FLURRY_STABS } from '../viewmodels/models/swordClip';

export const STAB_SINK = {
  /**
   * Metres of the 0.86 m blade hidden in a body the stab hit, and one it killed: most of it, the guard and a hand's width of
   * steel left in view.
   */
  hit: 0.6,
  kill: 0.7,
  /**
   * Share of the move the blade takes to go all the way in, from the frame it meets the body: fast, slowing as it buries
   * (48 ms of the 0.4 s stab; 0.08 of the old 0.26 s one sank 0.67 m in one frame).
   */
  enter: 0.12,
  /** Share of the move up to which it stays in: 0.25 s after the tip arrives (at 0.2), so a body held on it reads (330 ms of 400). */
  hold: 0.825,
  /** Share of the move by which it is all the way out: ripped back, quick (330 to 374 ms of 400). */
  withdraw: 0.935,
  /** The pull-out. Blood out of the wound back along the blade (fx.bloodJet intensity), on a hit and on a kill. */
  spurt: { hit: 0.75, kill: 1.15 },
  /**
   * Its sound is not played here (owner, 2026-12-06: "we don't stick them anymore"): the pull-out's tear `katana_stab_rip` comes
   * right after the stab's chop, as one sound at the contact (catalog `katana_stab_in_out`, Melee.ts `contactSound`).
   */
  /** Blood the blade comes out with (Rig.spatter, blade): on top of what every blow of a blade leaves. */
  blade: { hit: 0.3, kill: 0.55 },
  /**
   * A stab that kills keeps the body on the blade until the pull-out (owner, 2026-12-05), then it comes off with the pull:
   * `cap` seconds at most however the move goes; let go plainly (no pull) once the held part is `slip` metres from where the
   * blade has it (the player was thrown, or the body caught on something); the pull-out sends it `back` m/s toward the player,
   * flat, and `down` m/s down; while held the part moves at most `speed` m/s to keep its place, and the rest of the body takes
   * `share` of that and hangs with `float` of its weight taken off.
   */
  held: { cap: 0.5, slip: 0.9, back: 2.4, down: 0.6, speed: 14, share: 0.55, float: 0.35 },
} as const;

/**
 * The flurry held on the blade like the stab (owner, 2026-12-06: "When in our regular stab you hold the body on the blade,
 * can we do that for the flurry stabs?"). Each of stabs 1 to 5 runs `hit` metres of blade into a man it does not kill and
 * `kill` into one it kills or already holds, in as the thrust ends and out as the hands cross back to the next (0.22 m along
 * its line, models/swordClip.ts `FLURRY_STABS`): the flurry's short stabs, against the stab's 0.6 and 0.7. The last stab keeps
 * Melee's SINK and its pull-out at 0.9 of the move.
 *
 * Stabs 1 to 5 push nothing (`force`: a strike's force of 0 is read as the type's default, so the least that is not 0): the
 * man stays where the first stab met him and all six land at the same distance. A body a stab killed stays carried on the
 * blade (StabHold) up to `cap` seconds, the whole move, until the last stab's pull-out throws it off as the stab's does. A
 * living man is let go by the last stab with a push of `release` newton-seconds along the blade, as every stab pushes:
 * about 0.8 m/s on a Trooper (70 health; enemies/damage.ts, 1.35 m/s per newton-second per health), 0.1 m. Not toward the
 * player: a hit's push is also the line its stab hole is bored along (gore/stabHole.ts), and turned round it bored the
 * hole out into the air in front of him.
 */
export const FLURRY_SINK = { hit: 0.2, kill: 0.24, force: 1e-3, release: 40, cap: 0.75 } as const;

/**
 * Metres of blade hidden at share `share` of the flurry by its stab `j` (0 to 4) gone `depth` metres into a body: in over the
 * last half of the thrust, held through the stick, out as the hands cross back to the next stab's thrust.
 */
export function flurrySinkDepth(depth: number, j: number, share: number): number {
  const F = FLURRY_STABS;
  if (depth <= 0 || j < 0 || j >= F.out.length - 1) return 0;
  const out = F.out[j]!;
  const from = out - F.thrust / 2;
  const held = out + F.stick;
  const gone = F.out[j + 1]! - F.thrust;
  if (share <= from || share >= gone) return 0;
  if (share < out) {
    const u = (share - from) / (out - from);
    return depth * (1 - (1 - u) * (1 - u));
  }
  if (share <= held) return depth;
  const left = 1 - (share - held) / (gone - held);
  return depth * left * left * (3 - 2 * left);
}

/**
 * Metres of blade hidden `share` of the way through a stab that met a body `depth` metres deep at share `at`: in over
 * `enter`, held to `hold`, out by `withdraw`. A body met late still takes the blade all the way in before it comes out.
 */
export function stabSinkDepth(
  depth: number,
  at: number,
  share: number,
  holdShare: number = STAB_SINK.hold,
  withdrawShare: number = STAB_SINK.withdraw,
): number {
  if (depth <= 0 || share < at) return 0;
  const S = STAB_SINK;
  const going = S.enter > 0 ? clamp((share - at) / S.enter, 0, 1) : 1;
  const hold = Math.max(holdShare, at + S.enter);
  const end = Math.max(withdrawShare, hold);
  const left = share <= hold ? 1 : end > hold ? clamp(1 - (share - hold) / (end - hold), 0, 1) : 0;
  // In fast and slowing (out-quad); out slow to start, then yanked, then settling (smoothstep).
  return depth * (1 - (1 - going) * (1 - going)) * (left * left * (3 - 2 * left));
}

/** The share of the move at which the blade starts out of a body it met at share `at`: where the pull-out's blood goes. */
export function stabPullAt(at: number, holdShare: number = STAB_SINK.hold): number {
  return Math.max(holdShare, at + STAB_SINK.enter);
}

/** The share of the move the viewmodel is at now, and on the next frame (extrapolated from the last step, drag included). */
export function nextShare(p: number, prev: number, dt: number, prevDt: number): number {
  if (!(prevDt > 0) || prev > p) return p;
  return p + (p - prev) * Math.min(2, dt / prevDt);
}

const _target = new THREE.Vector3();
/** Metres below the blade's line a teammate's screen looks for the held body as well (StabHold.adopt). */
const ADOPT_DROP = [0, 0.35, 0.7] as const;

/**
 * The pull-out on a body, on every screen: blood out of the wound at `at` back along the blade (`back`). Bigger from a body
 * it killed. Its sound was heard at the contact (STAB_SINK).
 */
export function pullFx(ctx: Ctx, at: THREE.Vector3, back: THREE.Vector3, killed: boolean): void {
  const S = STAB_SINK;
  ctx.fx.bloodJet(at, back, killed ? S.spurt.kill : S.spurt.hit);
  ctx.fx.bloodStab?.(at, _gush.copy(back).negate());
  if (!killed) return;
  // The blade ripped out of a man it killed: a short gush out of the hole it leaves (gore/stabHole.ts), falling, and drops
  // off its lower lip. The hole then bleeds on down him (the Overgrowth streaks, gore's).
  const G = STAB_HOLE.gush;
  _gush.copy(back).setY(0).multiplyScalar(0.6);
  _gush.y = -0.8;
  ctx.fx.bloodJet(at, _gush.normalize(), G.jet);
  for (let i = 0; i < G.drops; i++) {
    _drop.set(back.x * rand(0.3, 1.1) + rand(-0.25, 0.25), rand(-0.6, 0.2), back.z * rand(0.3, 1.1) + rand(-0.25, 0.25));
    _lip.copy(at);
    _lip.y -= rand(0.01, 0.035);
    ctx.fx.bloodDrip?.(_lip, _drop, rand(0.9, 1.4));
  }
}

const _from = new THREE.Vector3();
const _held: CorpseHit = { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), handle: null, bone: -1, region: 'chest' };
const _corpseStab: DamageInfo = {
  amount: 0, type: 'slash', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: FLURRY_SINK.force, source: 'sword_flurry', severMult: 0,
};
const _livingStab: DamageInfo = {
  amount: 0, type: 'slash', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: FLURRY_SINK.force, source: 'sword_flurry', severMult: 0,
};

const STAB_REGION: Readonly<Partial<Record<number, GoreRegion>>> = {
  [H.hips]: 'abdomen', [H.spine]: 'abdomen', [H.chest]: 'chest',
  [H.upperArmL]: 'armL', [H.foreArmL]: 'forearmL', [H.handL]: 'handL',
  [H.upperArmR]: 'armR', [H.foreArmR]: 'forearmR', [H.handR]: 'handR',
  [H.thighL]: 'legL', [H.shinL]: 'shinL', [H.footL]: 'footL',
  [H.thighR]: 'legR', [H.shinR]: 'shinR', [H.footR]: 'footR',
};

/**
 * A secondary stab hole on a living body (`char`): where a flurry stab crossed an arm on its way into the torso, or a single
 * stab went through an arm into the torso behind it. Draws the slot, bore and bleeds through `gore.wound` with no extra
 * health damage, stagger or sound.
 */
export function stabLivingAt(
  ctx: Ctx, char: CharacterInstance, at: THREE.Vector3, dir: THREE.Vector3, amount: number, bone: number,
  source: 'sword_flurry' | 'sword_stab' | 'greatsword_flurry' | 'greatsword_stab' = 'sword_flurry', from?: THREE.Vector3,
): boolean {
  if (!isStabBone(bone) || !ctx.gore.wound) return false;
  const d = _livingStab;
  d.amount = amount;
  d.point.copy(at);
  d.dir.copy(dir);
  d.bone = bone;
  d.region = char.rig.bones[bone]?.region ?? STAB_REGION[bone] ?? 'chest';
  d.surface = undefined;
  d.source = source;
  d.from = from;
  ctx.gore.wound(char, d, clamp(amount / 70, 0, 1));
  return true;
}

/**
 * A flurry stab into a dead body at `hit` along `dir`, for `amount`: gore's hit on the dead (its own stab hole, its bleed),
 * no push and nothing cut off. `from`: the swinger's eye, when known.
 */
export function stabCorpse(ctx: Ctx, hit: CorpseHit, dir: THREE.Vector3, amount: number, from?: THREE.Vector3): void {
  const d = _corpseStab;
  d.amount = amount;
  d.point.copy(hit.point);
  d.dir.copy(dir);
  d.bone = undefined;
  d.region = undefined;
  d.surface = undefined;
  d.from = from;
  ctx.gore.damageCorpse(hit, d);
}

/**
 * A teammate's flurry stab into the body they hold (`melee:fx` `stab`): the dead body this screen has where it went in, `at`
 * along `dir`, takes the same hit there, in bone `bone` (trunk or arm crossing). False when this screen has no body there.
 */
export function stabCorpseAt(ctx: Ctx, at: THREE.Vector3, dir: THREE.Vector3, amount: number, bone: number, held?: unknown): boolean {
  // The body this screen holds on their blade, when it has one (StabHold): that one, where their blade went in.
  if (held && isStabBone(bone)) {
    const h = _held;
    h.handle = held;
    h.bone = bone;
    h.region = STAB_REGION[bone] ?? 'chest';
    h.point.copy(at);
    h.normal.copy(dir).negate();
    stabCorpse(ctx, h, dir, amount);
    return true;
  }
  let hit: CorpseHit | null | undefined = null;
  for (let i = 0; i < ADOPT_DROP.length && (!hit || hit.bone < 0); i++) {
    const from = _from.copy(at).addScaledVector(dir, -1.2);
    from.y -= ADOPT_DROP[i]!;
    hit = ctx.gore.raycastCorpses?.(from, dir, 2.4);
  }
  if (!hit || hit.bone < 0) return false;
  if (isStabBone(bone)) {
    hit.bone = bone;
    hit.point.copy(at);
  }
  stabCorpse(ctx, hit, dir, amount);
  return true;
}

const _gush = new THREE.Vector3();
const _drop = new THREE.Vector3();
const _lip = new THREE.Vector3();

/**
 * A body a stab killed, kept on the blade (STAB_SINK.held): one part of it, the chest on the swinger's screen and the part
 * the blade's line meets on a teammate's, is held where the blade went in, along the line from the swinger's eye, until the
 * pull-out throws it off toward them (`release`), or `cap` runs out, or it slips (`slip`), or the hold is dropped (`drop`:
 * the swinger died, switched or the move was cut short). Gore does the carrying (GoreSystem.carry); this only says where.
 *
 * On a teammate's screen there is no enemy to name, only where the wound is and the line the blade took (`watch`): the hold
 * takes the first dead body along that line on that screen, once there is one (the host's word of the kill may come later).
 */
export class StabHold {
  /** Held or waiting for its body. */
  on = false;
  /** The part is in hand (carry answered at least once). */
  held = false;
  /** Seconds the hold has left. */
  left = 0;
  /** What happened last, for tests and probes: 'pull', 'cap', 'slip', 'drop', 'gone' or ''. */
  ended = '';
  private char: CharacterInstance | null = null;
  private readonly hit: CorpseHit = { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), handle: null, bone: -1, region: 'chest' };
  private watching = false;
  /** The body this screen last held on their blade (`heldBody`). */
  private lastBody: unknown = null;
  /** Where the wound is, and the blade's line (the watch: where to look for the body). */
  private readonly wound = new THREE.Vector3();
  private readonly line = new THREE.Vector3();
  /** The held part's place: `dist` along the eye's line plus `side`, fixed when first held. */
  private anchored = false;
  private dist = 0;
  private readonly side = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  /** The pull-out's speed, set for the one call that lets go. */
  private letGo = false;
  private readonly away = new THREE.Vector3();
  private gap = 0;

  constructor(private readonly ctx: Ctx) {}

  /** The swinger's screen: holds `char` (dead now, or as soon as gore has its body), `cap` seconds at most. */
  start(char: CharacterInstance, cap: number = STAB_SINK.held.cap): void {
    this.reset();
    this.char = char;
    this.on = true;
    this.left = cap;
  }

  /**
   * A teammate's screen: the body it holds on their blade, gore's handle for it, once it has found it; after the hold has let
   * go (slipped, its time up), the body it last held, until the next `watch`: their flurry's later stabs go into that one.
   */
  get heldBody(): unknown {
    return this.on && this.watching && this.hit.handle ? this.hit.handle : this.lastBody;
  }

  /** Whether this screen is waiting to find their body (held, nothing found yet, none before). */
  get seeking(): boolean {
    return this.on && this.watching && !this.hit.handle && !this.lastBody;
  }

  /** A teammate's screen: holds the first dead body on the line `line` through `wound`, `cap` seconds at most. */
  watch(wound: THREE.Vector3, line: THREE.Vector3, cap: number = STAB_SINK.held.cap): void {
    this.reset();
    this.lastBody = null;
    this.watching = true;
    this.wound.copy(wound);
    this.line.copy(line).normalize();
    this.on = true;
    this.left = cap;
  }

  /** One frame of the hold, the swinger's eye at `eye` looking `fwd`. */
  tick(dt: number, eye: THREE.Vector3, fwd: THREE.Vector3): void {
    if (!this.on) return;
    this.left -= dt;
    if (this.left <= 0) return this.end('cap');
    this.eye.copy(eye);
    this.fwd.copy(fwd);
    if (this.watching && !this.hit.handle && !this.adopt()) return;
    const H = STAB_SINK.held;
    const at = this.carry(H.share, H.float);
    if (!at) {
      // Gore has no body yet (the kill is on its way), or has none any more (burnt away, sunk, vaporized).
      if (this.held) this.end('gone');
      return;
    }
    this.held = true;
    if (this.gap > H.slip) this.end('slip');
  }

  /** The pull-out: off the blade toward `back` (the way the blade came out), and falling. */
  release(back: THREE.Vector3): void {
    if (!this.on) return;
    if (this.held || (this.watching && this.hit.handle)) {
      const H = STAB_SINK.held;
      this.away.set(back.x, 0, back.z);
      if (this.away.lengthSq() < 1e-6) this.away.set(-this.fwd.x, 0, -this.fwd.z);
      this.away.normalize().multiplyScalar(H.back);
      this.away.y = -H.down;
      this.letGo = true;
      this.carry(1, 0);
      this.letGo = false;
    }
    this.end('pull');
  }

  /** Let go where it is: nothing thrown. */
  drop(): void {
    if (this.on) this.end('drop');
  }

  private end(why: string): void {
    this.ended = why;
    if (this.watching && this.hit.handle) this.lastBody = this.hit.handle;
    this.reset();
  }

  private reset(): void {
    this.on = this.held = this.anchored = this.watching = this.letGo = false;
    this.char = null;
    this.hit.handle = null;
    this.left = 0;
  }

  /**
   * A teammate's screen: the dead body the blade's line meets here, if there is one yet. Down the line, then the same line
   * `ADOPT_DROP` metres lower each: the kill reaches a teammate a moment after the body there started to fall (a guest's
   * hold is sent only when the host's kill reaches the guest, and the host's own body has been falling all that while).
   */
  private adopt(): boolean {
    const g = this.ctx.gore;
    let hit: ReturnType<NonNullable<typeof g.raycastCorpses>> | null | undefined = null;
    for (let i = 0; i < ADOPT_DROP.length && (!hit || hit.bone < 0); i++) {
      const from = _target.copy(this.wound).addScaledVector(this.line, -1.2);
      from.y -= ADOPT_DROP[i]!;
      hit = g.raycastCorpses?.(from, this.line, 2.4);
    }
    if (!hit || hit.bone < 0) return false;
    this.hit.handle = hit.handle;
    this.hit.bone = hit.bone;
    this.hit.region = hit.region;
    this.hit.point.copy(hit.point);
    this.hit.distance = hit.distance;
    return true;
  }

  private carry(share: number, float: number): THREE.Vector3 | null {
    const g = this.ctx.gore;
    if (!g.carry) return null;
    const target = this.watching ? (this.hit.handle ? this.hit : null) : this.char;
    return target ? g.carry(target, this.pull, share, float) : null;
  }

  private readonly pull = (p: THREE.Vector3, v: THREE.Vector3): void => {
    if (this.letGo) {
      v.copy(this.away);
      return;
    }
    if (!this.anchored) {
      // Where it is as it is first held is where the blade has it: that far along the line, that far off it.
      this.anchored = true;
      this.dist = Math.max(0.4, _target.subVectors(p, this.eye).dot(this.fwd));
      this.side.copy(_target).addScaledVector(this.fwd, -this.dist);
    }
    _target.copy(this.eye).addScaledVector(this.fwd, this.dist).add(this.side);
    this.gap = p.distanceTo(_target);
    const dt = Math.max(1e-3, this.ctx.time.dt);
    v.subVectors(_target, p).divideScalar(dt).clampLength(0, STAB_SINK.held.speed);
  };
}
