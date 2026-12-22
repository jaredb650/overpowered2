import * as THREE from 'three';
import { CG, type Ctx, type LoopHandle, type PlayerSystem } from '../../../../core/contracts';
import { isGuest } from '../../../../core/coop';
import type { Enemy } from '../../../../enemies/Enemy';
import type { EnemyManager } from '../../../../enemies/EnemyManager';
import type { AiWorld } from '../../../../enemies/aiWorld';
import { everyPlayer, meleeConnect } from '../../../../enemies/attacks';
import { shockwave, type BossController } from '../../../../enemies/bosses';
import { updateContact } from '../../../../enemies/contact';
import { updateMovement } from '../../../../enemies/movement';
import { DAMAGED_TITAN_DEFAULTS as D, type DamagedTitanController, type DamagedTitanStepOutput } from '../../enemies/variants';
import { dressTitan, hitsCrucible } from './model';
import { COLLAPSE, FALL, LAND, STOMP, STUMP, TRACK, sweep } from './moves';

const UP = new THREE.Vector3(0, 1, 0);
const HEAT = D.reactorColorHex;
const SOURCE = 'damaged_titan';

export function mountPressTitan(ctx: Ctx, enemy: Enemy, controller: DamagedTitanController): {
  update(dt: number): void; dispose(): void;
} {
  const c = enemy.char;
  const uid = enemy.uid;
  controller.attachCharacter(c);
  controller.releaseFromHook();
  enemy.maim.gunArm = false;
  enemy.maim.arms = 1;
  enemy.footbound = true;
  // The hook is 18 m up. The shackle eye sits 6.86 m above the soles, just under the roof.
  enemy.entrance = 'boss';
  enemy.airborne = true;
  const feetToHook = 6.86;
  enemy.position.copy(controller.position);
  enemy.position.y -= feetToHook;
  const floor = enemy.position.clone().setY(enemy.groundY);
  const fallTime = Math.sqrt(2 * Math.max(0, enemy.position.y - floor.y) / D.dropGravity);
  (ctx.enemies as EnemyManager | undefined)?.aiWorld?.telegraphs.zone(
    floor, D.dropShockwaveRadius, fallTime + D.dropLandImpactTime, HEAT,
  );
  enemy.verticalSpeed = 0;
  enemy.center.copy(enemy.position).y += enemy.def.chest;
  enemy.yaw = Math.atan2(ctx.player.position.x - enemy.position.x, ctx.player.position.z - enemy.position.z);
  c.root.position.copy(enemy.position);
  c.root.rotation.y = enemy.yaw;
  c.anim.playMove?.(FALL);
  const rig = dressTitan(ctx, c);
  const hammer = sweep(controller.hammerWindupSec);
  const from = new THREE.Vector3(), end = new THREE.Vector3(), dir = new THREE.Vector3();
  const point = new THREE.Vector3();
  let last: DamagedTitanStepOutput | undefined;
  let disposed = false;
  let vent = false;
  let landed = false;
  let laser = -1, lane = -1;
  let warnings: AiWorld['telegraphs'] | undefined;
  let loop: LoopHandle | null = null;
  let tick = 0, spark = 0, feedback = 0;
  let deathTime = 0, burst = 0;

  function clearWarnings() {
    if (laser >= 0) warnings?.releaseLaser(laser);
    if (lane >= 0) warnings?.releaseLane(lane);
    laser = lane = -1;
    loop?.stop(0.1);
    loop = null;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    clearWarnings();
    rig.dispose();
  }

  function beam(w: AiWorld, out: DamagedTitanStepOutput, dt: number) {
    const { beam } = out;
    rig.eye.getWorldPosition(from);
    end.copy(beam.target);
    dir.subVectors(end, from);
    const length = dir.length();
    if (length < 0.01) return;
    dir.divideScalar(length);
    const wall = ctx.physics.raycast(from, dir, length + 0.05, CG.World);
    if (wall) end.copy(wall.point);
    w.telegraphs.aimLaser(laser, from, end);
    if (!beam.active) return;
    tick -= dt;
    if (tick > 0) return;
    tick = D.beamTickInterval;
    ctx.fx.sparks(end, wall?.normal ?? UP, 8, HEAT);
    ctx.render.lights.flash(end, HEAT, 95, 9, 0.18);
    if (wall) ctx.render.decals.add('scorch', end, wall.normal, 0.9, out.moveTime * 4);
    if (w.cosmetic || isGuest(ctx)) return;

    // Clip against the very same segment shown on screen, including other players between the lens and the floor.
    const horizontal = dir.x * dir.x + dir.z * dir.z;
    const reach = from.distanceTo(end);
    function burn(p: Pick<PlayerSystem, 'position' | 'alive'>, target: PlayerSystem) {
      if (!p.alive) return;
      const feet = p.position;
      const along = horizontal > 0.0001
        ? ((feet.x - from.x) * dir.x + (feet.z - from.z) * dir.z) / horizontal : reach;
      if (along < 0 || along > reach + 0.5) return;
      point.copy(from).addScaledVector(dir, Math.min(reach, along));
      if (point.y < feet.y - 0.48 || point.y > feet.y + 1.9) return;
      if (Math.hypot(point.x - feet.x, point.z - feet.z) > beam.sweepHitRadius) return;
      if (!w.director.clearLine(from, point.copy(feet).setY(feet.y + 0.8))) return;
      target.takeDamage({ amount: beam.sweepDamagePerTick * enemy.damageMul, type: 'fire', source: SOURCE, from });
    }
    const team = everyPlayer(w);
    if (team) for (const p of team) burn(p, p);
    else burn(w.player, w.ctx.player);
  }

  function fight(w: AiWorld, out: DamagedTitanStepOutput, dt: number) {
    const { activeAttack: move, attackPhase: phase } = out;
    const start = move !== last?.activeAttack;
    const strike = phase === 'active' && last?.attackPhase !== 'active';
    const tell = w.telegraphs;
    warnings = tell;
    if (start) clearWarnings();
    if (move === 'thermal_beam') {
      if (start) {
        c.anim.playMove?.(TRACK, { target: end });
        laser = tell.acquireLaser(HEAT, 0.6);
        ctx.audio.play('titan_charge', { position: enemy.center });
        tell.glint(rig.eye.getWorldPosition(point), HEAT, 1.2, controller.beamWindupSec, rig.eye);
      }
      if (strike) {
        tick = 0;
        tell.setLaserStrength(laser, 6);
        loop = ctx.audio.startLoop('titan_beam_loop', { position: enemy.center });
      }
      if (phase !== 'recover') beam(w, out, dt);
      else if (last?.attackPhase !== 'recover') {
        c.anim.endMove?.(0.3);
        clearWarnings();
      }
    } else if (move === 'forge_hammer_sweep') {
      if (start) {
        c.anim.playMove?.(hammer);
        lane = tell.lane(enemy.position, enemy.yaw, controller.hammerReach, 10, controller.hammerWindupSec, HEAT);
        ctx.audio.play('enemy_swing', { position: enemy.center, pitch: 0.42 });
      }
      if (strike && enemy.maim.offArm && !isGuest(ctx) && !w.cosmetic) {
        meleeConnect(enemy, w, controller.hammerReach, 0.5, controller.hammerDamage, SOURCE, 18, 1.15);
        ctx.camera.addTrauma(0.24);
        point.set(Math.sin(enemy.yaw) * 4, 0.12, Math.cos(enemy.yaw) * 4).add(enemy.position);
        ctx.fx.sparks(point, UP, 22, HEAT);
      }
    } else if (move === 'stomp') {
      if (start) {
        c.anim.playMove?.(STOMP);
        tell.zone(enemy.position, D.stompRadius, D.stompWindupSec, HEAT);
        ctx.audio.play('titan_step', { position: enemy.position, pitch: 0.65 });
      }
      if (strike && enemy.maim.legs > 0) {
        shockwave(w, enemy.position, D.stompRadius, D.stompDamage * enemy.damageMul, SOURCE, 12, 'titan_stomp');
      }
    }
  }

  const boss: BossController = {
    phase: 1,
    deathSeconds: 2.1,
    filter(e, _w, amount, hit, region) {
      const core = (region === 'chest' || region === 'abdomen') && hitsCrucible(rig.core, hit);
      if (core && feedback <= 0) {
        feedback = 0.09;
        rig.hit();
        rig.core.getWorldPosition(point);
        ctx.fx.sparks(point, dir.copy(hit.dir).negate(), 10, 0xffdc84);
        ctx.audio.play('impact_metal', { position: point, pitch: 1.4 });
      }
      return Math.min(amount * (core ? (vent ? 3.5 : 2) : 0.78), e.maxHealth * 0.05);
    },
    onLand(e, w) {
      last = controller.step(0, { actor: e, playerPosition: w.player.position });
      c.anim.playMove?.(LAND);
    },
    drive(e, w, dt) {
      if (disposed) return;
      const target = w.player.position;
      const dx = target.x - e.position.x, dz = target.z - e.position.z;
      const facing = dx * Math.sin(e.yaw) + dz * Math.cos(e.yaw) >= 0.65 * Math.hypot(dx, dz);
      const out = controller.step(dt, {
        actor: e, playerPosition: target, hasLineOfSight: e.hasLos && facing && w.player.alive,
      });
      if (out.state === 'drop_land' && !landed && out.moveTime >= D.dropLandImpactTime) {
        landed = true;
        shockwave(w, e.position, D.dropShockwaveRadius, D.dropShockwaveDamage * e.damageMul, SOURCE, D.dropShockwaveKnockback, 'titan_stomp');
      }
      if (out.state === 'stump_tell' && last?.state !== out.state) {
        c.anim.playMove?.(STUMP);
        ctx.audio.play('titan_limb_break', { position: e.center });
      }
      if (this.phase === 1 && e.health <= e.maxHealth / 2) {
        this.phase = 2;
        ctx.audio.play('titan_roar', { position: e.center });
        ctx.fx.smoke(rig.core.getWorldPosition(point), 0x726158, 3, 1);
      }
      vent = out.attackPhase === 'recover' || out.beam.active || out.state === 'stump_tell' || e.maim.legs === 0;
      if (out.state === 'combat') fight(w, out, dt);
      e.face = out.activeAttack ? 'lock' : 'player';
      e.mode = out.desiredVelocity.x || out.desiredVelocity.z ? 'flow' : 'hold';
      e.pace = this.phase === 2 ? 1.25 : 1;
      if (out.activeAttack) {
        e.velocity.setScalar(0);
        e.flowUntil = 0;
      }
      updateMovement(e, w, dt, w.enemies.alive);
      updateContact(e, w);
      last = out;
    },
    onLimbLost(e) {
      ctx.audio.play('titan_limb_break', { position: e.center });
      if (e.maim.legs === 1) e.speedMul = Math.min(e.speedMul, 0.7);
    },
    onDeath(e, w) {
      clearWarnings();
      controller.step(0, { actor: e, playerPosition: w.player.position });
      c.anim.playMove?.(COLLAPSE);
      ctx.audio.play('boss_death');
      ctx.camera.addTrauma(0.6);
      ctx.fx.smoke(rig.core.getWorldPosition(point), 0x40342c, 3, 1.5);
    },
    dying(e, _w, dt) {
      deathTime += dt;
      rig.animate(dt, true, true);
      if (deathTime > 1.2 && deathTime - dt <= 1.2) ctx.audio.play('titan_fall', { position: e.position });
      if (deathTime < burst) return;
      burst += deathTime < 1.2 ? 0.24 : 0.11;
      rig.core.getWorldPosition(point);
      ctx.fx.sparks(point, dir.set(0, 0.5, 1).applyQuaternion(c.root.quaternion), 26, HEAT);
      ctx.render.lights.flash(point, HEAT, 120 + deathTime * 95, 16, 0.17);
    },
    finish(e) {
      rig.core.getWorldPosition(point);
      ctx.fx.explosion(point, { radius: 7, kind: 'hellfire', scale: 1.6 });
      ctx.fx.ring(point, UP, 0xffaf58, 16);
      ctx.audio.play('hellfirerocket_explode', { position: point, pitch: 0.75 });
      ctx.camera.addTrauma(0.8);
      dispose();
      ctx.gore.gib(e.char, point, 1900);
    },
  };
  enemy.boss = boss;

  return {
    update(dt) {
      if (disposed || !enemy.alive || enemy.uid !== uid || enemy.boss !== boss) return;
      if (enemy.entrance !== 'none') last = controller.step(dt, { actor: enemy, playerPosition: ctx.player.position });
      feedback -= dt;
      spark -= dt;
      rig.animate(dt, vent, boss.phase === 2);
      if (spark <= 0 && !c.severed.has('armR')) {
        spark = last?.state === 'stump_tell' ? 0.1 : 0.48;
        ctx.fx.sparks(rig.spark.getWorldPosition(point), UP, 5, HEAT);
      }
    },
    dispose,
  };
}
