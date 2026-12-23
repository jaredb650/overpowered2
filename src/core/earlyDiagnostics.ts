// Bundled inline before the module graph. Keep dependencies independent of the engine.
import { performanceSite, performancePrivacy } from './perfPrivacy';
import { safeGraphics } from './safeGraphics';
import { platform } from './perfDevice';
import { isPhone } from './phone';
import { BUILD } from '../net/build';
import type { ShaderReport } from './shaderReport';
import { ERRORS, type ErrorCode } from './errors';

const endpoint = 'https://op2-performance.jaredb650.workers.dev/diagnostics';
const pending = 'op2.diagnostics.pending';
// Keep the first shader failure independent of a subsequent fatal or stall.
const pendingShader = 'op2.diagnostics.shader';
const pendingBoot = 'op2.diagnostics.boot';
const pendingStall = 'op2.diagnostics.stall';
const retryKeys = [pending, pendingShader, pendingBoot, pendingStall];
const checkpoint = 'op2.diagnostics.active';
const now = () => Math.round(performance.now());
const expiry = 86400000;
function forget(key: string) { try { localStorage.removeItem(key); } catch { /* disabled */ } }
function save(key: string, row: object) {
  try { localStorage.setItem(key, JSON.stringify({ time: Date.now(), row })); } catch { /* quota */ }
}
function read(key: string) {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (value && Date.now() - value.time < expiry) return value.row;
  } catch { /* invalid storage */ }
  forget(key);
}
export function frames(error: unknown) {
  // Only compiled asset coordinates. No exception text, player strings, hosts or query parameters.
  const stack = (error as Error | undefined)?.stack;
  if (typeof stack !== 'string') return [];
  return [...stack.slice(0, 16000).matchAll(/\/assets\/([\w.-]{1,96}\.js:\d{1,8}:\d{1,8})\b/g)].slice(0, 32).map(m => m[1]!);
}
async function upload(row: object, manual = false) {
  try {
    const response = await fetch(endpoint, { method: 'POST', body: JSON.stringify(row), credentials: 'omit',
      keepalive: !manual, referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.timeout(12000) });
    return response.status === 201 || (!manual && response.status === 204);
  } catch { return false; }
}

export function createDiagnostics() {
  const session = crypto.randomUUID();
  let allowed = false;
  try { allowed = performancePrivacy.enabled() && localStorage.getItem('op2.reports.disabled') !== '1'; } catch { /* private mode */ }
  let fatal = false, claimed = false, ready = false, entered = false;
  let last = now(), count = 0, shaders = 0;
  const seen = new Set<string>();
  const trail: [number, string][] = [];
  const info = { session, build: BUILD, safe: safeGraphics, ...platform(navigator.userAgent),
    cores: Math.min(256, navigator.hardwareConcurrency || 0), ram: (navigator as Navigator & {deviceMemory?: number}).deviceMemory || 0,
    screenW: screen.width, screenH: screen.height, role: 'solo', gpu: 'Unknown', map: '', contract: '', beat: '',
    width: 0, height: 0, quality: -1, textures: 0, geometries: 0, fps: 0, enemies: 0, draws: 0 };
  function row(kind: string, code = '', stage = '', error?: unknown) {
    const url = (error as { name?: string })?.name === 'AssetError' ? (error as { url?: string }).url?.split(/[?#]/)[0] : '';
    const exception = error instanceof TypeError ? 'TypeError' : error instanceof RangeError ? 'RangeError'
      : error instanceof ReferenceError ? 'ReferenceError' : error instanceof SyntaxError ? 'SyntaxError' : '';
    const asset = typeof url === 'string' && /^(?:\.\/|\/)?(?:assets|audio)\/[\w./-]+$/.test(url) ? url.slice(-120) : '';
    return { ...info, kind, id: crypto.randomUUID(), ms: now(), trail: trail.slice(), code, exception,
      stage: /^[\w-]{1,48}$/.test(stage) ? stage : '', frames: frames(error), asset };
  }
  function sendSaved(key: string, event: ReturnType<typeof row>, retry = true) {
    void upload(event).then(ok => {
      if (read(key)?.id !== event.id) return;
      if (ok) forget(key);
      else if (retry) setTimeout(() => {
        if (allowed && read(key)?.id === event.id) sendSaved(key, event, false);
      }, 5000);
    });
  }
  function persist(key: string, event: ReturnType<typeof row>) {
    save(key, event);
    sendSaved(key, event);
  }
  // Warnings and errors are breadcrumbs, never proof that loading is advancing.
  function trace(name: string) {
    trail.push([now(), name]);
    if (trail.length > 100) {
      // A burst of retries must not erase the operation that is hanging.
      const warning = trail.findIndex(([, step]) => step.startsWith('warn:'));
      trail.splice(warning < 0 ? 0 : warning, 1);
    }
  }
  function mark(name: string) {
    if (!allowed || fatal) return;
    last = now();
    trace(name);
    if (claimed && !document.hidden) save(checkpoint, row('interrupted'));
  }
  function pulse() {
    if (!allowed || fatal || (entered && !claimed) || document.hidden) return;
    if (claimed) save(checkpoint, row('interrupted'));
    if (!ready && now() - last > 60000 && !seen.has('stall')) {
      seen.add('stall');
      persist(pendingStall, row('stall'));
    }
  }
  function reset(on: boolean) {
    allowed = on;
    if (!on) {
      for (const key of retryKeys) forget(key);
      forget(checkpoint);
      trail.length = 0;
      seen.clear();
      count = shaders = 0;
      return;
    }
    mark('html');
    void upload(row('launch'));
    for (const key of retryKeys) {
      const retry = read(key);
      if (retry && ['fatal', 'stall', 'error'].includes(retry.kind)) sendSaved(key, retry);
    }
  }
  function fail(code: ErrorCode, error?: unknown) {
    if (!allowed || fatal) return;
    fatal = true;
    if (claimed) forget(checkpoint);
    let event;
    try { event = row('fatal', code, '', error); }
    catch { event = row('fatal', code); }
    persist(pending, event);
  }
  reset(allowed);
  const early = (event: ErrorEvent | VitePreloadErrorEvent) => {
    if (entered || fatal) return;
    if (event.target === window || event.target instanceof HTMLScriptElement) {
      if ('payload' in event) {
        // The phone check imports main dynamically, before main can install chunk recovery.
        event.preventDefault();
        fail('CODE_CHUNK_FAILED', event.payload);
      } else {
        fail(event.target === window ? 'UNCAUGHT_EXCEPTION' : 'CODE_CHUNK_FAILED', event.error);
      }
      const show = () => {
        const button = document.createElement('button');
        button.textContent = 'Game failed to start · Reload';
        button.style.cssText = 'position:fixed;inset:40% 20%;z-index:99999';
        button.onclick = () => location.reload();
        document.body.append(button);
      };
      if (document.body) show(); else document.addEventListener('DOMContentLoaded', show, { once: true });
    }
  };
  // A rejected dynamic import can precede main.ts and its global listeners.
  const rejection = (event: PromiseRejectionEvent) => {
    if (!entered && !fatal && allowed) {
      try { api.error('UNCAUGHT_EXCEPTION', 'early-promise', event.reason); } catch { /* best effort */ }
    }
  };
  window.addEventListener('unhandledrejection', rejection);
  window.addEventListener('error', early, true);
  window.addEventListener('vite:preloadError', early);
  window.addEventListener('pagehide', () => {
    if (claimed) forget(checkpoint);
    if (allowed && !fatal) void upload(row('exit'));
  });
  document.addEventListener('visibilitychange', () => {
    last = now();
    if (document.hidden && claimed) forget(checkpoint);
    else pulse();
  });
  setInterval(pulse, 15000);
  const api = {
    session, info, mark, fail, enabled: () => allowed,
    set(on: boolean) { if (on !== allowed) reset(on); },
    enter() {
      entered = true;
      window.removeEventListener('error', early, true);
      window.removeEventListener('unhandledrejection', rejection);
      window.removeEventListener('vite:preloadError', early);
      mark('module');
    },
    claim() {
      claimed = true;
      if (!allowed) return;
      const previous = read(checkpoint);
      if (previous?.kind === 'interrupted' && previous.session !== session) void upload(previous);
      mark('engine');
      void upload(row('checkpoint'));
    },
    ready() { ready = true; mark('ready'); if (allowed && !fatal) void upload(row('ready')); },
    progress(name: string) {
      mark(name);
      if (allowed && !fatal && !seen.has(name)) { seen.add(name); void upload(row('checkpoint')); }
    },
    warn(reason: 'asset-retry' | 'chunk-retry' | 'webgl-retry' | 'audio' | 'environment') {
      if (allowed && !fatal) trace('warn:' + reason);
    },
    error(code: ErrorCode, stage: string, error?: unknown, shader?: ShaderReport) {
      if (!allowed || fatal || ERRORS[code][1] === 'info') return;
      // Reserve capacity even if earlier downloads have exhausted the ordinary error budget.
      if (shader ? shaders >= 3 : count >= 6) return;
      const event = row('error', code, stage, error);
      const key = [code, event.stage, shader?.id ?? event.frames[0], event.asset].join('/');
      if (seen.has(key)) return;
      seen.add(key);
      trace('error:' + code);
      if (shader) {
        const detail = { ...event, shader };
        if (++shaders === 1) persist(pendingShader, detail);
        else void upload(detail);
      } else if (++count === 1 && !ready) persist(pendingBoot, event);
      else void upload(event);
    },
    async feedback(note: string, image: string) {
      if (!allowed) return false;
      return upload({ ...row('feedback'), note, image }, true);
    },
  };
  return api;
}

if (performanceSite && !isPhone()) {
  try { window.op2Diagnostics = createDiagnostics(); } catch { /* boot must work with storage or APIs blocked */ }
}
