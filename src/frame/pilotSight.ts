/**
 * What the Frame's sight shows of its weapons (drawn by `vehicles/frameSight.ts`): who the pilot is waiting for, what each
 * arm is doing, and the shoulder weapon whose key is held. Read off the weapons' own clocks each frame, never made up.
 */
import { clamp } from '../core/math';
import type { GunnerWeapon } from '../vehicles/hud';
import type { ArmKind, ShoulderKind } from './loadout';
import type { ShoulderCue } from './shoulders/types';

type Kind = ArmKind | ShoulderKind;

/** A weapon's name on the glass, and the word for what it does while it cannot fire. */
export const GLASS_NAMES: Readonly<Record<Kind, readonly [name: string, wait: string]>> = {
  rotary: ['ROTARY', 'VENT'], cannon40: ['40MM', 'RELOAD'], howitzer105: ['105MM', 'RELOAD'], vulcan30: ['30MM', 'VENT'],
  beam: ['RED BEAM', 'COOL'], cluster: ['BOMBLET', 'RELOAD'], shotgun: ['SHOTGUN', 'RELOAD'], grenade: ['60MM GL', 'RELOAD'],
  sword: ['SWORD', 'VENT'], bunker: ['STAKE', 'VENT'], flamer: ['FLAMER', 'REFILL'], plasma: ['PLASMA', 'RELOAD'],
  rail: ['RAIL', 'RELOAD'], shield: ['SHIELD', 'VENT'],
  pod6: ['MISSILE POD', 'RELOAD'], storm: ['IRON STORM', 'RELOAD'], mirv: ['MIRV', 'RELOAD'], wire: ['GUIDED MISSILE', 'RELOAD'],
  mortar: ['MORTAR RACK', 'RELOAD'], fpv: ['FPV HIVE', 'BUILD'], pointdef: ['POINT DEFENCE', 'REFILL'], flares: ['AUTO-FLARES', 'REFILL'],
  twinGrenade: ['TWIN 80MM', 'RELOAD'], laserOrbit: ['LASER ORBITS', 'CHARGE'], arcNeedle: ['ARC NEEDLE', 'CHARGE'],
  plasmaMissiles: ['PLASMA VLS', 'RELOAD'], shoulderGatling: ['ROTARY POD', 'VENT'],
};
export const MOUNT_NAMES = ['L.ARM', 'R.ARM', 'R.SHOULDER', 'L.SHOULDER', 'TOP MOUNT'] as const;
/** These fire themselves: no key to press, and none on their line. */
const AUTOMATIC: ReadonlySet<Kind> = new Set<Kind>(['pointdef', 'flares']);
/** Arms whose meter is a charge being held while they are ready to fire. */
const CHARGED: ReadonlySet<Kind> = new Set<Kind>(['beam', 'plasma', 'rail', 'bunker']);

export const READY_SECONDS = 0.55;
export const KICK_SECONDS = 0.4;
/** A wait too short to need telling when it is over (the Stake Blaster's jab). */
const BRIEF = 1;
/** How long the sight keeps a shoulder weapon's shape after its key is up. */
const LINGER = 0.5;

/** One weapon the pilot is waiting for, or that has just come back. */
export interface Wait {
  /** 0 hidden, 1 waiting, 2 just ready. */
  state: 0 | 1 | 2;
  key: string;
  name: string;
  word: string;
  /** 0..1 of the wait done; -1 for a mount that is knocked out. */
  progress: number;
  /** Seconds to go, or -1 until the clock has been seen to move. */
  left: number;
  /** 1 as the trigger is pulled on it, falling to 0. */
  kick: number;
  /** Seconds left of READY. */
  flash: number;
  waited: number;
}

/** One arm: `level` 0..1 of its magazine, or of the heat it has left; `load` 0..1 through a reload, or -1. */
export interface ArmLine {
  level: number;
  load: number;
  charge: number;
  spin: number;
  /** 1 as a shot leaves it, falling to 0. */
  kick: number;
}

/** The empty magazine and the locked-out heat gun both wait; a tube that takes shells one at a time can fire between them. */
export const mustWait = (row: GunnerWeapon): boolean => (row.reload ?? -1) >= 0 && (row.ammo <= 0 || row.max === 100);

export function stepWait(w: Wait, dt: number, row: GunnerWeapon, kind: Kind, key: string, pressed: boolean, online = true): void {
  w.key = AUTOMATIC.has(kind) ? 'AUTO' : key;
  w.name = GLASS_NAMES[kind][0];
  w.kick = Math.max(0, w.kick - dt / KICK_SECONDS);
  const waiting = online && mustWait(row);
  // The pull that empties it is a shot, not a pull on nothing.
  if (pressed && (waiting ? w.state === 1 : !online) && !AUTOMATIC.has(kind)) w.kick = 1;
  if (waiting) {
    const progress = clamp(row.reload!);
    // Every one of these clocks runs at an even rate, so the last step tells how long is left.
    const step = progress - w.progress;
    if (w.state !== 1 || step < 0) {
      w.left = -1;
      w.waited = 0;
    } else if (dt > 0 && step > 0) w.left = (1 - progress) * dt / step;
    w.waited += dt;
    w.state = 1;
    w.progress = progress;
    w.word = GLASS_NAMES[kind][1];
    return;
  }
  if (!online) {
    w.state = w.kick > 0 ? 1 : 0;
    w.progress = w.left = -1;
    w.word = 'OFFLINE';
    return;
  }
  if (w.state === 1) {
    w.flash = w.waited >= BRIEF && w.progress >= 0 ? READY_SECONDS : 0;
    w.kick = 0;
  }
  w.flash = Math.max(0, w.flash - dt);
  w.state = w.flash > 0 ? 2 : 0;
  w.word = 'READY';
  w.progress = 1;
  w.left = 0;
}

const blankCue = (): ShoulderCue => ({ count: 0, max: 0, level: 0, range: -1, seconds: -1, good: false, word: '', live: false, at: null });

export class PilotSight {
  readonly waits: readonly Wait[] = MOUNT_NAMES.map(() => (
    { state: 0, key: '', name: '', word: '', progress: 1, left: 0, kick: 0, flash: 0, waited: 0 }));
  readonly arms: readonly [ArmLine, ArmLine] = [
    { level: 1, load: -1, charge: 0, spin: 0, kick: 0 }, { level: 1, load: -1, charge: 0, spin: 0, kick: 0 }];
  /** The shoulder the sight has taken the shape of (0..2), or -1. */
  slot = -1;
  kind: ShoulderKind | null = null;
  /** False once the key is up and only the shape lingers. */
  held = false;
  readonly cue: ShoulderCue = blankCue();
  private linger = 0;

  /** A round leaving, or a blade's stroke, by how far the arm is thrown back. */
  shot(side: 0 | 1, metres: number): void {
    const arm = this.arms[side];
    arm.kick = Math.max(arm.kick, clamp(0.35 + metres * 0.6));
  }

  arm(side: 0 | 1, dt: number, row: GunnerWeapon, kind: ArmKind, meter: number, spin: number): void {
    const a = this.arms[side], level = clamp(row.ammo / row.max);
    a.kick = Math.max(0, a.kick - dt * 5);
    // The rotary has no stroke of its own to report: every round it fires is heat.
    if (kind === 'rotary' && level < a.level) a.kick = Math.max(a.kick, 0.45);
    a.load = mustWait(row) ? row.reload! : -1;
    a.level = a.load >= 0 ? 0 : level;
    a.charge = CHARGED.has(kind) && a.load < 0 ? clamp(meter) : 0;
    a.spin = spin;
  }

  /** A held key takes the sight, then a weapon still working with its key up; else the last one goes after a moment. */
  shoulder(dt: number, shoulders: readonly { kind: ShoulderKind; fillCue(cue: ShoulderCue): void }[], down: (slot: number) => boolean): void {
    let next = -1, working = -1;
    this.held = false;
    for (let i = 0; i < shoulders.length; i++) {
      if (down(i) && (next < 0 || i === this.slot)) next = i;
      if (working < 0 && this.read(shoulders[i]!).live) working = i;
    }
    this.held = next >= 0;
    if (next < 0) next = working;
    if (next >= 0) {
      this.slot = next;
      this.linger = LINGER;
    } else if ((this.linger -= dt) <= 0) this.slot = -1;
    const w = shoulders[this.slot];
    if (!w) this.slot = -1;
    this.kind = w?.kind ?? null;
    if (w) this.read(w);
  }

  clear(): void {
    for (const w of this.waits) {
      w.state = 0;
      w.kick = w.flash = w.waited = 0;
      w.progress = 1;
    }
    for (const a of this.arms) a.kick = a.charge = a.spin = 0;
    this.slot = -1;
    this.kind = null;
    this.held = false;
    this.linger = 0;
  }

  private read(w: { fillCue(cue: ShoulderCue): void }): ShoulderCue {
    const c = this.cue;
    c.count = c.max = c.level = 0;
    c.range = c.seconds = -1;
    c.good = c.live = false;
    c.word = '';
    c.at = null;
    w.fillCue(c);
    return c;
  }
}
