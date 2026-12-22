import * as THREE from 'three';
import type { Character } from '../characters/Character';
import { HumanoidBone as H } from '../characters/rig';
import { CG, type CharacterInstance, type Ctx, type RayHit } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { BodyFilter, Rag, SEED_STRIDE, fillVelocity } from './rag';
import { clamp, smoothstep } from '../core/math';
import { Fallout as F, type Fate, throwSpeed, frontAt } from '../progression/callins/nukeBands';
import { FlashSurface, JOINTS } from './nukeSurface';
import { BlastWind } from './nukeWind';
import { BurnPrint, dice, LooseBone, HotGear } from './nukeRemains';

const p = new THREE.Vector3(),
  q = new THREE.Quaternion(),
  rot = new THREE.Euler();
const up = new THREE.Vector3(0, 1, 0);

const forward = new THREE.Vector3(),
  down = new THREE.Vector3(0, -1, 0);
const foot: RayHit = {
  point: new THREE.Vector3(),
  normal: new THREE.Vector3(),
  distance: 0,
  surface: 'concrete',
  collider: null,
};
const mask = new Uint8Array(JOINTS).fill(1),
  seeds = new Float32Array(JOINTS * SEED_STRIDE);
const fireSites = [H.chest, H.thighL, H.head, H.upperArmL, H.spine, H.thighR, H.upperArmR, H.shinL, H.shinR];

class Victim {
  actor?: EnemyInstance;
  advanceActor = true;
  bound = false;
  rag: Rag | null = null;
  readonly carry = new THREE.Vector3();
  readonly incoming = new THREE.Vector3();
  stand = false;
  groundRange = 0;
  knee = 0;
  hipHeight = 0;
  readonly surface = new FlashSurface();
  private readonly empty = this.surface.inside.geometry;
  get anatomy(): boolean {
    return this.surface.inside.geometry !== this.empty;
  }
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

  begin(
    c: Character,
    uid: number,
    fate: Fate,
    wind: THREE.Vector3,
    full: boolean,
    machine: boolean,
    prone: boolean,
  ): void {
    this.char = c;
    this.epoch = c.epoch;
    this.bound = false;
    this.stand = false;
    this.groundRange = this.knee = 0;
    this.hipHeight = c.bones[0]!.position.y;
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
    if (c.a.def.rig === 'humanoid') {
      const arm = c.rig.bones[H.upperArmL]!.offset;
      s.proportions.set(arm[0] / 0.2, c.rig.bones[0]!.offset[1] / 0.97, arm[1] / 0.235);
    } else s.proportions.setScalar(0);
    s.loose.value = 0;
    s.fade.value = 1;
    s.state.set(0, 0, 0, 0);
    const lods = c.a.model.lods;
    s.skin.geometry = lods[full ? 0 : lods.length - 1]!;
    s.inside.geometry = this.empty;
    if (fate === 'A' && !prone) c.root.updateMatrixWorld(true);
    this.at.setFromMatrixPosition(c.bones[0]!.matrixWorld);
    s.wind.set(this.wind.x, 0, this.wind.z, this.at.dot(this.wind));
    for (let i = 0; i < this.count; i++) this.start[i]!.copy(c.bones[i]!.quaternion);
    if (!prone && !machine && (fate === 'D' || fate === 'C')) {
      for (const prop of c.props) if (prop.bone === H.handR || prop.bone === H.handL) prop.object.visible = false;
    }
    if (!prone && full && (fate === 'B' || fate === 'A') && !machine) {
      let n = 0;
      for (const prop of c.props) {
        if (n >= this.gear.length) break;
        if (prop.bone !== H.head && prop.bone !== H.chest && prop.bone !== H.handL && prop.bone !== H.handR) continue;
        if (prop.object.visible && prop.object instanceof THREE.Mesh && prop.object.parent === c.bones[prop.bone]) {
          this.gear[n++]!.attach(prop.object, prop.bone);
        }
      }
    }
    if (fate === 'A' && !prone) this.capture(c);
  }

  bind(c: Character): void {
    this.bound = true;
    if (!this.machine && (this.fate === 'A' || this.fate === 'B' || this.fate === 'C')) {
      this.surface.inside.geometry = (this.full ? c.a.interior : (c.a.interiorFar ?? c.a.interior)) ?? this.empty;
    }
  }

  capture(c: Character): void {
    for (let i = 0; i < this.count; i++) {
      this.surface.joints[i]!.multiplyMatrices(c.bones[i]!.matrixWorld, c.mesh.skeleton.boneInverses[i]!);
    }
  }

  private turn(c: Character, i: number, x: number, y: number, z: number, amount: number): void {
    c.bones[i]!.quaternion.copy(this.start[i]!).slerp(q.setFromEuler(rot.set(x, y, z)), amount);
  }

  // D moves on the authority. Replicas take position from their normal enemy snapshots.
  stumble(ctx: Ctx, c: Character, dt: number): void {
    if (this.prone || this.machine || c.a.def.rig !== 'humanoid') return;
    const e = this.actor;
    if (e && (!this.advanceActor || !e.alive || e.uid !== this.uid)) return;
    const root = e?.position ?? c.root.position,
      t = this.age;
    const wobble = 0.86 * Math.sin(4 * t + this.seed * 8) + 0.24 * Math.sin(9 * t);
    forward.set(wobble, 0, 1);
    if (e) forward.applyAxisAngle(up, e.yaw);
    else forward.applyQuaternion(c.root.quaternion);
    forward.setY(0).normalize();
    const stride = F.stride * dt * smoothstep(0.05, 0.28, t) * (1 - this.knee) * (1 + 0.23 * Math.sin(13 * t));
    p.copy(root).addScaledVector(up, 0.54);
    if (ctx.physics.raycastInto(p, forward, stride + 0.35, CG.World, foot)) return;
    p.addScaledVector(forward, stride);
    if (
      !ctx.physics.raycastInto(p, down, 0.77, CG.World, foot) ||
      foot.normal.y < 0.72 ||
      Math.abs(foot.point.y - root.y) > 0.23
    )
      return;
    p.copy(foot.point).sub(root);
    if (e) {
      e.position.add(p);
      e.center.add(p);
    }
    c.root.position.add(p);
  }

  // A bare flying skeleton needs joint constraints and CCD until its first hard impact.
  fly(ctx: Ctx, c: Character): void {
    fillVelocity(this.count, this.carry, seeds);
    const spin = 5 + 3 * this.seed;
    for (let i = 0; i < this.count; i++) {
      const base = i * SEED_STRIDE;
      p.setFromMatrixPosition(c.bones[i]!.matrixWorld).sub(this.at);
      seeds[base] += this.wind.x * spin * p.y;
      seeds[base + 2] += this.wind.z * spin * p.y;
      seeds[base + 3] = spin * this.wind.z;
      seeds[base + 5] = -spin * this.wind.x;
    }
    this.rag = new Rag(ctx.physics, c, {
      chainRoot: 0,
      mask: mask.subarray(0, this.count),
      seeds,
      membership: BodyFilter.membership,
      collidesWith: BodyFilter.collidesWith,
      friction: 0.72,
      restitution: 0.02,
      lofted: true,
    });
    this.rag.goLimp();
    this.rag.sweep(true);
    this.incoming.copy(this.carry);
  }

  flyStep(dt: number): boolean {
    const rag = this.rag!;
    rag.drive();
    if (dt <= 0) return false;
    rag.measure(dt, 0.4, 1);
    if (rag.thudVector > rag.info.mass * F.impact || rag.calm > 0.15 || rag.age > F.settle) {
      this.carry.copy(this.incoming);
      return true;
    }
    this.incoming.set(0, 0, 0);
    let mass = 0;
    for (const part of rag.parts) {
      this.incoming.addScaledVector(part.v, part.mass);
      mass += part.mass;
    }
    this.incoming.divideScalar(Math.max(0.001, mass));
    return false;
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
    if (blind) {
      this.knee = seed < 0.5 ? Math.pow(Math.max(0, 1 - Math.abs(t - 0.91 - seed) / 0.39), 1.35) : 0;
      c.bones[H.hips]!.position.y = this.hipHeight - 0.44 * this.knee - k * (0.09 + 0.055 * Math.cos(t * 18));
    }
    this.turn(
      c,
      H.spine,
      (blind ? 0.56 + 0.13 * Math.sin(t * 9) : 0.08) + lean * this.local.z,
      reel,
      -lean * this.local.x + reel,
      k,
    );
    this.turn(c, H.chest, -0.17 + shake, 0.23 * this.local.x, -reel * 0.4, k);
    this.turn(c, H.head, 0.35 + shake, (this.local.x < 0 ? -1 : 1) * (0.53 + 0.45 * seed), -0.18 + seed * 0.32, k);
    for (let a = 0; a < 2; a++) {
      const sign = a === 0 ? 1 : -1,
        i = a === 0 ? H.upperArmL : H.upperArmR;
      if (blind) {
        const step = sign * Math.sin(t * 9 + seed * 6);
        const thigh = a === 0 ? H.thighL : H.thighR;
        this.turn(c, thigh, -0.31 - 0.61 * step - (a ? 1.1 : 0) * this.knee, 0, sign * (0.12 + 0.07 * step), k);
        this.turn(c, thigh + 1, 0.58 + 0.39 * Math.cos(t * 9 + seed * 6) * sign + this.knee, 0, 0, k);
      }
      const raise = smoothstep(0.025 + a * 0.045, F.shieldEyes + 0.07 * seed + a * 0.045, t);
      this.turn(
        c,
        i,
        -1.26 - sign * (seed - 0.35) * 0.55 + reel,
        sign * (blind ? -0.85 : -0.2),
        sign * 0.07 + shake,
        raise,
      );
      this.turn(c, i + 1, -1.53 - 0.38 * seed, sign * 0.13, sign * (blind ? -0.55 : -0.3), raise);
      this.turn(c, i + 2, 0.29, sign * 0.3, -sign * 0.19, raise);
    }
    c.root.updateMatrixWorld(true);
    if (blind) {
      const feet = Math.min(c.bones[H.footL]!.matrixWorld.elements[13]!, c.bones[H.footR]!.matrixWorld.elements[13]!);
      c.bones[H.hips]!.position.y += (this.actor?.position.y ?? c.root.position.y) + 0.075 - feet;
      c.root.updateMatrixWorld(true);
    }
  }

  restore(): void {
    const c = this.char;
    if (c && c.epoch === this.epoch && this.detached) c.root.visible = true;
    this.surface.skin.visible = this.surface.inside.visible = this.surface.girdle.visible = false;
    this.detached = false;
  }

  end(): void {
    this.rag?.destroy();
    this.rag = null;
    this.actor = undefined;
    for (const g of this.gear) g.clear();
    this.gear.length = 0;
    this.restore();
    if (
      this.char &&
      this.char.epoch === this.epoch &&
      this.dead &&
      !this.machine &&
      (this.fate === 'A' || this.fate === 'B')
    )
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
    s.inside.visible = this.fate === 'B' && this.anatomy;
    s.girdle.visible = s.inside.visible && s.proportions.x > 0;
    if (this.boots) s.state.set(0, 0, 0, 4);
    this.rag?.destroy();
    this.rag = null;
    for (let i = 0; i < this.count; i++)
      this.bones[i]!.release(c, i, s.joints[i]!, this.wind, this.uid * 331 + i * 67, this.carry);
    if (this.fate === 'B' && this.full) ctx.audio.play('bone_snap', { position: this.at });
    c.release();
    this.char = null;
  }

  tumble(ctx: Ctx, dt: number): void {
    this.age += dt;
    if (this.age >= F.keep) {
      this.end();
      return;
    }
    if (this.age < F.smoke && this.age >= this.next && (this.fate === 'B' || this.boots)) {
      this.next = this.age + (this.full ? 0.14 : 0.48);
      const at = this.bones[Math.min(this.boots ? H.footL : H.head, this.count - 1)]!.centre;
      ctx.fx.smokeWisp?.(p.copy(at).addScaledVector(up, 0.08), 0.17, 1 - this.age / F.smoke);
    }
    this.surface.fade.value = Math.min(1, F.keep - this.age);
    if (this.age <= F.settle)
      for (const g of this.gear) g.step(ctx, null, this.wind, this.carry, this.uid, Math.max(0, 0.4 - this.age), 1, dt);
    if (this.age > F.settle) return;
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
    for (const v of this.slots) scene.add(v.surface.skin, v.surface.inside, v.surface.girdle);
    for (const m of this.marks) scene.add(m.ground, m.wall);
    for (const pair of this.props) for (const g of pair) scene.add(g.mesh);
    scene.add(this.wind.mesh);
    // As in CallinManager.warmShaders, compile on the undrawn layer.
    const first = this.slots[0]!.surface;
    for (const mesh of [
      first.skin,
      first.inside,
      first.girdle,
      this.wind.mesh,
      this.marks[0]!.ground,
      this.props[0]![0]!.mesh,
    ]) {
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
    actor?: EnemyInstance,
    advanceActor = true,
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
    if (full && (fate === 'A' || fate === 'B')) {
      for (const pair of this.props) {
        if (this.slots.some((v) => v.active && v.gear[0] === pair[0])) continue;
        slot.gear.push(...pair);
        break;
      }
    }
    slot.begin(c, uid, fate, dir, full, machine, prone);
    slot.actor = actor;
    slot.advanceActor = advanceActor;
    this.root.visible = true;

    if (full && fate === 'D' && !machine) this.ctx.audio.play('burn_scream', { position: slot.at });
    return true;
  }

  death(
    char: CharacterInstance,
    uid: number,
    fate: Fate,
    dir: THREE.Vector3,
    machine = false,
    prone = false,
    speed?: number,
    stand = false,
    range = 0,
  ): boolean {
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
    let held = 0;
    if (stand) for (const other of this.slots) if (other.char && other.stand) held++;
    v.stand = stand && !v.prone && held < F.heroes;
    v.groundRange = range;
    v.carry
      .copy(v.wind)
      .setY(F.lift)
      .setLength(speed ?? throwSpeed(range));
    v.front = Math.max(v.age, v.stand || (v.age === 0 && !v.prone && fate === 'B') ? F.char : 0);
    if (machine || fate === 'C' || fate === 'D') {
      v.restore();
      return false;
    }
    return true;
  }

  preStep(dt: number): void {
    if (!this.root.visible) return;
    for (const v of this.slots) v.rag?.preStep(dt);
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
      if (!v.bound) {
        if (v.actor && v.age < F.bindStart + F.bindSpread * v.seed) continue;
        v.bind(c);
        if (v.fate === 'A' && !v.machine && !v.prone) this.marks.find(freeMark)?.stamp(ctx, v.at, v.wind, v.surface);
      }
      const s = v.surface,
        t = v.age,
        vapor = v.fate === 'A',
        struck = t - v.front;
      const duration = F.tear + F.tearSpread * (v.seed - 0.5);
      const phase = vapor ? clamp((t - F.vaporStart) / (F.vaporEnd - F.vaporStart)) : clamp(struck / duration);
      const heat = smoothstep(0.015, vapor ? 0.21 : F.char, t);
      const flash = t < F.xray ? 1 : 0;
      if (!v.dead && v.fate === 'D') v.stumble(ctx, c, dt);
      if (!v.rag && (!v.dead || v.fate === 'B')) v.brace(c, smoothstep(0, 0.4, phase));
      if (
        v.dead &&
        v.fate === 'B' &&
        !v.stand &&
        !v.machine &&
        !v.rag &&
        struck >= F.tearBeat + 0.07 * v.seed &&
        frontAt(t) >= v.groundRange
      )
        v.fly(ctx, c);
      const impact = v.rag && v.flyStep(dt);
      if (v.machine || v.fate === 'D' || (v.fate === 'C' && (t > F.xray || v.dead))) {
        if (v.detached) v.restore();
        this.burning(v, c, heat);
        continue;
      }
      c.root.visible = false;
      v.detached = true;
      v.capture(c);
      if (v.rag) {
        v.at.setFromMatrixPosition(c.bones[0]!.matrixWorld);
        s.wind.w = v.at.dot(v.wind);
      }
      s.skin.visible = phase < 1;
      s.inside.visible = v.anatomy;
      s.girdle.visible = v.anatomy && s.proportions.x > 0;
      s.state.set(heat, flash, phase, vapor ? 1 : 2);
      for (const g of v.gear) g.step(ctx, c, v.wind, v.carry, v.uid, heat * (1 - 0.6 * phase), phase, dt);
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
        if (v.boots || v.gear.length) v.breakApart(ctx, c);
        else v.end();
      } else if (!vapor && (impact || (v.stand && struck >= duration + F.stand + F.standSpread * (0.5 - v.seed)))) {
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
      if (v.fate === 'C')
        c.setBlastSide(v.local.x, v.local.z, heat, v.dead ? 1 - smoothstep(1, F.smoke, v.age - v.front) : 1);
      if (v.dead && (v.fate === 'D' || v.age - v.front > F.smoke)) {
        v.end();
        return;
      }
    }
    if (v.age < v.next) return;
    v.next = v.age + (v.full ? 0.038 : 0.14);
    const bone = c.bones[Math.min(v.count - 1, fireSites[v.serial++ % fireSites.length]!)]!;
    p.setFromMatrixPosition(bone.matrixWorld).addScaledVector(v.wind, -0.13);
    if (v.fate === 'D' && !v.machine) {
      // Licks on the leading surface move with the stumbling limbs.
      forward.set(0, 0, 0.14).applyQuaternion(c.root.quaternion);
      p.add(forward);
    }
    if (v.machine) ctxSparks(this.ctx, p, v.wind);
    else this.ctx.fx.flameLick?.(p, 0.37 + 0.3 * dice(v.serial));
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
