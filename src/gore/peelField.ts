import { Matrix4, Vector3 as V } from 'three';
import { brokenStrips, type FittedStrips } from '../characters/anatomy/fractureStrip';
import { WoundKind } from '../characters/anatomy/wounds';
import type { Island } from '../characters/anatomy/islandShape';
import { CG, type CharacterInstance, type Ctx, type RadialBand, type RayHit, type SeveredLimb, type WorldFireSystem, type WoundHit } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore6 as Base } from '../core/gore6';
import { Gore13 } from '../core/gore13';
import { Family } from './damageFamily';
import { IslandMesh } from './islandMesh';
import { IslandMotion } from './islandMotion';
import { divideIsland, recutContact } from './islandRecut';
import { extractIsland } from './islandSurface';
import { flashMaterial, heatAtRoots, heatMaterial, peelHeatEnabled } from './peelHeat';
import { PeelContact } from './peelContact';
import { PeelMesh } from './peelMesh';
import { PeelMotion, type ContactPlane } from './peelMotion';
import { extractSurface, type SurfaceFrame } from './peelSurface';
import { Splinter } from './splinter';
import { StripContact } from './stripContact';
import { wetFields } from './wetBindings';
import type { Support } from './wetContact';
import type { Flesh } from './wounds';

/** Chips of cloth and lifted islands of skin have given way to flaps that hang from a solid edge (flaps.ts). */
const Gore6 = Gore13.flaps ? { ...Base, fabric: false, islands: false } : Base;

interface Source {
  who: Flesh;
  key?: object;
  dry: number;
  epoch: number;
  frame: SurfaceFrame;
  force: number;
  bias: number;
}
interface Patch extends Source {
  support: [Receiver, Receiver];
  planes: [ContactPlane | undefined, ContactPlane | undefined];
  motion: PeelMotion;
  contact?: PeelContact;
  surface: PeelMesh;
  ink: number;
}
interface PatchOwner extends Flesh {
  loosePatch?(): Island | undefined;
  liftPatch?(patch: Island): boolean;
}
interface LiftSource {
  who: PatchOwner;
  epoch: number;
  dry: number;
  patch: Island;
  point: V;
  sweep: V;
  frame: Pick<SurfaceFrame, 'bone' | 'width' | 'length'>;
}
interface Lift extends LiftSource {
  support: [Receiver];
  plane?: ContactPlane;
  motion: IslandMotion;
  surface: IslandMesh;
  ink: number;
  share: number;
}
interface Chip {
  support: [Receiver];
  plane?: ContactPlane;
  motion: Splinter;
  contact?: StripContact;
  frame: Pick<SurfaceFrame, 'width' | 'length'>;
  ink: number;
}
interface Receiver {
  printed?: boolean;
  wave?: number;
  local: V;
  localNormal: V;
  plane: ContactPlane;
  carrier: Support | null;
  supported: boolean;
  sleep: number;
  nextHeat: number;
}

function receiver(): Receiver {
  return { plane: { point: new V(), normal: new V(), velocity: new V() }, local: new V(), localNormal: new V(),
    carrier: null, supported: false, sleep: 0, nextHeat: 0 };
}

const current = new Matrix4(), inverse = new Matrix4(), n = new V(), point = new V(), dir = new V();
const down = new V(0, -1, 0), probe: RayHit = { point: new V(), normal: new V(), distance: 0, collider: null, surface: 'concrete' };
const lateral = new V(), travel = new V();
const unit = (v: number) => Math.max(0, Math.min(1, v));
// A local sample accounts for both the initial stain and lost moisture.
// Keep the shared tint for the original mode and the vaporization effect.
function initialBurn(who: Flesh): number {
  const burn = who.burn ?? 0;
  return peelHeatEnabled() && burn <= 1 ? 0 : burn;
}

function pose(who: Flesh, bone: number): boolean {
  const joint = who.bones?.[bone], m = who.mesh?.skeleton?.boneInverses?.[bone];
  if (!joint || !joint.visible || !m || !who.mesh?.visible || !who.mesh.parent?.visible) return false;
  current.multiplyMatrices(joint.matrixWorld, m);
  return current.determinant() > 0.002;
}

/** Chips of the real outfit and their wet backing, independent of hit
 * testing. A pending fit always yields to a new nearby contact. */
export class PeelField {
  private readonly pieces: Patch[] = [];
  private readonly lifted: Lift[] = [];
  private readonly chips: Chip[] = [];
  private candidate?: LiftSource;
  private candidateAt = -1;
  private pending: Source | undefined;
  private queuedAt = -1;
  private spent = new WeakSet<object>();
  private cursor = 0;
  private probes = 0;
  private floorFire?: WorldFireSystem;
  private checkedFire = false;
  constructor(private readonly ctx: Ctx) {}

  get count(): number { return this.pieces.length; }
  get liftedCount(): number { return this.lifted.length; }
  get splinterCount(): number { return this.chips.length; }

  private detail(): number {
    if ((!Gore6.fabric && !Gore6.islands && !Gore6.splinters) || !Gore6.tissue || !DevFlags.tornSurfaces || !DevFlags.underSkin ||
        !DevFlags.layeredWounds || DevFlags.insideCap < 1) return 0;
    const render = this.ctx.render;
    return render?.dynamicResolution?.starved ? 0 : render?.qualityLevel ?? 0;
  }

  hit(who: PatchOwner, hit: WoundHit, before?: FittedStrips): void {
    const quality = this.detail();
    if (!quality || !hit.family || !who.mesh || !hit.point || !(hit.radius > 0 && hit.depth > 0) || hit.bone < 0 || hit.bone > 16 ||
        hit.bone === 3 || hit.bone === 4 || !this.ctx.render.camera) return;
    const eye = this.ctx.render.camera.position;
    const distance = eye.distanceToSquared(hit.point);
    if (distance > (quality < 2 ? 3.4 : 6.8) ** 2) return;
    const heavy = hit.family === Family.heavy || hit.family === Family.blast;
    const edge = hit.kind === WoundKind.gash && hit.family === Family.edge && hit.along && (hit.length ?? 0) > 0.047;
    const load = Math.min(1.72, hit.radius * 15 + hit.depth * 3.6 + (heavy || edge ? 0.41 : 0.12));
    if (hit.kind === WoundKind.exit && before) {
      if (Gore6.splinters && quality >= 2 && distance < 4.8 ** 2) this.breakStrips(who, hit, before, load, quality);
      return;
    }
    const epoch = who.epoch ?? 0;
    // A flame or a surface arc heats the material it actually touches.
    // A projectile carrying energy can still deliver its normal impulse.
    if ((hit.family === Family.heat || hit.family === Family.energy) && peelHeatEnabled()) {
      for (const p of this.pieces) {
        if (p.who === who && p.epoch === epoch && p.frame.bone === hit.bone) flashMaterial(p.motion, hit);
      }
      for (const p of this.lifted) {
        if (p.who === who && p.epoch === epoch && p.frame.bone === hit.bone) flashMaterial(p.motion, hit);
      }
      if (hit.kind === WoundKind.burn || hit.kind === WoundKind.sear) return;
    }
    if (Gore6.splinters && quality >= 2 && hit.kind <= WoundKind.gash) {
      for (const { motion } of this.chips) {
        if (motion.centre.distanceToSquared(hit.point) <= (motion.radius + hit.radius) ** 2) {
          motion.strike(hit.point, hit.travel ?? hit.dir, load);
        }
      }
      if (before && distance < 4.8 ** 2) this.breakStrips(who, hit, before, load, quality);
    }
    let lifting = false;
    if (Gore6.islands && quality >= 2 && hit.kind <= WoundKind.gash) {
      for (const piece of this.lifted) {
        const m = piece.motion;
        if (m.age < 0.025) continue;
        if (Gore6.recut) {
          if (piece.who !== who || piece.epoch !== epoch || piece.patch.bone !== hit.bone ||
              m.centre.distanceToSquared(hit.point) > (0.24 + (hit.length ?? 0) + hit.radius) ** 2) continue;
          const mask = recutContact(m, hit, load);
          if (mask === undefined) continue;
          if (mask && quality > 2 && this.lifted.length === 1 && !this.candidate && this.divide(piece, mask, hit, load)) {
            lifting = true;
            break;
          }
        } else if (m.centre.distanceToSquared(hit.point) > (piece.patch.radius * 2.25 + hit.radius) ** 2) continue;
        m.strike(hit.point, hit.travel ?? hit.dir, load);
      }
      if (!lifting && !this.candidate && who.skinMaterial && distance < 5.6 ** 2 && (who.woundCells?.length ?? 0) >= 3) {
        const patch = who.loosePatch?.();
        if (patch && patch.bone === hit.bone && pose(who, hit.bone)) {
          inverse.copy(current).invert();
          const dry = hit.surface && Gore6.aging && DevFlags.dryFlesh ? unit(who.dryAt?.(hit.surface) ?? 0) : 0;
          this.candidate = { who, epoch, dry, patch, point: hit.point.clone().applyMatrix4(inverse),
            sweep: (hit.along ?? hit.travel ?? hit.dir).clone().transformDirection(inverse),
            frame: { bone: patch.bone, width: patch.radius * 2.25, length: patch.radius * 2.6 } };
          this.candidateAt = this.ctx.time.frame;
          lifting = true;
        }
      }
    }
    if (!Gore6.fabric) return;
    let repeat = false;
    for (const piece of this.pieces) {
      const m = piece.motion;
      if (piece.who !== who || piece.epoch !== epoch || m.age < 0.030) continue;
      const reach = (piece.frame.width + hit.radius + 0.038) ** 2;
      let bands = 0;
      for (let b = 0; b < 2; b++) {
        const centre = m.leaves[b]!.centre;
        if (centre.distanceToSquared(hit.point) <= reach) bands |= 1 << b;
      }
      if (!bands) continue;
      repeat = true;
      dir.copy(hit.travel ?? hit.dir).normalize();
      m.strike(hit.point, dir, load, false, bands);
    }
    if (lifting || repeat || !who.skinMaterial || hit.kind > WoundKind.gash || !pose(who, hit.bone)) return;
    const surface = hit.surface?.part === -1 ? hit.surface : undefined;
    inverse.copy(current).invert();
    if (surface) {
      point.copy(surface.point);
      n.copy(surface.normal).normalize();
    } else {
      point.copy(hit.point).applyMatrix4(inverse);
      n.copy(hit.dir).negate().transformDirection(inverse);
    }
    let radius = hit.radius, key: object | undefined;
    // A tight cluster spends the material only once. A recycled record
    // gets a distinct identity even when the character object is pooled.
    const cells = who.woundCells;
    if (cells?.length) {
      let best = Math.max(radius * 1.5, 0.04) ** 2;
      for (const c of cells) {
        if (c.bone !== hit.bone || !c.visible || c.surface !== !!surface ||
            n.x * c.nx + n.y * c.ny + n.z * c.nz > -0.35) continue;
        const d = (c.cx - point.x) ** 2 + (c.cy - point.y) ** 2 + (c.cz - point.z) ** 2;
        if (d < best) {
          best = d;
          key = c;
          radius = Math.max(hit.radius, c.radius + c.tear * 0.002);
        }
      }
    }
    if (key && this.spent.has(key)) return;
    if (!edge && (radius < (heavy ? 0.021 : 0.024) || !surface && radius < 0.031)) return;
    if (!(n.lengthSq() > 0.9)) return;
    if (this.pending && this.pending.force >= load) return;
    if (edge) dir.copy(hit.along!).transformDirection(inverse).projectOnPlane(n);
    else dir.set(1, 0.18 * Math.sin(point.x * 83 + point.y * 93), 0).projectOnPlane(n);
    if (dir.lengthSq() < 0.05) dir.set(0, 0, 1).projectOnPlane(n);
    if (dir.lengthSq() < 0.05) return;
    dir.normalize();
    lateral.crossVectors(dir, n).normalize();
    if (lateral.y > 0) { dir.negate(); lateral.negate(); }
    const side = Math.sin(105 * point.x + 83 * point.y - 59 * point.z);
    const width = edge ? Math.min(0.046, hit.length! * (0.18 + 0.06 * Math.abs(side))) : Math.min(0.037, radius * 0.61);
    const length = Math.min(0.053, radius * (edge ? 1.42 : 1.13));
    const hinge = point.clone().addScaledVector(lateral, -radius * 1.03)
      .addScaledVector(dir, edge ? width * 0.55 * side : width * 0.12 * side);
    const dry = surface && Gore6.aging && DevFlags.dryFlesh ? unit(who.dryAt?.(surface) ?? 0) : 0;
    this.pending = { who, epoch, key, dry, force: load, bias: side, frame: {
      side: dir.clone(), down: lateral.clone(), normal: n.clone(), hinge, width, length, bone: hit.bone, precise: !!surface,
    } };
    this.queuedAt = this.ctx.time.frame;
  }

  /** Move ownership of live roots before the parent hides the branch. */
  follow(who: CharacterInstance, piece: SeveredLimb, bone: number): void {
    if (!this.pending && !this.pieces.length && !this.candidate && !this.lifted.length) return;
    const move = (s: Source | LiftSource, contact?: PeelContact) => {
      if (s.who !== who || (who.epoch ?? 0) !== s.epoch) return;
      for (let joint = who.bones[s.frame.bone]; joint; joint = joint.parent as typeof joint) {
        if (joint !== who.bones[bone]) continue;
        s.who = piece;
        s.epoch = s.who.epoch ?? 0;
        contact?.follow(piece);
        return;
      }
    };
    if (this.pending) move(this.pending);
    if (this.candidate) move(this.candidate);
    for (const p of this.pieces) if (p.motion.held) move(p, p.contact);
    for (const p of this.lifted) if (p.motion.held) move(p);
  }

  blast(center: V, radius: number, strength: number, band?: RadialBand): void {
    if ((!this.pieces.length && !this.lifted.length && !this.chips.length) || !(radius > 0 && strength > 0)) return;
    const kickOne = (p: Lift | Chip) => {
      if (band && p.support[0].wave === band.id) return;
      const d = dir.subVectors(p.motion.centre, center).length();
      if (d >= radius || (band && (d < band.inner || d > band.outer))) return;
      p.support[0].wave = band?.id;
      const kick = Math.min(2.8, Math.sqrt(strength) * 0.31) * Math.sqrt(1 - d / radius);
      if (kick > 0.12) p.motion.strike(center, dir, kick, true);
    };
    for (const p of this.lifted) kickOne(p);
    for (const p of this.chips) kickOne(p);
    for (const p of this.pieces) {
      let d = radius, bands = 0;
      for (let b = 0; b < 2; b++) {
        if (band && p.support[b]!.wave === band.id) continue;
        const leaf = p.motion.leaves[b]!;
        const dist = leaf.centre.distanceTo(center);
        if (dist >= radius || (band && (dist < band.inner || dist > band.outer))) continue;
        bands |= 1 << b;
        p.support[b]!.wave = band?.id;
        if (dist < d) { d = dist; dir.subVectors(leaf.centre, center); }
      }
      if (!bands) continue;
      const kick = Math.min(2.8, Math.sqrt(strength) * 0.31) * Math.sqrt(1 - d / radius);
      if (kick > 0.12) p.motion.strike(center, dir.normalize(), kick, true, bands);
    }
  }

  private release(src: Source, max: number): void {
    const { who, frame, force, bias } = src;
    if ((who.epoch ?? 0) !== src.epoch || !who.mesh || !who.skinMaterial || !pose(who, frame.bone)) return;
    if (point.copy(frame.hinge).applyMatrix4(current).distanceToSquared(this.ctx.render.camera.position) > 7.2 ** 2) return;
    const cut = extractSurface(who.mesh.geometry, frame);
    if (!cut) return;
    if (src.key) this.spent.add(src.key);
    const motion = new PeelMotion(frame, current, cut.offset, cut.rigid, force, bias);
    const burn = initialBurn(who);
    const surface = new PeelMesh(cut, who.skinMaterial, motion, burn);
    if (this.pieces.length >= max) {
      let index = this.pieces.findIndex(p => p.motion.rest > 0.22 || p.motion.away > 0.85);
      if (index < 0) index = 0;
      this.remove(index);
    }
    surface.mesh.userData.detachedFrame = this.ctx.time.frame;
    this.ctx.render.scene.add(surface.mesh);
    const contact = Gore6.hem ? new PeelContact(this.ctx, who, frame.bone).fit(cut) : undefined;
    this.pieces.push({ ...src, motion, surface, contact, planes: [undefined, undefined], support: [receiver(), receiver()],
      ink: unit((1 - src.dry) * (1 - burn) * (cut.rigid ? 0.13 : 0.22)) });
  }

  private lift(src: LiftSource, max: number): void {
    const { who, patch } = src;
    if ((who.epoch ?? 0) !== src.epoch || !who.mesh || !who.skinMaterial || !pose(who, patch.bone)) return;
    if (point.copy(patch.centre).applyMatrix4(current).distanceToSquared(this.ctx.render.camera.position) > 6.4 ** 2) return;
    const cut = extractIsland(who.mesh.geometry, patch);
    if (!cut) return;
    // Fit to the centre of the original material, not its hit proxy.
    patch.centre.addScaledVector(patch.outward, cut.offset);
    for (const corner of patch.rim ?? patch.corners) corner.addScaledVector(patch.outward, cut.offset);
    if (!who.liftPatch?.(patch)) return;
    const motion = new IslandMotion(patch, current, cut.rigid, point.copy(src.point).applyMatrix4(current),
      dir.copy(src.sweep).transformDirection(current));
    const burn = initialBurn(who);
    const surface = new IslandMesh(cut, who.skinMaterial, motion, src.dry, burn);
    if (this.lifted.length >= max) this.removeLift(0);
    surface.mesh.userData.detachedFrame = this.ctx.time.frame;
    this.ctx.render.scene.add(surface.mesh);
    this.lifted.push({ ...src, motion, surface, share: 1, support: [receiver()],
      ink: unit((1 - src.dry) * (1 - burn) * Math.min(0.14, patch.radius * 5)) });
  }

  /** Use the spare high-detail slot. Reuse the original material and
   * opening, including the limit on a damp print and any passing wave. */
  private divide(src: Lift, mask: number, hit: WoundHit, load: number): boolean {
    const parts = divideIsland(src.motion, src.surface.cut, mask, hit, load);
    if (!parts) return false;
    const old = src.support[0], { surface } = src;
    const wet = old.printed ? 0 : Math.min(src.ink, src.motion.rigid ? 0.065 : 0.11);
    this.removeLift(0);
    for (const { cut, share, motion } of parts) {
      const support = receiver();
      support.wave = old.wave;
      const next = new IslandMesh(cut, surface.mesh.material, motion, src.dry, surface.burn);
      next.mesh.userData.detachedFrame = this.ctx.time.frame;
      this.ctx.render.scene.add(next.mesh);
      this.lifted.push({ ...src, motion, surface: next, share, plane: undefined, support: [support], ink: wet * share });
    }
    return true;
  }

  private breakStrips(who: Flesh, hit: WoundHit, before: FittedStrips, load: number, quality: number): void {
    if (!who.skinMaterial || !who.woundCells || !pose(who, hit.bone)) return;
    const strips = brokenStrips(before, who.woundCells, hit.bone);
    if (!strips) return;
    const dry = hit.surface && Gore6.aging && DevFlags.dryFlesh ? unit(who.dryAt?.(hit.surface) ?? 0) : 0;
    const burn = unit(who.burn ?? 0);
    for (const strip of strips) {
      const motion = new Splinter(before, strip, current, who.skinMaterial, load, hit.travel ?? hit.dir, dry, burn);
      if (this.chips.length >= (quality > 2 ? 4 : 2)) this.removeChip(0);
      motion.mesh.userData.detachedFrame = this.ctx.time.frame;
      this.ctx.render.scene.add(motion.mesh);
      const contact = Gore6.catch ? new StripContact(this.ctx, who, hit.bone) : undefined;
      this.chips.push({ motion, contact, frame: motion, support: [receiver()], ink: (1 - dry) * (1 - burn) * 0.065 });
    }
  }

  private ground(p: Patch | Lift | Chip, b: number, dt: number): ContactPlane | undefined {
    const m = p.motion, f = p.support[b]!, plane = f.plane;
    const physics = this.ctx.physics;
    if (!physics?.raycastInto) return;
    plane.velocity.setScalar(0);
    if (f.carrier) {
      f.carrier.update();
      if (!f.carrier.live) { f.supported = false; f.carrier = null; m.rest = 0; }
      else {
        point.copy(f.local).applyMatrix4(f.carrier.matrixWorld);
        plane.velocity.subVectors(point, plane.point).multiplyScalar(1 / dt).clampLength(0, 8);
        plane.point.copy(point);
        plane.normal.copy(f.localNormal).transformDirection(f.carrier.matrixWorld);
        if (plane.normal.y < 0.45) { f.supported = false; f.carrier = null; m.rest = 0; }
      }
    }
    const held = 'patch' in m ? m.held : m.held & (1 << b);
    if (held && m.age < 0.10) return;
    const leaf = m.leaves[b]!;
    if (!held && leaf.off < 0) f.sleep = 0;
    f.sleep -= dt;
    if (f.sleep <= 0 && this.probes > 0 && !(held && m.rest > 0.23 && !f.carrier)) {
      this.probes--;
      // Look forward far enough for the next round of probes. A free
      // strip and the one still pinned can be over different floors.
      const origin = point.copy(leaf.centre);
      origin.y += 0.108;
      f.sleep = m.rest > 0.23 ? 0.2 : held ? 0.09 : 0;
      const had = f.supported;
      const reach = Math.max(0.46, 0.19 + Math.min(0.1, dt) * 20);
      if (physics.raycastInto(origin, down, reach, CG.World | CG.Debris, probe) && probe.normal.y > 0.45 &&
          probe.distance > 0.025 && (probe.distance >= 0.086 || had)) {
        plane.normal.copy(probe.normal);
        plane.point.copy(probe.point);
        f.carrier = probe.collider && Gore6.transfer ? wetFields.get(physics)?.anchor(probe.collider) ?? null : null;
        if (f.carrier) {
          f.local.copy(plane.point).applyMatrix4(f.carrier.inverse);
          f.localNormal.copy(plane.normal).transformDirection(f.carrier.inverse);
        }
        f.supported = true;
      } else {
        if (had) m.rest = 0;
        f.supported = false;
        f.carrier = null;
      }
    }
    // Reuse the support plane. A fire cell lookup visits a neighbourhood
    // of the grid, so allow only one per frame across all loose material.
    if (!held && !(m instanceof Splinter)) {
      const fire = this.floorFire;
      if (!fire || !f.supported || Math.abs(dir.subVectors(leaf.centre, plane.point).dot(plane.normal)) > 0.041) {
        m.heat?.underfoot(b, 0);
      } else if (!this.checkedFire && m.age >= f.nextHeat) {
        this.checkedFire = true;
        f.nextHeat = m.age + 0.2;
        const level = unit((fire.heatAt(leaf.centre) - 0.36) / 0.54);
        if (level || m.heat) heatMaterial(m).underfoot(b, level);
      }
    }
    return f.supported ? plane : undefined;
  }

  private stamp(p: Patch | Lift | Chip, b: number): void {
    const m = p.motion, f = p.support[b]!, plane = f.plane, leaf = m.leaves[b]!;
    const share = 'share' in p ? p.share : 1;
    if (!Gore6.transfer || !f.supported || f.printed || p.ink < 0.046 * share || leaf.contact < 0.86 || !this.ctx.render.decals?.rub) return;
    const wet = wetFields.get(this.ctx.physics);
    if (!wet) return;
    travel.subVectors(leaf.centre, leaf.last).projectOnPlane(plane.normal);
    if (travel.lengthSq() < 1e-7) travel.copy(m.side).projectOnPlane(plane.normal);
    if (travel.lengthSq() < 1e-7) return;
    travel.normalize();
    const dry = m instanceof Splinter ? 0 : m.heat?.dry[b] ?? 0;
    const amount = Math.min(m.rigid ? 0.065 : 0.11, p.ink) * (1 - dry);
    if (amount < 0.046 * share) return;
    f.printed = true;
    p.ink -= amount;
    const scale = Math.sqrt(share);
    const half = Math.min(0.031, p.frame.width * 0.58) * scale, r = Math.min(0.019, p.frame.length * 0.45) * scale;
    this.ctx.render.decals.rub(leaf.point, plane.normal, travel, half * 2, 2 * r, amount * 4, f.carrier, true);
    if (wet.impression(wet.id(f), leaf.point, plane.normal, travel, half, r, amount, f.carrier)) wet.deposits++;
  }

  update(dt: number): void {
    if ((!this.pending && !this.pieces.length && !this.candidate && !this.lifted.length && !this.chips.length) || !(dt > 0)) return;
    const detail = this.detail();
    if (!detail) { this.clear(); return; }
    const cap = detail > 2 ? 4 : detail > 1 ? 2 : 1;
    const max = Gore6.islands ? Math.min(2, detail - 1) : 0;
    if (this.candidate && this.ctx.time.frame !== this.candidateAt) {
      const source = this.candidate;
      this.candidate = undefined;
      if (max) this.lift(source, max);
    } else if (this.pending && this.ctx.time.frame !== this.queuedAt) {
      const source = this.pending;
      this.pending = undefined;
      this.release(source, cap);
    }
    while (this.pieces.length > cap) this.remove(0);
    while (this.lifted.length > max) this.removeLift(0);
    const chips = Gore6.splinters && detail >= 2 ? cap : 0;
    while (this.chips.length > chips) this.removeChip(0);
    this.probes = detail >= 3 ? 4 : 2;
    const thermal = peelHeatEnabled();
    const fire = thermal && detail > 1 ? this.ctx.world?.objects?.fire : undefined;
    this.floorFire = fire?.activeCount ? fire : undefined;
    this.checkedFire = false;
    const eye = this.ctx.render.camera.position;
    const size = this.pieces.length, joins = size + this.lifted.length, total = joins + this.chips.length;
    for (let i = 0; i < total; i++) {
      const index = (i + this.cursor) % total;
      if (index >= size) {
        const l = index < joins ? this.lifted[index - size]! : this.chips[index - joins]!;
        l.plane = this.ground(l, 0, dt);
        continue;
      }
      const p = this.pieces[index]!;
      p.planes[0] = this.ground(p, 0, dt);
      p.planes[1] = p.motion.held === 3 ? p.planes[0] : this.ground(p, 1, dt);
    }
    this.cursor = total ? (this.cursor + Math.ceil(cap / 2)) % total : 0;
    for (let i = this.chips.length - 1; i >= 0; i--) {
      const p = this.chips[i]!, m = p.motion;
      if (m.age > 7.5 || m.centre.distanceToSquared(eye) > 9.6 ** 2) {
        this.removeChip(i);
        continue;
      }
      m.update(dt, p.plane, Gore6.catch ? p.contact : undefined);
      if (m.leaf.contact) this.stamp(p, 0);
    }
    for (let i = this.lifted.length - 1; i >= 0; i--) {
      const p = this.lifted[i]!, m = p.motion;
      if (m.away > 8 || m.age > 10 || m.centre.distanceToSquared(eye) > 10 ** 2 ||
          m.held && (p.who.epoch ?? 0) !== p.epoch) {
        this.removeLift(i);
        continue;
      }
      const on = !!m.held && pose(p.who, p.frame.bone);
      if (on && thermal) heatAtRoots(m, p.who);
      if (m.update(dt, on ? current : undefined, p.plane)) {
        this.stamp(p, 0);
        p.surface.sync(m);
      }
    }
    for (let i = size - 1; i >= 0; i--) {
      const p = this.pieces[i]!, m = p.motion;
      if (m.away > 5.2 || m.age > 18 || m.leaves.every(l => l.centre.distanceToSquared(eye) > 9.6 ** 2) ||
          m.held && (p.who.epoch ?? 0) !== p.epoch) {
        this.remove(i);
        continue;
      }
      const on = !!m.held && pose(p.who, p.frame.bone);
      if (on && thermal) heatAtRoots(m, p.who);
      if (m.update(dt, on ? current : undefined, p.planes, Gore6.hem ? p.contact : undefined)) {
        this.stamp(p, 0);
        this.stamp(p, 1);
        p.surface.sync(m);
      }
    }
  }

  private remove(i: number): void {
    this.pieces[i]!.surface.dispose();
    this.pieces.splice(i, 1);
  }
  private removeLift(i: number): void {
    this.lifted[i]!.surface.dispose();
    this.lifted.splice(i, 1);
  }
  private removeChip(i: number): void {
    this.chips[i]!.motion.dispose();
    this.chips.splice(i, 1);
  }
  clear(): void {
    this.floorFire = undefined;
    this.pending = undefined;
    this.candidate = undefined;
    this.spent = new WeakSet();
    this.cursor = 0;
    while (this.pieces.length) this.remove(this.pieces.length - 1);
    while (this.lifted.length) this.removeLift(this.lifted.length - 1);
    while (this.chips.length) this.removeChip(this.chips.length - 1);
  }
}
