import { fetchAsset } from '../core/fetchAsset';

export interface SoundPack {
  name: string;
  size: number;
  files: Record<string, [offset: number, length: number]>;
}

const bytes = (r: Response) => r.arrayBuffer();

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
    // Give the opening kit first use of the connection. Later packs can download together
    // while the decoders work through the first one.
    const download = (pack: SoundPack) => fetchAsset(url + pack.name, bytes, 1, timed(15000)).catch(() => null);
    const first = packs[0] && download(packs[0]);
    for (const pack of packs) {
      const data = pack === packs[0] ? first : first.then(() => download(pack));
      for (const [file, [offset, length]] of Object.entries(pack.files)) {
        files.set(file, async () => {
          const buffer = await data;
          return buffer?.byteLength === pack.size && offset >= 0 && length > 0 && offset + length <= pack.size
            ? buffer.slice(offset, offset + length) : null;
        });
      }
    }
  }).catch(() => {}); // Older servers and partial deploys can still serve the original files.
  return async file => {
    await index;
    return (await files.get(file)?.()) ?? single(file);
  };
}
