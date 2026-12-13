// Serve a private prebuilt playtest on the tailnet or loopback.
// No repo files, directory listings, environment, cookies, uploads or proxy.
import { createServer } from 'node:http';
import { isIPv4 } from 'node:net';
import { readFileSync, realpathSync, statSync, createReadStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extname, resolve } from 'node:path';
const dir = fileURLToPath(new URL('.', import.meta.url));
const [host, mac, port, root = dir] = process.argv.slice(2);
const base = realpathSync(resolve(root, 'builds'));
const films = resolve(realpathSync(root), 'films');
const study = readFileSync(resolve(dir, 'range.js'));
const css = readFileSync(resolve(dir, 'range.css'));
const local = host === '127.0.0.1' && mac === host;
const allowed = new Set([host, mac]);
function tailnet(address) {
  if (!isIPv4(address)) return false;
  const [first, second] = address.split('.').map(Number);
  return first === 100 && second >= 64 && second <= 127;
}
if ((!local && (!tailnet(host) || !tailnet(mac))) || !/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535)
  throw Error(
    'Expected tailnet IPv4 bind address, client address and port, or two loopback addresses for local checks',
  );
const mime = {
  '.js': 'text/javascript',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.json': 'application/json',
  '.bin': 'application/octet-stream',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.wav': 'audio/wav',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.txt': 'text/plain',
};
const server = createServer((req, res) => {
  const end = (status) => {
    res.writeHead(status, { 'cache-control': 'no-store' });
    res.end();
  };
  if (!allowed.has(req.socket.remoteAddress) || req.headers.host !== host + ':' + port) return end(403);
  if (req.method !== 'GET' && req.method !== 'HEAD') return end(405);
  try {
    const url = new URL(req.url, 'http://localhost');
    const path = decodeURIComponent(url.pathname);
    if (path === '/lab' || path === '/lab/') {
      res.writeHead(302, { location: '/?map=range&gore3=1&take=single', 'cache-control': 'no-store' });
      return res.end();
    }
    if (path === '/impact-lab.js' || path === '/impact-lab.css') {
      const data = path.endsWith('.js') ? study : css;
      res.writeHead(200, {
        'content-type': data === css ? 'text/css' : 'text/javascript',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'cross-origin-resource-policy': 'same-origin',
        'content-length': data.length,
      });
      return res.end(req.method === 'HEAD' ? undefined : data);
    }
    const hit = path.match(/^\/v\/([0-9a-f]{7,40})(\/.*)$/);
    // The first entry is the active version. Read it per request so an
    // atomic change to releases also works while a test is in progress.
    const builds = readFileSync(resolve(root, 'releases'), 'utf8').trim().split(/\s+/);
    if (!builds.every((s) => /^[0-9a-f]{7,40}$/.test(s))) return end(503);
    const [live] = builds;
    if (hit && !builds.includes(hit[1])) return end(404);
    const key = hit ? hit[1] : live;
    const p = hit ? hit[2] : path;
    // The film directory contains only the exported clips and posters.
    // It is a sibling of builds. Source captures and logs stay private.
    const gallery = !hit && (p === '/films' || p === '/films/');
    const media = !hit && /^\/films\/[a-z0-9-]+\.(?:mp4|webp)$/.test(p);
    const file = gallery ? '/films.html' : media ? p.slice('/films'.length) : p === '/' ? '/index.html' : p;
    if (!gallery && !media && file !== '/index.html' && !/^\/(?:assets|audio)\//.test(file)) return end(404);
    if (file.includes('\\') || file.includes('\0') || file.split('/').some((part) => part.startsWith('.')))
      return end(404);
    const type = mime[extname(file)];
    if (!type) return end(404);
    // A tab already playing may still request an older lazy chunk.
    const versions = !hit && /[-.][a-zA-Z0-9_-]{8}\.(js|css)$/.test(file) ? builds : [key];
    let source, stat;
    for (const v of versions) {
      const root = gallery ? resolve(dir) : media ? films : resolve(base, v);
      const path = resolve(root, '.' + file);
      if (!path.startsWith(root + '/')) return end(404);
      if (!statSync(path, { throwIfNoEntry: false })?.isFile()) continue;
      if (realpathSync(path) !== path) return end(404);
      source = path;
      stat = statSync(source);
      break;
    }
    if (!source) return end(404);
    const headers = {
      'content-type': type,
      'cache-control': gallery || file === '/index.html' ? 'no-store' : 'private, max-age=0, must-revalidate',
      'x-op2-checkpoint': key,
      'x-content-type-options': 'nosniff',
      'cross-origin-resource-policy': 'same-origin',
      'referrer-policy': 'no-referrer',
      'x-frame-options': 'DENY',
      'accept-ranges': 'bytes',
    };
    const etag = '"' + stat.size + '-' + Math.trunc(stat.mtimeMs) + '"';
    if (file === '/index.html' && url.searchParams.get('map') === 'range' && url.searchParams.has('take')) {
      const start = builds.includes('3f6144878') ? '3f6144878' : builds.at(-1);
      const tag = `<script id="study" src="/impact-lab.js" data-version="${key}" data-first="${start}" data-live="${live}"></script>`;
      const data = Buffer.from(readFileSync(source, 'utf8').replace('</head>', tag + '</head>'));
      res.writeHead(200, { ...headers, 'content-length': data.length });
      return res.end(req.method === 'HEAD' ? undefined : data);
    }
    headers.etag = etag;
    if (req.headers['if-none-match'] === etag && !gallery && file !== '/index.html') {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    let first = 0,
      last = stat.size - 1,
      status = 200;
    if (req.headers.range) {
      const m = req.headers.range.match(/^bytes=(\d*)-(\d*)$/);
      if (!m || (!m[1] && !m[2])) return end(416);
      first = m[1] ? Number(m[1]) : Math.max(0, stat.size - Number(m[2]));
      if (m[1] && m[2]) last = Math.min(last, Number(m[2]));
      if (first > last) return end(416);
      headers['content-range'] = 'bytes ' + first + '-' + last + '/' + stat.size;
      status = 206;
    }
    headers['content-length'] = last - first + 1;
    res.writeHead(status, headers);
    if (req.method === 'HEAD' || stat.size === 0) {
      res.end();
      return;
    }
    const stream = createReadStream(source, { start: first, end: last });
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  } catch {
    if (res.headersSent) res.destroy();
    else end(404);
  }
});
server.listen(Number(port), host);
