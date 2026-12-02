/**
 * Sonar ping, the issued brain chip on key T (DESIGN 14.5, chips.ts, docs/proposals/implants-v2.md). The left hand taps the
 * helmet, and on contact a ring goes out and every enemy shows through walls as it is reached. It costs nothing, so its whole
 * job is that no round is ever held up by a lost straggler.
 *
 * Implants v2 upgrade — Dead-or-Alive readout:
 *   - Standing / active hostiles:   CYAN  (SONAR.enemyColor)
 *   - Downed / ragdolled / rising:  RED   (SONAR_ALIVE_DOWN_COLOR) — still alive and getting back up!
 *   - Dead corpses (ring of 32):    GREY  (SONAR_DEAD_COLOR) — confirmed KIA
 *
 * Runs on the player's clock: it is the player's own kit, so SLOWMO does not stretch it and a hit-stop does.
 */
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import type { EnemyInstance, SonarState } from '../core/gameplay';
import { SONAR } from './data';

const _size = new THREE.Vector3();

/** Alive but ragdolled / downed / rising: unmistakable crimson red so active ragdolls read alive at a glance. */
export const SONAR_ALIVE_DOWN_COLOR = 0xff2838;
/** Confirmed dead ragdoll corpses: muted slate grey so piles of bodies stop looking alive. */
export const SONAR_DEAD_COLOR = 0x707a88;
/** Maximum dead corpse meshes tracked for the grey dead-body Sonar bucket. */
export const SONAR_CORPSE_CAP = 32;

export interface CorpseEntry {
  mesh: THREE.Object3D;
  pos: THREE.Vector3;
}

interface DownedAwareEnemy extends EnemyInstance {
  downed?: boolean;
  rising?: number;
}

export function isEnemyDowned(ctx: Ctx, e: EnemyInstance): boolean {
  const d = e as DownedAwareEnemy;
  if (d.downed || (d.rising !== undefined && d.rising > 0)) return true;
  const gore = ctx.gore as unknown as {
    downed?: (char: EnemyInstance['char']) => { standing?: boolean; led?: boolean; floored?: boolean } | null | undefined;
  } | undefined;
  const body = gore?.downed?.(e.char);
  if (!body) return false;
  // Active-ragdoll walking/carried enemies keep a gore.downed entry with standing/led = true while upright.
  if (body.standing || body.led) return false;
  return true;
}

export function sonarCooldown(remaining: number): number {
  return remaining <= SONAR.lastEnemies ? SONAR.lastCooldown : SONAR.cooldown;
}

export class Sonar implements SonarState {
  live = 0;
  limit: number = SONAR.cooldown;
  /** Cooldown scale multiplier (e.g. 0.75 with Vernier 2pc). */
  cooldownScale = 1;
  /** Concordat Relay 2pc: the ring goes this much farther (1.35) and lasts this much longer. Set by `applyConcordatSonar`. */
  rangeScale = 1;
  /** Concordat Relay 2pc: seconds off the cooldown (2). */
  cooldownCut = 0;
  /** Seconds since the key last started a ping. */
  private since = Infinity;
  /** Seconds left of the hand reaching the helmet. */
  private lead = 0;
  /** Metres per second of this ping's ring. */
  private speed = 1;
  private readonly origin = new THREE.Vector3();
  private readonly litStanding: THREE.Object3D[] = [];
  private readonly litDowned: THREE.Object3D[] = [];
  private readonly litDead: THREE.Object3D[] = [];
  private readonly aliveMeshes = new Set<THREE.Object3D>();
  /** Ring buffer of recently killed enemy meshes for the GREY dead-body readout. */
  private readonly corpses: CorpseEntry[] = [];
  private corpseHead = 0;

  constructor(private readonly ctx: Ctx) {
    ctx.events.on('enemy:killed', ({ enemy }) => {
      this.recordCorpse(enemy);
    });
  }

  private recordCorpse(enemy: EnemyInstance | undefined): void {
    const mesh = enemy?.char?.mesh;
    if (!mesh) return;
    // Deduplicate if the character mesh was already in the ring.
    for (const c of this.corpses) {
      if (c.mesh === mesh) {
        c.pos.copy(enemy.position);
        return;
      }
    }
    if (this.corpses.length < SONAR_CORPSE_CAP) {
      this.corpses.push({ mesh, pos: enemy.position.clone() });
    } else {
      const slot = this.corpses[this.corpseHead]!;
      slot.mesh = mesh;
      slot.pos.copy(enemy.position);
      this.corpseHead = (this.corpseHead + 1) % SONAR_CORPSE_CAP;
    }
  }

  get wait(): number {
    return Math.max(0, this.limit * this.cooldownScale - this.since);
  }

  /** Recently killed corpse meshes tracked for the GREY dead-body readout (shared with Thermal). */
  readCorpses(): readonly CorpseEntry[] {
    return this.corpses;
  }

  /** Play-based recharge / Uplink pulse: trims Sonar cooldown by `seconds`. True if there was any cooldown to trim. */
  trimCooldown(seconds: number): boolean {
    if (seconds <= 0 || this.wait <= 0) return false;
    this.since += seconds;
    return true;
  }

  /** `press`: T worked the Sonar chip this frame (chips.ts reads the key). */
  update(press = false): void {
    const { enemies, time } = this.ctx;
    const dt = time.playerDt;
    this.since += dt;
    this.limit = Math.max(SONAR.minCooldown, sonarCooldown(enemies.remaining) - this.cooldownCut);
    if (press) this.press();
    if (this.lead > 0) {
      this.lead -= dt;
      if (this.lead <= 0) this.ping();
    }
    if (this.live > 0) {
      this.live -= dt;
      this.reveal();
    }
  }

  private press(): void {
    const { audio, events, player } = this.ctx;
    if (!player.alive) return;
    if (this.wait > 0) {
      audio.play('ui_error');
      return;
    }
    this.since = 0;
    this.lead = SONAR.tapLead;
    events.emit('sonar:tap', {});
  }

  /** A co-op teammate's ping (net/world.ts): the same ring and reveal from where they stood. This player's cooldown is untouched. */
  share(origin: THREE.Vector3): void {
    this.ping(origin);
  }

  /** `from` is a teammate's ping, which is theirs: it is not sent on again. */
  private ping(from?: THREE.Vector3): void {
    const { audio, events, player, render, world } = this.ctx;
    this.origin.copy(from ?? player.eye);
    this.live = SONAR.reveal;
    world.bounds.getSize(_size);
    const reach = Math.hypot(_size.x, _size.z) * SONAR.sweepShare * this.rangeScale;
    this.speed = reach / SONAR.sweepSeconds;
    audio.play('sonar_ping', { unaffectedByTime: true });
    render.sweep(this.origin, SONAR.ringColor, this.speed, reach);
    if (!from) events.emit('sonar:ping', { origin: this.origin });
  }

  private reveal(): void {
    const { enemies, render } = this.ctx;
    const reached = (SONAR.reveal - this.live) * this.speed;
    const reach2 = reached * reached;
    const { litStanding, litDowned, litDead, aliveMeshes } = this;
    litStanding.length = 0;
    litDowned.length = 0;
    litDead.length = 0;
    aliveMeshes.clear();

    for (const e of enemies.alive) {
      aliveMeshes.add(e.char.mesh);
      if (e.position.distanceToSquared(this.origin) > reach2) continue;
      if (isEnemyDowned(this.ctx, e)) litDowned.push(e.char.mesh);
      else litStanding.push(e.char.mesh);
    }

    for (const c of this.corpses) {
      if (aliveMeshes.has(c.mesh)) continue;
      if (!c.mesh.visible) continue;
      // Keep meshes still attached to a scene graph (tests may use standalone Object3Ds with parent === null only if unmounted;
      // in Three.js real meshes have parent !== null while in scene, so skip only if explicitly detached after mounting).
      if (c.pos.distanceToSquared(this.origin) > reach2) continue;
      litDead.push(c.mesh);
    }

    const fade = Math.min(1, this.live / SONAR.fade);
    if (litStanding.length > 0 || (litDowned.length === 0 && litDead.length === 0)) {
      render.highlight(litStanding, SONAR.enemyColor, fade);
    }
    if (litDowned.length > 0) {
      // Visible fill ensures even un-occluded ragdolled enemies on the floor pulse unmistakably RED.
      render.highlight(litDowned, SONAR_ALIVE_DOWN_COLOR, fade, 0.28);
    }
    if (litDead.length > 0) {
      render.highlight(litDead, SONAR_DEAD_COLOR, fade * 0.65, 0.14);
    }
  }

  reset(): void {
    this.since = Infinity;
    this.lead = 0;
    this.live = 0;
    this.corpses.length = 0;
    this.corpseHead = 0;
  }
}
