/** Drive the co-op Bailiff from the already interpolated PvP timeline. No second network buffer or co-op HUD. */
import * as THREE from 'three';
import type { CharacterInstance, CharacterLibrary } from '../core/contracts';
import type { CharacterLibraryImpl } from '../characters/CharacterLibrary';
import type { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import { HumanoidBone as H } from '../characters/rig';
import { DOING, type Pose } from '../net/pose';
import { PLAYER_BODY, animatePlayer, playerSkin } from '../net/playerBody';
import { RemoteMotion } from '../net/remoteMotion';
import { WEAPONS } from '../weapons/data';
import type { RemotePvpPlayer, PvpWeaponShape } from './hitboxes';
import { PVP_PLAYER_FLAG as F } from './types';

type Held = NonNullable<RemotePvpPlayer['held']>;
const anchor = (): Held => ({ root: new THREE.Object3D(), muzzle: new THREE.Vector3(), support: null });

/** One tint per team and source skin, including the character library's reduced-detail skin. */
export class PlayerSkins {
  private readonly skins = new Map<THREE.Material, Map<THREE.Color, THREE.Material>>();

  get(base: THREE.Material, color: THREE.Color): THREE.Material {
    let team = this.skins.get(base);
    if (!team) this.skins.set(base, team = new Map());
    let skin = team.get(color);
    if (!skin) team.set(color, skin = playerSkin(base, color, true));
    return skin;
  }

  dispose(): void {
    for (const team of this.skins.values()) for (const skin of team.values()) skin.dispose();
    this.skins.clear();
  }
}

export class CoopBody {
  readonly char: CharacterInstance;
  private readonly original: THREE.Material | THREE.Material[];
  private readonly motion: RemoteMotion;
  private readonly pose: Pose = { position: [0, 0, 0], velocity: [0, 0, 0], pitch: 0, yaw: 0, weapon: '', move: 'walk', seq: 0 };
  private readonly right = anchor();
  private readonly left = anchor();
  private readonly support = new THREE.Vector3();
  private main: Held | null = null;
  private other: Held | null = null;
  private reload = false;
  private elapsed = 0;
  private lod = -1;
  private color?: THREE.Color;
  private base!: THREE.Material;

  constructor(characters: CharacterLibrary, parent: THREE.Group) {
    const sockets = (characters as CharacterLibraryImpl).sockets(PLAYER_BODY);
    const c = this.char = characters.spawn(PLAYER_BODY, 'player');
    this.original = c.mesh.material;
    this.motion = new RemoteMotion((c.anim as HumanoidAnimator).moveBody(), sockets.handR!, sockets.handL!);
    parent.add(c.root);
  }

  update(p: RemotePvpPlayer, kind: PvpWeaponShape, dual: boolean, dt: number, distanceSq: number,
    skins: PlayerSkins, shot: boolean, stale: boolean, weapon: THREE.Matrix4, left: THREE.Matrix4, chest: THREE.Matrix4): void {
    const { char: c, pose, motion } = this;
    const { flags: f, weaponId: id, motion: a } = p;
    const lod = distanceSq < 16 ** 2 ? 0 : distanceSq < 42 ** 2 ? 1 : 2;
    const color = p.materials.trim.color;
    const changed = this.lod !== lod || this.color !== color;
    if (changed) {
      if (this.lod !== lod) {
        c.mesh.material = this.original;
        c.setLod?.(lod);
        this.base = c.mesh.material as THREE.Material;
      }
      c.mesh.material = skins.get(this.base, color);
      c.setShadowActive?.(lod === 0);
      this.lod = lod;
      this.color = color;
    }
    c.root.position.copy(p.position);
    c.root.rotation.y = p.yaw + Math.PI;
    const main = !id || id === 'fists' ? null : p.held ?? this.right;
    const other = dual ? p.heldLeft ?? this.left : null;
    const switched = pose.weapon !== (id ?? '') || main !== this.main || other !== this.other;
    if (switched) {
      pose.weapon = id ?? '';
      this.main = main;
      this.other = other;
      this.right.support = dual || kind === 'pistol' ? null : kind !== 'blade' ? this.support.set(-0.045, 0.03, -0.24)
        : id === 'sword' || id === 'greatsword' || id === 'shovel' ? this.support.set(-0.035, 0, 0.14) : null;
      motion.bind(pose.weapon, kind === 'blade', main, other);
      (c.anim as HumanoidAnimator).setStance(kind === 'blade' ? 'blades' : kind === 'pistol' ? 'pistol' : kind === 'heavy' ? 'heavy' : 'rifle');
      this.reload = false;
    }
    const strike = a.action && a.progress === 0;
    const reloading = !!id && !!(f & F.reloading) && kind !== 'blade';
    if (strike) {
      if (a.action === 'kick') motion.gesture('kick');
      else {
        const heavy = a.action === 'heavy' || a.action === 'lunge';
        const move = a.action === 'lunge' ? 'heavyThrust'
          : id === 'fists' ? heavy ? a.variant % 2 ? 'heavyLeft' : 'heavyRight' : a.variant % 2 ? 'light1' : 'light2'
          : heavy ? 'heavy' : undefined;
        motion.gesture(heavy ? 'heavy' : 'swing', { move, duration: a.swingDuration });
      }
    } else if (shot) {
      c.anim.play('shoot', 1.4);
      motion.gesture('shoot', { left: a.leftShot });
    }
    if (reloading && id && !this.reload) {
      const def = WEAPONS[id], tube = def.shellReload;
      motion.gesture('reload', { duration: tube ? tube.start + tube.perShell * def.magSize : def.reloadTime,
        shells: tube ? def.magSize : 0 });
    } else if (!reloading && this.reload) motion.endReload();
    const newReload = this.reload !== reloading;
    this.reload = reloading;
    // Positions stay smooth every frame. Reduce distant joint work, waking immediately on actions and kit changes.
    this.elapsed += dt;
    if (changed || switched || strike || shot || newReload || this.elapsed >= (lod === 2 ? 1 / 15 : lod ? 1 / 30 : 0)) {
      p.position.toArray(pose.position);
      if (stale) pose.velocity.fill(0);
      else p.velocity.toArray(pose.velocity);
      pose.yaw = p.yaw;
      pose.pitch = p.pitch;
      pose.move = p.vehicleSlot >= 0 ? 'mantle' : f & F.jet ? 'jet' : f & F.wallrunL ? 'wallrun' : f & F.wallrunR ? 'wallrunR'
        : f & F.slide ? 'slide' : f & F.airborne ? 'airborne' : f & F.crouch ? 'crouch'
        : Math.hypot(pose.velocity[0], pose.velocity[2]) > 8 ? 'sprint' : 'walk';
      pose.flags = (f & F.ads ? DOING.ads : 0) | (f & F.blocking ? DOING.guard : 0);
      animatePlayer(c, motion, pose, Math.min(this.elapsed, 0.15), false, a.draw);
      this.elapsed = 0;
    } else c.root.updateMatrixWorld(true);
    const ribs = c.bones[H.chest]!.matrixWorld;
    weapon.copy(main?.root.matrixWorld ?? ribs);
    if (other) left.copy(other.root.matrixWorld);
    chest.copy(ribs).multiply(facing);
  }

  release(): void {
    this.motion.clear();
    this.char.mesh.material = this.original;
    this.char.release();
  }
}

const facing = new THREE.Matrix4().makeRotationY(Math.PI);
