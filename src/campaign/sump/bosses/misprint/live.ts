import * as THREE from 'three';
import { MisprintBone as B, type GoreRegion } from '../../../../characters/rig';
import type { Character } from '../../../../characters/Character';
import type { Ctx, PlayerSystem } from '../../../../core/contracts';
import { isGuest } from '../../../../core/coop';
import type { Enemy } from '../../../../enemies/Enemy';
import type { AiWorld } from '../../../../enemies/aiWorld';
import type { BossController } from '../../../../enemies/bosses';
import {
  MISPRINT_STATS as S, MISPRINT_TIMING as T, type MisprintBossController, type MisprintBoneName,
} from './controller';
import { poseMisprint } from './pose';

const UP = new THREE.Vector3(0, 1, 0);
const RED = 0xff2a22;
const ECHO = 0x75e4ff;
const LIMBS: Partial<Record<GoreRegion, MisprintBoneName>> = {
  armL: 'upperArmL', armR: 'upperArmR', forearmL: 'foreArmL', forearmR: 'foreArmR',
  legL: 'shinL', legR: 'shinR', shinL: 'shinL', shinR: 'shinR',
};

/** The director owns the encounter clock. EnemyManager runs earlier in the frame
 * and owns hit resolution, locomotion animation and recycling the dying body. */
export function mountMisprint(ctx: Ctx, enemy: Enemy, controller: MisprintBossController): {
  update(dt: number): void;
  dispose(): void;
} {
  const uid = enemy.uid;
  const char = enemy.char;
  const baseDef = enemy.def;
  const priorBoss = enemy.boss;
  const feedDrops = new Set<number>();
  const pools = new Map(enemy.limbHp);
  const eye = new THREE.Object3D();
  eye.position.set(-0.057, 0.132, 0.19);
  char.bones[B.head]!.add(eye);
  const at = new THREE.Vector3(), dir = new THREE.Vector3(), chest = new THREE.Vector3();
  const previous = controller.position.clone();
  const solo = [ctx.player];
  let world: AiWorld | undefined;
  let clock = 0, lane = -1, trail = 0;
  let disposed = false;
  let grabbed = false;
  let finished = false;
  const flyingHits = new Set<PlayerSystem>();

  function releaseLane() {
    if (lane >= 0) world?.telegraphs.releaseLane(lane);
    lane = -1;
  }

  function sound(id: string, pitch = 1) {
    ctx.audio.play(id, { position: controller.position, pitch });
  }

  function impact(position: THREE.Vector3, radius: number, color = RED) {
    const floor = at.copy(position).setY(S.floorY + 0.12);
    ctx.fx.ring(floor, UP, color, radius);
    ctx.fx.sparks(floor, UP, 22, color);
    ctx.fx.smoke(floor, 0x8995a2, radius * 0.4, 0.55);
    ctx.camera.addTrauma(Math.max(0, 1 - ctx.player.position.distanceTo(floor) / 24) * 0.42);
    sound('sump_misprint_slam', color === ECHO ? 1.24 : 1);
  }

  function reachable(p: PlayerSystem, origin: THREE.Vector3, radius: number): boolean {
    if (!p.alive || isGuest(ctx) || world?.cosmetic) return false;
    const feet = p.position;
    if (Math.abs(feet.y - origin.y) > 2.3 || Math.hypot(feet.x - origin.x, feet.z - origin.z) > radius) return false;
    if (ctx.coop?.world?.dodged(p, origin, radius)) return false;
    chest.copy(origin).y += 1.15;
    return !world || world.director.clearLine(chest, dir.copy(feet).setY(feet.y + 1));
  }

  function hit(p: PlayerSystem, origin: THREE.Vector3, damage: number, knock: number) {
    p.takeDamage({ amount: damage * enemy.damageMul, from: origin, type: 'crush', source: 'misprint' });
    dir.subVectors(p.position, origin).setY(0).normalize().multiplyScalar(knock);
    p.launch(dir.setY(knock * 0.38));
  }

  // The sling can cross a player in one frame. Test the travelled segment for
  // each teammate independently, including when the host is outside the lane.
  function sweep(to: THREE.Vector3) {
    const dx = to.x - previous.x, dz = to.z - previous.z;
    const lengthSq = dx * dx + dz * dz;
    if (!lengthSq) return;
    for (const p of ctx.coop?.world?.hostPlayers() ?? solo) {
      if (flyingHits.has(p)) continue;
      const u = ((p.position.x - previous.x) * dx + (p.position.z - previous.z) * dz) / lengthSq;
      at.lerpVectors(previous, to, THREE.MathUtils.clamp(u, 0, 1));
      if (!reachable(p, at, S.slingHitRadius)) continue;
      flyingHits.add(p);
      hit(p, at, S.slingFlyDamage, 13);
    }
  }

  const unbind = controller.bindLive({
    onMoveStart(move) {
      if (move !== 'sling_windup') releaseLane();
      if (move !== 'throw_held') grabbed = false;
      const tell = world?.telegraphs;
      const pos = controller.position;
      switch (move) {
        case 'repair_stitch':
          sound('sump_misprint_repair');
          break;
        case 'fist_drag_swing':
          tell?.zone(pos, S.fistSweepRadius, T.fist_drag_swing.marks.hit, RED);
          sound('sump_misprint_sweep');
          break;
        case 'overhead_double':
          tell?.zone(pos, S.overheadRadius, T.overhead_double.marks.hit, RED);
          sound('sump_misprint_double');
          break;
        case 'echo_grab':
          tell?.zone(pos, S.echoGrabCatchRadius, T.echo_grab.marks.grab, ECHO);
          sound('sump_misprint_grab');
          break;
        case 'sling_windup':
          flyingHits.clear();
          sound('sump_misprint_sling');
          break;
        case 'sling_fly':
          previous.copy(pos);
          sound('sump_misprint_fly');
          break;
        case 'sling_land':
          sweep(pos);
          break;
        case 'goggle_flare':
          tell?.glint(eye.getWorldPosition(at), RED, 2.6, T.goggle_flare.marks.flash, eye);
          sound('sump_misprint_flare');
          break;
        case 'feed_call':
          sound('sump_misprint_feed');
          break;
        case 'winch_cut_feed': case 'winch_cut_repair': case 'winch_cut_tether':
          ctx.fx.bloodJet(char.bones[move === 'winch_cut_feed' ? B.neck : B.chest]!.getWorldPosition(at), UP, 1.6);
          // A body hit can open the shutter just before the player cuts it.
          if (!world || enemy.painAt <= world.now) {
            sound('sump_misprint_hurt');
            if (world) enemy.painAt = world.now + T[move].duration;
          }
          break;
      }
    },
    onSlingTelegraph({ from, to }) {
      const distance = from.distanceTo(to);
      const wind = T.sling_windup.duration;
      const yaw = Math.atan2(to.x - from.x, to.z - from.z);
      lane = world?.telegraphs.lane(from, yaw, distance, S.slingHitRadius * 2, wind, RED) ?? -1;
      world?.telegraphs.zone(to, S.slingLandRadius, wind + distance / S.slingFlySpeed + T.sling_land.marks.impact, RED);
    },
    onMoveMark(move, mark) {
      if (mark === 'feet_down' || mark === 'down' || mark === 'falls') impact(controller.position, 4);
      if (mark === 'flash') ctx.render.lights.flash(eye.getWorldPosition(at), RED, 65, 8, 0.31);
      if (mark === 'healed') ctx.fx.ring(enemy.center, UP, ECHO, 2);
      if (move === 'death_unregister' && mark === 'split') {
        char.bones[B.chest]!.getWorldPosition(at);
        ctx.fx.bloodJet(at, UP, 2.2);
        ctx.fx.sparks(at, UP, 32, RED);
        ctx.camera.addTrauma(0.45);
        ctx.time.hitStop(0.09, 0.08);
        sound('sump_misprint_split');
      }
    },
    onAttackHit({ move, origin, damage, radius, mark }) {
      if (move === 'sling_fly') {
        sweep(origin);
        return;
      }
      impact(origin, radius, mark === 'hit2' ? ECHO : RED);
      if (move === 'overhead_double' && mark === 'hit' && !controller.severedLimbs.includes('echoUpperArm')) {
        world?.telegraphs.zone(origin, radius, T.overhead_double.marks.hit2 - T.overhead_double.marks.hit, ECHO);
      }
      for (const p of ctx.coop?.world?.hostPlayers() ?? solo) {
        // Jump the low sweep and landing shock, dash clear of the double strike.
        if (move !== 'overhead_double' && p.position.y - S.floorY > 0.72) continue;
        if (!reachable(p, origin, radius)) continue;
        hit(p, origin, damage, move === 'sling_land' ? 12 : mark === 'hit' && move === 'overhead_double' ? 2 : 8);
      }
    },
    onEchoGrab() {
      grabbed = reachable(ctx.player, controller.position, S.echoGrabCatchRadius);
      if (!grabbed) return;
      sound('fist_heavy', 0.8);
      ctx.camera.addTrauma(0.23);
      ctx.player.launch(dir.subVectors(controller.position, ctx.player.position).normalize().multiplyScalar(2).setY(2.5));
    },
    onThrowHeld({ origin, direction, speed, damage }) {
      // The hold is breakable. A dash or a stagger before release cancels the throw.
      if (!grabbed || !reachable(ctx.player, origin, S.echoGrabCatchRadius + 0.45)) return;
      ctx.player.takeDamage({ amount: damage * enemy.damageMul, from: origin, type: 'melee', source: 'misprint' });
      ctx.player.launch(dir.copy(direction).multiplyScalar(speed));
      sound('enemy_swing', 0.77);
    },
    onRestoreLimb(bone) {
      (char as Character).restoreLimb(B[bone]);
      for (const [region, hp] of pools) {
        if (!enemy.limbHp.has(region) && !char.severed.has(region)) enemy.limbHp.set(region, hp);
      }
      world?.enemies.model.updateMaim(enemy);
      ctx.fx.bloodJet(char.bones[B[bone]]!.getWorldPosition(at), UP, 0.65);
    },
    onSpawnFeedClones({ enemyId, positions }) {
      if (isGuest(ctx)) return;
      let count = ctx.enemies.alive.filter(e => e.id === enemyId).length;
      for (const pos of positions) {
        if (count++ >= 4) break;
        const clone = ctx.enemies.spawn(enemyId, pos);
        if (clone) feedDrops.add(clone.uid);
      }
    },
  });

  const boss: BossController = {
    phase: 0,
    deathSeconds: T.death_unregister.duration,
    holdDeathPose: true,
    filter(e, _w, amount) {
      // DamageModel subtracts the returned amount immediately afterwards. Rebase
      // before *every* pellet, even if the controller healed between two hits.
      e.health = controller.hp;
      return controller.damageBody(amount).applied;
    },
    drive(e, w) {
      world = w;
      e.position.copy(controller.position);
      e.yaw = controller.yaw;
      e.health = controller.hp;
      e.airborne = e.position.y > S.floorY + 0.02;
      e.groundY = S.floorY;
    },
    onLimbLost(_e, _w, region) {
      const limb = LIMBS[region];
      if (limb) controller.severLimb(limb);
    },
    onDeath(e, w) {
      controller.bodyKilled();
      releaseLane();
      e.velocity.setScalar(0);
      // Mission sweeps remove the two tagged reinforcement squads. Periodic
      // FEED drops have no squad tag, so retire only our own surviving clones.
      for (const clone of [...w.enemies.alive]) {
        if (!feedDrops.has(clone.uid)) continue;
        ctx.events.emit('enemy:escaped', { enemy: clone });
        w.enemies.withdraw(clone);
      }
      feedDrops.clear();
      ctx.audio.play('boss_death');
      ctx.time.hitStop(0.12, 0.06);
      ctx.camera.addTrauma(0.35);
    },
    dying() {
      // The director continues stepping death_unregister after removal from alive.
      poseMisprint(char, controller, clock);
    },
    finish() {
      finished = true;
      eye.removeFromParent();
      // Split along the diagonal staple line in the pitched chest's own frame.
      const trunk = char.bones[B.chest]!;
      const point = trunk.localToWorld(new THREE.Vector3(0, 0.04, 0));
      const normal = new THREE.Vector3(1, -0.72, 0).transformDirection(trunk.matrixWorld);
      ctx.gore.slice(char, point, normal, {
        type: 'slash', source: 'misprint', amount: controller.maxHp, point, dir: normal, force: 12,
      });
    },
  };

  enemy.boss = boss;
  // Whole-leg hits on the hanging body can only take the shin. Keep the shared
  // definition untouched and restore ordinary cuts when all three lines are gone.
  enemy.def = { ...baseDef, severAt: { legL: 'shinL', legR: 'shinR' } };
  enemy.entrance = 'none';
  enemy.maxHealth = controller.maxHp;
  enemy.health = controller.hp;
  enemy.position.copy(previous);
  char.root.position.copy(previous);
  char.root.rotation.y = enemy.yaw = controller.yaw;
  controller.startEncounter();
  // The campaign starts the drop before mounting this body. A standalone
  // encounter starts it here. Both orders must get exactly one arrival call.
  if (controller.currentMove === 'drop_in' && controller.moveTime < T.drop_in.marks.feet_down) {
    sound('sump_misprint_wake');
  }

  return {
    update(dt) {
      if (disposed || finished || enemy.uid !== uid || enemy.boss !== boss) return;
      clock += dt;
      if (!enemy.alive) return;
      if (!controller.survivingWinchCount) enemy.def = baseDef;
      boss.phase = 3 - controller.survivingWinchCount;
      enemy.health = controller.hp;
      const pos = controller.position;
      if (controller.currentMove === 'sling_fly') {
        sweep(pos);
        trail -= dt;
        if (trail <= 0) {
          trail = 0.045;
          ctx.fx.sparks(at.copy(pos).setY(S.floorY + 0.15), UP, 8, RED);
        }
      }
      if (dt > 0) enemy.velocity.subVectors(pos, previous).multiplyScalar(1 / dt).setY(0);
      previous.copy(pos);
      enemy.position.copy(pos);
      enemy.yaw = controller.yaw;
      char.root.position.copy(pos);
      char.root.rotation.y = enemy.yaw;
      poseMisprint(char, controller, clock);
      char.bones[B.chest]!.getWorldPosition(enemy.center);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unbind();
      releaseLane();
      eye.removeFromParent();
      if (enemy.uid === uid && enemy.boss === boss) {
        enemy.def = baseDef;
        if (enemy.alive) enemy.boss = priorBoss;
      }
    },
  };
}
