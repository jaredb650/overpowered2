// Close-ups of an Elite's own head under each blow of the ground executions (gore `maulHead`):
//   node tools/shot.mjs --port <p> --url "/?sandbox=executions&type=elite_trooper&state=kneel" --wait 0 --script tools/scripts/elite-head-lab.mjs --out <dir>/x.png
import { dirname, join } from 'node:path';
export default async function (page, { outDir }) {
  const dir = outDir ?? dirname(process.env.OUT ?? '.');
  await page.waitForFunction('window.__exec&&window.__exec.ready', null, { timeout: 120000 });
  const shot = async (name, yaw) => {
    await page.evaluate(y => { const x = window.__exec, b = x.victim().char.bones[4]; b.updateWorldMatrix(true, false); const e = b.matrixWorld.elements;
      x.hideView(true); x.orbit([e[12], e[13] + 0.08, e[14]], y, 0.06, 0.62); }, yaw);
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(dir, `head-${name}.png`) });
  };
  const blow = (b) => page.evaluate(async b => {
    const x = window.__exec, e = x.victim(), c = e.char, V = x.ctx.player.eye.constructor;
    for (const p of e.plates) if (p.spec.regions.includes('head')) p.mesh.visible = false;
    x.ctx.gore.shedShotGear?.(c, new V(0, 0, 1));
    const f = c.faceFit, S = f?.scale ?? 1;
    const press = (b.press ?? []).map(([n, l, s, k]) => ({ normal: new V(...n), limit: (l < 0 ? f.front + l * S : l * S), soft: s * S, spread: k }));
    const from = new V(...(b.from ?? [0, 0, 1])).transformDirection(c.bones[4].matrixWorld);
    return { fit: f, ok: x.ctx.gore.maulHead(c, { ...b, from, source: 'execute_lab', press: press.length ? press : undefined }) };
  }, b);
  const out = [];
  await shot('0', 0.3);
  out.push(await blow({}));
  await shot('0b', 0.3);
  for (const [n, b] of [
    ['1', { teeth: true, press: [[[0, 0.05, 1], -0.014, 0.012, 2.2]] }],
    ['2', { jaw: true, press: [[[0.12, 0.05, 1], -0.03, 0.014, 2.4]] }],
    ['3', { eyes: 'both', press: [[[-0.1, 0.1, 1], -0.044, 0.016, 2.6]] }],
    ['4', { crack: true, press: [[[0, 0.1, 1], -0.056, 0.018, 2.8]] }],
    ['5crush', { eyes: 'out', press: [[[1, 0, 0], 0.05, 0.02, 3.2], [[-1, 0, 0], 0.05, 0.02, 3.2]] }],
  ]) { out.push(await blow(b)); await shot(n, 0.3); if (n > '3') await shot(n + 's', 1.3); }
  return out;
}
