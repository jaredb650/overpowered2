import * as THREE from 'three';
import type { Character } from '../characters/Character';
import { HumanoidBone as H } from '../characters/rig';
import type { CharacterInstance, Ctx } from '../core/contracts';
import { clamp, smoothstep } from '../core/math';
import { Fallout as F, type Fate } from '../progression/callins/nukeBands';
import { FlashSurface, JOINTS } from './nukeSurface';
import { BlastWind } from './nukeWind';
import { BurnPrint, dice, LooseBone, HotGear } from './nukeRemains';

const p = new THREE.Vector3(),
  q = new THREE.Quaternion(),
  rot = new THREE.Euler();
const up = new THREE.Vector3(0, 1, 0);


class Victim {
  readonly surface = new FlashSurface();
  private readonly empty = this.surface.inside.geometry;
  get anatomy(): boolean { return this.surface.inside.geometry !== this.empty; }
  readonly wind = new THREE.Vector3();
  readonly at = new THREE.Vector3();
  readonly local = new THREE.Vector3();
  readonly start = Array.from({ length: JOINTS }, () => new THREE.Quaternion());
  readonly bones = Array.from({ length: JOINTS }, () => new LooseBone());
  readonly gear: HotGear[] = [];
  char: Character | null = null;
  epoch = 0;
  uid = 0;
  fate: Fate = 'E';
  full = false;
  machine = false;
  prone = false;
  dead = false;
  detached = false;
  boots = false;
  broken = false;
  age = 0;
  front = Infinity;
  count = 0;
  seed = 0;
  next = 0;
  serial = 0;
  debt = 0;
  get active(): boolean {
    return !!this.char || this.broken;
  }

  begin(c: Character, uid: number, fate: Fate, wind: THREE.Vector3, full: boolean, machine: boolean, prone: boolean): void {
    this.char = c;
    this.epoch = c.epoch;
    this.uid = uid;
    this.seed = dice(uid * 47 + 193);
    this.fate = fate;
    this.machine = machine;
    this.prone = prone;
    this.full = full;
    this.wind.copy(wind).setY(0).normalize();
    if (this.wind.lengthSq() < 0.1) this.wind.set(1, 0, 0);
    this.local.copy(this.wind).applyQuaternion(q.copy(c.root.quaternion).invert());
    this.age = this.serial = this.debt = 0;
    this.next = this.seed * F.bindSpread;
    this.front = Infinity;
    this.dead = this.broken = this.detached = false;
    this.boots = !prone && fate === 'A' && this.seed < F.hotBoots;
    this.count = Math.min(JOINTS, c.bones.length);
    const s = this.surface;
    s.loose.value = 0;
    s.fade.value = 1;
    s.state.set(0, 0, 0, 0);
    const lods = c.a.model.lods;
    s.skin.geometry = lods[full ? 0 : lods.length - 1]!;
    s.inside.geometry = (!machine && (full ? c.a.interior : (c.a.interiorFar ?? c.a.interior))) || this.empty;
    if (fate === 'A' && !prone) c.root.updateMatrixWorld(true);
    this.at.setFromMatrixPosition(c.bones[0]!.matrixWorld);
    s.wind.set(this.wind.x, 0, this.wind.z, this.at.dot(this.wind));
    for (let i = 0; i < this.count; i++) this.start[i]!.copy(c.bones[i]!.quaternion);
    if (!prone && !machine && (fate === 'D' || fate === 'C')) {
      for (const prop of c.props) if (prop.bone === H.handR || prop.bone === H.handL) prop.object.visible = false;
    }
    if (!prone && full && fate === 'B' && !machine) {
      let n = 0;
      for (const prop of c.props) {
        if (n >= this.gear.length) break;
        if (prop.bone !== H.head && prop.bone !== H.chest && prop.bone !== H.handL) continue;
        if (prop.object.visible && prop.object instanceof THREE.Mesh && prop.object.parent === c.bones[prop.bone]) {
          this.gear[n++]!.attach(prop.object, prop.bone);
        }
      }
    }
    if (fate === 'A' && !prone) this.capture(c);
  }

  capture(c: Character): void {
    for (let i = 0; i < this.count; i++) {
      this.surface.joints[i]!.multiplyMatrices(c.bones[i]!.matrixWorld, c.mesh.skeleton.boneInverses[i]!);
    }
  }

  private turn(c: Character, i: number, x: number, y: number, z: number, amount: number): void {
    c.bones[i]!.quaternion.copy(this.start[i]!).slerp(q.setFromEuler(rot.set(x, y, z)), amount);
  }

  brace(c: Character, pressure: number): void {
    if (this.prone || this.machine || c.a.def.rig !== 'humanoid' || this.fate === 'A') return;
    const blind = this.fate === 'D',
      seed = this.seed;
    const t = this.age,
      k = smoothstep(0.02, F.shieldEyes + seed * 0.11, t);
    const shake = pressure * (0.032 * Math.sin(t * 81 + seed * 18) + 0.018 * Math.sin(t * 52));
    const lean = pressure * (0.26 + seed * 0.13) + shake;
    const reel = blind ? 0.15 * Math.sin(t * 8 + seed) : 0;
    c.setBonesFrozen(false);
    this.turn(c, H.spine, 0.08 + lean * this.local.z, reel, -lean * this.local.x + reel, k);
    this.turn(c, H.chest, -0.17 + shake, 0.23 * this.local.x, -reel * 0.4, k);
    this.turn(c, H.head, 0.35 + shake, (this.local.x < 0 ? -1 : 1) * (0.53 + 0.45 * seed), -0.18 + seed * 0.32, k);
    for (let a = 0; a < 2; a++) {
      const sign = a === 0 ? 1 : -1,
        i = a === 0 ? H.upperArmL : H.upperArmR;
      if (blind) {
        const step = Math.max(0, sign * Math.sin(t * 9 + seed * 6));
        const thigh = a === 0 ? H.thighL : H.thighR;
        this.turn(c, thigh, -0.34 * step, 0, sign * (0.09 + 0.07 * step), k);
        this.turn(c, thigh + 1, 0.5 * step, 0, 0, k);
      }
      const raise = smoothstep(0.025 + a * 0.045, F.shieldEyes + 0.07 * seed + a * 0.045, t);
      this.turn(c, i, -1.26 - sign * (seed - 0.35) * 0.55 + reel, sign * (blind ? -0.85 : -0.2), sign * 0.07 + shake, raise);
      this.turn(c, i + 1, -1.53 - 0.38 * seed, sign * 0.13, sign * (blind ? -0.55 : -0.3), raise);
      this.turn(c, i + 2, 0.29, sign * 0.3, -sign * 0.19, raise);
    }
    c.root.updateMatrixWorld(true);
  }

  restore(): void {
    const c = this.char;
    if (c && c.epoch === this.epoch && this.detached) c.root.visible = true;
    this.surface.skin.visible = this.surface.inside.visible = false;
    this.detached = false;
  }

  end(): void {
    for (const g of this.gear) g.clear();
    this.gear.length = 0;
    this.restore();
    if (this.char && this.char.epoch === this.epoch && this.dead && !this.machine && (this.fate === 'A' || this.fate === 'B'))
      this.char.release();
    this.char = null;
    this.broken = false;
  }

  // Sample the posed surface itself so a raised hand sheds its own trail.
  shed(field: BlastWind, now: number, count: number, phase: number, ash = false): void {
    const g = this.surface.skin.geometry,
      pos = g.getAttribute('position'),
      idx = g.getAttribute('skinIndex');
    if (!pos || !idx) return;
    for (let j = 0; j < count; j++) {
      const id = (this.uid * 19937 + this.serial++ * 71) | 0;
      for (let attempt = 0; attempt < 5; attempt++) {
        const i = Math.floor(dice(id + attempt) * pos.count);
        p.fromBufferAttribute(pos, i).applyMatrix4(this.surface.joints[Math.min(this.count - 1, idx.getX(i))]!);
        if (ash || Math.abs(0.5 + (p.dot(this.wind) - this.surface.wind.w) * 1.1 - phase) < 0.22) break;
      }
      field.emit(
        now,
        p,
        this.wind,
        dice(id + 11),
        dice(id + 17) < (ash ? 0.07 : this.fate === 'A' ? 0.78 : 0.28),
        ash || this.fate === 'A',
      );
    }
  }

  breakApart(ctx: Ctx, c: Character): void {
    this.broken = true;
    this.age = this.next = 0;
    const s = this.surface;
    s.loose.value = 1;
    s.skin.visible = this.boots;
    s.inside.visible = !this.boots && this.anatomy;
    if (this.boots) s.state.set(0, 0, 0, 4);
    if (!this.prone)
      for (let i = 0; i < this.count; i++) this.bones[i]!.release(c, i, s.joints[i]!, this.wind, this.uid * 331 + i * 67);
    if (!this.boots && this.full) ctx.audio.play('bone_snap', { position: this.at });
    c.release();
    this.char = null;
  }

  tumble(ctx: Ctx, dt: number): void {
    this.age += dt;
    if (this.age >= F.keep) {
      this.end();
      return;
    }
    if (this.age < F.smoke && this.age >= this.next) {
      this.next = this.age + (this.full ? 0.14 : 0.48);
      const at = this.boots || this.prone ? this.at : this.bones[Math.min(H.head, this.count - 1)]!.centre;
      ctx.fx.smokeWisp?.(p.copy(at).addScaledVector(up, this.boots ? -0.8 : 0.08), 0.17, 1 - this.age / F.smoke);
    }
    this.surface.fade.value = Math.min(1, F.keep - this.age);
    if (this.age <= F.settle) for (const g of this.gear) g.step(ctx, null, this.wind, this.uid, Math.max(0, 0.4 - this.age), 1, dt);
    if (this.boots || this.prone || this.age > F.settle) return;
    for (let i = 0; i < this.count; i++) this.bones[i]!.step(ctx, this.surface.joints[i]!, dt);
  }
}

/** Lives with gore, so a strike ending never sweeps away its remains. */
export class NukeBodies {
  private readonly slots = Array.from({ length: F.slots }, () => new Victim());
  private readonly marks = Array.from({ length: F.marks }, () => new BurnPrint());
  private readonly wind = new BlastWind();
  private readonly props = Array.from({ length: F.full }, () => [new HotGear(), new HotGear()]);
  private readonly root = new THREE.Group();

  constructor(private readonly ctx: Ctx) {
    const scene = this.root;
    scene.visible = false;
    ctx.render.scene.add(scene);
    for (const v of this.slots) scene.add(v.surface.skin, v.surface.inside);
    for (const m of this.marks) scene.add(m.ground, m.wall);
    for (const pair of this.props) for (const g of pair) scene.add(g.mesh);
    scene.add(this.wind.mesh);
    // As in CallinManager.warmShaders, compile on the undrawn layer.
    const first = this.slots[0]!.surface;
    for (const mesh of [first.skin, first.inside, this.wind.mesh, this.marks[0]!.ground, this.props[0]![0]!.mesh]) {
      const stand = new THREE.Mesh(mesh.geometry, mesh.material);
      stand.layers.set(31);
      ctx.render.scene.add(stand);
    }
  }

  private find(c: CharacterInstance): Victim | null {
    for (const v of this.slots) if (v.char === c && v.epoch === v.char.epoch) return v;
    return null;
  }

  light(
    char: CharacterInstance,
    uid: number,
    fate: Fate,
    dir: THREE.Vector3,
    full: boolean,
    machine = false,
    prone = false,
  ): boolean {
    const c = char as Character;
    if (!c.a || fate === 'E') return false;
    const current = this.find(char);
    if (current) return true;
    let slot: Victim | null = null;
    for (const v of this.slots)
      if (!v.active) {
        slot = v;
        break;
      }
    if (!slot) return false;
    let detailed = 0;
    for (const v of this.slots) if (v.active && v.full && !v.broken) detailed++;
    full = full && detailed < F.full;
    if (full && fate === 'B') {
      for (const pair of this.props) {
        if (this.slots.some((v) => v.active && v.gear[0] === pair[0])) continue;
        slot.gear.push(...pair);
        break;
      }
    }
    slot.begin(c, uid, fate, dir, full, machine, prone);
    this.root.visible = true;
    if (fate === 'A' && !machine && !prone) {
      this.marks.find(freeMark)?.stamp(this.ctx, slot.at, slot.wind, slot.surface);
    }
    if (full && fate === 'D' && !machine) this.ctx.audio.play('burn_scream', { position: slot.at });
    return true;
  }

  death(char: CharacterInstance, uid: number, fate: Fate, dir: THREE.Vector3, machine = false, prone = false): boolean {
    let v = this.find(char);
    if (v && v.fate !== fate) {
      v.end();
      v = null;
    }
    if (fate === 'E') return false;
    if (!v) {
      if (!this.light(char, uid, fate, dir, true, machine, prone)) return false;
      v = this.find(char)!;
    }
    v.dead = true;
    v.front = Math.max(v.age, fate === 'B' ? F.char : 0);
    if (machine || fate === 'C' || fate === 'D') {
      v.restore();
      return false;
    }
    return true;
  }

  update(dt: number): void {
    if (!this.root.visible) return;
    const ctx = this.ctx,
      now = ctx.time.elapsed;
    for (const mark of this.marks) mark.step(dt);
    let active = false;
    for (const v of this.slots) {
      if (!v.active) continue;
      active = true;
      if (v.broken) {
        v.tumble(ctx, dt);
        continue;
      }
      const c = v.char!;
      if (c.epoch !== v.epoch || (!v.dead && (v.age > 8 || ctx.gore.owns?.(c)))) {
        v.end();
        continue;
      }
      v.age += dt;
      // The light is simultaneous. Spread first binds for distant meshes over
      // the opaque part of the flash, without delaying their clocks or damage.
      if (!v.full && v.age < F.bindSpread * v.seed) continue;
      const s = v.surface,
        t = v.age,
        vapor = v.fate === 'A',
        struck = t - v.front;
      const duration = F.tear + F.tearSpread * (v.seed - 0.5);
      const phase = vapor ? clamp((t - F.vaporStart) / (F.vaporEnd - F.vaporStart)) : clamp(struck / duration);
      const heat = smoothstep(0.015, vapor ? 0.21 : F.char, t);
      const flash = smoothstep(0.025, 0.16, t) * (1 - smoothstep(F.xray - 0.16, F.xray, t));
      if (!v.dead || v.fate === 'B') v.brace(c, smoothstep(0, 0.4, phase));
      if (v.machine || v.fate === 'D' || (v.fate === 'C' && (t > F.xray || v.dead))) {
        if (v.detached) v.restore();
        this.burning(v, c, heat);
        continue;
      }
      c.root.visible = false;
      v.detached = true;
      v.capture(c);
      s.skin.visible = phase < 1;
      s.inside.visible = v.anatomy;
      s.state.set(heat, flash, phase, vapor ? 1 : 2);
      for (const g of v.gear) g.step(ctx, c, v.wind, v.uid, heat * (1 - 0.6 * phase), phase, dt);
      if (v.full && t >= v.next) {
        v.next = t + 0.056;
        ctx.fx.smokeWisp?.(
          p
            .copy(v.at)
            .addScaledVector(v.wind, 0.24)
            .setY(v.at.y + dice(v.serial + Math.floor(t * 90)) * 0.72),
          0.23,
          0.7,
        );
      }
      if (phase > 0 && phase < 1) {
        if (!v.serial && v.full && !vapor) ctx.audio.play('flesh_tear', { position: v.at });
        v.debt += dt * (v.full ? F.heavyRate : F.lightRate);
        const count = Math.floor(v.debt);
        v.debt -= count;
        v.shed(this.wind, now, count, phase);
      }
      if (!v.dead) continue;
      if (vapor && t >= F.vaporEnd + F.boneFlash) {
        v.shed(this.wind, now, v.full ? F.ashBurst : 15, 1, true);
        ctx.fx.ashFlakes?.(v.at, 1.6, 0.25);
        if (v.boots) v.breakApart(ctx, c);
        else v.end();
      } else if (!vapor && struck >= duration + F.stand + F.standSpread * (0.5 - v.seed)) {
        if (v.anatomy) v.breakApart(ctx, c);
        else {
          v.shed(this.wind, now, 48, 1, true);
          v.end();
        }
      }
    }
    this.wind.update(now);
    this.root.visible = active || this.wind.mesh.visible || this.marks.some(visible);
  }

  private burning(v: Victim, c: Character, heat: number): void {
    if (v.machine) {
      if (v.dead && v.age - v.front > 0.65) {
        v.end();
        return;
      }
      v.capture(c);
      c.root.visible = false;
      v.detached = true;
      v.surface.skin.visible = true;
      v.surface.state.set(heat, 0, 0, 3);
    } else {
      if (v.fate === 'C') c.setBlastSide(v.local.x, v.local.z, heat, v.dead ? 1 - smoothstep(1, F.smoke, v.age - v.front) : 1);
      if (v.dead && (v.fate === 'D' || v.age - v.front > F.smoke)) {
        v.end();
        return;
      }
    }
    if (v.age < v.next) return;
    v.next = v.age + (v.full ? 0.038 : 0.14);
    const bone = c.bones[Math.min(v.count - 1, v.serial++ % 3 === 0 ? H.head : H.chest)]!;
    p.setFromMatrixPosition(bone.matrixWorld).addScaledVector(v.wind, -0.13);
    if (v.machine) ctxSparks(this.ctx, p, v.wind);
    else this.ctx.fx.flameLick?.(p, 0.27 + 0.22 * dice(v.serial));
    if (v.serial % 3 === 1) this.ctx.fx.smokeWisp?.(p, 0.28, 0.85);
  }

  clear(): void {
    for (const v of this.slots) if (v.active) v.end();
    for (const m of this.marks) m.step(Infinity);
    this.wind.clear();
    this.root.visible = false;
  }
}
function freeMark(mark: BurnPrint): boolean {
  return !mark.ground.visible;
}
function visible(mark: BurnPrint): boolean {
  return mark.ground.visible;
}
function ctxSparks(ctx: Ctx, at: THREE.Vector3, dir: THREE.Vector3): void {
  ctx.fx.sparks(at, dir, 4, 0xffb023);
}
