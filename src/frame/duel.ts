import { clamp } from '../core/math';

/** A full bar breaks stance once. The opening is spent by time, never refreshed by a second barrel.
 * Recovery protects the pilot from another break, but does not protect the hull. */
export class FrameBalance {
  strain = 0;
  stagger = 0;
  guard = 0;
  private delay = 0;

  constructor(readonly duration: number, private readonly recovery: number) {}

  get open(): number { return this.stagger / this.duration; }

  reset(): void { this.strain = this.stagger = this.guard = this.delay = 0; }

  tick(dt: number): void {
    this.guard = Math.max(0, this.guard - dt);
    this.stagger = Math.max(0, this.stagger - dt);
    this.strain = Math.max(0, this.strain - 0.44 * Math.max(0, dt - this.delay));
    this.delay = Math.max(0, this.delay - dt);
  }

  hit(force: number, braced = false): boolean {
    if (this.guard > 0 || !(force > 0)) return false;
    this.delay = 1.35;
    // A committed leap/ram must finish at the advertised spot. Bank the strain for the landing.
    this.strain = Math.min(braced ? 0.98 : 1, this.strain + force);
    if (this.strain < 1) return false;
    this.strain = 0;
    this.stagger = this.duration;
    this.guard = this.duration + this.recovery;
    return true;
  }
}

export interface DuelReadout {
  name: string;
  cue: string;
  strain: number;
  open: number;
}

/** Pressure per connected blow. Pellet and continuous weapons scale by actual damage, never by tick count. */
export function frameImpact(source: string, damage: number): number {
  if (!(damage > 0)) return 0;
  switch (source) {
    case 'frame_bunker_charged': return 1;
    case 'frame_kick': case 'frame_sword_impale': return 0.82;
    case 'frame_charge': case 'frame_shield_bash': return 0.62;
    case 'frame_stomp': return Math.min(0.85, damage / 275);
    case 'frame_backhand': return damage >= 230 ? 0.66 : 0.38;
    case 'frame_bunker_jab': case 'frame_sword': case 'frame_sword_wave': return Math.min(0.68, damage / 700);
    case 'frame_howitzer': return Math.min(1, damage / 550);
    case 'frame_40mm': case 'frame_40mm_ap': case 'frame_rail': case 'frame_arc_needle':
      return Math.min(0.8, damage / 490);
    default: return source.startsWith('frame_') ? Math.min(0.64, damage / 1580) : 0;
  }
}

// Rook also faces pilots on foot. Keep her infantry health pool while separating impact from penetration.
export function capturedPlateShare(source: string): number {
  if (!source.startsWith('frame_')) return 1;
  switch (source) {
    case 'frame_rotary': case 'frame_rotary_airburst':
    case 'frame_vulcan30_he': case 'frame_vulcan30_ap': case 'frame_vulcan30_flak': return 0.1;
    case 'frame_40mm': case 'frame_40mm_ap': case 'frame_flak': return 0.22;
    case 'frame_bunker_jab': case 'frame_bunker_charged': case 'frame_kick': case 'frame_stomp':
    case 'frame_charge': case 'frame_backhand': case 'frame_sword': case 'frame_sword_wave':
    case 'frame_sword_impale': case 'frame_shield_bash': case 'frame_howitzer': return 1;
    default: return 0.35;
  }
}

/** Infantry damage is deliberately low for Rook. Her weapons use anti-armor loads against a piloted Frame. */
export function antiFrameDamage(source: string, amount: number): number {
  switch (source) {
    case 'captured_frame_rotary': return amount * 6;
    case 'captured_frame_cannon': return amount * 4;
    case 'captured_frame_sweep': case 'captured_frame_stomp': return amount * 5;
    case 'captured_frame_missile': return amount * 3;
    default: return amount;
  }
}

export function pilotImpact(source: string, amount: number): number {
  if (!/^(captured_frame_|rival_|orion_)/.test(source)) return 0;
  if (source.endsWith('_rotary')) return amount / 1100;
  return Math.min(1, amount / (/_sweep|_stomp|_ram|_charge|_cleaver|_slam/.test(source) ? 280 : 420));
}

/** Free travel on level ground, in metres. A heavy backhand is the hammer end of a combo. */
export function skidDistance(source: string, damage: number): number {
  if (!(damage > 0)) return 0;
  switch (source) {
    case 'frame_backhand': return damage >= 230 ? 2.8 : 0.85;
    case 'frame_bunker_jab': return 1.35;
    case 'frame_bunker_charged': return 6.4;
    case 'frame_kick': return 4.8;
    case 'frame_charge': return 3.6;
    case 'frame_shield_bash': return 2.6;
    case 'frame_stomp': return Math.min(3, damage / 100);
    case 'frame_sword': return damage >= 480 ? 2.35 : 1.1;
    case 'frame_sword_wave': return 0.7;
    case 'frame_sword_impale': return 3.2;
    case 'frame_melee': return 1.5;
    default: return 0;
  }
}
