/**
 * Generic combat barks & voice line definitions for **TIAMAT** — Council Annihilation Engine (`src/allies/tiamat/lines.ts`).
 *
 * Each line's `id` maps 1:1 to `public/audio/voice/<id>.mp3` (generated via Breeze TTS 2 using `desert_tiamat`)
 * and listed in `public/audio/voice/manifest.json`.
 */
import type { Tone } from '../../enemies/commander/adaptations';

export type TiamatLineKind =
  | 'deploy'
  | 'death'
  | 'eyebeam'
  | 'throw'
  | 'melee'
  | 'vehicle'
  | 'howitzer'
  | 'minigun'
  | 'kill';

export interface TiamatLine {
  readonly id: string;
  readonly kind: TiamatLineKind;
  readonly text: string;
  readonly tone: Tone;
  /** Direction cue used when generating the voice recording via Breeze TTS 2. */
  readonly cue: string;
}

export const TIAMAT_COMBAT_LINES: readonly TiamatLine[] = [
  // ---- Deployment / Arrival ----
  {
    id: 'tiamat.combat.deploy.1',
    kind: 'deploy',
    text: 'TIAMAT has descended! Try not to get crushed under my boots, little contractor!',
    tone: 'smug',
    cue: 'booming theatrical alien warlord arrival, laughing arrogantly',
  },
  {
    id: 'tiamat.combat.deploy.2',
    kind: 'deploy',
    text: 'Behold perfection in gunmetal and flesh! Step aside and witness real carnage!',
    tone: 'smug',
    cue: 'grandiose booming roar, manic pride and mockery',
  },
  {
    id: 'tiamat.combat.deploy.3',
    kind: 'deploy',
    text: 'You actually called me down here?! Good! I was bored of watching through satellites!',
    tone: 'irritated',
    cue: 'booming impatient ogre warlord, delighted by violence',
  },

  // ---- Twin Red Eye-Beams ----
  {
    id: 'tiamat.combat.eyebeam.1',
    kind: 'eyebeam',
    text: 'Stare into the furnace! Twin ocular incineration!',
    tone: 'cracked',
    cue: 'maniacal roaring battle cry, unhinged fury',
  },
  {
    id: 'tiamat.combat.eyebeam.2',
    kind: 'eyebeam',
    text: 'Look into my eyes, insects! Burn to ash!',
    tone: 'cracked',
    cue: 'thunderous snarling rage, booming metallic roar',
  },
  {
    id: 'tiamat.combat.eyebeam.3',
    kind: 'eyebeam',
    text: 'Double red beam! Let us see what melts first!',
    tone: 'smug',
    cue: 'gleeful maniacal warlord roar, booming bass',
  },

  // ---- Grabbing & Throwing Humanoid Enemies ----
  {
    id: 'tiamat.combat.throw.1',
    kind: 'throw',
    text: 'Fly, little meat-sack! See how far you bounce!',
    tone: 'smug',
    cue: 'delighted mocking warlord laugh while hurling someone',
  },
  {
    id: 'tiamat.combat.throw.2',
    kind: 'throw',
    text: 'Catch your friend, vermin! He is coming in hot!',
    tone: 'smug',
    cue: 'booming theatrical mockery, laughing maliciously',
  },
  {
    id: 'tiamat.combat.throw.3',
    kind: 'throw',
    text: 'Hold still! You make an excellent bowling ball!',
    tone: 'smug',
    cue: 'gleeful savage amusement, deep roaring voice',
  },
  {
    id: 'tiamat.combat.throw.4',
    kind: 'throw',
    text: 'Off you go! Tell the sky TIAMAT sent you!',
    tone: 'cracked',
    cue: 'booming triumphant laugh, hurling a soldier across the map',
  },

  // ---- Crowd-Ragdolling Melee Sweeps ----
  {
    id: 'tiamat.combat.melee.1',
    kind: 'melee',
    text: 'Out of my way, vermin! Scatter like chaff!',
    tone: 'irritated',
    cue: 'thunderous roaring swipe, furious booming contempt',
  },
  {
    id: 'tiamat.combat.melee.2',
    kind: 'melee',
    text: 'Too close! Taste my siege claw!',
    tone: 'cracked',
    cue: 'ferocious roaring battle bark, heavy snarling anger',
  },
  {
    id: 'tiamat.combat.melee.3',
    kind: 'melee',
    text: 'Ha! Look at them fly! Soft little creatures!',
    tone: 'smug',
    cue: 'booming cruel laughter, mocking delight',
  },

  // ---- Flipping Enemy Vehicles ----
  {
    id: 'tiamat.combat.vehicle.1',
    kind: 'vehicle',
    text: 'A tin can?! Watch me flip it like a pancake!',
    tone: 'smug',
    cue: 'booming amused scorn, roaring with delight',
  },
  {
    id: 'tiamat.combat.vehicle.2',
    kind: 'vehicle',
    text: 'Cute armor! Upside down it goes!',
    tone: 'smug',
    cue: 'mocking thunderous boast, playful warlord menace',
  },
  {
    id: 'tiamat.combat.vehicle.3',
    kind: 'vehicle',
    text: 'Scrap metal! Flip the whole convoy!',
    tone: 'cracked',
    cue: 'roaring furious glee, booming metallic rage',
  },

  // ---- Shoulder 105 mm Howitzer ----
  {
    id: 'tiamat.combat.howitzer.1',
    kind: 'howitzer',
    text: 'One hundred and five millimetres of Council courtesy!',
    tone: 'smug',
    cue: 'grandiose theatrical booming announcement',
  },
  {
    id: 'tiamat.combat.howitzer.2',
    kind: 'howitzer',
    text: 'Shoulder artillery! Deleting that entire grid square!',
    tone: 'irritated',
    cue: 'booming commanding warlord bark, arrogant fury',
  },

  // ---- 30 mm Arm Minigun ----
  {
    id: 'tiamat.combat.minigun.1',
    kind: 'minigun',
    text: 'Eat thirty millimetres of high-explosive brass!',
    tone: 'cracked',
    cue: 'maniacal roaring war cry over heavy gunfire',
  },
  {
    id: 'tiamat.combat.minigun.2',
    kind: 'minigun',
    text: 'Spin it up! Turn them into confetti!',
    tone: 'smug',
    cue: 'gleeful roaring violence, booming bass voice',
  },

  // ---- Multi-Kill / Mayhem Celebration ----
  {
    id: 'tiamat.combat.kill.1',
    kind: 'kill',
    text: 'Magnificent! Look at the red mist!',
    tone: 'smug',
    cue: 'booming theatrical admiration of carnage, deep laughing',
  },
  {
    id: 'tiamat.combat.kill.2',
    kind: 'kill',
    text: 'Try to keep up, little meat-puppet! I am carrying this whole operation!',
    tone: 'irritated',
    cue: 'arrogant booming mockery aimed at his contractor ally',
  },

  // ---- Defeat / Chassis Disabled ----
  {
    id: 'tiamat.combat.death.1',
    kind: 'death',
    text: 'Impossible! This chassis will be rebuilt—and I will flatten this entire sector!',
    tone: 'cracked',
    cue: 'furious booming alien warlord roar cut off by static',
  },
  {
    id: 'tiamat.combat.death.2',
    kind: 'death',
    text: 'Critical hull breach?! Remember this, vermin—TIAMAT does not stay buried!',
    tone: 'irritated',
    cue: 'outraged thunderous growl fading into radio static',
  },
];

const BY_KIND: Readonly<Record<TiamatLineKind, readonly TiamatLine[]>> = {
  deploy: TIAMAT_COMBAT_LINES.filter(l => l.kind === 'deploy'),
  death: TIAMAT_COMBAT_LINES.filter(l => l.kind === 'death'),
  eyebeam: TIAMAT_COMBAT_LINES.filter(l => l.kind === 'eyebeam'),
  throw: TIAMAT_COMBAT_LINES.filter(l => l.kind === 'throw'),
  melee: TIAMAT_COMBAT_LINES.filter(l => l.kind === 'melee'),
  vehicle: TIAMAT_COMBAT_LINES.filter(l => l.kind === 'vehicle'),
  howitzer: TIAMAT_COMBAT_LINES.filter(l => l.kind === 'howitzer'),
  minigun: TIAMAT_COMBAT_LINES.filter(l => l.kind === 'minigun'),
  kill: TIAMAT_COMBAT_LINES.filter(l => l.kind === 'kill'),
};

/** Stateful non-repeating picker per combat bark category. */
export class TiamatLinePicker {
  private readonly lastByKind = new Map<TiamatLineKind, number>();

  pick(kind: TiamatLineKind): TiamatLine {
    const pool = BY_KIND[kind];
    if (pool.length <= 1) return pool[0]!;
    const last = this.lastByKind.get(kind) ?? -1;
    let idx = Math.floor(Math.random() * pool.length);
    if (idx === last) idx = (idx + 1) % pool.length;
    this.lastByKind.set(kind, idx);
    return pool[idx]!;
  }
}
