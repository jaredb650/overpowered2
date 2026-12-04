/**
 * What lies on the map to be picked up (docs/proposals/pvp.md section 4): power weapon pads, capsule pads, the weapons the
 * dead leave behind, and jump pads.
 *
 *   Tier 1 pad   back 45 s after it is taken
 *   Tier 2 pad   back after 75 s
 *   Tier 3 pod   back after 120 s, and the whole map is told 15 s before it lands ('telegraph', then 'ready')
 *   capsules     health, armor, ammo, overcharge, speed. Never time warp: nothing slows time in PVP.
 *   dropped      a dead carrier's power weapon lies where they fell with the rounds it had left, for 25 s
 *   jump pads    a player who steps on one leaves with the pad's velocity
 *
 * Rules that hold everywhere here:
 *   - A player carries at most two power weapons (`PVP_VITALS.maxCarriedPickups`).
 *   - A power weapon comes with all the rounds it will ever have. An ammo crate fills the three loadout guns and gives one
 *     grenade; it never touches a power weapon.
 *   - Walking over a pad takes what is on it. With both hands full, a pickup request swaps the weapon in hand for it.
 *
 * An id on the wire (`PvpPickupState.id`) is the pad's index in the layout's list of its kind; a dropped weapon has an id of
 * its own. `drainChanged()` gives only what changed since it was last asked, so a busy map sends a few rows, not eighty.
 */
import type { WeaponId } from '../../src/core/gameplay';
import {
  PVP_CAPSULES, PVP_PICKUP_TIERS, PVP_PICKUP_WEAPONS, PVP_PLAYER_MAX_ARMOR, PVP_PLAYER_MAX_HP, PVP_VITALS, PVP_WEAPON_STATS,
} from '../../src/pvp/balance';
import type {
  CapsulePad, JumpPadDef, PvpCapsuleKind, PvpMapLayout, PvpPickupState, PvpPickupTier, PvpPickupWeaponId, WeaponPickupPad,
} from '../../src/pvp/types';

/** Seconds a dropped weapon lies: its 20 s under the beam (`PVP_VITALS.droppedWeaponSec`) and 5 more while it fades. */
export const DROPPED_WEAPON_SEC = 25;
/** Seconds the map is told before a Tier 3 pod lands. */
export const ORBITAL_TELEGRAPH_SEC = PVP_PICKUP_TIERS[3].telegraphSec;
/** Metres from a pad's centre that count as standing on it, and how far above or below it. */
export const PICKUP_RADIUS_M = 1.6;
export const PICKUP_HEIGHT_M = 2.2;
/** Metres from which a pickup request is honoured. */
export const PICKUP_REQUEST_M = 3.2;
/** The most armor a big armor capsule (Heavy Armor) leaves a player with. */
export const HEAVY_ARMOR_CAP = 100;
/** What the big health capsule (Mega Health) and the big armor one give. */
export const BIG_CAPSULE_AMOUNT = 100;
/** Seconds a Tier 2 pad waits before its first weapon. Tier 1 is there from the start; a Tier 3 pod takes its whole 120 s. */
export const TIER2_FIRST_SEC = 30;
/** The most weapons that lie dropped at once. The oldest goes when one more falls. */
export const MAX_DROPPED = 48;
const JUMP_PAD_COOLDOWN_MS = 500;

/** A power weapon in a player's hands: what is in it and what is left besides. There is no refill. */
export interface CarriedWeapon { weapon: PvpPickupWeaponId; mag: number; reserve: number }

/** What the pickups read and write of a player. The server's player record fits it as it is. */
export interface PickupActor {
  readonly slot: number;
  readonly alive: boolean;
  /** The floor under the feet. */
  readonly pos: number[];
  vel: number[];
  readonly vehicleSlot: number;
  /** The gun in hand. */
  readonly weaponId: WeaponId | null;
  hp: number;
  armor: number;
  carried: CarriedWeapon[];
  overchargeUntilMs: number;
  speedUntilMs: number;
  /** The server time a jump pad last threw them. */
  jumpPadAtMs: number;
}

export interface PickupHost {
  readonly timeMs: number;
  actors(): Iterable<PickupActor>;
  /** Fills the three loadout guns and adds one grenade. False if the player needed none of it: the crate stays. */
  refillAmmo(actor: PickupActor): boolean;
  /** The Council, to the whole map. */
  announce(text: string): void;
  /** 0..1. */
  random(): number;
  onTaken?(actor: PickupActor, what: PvpPickupState): void;
  onLaunch?(actor: PickupActor, pad: JumpPadDef): void;
}

export interface PickupOptions {
  /** False: no power weapons at all (the Instagib mutator). Capsules and jump pads still work. */
  weapons?: boolean;
  /** Seconds before the first weapon of each tier. Unset: 0, `TIER2_FIRST_SEC`, and the Tier 3 respawn time. */
  firstSec?: Partial<Record<PvpPickupTier, number>>;
}

interface WeaponPad {
  index: number;
  def: WeaponPickupPad;
  tier: PvpPickupTier;
  weapon: PvpPickupWeaponId;
  state: 'ready' | 'respawning' | 'telegraph' | 'gone';
  timerMs: number;
  /** Where in a pad's rotation it is. */
  turn: number;
  dirty: boolean;
}

interface CapsuleSpot {
  index: number;
  def: CapsulePad;
  state: 'ready' | 'respawning';
  timerMs: number;
  dirty: boolean;
}

export interface DroppedWeapon {
  id: number;
  weapon: PvpPickupWeaponId;
  ammo: number;
  pos: [number, number, number];
  timerMs: number;
  /** Armor that comes with it: a Procurement Pod's. 0: none. */
  armor: number;
  /** The player who may not pick it straight back up, and until when. */
  notSlot: number;
  notUntilMs: number;
  gone: boolean;
  dirty: boolean;
}

const WEAPON_NAMES: Readonly<Record<PvpPickupWeaponId, string>> = {
  awl: 'AWL', mgl: 'MGL', satchel: 'SATCHEL CHARGES', kiln: 'KILN', stakegun: 'STAKEGUN', gaff: 'GAFF', rocket: 'ROCKET LAUNCHER',
  quiver: 'QUIVER', piledriver: 'PILEDRIVER', buzzsaw: 'TROMMEL', autoclave: 'AUTOCLAVE', sabot: 'SABOT', autocannon: 'AUTOCANNON',
  lance: 'LANCE', howitzer: 'HOWITZER', metalstorm: 'METALSTORM', mattock: 'MATTOCK', auger: 'AUGER',
};

const near = (a: readonly number[], b: readonly number[], radius: number, height: number): boolean =>
  Math.abs(a[1]! - b[1]!) <= height && Math.hypot(a[0]! - b[0]!, a[2]! - b[2]!) <= radius;

/** Every round a carried weapon has left. */
export const carriedAmmo = (w: CarriedWeapon): number => w.mag + w.reserve;

export const isPickupWeapon = (id: unknown): id is PvpPickupWeaponId => typeof id === 'string' && Object.hasOwn(PVP_PICKUP_WEAPONS, id);

export class PickupSystem {
  readonly pads: WeaponPad[];
  readonly capsules: CapsuleSpot[];
  readonly dropped: DroppedWeapon[] = [];
  readonly jumpPads: readonly JumpPadDef[];
  private nextDropId = 1;
  private readonly weaponsOn: boolean;

  constructor(readonly layout: PvpMapLayout, private readonly host: PickupHost, private readonly opts: PickupOptions = {}) {
    this.weaponsOn = opts.weapons !== false;
    this.pads = layout.weaponPickups.map((def, index) => ({
      index, def, tier: def.tier, weapon: 'awl' as PvpPickupWeaponId, state: 'ready' as const, timerMs: 0, turn: 0, dirty: true,
    }));
    this.capsules = layout.capsules.map((def, index) => ({ index, def, state: 'ready' as const, timerMs: 0, dirty: true }));
    this.jumpPads = layout.jumpPads ?? [];
    this.reset();
  }

  /** A new match: every pad back to how a match starts, nothing lying on the ground. */
  reset(): void {
    for (const pad of this.pads) {
      pad.turn = 0;
      pad.weapon = this.draw(pad);
      pad.dirty = true;
      if (!this.weaponsOn) { pad.state = 'gone'; pad.timerMs = 0; continue; }
      const first = this.opts.firstSec?.[pad.tier] ?? (pad.tier === 1 ? 0 : pad.tier === 2 ? TIER2_FIRST_SEC : this.respawnSec(pad));
      pad.timerMs = Math.max(0, first) * 1000;
      pad.state = pad.timerMs <= 0 ? 'ready' : pad.tier === 3 && pad.timerMs <= ORBITAL_TELEGRAPH_SEC * 1000 ? 'telegraph' : 'respawning';
    }
    for (const c of this.capsules) { c.state = 'ready'; c.timerMs = 0; c.dirty = true; }
    this.dropped.length = 0;
  }

  private respawnSec(pad: WeaponPad): number {
    return pad.def.respawnSec ?? PVP_PICKUP_TIERS[pad.tier].respawnSec;
  }

  /** The weapon a pad holds next: its own, the next of its rotation, or one of its tier drawn at random. */
  private draw(pad: WeaponPad): PvpPickupWeaponId {
    const rotation = (pad.def as { rotation?: readonly PvpPickupWeaponId[] }).rotation;
    if (rotation && rotation.length > 0) return rotation[pad.turn++ % rotation.length]!;
    if (pad.def.weapon !== 'random') return pad.def.weapon;
    const pool = PVP_PICKUP_TIERS[pad.tier].weapons;
    return pool[Math.floor(this.host.random() * pool.length) % pool.length]!;
  }

  /** One tick: the timers, the pod's 15 s of warning, whoever is standing on something, and the jump pads. */
  step(dtMs: number): void {
    const host = this.host;
    for (const pad of this.pads) {
      if (pad.state === 'ready' || pad.state === 'gone') continue;
      pad.timerMs -= dtMs;
      if (pad.tier === 3 && pad.state === 'respawning' && pad.timerMs <= ORBITAL_TELEGRAPH_SEC * 1000) {
        pad.state = 'telegraph';
        pad.dirty = true;
        host.announce(`ORBITAL DROP: ${WEAPON_NAMES[pad.weapon]} INBOUND (${Math.max(1, Math.ceil(pad.timerMs / 1000))}s)`);
      }
      if (pad.timerMs <= 0) {
        pad.timerMs = 0;
        pad.state = 'ready';
        pad.dirty = true;
        if (pad.tier === 3) host.announce(`ORBITAL DROP: ${WEAPON_NAMES[pad.weapon]} HAS LANDED`);
      }
    }
    for (const c of this.capsules) {
      if (c.state === 'ready') continue;
      c.timerMs -= dtMs;
      if (c.timerMs <= 0) { c.timerMs = 0; c.state = 'ready'; c.dirty = true; }
    }
    for (const d of this.dropped) {
      if (d.gone) continue;
      d.timerMs -= dtMs;
      if (d.timerMs <= 0) { d.gone = true; d.dirty = true; }
    }

    for (const actor of host.actors()) {
      if (!actor.alive || actor.vehicleSlot >= 0) continue;
      for (const pad of this.pads) {
        if (pad.state === 'ready' && near(actor.pos, pad.def.pos, PICKUP_RADIUS_M, PICKUP_HEIGHT_M)) this.takePad(actor, pad, false);
      }
      for (const c of this.capsules) {
        if (c.state === 'ready' && near(actor.pos, c.def.pos, PICKUP_RADIUS_M, PICKUP_HEIGHT_M)) this.takeCapsule(actor, c);
      }
      for (const d of this.dropped) {
        if (d.gone || (d.notSlot === actor.slot && host.timeMs < d.notUntilMs)) continue;
        if (near(actor.pos, d.pos, PICKUP_RADIUS_M, PICKUP_HEIGHT_M)) this.takeDropped(actor, d, false);
      }
      for (const pad of this.jumpPads) {
        if (host.timeMs - actor.jumpPadAtMs < JUMP_PAD_COOLDOWN_MS) break;
        if (!near(actor.pos, pad.pos, pad.radius, 1.6)) continue;
        actor.vel[0] = pad.velocity[0]; actor.vel[1] = pad.velocity[1]; actor.vel[2] = pad.velocity[2];
        actor.jumpPadAtMs = host.timeMs;
        host.onLaunch?.(actor, pad);
      }
    }
  }

  /**
   * Puts a power weapon in a player's hands. 'have': they hold one already with at least a full issue. 'full': both hands
   * are taken. With `swap`, a full player drops the power weapon in hand (or their first) and takes this one instead.
   */
  give(actor: PickupActor, weapon: PvpPickupWeaponId, ammo: number, swap = false): 'taken' | 'have' | 'full' {
    const issue = PVP_WEAPON_STATS[weapon].pvpPickupAmmo;
    const held = actor.carried.find(w => w.weapon === weapon);
    if (held) {
      // Rounds off the ground top a weapon up to what it came with, never past it.
      const total = carriedAmmo(held);
      if (total >= issue) return 'have';
      held.reserve += Math.min(ammo, issue - total);
      return 'taken';
    }
    if (actor.carried.length >= PVP_VITALS.maxCarriedPickups) {
      if (!swap) return 'full';
      const out = actor.carried.find(w => w.weapon === actor.weaponId) ?? actor.carried[0]!;
      actor.carried.splice(actor.carried.indexOf(out), 1);
      if (carriedAmmo(out) > 0) this.drop(out.weapon, carriedAmmo(out), actor.pos, { notSlot: actor.slot });
    }
    const size = PVP_WEAPON_STATS[weapon].magSize > 0 ? PVP_WEAPON_STATS[weapon].magSize : ammo;
    const mag = Math.min(size, ammo);
    actor.carried.push({ weapon, mag, reserve: ammo - mag });
    return 'taken';
  }

  private takePad(actor: PickupActor, pad: WeaponPad, swap: boolean): boolean {
    if (this.give(actor, pad.weapon, PVP_WEAPON_STATS[pad.weapon].pvpPickupAmmo, swap) !== 'taken') return false;
    const taken = this.padState(pad);
    pad.state = 'respawning';
    pad.timerMs = this.respawnSec(pad) * 1000;
    pad.weapon = this.draw(pad);
    pad.dirty = true;
    // A pod with less than its warning to wait is announced at once.
    if (pad.tier === 3 && pad.timerMs <= ORBITAL_TELEGRAPH_SEC * 1000) pad.state = 'telegraph';
    this.host.onTaken?.(actor, taken);
    return true;
  }

  private takeDropped(actor: PickupActor, d: DroppedWeapon, swap: boolean): boolean {
    const got = this.give(actor, d.weapon, d.ammo, swap);
    // The armor of a Procurement Pod goes to whoever opens it, even one who could not use the gun.
    const armor = d.armor > 0 && actor.armor < HEAVY_ARMOR_CAP;
    if (got !== 'taken' && !armor) return false;
    if (armor) actor.armor = Math.min(HEAVY_ARMOR_CAP, actor.armor + d.armor);
    const taken = this.droppedState(d);
    if (got === 'taken') { d.gone = true; } else { d.armor = 0; }
    d.dirty = true;
    this.host.onTaken?.(actor, taken);
    return true;
  }

  private takeCapsule(actor: PickupActor, c: CapsuleSpot): boolean {
    const kind = c.def.kind;
    const def = PVP_CAPSULES[kind];
    const big = (c.def as { big?: boolean }).big === true;
    const now = this.host.timeMs;
    switch (kind) {
      case 'health': {
        const cap = big ? PVP_VITALS.overhealCap : PVP_PLAYER_MAX_HP;
        if (actor.hp >= cap) return false;
        actor.hp = Math.min(cap, actor.hp + (big ? BIG_CAPSULE_AMOUNT : def.amount));
        break;
      }
      case 'armor': {
        const cap = big ? HEAVY_ARMOR_CAP : Math.max(PVP_PLAYER_MAX_ARMOR, def.amount);
        if (actor.armor >= cap) return false;
        actor.armor = Math.min(cap, actor.armor + (big ? BIG_CAPSULE_AMOUNT : def.amount));
        break;
      }
      case 'ammo':
        // The loadout guns and a grenade. Never a power weapon: those have what they came with.
        if (!this.host.refillAmmo(actor)) return false;
        break;
      case 'overcharge':
        actor.overchargeUntilMs = now + def.durationSec * 1000;
        break;
      case 'speed':
        actor.speedUntilMs = now + def.durationSec * 1000;
        break;
    }
    const taken = this.capsuleState(c);
    c.state = 'respawning';
    c.timerMs = (c.def.respawnSec ?? def.respawnSec) * 1000;
    c.dirty = true;
    this.host.onTaken?.(actor, taken);
    return true;
  }

  /**
   * A player asks for a pickup by name (the [E] prompt). They must be alive, on foot and within reach of it. A weapon
   * asked for with both hands full is swapped for the one in hand.
   */
  request(actor: PickupActor, kind: PvpPickupState['kind'], id: number): boolean {
    if (!actor.alive || actor.vehicleSlot >= 0) return false;
    if (kind === 'weapon' || kind === 'orbital') {
      const pad = this.pads[id];
      if (!pad || pad.state !== 'ready' || !near(actor.pos, pad.def.pos, PICKUP_REQUEST_M, PICKUP_HEIGHT_M + 0.6)) return false;
      return this.takePad(actor, pad, true);
    }
    if (kind === 'capsule') {
      const c = this.capsules[id];
      if (!c || c.state !== 'ready' || !near(actor.pos, c.def.pos, PICKUP_REQUEST_M, PICKUP_HEIGHT_M + 0.6)) return false;
      return this.takeCapsule(actor, c);
    }
    const d = this.dropped.find(x => x.id === id && !x.gone);
    if (!d || !near(actor.pos, d.pos, PICKUP_REQUEST_M, PICKUP_HEIGHT_M + 0.6)) return false;
    // What a player has just put down is not handed straight back to them, by walking over it or by asking: without this a
    // swap is undone by the next request, and the one after undoes that.
    if (d.notSlot === actor.slot && this.host.timeMs < d.notUntilMs) return false;
    return this.takeDropped(actor, d, true);
  }

  /** Leaves a weapon on the ground. Returns its id. */
  drop(
    weapon: PvpPickupWeaponId, ammo: number, pos: readonly number[], opts: { lifeSec?: number; armor?: number; notSlot?: number } = {},
  ): number {
    const id = this.nextDropId;
    this.nextDropId = this.nextDropId >= 0xfffe ? 1 : this.nextDropId + 1;
    // The oldest goes to make room, and the clients are told it went.
    const live = this.dropped.filter(d => !d.gone);
    if (live.length >= MAX_DROPPED) { live[0]!.gone = true; live[0]!.dirty = true; }
    this.dropped.push({
      id, weapon, ammo: Math.max(0, Math.round(ammo)), pos: [pos[0]!, pos[1]!, pos[2]!],
      timerMs: (opts.lifeSec ?? DROPPED_WEAPON_SEC) * 1000, armor: opts.armor ?? 0, notSlot: opts.notSlot ?? -1,
      notUntilMs: this.host.timeMs + 1500, gone: false, dirty: true,
    });
    return id;
  }

  /**
   * A carrier died: every power weapon they held falls where they fell, with the rounds it had left, and lies for 25 s.
   * An empty one is not worth dropping. Returns the ids of what fell.
   */
  dropCarried(actor: PickupActor, pos: readonly number[] = actor.pos): number[] {
    const ids: number[] = [];
    actor.carried.forEach((w, i) => {
      const ammo = carriedAmmo(w);
      // Side by side, so two weapons are not one pile.
      if (ammo > 0) ids.push(this.drop(w.weapon, ammo, [pos[0]! + (i === 0 ? 0 : 0.9), pos[1]!, pos[2]! + (i === 0 ? 0 : 0.4)]));
    });
    actor.carried.length = 0;
    return ids;
  }

  /** Makes a pad ready now: an admin's hand, or a test's. */
  forceReady(kind: 'weapon' | 'capsule', id: number): void {
    const spot = kind === 'weapon' ? this.pads[id] : this.capsules[id];
    if (!spot) return;
    spot.state = 'ready';
    spot.timerMs = 0;
    spot.dirty = true;
  }

  private padState(pad: WeaponPad): PvpPickupState {
    return {
      id: pad.index, kind: pad.tier === 3 ? 'orbital' : 'weapon', state: pad.state, weapon: pad.weapon, capsule: null,
      ammo: PVP_WEAPON_STATS[pad.weapon].pvpPickupAmmo, timerMs: Math.max(0, Math.round(pad.timerMs)),
      pos: [pad.def.pos[0], pad.def.pos[1], pad.def.pos[2]],
    };
  }

  private capsuleState(c: CapsuleSpot): PvpPickupState {
    return {
      id: c.index, kind: 'capsule', state: c.state, weapon: null, capsule: c.def.kind as PvpCapsuleKind, ammo: 0,
      timerMs: Math.max(0, Math.round(c.timerMs)), pos: [c.def.pos[0], c.def.pos[1], c.def.pos[2]],
    };
  }

  private droppedState(d: DroppedWeapon): PvpPickupState {
    return {
      id: d.id, kind: 'dropped', state: d.gone ? 'gone' : 'ready', weapon: d.weapon, capsule: d.armor > 0 ? 'armor' : null, ammo: d.ammo,
      timerMs: Math.max(0, Math.round(d.timerMs)), pos: [d.pos[0], d.pos[1], d.pos[2]],
    };
  }

  /** Everything, for a client that has just joined. */
  all(): PvpPickupState[] {
    return [
      ...this.pads.map(p => this.padState(p)), ...this.capsules.map(c => this.capsuleState(c)),
      ...this.dropped.filter(d => !d.gone).map(d => this.droppedState(d)),
    ];
  }

  /** Only what changed since this was last called. A weapon that has gone is reported once, then forgotten. */
  drainChanged(): PvpPickupState[] {
    const out: PvpPickupState[] = [];
    for (const p of this.pads) if (p.dirty) { p.dirty = false; out.push(this.padState(p)); }
    for (const c of this.capsules) if (c.dirty) { c.dirty = false; out.push(this.capsuleState(c)); }
    let keep = 0;
    for (const d of this.dropped) {
      if (d.dirty) { d.dirty = false; out.push(this.droppedState(d)); }
      if (!d.gone) this.dropped[keep++] = d;
    }
    this.dropped.length = keep;
    return out;
  }
}
