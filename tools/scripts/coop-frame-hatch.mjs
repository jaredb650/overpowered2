// Check the host's door AND the actual Bailiff mesh on the guest, including
// interpolated poses between the last on-foot packet and the seat handoff.
import { kit, live, startParty } from './coop-kit.mjs';

export default async function (host, { sleep, outDir }) {
  const out = { checks: [], errors: [], screenshots: [] };
  const { check, progress } = kit(outDir, 'frame-hatch', out, sleep);
  const party = await startParty(host, { mode: 'outpost', players: 2, out, progress, sleep });
  await live(party, { enemies: 1 });
  const guest = party.guest;
  out.launch = await host.evaluate(() => {
    const { player, progression } = window.__op2.ctx;
    const ctx = window.__op2.ctx, f = progression.frame;
    const p = player.position.clone(), yaw = player.yaw;
    const offset = p.clone().set(Math.sin(yaw), 0, Math.cos(yaw));
    for (let d = 4.5; d < 44; d += 3) {
      p.copy(player.position).addScaledVector(offset, -d);
      if (!f.launch.plan(ctx, p, yaw) || f.launch.velocity.y < 14) continue;
      if (ctx.physics.sweepCapsule(p.clone().setY(p.y + 1), 0.44, 0.45, offset.clone().multiplyScalar(4.5))) continue;
      player.teleport(p.clone().addScaledVector(offset, 4.5), yaw);
      f.deploy(p, yaw);
      return { at: p.toArray(), speed: f.launch.velocity.toArray() };
    }
    throw new Error('No clear run-up');
  });
  await guest.waitForFunction(() => window.__op2.ctx.progression.callinLink.mirror.frameOf(0)?.hatch?.body.hatch.progress >= 1);
  await guest.evaluate(() => {
    const { coop, progression } = window.__op2.ctx;
    const f = progression.callinLink.mirror.frameOf(0);
    const remote = [...coop.remotes.values()][0];
    const root = remote.char.root;
    const data = window.hatchProof = { climb: 0, peak: 0, seated: false, closed: false, opened: false, mantle: false };
    const sample = () => {
      const height = root.position.y - f.walker.feet.y;
      if (f.occupied && !root.visible) data.seated = true;
      if (data.seated && f.hatch.body.hatch.progress === 0) data.closed = true;
      if (!data.seated && root.visible) {
        data.climb = Math.max(data.climb, height);
        if (remote.buffer.latest()?.pose.move === 'mantle') data.mantle = true;
      }
      if (data.seated && !f.occupied && root.visible) {
        data.peak = Math.max(data.peak, height);
        if (f.hatch.body.hatch.progress >= 1) data.opened = true;
      }
      if (!data.opened) requestAnimationFrame(sample);
    };
    sample();
  });
  const tap = async () => {
    await host.evaluate(() => window.__op2.ctx.input.simulate('interact', true));
    await sleep(90);
    await host.evaluate(() => window.__op2.ctx.input.simulate('interact', false));
  };
  await tap();
  await sleep(1900);
  await tap();
  await sleep(1500);
  const data = out.guest = await guest.evaluate(() => window.hatchProof);
  check(data.climb > 2 && data.mantle, 'Guest sees pilot climb before disappearing', data);
  check(data.seated && data.closed, 'Guest sees the door shut and body hidden', data);
  check(data.peak > 5 && data.opened, 'Guest sees the pilot fly clear and the door reopen', data);
  return out;
}
