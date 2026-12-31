/**
 * Hardware & Off-Label passive implant runtime (Implants v2 — Phase 4).
 *
 * Handles fitted passives, movement events and the costs of Off-Label gear.
 * Owned by `Progression` (`src/progression/index.ts`), synced whenever `loadout` changes, and stepped
 * once per frame with zero hot-path allocations.
 *
 * Modifiers that stack with Streak Implants (`damage`, `speed`, `damageTaken`, `invulnerable`) are
 * exposed via `modifiers` and combined in `PerkRunner.applyModifiers()` so one single place writes
 * `weapons.modifiers` and `player.modifiers`.
 */
import * as THREE from 'three';
import { CG, type Ctx, type DamageInfo, type RayHit } from '../core/contracts';
import type { DamageResult, EnemyInstance, KillEvent, WeaponId } from '../core/gameplay';
import { clamp, dampAngle, lerp } from '../core/math';
import { MOVE } from '../player/tuning';
import { WEAPONS } from '../weapons/data';
import { soldierOf } from '../enemies/outpost/soldier';
import { ALLY_SOURCE } from '../allies/data';
import type { Chips } from '../contracts/chips';
import { ASSIST_SOURCES } from './data';
import type { ImplantId, MakerId } from './implants';
import { activeMakerSets } from './synergies';
import { aboveFloor } from './callins/shared';
import type { Stims } from './stims';
import { bladeNotShot } from '../weapons/bayonet';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Glare Shutters: what is left of a flashbang's white-out (enemies/outpost/suppression.ts reads these off the player). Strength
 * times 0.4 and seconds times 0.5: a bang dead ahead at 3 m goes from 0.96 for 5.3 s to 0.38 for 1.2 s.
 */
export const GLARE_SHUTTERS = { strength: 0.4, seconds: 0.5 } as const;
const MELEE_SRC = /^(sword|greatsword|fists|knife|crowbar|shovel|baton|kick|stomp|slideTackle|legSweep|diveKick|sideKick|flyingKnee|kneeSolo|roundhouse|tornado|backKick|wallKick)/;
/** True for the player's own swings and kicks (what the Hydraulic Arm flings). */
export const isMeleeSource = (source: string): boolean => MELEE_SRC.test(source);

/** Passive multipliers contributed by fitted Hardware + Off-Label + Maker Sets, consumed by PerkRunner. */
export interface HardwareModifiers {
  damage: number;
  speed: number;
  damageTaken: number;
  invulnerable: boolean;
}

interface SeveredLimbNode {
  pos: THREE.Vector3;
  at: number;
  active: boolean;
}

interface HurledLimb {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  mesh: THREE.Mesh | null;
}

interface VoiceBoxRecruit {
  enemy: EnemyInstance;
  remaining: number;
  fireCd: number;
  /** Walking after the player (true) or planted and fighting (false). */
  following: boolean;
  /** Next time he looks for a man to shoot, and the one he found. */
  scanAt: number;
  target: EnemyInstance | null;
  /** His own movement and facing before he was enlisted. */
  was: { mode: string; face: string };
  tagOff: (() => void) | null;
  /** The man's own flags before he was enlisted, put back when he is done. */
  wasScripted: boolean;
  wasNonHostile: boolean;
}

type RecruitFlags = EnemyInstance & {
  scriptedNpc?: boolean;
  nonHostile?: boolean;
  mode?: string;
  face?: string;
  moveTarget?: THREE.Vector3;
};

const MAX_LIMB_NODES = 16;
const MAX_HURLED_LIMBS = 4;
const MAX_VOICEBOX_RECRUITS = 3;
const VOICEBOX_DURATION = 18;
const VOICEBOX_BASE_RANGE = 14;
const VOICEBOX_FIRE_INTERVAL = 0.65;
const VOICEBOX_DAMAGE = 24;
/** A recruit walks to the player when he is further than FAR, and plants again inside NEAR (metres, flat). */
const VOICEBOX_FAR = 8;
const VOICEBOX_NEAR = 5;
const VOICEBOX_SIGHT = 28;
/** He breaks off a fight to catch up when the player is this far. */
const VOICEBOX_CATCH_UP = 14;
const VOICEBOX_SCAN = 0.3;
const SLIDE_SPIKES_RADIUS = 1.35;
const SLIDE_SPIKES_CD = 0.6;
const BLAST_BOOTS_DASH_RADIUS = 1.8;
const BLAST_BOOTS_FALL_IMPACT = 10.5;
const SECOND_HEART_INVULN = 1.5;
const SECOND_HEART_HEAL = 60;
const SECOND_HEART_PULSE_RADIUS = 8;
const KINETIC_RATE = 1.25;
const KINETIC_RADIUS = 9;
const KINETIC_DAMAGE = 180;
const BLEEDER_DRAIN_PER_SEC = 4;
const BLEEDER_KILL_HEAL = 22;
const HYDRAULIC_FLING = 18;
const HYDRAULIC_GRAB_RANGE = 2.8;
const HYDRAULIC_THROW_SPEED = 34;
const HYDRAULIC_THROW_DAMAGE = 140;

type ExtendedPlayer = Ctx['player'] & {
  jumpJet?: boolean;
  armorCap?: number;
  armorAbsorb?: number;
  armorWear?: number;
  overhealCap?: number;
  knockbackScale?: number;
  dashDisabled?: boolean;
  bloodDashCost?: number;
  longDash?: boolean;
  wallRunHoldScale?: number;
  wallRunMaxScale?: number;
  wallRunSpeedScale?: number;
  jetFuelMax?: number;
  airControlScale?: number;
  noFallStagger?: boolean;
  dashRechargeScale?: number;
  keepMomentum?: boolean;
  stealthScale?: number;
  selfBlastDamageScale?: number;
  selfBlastPushScale?: number;
  reviveSpeedScale?: number;
  flashStrengthScale?: number;
  flashSecondsScale?: number;
  secondHeartHook?: (() => boolean) | null;
  crouched?: boolean;
  dashing?: boolean;
  sliding?: boolean;
  speed?: number;
  jetFuel?: number;
  dashCharges?: number;
  maxHealth?: number;
};

type ExtendedWeapons = Ctx['weapons'] & {
  adsZoom?: { holdScale: number; cooldownScale: number };
};

export class HardwareRuntime {
  private fitted: ReadonlySet<ImplantId> = new Set();
  private makers = new Map<MakerId, number>();

  /** Second Heart: once per wave/round. */
  secondHeartReady = true;
  private secondHeartInvulnT = 0;

  /** Kinetic Plating capacitor 0..100. */
  kineticCharge = 0;

  /** Cloak Weave timers & state. */
  cloakActive = false;
  private stillT = 0;
  private cloakBreakT = 0;
  private cloakBonusT = 0;
  private nextBountyAt = 0;
  private salvageKills = 0;

  /** Blast Boots dash knockdown per-dash hit memory. */
  private readonly dashHit = new Set<number>();
  private wasDashing = false;
  /** True from a `player:slam` until the `player:landed` of that same touchdown, so one landing blasts once. */
  private slamLanding = false;

  /** Slide Spikes per-enemy hit cooldown timestamp (`realElapsed`). */
  private readonly slideHitAt = new Map<number, number>();

  /** Hydraulic Arm loose limb ring + active hurled limb pool. */
  private readonly limbNodes: SeveredLimbNode[] = [];
  private limbHead = 0;
  private readonly hurled: HurledLimb[] = [];

  /** Voice Box commandeered surrendered enemies (max 3). */
  readonly recruits: VoiceBoxRecruit[] = [];

  /** Combined passive modifiers read by PerkRunner.applyModifiers(). */
  readonly modifiers: HardwareModifiers = { damage: 1, speed: 1, damageTaken: 1, invulnerable: false };

  // Scratch vectors (zero hot-path allocations)
  private readonly _v1 = new THREE.Vector3();
  private readonly _v2 = new THREE.Vector3();
  private readonly _v3 = new THREE.Vector3();
  private readonly _hit: RayHit = {
    point: new THREE.Vector3(),
    normal: new THREE.Vector3(),
    distance: 0,
    surface: 'concrete',
    collider: null,
  };

  constructor(private readonly ctx: Ctx, private readonly stims?: Stims) {
    for (let i = 0; i < MAX_LIMB_NODES; i++) {
      this.limbNodes.push({ pos: new THREE.Vector3(), at: -99, active: false });
    }
    for (let i = 0; i < MAX_HURLED_LIMBS; i++) {
      this.hurled.push({ active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, mesh: null });
    }
  }

  init(): void {
    const { events } = this.ctx;
    const p = this.ctx.player as ExtendedPlayer;
    p.secondHeartHook = () => this.trySecondHeart();

    events.on('player:landed', e => this.onLanded(e.impact));
    events.on('player:slam', e => this.onSlam(e.impact, e.position));
    events.on('player:dashed', () => {
      this.dashHit.clear();
      if (!p.alive || p.parked || !this.has('dashLoader')) return;
      const loaded = this.ctx.weapons.loadMagazine?.(0.4, !this.ctx.progression.isActive('switchback'));
      if (loaded) this.ctx.hud.feed(`DASH LOADER · +${loaded}`, '#ffdc58');
    });
    events.on('player:jumped', e => {
      if (!p.alive || p.parked) return;
      if (e.wall && this.has('magBoots') && p.dashCharges !== undefined) {
        p.dashCharges = Math.min(MOVE.dashCharges, p.dashCharges + 1);
      }
      if (!this.has('springHeels') || !(e.double || e.wall || e.slide)) return;
      p.velocity.y += e.slide ? 6 : 4;
      this.ctx.fx.ring(p.position, UP, '#65ffda', 2.5);
    });
    events.on('pickup:collected', () => {
      if (!p.alive || p.parked || !this.has('salvageCoil')) return;
      this.chips?.chargeAllFitted(0.1);
      if (this.ctx.progression.isActive('repoMan')) p.addArmor(8);
    });
    events.on('weapon:fired', e => this.onWeaponFired(e.weapon, e.dir, bladeNotShot(e)));
    events.on('player:damaged', e => this.onPlayerDamaged(e.amount));
    events.on('enemy:hit', e => this.onEnemyHit(e.enemy, e.damage, e.result));
    events.on('enemy:severed', e => this.onEnemySevered(e.enemy));
    events.on('enemy:killed', e => this.onEnemyKilled(e));
    events.on('wave:clear', () => { this.secondHeartReady = true; });
    // Voice Box enlists the prisoner the player questions (the tap of E). It never listens to E itself: that key is the
    // prisoner's (tap to question, hold to capture, outpost/prisoners.ts) and must work as it always has.
    events.on('prisoner:questioned', e => {
      if (!this.ctx.coop?.world?.notMine() && this.ctx.player.alive) this.tryCommandeerSurrendered(e.enemy);
    });
  }

  has(id: ImplantId): boolean {
    return this.fitted.has(id);
  }

  private get chips(): Chips | undefined {
    return (this.ctx.contracts as { chips?: Chips } | undefined)?.chips;
  }

  makerTier(maker: MakerId): 0 | 2 | 3 {
    const n = this.makers.get(maker) ?? 0;
    return n >= 3 ? 3 : n >= 2 ? 2 : 0;
  }

  /** Re-applies all static hardware properties onto Player, AdsZoom, and Stims whenever loadout or chips change. */
  sync(fitted: ReadonlySet<ImplantId>, fittedChips?: ReadonlySet<string>): void {
    this.fitted = fitted;
    if (!fitted.has('cloakWeave')) this.cloakBonusT = this.stillT = this.cloakBreakT = 0;
    if (!fitted.has('salvageCoil')) this.salvageKills = 0;
    if (!fitted.has('kineticPlating')) this.kineticCharge = 0;
    this.makers.clear();
    const safeChips = (fittedChips instanceof Set || Array.isArray(fittedChips))
      ? (fittedChips as Iterable<import('../contracts/chips').ChipId>)
      : [];
    const sets = activeMakerSets(fitted, safeChips);
    for (const s of sets) this.makers.set(s.maker.id, s.count);

    const p = this.ctx.player as ExtendedPlayer;
    const aether2 = this.makerTier('aetherlift') >= 2;
    const aether3 = this.makerTier('aetherlift') >= 3;
    const kiln3 = this.makerTier('kiln') >= 3;
    const rampart2 = this.makerTier('rampart') >= 2;
    const kinesis2 = this.makerTier('kinesis') >= 2;

    // 1. Jump Jet
    p.jumpJet = fitted.has('jumpJet');
    p.jetFuelMax = MOVE.jetFuel + (aether2 ? 0.75 : 0);
    if (typeof p.jetFuel === 'number' && p.jetFuel > p.jetFuelMax) p.jetFuel = p.jetFuelMax;

    // 2. Dermal Plating (+50 max armour, 78% absorb, 20% less wear) + Rampart 2pc (+30 max armour)
    p.armorCap = MOVE.maxArmor + (fitted.has('dermalPlating') ? 50 : 0) + (rampart2 ? 30 : 0);
    p.armorAbsorb = fitted.has('dermalPlating') ? 0.78 : MOVE.armorAbsorb;
    p.armorWear = fitted.has('dermalPlating') ? 0.8 : 1;
    if (p.armor > p.armorCap) p.armor = p.armorCap;

    // 3. Mag Boots (2.5x wall run hold & max, +20% wall run speed)
    p.wallRunHoldScale = fitted.has('magBoots') ? 2.5 : 1;
    p.wallRunMaxScale = fitted.has('magBoots') ? 2.5 : 1;
    p.wallRunSpeedScale = fitted.has('magBoots') ? 1.2 : 1;

    // 4. Surge Thruster (longDash) & Off-Label Heavy Frame (dashDisabled, 85% less knockback)
    const heavy = fitted.has('heavyFrame');
    p.dashDisabled = heavy;
    p.bloodDashCost = fitted.has('bloodDrive') ? 12 : 0;
    p.knockbackScale = heavy ? 0.15 : 1;
    p.longDash = fitted.has('longDash') && !heavy;

    // 5. Blast Boots & Blast Lining & Kiln 3pc self-blast rules
    p.selfBlastDamageScale = (fitted.has('blastBoots') || kiln3) ? 0 : (fitted.has('blastLining') ? 0.35 : 1);
    p.selfBlastPushScale = fitted.has('blastLining') ? 1.6 : 1;

    // 6. Steady Hand (AdsZoom breath 3.5s -> 7.0s, -25% cooldown)
    const weapons = this.ctx.weapons as ExtendedWeapons | undefined;
    if (weapons?.adsZoom) {
      weapons.adsZoom.holdScale = fitted.has('steadyHand') ? 2.0 : 1;
      weapons.adsZoom.cooldownScale = fitted.has('steadyHand') ? 0.75 : 1;
    }

    // 6b. Glare Shutters (flashbangs 60% weaker and half as long; each player's own screen judges their own eyes)
    const shutters = fitted.has('glareShutters');
    p.flashStrengthScale = shutters ? GLARE_SHUTTERS.strength : 1;
    p.flashSecondsScale = shutters ? GLARE_SHUTTERS.seconds : 1;

    // 7. Field Medic (co-op 3x revive speed + solo 0.5s stim & +20 armour)
    p.reviveSpeedScale = fitted.has('fieldMedic') ? 3 : 1;
    if (this.stims) {
      this.stims.speedScale = fitted.has('fieldMedic') ? 2 : 1;
      this.stims.bonusArmor = fitted.has('fieldMedic') ? 20 : 0;
    }

    // 8. Off-Label Glass Jaw (0.5x max HP, overheal capped at 100)
    const glass = fitted.has('glassJaw');
    const targetMax = glass ? Math.round(MOVE.maxHealth * 0.5) : MOVE.maxHealth;
    const enteringGlass = glass && p.maxHealth !== targetMax;
    p.maxHealth = targetMax;
    p.overhealCap = glass ? 100 : MOVE.overhealMax;
    if (enteringGlass && p.health > MOVE.maxHealth) p.health = targetMax + (p.health - MOVE.maxHealth);
    else if (enteringGlass && p.health > targetMax) p.health = targetMax;
    if (p.health > p.overhealCap) p.health = p.overhealCap;

    // 9. Maker set movement passives
    p.airControlScale = aether2 ? 1.25 : 1;
    p.noFallStagger = aether3;
    p.dashRechargeScale = kinesis2 ? 1.2 : 1;

    this.refreshModifiers();
  }

  /** Recomputes passive modifier multipliers read by PerkRunner.applyModifiers(). */
  refreshModifiers(): void {
    const p = this.ctx.player as ExtendedPlayer;
    let damage = 1;
    let speed = 1;
    let damageTaken = 1;

    if (this.fitted.has('glassJaw')) damage *= 2.0;
    if (this.fitted.has('bleeder')) speed *= 1.15;
    if (this.fitted.has('heavyFrame')) {
      speed *= 0.88;
      damageTaken *= 0.6;
    }
    if (this.makerTier('kinesis') >= 2) speed *= 1.12;
    if (this.makerTier('rampart') >= 3 && p.armor > 0) damageTaken *= 0.85;

    this.modifiers.damage = damage;
    this.modifiers.speed = speed;
    this.modifiers.damageTaken = damageTaken;
    this.modifiers.invulnerable = this.secondHeartInvulnT > 0;
  }

  // --- Per-frame update ------------------------------------------------------------------------

  update(dt: number, realDt: number): void {
    const p = this.ctx.player as ExtendedPlayer;
    const now = this.ctx.time.realElapsed;
    // A slam's `player:landed` comes in the same step as its `player:slam`; nothing older than a frame may suppress a landing.
    this.slamLanding = false;

    // Second Heart invulnerability timer
    if (this.secondHeartInvulnT > 0) {
      this.secondHeartInvulnT = Math.max(0, this.secondHeartInvulnT - realDt);
    }

    // Off-Label Bleeder: -4 HP/s drain down to 1 HP (pauses between waves)
    if (this.fitted.has('bleeder') && p.alive && !p.parked && this.ctx.waves?.phase !== 'intermission') {
      if (p.health > 1) {
        p.health = Math.max(1, p.health - BLEEDER_DRAIN_PER_SEC * realDt);
      }
    }

    // Cloak Weave + Phase stealth perception scale
    this.updateCloakWeave(realDt);

    // Blast Boots: one hit on each enemy per dash.
    const dashing = p.dashing === true;
    if (dashing && !this.wasDashing) this.dashHit.clear();
    this.wasDashing = dashing;
    if (dashing && this.fitted.has('blastBoots') && p.alive && !p.parked) {
      this.sweepDashKnockdown();
    }

    // Slide Spikes: sliding into enemies within 1.35 m deals 65..115 dmg + knockdown
    if (p.sliding === true && this.fitted.has('slideSpikes') && p.alive && !p.parked) {
      this.sweepSlideSpikes(now);
    }

    // Hydraulic Arm: grab & hurl nearby severed limbs on melee/interact + step hurled projectiles
    if (this.fitted.has('hydraulicArm') && p.alive && !p.parked) {
      // An execution target in focus takes the melee key (enemies/outpost/executions): the interact grab is untouched.
      const w = this.ctx.weapons;
      const meleePressed = this.ctx.input?.pressed?.('melee') === true;
      const meleeFree = meleePressed && !((w?.meleeHeld ?? -1) >= 0 || (w?.meleeHold?.offer() ?? false));
      const wantGrab = meleeFree || this.ctx.input?.pressed?.('interact');
      if (wantGrab) this.tryHurlNearbyLimb(now);
    }
    this.stepHurledLimbs(dt);

    // Voice Box: step active recruits (they are enlisted on questioning: the `prisoner:questioned` listener).
    this.stepVoiceBoxRecruits(dt);

    this.refreshModifiers();
  }

  // --- Second Heart ----------------------------------------------------------------------------

  /** Called by Player.takeDamage right before die(). Returns true if death was prevented. */
  trySecondHeart(): boolean {
    if (!this.fitted.has('secondHeart') || !this.secondHeartReady) return false;
    this.secondHeartReady = false;
    this.secondHeartInvulnT = SECOND_HEART_INVULN;
    const p = this.ctx.player as ExtendedPlayer;
    p.health = 1;
    p.heal(SECOND_HEART_HEAL);
    p.modifiers.invulnerable = true;
    this.modifiers.invulnerable = true;

    // 8 m radial knockback pulse staggering/knocking back nearby enemies
    const enemies = this.ctx.enemies?.alive;
    if (enemies) {
      for (const e of enemies) {
        if (!e.alive) continue;
        const dist = e.center.distanceTo(p.position);
        if (dist > SECOND_HEART_PULSE_RADIUS) continue;
        this._v1.subVectors(e.center, p.position);
        this._v1.y = 0.35;
        this._v1.normalize();
        this.applyKnockdown(e, this._v1, 22, 18, 'secondHeart');
      }
    }

    this.ctx.fx?.ring?.(p.position, UP, 0xff4060, SECOND_HEART_PULSE_RADIUS * 2);
    this.ctx.render?.post?.flash?.(0xff4060, 0.35, 0.55);
    this.ctx.camera?.addTrauma?.(0.65);
    this.ctx.audio?.play?.('perk_adrenaline');
    this.ctx.hud?.banner?.('SECOND HEART', 'DEFIBRILLATION SURGE · +60 HP', '#ff4060');
    return true;
  }

  // --- Blast Boots -----------------------------------------------------------------------------

  private onSlam(impact: number, position: THREE.Vector3): void {
    if (!this.fitted.has('blastBoots')) return;
    // If Skyfall is already detonating an even bigger slam blast, Blast Boots adds knockdown without double-stacking explosions.
    const t = clamp(impact / 14);
    const radius = lerp(6, 13, t) * (this.makerTier('kiln') >= 2 ? 1.2 : 1);
    const damage = lerp(95, 210, t);
    this.slamLanding = true;
    this.emitBlastBootsWave(position, radius, damage);
  }

  private onLanded(impact: number): void {
    // The slam already blasted for this touchdown (`player:slam` is emitted just before `player:landed`).
    if (this.slamLanding) { this.slamLanding = false; return; }
    if (!this.fitted.has('blastBoots')) return;
    const p = this.ctx.player as ExtendedPlayer;
    if (!p.alive || p.parked || impact < BLAST_BOOTS_FALL_IMPACT) return;
    const t = clamp((impact - BLAST_BOOTS_FALL_IMPACT) / 10);
    const radius = lerp(6, 11, t) * (this.makerTier('kiln') >= 2 ? 1.2 : 1);
    const damage = lerp(95, 175, t);
    this.emitBlastBootsWave(p.position, radius, damage);
  }

  private emitBlastBootsWave(position: THREE.Vector3, radius: number, damage: number): void {
    this.ctx.combat?.explode?.(aboveFloor(position), {
      radius,
      damage,
      kind: 'rocket',
      source: 'blastBoots',
      team: 'player',
      selfDamage: 0,
      playerPush: 0,
    });
    this.ctx.fx?.ring?.(position, UP, 0xff6b28, radius * 2);
  }

  private sweepDashKnockdown(): void {
    const p = this.ctx.player;
    const enemies = this.ctx.enemies?.alive;
    if (!enemies) return;
    for (const e of enemies) {
      if (!e.alive || this.dashHit.has(e.uid)) continue;
      if (e.center.distanceTo(p.position) > BLAST_BOOTS_DASH_RADIUS) continue;
      this.dashHit.add(e.uid);
      this._v1.subVectors(e.center, p.position);
      this._v1.y = 0.25;
      this._v1.normalize();
      this.applyKnockdown(e, this._v1, 14, 15, 'blastBoots_dash');
    }
  }

  // --- Recoil Thrusters & Cloak Weave fire break -----------------------------------------------

  /** `blade`: a bayonet's stab or charge, which breaks the cloak as any swing does but is no shot to recoil from. */
  private onWeaponFired(weapon: WeaponId, dir: THREE.Vector3, blade = false): void {
    if (this.fitted.has('cloakWeave')) {
      this.cloakBreakT = 1.5;
      this.cloakBonusT = 0;
      this.stillT = 0;
      this.cloakActive = false;
    }

    if (!this.fitted.has('recoilThrusters')) return;
    const p = this.ctx.player as ExtendedPlayer;
    if (!p.alive || p.parked || p.grounded) return;
    const def = WEAPONS[weapon];
    if (!def || blade || MELEE_SRC.test(weapon)) return;
    const pellets = def.pellets ?? 1;
    const impulse = clamp((def.damage * pellets) / 28, 2.5, 11.5);
    // Apply backwards recoil impulse directly along -dir
    p.velocity.addScaledVector(dir, -impulse);
  }

  /** A successful Unseen ambush can immediately re-cloak the wearer while moving. */
  extendCloak(seconds: number): void {
    if (!this.has('cloakWeave')) return;
    this.cloakBreakT = 0;
    this.cloakBonusT = seconds;
    this.cloakActive = true;
    (this.ctx.player as ExtendedPlayer).stealthScale = 0.15;
  }

  private updateCloakWeave(realDt: number): void {
    const p = this.ctx.player as ExtendedPlayer;
    // The Phase brain chip lives on the contract system (`ctx.contracts.phase`); one writer sets stealthScale for both.
    const phaseActive = (this.ctx.contracts as { phase?: { active?: boolean } } | undefined)?.phase?.active === true;
    if (phaseActive) {
      this.cloakActive = false;
      p.stealthScale = 0;
      return;
    }

    if (!this.fitted.has('cloakWeave')) {
      this.cloakActive = false;
      this.stillT = 0;
      p.stealthScale = 1;
      return;
    }

    if (this.cloakBonusT > 0) {
      this.cloakBonusT = Math.max(0, this.cloakBonusT - realDt);
      this.cloakActive = this.cloakBonusT > 0;
      p.stealthScale = this.cloakActive ? 0.15 : 1;
      return;
    }
    if (this.cloakBreakT > 0) {
      this.cloakBreakT = Math.max(0, this.cloakBreakT - realDt);
      this.cloakActive = false;
      this.stillT = 0;
      p.stealthScale = 1;
      return;
    }

    const speed = typeof p.speed === 'number' ? p.speed : Math.hypot(p.velocity.x, p.velocity.z);
    const holding = speed < 1.2 || p.crouched === true;
    const delay = this.makerTier('nullform') >= 2 ? 0.4 : 0.8;
    if (holding) {
      this.stillT += realDt;
      this.cloakActive = this.stillT >= delay;
    } else {
      this.stillT = 0;
      this.cloakActive = false;
    }
    p.stealthScale = this.cloakActive ? 0.15 : 1;
  }

  // --- Kinetic Plating -------------------------------------------------------------------------

  private onPlayerDamaged(amount: number): void {
    if (!this.fitted.has('kineticPlating') || amount <= 0) return;
    this.kineticCharge += amount * KINETIC_RATE;
    if (this.kineticCharge < 100) return;

    this.kineticCharge %= 100;
    const p = this.ctx.player;
    const radius = KINETIC_RADIUS * (this.makerTier('kiln') >= 2 ? 1.2 : 1);
    this.ctx.combat?.explode?.(aboveFloor(p.position), {
      radius,
      damage: KINETIC_DAMAGE,
      kind: 'rocket',
      source: 'kineticPlating',
      team: 'player',
      selfDamage: 0,
      playerPush: 0,
    });
    const enemies = this.ctx.enemies?.alive;
    if (enemies) {
      for (const e of enemies) {
        if (!e.alive || e.center.distanceTo(p.position) > radius) continue;
        this._v1.subVectors(e.center, p.position).normalize();
        this.applyKnockdown(e, this._v1, 16, 0, 'kineticPlating');
      }
    }
    this.ctx.fx?.ring?.(p.position, UP, 0xffe066, radius * 2);
    this.ctx.audio?.play?.('powerup_shock');
    this.ctx.hud?.feed?.('KINETIC DISCHARGE', '#ffe066');
  }

  // --- Slide Spikes ----------------------------------------------------------------------------

  private sweepSlideSpikes(now: number): void {
    const p = this.ctx.player as ExtendedPlayer;
    const enemies = this.ctx.enemies?.alive;
    if (!enemies) return;
    const speed = typeof p.speed === 'number' ? p.speed : Math.hypot(p.velocity.x, p.velocity.z);
    const dmg = lerp(65, 115, clamp((speed - 12) / 10));

    for (const e of enemies) {
      if (!e.alive) continue;
      const last = this.slideHitAt.get(e.uid);
      if (last !== undefined && now - last < SLIDE_SPIKES_CD) continue;
      const dx = e.position.x - p.position.x;
      const dz = e.position.z - p.position.z;
      const dy = Math.abs(e.position.y - p.position.y);
      if (dy > 1.8 || dx * dx + dz * dz > SLIDE_SPIKES_RADIUS * SLIDE_SPIKES_RADIUS) continue;
      this.slideHitAt.set(e.uid, now);
      p.refillMoves?.();
      this._v1.set(dx, 0.3, dz).normalize();
      this.applyKnockdown(e, this._v1, 14, dmg, 'slideSpikes');
      this.ctx.audio?.play?.('impact_flesh', { position: e.center, volume: 0.85 });
    }
    if (this.slideHitAt.size > 64) this.slideHitAt.clear();
  }

  // --- Hydraulic Arm (2.4x melee fling + severed limb grab/hurl) -------------------------------

  private onEnemyHit(enemy: EnemyInstance, damage: DamageInfo, result: DamageResult): void {
    if (this.has('bountyLens') && !result.killed && !result.killSoon && !result.blocked && !result.doomed && enemy.alive && !enemy.scriptedNpc && this.ctx.player.alive && !this.ctx.player.parked &&
        (damage.type === 'bullet' || damage.type === 'pellet') && damage.amount > 0 &&
        this.ctx.time.realElapsed >= this.nextBountyAt && !ASSIST_SOURCES.test(damage.source) &&
        !ALLY_SOURCE.test(damage.source) && !this.ctx.coop?.world?.notMine()) {
      const tag = this.chips?.tag;
      if (tag && !tag.isEnemyTagged(enemy.uid) && tag.tagEnemy(enemy)) {
        this.nextBountyAt = this.ctx.time.realElapsed + 4;
        this.ctx.hud.feed('BOUNTY LENS · TAGGED', '#ffca60');
      }
    }
    if (!this.fitted.has('hydraulicArm')) return;
    // Only the player's own swing or kick: not bleed ticks, hardware knockdowns, a hurled limb, an ally's blow or a teammate's.
    if (!MELEE_SRC.test(damage.source) || ALLY_SOURCE.test(damage.source)) return;
    if (this.ctx.coop?.world?.notMine()) return;
    // 2.4x the normal fling: +18 m/s along the strike. A living man goes down for real (the knockdown a blast gives him) and
    // gets up again; a corpse is sent flying by an impulse on its ragdoll.
    this._v1.copy(damage.dir);
    this._v1.y = Math.max(this._v1.y, 0.25);
    this._v1.normalize();
    if (enemy.alive) {
      this.ctx.enemies?.knockdown?.(enemy, this._v1, HYDRAULIC_FLING);
      return;
    }
    const gore = this.ctx.gore;
    const hit = gore?.raycastCorpses?.(this._v2.copy(enemy.center).addScaledVector(this._v1, -1.2), this._v1, 3);
    if (!hit) return;
    gore.damageCorpse(hit, {
      amount: 0,
      type: 'melee',
      point: hit.point.clone(),
      dir: this._v1.clone(),
      force: HYDRAULIC_FLING * 85,
      source: 'hydraulic_fling',
    });
  }

  private onEnemySevered(enemy: EnemyInstance): void {
    const node = this.limbNodes[this.limbHead]!;
    this.limbHead = (this.limbHead + 1) % MAX_LIMB_NODES;
    node.pos.copy(enemy.center);
    node.at = this.ctx.time.realElapsed;
    node.active = true;
  }

  /** Grabs a loose severed limb within reach and hurls it at 34 m/s for 140 blunt impact damage + knockdown. */
  tryHurlNearbyLimb(now = this.ctx.time.realElapsed): boolean {
    if (!this.fitted.has('hydraulicArm')) return false;
    const p = this.ctx.player;
    let best: SeveredLimbNode | null = null;
    let bestD2 = HYDRAULIC_GRAB_RANGE * HYDRAULIC_GRAB_RANGE;
    for (const node of this.limbNodes) {
      if (!node.active || now - node.at > 20) continue;
      const d2 = node.pos.distanceToSquared(p.position);
      if (d2 < bestD2) {
        bestD2 = d2;
        best = node;
      }
    }
    if (!best) return false;
    best.active = false;

    // Acquire a pooled projectile slot
    const slot = this.hurled.find(h => !h.active) ?? this.hurled[0]!;
    slot.active = true;
    slot.life = 2.0;
    slot.pos.copy(p.eye).addScaledVector(p.forward, 0.8);
    slot.vel.copy(p.forward).multiplyScalar(HYDRAULIC_THROW_SPEED);
    slot.vel.y += 1.8;

    if (!slot.mesh && this.ctx.render?.scene) {
      const geo = new THREE.CapsuleGeometry(0.08, 0.42, 4, 8);
      const mat = new THREE.MeshStandardMaterial({ color: 0x8b2b2b, roughness: 0.7 });
      slot.mesh = new THREE.Mesh(geo, mat);
      this.ctx.render.scene.add(slot.mesh);
    }
    if (slot.mesh) {
      slot.mesh.visible = true;
      slot.mesh.position.copy(slot.pos);
    }
    this.ctx.audio?.play?.('club_swing', { pitch: 0.85, volume: 0.9 });
    this.ctx.hud?.feed?.('HYDRAULIC FLING', '#ff7043');
    return true;
  }

  private stepHurledLimbs(dt: number): void {
    const enemies = this.ctx.enemies?.alive;
    for (const h of this.hurled) {
      if (!h.active) continue;
      h.life -= dt;
      if (h.life <= 0) {
        this.retireHurled(h);
        continue;
      }
      h.vel.y -= 14 * dt;
      this._v1.copy(h.vel).multiplyScalar(dt);
      const stepDist = this._v1.length();
      if (stepDist > 1e-4) {
        this._v2.copy(this._v1).divideScalar(stepDist);
        if (this.ctx.physics?.raycastInto?.(h.pos, this._v2, stepDist, CG.World, this._hit)) {
          this.ctx.fx?.bloodSpray?.(this._hit.point, this._hit.normal, 1.2);
          this.retireHurled(h);
          continue;
        }
      }
      h.pos.add(this._v1);
      if (h.mesh) {
        h.mesh.position.copy(h.pos);
        h.mesh.rotation.x += 12 * dt;
        h.mesh.rotation.z += 8 * dt;
      }
      if (enemies) {
        for (const e of enemies) {
          if (!e.alive) continue;
          if (e.center.distanceToSquared(h.pos) > 0.95 * 0.95) continue;
          this._v3.copy(h.vel).normalize();
          this.applyKnockdown(e, this._v3, 24, HYDRAULIC_THROW_DAMAGE, 'hydraulic_limb');
          this.ctx.fx?.bloodSpray?.(h.pos, this._v3, 1.8);
          this.ctx.audio?.play?.('impact_flesh', { position: h.pos, volume: 1 });
          this.retireHurled(h);
          break;
        }
      }
    }
  }

  private retireHurled(h: HurledLimb): void {
    h.active = false;
    if (h.mesh) h.mesh.visible = false;
  }

  // --- Voice Box (commandeer surrendered humans into allied fighters) --------------------------

  /**
   * Commandeers a surrendered human enemy into an allied fighter for 18 s (max 3): `who` (the one just questioned) when he is in
   * range, else the nearest. While enlisted his own AI is off and nothing hostile targets him (`scriptedNpc`, `nonHostile`), so
   * he never turns on the player; he fires on the others from here (`stepVoiceBoxRecruits`).
   */
  tryCommandeerSurrendered(who?: EnemyInstance): EnemyInstance | null {
    if (!this.fitted.has('voiceBox') || this.recruits.length >= MAX_VOICEBOX_RECRUITS) return null;
    const p = this.ctx.player;
    const enemies = this.ctx.enemies?.alive;
    if (!enemies) return null;
    const maxRange = VOICEBOX_BASE_RANGE * (this.makerTier('compliance') >= 2 ? 1.3 : 1);
    let best: EnemyInstance | null = null;
    let bestD = maxRange;

    for (const e of enemies) {
      if (!e.alive || this.recruits.some(r => r.enemy === e)) continue;
      if (who && e !== who) continue;
      const s = soldierOf(e);
      if (!s || (!s.surrendered && s.fate !== 'surrender')) continue;
      const d = e.position.distanceTo(p.position);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    if (!best) return null;

    const s = soldierOf(best);
    if (s) {
      s.surrendered = false;
      s.fate = 'none';
      s.morale = 100;
    }
    const flags = best as RecruitFlags;
    const wasScripted = flags.scriptedNpc === true;
    const wasNonHostile = flags.nonHostile === true;
    flags.scriptedNpc = true;
    flags.nonHostile = true;
    const tagOff = this.ctx.hud?.follow?.(best.center, 'COMMANDEERED', '#4dffb8') ?? null;
    this.recruits.push({ enemy: best, remaining: VOICEBOX_DURATION, fireCd: 0.35, following: false, scanAt: 0, target: null, was: { mode: flags.mode ?? 'flow', face: flags.face ?? 'move' }, tagOff, wasScripted, wasNonHostile });
    this.ctx.audio?.play?.('ui_confirm');
    this.ctx.hud?.feed?.('VOICE BOX · RECRUIT ENLISTED', '#4dffb8');
    return best;
  }

  private stepVoiceBoxRecruits(dt: number): void {
    if (this.recruits.length === 0) return;
    const enemies = this.ctx.enemies?.alive ?? [];
    for (let i = this.recruits.length - 1; i >= 0; i--) {
      const r = this.recruits[i]!;
      r.remaining -= dt;
      if (!r.enemy.alive || r.remaining <= 0) {
        r.tagOff?.();
        this.release(r);
        if (r.enemy.alive) {
          const s = soldierOf(r.enemy);
          if (s) s.fate = 'flee';
        }
        this.recruits.splice(i, 1);
        continue;
      }
      this.stepRecruit(r, enemies, dt);
    }
  }

  /**
   * One recruit's frame: walk after the player (the enemy flow field, so walls and ledges are the nav's) until he is inside
   * 5 m, then plant; a man he can see within 28 m is turned on and shot at, never the player. Far from the player (14 m) he
   * leaves the fight to catch up.
   */
  private stepRecruit(r: VoiceBoxRecruit, enemies: readonly EnemyInstance[], dt: number): void {
    const e = r.enemy as RecruitFlags;
    const p = this.ctx.player.position;
    const dx = p.x - e.position.x;
    const dz = p.z - e.position.z;
    const away = Math.hypot(dx, dz);
    const now = this.ctx.time.elapsed;

    if (now >= r.scanAt) {
      r.scanAt = now + VOICEBOX_SCAN;
      r.target = this.recruitTarget(r, enemies);
    }
    if (r.target && !r.target.alive) r.target = null;

    if (r.following ? away < VOICEBOX_NEAR : away > VOICEBOX_FAR) r.following = !r.following;
    // Fighting pins him only while the player is not far off.
    const fight = r.target !== null && away < VOICEBOX_CATCH_UP;
    const walk = r.following && (!fight || away > VOICEBOX_FAR + 2);

    if (walk) {
      e.mode = 'flow';
      e.face = 'move';
    } else {
      e.mode = 'point';
      e.face = 'lock';
      e.moveTarget?.copy(e.position);
      if (r.target) {
        const want = Math.atan2(r.target.center.x - e.position.x, r.target.center.z - e.position.z);
        e.yaw = dampAngle(e.yaw, want, 10, dt);
      } else e.yaw = dampAngle(e.yaw, Math.atan2(dx, dz), 4, dt);
    }

    r.fireCd -= dt;
    if (r.fireCd > 0 || !r.target || walk) return;
    // Square on to him before the first round.
    const want = Math.atan2(r.target.center.x - e.position.x, r.target.center.z - e.position.z);
    let off = want - e.yaw;
    off = Math.atan2(Math.sin(off), Math.cos(off));
    if (Math.abs(off) > 0.35) return;
    r.fireCd = VOICEBOX_FIRE_INTERVAL;
    const target = r.target;
    this._v1.subVectors(target.center, e.center).normalize();
    e.char.anim.play('shoot', 1.3);
    this.ctx.fx?.tracer?.(e.center, target.center, 'bullet');
    this.ctx.enemies?.applyDamage?.(target, {
      amount: VOICEBOX_DAMAGE,
      type: 'bullet',
      point: target.center.clone(),
      dir: this._v1.clone(),
      force: 45,
      source: 'ally_recruit',
    });
  }

  /** The nearest hostile man within 28 m that the recruit has a clear line to, or none. */
  private recruitTarget(r: VoiceBoxRecruit, enemies: readonly EnemyInstance[]): EnemyInstance | null {
    const from = r.enemy.center;
    const physics = this.ctx.physics;
    let best: EnemyInstance | null = null;
    let bestD = VOICEBOX_SIGHT;
    for (const other of enemies) {
      if (!other.alive || other === r.enemy || (other as RecruitFlags).nonHostile) continue;
      if (this.recruits.some(rec => rec.enemy === other)) continue;
      const d = other.center.distanceTo(from);
      if (d >= bestD) continue;
      if (physics) {
        this._v2.subVectors(other.center, from);
        const len = this._v2.length();
        if (len > 0.5 && physics.raycast(from, this._v2.divideScalar(len), len - 0.4, CG.World)) continue;
      }
      bestD = d;
      best = other;
    }
    return best;
  }

  /** A recruit's own flags back as they were before he was enlisted. */
  private release(r: VoiceBoxRecruit): void {
    const flags = r.enemy as RecruitFlags;
    flags.scriptedNpc = r.wasScripted;
    flags.nonHostile = r.wasNonHostile;
    flags.mode = r.was.mode;
    flags.face = r.was.face;
  }

  private onEnemyKilled(e: KillEvent): void {
    if (!this.ctx.player.alive || (!this.has('bleeder') && !this.has('steadyHand') && !this.has('salvageCoil'))) return;
    // Only the player's own kills heal: not an ally's or a recruit's, not a teammate's in co-op.
    if (ALLY_SOURCE.test(e.damage.source) || this.ctx.coop?.world?.notMine(e.enemy)) return;
    if (this.has('bleeder')) this.ctx.player.heal(BLEEDER_KILL_HEAL);
    // Procurement disables random kill drops, so the coil must be able to feed itself.
    if (this.has('salvageCoil') && !ASSIST_SOURCES.test(e.damage.source) && ++this.salvageKills >= 5) {
      this.salvageKills = 0;
      this.ctx.progression.spawnPickup('ammo', e.enemy.center);
    }
    const w = this.ctx.weapons;
    if (this.has('steadyHand') && e.headshot && (w.scoped || (w.aim ?? 0) >= 0.8) &&
        (e.damage.type === 'bullet' || e.damage.type === 'pellet') && !ASSIST_SOURCES.test(e.damage.source)) {
      w.loadMagazine?.(0.2, false);
    }
  }

  // --- Shared knockdown helper -----------------------------------------------------------------

  private applyKnockdown(enemy: EnemyInstance, dir: THREE.Vector3, pushSpeed: number, damage: number, source: string): void {
    if (damage > 0) {
      this.ctx.enemies?.applyDamage?.(enemy, {
        amount: damage,
        type: 'melee',
        point: enemy.center.clone(),
        dir: dir.clone(),
        force: pushSpeed * 12,
        source,
      });
    }
    if (!enemy.alive) return;
    this.ctx.enemies?.knockdown?.(enemy, dir, pushSpeed);
  }

  reset(): void {
    this.secondHeartReady = true;
    this.secondHeartInvulnT = 0;
    this.kineticCharge = 0;
    this.cloakActive = false;
    this.stillT = 0;
    this.cloakBreakT = 0;
    this.cloakBonusT = this.nextBountyAt = this.salvageKills = 0;
    this.dashHit.clear();
    this.wasDashing = false;
    this.slamLanding = false;
    this.slideHitAt.clear();
    for (const n of this.limbNodes) n.active = false;
    for (const h of this.hurled) this.retireHurled(h);
    for (const r of this.recruits) {
      r.tagOff?.();
      this.release(r);
    }
    this.recruits.length = 0;
    this.refreshModifiers();
  }
}
