/**
 * OWNER: the SURVIVAL builder. The two shots an Elite puts into his own side: the mercy shot into a man past saving, and the
 * deserter's execution after its warning. They are ordinary attacks (never picked by the AI: the survival side starts them),
 * so a co-op guest sees the aim, the flash and the tracer as with any other. Who is hit and when is the host's business,
 * through `shots`.
 */
import * as THREE from 'three';
import type { AiWorld } from '../../aiWorld';
import { muzzleOf, muzzleSocket } from '../../attacks';
import type { AttackDef } from '../../brain';
import type { Enemy } from '../../Enemy';
import { DISCIPLINE, MERCY } from './survivalPlan';

export interface ShotHooks {
  /** Where this man's gun should point (world), written into `out`. False: nothing to point at. */
  target(shooter: Enemy, out: THREE.Vector3): boolean;
  mercy(shooter: Enemy): void;
  /** One round of the execution burst. False: no round leaves the gun (he turned back). */
  execute(shooter: Enemy, round: number): boolean;
  ended(shooter: Enemy, interrupted: boolean, which: 'mercy' | 'execute'): void;
}

/** Set by the survival module on the machine that decides; null on a guest, which only shows them. */
export const shots: { hooks: ShotHooks | null } = { hooks: null };

const RED = 0xff2414;
const _muzzle = new THREE.Vector3();
const _to = new THREE.Vector3();
const _dir = new THREE.Vector3();

/** Holds the gun on the mark (or, on a guest, along the line the host sent). */
function hold(e: Enemy): void {
  muzzleOf(e, _muzzle);
  if (shots.hooks?.target(e, _to)) {
    e.aimDir.subVectors(_to, _muzzle).normalize();
    e.yaw = Math.atan2(_to.x - e.position.x, _to.z - e.position.z);
  }
  e.face = 'lock';
  if (e.eliteBody) e.eliteBody.holdAim = true;
}

function round(e: Enemy, w: AiWorld, volume: number): void {
  muzzleOf(e, _muzzle);
  if (shots.hooks?.target(e, _to)) _dir.subVectors(_to, _muzzle);
  else _dir.copy(e.aimDir).multiplyScalar(5);
  const far = Math.max(0.5, _dir.length());
  _dir.divideScalar(far);
  _to.copy(_muzzle).addScaledVector(_dir, far);
  w.ctx.fx.tracer(_muzzle, _to, 'enemy');
  w.ctx.combat.enemyMuzzle(_muzzle, _dir, 'enemy', muzzleSocket(e));
  w.ctx.audio.play('enemy_smg', { position: _muzzle, pitch: 0.72, volume });
  e.char.anim.play('shoot', 1.4);
}

function done(e: Enemy, w: AiWorld, interrupted: boolean, which: 'mercy' | 'execute'): void {
  if (e.eliteBody) e.eliteBody.holdAim = false;
  if (e.laser >= 0) {
    w.telegraphs.releaseLaser(e.laser);
    e.laser = -1;
  }
  shots.hooks?.ended(e, interrupted, which);
}

export const MERCY_SHOT: AttackDef = {
  name: 'eliteMercy',
  range: [0, 1e6],
  los: false,
  token: null,
  cooldown: [0.5, 0.5],
  windup: MERCY.windup,
  active: 0.12,
  recover: 0.35,
  moveMul: 0,
  requires: () => false,
  begin(e) {
    hold(e);
  },
  windupTick(e) {
    hold(e);
  },
  fire(e, w) {
    hold(e);
    round(e, w, 1);
    shots.hooks?.mercy(e);
  },
  end(e, w, interrupted) {
    done(e, w, interrupted, 'mercy');
  },
};

export const EXECUTE_SHOT: AttackDef = {
  name: 'eliteExecute',
  range: [0, 1e6],
  los: false,
  token: null,
  cooldown: [0.5, 0.5],
  windup: DISCIPLINE.warn,
  active: DISCIPLINE.burstGap,
  shots: DISCIPLINE.burst,
  recover: 0.5,
  moveMul: 0,
  requires: () => false,
  begin(e, w) {
    hold(e);
    // The red line from his gun to the man's head: he means it.
    e.laser = w.telegraphs.acquireLaser(RED, 0.45);
  },
  windupTick(e, w) {
    hold(e);
    if (e.laser < 0) return;
    muzzleOf(e, _muzzle);
    if (!shots.hooks?.target(e, _to)) _to.copy(_muzzle).addScaledVector(e.aimDir, 5);
    w.telegraphs.aimLaser(e.laser, _muzzle, _to);
  },
  fire(e, w, index) {
    hold(e);
    if (e.laser >= 0) {
      w.telegraphs.releaseLaser(e.laser);
      e.laser = -1;
    }
    if (shots.hooks && !shots.hooks.execute(e, index)) return;
    round(e, w, 0.85);
  },
  end(e, w, interrupted) {
    done(e, w, interrupted, 'execute');
  },
};

export const SURVIVAL_ATTACKS: readonly AttackDef[] = [MERCY_SHOT, EXECUTE_SHOT];
