/**
 * Implants v2 — Phase 5 runtime:
 *   - Combat windows and Mk I / Mk II / Mk III scaling
 *   - Runtime bonuses for Galactic Council Maker Sets and cross-item synergies
 *   - Live HUD trigger progress pills (e.g. "BUTCHER 3/4", "DEADEYE 2/3", rearm countdown)
 *
 * Kept modular beside progression/index.ts so core ladder code stays crisp and easy to verify.
 */
import * as THREE from 'three';
import type { Ctx, DamageInfo } from '../core/contracts';
import { isExecutionSource, type DamageResult, type EnemyInstance, type KillEvent, type PerkId, type StreakProgress } from '../core/gameplay';
import type { ChipId, Chips } from '../contracts/chips';
import { isMeleeSource, type HardwareRuntime } from './hardware';
import { WEAPONS } from '../weapons/data';
import { soldierOf } from '../enemies/outpost/soldier';
import { FEAR } from '../enemies/outpost/morale';
import { MOVE } from '../player/tuning';
import { clamp, invLerp } from '../core/math';
import { TimeWindow } from './counters';
import { EFFECTS, OVERDRIVE_MIN_SPEED, WINDOWS, CHAIN_REACTION_KILLS, type EffectId } from './data';
import {
  IMPLANTS, IMPLANTS_ON, isStreakImplant, tierEffectScale,
  type ImplantId, type Loadout, type MakerId, type StreakImplantId, type StreakTier,
} from './implants';
import { activeMakerSets, hasSynergy } from './synergies';
import type { PerkRunner } from './perks';
import { bladeNotShot } from '../weapons/bayonet';

const ABATTOIR_STREAKS: readonly PerkId[] = ['bloodthirst', 'butcher', 'frenzy'];
/** Seconds an armed Deadeye round stays pierce-ready after it leaves the gun (a flying bullet needs a moment to hit). */
const DEADEYE_SHOT_LIFE = 0.25;

export interface StreakModifiers {
  damage: number;
  fireRate: number;
  speed: number;
  blastRadius: number;
  meleeSpeed: number;
  meleeDamage: number;
  blastDamage: number;
}

interface ChipsAccess {
  rack?: { fitted?: ReadonlySet<ChipId> | readonly ChipId[] };
  chargeChip?(id: ChipId, seconds: number, meterShare?: number): void;
  chargeAllFitted?(fraction: number): void;
  tag?: Chips['tag'];
  scramble?: Chips['scramble'];
  phase?: Chips['phase'];
}

function brutalKill(e: KillEvent): boolean {
  return e.gibbed || e.sliced || e.severedCount > 0 || e.damage.type === 'slash' || isExecutionSource(e.damage.source);
}

interface DamageEntry {
  at: number;
  amount: number;
}

const _fwd = new THREE.Vector3();
const _toEnemy = new THREE.Vector3();
const _rayStart = new THREE.Vector3();
const _rayEnd = new THREE.Vector3();
const _dir = new THREE.Vector3();

function safeChips(ctx: Ctx): ChipsAccess | null {
  const raw = (ctx.contracts as { chips?: unknown } | undefined)?.chips;
  if (!raw || typeof raw !== 'object') return null;
  // Guard against Proxy stubs in unit tests where `rack.fitted` is a callable Proxy rather than Set/Array.
  const c = raw as ChipsAccess;
  const f = c.rack?.fitted;
  if (f !== undefined && !(f instanceof Set) && !Array.isArray(f)) return null;
  return c;
}

/** Copies the fitted brain chips into `out` (no new array), and returns it. */
function fillFittedChips(chips: ChipsAccess | null, out: ChipId[]): ChipId[] {
  out.length = 0;
  const f = chips?.rack?.fitted;
  if (f) for (const id of f) out.push(id);
  return out;
}

/** How many brain chips are fitted, read without building anything. */
function fittedChipCount(chips: ChipsAccess | null): number {
  const f = chips?.rack?.fitted;
  if (!f) return 0;
  return "size" in f ? f.size : f.length;
}

/** A HUD pill that fits the streak implants in the game, reused so reading progress builds nothing. */
const PROGRESS_POOL_CAP = 40;

export class StreaksV2Runtime {
  /** Frame-updated modifier contribution read by PerkRunner.applyModifiers(). */
  readonly modifiers: StreakModifiers = {
    damage: 1,
    fireRate: 1,
    speed: 1,
    blastRadius: 1,
    meleeSpeed: 1,
    meleeDamage: 1,
    blastDamage: 1,
  };

  /** Sliding trigger windows for the new v2 Streak Implants. */
  readonly windows = {
    diveBomber: new TimeWindow(5),
    frenzy: new TimeWindow(8),
    demolitions: new TimeWindow(8),
    reputation: new TimeWindow(6),
    momentum: new TimeWindow(7),
    coldFront: new TimeWindow(5),
    repoMan: new TimeWindow(6),
    switchback: new TimeWindow(6, 1),
    liveWire: new TimeWindow(7),
    /** Co-op: 3 team kills within 5 s. */
    squadLeader: new TimeWindow(5),
    /** Solo: 3 kills within 4 s. */
    squadLeaderSolo: new TimeWindow(4),
  };

  /** Consecutive headshots without a non-headshot enemy hit in between (for Deadeye). */
  deadeyeChain = 0;
  private lastWeapon = '';
  private lastDash = -Infinity;
  /** Recent incoming damage stamps within 4 s (for Rampage). */
  private readonly damageTakenWindow: DamageEntry[] = [];
  /** Whether a Nullform 3pc ambush bonus shot is currently armed. */
  private nullformAmbushArmed = false;
  /** Guard against recursive bonus damage hits (Deadeye pierce / Maker bonus hits). */
  private applyingBonusHit = false;
  /** Active Maker tier cache (0 | 2 | 3), updated when loadout or chips change. */
  private readonly makerTiers = new Map<MakerId, 2 | 3>();
  private readonly cachedChips: ChipId[] = [];
  /** The Maker tiers are stale: the loadout or the brain chip rack changed (or was never read). */
  private makersDirty = true;
  private cachedChipCount = -1;
  private cachedFittedSize = -1;
  /** Pooled HUD progress rows. */
  private readonly progressPool: StreakProgress[] = [];
  /** `weapon:fired` comes before the shot's ray: the realElapsed an armed Deadeye round left the gun, or -1. */
  private deadeyeShotAt = -1;
  /** The Deadeye multiplier on `weapons.modifiers.nextShotMult` is ours (so it is taken back if the effect ends unfired). */
  private deadeyeOwnsMult = 0;
  private tryGrantFn!: (id: EffectId, now: number) => boolean;

  constructor(
    private readonly ctx: Ctx,
    private readonly loadout: Loadout,
    private readonly perks: PerkRunner,
    private readonly hardware: HardwareRuntime,
  ) {}

  init(tryGrant: (id: EffectId, now: number) => boolean): void {
    this.tryGrantFn = tryGrant;
    this.syncMakers();

    const { events } = this.ctx;
    // Interrogator: question, cuff, or secure a prisoner (capture rules 0.4 s hold untouched!).
    events.on('prisoner:questioned', () => this.onPrisonerInterrogated());
    events.on('prisoner:cuffed', () => this.onPrisonerInterrogated());
    events.on('prisoner:secured', () => this.onPrisonerInterrogated());

    // Count hits before armour absorption. Spending HP on a dash and overheal decay are not hits.
    events.on('player:damaged', ({ amount }) => {
      if (amount > 0 && this.allowed('rampage') && !this.perks.isActive('rampage')) {
        this.damageTakenWindow.push({ at: this.ctx.time.realElapsed, amount });
      }
    });

    // Weapon fired: Frenzy lunge boost & Deadeye round consumption.
    events.on('weapon:fired', e => this.onWeaponFired(e));
    events.on('player:dashed', () => {
      if (this.loadout.has('liveWire')) this.lastDash = this.ctx.time.realElapsed;
    });
    events.on('weapon:switched', e => {
      if (e.to !== e.from && this.ctx.player.alive && !this.ctx.player.parked && this.perks.isActive('switchback')) {
        this.loadOnSwap();
      }
    });

    // Co-op teammate kills near us can feed Squad Leader.
    events.on('enemy:killed', e => {
      if (this.ctx.coop?.world?.notMine(e.enemy)) this.onTeammateKill(e);
    });
  }

  /** Marks the Maker tiers stale: the next read recomputes them. Called when the loadout or brain chip rack changes. */
  invalidateMakers(): void {
    this.makersDirty = true;
  }

  /** Recomputes the Maker tiers only if the loadout or the brain chips changed since the last time. */
  private ensureMakers(): void {
    if (
      this.makersDirty ||
      this.cachedFittedSize !== this.loadout.fitted.size ||
      this.cachedChipCount !== fittedChipCount(safeChips(this.ctx))
    ) this.syncMakers();
  }

  /** Recomputes cached Maker Set tiers (2pc / 3pc) from fitted implants + fitted chips. */
  syncMakers(): void {
    this.makersDirty = false;
    this.makerTiers.clear();
    const chips = safeChips(this.ctx);
    fillFittedChips(chips, this.cachedChips);
    this.cachedChipCount = this.cachedChips.length;
    this.cachedFittedSize = this.loadout.fitted.size;
    for (const st of activeMakerSets(this.loadout.fitted, this.cachedChips)) {
      if (st.threePiece) this.makerTiers.set(st.maker.id, 3);
      else if (st.twoPiece) this.makerTiers.set(st.maker.id, 2);
    }
  }

  hasMaker(maker: MakerId, minPieces: 2 | 3): boolean {
    this.ensureMakers();
    const t = this.makerTiers.get(maker) ?? 0;
    return t >= minPieces;
  }

  private tierOf(id: StreakImplantId): StreakTier {
    return this.loadout.tierOf(id);
  }

  private effOf(id: StreakImplantId): number {
    return tierEffectScale(this.tierOf(id));
  }

  private allowed(id: StreakImplantId): boolean {
    return this.loadout.allows(id);
  }

  // --- Combat Event Hooks ---------------------------------------------------------------------

  onKill(e: KillEvent, now: number, assist: boolean): void {
    this.ensureMakers();
    const chips = safeChips(this.ctx);
    const player = this.ctx.player;
    const isMelee = isMeleeSource(e.damage.source) || e.damage.type === 'melee' || e.damage.type === 'slash';
    const isExplosive = (e.damage.type === 'explosive' || e.explosionId !== null) && !this.perks.isActive('hellfire');

    if (!assist && player.alive && !player.parked) {
      if (this.loadout.has('coldFront') && e.distance <= 7) this.pair('coldFront', now);
      if (this.loadout.has('liveWire') && (e.playerSliding || e.playerWallRunning || now - this.lastDash <= 1.5)) {
        this.pair('liveWire', now);
      }
      if (this.loadout.has('repoMan')) {
        if (this.perks.isActive('repoMan')) player.addArmor(Math.round(20 * this.effOf('repoMan')));
        else if (player.armor <= 0) this.pair('repoMan', now);
      }
      if (this.loadout.has('switchback') && !this.perks.isActive('switchback')) {
        // Credit the weapon that actually killed, even if its projectile landed after a switch.
        const source = e.damage.source;
        const sep = source.indexOf('_');
        const weapon = sep < 0 ? source : source.slice(0, sep);
        if (Object.hasOwn(WEAPONS, weapon)) {
          const win = this.windows.switchback;
          if (win.count(now) && weapon !== this.lastWeapon && this.tryGrantFn('switchback', now)) win.clear();
          else win.push(now);
          this.lastWeapon = weapon;
        }
      }
    }

    // 1. DIVE BOMBER (2 airborne kills in 5 s -> 8 s active + instant refuel; Aerial Refuel synergy with Jump Jet).
    if (!assist && e.playerAirborne && this.allowed('diveBomber')) {
      const active = this.perks.isActive('diveBomber');
      if (active) {
        this.applyDiveBomberRefuel();
      } else if (this.windows.diveBomber.push(now) >= 2 && this.tryGrantFn('diveBomber', now)) {
        this.windows.diveBomber.clear();
        this.applyDiveBomberRefuel();
      } else if (hasSynergy('aerialRefuel', this.loadout.fitted, this.cachedChips)) {
        // Aerial Refuel synergy (Jump Jet + Dive Bomber): every airborne kill immediately refills fuel + dash.
        this.applyDiveBomberRefuel();
      }
    }

    // 2. FRENZY (melee kills heal +12 HP; 5 melee kills in 8 s -> 6 s Frenzy Charge).
    if (!assist && isMelee && this.allowed('frenzy')) {
      const eff = this.effOf('frenzy');
      player.heal(Math.round(12 * eff));
      if (this.windows.frenzy.push(now) >= 5 && this.tryGrantFn('frenzy', now)) {
        this.windows.frenzy.clear();
      }
    }

    // 3. DEMOLITIONS (3 explosive kills in 8 s -> 10 s active: explosive kills restore +1 grenade & +20% blast dmg).
    if (!assist && isExplosive && this.allowed('demolitions')) {
      if (this.perks.isActive('demolitions')) {
        this.restoreGrenade();
      } else if (this.windows.demolitions.push(now) >= 3 && this.tryGrantFn('demolitions', now)) {
        this.windows.demolitions.clear();
        this.restoreGrenade();
      }
    }

    // 4. EXECUTIONER (kill a Tagged or Scrambled enemy -> transfer Tag to nearest untagged within 24 m + +15% rate 5 s).
    if (!assist && this.allowed('executioner')) {
      const wasTagged = e.tagged || chips?.tag?.isEnemyTagged(e.enemy.uid) || chips?.scramble?.isScrambled(e.enemy.uid);
      if (wasTagged || isExecutionSource(e.damage.source)) {
        const next = this.transferTag(e.enemy, chips);
        if (this.tryGrantFn('executioner', now) || this.perks.isActive('executioner')) {
          if (next) this.ctx.hud.callout?.('EXECUTIONER · TAG TRANSFERRED');
        }
      }
    }

    // 5. DEADEYE (headshot kill advances consecutive headshot chain).
    if (!assist && this.allowed('deadeye') && e.headshot) {
      this.advanceDeadeye(now);
    }

    // 6. REPUTATION (2 brutal kills in 6 s -> 10 s active: 2.2x morale shock to witnesses within 18 m [23.4 m Compliance 2pc]).
    if (!assist && brutalKill(e)) this.countReputation(e.enemy, now);

    // 7. UNSEEN (kill enemy who never spotted player, or while cloaked/Phased/Ghost -> extend Cloak/Phase +1.5 s, +40% mag, +25% speed 5 s).
    if (!assist && this.allowed('unseen')) {
      const soldier = soldierOf(e.enemy);
      const neverSpotted = soldier !== undefined && soldier.playerSeenAt < 0;
      const hidden =
        ((player as { stealthScale?: number }).stealthScale ?? 1) < 0.5 ||
        Boolean(e.phaseAmbush || chips?.phase?.breaking) ||
        this.perks.isActive('ghost');
      if (neverSpotted || hidden) {
        if (this.tryGrantFn('unseen', now) || this.perks.isActive('unseen')) {
          this.applyUnseenBonus(chips, e.phaseAmbush === true);
        }
      }
    }

    // 8. MOMENTUM (fast kills keep the dash loop going).
    if (!assist && e.playerSpeed > 15 && this.allowed('momentum')) {
      if (this.perks.isActive('momentum') || this.pair('momentum', now)) {
        this.refundDash(this.effOf('momentum'));
      }
    }

    // 9. SQUAD LEADER (solo: 3 rapid kills in 4 s; co-op: 3 team kills in 5 s within 20 m -> 10 s chip charge on kills).
    if (!assist && this.allowed('squadLeader')) {
      const inCoop = Boolean(this.ctx.coop?.world);
      if (this.perks.isActive('squadLeader')) {
        this.applySquadLeaderCharge(chips, inCoop);
      } else {
        // Solo: 3 kills within 4 s. Co-op: 3 team kills within 5 s.
        const win = inCoop ? this.windows.squadLeader : this.windows.squadLeaderSolo;
        if (win.push(now) >= 3 && this.tryGrantFn('squadLeader', now)) {
          this.windows.squadLeader.clear();
          this.windows.squadLeaderSolo.clear();
          this.applySquadLeaderCharge(chips, inCoop);
        }
      }
    }

    // --- Maker Set 3pc kill hooks ---
    if (!assist && e.headshot && this.hasMaker('vernier', 3)) chips?.chargeChip?.('focus', 0, 0.05);
    // Kinesis 3pc: kills above 16 m/s instantly refund 35% dash charge.
    if (!assist && e.playerSpeed > 16 && this.hasMaker('kinesis', 3)) {
      this.refundDash(0.35);
    }

    // Concordat 3pc: kills while teammates are within 22 m recharge active chip +15%.
    if (!assist && this.hasMaker('concordat', 3) && this.teammateNearby(22)) {
      chips?.chargeAllFitted?.(0.15);
    }
  }

  onHit(enemy: EnemyInstance, damage: DamageInfo, result: DamageResult, now: number): void {
    if (this.applyingBonusHit) return;
    this.ensureMakers();
    const chips = safeChips(this.ctx);

    // Deadeye chain: headshot hits advance chain; non-headshot bullet/pellet hits reset it.
    if (this.allowed('deadeye') && (damage.type === 'bullet' || damage.type === 'pellet')) {
      if (result.headshot) {
        if (!result.killed) this.advanceDeadeye(now);
      } else {
        this.deadeyeChain = 0;
      }
    }

    // Deadeye piercing rail line: the armed round has left the gun (weapon:fired ends the effect first), and its first hit pierces.
    if (this.deadeyeShotAt >= 0 && (damage.type === 'bullet' || damage.type === 'pellet')) {
      if (now - this.deadeyeShotAt <= DEADEYE_SHOT_LIFE) this.fireDeadeyePierce(enemy, damage);
      this.deadeyeShotAt = -1;
    }

    // Maker Set bonus damage on hit (Vernier 2pc/3pc, Compliance 3pc, Nullform 3pc, Abattoir 2pc).
    if (!result.killed && !result.killSoon && !result.doomed && !result.blocked && enemy.alive && damage.amount > 0) {
      let bonusFrac = 0;
      if (result.headshot && this.hasMaker('vernier', 2)) bonusFrac += 0.2;
      if (this.hasMaker('vernier', 3) && chips?.tag?.isEnemyTagged(enemy.uid)) bonusFrac += 0.25;
      if (this.hasMaker('compliance', 3)) {
        const s = soldierOf(enemy) as { morale?: number; fate?: string } | undefined;
        const panicked = s !== undefined && ((s.morale ?? 100) <= 35 || s.fate === 'flee' || s.fate === 'surrender');
        if (panicked || chips?.scramble?.isScrambled(enemy.uid)) bonusFrac += 0.35;
      }
      if (this.nullformAmbushArmed && this.hasMaker('nullform', 3)) {
        bonusFrac += 0.5;
        this.nullformAmbushArmed = false;
      }
      if (bonusFrac > 0) {
        const extra = Math.min(damage.amount * bonusFrac, damage.amount * 2.5);
        this.applyingBonusHit = true;
        try {
          this.ctx.enemies.applyDamage(enemy, {
            amount: extra,
            type: damage.type,
            source: `${damage.source}_maker`,
            point: damage.point,
            dir: damage.dir,
            force: damage.force ?? 0,
            region: damage.region,
          });
        } finally {
          this.applyingBonusHit = false;
        }
      }
    }

    // Tag normally earns 2.5 seconds per head hit. Focus earns 10% per headshot kill.
    if (result.headshot && this.hasMaker('vernier', 3)) chips?.chargeChip?.('tag', 1.25);
  }

  onSevered(): void {
    if (this.perks.isActive('butcher')) this.ctx.player.heal(Math.round(6 * this.effOf('butcher')));
    // Abattoir 3pc: severing a limb heals +8 HP & extends active Abattoir streaks by +1.5 s.
    if (!this.hasMaker('abattoir', 3)) return;
    this.ctx.player.heal(8);
    for (const id of ABATTOIR_STREAKS) {
      if (this.perks.isActive(id)) this.perks.extend(id, 1.5);
    }
  }

  onExecuted(kill: KillEvent, now: number): void {
    // One prisoner can emit both events, in either order.
    if (!brutalKill(kill)) this.countReputation(kill.enemy, now);
  }

  private countReputation(enemy: EnemyInstance, now: number): void {
    if (!this.allowed('reputation')) return;
    if (this.perks.isActive('reputation')) {
      this.applyReputationShock(enemy);
    } else if (this.windows.reputation.push(now) >= 2 && this.tryGrantFn('reputation', now)) {
      this.windows.reputation.clear();
      this.applyReputationShock(enemy);
    }
  }

  /** Chain Cook-Off synergy: Cook Off kills count as valid non-Hellfire explosion kills toward Chain Reaction. */
  isCookOffChainCredit(e: KillEvent): boolean {
    this.ensureMakers();
    return (
      e.damage.source === 'cook_off' &&
      hasSynergy('chainCookOff', this.loadout.fitted, this.cachedChips)
    );
  }

  // --- Per-Frame Update -----------------------------------------------------------------------

  update(realDt: number, now: number): void {
    this.ensureMakers();
    // An armed round that was never fired (or fired and missed) leaves no latch behind.
    if (this.deadeyeShotAt >= 0 && now - this.deadeyeShotAt > DEADEYE_SHOT_LIFE) this.deadeyeShotAt = -1;
    const player = this.ctx.player;
    const chips = safeChips(this.ctx);

    // Rampage damage-taken monitor (take >=35 damage within 4 s OR drop below 55% HP).
    const curHp = player.health ?? 100;
    const maxHp = Math.max(1, player.maxHealth ?? 100);
    while (this.damageTakenWindow.length > 0 && now - this.damageTakenWindow[0]!.at > 4) {
      this.damageTakenWindow.shift();
    }
    if (this.allowed('rampage') && !this.perks.isActive('rampage') && player.alive) {
      let recentDmg = 0;
      for (const d of this.damageTakenWindow) recentDmg += d.amount;
      if (recentDmg >= 35 || curHp / maxHp < 0.55) {
        if (this.tryGrantFn('rampage', now)) {
          this.damageTakenWindow.length = 0;
        }
      }
    }

    // Track Nullform 3pc ambush armed state whenever cloaked, Phased, or Unseen.
    if (this.hasMaker('nullform', 3)) {
      const stealthActive =
        ((player as { stealthScale?: number }).stealthScale ?? 1) < 0.5 ||
        Boolean(chips?.phase?.active) ||
        this.perks.isActive('unseen');
      if (stealthActive) this.nullformAmbushArmed = true;
    } else {
      this.nullformAmbushArmed = false;
    }

    // Momentum active -> player.keepMomentum = true (zero landing/slide speed loss).
    (player as { keepMomentum?: boolean }).keepMomentum = this.perks.isActive('momentum');

    // Rebuild frame modifiers contributed to PerkRunner.
    const m = this.modifiers;
    m.damage = 1;
    m.fireRate = 1;
    m.speed = 1;
    m.blastRadius = 1;
    m.meleeSpeed = 1;
    m.meleeDamage = 1;
    m.blastDamage = 1;

    // Rampage: damage scales inversely with missing HP from 1.15x at 80% HP up to 2.0x at <=20% HP.
    if (this.perks.isActive('rampage')) {
      const frac = clamp(curHp / maxHp, 0, 1);
      const t = clamp(invLerp(0.8, 0.2, frac), 0, 1);
      const baseMult = 1.15 + t * (2.0 - 1.15);
      m.damage *= 1 + (baseMult - 1) * this.effOf('rampage');
    }

    // Executioner: +15% fire rate (scaled by Mk tier).
    if (this.perks.isActive('executioner')) {
      m.fireRate *= 1 + 0.15 * this.effOf('executioner');
    }

    // Unseen: +25% move speed (scaled by Mk tier).
    if (this.perks.isActive('unseen')) {
      m.speed *= 1 + 0.25 * this.effOf('unseen');
    }

    // Frenzy: +35% swing speed, +40% melee damage (scaled by Mk tier).
    if (this.perks.isActive('frenzy')) {
      const eff = this.effOf('frenzy');
      m.meleeSpeed *= 1 + 0.35 * eff;
      m.meleeDamage *= 1 + 0.40 * eff;
    }

    // Demolitions: +20% blast damage (scaled by Mk tier).
    if (this.perks.isActive('demolitions')) {
      m.blastDamage *= 1 + 0.20 * this.effOf('demolitions');
    }

    // Maker Sets:
    // Aetherlift 3pc: +25% airborne damage.
    if (this.hasMaker('aetherlift', 3) && !player.grounded) {
      m.damage *= 1.25;
    }
    // Abattoir 2pc: +15% melee speed.
    if (this.hasMaker('abattoir', 2)) {
      m.meleeSpeed *= 1.15;
    }
    // Kiln 2pc: +20% player explosion radius.
    if (this.hasMaker('kiln', 2)) {
      m.blastRadius *= 1.2;
    }
    // Concordat 3pc: +15% damage while a teammate is within 22 m.
    if (this.hasMaker('concordat', 3) && this.teammateNearby(22)) {
      m.damage *= 1.15;
    }

    // Expose extra modifier hints on weapons.modifiers for melee/blast/deadeye consumers.
    const wm = this.ctx.weapons.modifiers;
    wm.severScale = this.hasMaker('abattoir', 2) ? 1.3 : 1;
    wm.meleeSpeed = m.meleeSpeed;
    wm.meleeDamage = m.meleeDamage;
    wm.blastDamage = m.blastDamage;
    wm.deadeyePierce = this.perks.isActive('deadeye');
    if (this.perks.isActive('deadeye')) {
      const prev = typeof wm.nextShotMult === 'number' ? wm.nextShotMult : 1;
      const want = 1.6 * this.effOf('deadeye');
      if (want >= prev) {
        wm.nextShotMult = want;
        this.deadeyeOwnsMult = want;
      }
    } else if (this.deadeyeOwnsMult > 0) {
      // Ended without a shot reading it (timed out, or spent on a rocket): take the bonus back. A spent one is already gone.
      if (wm.nextShotMult === this.deadeyeOwnsMult) wm.nextShotMult = undefined;
      this.deadeyeOwnsMult = 0;
    }

    void realDt;
  }

  // --- HUD Streak Trigger Progress Pills ------------------------------------------------------

  /**
   * Populates `out` with live trigger progress or rearm countdowns for every fitted Streak Implant
   * that is not currently active (e.g. "BUTCHER 3/4", "DEADEYE 2/3", "BLOOD THIRST 12s").
   */
  fillProgress(
    out: StreakProgress[],
    now: number,
    rearmAt: ReadonlyMap<ImplantId, number>,
    coreWindows: Readonly<Record<'bloodthirst' | 'hellfire' | 'slowmo' | 'butcher' | 'skyfall' | 'overdrive', TimeWindow>>,
    combo: number,
    comboAt: ReadonlyMap<PerkId, number>,
    explosionKills: number,
  ): void {
    out.length = 0;
    if (!IMPLANTS_ON) return;

    for (const id of this.loadout.fitted) {
      if (!isStreakImplant(id)) continue;
      if (this.perks.isActive(id)) continue;

      const def = IMPLANTS[id];
      const rearmLeft = Math.max(0, (rearmAt.get(id) ?? 0) - now);
      let current = 0;
      let need = 0;

      switch (id) {
        case 'bloodthirst':
        case 'hellfire':
        case 'slowmo':
        case 'butcher':
        case 'skyfall':
        case 'overdrive':
          current = coreWindows[id].count(now);
          need = WINDOWS[id].need;
          break;
        case 'berserk':
        case 'chainStorm': {
          const target = comboAt.get(id) ?? (id === 'berserk' ? 15 : 30);
          const step = id === 'berserk' ? 15 : 30;
          const prevRung = Math.max(0, target - step);
          current = Math.max(0, Math.min(step, combo - prevRung));
          need = step;
          break;
        }
        case 'chainReaction':
          current = explosionKills;
          need = CHAIN_REACTION_KILLS;
          break;
        case 'diveBomber':
          current = this.windows.diveBomber.count(now);
          need = 2;
          break;
        case 'frenzy':
          current = this.windows.frenzy.count(now);
          need = 5;
          break;
        case 'demolitions':
          current = this.windows.demolitions.count(now);
          need = 3;
          break;
        case 'deadeye':
          current = this.deadeyeChain;
          need = 3;
          break;
        case 'reputation':
          current = this.windows.reputation.count(now);
          need = 2;
          break;
        case 'momentum':
        case 'coldFront':
        case 'liveWire':
        case 'repoMan':
        case 'switchback':
          current = this.windows[id].count(now);
          need = 2;
          break;
        case 'squadLeader':
          current = (this.ctx.coop?.world ? this.windows.squadLeader : this.windows.squadLeaderSolo).count(now);
          need = 3;
          break;
        case 'rampage': {
          let sum = 0;
          for (const d of this.damageTakenWindow) if (now - d.at <= 4) sum += d.amount;
          current = Math.min(35, Math.round(sum));
          need = 35;
          break;
        }
        case 'interrogator':
        case 'executioner':
        case 'unseen':
          // Single-event triggers: show only while rearming.
          current = 0;
          need = 1;
          break;
      }

      if (current > 0 || rearmLeft > 0) {
        let row = this.progressPool[out.length];
        if (!row) {
          if (out.length >= PROGRESS_POOL_CAP) break;
          row = { id, label: def.label, color: def.color, current: 0, need: 1, rearming: 0 };
          this.progressPool.push(row);
        }
        row.id = id;
        row.label = def.label;
        row.color = def.color;
        row.current = Math.min(current, need);
        row.need = Math.max(1, need);
        row.rearming = rearmLeft;
        out.push(row);
      }
    }
  }

  // --- Reset ----------------------------------------------------------------------------------

  reset(): void {
    for (const w of Object.values(this.windows)) w.clear();
    this.lastDash = -Infinity;
    this.lastWeapon = '';
    this.deadeyeChain = 0;
    this.damageTakenWindow.length = 0;
    this.nullformAmbushArmed = false;
    this.applyingBonusHit = false;
    (this.ctx.player as { keepMomentum?: boolean }).keepMomentum = false;
    this.syncMakers();
  }

  // --- Internal Helpers -----------------------------------------------------------------------

  clearTrigger(id: StreakImplantId): void {
    if (id in this.windows) this.windows[id as keyof typeof this.windows].clear();
    if (id === 'liveWire') this.lastDash = -Infinity;
    if (id === 'squadLeader') this.windows.squadLeaderSolo.clear();
    if (id === 'deadeye') this.deadeyeChain = 0;
    if (id === 'rampage') this.damageTakenWindow.length = 0;
  }

  private pair(id: 'coldFront' | 'repoMan' | 'liveWire' | 'momentum', now: number): boolean {
    if (this.perks.isActive(id) || this.windows[id].push(now) < 2 || !this.tryGrantFn(id, now)) return false;
    this.windows[id].clear();
    return true;
  }

  loadOnSwap(): void {
    this.ctx.weapons.loadMagazine?.(0.5 * this.effOf('switchback'), false);
  }

  private refundDash(charges: number): void {
    const p = this.ctx.player as { dashCharges?: number };
    if (typeof p.dashCharges === 'number') p.dashCharges = Math.min(MOVE.dashCharges, p.dashCharges + charges);
  }

  private onPrisonerInterrogated(): void {
    if (!this.allowed('interrogator') || this.ctx.coop?.world?.notMine() || !this.ctx.player.alive) return;
    const now = this.ctx.time.realElapsed;
    if (!this.tryGrantFn('interrogator', now)) return;

    const eff = this.effOf('interrogator');
    const player = this.ctx.player;
    const hpFrac = (player.health ?? 100) / Math.max(1, player.maxHealth ?? 100);
    const armorCap = player.armorCap ?? MOVE.maxArmor;
    const armFrac = (player.armor ?? 0) / Math.max(1, armorCap);
    const ammo = typeof this.ctx.weapons.ammo === 'function' ? this.ctx.weapons.ammo() : null;
    const ammoFrac = ammo && ammo.maxReserve > 0 ? ammo.reserve / ammo.maxReserve : 1;

    if (ammoFrac <= hpFrac && ammoFrac <= armFrac) {
      this.ctx.weapons.addAmmo(0.35 * eff);
      this.ctx.hud.callout?.(`INTERROGATOR · +${Math.round(35 * eff)}% AMMO EXTRACTED`);
    } else if (armFrac <= hpFrac) {
      player.addArmor(Math.round(45 * eff));
      this.ctx.hud.callout?.(`INTERROGATOR · +${Math.round(45 * eff)} ARMOUR EXTRACTED`);
    } else {
      player.heal(Math.round(40 * eff));
      this.ctx.hud.callout?.(`INTERROGATOR · +${Math.round(40 * eff)} HP EXTRACTED`);
    }
  }

  private onWeaponFired(e: Parameters<typeof bladeNotShot>[0]): void {
    const player = this.ctx.player;
    // Frenzy forward lunge boost on melee swing!
    if (this.perks.isActive('frenzy') && isMeleeSource(e.weapon)) {
      _fwd.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
      const lunge = 7.5 * this.effOf('frenzy');
      player.velocity.addScaledVector(_fwd, lunge);
    }

    // The armed Deadeye round leaves the gun now. This event comes BEFORE the ray, so the effect ends here but the shot is
    // remembered: its first hit (onHit) pierces. The weapon spends `nextShotMult` itself when it fills the shot.
    if (this.perks.isActive('deadeye') && !isMeleeSource(e.weapon) && !bladeNotShot(e)) {
      this.deadeyeShotAt = this.ctx.time.realElapsed;
      this.perks.stop('deadeye');
    }
  }

  private onTeammateKill(e: KillEvent): void {
    if (!this.allowed('squadLeader')) return;
    const dist = e.enemy.position.distanceTo(this.ctx.player.position);
    if (dist > 28) return;
    const now = this.ctx.time.realElapsed;
    const chips = safeChips(this.ctx);
    if (this.perks.isActive('squadLeader')) {
      this.applySquadLeaderCharge(chips, true);
    } else if (this.windows.squadLeader.push(now) >= 3 && this.tryGrantFn('squadLeader', now)) {
      this.windows.squadLeader.clear();
      this.windows.squadLeaderSolo.clear();
      this.applySquadLeaderCharge(chips, true);
    }
  }

  private applyDiveBomberRefuel(): void {
    const eff = this.effOf('diveBomber');
    const p = this.ctx.player as unknown as {
      jetFuel?: number;
      jetFuelMax?: number;
      dashCharges?: number;
    };
    const fuelMax = p.jetFuelMax ?? MOVE.jetFuel;
    if (typeof p.jetFuel === 'number') {
      p.jetFuel = Math.min(fuelMax, p.jetFuel + fuelMax * 0.45 * eff);
    }
    if (typeof p.dashCharges === 'number') {
      p.dashCharges = Math.min(MOVE.dashCharges, p.dashCharges + 1);
    }
  }

  private restoreGrenade(): void {
    const w = this.ctx.weapons as unknown as { addGrenades?: (n: number) => void; grenades?: number };
    if (typeof w.addGrenades === 'function') {
      w.addGrenades(1);
    } else if (typeof w.grenades === 'number') {
      w.grenades = Math.min(6, w.grenades + 1);
    }
  }

  private transferTag(killed: EnemyInstance, chips: ChipsAccess | null): EnemyInstance | null {
    if (!chips?.tag) return null;
    const best = chips.tag.nearestUntagged(killed.position, 24, killed.uid);
    if (best) chips.tag.tagEnemy(best, false);
    return best;
  }

  private advanceDeadeye(now: number): void {
    if (this.perks.isActive('deadeye')) return;
    this.deadeyeChain++;
    if (this.deadeyeChain >= 3) {
      if (this.tryGrantFn('deadeye', now)) {
        this.deadeyeChain = 0;
        this.ctx.hud.callout?.('DEADEYE ARMED · NEXT SHOT PIERCES ALL');
      }
    }
  }

  private fireDeadeyePierce(primary: EnemyInstance, damage: DamageInfo): void {
    const origin = this.ctx.player.eye ?? this.ctx.player.position;
    _rayStart.copy(origin);
    _dir.copy(primary.center).sub(_rayStart);
    const dist = _dir.length();
    if (dist < 0.01) return;
    _dir.divideScalar(dist);
    _rayEnd.copy(_rayStart).addScaledVector(_dir, 90);

    // Bright gold-cyan rail tracer beam.
    this.ctx.fx.arc?.(_rayStart.clone(), _rayEnd.clone(), EFFECTS.deadeye.color, 0.32, 0.04);

    // Pierce up to 12 enemies in line behind the primary target (1.6x damage, armor-piercing).
    // The armed round's own damage (already 1.6x Mk-scaled by the weapon) is what each body behind it takes.
    const pierceDmg = Math.max(25, damage.amount);
    let hits = 0;
    this.applyingBonusHit = true;
    try {
      for (const e of this.ctx.enemies.alive) {
        if (!e.alive || e.scriptedNpc || e.uid === primary.uid || hits >= 12) continue;
        _toEnemy.copy(e.center).sub(_rayStart);
        const proj = _toEnemy.dot(_dir);
        if (proj <= dist || proj > 90) continue;
        const perp2 = _toEnemy.lengthSq() - proj * proj;
        if (perp2 > 1.35 * 1.35) continue;
        hits++;
        this.ctx.enemies.applyDamage(e, {
          amount: pierceDmg,
          type: 'bullet',
          source: 'deadeye_pierce',
          pierces: true, armorPiercing: true,
          point: e.center.clone(),
          dir: _dir.clone(),
          force: 8,
        });
      }
    } finally {
      this.applyingBonusHit = false;
    }
  }

  private applyReputationShock(killed: EnemyInstance): void {
    const eff = this.effOf('reputation');
    const radius = 18 * (this.hasMaker('compliance', 2) ? 1.3 : 1);
    const r2 = radius * radius;
    const shock = (FEAR.allyDown + FEAR.brutal) * 1.2 * eff;
    for (const e of this.ctx.enemies.alive) {
      if (!e.alive || e.isBoss || e.scriptedNpc || e.uid === killed.uid) continue;
      if (e.position.distanceToSquared(killed.position) > r2) continue;
      this.ctx.enemies.afflict?.(e, 'daze', eff);
      const s = soldierOf(e);
      if (!s) continue;
      s.morale = Math.max(0, s.morale - shock);
      s.scaredAt = this.ctx.time.elapsed;
    }
  }

  private applyUnseenBonus(chips: ChipsAccess | null, phaseAmbush: boolean): void {
    const eff = this.effOf('unseen');
    if (chips?.phase && (phaseAmbush || chips.phase.breaking)) {
      chips.phase.extend(1.5 * eff);
    } else this.hardware.extendCloak(1.5 * eff);
    this.ctx.weapons.loadMagazine?.(0.4 * eff, false);
  }

  private applySquadLeaderCharge(chips: ChipsAccess | null, inCoop: boolean): void {
    const eff = this.effOf('squadLeader');
    const share = (inCoop ? 0.15 : 0.20) * eff;
    // Every fitted brain chip gets the share (chargeChip with 0 seconds only moves the Focus meter).
    chips?.chargeAllFitted?.(share);
    if (inCoop) {
      this.ctx.events.emit('uplink:pulse', {
        origin: this.ctx.player.position.clone(),
        radius: 20,
        share,
      });
    }
  }

  private teammateNearby(radius: number): boolean {
    const coop = this.ctx.coop;
    if (!coop?.world || !coop.remotes) return false;
    const r2 = radius * radius;
    for (const [id, remote] of coop.remotes) {
      if (coop.world.team.life(id).down || !remote.char.root.visible) continue;
      if (remote.char.root.position.distanceToSquared(this.ctx.player.position) <= r2) return true;
    }
    return false;
  }
}
