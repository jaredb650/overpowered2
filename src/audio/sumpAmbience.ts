import { Vector3 } from 'three';
import type { AudioPlayHandle, AudioSystem, LoopHandle } from '../core/contracts';
import { clamp, mulberry32 } from '../core/math';
import type { MissionRunner } from '../campaign/runner';
import { SUMP_MAPS, SUMP_POWER, SUMP_SECTIONS as S, SUMP_SIGNALS as SIG, type SumpMapId, type SumpSectionId } from '../campaign/sump/ids';
import type { RoomId } from './reverb';

type Air = 'wind' | 'works' | 'depth' | 'column' | 'carrier';
type Machine = 'cable' | 'conveyor' | 'fluid' | 'draft' | 'furnace' | 'ballast' | 'pump';
type Detail = 'knocks' | 'strain' | 'fall' | 'seep' | 'rail' | 'vent' | 'murmur' | 'buckle';
type Scene = {
  room: RoomId;
  air: Air;
  machine: Machine | null;
  level: number;
  details: readonly Detail[];
};

function scene(room: RoomId, air: Air, machine: Machine | null, level: number, ...details: Detail[]): Scene {
  return { room, air, machine, level, details };
}

const sky = scene('ring', 'wind', 'draft', 0.51, 'strain', 'buckle');
const yard = scene('scrapyard', 'wind', 'cable', 0.88, 'buckle', 'fall', 'strain');
const trench = scene('scrapyard', 'wind', 'fluid', 0.86, 'seep', 'fall', 'buckle');
const lip = scene('ring', 'wind', 'draft', 0.74, 'fall', 'strain');
const ramp = scene('transit', 'wind', 'conveyor', 0.91, 'rail', 'strain', 'buckle');
const lock = scene('refinery', 'works', 'ballast', 0.79, 'vent', 'seep');
const sort = scene('foundry', 'works', 'conveyor', 0.95, 'rail', 'buckle', 'vent');
const cull = scene('refinery', 'works', 'pump', 0.78, 'knocks', 'seep');
const hall = scene('foundry', 'works', 'cable', 0.75, 'strain', 'rail');
const gallery = scene('transit', 'works', 'fluid', 0.8, 'knocks', 'murmur', 'seep');
const breach = scene('foundry', 'depth', 'fluid', 1, 'seep', 'vent', 'strain');
const drop = scene('core', 'depth', 'draft', 1, 'fall', 'knocks', 'strain');
const flare = scene('transit', 'depth', 'furnace', 0.93, 'vent', 'buckle');
const bridge = scene('foundry', 'depth', 'fluid', 0.96, 'rail', 'seep', 'strain');
const line = scene('transit', 'depth', 'ballast', 0.88, 'rail', 'strain');
const dark = scene('transit', 'depth', null, 0.46, 'knocks', 'murmur', 'rail');
const booth = scene('refinery', 'works', 'ballast', 0.49, 'knocks', 'murmur');
const press = scene('foundry', 'depth', 'conveyor', 0.82, 'buckle', 'strain');
const throat = scene('transit', 'column', 'draft', 0.85, 'murmur', 'knocks', 'strain');
const kettle = scene('foundry', 'column', 'pump', 0.9, 'strain', 'seep');
const terrace = scene('foundry', 'column', 'cable', 0.76, 'rail', 'strain');
const open = scene('core', 'column', 'draft', 0.76, 'fall', 'buckle');
const override = scene('core', 'carrier', null, 0.77);
const rescue = scene('core', 'wind', 'draft', 0.84, 'fall', 'strain');

// Use physical rooms even while backtracking. Keep the section as a fallback on door
// thresholds, between the shaft's landings and during flyovers outside the map.
export const sumpZones: Record<string, Scene> = {
  'rim-pad': sky, 'rim-eastrim': sky, 'rim-yard': yard, 'rim-line': yard, 'rim-trench': trench,
  'rim-spoil': trench, 'rim-lip': lip, 'rim-pit': lip, 'rim-ramp': ramp, 'rim-apron': ramp, 'rim-lock': lock,
  'refinery-works-airlock': lock, 'foundry-works-yard': sort, 'refinery-works-cull': cull,
  'foundry-works-hall': hall, 'transit-works-link': gallery, 'transit-works-gallery': gallery,
  'transit-works-cross': gallery, 'foundry-works-wing': breach, 'refinery-works-shaftlock': lock, 'core-works-shaft': drop,
  'sump-deep-landing': drop, 'sump-deep-flare': flare, 'sump-deep-corner': flare, 'sump-deep-chamber': bridge,
  'sump-deep-shutterlock': lock, 'sump-deep-tallow': line, 'sump-deep-cage': booth, 'sump-deep-presslock': booth,
  'sump-deep-press': press, 'sump-deep-goldtunnel': throat,
  landing: throat, throat, threshold: throat, kettle, terrace, 'gantry-east': terrace, 'gantry-west': terrace,
  bore: open, rim: sky,
};
export const sumpSections: Record<SumpSectionId, Scene> = {
  [S.briefing]: sky, [S.flyin]: sky, [S.line]: yard, [S.spoil]: trench, [S.lipJuggernaut]: lip, [S.lipDuel]: lip, [S.haulRamp]: ramp,
  [S.intakeLock]: sort, [S.receivingHall]: hall, [S.vatGallery]: gallery, [S.vatBreach]: breach, [S.dropShaft]: drop,
  [S.flareLine]: flare, [S.abattoirBridge]: bridge, [S.tallowBlackout]: line, [S.theCage]: booth, [S.pressHall]: press,
  [S.throatDescent]: throat, [S.remainderBoss]: kettle, [S.seraphimHack]: override, [S.extraction]: rescue,
};
const fallback: Record<SumpMapId, Scene> = {
  [SUMP_MAPS.rim]: yard, [SUMP_MAPS.works]: sort, [SUMP_MAPS.deep]: line, [SUMP_MAPS.kettle]: kettle,
};

export function isSumpMap(id: string): id is SumpMapId {
  return Object.hasOwn(fallback, id);
}

type Story = { beat: { id: string } | null; heardSignal: MissionRunner['heardSignal'] };

function select(map: SumpMapId, zone: string | null, story?: Story | null): Scene {
  const section = story?.beat?.id as SumpSectionId | undefined;
  if (section === S.briefing || section === S.flyin) return sky;
  if (section === S.seraphimHack) return override;
  if (section === S.extraction) return story?.heardSignal(SIG.extractionBoarded) ? sky : rescue;
  if (section === S.tallowBlackout && story?.heardSignal(SUMP_POWER.lightsOut)) return dark;
  if (section === S.remainderBoss && story?.heardSignal(SIG.lidOpened)) return open;
  return sumpZones[zone ?? ''] ?? (section && sumpSections[section]) ?? fallback[map];
}

/** A layer survives adjacent rooms with the same source. A dead handle retries on the next zone check. */
export class Layer {
  private handle?: LoopHandle;
  private source?: string;
  private gain = 0;
  private pitch = 1;

  /** `family` starts every name this layer plays: 'pit_' or 'dune_'. */
  constructor(private readonly family = 'pit_') {}

  mix(audio: AudioSystem, source: string | null, gain: number, pitch: number, seconds: number): void {
    if (!source) { this.stop(seconds); return; }
    if (source !== this.source || !this.handle?.alive) {
      this.stop(seconds);
      this.handle = audio.startLoop(this.family + source, { volume: gain, pitch, fadeIn: seconds, localVariation: true });
      this.source = source;
    } else {
      if (this.gain !== gain) this.handle.setVolume(gain, seconds);
      if (this.pitch !== pitch) this.handle.setPitch(pitch, seconds);
    }
    this.gain = gain;
    this.pitch = pitch;
  }

  stop(seconds: number): void {
    this.handle?.stop(seconds);
    this.handle = undefined;
    this.source = undefined;
  }
}

export class SumpAmbience {
  private readonly air = new Layer();
  private readonly machine = new Layer();
  private readonly random = mulberry32(0x7743);
  private current?: Scene;
  private detail?: AudioPlayHandle;
  private next = 0;
  private index = 0;
  private side = 1;
  private hushUntil = 0;

  constructor(private readonly map: SumpMapId) {}

  reset(seconds: number): void {
    this.air.stop(seconds);
    this.machine.stop(seconds);
    this.detail?.stop(seconds);
    this.detail = undefined;
    this.current = undefined;
    this.hushUntil = this.next = 0;
  }

  update(audio: AudioSystem, story: Story | null | undefined, zone: string | null, feet: Vector3, now: number, talking: boolean): RoomId {
    const scene = select(this.map, zone, story);
    const blackout = scene === dark;
    const breaking = scene === line && story?.beat?.id === S.tallowBlackout && story.heardSignal(SUMP_POWER.breakers);
    const cut = blackout && this.current !== dark;
    if (scene !== this.current) {
      this.current = scene;
      this.index = 0;
      // The last lamp takes the room with it. Don't allow an old rail or vent to ring over the gap.
      if (cut || scene === override) this.detail?.stop(0.09);
      this.hushUntil = cut ? now + 1.65 : 0;
      this.next = Math.max(cut ? 0 : this.next, now + (cut ? 2.8 : 1.9 + this.random() * 1.7));
    }

    // Lower both layers down the ramp and shaft. The pump quits with the last intake.
    const stopped = scene === kettle && story?.heardSignal(SIG.remainderIntakesDown);
    const depth = scene === drop ? clamp(-feet.y / 32) : scene === ramp ? clamp(-feet.y / 16) : 0;
    const level = scene.level * (talking ? 0.63 : 1) * (breaking ? 0.57 : 1);
    const fade = cut ? 0.09 : breaking ? 0.55 : 1.35;
    this.air.mix(audio, scene.air, now < this.hushUntil ? 0 : level, 1 - depth * 0.19, fade);
    this.machine.mix(audio, stopped ? null : scene.machine, level * (1 + depth * 0.31), breaking ? 0.78 : 1 - depth * 0.14, fade);
    // Leave the music slider alone. A short renewable hold expires even if the mission ends mid-line.
    const quiet = scene === gallery || scene === booth || scene === throat;
    audio.duck(blackout || breaking || scene === override ? 1 : quiet ? 0.91 : 0.48, 0.42);

    if (!talking && !breaking && now >= this.next && scene.details.length) {
      const sound = scene.details[this.index]!;
      this.index = (this.index + 1 + Math.floor(this.random() * (scene.details.length - 1))) % scene.details.length;
      this.next = now + 8.5 + this.random() * 10;
      this.side *= -1;
      const point = this.source(feet, scene, sound);
      this.detail = audio.playTracked?.('pit_' + sound, {
        position: point, volume: blackout ? 0.68 : scene.level, localVariation: true,
      }) ?? undefined;
    }
    return scene.room;
  }

  // Pick once per event. Turning or walking past it must leave it in the world.
  private source(feet: Vector3, scene: Scene, sound: Detail): Vector3 {
    const side = this.side;
    if (scene === gallery) return new Vector3(45 + side * 4, 2.3, clamp(feet.z - 6, -49, -14));
    if (scene === dark || scene === line) return new Vector3(clamp(feet.x + side * 8, -46, 16), 8.6, -33 + side * 3);
    if (scene === booth) return new Vector3(-50, 1.5, -33);
    if (scene === drop && this.map === SUMP_MAPS.works) return new Vector3(-64 + side * 11, feet.y - 9, -48);
    const above = sound === 'rail' || sound === 'strain' || sound === 'vent';
    const y = scene === bridge && !above ? -6 : feet.y + (above ? 6 : 0.6);
    return new Vector3(feet.x + side * (6 + this.random() * 6), y, feet.z + this.random() * 16 - 8);
  }
}
