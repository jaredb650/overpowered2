import * as THREE from 'three';
import { jawDentition } from '../characters/anatomy/teeth';
import { FACE_GEAR, MASK, VISOR } from '../characters/anatomy/faceGear';
import { strikeTeeth } from './dentition';
import { FacePart } from '../characters/anatomy/build';
import { OpenDepth } from '../characters/anatomy/open';
import { HumanoidBone as B } from '../characters/rig';
import { CG, isDart, type CharacterInstance, type CorpseHit, type Ctx, type DamageInfo, type FaceFit, type HeadBlow, type RayHit } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore4 } from '../core/gore4';
import { Gore6 } from '../core/gore6';
import { Gore13 } from '../core/gore13';
import { releaseChips } from './visorChips';
import { CranialMaterial, type RimWear } from './cranialMaterial';
import type { ChunkField } from './chunks';
import { cookable } from './cooked';
import { belowCranium, type HeadImpact } from './headTrauma';
import { mulberry32 } from '../core/math';
import { seedOf } from './torso';
import { ballisticSection, shellPieces, channelGeometry, cranialCut, crownChip, cutSlot, flapSites, MAX_CUTS, sectionDistance, sectionGeometry, trimSection, fitFlapRoot, type CranialCut, type FlapSite } from './cranial';
import { CrownSpill, SPILLED } from './crownSpill';
import { HeadBleed, type HeadBloodFields } from './headBleed';
import { SkullFlap } from './skullFlap';
import { facePeel, peelFace } from './facePeel';
import { HangingJaw, jawSupport, type JawPose } from './hangingJaw';
import { fitFor } from './stumps';
import { FaceStrand } from './faceMotion';
import { SeatedFace } from './seatedFace';
import { exitLining, faceWall, jawGeometry } from './faceParts';
import { epochOf, type SliceField } from './sliced';
import { eyeballGibAsset } from './stumps/faceDent';
import { stumpMaterial, type StumpPatch } from './stumps/material';
import { WoundTuning } from './wounds';
import type { HeadSample } from './openings';

const V = THREE.Vector3;
const down = new V(0, -1, 0), front = new V(0, 0, 1);
const entry = new V(), world = new V(), local = new V(), vel = new V(), turn = new THREE.Quaternion(), inverse = new THREE.Matrix4();
const floorHit: RayHit = { point: new V(), normal: new V(), distance: 0, surface: 'concrete', collider: null };
const EYES = [FacePart.leftEye, FacePart.rightEye] as const;
const BOTH_EYES = (1 << FacePart.leftEye) | (1 << FacePart.rightEye);
const MOVING = [...EYES, 0];
const TONGUE = 1; // Local effects mask, separate from the character's missing-part mask.
const MOUTH = 2;
const JAW = 1 << FacePart.jaw;
const MAX_ACTIVE = 16;
const SEATED_RANGE2 = 8 * 8;
function seatedDetail(ctx: Ctx): boolean {
  return Gore6.cranium && DevFlags.underSkin && DevFlags.layeredWounds && DevFlags.tornSurfaces &&
    DevFlags.insideCap > 0 && DevFlags.cavitation > 0 && WoundTuning.level > 0 &&
    ctx.render.qualityLevel !== 0 && !ctx.render.dynamicResolution?.starved && !ctx.viewmodel?.execHands?.execActive;
}
const MAX_PLATES = 4, MAX_PEELS = 2;
const ray = new THREE.Raycaster(), contacts: THREE.Intersection[] = [];
const normalMatrix = new THREE.Matrix3();

function gearContact(f: FaceFit, p: THREE.Vector3, r: number): number {
  if (p.z < 0.032 * f.scale || Math.abs(p.x) > 0.104 * f.scale) return 0;
  const reach = r + 0.022 * f.scale;
  return (Math.abs(p.y - f.eyeY) < reach ? VISOR : 0)
    | (Math.abs(p.y - f.mouthY) < reach + 0.012 * f.scale ? MASK : 0);
}

/** Head-local surface contact. The centre of the opening, not the weapon name, selects the feature. */
export function faceContact(f: FaceFit, point: THREE.Vector3, radius: number): number {
  const s = f.scale;
  if (radius < 0.014 * s) return 0;
  const x = Math.abs(point.x);
  const dy = point.y - f.mouthY;
  if (x > 0.04 * s && x < 0.093 * s && dy >= -0.048 * s && dy < (point.z < f.mouthZ - 0.02 * s ? 0.04 : 0.009) * s
    && point.z > f.mouthZ - 0.087 * s && radius >= 0.021 * s) return MOUTH | JAW;
  if (point.z < f.eyeZ - 0.014 * s) return 0;
  let eyes = 0;
  for (const id of EYES) {
    const dx = point.x - (id === FacePart.leftEye ? f.eyeX : -f.eyeX);
    if (Math.hypot(dx, point.y - f.eyeY) < Math.min(0.05 * s, radius * 0.83 + 0.006 * s)) eyes |= 1 << id;
  }
  if (eyes) return eyes;
  if (x > 0.053 * s + radius * 0.4 || dy > 0.025 * s + radius * 0.25 || dy < -0.055 * s) return 0;
  if (dy <= -0.015 * s && radius >= 0.021 * s) return MOUTH | JAW | (x < 0.032 * s ? TONGUE : 0);
  return MOUTH | (x < 0.029 * s && radius >= 0.025 * s && dy < 0.009 * s ? TONGUE : 0);
}

/** Anchor at the back of the socket. The brow can be gone while a deeper
 * attachment still supports the strand. */
function lostSocket(f: Face, x: number): boolean {
  // Behind the eye itself, not at the nerve's end 8 cm in.
  world.set(x, f.fit.eyeY, Math.max(f.fit.eyeZ, f.fit.brow - 0.043 * f.fit.scale));
  return f.cuts.some(c => c.section && sectionDistance(c, world) > 0);
}

interface Lip {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  radius: number;
}
export interface FaceSnapshot {
  features: number;
  released: number;
  lips: Lip[];
  cuts: CranialCut[];
  flaps: FlapSite[];
  /** Side still attached, zero for an intact or fully released jaw. */
  hinge: number;
  pose?: JawPose;
  exposed: boolean;
  lifted: number;
  spillSlot: number;
  spilled: number;
  disturbed: boolean;
  /** Initial lateral pull at the tongue and each socket, retained across corpse LOD changes. */
  bias: number[];
  wear?: RimWear[];
  response?: number[];
}
interface Face extends FaceSnapshot {
  epoch: number;
  head: THREE.Bone;
  char: CharacterInstance;
  fit: FaceFit;
  group: THREE.Group;
  strands: Map<number, FaceStrand>;
  hinges: Map<FlapSite, SkullFlap>;
  swing?: HangingJaw;
  seated?: SeatedFace;
  spill?: CrownSpill;
  material?: CranialMaterial;
  bleed?: HeadBleed;
  restored: boolean;
  tearing: boolean;
  floorAt: THREE.Vector3;
  floor: number;
  lastFrame: number;
  lastHitAt: number;
  dirty: boolean;
  cranialDirty: boolean;
  pendingBrain?: CranialCut;
  pendingShell?: CranialCut;
  distance: number;
  pendingJaw: boolean;
  pendingEyes: number;
  impulse: THREE.Vector3;
}

/** Pooled characters keep only missing-part bits and openings. Rebuild the moving
 * pieces from small local descriptors after a distant corpse comes back into range. */
export class FacialTrauma {
  private readonly faces = new Map<CharacterInstance, Face>();
  private impacts = new WeakMap<CharacterInstance, { epoch: number; at: THREE.Vector3; radius: number }>();
  private readonly nearby: Face[] = [];
  private jawMaterial?: THREE.MeshPhysicalMaterial;
  /** Eyes on a stand-in head that a scene has let go of: they swing on with the ragdoll. */
  private readonly hung: { char: CharacterInstance; epoch: number; head: THREE.Object3D; eye: FaceStrand }[] = [];

  constructor(private readonly ctx: Ctx, private readonly chunks: ChunkField, private readonly patch: () => StumpPatch | undefined,
    private readonly sliced?: SliceField, private readonly bleeding?: HeadBloodFields) {}

  private make(char: CharacterInstance): Face {
    const head = char.bones[B.head]!;
    const group = new THREE.Group();
    group.name = 'wound:face';
    head.add(group);
    const f: Face = {
      epoch: epochOf(char), head, char, group, fit: char.faceFit!, features: 0, released: 0, bias: [], strands: new Map(), lips: [], cuts: [],
      material: Gore4.anatomy ? new CranialMaterial() : undefined,
      flaps: [], hinges: new Map(), hinge: 0, exposed: false, lifted: 0, spillSlot: -1, spilled: 0, disturbed: false, restored: false, tearing: false,
      dirty: true, cranialDirty: true, distance: Infinity, floorAt: new V(1e6, 0, 0), floor: -Infinity, lastFrame: -1, lastHitAt: -Infinity, pendingJaw: false, pendingEyes: 0, impulse: new V(),
    };
    this.faces.set(char, f);
    return f;
  }

  hasSection(char: CharacterInstance): boolean {
    const face = this.faces.get(char);
    return !!face && face.epoch === epochOf(char) && face.cuts.some(c => c.section);
  }

  /** Promote the hit already recorded this frame. Keep the original skin,
   * loose features and neck. Only the broken section leaves the skeleton. */
  breakOnKill(char: CharacterInstance, d: DamageInfo, impact: HeadImpact, corpse: boolean): boolean {
    const fit = char.faceFit;
    if (!fit || !char.openCranium || !DevFlags.underSkin || WoundTuning.level === 0 ||
        char.hasStandIn?.(B.head) || (d.surface && d.surface.part >= 0)) return false;
    const head = char.bones[B.head]!;
    head.updateWorldMatrix(true, false);
    inverse.copy(head.matrixWorld).invert();
    entry.copy(d.point).applyMatrix4(inverse);
    const frame = this.ctx.time.frame ?? this.ctx.time.elapsed;
    let f = this.faces.get(char);
    if (f && f.epoch !== epochOf(char)) { this.forget(char); f = undefined; }
    // A broken dental arch on a low strike should not also remove the roof.
    // Drop the jaw on a central hit, or leave it on the opposite hinge.
    const s = fit.scale;
    if (entry.y < fit.eyeY - 0.031 * s && entry.z > fit.eyeZ - 0.014 * s &&
        f?.lastFrame === frame && (f.features & MOUTH)) {
      if (!(f.features & JAW) && !((char.organsGone ?? 0) & JAW)) {
        f.features |= JAW;
        f.dirty = true;
        f.impulse.copy(d.dir);
        this.breakJaw(f, entry.x, (impact === 'rifle' ? 0.039 : 0.05) * s, false);
        world.set(entry.x * 0.45, fit.mouthY - 0.015 * s, fit.front).applyMatrix4(head.matrixWorld);
        char.openPatch?.(B.head, world, 0.066 * s, OpenDepth.toBone);
        char.breakFaceGear?.(MASK);
        if (this.bleeding) {
          f.bleed ??= new HeadBleed(this.ctx, this.bleeding, char);
          f.bleed.queue(entry, vel.copy(d.dir).transformDirection(inverse).negate(), 0.86, corpse);
        }
      }
      return true;
    }
    // A replayed partial can arrive without a matching dental hit. A low
    // contact has already left its local wounds. Returning false here
    // would replace the entire head with a generic stump.
    if (belowCranium(fit, entry.y)) return true;
    // Split partial breaks evenly without consuming another gameplay roll.
    // The original surface hit and weapon also travel with a replayed kill.
    const classic = mulberry32(seedOf(d))() < 0.5;
    const cut = ballisticSection(fit, entry, vel.copy(d.dir).transformDirection(inverse), impact, classic);
    // The first shell is queued until update. Replace its unrendered cut
    // in place rather than tearing off two overlapping skull caps.
    const fresh = f?.lastFrame === frame && f.pendingShell;
    const slot = fresh ? f!.cuts.indexOf(fresh) : f ? cutSlot(f.cuts, cut, fit.scale) : 0;
    if (slot < 0 || slot >= MAX_CUTS || !char.openCranium(cut.centre, cut.half, cut.radius, true, slot, cut.roll)) {
      return this.hasSection(char);
    }
    f ??= this.make(char);
    f.impulse.copy(d.dir);
    f.lastFrame = frame;
    f.lastHitAt = this.ctx.time.elapsed;
    const previous = f.flaps.length;
    f.flaps = f.flaps.filter(site => (!fresh || site.soft) && sectionDistance(cut, site.root) <= 0);
    if (f.flaps.length < previous && f.hinges.size) f.tearing = true;
    if (f.hinge && sectionDistance(cut, jawSupport(world, fit, f.hinge)) > 0) {
      f.hinge = 0;
      f.pendingJaw = true;
    }
    if (fresh || !f.cuts.some(c => c.section)) f.pendingShell = cut;
    if (fresh || slot === f.cuts.length) {
      this.addFlaps(f, cut, 0.043 * fit.scale, f.flaps.filter(site => site.soft).length, slot);
    }
    this.recordCut(f, cut, slot);
    if (Gore13.head) this.peelBack(char, head, fit, cut, seedOf(d));
    // The fracture can reach the edge of an orbit even when the projectile
    // missed the eye. A surviving deep attachment can carry the globe. If
    // the whole socket left with the shell there is no extra loose copy.
    for (const id of EYES) {
      const bit = 1 << id;
      if ((f.features | (char.organsGone ?? 0)) & bit) continue;
      const side = id === FacePart.leftEye ? 1 : -1;
      const x = side * fit.eyeX;
      if (sectionDistance(cut, world.set(x, fit.eyeY, fit.brow - 0.012 * s)) < 0.009 * s) continue;
      f.features |= bit;
      f.bias[id] = side * 0.68;
      char.markFacePart?.(id);
      if (lostSocket(f, x)) f.released |= bit;
    }
    char.breakFaceGear?.(FACE_GEAR);
    if (this.bleeding) {
      f.bleed ??= new HeadBleed(this.ctx, this.bleeding, char);
      f.bleed.queue(cut.centre, cut.half, 1, corpse, cut);
    }
    return true;
  }

  private breakJaw(f: Face, x: number, radius: number, both: boolean): void {
    const s = f.fit.scale;
    f.char.markFacePart?.(FacePart.jaw);
    // An eccentric break leaves the opposite branch carrying the weight.
    const oneSide = !both && Math.abs(x) > 0.014 * s && radius < 0.042 * s;
    f.hinge = oneSide ? -Math.sign(x) : 0;
    f.bias[FacePart.jaw] = THREE.MathUtils.clamp((Math.abs(x) + radius - 0.035 * s) / (0.064 * s), 0, 1);
    f.pendingJaw = !f.hinge;
  }

  private addFlaps(f: Face, cut: CranialCut, radius: number, peeled: number, replacing = -1): void {
    const s = f.fit.scale;
    if (f.spillSlot < 0) f.spillSlot = f.cuts.length;
    for (const site of flapSites(f.char.mesh, cut, s, radius)) {
      if (f.flaps.length - peeled >= MAX_PLATES) break;
      if (f.cuts.some((c, i) => i !== replacing && c.section && sectionDistance(c, site.root) > 0)) continue;
      if (f.flaps.every(other => other.root.distanceTo(site.root) > Math.max(0.047 * s, other.width + site.width))) f.flaps.push(site);
    }
  }

  /**
   * The covering comes away much farther than the bone breaks (gore 13): beside the break, on one side and sometimes on two,
   * scalp is torn back to the skull, and a broad fold of it, with whatever he had on it, hangs there (gore/flaps.ts).
   */
  private peelBack(char: CharacterInstance, head: THREE.Object3D, fit: FaceFit, cut: CranialCut, seed: number): void {
    const s = fit.scale, rnd = mulberry32(seed ^ 0x5ca1b), up = cut.half.clone().normalize();
    const x = new V().crossVectors(up, Math.abs(up.y) < 0.8 ? down : front).normalize(), y = new V().crossVectors(up, x), at = new V();
    const turnAt = rnd() * Math.PI * 2, want = rnd() < 0.62 ? 2 : 1;
    let made = 0;
    for (let i = 0; i < 9 && made < want; i++) {
      const a = turnAt + (made ? 2.2 + rnd() * 1.4 : 0) + i * 0.7;
      at.copy(cut.centre).addScaledVector(x, Math.cos(a) * 0.088 * s).addScaledVector(y, Math.sin(a) * 0.088 * s);
      if (!fitFlapRoot(char.mesh, at) || Math.abs(sectionDistance(cut, at)) > 0.026 * s || at.y < fit.mouthY + 0.02 * s) continue;
      const r = (0.040 + 0.024 * rnd()) * s;
      at.addScaledVector(up, -r * 0.55);
      if (!fitFlapRoot(char.mesh, at)) continue;
      char.openPatch?.(B.head, at.clone().applyMatrix4(head.matrixWorld), r, OpenDepth.toBone);
      made++;
    }
  }

  private recordCut(f: Face, cut: CranialCut, slot: number): void {
    f.cuts[slot] = cut;
    f.cranialDirty = f.dirty = true;
    f.pendingBrain = cut;
    f.lips = f.lips.filter(l => cut.section
      ? sectionDistance(cut, l.point) < -l.radius
      : l.point.distanceTo(local) > l.radius);
  }

  /** The animated pieces can extend well beyond the skin. Only test visible,
   * still attached ones on a corpse, up to the nearer of the skin and armour. */
  raycastAttached(char: CharacterInstance, origin: THREE.Vector3, dir: THREE.Vector3, limit: number, out: CorpseHit): boolean {
    const f = this.faces.get(char);
    if (!f || !f.group.visible || (!f.swing && !f.hinges.size) || f.epoch !== epochOf(char)) return false;
    ray.set(origin, dir);
    if (ray.ray.distanceSqToPoint(world.setFromMatrixPosition(f.head.matrixWorld)) > (0.36 * f.fit.scale) ** 2) return false;
    f.group.updateWorldMatrix(true, false);
    ray.far = limit;
    const test = (part: HangingJaw | SkullFlap) => {
      const mesh = part.mesh;
      mesh.updateWorldMatrix(false, false);
      contacts.length = 0;
      mesh.raycast(ray, contacts);
      for (const hit of contacts) {
        if (hit.distance >= ray.far || !hit.face) continue;
        out.distance = ray.far = hit.distance;
        out.point.copy(hit.point);
        out.normal.copy(hit.face.normal).applyNormalMatrix(normalMatrix.getNormalMatrix(mesh.matrixWorld));
        out.bone = B.head;
        out.region = 'head';
        out.surface = undefined;
        out.handle = part;
      }
    };
    if (f.swing && f.hinge) test(f.swing);
    for (const [site, flap] of f.hinges) if (f.flaps.includes(site)) test(flap);
    contacts.length = 0;
    return ray.far < limit;
  }

  /** A direct hit takes this exact piece off, never a second copy of the head. */
  detachAttached(target: unknown, d: DamageInfo): boolean {
    if (!(target instanceof SkullFlap || target instanceof HangingJaw)) return false;
    for (const [char, f] of this.faces) {
      if (f.epoch !== epochOf(char)) continue;
      if (target instanceof HangingJaw) {
        if (!f.hinge || f.swing !== target) continue;
        f.hinge = 0;
        f.pendingJaw = true;
      } else {
        const index = f.flaps.indexOf(target.site);
        if (index < 0 || f.hinges.get(target.site) !== target) continue;
        f.flaps.splice(index, 1);
        f.tearing = true;
      }
      f.impulse.copy(d.dir);
      if (Gore4.tissue && f.material) {
        // A direct hit on a hanging piece bypasses the ordinary surface
        // planner. Carry the tug back to its support before release.
        const root = target instanceof SkullFlap ? target.site.root : target.mesh.position;
        const pull = vel.copy(d.dir).transformDirection(inverse.copy(f.head.matrixWorld).invert());
        f.material.hit(root, undefined, this.ctx.time.elapsed, pull, 0.018 * f.fit.scale, 0);
      }
      this.ctx.fx.bloodHit(d.point, d.dir, 0.74);
      break;
    }
    return true;
  }

  /** Precise surface marks have separate slots even when they overlap. Combine
   * their area for a local break without inventing an exit on the far side. */
  private contactRadius(char: CharacterInstance, radius: number, fit: FaceFit): number {
    const s = fit.scale;
    // The fitted hood retracts when a respirator leaves. Measure overlapping
    // marks on its underlying face so a second hit still finds the first.
    const at = world.copy(entry);
    if (at.y < fit.eyeY && at.z > fit.mouthZ) at.z = fit.mouthZ;
    const prev = this.impacts.get(char);
    const epoch = epochOf(char);
    if (radius < 0.032 * s && prev && prev.epoch === epoch && prev.at.distanceToSquared(at) < (prev.radius + radius + 0.008 * s) ** 2) {
      radius = Math.min(0.032 * s, Math.hypot(prev.radius, radius));
    }
    if (radius >= 0.032 * s) this.impacts.delete(char);
    else if (prev) {
      prev.epoch = epoch;
      prev.at.copy(at);
      prev.radius = radius;
    } else this.impacts.set(char, { epoch, at: at.clone(), radius });
    return radius;
  }

  /** The protective plate may take the whole hit. A lens can still break
   * without applying a wound, wear or health change to the face behind it. */
  strikeVisor(char: CharacterInstance, d: DamageInfo): void {
    if ((d.type !== 'bullet' && d.type !== 'pellet') || !char.visorAt || !char.faceFit) return;
    const head = char.bones[B.head]!;
    head.updateWorldMatrix(true, false);
    entry.copy(d.point).applyMatrix4(inverse.copy(head.matrixWorld).invert());
    if (!char.visorAt(entry, 0.014 * char.faceFit.scale)) return;
    const broken = char.breakFaceGear?.(VISOR);
    if (broken) this.shatter(head, char.faceFit, broken, d.dir, char.visorCentre, char.archetype);
  }

  /** Use the planner's two samples immediately. True when a face attachment was struck. */
  hit(char: CharacterInstance, d: DamageInfo, point: THREE.Vector3, wounds: HeadSample, corpse = false): boolean {
    if (!DevFlags.underSkin || WoundTuning.level === 0 || d.bone !== B.head || d.vaporize || isDart(d.load)
      || (d.type !== 'bullet' && d.type !== 'pellet') || !wounds.entryRadius || char.severed.has('head')) return false;
    const fit = char.faceFit;
    if (!fit) return false;
    const head = char.bones[B.head]!;
    head.updateWorldMatrix(true, false);
    inverse.copy(head.matrixWorld).invert();
    entry.copy(point).applyMatrix4(inverse);
    const exiting = wounds.exitPlaced && wounds.exitBone === B.head;
    const area = exiting && entry.y >= fit.eyeY - 0.02 * fit.scale
      ? wounds.entryRadius : this.contactRadius(char, wounds.entryRadius, fit);
    const entryR = entry.y >= fit.eyeY || entry.y < fit.mouthY - 0.01 * fit.scale ? area : wounds.entryRadius;
    const near = faceContact(fit, entry, entryR);
    const far = exiting ? faceContact(fit, local.copy(wounds.exitPoint).applyMatrix4(inverse), wounds.exitRadius) : 0;
    let features = near | far;
    const s = fit.scale;
    const frontSide = !exiting || !!(near & JAW) || (!(far & JAW) && (!!(near & MOUTH) || (!far && entry.z > fit.eyeZ)));
    const at = frontSide ? entry : local;
    const r = frontSide ? entryR : wounds.exitRadius;
    if ((features & MOUTH) || (r > 0 && Math.abs(at.y - fit.mouthY) < 0.023 * s && at.z > fit.eyeZ)) {
      if (exiting) vel.subVectors(local, entry).normalize();
      else vel.copy(d.dir).transformDirection(inverse);
      if (!frontSide) vel.negate();
      const broken = strikeTeeth(char, fit, at, vel, r, exiting ? entry.distanceTo(local) : 0.15 * s);
      if (broken) {
        features |= MOUTH;
        if (DevFlags.boneShards) {
          world.copy(at).applyMatrix4(head.matrixWorld);
          this.ctx.fx?.boneFlecks?.(world, vel.negate().transformDirection(head.matrixWorld), 5);
        }
      }
    }
    const lip = exiting && wounds.exitRadius >= 0.036 * fit.scale && local.y > fit.mouthY + 0.035 * fit.scale
      && local.z < fit.eyeZ;
    const frame = this.ctx.time.frame ?? this.ctx.time.elapsed;
    let f = this.faces.get(char);
    if (f && f.epoch !== epochOf(char)) { this.forget(char); f = undefined; }
    const repeated = exiting && !!f && f.lastFrame !== frame && (f.lips.some(l => l.point.distanceTo(local) < l.radius * 0.8)
      || f.cuts.some(c => c.section && sectionDistance(c, local) > 0));
    // A volley can still break eyes or teeth independently, but only opens
    // one large section in the same frame.
    const sameBlast = d.type === 'pellet' && f?.lastFrame === frame && f.pendingBrain?.section;
    const cut = !sameBlast && char.openCranium
      ? (exiting ? cranialCut(fit, entry, local, entryR, wounds.exitRadius, repeated) : undefined)
        ?? crownChip(fit, entry, entryR)
      : undefined;
    const peel = facePeel(fit, entry, area) ?? (exiting ? facePeel(fit, local, wounds.exitRadius) : undefined);
    const contact = (p: THREE.Vector3, radius: number) =>
      char.visorAt?.(p, radius) ? VISOR : gearContact(fit, p, radius);
    const gear = cut?.section || peel?.zone === 'nose' ? FACE_GEAR : (contact(entry, entryR)
      | (exiting ? contact(local, wounds.exitRadius) : 0) | (features & JAW ? MASK : 0));
    const broken = gear && char.breakFaceGear?.(gear);
    if (broken) this.shatter(head, fit, broken, d.dir, char.visorCentre, char.archetype);
    // The skin can tear back farther than the opening in bone. Leave a
    // scalloped shelf around the channel instead of a puncture in intact skin.
    if (entryR >= 0.0175 * s && entry.y > fit.eyeY - 0.024 * s) {
      const radius = Math.min(0.061 * s, entryR * 1.62 + (repeated ? 0.015 : 0.005) * s);
      char.openPatch?.(B.head, point, radius, OpenDepth.toBone);
      if (!cut?.section && exiting && wounds.exitRadius > 0.033 * s && local.y > fit.eyeY - 0.02 * s) {
        char.openPatch?.(B.head, wounds.exitPoint, Math.min(0.066 * s, wounds.exitRadius * 1.22), OpenDepth.toBone);
      }
    }
    const opening = features || lip || cut || peel || f?.flaps.length || f?.hinge;
    if (opening) f ??= this.make(char);
    f?.material?.hit(entry, exiting ? local : undefined, this.ctx.time.elapsed,
      vel.copy(d.dir).transformDirection(inverse), entryR, wounds.exitRadius);
    // A later small contact can reach the arch without opening another
    // feature. Use the planner's current samples before the scratch vectors
    // are reused. Only existing face owners can request secondary motion.
    if (f && char.setFacePose && (f.features || f.exposed || features || peel) &&
        ((char.organsGone ?? 0) & (BOTH_EYES | JAW)) !== (BOTH_EYES | JAW) &&
        seatedDetail(this.ctx) && !d.source?.startsWith('execute_') &&
        this.ctx.render.camera.position.distanceToSquared(point) < SEATED_RANGE2) {
      const seated = f.seated ??= new SeatedFace(fit);
      vel.copy(d.dir).transformDirection(inverse);
      seated.hit(entry, vel, entryR, this.ctx.time.elapsed);
      if (exiting) seated.hit(local, vel, wounds.exitRadius, this.ctx.time.elapsed);
    }
    if (!f || !opening) return !!gear;
    const slot = cut ? cutSlot(f.cuts, cut, s) : -1;
    const opened = cut && slot < MAX_CUTS && char.openCranium?.(cut.centre, cut.half, cut.radius, cut.section, slot, cut.roll);
    const strip = peel && peelFace(char, fit, peel, !(f.lifted & peel.bit));
    if (peel && !f.exposed) {
      f.exposed = true;
      f.dirty = true;
    }
    // A surviving strip can be shot loose, or lose its anchor to a later break.
    let peeled = 0, lostStrip = false;
    for (let i = f.flaps.length - 1; i >= 0; i--) {
      const { root, soft } = f.flaps[i]!;
      const torn = root.distanceTo(entry) < wounds.entryRadius + 0.012 * s
        || (exiting && root.distanceTo(local) < wounds.exitRadius + 0.008 * s)
        || (peel && root.distanceTo(peel.centre) < peel.radius * 0.78)
        || (opened && cut?.section && sectionDistance(cut, root) > 0.003 * s);
      if (!torn) { if (soft) peeled++; continue; }
      if (soft) lostStrip = true;
      f.flaps.splice(i, 1);
      f.tearing = true;
      f.impulse.copy(d.dir);
    }
    if (peel && strip && !lostStrip && peeled < MAX_PEELS && f.flaps.every(other => other.root.distanceTo(strip.root) > 0.043 * s)
      && !f.cuts.some(c => c.section && sectionDistance(c, strip.root) > 0)
      && !(opened && cut?.section && sectionDistance(cut, strip.root) > 0)) {
      f.flaps.push(strip);
      f.lifted |= peel.bit;
      peeled++;
      f.dirty = true;
    }
    if (cut && opened) {
      if (cut.section && !f.cuts.length) f.pendingShell = cut;
      if (f.spillSlot >= 0) f.disturbed = true;
      if (cut.section && slot === f.cuts.length) {
        this.addFlaps(f, cut, Math.max(entryR, exiting ? wounds.exitRadius * 0.54 : 0), peeled);
      }
      this.recordCut(f, cut, slot);
    }
    // Missing eyes that have already fallen free stay missing.
    features &= ~((char.organsGone ?? 0) & ~f.features);
    const fresh = features & ~f.features;
    if (fresh) {
      f.dirty = true;
      const sideways = vel.copy(d.dir).transformDirection(inverse).x;
      for (const id of MOVING) {
        if (!(fresh & (1 << id))) continue;
        const at = near & (1 << id) ? entry : local;
        const x = id === 0 ? 0 : (id === FacePart.leftEye ? 1 : -1) * fit.eyeX;
        const pull = (at.x - x) / (0.027 * fit.scale) + sideways * 0.6;
        f.bias[id] = THREE.MathUtils.clamp(pull + 0.44 * Math.sin(at.y * 217 + at.z * 118 + id), -1, 1);
      }
    }
    if (features) f.impulse.copy(d.dir);
    if (f.lastFrame !== frame) {
      // A second hit in an already open socket can release the hanging eye.
      for (const id of EYES) if (features & f.features & ~f.released & (1 << id)) f.pendingEyes |= 1 << id;
    }
    f.lastFrame = frame;
    f.lastHitAt = this.ctx.time.elapsed;
    f.features |= features;
    if (fresh & TONGUE && !(f.features & JAW)) char.markFacePart?.(FacePart.gape);
    if (fresh & JAW) {
      this.breakJaw(f, at.x, r, !!(near & far & JAW) && entry.x * local.x < 0);
    } else if (f.hinge) {
      const hinge = f.hinge;
      const support = jawSupport(world, fit, hinge);
      const lost = (p: THREE.Vector3, radius: number, mask: number) =>
        (radius >= 0.012 * s && support.distanceTo(p) < radius + 0.022 * s)
        || ((mask & JAW) && p.x * hinge >= -0.012 * s);
      if (lost(entry, entryR, near) || (exiting && lost(local, wounds.exitRadius, far))
        || (opened && cut?.section && sectionDistance(cut, support) > 0)) {
        f.hinge = 0;
        f.pendingJaw = true;
        f.tearing = true;
        f.impulse.copy(d.dir);
      }
    }
    for (const id of EYES) if (fresh & (1 << id)) {
      char.markFacePart?.(id);
      const x = (id === FacePart.leftEye ? 1 : -1) * fit.eyeX;
      const onEntry = near & (1 << id);
      const hit = onEntry ? entry : local;
      const size = onEntry ? entryR : wounds.exitRadius;
      world.set(x + (hit.x - x) * 0.24, fit.eyeY + (hit.y - fit.eyeY) * 0.26, fit.brow).applyMatrix4(head.matrixWorld);
      char.openPatch?.(B.head, world, THREE.MathUtils.clamp(size * 0.62 + 0.013 * s, 0.021 * s, 0.037 * s), OpenDepth.toBone);
    }
    if (features & MOUTH) {
      const lost = !!(features & JAW);
      const x = THREE.MathUtils.clamp(at.x, -0.046 * s, 0.046 * s) * (lost ? 0.24 : 0.76);
      const y = THREE.MathUtils.lerp(fit.mouthY - (lost ? 0.022 : 0.006) * s, at.y, 0.42);
      const size = lost ? 0.032 * s + r * 0.83 : 0.015 * s + r * 0.88;
      world.set(x, y, THREE.MathUtils.lerp(fit.front, at.z, 0.55)).applyMatrix4(head.matrixWorld);
      char.openPatch?.(B.head, world, Math.min(size, (lost ? 0.068 : 0.05) * s), OpenDepth.toBone);
    }
    const newLip = lip && !cut?.section && f.lips.length < 2 && f.lips.every(l => l.point.distanceTo(local) > l.radius)
      && !f.cuts.some(c => c.section && sectionDistance(c, local) > -wounds.exitRadius);
    if (newLip) {
      const normal = wounds.exitNormal.lengthSq() > 0 ? wounds.exitNormal.clone() : d.dir.clone().transformDirection(inverse);
      if (cut) normal.copy(cut.half).normalize();
      f.cranialDirty = f.dirty = true;
      f.lips.push({ point: local.clone(), normal, radius: wounds.exitRadius });
    }
    if (!this.bleeding || !(opened || fresh || newLip || peel || f.tearing || f.pendingEyes)) return !!gear;
    f.bleed ??= new HeadBleed(this.ctx, this.bleeding, char);
    if (cut && opened) {
      vel.copy(cut.half).normalize();
      if (cut.section) vel.addScaledVector(world.copy(d.dir).transformDirection(inverse), 0.7).normalize();
      f.bleed.queue(cut.section ? cut.centre : local, vel, cut.section ? 1 : 0.78, corpse, cut);
    } else {
      const power = fresh & JAW ? 0.86 : (fresh & BOTH_EYES) === BOTH_EYES ? 0.68
        : newLip || f.tearing ? 0.56 : (fresh & BOTH_EYES) || f.pendingEyes ? 0.45 : 0.35;
      const onExit = exiting && (newLip || (!!far && !near));
      vel.copy(d.dir).transformDirection(inverse);
      if (!onExit) vel.negate();
      f.bleed.queue(onExit ? local : entry, vel, power, corpse);
    }
    return !!gear;
  }

  /** A floor or a boot (`GoreSystem.maulHead`): the same broken parts a round leaves, chosen by the blow and not by a hole. */
  maul(char: CharacterInstance, blow: HeadBlow, corpse: boolean): boolean {
    const fit = char.faceFit;
    if (!fit || !DevFlags.underSkin || WoundTuning.level === 0 || char.severed.has('head')) return false;
    let f = this.faces.get(char);
    if (f && f.epoch !== epochOf(char)) { this.forget(char); f = undefined; }
    f ??= this.make(char);
    const { head } = f, s = fit.scale;
    head.updateWorldMatrix(true, false);
    inverse.copy(head.matrixWorld).invert();
    const into = blow.from.clone().negate();
    f.impulse.copy(into);
    f.lastHitAt = this.ctx.time.elapsed;
    const gear = char.breakFaceGear?.(FACE_GEAR);
    if (gear) this.shatter(head, fit, gear, into, char.visorCentre, char.archetype);
    const open = (x: number, y: number, z: number, r: number): void => {
      char.openPatch?.(B.head, world.set(x, y, z).applyMatrix4(head.matrixWorld), r * s, OpenDepth.toBone);
    };
    if (blow.teeth) {
      strikeTeeth(char, fit, entry.set(0.012 * s, fit.mouthY, fit.front), vel.set(-0.2, 0, -1).normalize(), 0.034 * s, 0.08 * s);
      f.features |= MOUTH;
      open(0.01 * s, fit.mouthY + 0.004 * s, fit.front, 0.036);
      open(-0.028 * s, fit.eyeY + 0.03 * s, fit.brow, 0.03);
    }
    if (blow.jaw && !(f.features & JAW)) {
      f.features |= MOUTH | JAW;
      this.breakJaw(f, 0.03 * s, 0.036 * s, false);
      open(0.014 * s, fit.mouthY - 0.018 * s, fit.front, 0.056);
      open(0.05 * s, fit.mouthY + 0.022 * s, fit.mouthZ, 0.034);
    }
    if (blow.eyes) for (const id of EYES) {
      if (blow.eyes === 'one' && id !== FacePart.leftEye) continue;
      const bit = 1 << id, side = id === FacePart.leftEye ? 1 : -1;
      if (!(f.features & bit)) {
        f.features |= bit;
        f.bias[id] = side * 0.55;
        char.markFacePart?.(id);
        open(side * fit.eyeX, fit.eyeY, fit.brow, 0.032);
      }
      if (blow.eyes === 'out' && id === FacePart.leftEye) f.pendingEyes |= bit & ~f.released;
    }
    if (blow.press) char.pressHead?.(blow.press);
    f.dirty = true;
    if (blow.crack) {
      // High on the brow, on the side the blow came from: a plate of the skull off, and what was under it out.
      entry.copy(blow.from).transformDirection(inverse);
      const x = THREE.MathUtils.clamp(entry.x, -0.7, 0.7) * 0.07 * s;
      world.set(x, fit.eyeY + 0.062 * s, fit.eyeZ - 0.01 * s).applyMatrix4(head.matrixWorld);
      f.lastFrame = -1;
      this.breakOnKill(char, {
        amount: 90, type: 'melee', point: world.clone(), dir: into, force: 40, source: blow.source, region: 'head', bone: B.head,
      }, 'slug', corpse);
    }
    if (this.bleeding) {
      f.bleed ??= new HeadBleed(this.ctx, this.bleeding, char);
      f.bleed.queue(entry.set(0, blow.jaw ? fit.mouthY : fit.eyeY, fit.front), vel.set(0, -0.3, 1).normalize(), blow.jaw || blow.crack ? 0.86 : 0.6, corpse);
    }
    return true;
  }

  private shatter(head: THREE.Bone, fit: FaceFit, broken: number, direction: THREE.Vector3,
      lens: THREE.Vector3 | undefined, archetype: string): void {
    if (Gore6.contact) return releaseChips(this.chunks, head, fit, broken, direction, lens, archetype, entry);
    head.getWorldQuaternion(turn);
    for (const part of [VISOR, MASK]) {
      if (!(broken & part)) continue;
      const upper = part === VISOR;
      for (let i = 0; i < (upper ? 6 : 4); i++) {
        const x = (i / (upper ? 5 : 3) - 0.5) * 0.11;
        world.set(x * fit.scale + (upper ? lens?.x ?? 0 : 0), upper ? lens?.y ?? fit.eyeY : fit.mouthY,
          upper ? lens?.z ?? fit.brow : fit.front).applyMatrix4(head.matrixWorld);
        vel.set(x * 45, 0.4 + Math.cos(i * 2.4), 1.7 + 0.6 * Math.sin(i * 4)).applyQuaternion(turn).addScaledVector(direction, 0.6);
        this.chunks.spawn('scrap', world.x, world.y, world.z, vel.x, vel.y, vel.z, (upper && i % 3 ? 0.014 : 0.026) * fit.scale, turn, 27);
      }
    }
  }

  private build(f: Face, fit: FaceFit, skin: THREE.SkinnedMesh): void {
    const mat = stumpMaterial({ head: fitFor(f.char.archetype).headColor, neck: 0xffffff, rest: true, limb: true }, this.patch());
    const s = fit.scale;
    const jaw = !!(f.features & JAW);
    if (f.hinge && !f.swing) {
      const teeth = jawDentition(f.char.missingTeeth ?? 0, f.char.chippedTeeth ?? 0);
      f.swing = new HangingJaw(f.hinge, fit, teeth, f.bias[FacePart.jaw]!, mat, f.group, f.pose);
    }
    const wall = (name: string, eye: boolean, x: number, y: number, z: number, inner: number) => {
      if (f.group.getObjectByName(name)) return;
      const mesh = new THREE.Mesh(faceWall(eye, jaw, Math.max(z - inner, 0.012 * s), s, x), mat);
      mesh.name = name;
      mesh.position.set(x, y, z);
      f.group.add(mesh);
    };
    if (f.features & MOUTH) {
      const showArch = f.exposed && !jaw && !(f.features & TONGUE);
      const old = (jaw || showArch) && f.group.getObjectByName('wound:gums');
      if (old instanceof THREE.Mesh) { old.removeFromParent(); old.geometry.dispose(); }
      if (!showArch) wall(jaw ? 'wound:jaw' : 'wound:gums', false, 0, fit.mouthY - (jaw ? 0.016 : 0.008) * s,
        Math.min(fit.front - 0.017 * s, fit.mouthZ + 0.033 * s), fit.mouthZ - 0.012 * s);
    }
    for (const id of MOVING) {
      const tongue = id === 0;
      if (!(f.features & (1 << id)) || f.strands.has(id)) continue;
      const x = (id === FacePart.leftEye ? 1 : -1) * fit.eyeX;
      if (!tongue) {
        const name = 'wound:socket' + id;
        if (lostSocket(f, x)) {
          const old = f.group.getObjectByName(name);
          if (old instanceof THREE.Mesh) { old.removeFromParent(); old.geometry.dispose(); }
          continue;
        }
        wall(name, true, x, fit.eyeY, fit.brow - 0.017 * s, fit.eyeZ);
      }
      if (f.released & (1 << id)) continue;
      const base = tongue
        ? new V(0, fit.mouthY - 0.017 * s, Math.max(fit.mouthZ - 0.008 * s, Math.min(fit.front - 0.012 * s, fit.mouthZ + 0.021 * s)))
        : new V(x, fit.eyeY, Math.max(fit.eyeZ, fit.brow - 0.012 * s));
      const outside = tongue ? Math.min(fit.front, fit.mouthZ + 0.025 * s) : Math.max(fit.brow, fit.front);
      const clearance = Math.max(0, Math.min(0.042 * s, outside - base.z + 0.003 * s));
      f.strands.set(id, new FaceStrand(base, s, tongue, mat, f.group, clearance, (tongue ? fit.mouthZ : fit.eyeZ) - 0.014 * s, f.bias[id]!));
    }
    f.dirty = false;
    for (const site of f.flaps) if (!f.hinges.has(site)) {
      f.hinges.set(site, new SkullFlap(site, mat, f.group, f.restored ? undefined : f.lastHitAt));
    }
    f.restored = false;
    if (!f.cranialDirty) return;
    f.cranialDirty = false;
    const cavity = f.cuts[f.spillSlot];
    if (cavity && f.spilled !== SPILLED && f.spill?.cut !== cavity) {
      f.spill?.dispose();
      f.spill = new CrownSpill(cavity, s, f.spilled, mat, f.group, skin);
    }
    for (const mesh of [...f.group.children]) {
      if (mesh instanceof THREE.Mesh && (mesh.name === 'wound:lining' || mesh.name === 'wound:section' || mesh.name === 'wound:channel')) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
      }
    }
    for (const cut of f.cuts) {
      const g = cut.section ? sectionGeometry(skin, cut, s) : channelGeometry(cut, s);
      if (f.cuts.length > 1) trimSection(g, cut, f.cuts);
      const mesh = new THREE.Mesh(g, mat);
      mesh.name = cut.section ? 'wound:section' : 'wound:channel';
      f.group.add(mesh);
    }
    for (const lip of f.lips) {
      const depth = Math.min(lip.radius * 0.85, 0.037 * s);
      const geo = exitLining(lip.radius, depth, lip.point.x * 223 + lip.point.y * 53);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'wound:lining';
      mesh.position.copy(lip.point);
      mesh.quaternion.setFromUnitVectors(front, lip.normal);
      f.group.add(mesh);
    }
  }

  private release(f: Face, fit: FaceFit, char: CharacterInstance): void {
    f.head.getWorldQuaternion(turn);
    if (f.tearing) {
      for (const [site, flap] of f.hinges) if (!f.flaps.includes(site)) {
        flap.detach(this.sliced, f.impulse);
        f.hinges.delete(site);
      }
      f.tearing = false;
    }
    if (f.pendingShell) {
      const cut = f.pendingShell;
      f.pendingShell = undefined;
      world.setFromMatrixPosition(f.head.matrixWorld);
      if (this.sliced && this.ctx.render.camera.position.distanceToSquared(world) < 24 * 24) {
        const pieces = shellPieces(f.char.mesh, cut);
        for (const piece of pieces) {
          world.copy(piece.origin).applyMatrix4(f.head.matrixWorld);
          vel.copy(cut.half).normalize();
          if (pieces.length > 1) {
            // Opposite seam normals carry the two pieces apart, clear
            // of the open face, even with the head on its side.
            vel.multiplyScalar(1.52).addScaledVector(piece.capNormal, -2.67);
          } else vel.multiplyScalar(2.9);
          vel.applyQuaternion(turn);
          vel.y += 0.85;
          const half = this.sliced.throwPiece(piece, char.skinMaterial, world, turn, vel, pieces.length > 1 ? 21 : 13);
          half.shared = false;
        }
      }
    }
    if (f.pendingBrain) {
      const cut = f.pendingBrain;
      f.pendingBrain = undefined;
      const out = local.copy(cut.half).normalize();
      world.copy(cut.centre).addScaledVector(out, cut.section ? 0.026 * fit.scale : cut.half.length()).applyMatrix4(f.head.matrixWorld);
      out.applyQuaternion(turn);
      for (let i = 0; i < (cut.section ? 3 : 1); i++) {
        vel.set(Math.cos(i * 2.4), 0.7 + 0.3 * i, Math.sin(i * 2.4)).addScaledVector(out, 1.45 + 0.48 * i);
        this.chunks.spawn('brain', world.x, world.y, world.z, vel.x, vel.y, vel.z,
          fit.scale * (cut.section ? 0.048 - i * 0.01 : 0.022), turn, 17);
      }
    }
    if (f.pendingJaw) {
      f.pendingJaw = false;
      const geo = jawGeometry();
      const half = geo.boundingBox!.getSize(new V()).multiplyScalar(0.5);
      // ChunkField packs birth time into instanceColor.g. Its loose pieces must
      // decode that channel instead of multiplying the colour by world time.
      if (!this.jawMaterial) {
        const mat = cookable(new THREE.MeshPhysicalMaterial({
          vertexColors: true, roughness: 0.42, clearcoat: 0.32, clearcoatRoughness: 0.28,
        }));
        const compile = mat.onBeforeCompile;
        mat.onBeforeCompile = (shader, renderer) => {
          compile.call(mat, shader, renderer);
          shader.vertexShader = 'attribute vec2 aDental;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
            #include <begin_vertex>
            #ifdef USE_INSTANCING_COLOR
            if (aDental.x > 0.0) {
              int state = (int(instanceColor.b) / int(aDental.x)) % 3;
              if (state == 2) transformed = vec3(0.0);
              if (state == 1) transformed.y += aDental.y;
            }
            #endif`);
        };
        this.jawMaterial = this.patch()?.(mat) ?? mat;
      }
      this.chunks.register('part:mandible', geo, this.jawMaterial, half, 16);
      world.set(0, fit.mouthY - 0.016 * fit.scale, fit.mouthZ - 0.035 * fit.scale).applyMatrix4(f.head.matrixWorld);
      vel.copy(f.impulse).multiplyScalar(1.6).addScaledVector(local.copy(front).applyQuaternion(turn), 2.4);
      vel.y -= 0.75;
      f.swing?.release(world, turn, vel);
      f.swing = undefined;
      this.chunks.spawn('part:mandible', world.x, world.y, world.z, vel.x, vel.y, vel.z, fit.scale, turn, 14,
        jawDentition(char.missingTeeth ?? 0, char.chippedTeeth ?? 0));
      f.head.getWorldQuaternion(turn);
    }
    for (const id of EYES) if (f.pendingEyes & (1 << id)) {
      const strand = f.strands.get(id);
      if (strand?.eye) strand.eye.getWorldPosition(world);
      else {
        // The socket can be hit again before its owner ever approaches the camera.
        const x = (id === FacePart.leftEye ? 1 : -1) * fit.eyeX;
        world.set(x, fit.eyeY, fit.brow).applyMatrix4(f.head.matrixWorld);
      }
      const asset = eyeballGibAsset();
      this.chunks.register('part:eyeball', asset.geometry, asset.material, asset.half, 24);
      // Pressure throws a newly freed globe out of the orbit. Preserve
      // the lateral component of the shot without burying it in the head.
      const side = id === FacePart.leftEye ? 1 : -1;
      local.set(0.42 * side, -0.16, 1).normalize().applyQuaternion(turn);
      vel.copy(f.impulse).multiplyScalar(1.7);
      vel.addScaledVector(local, Math.max(0, 1.23 - vel.dot(local)));
      this.chunks.spawn('part:eyeball', world.x, world.y, world.z, vel.x, vel.y, vel.z, fit.scale, turn, 16);
      strand?.dispose();
      f.strands.delete(id);
      f.released |= 1 << id;
    }
    f.pendingEyes = 0;
  }

  /** `eye` hangs from the stand-in `head` of `char` from now on (the handshake's, once its spin is over). */
  hang(char: CharacterInstance, head: THREE.Object3D, eye: FaceStrand): void {
    this.hung.push({ char, epoch: epochOf(char), head, eye });
  }

  private swingHung(dt: number): void {
    for (let i = this.hung.length - 1; i >= 0; i--) {
      const { char, epoch, head, eye } = this.hung[i]!;
      if (epochOf(char) !== epoch || !head.parent || !char.root.parent) {
        eye.dispose();
        this.hung.splice(i, 1);
        continue;
      }
      head.updateWorldMatrix(true, false);
      world.setFromMatrixPosition(head.matrixWorld);
      if (this.ctx.render.camera.position.distanceToSquared(world) > 24 * 24) continue;
      const floor = this.ctx.physics.raycastInto(world, down, 4, CG.World, floorHit) ? floorHit.point.y : -Infinity;
      eye.update(head.matrixWorld, dt, floor);
    }
  }

  update(dt: number, gone: (char: CharacterInstance) => boolean): void {
    if (this.hung.length) this.swingHung(dt);
    this.nearby.length = 0;
    for (const [char, f] of this.faces) {
      const fit = char.faceFit;
      if (!fit || epochOf(char) !== f.epoch || char.severed.has('head') || gone(char)) {
        this.forget(char);
        continue;
      }
      f.head.updateWorldMatrix(true, false);
      const matrix = f.head.matrixWorld;
      // Wait for all pellets before checking the final rim. An eye can
      // hang from a broken socket, but never from a missing one.
      if (f.dirty && f.cuts.length && (f.features & BOTH_EYES & ~f.released)) {
        for (const id of EYES) {
          if (!(f.features & ~f.released & (1 << id))) continue;
          if (lostSocket(f, id === FacePart.leftEye ? fit.eyeX : -fit.eyeX)) f.pendingEyes |= 1 << id;
        }
      }
      if (f.pendingJaw || f.pendingEyes || f.pendingBrain || f.tearing) this.release(f, fit, char);
      world.setFromMatrixPosition(matrix);
      f.distance = this.ctx.render.camera.position.distanceToSquared(world);
      f.bleed?.impact(f.head, fit.scale, f.cuts, f.distance < 24 * 24);
      f.group.visible = false;
      if (f.distance < 24 * 24) this.nearby.push(f);
      else f.seated?.pause(char);
    }
    if (this.nearby.length > MAX_ACTIVE) this.nearby.sort((a, b) => a.distance - b.distance);
    for (let i = MAX_ACTIVE; i < this.nearby.length; i++) {
      const f = this.nearby[i]!;
      f.seated?.pause(f.char);
    }
    for (let i = 0; i < Math.min(MAX_ACTIVE, this.nearby.length); i++) {
      const f = this.nearby[i]!, matrix = f.head.matrixWorld;
      f.group.visible = true;
      if (f.dirty) {
        f.group.updateWorldMatrix(false, false);
        this.build(f, f.fit, f.char.mesh);
        f.material?.bind(f.group, f.cuts.length
          ? p => f.cuts.some(c => c.section && sectionDistance(c, p) > 0)
          : undefined, f.wear);
        f.wear = undefined;
      }
      f.material?.update(f.char, matrix, this.ctx.time.elapsed, dt, f.distance < 12 * 12);
      if (f.seated) {
        if (f.distance < SEATED_RANGE2 && f.char.root.visible && seatedDetail(this.ctx)) {
          f.seated.update(f.char, matrix, this.ctx.time.elapsed, dt);
        } else f.seated.pause(f.char);
      }
      const before = f.spilled;
      if (f.spill && f.spilled !== SPILLED) f.spilled = f.spill.update(matrix, dt, this.chunks, f.disturbed);
      f.bleed?.drain(matrix, f.spilled !== before);
      if (!f.strands.size && !f.hinges.size && !f.swing) continue;
      world.setFromMatrixPosition(matrix);
      if (world.distanceToSquared(f.floorAt) > 0.16) {
        f.floorAt.copy(world);
        f.floor = this.ctx.physics.raycastInto(world, down, 4, CG.World, floorHit) ? floorHit.point.y : -Infinity;
      }
      for (const strand of f.strands.values()) strand.update(matrix, dt, f.floor);
      f.swing?.update(matrix, dt, f.floor);
      for (const flap of f.hinges.values()) flap.update(matrix, dt, f.floor, this.ctx.time.elapsed);
    }
  }

  snapshot(char: CharacterInstance): FaceSnapshot | undefined {
    const f = this.faces.get(char);
    return f && { features: f.features, released: f.released, lips: f.lips.slice(), cuts: f.cuts.slice(), bias: f.bias.slice(),
      response: f.seated?.response.slice() ?? f.response,
      flaps: f.flaps.slice(), exposed: f.exposed, lifted: f.lifted, hinge: f.hinge, pose: f.hinge ? f.swing?.snapshot() ?? f.pose : undefined,
      spillSlot: f.spillSlot, spilled: f.spilled, disturbed: f.disturbed, wear: f.material?.snapshot() ?? f.wear };
  }

  restore(char: CharacterInstance, snap?: FaceSnapshot): void {
    if (!snap || !char.faceFit) return;
    this.forget(char);
    const f = Object.assign(this.make(char), snap, { restored: true, cuts: snap.cuts.slice(), flaps: snap.flaps.slice(),
      lips: snap.lips.slice(), bias: snap.bias.slice() });
    if (Gore6.cranium && snap.response && char.setFacePose) f.seated = new SeatedFace(char.faceFit, snap.response.slice());
  }

  forget(char: CharacterInstance): void {
    this.impacts.delete(char);
    const f = this.faces.get(char);
    if (!f) return;
    if (f.epoch === epochOf(char)) f.seated?.pause(char);
    f.bleed?.stop();
    f.spill?.dispose();
    for (const strand of f.strands.values()) strand.dispose();
    for (const mesh of f.group.children) if (mesh instanceof THREE.Mesh) mesh.geometry.dispose();
    f.group.removeFromParent();
    this.faces.delete(char);
  }

  clear(): void {
    this.impacts = new WeakMap();
    this.nearby.length = 0;
    for (const char of this.faces.keys()) this.forget(char);
    for (const h of this.hung) h.eye.dispose();
    this.hung.length = 0;
  }
}
