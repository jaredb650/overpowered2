import { Vector3 } from 'three';
import { HoundBone as B } from '../../characters/rig';
import { CG, type RayHit } from '../../core/contracts';
import { DevFlags } from '../../core/devflags';
import type { AiWorld } from '../aiWorld';
import { finishAttack } from '../brain';
import type { Enemy } from '../Enemy';
import { floorUnder, playerBlocked } from '../outpost/executions/place';
import { reward } from '../outpost/executions/reward';
import { choose, counterable, floored, type HoundCounter, type HoundExecution, type HoundFinisher } from './rules';
import { HoundScene } from './scene';

const ray: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0, surface: 'concrete', collider: null };
const dir = new Vector3(), at = new Vector3(), spot = new Vector3(), ribs = new Vector3(), along = new Vector3();
const color = '#ffb14a', UP = new Vector3(0, 1, 0);
const SIDES = [1, -1] as const, BACK = [-1, 1] as const;
/** How far out a dog in the air can be taken, and one on the floor walked up to. */
const CATCH = 9.5, REACH = 2.6;
/** Metres round a scene the others are kept out of: a hound is 1.9 m long. */
const STAGE = 2.4;
/** Cosine of the widest angle off the crosshair: a lunging dog fills the view, one on the floor has to be looked at. */
const CATCH_AIM = 0.72, REACH_AIM = 0.80;

/** The Graft-Hound's own executions: caught out of its lunge, or finished on the floor. docs/notes/executions.md, "Hounds". */
export class HoundExecutions {
  private run: HoundScene | null = null;
  private focus: Enemy | null = null;
  private unprompt?: () => void;
  private enabled = false;
  private last: HoundExecution | null = null;
  /** Where the player stands for the one on the floor (`find`). */
  private readonly stand = new Vector3();
  /** Where the prompt hangs. */
  private readonly mark = new Vector3();
  private readonly counters: HoundCounter[] = [];
  private readonly finishers: HoundFinisher[] = ['houndStomp', 'houndWrench'];
  /** Set by the sandbox and the tests: always this one, where it fits. */
  force: HoundExecution | null = null;
  seed: number | null = null;
  /** The side a slam swings the dog up by: one with the room for it. */
  private over: 1 | -1 = 1;

  constructor(private readonly w: AiWorld) {}

  get victim(): Enemy | undefined { return this.run?.e; }
  get scene(): HoundScene | null { return this.run; }

  init(): void {
    if (this.enabled || !this.w.ctx.weapons) return;
    this.enabled = true;
    const { ctx } = this.w;
    const regular = ctx.weapons.meleeHold;
    ctx.weapons.meleeHold = {
      offer: () => !!regular?.offer() || !!this.find(),
      press: () => regular?.press?.(),
      locked: () => !!this.run || !!regular?.locked?.(),
      // A dog in the air will not wait: it goes ahead of anyone kneeling. One on the floor does wait.
      begin: () => {
        const e = regular?.locked?.() ? null : this.find();
        if (e && (!e.downed || !regular?.offer())) return this.begin(e);
        return regular ? regular.begin() : false;
      },
    };
    ctx.render.beforeDraw?.add(() => this.run?.draw());
    const stop = () => this.reset();
    ctx.events.on('execution:abort', stop);
    ctx.events.on('player:died', stop);
    ctx.events.on('shop:open', stop);
    ctx.events.on('defense:open', stop);
    ctx.events.on('game:state', ({ to }) => { if (to === 'menu' || to === 'gameover') stop(); });
  }

  /** The dog this press would take: one on its way in before one on the floor, the nearest to the crosshair of each. */
  private find(): Enemy | null {
    const { ctx, enemies } = this.w;
    const p = ctx.player;
    if (this.run || !DevFlags.executions || ctx.coop?.world || ctx.pvp?.active || ctx.campaign?.inCutscene || !ctx.viewmodel?.execHands ||
        !p.alive || p.parked || (p.state !== 'ground' && p.state !== 'slide') || ctx.weapons.grenadeCooking) return null;
    let target: Enemy | null = null, best = 0;
    for (const e of enemies.alive) {
      if (e.id !== 'hound') continue;
      const lunge = counterable(e);
      if (!lunge && !(e.downed && floored(e, ctx.gore.downed(e.char)))) continue;
      e.char.bones[lunge ? B.chest : B.neck]!.getWorldPosition(at);
      dir.subVectors(at, p.eye);
      const d = dir.length();
      const dot = dir.divideScalar(d || 1).dot(p.forward);
      // Any dog in the air beats any dog on the floor.
      const score = dot + (lunge ? 2 : 0);
      if (d > (lunge ? CATCH : REACH) || dot < (lunge ? CATCH_AIM : REACH_AIM) || score <= best) continue;
      if (ctx.physics.raycastInto(p.eye, dir, d - 0.1, CG.World, ray)) continue;
      if (lunge ? !this.coming(e) || !this.clear(p.position, p.position) || !this.open(e) : !this.place(e)) continue;
      best = score;
      target = e;
    }
    return target;
  }

  /** Aimed at the player, not past them: its line of travel, or where it faces while it is still crouched. */
  private coming(e: Enemy): boolean {
    const p = this.w.ctx.player.position;
    const x = p.x - e.position.x, z = p.z - e.position.z, d = Math.hypot(x, z) || 1;
    const speed = Math.hypot(e.velocity.x, e.velocity.z);
    const flying = e.attackPhase === 'active' && speed > 1;
    const fx = flying ? e.velocity.x / speed : Math.sin(e.yaw), fz = flying ? e.velocity.z / speed : Math.cos(e.yaw);
    return Math.abs(p.y - e.position.y) < 1.6 && (d < 1.2 || (fx * x + fz * z) / d > 0.8);
  }

  /** Floor under every step from `a` to `b` and room for the player to stand on it. */
  private clear(a: Vector3, b: Vector3): boolean {
    const { physics } = this.w.ctx;
    const steps = Math.max(1, Math.ceil(a.distanceTo(b) / 0.32));
    for (let i = 1; i <= steps; i++) {
      spot.lerpVectors(a, b, i / steps);
      spot.y = floorUnder(physics, spot.x, a.y, spot.z);
      if (!Number.isFinite(spot.y) || Math.abs(spot.y - a.y) > 0.35 || playerBlocked(physics, spot)) return false;
    }
    return true;
  }

  /** Nothing within arm's length either side of the line to it: the dog is held and torn there. */
  private open(e: Enemy): boolean {
    const { physics, player: p } = this.w.ctx;
    along.set(e.position.x - p.position.x, 0, e.position.z - p.position.z).normalize();
    for (let s = -0.45; s < 1; s += 0.9) for (let h = 0.6; h < 2; h += 0.9) {
      spot.set(p.position.x - along.z * s, p.position.y + h, p.position.z + along.x * s);
      if (physics.raycastInto(spot, along, 1.5, CG.World, ray)) return false;
    }
    return true;
  }

  /** A place to stand at the dog's head, on the side the player is already on. */
  private place(e: Enemy): boolean {
    const p = this.w.ctx.player.position;
    e.char.bones[B.neck]!.getWorldPosition(at);
    if (Math.abs(at.y - p.y) > 0.9) return false;
    e.char.bones[B.chest]!.getWorldPosition(ribs);
    // Square to the neck, so neither the legs nor the back are underfoot.
    const nx = at.x - ribs.x, nz = at.z - ribs.z, n = Math.hypot(nx, nz) || 1;
    const side = Math.sign((p.x - at.x) * nz - (p.z - at.z) * nx) || 1;
    this.stand.set(at.x + side * nz / n * 0.58 + nx / n * 0.10, p.y, at.z - side * nx / n * 0.58 + nz / n * 0.10);
    if (!this.clear(p, this.stand)) return false;
    this.stand.y = spot.y;
    // The wrench is done from past the head.
    along.set(this.stand.x + nx / n * 0.3, p.y, this.stand.z + nz / n * 0.3);
    this.finishers.length = 1;
    if (this.clear(this.stand, along)) this.finishers.push('houndWrench');
    return true;
  }

  /** Room for a dog to be swung up past one shoulder and right over the player's head. Sets which shoulder. */
  private overhead(): boolean {
    const { physics, player: p } = this.w.ctx;
    // `dir` is the line to the dog.
    if (physics.raycastInto(p.eye, UP, 1.9, CG.World, ray)) return false;
    for (const side of Math.random() < 0.5 ? SIDES : BACK) {
      // `over` 1 swings it round by the player's left.
      along.set(dir.z * side, 0, -dir.x * side);
      if (physics.raycastInto(spot.copy(p.eye).addScaledVector(dir, 0.6), along, 1.7, CG.World, ray)) continue;
      this.over = side;
      return true;
    }
    return false;
  }

  /** What fits here: the slam takes it overhead and lays it out on the floor ahead, so it needs that room. */
  private pick(e: Enemy): HoundExecution {
    let can: readonly HoundExecution[] = this.finishers;
    if (!e.downed) {
      const { physics, player: p, gore } = this.w.ctx;
      this.counters.length = 0;
      if (gore.tornFlesh) this.counters.push('houndJawRip');
      dir.set(e.position.x - p.position.x, 0, e.position.z - p.position.z).normalize();
      at.copy(p.position).addScaledVector(dir, 0.95);
      spot.copy(p.position).y += 0.5;
      if (this.clear(p.position, at) && !physics.raycastInto(spot.copy(p.position).setY(p.position.y + 0.5), dir, 2.3, CG.World, ray) && this.overhead()) this.counters.push('houndSlam');
      if (!this.counters.length) this.counters.push('houndSlam');
      can = this.counters;
    }
    if (this.force && can.includes(this.force)) return this.force;
    return choose(can, this.last, Math.random())!;
  }

  private begin(e: Enemy): boolean {
    const { ctx } = this.w;
    if (this.focus !== e) ctx.render.warmViewOccluder?.(e.char.root);
    const kind = this.pick(e), down = e.downed;
    this.prompt(null);
    if (e.attack) finishAttack(e, this.w, true);
    if (e.physical) ctx.gore.giveBack?.(e.char);
    e.physical = false;
    // From here its bones are the scene's: the ragdoll lets go of it as it lies.
    if (down) ctx.gore.releaseChar?.(e.char);
    e.downed = e.airborne = false;
    e.verticalSpeed = 0;
    this.run = new HoundScene(this.w, e, kind, down ? this.stand : null, this.seed ?? Math.floor(Math.random() * 2 ** 31), kind === 'houndSlam' ? this.over : undefined);
    this.last = kind;
    e.scriptedNpc = e.carried = e.pinned = true;
    e.damageFilter = () => false;
    e.velocity.setScalar(0);
    e.push.setScalar(0);
    e.reel.setScalar(0);
    ctx.player.park(ctx.player.position);
    ctx.weapons.setHolstered(true);
    ctx.viewmodel.execHands!.own(true);
    ctx.events.emit('execution:start', { enemy: e, kind });
    return true;
  }

  private prompt(e: Enemy | null): void {
    // Over the neck of one that is down: its own centre is at the hips, under the rest of the screen's text up close.
    if (e?.downed) e.char.bones[B.neck]!.getWorldPosition(this.mark).y += 0.3;
    else if (e) this.mark.copy(e.center);
    if (this.focus === e) return;
    this.unprompt?.();
    this.focus = e;
    const { hud, input, render } = this.w.ctx;
    if (e) render.warmViewOccluder?.(e.char.root);
    this.unprompt = e ? hud.follow(this.mark, `[${input.labelFor('melee')}] ${e.downed ? 'Execute' : 'Counter'}`, color) : undefined;
  }

  update(): void {
    if (!this.enabled) return;
    const { ctx, enemies } = this.w;
    const run = this.run;
    if (!run) {
      const e = ctx.weapons.meleeHold?.locked?.() ? null : this.find();
      this.prompt(e?.downed && enemies.executions?.focused ? null : e);
      return;
    }
    const { e, kind } = run;
    const p = ctx.player;
    if (!p.parked || !p.alive || run.moved() || (!run.killed && !e.alive)) return this.reset();
    run.step(ctx.time.playerDt);
    this.keepOff(run);
    if (!run.killed && run.t >= run.killAt) {
      const lock = ctx.time.scaleLock;
      ctx.time.scaleLock = true;
      try {
        const hit = run.fatal();
        run.killed = true;
        enemies.model.kill(e, hit, hit.region!, null);
        // The body goes on as the scene had it going, part by part.
        if (kind !== 'houndJawRip') ctx.gore.handOver?.(e.char, run.motion());
        const r = reward(p.health, p.maxHealth, p.armor);
        if (r.health) p.heal(r.health);
        p.addArmor(r.armour);
        ctx.hud.feed(`EXECUTED  +${r.health} HEALTH  +${r.armour} ARMOUR`, color);
        ctx.events.emit('execution:kill', { enemy: e, kind, ...r });
      } finally {
        ctx.time.scaleLock = lock;
      }
    }
    if (this.run === run && run.t >= run.end) this.finish(false);
  }

  /** The rest of the pack stays outside a ring round the scene: whatever walks or leaps in is carried back out of it. */
  private keepOff(run: HoundScene): void {
    const p = this.w.ctx.player;
    along.set(p.forward.x, 0, p.forward.z).normalize();
    at.copy(p.position).addScaledVector(along, 0.9);
    for (const o of this.w.enemies.alive) {
      if (o === run.e || o.isBoss || o.downed || Math.abs(o.position.y - at.y) > 2) continue;
      dir.set(o.position.x - at.x, 0, o.position.z - at.z);
      const d = dir.length();
      if (d >= STAGE) continue;
      if (d > 0.05) dir.divideScalar(d);
      else dir.copy(along);
      const closing = -Math.min(0, o.velocity.x * dir.x + o.velocity.z * dir.z);
      o.push.copy(dir).multiplyScalar(closing + 1 + 6 * (1 - d / STAGE));
    }
  }

  reset(): void {
    this.prompt(null);
    if (this.run) this.finish(true);
  }

  private finish(aborted: boolean): void {
    const { ctx } = this.w;
    const run = this.run!;
    this.run = null;
    const { e, kind } = run;
    run.dispose();
    if (e.alive) {
      e.pinned = e.carried = e.scriptedNpc = false;
      e.damageFilter = null;
      e.thinkAt = 0;
      e.char.anim.blendFrom?.(0.2);
    }
    ctx.viewmodel.clearExecLeg?.();
    ctx.viewmodel.execHands!.own(false);
    ctx.render.setViewOccluder?.(null);
    ctx.weapons.setHolstered(false);
    if (ctx.player.parked) ctx.player.unpark(aborted ? 0 : 0.5);
    ctx.events.emit('execution:end', { enemy: e, kind, aborted });
  }
}
