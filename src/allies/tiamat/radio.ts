/**
 * Dialogue & proximity-voice controller for **TIAMAT**, Council Annihilation Engine (`TiamatRadio`).
 *
 * Channel split:
 *   - **Global radio dialogue box (`.cmd-box.tiamat`)**: only `deploy` (spawn-in) and `death` (chassis disabled) open his
 *     horned portrait box and play as radio.
 *   - **Proximity voice + bottom-left chat (`comms:line`)**: every other line (combat barks from controller.ts, banter from
 *     banter.ts, talk answers from talk.ts) shows in the HUD comms feed as `TIAMAT` and plays its `audio/voice/<id>.mp3`
 *     from his position with distance rolloff and stereo pan, out to `TIAMAT_CHAT_EARSHOT` (150 m).
 *
 * He never talks over himself. Every line has a priority (`TIAMAT_PRIORITY`): death/deploy 4; getting hurt, aircraft, the
 * player shooting him, rage, jet swats and talk answers 3; his other combat barks (rocket block/catch/return too) 2; banter
 * and his idle antics (sit, kick, clean) 1, which never cut in on anything. A line may cut in only over banter; an urgent
 * line (3) that finds him talking waits up to `PENDING_LIFE` seconds and plays when he stops. After a line ends there is
 * `TIAMAT_GAP` seconds of quiet before the next combat bark (urgent ones need only `URGENT_GAP`, banter `BANTER_GAP`), and
 * each kind has its own cooldown (`TIAMAT_KIND_COOLDOWN`).
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { Airtime } from '../../campaign/airtime';
import { clamp } from '../../core/math';
import { div, h, Label, span } from '../../ui/dom';
import { Portrait } from '../../ui/commander/portrait';
import { Voice } from '../../ui/commander/voice';
import type { Hud } from '../../ui/Hud';
import type { Settings } from '../../ui/settings';
import '../../ui/commander/commander.css';
import '../../campaign/campaign.css';
import { TiamatBanter } from './banter';
import { TiamatLinePicker, type TiamatLine, type TiamatLineKind, type TiamatSubject } from './lines';
import { TiamatTalk } from './talk';

const VOICE_BASE = 'audio/voice/';
/** Proximity earshot for everything he says outside the radio box, in metres (was 65). */
export const TIAMAT_CHAT_EARSHOT = 150;
/** Full volume out to here. */
const PROX_NEAR = 22;
/** Shape of the fall-off past PROX_NEAR: below 1 keeps him loud far out (half volume at ~95 m, a quarter at ~135 m). */
const PROX_CURVE = 0.6;
/**
 * Gain on his voice bus feed. His clips are levelled to -16 LUFS with peaks at -1.5 dBFS (other voices: -18 LUFS), so at
 * 1.4 (+2.9 dB) he sits about 5 LU over every other voice in the game with peaks just under 0 dBFS before the master
 * limiter.
 */
const PROX_GAIN_BOOST = 1.4;

/** Seconds of quiet after any line before the next ordinary combat bark (replaces the old flat 7.5 s cooldown). */
export const TIAMAT_GAP = 3.2;
/** Urgent lines (priority 3) need only this much quiet. */
export const URGENT_GAP = 0.6;
/** Banter waits a little longer, so combat barks get first go. */
export const BANTER_GAP = 4.5;
/** Seconds an urgent line may wait for him to finish the one he is on. */
const PENDING_LIFE = 5;

/** Who goes first. 4 radio box, 3 urgent, 2 combat, 1 banter. */
export const TIAMAT_PRIORITY: Readonly<Record<TiamatLineKind, number>> = {
  deploy: 4,
  death: 4,
  hurt: 3,
  low_health: 3,
  aircraft_spotted: 3,
  anti_jet: 3,
  car_hit_air: 3,
  player_shot: 3,
  rage: 3,
  jet_swat: 3,
  talk_calm: 3,
  talk_fight: 3,
  talk_hurt: 3,
  talk_wrecked: 3,
  talk_shot: 3,
  talk_annoyed: 3,
  talk_order: 3,
  eyebeam: 2,
  throw: 2,
  melee: 2,
  vehicle: 2,
  howitzer: 2,
  minigun: 2,
  kill: 2,
  shield_up: 2,
  shield_bash: 2,
  shield_down: 2,
  grudge: 2,
  revenge: 2,
  car_throw: 2,
  car_miss: 2,
  jet_swat_miss: 2,
  rocket_block: 2,
  rocket_catch: 2,
  rocket_return: 2,
  player_down: 2,
  callin_close: 2,
  nuke: 2,
  aircraft_down: 2,
  spot: 1,
  flee: 1,
  surrender: 1,
  cower: 1,
  execute: 1,
  player_multikill: 1,
  player_vehicle: 1,
  player_frame: 1,
  airstrike: 1,
  warthog: 1,
  ac130: 1,
  callin: 1,
  kill_steal: 1,
  lull: 1,
  wave_start: 1,
  wave_clear: 1,
  idle: 1,
  idle_sit: 1,
  idle_kick: 1,
  idle_clean: 1,
};

/** Seconds before the same kind may be said again. */
export const TIAMAT_KIND_COOLDOWN: Readonly<Record<TiamatLineKind, number>> = {
  deploy: 0,
  death: 0,
  eyebeam: 10,
  throw: 8,
  melee: 8,
  vehicle: 8,
  howitzer: 10,
  minigun: 12,
  kill: 9,
  shield_up: 8,
  shield_bash: 6,
  shield_down: 10,
  hurt: 6,
  low_health: 20,
  grudge: 10,
  revenge: 6,
  car_throw: 6,
  car_hit_air: 4,
  car_miss: 6,
  anti_jet: 10,
  aircraft_spotted: 14,
  player_shot: 7,
  rocket_block: 6,
  rocket_catch: 6,
  rocket_return: 6,
  rage: 25,
  jet_swat: 8,
  jet_swat_miss: 8,
  spot: 10,
  flee: 16,
  surrender: 16,
  cower: 20,
  execute: 15,
  player_multikill: 18,
  player_down: 12,
  player_vehicle: 20,
  player_frame: 30,
  airstrike: 15,
  warthog: 15,
  ac130: 20,
  nuke: 30,
  callin: 15,
  callin_close: 10,
  aircraft_down: 10,
  kill_steal: 20,
  lull: 40,
  wave_start: 10,
  wave_clear: 10,
  idle: 45,
  idle_sit: 20,
  idle_kick: 20,
  idle_clean: 20,
  talk_calm: 0,
  talk_fight: 0,
  talk_hurt: 0,
  talk_wrecked: 0,
  talk_shot: 0,
  talk_annoyed: 0,
  talk_order: 0,
};

/** Rough seconds a line takes when its clip has not told us yet (his shouted delivery runs ~0.075 s a character). */
export function tiamatLineSeconds(text: string): number {
  return Math.max(1.0, text.length * 0.075);
}

/** Proximity gain 0..1 at `dist` metres: 1 to PROX_NEAR, then a slow curve to 0 at the earshot. */
export function tiamatAttenuation(dist: number): number {
  if (dist <= PROX_NEAR) return 1;
  if (dist >= TIAMAT_CHAT_EARSHOT) return 0;
  return Math.pow(1 - (dist - PROX_NEAR) / (TIAMAT_CHAT_EARSHOT - PROX_NEAR), PROX_CURVE);
}

/** Something that wants to hear every line he says (banter and talk keep their memory with it). */
export type TiamatSaidListener = (line: TiamatLine, subject: TiamatSubject | null) => void;

const _toSpeaker = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _fallbackPos = new THREE.Vector3();
const _lookPoint = new THREE.Vector3();

/** Seconds he keeps looking at the player after his answer to a talk press ends. */
export const TALK_LOOK_AFTER = 1.5;

let sharedVoiceManifest: Promise<ReadonlySet<string>> | null = null;

async function loadVoiceManifest(): Promise<ReadonlySet<string>> {
  try {
    const r = await fetch(`${VOICE_BASE}manifest.json`, { cache: 'no-cache' });
    if (!r.ok) return new Set();
    const data = (await r.json()) as { clips?: unknown } | null;
    if (Array.isArray(data?.clips)) {
      return new Set(data.clips.filter((c): c is string => typeof c === 'string'));
    }
  } catch {
    // Missing or offline manifest safely keeps lines text-only.
  }
  return new Set();
}

function isBoxKind(kind: TiamatLineKind): boolean {
  return kind === 'deploy' || kind === 'death';
}

interface Pending {
  kind: TiamatLineKind;
  subject: TiamatSubject | null;
  age: number;
  readonly origin: THREE.Vector3;
}

export class TiamatRadio {
  private readonly box: HTMLElement | null = null;
  private readonly nameLabel: Label | null = null;
  private readonly tagLabel: Label | null = null;
  private readonly textLabel: Label | null = null;
  private readonly face: Portrait | null = null;
  private readonly voice: Voice | null = null;
  private readonly airtime: Airtime | null = null;
  private readonly settings: Settings | null = null;
  private readonly picker = new TiamatLinePicker();
  /** Seconds each kind must still wait. */
  private readonly kindWait = new Map<TiamatLineKind, number>();
  /** Seconds since he last stopped talking (0 while talking). */
  private quiet = 999;
  /** Priority of the line he is on. */
  private currentPriority = 0;
  private pending: Pending | null = null;
  private readonly listeners: TiamatSaidListener[] = [];
  /** Seconds since the radio was created or he deployed; banter waits for his entrance to finish. */
  private sinceDeploy = 0;
  /** True from his death line to the next deploy. */
  private down = false;

  /** Ambient commentary: what he sees (banter.ts). */
  readonly banter: TiamatBanter;
  /** The `[E] TALK` prompt and his answers (talk.ts). */
  readonly talk: TiamatTalk;
  /**
   * Optional: his health as a share of max (0..1), set by controller.ts. Talk uses it to answer hurt; without it, talk
   * goes by his recent `hurt` / `low_health` barks.
   */
  healthShare: (() => number) | null = null;

  // ---- Proximity voice player (distance rolloff + stereo pan, no radio box) ----
  private proxAudio: HTMLAudioElement | null = null;
  private proxAc: AudioContext | null = null;
  private proxSrc: MediaElementAudioSourceNode | null = null;
  private proxGain: GainNode | null = null;
  private proxPan: StereoPannerNode | null = null;
  private proxWired = false;
  private proxPlaying = false;
  private proxClock = 0;
  private proxKnown: ReadonlySet<string> | null = null;
  private readonly proxPos = new THREE.Vector3();
  /** Seconds he still turns to the player who talked to him (his answer plus TALK_LOOK_AFTER); 0 when not. */
  private talkLook = 0;
  /**
   * Co-op host: is anyone (any player) within earshot of `pos`? Then a line is picked even when this player is too far
   * to hear it: the others hear it. Null alone: the earshot is this player's.
   */
  earshot: ((pos: THREE.Vector3) => boolean) | null = null;
  /** Co-op host: the head of the player whose [E] TALK he is answering, when it is another player's. Read by `talkLookPoint`. */
  talkLookFrom: (() => THREE.Vector3 | null) | null = null;
  /** A copy on another player's screen (puppet.ts): it never picks a line, it only says the ones the host picked. */
  puppet = false;

  constructor(private readonly ctx: Ctx) {
    this.banter = new TiamatBanter(ctx, this);
    this.talk = new TiamatTalk(ctx, this);
    this.onSaid(line => {
      if (line.kind.startsWith('talk_')) this.talkLook = tiamatLineSeconds(line.text) + TALK_LOOK_AFTER;
    });
    if (typeof document === 'undefined') return;
    const settings = (ctx.hud as unknown as Partial<Hud> | undefined)?.settings;
    if (!settings) return;
    this.settings = settings;

    this.voice = new Voice(ctx, settings);
    this.airtime = new Airtime(this.voice);
    this.face = new Portrait('cmd-face');

    const nameEl = span('cmd-name');
    const tagEl = span('cmd-tag');
    const textEl = h('p', 'cmd-text');
    this.nameLabel = new Label(nameEl);
    this.tagLabel = new Label(tagEl);
    this.textLabel = new Label(textEl);
    this.box = div('cmd-box ms-radio tiamat', this.face.el, div('cmd-body', div('cmd-head', nameEl, tagEl), textEl));
    this.box.style.zIndex = '55';

    const host = document.querySelector('#ui .hud') ?? document.getElementById('ui') ?? document.body;
    host.appendChild(this.box);

    // Pre-fetch the voice manifest once so proximity lines know which MP3s exist.
    sharedVoiceManifest ??= loadVoiceManifest();
    void sharedVoiceManifest.then(set => {
      this.proxKnown = set;
    });
  }

  /** True while TIAMAT is speaking (radio box or proximity voice). */
  get talking(): boolean {
    return (this.airtime?.talking ?? false) || this.proxPlaying || this.proxClock > 0;
  }

  /** Seconds since he last finished a line. */
  get quietFor(): number {
    return this.quiet;
  }

  /** Seconds since he deployed (or since the radio was made). */
  get deployedFor(): number {
    return this.sinceDeploy;
  }

  /** True after his death line until he deploys again. */
  get isDown(): boolean {
    return this.down;
  }

  /**
   * Where his head and eyes should turn: the head of the player who pressed E to talk, while he answers and for
   * `TALK_LOOK_AFTER` seconds after; otherwise null. The returned vector is reused: copy it, do not keep it.
   */
  talkLookPoint(): THREE.Vector3 | null {
    if (this.talkLook <= 0 || this.down) return null;
    const other = this.talkLookFrom?.();
    if (other) return _lookPoint.copy(other);
    const p = this.ctx.player as unknown as { position?: THREE.Vector3; eye?: THREE.Vector3 } | undefined;
    const head = p?.eye ?? p?.position;
    return head ? _lookPoint.copy(head) : null;
  }

  /** Seconds the kind must still wait before it may be said. */
  kindCooldown(kind: TiamatLineKind): number {
    return this.kindWait.get(kind) ?? 0;
  }

  /** Hear every line he says. Returns the unsubscribe. */
  onSaid(fn: TiamatSaidListener): () => void {
    this.listeners.push(fn);
    return () => {
      const i = this.listeners.indexOf(fn);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  /**
   * Says a line of `kind`, about `subject` when it has lines of its own (else the kind's generic lines).
   *  - `'deploy'` / `'death'`: the global radio box, always.
   *  - Everything else: proximity voice + bottom-left comms, only when the player is within `TIAMAT_CHAT_EARSHOT`, and
   *    only when the priority rules above let it through. `force` skips those rules (never the earshot).
   */
  bark(kind: TiamatLineKind, origin?: THREE.Vector3 | null, force = false, subject?: TiamatSubject | null): TiamatLine | null {
    const sub = subject ?? null;
    if (isBoxKind(kind)) return this.sayBox(kind, sub);

    if (this.puppet) return null;
    const pos = origin ?? this.ctx.player?.position ?? _fallbackPos.set(0, 0, 0);
    const playerPos = this.ctx.player?.position;
    if (this.earshot ? !this.earshot(pos) : playerPos && pos.distanceTo(playerPos) > TIAMAT_CHAT_EARSHOT) return null;

    const priority = TIAMAT_PRIORITY[kind] ?? 2;
    if (!force) {
      if (this.down || this.airtime?.held || (this.airtime?.talking ?? false)) return null;
      if (this.kindCooldown(kind) > 0) return null;
      if (this.proxPlaying || this.proxClock > 0) {
        // Only banter may be cut short, and only by something that matters more.
        if (!(this.currentPriority <= 1 && priority > this.currentPriority)) {
          if (priority >= 3) this.hold(kind, sub, pos);
          return null;
        }
      } else {
        const gap = priority >= 3 ? URGENT_GAP : priority <= 1 ? BANTER_GAP : TIAMAT_GAP;
        if (this.quiet < gap) {
          if (priority >= 3) this.hold(kind, sub, pos);
          return null;
        }
      }
    } else if (this.airtime?.held) {
      return null;
    }

    return this.speak(kind, sub, pos, priority);
  }

  /**
   * A copy on another player's screen says the line the host picked (net/world/tiamat.ts): the radio box for his deploy
   * and death, else his voice from `origin` with the subtitle, heard by this player only within earshot. A line with no
   * clip yet (`textOnly`) shows its subtitle without a sound, as on the host.
   */
  sayLine(line: TiamatLine, origin: THREE.Vector3, subject: TiamatSubject | null = null): void {
    if (isBoxKind(line.kind)) {
      this.sayBox(line.kind, subject, line);
      return;
    }
    this.speak(line.kind, subject, origin, TIAMAT_PRIORITY[line.kind] ?? 2, line);
  }

  private hold(kind: TiamatLineKind, subject: TiamatSubject | null, pos: THREE.Vector3): void {
    const p = this.pending;
    if (p && (TIAMAT_PRIORITY[p.kind] ?? 2) > (TIAMAT_PRIORITY[kind] ?? 2) && p.age < PENDING_LIFE) return;
    if (p) {
      p.kind = kind;
      p.subject = subject;
      p.age = 0;
      p.origin.copy(pos);
    } else {
      this.pending = { kind, subject, age: 0, origin: pos.clone() };
    }
  }

  private speak(kind: TiamatLineKind, subject: TiamatSubject | null, pos: THREE.Vector3, priority: number, chosen?: TiamatLine): TiamatLine {
    const line = chosen ?? this.picker.pick(kind, subject);
    this.stopProximityAudio();
    if (this.pending?.kind === kind) this.pending = null;
    this.kindWait.set(kind, TIAMAT_KIND_COOLDOWN[kind] ?? 6);
    this.currentPriority = priority;
    this.quiet = 0;
    this.proxPos.copy(pos);
    this.proxClock = tiamatLineSeconds(line.text);

    // Picked for another player in earshot while this one is out of it: they hear it, this one does not.
    const playerPos = this.ctx.player?.position;
    if (playerPos && pos.distanceTo(playerPos) > TIAMAT_CHAT_EARSHOT) {
      this.notify(line, subject);
      return line;
    }

    this.ctx.events?.emit?.('comms:line', {
      kind: 'ally',
      ally: true,
      speaker: 'TIAMAT',
      squad: 'TIAMAT',
      enemy: null,
      text: line.text,
      position: pos.clone(),
    });

    if (!line.textOnly) this.playProximityClip(line.id, pos);
    this.notify(line, subject);
    return line;
  }

  private sayBox(kind: TiamatLineKind, subject: TiamatSubject | null, chosen?: TiamatLine): TiamatLine {
    const line = chosen ?? this.picker.pick(kind, subject);
    this.down = kind === 'death';
    if (kind === 'deploy') this.sinceDeploy = 0;
    this.pending = null;
    this.currentPriority = 4;
    this.quiet = 0;
    this.stopProximityAudio();
    this.proxClock = 0;
    if (this.box && this.face && this.voice && this.airtime && this.nameLabel && this.tagLabel && this.textLabel) {
      this.box.className = `cmd-box ms-radio on bark tiamat ${line.tone}`;
      this.nameLabel.set('TIAMAT');
      this.tagLabel.set(
        kind === 'death'
          ? 'Council Annihilation Engine // Signal Lost'
          : 'Council Annihilation Engine // Allied Channel',
      );
      this.textLabel.set(line.text);
      this.face.set('tiamat', line.tone);
      this.ctx.audio?.play?.('walkietalkie_fire', { pitch: 0.56, volume: 0.36, unaffectedByTime: true });
      this.voice.say([line.textOnly ? null : line.id]);
      this.airtime.begin(line.text, () => {
        // Dismissal handled in update() when airtime finishes.
      });
    }
    this.notify(line, subject);
    return line;
  }

  private notify(line: TiamatLine, subject: TiamatSubject | null): void {
    for (let i = 0; i < this.listeners.length; i++) this.listeners[i]!(line, subject);
  }

  private playProximityClip(id: string, pos: THREE.Vector3): void {
    if (typeof Audio === 'undefined' || !this.settings) return;
    const baseLevel = this.settings.master * this.settings.sfx * this.settings.voices;
    if (baseLevel <= 0) return;
    if (this.proxKnown && !this.proxKnown.has(id)) return;

    if (!this.proxAudio) {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.addEventListener('ended', () => {
        this.proxPlaying = false;
        this.proxClock = 0;
      });
      audio.addEventListener('error', () => {
        this.proxPlaying = false;
      });
      audio.addEventListener('loadedmetadata', () => {
        // The real length beats the estimate.
        if (this.proxPlaying && Number.isFinite(audio.duration)) this.proxClock = audio.duration + 0.05;
      });
      this.proxAudio = audio;
    }

    this.ensureProximityAudioGraph();
    this.proxAudio.pause();
    this.proxAudio.src = `${VOICE_BASE}${id}.mp3`;
    this.proxAudio.currentTime = 0;
    this.proxPlaying = true;
    this.applyProximityMix(pos);
    if (this.proxAc && this.proxAc.state === 'suspended') {
      void this.proxAc.resume().catch(() => {});
    }
    void this.proxAudio.play().catch(() => {
      this.proxPlaying = false;
    });
  }

  private ensureProximityAudioGraph(): void {
    if (this.proxWired || !this.proxAudio) return;
    this.proxWired = true;
    if (typeof AudioContext === 'undefined') return;
    try {
      const audioSys = this.ctx.audio as unknown as {
        context?: AudioContext;
        voiceBus?: AudioNode;
      } | undefined;
      const ac = audioSys?.context ?? new AudioContext({ latencyHint: 'interactive' });
      this.proxAc = ac;
      this.proxSrc = ac.createMediaElementSource(this.proxAudio);
      this.proxGain = ac.createGain();
      this.proxPan = typeof ac.createStereoPanner === 'function' ? ac.createStereoPanner() : null;
      const dest = audioSys?.voiceBus ?? ac.destination;
      if (this.proxPan) {
        this.proxSrc.connect(this.proxGain);
        this.proxGain.connect(this.proxPan);
        this.proxPan.connect(dest);
      } else {
        this.proxSrc.connect(this.proxGain);
        this.proxGain.connect(dest);
      }
    } catch {
      this.proxAc = null;
      this.proxSrc = null;
      this.proxGain = null;
      this.proxPan = null;
    }
  }

  private applyProximityMix(pos: THREE.Vector3): void {
    if (!this.settings || !this.proxAudio) return;
    const playerPos = this.ctx.player?.position;
    const cam = this.ctx.render?.camera;
    if (cam) cam.getWorldPosition(_camPos);
    else if (playerPos) _camPos.copy(playerPos);
    else _camPos.copy(pos);

    const dist = _camPos.distanceTo(pos);
    const atten = tiamatAttenuation(dist);

    const audioSys = this.ctx.audio as unknown as { voiceBus?: AudioNode } | undefined;
    const onBus = Boolean(this.proxGain && audioSys?.voiceBus);
    const userLevel = onBus
      ? this.settings.voices
      : this.settings.master * this.settings.sfx * this.settings.voices;
    const targetGain = clamp(userLevel * atten * PROX_GAIN_BOOST, 0, 2);

    if (this.proxGain && this.proxAc) {
      this.proxGain.gain.setTargetAtTime(targetGain, this.proxAc.currentTime, 0.03);
      if (this.proxPan && cam && dist > 0.5) {
        _toSpeaker.subVectors(pos, _camPos).normalize();
        _camRight.set(1, 0, 0).applyQuaternion(cam.quaternion);
        // Narrower pan up close: he is huge, his voice comes from all of him.
        const width = dist < 12 ? 0.5 : 0.85;
        const pan = clamp(_toSpeaker.dot(_camRight) * width, -0.85, 0.85);
        this.proxPan.pan.setTargetAtTime(pan, this.proxAc.currentTime, 0.03);
      }
      this.proxAudio.volume = 1;
    } else {
      this.proxAudio.volume = clamp(targetGain, 0, 1);
    }
  }

  private stopProximityAudio(): void {
    this.proxPlaying = false;
    this.proxClock = 0;
    if (this.proxAudio) {
      this.proxAudio.pause();
      this.proxAudio.currentTime = 0;
    }
  }

  update(dt: number, origin?: THREE.Vector3 | null): void {
    this.sinceDeploy += dt;
    if (this.talkLook > 0) this.talkLook = Math.max(0, this.talkLook - dt);
    for (const [kind, left] of this.kindWait) {
      if (left > 0) this.kindWait.set(kind, Math.max(0, left - dt));
    }
    if (this.proxClock > 0) this.proxClock = Math.max(0, this.proxClock - dt);
    if (origin) this.proxPos.copy(origin);
    if (this.proxPlaying) this.applyProximityMix(this.proxPos);

    if (this.talking) {
      this.quiet = 0;
    } else {
      if (this.quiet === 0) this.currentPriority = 0;
      this.quiet += dt;
    }

    // An urgent line that had to wait goes as soon as he stops.
    const p = this.pending;
    if (p) {
      p.age += dt;
      if (p.age > PENDING_LIFE || this.down) this.pending = null;
      else if (!this.talking && this.quiet >= URGENT_GAP && origin) {
        this.pending = null;
        this.bark(p.kind, origin, false, p.subject);
      }
    }

    if (origin && !this.down) {
      if (!this.puppet) this.banter.update(dt, origin);
      this.talk.update(dt, origin);
    } else {
      this.talk.update(dt, null);
    }

    if (!this.voice || !this.airtime || !this.face || !this.box) return;
    this.voice.update(dt);
    const wasUp = this.airtime.up;
    this.airtime.update(dt);
    if (!wasUp) return;
    this.face.update(dt, this.airtime.talking);
    if (!this.airtime.up) this.box.classList.remove('on');
  }

  hush(): void {
    this.pending = null;
    this.talkLook = 0;
    this.kindWait.clear();
    this.quiet = 999;
    this.currentPriority = 0;
    this.stopProximityAudio();
    this.voice?.stop();
    this.airtime?.clear();
    this.box?.classList.remove('on');
    this.talk.update(0, null);
  }

  dispose(): void {
    this.hush();
    this.banter.dispose();
    this.talk.dispose();
    try { this.proxSrc?.disconnect(); } catch {}
    try { this.proxGain?.disconnect(); } catch {}
    try { this.proxPan?.disconnect(); } catch {}
    this.proxSrc = null;
    this.proxGain = null;
    this.proxPan = null;
    this.proxAudio = null;
    this.box?.remove();
    this.listeners.length = 0;
  }
}
