import { it, expect } from 'vitest';
import { gzipSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
it.skipIf(!process.env.RECOVERY_LOG)(
  'survey the driven body at three rates',
  async () => {
    const { survey } = await import('./recovery.probe');
    const result = [];
    for (const hz of (process.env.RECOVERY_RATES ?? '30,60,120').split(',').map(Number))
      result.push(...(await survey(hz, !!process.env.RECOVERY_SURFACE)));
    expect(result.every(x => x.frames.length > 0)).toBe(true);
    writeFileSync(process.env.RECOVERY_LOG!, gzipSync(JSON.stringify(result)), { flag: 'wx' });
  },
  120_000,
);
