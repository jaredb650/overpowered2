import { afterEach, expect, it, vi } from 'vitest';
import { Console } from 'node:console';
import { PassThrough } from 'node:stream';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analyze, dashboard, printReport } from './issues.mjs';

const now = Date.UTC(2026, 11, 1);
let next = 0;
function event(session, kind, stage, overrides = {}) {
  const ms = 100 * ++next;
  return { session, id: 'event-' + next, build: '123abcd', kind, ms, at: now - 300000,
    trail: stage ? [[ms, stage]] : [], frames: [], os: 'Windows', gpu: 'Unknown', ...overrides };
}
function terminal(result) {
  const stream = new PassThrough();
  printReport(result, 24, new Console({ stdout: stream, colorMode: false }));
  return stream.read().toString();
}
afterEach(() => vi.unstubAllEnvs());

it('finds silent engine starts without needing another launch, grouped by build and last elapsed milestone', () => {
  const launch = event('first', 'launch', 'html');
  const late = event('first', 'checkpoint', 'engine', { at: now - 180000 });
  const gpu = event('first', 'checkpoint', 'gpu-fence');
  const rows = [gpu, launch, late, gpu, event('second', 'checkpoint', 'gpu-fence'),
    event('third', 'checkpoint', 'gpu-fence', { build: 'other' }),
    ...['materials', 'sky', 'environment', 'first-draw', 'engine'].map(stage => event(stage, 'checkpoint', stage))];
  const result = analyze(rows, now);
  expect(result.sessions.get('first')).toHaveLength(3);
  expect(result.issues).toEqual([]);
  expect(result.incomplete).toHaveLength(7);
  expect(result.incomplete[0]).toEqual({ build: '123abcd', stage: 'gpu-fence', visits: 2, example: 'first' });
  expect(result.incomplete).toContainEqual({ build: 'other', stage: 'gpu-fence', visits: 1, example: 'third' });
  expect(result.starts[0]).toMatchObject({ incomplete: 7, unconfirmed: 0 });
  expect(dashboard(result, 24)).toContain('incomplete at gpu-fence');
  expect(terminal(result)).toContain('gpu-fence');
});

it('keeps pre-claim tabs, fresh progress, completed visits and known incidents out of silent starts', () => {
  const old = event('fresh', 'checkpoint', 'engine');
  const rows = [event('launch', 'launch', 'html'), event('waiting', 'checkpoint', 'module'),
    event('fresh', 'launch', 'html'), { ...old, at: now - 179999 }, old,
    event('new', 'launch', 'html', { at: now }), event('ok', 'ready', 'ready'),
    event('ok', 'fatal', 'world', { code: 'WEBGL_CONTEXT_LOST' }),
    event('play', 'checkpoint', 'playing'),
    event('missing', 'feedback', '', { trail: [[1,'ready'], [2,'menu']], note: 'good' })];
  for (const kind of ['error','fatal','exit','interrupted','stall']) {
    rows.push(event(kind, 'checkpoint', 'engine'), event(kind, kind, 'world'));
  }
  const result = analyze(rows, now);
  expect(result.starts).toEqual([{ build: '123abcd', loaded: 3, fatal: 1, error: 1, exit: 1,
    interrupted: 1, stall: 1, recent: 2, unconfirmed: 2, incomplete: 0 }]);
  expect(result.incomplete).toEqual([]);
  expect(result.builds[0]).toMatchObject({ fatal: 2, ready: 1, playing: 1, interrupted: 1 });
  expect(result.issues.some(issue => issue.signature.includes('WEBGL_CONTEXT_LOST'))).toBe(true);
});

it('does not mistake warnings or error breadcrumbs for loading milestones', () => {
  const result = analyze([
    event('waiting', 'feedback', '', { trail: [[1,'module'], [2,'warn:chunk-retry']] }),
    event('warning', 'checkpoint', '', { trail: [[2,'armoury'], [3,'warn:audio']] }),
    event('missing', 'checkpoint', '', { trail: [[2,'sky'], [3,'error:SHADER_COMPILE']] }),
  ], now);
  expect(result.starts[0]).toMatchObject({ unconfirmed: 1, incomplete: 1, error: 1 });
  expect(result.incomplete).toEqual([{ build: '123abcd', stage: 'armoury', visits: 1, example: 'warning' }]);
});

it('groups shader IDs within builds and prints compiler evidence, operation and translated frames safely', () => {
  const root = mkdtempSync(join(tmpdir(), 'op2-issues-'));
  try {
    vi.stubEnv('OP2_MAPS', root);
    writeFileSync(join(root, 'Game-test.js.map'), JSON.stringify({
      version: 3, sources: ['../../src/render/Renderer.ts'], names: [], mappings: 'AAAA',
    }));
    const shader = { id: 'shader-A', vertex: '', fragment: 'ERROR: 0:18: bad\n</pre><script>bad()</script>\x1b[2J',
      program: 'link error', vertexOK: true, fragmentOK: false, linked: null, lost: false };
    const error = { shader, code: 'SHADER_COMPILE', stage: 'fragment', frames: ['Game-test.js:1:1','Other.js:3:25'] };
    const first = event('abcdefgh-secret', 'error', '', { ...error, trail: [[3,'first-draw'],[4,'warn:audio']] });
    const rows = [first, first, event('second', 'error', 'sky', { ...error, stage: 'link', frames: [],
      at: now, shader: { ...shader, fragment: '', program: '' } }),
      event('third', 'error', 'first-draw', { ...error, shader: { ...shader, id: 'shader-B' } }),
      event('fourth', 'error', 'first-draw', { ...error, build: 'other' }),
      event('legacy', 'error', 'world', { ...error, shader: undefined })];
    const before = JSON.stringify(rows);
    const result = analyze(rows, now);
    expect(result.issues).toHaveLength(4);
    expect(result.issues[0]).toMatchObject({ visits: 2, signature: '123abcd · SHADER_COMPILE · shader-A' });
    expect(result.issues.some(r => r.signature.endsWith('fragment · src/render/Renderer.ts:1:1'))).toBe(true);
    const html = dashboard(result, 24);
    const cli = terminal(result);
    for (const report of [cli, html.split('<h2>Visit timelines')[0]]) {
      for (const text of ['shader-A', 'link at sky', 'fragment at first-draw', 'Fragment: failed', 'Link: unknown',
        'Context lost: false', 'ERROR: 0:18', 'link error', 'src/render/Renderer.ts:1:1', 'Other.js:3:25']) {
        expect(report).toContain(text);
      }
      expect(report).not.toContain('abcdefgh-secret');
      expect(report).not.toContain('\x1b');
    }
    expect(html).not.toContain('<script>bad()');
    expect(html).toContain('&lt;script&gt;bad()');
    expect(JSON.stringify(rows)).toBe(before);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('keeps feedback inert and renders only embedded JPEG previews', () => {
  const result = analyze([event('one', 'feedback', 'menu', { note: '<img onerror=bad()>', image: 'https://example.org/x' }),
    event('two', 'feedback', 'menu', { note: 'ok', image: 'data:image/jpeg;base64,/9j/AA==' })], now);
  const html = dashboard(result, 24);
  expect(html).not.toContain('https://example.org');
  expect(html).not.toContain('<img onerror');
  expect(html).toContain('src="data:image/jpeg;base64,/9j/AA=="');
});

it('finds the last silent checkpoint in admin and searches warnings and compiler evidence', async () => {
  const { matches, unfinishedStarts } = await import('../../admin/report-data.js');
  const lost = event('lost', 'checkpoint', 'gpu-fence');
  const rows = [event('ok','checkpoint','world'), event('ok','play','',{frames:12,trail:undefined}),
    event('waiting','launch','html'), event('lost','checkpoint','webgl',{ms:1}), lost,
    event('quit','checkpoint','sky'), event('quit','exit','sky'), event('new','checkpoint','sky',{at:now})];
  expect(unfinishedStarts(rows, now)).toEqual([lost]);
  expect(matches(lost, 'gpu-fence')).toBe(true);
  expect(matches({shader:{fragment:'GLSL syntax error'}}, 'syntax error')).toBe(true);
});
