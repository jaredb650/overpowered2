/**
 * Dialogue & proximity-voice controller for **TIAMAT** — Council Annihilation Engine (`TiamatRadio`).
 *
 * Channel split:
 *   - **Global Radio Dialogue Box (`.cmd-box.tiamat`)**: ONLY `deploy` (spawn-in) and `death` (chassis
 *     disabled) open TIAMAT's animated horned portrait radio box and play global radio audio.
 *   - **Proximity Bottom-Left Combat Chat (`comms:line`)**: ALL combat barks (`eyebeam`, `throw`, `melee`,
 *     `vehicle`, `howitzer`, `minigun`, `kill`) are strictly proximity-gated (`TIAMAT_CHAT_EARSHOT = 65 m`),
 *     appear in the bottom-left HUD comms/chat feed (`TIAMAT`), and play their voiced `audio/voice/<id>.mp3`
 *     recording with real-time distance rolloff + stereo panning from TIAMAT's world position.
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
import { TiamatLinePicker, type TiamatLine, type TiamatLineKind } from './lines';

const DEFAULT_COOLDOWN = 7.5;
const VOICE_BASE = 'audio/voice/';
/** Proximity earshot for TIAMAT's combat barks (matches `ChatterVoices.EARSHOT`). */
export const TIAMAT_CHAT_EARSHOT = 65;
const PROX_NEAR = 14;
const PROX_GAIN_BOOST = 1.45;

const _toSpeaker = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _fallbackPos = new THREE.Vector3();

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
  private cooldown = 0;

  // ---- Lightweight Proximity Combat Voice Player (distance rolloff + stereo pan, NO radio box!) ----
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

  constructor(private readonly ctx: Ctx) {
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

    // Pre-fetch the voice manifest once so proximity combat barks know which MP3s exist.
    sharedVoiceManifest ??= loadVoiceManifest();
    void sharedVoiceManifest.then(set => {
      this.proxKnown = set;
    });
  }

  /** True while TIAMAT is currently speaking (global radio box OR proximity combat shout). */
  get talking(): boolean {
    return (this.airtime?.talking ?? false) || this.proxPlaying || this.proxClock > 0;
  }

  /**
   * Triggers a TIAMAT line:
   *  - `'deploy'` / `'death'`: opens the global `.cmd-box.tiamat` radio dialogue box.
   *  - All combat barks: proximity-gated (`<= 65 m`), shown in the bottom-left chat/comms feed,
   *    and played with 3D distance attenuation & stereo panning from `origin`.
   */
  bark(kind: TiamatLineKind, origin?: THREE.Vector3 | null, force = false): TiamatLine | null {
    if (!force && (this.cooldown > 0 || this.airtime?.held || this.proxPlaying)) return null;

    if (isBoxKind(kind)) {
      const line = this.picker.pick(kind);
      this.cooldown = kind === 'deploy' ? 4.5 : DEFAULT_COOLDOWN;
      this.stopProximityAudio();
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
        this.voice.say([line.id]);
        this.airtime.begin(line.text, () => {
          // Dismissal handled cleanly in update() when airtime finishes.
        });
      }
      return line;
    }

    // ---- Proximity-Based Bottom-Left Chat Combat Bark (NEVER spawns global radio box!) ----
    const pos = origin ?? this.ctx.player?.position ?? _fallbackPos.set(0, 0, 0);
    const playerPos = this.ctx.player?.position;
    if (playerPos && pos.distanceTo(playerPos) > TIAMAT_CHAT_EARSHOT) {
      return null;
    }

    const line = this.picker.pick(kind);
    this.cooldown = DEFAULT_COOLDOWN;
    this.proxPos.copy(pos);
    this.proxClock = Math.max(1.8, line.text.length * 0.048);

    this.ctx.events?.emit?.('comms:line', {
      kind: 'ally',
      ally: true,
      speaker: 'TIAMAT',
      squad: 'TIAMAT',
      enemy: null,
      text: line.text,
      position: pos.clone(),
    });

    this.playProximityClip(line.id, pos);
    return line;
  }

  private playProximityClip(id: string, pos: THREE.Vector3): void {
    if (typeof Audio === 'undefined' || !this.settings) return;
    const baseLevel = this.settings.master * this.settings.sfx * this.settings.voices;
    if (baseLevel <= 0) return;
    if (this.proxKnown && !this.proxKnown.has(id)) return;

    if (!this.proxAudio) {
      this.proxAudio = new Audio();
      this.proxAudio.preload = 'auto';
      this.proxAudio.addEventListener('ended', () => {
        this.proxPlaying = false;
      });
      this.proxAudio.addEventListener('error', () => {
        this.proxPlaying = false;
      });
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
    const atten = dist <= PROX_NEAR
      ? 1
      : dist >= TIAMAT_CHAT_EARSHOT
        ? 0
        : Math.pow(1 - (dist - PROX_NEAR) / (TIAMAT_CHAT_EARSHOT - PROX_NEAR), 1.45);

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
        const pan = clamp(_toSpeaker.dot(_camRight), -0.92, 0.92);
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
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.proxClock > 0) this.proxClock = Math.max(0, this.proxClock - dt);
    if (origin) this.proxPos.copy(origin);
    if (this.proxPlaying) {
      this.applyProximityMix(this.proxPos);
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
    this.cooldown = 0;
    this.stopProximityAudio();
    this.voice?.stop();
    this.airtime?.clear();
    this.box?.classList.remove('on');
  }

  dispose(): void {
    this.hush();
    try { this.proxSrc?.disconnect(); } catch {}
    try { this.proxGain?.disconnect(); } catch {}
    try { this.proxPan?.disconnect(); } catch {}
    this.proxSrc = null;
    this.proxGain = null;
    this.proxPan = null;
    this.proxAudio = null;
    this.box?.remove();
  }
}
