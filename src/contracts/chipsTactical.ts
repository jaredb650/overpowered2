/**
 * Implants v2 Phase 3 Tactical Brain Chips (docs/proposals/implants-v2.md §4):
 *   - Decoy:   holographic clone drawing enemy fire & attention (+ Volatile Decoy synergy + Phantom 3pc twin)
 *   - Phase:   4 s invisibility; first shot out of cloak deals 3x damage (+ Phantom 2pc + Nullform)
 *   - Bulwark: deployable 3.6 x 2.3 m one-way shield wall (600 HP) blocking enemy fire but not yours
 *   - Blink:   2-charge 16 m safe aim-ray teleport (+ Vector 2pc + Warp Momentum)
 *   - Uplink:  co-op Sonar/Tag team share + 24 m +25% team chip charge pulse
 */
import * as THREE from 'three';
import { CG, type Ctx, type PlayerDamage, type PlayerSystem } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import type { ImplantId, MakerId } from '../progression/implants';
import { WEAPONS } from '../weapons/data';
import { activeMakerSets, activeSynergies, type SynergyId } from '../progression/synergies';
import { CHIPS, type Chips } from './chips';
import type { Sonar } from './sonar';
import type { TagChip } from './tag';

declare module '../core/contracts' {
  interface GameEvents {
    /** Emitted when Uplink fires its 24 m +25% chip-recharge pulse (co-op shares to teammates). */
    'uplink:pulse': { origin: THREE.Vector3; radius: number; share: number };
    /** Emitted when a Decoy hologram is deployed (co-op renders cosmetic hologram). */
    'decoy:deployed': { position: THREE.Vector3; duration: number; volatile: boolean };
    /** Emitted when a Bulwark shield wall is placed (co-op mirrors barrier). */
    'bulwark:deployed': { position: THREE.Vector3; yaw: number; hp: number; duration: number };
    /** Emitted when Blink teleports the player. */
    'blink:warped': { from: THREE.Vector3; to: THREE.Vector3 };
  }
}

function getFittedImplants(ctx: Ctx): ReadonlySet<ImplantId> {
  const loadout = (ctx.progression as unknown as { loadout?: { fitted?: ReadonlySet<ImplantId> } }).loadout;
  return loadout?.fitted ?? new Set();
}

function hasMakerTier(ctx: Ctx, chips: Chips, maker: MakerId, tier: 2 | 3): boolean {
  const sets = activeMakerSets(getFittedImplants(ctx), chips.rack.fitted);
  return sets.some(s => s.maker.id === maker && (tier === 2 ? s.twoPiece : s.threePiece));
}

function hasSynergy(ctx: Ctx, chips: Chips, id: SynergyId): boolean {
  return activeSynergies(getFittedImplants(ctx), chips.rack.fitted).some(s => s.id === id);
}

// =================================================================================================
// 1. DECOY — holographic clone drawing enemy fire & attention
// =================================================================================================

export const DECOY_DURATION = CHIPS.decoy.duration; // 8 s
export const DECOY_HP = 180;
export const DECOY_TAUNT_RADIUS = 22;

interface DecoyClone {
  position: THREE.Vector3;
  eye: THREE.Vector3;
  hp: number;
  remaining: number;
  volatile: boolean;
  mesh: THREE.Group | null;
  quarryProxy: PlayerSystem;
}

interface QuarryEnemy extends EnemyInstance {
  quarry?: PlayerSystem | null;
}

function buildDecoyMesh(at: THREE.Vector3, yaw: number): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: 0x38e8ff, transparent: true, opacity: 0.55, wireframe: true });
  const coreMat = new THREE.MeshBasicMaterial({ color: 0x80f6ff, transparent: true, opacity: 0.35 });
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.85, 0.32), mat);
  torso.position.y = 1.15;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.28), coreMat);
  head.position.y = 1.72;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.03, 6, 20), coreMat);
  ring.rotation.x = Math.PI * 0.5;
  ring.position.y = 0.06;
  g.add(torso, head, ring);
  g.position.copy(at);
  g.rotation.y = yaw;
  return g;
}

export class DecoyChip {
  readonly clones: DecoyClone[] = [];
  private dashAwarded = new Set<number>();
  private wasDashing = false;

  constructor(private readonly ctx: Ctx, private readonly chips: Chips) {
    const self = this;
    chips.registerHandler('decoy', {
      activate: () => this.activate(),
      get activeRemaining() { return self.clones.reduce((m, c) => Math.max(m, c.remaining), 0); },
      update: dt => this.update(dt),
      drop: () => this.drop(),
      reset: () => this.reset(),
    });
  }

  activate(): boolean {
    if (!this.ctx.player.alive) return false;
    const { player, physics } = this.ctx;
    const dir = player.forward.clone();
    dir.y = 0;
    if (dir.lengthSq() < 0.001) dir.set(0, 0, -1);
    else dir.normalize();

    const hit = physics?.raycast?.(player.eye, dir, 6.0, CG.World);
    const dist = hit ? Math.max(1.2, hit.distance - 0.6) : 5.5;
    const pos = player.position.clone().addScaledVector(dir, dist);
    const yaw = Math.atan2(dir.x, dir.z);
    const volatile = hasSynergy(this.ctx, this.chips, 'volatileDecoy');

    this.spawnClone(pos, yaw, volatile);
    // Phantom 3pc: spawns a twin flank hologram!
    if (hasMakerTier(this.ctx, this.chips, 'nullform', 3)) {
      const right = new THREE.Vector3(-dir.z, 0, dir.x);
      this.spawnClone(pos.clone().addScaledVector(right, 3.0), yaw, volatile);
    }

    this.ctx.audio.play('ui_confirm', { unaffectedByTime: true });
    this.ctx.hud.callout?.(volatile ? 'VOLATILE DECOY DEPLOYED' : 'HOLOGRAM DECOY DEPLOYED');
    this.ctx.events.emit('decoy:deployed', { position: pos.clone(), duration: DECOY_DURATION, volatile });
    return true;
  }

  private spawnClone(pos: THREE.Vector3, yaw: number, volatile: boolean): void {
    const eye = pos.clone().add(new THREE.Vector3(0, 1.5, 0));
    const scene = this.ctx.render?.scene;
    const mesh = scene ? buildDecoyMesh(pos, yaw) : null;
    if (mesh && scene) scene.add(mesh);

    const clone: DecoyClone = {
      position: pos,
      eye,
      hp: DECOY_HP,
      remaining: DECOY_DURATION,
      volatile,
      mesh,
      quarryProxy: null as unknown as PlayerSystem,
    };
    // Built on the real player so getters (speed, grounded, crouched...) still answer; a spread copies only own fields.
    const proxy = Object.create(this.ctx.player) as PlayerSystem;
    Object.defineProperties(proxy, {
      position: { value: clone.position },
      eye: { value: clone.eye },
      velocity: { value: new THREE.Vector3() },
      alive: { get: () => clone.remaining > 0 && clone.hp > 0 },
      takeDamage: { value: (d?: PlayerDamage) => { clone.hp = Math.max(0, clone.hp - (d?.amount ?? 0)); } },
    });
    clone.quarryProxy = proxy;

    this.clones.push(clone);
  }

  update(dt: number): void {
    // Play-based recharge: dashing within 4 m of an enemy trims Decoy cooldown by 2 s.
    const dashing = Boolean(this.ctx.player.dashing);
    if (dashing) {
      if (!this.wasDashing) this.dashAwarded.clear();
      for (const e of this.ctx.enemies.alive) {
        if (!e.alive || this.dashAwarded.has(e.uid)) continue;
        if (e.position.distanceToSquared(this.ctx.player.position) <= 16) {
          this.dashAwarded.add(e.uid);
          this.chips.chargeChip('decoy', 2);
        }
      }
    }
    this.wasDashing = dashing;

    const tauntR2 = DECOY_TAUNT_RADIUS * DECOY_TAUNT_RADIUS;
    for (let i = this.clones.length - 1; i >= 0; i--) {
      const c = this.clones[i]!;
      c.remaining -= dt;
      if (c.mesh) c.mesh.rotation.y += dt * 0.4;

      if (c.remaining <= 0 || c.hp <= 0) {
        if (c.volatile) {
          this.ctx.combat.explode(c.eye.clone(), {
            radius: 6.0,
            damage: 180,
            team: 'player',
            source: 'volatile_decoy',
            kind: 'grenade',
            selfDamage: 0,
            scale: 1.15,
          });
        }
        // Release enemy quarries back to normal.
        for (const e of this.ctx.enemies.alive) {
          const qe = e as QuarryEnemy;
          if (qe.quarry === c.quarryProxy) qe.quarry = null;
        }
        if (c.mesh?.parent) c.mesh.parent.remove(c.mesh);
        this.clones.splice(i, 1);
        continue;
      }

      // Taunt enemies within 22 m to lock onto the hologram.
      for (const e of this.ctx.enemies.alive) {
        if (!e.alive) continue;
        if (e.position.distanceToSquared(c.position) <= tauntR2) {
          (e as QuarryEnemy).quarry = c.quarryProxy;
        }
      }
    }
  }

  /** Death or unfit: the holograms vanish quietly (no Volatile blast), enemies drop them as quarry, nothing stays in the scene. */
  drop(): void {
    if (this.clones.length === 0) return;
    for (const c of this.clones) {
      for (const e of this.ctx.enemies.alive) {
        const qe = e as QuarryEnemy;
        if (qe.quarry === c.quarryProxy) qe.quarry = null;
      }
      if (c.mesh?.parent) c.mesh.parent.remove(c.mesh);
    }
    this.clones.length = 0;
  }

  reset(): void {
    this.drop();
    this.dashAwarded.clear();
    this.wasDashing = false;
  }
}

// =================================================================================================
// 2. PHASE — 4 s invisibility; first shot out deals 3x damage
// =================================================================================================

export const PHASE_DURATION = CHIPS.phase.duration; // 4 s
export const PHASE_AMBUSH_MULT = 3.0;

export class PhaseChip {
  remaining = 0;
  private nullformBonusUsed = 0;
  private ambushArmed = false;

  constructor(private readonly ctx: Ctx, private readonly chips: Chips) {
    const self = this;
    chips.registerHandler('phase', {
      activate: () => this.activate(),
      get activeRemaining() { return self.remaining; },
      update: dt => this.update(dt),
      drop: () => this.drop(),
      reset: () => this.reset(),
    });

    // Firing a weapon consumes Phase cloak and applies the 3x ambush multiplier on that shot.
    ctx.events.on('weapon:fired', () => {
      if (this.remaining > 0) {
        this.remaining = 0;
        this.syncModifiers();
      } else if (this.ambushArmed) {
        this.ambushArmed = false;
        (this.ctx.weapons.modifiers as { nextShotMult?: number }).nextShotMult = undefined;
      }
    });

    // Ghost Loop synergy (Phase + Unseen): ambush kill trims Phase cooldown by 6 s.
    ctx.events.on('enemy:killed', () => {
      if (this.ambushArmed && hasSynergy(this.ctx, this.chips, 'ghostLoop')) {
        this.chips.chargeChip('phase', 6);
      }
      if (this.ambushArmed && this.remaining <= 0) {
        this.ambushArmed = false;
        (this.ctx.weapons.modifiers as { nextShotMult?: number }).nextShotMult = undefined;
      }
    });
  }

  get active(): boolean {
    return this.remaining > 0;
  }

  /** True while Phase is active or its ambush shot is resolving (Ghost Loop synergy). */
  get breaking(): boolean {
    return this.remaining > 0 || this.ambushArmed;
  }

  /** Extends active Phase cloak (or re-engages brief cloak on Unseen ambush kill). */
  extend(seconds: number): void {
    if (seconds <= 0) return;
    this.remaining += seconds;
    this.ambushArmed = true;
    this.syncModifiers();
  }

  activate(): boolean {
    if (!this.ctx.player.alive) return false;
    const bonus = hasMakerTier(this.ctx, this.chips, 'nullform', 2) ? 1.5 : 0;
    this.remaining = PHASE_DURATION + bonus;
    this.nullformBonusUsed = 0;
    this.ambushArmed = true;
    this.syncModifiers();
    this.ctx.audio.play('perk_slowmo', { unaffectedByTime: true });
    this.ctx.hud.callout?.('PHASE CLOAK · 3X AMBUSH ARMED');
    return true;
  }

  private syncModifiers(): void {
    const cloaked = this.remaining > 0;
    const mods = this.ctx.player.modifiers as unknown as { cloaked?: boolean };
    mods.cloaked = cloaked;
    const wmods = this.ctx.weapons.modifiers as { nextShotMult?: number };
    if (cloaked || this.ambushArmed) {
      wmods.nextShotMult = PHASE_AMBUSH_MULT;
    } else {
      wmods.nextShotMult = undefined;
    }
  }

  update(dt: number): void {
    if (this.remaining <= 0) return;
    // Nullform synergy (Phase + Cloak Weave): standing still pauses cloak drain up to +2 s.
    const standingStill = (this.ctx.player.speed ?? 0) < 0.35;
    if (standingStill && getFittedImplants(this.ctx).has('cloakWeave') && this.nullformBonusUsed < 2.0) {
      this.nullformBonusUsed += dt;
    } else {
      this.remaining = Math.max(0, this.remaining - dt);
    }
    if (this.remaining <= 0) {
      this.ambushArmed = false;
      this.syncModifiers();
    }
  }

  /** Death or unfit: the cloak and the armed ambush end. Cheap when idle, because unfit chips are dropped every frame. */
  drop(): void {
    if (this.remaining <= 0 && !this.ambushArmed) return;
    this.reset();
  }

  reset(): void {
    this.remaining = 0;
    this.nullformBonusUsed = 0;
    this.ambushArmed = false;
    this.syncModifiers();
  }
}

// =================================================================================================
// 3. BULWARK — deployable one-way energy shield wall (3.6 x 2.3 m, 600 HP)
// =================================================================================================

export const BULWARK_DURATION = CHIPS.bulwark.duration; // 12 s
export const BULWARK_HP = 600;
export const BULWARK_WIDTH = 3.6;
export const BULWARK_HEIGHT = 2.3;
export const BULWARK_MAX_WALLS = 1; // spec: one wall per player (each co-op player has their own chip)

export interface BulwarkWall {
  position: THREE.Vector3;
  normal: THREE.Vector3;
  right: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  remaining: number;
  mesh: THREE.Group | null;
}

function buildBulwarkMesh(at: THREE.Vector3, yaw: number): THREE.Group {
  const g = new THREE.Group();
  const paneMat = new THREE.MeshBasicMaterial({
    color: 0x44b8ff, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false,
  });
  const frameMat = new THREE.MeshBasicMaterial({ color: 0x8be2ff });
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(BULWARK_WIDTH, BULWARK_HEIGHT), paneMat);
  pane.position.y = BULWARK_HEIGHT * 0.5;
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(BULWARK_WIDTH + 0.12, 0.1, 0.12), frameMat);
  topBar.position.y = BULWARK_HEIGHT;
  const botBar = new THREE.Mesh(new THREE.BoxGeometry(BULWARK_WIDTH + 0.12, 0.14, 0.22), frameMat);
  botBar.position.y = 0.07;
  g.add(pane, topBar, botBar);
  g.position.copy(at);
  g.rotation.y = yaw;
  return g;
}

export class BulwarkChip {
  readonly walls: BulwarkWall[] = [];
  private readonly _to = new THREE.Vector3();

  constructor(private readonly ctx: Ctx, private readonly chips: Chips) {
    const self = this;
    chips.registerHandler('bulwark', {
      activate: () => this.activate(),
      get activeRemaining() { return self.walls.reduce((m, w) => Math.max(m, w.remaining), 0); },
      update: dt => this.update(dt),
      drop: () => this.reset(),
      reset: () => this.reset(),
    });
    // Player.takeDamage asks this before armour. Tests with a plain player object simply carry the property.
    (ctx.player as { shotBlocker?: ((d: PlayerDamage) => boolean) | null }).shotBlocker = d => this.blockShot(d);
  }

  /**
   * Player.takeDamage hook: an enemy bullet, pellet or blast whose line from its origin to the player's chest crosses a live
   * wall is absorbed into the wall's HP. The player's own weapons (self blasts) and sourceless damage pass.
   */
  private blockShot(d: PlayerDamage): boolean {
    if (this.walls.length === 0 || !d.from) return false;
    if (d.type !== 'bullet' && d.type !== 'pellet' && d.type !== 'explosive') return false;
    if (d.source in WEAPONS) return false;
    const p = this.ctx.player;
    this._to.set(p.position.x, p.position.y + 1.1, p.position.z);
    if (!this.interceptEnemyShot(d.from, this._to, d.amount)) return false;
    // Spec: -1.0 s of cooldown per 40 damage the wall takes.
    this.chips.chargeChip('bulwark', d.amount / 40);
    return true;
  }

  activate(): boolean {
    if (!this.ctx.player.alive) return false;
    const { player } = this.ctx;
    const fwd = player.forward.clone();
    fwd.y = 0;
    if (fwd.lengthSq() < 0.001) fwd.set(0, 0, -1);
    else fwd.normalize();

    const pos = player.position.clone().addScaledVector(fwd, 3.2);
    const yaw = Math.atan2(fwd.x, fwd.z);
    const right = new THREE.Vector3(fwd.z, 0, -fwd.x).normalize();
    const maxHp = Math.round(BULWARK_HP * (hasMakerTier(this.ctx, this.chips, 'rampart', 2) ? 1.25 : 1));

    // Enforce max 2 walls by retiring oldest.
    while (this.walls.length >= BULWARK_MAX_WALLS) {
      const old = this.walls.shift()!;
      if (old.mesh?.parent) old.mesh.parent.remove(old.mesh);
    }

    const scene = this.ctx.render?.scene;
    const mesh = scene ? buildBulwarkMesh(pos, yaw) : null;
    if (mesh && scene) scene.add(mesh);

    this.walls.push({ position: pos, normal: fwd, right, yaw, hp: maxHp, maxHp, remaining: BULWARK_DURATION, mesh });
    this.ctx.audio.play('ui_confirm', { unaffectedByTime: true });
    this.ctx.hud.callout?.(`BULWARK SHIELD · ${maxHp} HP`);
    this.ctx.events.emit('bulwark:deployed', { position: pos.clone(), yaw, hp: maxHp, duration: BULWARK_DURATION });
    return true;
  }

  /**
   * Tests whether an enemy shot travelling from `from` to `to` intersects an active one-way Bulwark shield.
   * Player shots pass freely; enemy shots hit the wall and deduct `damage` from its HP pool.
   */
  interceptEnemyShot(from: THREE.Vector3, to: THREE.Vector3, damage: number): boolean {
    const halfW = BULWARK_WIDTH * 0.5;
    for (const w of this.walls) {
      if (w.hp <= 0 || w.remaining <= 0) continue;
      const dFrom = (from.x - w.position.x) * w.normal.x + (from.y - w.position.y) * w.normal.y + (from.z - w.position.z) * w.normal.z;
      const dTo = (to.x - w.position.x) * w.normal.x + (to.y - w.position.y) * w.normal.y + (to.z - w.position.z) * w.normal.z;
      // Enemy must be on the far side (dFrom > 0) shooting across the plane (dTo <= 0).
      if (dFrom <= 0 || dTo > 0) continue;
      const t = dFrom / (dFrom - dTo);
      const hitX = from.x + (to.x - from.x) * t;
      const hitY = from.y + (to.y - from.y) * t;
      const hitZ = from.z + (to.z - from.z) * t;
      const localY = hitY - w.position.y;
      if (localY < 0 || localY > BULWARK_HEIGHT) continue;
      const relX = hitX - w.position.x;
      const relZ = hitZ - w.position.z;
      const lateral = relX * w.right.x + relZ * w.right.z;
      if (Math.abs(lateral) <= halfW) {
        w.hp = Math.max(0, w.hp - damage);
        return true;
      }
    }
    return false;
  }

  update(dt: number): void {
    for (let i = this.walls.length - 1; i >= 0; i--) {
      const w = this.walls[i]!;
      w.remaining -= dt;
      if (w.remaining <= 0 || w.hp <= 0) {
        if (w.mesh?.parent) w.mesh.parent.remove(w.mesh);
        this.walls.splice(i, 1);
      }
    }
  }

  reset(): void {
    for (const w of this.walls) {
      if (w.mesh?.parent) w.mesh.parent.remove(w.mesh);
    }
    this.walls.length = 0;
  }
}

// =================================================================================================
// 4. BLINK — 2-charge 16 m safe aim-ray teleport
// =================================================================================================

export const BLINK_RANGE = 16;
export const BLINK_RANGE_VECTOR = 19;

/** Warp Momentum (spec): +4 m/s along the exit heading on top of the kept velocity. */
export const BLINK_WARP_KICK = 4;

export class BlinkChip {
  constructor(private readonly ctx: Ctx, private readonly chips: Chips) {
    chips.registerHandler('blink', {
      activate: () => this.activate(),
      activeRemaining: 0,
    });
  }

  get range(): number {
    return hasMakerTier(this.ctx, this.chips, 'kinesis', 2) ? BLINK_RANGE_VECTOR : BLINK_RANGE;
  }

  activate(): boolean {
    if (!this.ctx.player.alive) return false;
    const { player, physics } = this.ctx;
    const from = player.position.clone();
    const eye = player.eye.clone();
    const dir = player.forward.clone().normalize();
    const maxDist = this.range;

    const wallHit = physics?.raycast?.(eye, dir, maxDist, CG.World);
    const travel = wallHit ? Math.max(0.5, wallHit.distance - 0.9) : maxDist;
    const dest = eye.clone().addScaledVector(dir, travel);
    // Offset from eye back down to feet height (~1.6 m), clamped above ground via downward probe.
    const eyeOffset = Math.max(0.8, eye.y - from.y);
    dest.y -= eyeOffset;
    const floorHit = physics?.raycast?.(dest.clone().add(new THREE.Vector3(0, 1.5, 0)), new THREE.Vector3(0, -1, 0), 3.0, CG.World);
    if (floorHit) dest.y = Math.max(dest.y, floorHit.point.y + 0.05);

    // Momentum and view pitch go through the jump (the spec's "preserves momentum").
    (player as { teleport(p: THREE.Vector3, yaw?: number, keepMotion?: boolean): void }).teleport(dest, undefined, true);
    this.ctx.audio.play('dash', { unaffectedByTime: true });
    this.ctx.events.emit('blink:warped', { from, to: dest.clone() });

    // Warp Momentum synergy (Blink + Momentum): brief speed burst after Blink.
    if (hasSynergy(this.ctx, this.chips, 'warpMomentum')) {
      const flat = Math.hypot(dir.x, dir.z);
      if (flat > 1e-4) {
        player.velocity.x += (dir.x / flat) * BLINK_WARP_KICK;
        player.velocity.z += (dir.z / flat) * BLINK_WARP_KICK;
      }
    }
    return true;
  }
}

// =================================================================================================
// 5. UPLINK — co-op Sonar & Tag share + 24 m +25% team chip charge pulse
// =================================================================================================

export const UPLINK_RADIUS = 24;
export const UPLINK_CHARGE_SHARE = 0.25;

export class UplinkChip {
  activeLeft = 0;

  constructor(
    private readonly ctx: Ctx,
    private readonly chips: Chips,
    private readonly sonar: Sonar,
    private readonly tag: TagChip,
  ) {
    const self = this;
    chips.registerHandler('uplink', {
      activate: () => this.activate(),
      get activeRemaining() { return self.activeLeft; },
      update: dt => this.update(dt),
      drop: () => this.reset(),
      reset: () => this.reset(),
    });
  }

  /** True whenever Uplink is fitted on the player's chip rack (passively shares Sonar & Tags to teammates). */
  get teamShareActive(): boolean {
    return this.chips.rack.fitted.includes('uplink') || this.activeLeft > 0;
  }

  activate(): boolean {
    if (!this.ctx.player.alive) return false;
    this.activeLeft = CHIPS.uplink.duration;
    // Restore 25% of every other fitted chip's cooldown + extend active Sonar/Tag windows.
    for (const id of this.chips.rack.fitted) {
      if (id === 'uplink') continue;
      if (id === 'sonar') this.sonar.trimCooldown(this.sonar.limit * UPLINK_CHARGE_SHARE);
      else this.chips.chargeChip(id, CHIPS[id].cooldown * UPLINK_CHARGE_SHARE);
    }
    if (this.tag.windowLeft > 0) this.tag.windowLeft += 4;
    if (this.sonar.live > 0) this.sonar.live += 3;

    this.ctx.audio.play('sonar_ping', { unaffectedByTime: true });
    this.ctx.render.sweep?.(this.ctx.player.eye, 0x44ffcc, 38, UPLINK_RADIUS);
    this.ctx.hud.callout?.('UPLINK PULSE · +25% TEAM BRAIN CHIP CHARGE');
    this.ctx.events.emit('uplink:pulse', {
      origin: this.ctx.player.position.clone(),
      radius: UPLINK_RADIUS,
      share: UPLINK_CHARGE_SHARE,
    });
    return true;
  }

  /** Co-op receive: applies a teammate's Uplink pulse if within 24 m. */
  receivePulse(origin: THREE.Vector3, radius: number, share: number): boolean {
    if (this.ctx.player.position.distanceTo(origin) > radius) return false;
    for (const id of this.chips.rack.fitted) {
      if (id === 'sonar') this.sonar.trimCooldown(this.sonar.limit * share);
      else this.chips.chargeChip(id, CHIPS[id].cooldown * share);
    }
    this.ctx.hud.callout?.('TEAM UPLINK · +25% BRAIN CHIP CHARGE');
    return true;
  }

  update(dt: number): void {
    if (this.activeLeft > 0) this.activeLeft = Math.max(0, this.activeLeft - dt);
  }

  reset(): void {
    this.activeLeft = 0;
  }
}
