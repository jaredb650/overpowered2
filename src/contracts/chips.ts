/**
 * Brain chips, key T (docs/proposals/implants-v2.md section 2): 15 active tactical and analytical abilities.
 *
 * Slot economy: 2 brain chip slots open at run start (Sonar issued in slot 1, slot 2 open), up to 4 slots total
 * (Slot 3: 1,600 cr / wave 6; Slot 4: 2,800 cr / wave 12).
 * With >=2 chips fitted, tap T to use the active chip, hold T (0.32 s) to cycle to the next chip.
 * (Gun Kata keeps its hold-T charge / tap-T switch behaviour.)
 *
 * Play-based recharge: performing a chip's matching combat action immediately trims its cooldown (or adds Focus meter)
 * and pulses the HUD chip badge.
 */
import type * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { isExecutionSource, type EnemyInstance, type KillEvent } from '../core/gameplay';
import type { MakerId } from '../progression/implants';
import { SONAR_ALIVE_DOWN_COLOR, SONAR_DEAD_COLOR, type Sonar } from './sonar';
import { highlightEnemyVision } from '../vehicles/vision';
import { KATA } from '../weapons/kata';
import type { TagChip } from './tag';
import type { ScrambleChip } from './scramble';
import type { PhaseChip } from './chipsTactical';

export type ChipId =
  | 'sonar' | 'headlamp' | 'thermal' | 'tag' | 'focus' | 'kata'
  | 'scramble' | 'decoy' | 'bloodhound' | 'cookOff' | 'dread'
  | 'strafingRun' | 'phase' | 'bulwark' | 'blink' | 'uplink';

/** Alias kept for campaign mission loadout typing; `'thermal'` is a first-class v2 ChipId (no migration needed). */
export type LegacyChipId = ChipId;

/** Returns a valid v2 `ChipId` or `null`. */
export function migrateChipId(id: string): ChipId | null {
  return Object.hasOwn(CHIPS, id) ? (id as ChipId) : null;
}

export interface ChipDef {
  id: ChipId;
  name: string;
  maker: MakerId;
  /** Credits. 0: issued. */
  price: number;
  /** Crucible wave that must be cleared before sale. */
  wave: number;
  /** Badge & highlight colour. */
  color: string;
  /** Base cooldown in seconds (0 if toggleable like Thermal or meter-driven like Focus). */
  cooldown: number;
  /** Active effect duration in seconds (0 if toggleable or instantaneous). */
  duration: number;
  /** Maximum charges stored (Blink has 2; others have 1). */
  charges?: number;
  /** Human-readable play-based recharge rule for the Procurement card. */
  recharge: string;
  /** What T does with it, for the shop card. */
  does: string;
  lore: string;
}

/**
 * Environmental heat sources highlighted while Thermal Vision is toggled on
 * (powered bulbs, security cameras, and live breakers — e.g. `src/campaign/chancery.ts`).
 */
export interface ThermalSources {
  readonly hot: readonly THREE.Object3D[];
  readonly warm: readonly THREE.Object3D[];
}

export type ThermalSourceProvider = () => ThermalSources;

/** Highlight palette used by Thermal and the Distraint Frame Sensor Cockpit (`src/frame/cockpitSensor.ts`). */
export const THERMAL = {
  enemyColor: '#ffffff',
  enemyFarColor: '#d8d8d8',
  /** Standing hostile outline colour for the redesigned on-foot Thermal brain chip (warm amber vs RED downed-alive / GREY dead). */
  outlineColor: '#ffaa28',
  visibleFill: 0.88,
  range: 32,
} as const;

/** Focus: on-demand slow motion, on a meter that drains while it runs and fills again after. */
export const FOCUS = {
  /** World speed while active. */
  scale: 0.35,
  /** Seconds of player time a full meter lasts. */
  seconds: 4,
  /** Seconds from empty to full. */
  refill: 18,
  /** Seconds after stopping before refill resumes. */
  delay: 1.5,
  /** Minimum meter share required to start. */
  start: 0.25,
  fadeIn: 0.12,
  fadeOut: 0.25,
} as const;

/** Seconds T has to be held, with >=2 chips fitted, to cycle to the next chip. Shorter is a tap. */
export const HOLD_SWITCH = 0.32;

export const CHIPS: Readonly<Record<ChipId, ChipDef>> = {
  sonar: {
    id: 'sonar', name: 'Sonar', maker: 'concordat', price: 0, wave: 0, color: 'var(--cold)',
    cooldown: 8, duration: 4,
    recharge: '−1.5 s per kill on a revealed enemy',
    does: 'Tap: sweeps the whole site through walls for 4 s with dead-or-alive readout — cyan standing, RED ragdolled alive/rising, GREY dead corpses. 8 s CD (3 s if ≤3 left).',
    lore: 'Issued. A tap on the helmet and the whole site answers, sorted into standing, pretending, and paperwork.',
  },
  headlamp: {
    id: 'headlamp', name: 'Headlamp', maker: 'vernier', price: 350, wave: 0, color: '#fff0c8',
    cooldown: 0, duration: 0,
    recharge: '',
    does: 'Tap: toggles wide twin-beam headlights on or off (starts on when fitted). Lights up everything in front of you regardless of the weapon in hand, with no cooldown.',
    lore: 'Twin wide-angle floods wired straight into the cranial socket. Leaves both hands free and turns every dark corridor into an inspection.',
  },
  thermal: {
    id: 'thermal', name: 'Thermal', maker: 'vernier', price: 1900, wave: 5, color: '#ff5a36',
    cooldown: 0, duration: 0,
    recharge: '',
    does: 'Tap: toggles continuous through-wall enemy vision on or off (no black-hot wash). Outlines every enemy with target brackets and dead-or-alive readout — amber standing, RED ragdolled alive/rising, GREY dead corpses.',
    lore: 'Superior Sonar that never clocks out. Outlines every warm body behind concrete and sorts the standing from the pretending from the invoice-ready.',
  },
  tag: {
    id: 'tag', name: 'Tag', maker: 'vernier', price: 900, wave: 1, color: '#ffe04a',
    cooldown: 18, duration: 15,
    recharge: '−2.5 s per headshot',
    does: 'Tap: opens a 15 s tagging visor. Hold crosshair on an enemy for 0.5 s to tag them until death: wall-penetrating HP, armour plates, weak spots & vitals. Shared with teammates; +50% kill credits.',
    lore: 'Point at the problem for half a second and the Council files a full anatomical audit—health, plates, and where to invoice next.',
  },
  focus: {
    id: 'focus', name: 'Focus', maker: 'vernier', price: 2200, wave: 6, color: '#ffc14a',
    cooldown: 0, duration: FOCUS.seconds,
    recharge: '+10% meter per headshot kill',
    does: `Tap: the world at ${FOCUS.scale}x while you move at full speed, on a ${FOCUS.seconds} s meter (${FOCUS.refill} s refill). Co-op slows the team with notice.`,
    lore: 'A brain chip that makes everyone else slow. It cannot make them stupid; the Council sells that separately, to the other side.',
  },
  kata: {
    id: 'kata', name: 'Gun Kata', maker: 'kinesis', price: 2600, wave: 10, color: '#ff3d6e',
    cooldown: KATA.cooldown, duration: 0,
    recharge: '−1.5 s per akimbo kill',
    does: `Hold T with akimbo guns: locks every enemy within ${KATA.radius} m in sight and fires a headshot burst at ${KATA.charge} s charge. ${KATA.cooldown} s CD. Tap T cycles brain chips.`,
    lore: 'Statistical analysis of ten thousand firefights, written behind the eyes. Requires two guns. The Council requires two signatures.',
  },
  scramble: {
    id: 'scramble', name: 'Scramble', maker: 'compliance', price: 1800, wave: 5, color: '#e040ff',
    cooldown: 20, duration: 0,
    recharge: '−5.0 s per execution',
    does: 'Tap: overloads aimed target’s brainstem (45 m) with a RANDOM unpredictable outcome (grenade suicide, sidearm self-shot, friendly fire, panic sprint; tanks turn allied or crew bails; aircraft turn allied or kamikaze). Also Tags target.',
    lore: 'Transmits an unapproved firmware patch directly into the target’s brainstem. The warranty covers none of the six known outcomes.',
  },
  decoy: {
    id: 'decoy', name: 'Decoy', maker: 'nullform', price: 1100, wave: 2, color: '#39e0ff',
    cooldown: 16, duration: 10,
    recharge: '−2.0 s per dash within 5 m of an enemy',
    does: 'Tap: projects a shimmering contractor hologram ahead for 10 s (180 HP) that draws enemy fire and attention within 24 m. Explodes if Blast Boots or Blast Lining is fitted.',
    lore: 'A light-field intern who draws fire, holds the lane, and never files a workers’ compensation claim.',
  },
  bloodhound: {
    id: 'bloodhound', name: 'Bloodhound', maker: 'abattoir', price: 1200, wave: 3, color: '#ff2442',
    cooldown: 18, duration: 14,
    recharge: '−1.5 s per limb severed',
    does: 'Tap: for 14 s, wounded enemies leave glowing crimson floor trails and bleed out 2.5x faster (+6 HP/s baseline bleed).',
    lore: 'Maps every open artery in the building and encourages gravity to finish the sentence.',
  },
  cookOff: {
    id: 'cookOff', name: 'Cook Off', maker: 'kiln', price: 1900, wave: 6, color: '#ff7020',
    cooldown: 22, duration: 0,
    recharge: '−2.5 s per explosive kill',
    does: 'Tap: deterministically detonates every enemy grenade and ammo pouch within 22 m (110 dmg, 3.5 m blast each, staggered cap 12). Feeds Chain Reaction.',
    lore: 'Sends a polite induction pulse to every fuse and magazine in the room. Results are uniform, reproducible, and loud.',
  },
  dread: {
    id: 'dread', name: 'Dread', maker: 'compliance', price: 1500, wave: 4, color: '#b44cff',
    cooldown: 22, duration: 7,
    recharge: '−2.0 s per brutal kill (gib/slice/execution)',
    does: 'Tap: broadcasts compliance horror over enemy radio (26 m): drops morale −55 and spikes dread +35, panicking/routing human squads and scattering swarm units.',
    lore: 'Plays thirty seconds of the Council’s quarterly audit over the enemy squad frequency. Morale collapses on contact.',
  },
  strafingRun: {
    id: 'strafingRun', name: 'Strafing Run', maker: 'aetherlift', price: 2100, wave: 8, color: '#45d4ff',
    cooldown: 24, duration: 7,
    recharge: '−2.0 s per airborne kill',
    does: 'Tap: for 7 s, every bullet or pellet hit you land while airborne spawns a 2.8 m / 55 dmg explosion on impact (shares global 6 blasts/frame cap).',
    lore: 'Authorises close air support from whichever altitude you happen to be jumping from.',
  },
  phase: {
    id: 'phase', name: 'Phase', maker: 'nullform', price: 2000, wave: 7, color: '#8ad8ff',
    cooldown: 20, duration: 4,
    recharge: '−2.5 s per unseen kill',
    does: 'Tap: turns you invisible for 4 s (enemies lose sight & aggro). Your first shot out of Phase breaks cloak and deals 3x damage (respects 6x global cap).',
    lore: 'Steps you four seconds out of optical compliance. The first round back into reality arrives with accrued interest.',
  },
  bulwark: {
    id: 'bulwark', name: 'Bulwark', maker: 'rampart', price: 1400, wave: 4, color: '#5ca8ff',
    cooldown: 20, duration: 12,
    recharge: '−1.0 s per 40 damage absorbed or taken',
    does: 'Tap: deploys a 3.6 m × 2.3 m one-way ballistic shield wall (600 HP, 12 s) that blocks enemy fire while letting player and teammate shots pass cleanly.',
    lore: 'One-way ballistic compliance glass. Their arguments stop on the front; yours proceed unopposed.',
  },
  blink: {
    id: 'blink', name: 'Blink', maker: 'kinesis', price: 1700, wave: 5, color: '#60fff0',
    cooldown: 6, duration: 0, charges: 2,
    recharge: '−1.5 s per kill above 18 m/s',
    does: 'Tap: instant teleport up to 16 m along your aim ray (2 charges, 6 s CD each), stopping cleanly before walls and preserving momentum.',
    lore: 'Removes the corridor between where you are and where you would rather be. Billing continues during transit.',
  },
  uplink: {
    id: 'uplink', name: 'Uplink', maker: 'concordat', price: 1300, wave: 3, color: '#4cffb0',
    cooldown: 14, duration: 0,
    recharge: '−2.0 s per teammate assist or nearby kill',
    does: 'Passive: shares your Sonar dead/alive readout and all Tags onto every teammate’s screen. Tap: 24 m pulse restoring +25% brain chip charge to nearby teammates (marks 3 nearest in solo).',
    lore: 'Shares your visor feed with the rest of the team, so everyone can make the same mistake at the same time.',
  },
};

export const CHIP_ORDER: readonly ChipId[] = [
  'sonar', 'headlamp', 'tag', 'decoy', 'bloodhound', 'uplink', 'bulwark', 'dread',
  'blink', 'scramble', 'thermal', 'cookOff', 'focus', 'phase', 'strafingRun', 'kata',
];

export const CHIP_START_SLOTS = 2;
export const CHIP_SLOTS = 4;

export interface ChipSlotWare {
  price: number;
  wave: number;
  lore: string;
}

/** Chip slots 1 & 2 are open at start; slots 3 & 4 are for sale. */
export const CHIP_SLOT_WARES: readonly ChipSlotWare[] = [
  { price: 0, wave: 0, lore: 'Issued. Primary cranial socket.' },
  { price: 0, wave: 0, lore: 'Issued. Secondary cranial socket. Hold T to cycle brain chips.' },
  { price: 1600, wave: 6, lore: 'A third socket behind the ear. Hold T cycles cleanly through every fitted brain chip.' },
  { price: 2800, wave: 12, lore: 'Fourth and final cranial socket. Your skull now carries more firmware than the drop ship.' },
];

/** Legacy export pointing to the first purchasable chip slot (slot 3). */
export const CHIP_SLOT = CHIP_SLOT_WARES[2]!;

/** What a run owns and has fitted, slot by slot. */
export class ChipRack {
  readonly owned = new Set<ChipId>();
  /** In slot order. Never longer than `slots`. */
  readonly fitted: ChipId[] = [];
  slots = CHIP_START_SLOTS;
  private thermalSourcesProvider: ThermalSourceProvider | null = null;
  private readonly listeners: (() => void)[] = [];

  constructor() {
    this.reset();
  }

  onChange(fn: () => void): void {
    this.listeners.push(fn);
  }

  private changed(): void {
    for (const fn of this.listeners) fn();
  }

  reset(): void {
    this.owned.clear();
    this.owned.add('sonar');
    this.fitted.length = 0;
    this.fitted.push('sonar');
    this.slots = CHIP_START_SLOTS;
    this.changed();
  }

  /** Optional environmental heat-source provider (powered bulbs, cameras, breakers) highlighted while Thermal is on. */
  setThermalSources(provider: ThermalSourceProvider | null): void {
    this.thermalSourcesProvider = provider;
  }

  get thermalSources(): ThermalSourceProvider | null {
    return this.thermalSourcesProvider;
  }

  grant(id: LegacyChipId | string): ChipId | null {
    const clean = migrateChipId(id);
    if (!clean) return null;
    if (!this.owned.has(clean)) {
      this.owned.add(clean);
      this.changed();
    }
    return clean;
  }

  /** The chip fitting `id` would take out: none with a free slot, else the one in the last slot. */
  replaces(id: LegacyChipId | string): ChipId | null {
    const clean = migrateChipId(id);
    if (!clean) return null;
    if (this.fitted.includes(clean) || this.fitted.length < this.slots) return null;
    return this.fitted[this.slots - 1] ?? null;
  }

  /** Fits `id` (granting ownership), into a free slot or replacing the last slot; or removes it. */
  fit(id: LegacyChipId | string, on: boolean): void {
    const clean = migrateChipId(id);
    if (!clean) return;
    const at = this.fitted.indexOf(clean);
    if (!on) {
      if (at >= 0) {
        this.fitted.splice(at, 1);
        this.changed();
      }
      return;
    }
    this.owned.add(clean);
    if (at >= 0) return;
    if (this.fitted.length >= this.slots) this.fitted[this.slots - 1] = clean;
    else this.fitted.push(clean);
    this.changed();
  }

  openSlot(): boolean {
    if (this.slots >= CHIP_SLOTS) return false;
    this.slots++;
    this.changed();
    return true;
  }

  has(id: ChipId): boolean {
    return this.fitted.includes(id);
  }
}

/** What the HUD's T badge shows. */
export interface ChipBadge {
  name: string;
  color: string;
  /** Lit: ready to use, or running. A dark plate otherwise. */
  lit: boolean;
  /** Seconds, a percentage, ON, charge count, or empty when ready. */
  text: string;
  /** 0..1 along the bottom: a cooldown refilling, active duration draining, or the focus meter. */
  fill: number;
  /** Chips fitted, and which is in hand, for the pips. */
  count: number;
  index: number;
  /** Brief flash (0..1) when play-based recharge trims cooldown. */
  chargePulse?: number;
}

/** Handler interface implemented by Phase 2/3 brain chip controllers. */
export interface ChipHandler {
  /** Called when the player taps T with this chip active. Return true if activation succeeded & should consume CD/charge. */
  activate(): boolean;
  /** Optional per-frame tick while playing. */
  update?(dt: number): void;
  /** Optional drop on player death or unequip. */
  drop?(): void;
  /** Optional full reset on run start. */
  reset?(): void;
  /** Optional custom active timer (seconds remaining) for badge display. */
  readonly activeRemaining?: number;
  /** Optional custom active duration (seconds total) for badge display. */
  readonly activeDuration?: number;
}

declare module '../core/contracts' {
  interface GameEvents {
    /** Emitted whenever a v2 brain chip activates. */
    'chip:used': { id: ChipId };
    /** Emitted when play-based recharge trims a chip's cooldown or adds meter. */
    'chip:charged': { id: ChipId; amount: number };
    /** Emitted whenever the Headlamp brain chip turns on or off (co-op widens teammate torch). */
    'headlamp:tap': { on: boolean };
  }
}

export class Chips {
  readonly rack: ChipRack;
  /** The slot in hand. */
  index = 0;
  /** True while the redesigned Thermal Vision chip is toggled on (continuous through-wall outlines + brackets). */
  thermal = false;
  /** True while the Headlamp brain chip is switched on (wide twin-beam headlights, starts on when fitted). */
  headlamp = false;
  private headlampFitted = false;
  focus = false;
  /** Focus meter 0..1. */
  meter = 1;
  /** Seconds until Focus meter refills. */
  private rest = 0;
  /** Seconds until Gun Kata works again. */
  kataWait = 0;
  /** Gun Kata's charge while T is held, 0 to 1; -1 when not charging. */
  kataCharge = -1;
  private kataNo: string | null = null;
  private beats = 0;
  readonly kataLit: EnemyInstance[] = [];
  private readonly kataMeshes: THREE.Object3D[] = [];
  private held = 0;
  private switched = false;

  /** Generic cooldown remaining (seconds) for v2 chips. */
  readonly cooldowns = new Map<ChipId, number>();
  /** Generic active window remaining (seconds) for v2 chips without a custom handler timer. */
  readonly actives = new Map<ChipId, number>();
  /** Stored charges for multi-charge chips like Blink. */
  readonly charges = new Map<ChipId, number>();
  /** Registered runtime handlers for Phase 2/3 chips. */
  private readonly handlers = new Map<ChipId, ChipHandler>();
  /** The same, as two arrays walked by index every frame (a Map's `for of` builds an entry array a step). */
  private readonly handlerIds: ChipId[] = [];
  private readonly handlerList: ChipHandler[] = [];
  /** Brief flash timer for play-based recharge HUD feedback. */
  private chargePulse = 0;
  /** The chips other systems reach through the rack (set by contracts/index.ts; absent in bare test rigs). */
  tag?: TagChip;
  scramble?: ScrambleChip;
  phase?: PhaseChip;

  readonly badge: ChipBadge = {
    name: 'Sonar', color: CHIPS.sonar.color, lit: true, text: '', fill: 0, count: 1, index: 0, chargePulse: 0,
  };

  constructor(private readonly ctx: Ctx, readonly sonar: Sonar, rack = new ChipRack()) {
    this.rack = rack;
    this.initCharges();
    this.rack.onChange(() => this.syncHeadlampFit());
    this.syncHeadlampFit();
    ctx.events.on('player:died', () => this.drop());
    this.wirePlayRecharge();
  }

  /** Fitting the Headlamp switches it on straight away; taking it out turns it off. */
  private syncHeadlampFit(): void {
    const fitted = this.rack.fitted.includes('headlamp');
    if (fitted && !this.headlampFitted) {
      this.headlampFitted = true;
      if (this.ctx.player.alive) this.setHeadlamp(true, true);
    } else if (!fitted && this.headlampFitted) {
      this.headlampFitted = false;
      this.setHeadlamp(false, true);
    }
  }

  private initCharges(): void {
    this.charges.clear();
    for (const id of CHIP_ORDER) {
      const max = CHIPS[id].charges;
      if (max && max > 1) this.charges.set(id, max);
    }
  }

  /** Registers a Phase 2/3 runtime handler for a Brain Chip. */
  registerHandler(id: ChipId, handler: ChipHandler): void {
    const at = this.handlerIds.indexOf(id);
    if (at >= 0) this.handlerList[at] = handler;
    else {
      this.handlerIds.push(id);
      this.handlerList.push(handler);
    }
    this.handlers.set(id, handler);
  }

  /** Optional environmental heat-source provider highlighted while Thermal Vision is toggled on. */
  setThermalSources(provider: ThermalSourceProvider | null): void {
    this.rack.setThermalSources(provider);
  }

  get current(): ChipId | null {
    return this.rack.fitted[this.index] ?? null;
  }

  /** Selects a fitted brain chip into hand (used by campaign mission loadouts so T immediately fires it). */
  select(id: ChipId): boolean {
    const i = this.rack.fitted.indexOf(id);
    if (i < 0) return false;
    this.index = i;
    return true;
  }

  /** Trims cooldown (seconds) or adds meter for a fitted chip via play-based recharge. */
  chargeChip(id: ChipId, seconds: number, meterShare = 0): void {
    if (!this.rack.fitted.includes(id)) return;
    if (id === 'thermal' || id === 'headlamp') return;
    let changed = false;
    if (id === 'sonar') {
      if (this.sonar.trimCooldown(seconds)) changed = true;
    } else if (id === 'focus') {
      if (this.meter < 1 && meterShare > 0) {
        this.meter = Math.min(1, this.meter + meterShare);
        changed = true;
      }
    } else if (id === 'kata') {
      if (this.kataWait > 0) {
        this.kataWait = Math.max(0, this.kataWait - seconds);
        changed = true;
      }
    } else {
      const cur = this.cooldowns.get(id) ?? 0;
      if (cur > 0) {
        const next = Math.max(0, cur - seconds);
        const maxCharges = CHIPS[id].charges ?? 1;
        if (next === 0 && maxCharges > 1) {
          const have = this.charges.get(id) ?? 0;
          if (have < maxCharges) {
            this.charges.set(id, have + 1);
            this.cooldowns.set(id, have + 1 < maxCharges ? CHIPS[id].cooldown : 0);
          } else {
            this.cooldowns.set(id, 0);
          }
        } else {
          this.cooldowns.set(id, next);
        }
        changed = true;
      }
    }
    if (changed) {
      this.chargePulse = 1;
      this.ctx.events.emit('chip:charged', { id, amount: meterShare || seconds });
    }
  }

  /** Adds a fractional charge (0..1 of full cooldown/meter) to every fitted chip (Uplink / Squad Leader). */
  chargeAllFitted(fraction: number): void {
    for (const id of this.rack.fitted) {
      if (id === 'thermal' || id === 'headlamp') continue;
      const cd = CHIPS[id].cooldown;
      if (id === 'focus') this.chargeChip('focus', 0, fraction);
      else this.chargeChip(id, Math.max(1, cd * fraction));
    }
  }

  /** Subscribes to combat events to drive play-based recharge for fitted Brain Chips. */
  private wirePlayRecharge(): void {
    const { events } = this.ctx;
    events.on('enemy:hit', e => {
      if (e.result.headshot && this.rack.fitted.includes('tag')) {
        // Vernier 3pc accelerates Vernier chip headshot recharge by 50% (handled via multiplier hook if present).
        this.chargeChip('tag', 2.5);
      }
    });
    events.on('enemy:severed', () => {
      if (this.rack.fitted.includes('bloodhound')) this.chargeChip('bloodhound', 1.5);
    });
    // A surrendered soldier can be finished by ordinary damage. Named finishers are credited on the kill itself.
    events.on('enemy:executed', ({ kill }) => {
      if (isExecutionSource(kill.damage.source) || this.ctx.coop?.world?.notMine(kill.enemy)) return;
      if (this.rack.fitted.includes('scramble')) this.chargeChip('scramble', 5);
      if (!kill.gibbed && !kill.sliced && this.rack.fitted.includes('dread')) this.chargeChip('dread', 2);
    });
    events.on('enemy:killed', (e: KillEvent) => {
      if (this.sonar.live > 0 && this.rack.fitted.includes('sonar')) this.chargeChip('sonar', 1.5);
      if (e.headshot && this.rack.fitted.includes('focus')) this.chargeChip('focus', 0, 0.1);
      if (this.ctx.weapons?.akimbo && this.rack.fitted.includes('kata')) this.chargeChip('kata', 1.5);
      if (isExecutionSource(e.damage.source) && this.rack.fitted.includes('scramble')) this.chargeChip('scramble', 5.0);
      if (e.damage.type === 'explosive' && this.rack.fitted.includes('cookOff')) this.chargeChip('cookOff', 2.5);
      if ((e.gibbed || e.sliced || isExecutionSource(e.damage.source)) && this.rack.fitted.includes('dread')) this.chargeChip('dread', 2.0);
      if (e.playerAirborne && this.rack.fitted.includes('strafingRun')) this.chargeChip('strafingRun', 2.0);
      if (e.playerSpeed > 18 && this.rack.fitted.includes('blink')) this.chargeChip('blink', 1.5);
    });
  }

  /** Cooldown remaining (seconds) for `id`. */
  cooldownOf(id: ChipId): number {
    if (id === 'sonar') return this.sonar.wait;
    if (id === 'thermal' || id === 'headlamp') return 0;
    if (id === 'kata') return this.kataWait;
    return this.cooldowns.get(id) ?? 0;
  }

  /** Active effect time remaining (seconds) for `id`. */
  activeOf(id: ChipId): number {
    if (id === 'sonar') return this.sonar.live;
    if (id === 'thermal') return this.thermal ? 1 : 0;
    if (id === 'headlamp') return this.headlamp ? 1 : 0;
    if (id === 'focus') return this.focus ? this.meter * FOCUS.seconds : 0;
    const h = this.handlers.get(id);
    if (h?.activeRemaining !== undefined) return h.activeRemaining;
    return this.actives.get(id) ?? 0;
  }

  /** Toggles continuous through-wall Thermal Vision (outlines + VehicleVision brackets + red-alive / grey-dead, no black-hot grade). */
  setThermal(on: boolean): void {
    const { audio, events, player } = this.ctx;
    if (on === this.thermal) return;
    if (on && !player.alive) {
      audio.play('ui_error');
      return;
    }
    this.thermal = on;
    audio.play(on ? 'thermal_activate' : 'ui_toggle');
    events.emit('thermal:tap', { on });
    if (on) events.emit('chip:used', { id: 'thermal' });
  }

  /** Toggles the Headlamp brain chip's wide twin-beam headlights on or off (works with any weapon out, no cooldown). */
  setHeadlamp(on: boolean, silent = false): void {
    const { audio, events, player } = this.ctx;
    if (on === this.headlamp) return;
    if (on && !player.alive) {
      if (!silent) audio.play('ui_error');
      return;
    }
    this.headlamp = on;
    if (!silent) audio.play('ui_toggle');
    events.emit('headlamp:tap', { on });
    if (on && !silent) events.emit('chip:used', { id: 'headlamp' });
  }

  /** Triggers the given chip as if the player tapped T while holding it. */
  activateChip(id: ChipId): boolean {
    if (!this.ctx.player.alive) {
      this.ctx.audio.play('ui_error');
      return false;
    }
    if (id === 'thermal') {
      this.setThermal(!this.thermal);
      return this.thermal;
    }
    if (id === 'headlamp') {
      this.setHeadlamp(!this.headlamp);
      return this.headlamp;
    }
    if (id === 'focus') {
      this.setFocus(!this.focus);
      return this.focus;
    }
    if (id === 'sonar' || id === 'kata') return false;

    const def = CHIPS[id];
    const maxCharges = def.charges ?? 1;
    if (maxCharges > 1) {
      const have = this.charges.get(id) ?? maxCharges;
      if (have <= 0) {
        this.ctx.audio.play('ui_error');
        return false;
      }
    } else if ((this.cooldowns.get(id) ?? 0) > 0) {
      this.ctx.audio.play('ui_error');
      return false;
    }

    const handler = this.handlers.get(id);
    if (handler) {
      if (!handler.activate()) {
        this.ctx.audio.play('ui_error');
        return false;
      }
    } else {
      // Framework fallback before Phase 2/3 handler is registered: start active window + callout.
      this.ctx.audio.play('ui_toggle');
      this.ctx.hud.callout?.(def.name.toUpperCase());
    }

    if (maxCharges > 1) {
      const have = (this.charges.get(id) ?? maxCharges) - 1;
      this.charges.set(id, Math.max(0, have));
      if ((this.cooldowns.get(id) ?? 0) <= 0) this.cooldowns.set(id, def.cooldown);
    } else {
      this.cooldowns.set(id, def.cooldown);
    }
    if (def.duration > 0) this.actives.set(id, def.duration);
    this.ctx.events.emit('chip:used', { id });
    return true;
  }

  update(): void {
    const { input, time } = this.ctx;
    const n = this.rack.fitted.length;
    if (this.index >= n) this.index = 0;

    // Stop any running chip that the shop took out.
    if (this.thermal && !this.rack.fitted.includes('thermal')) this.setThermal(false);
    if (this.headlamp && !this.rack.fitted.includes('headlamp')) this.setHeadlamp(false, true);
    if (this.focus && !this.rack.fitted.includes('focus')) this.setFocus(false);
    for (let i = 0; i < this.handlerIds.length; i++) {
      const id = this.handlerIds[i]!;
      if (!this.rack.fitted.includes(id)) {
        this.handlerList[i]!.drop?.();
        this.actives.delete(id);
      }
    }

    let tap = false;
    if (this.kataCharge >= 0 && this.current !== 'kata') this.kataCharge = -1;
    if (this.current === 'kata') {
      this.kataKey(n);
    } else if (n < 2) {
      tap = input.pressed('sonar');
    } else {
      if (input.pressed('sonar')) {
        this.held = 0;
        // A seat owns a press that begins there (the Frame uses it for target lock).
        // Keep its release consumed even if the pilot disembarks while holding the key.
        this.switched = this.ctx.player.parked;
      }
      if (input.isDown('sonar')) {
        this.held += time.realDt;
        if (!this.switched && this.held >= HOLD_SWITCH) {
          this.switched = true;
          this.next();
        }
      }
      if (input.released('sonar') && !this.switched) tap = true;
    }

    // A parked player (a seat, a cutscene, an execution: enemies/outpost/executions) starts no brain chip.
    if (this.ctx.player.parked) tap = false;
    const cur = this.current;
    if (tap) {
      if (cur === null) this.ctx.audio.play('ui_error');
      else if (cur === 'thermal') this.setThermal(!this.thermal);
      else if (cur === 'headlamp') this.setHeadlamp(!this.headlamp);
      else if (cur === 'focus') this.setFocus(!this.focus);
      else if (cur !== 'sonar' && cur !== 'kata') this.activateChip(cur);
    }

    const dt = time.playerDt;
    this.kataWait = Math.max(0, this.kataWait - dt);
    this.chargePulse = Math.max(0, this.chargePulse - time.realDt * 2.5);
    this.tickTimers(dt);
    this.sonar.update(tap && cur === 'sonar');
    if (this.thermal && !this.ctx.player.parked) {
      highlightEnemyVision(this.ctx, {
        enemyColor: THERMAL.outlineColor,
        strength: 1,
        visibleFill: 0.16,
        deadOrAlive: true,
        downedColor: SONAR_ALIVE_DOWN_COLOR,
        downedVisibleFill: 0.34,
        corpses: this.sonar.readCorpses(),
        deadColor: SONAR_DEAD_COLOR,
        deadStrength: 0.65,
        deadVisibleFill: 0.14,
        sources: this.rack.thermalSources?.() ?? null,
      });
    }
    this.updateFocus(dt);
    for (let i = 0; i < this.handlerIds.length; i++) {
      if (this.rack.fitted.includes(this.handlerIds[i]!)) this.handlerList[i]!.update?.(dt);
    }
    this.updateBadge();
  }

  private tickTimers(dt: number): void {
    for (let i = 0; i < CHIP_ORDER.length; i++) {
      const id = CHIP_ORDER[i]!;
      const cd = this.cooldowns.get(id) ?? 0;
      if (cd <= 0) continue;
      const next = Math.max(0, cd - dt);
      const maxCharges = CHIPS[id].charges ?? 1;
      if (next === 0 && maxCharges > 1) {
        const have = this.charges.get(id) ?? 0;
        if (have < maxCharges) {
          const gained = have + 1;
          this.charges.set(id, gained);
          this.cooldowns.set(id, gained < maxCharges ? CHIPS[id].cooldown : 0);
        } else {
          this.cooldowns.set(id, 0);
        }
      } else {
        this.cooldowns.set(id, next);
      }
    }
    for (let i = 0; i < CHIP_ORDER.length; i++) {
      const id = CHIP_ORDER[i]!;
      const rem = this.actives.get(id) ?? 0;
      if (rem <= 0) continue;
      const next = Math.max(0, rem - dt);
      if (next === 0) this.actives.delete(id);
      else this.actives.set(id, next);
    }
  }

  /** Hold T: cycle to the next fitted brain chip. */
  private next(): void {
    const n = this.rack.fitted.length;
    if (n < 2) return;
    this.index = (this.index + 1) % n;
    this.ctx.audio.play('ui_click');
    this.ctx.hud.callout?.(`${CHIPS[this.current!].name.toUpperCase()} BRAIN CHIP`);
  }

  setFocus(on: boolean): void {
    const { audio, time } = this.ctx;
    if (on === this.focus) return;
    const lobbyWalk = !!this.ctx.coop && !this.ctx.coop.world;
    if (on && this.ctx.pvp?.active) {
      audio.play('ui_error');
      this.ctx.hud.callout?.('NO FOCUS BRAIN CHIP IN ARBITRATION');
      return;
    }
    if (on && (lobbyWalk || !this.ctx.player.alive || this.meter < FOCUS.start)) {
      audio.play('ui_error');
      if (lobbyWalk) this.ctx.hud.callout?.('NO FOCUS BRAIN CHIP IN THE LOBBY');
      return;
    }
    this.focus = on;
    if (on) {
      time.pushScale('focus', FOCUS.scale, FOCUS.fadeIn, FOCUS.fadeOut);
      const world = this.ctx.coop?.world;
      if (world && !world.slowHeld('focus')) {
        world.slowRefusal('focus');
        this.focus = false;
        return;
      }
      audio.play('ui_toggle');
    } else {
      time.popScale('focus');
      this.rest = FOCUS.delay;
    }
  }

  private kataKey(n: number): void {
    const { input, time } = this.ctx;
    if (this.ctx.player.parked) return;
    if (input.pressed('sonar')) {
      this.held = 0;
      this.kataNo = this.kataWhyNot();
      if (this.kataNo === null) this.startKata();
      else if (n < 2) this.refuseKata();
    }
    if (input.isDown('sonar')) {
      this.held += time.realDt;
      if (this.kataNo !== null && this.held >= HOLD_SWITCH) this.refuseKata();
    }
    if (input.released('sonar')) {
      if (this.kataCharge >= 0) this.kataCharge = -1;
      if (n >= 2 && this.held < HOLD_SWITCH) this.next();
      this.kataNo = null;
    }
    if (this.kataCharge >= 0) this.chargeKata(time.realDt);
  }

  private kataWhyNot(): string | null {
    if (!this.ctx.player.alive) return 'NOT NOW';
    if (this.kataWait > 0) return `GUN KATA ${Math.ceil(this.kataWait)} S`;
    return this.ctx.weapons.akimbo ? null : 'NEEDS AKIMBO';
  }

  private refuseKata(): void {
    this.ctx.audio.play('ui_error');
    this.ctx.hud.callout?.(this.kataNo ?? 'NOT NOW');
    this.kataNo = null;
  }

  private startKata(): void {
    this.kataCharge = 0;
    this.beats = 0;
  }

  private chargeKata(dt: number): void {
    const { audio, render, weapons } = this.ctx;
    if (!weapons.akimbo || !this.ctx.player.alive) {
      this.kataCharge = -1;
      this.kataNo = weapons.akimbo ? 'NOT NOW' : 'NEEDS AKIMBO';
      this.refuseKata();
      return;
    }
    this.kataCharge = Math.min(1, this.kataCharge + dt / KATA.charge);
    if (this.kataCharge >= this.beats * 0.4) {
      audio.play('heartbeat', { pitch: 1 + this.beats * 0.18, volume: 0.6 + this.beats * 0.2 });
      this.beats++;
    }
    const lit = weapons.kataTargets?.(this.kataLit) ?? this.kataLit;
    const meshes = this.kataMeshes;
    meshes.length = 0;
    for (const e of lit) meshes.push(e.char.mesh);
    render.highlight(meshes, KATA.red, 0.45 + 0.55 * this.kataCharge);
    if (this.kataCharge >= 1) {
      this.kataCharge = -1;
      this.kata();
    }
  }

  get kataFocus(): number {
    return Math.max(0, this.kataCharge);
  }

  kata(): void {
    const { audio, hud, render } = this.ctx;
    if (this.kataWait > 0 || !this.ctx.player.alive) {
      audio.play('ui_error');
      return;
    }
    const got = this.ctx.weapons.kata?.() ?? 'noAkimbo';
    if (got !== 'go') {
      audio.play('ui_error');
      hud.callout?.(got === 'noAkimbo' ? 'NEEDS AKIMBO' : got === 'noTargets' ? 'NO TARGETS IN SIGHT' : 'NOT NOW');
      return;
    }
    this.kataWait = KATA.cooldown;
    render.post.flash(CHIPS.kata.color, 0.28, 0.5);
    render.post.chromatic(0.5, 0.35);
    audio.play('ui_toggle', { pitch: 0.7 });
    hud.callout?.('GUN KATA');
    this.ctx.events.emit('chip:kata', {});
    this.ctx.events.emit('chip:used', { id: 'kata' });
  }

  private updateFocus(dt: number): void {
    if (this.focus) {
      const world = this.ctx.coop?.world;
      if (world && !world.slowHeld('focus')) {
        world.slowRefusal('focus');
        this.focus = false;
        this.rest = FOCUS.delay;
        return;
      }
      this.meter = Math.max(0, this.meter - dt / FOCUS.seconds);
      if (this.meter <= 0) this.setFocus(false);
      return;
    }
    if (this.rest > 0) {
      this.rest -= dt;
      return;
    }
    this.meter = Math.min(1, this.meter + dt / FOCUS.refill);
  }

  private updateBadge(): void {
    const b = this.badge;
    const cur = this.current;
    b.count = this.rack.fitted.length;
    b.index = this.index;
    b.chargePulse = this.chargePulse;
    if (cur === null) {
      Object.assign(b, { name: 'No brain chip', color: 'var(--dim)', lit: false, text: '', fill: 0 });
      return;
    }
    const def = CHIPS[cur];
    b.name = def.name;
    b.color = def.color;
    if (cur === 'sonar') {
      const wait = this.sonar.wait;
      b.lit = wait <= 0;
      b.text = b.lit ? '' : String(Math.ceil(wait));
      b.fill = b.lit ? 0 : 1 - wait / Math.max(this.sonar.limit, 0.001);
    } else if (cur === 'thermal') {
      b.lit = this.thermal;
      b.text = this.thermal ? 'ON' : '';
      b.fill = this.thermal ? 1 : 0;
    } else if (cur === 'headlamp') {
      b.lit = this.headlamp;
      b.text = this.headlamp ? 'ON' : '';
      b.fill = this.headlamp ? 1 : 0;
    } else if (cur === 'focus') {
      b.lit = this.focus || this.meter >= FOCUS.start;
      b.text = `${Math.floor(this.meter * 100)}`;
      b.fill = this.meter;
    } else if (cur === 'kata' && this.kataCharge >= 0) {
      b.lit = true;
      b.text = 'HOLD';
      b.fill = this.kataCharge;
    } else if (cur === 'kata') {
      b.lit = this.kataWait <= 0 && this.ctx.weapons.akimbo === true;
      b.text = this.kataWait > 0 ? String(Math.ceil(this.kataWait)) : this.ctx.weapons.akimbo ? '' : 'AKIMBO';
      b.fill = this.kataWait > 0 ? 1 - this.kataWait / KATA.cooldown : 0;
    } else {
      const maxCharges = def.charges ?? 1;
      const activeRem = this.activeOf(cur);
      const cd = this.cooldowns.get(cur) ?? 0;
      if (maxCharges > 1) {
        const have = this.charges.get(cur) ?? maxCharges;
        b.lit = have > 0;
        b.text = have > 0 ? `×${have}` : String(Math.ceil(cd));
        b.fill = cd > 0 ? 1 - cd / Math.max(def.cooldown, 0.001) : 1;
      } else if (activeRem > 0) {
        const dur = this.handlers.get(cur)?.activeDuration ?? def.duration;
        b.lit = true;
        b.text = `${Math.ceil(activeRem)}s`;
        b.fill = dur > 0 ? activeRem / dur : 1;
      } else {
        b.lit = cd <= 0;
        b.text = cd > 0 ? String(Math.ceil(cd)) : '';
        b.fill = cd > 0 ? 1 - cd / Math.max(def.cooldown, 0.001) : 0;
      }
    }
  }

  private drop(): void {
    this.kataCharge = -1;
    this.setThermal(false);
    this.setHeadlamp(false, true);
    this.setFocus(false);
    this.actives.clear();
    for (const h of this.handlers.values()) h.drop?.();
  }

  reset(): void {
    this.rack.reset();
    this.index = 0;
    this.thermal = false;
    this.headlamp = false;
    this.headlampFitted = false;
    if (this.focus) this.ctx.time.popScale('focus');
    this.focus = false;
    this.meter = 1;
    this.rest = 0;
    this.kataWait = 0;
    this.kataCharge = -1;
    this.kataNo = null;
    this.held = 0;
    this.switched = false;
    this.cooldowns.clear();
    this.actives.clear();
    this.initCharges();
    this.chargePulse = 0;
    for (const h of this.handlers.values()) h.reset?.();
    this.sonar.reset();
  }
}
