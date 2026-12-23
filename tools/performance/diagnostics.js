import { compilerLog } from '../../src/core/shaderReport.ts';
import { ERRORS } from '../../src/core/errors.ts';
import { gpuModel } from '../../src/core/perfDevice.ts';

const stages = new Set(['html', 'module', 'engine', 'reconnect', 'physics', 'webgl', 'targets', 'systems',
  'materials', 'gpu-fence', 'sky', 'environment', 'light-bake', 'first-draw', 'menu-warm', 'armoury',
  'warn:asset-retry', 'warn:chunk-retry', 'warn:webgl-retry', 'warn:audio', 'warn:environment',
  'world', 'characters', 'effects', 'shaders', 'connection', 'menu', 'playing', 'paused', 'gameover', 'ready', 'player:died', 'wave:start', 'wave:clear', 'campaign:complete', 'run:end', 'mission']);
const kinds = new Set(['launch', 'checkpoint', 'ready', 'error', 'fatal', 'stall', 'interrupted', 'exit', 'feedback']);
const integers = { ms: 2147483647, fps: 2000, textures: 1e7, geometries: 1e7, enemies: 1e6, draws: 1e7 };
const matches = (test, value) => typeof value === 'string' && test.test(value);
const integer = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
function validShader(s) {
  if (!s || typeof s !== 'object' || Object.keys(s).length !== 8 ||
      !matches(/^\w{1,40}-[0-9a-f]{8}$/, s.id) || typeof s.lost !== 'boolean') return false;
  return [s.vertexOK, s.fragmentOK, s.linked].every(v => v === null || typeof v === 'boolean')
    && [s.program, s.vertex, s.fragment].every(v => typeof v === 'string' && v.length <= 1536 && compilerLog(v) === v);
}
export function validDiagnostic(row, common) {
  if (!row || !kinds.has(row.kind)) return false;
  const fields = ['beat', 'exception', 'role', 'screenW', 'screenH', 'id', 'session', 'kind', 'build', 'safe', 'gpu', 'os', 'browser', 'major', 'cores', 'ram',
    'map', 'contract', 'width', 'height', 'quality', 'trail', 'code', 'stage', 'frames', 'asset', ...Object.keys(integers)];
  if (Object.hasOwn(row, 'shader')) {
    if (row.kind !== 'error' || row.code !== 'SHADER_COMPILE' || !['vertex', 'fragment', 'link'].includes(row.stage)
      || !validShader(row.shader)) return false;
    fields.push('shader');
  }
  if (row.kind === 'feedback') {
    fields.push('note', 'image');
    if (typeof row.note !== 'string' || !row.note.trim() || row.note.length > 600 ||
      !(row.image === '' || (typeof row.image === 'string' && row.image.length <= 160000 &&
      /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(row.image)))) return false;
  }
  if (Object.keys(row).length !== fields.length || !fields.every(k => Object.hasOwn(row, k))) return false;
  if (!matches(/^[\w-]{0,64}$/, row.beat)) return false;
  if (!matches(common.session, row.id) || typeof row.safe !== 'boolean') return false;
  if (!['', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError'].includes(row.exception)) return false;
  for (const k of ['role', 'session', 'build', 'browser', 'os', 'gpu']) if (!matches(common[k], row[k])) return false;
  for (const k of ['major', 'cores', 'screenW', 'screenH', 'width', 'height']) if (!integer(row[k], common[k])) return false;
  for (const k of ['map', 'contract']) if (row[k] !== '' && !matches(common[k], row[k])) return false;
  if (!Number.isFinite(row.ram) || row.ram < 0 || row.ram > common.ram || !Number.isInteger(row.quality) || !integer(row.quality + 1, 4)
    || gpuModel(row.gpu) !== row.gpu) return false;
  if (!Object.entries(integers).every(([k, max]) => integer(row[k], max))) return false;
  if (['fatal', 'error'].includes(row.kind) ? typeof row.code !== 'string' || !Object.hasOwn(ERRORS, row.code) : row.code !== '') return false;
  return matches(/^[\w-]{0,48}$/, row.stage) && matches(/^[\w./-]{0,120}$/, row.asset)
    && Array.isArray(row.frames) && row.frames.length <= 32 && row.frames.every(f => matches(/^[\w.-]{1,96}\.js:\d{1,8}:\d{1,8}$/, f))
    && Array.isArray(row.trail) && row.trail.length <= 100 && row.trail.every(t => Array.isArray(t)
      && t.length === 2 && integer(t[0], row.ms) && (stages.has(t[1]) ||
        (typeof t[1] === 'string' && t[1].startsWith('error:') && Object.hasOwn(ERRORS, t[1].slice(6)))));
}

// Full events can exceed R2's metadata limit. Keep the existing performance listing separate.
export async function readDiagnostics(env, url, cutoff, headers) {
  const page = await env.REPORTS.list({ prefix: 'diagnostics/', limit: 20, cursor: url.searchParams.get('cursor') || undefined });
  const rows = await Promise.all(page.objects.filter(o => o.uploaded.getTime() >= cutoff).map(async o => {
    const object = await env.REPORTS.get(o.key);
    if (object) return { ...await object.json(), at: o.uploaded.getTime() };
  }));
  return Response.json({ rows: rows.filter(Boolean), cursor: page.truncated ? page.cursor : null }, { headers });
}
