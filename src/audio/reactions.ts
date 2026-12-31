/**
 * Sounds that follow from an event rather than from any one system's logic. Audio hears every event, so the
 * layers that make a fight read by ear live here: casings, hit confirmation, the wet detail under a kill, armor
 * and combo stingers, and fire on burning bodies. Whoever owns the action keeps playing its main sound.
 */
import { Vector3 } from 'three';
import {
  type AudioSystem, type Ctx, type DamageInfo, type DamageType, type GameEvents, type LoopHandle, type PlayOptions,
} from '../core/contracts';
import type { DamageResult, EnemyId, EnemyInstance } from '../core/gameplay';
import type { ZoneId } from '../enemies/wounds/rules';
import { clamp, lerp, rand } from '../core/math';
import { WEAPONS } from '../weapons/data';
import { isBlunt } from '../weapons/mattock';
import { ALLY_SOURCE } from '../allies/data';
import { soldierOf } from '../enemies/outpost/soldier';
import type { RoomId } from './reverb';
import { DEAD_HANDLE } from './voices';
import { RagdollAudio } from './ragdollAudio';
import { BurnVoices, GUEST_LAST_WORDS_WAIT } from './burnVoices';
import { isGuest } from '../core/coop';
import { burnMuted } from '../enemies/burnt';
import { seizureVoice } from '../enemies/hitVoice';
import { ENEMIES } from '../enemies/data';
import { HitGrunts } from './hitGrunts';
import { SeizeVoices } from './seizeVoices';
import { DevFlags } from '../core/devflags';
import { Gore4 } from '../core/gore4';
import { ContactSound } from './contactSound';
import type { ImpactOptions, Strike } from './contactAcoustics';
import { severSound } from './severSound';

const CASINGS: Record<GameEvents['fx:casing']['kind'], string> = {
  pistol: 'casing_drop_pistol', rifle: 'casing_drop_rifle', shotgun: 'casing_drop_shotgun', cannon: 'casing_drop_cannon', petal: 'sabot_petal', necked: 'casing_drop_rifle',
};

/** An SMG's brass bounces 60 times a second. That much tinkle is rain, so the quiet bounces give way. */
const CASING_GAP = 0.05;
const CASING_LOUD = 0.6;
/** The Sabot's big necked case: under its shot, not a bell after it (heard over the suppressed one above all, 2026-12-31). */
const NECKED_LOUD = 0.4;
/** Well under the SMG's 75 ms, so every bullet gets its tick. */
const MARKER_GAP = 0.04;
const COMBO_WORTH_MOURNING = 3;
/** Pickups have their own sounds. Below this a heal is a tick of something like Regen. */
const REGEN_TICK_MAX = 8;
const REGEN_TICK_GAP = 0.5;
/** Burning bodies heard at once. The 3D pool has to keep room for gunfire. */
const FIRE_SLOTS = 4;
const FIRE_RANGE = 50;
const FIRE_SCAN_SECONDS = 0.25;

interface FireSlot {
  enemy: EnemyInstance | null;
  uid: number;
  handle: LoopHandle;
}

const isMachine = (e: EnemyInstance) => e.id === 'skitter' || e.id === 'drone';

/**
 * What a gib or a killing headshot sounds like where it happened: heard by everyone near, whoever's kill it was. A co-op
 * guest plays it for a teammate's kill, which is never its own `enemy:killed` (net/world/hits.ts).
 */
export function killSounds(audio: AudioSystem, at: Vector3, gibbed: boolean, seizing = false): void {
  if (gibbed) {
    audio.play('blood_splatter', killSound(at, 1, 1, 0.03));
    // What went up coming down.
    audio.play('gib_rain', killSound(at, 1, 1, 0.15));
  } else {
    audio.play('head_pop', killSound(at, 1, 1, 0));
    if (!seizing) audio.play('vox_gurgle', killSound(at, 0.8, rand(0.9, 1.1), 0.18));
  }
}

/** Reused: every gib and killing headshot comes through here, and `play` keeps nothing of what it is handed. */
const KILL_SOUND: PlayOptions = {};
function killSound(position: Vector3, volume: number, pitch: number, delay: number): PlayOptions {
  KILL_SOUND.position = position;
  KILL_SOUND.volume = volume;
  KILL_SOUND.pitch = pitch;
  KILL_SOUND.delay = delay;
  return KILL_SOUND;
}

/** A wound that slows a man, and one that ends his fight. A heart or a head kills him, and the kill is the sound. */
const MINOR_ZONES: ReadonlySet<ZoneId> = new Set<ZoneId>(['thigh', 'hand', 'arm', 'shoulder']);
const CRIPPLING_ZONES: ReadonlySet<ZoneId> = new Set<ZoneId>(['innerThigh', 'gut', 'lung', 'spine', 'pelvis', 'carotid']);
const ARTERIES: ReadonlySet<ZoneId> = new Set<ZoneId>(['innerThigh', 'carotid']);
/** A hole in the lung or the throat takes the voice with it, as the wound system's `mute` does. */
const VOICELESS: ReadonlySet<ZoneId> = new Set<ZoneId>(['lung', 'carotid']);
/** Shortest gap between two arterial sprays anywhere, so a swarm losing limbs is not one long hiss. */
const SPRAY_GAP = 1.2;

/** Distant noises, so a quiet moment says the building is alive and failing. The open air zones stay open. */
const ROOM_NOISES: Partial<Record<RoomId, string>> = {
  foundry: 'metal_groan', refinery: 'steam_burst', transit: 'metal_groan', core: 'metal_groan',
};
const NOISE_EVERY: readonly [number, number] = [14, 32];
const NOISE_RANGE: readonly [number, number] = [22, 45];

/** A bomber's blast hurts its friends. Only what the player did gets confirmed. */
const ENEMY_SOURCES: ReadonlySet<string> = new Set<EnemyId>([
  'husk', 'trooper', 'gunner', 'brute', 'stalker', 'rocketeer', 'sniper', 'riot', 'leaper', 'bomber', 'burner', 'warden',
  'skitter', 'drone', 'juggernaut', 'titan', 'turned_bailiff', 'hound', 'spitter', 'bloater', 'lurker', 'howler', 'butcher',
  'elite_trooper', 'elite_gunner', 'elite_smg', 'elite_lmg', 'elite_brute', 'elite_rocketeer', 'elite_sniper', 'elite_riot',
  'elite_warden', 'elite_flamer', 'elite_advisor',
]);
/** Not the player's: the enemy's own, or an ally's (src/allies), whose hits and kills are never confirmed to the player. */
const notPlayers = (source: string): boolean => ENEMY_SOURCES.has(source) || ALLY_SOURCE.test(source);

/**
 * Rounds that get a body hit. Every strike of these is one Combat plays aloud. Blasts, blades, fire and arcs strike
 * quietly and have their own sounds, and a rocket's contact is the first frame of its explosion.
 */
const BODY_HIT_TYPES: ReadonlySet<DamageType> = new Set<DamageType>(['bullet', 'pellet']);
/** Weight 0 is a Buzzsaw round and 1 a full Lance or a stake, on a log scale, because the ear hears weight as ratios. */
const LIGHT_ROUND = 12;
const HEAVY_ROUND = 240;
/** A shotgun blast is one hit to the ear and only its first pellet is played, so that pellet stands for most of the load. */
const PELLET_LOAD = 4;
/** Push counts as this much damage, so a slow heavy round weighs what it hits like, and a point-blank shotgun the most. */
const FORCE_WEIGHT = 2;
/**
 * Shortest gap between body hits: every SMG round at 800 a minute lands, even when 60 fps puts two of them 4 frames apart,
 * and the rotary cannon's 25 a second become a beat of about 18.
 */
const HIT_GAP = 0.055;
const HIT_GAP_LIGHT = 0.12;
/** Weights under this are spaced toward HIT_GAP_LIGHT. The SMG is 0.25. */
const LIGHT_BELOW = 0.2;
/** A machine's weight goes under its clank, which carries the metal: quieter and a little lower. */
const MACHINE_PUNCH = 0.6;
const MACHINE_PITCH = 0.85;

/** How heavy a round lands, 0 to 1, from what the hit already carries. */
export function hitWeight(amount: number, type: DamageType, force: number): number {
  const mass = Math.max(type === 'pellet' ? amount * PELLET_LOAD : amount, force * FORCE_WEIGHT);
  if (!(mass > LIGHT_ROUND)) return 0;
  return clamp(Math.log(mass / LIGHT_ROUND) / Math.log(HEAVY_ROUND / LIGHT_ROUND));
}

export interface BodyHitLevels {
  /** `hit_punch`, 3D at the hit. Heavier is louder and lower, so it is longer too. */
  punchVolume: number;
  punchPitch: number;
  /** `hit_confirm`, 2D. */
  confirmVolume: number;
  confirmPitch: number;
  /** Seconds before the next body hit may sound. */
  gap: number;
}

/** Levels for a weight. Measured against the SMG shot in docs/notes/audio.md, "Body hits". */
export function bodyHitLevels(weight: number): BodyHitLevels {
  const w = clamp(weight);
  return {
    punchVolume: lerp(0.62, 1.2, w),
    punchPitch: lerp(1.55, 1.05, w),
    confirmVolume: lerp(0.55, 1, w),
    confirmPitch: lerp(1.12, 0.9, w),
    gap: lerp(HIT_GAP_LIGHT, HIT_GAP, clamp(w / LIGHT_BELOW)),
  };
}

export class Reactions {
  private readonly o: ImpactOptions = {};
  private readonly noiseAt = new Vector3();
  private noiseClock = NOISE_EVERY[0];
  private readonly fires: FireSlot[] = Array.from({ length: FIRE_SLOTS }, () => ({ enemy: null, uid: -1, handle: DEAD_HANDLE }));
  private fireClock = 0;
  private lastCasing = -1;
  private lastMarker = -1;
  private lastBodyHit = -1;
  /** The frame's body hit, played at its end unless a headshot lands on the same frame. */
  private held = false;
  private heldMachine = false;
  private heldKill = false;
  private splitLayers = false;
  private lastFlesh = -1;
  private lastFleshUid = -1;
  private burst = 0;
  private pelletCount = 0;
  private heldLevels: BodyHitLevels = bodyHitLevels(0);
  private readonly heldAt = new Vector3();
  private lastRegen = -1;
  private lastCombo = 0;
  private armor = 0;
  private readonly ragdoll: RagdollAudio;
  readonly contacts: ContactSound | null;
  /** Burning men screaming and burnt men sobbing (burnVoices.ts). */
  readonly burnVoices: BurnVoices;
  /** Soldiers crying out when a hit hurts them (hitGrunts.ts). */
  readonly hitGrunts: HitGrunts;
  private readonly groans: SeizeVoices;
  /** The worst wound named this frame, played at its end in place of the crunch, unless he died of it. */
  private wound: 'wound_minor' | 'wound_crippling' | null = null;
  private woundEnemy: EnemyInstance | null = null;
  /** Men gone mortal or down this frame, who get their dying line at its end. */
  private readonly dying: EnemyInstance[] = [];
  /** Men who have had their dying line, or have no voice left to have it with. */
  private readonly voiced = new Set<number>();
  /**
   * Men gone mortal or down: their dying line is playing or due, so no pain grunt over it (hitGrunts.ts `dying`). Not `voiced`,
   * which also holds men who have only said a wound line (gut, artery, a lost limb) and are still fighting; until 2026-12-05 those
   * never grunted again.
   */
  private readonly fallen = new Set<number>();
  /** Men a throat or lung wound has made mute, on whatever screen saw the wound. */
  private readonly silent = new Set<number>();
  private lastSpray = -SPRAY_GAP;

  constructor(private readonly ctx: Ctx, private readonly audio: AudioSystem,
    roomForDetail: (gear: boolean, point: Vector3) => boolean = () => true) {
    this.contacts = Gore4.sound ? new ContactSound(ctx, audio, roomForDetail) : null;
    this.ragdoll = new RagdollAudio(ctx, audio);
    this.burnVoices = new BurnVoices(audio);
    this.groans = new SeizeVoices(ctx, audio);
    this.hitGrunts = new HitGrunts(audio, () => ctx.time.realElapsed, () => ctx.player.position, {
      voice: e => soldierOf(e)?.voice ?? -1,
      voiceless: e => soldierOf(e)?.injuries.mute === true || this.silent.has(e.uid),
      pitch: e => ENEMIES[e.id]?.voice.pitch ?? 1,
      dying: e => this.fallen.has(e.uid) || this.dying.includes(e),
      groaning: e => this.groans.busy(e),
    });
    const { events } = ctx;
    events.on('fx:casing', e => this.onCasing(e));
    events.on('combo:changed', e => this.onCombo(e.combo));
    events.on('enemy:hit', e => this.onHit(e));
    events.on('enemy:pained', e => this.hitGrunts.hit(e));
    events.on('comms:cut', e => this.hitGrunts.cut(e.enemy));
    events.on('enemy:severed', e => this.onSevered(e));
    events.on('enemy:killed', e => this.onKilled(e));
    events.on('gore:impact', e => {
      this.contacts?.landing(e);
      this.ragdoll.onImpact(e, this.contacts?.enabled);
    });
    events.on('gore:rustle', e => {
      this.contacts?.landing(e);
      this.ragdoll.onRustle(e);
    });
    events.on('enemy:wounded', e => this.onWounded(e));
    events.on('enemy:condition', ({ enemy, condition }) => {
      this.burnVoices.condition(enemy, condition);
      // A man revived (wounds "revive") is back on his feet and grunts again.
      if (condition === 'mortal' || condition === 'downed') this.fallen.add(enemy.uid);
      else this.fallen.delete(enemy.uid);
      if ((condition === 'mortal' || condition === 'downed') && !this.voiced.has(enemy.uid)) {
        // Outpost soldiers voice their own downed/scream lines through ChatterVoices; skip synth vox_dying_human on downed to avoid double-voicing.
        if (condition === 'downed' && soldierOf(enemy)) return;
        this.dying.push(enemy);
      }
    });
    events.on('comms:line', line => {
      if (!line.enemy) return;
      if (line.kind === 'downed' || line.kind === 'scream' || line.kind === 'dying' || line.kind === 'artery' || line.kind === 'gut' || line.kind === 'limbLost') {
        this.voiced.add(line.enemy.uid);
      }
    });
    events.on('player:damaged', () => this.onPlayerDamaged());
    events.on('player:healed', e => this.onHealed(e.amount));
    events.on('game:state', ({ from, to }) => {
      // A hit held over a pause would land after it, out of time with its shot.
      if (to === 'paused') {
        this.contacts?.clear();
        this.held = false;
        this.wound = null;
        this.play('ui_open');
      }
      else if (from === 'paused' && to === 'playing') this.play('ui_close');
      else if (to === 'gameover') this.play('game_over');
    });
  }

  /** No position means 2D. The options object is shared, because this can run many times a frame. */
  private play(id: string, position?: Vector3, volume = 1, pitch = 1, delay = 0, duration?: number,
    dry?: boolean, contact?: Strike): void {
    const o = this.o;
    o.position = position;
    o.volume = volume;
    o.pitch = pitch;
    o.delay = delay;
    o.duration = duration;
    o.dry = dry;
    o.contact = contact;
    this.audio.play(id, o);
  }

  private onCasing(e: GameEvents['fx:casing']): void {
    const now = this.ctx.time.realElapsed;
    if (e.strength < CASING_LOUD && now - this.lastCasing < CASING_GAP) return;
    this.lastCasing = now;
    this.play(CASINGS[e.kind], e.position, (0.3 + 0.7 * e.strength) * (e.kind === 'necked' ? NECKED_LOUD : 1));
  }

  private onCombo(combo: number): void {
    if (combo === 0 && this.lastCombo >= COMBO_WORTH_MOURNING && !this.ctx.time.paused) this.play('combo_break');
    this.lastCombo = combo;
  }

  private onHit({ enemy, damage, result }: GameEvents['enemy:hit']): void {
    const now = this.ctx.time.realElapsed;
    // Fire ticks on its own. Confirming every tick would drown out the shots that took aim.
    if (damage.type === 'fire' || notPlayers(damage.source)) return;
    // Co-op host: a teammate's round is confirmed on the teammate's screen, not this one.
    if (this.ctx.coop?.world?.notMine()) return;
    this.bodyHit(enemy, damage, result, now);
    const armour = result.armour ?? (result.blocked ? 'stopped' : undefined);
    // A piece coming off is news even on a kill and inside the gap, so a Sabot headshot through a helmet is both sounds.
    // Only a helmet covers the head, so a broken piece on a head hit is a helmet, and gets the signature.
    if (armour === 'broken') this.play(damage.region === 'head' ? 'armour_broken' : 'plate_destroyed');
    // `killSoon`: a co-op guest's own guess at the kill, which its marker goes by until the host says.
    if (result.killed || result.killSoon || now - this.lastMarker < MARKER_GAP) return;
    this.lastMarker = now;
    if (armour === 'broken') return;
    this.play(armour === 'stopped' ? 'armour_stopped' : armour === 'through' ? 'armour_through' : result.headshot ? 'hit_marker_head' : 'hit_marker');
  }

  /**
   * The weight of a round landing, under the wet hit Combat plays: a punch where it struck, and on flesh a crunch played
   * 2D, so a hit 40 m away still reads. A kill's marker takes the crunch's place. A headshot keeps its signature to
   * itself, so for a moment nothing else lands under it, and a blocked round is armor's sound alone.
   */
  private bodyHit(enemy: EnemyInstance, damage: DamageInfo, result: DamageResult, now: number): void {
    // The player's own guns only. Sentries and call-ins hit with Combat's sound, and must not spend the gap a trigger pull needs.
    if (result.blocked || !BODY_HIT_TYPES.has(damage.type) || !Object.hasOwn(WEAPONS, damage.source)) return;
    // Combat already supplies the dry thud for the two blunt loads.
    if (DevFlags.impactLayers && isBlunt(damage.load)) return;
    if (result.headshot) {
      this.contacts?.clear();
      // Pellets land in any order, so a body pellet ahead of this one on the frame is let go as well.
      this.held = false;
      this.lastBodyHit = now;
      return;
    }
    const killed = result.killed || result.killSoon === true;
    if (this.held && killed) this.heldKill = true;
    if (this.held && this.pelletCount > 0 && damage.type === 'pellet' && this.lastBodyHit === now
      && this.lastFleshUid === enemy.uid && !isMachine(enemy)) this.pelletCount++;
    const weight = hitWeight(damage.amount, damage.type, damage.force);
    const levels = bodyHitLevels(weight);
    // Same frame counts too: the rest of a shotgun's pellets, or a pierce through a line, are the same hit.
    if (now - this.lastBodyHit < levels.gap) {
      // A fast round in the gap still plays Combat's material. Keep its cut
      // short and move the release to the end of the run, once per frame.
      if (this.contacts && !this.held && this.lastBodyHit !== now && !this.contacts.current && !isMachine(enemy)) {
        this.contacts.contact(enemy, damage, result, weight, this.lastFleshUid === enemy.uid ? this.burst + 1 : 0);
      }
      return;
    }
    this.lastBodyHit = now;
    this.held = true;
    this.heldMachine = isMachine(enemy);
    this.heldKill = killed;
    this.splitLayers = DevFlags.impactLayers && !this.heldMachine && !damage.vaporize &&
      (!damage.surface || damage.surface.part === -1);
    this.pelletCount = 0;
    if (DevFlags.impactMix && !this.heldMachine) {
      // Keep the first transient crisp. Successive hits on this body trade
      // the high, centred confirmation for a lower positional thump.
      const interval = now - this.lastFlesh;
      this.burst = this.lastFleshUid === enemy.uid && interval > 0 && interval < 0.18 ? Math.min(4, this.burst + 1) : 0;
      this.lastFlesh = now;
      this.lastFleshUid = enemy.uid;
      this.pelletCount = damage.type === 'pellet' ? 1 : 0;
      levels.punchPitch *= 1 - this.burst * 0.027;
      levels.confirmVolume *= 1 - this.burst * 0.085;
      if (damage.region === 'abdomen') levels.punchPitch *= 0.93;
      else if (damage.region && damage.region !== 'chest') levels.punchPitch *= 1.045;
    }
    this.heldLevels = levels;
    this.heldAt.copy(damage.point);
    if (this.heldMachine) this.contacts?.clear();
    else this.contacts?.contact(enemy, damage, result, weight, DevFlags.impactMix ? this.burst : 0);
  }

  /**
   * Plays the frame's body hit. Every pellet of a trigger pull has landed by now, so a headshot among them has been heard.
   * A wound named on a man who lived through it is what the hit meant, so its 2D tier takes the crunch's place.
   */
  private landBodyHit(): void {
    const wound = this.woundEnemy?.alive === true ? this.wound : null;
    this.wound = null;
    this.woundEnemy = null;
    const held = this.held;
    this.held = false;
    const l = this.heldLevels;
    if (held && this.pelletCount > 1) {
      const spread = Math.min(1, (this.pelletCount - 1) / 6);
      l.punchPitch *= 1 - 0.13 * spread;
      l.confirmPitch *= 1 - 0.07 * spread;
    }
    // The shot and the marker speak immediately. The thuds in our pack
    // peak 5–10 ms in, right on top of the shot. Place their low end on
    // the release of the shot, then expose the wet attack in the gap
    // before the longer body sample. All on the existing audio clock.
    const split = held && this.splitLayers;
    const contact = held && this.contacts?.current ? this.contacts : null;
    if (held && this.heldMachine) this.play('hit_punch', this.heldAt, l.punchVolume * MACHINE_PUNCH, l.punchPitch * MACHINE_PITCH);
    else if (contact) this.play('hit_punch', this.heldAt, l.punchVolume * contact.thudGain,
      l.punchPitch * contact.thudPitch, contact.thudDelay, contact.thudLength, contact.dryPunch, contact.strike);
    else if (held) this.play('hit_punch', this.heldAt, l.punchVolume,
      split ? l.punchPitch * 0.9 : l.punchPitch, split ? 0.014 : 0);
    if (wound) this.play(wound);
    // The kill marker is a kill's 2D confirmation, as it is the plain marker's.
    else if (held && !this.heldMachine && !this.heldKill) {
      if (contact) this.play('hit_confirm', undefined, l.confirmVolume * contact.confirmGain,
        l.confirmPitch, contact.confirmDelay, contact.confirmLength);
      else this.play('hit_confirm', undefined, l.confirmVolume, l.confirmPitch, split ? 0.026 : 0);
    }
    if (contact && (this.heldKill || wound)) contact.stop();
  }

  /** `enemy:wounded` comes once per man per zone, so each tier says something new. */
  private onWounded({ enemy, zone, damage }: GameEvents['enemy:wounded']): void {
    if (VOICELESS.has(zone)) { this.voiced.add(enemy.uid); this.silent.add(enemy.uid); }
    if (notPlayers(damage.source)) return;
    if (ARTERIES.has(zone)) this.spray(damage.point, 0.05);
    const tier = CRIPPLING_ZONES.has(zone) ? 'wound_crippling' : MINOR_ZONES.has(zone) ? 'wound_minor' : null;
    if (!tier || this.wound === 'wound_crippling') return;
    this.wound = tier;
    this.woundEnemy = enemy;
  }

  private spray(at: Vector3, delay: number): void {
    const now = this.ctx.time.realElapsed;
    if (now - this.lastSpray < SPRAY_GAP) return;
    this.lastSpray = now;
    this.play(Math.random() < 0.65 ? 'blood_spray_jet' : 'blood_spray', at, 1, rand(0.92, 1.08), delay);
  }

  /** Gone mortal or down: the line is said from the body, once, by a man who still has a voice. His death has its own. */
  private sayDying(): void {
    for (const e of this.dying) {
      // A burnt man's dying is his sobbing (burnVoices.ts).
      if (!e.alive || this.voiced.has(e.uid) || burnMuted(e)) continue;
      this.voiced.add(e.uid);
      this.play(e.id === 'clone_haywire' ? 'sump_clone_die' : 'vox_dying_human', e.center, 0.7);
    }
    this.dying.length = 0;
  }

  /**
   * One recorded rip with its bone in it, over the synth `limb_sever` that whoever cut it plays, and the stump spraying
   * after it. It replaces the bone snap, tear and spill that used to be layered here, which together were mud.
   */
  private onSevered({ enemy, region, damage, cut }: GameEvents['enemy:severed']): void {
    // One cut, one sound: a cut at the shoulder or hip is told once for each region it takes (arm and forearm), and only
    // the first carries `cut` (enemies/damage.ts `sever`). Both used to play on the same frame.
    if (cut === undefined || isMachine(enemy) || enemy.id === 'titan') return;
    // The katana's edge takes it clean; the energy blade's cut is silent here (severSound.ts, shared with a teammate's screen).
    const id = severSound(region, damage);
    if (!id) return;
    this.play(id, damage.point, 1, 1, 0.01);
    this.spray(damage.point, 0.3);
  }

  private onKilled({ enemy, damage, gibbed, headshot }: GameEvents['enemy:killed']): void {
    this.burnVoices.killed(enemy, headshot, gibbed);
    // Co-op host: a teammate's kill is confirmed on the teammate's screen. What the death sounds like where it happened is
    // everybody's.
    const mine = !this.ctx.coop?.world?.notMine(enemy);
    if (mine && !notPlayers(damage.source)) this.play('hit_marker_kill');
    if (isMachine(enemy)) return;
    if (gibbed || headshot) killSounds(this.audio, enemy.center, gibbed, seizureVoice(this.ctx.gore, enemy));
    // The body shot's partner to `headshot_puff`: a round from the player's gun that killed.
    else if (mine && BODY_HIT_TYPES.has(damage.type) && Object.hasOwn(WEAPONS, damage.source)) this.play('kill_body');
  }

  private onPlayerDamaged(): void {
    const armor = this.ctx.player.armor;
    if (this.armor > 0 && armor <= 0) this.play('armor_break');
    else if (armor < this.armor) this.play('armor_hit');
    this.armor = armor;
  }

  private onHealed(amount: number): void {
    const now = this.ctx.time.realElapsed;
    if (amount > REGEN_TICK_MAX || now - this.lastRegen < REGEN_TICK_GAP) return;
    this.lastRegen = now;
    this.play('heal_tick');
  }

  /** Runs after Weapons and Combat in the frame order, so on the frame the hits landed. */
  update(dt: number, room: RoomId | null): void {
    this.landBodyHit();
    // The frame's grunts before its dying lines: a man going down this frame gets the dying line, not both.
    this.hitGrunts.flush();
    this.groans.update();
    if (this.dying.length > 0) this.sayDying();
    const { enemies, player } = this.ctx;
    this.armor = player.armor;
    this.ragdoll.update(dt);
    this.contacts?.update();
    this.noiseClock -= dt;
    if (this.noiseClock <= 0) this.roomNoise(room, player.position);
    const alive = enemies.alive;
    // Sandboxes stub this with something that is not an array.
    if (!Array.isArray(alive)) return;
    // With the burn sounds on, a burning body is heard through gore's fire (gore/fire.ts reports it to fireBeds.ts), dead
    // or alive, and the synth flame loop here is only the game before them (`?burnaudio=0`, or `?fire=0`).
    if (DevFlags.burnAudio) {
      // A guest's dying men wait a moment for the host's last words before their dying take.
      this.burnVoices.lastWordsWait = isGuest(this.ctx) ? GUEST_LAST_WORDS_WAIT : 0;
      this.burnVoices.update(this.ctx.time.elapsed, alive, player.position.x, player.position.y, player.position.z);
    }
    if (DevFlags.burnAudio && DevFlags.fire) return;
    this.fireClock -= dt;
    if (this.fireClock <= 0) {
      this.fireClock = FIRE_SCAN_SECONDS;
      this.assignFires(alive, player.position);
    }
    for (const slot of this.fires) if (slot.enemy) slot.handle.setPosition(slot.enemy.center);
  }

  private roomNoise(room: RoomId | null, listener: Vector3): void {
    this.noiseClock = rand(NOISE_EVERY[0], NOISE_EVERY[1]);
    const id = room ? ROOM_NOISES[room] : undefined;
    if (!id) return;
    const angle = rand(0, Math.PI * 2);
    const distance = rand(NOISE_RANGE[0], NOISE_RANGE[1]);
    this.noiseAt.set(listener.x + Math.cos(angle) * distance, listener.y + rand(4, 14), listener.z + Math.sin(angle) * distance);
    this.play(id, this.noiseAt, 1, rand(0.85, 1.1));
  }

  /** Nearest burning bodies get a voice. The rest are quiet until a slot frees up. */
  private assignFires(alive: readonly EnemyInstance[], listener: Vector3): void {
    for (const slot of this.fires) {
      const e = slot.enemy;
      if (e && (e.uid !== slot.uid || !e.alive || e.burning <= 0)) this.release(slot);
    }
    for (const slot of this.fires) {
      if (slot.enemy) continue;
      let best: EnemyInstance | null = null;
      let bestD = FIRE_RANGE * FIRE_RANGE;
      for (let i = 0; i < alive.length; i++) {
        const e = alive[i]!;
        if (!e.alive || e.burning <= 0 || this.burning(e)) continue;
        const d = e.position.distanceToSquared(listener);
        if (d < bestD) {
          bestD = d;
          best = e;
        }
      }
      if (!best) return;
      slot.enemy = best;
      slot.uid = best.uid;
      slot.handle = this.audio.startLoop('flame_burn_loop', { position: best.center });
    }
  }

  private burning(e: EnemyInstance): boolean {
    for (const slot of this.fires) if (slot.enemy === e) return true;
    return false;
  }

  private release(slot: FireSlot): void {
    slot.handle.stop();
    slot.handle = DEAD_HANDLE;
    slot.enemy = null;
  }

  reset(): void {
    for (const slot of this.fires) if (slot.enemy) this.release(slot);
    this.ragdoll.reset();
    this.contacts?.reset();
    this.burnVoices.reset();
    this.noiseClock = NOISE_EVERY[0];
    this.lastFlesh = this.lastFleshUid = -1;
    this.burst = this.pelletCount = 0;
    this.lastBodyHit = -1;
    this.held = false;
    this.lastCombo = 0;
    this.armor = 0;
    this.wound = null;
    this.woundEnemy = null;
    this.dying.length = 0;
    this.voiced.clear();
    this.fallen.clear();
    this.silent.clear();
    this.hitGrunts.reset();
    this.groans.reset();
    this.lastSpray = -SPRAY_GAP;
  }
}
