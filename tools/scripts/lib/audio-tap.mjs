// Records what a page plays, for tools/clip.mjs (or any tools/shot.mjs script), without touching game code and without
// changing what the page sounds like.
//
//   import * as tap from './lib/audio-tap.mjs';
//   export const before = page => tap.install(page);        // before the page loads: watches every connect()
//   ...later: await tap.start(page); ...; const rec = await tap.stop(page);   // rec: see stop()
//
// How it works: install() wraps AudioNode.prototype.connect before any page code runs, so every node a live AudioContext
// connects to its speakers (the game's mixer: src/audio/mixer.ts, the clipper; the HUD voices' context; any other) is
// remembered. start() adds a small AudioWorklet recorder to each of those contexts and connects the same nodes to it as a
// second output too: the speakers get exactly what they got before. Offline contexts (the synth renders sounds on them) are
// left alone. The recorder hands back 128-sample blocks numbered by the context's own sample clock, and the context's
// getOutputTimestamp() says when each sample reaches the speakers in performance.now() time, which is what stop() returns,
// so the sound can be laid against video frames that carry wall-clock times (performance.timeOrigin + performance.now()).

const PAGE = () => {
  if (window.__audioTap) return;
  const connect = AudioNode.prototype.connect;
  const offline = typeof OfflineAudioContext === 'function' ? OfflineAudioContext : null;
  /** context -> Set of nodes connected to its destination */
  const outs = new Map();
  /** context -> recorder node, while recording */
  const recs = new Map();
  AudioNode.prototype.connect = function (dest, ...rest) {
    if (dest instanceof AudioDestinationNode && !(offline && this.context instanceof offline)) {
      let set = outs.get(this.context);
      if (!set) outs.set(this.context, set = new Set());
      set.add(this);
      const rec = recs.get(this.context);
      if (rec) connect.call(this, rec);
    }
    return connect.call(this, dest, ...rest);
  };

  const WORKLET = `class Op2Tap extends AudioWorkletProcessor {
    constructor() { super(); this.on = true; this.port.onmessage = () => { this.on = false; }; }
    process(inputs) {
      const ch = inputs[0];
      if (ch && ch.length) {
        const l = ch[0].slice(), r = (ch[1] ?? ch[0]).slice();
        this.port.postMessage({ f: currentFrame, l, r }, [l.buffer, r.buffer]);
      } else {
        this.port.postMessage({ f: currentFrame, n: 128 });
      }
      return this.on;
    }
  }
  registerProcessor('op2-audio-tap', Op2Tap);`;
  const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
  const loaded = new WeakMap();
  /** per recording context: { ac, node, blocks: [{ f, l, r } | { f, n }], stamps: [[contextTime, performanceTime]] } */
  let session = [];
  let stampTimer = 0;

  const stamp = s => {
    const ts = s.ac.getOutputTimestamp?.();
    if (ts && ts.performanceTime > 0) s.stamps.push([ts.contextTime, ts.performanceTime]);
  };

  window.__audioTap = {
    contexts: () => [...outs.keys()].map(ac => ({ state: ac.state, sampleRate: ac.sampleRate, outputs: outs.get(ac).size, kinds: [...outs.get(ac)].map(n => n.constructor.name) })),
    async start() {
      session = [];
      for (const [ac, nodes] of outs) {
        if (ac.state === 'closed') continue;
        if (ac.state === 'suspended') await ac.resume().catch(() => {});
        if (!loaded.has(ac)) { loaded.set(ac, ac.audioWorklet.addModule(url)); }
        await loaded.get(ac);
        const node = new AudioWorkletNode(ac, 'op2-audio-tap', {
          numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers',
        });
        const s = { ac, node, blocks: [], stamps: [], render: [ac.currentTime, performance.now()] };
        node.port.onmessage = e => { s.blocks.push(e.data); };
        recs.set(ac, node);
        for (const n of nodes) connect.call(n, node);
        stamp(s);
        session.push(s);
      }
      clearInterval(stampTimer);
      stampTimer = setInterval(() => { for (const s of session) stamp(s); }, 250);
      return session.length;
    },
    /**
     * Stops and returns each context's sound as 16-bit stereo PCM (base64), the sample number of its first sample, and the
     * clock pairs that place it in performance.now() time.
     */
    async stop() {
      clearInterval(stampTimer);
      for (const s of session) stamp(s);
      // Let the last blocks arrive.
      await new Promise(r => setTimeout(r, 120));
      const out = [];
      for (const s of session) {
        s.node.port.postMessage('stop');
        for (const n of outs.get(s.ac) ?? []) { try { n.disconnect(s.node); } catch { /* already gone */ } }
        recs.delete(s.ac);
        const blocks = s.blocks;
        if (!blocks.length) continue;
        const first = blocks[0].f;
        const last = blocks[blocks.length - 1];
        const length = last.f + (last.n ?? last.l.length) - first;
        const pcm = new Int16Array(length * 2);
        let peak = 0;
        for (const b of blocks) {
          if (!b.l) continue;
          const at = (b.f - first) * 2;
          for (let i = 0; i < b.l.length; i++) {
            const l = Math.max(-1, Math.min(1, b.l[i])), r = Math.max(-1, Math.min(1, b.r[i]));
            peak = Math.max(peak, Math.abs(l), Math.abs(r));
            pcm[at + i * 2] = l * 32767;
            pcm[at + i * 2 + 1] = r * 32767;
          }
        }
        const bytes = new Uint8Array(pcm.buffer);
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        out.push({
          sampleRate: s.ac.sampleRate, firstFrame: first, frames: length, peak, stamps: s.stamps, render: s.render,
          outputLatency: s.ac.outputLatency ?? 0, baseLatency: s.ac.baseLatency ?? 0, pcm: btoa(bin),
        });
      }
      session = [];
      return { timeOrigin: performance.timeOrigin, tracks: out };
    },
  };
};

/** Clip prefixes owned by the Commander HUD voice box (not mission radio or TIAMAT ally voice). */
export const COMMANDER_CLIP_RE = /^(cmd|council|intercept|ot)\./;

/** Drops Commander/Council/Intercept/Overtime clips from an audio/voice/manifest.json list. */
export function stripCommanderClips(clips) {
  return Array.isArray(clips) ? clips.filter(c => typeof c !== 'string' || !COMMANDER_CLIP_RE.test(c)) : [];
}

/**
 * Before the page loads: strip Commander box recordings from `audio/voice/manifest.json` so `Voice` treats them as
 * unrecorded text (no audio playback, no 404/ERR_FAILED noise, and no priority ducking over SFX or soldier chatter).
 */
export async function muteCommanderVoice(page) {
  await page.route('**/audio/voice/manifest.json', async route => {
    const res = await route.fetch();
    if (!res.ok()) return route.fulfill({ response: res });
    const text = await res.text();
    try {
      const json = JSON.parse(text);
      if (json && Array.isArray(json.clips)) {
        json.clips = stripCommanderClips(json.clips);
        return route.fulfill({ response: res, body: JSON.stringify(json), contentType: 'application/json' });
      }
    } catch { /* pass invalid JSON straight through */ }
    return route.fulfill({ response: res, body: text });
  });
}

/** Before the page loads: start watching what the page connects to its speakers. */
export async function install(page) {
  await page.addInitScript(PAGE);
}

/** Starts recording every live context the page has made so far. Returns how many. */
export async function start(page) {
  return page.evaluate(() => window.__audioTap.start());
}

/** Stops recording. Returns { timeOrigin, tracks: [{ sampleRate, firstFrame, frames, peak, stamps, pcm }] }. */
export async function stop(page) {
  return page.evaluate(() => window.__audioTap.stop());
}

/**
 * Lays the recorded tracks on one stereo 16-bit timeline that starts at wall-clock time `startMs` (ms since the epoch) and
 * lasts `durationMs`, summing tracks that overlap. Each sample goes where getOutputTimestamp says it reached the speakers,
 * plus `offsetMs`. Returns { sampleRate, pcm: Int16Array, peak }.
 */
export function mixdown(rec, startMs, durationMs, offsetMs = 0) {
  const rate = rec.tracks[0]?.sampleRate ?? 48000;
  const total = Math.max(1, Math.round(durationMs / 1000 * rate));
  const mix = new Float32Array(total * 2);
  for (const t of rec.tracks) {
    const pcm = new Int16Array(Buffer.from(t.pcm, 'base64').buffer.slice(0));
    // Average the context-to-performance offset over the stamps (they agree to well under a block on a steady clock). A
    // context that gives no output timestamps falls back on the moment recording started (render time, no output latency).
    const pairs = t.stamps.length ? t.stamps : [t.render];
    const perfAtCtxZero = pairs.reduce((a, [c, p]) => a + (p - c * 1000), 0) / pairs.length;
    const firstWall = rec.timeOrigin + perfAtCtxZero + t.firstFrame / t.sampleRate * 1000 + offsetMs;
    const shift = Math.round((firstWall - startMs) / 1000 * rate);
    const step = t.sampleRate / rate;
    for (let i = 0; i < total; i++) {
      const src = Math.round((i - shift) * step);
      if (src < 0 || src >= t.frames) continue;
      mix[i * 2] += pcm[src * 2] / 32768;
      mix[i * 2 + 1] += pcm[src * 2 + 1] / 32768;
    }
  }
  const out = new Int16Array(total * 2);
  let peak = 0;
  for (let i = 0; i < mix.length; i++) {
    const v = Math.max(-1, Math.min(1, mix[i]));
    peak = Math.max(peak, Math.abs(v));
    out[i] = Math.round(v * 32767);
  }
  return { sampleRate: rate, pcm: out, peak };
}

/** A WAV file (16-bit stereo) from mixdown()'s result. */
export function wav({ sampleRate, pcm }) {
  const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8);
  head.write('fmt ', 12); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22);
  head.writeUInt32LE(sampleRate, 24); head.writeUInt32LE(sampleRate * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34);
  head.write('data', 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}
