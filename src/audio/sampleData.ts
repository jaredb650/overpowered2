import { AssetError, fetchAsset } from '../core/fetchAsset';

export interface SoundPack {
  name: string;
  size: number;
  files: Record<string, [offset: number, length: number]>;
}

const bytes = (r: Response) => r.arrayBuffer();

// A cold 4.8 MB transfer can make steady progress for over a minute. Both timers
// belong to one attempt, including its body read. A retry needs a live signal.
async function downloadPack(url: string): Promise<ArrayBuffer | 'missing' | 'timeout' | null> {
  let controller: AbortController | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let idle: ReturnType<typeof setTimeout> | undefined;
  function stop() {
    clearTimeout(deadline);
    clearTimeout(idle);
  }
  function progress() {
    clearTimeout(idle);
    idle = setTimeout(() => controller?.abort(), 15000);
  }
  try {
    return await fetchAsset(url, response => {
      if (!response.body || typeof TransformStream === 'undefined') {
        clearTimeout(idle); // No progress events here. Keep the overall deadline.
        return bytes(response);
      }
      progress();
      const stream = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, output) {
          progress();
          output.enqueue(chunk);
        },
      }));
      return new Response(stream).arrayBuffer();
    }, 2, async input => {
      controller = new AbortController();
      deadline = setTimeout(() => controller?.abort(), 120000);
      progress();
      const response = await fetch(input, { signal: controller.signal });
      if (!response.ok) void response.body?.cancel().catch(() => {});
      return response;
    }, async ms => {
      stop();
      await new Promise(resolve => setTimeout(resolve, ms));
    });
  } catch (error) {
    if (error instanceof AssetError && error.reason === 'HTTP 404') return 'missing';
    return controller?.signal.aborted ? 'timeout' : null;
  } finally {
    stop();
  }
}

/**
 * Fetch the built game's effects in a handful of requests. decodeAudioData takes ownership of its
 * input, so each decoder needs a fresh slice, even when two cues use the same file. The reader and
 * compressed bytes can be collected once the decoder loops finish. `order` lists the files as this page
 * wants them, which sorts the packs too: the download never waits to be asked.
 */
export function sampleReader(base: string, build?: string, order: readonly string[] = []): (file: string) => Promise<ArrayBuffer> {
  const url = base + 'audio/sfx/';
  const single = (file: string) => fetchAsset(url + file, bytes);
  if (!build) return single;

  const wanted = new Set<string>();
  const completed = new Map<string, ArrayBuffer | null>();
  const files = new Map<string, { pack: SoundPack; data: Promise<ArrayBuffer | null> }>();
  const queue: { pack: SoundPack; resolve: (data: ArrayBuffer | null) => void }[] = [];

  async function loadIndex(refresh: boolean) {
    const path = url + 'packs.json' + (refresh ? '' : '?v=' + build);
    const packs = await fetchAsset<SoundPack[]>(path, r => r.json(), refresh ? 1 : 2, input =>
      fetch(input, { signal: AbortSignal.timeout(5000), cache: refresh ? 'no-store' : 'default' }));

    // Validate before replacing a usable queue. A deploy may regroup files or change
    // their offsets. Only a matching content hash can reuse already downloaded bytes.
    if (!Array.isArray(packs) || packs.some(p => typeof p?.name !== 'string' || !p.name ||
      !p.files || typeof p.files !== 'object' || !Number.isSafeInteger(p.size) || p.size <= 0)) return;
    for (const job of queue) job.resolve(null);
    queue.length = 0;
    files.clear();
    const place = new Map(packs.map(p => [p, order.findIndex(file => file in p.files)]));
    for (const pack of packs.sort((a, b) => place.get(a)! - place.get(b)!)) {
      const cached = completed.get(pack.name);
      const data = cached !== undefined ? Promise.resolve(cached)
        : new Promise<ArrayBuffer | null>(resolve => queue.push({ pack, resolve }));
      for (const file of Object.keys(pack.files)) files.set(file, { pack, data });
    }
  }

  // Start the opening kit immediately. Then prefer packs blocking a decoder, breaking
  // ties in catalog order. Only the active transfer spends its timeout budget.
  async function drain() {
    let refreshed = false, consecutiveTimeouts = 0;
    while (queue.length) {
      const waiting = new Set([...wanted].map(file => files.get(file)?.pack));
      const next = queue.findIndex(job => waiting.has(job.pack));
      const [job] = queue.splice(Math.max(0, next), 1);
      const result = await downloadPack(url + job.pack.name);
      const buffer = result instanceof ArrayBuffer ? result : null;
      completed.set(job.pack.name, buffer);
      if (result === 'missing' && !refreshed) {
        refreshed = true;
        await loadIndex(true).catch(() => {}); // Keep the old queue if the refresh failed.
      }
      job.resolve(buffer);
      consecutiveTimeouts = result === 'timeout' ? consecutiveTimeouts + 1 : 0;
      // Let the bank's four decoders load originals instead of paying the same
      // two timeouts over and over for the entire catalog on a stuck connection.
      if (consecutiveTimeouts >= 2) {
        for (const pending of queue) pending.resolve(null);
        return;
      }
    }
  }

  const index = loadIndex(false).then(() => { void drain(); }).catch(() => files.clear());
  return async file => {
    await index;
    wanted.add(file);
    let entry = files.get(file);
    let buffer = await entry?.data;
    if (entry !== files.get(file)) {
      // The one allowed refresh replaced the index while this decoder waited.
      entry = files.get(file);
      buffer = await entry?.data;
    }
    wanted.delete(file);
    const range = entry?.pack.files[file];
    if (!entry || !buffer || buffer.byteLength !== entry.pack.size || !Array.isArray(range)) return single(file);
    const [offset, length] = range;
    return Number.isSafeInteger(offset) && Number.isSafeInteger(length) &&
      offset >= 0 && length > 0 && offset + length <= buffer.byteLength
      ? buffer.slice(offset, offset + length) : single(file);
  };
}
