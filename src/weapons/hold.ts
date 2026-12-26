/**
 * What a planted charge holds on to. A satchel charge or a sticky bomb that lands on something that moves goes where it goes:
 *
 * - **a body**: the bone it struck, while the man lives, when he is a ragdoll, and on the limb if that bone is cut off with
 *   one (gore says so: `gore:limb`);
 * - **a hit box that moves** (an enemy vehicle's part, a wreck, anything else a system moves by hand): the box itself,
 *   wherever it is put and however it is turned;
 * - **a carrier** (`carry`): a thing whose hit box is not where it is the whole time. A player's vehicle puts its box away
 *   while the local player drives it, so its box answers for its model instead.
 *
 * When what it held is gone (the body is cleared away or blown apart, the bone is burst, the box is taken off the map) the
 * hold is lost and the charge drops (Projectiles `dropCharge`): it falls from where it was with the speed it was carried
 * at, and sticks to whatever it lands on.
 *
 * Nothing here allocates a frame, but for Rapier's own two reads for a charge on a box.
 */
import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { CharacterInstance, SeveredLimb } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';

declare module '../core/contracts' {
  interface CharacterInstance {
    /**
     * Counts up each time this pooled body is given back (characters/Character.ts `release`). Whatever holds on to one past
     * its owner's end keeps the number it had and compares: a different number is a different body.
     */
    readonly epoch?: number;
    /** False once it is back in its pool. */
    readonly live?: boolean;
  }
  interface SeveredLimb {
    /** As the body's: counts up each time this pooled limb is given back. */
    readonly epoch?: number;
  }
  interface RenderSystem {
    /**
     * Run as a frame is drawn, after the scene's world matrices are brought up to date and before anything is sent to the
     * GPU: for what must sit exactly on something that moved this frame (a charge on a body or a vehicle).
     */
    readonly beforeDraw?: Set<() => void>;
  }
  interface GameEvents {
    /**
     * A limb came off `char` as `limb`, posed as the body is (gore/index.ts `addLimb`). `mask[i]` is 1 for each bone that
     * went with it. The object is reused: read it at once.
     */
    'gore:limb': { char: CharacterInstance; limb: SeveredLimb; mask: Uint8Array };
  }
}

export const HOLD_NONE = 0;
/** A bone of a body or of a cut limb. */
export const HOLD_BONE = 1;
/** A living enemy with no bone to go by (a stand-in): a fixed offset from where he stands. */
export const HOLD_ENEMY = 2;
/** A hit box that is moved by hand. */
export const HOLD_BOX = 3;
/** A carrier's model. */
export const HOLD_CARRIER = 4;
export type HoldKind = typeof HOLD_NONE | typeof HOLD_BONE | typeof HOLD_ENEMY | typeof HOLD_BOX | typeof HOLD_CARRIER;

/** `object`: what a charge on it rides. `root`: in the scene for as long as the thing lasts. */
export interface Carrier {
  readonly object: THREE.Object3D;
  readonly root: THREE.Object3D;
  link?: CarrierLink;
}

/** One vehicle can have a different local model while a teammate drives it. */
export interface CarrierLink {
  readonly id: number;
  current: Carrier | null;
  reach?: number;
}

const _links = new WeakMap<object, Map<number, CarrierLink>>();

export function carrierLinks(ctx: object): Map<number, CarrierLink> {
  let links = _links.get(ctx);
  if (!links) _links.set(ctx, links = new Map());
  return links;
}

/** By the collider itself, so a carrier that is thrown away takes its entry with it. */
const CARRIERS = new WeakMap<object, Carrier>();

/**
 * This hit box answers for `object`: a charge that lands on it rides `object` instead, for as long as `root` (default
 * `object`) is in the scene. For a thing whose box is not always where it is.
 */
export function carry(collider: RAPIER.Collider | null | undefined, object: THREE.Object3D, root: THREE.Object3D = object): Carrier {
  const carrier = { object, root };
  if (collider) CARRIERS.set(collider, carrier);
  return carrier;
}

export function carrierOf(collider: RAPIER.Collider | null | undefined): Carrier | null {
  return collider ? CARRIERS.get(collider) ?? null : null;
}

/** How far in from its hit box's face a carrier's own surface is looked for, metres. */
const SEAT_REACH = 0.5;
const _ray = new THREE.Raycaster();
// A model's meshes may be drawn in a batch from another layer (render/PropBatcher.ts): they are still where they are.
_ray.layers.enableAll();
const _hits: THREE.Intersection[] = [];
const _from = new THREE.Vector3();
const _into = new THREE.Vector3();

/** True for a mesh that is drawn solid: not hidden (a seat's rider nobody sits in), not a glow. */
function solid(object: THREE.Object3D): boolean {
  const mesh = object as THREE.Mesh;
  if (!mesh.isMesh) return false;
  const material = mesh.material as THREE.Material | THREE.Material[];
  if (Array.isArray(material) ? material.some(m => m.transparent) : material?.transparent) return false;
  for (let o: THREE.Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

/**
 * A carrier's hit box is one plain box round a model that is not one (a motorcycle is mostly air inside its box), so a
 * charge that landed on the box's face would hang beside the model. This moves `at` (the charge, `gap` off the face,
 * facing `out`) in along its own facing onto the model's real surface, if there is one within `SEAT_REACH` behind the
 * face. Once, when the charge lands: it reads the model's triangles, which is not for every frame.
 */
export function seat(carrier: Carrier, at: THREE.Vector3, out: THREE.Vector3, gap: number): void {
  carrier.root.updateWorldMatrix(true, true);
  _ray.set(_from.copy(at).addScaledVector(out, 0.05), _into.copy(out).negate());
  _ray.near = 0;
  _ray.far = SEAT_REACH + 0.05 + gap;
  _hits.length = 0;
  _ray.intersectObject(carrier.root, true, _hits);
  for (let i = 0; i < _hits.length; i++) {
    const hit = _hits[i]!;
    if (!solid(hit.object)) continue;
    at.copy(hit.point).addScaledVector(out, gap);
    break;
  }
  _hits.length = 0;
}

/** A hit box put away under the map (enemies/vehicles `PARKED`, a driven vehicle's): nothing can be on it. */
const PUT_AWAY = -400;
/** A hit box that moves this far in one step was not driven there: it was put somewhere else, and the charge lets go. */
const JUMP = 40;
/** The fastest a dropped charge keeps of its carrier's speed, m/s. */
const MAX_CARRIED = 90;
/** A bone drawn this small has been folded away (Character.hideLimb): the flesh it stood for is gone. */
const FOLDED = 1e-4;
/**
 * A box that has not moved for `STILL` looks is most likely a wall: it is then read one look in `EVERY`, which is what
 * keeps a charge on the map's own boxes from costing Rapier's two reads every frame. One that starts to move is caught
 * within `EVERY` frames (a tenth of a second at 60), before it has gone a hand's width.
 */
const STILL = 30;
const EVERY = 6;

const _inverse = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _at = new THREE.Vector3();

type Pooled = { readonly epoch?: number };
type Moved = { translation(): { x: number; y: number; z: number }; rotation(): { x: number; y: number; z: number; w: number }; isValid?(): boolean; isEnabled?(): boolean };

/** A bone's own scale under this has been folded away (Character.hideLimb sets 1e-5). */
const FOLDED_SCALE = 1e-2;

/**
 * The bone of `char` a charge that struck bone `index` takes hold of: that bone, or, if it is no longer on the body, the
 * nearest one above it that is. A hit can cut off the very bone it struck (a plasma ball to a hand held across the chest),
 * and gore tells of the cut (`gore:limb`) before the charge takes hold, so the charge would hold a bone folded away and
 * lose it on its first look. -1: nothing above it is left either.
 */
export function boneOnBody(char: CharacterInstance, index: number): number {
  const rig = char.rig?.bones;
  let at = index;
  for (let i = index, n = 0; i >= 0 && n < 64; n++) {
    const parent = rig?.[i]?.parent ?? -1;
    const bone = char.bones[i];
    if (bone && bone.scale.x < FOLDED_SCALE) at = parent;
    i = parent;
  }
  return at;
}

export class Hold {
  kind: HoldKind = HOLD_NONE;
  /** The bone, or the carrier's model. */
  object: THREE.Object3D | null = null;
  /** The pooled body or limb the bone is one of, and the number it had when the charge took hold. */
  private owner: Pooled | null = null;
  private epoch = 0;
  /** The body, while the bone is still on it: the limb it may be cut off with is told by the body. */
  body: CharacterInstance | null = null;
  /** The bone's index in its rig, -1 with none. */
  bone = -1;
  enemy: EnemyInstance | null = null;
  collider: RAPIER.Collider | null = null;
  private root: THREE.Object3D | null = null;
  carrierLink: CarrierLink | null = null;
  private waitingForCarrier = false;
  /** Where the charge is and which way it faces, in the space of what it holds. */
  readonly local = new THREE.Vector3();
  readonly axis = new THREE.Vector3();
  /** How fast it is being carried, m/s: what it keeps when it drops. */
  readonly velocity = new THREE.Vector3();
  /** Where the box was at the last look, and where the charge was at the last timed one. */
  private readonly boxAt = new THREE.Vector3();
  /** Looks in a row the box has not moved, and what the last read made of it (kept for the looks that do not read). */
  private still = 0;
  private readonly heldAt = new THREE.Vector3();
  private readonly heldOut = new THREE.Vector3();
  /**
   * True on a charge that had taken hold and is falling because its hold is gone (Projectiles `dropCharge`). It is still
   * a planted charge to its owner: counted, and set off with the rest. Cleared when it lands and takes hold again.
   */
  dropped = false;
  private readonly last = new THREE.Vector3();
  private seen = false;

  /** True on a bone or a model, which move after the projectiles' own step and are followed again as the frame is drawn. */
  get late(): boolean {
    return this.kind === HOLD_BONE || this.kind === HOLD_CARRIER;
  }

  /** True on a surface (a box, a vehicle), whose face a blast stands off. A body has none. */
  get surface(): boolean {
    return this.kind === HOLD_BOX || this.kind === HOLD_CARRIER;
  }

  clear(): void {
    this.kind = HOLD_NONE;
    this.object = null;
    this.owner = null;
    this.body = null;
    this.bone = -1;
    this.enemy = null;
    this.collider = null;
    this.root = null;
    this.carrierLink = null;
    this.waitingForCarrier = false;
    this.velocity.set(0, 0, 0);
    this.seen = false;
    this.dropped = false;
  }

  /** On `bone` (`index` in the rig) of `char`, at world `at`, facing `out`. */
  toBone(char: CharacterInstance, index: number, bone: THREE.Object3D, at: THREE.Vector3, out: THREE.Vector3): void {
    this.clear();
    this.kind = HOLD_BONE;
    this.object = bone;
    this.owner = this.body = char;
    this.epoch = char.epoch ?? 0;
    this.bone = index;
    this.into(bone, at, out);
  }

  /** On `bone` of `char`, at a point and facing already in the bone's own space (co-op: as the thrower's game has it). */
  toBoneLocal(char: CharacterInstance, index: number, bone: THREE.Object3D, local: THREE.Vector3, axis: THREE.Vector3): void {
    this.clear();
    this.kind = HOLD_BONE;
    this.object = bone;
    this.owner = this.body = char;
    this.epoch = char.epoch ?? 0;
    this.bone = index;
    this.local.copy(local);
    this.axis.copy(axis);
  }

  /** The bone it is on went with `limb`: it goes with the limb, which is posed as the body is. */
  toLimb(limb: SeveredLimb): boolean {
    const bone = limb.bones[this.bone];
    if (this.kind !== HOLD_BONE || !bone) return false;
    this.object = bone;
    this.owner = limb;
    this.epoch = limb.epoch ?? 0;
    this.body = null;
    return true;
  }

  /** On a living enemy with no bone to go by, at world `at`. */
  toEnemy(enemy: EnemyInstance, at: THREE.Vector3): void {
    this.clear();
    this.kind = HOLD_ENEMY;
    this.enemy = enemy;
    this.local.copy(at).sub(enemy.position);
  }

  /** On a hit box, at world `at`, facing `out`. False for one that cannot be read or never moves: the charge just stays. */
  toBox(collider: RAPIER.Collider, at: THREE.Vector3, out: THREE.Vector3): boolean {
    this.clear();
    const c = collider as unknown as Partial<Moved>;
    if (typeof c.translation !== 'function' || typeof c.rotation !== 'function') return false;
    const t = c.translation();
    const r = c.rotation();
    _q.set(r.x, r.y, r.z, r.w).invert();
    this.kind = HOLD_BOX;
    this.collider = collider;
    this.local.set(at.x - t.x, at.y - t.y, at.z - t.z).applyQuaternion(_q);
    this.axis.copy(out).applyQuaternion(_q);
    this.boxAt.set(t.x, t.y, t.z);
    this.still = 0;
    return true;
  }

  /** On a carrier's model, at world `at`, facing `out`. */
  toCarrier(carrier: Carrier, at: THREE.Vector3, out: THREE.Vector3): void {
    this.clear();
    this.kind = HOLD_CARRIER;
    this.object = carrier.object;
    this.root = carrier.root;
    this.carrierLink = carrier.link ?? null;
    this.into(carrier.object, at, out);
  }

  toCarrierLocal(link: CarrierLink, local: THREE.Vector3, axis: THREE.Vector3): void {
    this.clear();
    this.kind = HOLD_CARRIER;
    this.carrierLink = link;
    this.waitingForCarrier = true;
    this.local.copy(local);
    this.axis.copy(axis);
  }

  private into(object: THREE.Object3D, at: THREE.Vector3, out: THREE.Vector3): void {
    object.updateWorldMatrix(true, false);
    _inverse.copy(object.matrixWorld).invert();
    this.local.copy(at).applyMatrix4(_inverse);
    this.axis.copy(out).transformDirection(_inverse);
  }

  /**
   * Writes where the charge is now into `position` and the way it faces into `out`. False: what it held is gone, and
   * neither is touched. `dt` above 0 also keeps count of how fast it is carried; the second look of a frame passes 0.
   */
  follow(position: THREE.Vector3, out: THREE.Vector3, dt: number): boolean {
    switch (this.kind) {
      case HOLD_BONE:
      case HOLD_CARRIER: {
        if (this.carrierLink) {
          const current = this.carrierLink.current;
          if (!current?.root.parent) {
            out.copy(this.axis);
            return this.waitingForCarrier;
          }
          this.waitingForCarrier = false;
          this.object = current.object;
          this.root = current.root;
        }
        const object = this.object!;
        if (this.owner ? (this.owner.epoch ?? 0) !== this.epoch : this.root!.parent === null) return false;
        object.updateWorldMatrix(true, false);
        const m = object.matrixWorld;
        const e = m.elements;
        if (e[0]! * e[0]! + e[1]! * e[1]! + e[2]! * e[2]! < FOLDED) return false;
        _at.copy(this.local).applyMatrix4(m);
        out.copy(this.axis).transformDirection(m);
        break;
      }
      case HOLD_ENEMY: {
        const enemy = this.enemy!;
        if (!enemy.alive) return false;
        _at.copy(enemy.position).add(this.local);
        break;
      }
      case HOLD_BOX: {
        const c = this.collider as unknown as Moved;
        // A wall that fell is switched off, not taken away: a reset brings it back.
        if (c.isValid?.() === false || c.isEnabled?.() === false) return false;
        if (this.still > STILL && this.still++ % EVERY !== 0) {
          _at.copy(this.heldAt);
          out.copy(this.heldOut);
          break;
        }
        const t = c.translation();
        if (t.y < PUT_AWAY) return false;
        const dx = t.x - this.boxAt.x;
        const dy = t.y - this.boxAt.y;
        const dz = t.z - this.boxAt.z;
        if (dx * dx + dy * dy + dz * dz > JUMP * JUMP) return false;
        this.boxAt.set(t.x, t.y, t.z);
        const r = c.rotation();
        _q.set(r.x, r.y, r.z, r.w);
        _at.copy(this.local).applyQuaternion(_q);
        _at.x += t.x;
        _at.y += t.y;
        _at.z += t.z;
        out.copy(this.axis).applyQuaternion(_q);
        // Moved or turned since the last read: it is watched every look again.
        this.still = this.still > 0 && _at.distanceToSquared(this.heldAt) < 1e-10 && out.distanceToSquared(this.heldOut) < 1e-10 ? this.still + 1 : 1;
        this.heldAt.copy(_at);
        this.heldOut.copy(out);
        break;
      }
      default:
        return true;
    }
    if (dt > 0) {
      // Measured between one timed look and the next, never against the second look of a frame: a ragdoll or a driven
      // vehicle has not moved yet when the projectiles step, and that step would read it as standing still.
      if (this.seen) {
        // Half of each step's speed: a hitch in one frame does not throw the charge across the map when it drops.
        const k = 0.5 / dt;
        this.velocity.multiplyScalar(0.5);
        this.velocity.x += (_at.x - this.last.x) * k;
        this.velocity.y += (_at.y - this.last.y) * k;
        this.velocity.z += (_at.z - this.last.z) * k;
        this.velocity.clampLength(0, MAX_CARRIED);
      }
      this.last.copy(_at);
      this.seen = true;
    }
    position.copy(_at);
    return true;
  }
}
