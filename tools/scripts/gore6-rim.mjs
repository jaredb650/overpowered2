// Animation Studio. Follow the moving lip in the same reservoir take.
import { appendFileSync } from 'node:fs';
import reservoir from './gore6-reservoir.mjs';
export { before } from './gore6-reservoir.mjs';

export default async function rim(page, helpers) {
  const data = await reservoir(page, helpers);
  if (process.env.RIM_LOG) await page.exposeFunction('recordRim', row =>
    appendFileSync(process.env.RIM_LOG, JSON.stringify(row) + '\n'));
  await page.evaluate(({ start, wide }) => {
    const { ctx } = window.__op2;
    const { camera } = ctx.render, { core } = ctx.fx;
    const hose = core.bloodHose, flights = core.liquid.runoff.flights;
    const draw = flights.draw, strip = hose.filmPair;
    const rows = [];
    hose.filmPair = function(a, b, ...rest) {
      rows.push([...a.clone().lerp(b, 0.5).toArray(), a.distanceTo(b)]);
      strip.call(this, a, b, ...rest);
    };
    flights.draw = function(f, time, ...rest) {
      rows.length = 0;
      draw.call(this, f, time, ...rest);
      if (f.outlet) window.recordRim?.({
        tick: Math.round((core.bloodNow - start) * 1000), from: Math.round((f.start - start) * 1000),
        head: rows[0], middle: rows[6], edge: rows.at(-1), count: rows.length, ink: f.ink,
        origin: f.origin.toArray(), checked: f.checked - f.start, age: time - f.start, held: !!f.lip?.source,
      });
    };
    if (!wide) ctx.camera.update = () => {
      const t = core.bloodNow - start;
      const { angle, travel } = window.poolRig.pose(t);
      const u = Math.min(1, Math.max(0, (t - 2.6) / 1.9));
      const lip = 0.944 - 0.44 * Math.sin(angle);
      const z = 6.886 + travel + 0.44 * Math.cos(angle);
      camera.position.set(-0.33 + 0.52 * u, lip + 0.111 - 0.168 * u, z + 0.68);
      camera.lookAt(0, lip - 0.106 - 0.065 * u, z);
      camera.fov = 30;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    };
  }, { start: data.start, wide: !!process.env.RIM_WIDE });
  await helpers.sleep(1920);
  return data;
}
