/**
 * `--tunnel`: a public wss:// address for a server on this machine, with no account and no port forwarding
 * (docs/proposals/pvp.md, section 8.2). The game's site is served over https, so a browser there may only open
 * `wss://`; a Cloudflare Quick Tunnel gives a home server one.
 *
 * It runs `cloudflared tunnel --url http://127.0.0.1:<port> --no-autoupdate`, reads the
 * `https://<words>.trycloudflare.com` address out of what cloudflared prints, and hands back that address, its
 * `wss://` form and a link to paste to friends. The address is new on every start, and can take a few seconds to
 * answer after it is printed.
 *
 * Whoever starts a tunnel should `stop()` it on the way out. If the process exits or is signalled (Ctrl+C, `kill`)
 * without that, cloudflared is stopped all the same; a process killed outright (SIGKILL) cannot do even that.
 */
import { spawn, type ChildProcess } from 'node:child_process';

/** The public game, which a share link opens with `?server=` filled in. */
export const DEFAULT_SHARE_BASE = 'https://jaredb650.github.io/overpowered2/';

export interface TunnelOptions {
  /** The cloudflared binary. Default: `$CLOUDFLARED_BIN`, or `cloudflared` on PATH. */
  binary?: string;
  /** Where the local server listens. Default 127.0.0.1. */
  host?: string;
  /** How long cloudflared has to give an address. Default 30 s. */
  timeoutMs?: number;
  /** The page the share link opens. Default: `$PVP_SHARE_URL`, or the public site. */
  shareBase?: string;
  /** More arguments for cloudflared, after its own. */
  extraArgs?: readonly string[];
  /** Every line cloudflared prints, for a log. */
  onLog?: (line: string) => void;
  /** Called if cloudflared stops by itself after the tunnel was up. */
  onExit?: (code: number | null) => void;
}

export interface Tunnel {
  /** `https://<words>.trycloudflare.com`: `/health` and `/info` answer here. */
  httpUrl: string;
  /** The same address as `wss://`, for the game's Direct Connect box. */
  wsUrl: string;
  /** The link to send a friend: the game, already pointed at this server. */
  shareUrl: string;
  /** Stops cloudflared. Resolves when it has gone. Safe to call twice. */
  stop(): Promise<void>;
}

export class TunnelError extends Error {
  override readonly name = 'TunnelError';
}

const INSTALL = [
  'cloudflared is needed for --tunnel and was not found.',
  'Install it (no Cloudflare account is needed), then start the server again:',
  '  macOS:    brew install cloudflared',
  '  Windows:  winget install --id Cloudflare.cloudflared',
  '  Linux:    curl -L -o cloudflared https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64',
  '            chmod +x cloudflared && sudo mv cloudflared /usr/local/bin/',
  'Or set CLOUDFLARED_BIN to where the binary is.',
  'Without it the server still runs: on the same network, connect to ws://<this machine>:<port>.',
].join('\n');

/**
 * The quick tunnel's address in a piece of cloudflared's output, or null. `api.trycloudflare.com` is the service
 * cloudflared itself calls, and shows up in its error messages: never the tunnel.
 */
export function parseTunnelUrl(text: string): string | null {
  const re = /https:\/\/([a-z0-9]+(?:-[a-z0-9]+)*)\.trycloudflare\.com/gi;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[1]!.toLowerCase() !== 'api') return m[0].toLowerCase();
  }
  return null;
}

/** The three addresses of a tunnel, from its https one. */
export function tunnelUrls(httpUrl: string, shareBase: string = DEFAULT_SHARE_BASE): { httpUrl: string; wsUrl: string; shareUrl: string } {
  const http = httpUrl.replace(/\/+$/, '');
  const wsUrl = http.replace(/^http/i, 'ws');
  // `:` and `/` are allowed in a query string as they are, and the link stays readable.
  const shareUrl = `${shareBase}${shareBase.includes('?') ? '&' : '?'}server=${wsUrl}`;
  return { httpUrl: http, wsUrl, shareUrl };
}

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

/** Sends SIGTERM, then SIGKILL if the child is still there after `graceMs`. Resolves when it has exited. */
function kill(child: ChildProcess, graceMs: number): Promise<void> {
  // No pid: it never started, so there is nothing to wait for.
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise(resolve => {
    const force = setTimeout(() => child.kill('SIGKILL'), graceMs);
    force.unref();
    child.once('exit', () => {
      clearTimeout(force);
      resolve();
    });
    child.kill('SIGTERM');
  });
}

export function startCloudflareTunnel(port: number, opts: TunnelOptions = {}): Promise<Tunnel> {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return Promise.reject(new TunnelError(`startCloudflareTunnel: ${port} is not a port`));
  }
  const binary = opts.binary ?? process.env.CLOUDFLARED_BIN ?? 'cloudflared';
  const shareBase = opts.shareBase ?? process.env.PVP_SHARE_URL ?? DEFAULT_SHARE_BASE;
  const timeoutMs = opts.timeoutMs ?? 30000;
  const target = `http://${opts.host ?? '127.0.0.1'}:${port}`;

  return new Promise<Tunnel>((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(binary, ['tunnel', '--url', target, '--no-autoupdate', ...(opts.extraArgs ?? [])], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (err) {
      reject(new TunnelError(`could not start ${binary}: ${(err as Error).message}`));
      return;
    }

    let settled = false;
    let stopping: Promise<void> | null = null;
    /** The end of what cloudflared has said, for an error message and for an address split across two chunks. */
    let tail = '';
    let partial = '';

    // cloudflared must not outlive the server: a tunnel left behind points the internet at whatever takes the port next.
    const onProcessExit = (): void => { child.kill(); };
    const onSignal = (signal: NodeJS.Signals): void => {
      child.kill();
      release();
      // With nobody else listening the signal would have ended the process, and still must. A server with its own
      // shutdown handler is left to it.
      if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
    };
    process.once('exit', onProcessExit);
    for (const signal of SIGNALS) process.on(signal, onSignal);
    const release = (): void => {
      process.off('exit', onProcessExit);
      for (const signal of SIGNALS) process.off(signal, onSignal);
    };

    const fail = (err: TunnelError): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      release();
      void kill(child, 2000);
      reject(err);
    };

    const timer = setTimeout(() => {
      fail(new TunnelError(`cloudflared gave no tunnel address in ${Math.round(timeoutMs / 1000)} s. Its last words:\n${tail.trim() || '(nothing)'}`));
    }, timeoutMs);

    const stop = (): Promise<void> => (stopping ??= (release(), kill(child, 3000)));

    const onOutput = (chunk: Buffer): void => {
      const text = chunk.toString('utf8');
      tail = (tail + text).slice(-2000);
      if (opts.onLog) {
        const lines = (partial + text).split(/\r?\n/);
        partial = lines.pop() ?? '';
        for (const line of lines) if (line) opts.onLog(line);
      }
      if (settled) return;
      const found = parseTunnelUrl(tail);
      if (!found) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ...tunnelUrls(found, shareBase), stop });
    };
    // Both pipes are read for as long as cloudflared lives: a full pipe would stop it.
    child.stdout?.on('data', onOutput);
    child.stderr?.on('data', onOutput);

    child.once('error', (err: NodeJS.ErrnoException) => {
      fail(new TunnelError(err.code === 'ENOENT' || err.code === 'EACCES'
        ? `${INSTALL}\n(tried to run: ${binary})`
        : `could not start ${binary}: ${err.message}`));
    });

    child.once('exit', (code, signal) => {
      release();
      if (opts.onLog && partial) opts.onLog(partial);
      if (!settled) {
        fail(new TunnelError(
          `cloudflared stopped before giving a tunnel address (${signal ?? `exit code ${code}`}). Its last words:\n${tail.trim() || '(nothing)'}`,
        ));
      } else if (!stopping) opts.onExit?.(code);
    });
  });
}
