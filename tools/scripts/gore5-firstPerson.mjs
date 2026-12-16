// Use the same range input, game clock and parity trace as the previous pass.
// Also record the cast, catch, shake-off and actual rendered positions in view space.
import { appendFileSync } from 'node:fs';
import range from './gore4-firstPerson.mjs';

export default async function firstPerson(page, h) {
  // Loading can finish on different ticks. Let the player and the lab settle for
  // the same number of frames before the range trigger takes over the clock.
  for (let i = 0; i < 480; i++) {
    const frame = await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing'
      ? window.__op2.ctx.time.frame : -1);
    if (frame >= 120) break;
    await h.sleep(frame < 0 ? 96 : 16 * (120 - frame));
  }
  const result = await range(page, h);
  const trace = process.env.GEAR_TRACE;
  if (!trace) return result;
  await page.exposeFunction('skidTrace', data => appendFileSync(trace + '.skids', JSON.stringify(data) + '\n'));
  await page.evaluate(skip => {
    const { ctx, game } = window.__op2, rig = ctx.viewmodel;
    const frame = game.frame;
    let n = skip;
    const record = () => {
      const gear = rig.gear, now = rig.bloodClock;
      const pieces = gear?.slots.filter(s => s.frame && Number.isFinite(s.cast)).map(s => ({
        surface: s.hand ? s.owner.name : 'gear', cast: s.cast, age: now - s.born, released: s.release <= now,
        start: s.local.clone().applyMatrix4(s.frame.matrixWorld).toArray(),
        end: s.local.clone().add(s.skid).applyMatrix4(s.frame.matrixWorld).toArray(),
        distance: s.skid.length(),
      })) ?? [];
      const m = gear?.mesh.instanceMatrix.array;
      const drawn = Array.from({length: gear?.mesh.count ?? 0}, (_, i) => Array.from(m.slice(i * 16 + 12, i * 16 + 15)));
      window.skidTrace({n: n++, now, pieces, drawn});
    };
    record();
    game.frame = () => { frame(); record(); };
  }, Number(process.env.GEAR_SKIP || 0));
  return result;
}
