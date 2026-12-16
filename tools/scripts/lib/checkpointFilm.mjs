// Optional in-game frames for the supported 16 ms replays. Record immediately
// after the existing draw, before the browser discards its drawing buffer.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as steady from './steady.mjs';

export async function recordTicks(page, outDir, count) {
  if (!process.env.FILM) return steady.frames(page, count);
  const start = +(process.env.FROM ?? 0), stop = Math.min(count, +(process.env.UNTIL ?? count));
  await page.evaluate(({ start, stop }) => {
    const { game, ctx } = window.__op2;
    const frame = game.frame.bind(game), canvas = ctx.render.renderer.domElement;
    let tick = 0;
    window.recorded = [];
    game.frame = (...args) => {
      const result = frame(...args);
      if (tick >= start && tick < stop) window.recorded.push([tick, canvas.toDataURL('image/jpeg', 0.964).split(',')[1]]);
      tick++;
      return result;
    };
    window.stopRecording = () => { game.frame = frame; return tick; };
  }, { start, stop });
  for (let i = 0; i < count; i += 20) {
    await steady.frames(page, Math.min(count-i,20));
    for (const [n,data] of await page.evaluate(() => window.recorded.splice(0))) {
      writeFileSync(join(outDir, String(n).padStart(4,'0')+'.jpg'), Buffer.from(data,'base64'));
    }
  }
  const frames = await page.evaluate(() => window.stopRecording());
  if (frames !== count) throw Error('Expected '+count+' frames, got '+frames);
}
