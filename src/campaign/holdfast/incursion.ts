/** The two sticks of the 14th. The flight and convoy move the actual roster, so
 * a survivor keeps his orders, health and identity when the player lands. */
import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Ally, AllyType } from '../../allies';
import type { Ctx } from '../../core/contracts';
import { clamp } from '../../core/math';
import { buildCanopyMesh, dropPlane } from '../../enemies/rooftop/paratroopers';
import { groundHull, readGroundHull } from '../../enemies/vehicles/models';
import { GROUND_ENGINES } from '../../enemies/vehicles/sounds';
import { EngineSound } from '../../progression/callins/airframe';
import { ModelBuilder, ModelMaterials } from '../../progression/modelkit';
import type { Emplacement } from '../../vehicles/emplacement';

type Arrival = {
  man: Ally; uid: number; from: THREE.Vector3; to: THREE.Vector3; elapsed: number;
  duration: number; canopy: THREE.Group | null;
};

const AIR_SPEED = 44;
const UP = new THREE.Vector3(0, 1, 0);
const X = 115;
const HALT = 102;
const EXIT = 218;

/** Stop short of the houses. Brake over 18 m. Reverse out on the same track
 * once the last man has had time to peel clear of the tailgate. */
export function transportZ(t: number): number {
  if (t < 4) return 192 - 18 * t;
  if (t < 6) return HALT + 4.5 * (6 - t) ** 2;
  if (t < 10) return HALT;
  if (t < 12) return HALT + 3 * (t - 10) ** 2;
  return HALT + 12 + 12 * (t - 12);
}

function disposeModel(root: THREE.Group): void {
  root.removeFromParent();
  root.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
}

export class Incursion {
  private readonly materials: ModelMaterials;
  private readonly arrivals: Arrival[] = [];
  private flight: ReturnType<typeof dropPlane> | null = null;
  private transport: ReturnType<typeof readGroundHull> | null = null;
  private engine: EngineSound;
  private post: THREE.Group | null = null;
  private cover: RAPIER.Collider | null = null;
  private chassis: RAPIER.Collider | null = null;
  private time = 0;
  private dropped = 0;
  private types: readonly AllyType[] = [];
  private team: Ally[] | null = null;
  private destination = new THREE.Vector3();
  private point = new THREE.Vector3();
  private dustAt = 0;

  constructor(private readonly ctx: Ctx) {
    this.materials = new ModelMaterials(ctx);
    this.engine = new EngineSound(ctx, GROUND_ENGINES.truck);
  }

  /** Blue recognition strips distinguish Bureau vehicles from militia trucks. */
  private truck(): THREE.Group {
    const root = groundHull(this.materials, 'truck');
    const id = new ModelBuilder();
    for (const s of [-1, 1]) {
      id.box(0.04, 0.35, 1.32, '#225275', { at: [s * 1.28, 1.7, 1.68] });
      for (const z of [1.57, 1.81]) id.box(0.05, 0.32, 0.11, '#eee6c0', { at: [s * 1.29, 1.7, z], rot: [0.32, 0, 0] });
      id.glow(new THREE.BoxGeometry(0.14, 0.08, 0.18), '#58cfff', 3, { at: [s * 0.89, 2.81, 2.21] });
    }
    root.add(this.materials.group(id));
    this.ctx.render.scene.add(root);
    return root;
  }

  stage(gun: Emplacement | undefined): Ally[] {
    if (this.post) return [];
    this.post = this.truck();
    this.post.position.set(38, 0, 109.5);
    this.post.quaternion.setFromAxisAngle(UP, 1.42);
    this.cover = this.ctx.physics.addStaticBox(new THREE.Vector3(38, 1.45, 109.5), new THREE.Vector3(1.18, 1.32, 3.95), this.post.quaternion, 'metal');
    if (!gun || gun.destroyed) return [];
    const gunner = this.ctx.allies?.spawn('gunner', gun.standAt, gun.standAt, 1, Math.PI);
    if (!gunner) return [];
    gunner.detached = true;
    gunner.mount = gun;
    return [gunner];
  }

  jump(men: Ally[]): void {
    if (!men.length) return;
    this.flight?.dispose();
    this.flight = dropPlane(this.materials, this.ctx);
    this.flight.root.position.set(33, 38, 88);
    this.flight.root.lookAt(60, 38, 88);
    men.forEach((man, i) => {
      const to = new THREE.Vector3(40 + (i - (men.length - 1) / 2) * 3.25, 0, 89 + (i % 2) * 3.5);
      const from = new THREE.Vector3(to.x - 8, 26 + i * 1.6, to.z - 2.8);
      const canopy = buildCanopyMesh();
      canopy.position.copy(from);
      this.ctx.render.scene.add(canopy);
      this.insert(man, from, to, 4.4 + i * 0.28, canopy);
    });
  }

  /** Both flanks at the wall belong to one low pass. Troops stay in the
   * aircraft until the ramp crosses their drop position. */
  flank(men: Ally[]): void {
    if (!men.length) return;
    if (!this.flight) {
      this.flight = dropPlane(this.materials, this.ctx);
      this.flight.root.position.set(-125, 30, 67);
      this.flight.root.lookAt(160, 30, 67);
    }
    const plane = this.flight.root.position;
    men.forEach((man, i) => {
      const to = man.body.position.clone();
      const from = new THREE.Vector3(to.x - 5, plane.y - 2.4, plane.z);
      const delay = Math.max(0, (from.x - plane.x + 8) / AIR_SPEED);
      const canopy = buildCanopyMesh();
      this.ctx.render.scene.add(canopy);
      this.insert(man, from, to, 4 + i * 0.34, canopy, delay);
    });
  }

  private insert(man: Ally, from: THREE.Vector3, to: THREE.Vector3, duration: number, canopy: THREE.Group | null, delay = 0): void {
    man.inTransit = true;
    const e = man.body;
    e.position.copy(from);
    if (delay > 0 && this.flight && canopy) {
      e.position.copy(this.flight.root.position);
      e.char.root.visible = canopy.visible = false;
    }
    e.char.root.position.copy(e.position);
    e.airborne = true;
    this.arrivals.push({ man, uid: e.uid, from, to, elapsed: -delay, duration, canopy });
  }

  private release(a: Arrival): void {
    a.canopy?.removeFromParent();
    const e = a.man.body;
    if (e.uid !== a.uid || !a.man.inTransit) return;
    a.man.inTransit = e.airborne = false;
    if (a.man.state === 'dead') return;
    e.char.root.visible = true;
    e.position.copy(a.to);
    e.groundY = a.to.y;
    e.groundSampleAt.set(a.to.x, a.to.z);
    e.lastProgress.copy(a.to);
    e.velocity.set(0, 0, 0);
  }

  drive(types: readonly AllyType[], men: Ally[], destination: THREE.Vector3): void {
    this.stop();
    this.team = men;
    this.destination.copy(destination);
    this.types = types;
    this.dropped = this.time = this.dustAt = 0;
    this.transport = readGroundHull(this.truck());
    const r = this.transport.root;
    r.position.set(X, 0, transportZ(0));
    r.rotation.y = Math.PI;
    this.chassis = this.ctx.physics.addStaticBox(new THREE.Vector3(X, 1.55, r.position.z), new THREE.Vector3(1.2, 1.25, 3.92), null, 'metal');
    this.engine.start(0.4);
  }

  private convoy(dt: number): void {
    if (!this.transport || !this.team) return;
    const t = this.time += dt;
    const r = this.transport.root;
    const z = transportZ(t);
    if (z > EXIT) return this.stop();
    const step = r.position.z - z;
    r.position.z = z;
    this.chassis?.setTranslation(this.point.set(X, 1.55, z));
    for (const wheel of this.transport.wheels) wheel.part.rotation.x += step / wheel.radius;
    const rolling = Math.abs(step) > dt;
    this.engine.update(r.position, 0.85, dt, undefined, rolling ? 1.12 : 0.78);
    if (rolling && z < 128 && t > this.dustAt) {
      this.dustAt = t + 0.12;
      for (const side of [-1, 1]) this.ctx.fx.smoke(this.point.set(X + side, 0.15, z + 3), 0xb7b2a1, 0.7, 0.55);
    }
    if (this.dropped < this.types.length && t >= 6.1 + this.dropped * 0.69) {
      const i = this.dropped++;
      const side = i % 2 ? 1 : -1;
      const from = new THREE.Vector3(X + side * 0.46, 1.33, HALT + 4.12);
      const to = new THREE.Vector3(X + side * 2.1, 0, HALT + 5.1);
      const post = this.destination.clone();
      post.x += (i - 1) * 2.8;
      const man = this.ctx.allies?.spawn(this.types[i]!, from, post, 4, Math.PI);
      if (man) {
        man.detached = true;
        this.team.push(man);
        this.insert(man, from, to, 0.52, null);
      }
    }
  }

  update(dt: number): void {
    if (this.flight) {
      const pos = this.flight.root.position;
      pos.x += AIR_SPEED * dt;
      this.flight.update(dt);
      if (pos.x > 320) {
        this.flight.dispose();
        this.flight = null;
      }
    }
    this.convoy(dt);
    for (let i = this.arrivals.length - 1; i >= 0; i--) {
      const a = this.arrivals[i]!;
      const e = a.man.body;
      const k = clamp((a.elapsed += dt) / a.duration);
      if (k === 1 || a.man.state !== 'up' || e.uid !== a.uid || !a.man.inTransit) {
        this.release(a);
        this.arrivals.splice(i, 1);
        continue;
      }
      if (a.elapsed < 0 && this.flight) {
        e.position.copy(this.flight.root.position);
        continue;
      }
      const p = e.position.lerpVectors(a.from, a.to, k);
      if (a.canopy) {
        if (!a.canopy.visible) {
          e.char.root.visible = a.canopy.visible = true;
          a.canopy.scale.setScalar(0.08);
        }
        const spread = Math.min(1, a.canopy.scale.x + dt * 2.4);
        a.canopy.scale.x = a.canopy.scale.z = spread;
        const sway = Math.sin(a.elapsed * 2.1 + a.uid) * (1 - k);
        p.x += sway * 0.63;
        a.canopy.position.copy(p);
        a.canopy.rotation.z = sway * 0.13;
        a.canopy.scale.y = spread * (1 - 0.9 * clamp((k - 0.94) / 0.06));
      } else {
        p.y = a.from.y * (1 - k * k) + 0.2 * Math.sin(k * Math.PI);
      }
    }
  }

  stop(): void {
    this.team = null;
    if (!this.transport) return;
    this.engine.stop(0.4);
    if (this.chassis?.isValid()) this.ctx.physics.world.removeCollider(this.chassis, true);
    this.chassis = null;
    disposeModel(this.transport.root);
    this.transport = null;
  }

  clear(): void {
    this.stop();
    this.flight?.dispose();
    this.flight = null;
    for (const a of this.arrivals) this.release(a);
    this.arrivals.length = 0;
    if (this.cover?.isValid()) this.ctx.physics.world.removeCollider(this.cover, true);
    this.cover = null;
    if (this.post) disposeModel(this.post);
    this.post = null;
    this.materials.solid.dispose();
    this.materials.nearby.dispose();
    this.materials.glow.dispose();
  }
}
