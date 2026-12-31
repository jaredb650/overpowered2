/**
 * The Gaff's grapple hook on a body (docs/notes/weapons.md, "The Gaff"). weapons/harpoon.ts flies the hook, draws the cable
 * and reads the trigger; this decides what the hook has hold of and what the line does to him.
 *
 *   - An ordinary man (`haul`): the hook goes into him, his fight is over, and holding the trigger reels him in off his feet.
 *     As he arrives an execution takes over (`Executions.beginHaul`). Anyone on their feet in his way is bowled over.
 *   - A riot shield (`shield`): the reel pulls it out of his hand, and he is left stumbling with nothing in front of him.
 *   - Heavy armour (`plate`): the reel tears off the plate the hook bit, one a throw. Only a heavy man with none left, or
 *     nearly dead, can be hauled in; until then a hook in his bare body is the harpoon's own tug of war (`tow`).
 *
 * Alone only, as executions are: in co-op and PvP `bite` answers null and the hook lands as the harpoon it always was.
 * Everything runs on the player's clock, from the weapon's own update. Nothing is made per frame.
 */
import * as THREE from 'three';
import { HumanoidBone as B, type GoreRegion } from '../characters/rig';
import { CG, type RayHit } from '../core/contracts';
import type { EnemyInstance, HookBite, HookStep, HookSystem } from '../core/gameplay';
import { clamp, smoothstep, wrapAngle } from '../core/math';
import { hookMesh } from '../weapons/hookModel';
import type { AiWorld } from './aiWorld';
import type { Plate } from './armor';
import { say } from './attacks';
import { finishAttack } from './brain';
import type { Enemy } from './Enemy';
import type { EnemyManager } from './EnemyManager';
import { moveToPose } from './movement';
import { bodyTypeOf, isEliteId } from './outpost/elite/plan';
import { CaughtPose, LivePose, ManBody, pose, type ManPose } from './outpost/executions/manBody';
import { HOOK_IN } from './hookIn';
import { shieldBlocksAngleAndRegion } from './shieldRules';

export const HOOK = {
  /** Reel speed on a man, m/s, and how fast it gets there. */
  speed: 27,
  accel: 190,
  /** The scene takes him this far from the player's face-to-face spot: he covers the rest inside it at the same speed. */
  handOver: 2.3,
  /** Arrived with no scene to go to (the player in mid-air): he is held this near for up to `wait` s, then dropped. */
  hold: 1.35,
  wait: 1.6,
  /** Hooked and not reeled, he works it out of himself in this long. */
  loose: 5,
  /** A wall in the way that he cannot be lifted over ends it after this. */
  snag: 0.7,
  /** Men on their feet within this of him go down, at this speed. */
  bowl: 1.05,
  bowlSpeed: 6.5,
  bowlPoints: 50,
  /** Health share under which even a man too heavy to haul is hauled. */
  weak: 0.4,
  /** Plates on him from which he counts as armoured, not a man in a helmet and vest. */
  plates: 3,
  /** Seconds a man is off balance after his plate or his shield is pulled. */
  plateStun: 0.75,
  shieldStun: 1.25,
  /** The torn piece takes this long to reach the player's feet for each metre, and at least and at most. */
  tearPace: 1 / 17,
  tearLeast: 0.3,
  tearMost: 0.8,
} as const;

/** Hooked and standing: both hands at the thing in his chest, dragged a little forward by it, his feet braced against it. */
const SNAGGED: ManPose = pose({
  pitch: 0.16, curl: 0.2, head: 0.28, jolt: 0.7,
  armL: [0.5, -0.66, 0.56], foreL: [-0.62, 0.42, 0.66], armR: [-0.5, -0.66, 0.56], foreR: [0.62, 0.36, 0.7],
  legL: [0.16, -0.93, 0.34], shinL: [0.03, -0.99, -0.1], legR: [-0.16, -0.95, -0.24], shinR: [-0.05, -0.9, -0.42],
});
/** On the reel: his chest goes first and the rest of him is left behind it. */
const DRAGGED: ManPose = pose({
  pitch: 0.62, curl: -0.42, head: -0.42, jolt: 1,
  armL: [0.72, 0.12, -0.68], foreL: [0.5, 0.3, -0.81], armR: [-0.72, 0.02, -0.7], foreR: [-0.56, 0.28, -0.78],
  legL: [0.2, -0.86, -0.46], shinL: [0.08, -0.62, -0.78], legR: [-0.16, -0.94, -0.12], shinR: [-0.06, -0.5, -0.86],
});

const HEAVY_HP = 400;

/** Which man wears so much that the hook only ever gets a piece of it. */
export function armoured(e: Pick<Enemy, 'isBoss' | 'maxHealth' | 'id' | 'plates'>): boolean {
  let live = 0;
  for (const p of e.plates) if (p.hp > 0) live++;
  return e.isBoss || e.maxHealth >= HEAVY_HP || bodyTypeOf(e.id) === 'brute' || isEliteId(e.id) || e.id === 'juggernaut' || e.id === 'titan' || live >= HOOK.plates;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _v = new THREE.Vector3();
const _hips = new THREE.Vector3();
const _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const _ray: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

export class Hooked implements HookSystem {
  /** Drawn again once he is posed, so the cable's end is where the hook is on this frame (weapons/harpoon.ts). */
  posed: (() => void) | null = null;
  private e: Enemy | null = null;
  private uid = -1;
  private kind: HookBite = 'haul';
  private plate: Plate | null = null;
  /** The bone the hook is in, its place there, and the way its points face there. */
  private bone: number = B.chest;
  private readonly local = new THREE.Vector3();
  private readonly along = new THREE.Vector3();
  private readonly settle = new THREE.Vector3();
  private readonly settleAlong = new THREE.Vector3();
  private inTrunk = false;
  private t = 0;
  private speed = 0;
  private snag = 0;
  private waited = 0;
  private reeling = false;
  /** 0 on his feet to 1 flat out on the line. */
  private out = 0;
  private lift = 0;
  private lineY = 0;
  private readonly bowled = new Set<number>();
  private readonly near: EnemyInstance[] = [];
  private readonly caught = new CaughtPose();
  private readonly body = new ManBody();
  private readonly live = new LivePose();

  constructor(private readonly w: AiWorld, private readonly m: EnemyManager) {}

  init(): void {
    const { ctx } = this.w;
    ctx.render?.beforeDraw?.add(this.late);
    ctx.events.on('run:start', () => this.clear());
  }

  /** The man being reeled in now, for the tests and the probe. */
  get victim(): Enemy | null {
    return this.kind === 'haul' ? this.e : null;
  }

  bite(enemy: EnemyInstance, point: THREE.Vector3, dir: THREE.Vector3, region: GoreRegion, bone: number): HookBite | null {
    const e = enemy as Enemy;
    this.drop();
    if (!this.m.executions.allowed() || !e.alive || e.scriptedNpc || e.pinned || e.carried || e.nonHostile || e.entrance !== 'none') return null;
    const upright = !e.downed && !e.airborne;
    const blocks = upright && e.shield && e.shieldBroken <= 0 && shieldBlocksAngleAndRegion(e.yaw, dir.x, dir.y, dir.z, region);
    if (blocks) return this.take(e, 'shield', point, dir, B.handL);
    const heavy = armoured(e);
    const plate = heavy || e.plates.some(p => p.hp > 0 && p.spec.tough) ? this.m.model.hookPlate(e, region, dir, point) : null;
    if (plate && (heavy || plate.spec.tough)) {
      this.plate = plate;
      return this.take(e, 'plate', point, dir, plate.spec.bone);
    }
    if (e.isBoss || e.machine) return null;
    if (heavy && e.health > e.maxHealth * HOOK.weak) return 'tow';
    if (!upright || !this.m.executions.mayHaul(e)) return null;
    this.take(e, 'haul', point, dir, bone);
    this.inTrunk = region === 'chest' || region === 'abdomen';
    if (this.inTrunk) {
      // A hook in the trunk works round to the breastbone, wherever it went in: that is what he hangs from.
      this.bone = B.chest;
      this.lodge(e, point, dir);
      const h = e.char.rig.height;
      this.settle.set(0, 0.07 * h, 0.074 * h);
      this.settleAlong.set(0, 0.12, -1).normalize();
    }
    this.seize(e);
    return 'haul';
  }

  private take(e: Enemy, kind: HookBite, point: THREE.Vector3, dir: THREE.Vector3, bone: number): HookBite {
    this.e = e;
    this.uid = e.uid;
    this.kind = kind;
    this.bone = e.char.bones[bone] ? bone : 0;
    this.t = this.speed = this.snag = this.waited = this.out = this.lift = 0;
    this.reeling = this.inTrunk = false;
    this.bowled.clear();
    this.lodge(e, point, dir);
    this.settle.copy(this.local);
    this.settleAlong.copy(this.along);
    return kind;
  }

  /** The hook's place and way in the bone it went into. */
  private lodge(e: Enemy, point: THREE.Vector3, dir: THREE.Vector3): void {
    const bone = e.char.bones[this.bone]!;
    bone.updateWorldMatrix(true, false);
    _m.copy(bone.matrixWorld).invert();
    this.local.copy(point).applyMatrix4(_m);
    this.along.copy(dir).transformDirection(_m);
  }

  /** He is the line's: no brain, no gun up, nobody else's to grab. */
  private seize(e: Enemy): void {
    const { gore } = this.w.ctx;
    if (e.attack) finishAttack(e, this.w, true);
    if (e.physical && gore.giveBack?.(e.char)) {
      e.position.copy(e.char.root.position);
      e.physical = false;
    }
    this.caught.take(e.char);
    e.scriptedNpc = e.carried = e.pinned = true;
    e.mode = 'hold';
    e.velocity.set(0, 0, 0);
    e.push.set(0, 0, 0);
    e.reel.set(0, 0, 0);
    this.lineY = e.position.y;
    gore.wound(e.char, {
      amount: 0, type: 'melee', source: 'gaff', force: 0, point: _a.setFromMatrixPosition(e.char.bones[this.bone]!.matrixWorld).clone(), dir: _d.copy(this.along).clone(), region: 'chest', bone: this.bone,
    }, 0.6);
    say(e, this.w, e.def.voice.pain, 0.9);
  }

  step(dt: number, reel: boolean, eye: THREE.Vector3, at: THREE.Vector3, along: THREE.Vector3): HookStep {
    const e = this.e;
    if (!e || !e.alive || e.uid !== this.uid) {
      this.clear();
      return 'lost';
    }
    this.t += dt;
    let out: HookStep = 'on';
    if (this.kind === 'haul') out = this.haul(e, dt, reel);
    else if (this.kind === 'plate' && (!this.plate || this.plate.hp <= 0)) out = 'lost';
    else if (this.kind === 'shield' && !e.shield) out = 'lost';
    else if (reel) out = this.tear(e, eye);
    if (out === 'on' || out === 'torn') this.where(at, along);
    if (out !== 'on') this.clear();
    return out;
  }

  /** Where the hook is, on the bones as they stand. */
  where(at: THREE.Vector3, along: THREE.Vector3): boolean {
    const bone = this.e?.char.bones[this.bone];
    if (!bone) return false;
    const mesh = this.kind === 'plate' ? this.plate?.mesh : null;
    if (mesh?.parent) mesh.getWorldPosition(at);
    else at.copy(this.local).applyMatrix4(bone.matrixWorld);
    along.copy(this.along).transformDirection(bone.matrixWorld);
    return true;
  }

  /** The plate or the shield comes off him and flies to the player's feet. */
  private tear(e: Enemy, eye: THREE.Vector3): HookStep {
    const p = this.w.ctx.player;
    const yaw = p.yaw;
    // Past the player's left hip, not into the lens.
    _b.set(eye.x - Math.cos(yaw) * 0.75, eye.y - 1.15, eye.z + Math.sin(yaw) * 0.75).sub(e.center);
    const T = clamp(_b.length() * HOOK.tearPace, HOOK.tearLeast, HOOK.tearMost);
    _v.copy(_b).divideScalar(T);
    // What the debris's own fall (armor.ts, 28 m/s²) takes from it on the way.
    _v.y += 14 * T;
    const toMe = _d.set(_b.x, 0, _b.z).normalize();
    if (this.kind === 'shield') {
      this.m.model.pullShield(e, _v);
      this.m.model.yank(e, toMe, HOOK.shieldStun, 4.2);
    } else {
      this.m.model.pullPlate(e, this.plate!, _v);
      this.m.model.yank(e, toMe, HOOK.plateStun, 2.4);
    }
    this.w.ctx.camera.addTrauma?.(0.2);
    this.w.ctx.camera.kick?.(-0.02, 0);
    return 'torn';
  }

  private haul(e: Enemy, dt: number, reel: boolean): HookStep {
    const { ctx } = this.w;
    const p = ctx.player;
    // Round to the breastbone in the first moments.
    const w = 1 - Math.exp(-dt * 16);
    this.local.lerp(this.settle, w);
    this.along.lerp(this.settleAlong, w).normalize();

    _b.subVectors(p.position, e.position);
    const flat = Math.hypot(_b.x, _b.z);
    _d.set(_b.x, 0, _b.z).divideScalar(Math.max(flat, 1e-4));
    e.yaw += wrapAngle(Math.atan2(_d.x, _d.z) - e.yaw) * (1 - Math.exp(-dt * 13));
    e.mode = 'hold';
    if (reel) {
      if (!this.reeling) {
        this.reeling = true;
        const s = this.m.executions.standing(e);
        if (s && s.weapon !== 'none') this.m.executions.o.dropWeapon(s, false);
        say(e, this.w, 'vox_scream', 0.85);
        ctx.audio.play('exec_spear_pull', { position: e.center, volume: 1 });
        ctx.camera.kick?.(-0.024, 0);
      }
      this.t = 0;
      this.speed = Math.min(HOOK.speed, this.speed + HOOK.accel * dt);
    } else {
      this.speed = Math.max(0, this.speed - 90 * dt);
      if (this.speed === 0 && this.t > HOOK.loose) return this.letGo(e, 0.9);
    }
    this.out += ((this.speed > 4 ? 1 : 0) - this.out) * (1 - Math.exp(-dt * 13));

    if (this.speed > 0 && flat <= HOOK.handOver + 0.6 && Math.abs(_b.y) < 1.6 && this.m.executions.beginHaul(e, this.inTrunk)) {
      this.leaveHook(e);
      return 'executed';
    }
    const left = flat - HOOK.hold;
    if (left <= 0.02) {
      this.waited += dt;
      if (this.waited > HOOK.wait) return this.letGo(e, 1.3);
    }
    const go = Math.min(this.speed * dt, Math.max(0, left));
    const from = _a.copy(e.position);
    // Up or down the straight line to the player, but over whatever floor is under him.
    this.lineY += clamp(p.position.y - this.lineY, -this.speed * dt, this.speed * dt) * clamp(go / Math.max(left, 0.4));
    this.lineY += this.lift * dt;
    const floor = this.floorUnder(e);
    const skim = 0.16 * this.out;
    let y = Math.max(this.lineY, floor + skim);
    if (this.speed === 0) y = Math.max(floor, e.position.y - 9 * dt);
    _v.copy(e.position).addScaledVector(_d, go);
    _v.y = y;
    moveToPose(e, this.w, _v);
    e.velocity.copy(_d).multiplyScalar(this.speed);
    // Held up on something: lifted over it if the player is above or it is low, else the line gives up.
    const moved = Math.hypot(e.position.x - from.x, e.position.z - from.z);
    if (go > 0.01 && moved < go * 0.25) {
      this.snag += dt;
      this.lift = e.position.y < Math.max(p.position.y, floor) + 1.2 ? 13 : 0;
      this.lineY = Math.max(this.lineY, e.position.y);
      if (this.snag > HOOK.snag) return this.letGo(e, 1.1);
    } else {
      this.snag = Math.max(0, this.snag - dt * 2);
      this.lift = 0;
    }
    e.center.copy(e.position);
    e.center.y += e.def.chest;
    e.char.root.position.copy(e.position);
    e.char.root.rotation.y = e.yaw;
    if (this.speed > 8) this.bowl(e);
    return 'on';
  }

  private floorUnder(e: Enemy): number {
    const from = _hips.copy(e.position);
    from.y += 1;
    return this.w.ctx.physics.raycastInto(from, DOWN, 40, CG.World, _ray) ? _ray.point.y : e.position.y - 40;
  }

  /** He goes through whoever is standing in the way. */
  private bowl(e: Enemy): void {
    const { ctx } = this.w;
    this.m.query(e.center, HOOK.bowl, this.near);
    for (const o of this.near as Enemy[]) {
      if (o === e || this.bowled.has(o.uid) || o.scriptedNpc || o.carried || o.nonHostile || o.isBoss || o.machine || armoured(o)) continue;
      this.bowled.add(o.uid);
      _v.subVectors(o.position, e.position).setY(0).normalize().multiplyScalar(0.7).add(_d).normalize();
      if (!this.m.knockdown(o, _v, HOOK.bowlSpeed)) continue;
      ctx.audio.play('body_thud', { position: o.center, volume: 0.9, pitchJitter: 0.08 });
      ctx.progression?.award?.(HOOK.bowlPoints, 'BOWLED OVER', o.center);
    }
  }

  /** The hook stays in him for the scene, on the bone it is in. */
  private leaveHook(e: Enemy): void {
    const mesh = hookMesh();
    mesh.position.copy(this.local);
    mesh.quaternion.setFromUnitVectors(UP, this.along);
    e.char.attachProp(this.bone, mesh, true);
    HOOK_IN.set(e.char, { mesh, bone: this.bone });
  }

  /** Off the line alive: his own man again, stumbling. */
  private letGo(e: Enemy, stun: number): HookStep {
    this.free(e, stun);
    return 'lost';
  }

  private free(e: Enemy, stun: number): void {
    if (this.kind !== 'haul' || !e.alive || e.uid !== this.uid) return;
    e.scriptedNpc = e.carried = e.pinned = false;
    e.mode = 'flow';
    e.velocity.multiplyScalar(0.2);
    e.airborne = e.position.y - this.floorUnder(e) > 0.4;
    e.char.anim.blendFrom?.(0.2);
    this.m.model.yank(e, _d.set(Math.sin(e.yaw), 0, Math.cos(e.yaw)), stun, this.speed > 4 ? 3 : 1);
  }

  drop(): void {
    if (this.e) this.free(this.e, 0.9);
    this.clear();
  }

  private clear(): void {
    this.e = null;
    this.plate = null;
    this.uid = -1;
  }

  /** After his own animation has run and before he is drawn. */
  private readonly late = (): void => {
    const e = this.e;
    if (!e || this.kind !== 'haul' || !e.alive || e.uid !== this.uid) {
      if (e) this.posed?.();
      return;
    }
    const { char } = e;
    const h = char.rig.height / 1.85;
    this.live.mix(SNAGGED, DRAGGED, smoothstep(0, 1, this.out));
    _hips.copy(e.position);
    _hips.y += (0.9 - 0.06 * this.out) * h;
    // On the reel his feet trail: his hips are behind his chest, which is over his place.
    _hips.x -= Math.sin(e.yaw) * 0.3 * this.out * h;
    _hips.z -= Math.cos(e.yaw) * 0.3 * this.out * h;
    this.body.solve(char.rig, _hips, e.yaw, this.live, this.w.ctx.time.playerElapsed, e.position.y - 0.16 * this.out);
    const age = this.reeling ? 1 : clamp(this.t / 0.14);
    this.body.apply(char, age, this.caught);
    this.posed?.();
  };
}
