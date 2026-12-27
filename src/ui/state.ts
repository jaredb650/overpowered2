/**
 * One defensive read of the game per frame.
 *
 * Widgets never touch ctx directly. Game.ts swaps any unbuilt system for a no-op proxy, and a proxy's fields are
 * callable objects rather than numbers, so every read here is typed-checked once and falls back to a neutral value.
 * That keeps the HUD alive at every stage of the build, and it makes this the only file that knows field names.
 */
import type { ChipBadge } from '../contracts/chips';
import { familyOfSlot } from '../weapons/families';
import { rulesCustom } from '../contracts/crucible';
import { ACTIVE } from '../contracts/select';
import { MOVE } from '../player/tuning';
import { WEAPONS } from '../weapons/data';
import type { Ctx } from '../core/contracts';
import type {
  ActiveEffect, CallInId, EnemyInstance, StreakProgress, WavePhase, WeaponId,
} from '../core/gameplay';

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && v === v ? v : fallback);
const bool = (v: unknown): boolean => v === true;
const str = <T extends string>(v: unknown, fallback: T): T => (typeof v === 'string' ? (v as T) : fallback);

const NO_EFFECTS: readonly ActiveEffect[] = [];
const NO_PROGRESS: readonly StreakProgress[] = [];
const NO_ENEMIES: readonly EnemyInstance[] = [];

/** One breakable part pip on an Overtime boss HUD bar (e.g. Captured Frame's 6 parts). */
export interface OvertimeBossPip {
  id: string;
  label: string;
  health: number;
  maxHealth: number;
  broken: boolean;
  /** Optional status tag (e.g. canopy crack stage 1/3, 2/3). */
  stage?: string;
}

/** HUD snapshot for an Overtime boss (Captured Frame hull + 6 part pips, or compact W.O. Rook bar). */
export interface OvertimeBossHud {
  id: string;
  name: string;
  health: number;
  maxHealth: number;
  armor?: number;
  compact?: boolean;
  pips: readonly OvertimeBossPip[];
}

export class HudState {
  health = 100;
  maxHealth = 100;
  armor = 0;
  maxArmor = MOVE.maxArmor;
  /** Horizontal speed in m/s. */
  speed = 0;
  grounded = true;
  sliding = false;
  wallRunning = false;
  /** Short label for the existing speedometer. */
  traversal = '';
  dashing = false;
  alive = true;
  dashCharges = MOVE.dashCharges;
  /** 0..1 progress of the charge currently refilling. */
  dashRefill = 0;
  /** Jump Jet's tank, 0..1, or -1 with it not fitted. */
  jetFuel = -1;
  jetting = false;

  weapon: WeaponId = 'smg';
  mag = 0;
  magSize = 0;
  reserve = 0;
  maxReserve = 0;
  bottomless = false;
  /** True when the held gun feeds straight from reserve with no reloading (the Kiln's backpack tank). */
  packFed = false;
  reloading = false;
  reloadProgress = 0;
  scoped = false;
  /** 0..1 aim down sights. */
  aim = 0;
  grenades = 0;
  /** 0..1 charge of the Lance or spin of the Buzzsaw. */
  charge = 0;
  /** Cone half-angle in radians. Weapons publish a 0..1 openness, but the shotgun's reticle draws the true cone. */
  spread = 0;
  /** The cone's stretch across and up (the Mattock's duckbill choke: wide and flat), 1 and 1 for a round one. */
  spreadX = 1;
  spreadY = 1;
  /** Which swing of the sword chain comes next, 0 when idle. */
  swordStep = 0;
  /** The second kind of round loaded in the gun in hand, by its name, or ''. */
  ammoMode = '';
  /** Riot shield state for the HUD arm-fatigue meter (hidden unless fitted). */
  shieldFitted = false;
  shieldActive = false;
  shieldFatigue = 0;
  shieldExhausted = false;
  shieldCooldown = 0;
  /** Strain another sword has put on the player's guard, 0..1, and seconds it stays knocked aside. */
  guardStrain = 0;
  guardBroken = 0;

  score = 0;
  kills = 0;
  highScore = 0;
  /** The run is on custom Crucible rules, so it is unranked. */
  customRules = false;
  combo = 0;
  comboTimer = 0;
  multiplier = 1;
  effects: readonly ActiveEffect[] = NO_EFFECTS;
  streakProgress: readonly StreakProgress[] = NO_PROGRESS;
  targeting: CallInId | null = null;
  /** True while a strike aimed here would catch the player. */
  dangerClose = false;

  wave = 0;
  phase: WavePhase = 'intermission';
  nextWaveIn = 0;
  remaining = 0;
  enemies: readonly EnemyInstance[] = NO_ENEMIES;
  overtimeBoss: OvertimeBossHud | null = null;

  stims = 0;
  stimsMax = 5;
  /** 0..1 through an injection, or -1. */
  stimInjecting = -1;

  /** Seconds until the next ping, out of `sonarLimit`. */
  sonarWait = 0;
  sonarLimit = 1;
  /** Seconds the enemies stay lit. */
  sonarLive = 0;
  /** Key T's badge: the brain chip in hand and its state (contracts/chips.ts). Null on a page without contracts. */
  chip: Readonly<ChipBadge> | null = null;

  read(ctx: Ctx): void {
    const p = ctx.player as unknown as Record<string, unknown>;
    this.health = num(p.health, 100);
    this.maxHealth = Math.max(1, num(p.maxHealth, 100));
    this.armor = num(p.armor, 0);
    this.maxArmor = Math.max(1, num(p.armorCap, MOVE.maxArmor));
    this.grounded = bool(p.grounded);
    this.sliding = bool(p.sliding);
    this.wallRunning = bool(p.wallRunning);
    this.dashing = bool(p.dashing);
    switch (p.state) {
      case 'vault': case 'mantle': case 'climb': case 'cling': case 'slam':
        this.traversal = p.state;
        break;
      case 'wallrun':
        this.traversal = num(p.wallFatigue, 0) >= MOVE.wallSlipAt ? 'slip' : 'wall';
        break;
      case 'hang':
        this.traversal = Math.abs(num(p.hangShimmy, 0)) > 0.1 ? 'shimmy' : bool(p.peeking) ? 'peek' : 'hang';
        break;
      case 'pipe':
        this.traversal = num(p.pipeVy, 0) < -0.5 ? 'slide' : 'pipe';
        break;
      case 'roll': case 'perch':
        this.traversal = p.state;
        break;
      default:
        this.traversal = bool(p.dropAssassinating) ? 'dive' : '';
    }
    this.alive = p.alive !== false;
    // The player stores charges as one float that climbs while recharging.
    const charges = num(p.dashCharges, MOVE.dashCharges);
    this.dashCharges = Math.floor(charges);
    this.dashRefill = charges - this.dashCharges;
    const fuelCap = Math.max(0.1, num(p.jetFuelMax, MOVE.jetFuel));
    this.jetFuel = p.jumpJet === true ? Math.min(1, Math.max(0, num(p.jetFuel, 0) / fuelCap)) : -1;
    this.jetting = bool(p.jetting);
    const v = ctx.player.velocity;
    const vx = num(v?.x, 0);
    const vz = num(v?.z, 0);
    this.speed = Math.sqrt(vx * vx + vz * vz);

    const w = ctx.weapons as unknown as Record<string, unknown>;
    this.weapon = str(w.current, 'smg');
    const ammo = typeof w.ammo === 'function' ? ctx.weapons.ammo() : undefined;
    this.mag = num(ammo?.mag, 0);
    // Shield the melee HUD from the rifle's empty-mag warnings without touching the real ammo.
    this.magSize = w.bayonetUp ? 0 : num(ammo?.magSize, 0);
    this.reserve = num(ammo?.reserve, 0);
    this.maxReserve = num(ammo?.maxReserve, 0);
    // A gun with no magazine to count (the satchel pack) reads as the perk does: no count, no reload, never dry.
    this.bottomless = bool(ctx.weapons.modifiers?.bottomlessMag) || WEAPONS[this.weapon]?.bottomless === true;
    this.packFed = bool(w.packFed);
    this.reloading = bool(w.reloading);
    this.reloadProgress = num(w.reloadProgress, 0);
    this.scoped = bool(w.scoped);
    this.aim = num(w.aim, 0);
    this.grenades = num(w.grenades, 0);
    this.charge = num(w.charge, 0);
    // The fitted gun's cone (a barrel or a choke changes it), so the true-cone brackets close on the Pound of Flesh's beam.
    this.spread = num(w.spreadAngle, WEAPONS[this.weapon].spread);
    const shape = w.spreadShape as { x?: unknown; y?: unknown } | undefined;
    this.spreadX = num(shape?.x, 1);
    this.spreadY = num(shape?.y, 1);
    this.swordStep = num(w.swordStep, 0);
    this.ammoMode = str<string>(w.ammoMode, '');
    const sh = (w.shield ?? null) as Record<string, unknown> | null;
    const bg = (w.bladeGuard ?? null) as Record<string, unknown> | null;
    this.guardStrain = num(bg?.strain, 0);
    this.guardBroken = num(bg?.broken, 0);
    this.shieldFitted = bool(sh?.fitted);
    this.shieldActive = bool(sh?.active);
    this.shieldFatigue = num(sh?.fatigue, 0);
    this.shieldExhausted = bool(sh?.exhausted);
    this.shieldCooldown = num(sh?.cooldown, 0);

    const g = ctx.progression as unknown as Record<string, unknown>;
    this.score = num(g.score, 0);
    this.kills = num(g.kills, 0);
    this.highScore = num(g.highScore, 0);
    this.customRules = rulesCustom() || !ACTIVE.ranked;
    this.combo = num(g.combo, 0);
    this.comboTimer = num(g.comboTimer, 0);
    this.multiplier = num(g.multiplier, 1);
    this.effects = Array.isArray(g.effects) ? (g.effects as ActiveEffect[]) : NO_EFFECTS;
    // A getter that refills its list: read it once.
    const progress = g.streakProgress;
    this.streakProgress = Array.isArray(progress) ? (progress as StreakProgress[]) : NO_PROGRESS;
    this.targeting = str<CallInId | ''>(g.targeting, '') || null;
    this.dangerClose = bool(g.dangerClose);
    const kit = (g.stims ?? {}) as Record<string, unknown>;
    this.stims = num(kit.count, 0);
    this.stimsMax = num(kit.max, 5);
    this.stimInjecting = num(kit.injecting, -1);

    const waves = ctx.waves as unknown as Record<string, unknown>;
    this.wave = num(waves.wave, 0);
    this.phase = str(waves.phase, 'intermission');
    this.nextWaveIn = num(waves.nextWaveIn, 0);

    const e = ctx.enemies as unknown as Record<string, unknown>;
    this.remaining = typeof waves.remaining === 'number' ? waves.remaining : num(e.remaining, 0);
    this.enemies = Array.isArray(e.alive) ? (e.alive as EnemyInstance[]) : NO_ENEMIES;
    const otBoss = ctx.campaign?.bossHud ??
      (typeof e.overtimeBossHud === 'function' ? (e.overtimeBossHud as () => unknown)() : e.overtimeBossHud);
    this.overtimeBoss = otBoss && typeof (otBoss as OvertimeBossHud).name === 'string' && Array.isArray((otBoss as OvertimeBossHud).pips)
      ? (otBoss as OvertimeBossHud)
      : null;

    const sonar = ctx.contracts?.sonar as unknown as Record<string, unknown> | undefined;
    this.sonarWait = num(sonar?.wait, 0);
    this.sonarLimit = Math.max(num(sonar?.limit, 1), 0.001);
    this.sonarLive = num(sonar?.live, 0);
    const chip = (ctx.contracts as { chips?: { badge?: ChipBadge } } | undefined)?.chips?.badge;
    this.chip = typeof chip?.name === 'string' ? chip : null;
  }

  hasCallIn(ctx: Ctx, id: CallInId): boolean {
    return ctx.progression.callIns?.has?.(id) === true;
  }

  owns(ctx: Ctx, id: WeaponId): boolean {
    return ctx.weapons.owned?.has?.(id) === true;
  }

  /** The member of a number key's family that the key draws now. Without a weapon system to ask, its first. */
  member(ctx: Ctx, slot: number): WeaponId | undefined {
    const w = ctx.weapons;
    const pick = typeof w.slotMember === 'function' ? w.slotMember(slot) : undefined;
    return typeof pick === 'string' ? pick : familyOfSlot(slot)[0];
  }

  /** Magazine count of any weapon, for the empty pip on the strip. Unknown reads as loaded. */
  loaded(ctx: Ctx, id: WeaponId): boolean {
    const a = typeof ctx.weapons.ammo === 'function' ? ctx.weapons.ammo(id) : undefined;
    return !a || typeof a.mag !== 'number' || a.magSize === 0 || a.mag + a.reserve > 0;
  }
}
