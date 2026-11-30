import { describe, expect, it, vi } from 'vitest';
import { SUMP_ANCHORS, SUMP_NEW_BOSSES, SUMP_NEW_ENEMIES, SUMP_SECTIONS, SUMP_SPEAKERS } from './ids';
import {
  SUMP_SFX_CUES,
  SUMP_SFX_CUE_IDS,
  SumpSfx,
  type SumpSfxCueId,
} from './sfx';

interface ParamEvent {
  readonly kind: 'set' | 'linear' | 'exp';
  readonly value: number;
  readonly time: number;
}

class MockAudioParam {
  value: number;
  readonly events: ParamEvent[] = [];

  constructor(initial = 0) {
    this.value = initial;
  }

  setValueAtTime(value: number, startTime: number): this {
    if (!Number.isFinite(value) || !Number.isFinite(startTime) || startTime < 0) {
      throw new RangeError(`Invalid setValueAtTime(${value}, ${startTime})`);
    }
    this.value = value;
    this.events.push({ kind: 'set', value, time: startTime });
    return this;
  }

  linearRampToValueAtTime(value: number, endTime: number): this {
    if (!Number.isFinite(value) || !Number.isFinite(endTime) || endTime < 0) {
      throw new RangeError(`Invalid linearRampToValueAtTime(${value}, ${endTime})`);
    }
    this.events.push({ kind: 'linear', value, time: endTime });
    return this;
  }

  exponentialRampToValueAtTime(value: number, endTime: number): this {
    if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(endTime) || endTime < 0) {
      throw new RangeError(`Invalid exponentialRampToValueAtTime(${value}, ${endTime})`);
    }
    this.events.push({ kind: 'exp', value, time: endTime });
    return this;
  }
}

class MockAudioNode {
  readonly outputs: Array<MockAudioNode | MockAudioParam> = [];
  disconnected = false;

  connect(dest: MockAudioNode | MockAudioParam): MockAudioNode | void {
    this.outputs.push(dest);
    if (dest instanceof MockAudioNode) return dest;
  }

  disconnect(): void {
    this.disconnected = true;
    this.outputs.length = 0;
  }
}

class MockGainNode extends MockAudioNode {
  readonly gain = new MockAudioParam(1);
}

class MockOscillatorNode extends MockAudioNode {
  type: OscillatorType = 'sine';
  readonly frequency = new MockAudioParam(440);
  startTime: number | null = null;
  stopTime: number | null = null;

  start(when = 0): void {
    if (!Number.isFinite(when) || when < 0) throw new RangeError(`Invalid start(${when})`);
    this.startTime = when;
  }

  stop(when = 0): void {
    if (!Number.isFinite(when) || (this.startTime !== null && when <= this.startTime)) {
      throw new RangeError(`Invalid stop(${when}) after start(${this.startTime})`);
    }
    this.stopTime = when;
  }
}

class MockBiquadFilterNode extends MockAudioNode {
  type: BiquadFilterType = 'lowpass';
  readonly frequency = new MockAudioParam(350);
  readonly Q = new MockAudioParam(1);
}

class MockWaveShaperNode extends MockAudioNode {
  curve: Float32Array<ArrayBuffer> | null = null;
  oversample: OverSampleType = 'none';
}

class MockStereoPannerNode extends MockAudioNode {
  readonly pan = new MockAudioParam(0);
}

class MockAudioBuffer {
  readonly channels: Float32Array[];
  readonly duration: number;

  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
  ) {
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
    this.duration = length / sampleRate;
  }

  getChannelData(channel: number): Float32Array {
    const ch = this.channels[channel];
    if (!ch) throw new RangeError(`No channel ${channel}`);
    return ch;
  }
}

class MockAudioBufferSourceNode extends MockAudioNode {
  buffer: MockAudioBuffer | null = null;
  loop = false;
  startTime: number | null = null;
  stopTime: number | null = null;

  start(when = 0): void {
    if (!Number.isFinite(when) || when < 0) throw new RangeError(`Invalid buffer start(${when})`);
    this.startTime = when;
  }

  stop(when = 0): void {
    if (!Number.isFinite(when) || (this.startTime !== null && when <= this.startTime)) {
      throw new RangeError(`Invalid buffer stop(${when}) after start(${this.startTime})`);
    }
    this.stopTime = when;
  }
}

interface MockAudioContextOptions {
  state?: AudioContextState;
  currentTime?: number;
  sampleRate?: number;
  supportWaveShaper?: boolean;
  supportStereoPanner?: boolean;
}

class MockAudioContext {
  state: AudioContextState;
  currentTime: number;
  readonly sampleRate: number;
  readonly destination = new MockAudioNode();

  readonly gains: MockGainNode[] = [];
  readonly oscillators: MockOscillatorNode[] = [];
  readonly filters: MockBiquadFilterNode[] = [];
  readonly shapers: MockWaveShaperNode[] = [];
  readonly panners: MockStereoPannerNode[] = [];
  readonly buffers: MockAudioBuffer[] = [];
  readonly bufferSources: MockAudioBufferSourceNode[] = [];

  readonly resume = vi.fn(async () => {
    if (this.state === 'suspended') this.state = 'running';
  });
  readonly close = vi.fn(async () => {
    this.state = 'closed';
  });

  createWaveShaper?: () => MockWaveShaperNode;
  createStereoPanner?: () => MockStereoPannerNode;

  constructor(opts: MockAudioContextOptions = {}) {
    this.state = opts.state ?? 'running';
    this.currentTime = opts.currentTime ?? 10.5;
    this.sampleRate = opts.sampleRate ?? 48000;

    if (opts.supportWaveShaper !== false) {
      this.createWaveShaper = () => {
        const node = new MockWaveShaperNode();
        this.shapers.push(node);
        return node;
      };
    }
    if (opts.supportStereoPanner !== false) {
      this.createStereoPanner = () => {
        const node = new MockStereoPannerNode();
        this.panners.push(node);
        return node;
      };
    }
  }

  createGain(): MockGainNode {
    const node = new MockGainNode();
    this.gains.push(node);
    return node;
  }

  createOscillator(): MockOscillatorNode {
    const node = new MockOscillatorNode();
    this.oscillators.push(node);
    return node;
  }

  createBiquadFilter(): MockBiquadFilterNode {
    const node = new MockBiquadFilterNode();
    this.filters.push(node);
    return node;
  }

  createBuffer(channels: number, length: number, sampleRate: number): MockAudioBuffer {
    const buf = new MockAudioBuffer(channels, length, sampleRate);
    this.buffers.push(buf);
    return buf;
  }

  createBufferSource(): MockAudioBufferSourceNode {
    const node = new MockAudioBufferSourceNode();
    this.bufferSources.push(node);
    return node;
  }

  /** Asserts that `node` can reach `target` (e.g. `destination`) via `.connect()` edges. */
  reaches(start: MockAudioNode, target: MockAudioNode): boolean {
    const visited = new Set<MockAudioNode>();
    const stack: MockAudioNode[] = [start];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (cur === target) return true;
      if (visited.has(cur)) continue;
      visited.add(cur);
      for (const out of cur.outputs) {
        if (out instanceof MockAudioNode) stack.push(out);
      }
    }
    return false;
  }
}

function asAudioContext(mock: MockAudioContext): AudioContext {
  return mock as unknown as AudioContext;
}

describe('campaign/sump/sfx', () => {
  it('exports a complete pure cue registry covering all 30 Darkness, Enemy, Boss, and Seraphim cues', () => {
    expect(SUMP_SFX_CUE_IDS).toHaveLength(30);

    const byCategory = {
      darkness: 0,
      enemy: 0,
      boss: 0,
      seraphim: 0,
    };

    for (const id of SUMP_SFX_CUE_IDS) {
      const def = SUMP_SFX_CUES[id];
      expect(def.id).toBe(id);
      expect(def.durationSec).toBeGreaterThan(0);
      expect(def.defaultGain).toBeGreaterThan(0);
      expect(def.defaultGain).toBeLessThanOrEqual(1);
      expect(def.description.length).toBeGreaterThan(10);
      byCategory[def.category]++;
    }

    expect(byCategory).toEqual({
      darkness: 4,
      enemy: 14,
      boss: 10,
      seraphim: 2,
    });

    // Cross-check canonical IDs from ./ids
    expect(SUMP_SFX_CUES.lampBreakerSnap.section).toBe(SUMP_SECTIONS.tallowBlackout);
    expect(SUMP_SFX_CUES.spitterSacBurst.enemy).toBe(SUMP_NEW_ENEMIES.spitter);
    expect(SUMP_SFX_CUES.houndLungeBite.enemy).toBe(SUMP_NEW_ENEMIES.hound);
    expect(SUMP_SFX_CUES.butcherBladeSpark.enemy).toBe(SUMP_NEW_ENEMIES.butcher);
    expect(SUMP_SFX_CUES.bloaterCystPop.enemy).toBe(SUMP_NEW_ENEMIES.bloater);
    expect(SUMP_SFX_CUES.howlerFeedbackShriek.enemy).toBe(SUMP_NEW_ENEMIES.howler);
    expect(SUMP_SFX_CUES.lurkerTendrilSnap.enemy).toBe(SUMP_NEW_ENEMIES.lurker);
    expect(SUMP_SFX_CUES.misprintCableSnap.boss).toBe(SUMP_NEW_BOSSES.misprint);
    expect(SUMP_SFX_CUES.remainderLidOpen.boss).toBe(SUMP_NEW_BOSSES.remainder);
    expect(SUMP_SFX_CUES.seraphimUnfoldChord.speaker).toBe(SUMP_SPEAKERS.angel);
    expect(SUMP_SFX_CUES.councilCarrierSlam.speaker).toBe(SUMP_SPEAKERS.council);
  });

  it('schedules valid oscillators, noise buffers, gains, and routing cleanly for every single cue', () => {
    for (const cueId of SUMP_SFX_CUE_IDS) {
      const mock = new MockAudioContext({ currentTime: 12.25 });
      const sfx = new SumpSfx({ context: asAudioContext(mock) });

      expect(sfx.play(cueId), `cue ${cueId} should play`).toBe(true);

      const totalSources = mock.oscillators.length + mock.bufferSources.length;
      expect(totalSources, `cue ${cueId} should schedule at least one source`).toBeGreaterThan(0);
      expect(mock.gains.length, `cue ${cueId} should create master + cue/envelope gains`).toBeGreaterThanOrEqual(2);

      // Every oscillator must be started, stopped cleanly after start, and connected to either destination or an AudioParam (FM)
      for (const osc of mock.oscillators) {
        expect(osc.startTime, `${cueId} osc start`).not.toBeNull();
        expect(osc.stopTime, `${cueId} osc stop`).not.toBeNull();
        expect(osc.startTime!).toBeGreaterThanOrEqual(mock.currentTime);
        expect(osc.stopTime!).toBeGreaterThan(osc.startTime!);

        const reachesDest = mock.reaches(osc, mock.destination);
        const modulatesParam = osc.outputs.some(
          o => o instanceof MockGainNode && o.outputs.some(p => p instanceof MockAudioParam),
        );
        expect(reachesDest || modulatesParam, `${cueId} osc should route to output or FM param`).toBe(true);
      }

      // Every buffer source must have a populated buffer, valid start/stop, and reach destination
      for (const src of mock.bufferSources) {
        expect(src.buffer, `${cueId} buffer assigned`).not.toBeNull();
        expect(src.loop, `${cueId} noise buffer loops cleanly`).toBe(true);
        expect(src.startTime).not.toBeNull();
        expect(src.stopTime).not.toBeNull();
        expect(src.startTime!).toBeGreaterThanOrEqual(mock.currentTime);
        expect(src.stopTime!).toBeGreaterThan(src.startTime!);
        expect(mock.reaches(src, mock.destination), `${cueId} buffer source routes to destination`).toBe(true);
      }
    }
  });

  it('runs every dedicated SumpSfx method cleanly and verifies key acoustic signatures', () => {
    const mock = new MockAudioContext({ currentTime: 4.0 });
    const sfx = new SumpSfx({ context: asAudioContext(mock) });

    // 1. Darkness & Tallow Works — 8 lamps in tallow_blackout
    for (let i = 0; i < SUMP_ANCHORS.deep.tallowLamps.length; i++) {
      expect(sfx.lampBreakerSnap(i)).toBe(true);
    }
    // Check lamp 0 vs lamp 7 distinct pitch/weight
    const lamp0Mock = new MockAudioContext({ currentTime: 1.0 });
    const lamp7Mock = new MockAudioContext({ currentTime: 1.0 });
    new SumpSfx({ context: asAudioContext(lamp0Mock) }).lampBreakerSnap(0);
    new SumpSfx({ context: asAudioContext(lamp7Mock) }).lampBreakerSnap(7);
    expect(lamp0Mock.oscillators[0]!.frequency.events[0]!.value).toBeGreaterThan(
      lamp7Mock.oscillators[0]!.frequency.events[0]!.value,
    );

    // Helmet lamp toggle ON vs OFF
    const onMock = new MockAudioContext({ currentTime: 2.0 });
    const offMock = new MockAudioContext({ currentTime: 2.0 });
    expect(new SumpSfx({ context: asAudioContext(onMock) }).helmetLampToggle(true)).toBe(true);
    expect(new SumpSfx({ context: asAudioContext(offMock) }).helmetLampToggle(false)).toBe(true);
    expect(onMock.oscillators.length).toBeGreaterThan(offMock.oscillators.length);

    expect(sfx.vatGlassShatter()).toBe(true);
    expect(sfx.tallowFireRoar()).toBe(true);

    // 2. All 7 new zombie enemy cue methods
    expect(sfx.spitterGlobLaunch()).toBe(true);
    expect(sfx.spitterSacBurst()).toBe(true);
    expect(sfx.houndSnarl()).toBe(true);
    expect(sfx.houndLungeBite()).toBe(true);
    expect(sfx.butcherChainRattle()).toBe(true);
    expect(sfx.butcherHookThrow()).toBe(true);
    expect(sfx.butcherBladeSpark()).toBe(true);
    expect(sfx.butcherArmSever()).toBe(true);
    expect(sfx.bloaterCystPop()).toBe(true);
    expect(sfx.bloaterCystCook()).toBe(true);
    expect(sfx.howlerFeedbackShriek()).toBe(true);
    expect(sfx.howlerSpeakerPop()).toBe(true);
    expect(sfx.lurkerWetDrop()).toBe(true);
    expect(sfx.lurkerTendrilSnap()).toBe(true);

    // 3. Bosses & Seraphim cue methods
    expect(sfx.misprintWinchShutter(true)).toBe(true);
    expect(sfx.misprintWinchShutter(false)).toBe(true);
    expect(sfx.misprintCableSnap()).toBe(true);
    expect(sfx.misprintRegrowWet()).toBe(true);
    expect(sfx.remainderIntakeSuction()).toBe(true);
    expect(sfx.remainderBomberChoke()).toBe(true);
    expect(sfx.remainderArmSlam()).toBe(true);
    expect(sfx.remainderArmSever()).toBe(true);
    expect(sfx.remainderLidBrakeBlow()).toBe(true);
    expect(sfx.remainderLidOpen()).toBe(true);
    expect(sfx.boreAirstrikeImpact()).toBe(true);
    expect(sfx.seraphimUnfoldChord()).toBe(true);
    expect(sfx.councilCarrierSlam()).toBe(true);

    // Noise bank is generated once (4 buffers: white, pink, brown, crackle) and reused across all 30+ calls
    expect(mock.buffers).toHaveLength(4);
    for (const buf of mock.buffers) {
      const ch = buf.getChannelData(0);
      let peak = 0;
      for (let i = 0; i < ch.length; i++) {
        const a = Math.abs(ch[i]!);
        if (a > peak) peak = a;
        expect(a).toBeLessThanOrEqual(1);
      }
      expect(peak).toBeGreaterThan(0.1);
    }
  });

  it('verifies signature staging for multi-phase boss, Seraphim, and Council cues', () => {
    // remainderBomberChoke: phase 1 throat bulge at t0, phase 2 hydraulic detonation at t0 + 0.52
    const chokeMock = new MockAudioContext({ currentTime: 5.0 });
    new SumpSfx({ context: asAudioContext(chokeMock) }).remainderBomberChoke();
    expect(chokeMock.oscillators.some(o => o.startTime === 5.0)).toBe(true);
    expect(chokeMock.oscillators.some(o => o.startTime !== null && o.startTime >= 5.5)).toBe(true);
    expect(chokeMock.bufferSources.some(b => b.startTime !== null && b.startTime >= 5.5)).toBe(true);

    // remainderLidOpen: steel groan starts immediately, distant wind rush enters >= 0.3s later
    const lidMock = new MockAudioContext({ currentTime: 2.0 });
    new SumpSfx({ context: asAudioContext(lidMock) }).remainderLidOpen();
    expect(lidMock.oscillators.some(o => o.startTime === 2.0)).toBe(true);
    expect(lidMock.bufferSources.some(b => b.startTime !== null && b.startTime >= 2.3)).toBe(true);

    // seraphimUnfoldChord: multi-voice golden harmonic chord + gentle 5.5 Hz shimmer LFO
    const seraphMock = new MockAudioContext({ currentTime: 3.0 });
    new SumpSfx({ context: asAudioContext(seraphMock) }).seraphimUnfoldChord();
    expect(seraphMock.oscillators.length).toBeGreaterThanOrEqual(12);
    expect(seraphMock.oscillators.some(o => o.frequency.events.some(e => Math.abs(e.value - 5.5) < 0.01))).toBe(true);

    // councilCarrierSlam: hard-clipped static + Bureau dual-tone telemetry beeps (1046.5 Hz & 1568 Hz)
    const councilMock = new MockAudioContext({ currentTime: 7.0 });
    new SumpSfx({ context: asAudioContext(councilMock) }).councilCarrierSlam();
    expect(councilMock.shapers.length).toBeGreaterThan(0);
    expect(councilMock.oscillators.some(o => o.frequency.events.some(e => Math.abs(e.value - 1046.5) < 0.1))).toBe(true);
    expect(councilMock.oscillators.some(o => o.frequency.events.some(e => Math.abs(e.value - 1568) < 0.1))).toBe(true);
  });

  it('routes through custom destination, supports delay/pan/pitch/volume, and degrades cleanly without optional WebAudio nodes', () => {
    const customBus = new MockGainNode();
    const mock = new MockAudioContext({
      currentTime: 20.0,
      supportWaveShaper: false,
      supportStereoPanner: false,
    });
    const sfx = new SumpSfx({
      context: asAudioContext(mock),
      destination: customBus as unknown as AudioNode,
      masterVolume: 0.5,
    });

    expect(sfx.volume).toBe(0.5);
    expect(sfx.master).not.toBeNull();
    expect(mock.reaches(sfx.master as unknown as MockAudioNode, customBus)).toBe(true);

    // Even without WaveShaper or StereoPanner, distorted + panned cues still succeed cleanly
    expect(sfx.howlerFeedbackShriek({ delay: 0.25, pan: -0.6, pitch: 1.2, volume: 0.8 })).toBe(true);
    for (const osc of mock.oscillators) {
      expect(osc.startTime!).toBeGreaterThanOrEqual(20.25);
    }

    // With StereoPanner available, pan creates and routes through a panner node
    const panMock = new MockAudioContext({ currentTime: 1.0, supportStereoPanner: true });
    const panSfx = new SumpSfx({ context: asAudioContext(panMock) });
    expect(panSfx.butcherBladeSpark({ pan: 0.75 })).toBe(true);
    expect(panMock.panners).toHaveLength(1);
    expect(panMock.panners[0]!.pan.value).toBeCloseTo(0.75);
  });

  it('supports lazy getContext/getDestination, suspended context resume, mute/volume gating, and lifecycle teardown', () => {
    let activeAc: MockAudioContext | null = null;
    const bus = new MockGainNode();
    const sfx = new SumpSfx({
      getContext: () => (activeAc ? asAudioContext(activeAc) : null),
      getDestination: () => bus as unknown as AudioNode,
    });

    // Before engine opens AudioContext -> graceful no-op
    expect(sfx.available).toBe(false);
    expect(sfx.tallowFireRoar()).toBe(false);

    // Once engine opens a suspended AudioContext -> attaches lazily & attempts resume
    activeAc = new MockAudioContext({ state: 'suspended', currentTime: 0.5 });
    expect(sfx.available).toBe(true);
    expect(sfx.tallowFireRoar()).toBe(true);
    expect(activeAc.resume).toHaveBeenCalledTimes(1);
    expect(activeAc.reaches(sfx.master as unknown as MockAudioNode, bus)).toBe(true);

    // Muting or zero volume suppresses node creation
    const beforeOsc = activeAc.oscillators.length;
    sfx.setMuted(true);
    expect(sfx.muted).toBe(true);
    expect(sfx.spitterGlobLaunch()).toBe(false);
    expect(activeAc.oscillators.length).toBe(beforeOsc);

    sfx.setMuted(false);
    sfx.setVolume(0);
    expect(sfx.spitterGlobLaunch()).toBe(false);
    expect(activeAc.oscillators.length).toBe(beforeOsc);

    sfx.setVolume(0.9);
    expect(sfx.spitterGlobLaunch()).toBe(true);
    expect(activeAc.oscillators.length).toBeGreaterThan(beforeOsc);

    // Disposing detaches master without closing an externally owned context, and suppresses further playback
    sfx.dispose();
    expect(sfx.available).toBe(false);
    expect(activeAc.close).not.toHaveBeenCalled();
    expect(sfx.boreAirstrikeImpact()).toBe(false);
  });

  it('safely no-ops in headless environments when AudioContext is absent, explicitly null, or closed', () => {
    // 1. Default constructor in Node (global AudioContext is absent)
    expect(typeof AudioContext).toBe('undefined');
    const headless = new SumpSfx();
    expect(headless.available).toBe(false);
    expect(headless.context).toBeNull();
    expect(headless.master).toBeNull();

    for (const id of SUMP_SFX_CUE_IDS) {
      expect(headless.play(id as SumpSfxCueId)).toBe(false);
    }
    expect(headless.lampBreakerSnap(3)).toBe(false);
    expect(headless.helmetLampToggle(true)).toBe(false);
    expect(headless.misprintWinchShutter(false)).toBe(false);

    // 2. Explicit null context stays silent until attached
    const silent = new SumpSfx({ context: null });
    expect(silent.available).toBe(false);
    expect(silent.seraphimUnfoldChord()).toBe(false);

    const mock = new MockAudioContext();
    silent.attach(asAudioContext(mock));
    expect(silent.available).toBe(true);
    expect(silent.seraphimUnfoldChord()).toBe(true);

    // 3. Closed context safely no-ops without creating nodes
    const closedMock = new MockAudioContext({ state: 'closed' });
    const closedSfx = new SumpSfx({ context: asAudioContext(closedMock) });
    expect(closedSfx.available).toBe(false);
    expect(closedSfx.remainderArmSlam()).toBe(false);
    expect(closedMock.oscillators).toHaveLength(0);
    expect(closedMock.bufferSources).toHaveLength(0);
  });
});
