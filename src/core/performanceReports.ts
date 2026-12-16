import { diagnostics } from './diagnostics';
import type { Ctx } from './contracts';
import { ACTIVE } from '../contracts/select';
import { BUILD } from '../net/build';
import { gpuModel, platform } from './perfDevice';
import { performancePrivacy, performanceSite } from './perfPrivacy';

const endpoint = 'https://op2-performance.jaredb650.workers.dev/sample';
let visit = '';
export function performanceVisit() { return performancePrivacy.enabled() ? visit : ''; }
const round = (x: number) => Math.round(x * 10) / 10;

/** One interval per visible animation frame, including stalls. The game clock clamps long frames and can split them. */
export class FrameWindow {
  private times = new Float32Array(16384);
  private count = 0;
  private elapsed = 0;
  private cpu = 0;
  private draws = 0;
  private enemies = 0;
  private spikes = 0;
  private peakCpu = 0;
  private triangles = 0;
  private minScale = 1;

  add(ms: number, cpu: number, draws: number, enemies: number, triangles = 0, scale = 1) {
    this.times[this.count++] = ms;
    this.elapsed += ms;
    this.cpu += cpu;
    this.peakCpu = Math.max(this.peakCpu, cpu);
    this.triangles += triangles;
    this.minScale = Math.min(this.minScale, scale);
    this.draws += draws;
    this.enemies = Math.max(this.enemies, enemies);
    if (ms >= 50) this.spikes++;
  }

  due(seconds: number) { return this.elapsed >= seconds * 1000 || this.count >= this.times.length; }

  take() {
    const n = this.count;
    const sorted = this.times.subarray(0, n).sort();
    const slow = Math.ceil(n / 100);
    let total = 0;
    for (let i = n - slow; i < n; i++) total += sorted[i]!;
    const percentile = (p: number) => round(sorted[Math.ceil(n * p) - 1]!);
    const result = {
      p50Ms: percentile(0.5), p95Ms: percentile(0.95), p99Ms: percentile(0.99),
      peakCpuMs: round(this.peakCpu), triangles: Math.round(this.triangles / n), minScalePct: Math.round(this.minScale * 100),
      frames: n, durationMs: Math.round(this.elapsed), fps: round(1000 * n / this.elapsed), low: round(1000 * slow / total),
      worstMs: round(sorted[n - 1]!), spikes: this.spikes, cpuMs: round(this.cpu / n),
      draws: Math.round(this.draws / n), enemies: this.enemies,
    };
    this.clear();
    return result;
  }

  clear() {
    this.count = this.elapsed = this.cpu = this.draws = this.enemies = this.spikes = this.peakCpu = this.triangles = 0;
    this.minScale = 1;
  }
}

export function ping(ctx: Ctx): number {
  if (ctx.pvp?.active) return Math.round(ctx.pvp.session?.pingMs ?? 0) || -1;
  const co = ctx.coop;
  if (!co) return -1;
  if (!co.hosting) return co.lobby.me?.ping ?? -1;
  let max = -1;
  for (const player of co.lobby.players) if (!player.host && !player.away && player.state !== 'lost') max = Math.max(max, player.ping ?? -1);
  return max;
}

function device(ctx: Ctx) {
  let gpu = 'Unknown';
  try {
    const gl = ctx.render.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) gpu = gpuModel(String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)));
  } catch { /* privacy restrictions */ }
  return {
    session: diagnostics?.session ?? crypto.randomUUID(), build: BUILD, ...platform(navigator.userAgent), gpu,
    cores: Math.min(256, navigator.hardwareConcurrency || 0),
    ram: (navigator as Navigator & { deviceMemory?: number }).deviceMemory || 0,
    map: ACTIVE.map, contract: ACTIVE.def.id,
  };
}

/** One anonymous page visit. No persistent id, retries, or backlog. Only touch WebGL once, outside the frame loop. */
export function startPerformanceReports(ctx: Ctx) {
  if (!performanceSite) return;
  const frames = new FrameWindow();
  let info: ReturnType<typeof device> | undefined;
  let last = 0, sent = 0, lastSend = -Infinity;
  function send(play: boolean) {
    if (!info || !performancePrivacy.enabled() || sent >= 240) return;
    const size = ctx.render.renderSize?.() ?? ctx.render.renderer.domElement;
    const memory = ctx.render.renderer.info?.memory;
    const beat = ctx.campaign?.runner?.beat?.id ?? '';
    const body = JSON.stringify({
      ...info, screenW: screen.width, screenH: screen.height, width: size.width, height: size.height,
      quality: ctx.render.qualityLevel ?? -1,
      role: ctx.pvp?.active ? 'pvp' : ctx.coop ? ctx.coop.hosting ? 'host' : 'guest' : 'solo',
      ...(play ? { kind: 'play', ...frames.take(), ping: ping(ctx),
        sample: sent, beat: /^[\w-]{1,64}$/.test(beat) ? beat : '',
        textures: memory?.textures ?? 0, geometries: memory?.geometries ?? 0,
        drs: ctx.render.dynamicResolution?.enabled ? 1 : 0 } : { kind: 'ready' }),
    });
    sent++;
    lastSend = performance.now();
    void fetch(endpoint, {
      method: 'POST', body, keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
    }).catch(() => {});
  }
  function reset() {
    last = 0;
    frames.clear();
    info = undefined;
    visit = '';
    if (!performancePrivacy.enabled()) return;
    try { info = device(ctx); visit = info.session.slice(0, 8); send(false); } catch { info = undefined; }
  }
  function finish() {
    last = 0;
    try { if (frames.due(2) && performance.now() - lastSend >= 2000) send(true); } catch { /* best effort */ }
    frames.clear();
  }
  performancePrivacy.onChange(reset);
  document.addEventListener('visibilitychange', finish);
  window.addEventListener('pagehide', finish);
  reset();
  return (now: number, playing: boolean, cpuMs: number) => {
    if (!info || sent >= 240) return;
    try {
      if (!playing || document.hidden) { if (last) finish(); return; }
      if (last && now > last) {
        frames.add(now - last, cpuMs, ctx.render.drawCalls?.() ?? 0, ctx.enemies.alive?.length ?? 0,
          ctx.render.triangles?.() ?? 0, ctx.render.dynamicResolution?.scale ?? 1);
        if (frames.due(sent === 1 ? 10 : 30)) send(true);
      }
      last = now;
    } catch { info = undefined; }
  };
}
