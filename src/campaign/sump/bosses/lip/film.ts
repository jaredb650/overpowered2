/**
 * The Lip's film: two Juggernauts come at the player, TIAMAT drops out of orbit on one and tears him in half, and leaves the other.
 * This moves the actors. The camera's half is `lipDrop` in missions/rim.ts, and both run on the world's clock, so they keep step.
 *
 * Everything stands on a fixed mark from the first frame, so it plays the same wherever the fight had drifted to. `settle` leaves
 * the same scene behind however the film ended: run out, skipped on its first frame, or never shown because this is a retry.
 */
import * as THREE from 'three';
import type { Ctx, DamageInfo } from '../../../../core/contracts';
import type { Ally } from '../../../../allies/ally';
import { finishAttack } from '../../../../enemies/brain';
import type { Enemy } from '../../../../enemies/Enemy';
import type { EnemyManager } from '../../../../enemies/EnemyManager';
import { COVER_LINES, TRIGGERS } from '../../../../world/map/sumpRim/plan';
import { SUMP_SIGNALS, type SumpSignalName } from '../../ids';
import type { SumpTiamatSector } from '../../tiamatSector';
import { walkStaged, type LipBossRig } from './live';

const v = (x: number, z: number): THREE.Vector3 => new THREE.Vector3(x, 0, z);

/**
 * Where everyone stands. The doomed one walks `jugg` to `juggAt`, the Borer `borer` to `borerAt`. The cameras all look north, where
 * the moon and the floodlights are, so TIAMAT comes down out of that sky and lands behind his man, facing the lens.
 */
export const LIP = {
  player: v(9, 15),
  jugg: v(3.5, 1.6),
  juggAt: v(4, 5),
  borer: v(-6, -0.5),
  borerAt: v(-8, 3.5),
  landing: v(3.5, 1.5),
  /** In front of the moon, as the camera under him sees it. */
  sky: new THREE.Vector3(-55, 86, -96),
  watch: v(7, 0.5),
} as const;

/** Seconds into the film; the shots in rim.ts are cut to them. From `watch` on it waits for his last line to end, however long that is. */
export const LIP_CUES = { line: 1.75, fall: 1.9, impact: 4.35, grab: 5.45, hoist: 5.65, rip: 6.75, torn: 7.9, roar: 7.9, turn: 9.4, beckon: 10.2, watch: 12.7 } as const;

/** The Borer sizes the player up for this long once he has his fight back. */
const GRACE = 2.6;
/** The halves leave each other at this share of the usual speed, so the shot can hold them both. */
const PULL = 0.2;
/** Before the film neither Juggernaut goes under this share of his health. */
const FLOOR = 0.7;

/** Husks round the two of them. The first eight are close enough to be thrown by the landing. */
const ESCORT: readonly THREE.Vector3[] = [
  v(8, -0.5), v(9.5, 1), v(-0.5, 3.5), v(0, 0), v(6.5, -1), v(1, -1), v(-2, 1), v(-1.5, 5),
  v(-10, -1), v(-13, 1), v(-15, 4), v(-11.5, 6), v(-4, -1.2), v(12, 0), v(14, 3), v(-17, 0),
];

export interface LipFilmStage {
  sector(): SumpTiamatSector | null;
  borer(): { enemy: Enemy; rig: LipBossRig } | null;
  squad(): readonly Ally[];
  signal(name: SumpSignalName): void;
  /** Somebody's voice is on the radio. */
  speaking(): boolean;
}

export class LipFilm {
  private readonly guarded: Enemy[] = [];
  private readonly pools = new Map<Enemy, Map<unknown, number>>();
  private readonly goals = new Map<Enemy, THREE.Vector3>();
  private jugg: Enemy | null = null;
  private awake = false;
  private away = false;
  private spoke = false;
  private clock = -1;
  private dust = 0;
  private lamps: number[] = [];
  private mortal: (() => void) | null = null;
  /** Seconds since the tear, while it still pours. */
  private pouring = -1;

  constructor(private readonly ctx: Ctx, private readonly stage: LipFilmStage) {}

  get running(): boolean {
    return this.clock >= 0;
  }

  private get manager(): EnemyManager {
    return this.ctx.enemies as EnemyManager;
  }

  /** A Juggernaut has come up before the film. He waits for the player, and he does not die before it. */
  guard(e: Enemy): void {
    this.guarded.push(e);
    this.pools.set(e, new Map(e.limbHp));
    e.damageFilter = d => this.mayHurt(e, d);
    if (!this.awake) this.hold(e);
  }

  /** Small rounds count, down to a floor. Whatever could take a limb or finish him waits for the duel. */
  private mayHurt(e: Enemy, d: DamageInfo): boolean {
    if (d.source === 'ally_tiamat_rip') return true;
    if (this.awake && !this.running && !d.source.startsWith('ally')) this.stage.signal(SUMP_SIGNALS.lipHit);
    const pools = e.limbHp as Map<unknown, number>;
    for (const [region, hp] of this.pools.get(e) ?? []) if (pools.has(region)) pools.set(region, hp);
    return !this.running && (d.type === 'bullet' || d.type === 'pellet') && d.amount * (d.severMult ?? 1) < e.maxHealth * 0.03
      && !d.slicePlaneNormal && e.health > e.maxHealth * FLOOR;
  }

  private hold(e: Enemy): void {
    if (e.attack) finishAttack(e, this.manager.w, true);
    e.nonHostile = true;
    const borer = this.stage.borer();
    if (borer?.enemy === e) borer.rig.stage(null);
    else {
      e.scriptedNpc = true;
      e.mode = 'hold';
      e.velocity.setScalar(0);
    }
  }

  private free(e: Enemy, seconds: number): void {
    e.nonHostile = e.scriptedNpc = false;
    e.pace = 1;
    e.thinkAt = this.manager.w.now + seconds;
    const borer = this.stage.borer();
    if (borer?.enemy === e) borer.rig.resume(seconds);
  }

  /** Under a cut: on this mark, facing that way, with nothing left of whatever he was doing. */
  private put(e: Enemy, at: THREE.Vector3, face: THREE.Vector3): void {
    if (e.physical) {
      this.ctx.gore.giveBack?.(e.char);
      e.physical = false;
      e.bodyStrength = 1;
    }
    const ground = this.ctx.world.nav.groundHeight(at.x, at.y + 2, at.z);
    e.position.set(at.x, Number.isFinite(ground) ? ground : at.y, at.z);
    e.groundY = e.position.y;
    e.groundSampleAt.set(at.x, at.z);
    e.velocity.setScalar(0);
    e.push.setScalar(0);
    e.airborne = e.ballistic = false;
    e.stagger = 0;
    e.yaw = Math.atan2(face.x - at.x, face.z - at.z);
    e.char.root.position.copy(e.position);
    e.char.root.rotation.set(0, e.yaw, 0);
  }

  /** The film's first frame. */
  start(): void {
    const sector = this.stage.sector();
    if (!sector) return;
    const borer = this.stage.borer();
    this.clock = 0;
    this.awake = true;
    this.jugg = this.guarded.find(e => e.alive && e !== borer?.enemy) ?? this.manager.spawn('juggernaut', LIP.jugg);
    if (this.jugg && !this.guarded.includes(this.jugg)) this.guard(this.jugg);
    this.goals.clear();
    let extra = 0;
    for (const e of this.manager.alive) {
      if (!e.alive || e.downed) continue;
      this.hold(e);
      if (e === borer?.enemy) {
        this.put(e, LIP.borer, LIP.borerAt);
        borer.rig.stage(LIP.borerAt);
      } else if (e === this.jugg) {
        this.put(e, LIP.jugg, LIP.juggAt);
        this.goals.set(e, LIP.juggAt);
      } else {
        const at = ESCORT[extra] ?? v(-20 - (extra - ESCORT.length) % 8, 2 + 3 * Math.floor((extra - ESCORT.length) / 8));
        extra++;
        this.put(e, at, LIP.player);
        this.goals.set(e, at.clone().add(v(0.3, 2.2)));
      }
    }
    const { slots } = COVER_LINES.lip;
    this.stage.squad().forEach((man, i) => {
      if (man.state !== 'up') return;
      const at = slots[i % slots.length]!;
      man.inTransit = true;
      man.body.velocity.setScalar(0);
      man.body.position.fromArray(at);
      man.body.yaw = Math.PI;
    });
    this.mute(sector);
  }

  update(dt: number): void {
    if (!this.running) {
      if (!this.awake && this.guarded.length > 0 && this.playerIn()) this.wake();
      return;
    }
    const sector = this.stage.sector()!;
    const { jugg } = this;
    const before = this.clock;
    this.clock += dt;
    const at = (cue: number): boolean => before < cue && this.clock >= cue;

    for (const e of this.manager.alive) {
      // Still climbing out of the adit when the film began.
      if (!e.scriptedNpc && e !== this.stage.borer()?.enemy) this.hold(e);
      const goal = this.goals.get(e);
      if (!goal || e.carried) continue;
      // A husk the landing threw has to come down before he can stand still.
      if (e.airborne) e.mode = 'point';
      else walkStaged(e, this.clock < LIP_CUES.impact ? goal : e.position);
    }

    if (at(LIP_CUES.line)) this.stage.signal(SUMP_SIGNALS.lipDrop);
    if (at(LIP_CUES.fall)) sector.dropFromOrbit(LIP.sky, LIP.landing, LIP_CUES.impact - LIP_CUES.fall, jugg);
    if (at(LIP_CUES.impact - 0.1)) this.dust = this.ctx.fx?.beginImpactCapture?.() ?? 0;
    if (at(LIP_CUES.hoist)) this.light();
    if (at(LIP_CUES.torn)) this.dark();
    if (at(LIP_CUES.grab) && jugg?.alive) sector.tiamat.triggerJuggernautRip(jugg, true, undefined, PULL);
    this.pour(sector, dt);
    if (at(LIP_CUES.rip)) this.stage.signal(SUMP_SIGNALS.tiamatRipDone);
    if (at(LIP_CUES.roar)) sector.tiamat.triggerTaunt('taunt_chestbeat', true);
    if (at(LIP_CUES.turn)) sector.face(LIP.player);
    if (at(LIP_CUES.beckon)) sector.tiamat.triggerTaunt('taunt_beckon', true);
    // A frame behind the voice, so he never leaves before the camera has.
    if (this.clock >= LIP_CUES.watch && !this.away && !this.spoke) {
      this.away = true;
      this.stepBack(sector);
    }
    this.spoke = this.stage.speaking();
  }

  /** In the zone that starts the fight: both have been in front of the player since the cut. */
  private playerIn(): boolean {
    const p = this.ctx.player.position;
    const { min, max } = TRIGGERS.lipEnter;
    return p.x >= min[0] && p.x <= max[0] && p.z >= min[2] && p.z <= max[2];
  }

  private wake(): void {
    this.awake = true;
    this.save();
    for (const e of this.guarded) {
      this.free(e, 0);
      e.char.anim.play('roar');
    }
  }

  /** A hit that would kill the player between here and the film opens the film. Asked before a Second Heart, which it does not spend. */
  private save(): void {
    const player = this.ctx.player as Ctx['player'] & { secondHeartHook?: (() => boolean) | null };
    const before = player.secondHeartHook;
    player.secondHeartHook = () => {
      this.stage.signal(SUMP_SIGNALS.lipSaved);
      return true;
    };
    this.mortal = () => { player.secondHeartHook = before; };
  }

  /** Under the cut to the hoist: what hangs in the air from the landing goes, and the two of them are lit. */
  private light(): void {
    this.sweep();
    const add = (x: number, y: number, z: number, color: number, intensity: number): void => {
      const id = this.ctx.render?.lights?.addFixture?.({ position: new THREE.Vector3(x, y, z), color, intensity, radius: 18 });
      if (id !== undefined) this.lamps.push(id);
    };
    add(0.5, 5, 7, 0xffe2c4, 480);
    add(10, 6, 2.5, 0xbfd6ff, 320);
  }

  /** What was in him comes down between the halves for a moment after they part. */
  private pour(sector: SumpTiamatSector, dt: number): void {
    const { fx } = this.ctx;
    if (!this.jugg || this.jugg.alive || !fx || this.pouring > 0.6) return;
    const before = this.pouring;
    this.pouring = Math.max(0, before) + dt;
    const waist = sector.tiamat.position.clone().add(new THREE.Vector3(0, 4.3, 0.5));
    if (before < 0) {
      fx.gibBurst(waist, new THREE.Vector3(0, 1, 0), 260);
      fx.bloodMist(waist, 2.4);
      fx.bloodSpray?.(waist, new THREE.Vector3(0, -1, 0), 1, true);
    }
    if (Math.floor(before / 0.06) !== Math.floor(this.pouring / 0.06)) {
      const side = Math.floor(this.pouring / 0.06) % 2 ? 0.35 : -0.35;
      fx.bloodJet(waist, new THREE.Vector3(side, -0.9, 0.3).normalize(), 4);
    }
  }

  private sweep(): void {
    if (!this.dust) return;
    this.ctx.fx.endImpactCapture?.(this.dust);
    this.ctx.fx.despawnImpactCapture?.(this.dust);
    this.dust = 0;
  }

  private dark(): void {
    for (const id of this.lamps) this.ctx.render.lights.removeFixture?.(id);
    this.lamps.length = 0;
  }

  /** To his spot at the edge of it, out of shot. */
  private stepBack(sector: SumpTiamatSector): void {
    sector.startWatchStandoff(LIP.watch, LIP.borerAt);
    sector.tiamat.position.copy(LIP.watch);
    sector.tiamat.yaw = Math.atan2(LIP.borerAt.x - LIP.watch.x, LIP.borerAt.z - LIP.watch.z);
  }

  /** The duel, as the film leaves it. Safe to ask for again, and with no film before it. */
  settle(): void {
    const sector = this.stage.sector();
    const borer = this.stage.borer();
    const { jugg, manager } = this;
    if (sector) {
      this.mute(sector);
      if (jugg?.alive) {
        // Skipped before the tear: it still happened.
        this.put(jugg, LIP.juggAt, LIP.player);
        manager.applyDamage(jugg, {
          amount: 99999, type: 'crush', source: 'ally_tiamat_rip', point: jugg.position.clone().setY(1.6), dir: v(1, 0), force: 900, region: 'abdomen', ripPull: PULL,
        } as DamageInfo);
      }
      // Caught in the air or half way through the tear, he starts clean.
      if (this.running && !this.away) sector.tiamat.dismiss(true);
      this.stepBack(sector);
      delete (sector.tiamat.radio as { talking?: unknown }).talking;
    }
    for (const e of this.guarded) {
      e.damageFilter = null;
      if (e !== jugg && e.alive && this.running) this.put(e, LIP.borerAt, LIP.player);
    }
    for (const e of manager.alive) if (e.scriptedNpc || e === borer?.enemy) this.free(e, GRACE);
    for (const man of this.stage.squad()) man.inTransit = false;
    // Watching all of it gives him time to heal. A skip must not leave him worse off.
    this.ctx.player.heal(this.ctx.player.maxHealth);
    this.forget();
    this.awake = true;
  }

  /** A new run emptied the map: nobody here is anybody any more. */
  clear(): void {
    this.unmute();
    this.forget();
  }

  private forget(): void {
    this.sweep();
    this.dark();
    this.mortal?.();
    this.mortal = null;
    this.guarded.length = 0;
    this.pools.clear();
    this.goals.clear();
    this.jugg = null;
    this.awake = this.away = this.spoke = false;
    this.clock = this.pouring = -1;
  }

  /**
   * He only says the mission's recorded lines, in the film and while he watches the duel (his own barks would claim the one he has
   * just given away), and in the film his jaw moves with them.
   */
  private mute(sector: SumpTiamatSector): void {
    const radio = sector.tiamat.radio as { bark?: unknown };
    radio.bark = () => null;
    Object.defineProperty(radio, 'talking', { configurable: true, get: () => this.stage.speaking() });
  }

  /** The duel is over, or this run is: he may say what he likes. */
  unmute(): void {
    const radio = this.stage.sector()?.tiamat.radio as { bark?: unknown; talking?: unknown } | undefined;
    if (!radio) return;
    delete radio.bark;
    delete radio.talking;
  }
}
