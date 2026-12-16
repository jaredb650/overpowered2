import { afterEach, expect, it, vi } from 'vitest';
import { valid } from './worker.js';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
function setup(optOut = false) {
  const storage = new Map(optOut ? [['op2.reports.disabled', '1']] : []);
  vi.stubGlobal('__DEMO__', true);
  vi.stubGlobal('location', { origin: 'https://overpowered2.com', hostname: 'overpowered2.com', search: '' });
  vi.stubGlobal('localStorage', { getItem: key => storage.get(key) ?? null, setItem: (k,v) => storage.set(k,v) });
  vi.stubGlobal('navigator', { hardwareConcurrency: 6, userAgent: 'Windows Chrome/143.0', deviceMemory: 8 });
  vi.stubGlobal('screen', { width: 1920, height: 1080 });
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  const sent = [];
  vi.stubGlobal('fetch', async (_url, options) => { sent.push(JSON.parse(options.body)); });
  const ctx = {
    enemies: { alive: [{}] },
    render: {
      renderer: { getContext: () => ({ getExtension: () => null }) },
      renderSize: () => ({width: 1440, height: 800}), qualityLevel: 1, drawCalls: () => 40,
    },
  };
  return { ctx, sent, storage };
}

it('sends ready and visible gameplay, drops menu/hidden gaps and stops on opt-out', async () => {
  const { ctx, sent, storage } = setup();
  const { startPerformanceReports, performanceVisit } = await import('../../src/core/performanceReports.ts');
  const { performancePrivacy } = await import('../../src/core/perfPrivacy.ts');
  ctx.render.triangles = () => 9000;
  ctx.render.dynamicResolution = { enabled: true, scale: 0.78 };
  ctx.render.renderer.info = {memory:{textures:22, geometries:46}};
  ctx.campaign = {runner:{beat:{id:'tower'}}};
  const measure = startPerformanceReports(ctx);
  expect(performanceVisit()).toBe(sent[0].session.slice(0,8));
  expect(sent[0]).toMatchObject({ kind: 'ready', gpu: 'Unknown', cores: 6, ram: 8, quality: 1 });
  measure(1000, false, 4);
  measure(20000, true, 4);
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  measure(50000, true, 4);
  document.hidden = false;
  for (let i = 0; i <= 500; i++) measure(90000 + 20*i, true, 4);
  expect(sent[1]).toMatchObject({ kind: 'play', fps: 50, low: 50, cpuMs: 4, draws: 40, worstMs: 20 });
  expect(sent[1]).toMatchObject({sample:1, p50Ms:20, p95Ms:20, p99Ms:20, peakCpuMs:4, triangles:9000,
    textures:22, geometries:46, drs:1, minScalePct:78, beat:'tower'});
  expect(sent.every(valid)).toBe(true);
  expect(sent[1].session).toBe(sent[0].session);
  performancePrivacy.set(false);
  expect(performanceVisit()).toBe('');
  expect(storage.get('op2.performance.enabled')).toBe('0');
  measure(120000, true, 4);
  measure(160000, true, 4);
  window.dispatchEvent(new Event('pagehide'));
  expect(sent).toHaveLength(2);
});
it('honors a previous privacy opt-out before touching WebGL or sending', async () => {
  const { ctx, sent } = setup(true);
  ctx.render.renderer.getContext = vi.fn();
  const { startPerformanceReports } = await import('../../src/core/performanceReports.ts');
  startPerformanceReports(ctx);
  expect(ctx.render.renderer.getContext).not.toHaveBeenCalled();
  expect(sent).toEqual([]);
});
