// Co-op proof: a GUEST's Decoy, Bulwark and Dread run on the HOST (docs/notes/coop.md, "Brain chips a guest casts").
// Endless Humans, loopback. The host's own player stands far off; real soldiers fight the guest.
//
//  1. Decoy:   the guest casts it. The host owns a real hologram (owner = the guest); the soldiers' rounds hurt IT (its HP
//              falls on the host) and the guest takes no hits. The hologram is drawn on both screens.
//  2. Bulwark: the guest casts it. The host owns a real wall; soldiers' rounds stop on it (its HP falls) and the guest takes
//              no hits. Drawn on both screens.
//  3. Dread:   the guest casts it among soldiers: those within 26 m of the GUEST lose morale on the host, one 42 m off does not.
//  4. Both disappear on both screens when they die or expire.
//  5. Pictures of the hologram and the wall on the host's and the guest's screen.
//
//   node tools/shot.mjs --port <port> --w 1280 --h 720 --wait 500 --timeout 600 --script tools/scripts/coop-chips-host.mjs --out <dir>/chips.png
//   COOP_PLAYERS=2..4   COOP_NET=loop|rtc
import { ahead, calm, kit, live, spawn, startParty, teleport } from './coop-kit.mjs';

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [], rows: [] };
  const players = Number(process.env.COOP_PLAYERS ?? 2);
  const { check, progress, shot } = kit(outDir, `chips-host-${players}p`, out, sleep);
  const party = await startParty(host, { mode: 'outpost', players, out, progress, sleep });
  await live(party, { enemies: 3 });
  const guest = party.guest;
  const spot = await ahead(host, 0);

  // The guest's hits (every call, before invulnerability) and the chips: Decoy, Bulwark, Dread in the four slots.
  await guest.evaluate(() => {
    const { ctx } = window.__op2, p = ctx.player, original = p.takeDamage.bind(p);
    window.__hits = { n: 0, amount: 0 };
    p.takeDamage = d => { window.__hits.n++; window.__hits.amount += d?.amount ?? 0; return original(d); };
    const rack = ctx.contracts.chips.rack;
    rack.openSlot(); rack.openSlot();
    for (const id of ['decoy', 'bulwark', 'dread']) rack.fit(id, true);
  });
  const cast = id => guest.evaluate(id => { const c = window.__op2.ctx.contracts.chips; c.cooldowns.clear(); return c.activateChip(id); }, id);
  const hits = () => guest.evaluate(() => ({ ...window.__hits }));
  const resetHits = () => guest.evaluate(() => { window.__hits.n = 0; window.__hits.amount = 0; });
  const hostSees = () => host.evaluate(() => {
    const { ctx } = window.__op2, c = ctx.contracts;
    return {
      holograms: c.decoy.clones.map(d => ({ hp: d.hp, owner: d.owner, left: +d.remaining.toFixed(1), at: d.position.toArray().map(v => +v.toFixed(1)) })),
      walls: c.bulwark.walls.map(w => ({ hp: w.hp, owner: w.owner, left: +w.remaining.toFixed(1), at: w.position.toArray().map(v => +v.toFixed(1)) })),
    };
  });
  // What a screen draws: the hologram's cyan wireframe and the wall's pane in its scene.
  const drawn = page => page.evaluate(() => {
    const scene = window.__op2.ctx.render.scene; let holograms = 0, walls = 0;
    for (const g of scene.children) {
      if (!g.isGroup || g.children.length < 3) continue;
      if (g.children.some(m => m.material?.wireframe && m.material.color.getHex() === 0x38e8ff)) holograms++;
      else if (g.children.some(m => m.geometry?.type === 'PlaneGeometry' && m.material?.color?.getHex() === 0x44b8ff)) walls++;
    }
    return { holograms, walls };
  });
  const guestName = await guest.evaluate(() => window.__op2.ctx.coop.lobby?.me?.name ?? null).catch(() => null);

  const stage = async (kind, n, metres) => { await spawn(host, kind, n, { ahead: metres }); };
  const reset = async () => {
    await calm(host);
    await host.evaluate(() => { const c = window.__op2.ctx.contracts; c.decoy.reset(); c.bulwark.reset(); });
    await sleep(400);
  };
  const place = async () => {
    await teleport(host, (await ahead(host, -45)).at, spot.yaw);
    await teleport(guest, spot.spawn, spot.yaw);
    await guest.evaluate(() => { window.__op2.ctx.player.modifiers.invulnerable = true; });
    await sleep(500);
  };

  // ---- 1. Decoy -------------------------------------------------------------------------------------------------------
  await reset(); await place();
  check(await cast('decoy'), 'The guest cast Decoy');
  await sleep(500);
  const d0 = await hostSees();
  // The soldiers come after it is up (a round fired before it stood would be the guest's to take).
  await stage('trooper', 2, 20);
  await resetHits();
  out.decoy = { afterCast: d0, host: await drawn(host), guest: await drawn(guest) };
  check(d0.holograms.length >= 1 && d0.holograms[0].owner !== null, "The HOST holds a real hologram owned by the guest", d0);
  check(out.decoy.host.holograms === d0.holograms.length && out.decoy.guest.holograms === d0.holograms.length, 'The hologram is drawn on both screens', out.decoy);
  await shot(host, 'decoy-host'); await shot(guest, 'decoy-guest');
  await sleep(6000);
  const d1 = await hostSees(), h1 = await hits();
  out.decoy.later = d1; out.decoy.hits = h1;
  const spent = d1.holograms.length === 0 ? 180 : 180 - d1.holograms[0].hp;
  check(spent > 0, "The hologram took the soldiers' fire on the host (HP fell or it broke)", { d0, d1 });
  check(h1.n === 0, 'The guest took no hits while the hologram stood', h1);
  progress(`decoy: hologram lost ${spent} HP on the host; guest hits ${h1.n}`);
  // It goes: break it, then every screen is told.
  await host.evaluate(() => { for (const d of window.__op2.ctx.contracts.decoy.clones) d.hp = 0; });
  await sleep(700);
  const gone = [await drawn(host), await drawn(guest)];
  check(gone.every(g => g.holograms === 0), 'A broken hologram disappears on both screens', gone);

  // ---- 2. Bulwark -----------------------------------------------------------------------------------------------------
  await reset(); await place();
  check(await cast('bulwark'), 'The guest cast Bulwark');
  await sleep(500);
  const w0 = await hostSees();
  await stage('trooper', 2, 20);
  await resetHits();
  out.wall = { afterCast: w0, host: await drawn(host), guest: await drawn(guest) };
  check(w0.walls.length === 1 && w0.walls[0].owner !== null && w0.walls[0].hp === 600, "The HOST holds a real wall owned by the guest (600 HP)", w0);
  check(out.wall.host.walls === 1 && out.wall.guest.walls === 1, 'The wall is drawn on both screens', out.wall);
  await shot(host, 'wall-host'); await shot(guest, 'wall-guest');
  await sleep(6000);
  const w1 = await hostSees(), hw = await hits();
  out.wall.later = w1; out.wall.hits = hw;
  const absorbed = w1.walls.length === 0 ? 600 : 600 - w1.walls[0].hp;
  check(absorbed > 0, "Soldiers' rounds aimed at the guest stopped on the wall on the host (it lost HP)", { w0, w1 });
  progress(`wall: absorbed ${absorbed} on the host; guest hits ${hw.n} (${Math.round(hw.amount)} damage)`);
  check(hw.n <= 2, 'The guest took (almost) nothing behind it', hw);
  await host.evaluate(() => { for (const w of window.__op2.ctx.contracts.bulwark.walls) w.remaining = 0.05; });
  await sleep(700);
  const wgone = [await drawn(host), await drawn(guest)];
  check(wgone.every(g => g.walls === 0), 'An expired wall disappears on both screens', wgone);

  // ---- 3. Dread -------------------------------------------------------------------------------------------------------
  await reset(); await place();
  const near = await spawn(host, 'trooper', 3, { ahead: 12 });
  const far = await spawn(host, 'trooper', 2, { ahead: -42 });
  await host.evaluate(([near, far]) => { for (const e of window.__op2.ctx.enemies.alive) if (near.includes(e.uid) || far.includes(e.uid)) { e.behaviours = []; e.mode = 'hold'; } }, [near, far]);
  const morale = () => host.evaluate(([near, far]) => {
    const { ctx } = window.__op2, o = ctx.enemies.outpost, row = uid => { const s = o.soldiers.find(s => s.e.uid === uid); return s ? { m: Math.round(s.morale), state: s.state, fate: s.fate } : null; };
    return { near: near.map(row), far: far.map(row) };
  }, [near, far]);
  const before = await morale();
  check(await cast('dread'), 'The guest cast Dread');
  await sleep(400);
  const after = await morale();
  out.dread = { before, after };
  check(before.near.every(Boolean) && before.far.every(Boolean), 'The soldiers are on the host', before);
  check(after.near.every((r, i) => r.m <= before.near[i].m - 40), 'Soldiers near the guest lost 40+ morale on the host', out.dread);
  check(after.far.every((r, i) => r.m >= before.far[i].m - 5), 'Soldiers 42 m from the guest did not', out.dread);
  check(after.near.every(r => r.state !== 'steady'), 'They are shaken (45 of 100 morale left), as one Dread leaves a man alone', out.dread);
  // A second Dread on men already shaken breaks them: the real panic (flee or surrender) on the host.
  await sleep(1200);
  check(await cast('dread'), 'The guest cast Dread again');
  await sleep(2500);
  const later = await morale();
  out.dread.later = later;
  check(later.near.some(r => r.state === 'broken' || r.fate === 'flee' || r.fate === 'surrender'), 'A second Dread broke some of them (flee or surrender)', later);
  check(later.far.every(r => r.state !== 'broken' && r.fate === 'none'), 'The soldier 42 m off is still fighting', later);
  progress(`dread: near ${JSON.stringify(after.near)} far ${JSON.stringify(after.far)}`);

  // ---- 4/5. The pictures: the host stands beside the guest, both look at the hologram and the wall ----------------------
  await reset(); await place();
  await teleport(host, (await ahead(host, 3)).at.map((v, i) => (i === 0 ? v + 2.2 : v)), spot.yaw);
  await sleep(300);
  await cast('decoy');
  await sleep(300);
  await teleport(guest, (await ahead(host, -7)).at, spot.yaw);
  await sleep(400);
  await cast('bulwark');
  await sleep(1200);
  out.final = { host: await drawn(host), guest: await drawn(guest), state: await hostSees() };
  check(out.final.host.holograms === 1 && out.final.host.walls === 1 && out.final.guest.holograms === 1 && out.final.guest.walls === 1, 'Hologram and wall on both screens', out.final);
  await shot(host, 'both-host'); await shot(guest, 'both-guest');
  out.guestName = guestName;
  return out;
}
