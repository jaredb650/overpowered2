// The Gaff in the hands: both loads, on the irons, the change over, the scope, a hook shot and its reload. Stills through the frozen clock.
//   node tools/shot.mjs --port <yours> --url "/?sandbox=executions&exec=gaffHaymaker&dist=14&warm=0" --wait 0 --script tools/scripts/gaff-gun.mjs --out tools/out/<you>/x.png
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: 1 });
export default async function (page) {
  const dir = process.env.GAFF_OUT ?? 'tools/out/gaff/gun';
  await steady.ready(page, { until: 'window.__exec&&window.__exec.ready' });
  const w = f => page.evaluate(f);
  const shot = async name => { await page.screenshot({ path: `${dir}-${name}.png` }); };
  await w(() => { const { ctx } = window.__op2; ctx.weapons.setGaffHook(false); });
  await steady.frames(page, 40);
  await shot('spear');
  const aim = async on => { await page.evaluate(v => window.__op2.ctx.input.simulate('aim', v), on); await steady.frames(page, 2); };
  await aim(true); await aim(false); await steady.frames(page, 40);
  await shot('spear-ads');
  await aim(true); await aim(false); await steady.frames(page, 30);
  await w(() => window.__op2.ctx.input.simulate('reload', true));
  await steady.frames(page, 27);
  await shot('swap');
  await w(() => window.__op2.ctx.input.simulate('reload', false));
  await steady.frames(page, 40);
  await shot('hook');
  const hooked = await w(() => window.__op2.ctx.weapons.gaffHook);
  await aim(true); await aim(false); await steady.frames(page, 40);
  await shot('hook-ads');
  await w(() => { const W = window.__op2.ctx.weapons; W.grantMod('gaffScope'); W.fitMod('gaffScope', true); });
  await steady.frames(page, 40);
  await shot('scope-ads');
  await aim(true); await aim(false); await steady.frames(page, 30);
  await shot('scope-hip');
  return { hooked };
}
