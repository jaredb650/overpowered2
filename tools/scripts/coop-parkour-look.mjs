// A friend's landing roll and perch as the host sees them: a strip of pictures from the side. One loopback match, no enemies.
//   node tools/shot.mjs --port <yours> --w 900 --h 600 --timeout 300 --script tools/scripts/coop-parkour-look.mjs --out tools/out/<you>/friend.png
import { startParty, live } from './coop-kit.mjs';

export default async function (host, { sleep, outDir }) {
  const party = await startParty(host, { players: 2, mode: 'outpost', map: 'office', out: {}, sleep });
  await live(party, { enemies: 0 }).catch(() => {});
  const { guest } = party;
  for (const page of [host, guest]) await page.evaluate(() => { const { ctx } = window.__op2; ctx.player.modifiers.invulnerable = true; if (ctx.waves) ctx.waves.update = () => {}; });
  const at = { x: -10, z: 33 };
  const shots = [];
  const snap = async name => { const path = `${outDir}/friend-${name}.png`; await host.screenshot({ path, clip: { x: 200, y: 120, width: 500, height: 420 } }); shots.push(path); };
  // The host stands off to the side, looking across the guest's path.
  await host.evaluate(({ x, z }) => { const { ctx } = window.__op2; ctx.player.teleport(ctx.player.position.clone().set(x + 5, 0.05, z), Math.PI / 2); }, at);
  // The body alone, stepped through the whole roll on the host's copy of him: a still for each tenth of it.
  await guest.evaluate(({ x, z }) => { const { ctx } = window.__op2; ctx.player.teleport(ctx.player.position.clone().set(x, 0.05, z), 0); }, at);
  await sleep(1200);
  await snap('stand');
  for (let i = 0; i < 8; i++) {
    await host.evaluate(k => {
      const s = window.__op2.ctx.coop; const remote = [...s.remotes.values()][0];
      const P = Object.getPrototypeOf(remote.buffer); void P;
      const real = remote.__sample ?? (remote.__sample = remote.buffer.sample.bind(remote.buffer));
      const legs = remote.motion?.legs ?? remote.remoteMotion?.legs;
      remote.buffer.sample = now => { const p = real(now); if (p && legs) legs.rollT = (k / 7) * 0.48 - 1 / 200; return p && { ...p, move: 'roll' }; };
      window.__rollLegs = !!legs;
    }, i);
    await sleep(260);
    await snap(`roll${i}`);
  }
  await host.evaluate(() => { const remote = [...window.__op2.ctx.coop.remotes.values()][0]; remote.buffer.sample = now => { const p = remote.__sample(now); return p && { ...p, move: 'perch' }; }; });
  await sleep(500);
  await snap('perch');
  return { shots, legs: await host.evaluate(() => window.__rollLegs) };
}
