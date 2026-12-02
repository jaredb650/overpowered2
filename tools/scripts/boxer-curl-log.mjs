// tools/scripts/boxer-curl.mjs, then BOXER_SECONDS (default 12) of play, then its log (joint bends, fists to chin) and,
// for the crowd, the cost, printed as JSON: the numbers behind the sheets.
import boxerCurl from './boxer-curl.mjs';
export default async function boxerCurlLog(page, h) {
  await boxerCurl(page, h);
  await h.sleep(Number(process.env.BOXER_SECONDS ?? 12) * 1000);
  return page.evaluate(() => {
    const B = window.__boxer;
    const sum = a => a.reduce((x, y) => x + y, 0);
    const c = B.cost;
    const cost = c && {
      frames: c.physics.length,
      physicsMs: +(sum(c.physics) / c.physics.length).toFixed(3),
      goreMs: +(sum(c.gore) / c.gore.length).toFixed(3),
      // Over the frames with all of them curling, and after.
      physicsCurlingMs: +(sum(c.physics.filter((_, i) => c.curling[i] >= 8)) / Math.max(1, c.curling.filter(n => n >= 8).length)).toFixed(3),
      curlingFrames: c.curling.filter(n => n >= 8).length,
      maxCurling: Math.max(...c.curling), maxRagdolls: Math.max(...c.ragdolls),
      physicsAfterMs: +(sum(c.physics.slice(-60)) / 60).toFixed(3),
    };
    return { state: B.state, log: B.log, cost };
  });
}
