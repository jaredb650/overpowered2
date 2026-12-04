/**
 * Toxic acid bile puddles spawned by Bile Spitter acid globs and ruptured Spitter dorsal sacs.
 *
 * Pooled glowing green ground pools with a caustic bubbling inner ring, gentle green gas/droplet
 * emission, and periodic acid damage ticks to the player (on foot) and — when ruptured by the
 * player — nearby non-spitter enemies (melting surrounding husks).
 */
import * as THREE from 'three';
import { CG, type Ctx, type DamageInfo, type PlayerSystem, type RayHit } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { clamp, rand } from '../core/math';

export const ACID_PUDDLE = {
  maxPuddles: 24,
  defaultRadius: 2.6,
  defaultDuration: 5.5,
  fadeSeconds: 1.1,
  tickInterval: 0.25,
  playerDps: 12,
  enemyDps: 22,
  puffInterval: 0.22,
  heightTolerance: 1.65,
} as const;

interface PuddleSlot {
  live: boolean;
  serial: number;
  age: number;
  duration: number;
  radius: number;
  playerOwned: boolean;
  cosmetic: boolean;
  source: string;
  tickIn: number;
  puffIn: number;
  pos: THREE.Vector3;
  group: THREE.Group | null;
  outerMat: THREE.MeshBasicMaterial | null;
  innerMat: THREE.MeshBasicMaterial | null;
}

const NO_PLAYERS: readonly PlayerSystem[] = [];
const _solo: PlayerSystem[] = [];
/** The one player alone, without allocating. */
const SOLO_SCRATCH = (player: PlayerSystem): readonly PlayerSystem[] => {
  _solo[0] = player;
  _solo.length = 1;
  return _solo;
};
const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);
const _pt = new THREE.Vector3();
const _near: EnemyInstance[] = [];
const _hit: RayHit = {
  point: new THREE.Vector3(),
  normal: new THREE.Vector3(),
  distance: 0,
  surface: 'concrete',
  collider: null,
};
const _dmg: DamageInfo = {
  amount: ACID_PUDDLE.enemyDps * ACID_PUDDLE.tickInterval,
  type: 'fire',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(0, 1, 0),
  force: 0.15,
  source: 'spitter_acid',
};

function createPuddleVisual(outerGeo: THREE.BufferGeometry, innerGeo: THREE.BufferGeometry): {
  group: THREE.Group;
  outerMat: THREE.MeshBasicMaterial;
  innerMat: THREE.MeshBasicMaterial;
} {
  const group = new THREE.Group();
  group.visible = false;
  const outerMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x28d618).multiplyScalar(1.35),
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
    toneMapped: false,
  });
  const outer = new THREE.Mesh(outerGeo, outerMat);
  outer.rotation.x = -Math.PI / 2;
  group.add(outer);

  const innerMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x9eff38).multiplyScalar(1.85),
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const inner = new THREE.Mesh(innerGeo, innerMat);
  inner.rotation.x = -Math.PI / 2;
  inner.position.y = 0.015;
  group.add(inner);

  return { group, outerMat, innerMat };
}

function makeSlot(): PuddleSlot {
  return {
    live: false,
    serial: 0,
    age: 0,
    duration: ACID_PUDDLE.defaultDuration,
    radius: ACID_PUDDLE.defaultRadius,
    playerOwned: false,
    cosmetic: false,
    source: 'spitter',
    tickIn: 0,
    puffIn: 0,
    pos: new THREE.Vector3(),
    group: null,
    outerMat: null,
    innerMat: null,
  };
}

export class AcidPuddleSystem {
  private readonly pool: PuddleSlot[] = Array.from({ length: ACID_PUDDLE.maxPuddles }, makeSlot);
  private _activeCount = 0;
  private serial = 0;
  private outerGeo: THREE.CircleGeometry | null = null;
  private innerGeo: THREE.RingGeometry | null = null;

  constructor(private readonly ctx: Ctx) {}

  get activeCount(): number {
    return this._activeCount;
  }

  private ensureVisual(slot: PuddleSlot): void {
    if (slot.group || !this.ctx.render?.scene) return;
    if (!this.outerGeo) this.outerGeo = new THREE.CircleGeometry(1, 20);
    if (!this.innerGeo) this.innerGeo = new THREE.RingGeometry(0.42, 0.84, 20);
    const vis = createPuddleVisual(this.outerGeo, this.innerGeo);
    slot.group = vis.group;
    slot.outerMat = vis.outerMat;
    slot.innerMat = vis.innerMat;
    this.ctx.render.scene.add(vis.group);
  }

  /** Spawns a glowing bubbling green acid puddle snapped to the floor under `center`. */
  spawn(
    center: THREE.Vector3,
    opts: { radius?: number; duration?: number; source?: string; playerOwned?: boolean; cosmetic?: boolean } = {},
  ): void {
    let slot: PuddleSlot | null = null;
    let oldest = this.pool[0]!;
    for (let i = 0; i < ACID_PUDDLE.maxPuddles; i++) {
      const s = this.pool[i]!;
      if (!s.live) {
        slot = s;
        this._activeCount++;
        break;
      }
      if (s.serial < oldest.serial) oldest = s;
    }
    const p = slot ?? oldest;
    p.live = true;
    p.serial = ++this.serial;
    p.age = 0;
    p.duration = opts.duration ?? ACID_PUDDLE.defaultDuration;
    p.radius = opts.radius ?? ACID_PUDDLE.defaultRadius;
    p.playerOwned = opts.playerOwned ?? false;
    p.cosmetic = opts.cosmetic ?? false;
    p.source = opts.source ?? 'spitter';
    p.tickIn = 0.08;
    p.puffIn = 0.05;

    // Snap cleanly onto floor below impact point.
    _pt.set(center.x, center.y + 0.6, center.z);
    if (this.ctx.physics?.raycastInto?.(_pt, DOWN, 10, CG.World, _hit)) {
      p.pos.set(_hit.point.x, _hit.point.y + 0.035, _hit.point.z);
    } else {
      p.pos.set(center.x, center.y + 0.035, center.z);
    }

    this.ensureVisual(p);
    if (p.group) {
      p.group.position.copy(p.pos);
      p.group.rotation.y = rand(0, Math.PI * 2);
      p.group.scale.setScalar(0.25 * p.radius);
      p.group.visible = true;
    }

    // Immediate caustic green flash & splatter ring on landing.
    this.ctx.fx?.ring?.(p.pos, UP, '#66ff28', p.radius * 0.9);
    this.ctx.render?.lights?.flash?.(p.pos, 0x55ff22, 4.5, p.radius * 3, 0.26);
  }

  update(dt: number): void {
    if (this._activeCount <= 0 || dt <= 0) return;
    const { ctx } = this;
    for (let i = 0; i < ACID_PUDDLE.maxPuddles; i++) {
      const p = this.pool[i]!;
      if (!p.live) continue;
      p.age += dt;
      if (p.age >= p.duration) {
        p.live = false;
        this._activeCount--;
        if (p.group) p.group.visible = false;
        continue;
      }

      const grow = clamp(p.age / 0.22, 0.25, 1);
      const left = p.duration - p.age;
      const fade = left < ACID_PUDDLE.fadeSeconds ? clamp(left / ACID_PUDDLE.fadeSeconds, 0, 1) : 1;
      const pulse = 1 + Math.sin(p.age * 7.5 + p.serial) * 0.045;

      if (p.group && p.outerMat && p.innerMat) {
        p.group.scale.setScalar(p.radius * grow * pulse);
        p.outerMat.opacity = 0.66 * fade;
        p.innerMat.opacity = (0.45 + 0.18 * Math.sin(p.age * 11 + p.serial)) * fade;
      }

      p.puffIn -= dt;
      if (p.puffIn <= 0) {
        p.puffIn = ACID_PUDDLE.puffInterval * rand(0.8, 1.3);
        const angle = rand(0, Math.PI * 2);
        const dist = Math.sqrt(Math.random()) * p.radius * 0.85;
        _pt.set(p.pos.x + Math.cos(angle) * dist, p.pos.y + 0.12, p.pos.z + Math.sin(angle) * dist);
        ctx.fx?.smoke?.(_pt, 0x4cff24, 0.42 * fade, 0.55);
      }

      if (p.cosmetic) continue;

      p.tickIn -= dt;
      if (p.tickIn > 0) continue;
      p.tickIn = ACID_PUDDLE.tickInterval;

      // Damage every player standing on foot inside the green acid pool: in co-op the host's puddle tests them all (a friend's
      // stand-in passes the damage on as `hurt`), and a guest's copy of the puddle is cosmetic.
      const players = ctx.coop?.world?.hostPlayers() ?? (ctx.player ? SOLO_SCRATCH(ctx.player) : NO_PLAYERS);
      for (let k = 0; k < players.length; k++) {
        const player = players[k]!;
        if (!player.alive || player.parked) continue;
        const dx = player.position.x - p.pos.x;
        const dz = player.position.z - p.pos.z;
        const dy = Math.abs(player.position.y - p.pos.y);
        if (dx * dx + dz * dz <= p.radius * p.radius && dy <= ACID_PUDDLE.heightTolerance) {
          player.takeDamage({
            amount: ACID_PUDDLE.playerDps * ACID_PUDDLE.tickInterval,
            type: 'fire',
            from: p.pos,
            source: p.source,
          });
        }
      }

      // If this pool came from a player-ruptured Spitter sac, melt nearby non-spitter enemies!
      if (p.playerOwned && ctx.enemies?.query) {
        const n = ctx.enemies.query(p.pos, p.radius + 0.6, _near) || 0;
        for (let k = 0; k < n; k++) {
          const e = _near[k]!;
          if (!e.alive || e.id === 'spitter') continue;
          const dx = e.position.x - p.pos.x;
          const dz = e.position.z - p.pos.z;
          const dy = Math.abs(e.position.y - p.pos.y);
          if (dx * dx + dz * dz > (p.radius + 0.35) * (p.radius + 0.35) || dy > ACID_PUDDLE.heightTolerance) continue;
          _dmg.amount = ACID_PUDDLE.enemyDps * ACID_PUDDLE.tickInterval;
          _dmg.point.copy(e.position);
          _dmg.source = p.source;
          ctx.enemies.applyDamage(e, _dmg);
        }
      }
    }
  }

  reset(): void {
    for (let i = 0; i < ACID_PUDDLE.maxPuddles; i++) {
      const p = this.pool[i]!;
      p.live = false;
      if (p.group) p.group.visible = false;
    }
    this._activeCount = 0;
  }
}
