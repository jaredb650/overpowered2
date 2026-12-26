// Co-op proof: a teammate's Guided Heavy Missile (src/frame/shoulders/wire.ts, MissileCopies). The host flies one from a Frame
// and swings it round in the air; on the guest's screen the copy must stay with it through the turn, go at the blast, and
// the guest must get the whole blast (the ray-marched fire, src/fx/recipes/heavyBlast.ts) and no damage from its own copy.
//
//   node tools/shot.mjs --port <yours> --dpr 2 --w 1440 --h 900 --timeout 300 --script tools/scripts/coop-heavy-missile.mjs \
//     --out tools/out/<you>/coop-heavy-missile/coop-heavy-missile.png
import { kit, live, startParty } from './coop-kit.mjs';

const read = page => page.evaluate(() => {
  const { ctx } = window.__op2;
  const wire = ctx.progression.frame?.guns?.shoulders?.find(w => w.kind === 'wire');
  const own = wire?.missile.live ? wire.missile.pos.toArray() : null;
  // What is drawn, on the guest's screen: the copies live on the call-ins' own context, not the page's.
  const copies = ctx.render.scene.children.filter(o => o.name === 'heavyMissile' && o.visible).map(o => o.position.toArray());
  return { own, copies, fires: ctx.fx.core.fire.count, hp: ctx.player.health };
});

export default async function (host, { sleep, outDir }) {
  const out = { checks: [], errors: [], screenshots: [] };
  const { check, progress, shot } = kit(outDir, 'coop-heavy-missile', out, sleep);
  const party = await startParty(host, { mode: 'crucible', players: 2, look: true, out, progress, sleep });
  await live(party, { enemies: 0 });
  const guest = party.pages[1];
  for (const p of party.pages) await p.evaluate(() => { window.__op2.ctx.player.modifiers.invulnerable = true; });

  // A spot under open sky, and whichever way leaves the most room for the climb and for the turn after it: the first player
  // spawn is under a deck.
  const spot = await host.evaluate(() => {
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor, up = new V(0, 1, 0);
    let best = { room: -1 };
    for (const { position: p } of [...ctx.world.playerSpawns, ...ctx.world.spawnPoints]) {
      const eye = p.clone().setY(p.y + 5);
      if (ctx.physics.raycast(p.clone().setY(p.y + 0.5), up, 80)) continue;
      const free = (y, pitch) => {
        const dir = new V(-Math.sin(y) * Math.cos(pitch), Math.sin(pitch), -Math.cos(y) * Math.cos(pitch));
        return ctx.physics.raycast(eye, dir, 120)?.distance ?? 120;
      };
      for (let i = 0; i < 24; i++) {
        const yaw = i * Math.PI / 12;
        const room = Math.min(free(yaw, 0.7), free(yaw + 0.75, 0.5), free(yaw + 1.5, 0.35), free(yaw, 0));
        if (room > best.room) best = { room, yaw, at: p.toArray() };
      }
    }
    return best;
  });
  out.spot = spot;
  check(spot.room > 45, 'there is room to fly', `${spot.room.toFixed(0)} m`);
  const { yaw } = spot;
  // The guest stands behind and to the side of the Frame, clear of the blast's push.
  await guest.evaluate(({ at, yaw }) => {
    const { player } = window.__op2.ctx;
    const p = player.position.clone().set(...at);
    player.teleport(p.set(p.x + Math.sin(yaw) * 9 + Math.cos(yaw) * 5, p.y + 0.2, p.z + Math.cos(yaw) * 9 - Math.sin(yaw) * 5), yaw);
  }, spot);
  await host.evaluate(({ at, yaw }) => {
    const { ctx } = window.__op2;
    ctx.progression.frame.board(ctx.player.position.clone().set(...at), yaw, Infinity, false,
      { leftArm: 'rotaryL', rightArm: 'cannonR', shoulders: ['wireBomb'], legs: 'legsStandard', cockpit: 'cockpitStandard', engine: 'engineStandard' });
  }, spot);
  await sleep(4000);
  const aim = (yaw, pitch) => host.evaluate(([y, p]) => {
    const seat = window.__op2.ctx.progression.callInsManager.seats.seat;
    seat.yaw = y;
    seat.pitch = p;
  }, [yaw, pitch]);
  await aim(yaw, 0.7);
  await sleep(300);
  await host.evaluate(() => {
    const { ctx } = window.__op2;
    const wire = ctx.progression.frame.guns.shoulders.find(w => w.kind === 'wire');
    const seat = ctx.progression.callInsManager.seats.seat, V = ctx.player.position.constructor;
    const dir = new V(-Math.sin(seat.yaw) * Math.cos(seat.pitch), Math.sin(seat.pitch), -Math.cos(seat.yaw) * Math.cos(seat.pitch));
    const from = seat.view.position.clone().addScaledVector(dir, 4);
    wire.launch(from, from.clone().addScaledVector(dir, 80), dir, wire.onNews);
  });
  const gaps = [];
  let seen = 0, shotFlight = false;
  for (let i = 0; i < 24; i++) {
    if (i === 8) await aim(yaw + 1.5, 0.35);
    await sleep(100);
    const [h, g] = await Promise.all([read(host), read(guest)]);
    if (!h.own) break;
    if (g.copies.length) {
      seen++;
      gaps.push(Math.hypot(...h.own.map((v, k) => v - g.copies[0][k])));
    }
    if (i === 12 && !shotFlight) {
      shotFlight = true;
      await guest.evaluate(p => {
        const { player } = window.__op2.ctx;
        const d = p.map((v, k) => v - player.eye.toArray()[k]);
        player.yaw = Math.atan2(-d[0], -d[2]);
        player.pitch = Math.atan2(d[1], Math.hypot(d[0], d[2]));
      }, h.own);
      await shot(guest, 'guest-flight');
    }
  }
  out.gaps = gaps.map(g => +g.toFixed(2));
  check(seen >= 8, 'the guest sees the missile fly', `${seen} samples`);
  // Half a second of flight is 8 m: snapshots of two pages are never taken at the same instant.
  check(gaps.length > 0 && Math.max(...gaps) < 8, 'the copy follows the turn', `worst ${Math.max(...gaps).toFixed(1)} m apart`);

  // Down into the ground ahead of the Frame, as its pilot would. The guest looks where it is going.
  const hp = (await read(guest)).hp;
  await aim(yaw, -0.12);
  let last = null;
  for (let i = 0; i < 100; i++) {
    const { own } = await read(host);
    if (!own) break;
    last = own;
    await guest.evaluate(p => {
      const { player } = window.__op2.ctx;
      player.yaw = Math.atan2(player.eye.x - p[0], player.eye.z - p[2]);
      player.pitch = 0.15;
    }, own);
    await sleep(100);
  }
  check((await read(host)).own === null, 'it comes down', JSON.stringify(last?.map(v => +v.toFixed(1))));
  await sleep(250);
  const after = await read(guest);
  await shot(guest, 'guest-blast');
  check(after.copies.length === 0, 'the copy goes at the blast', `${after.copies.length} left`);
  check(after.fires === 1, 'the guest gets the full fire', `${after.fires} fires`);
  check(after.hp >= hp, 'and is not hurt by the picture of it', `${hp} -> ${after.hp}`);
  return out;
}
