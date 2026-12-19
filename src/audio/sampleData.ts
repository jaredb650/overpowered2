import { fetchAsset } from '../core/fetchAsset';

export interface SoundPack {
  name: string;
  size: number;
  files: Record<string, [offset: number, length: number]>;
}

const bytes = (r: Response) => r.arrayBuffer();

// A slow 4.8 MB pack can take well over 15s. Allow progress, but free the queue promptly
// on a stall. A transient failure gets one retry within the same time budget.
async function downloadPack(url: string): Promise<ArrayBuffer | null> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const deadline = setTimeout(abort, 60000);
  let idle: ReturnType<typeof setTimeout> | undefined;
  function progress() {
    clearTimeout(idle);
    idle = setTimeout(abort, 8000);
  }
  try {
    return await fetchAsset(url, response => {
      progress();
      if (!response.body || typeof TransformStream === 'undefined') {
        clearTimeout(idle); // No progress events here. Keep the overall deadline.
        return bytes(response);
      }
      const stream = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, output) {
          progress();
          output.enqueue(chunk);
        },
      }));
      return new Response(stream).arrayBuffer();
    }, 2, async input => {
      controller.signal.throwIfAborted();
      progress();
      const response = await fetch(input, { signal: controller.signal });
      if (!response.ok) void response.body?.cancel().catch(() => {});
      return response;
    }, async ms => {
      clearTimeout(idle);
      if (!controller.signal.aborted) await new Promise(resolve => setTimeout(resolve, ms));
    });
  } catch {
    return null;
  } finally {
    clearTimeout(idle);
    clearTimeout(deadline);
  }
}

/**
 * Fetch the built game's effects in a handful of requests. decodeAudioData takes ownership of its
 * input, so each decoder needs a fresh slice, even when two cues use the same file. The reader and
 * compressed bytes can be collected once the decoder loops finish.
 */
export function sampleReader(base: string, build?: string): (file: string) => Promise<ArrayBuffer> {
  const url = base + 'audio/sfx/';
  const single = (file: string) => fetchAsset(url + file, bytes);
  if (!build) return single;

  const files = new Map<string, () => Promise<ArrayBuffer | null>>();
  // Do not let one hung optional request strand every decoder. A failed pack falls back
  // to the ordinary per-file fetch with its existing retry policy.
  const timed = (ms: number) => (input: RequestInfo | URL) => fetch(input, { signal: AbortSignal.timeout(ms) });
  const index = fetchAsset<SoundPack[]>(url + 'packs.json?v=' + build, r => r.json(), 1, timed(2500)).then(packs => {
    const queue: { pack: SoundPack; resolve: (data: ArrayBuffer | null) => void }[] = [];
    const wanted = new Set<SoundPack>();
    for (const pack of packs) {
      const data = new Promise<ArrayBuffer | null>(resolve => queue.push({ pack, resolve }));
      for (const [file, [offset, length]] of Object.entries(pack.files)) {
        files.set(file, async () => {
          wanted.add(pack);
          const buffer = await data;
          return buffer?.byteLength === pack.size && offset >= 0 && length > 0 && offset + length <= pack.size
            ? buffer.slice(offset, offset + length) : null;
        });
      }
    }
    // Start the opening kit immediately. Then prefer packs blocking a decoder, breaking
    // ties in catalog order. Only the active transfer spends its timeout budget.
    async function drain() {
      while (queue.length) {
        const next = queue.findIndex(job => wanted.has(job.pack));
        const [job] = queue.splice(Math.max(0, next), 1);
        job.resolve(await downloadPack(url + job.pack.name));
      }
    }
    void drain();
  }).catch(() => files.clear()); // Missing or malformed index: use the original files.
  return async file => {
    await index;
    return (await files.get(file)?.()) ?? single(file);
  };
}
