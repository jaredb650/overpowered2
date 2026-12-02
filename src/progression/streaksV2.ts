/**
 * Implants v2 — Phase 5 runtime:
 *   - 12 new Streak Implants (slowmo, interrogator, diveBomber, frenzy, demolitions, executioner,
 *     deadeye, reputation, rampage, unseen, momentum, squadLeader)
 *   - Mk I / Mk II / Mk III duration, rearm, and effect scaling across all 20 streaks
 *   - Runtime bonuses for all 9 Galactic Council Maker Sets (2pc & 3pc) and all 10 Synergies
 *   - Live HUD trigger progress pills (e.g. "BUTCHER 3/5", "DEADEYE 2/3", rearm countdown)
 *
 * Kept modular beside progression/index.ts so core ladder code stays crisp and easy to verify.
 */
import * as THREE from 'three';
import type { Ctx, DamageInfo } from '../core/contracts';
import type { DamageResult, EnemyInstance, KillEvent, PerkId, StreakProgress } from '../core/gameplay';
import type { ChipId } from '../contracts/chips';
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

const SWORD = /^(sword|knife|crowbar|shovel|baton|kick|stomp)/;
const VERNIER_CHIPS: readonly ChipId[] = ['tag', 'focus'];
const ABATTOIR_STREAKS: readonly PerkId[] = ['bloodthirst', 'butcher', 'frenzy'];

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
  current?: ChipId | null;
  chargeChip?(id: ChipId, seconds: number, meterShare?: number): void;
  tag?: {
    isTagged(uid: number): boolean;
    tagEnemy(enemy: EnemyInstance, shared?: boolean): boolean;
  };
  scramble?: {
    isScrambled(uid: number): boolean;
  };
  phase?: {
    active: boolean;
    breaking?: boolean;
    extend?(seconds: number): void;
  };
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

function fittedChipList(chips: ChipsAccess | null): ChipId[] {
  const f = chips?.rack?.fitted;
  if (f instanceof Set || Array.isArray(f)) return [...f];
  return [];
}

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
    squadLeader: new TimeWindow(5),
  };

  /** Consecutive headshots without a non-headshot enemy hit in between (for Deadeye). */
  deadeyeChain = 0;
  /** Recent incoming damage stamps within 4 s (for Rampage). */
  private readonly damageTakenWindow: DamageEntry[] = [];
  private lastPlayerHp = 100;
  /** Whether a Nullform 3pc ambush bonus shot is currently armed. */
  private nullformAmbushArmed = false;
  /** Guard against recursive bonus damage hits (Deadeye pierce / Maker bonus hits). */
  private applyingBonusHit = false;
  /** Active Maker tier cache (0 | 2 | 3), updated when loadout or chips change. */
  private readonly makerTiers = new Map<MakerId, 2 | 3>();
  private cachedChips: ChipId[] = [];
  private tryGrantFn!: (id: EffectId, now: number) => boolean;

  constructor(
    private readonly ctx: Ctx,
    private readonly loadout: Loadout,
    private readonly perks: PerkRunner,
  ) {}

  init(tryGrant: (id: EffectId, now: number) => boolean): void {
    this.tryGrantFn = tryGrant;
    this.lastPlayerHp = this.ctx.player.health ?? 100;
    this.syncMakers();

    const { events } = this.ctx;
    // Interrogator: question, cuff, or secure a prisoner (capture rules 0.4 s hold untouched!).
    events.on('prisoner:questioned', () => this.onPrisonerInterrogated());
    events.on('prisoner:cuffed', () => this.onPrisonerInterrogated());
    events.on('prisoner:secured', () => this.onPrisonerInterrogated());

    // Weapon fired: Frenzy lunge boost & Deadeye round consumption.
    events.on('weapon:fired', e => this.onWeaponFired(e));

    // Co-op teammate kills near us can feed Squad Leader.
    events.on('enemy:killed', e => {
      if (this.ctx.coop?.world?.notMine(e.enemy)) this.onTeammateKill(e);
    });
  }

  /** Recomputes cached Maker Set tiers (2pc / 3pc) from fitted implants + fitted chips. */
  syncMakers(): void {
    this.makerTiers.clear();
    const chips = safeChips(this.ctx);
    this.cachedChips = fittedChipList(chips);
    for (const st of activeMakerSets(this.loadout.fitted, this.cachedChips)) {
      if (st.threePiece) this.makerTiers.set(st.maker.id, 3);
      else if (st.twoPiece) this.makerTiers.set(st.maker.id, 2);
    }
  }

  hasMaker(maker: MakerId, minPieces: 2 | 3): boolean {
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
    this.syncMakers();
    const chips = safeChips(this.ctx);
    const player = this.ctx.player;
    const isMelee = SWORD.test(e.damage.source) || e.damage.type === 'melee' || e.damage.type === 'slash';
    const isExplosive = (e.damage.type === 'explosive' || e.explosionId !== null) && !this.perks.isActive('hellfire');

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
      const wasTagged = Boolean(chips?.tag?.isTagged(e.enemy.uid) || chips?.scramble?.isScrambled(e.enemy.uid));
      if (wasTagged) {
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
    const brutal = Boolean(e.gibbed || e.sliced || (e.severedCount ?? 0) > 0 || e.damage.type === 'slash');
    if (!assist && brutal && this.allowed('reputation')) {
      if (this.perks.isActive('reputation')) {
        this.applyReputationShock(e.enemy);
      } else if (this.windows.reputation.push(now) >= 2 && this.tryGrantFn('reputation', now)) {
        this.windows.reputation.clear();
        this.applyReputationShock(e.enemy);
      }
    }

    // 7. UNSEEN (kill enemy who never spotted player, or while cloaked/Phased/Ghost -> extend Cloak/Phase +1.5 s, +40% mag, +25% speed 5 s).
    if (!assist && this.allowed('unseen')) {
      const soldier = soldierOf(e.enemy) as { hasLos?: boolean; losAt?: number } | undefined;
      const neverSpotted = soldier !== undefined && (!soldier.hasLos || (soldier.losAt ?? 0) === 0);
      const hidden =
        ((player as { stealthScale?: number }).stealthScale ?? 1) < 0.5 ||
        Boolean(chips?.phase?.active || chips?.phase?.breaking) ||
        this.perks.isActive('ghost');
      if (neverSpotted || hidden) {
        if (this.tryGrantFn('unseen', now) || this.perks.isActive('unseen')) {
          this.applyUnseenBonus(chips);
        }
      }
    }

    // 8. MOMENTUM (3 kills in 7 s while moving >15 m/s -> 10 s zero landing/slide friction).
    if (!assist && e.playerSpeed > 15 && this.allowed('momentum')) {
      if (this.windows.momentum.push(now) >= 3 && this.tryGrantFn('momentum', now)) {
        this.windows.momentum.clear();
      }
    }

    // 9. SQUAD LEADER (solo: 3 rapid kills in 4 s; co-op: 3 team kills in 5 s within 20 m -> 10 s chip charge on kills).
    if (!assist && this.allowed('squadLeader')) {
      const inCoop = Boolean(this.ctx.coop?.world);
      if (this.perks.isActive('squadLeader')) {
        this.applySquadLeaderCharge(chips, inCoop);
      } else {
        const span = inCoop ? 5 : 4;
        const count = this.windows.squadLeader.push(now);
        // Count entries within the effective window (4 s solo, 5 s co-op).
        if (count >= 3 && (span >= 5 || this.windows.squadLeader.count(now) >= 3)) {
          if (this.tryGrantFn('squadLeader', now)) {
            this.windows.squadLeader.clear();
            this.applySquadLeaderCharge(chips, inCoop);
          }
        }
      }
    }

    // --- Maker Set 3pc kill hooks ---
    // Kinesis 3pc: kills above 16 m/s instantly refund 35% dash charge.
    if (!assist && e.playerSpeed > 16 && this.hasMaker('kinesis', 3)) {
      const p = player as unknown as { dashCharges?: number };
      if (typeof p.dashCharges === 'number') {
        p.dashCharges = Math.min(MOVE.dashCharges, p.dashCharges + 0.35);
      }
    }

    // Concordat 3pc: kills while teammates are within 22 m recharge active chip +15%.
    if (!assist && this.hasMaker('concordat', 3) && this.teammateNearby(22)) {
      const cur = chips?.current;
      if (cur && chips?.chargeChip) chips.chargeChip(cur, 0, 0.15);
    }
  }

  onHit(enemy: EnemyInstance, damage: DamageInfo, result: DamageResult, now: number): void {
    if (this.applyingBonusHit) return;
    const chips = safeChips(this.ctx);

    // Deadeye chain: headshot hits advance chain; non-headshot bullet/pellet hits reset it.
    if (this.allowed('deadeye') && (damage.type === 'bullet' || damage.type === 'pellet')) {
      if (result.headshot) {
        if (!result.killed) this.advanceDeadeye(now);
      } else {
        this.deadeyeChain = 0;
      }
    }

    // Deadeye piercing rail line when armed & shot connects!
    if (this.perks.isActive('deadeye') && (damage.type === 'bullet' || damage.type === 'pellet')) {
      this.fireDeadeyePierce(enemy, damage);
    }

    // Maker Set bonus damage on hit (Vernier 2pc/3pc, Compliance 3pc, Nullform 3pc, Abattoir 2pc).
    if (!result.killed && enemy.alive && damage.amount > 0) {
      let bonusFrac = 0;
      if (result.headshot && this.hasMaker('vernier', 2)) bonusFrac += 0.2;
      if (this.hasMaker('vernier', 3) && chips?.tag?.isTagged(enemy.uid)) bonusFrac += 0.25;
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

    // Vernier 3pc: headshots charge Vernier chips (Tag / Focus) 50% faster (+1.0 s bonus on top of Tag's 2 s).
    if (result.headshot && this.hasMaker('vernier', 3) && chips?.chargeChip) {
      for (const cid of VERNIER_CHIPS) {
        if (this.cachedChips.includes(cid)) chips.chargeChip(cid, 1.0);
      }
    }
  }

  onHeadshot(now: number): void {
    const chips = safeChips(this.ctx);
    // Vernier 3pc extra charge on headshot kill too.
    if (this.hasMaker('vernier', 3) && chips?.chargeChip) {
      for (const cid of VERNIER_CHIPS) {
        if (this.cachedChips.includes(cid)) chips.chargeChip(cid, 1.0);
      }
    }
    void now;
  }

  onSevered(): void {
    // Abattoir 3pc: severing a limb heals +8 HP & extends active Abattoir streaks by +1.5 s.
    if (!this.hasMaker('abattoir', 3)) return;
    this.ctx.player.heal(8);
    for (const id of ABATTOIR_STREAKS) {
      if (this.perks.isActive(id)) this.perks.extend(id, 1.5);
    }
  }

  onExecuted(enemy: EnemyInstance, now: number): void {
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
    return (
      e.damage.source === 'cook_off' &&
      hasSynergy('chainCookOff', this.loadout.fitted, this.cachedChips)
    );
  }

  // --- Per-Frame Update -----------------------------------------------------------------------

  update(realDt: number, now: number): void {
    this.syncMakers();
    const player = this.ctx.player;
    const chips = safeChips(this.ctx);

    // Rampage damage-taken monitor (take >=35 damage within 4 s OR drop below 55% HP).
    const curHp = player.health ?? 100;
    const maxHp = Math.max(1, player.maxHealth ?? 100);
    if (curHp < this.lastPlayerHp) {
      const lost = this.lastPlayerHp - curHp;
      this.damageTakenWindow.push({ at: now, amount: lost });
    }
    this.lastPlayerHp = curHp;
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
    const wm = this.ctx.weapons.modifiers as unknown as Record<string, unknown>;
    wm.meleeSpeed = m.meleeSpeed;
    wm.meleeDamage = m.meleeDamage;
    wm.blastDamage = m.blastDamage;
    wm.deadeyeArmed = this.perks.isActive('deadeye');
    if (this.perks.isActive('deadeye')) {
      const prev = typeof wm.nextShotMult === 'number' ? wm.nextShotMult : 1;
      wm.nextShotMult = Math.max(prev, 1.6 * this.effOf('deadeye'));
    }

    void realDt;
  }

  // --- HUD Streak Trigger Progress Pills ------------------------------------------------------

  /**
   * Populates `out` with live trigger progress or rearm countdowns for every fitted Streak Implant
   * that is not currently active (e.g. "BUTCHER 3/5", "DEADEYE 2/3", "BLOOD THIRST 12s").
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
          current = this.windows.momentum.count(now);
          need = 3;
          break;
        case 'squadLeader':
          current = this.windows.squadLeader.count(now);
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
        out.push({
          id,
          label: def.label,
          color: def.color,
          current: Math.min(current, need),
          need: Math.max(1, need),
          rearming: rearmLeft,
        });
      }
    }
  }

  // --- Reset ----------------------------------------------------------------------------------

  reset(): void {
    for (const w of Object.values(this.windows)) w.clear();
    this.deadeyeChain = 0;
    this.damageTakenWindow.length = 0;
    this.lastPlayerHp = this.ctx.player.health ?? 100;
    this.nullformAmbushArmed = false;
    this.applyingBonusHit = false;
    (this.ctx.player as { keepMomentum?: boolean }).keepMomentum = false;
    this.syncMakers();
  }

  // --- Internal Helpers -----------------------------------------------------------------------

  private onPrisonerInterrogated(): void {
    if (!this.allowed('interrogator')) return;
    const now = this.ctx.time.realElapsed;
    if (!this.tryGrantFn('interrogator', now)) return;

    const eff = this.effOf('interrogator');
    const player = this.ctx.player;
    const hpFrac = (player.health ?? 100) / Math.max(1, player.maxHealth ?? 100);
    const armorCap = (player as { armorCap?: number }).armorCap ?? MOVE.maxArmor;
    const armFrac = (player.armor ?? 0) / Math.max(1, armorCap);
    const ammo = typeof this.ctx.weapons.ammo === 'function' ? this.ctx.weapons.ammo() : null;
    const ammoFrac = ammo && ammo.maxReserve > 0 ? ammo.reserve / ammo.maxReserve : 1;

    if (ammoFrac <= hpFrac && ammoFrac <= armFrac) {
      this.ctx.weapons.addAmmo(0.35 * eff);
      this.ctx.hud.callout?.('INTERROGATOR · +35% AMMO EXTRACTED');
    } else if (armFrac <= hpFrac) {
      player.addArmor(Math.round(45 * eff));
      this.ctx.hud.callout?.(`INTERROGATOR · +${Math.round(45 * eff)} ARMOUR EXTRACTED`);
    } else {
      player.heal(Math.round(40 * eff));
      this.ctx.hud.callout?.(`INTERROGATOR · +${Math.round(40 * eff)} HP EXTRACTED`);
    }
  }

  private onWeaponFired(e: { weapon: string }): void {
    const player = this.ctx.player;
    // Frenzy forward lunge boost on melee swing!
    if (this.perks.isActive('frenzy') && SWORD.test(e.weapon)) {
      _fwd.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
      const lunge = 7.5 * this.effOf('frenzy');
      player.velocity.addScaledVector(_fwd, lunge);
    }

    // Consume Deadeye armed round on bullet weapon fire (after hit events for synchronous raycasts, or end immediately on next shot).
    if (this.perks.isActive('deadeye') && !SWORD.test(e.weapon)) {
      this.perks.stop('deadeye');
      const wm = this.ctx.weapons.modifiers as unknown as { nextShotMult?: number; deadeyeArmed?: boolean };
      wm.deadeyeArmed = false;
      if (wm.nextShotMult !== undefined && wm.nextShotMult <= 2.2) wm.nextShotMult = undefined;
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
    let best: EnemyInstance | null = null;
    let bestD2 = 24 * 24;
    for (const e of this.ctx.enemies.alive) {
      if (!e.alive || e.uid === killed.uid) continue;
      if (chips.tag.isTagged(e.uid)) continue;
      const d2 = e.position.distanceToSquared(killed.position);
      if (d2 < bestD2) {
        bestD2 = d2;
        best = e;
      }
    }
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
    const eff = this.effOf('deadeye');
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
    const pierceDmg = Math.max(25, damage.amount * 1.6 * eff);
    let hits = 0;
    this.applyingBonusHit = true;
    try {
      for (const e of this.ctx.enemies.alive) {
        if (!e.alive || e.uid === primary.uid || hits >= 12) continue;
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
      if (!e.alive || e.uid === killed.uid) continue;
      if (e.position.distanceToSquared(killed.position) > r2) continue;
      const s = soldierOf(e) as { morale?: number; fate?: string } | undefined;
      if (!s || typeof s.morale !== 'number') continue;
      s.morale = Math.max(0, s.morale - shock);
      if (s.morale <= 12 && !s.fate) s.fate = 'surrender';
    }
  }

  private applyUnseenBonus(chips: ChipsAccess | null): void {
    const eff = this.effOf('unseen');
    if (chips?.phase?.extend && (chips.phase.active || chips.phase.breaking)) {
      chips.phase.extend(1.5 * eff);
    }
    this.ctx.weapons.addAmmo(0.4 * eff);
  }

  private applySquadLeaderCharge(chips: ChipsAccess | null, inCoop: boolean): void {
    const eff = this.effOf('squadLeader');
    const share = (inCoop ? 0.15 : 0.20) * eff;
    const cur = chips?.current;
    if (cur && chips?.chargeChip) {
      chips.chargeChip(cur, 0, share);
    }
    if (inCoop) {
      this.ctx.events.emit('uplink:pulse', {
        origin: this.ctx.player.position.clone(),
        radius: 20,
        share,
      });
    }
  }

  private teammateNearby(radius: number): boolean {
    const coop = this.ctx.coop as { world?: { remotes?: Iterable<{ position?: THREE.Vector3; alive?: boolean }> } } | undefined;
    const remotes = coop?.world?.remotes;
    if (!remotes) return false;
    const r2 = radius * radius;
    for (const r of remotes) {
      if (r.alive === false || !r.position) continue;
      if (r.position.distanceToSquared(this.ctx.player.position) <= r2) return true;
    }
    return false;
  }
}
