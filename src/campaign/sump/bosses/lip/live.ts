import * as THREE from 'three';
import { CG, type Ctx, type DamageInfo, type PlayerSystem } from '../../../../core/contracts';
import { isGuest } from '../../../../core/coop';
import type { Enemy } from '../../../../enemies/Enemy';
import type { AiWorld } from '../../../../enemies/aiWorld';
import { everyPlayer } from '../../../../enemies/attacks';
import { Juggernaut, shockwave, type BossController } from '../../../../enemies/bosses';
import { updateContact } from '../../../../enemies/contact';
import { updateMovement } from '../../../../enemies/movement';
import { fitAugers } from './model';
import { DRILL, DRILL_TIME, JAM, RAM, RAM_TIME } from './moves';

const AMBER = 0xff920e, RED = 0xff3318, WHITE = 0xbbefff;
const UP = new THREE.Vector3(0, 1, 0);
const GAP = 0.26, HALF_WIDTH = 1.85, REACH = 2.1;
/** Metres from his mark at which an actor in the film stops. */
const ARRIVED = 0.35;
type Action = 'approach' | 'drill' | 'brace' | 'ram' | 'vent' | 'recover';

/** One frame of an actor walking to his mark: the pace is half his own, a man who means to be seen coming. */
export function walkStaged(e: Enemy, to: THREE.Vector3): void {
  const there = Math.hypot(to.x - e.position.x, to.z - e.position.z) < ARRIVED;
  e.mode = there ? 'hold' : 'point';
  e.pace = there ? 1 : 0.5;
  e.moveTarget.copy(to);
  e.flowUntil = 0;
  if (there) e.velocity.setScalar(0);
}

export interface LipBossRig {
  update(dt: number): void;
  /** Takes the fight out of him while the film runs: he only walks to `to`, or stands where he is on null. */
  stage(to: THREE.Vector3 | null): void;
  /** Gives him his fight back. He sizes the player up for `seconds` before his first move. */
  resume(seconds: number): void;
  dispose(): void;
}

/** Only the survivor at the Lip gets the boring gear. Keep his real plates, death and execution hooks. */
export function mountLipBoss(ctx: Ctx, enemy: Enemy): LipBossRig {
  const uid = enemy.uid, c = enemy.char;
  const kit = fitAugers(c);
  const marks: THREE.Vector3[] = [];
  const origin = new THREE.Vector3(), axis = new THREE.Vector3(), point = new THREE.Vector3();
  const struck = new Set<PlayerSystem>();
  let action: Action = 'approach';
  let elapsed = -2, nextRam = false, pulse = 0, radius = 0, travel = 0;
  let recovery = 0, steam = 0, drilling = false;
  let warnings: AiWorld['telegraphs'] | undefined;
  let lane = -1, laser = -1;
  let disposed = false, staged = false;
  const goal = new THREE.Vector3();

  function release() {
    if (lane >= 0) warnings?.releaseLane(lane);
    if (laser >= 0) warnings?.releaseLaser(laser);
    lane = laser = -1;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    release();
    kit.dispose();
    if (enemy.uid === uid && enemy.boss === boss && enemy.alive) {
      c.anim.endMove?.(0.12);
      boss.drive = undefined;
      enemy.velocity.setScalar(0);
      enemy.pace = 1;
      enemy.probeAt = 0;
    }
  }

  function begin(e: Enemy, w: AiWorld, distance: number) {
    origin.copy(e.position);
    axis.subVectors(w.player.position, origin).setY(0).normalize();
    e.yaw = Math.atan2(axis.x, axis.z);
    elapsed = 0;
    warnings = w.telegraphs;
    if (e.maim.legs === 2 && (nextRam || !e.maim.arms) && distance > 4.5) {
      action = 'brace';
      nextRam = false;
      struck.clear();
      travel = Math.min(29, distance + 5);
      c.anim.playMove?.(RAM);
      ctx.audio.play('juggernaut_charge', { position: e.center });
      lane = warnings.lane(origin, e.yaw, travel + REACH, 2 * HALF_WIDTH, RAM_TIME, RED);
      // The sight line holds the original bearing, even when the targeted player changes.
      laser = warnings.acquireLaser(RED, 0.65);
      warnings.aimLaser(laser, e.center, point.copy(origin).addScaledVector(axis, travel + REACH).setY(origin.y + 0.18));
      return;
    }

    action = 'drill';
    nextRam = true;
    pulse = 0;
    marks.length = 0;
    // The last ring marks the target's position at lock. Without a cutter he can only stamp at his own feet.
    drilling = e.maim.arms > 0;
    const maxPulses = 1 + e.maim.arms + (boss.phase >= 2 ? 1 : 0);
    const count = drilling ? Math.min(maxPulses, Math.max(1, Math.floor(distance / 4))) : 1;
    radius = count === 1 ? 4.6 : 3.1;
    for (let i = 1; i <= count; i++) {
      const mark = origin.clone().addScaledVector(axis, drilling ? distance * i / count : 0);
      const y = ctx.world.nav.groundHeight(mark.x, origin.y + 2, mark.z);
      if (!Number.isFinite(y) || Math.abs(y - origin.y) > 1.8) break;
      mark.y = y;
      marks.push(mark);
      warnings.zone(mark, radius, DRILL_TIME + (i - 1) * GAP, AMBER);
    }
    if (drilling) c.anim.playMove?.(DRILL);
    else c.anim.play('attackHeavy', 0.7);
    ctx.audio.play('crusher_rise', { position: e.center, pitch: 1.32 });
  }

  function recover(e: Enemy, w: AiWorld, seconds: number, jam: boolean) {
    release();
    e.velocity.setScalar(0);
    e.probeAt = 0;
    elapsed = 0;
    recovery = seconds;
    action = jam ? 'vent' : 'recover';
    if (!jam) {
      c.anim.endMove?.(0.22);
      return;
    }
    // Inherited 1.6x stagger bonus, with the usual per-hit ceiling. Plate absorption still applies.
    boss.stunnedUntil = w.now + seconds;
    steam = 0;
    c.anim.playMove?.(JAM);
    ctx.audio.play('steam_burst', { position: e.center });
    w.telegraphs.glint(kit.lens.getWorldPosition(point), WHITE, 0.75, seconds, kit.lens);
  }

  // Sweep the strip the cutters actually crossed, including the nose. Never hit behind the warning or through a door.
  function hit(e: Enemy, w: AiWorld, p: Pick<PlayerSystem, 'position' | 'alive'>, target: PlayerSystem, from: number, to: number) {
    if (!p.alive || struck.has(target)) return;
    const dx = p.position.x - origin.x, dz = p.position.z - origin.z;
    const along = dx * axis.x + dz * axis.z;
    if (along < from || along > Math.min(to, travel) + REACH || Math.abs(dx * axis.z - dz * axis.x) > HALF_WIDTH) return;
    if (Math.abs(p.position.y - e.position.y) > 2.3 || !w.director.clearLine(e.center, point.copy(p.position).add(UP))) return;
    if (ctx.coop?.world?.dodged(target, e.position, REACH + to - from)) return;
    struck.add(target);
    target.takeDamage({ amount: 32 * e.damageMul, type: 'crush', source: 'juggernaut', from: e.position });
    target.launch(point.copy(axis).multiplyScalar(19).setY(7));
  }

  function ram(e: Enemy, w: AiWorld, dt: number) {
    const before = point.subVectors(e.position, origin).dot(axis);
    const speed = boss.phase >= 2 ? 24 : 20;
    const step = Math.min(speed * dt, travel - before);
    const ahead = point.copy(e.position).addScaledVector(axis, step + 0.6);
    const floor = ctx.world.nav.groundHeight(ahead.x, ahead.y + 1, ahead.z);
    const wall = ctx.physics.raycast(point.copy(e.position).add(UP), axis, step + 1.15, CG.World);
    if (wall || !Number.isFinite(floor) || Math.abs(e.position.y - floor) > 0.85) {
      ctx.audio.play('crusher_slam', { position: e.center });
      ctx.fx.sparks(wall?.point ?? e.center, UP, 26, AMBER);
      recover(e, w, 2.55, true);
      return;
    }
    e.mode = 'point';
    e.moveTarget.copy(e.position).addScaledVector(axis, 6);
    e.flowUntil = 0;
    e.probeAt = w.now + 0.1;
    e.pace = (step / dt) / Math.max(0.1, e.def.speed * e.speedMul);
    e.velocity.copy(axis).multiplyScalar(step / dt);
    updateMovement(e, w, dt, w.enemies.alive);
    if (!e.alive) return;
    const after = point.subVectors(e.position, origin).dot(axis);
    const team = everyPlayer(w);
    if (team) for (const player of team) hit(e, w, player, player, before, after);
    else hit(e, w, w.player, ctx.player, before, after);
    if (after - before < step * 0.5 || e.airborne) recover(e, w, 2.55, true);
    else if (after >= travel - 0.05) recover(e, w, struck.size ? 0.7 : 1.75, !struck.size);
  }

  function drive(e: Enemy, w: AiWorld, dt: number) {
    if (disposed || dt <= 0 || !e.alive || e.uid !== uid || w.cosmetic || isGuest(ctx)) return;
    if (staged) {
      walkStaged(e, goal);
      updateMovement(e, w, dt, w.enemies.alive);
      return;
    }
    elapsed += dt;
    if (!e.maim.legs) {
      // Hand the crawler back to the regular brain so Dead Weight and Back Breaker can still be offered.
      release();
      c.anim.endMove?.(0.1);
      e.attacks = e.def.attacks.filter(a => a.name === 'pummel');
      e.thinkAt = e.probeAt = 0;
      e.velocity.setScalar(0);
      boss.drive = undefined;
      action = 'approach';
      return;
    }
    if ((action === 'brace' || action === 'ram') && e.maim.legs < 2) recover(e, w, 1.75, true);
    if ((action === 'vent' || action === 'recover') && elapsed >= recovery) {
      c.anim.endMove?.(0.18);
      action = 'approach';
      elapsed = -0.35;
    }
    if (action === 'approach' && elapsed >= 0 && e.hasLos && w.player.alive && e.stagger <= 0 && !e.airborne) {
      const distance = Math.hypot(w.player.position.x - e.position.x, w.player.position.z - e.position.z);
      const range = e.maim.arms || e.maim.legs === 2 ? 24 : 4.5;
      const bearing = Math.atan2(w.player.position.x - e.position.x, w.player.position.z - e.position.z);
      if (distance <= range && Math.abs(w.player.position.y - e.position.y) < 2.2 && Math.cos(bearing - e.yaw) > 0.94) {
        begin(e, w, distance);
      }
    }
    if (action === 'drill' && drilling && pulse === 0 && !e.maim.arms) recover(e, w, 1.75, true);
    if (action === 'drill') {
      if (drilling && elapsed >= DRILL_TIME && elapsed - dt < DRILL_TIME) {
        for (const bit of kit.bits) {
          if (!bit.visible) continue;
          bit.localToWorld(point.set(0, 0.9, 0));
          ctx.fx.sparks(point.setY(e.position.y + 0.06), UP, 14, AMBER);
        }
      }
      while (pulse < marks.length && elapsed >= DRILL_TIME + pulse * GAP) {
        shockwave(w, marks[pulse++]!, radius, 24 * e.damageMul, 'juggernaut', 11, 'crusher_slam');
      }
      if (elapsed >= Math.max(1.75, DRILL_TIME + (marks.length - 1) * GAP + 0.25)) recover(e, w, 0.3, false);
    }
    if (action === 'brace' && elapsed >= RAM_TIME) {
      release();
      action = 'ram';
    }
    e.face = action === 'approach' ? 'player' : 'lock';
    if (action === 'ram') ram(e, w, dt);
    else {
      e.mode = action === 'approach' ? 'flow' : 'hold';
      e.pace = 1;
      if (e.mode === 'hold') e.velocity.setScalar(0);
      updateMovement(e, w, dt, w.enemies.alive);
    }
    if (e.alive) updateContact(e, w);
  }

  class LipJuggernaut extends Juggernaut {
    drive: BossController['drive'] = drive;
    override onDeath(e: Enemy, w: AiWorld, d?: DamageInfo) {
      release();
      c.anim.endMove?.(0.1);
      super.onDeath(e, w, d);
    }
    override finish(e: Enemy, w: AiWorld) {
      dispose();
      super.finish(e, w);
    }
  }
  const boss = new LipJuggernaut(enemy);
  enemy.boss = boss;
  return {
    stage(to) {
      if (disposed) return;
      staged = true;
      goal.copy(to ?? enemy.position);
      release();
      c.anim.endMove?.(0.12);
      action = 'approach';
      nextRam = false;
      marks.length = 0;
      boss.stunnedUntil = 0;
    },
    resume(seconds) {
      staged = false;
      action = 'approach';
      elapsed = -seconds;
    },
    update(dt) {
      if (disposed || !enemy.alive || enemy.uid !== uid) return;
      kit.update(dt, enemy.maim, action === 'ram' || action === 'brace' || action === 'drill', action === 'vent');
      if (action !== 'vent') return;
      steam -= dt;
      if (steam > 0) return;
      steam = 0.25;
      ctx.fx.smoke(kit.lens.getWorldPosition(point), WHITE, 0.56, 0.6);
    },
    dispose,
  };
}
