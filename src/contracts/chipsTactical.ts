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
import { SONAR } from './data';
import { activeMakerSets, activeSynergies, type SynergyId } from '../progression/synergies';
import { CHIPS, type Chips } from './chips';
import { DecoyRegistry, ShieldRegistry, type DecoyTarget, type ShotShield } from '../core/targets';
import { isGuest } from '../core/coop';
import type { Sonar } from './sonar';
import type { TagChip } from './tag';
import { ALLY_SOURCE } from '../allies/data';
import { bladeNotShot } from '../weapons/bayonet';

declare module '../core/contracts' {
  interface GameEvents {
    /** Emitted when Uplink fires its 24 m +25% chip-recharge pulse (co-op shares to teammates). */
    'uplink:pulse': { origin: THREE.Vector3; radius: number; share: number };
    /** Emitted when a Decoy hologram is deployed (co-op renders cosmetic hologram). */
    'decoy:deployed': { position: THREE.Vector3; duration: number; volatile: boolean; yaw?: number; twin?: THREE.Vector3 };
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

export const DECOY_DURATION = CHIPS.decoy.duration; // from the chip table (chips.ts)
export const DECOY_HP = 180;
export const DECOY_TAUNT_RADIUS = 22;

export interface DecoyClone {
  position: THREE.Vector3;
  eye: THREE.Vector3;
  hp: number;
  remaining: number;
  volatile: boolean;
  /** The way it faces (what a co-op screen draws it with). */
  yaw?: number;
  mesh: THREE.Group | null;
  /** The stand-in enemies hold as their player (`quarry`, `w.ctx.player`): its `takeDamage` lands on this hologram. */
  quarryProxy: PlayerSystem;
  /** Who cast it: null is the local player; a co-op host passes the guest's id or slot. */
  owner: string | number | null;
  /** What the shared decoy registry (`ctx.decoys`, core/targets.ts) holds for it. */
  target: DecoyTarget;
}

/** Where a hologram is placed by something other than the local player's own cast (a co-op host running a guest's). */
export interface DecoySpawnOptions {
  owner?: string | number | null;
  hp?: number;
  duration?: number;
}

interface QuarryEnemy extends EnemyInstance {
  quarry?: PlayerSystem | null;
}

const UP = new THREE.Vector3(0, 1, 0);

export function buildDecoyMesh(at: THREE.Vector3, yaw: number): THREE.Group {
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
    ctx.decoys ??= new DecoyRegistry();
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

    // Phantom 3pc: spawns a twin flank hologram!
    const twin = hasMakerTier(this.ctx, this.chips, 'nullform', 3)
      ? pos.clone().addScaledVector(new THREE.Vector3(-dir.z, 0, dir.x), 3.0)
      : null;
    // A co-op guest asks the host for it (net/world/implants.ts): the real hologram stands in the host's world and every
    // screen draws it from there. Nothing is spawned here, so nothing on this screen can disagree with the host.
    if (!isGuest(this.ctx)) {
      this.spawnClone(pos, yaw, volatile);
      if (twin) this.spawnClone(twin, yaw, volatile);
    }

    this.ctx.audio.play('ui_confirm', { unaffectedByTime: true });
    this.ctx.hud.callout?.(volatile ? 'VOLATILE DECOY DEPLOYED' : 'HOLOGRAM DECOY DEPLOYED');
    this.ctx.events.emit('decoy:deployed', { position: pos.clone(), duration: DECOY_DURATION, volatile, yaw, ...(twin ? { twin } : {}) });
    return true;
  }

  /**
   * Co-op host: a guest's decoy, run for real. Their older holograms go (quietly, no blast); one cast is at most two (the
   * Phantom twin), each at the chip's own HP and no longer than its own time.
   */
  applyRemote(owner: string | number, pos: THREE.Vector3, yaw: number, volatile: boolean, twin: THREE.Vector3 | null = null, duration = DECOY_DURATION): void {
    this.releaseOwned(owner);
    const opts: DecoySpawnOptions = { owner, hp: DECOY_HP, duration: Math.min(DECOY_DURATION, Math.max(1, duration)) };
    this.spawnAt(pos, yaw, volatile, opts);
    if (twin) this.spawnAt(twin, yaw, volatile, opts);
  }

  private releaseOwned(owner: string | number): void {
    for (let i = this.clones.length - 1; i >= 0; i--) {
      if (this.clones[i]!.owner !== owner) continue;
      this.release(this.clones[i]!);
      this.clones.splice(i, 1);
    }
  }

  /**
   * Stands a hologram at `pos` facing `yaw`. Every cast goes through here, and so does a co-op host that runs a guest's
   * decoy on the host (pass `opts.owner`): it joins `ctx.decoys`, so every enemy within the taunt radius takes it for the
   * player, aims and shoots at it, and goes back to the real player when its HP or time runs out.
   */
  spawnAt(pos: THREE.Vector3, yaw: number, volatile: boolean, opts: DecoySpawnOptions = {}): DecoyClone {
    const ctx = this.ctx;
    const eye = pos.clone().add(new THREE.Vector3(0, 1.5, 0));
    const scene = ctx.render?.scene;
    const mesh = scene ? buildDecoyMesh(pos, yaw) : null;
    if (mesh && scene) scene.add(mesh);
    const owner = opts.owner ?? null;
    const forward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));

    const clone = {
      position: pos,
      eye,
      hp: opts.hp ?? DECOY_HP,
      remaining: opts.duration ?? DECOY_DURATION,
      volatile,
      yaw,
      mesh,
      owner,
    } as DecoyClone;
    // Built on the real player so getters (heading, state...) still answer; a spread copies only own fields. What an enemy
    // does to "the player" (hurt, push, launch...) must land on the hologram or on nothing, never on the real body.
    const proxy = Object.create(ctx.player) as PlayerSystem;
    const noop = (): void => {};
    Object.defineProperties(proxy, {
      position: { value: clone.position },
      eye: { value: clone.eye },
      velocity: { value: new THREE.Vector3() },
      forward: { value: forward },
      alive: { get: () => clone.remaining > 0 && clone.hp > 0 },
      grounded: { value: true },
      sliding: { value: false },
      wallRunning: { value: false },
      dashing: { value: false },
      crouched: { value: false },
      slamming: { value: false },
      mantling: { value: false },
      vaulting: { value: false },
      parked: { value: false },
      speed: { value: 0 },
      state: { value: 'ground' },
      interceptor: { value: null, writable: true },
      takeDamage: { value: (d?: PlayerDamage) => clone.target.hurt(d?.amount ?? 0, d?.from) },
      push: { value: noop },
      launch: { value: noop },
      heal: { value: noop },
      addArmor: { value: noop },
      teleport: { value: noop },
      park: { value: noop },
      unpark: { value: noop },
      carry: { value: noop },
    });
    clone.quarryProxy = proxy;
    clone.target = {
      position: clone.position,
      eye: clone.eye,
      radius: DECOY_TAUNT_RADIUS,
      owner,
      proxy,
      get alive() { return clone.remaining > 0 && clone.hp > 0; },
      hurt: (amount, from) => {
        if (clone.hp <= 0 || amount <= 0) return;
        clone.hp = Math.max(0, clone.hp - amount);
        ctx.fx?.sparks?.(clone.eye, from ? this.away.subVectors(from, clone.eye).normalize() : UP, 3, 0x80f6ff);
      },
    };
    ctx.decoys!.add(clone.target);
    this.clones.push(clone);
    return clone;
  }

  private spawnClone(pos: THREE.Vector3, yaw: number, volatile: boolean): void {
    this.spawnAt(pos, yaw, volatile);
  }

  private readonly away = new THREE.Vector3();

  private release(c: DecoyClone): void {
    this.ctx.decoys?.remove(c.target);
    // Enemies that held it as quarry let it go.
    for (const e of this.ctx.enemies.alive) {
      const qe = e as QuarryEnemy;
      if (qe.quarry === c.quarryProxy) qe.quarry = null;
    }
    if (c.mesh?.parent) c.mesh.parent.remove(c.mesh);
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
    this.step(dt, false);
  }

  /** A guest's holograms (made by `applyRemote`) run whether or not this player has the chip fitted. */
  stepRemote(dt: number): void {
    this.step(dt, true);
  }

  private step(dt: number, remote: boolean): void {
    for (let i = this.clones.length - 1; i >= 0; i--) {
      const c = this.clones[i]!;
      if ((c.owner !== null) !== remote) continue;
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
        this.release(c);
        this.clones.splice(i, 1);
        continue;
      }
      // Enemies within DECOY_TAUNT_RADIUS take it for the player: EnemyManager asks `ctx.decoys` for each one every frame.
    }
  }

  /** Death or unfit: the holograms vanish quietly (no Volatile blast), enemies drop them as quarry, nothing stays in the scene. */
  drop(): void {
    // Only this player's own: a guest's hologram is theirs and the host's world's (`reset` clears every one).
    for (let i = this.clones.length - 1; i >= 0; i--) {
      if (this.clones[i]!.owner !== null) continue;
      this.release(this.clones[i]!);
      this.clones.splice(i, 1);
    }
  }

  reset(): void {
    for (const c of this.clones) this.release(c);
    this.clones.length = 0;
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
    // A bayonet's stab or charge is no shot (weapons/bayonet.ts): it neither breaks the cloak nor spends the ambush round.
    ctx.events.on('weapon:fired', f => {
      if (bladeNotShot(f)) return;
      if (this.remaining > 0) {
        this.remaining = 0;
        this.syncModifiers();
      } else if (this.ambushArmed) {
        this.ambushArmed = false;
        (this.ctx.weapons.modifiers as { nextShotMult?: number }).nextShotMult = undefined;
      }
    });

    // Ghost Loop synergy (Phase + Unseen): ambush kill trims Phase cooldown by 6 s.
    ctx.events.on('enemy:killed', kill => {
      if (!this.ambushArmed || ALLY_SOURCE.test(kill.damage?.source) || this.ctx.coop?.world?.notMine(kill.enemy)) return;
      kill.phaseAmbush = true;
      if (hasSynergy(this.ctx, this.chips, 'ghostLoop')) {
        this.chips.chargeChip('phase', 6);
      }
      if (this.remaining <= 0) {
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
  /** Who set it: null is the local player; a co-op host passes the guest's id or slot. Each owner has at most BULWARK_MAX_WALLS. */
  owner: string | number | null;
}

export function buildBulwarkMesh(at: THREE.Vector3, yaw: number): THREE.Group {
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

export class BulwarkChip implements ShotShield {
  readonly walls: BulwarkWall[] = [];
  private readonly _to = new THREE.Vector3();

  constructor(private readonly ctx: Ctx, private readonly chips: Chips) {
    const self = this;
    // Enemy bullets, rockets, shells and grenades in flight ask `ctx.shields` before they fly on (Projectiles, Combat.enemyRay).
    ctx.shields ??= new ShieldRegistry();
    ctx.shields.add(this);
    chips.registerHandler('bulwark', {
      activate: () => this.activate(),
      get activeRemaining() { return self.walls.reduce((m, w) => Math.max(m, w.remaining), 0); },
      update: dt => this.update(dt),
      drop: () => this.dropLocal(),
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
    const maxHp = Math.round(BULWARK_HP * (hasMakerTier(this.ctx, this.chips, 'rampart', 2) ? 1.25 : 1));
    // A co-op guest asks the host for the wall (net/world/implants.ts); it stands in the host's world, where enemy fire is decided.
    if (!isGuest(this.ctx)) this.placeAt(pos, yaw, maxHp, BULWARK_DURATION, null);
    this.ctx.audio.play('ui_confirm', { unaffectedByTime: true });
    this.ctx.hud.callout?.(`BULWARK SHIELD · ${maxHp} HP`);
    this.ctx.events.emit('bulwark:deployed', { position: pos.clone(), yaw, hp: maxHp, duration: BULWARK_DURATION });
    return true;
  }

  /**
   * Stands a wall with its face turned along `yaw` (the way the caster looked; enemies in front of it are stopped). Every
   * cast goes through here, and so does a co-op host that runs a guest's wall: pass that guest as `owner`. An owner keeps one
   * wall; placing another retires the first.
   */
  placeAt(pos: THREE.Vector3, yaw: number, hp: number, duration: number, owner: string | number | null = null): BulwarkWall {
    const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const right = new THREE.Vector3(fwd.z, 0, -fwd.x).normalize();
    // Retire the owner's oldest wall(s).
    for (let i = this.walls.length - 1, mine = 0; i >= 0; i--) {
      if (this.walls[i]!.owner !== owner) continue;
      if (++mine >= BULWARK_MAX_WALLS) {
        const old = this.walls.splice(i, 1)[0]!;
        if (old.mesh?.parent) old.mesh.parent.remove(old.mesh);
      }
    }
    const scene = this.ctx.render?.scene;
    const mesh = scene ? buildBulwarkMesh(pos, yaw) : null;
    if (mesh && scene) scene.add(mesh);
    const wall: BulwarkWall = { position: pos.clone(), normal: fwd, right, yaw, hp, maxHp: hp, remaining: duration, mesh, owner };
    this.walls.push(wall);
    return wall;
  }

  /** Co-op host: a guest's wall, run for real, its HP and time held to what the chip can give (Rampart 2pc's +25% is the most). */
  applyRemote(owner: string | number, pos: THREE.Vector3, yaw: number, hp: number, duration: number): BulwarkWall {
    return this.placeAt(pos, yaw, Math.min(Math.round(BULWARK_HP * 1.25), Math.max(1, hp)), Math.min(BULWARK_DURATION, Math.max(1, duration)), owner);
  }

  /**
   * Tests whether an enemy shot travelling from `from` to `to` intersects an active one-way Bulwark shield.
   * Player shots pass freely; enemy shots hit the wall and deduct `damage` from its HP pool.
   */
  interceptEnemyShot(from: THREE.Vector3, to: THREE.Vector3, damage: number, out?: THREE.Vector3): boolean {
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
        // Just in front of the face, so a blast set off here is still on the enemy's side of the wall.
        out?.set(hitX, hitY, hitZ).addScaledVector(w.normal, 0.12);
        return true;
      }
    }
    return false;
  }

  /**
   * ShotShield: an enemy projectile or ray along `from` -> `to` that crosses a live wall from its front stops there, the wall
   * loses `damage`, sparks fly and the chip's cooldown shortens the same way it does for a hit on the player.
   */
  clip(from: THREE.Vector3, to: THREE.Vector3, damage: number, out: THREE.Vector3): boolean {
    if (this.walls.length === 0 || !this.interceptEnemyShot(from, to, damage, out)) return false;
    this.chips.chargeChip('bulwark', damage / 40);
    const fx = this.ctx.fx;
    if (fx?.sparks) fx.sparks(out, this._spark.copy(this.walls[0]!.normal), 6, 0x8be2ff);
    return true;
  }
  private readonly _spark = new THREE.Vector3();

  update(dt: number): void {
    this.step(dt, false);
  }

  /** A guest's walls run whether or not this player has the chip fitted. */
  stepRemote(dt: number): void {
    this.step(dt, true);
  }

  private step(dt: number, remote: boolean): void {
    for (let i = this.walls.length - 1; i >= 0; i--) {
      const w = this.walls[i]!;
      if ((w.owner !== null) !== remote) continue;
      w.remaining -= dt;
      if (w.remaining <= 0 || w.hp <= 0) {
        if (w.mesh?.parent) w.mesh.parent.remove(w.mesh);
        this.walls.splice(i, 1);
      }
    }
  }

  /** Unfit or death: this player's own walls go; a guest's are theirs. */
  private dropLocal(): void {
    for (let i = this.walls.length - 1; i >= 0; i--) {
      const w = this.walls[i]!;
      if (w.owner !== null) continue;
      if (w.mesh?.parent) w.mesh.parent.remove(w.mesh);
      this.walls.splice(i, 1);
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

/** Concordat Relay 2pc (implants-v2 section 5): Sonar goes 35% farther and cools 2 s sooner. It allocates, so callers throttle it. */
export function applyConcordatSonar(ctx: Ctx, chips: Chips, sonar: Sonar): void {
  const on = hasMakerTier(ctx, chips, 'concordat', 2);
  sonar.rangeScale = on ? SONAR.concordatRange : 1;
  sonar.cooldownCut = on ? SONAR.concordatCut : 0;
}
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

  /** Pulse reach: 24 m, +35% with the Concordat Relay 2pc. */
  get radius(): number {
    return UPLINK_RADIUS * (hasMakerTier(this.ctx, this.chips, 'concordat', 2) ? SONAR.concordatRange : 1);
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
    const radius = this.radius;
    this.ctx.render.sweep?.(this.ctx.player.eye, 0x44ffcc, 38, radius);
    this.ctx.hud.callout?.('UPLINK PULSE · +25% TEAM BRAIN CHIP CHARGE');
    this.ctx.events.emit('uplink:pulse', {
      origin: this.ctx.player.position.clone(),
      radius,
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
