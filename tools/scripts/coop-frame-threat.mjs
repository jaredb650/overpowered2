// A guest pilots a Frame while the host runs the enemies. The guest's own anti-air picks a hunter from its copies of the
// host's men, so the lock and the missile must show on the guest's screen, on the rocketeer the host has, and on no other's.
import { kit, live, startParty } from './coop-kit.mjs';

export default async function (host, { sleep, outDir }) {
  const out = { checks: [], errors: [], screenshots: [] };
  const { check, progress } = kit(outDir, 'frame-threat', out, sleep);
  const party = await startParty(host, { mode: 'outpost', players: 2, out, progress, sleep });
  await live(party, { enemies: 0 });
  const guest = party.guest;
  const marks = page => page.evaluate(() => [...document.querySelectorAll('.ft-mark')].filter(e => e.style.display !== 'none').map(e => `${e.className} ${e.innerText}`));
  await guest.evaluate(() => {
    const { player, progression } = window.__op2.ctx;
    progression.frame.board(player.position.clone(), player.yaw);
  });
  await guest.waitForFunction(() => window.__op2.ctx.progression.frame.occupied, null, { timeout: 30000 });
  // The marks are dark with the rest of the glass until the cab has powered up.
  await guest.waitForFunction(() => getComputedStyle(document.querySelector('.ft')).visibility === 'visible', null, { timeout: 60000 });
  const where = await guest.evaluate(() => window.__op2.ctx.progression.frame.walker.feet.toArray());
  const made = await host.evaluate(at => {
    const { ctx } = window.__op2;
    const e = ctx.enemies.spawn('rocketeer', ctx.player.position.clone().set(at[0] + 9, at[1], at[2] + 9));
    e.health = e.maxHealth = 1e6;
    return e.id;
  }, where);
  await guest.waitForFunction(() => window.__op2.ctx.enemies.alive.some(e => e.id === 'rocketeer'), null, { timeout: 30000 });
  await guest.evaluate(() => { window.__op2.ctx.progression.callInsManager.antiAir.rest = 0; });
  await guest.waitForFunction(() => window.__op2.ctx.progression.callInsManager.antiAir.hunts.length > 0, null, { timeout: 30000, polling: 50 });
  await guest.waitForFunction(() => [...document.querySelectorAll('.ft-mark')].some(e => e.style.display !== 'none'), null, { timeout: 15000, polling: 30 }).catch(() => {});
  const lock = await marks(guest);
  check(lock.some(m => m.includes('LOCK')), 'The guest pilot sees the lock', { made, lock });
  await guest.waitForFunction(() => window.__op2.ctx.progression.callInsManager.antiAir.hunts.some(h => h.missile), null, { timeout: 30000, polling: 30 });
  await sleep(150);
  const missile = await marks(guest);
  check(missile.some(m => m.includes('missile') && / M$/.test(m)), 'The guest pilot sees the missile and its distance', missile);
  check((await marks(host)).length === 0, 'The host, on foot, sees no mark', await marks(host));
  await guest.waitForFunction(() => window.__op2.ctx.progression.callInsManager.antiAir.hunts.length === 0, null, { timeout: 30000 });
  await sleep(300);
  const after = await guest.evaluate(() => window.__op2.ctx.progression.callInsManager.antiAir.hunts.length ? null : [...document.querySelectorAll('.ft-mark.missile')].filter(e => e.style.display !== 'none').length);
  check(after === 0, 'The missile mark goes with the missile', after);
  return out;
}
