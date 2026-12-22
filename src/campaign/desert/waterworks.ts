/**
 * Where the tower's water goes. A wave crosses the yard from the wreck to the south, leaves a sheet of it lying there, and the sheet runs
 * off down the grate: from then on the storm sewer fills from the bottom. It never gets past a man's thighs. What it does is hurry him:
 * every so often another slug of water comes down the tunnel from the grate, heard first, and shoves whatever is in it north, which is the
 * way he is going. Men it catches go over. It drowns nobody and hurts nobody.
 *
 * The tunnel's lamps are on the wet side of the wiring. Each one gives out as the player comes up to it.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { clamp, lerp, rand } from '../../core/math';
import type { Enemy } from '../../enemies/Enemy';
import { ModelBuilder, type ModelMaterials } from '../../progression/modelkit';
import { PUMP_YARD } from '../../world/map/desert/plan';

const FLOOR = PUMP_YARD.sewerFloorY;
/** How deep it gets, metres, and how long it takes to. */
export const SEWER_DEPTH = 0.72;
export const SEWER_FILL_SECONDS = 70;
export const SURGE = {
  /** Seconds between slugs, and the warning before one. */
  every: [11, 16] as const,
  warn: 1.5,
  speed: 13,
  from: -27,
  to: -84,
  /** Water has to be this deep before there is anything to push. */
  depth: 0.16,
  shove: 7.5,
} as const;
const LAMPS: readonly { x: number; z: number }[] = [{ x: 2.6, z: -34 }, { x: -2.4, z: -41.5 }, { x: 2.4, z: -48.5 }, { x: -2.4, z: -56 }, { x: 0, z: -67 }];
const LAMP_Y = -1.75;
/** It goes when he is this close, after this long stuttering. */
const LAMP_REACH = 9;
const LAMP_DYING = 0.9;
const LAMP_POWER = 15;

/** Each room of the tunnel: x0, z0, x1, z1. */
const ROOMS: readonly (readonly [number, number, number, number])[] = [
  [-3.8, -38, 3.8, -25.8], [-7, -63.9, 7, -38], [-3.8, -73.7, 3.8, -63.9], [-3.8, -82.9, 13, -73.7],
];

const SCUM = 150;

const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _push = new THREE.Vector3();
const _north = new THREE.Vector3(0, 0.15, -1).normalize();
const _up = new THREE.Vector3(0, 1, 0);

interface Lamp {
  at: THREE.Vector3;
  bulb: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  fixture: number;
  /** Seconds since it began to go; negative while it is fine. */
  dying: number;
}

/** Lit like everything round it: an unlit crest glowed white in the dark of the tunnel. */
function waterMaterial(ctx: Ctx, opacity: number, color = '#5a4730', roughness = 0.12): THREE.MeshStandardMaterial {
  return ctx.render.materials.patch(new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, transparent: true, opacity, depthWrite: false }));
}

/** A roll of broken water across a tunnel: a lumpy tube lying on its side, one unit wide. */
function rollGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.62, 0.62, 1, 11, 18, true);
  geo.rotateZ(Math.PI / 2);
  const p = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), a = Math.atan2(p.getY(i), p.getZ(i));
    const r = 1 + 0.26 * Math.sin(x * 23 + a * 2) + 0.16 * Math.sin(x * 51 - a * 3);
    p.setXYZ(i, x, p.getY(i) * r * 0.85, p.getZ(i) * r * 1.35);
  }
  geo.computeVertexNormals();
  return geo;
}

/** The yard: a wall of water with a broken crest, and what it leaves behind. */
export class YardFlood {
  private readonly root = new THREE.Group();
  private readonly wave: THREE.Mesh;
  private readonly foam: THREE.Mesh;
  private readonly foamMat: THREE.MeshStandardMaterial;
  private readonly waveMat: THREE.MeshStandardMaterial;
  private readonly sheet: THREE.Mesh;
  private readonly sheetMat: THREE.MeshStandardMaterial;
  private readonly rest: Float32Array;
  private lying = 0;
  /** Seconds left of `ready`. */
  private hidden = 0;

  constructor(ctx: Ctx) {
    this.root.name = 'desert.floodWave';
    // A cross-section swept across the yard: steep at the front, long at the back.
    const W = 30, NX = 30, profile = [[2.4, 0], [1.5, 0.75], [0.7, 1.35], [-0.2, 1.5], [-1.6, 1.1], [-4.5, 0.6], [-10, 0.22]] as const;
    const pos: number[] = [], index: number[] = [];
    for (let i = 0; i <= NX; i++) for (const [z, y] of profile) pos.push((i / NX - 0.5) * W, y, z);
    const row = profile.length;
    for (let i = 0; i < NX; i++) for (let j = 0; j < row - 1; j++) {
      const a = i * row + j, b = a + row;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    this.rest = Float32Array.from(pos);
    this.waveMat = waterMaterial(ctx, 0.9);
    this.waveMat.side = THREE.DoubleSide;
    this.wave = new THREE.Mesh(geo, this.waveMat);
    this.foamMat = waterMaterial(ctx, 0.85, '#c9bda6', 0.75);
    const lumps = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.42, 1), this.foamMat, 70);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    for (let i = 0; i < lumps.count; i++) {
      s.set(rand(0.8, 2), rand(0.35, 0.8), rand(0.5, 1.2));
      m.compose(_v.set((i / (lumps.count - 1) - 0.5) * W, rand(0.85, 1.45), rand(-0.9, 1.5)), q.setFromEuler(new THREE.Euler(rand(-1, 1), rand(-3, 3), rand(-1, 1))), s);
      lumps.setMatrixAt(i, m);
    }
    this.foam = lumps;
    this.sheetMat = waterMaterial(ctx, 0);
    const flat = new THREE.PlaneGeometry(34, 38);
    flat.rotateX(-Math.PI / 2);
    this.sheet = new THREE.Mesh(flat, this.sheetMat);
    this.sheet.position.set(0, 0.05, -34);
    for (const o of [this.wave, this.foam, this.sheet]) { o.frustumCulled = false; this.root.add(o); }
    this.wave.visible = this.foam.visible = this.sheet.visible = false;
    ctx.render.scene.add(this.root);
  }

  /** Under the ground, once, so the first sight of it is not also the first time its materials are built (a 0.4 s stall as the tower fell). */
  ready(): void {
    for (const o of [this.wave, this.foam, this.sheet]) {
      o.visible = true;
      o.position.set(0, -4, -34);
    }
    this.sheetMat.opacity = 0.01;
    this.hidden = 0.5;
  }

  /** `u` 0..1 of its run from the wreck, with its front at `z`. */
  show(u: number, z: number, now: number): void {
    this.hidden = 0;
    const height = Math.max(0.3, 1.45 - u * 1.1);
    for (const o of [this.wave, this.foam]) {
      o.visible = true;
      o.position.set(0, 0, z);
      o.scale.set(lerp(0.6, 1.15, u), height, lerp(0.8, 1.5, u));
    }
    const p = this.wave.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = this.rest[i * 3]!, y = this.rest[i * 3 + 1]!, d = this.rest[i * 3 + 2]!;
      const k = Math.sin(x * 0.9 + now * 6) * 0.5 + Math.sin(x * 2.1 - now * 9) * 0.3;
      p.setXYZ(i, x, y * (1 + 0.22 * k), d + 0.55 * k * (y > 0.3 ? 1 : 0.6));
    }
    p.needsUpdate = true;
    this.waveMat.opacity = 0.9 - u * 0.45;
    this.foamMat.opacity = 0.85 * (1 - u);
    this.sheet.visible = true;
    this.sheet.position.set(0, 0, -34);
    this.lying = 1;
    this.sheetMat.opacity = 0.7 * clamp(u * 2);
    this.sheet.position.y = 0.05 + 0.1 * Math.min(1, u * 2);
  }

  /** The wave is spent. What lies there runs off down the grate. */
  settle(): void {
    this.wave.visible = this.foam.visible = false;
  }

  update(dt: number): void {
    if (this.hidden > 0) {
      this.hidden -= dt;
      if (this.hidden <= 0) this.hide();
      return;
    }
    if (!this.sheet.visible || this.wave.visible) return;
    this.lying = Math.max(0, this.lying - dt / 24);
    this.sheetMat.opacity = 0.7 * this.lying;
    this.sheet.position.y = 0.02 + 0.13 * this.lying;
    if (this.lying === 0) this.sheet.visible = false;
  }

  hide(): void {
    this.wave.visible = this.foam.visible = this.sheet.visible = false;
    this.lying = this.hidden = 0;
  }
}

/** The storm sewer: the water coming up, the slugs of it, the pour from the grate, and the lamps. */
export class SewerWater {
  /** 0..1 of its depth. */
  fill = 0;
  /** Lamps that have given out, for a test. */
  get dark(): number { return this.lamps.filter(l => l.dying >= LAMP_DYING).length; }
  get surging(): boolean { return this.surgeZ > SURGE.to; }
  private readonly root = new THREE.Group();
  private readonly surface: THREE.Mesh;
  private readonly crest: THREE.Mesh;
  private readonly crestMat: THREE.MeshStandardMaterial;
  private readonly pour: THREE.Mesh;
  private readonly scum: THREE.InstancedMesh;
  private readonly flecks: { x: number; z: number; s: number; v: number }[] = [];
  private readonly lamps: Lamp[] = [];
  private readonly caught = new Set<number>();
  private running = false;
  private lit = false;
  private nextIn: number = SURGE.every[0];
  private warnedFor = -1;
  private surgeZ: number = SURGE.to;
  private hitPlayer = false;
  private told = false;
  private sprayIn = 0;
  private clock = 0;

  constructor(private readonly ctx: Ctx, materials: ModelMaterials) {
    this.root.name = 'desert.sewerWater';
    const pos: number[] = [], index: number[] = [];
    for (const [x0, z0, x1, z1] of ROOMS) {
      const a = pos.length / 3;
      pos.push(x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1);
      index.push(a, a + 2, a + 1, a, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    this.surface = new THREE.Mesh(geo, waterMaterial(ctx, 0.84, '#1b1712', 0.05));
    // Scum on it, going the way the water goes: without something moving it is only a darker floor.
    this.scum = new THREE.InstancedMesh(new THREE.CircleGeometry(0.05, 7).rotateX(-Math.PI / 2), waterMaterial(ctx, 0.75, '#8d8069', 0.8), SCUM);
    this.scum.frustumCulled = false;
    for (let i = 0; i < SCUM; i++) this.flecks.push({ x: rand(-1, 1), z: rand(SURGE.to + 3, SURGE.from), s: rand(0.5, 2.1), v: rand(0.7, 1.5) });
    this.root.add(this.scum);
    this.crestMat = waterMaterial(ctx, 0.9, '#8f8069', 0.5);
    this.crest = new THREE.Mesh(rollGeometry(), this.crestMat);
    const fall = new THREE.CylinderGeometry(0.35, 0.7, 1, 8, 1, true);
    this.pour = new THREE.Mesh(fall, waterMaterial(ctx, 0.6, '#8a7a60', 0.35));
    (this.pour.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    this.pour.scale.set(1.6, 4.6, 0.8);
    this.pour.position.set(-3.1, FLOOR + 2.2, -29.4);
    this.root.add(this.surface, this.crest, this.pour);
    for (const { x, z } of LAMPS) {
      const b = new ModelBuilder();
      b.cyl(0.02, 0.02, 0.55, 5, '#23262a', { at: [0, 0.42, 0] });
      b.cyl(0.2, 0.26, 0.1, 8, '#3a3126', { at: [0, 0.14, 0] });
      for (const k of [0, 1, 2]) b.box(0.015, 0.3, 0.32, '#23262a', { at: [0, -0.04, 0], rot: [0, (k * Math.PI) / 3, 0] });
      const cage = materials.group(b);
      cage.position.set(x, LAMP_Y, z);
      const mat = new THREE.MeshBasicMaterial({ color: '#ffb066', toneMapped: false });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), mat);
      bulb.position.set(x, LAMP_Y - 0.02, z);
      this.root.add(cage, bulb);
      this.lamps.push({ at: new THREE.Vector3(x, LAMP_Y - 0.1, z), bulb, mat, fixture: -1, dying: -1 });
    }
    this.root.visible = false;
    ctx.render.scene.add(this.root);
  }

  /** The lamps are up and it is dry. */
  light(): void {
    if (this.lit) return;
    this.lit = true;
    this.root.visible = true;
    // Drawn from the start, under the floor, for the same reason as the wave.
    this.surface.visible = this.crest.visible = this.pour.visible = true;
    this.surface.position.y = this.crest.position.y = FLOOR - 1.5;
    this.pour.position.y = FLOOR - 6;
    for (const l of this.lamps) {
      l.dying = -1;
      l.mat.color.set('#ffb066').multiplyScalar(2.6);
      l.fixture = this.ctx.render.lights?.addFixture?.({ position: l.at, color: 0xffa050, intensity: LAMP_POWER, radius: 9 }) ?? -1;
    }
  }

  /** The tower is down: it starts to come in. `already`: it has been running a while (a restart further on). */
  open(already = false): void {
    this.light();
    this.running = true;
    this.fill = already ? 1 : Math.max(this.fill, 0.02);
    this.pour.position.y = FLOOR + 2.2;
  }

  private stand(l: Lamp, dt: number, px: number, py: number, pz: number): void {
    if (l.dying >= LAMP_DYING) return;
    if (l.dying < 0) {
      if (!this.running || py > FLOOR + 3.5 || Math.hypot(px - l.at.x, pz - l.at.z) > LAMP_REACH) return;
      l.dying = 0;
      this.ctx.audio.play('ricochet', { position: l.at, volume: 0.35, pitch: 1.7 });
    }
    l.dying += dt;
    const { lights } = this.ctx.render;
    if (l.dying >= LAMP_DYING) {
      l.mat.color.set('#1a1512');
      if (l.fixture >= 0) lights?.setFixtureEnabled?.(l.fixture, false);
      this.ctx.fx.sparks?.(l.at, _up, 14, 0xffc27a);
      lights?.flash?.(l.at, 0xffc890, 9, 8, 0.12);
      this.ctx.audio.play('glass_break', { position: l.at, volume: 0.45, pitch: 1.3 });
      return;
    }
    const on = Math.sin(l.dying * 61) * Math.sin(l.dying * 23) > -0.15 ? 1 : 0.12;
    l.mat.color.set('#ffb066').multiplyScalar(2.6 * on);
    if (l.fixture >= 0) lights?.setFixtureIntensity?.(l.fixture, LAMP_POWER * on);
  }

  private surge(dt: number): void {
    const { ctx } = this;
    const { player } = ctx;
    const inIt = player.position.y < FLOOR + 1.6 && player.position.z < SURGE.from && player.position.z > SURGE.to;
    if (!this.surging) {
      if (!inIt || this.fill * SEWER_DEPTH < SURGE.depth) return;
      this.nextIn -= dt;
      if (this.nextIn > SURGE.warn) return;
      if (this.warnedFor < 0) {
        this.warnedFor = 0;
        _v.set(0, FLOOR + 1, player.position.z + 12);
        ctx.audio.play('metal_groan', { position: _v, volume: 0.9, pitch: 0.55 });
        ctx.audio.play('steam_burst', { position: _v, volume: 0.7, pitch: 0.4 });
        ctx.camera?.addTrauma?.(0.16);
        if (!this.told) {
          this.told = true;
          ctx.hud.feed('WATER COMING DOWN THE TUNNEL — LET IT CARRY YOU NORTH', '#9cc4d8');
        }
      }
      if (this.nextIn > 0) return;
      this.surgeZ = SURGE.from;
      this.nextIn = rand(...SURGE.every);
      this.warnedFor = -1;
      this.hitPlayer = false;
      this.caught.clear();
      return;
    }
    const was = this.surgeZ;
    this.surgeZ -= SURGE.speed * dt;
    const wide = this.surgeZ > -38 || this.surgeZ < -63.9 ? 7.4 : 13.8;
    this.crest.position.set(0, this.level + 0.1, this.surgeZ);
    this.crest.scale.set(wide, 1 + Math.sin(this.clock * 17) * 0.12, 1);
    this.sprayIn -= dt;
    if (this.sprayIn <= 0) {
      this.sprayIn = 0.09;
      _v.set(rand(-0.45, 0.45) * wide, this.level + 0.5, this.surgeZ);
      ctx.fx.dust?.(_v, _up, 0.35);
    }
    if (!this.hitPlayer && inIt && player.alive && !player.parked && player.position.z <= was + 0.6 && player.position.z >= this.surgeZ - 0.6) {
      this.hitPlayer = true;
      player.push(_push.set(0, 1.6, -SURGE.shove));
      ctx.camera?.addTrauma?.(0.3);
      ctx.audio.play('slam_impact', { position: player.position, volume: 0.6, pitch: 0.7 });
    }
    for (const raw of ctx.enemies.alive) {
      const e = raw as Enemy;
      if (!e.alive || e.scriptedNpc || this.caught.has(e.uid) || e.position.y > FLOOR + 1.2 || e.position.z > was + 0.6 || e.position.z < this.surgeZ - 0.6) continue;
      this.caught.add(e.uid);
      ctx.enemies.knockdown?.(e, _north, 5);
    }
    if (this.surgeZ <= SURGE.to) this.crest.position.y = FLOOR - 1.5;
  }

  get level(): number { return FLOOR + 0.02 + this.fill * SEWER_DEPTH; }

  update(dt: number): void {
    if (!this.lit) return;
    this.clock += dt;
    const p = this.ctx.player.position;
    for (const l of this.lamps) this.stand(l, dt, p.x, p.y, p.z);
    if (!this.running) return;
    this.fill = Math.min(1, this.fill + dt / SEWER_FILL_SECONDS);
    this.surface.position.y = this.level + Math.sin(this.clock * 1.7) * 0.02;
    const fast = this.surging ? 3 : 1;
    for (let i = 0; i < SCUM; i++) {
      const f = this.flecks[i]!;
      f.z -= f.v * fast * dt;
      if (f.z < SURGE.to + 2) f.z = SURGE.from;
      const half = f.z > -38 || f.z < -63.9 ? 3.6 : 6.8;
      _m.makeScale(f.s, 1, f.s * 1.6).setPosition(f.x * half, this.surface.position.y + 0.012, f.z);
      this.scum.setMatrixAt(i, _m);
    }
    this.scum.instanceMatrix.needsUpdate = true;
    this.pour.scale.x = 1.6 + Math.sin(this.clock * 21) * 0.09;
    this.pour.rotation.y = this.clock * 2.4;
    this.surge(dt);
  }

  /** Off, and dry: the player has climbed out of it, or the run starts again. */
  clear(): void {
    const { lights } = this.ctx.render;
    for (const l of this.lamps) {
      if (l.fixture >= 0) lights?.removeFixture?.(l.fixture);
      l.fixture = -1;
      l.dying = -1;
    }
    this.root.visible = false;
    this.lit = this.running = this.told = this.hitPlayer = false;
    this.fill = 0;
    this.surgeZ = SURGE.to;
    this.nextIn = SURGE.every[0];
    this.warnedFor = -1;
    this.caught.clear();
  }
}
