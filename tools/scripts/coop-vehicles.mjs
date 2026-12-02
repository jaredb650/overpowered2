// Host and guest each plant a satchel on a motorcycle, bail at 20 m/s and blow it up in a crowd.
import { writeFileSync } from 'node:fs';
import { calm, dummy, give, kit, live, rtcChannels, setDraw, startParty, teleport } from './coop-kit.mjs';

const sim = process.env.COOP_SIM || '';
const sheet = !!process.env.OP2_SHEET;
let cameraPage;
export const sheetPage = () => cameraPage;

const dist = (a, b) => Math.hypot(...a.map((n, i) => n - b[i]));
const read = (page, id) => page.evaluate(id => {
  const { ctx } = window.__op2;
  const vehicle = ctx.progression.driveables.vehicles.find(v => v.alive && !v.remoteHidden && v.stickyCarrier.link?.id === id);
  const driver = ctx.coop.world.driveablesSync.puppet(0) ?? ctx.coop.world.driveablesSync.puppet(1);
  return {
    position: vehicle?.position.toArray() ?? driver?.position,
    occupied: vehicle ? vehicle.occupied : !!driver,
    charges: ctx.combat.projectiles.active.filter(p => p.sticky && (p.source === 'satchel' || p.source === 'mgl')).map(p => {
      const hold = p.hold;
      const model = hold.carrierLink?.current?.object;
      model?.updateWorldMatrix(true, false);
      return {
        source: p.source, copy: p.cosmetic, vehicle: hold.carrierLink?.id, resting: p.resting,
        at: p.position.toArray(), local: hold.local.toArray(),
        off: model ? hold.local.clone().applyMatrix4(model.matrixWorld).distanceTo(p.position) : null,
      };
    }),
    blast: window.__bikeBlast || [],
    ride: window.__bikeRide,
  };
}, id);

async function until(f, ok, sleep, ms = 15000) {
  const end = Date.now() + ms;
  do {
    const value = await f();
    if (ok(value)) return value;
    if (Date.now() >= end) return value;
    await sleep(65);
  } while (true);
}

async function road(host) {
  return host.evaluate(() => {
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const down = new V(0, -1, 0), along = new V(1, 0, 0), ray = new V();
    for (const z of [137, 128, 90, 75, -85, -105, -131, 146]) {
      for (let x = -66; x <= 20; x += 4) {
        const ground = (x, z) => ctx.physics.raycast(ray.set(x, 19, z), down, 26)?.point.y;
        const y = ground(x, z);
        if (y === undefined || Math.abs((ground(x - 0.3, z - 3.4) ?? Infinity) - y) > 0.2) continue;
        if ([0, 0.65, 1.35, 2].some(h => ctx.physics.raycast(ray.set(x, y + 0.2 + h, z), along, 48))) continue;
        let flat = true;
        for (let dx = 0; dx < 48; dx += 2) {
          for (const dz of [-1, 0, 1]) if (Math.abs((ground(x + dx, z + dz) ?? Infinity) - y) > 0.15) flat = false;
        }
        if (flat) return [x, y, z];
      }
    }
    throw new Error('No clear 48 m road for the motorcycle');
  });
}

async function stage(host, at) {
  return host.evaluate(at => {
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const bike = ctx.progression.driveables.spawn('moto', new V(...at), Math.PI / 2);
    window.__bike = bike;
    return bike.uid;
  }, at);
}

async function toss(page, [x, y, z], sleep) {
  await teleport(page, [x - 0.3, y, z - 3.4], Math.PI);
  await give(page, 'satchel');
  await page.waitForFunction(() => window.__op2.ctx.weapons.current === 'satchel' && window.__op2.ctx.weapons.drawLeft <= 0);
  await page.evaluate(([x, y, z]) => {
    const { ctx } = window.__op2;
    const d = ctx.player.eye.clone().set(x - 0.6, y + 0.23, z).sub(ctx.player.eye);
    ctx.player.yaw = Math.atan2(-d.x, -d.z);
    ctx.player.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    ctx.player.velocity.set(0, 0, 0);
    ctx.input.simulate('fire', true);
  }, [x, y, z]);
  await sleep(105);
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
}

async function armRide(page, id, target) {
  return page.evaluate(([id, target]) => {
    const { ctx } = window.__op2;
    const bike = ctx.progression.driveables.vehicles.find(v => v.alive && v.stickyCarrier.link?.id === id);
    if (!bike?.board(0)) return false;
    const ride = window.__bikeRide = { mount: bike.position.toArray() };
    ctx.input.simulate('forward', true);
    const start = ctx.time.elapsed;
    const tick = () => {
      if (!ride.exit && (bike.speed >= 20 || ctx.time.elapsed - start > 1.8)) {
        ride.exit = bike.position.toArray();
        ride.exitSpeed = bike.speed;
        ctx.input.simulate('forward', false);
        bike.exit(false);
      } else if (ride.exit && (bike.position.x >= target || ctx.time.elapsed - start > 9)) {
        ride.pop = bike.position.toArray();
        ride.charges = ctx.combat.projectiles.detonateStickies('satchel');
        ctx.physics.preStep.delete(tick);
      }
    };
    ctx.physics.preStep.add(tick);
    return true;
  }, [id, target]);
}

async function watch(page, at, id, follow) {
  await teleport(page, at, 0);
  await page.evaluate(([id, follow]) => {
    const { ctx } = window.__op2;
    const blasts = window.__bikeBlast = [];
    if (!window.__bikeFx) {
      window.__bikeFx = ctx.fx.explosion;
      ctx.fx.explosion = (at, spec) => {
        window.__bikeBlast.push(at.toArray());
        return window.__bikeFx.call(ctx.fx, at, spec);
      };
    }
    blasts.length = 0;
    if (window.__bikeLook) ctx.physics.preStep.delete(window.__bikeLook);
    const look = window.__bikeLook = () => {
      if (ctx.player.parked) return;
      const { position } = ctx.player;
      const p = follow ? ctx.combat.projectiles.active.find(p => p.hold.carrierLink?.id === id)?.hold.carrierLink.current?.root.position : null;
      const aim = p ?? window.__bikeBlast.at(-1);
      if (!aim) return;
      const x = aim.x ?? aim[0], y = aim.y ?? aim[1], z = aim.z ?? aim[2];
      const dx = x - position.x, dz = z - position.z;
      ctx.player.yaw = Math.atan2(-dx, -dz);
      ctx.player.pitch = Math.atan2(y + 0.6 - ctx.player.eye.y, Math.hypot(dx, dz));
    };
    ctx.physics.preStep.add(look);
  }, [id, follow]);
}

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [], transport: process.env.COOP_NET ?? 'loop', sim: sim || 'off', rides: {} };
  const { check, progress, shot } = kit(outDir, 'coop-vehicles', out, sleep);
  let party;
  try {
    party = await startParty(host, { sleep, progress, out, net: sim });
    const { guest } = party;
    cameraPage = guest;
    await live(party);
    await host.evaluate(() => { window.__op2.ctx.waves.update = () => {}; });
    await calm(host);
    const at = await road(host);
    const [x, y, z] = at;
    out.road = at;

    for (const [role, thrower, other] of sheet ? [['host', host, guest]] : [['host', host, guest], ['guest', guest, host]]) {
      progress(`${role} plants, rides and bails`);
      await teleport(thrower, [x - 0.3, y, z - 3.4], Math.PI);
      const uid = await stage(thrower, at);
      const id = await thrower.waitForFunction(uid => window.__op2.ctx.progression.driveables.vehicles.find(v => v.uid === uid)?.stickyCarrier.link?.id, uid).then(h => h.jsonValue());
      await other.waitForFunction(id => window.__op2.ctx.progression.driveables.vehicles.some(v => v.alive && v.stickyCarrier.link?.id === id), id, { timeout: 15000 });
      if (!sheet) check(true, `${role}: the parked bike appeared on the other screen before boarding`);
      await watch(other, [x + 8.5, y, z - 0.95], id, true);
      await watch(thrower, [x - 0.3, y, z - 3.4], id, false);
      const target = x + 26;
      const crowd = [];
      for (const [dx, dz] of [[0, -1.35], [1.3, -1.5], [-1.3, -1.5], [0, 1.45]]) crowd.push(await dummy(host, [target + dx, y, z + dz]));
      await guest.waitForFunction(ids => ids.every(uid => window.__op2.ctx.enemies.alive.some(e => e.uid === uid)), crowd, { timeout: 15000 });
      await sleep(450);
      await toss(thrower, at, sleep);
      const mine = await until(() => read(thrower, id), s => s.charges.some(c => c.vehicle === id && c.resting), sleep);
      check(mine.charges.some(c => c.vehicle === id && c.resting && !c.copy), `${role}: the throw landed on the motorcycle`, mine);
      const theirs = await until(() => read(other, id), s => s.charges.some(c => c.vehicle === id && c.resting), sleep);
      const mineCharge = mine.charges.find(c => c.vehicle === id);
      const copy = theirs.charges.find(c => c.vehicle === id && c.copy);
      check(copy && dist(copy.local, mineCharge.local) < 0.002, `${role}: both use the same point on the hull`, { mine, theirs });
      if (sheet) {
        await setDraw(guest, 24);
        // Let the sheet take a few frames of the planted charge before the rider boards.
        void sleep(600).then(() => armRide(thrower, id, target));
        return { transport: out.transport, motorcycle: id, target };
      }
      await shot(other, `${role}-charge`);
      check(await armRide(thrower, id, target), `${role}: boards the same bike`);
      const samples = [];
      const result = await until(async () => {
        const pair = await Promise.all([read(thrower, id), read(other, id)]);
        samples.push(pair.map(({ position, occupied, charges }) => ({ position, occupied, charges })));
        return pair;
      }, ([a, b]) => a.ride?.pop && a.blast.length && b.blast.length &&
        [a, b].every(s => !s.charges.some(c => c.vehicle === id)), sleep);
      const [a, b] = result;
      const ride = a.ride;
      out.rides[role] = { ride, samples, a, b };
      check(ride?.exitSpeed >= 17 && ride.pop?.[0] - ride.exit[0] > 14, `${role}: riderless bike rolled over 14 m after a 20 m/s jump`, ride);
      const tracked = samples.filter(([u, v]) => u.occupied === false && v.occupied === false && u.position?.[0] > ride.exit[0] + 3 && v.position?.[0] > ride.exit[0] + 2 && u.charges.length && v.charges.length);
      check(tracked.length >= 3 && tracked.every(([u, v]) => Math.abs(u.position[2] - v.position[2]) < 0.35 && Math.abs(u.position[0] - v.position[0]) < (sim ? 8 : 4)), `${role}: both screens followed the same riderless path`, tracked);
      check(tracked.every(([u, v]) => [u, v].every(s => s.charges.some(c => c.vehicle === id && c.resting && c.off < 0.75))), `${role}: charges stayed on their moving hulls`, tracked);
      check(ride.charges === 1 && a.blast.length && b.blast.some(at => dist(a.blast[0], at) < 0.03), `${role}: the blast matched within 3 cm`, { a: a.blast, b: b.blast });
      check([a, b].every(s => !s.charges.some(c => c.vehicle === id)), `${role}: the charge cleared from both screens after detonation`, result);
      const living = page => page.evaluate(ids => window.__op2.ctx.enemies.alive.filter(e => ids.includes(e.uid) && e.alive).map(e => e.uid).sort(), crowd);
      const hp = await until(() => Promise.all([living(host), living(guest)]), ([h, g]) => h.length < crowd.length && JSON.stringify(h) === JSON.stringify(g), sleep);
      check(hp[0].length < crowd.length && JSON.stringify(hp[0]) === JSON.stringify(hp[1]), `${role}: the blast killed the same crowd members`, hp);
      await shot(other, `${role}-after`);
      await host.evaluate(id => window.__op2.ctx.progression.driveables.vehicles.find(v => v.stickyCarrier.link?.id === id)?.dispose(), id);
      await calm(host);
      await sleep(1700);
    }

    // Fire the launcher's fitted sticky round into the side of a teammate's ridden hull.
    const uid = await stage(host, at);
    const id = await host.waitForFunction(uid => window.__op2.ctx.progression.driveables.vehicles.find(v => v.uid === uid)?.stickyCarrier.link?.id, uid).then(h => h.jsonValue());
    await teleport(guest, [x, y, z - 3.4], Math.PI);
    await give(guest, 'mgl');
    await guest.evaluate(() => {
      const { weapons } = window.__op2.ctx;
      weapons.grantMod('mglSticky');
      weapons.fitMod('mglSticky', true);
      weapons.altLoaded.add('mgl');
    });
    await guest.waitForFunction(() => window.__op2.ctx.weapons.current === 'mgl' && window.__op2.ctx.weapons.drawLeft <= 0);
    await host.evaluate(() => window.__bike.board(0));
    await guest.waitForFunction(() => window.__op2.ctx.coop.world.driveablesSync.puppet(0), null, { timeout: 15000 });
    await guest.evaluate(() => {
      const { ctx } = window.__op2;
      const [x, y, z] = ctx.coop.world.driveablesSync.puppet(0).position;
      const d = ctx.player.eye.clone().set(x, y + 0.53, z).sub(ctx.player.eye);
      ctx.player.yaw = Math.atan2(-d.x, -d.z);
      ctx.player.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      ctx.input.simulate('fire', true);
    });
    await sleep(105);
    await guest.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
    const movingClaim = await until(() => Promise.all([read(host, id), read(guest, id)]), ([a, b]) => a.charges.some(c => c.vehicle === id) && b.charges.some(c => c.vehicle === id), sleep, 6500);
    out.movingClaim = movingClaim;
    const [hostMgl, guestMgl] = movingClaim.map(s => s.charges.find(c => c.vehicle === id && c.source === 'mgl'));
    check(hostMgl?.copy && guestMgl && dist(hostMgl.local, guestMgl.local) < 0.002,
      'A guest sticky bomb hit the bike a teammate was riding and the host accepted the hold', movingClaim);
    await Promise.all([host, guest].map(page => page.evaluate(() => { window.__bikeBlast.length = 0; })));
    check(await guest.evaluate(() => window.__op2.ctx.combat.projectiles.detonateStickies('mgl')) === 1,
      'The guest detonated one sticky bomb');
    const mglPop = await until(() => Promise.all([read(host, id), read(guest, id)]), pair =>
      pair.every(s => s.blast.length === 1 && !s.charges.some(c => c.vehicle === id)), sleep);
    out.mglPop = mglPop;
    check(mglPop.every(s => s.blast.length === 1 && !s.charges.some(c => c.vehicle === id)) &&
      dist(mglPop[0].blast[0], mglPop[1].blast[0]) < 0.03, 'Both screens showed one sticky bomb blast at the same spot', mglPop);
    if (out.transport === 'rtc') {
      out.channels = await Promise.all([rtcChannels(host), rtcChannels(guest)]);
      check(out.channels.every(channels => ['data', 'op2-fast'].every(label => channels[label]?.state === 'open' &&
        channels[label].messagesSent > 0 && channels[label].messagesReceived > 0)), 'Both browsers used both WebRTC data channels', out.channels);
    }
    out.ok = true;
  } catch (error) {
    out.failure = String(error.message ?? error);
    out.errors.push(String(error.stack ?? error));
    progress(String(error));
    if (sheet) throw error;
  } finally {
    if (!sheet || out.errors.length) {
      writeFileSync(`${outDir}/coop-vehicles.json`, JSON.stringify(out, null, 2));
      if (party) await Promise.all(party.guests.map(page => page.close()));
    }
  }
  return out;
}
