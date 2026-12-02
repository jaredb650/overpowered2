// Co-op proof: TIAMAT on every screen (src/net/world/tiamat.ts, docs/notes/coop.md "TIAMAT"). The host deploys him from the
// Badlands terminal's own event (a guest's terminal shows "HOST DEPLOYS TIAMAT"); then, host and guest side by side at the
// same moment:
//   1. he walks: the guest's copy stands where the host's does (within what the link's delay explains), same action
//   2. he attacks: palm orbs and a howitzer shot on the host fly on the guest; the guest hears and sees the recorded effects
//   3. his tower shield goes up on both screens
//   4. a car thrown at a helicopter: the guest's copy of the wreck rides his claw, flies and the helicopter goes down
//   5. a rocket caught in his claw and thrown back: the guest sees the catch pose and the held rocket
//   6. the guest shoots a weak spot (his chest furnace) and an armour plate (his legs) with its own gun: the host applies
//      the first (his health drops) and bounces the second (no damage); then fires its own rocket at him: one outcome
//      (he catches it, or it hits him), and the guest's own rocket is retired either way
//   7. the guest presses [E] TALK beside him: the host answers, and the line is said on the guest's screen too
//   8. recall and redeploy: the old copy goes, a new generation comes, nothing of the old one is drawn
// Env: COOP_PLAYERS (2..4), COOP_NET (loop|rtc), COOP_SIM (a bad network), TIAMAT_MAP (badlands|endless_war),
//      TIAMAT_LOOK=1 (pictures at the page's size; coop-all passes 1440x900 dpr 2 for the clean run).
//   node tools/shot.mjs --port 5286 --dpr 2 --w 1440 --h 900 --wait 500 --timeout 900 --script tools/scripts/coop-tiamat.mjs --out tools/out/tiamat-coop/coop.png
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { inMatch, kit, startParty } from './coop-kit.mjs';

const PLAYERS = Number(process.env.COOP_PLAYERS ?? 2);
const MAP = process.env.TIAMAT_MAP ?? 'badlands';

/** Two screenshots taken together, written side by side (host left, guest right) as one picture. */
async function pair(host, guest, file) {
  const [a, b] = await Promise.all([host.screenshot({ path: `${file}-host.png` }), guest.screenshot({ path: `${file}-guest.png` })]);
  const left = PNG.sync.read(a), right = PNG.sync.read(b);
  const out = new PNG({ width: left.width + right.width + 8, height: Math.max(left.height, right.height) });
  out.data.fill(20);
  PNG.bitblt(left, out, 0, 0, left.width, left.height, 0, 0);
  PNG.bitblt(right, out, 0, 0, right.width, right.height, left.width + 8, 0);
  writeFileSync(`${file}.png`, PNG.sync.write(out));
  return `${file}.png`;
}

export default async function (host, { sleep, outDir }) {
  const out = { checks: [], errors: [], screenshots: [] };
  const { check, progress } = kit(outDir, 'tiamat', out, sleep);
  const party = await startParty(host, { mode: MAP, players: PLAYERS, out, progress, sleep, audio: true });
  const pages = party.pages;
  const guest = pages[1];
  await inMatch(pages, MAP);
  for (const page of pages) await page.evaluate(() => { window.__op2.ctx.player.modifiers.invulnerable = true; window.__op2.game.setState('playing'); });
  progress('in the match');

  // Everyone stands together, facing the place he will deploy (beside the terminal).
  const spot = await host.evaluate(() => {
    const { ctx } = window.__op2;
    const p = ctx.player.position;
    return [p.x, p.y, p.z, ctx.player.yaw];
  });
  progress(`host at ${spot.map(v => v.toFixed(1)).join(', ')}`);

  const tiamatOf = page => page.evaluate(() => {
    const { ctx } = window.__op2;
    const net = ctx.coop?.world?.tiamat;
    if (ctx.coop?.hosting) {
      const t = ctx.progression.callInsManager?.tiamatIfBuilt;
      return t ? { side: 'host', deployed: t.deployed, alive: t.alive, at: t.position.toArray(), yaw: t.yaw, hp: t.health, action: t.status.action, gen: net?.gen, books: net?.books } : { side: 'host', deployed: false, gen: net?.gen, books: net?.books };
    }
    const c = net?.copy;
    return c ? { side: 'guest', shown: c.shown, at: c.position.toArray(), yaw: c.yaw, hp: c.hp, action: c.action, claw: c.claw, flags: c.flags, gen: net.gen, beams: c.beams, orbs: c.orbsInFlight, marker: c.marker, holding: !!c.holding, loops: c.ops.liveLoops, ops: { ...c.ops.counts }, books: net.books, shots: { ...c.shots } } : { side: 'guest', shown: false, gen: net?.gen, books: net?.books };
  });

  // ---- Deploy --------------------------------------------------------------------------------------------------------
  const guestTerminal = await guest.evaluate(() => {
    const m = window.__op2.ctx.progression.callInsManager;
    return m?.tiamatTerminalStatus?.() ?? null;
  });
  check(guestTerminal?.hostOnly === true, "the guest's terminal says the host deploys him", guestTerminal);
  await guest.evaluate(() => window.__op2.ctx.events.emit('badlands:spawn_tiamat', {}));
  await sleep(600);
  out.guestOwn = await guest.evaluate(() => !!window.__op2.ctx.progression.callInsManager?.tiamatIfBuilt?.deployed);
  check(!out.guestOwn, 'a guest pressing deploy does not deploy a TIAMAT of its own', out.guestOwn);

  await host.evaluate(() => window.__op2.ctx.events.emit('badlands:spawn_tiamat', {}));
  await guest.waitForFunction(() => window.__op2.ctx.coop?.world?.tiamat?.copy?.shown === true, null, { timeout: 15000 }).catch(() => {});
  await sleep(1500);
  const [h1, g1] = await Promise.all([tiamatOf(host), tiamatOf(guest)]);
  out.deploy = { host: h1, guest: g1 };
  check(h1.deployed && g1.shown, 'the guest draws the host\'s TIAMAT after the host deploys him', { host: h1.gen, guest: g1.gen });
  check(h1.gen === g1.gen && h1.gen > 0, 'both screens are on the same deploy (generation)', [h1.gen, g1.gen]);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
  check(dist(h1.at, g1.at) < 3, 'the guest draws him where the host has him (standing)', { host: h1.at, guest: g1.at });

  // Every page looks at him from 16 m.
  const face = async (page, side = 0, metres = 16) => page.evaluate(([side, metres]) => {
    const { ctx } = window.__op2;
    const net = ctx.coop.world.tiamat;
    const t = ctx.coop.hosting ? ctx.progression.callInsManager.tiamatIfBuilt : net.copy;
    const V = ctx.player.position.constructor;
    const at = t.position.clone();
    const ang = t.yaw + side;
    const from = new V(at.x + Math.sin(ang) * metres, at.y, at.z + Math.cos(ang) * metres);
    const gy = ctx.world?.nav?.groundHeight?.(from.x, from.y + 6, from.z);
    if (Number.isFinite(gy)) from.y = gy;
    ctx.player.teleport(from, 0);
    const eye = ctx.player.eye;
    const d = new V(at.x - from.x, at.y + 2.0 - (eye?.y ?? from.y + 1.6), at.z - from.z);
    ctx.player.yaw = Math.atan2(-d.x, -d.z);
    ctx.player.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
  }, [side, metres]);
  await sleep(900);
  await face(host, 0.35, 13);
  await face(guest, -0.35, 13);
  await sleep(300);
  out.screenshots.push(await pair(host, guest, `${outDir}/tiamat-1-deploy`));
  out.deployLine = (await tiamatOf(guest)).books.linesSaid;
  check(out.deployLine >= 1, 'his deploy line is said on the guest\'s screen', out.deployLine);

  // He is taken somewhere open, clear of the terminal and the Frame pad (a host-side fixture), and every page watches.
  const move = (at) => host.evaluate(([dx, dz]) => {
    const { ctx } = window.__op2;
    const t = ctx.progression.callInsManager.tiamatIfBuilt;
    const s = ctx.world.playerSpawns[0].position;
    const x = s.x + dx, z = s.z + dz;
    const gy = ctx.world?.nav?.groundHeight?.(x, s.y + 8, z);
    t.position.set(x, Number.isFinite(gy) ? gy : s.y, z);
    return t.position.toArray();
  }, at);
  const hold = on => host.evaluate(on => {
    const t = window.__op2.ctx.progression.callInsManager.tiamatIfBuilt;
    window.__tHeld ??= { choose: t.choosePrimaryAction, loco: t.updateLocomotion, palm: t.tryMobilePalmShot, shield: t.updateShieldState };
    // His own shield logic is held still too: the wave's enemies (or no threat at all) would raise or lower it mid-check.
    if (on) { t.choosePrimaryAction = () => {}; t.updateLocomotion = () => 0; t.tryMobilePalmShot = () => {}; t.updateShieldState = () => {}; }
    else { t.choosePrimaryAction = window.__tHeld.choose; t.updateLocomotion = window.__tHeld.loco; t.tryMobilePalmShot = window.__tHeld.palm; t.updateShieldState = window.__tHeld.shield; }
  }, on);
  const watch = async (side = 0.35, metres = 13) => {
    await face(host, side, metres);
    for (let i = 1; i < pages.length; i++) await face(pages[i], -side * i, metres);
  };
  /** Both players turned to his front, a moment to draw, then the two screens at once. */
  const look = async (name, metres = 13) => {
    await watch(0.35, metres);
    await sleep(250);
    out.screenshots.push(await pair(host, guest, `${outDir}/${name}`));
  };

  // ---- 1-2. Walking and attacking: he fights the wave as he likes --------------------------------------------------
  const seen = new Set(), seenClaw = new Set();
  const gaps = [];
  for (let i = 0; i < 24; i++) {
    const [h, g] = await Promise.all([tiamatOf(host), tiamatOf(guest)]);
    seen.add(g.action); seenClaw.add(g.claw);
    gaps.push(+dist(h.at, g.at).toFixed(2));
    await sleep(500);
  }
  const fight = await tiamatOf(guest);
  out.fight = { gaps, actions: [...seen], claws: [...seenClaw], ops: fight.ops, books: fight.books };
  const sorted = [...gaps].sort((a, b) => a - b);
  check(sorted[Math.floor(sorted.length / 2)] < 2.5, 'while he moves, the guest\'s copy stays where the host has him (median gap, m)', gaps);
  check(fight.ops.played > 5 && fight.ops.refused === 0, 'the host\'s recorded effects and sounds play on the guest, none refused', fight.ops);

  await move([0, -30]);
  await hold(true);
  await sleep(400);
  await watch(0, 18);
  // A howitzer barrage and a leap on the host: their rounds, rings and shakes on the guest.
  const before = (await tiamatOf(guest)).ops.played;
  await host.evaluate(() => {
    const { ctx } = window.__op2; const t = ctx.progression.callInsManager.tiamatIfBuilt;
    const V = t.position.constructor;
    t.triggerHowitzerBarrage(new V(t.position.x + 22, t.position.y, t.position.z + 6), true);
  });
  await sleep(2300);
  await look('tiamat-2-barrage', 15);
  await sleep(2500);
  const barrage = await tiamatOf(guest);
  check(barrage.ops.played > before + 5, 'a howitzer barrage on the host plays on the guest (rounds, flashes, booms)', { before, after: barrage.ops.played });

  // ---- 3. Shield -----------------------------------------------------------------------------------------------------
  await host.evaluate(() => {
    const { ctx } = window.__op2; const t = ctx.progression.callInsManager.tiamatIfBuilt;
    t.triggerShield(true, ctx.player.position.clone());
  });
  let sh = null;
  for (let i = 0; i < 20; i++) { await sleep(100); sh = await tiamatOf(guest); if (sh.flags & (1 << 8)) break; }
  await sleep(500);
  await look('tiamat-3-shield');
  check((sh.flags & (1 << 8)) !== 0, 'his raised tower shield shows on the guest', sh.flags);
  await host.evaluate(() => window.__op2.ctx.progression.callInsManager.tiamatIfBuilt.triggerShield(false));

  // ---- 4. A car thrown at a helicopter -------------------------------------------------------------------------------
  await host.evaluate(() => {
    const { ctx } = window.__op2; const t = ctx.progression.callInsManager.tiamatIfBuilt;
    const V = t.position.constructor;
    const vehicles = ctx.enemies.vehicles;
    const car = vehicles.spawnGround('humvee', { x: t.position.x + Math.cos(t.yaw) * 5, y: t.position.y, z: t.position.z - Math.sin(t.yaw) * 5, route: [], tag: null, crew: [], crewTag: null, holds: false, holdYaw: 0, parked: true });
    // Behind him, high: the players watch his front, and the throw goes away from them.
    const back = new V(t.position.x - Math.sin(t.yaw) * 34, t.position.y + 18, t.position.z - Math.cos(t.yaw) * 34);
    const heli = vehicles.spawnChopper(back, [back.clone()], null);
    window.__carThrow = { heli, car, ok: t.triggerCarThrow(heli, car, true) };
    window.__heliAlive = () => heli.alive;
  });
  let holding = false;
  for (let i = 0; i < 40 && !holding; i++) { await sleep(150); holding = (await tiamatOf(guest)).holding; }
  check(holding, 'the guest\'s copy of the car rides his claw', holding);
  for (let i = 0; i < 30; i++) { if ((await tiamatOf(guest)).claw === 26) break; await sleep(100); }
  out.carHeld = await guest.evaluate(() => {
    const c = window.__op2.ctx.coop.world.tiamat.copy;
    const w = c.holding;
    if (!w) return null;
    let o = w.root, vis = true, inScene = false;
    while (o) { if (!o.visible) vis = false; if (o.isScene) inScene = true; o = o.parent; }
    return { at: w.root.position.toArray().map(v => +v.toFixed(2)), him: c.position.toArray().map(v => +v.toFixed(2)), visible: vis, inScene, carried: w.carried, children: w.root.children.length };
  });
  out.carHeldHost = await host.evaluate(() => {
    const vs = window.__op2.ctx.enemies.vehicles;
    const t = window.__op2.ctx.progression.callInsManager.tiamatIfBuilt;
    const w = vs.wrecks.find(x => x.carried);
    return w ? { at: w.root.position.toArray().map(v => +v.toFixed(2)), him: t.position.toArray().map(v => +v.toFixed(2)) } : null;
  });
  await look('tiamat-4-car-held', 16);
  for (let i = 0; i < 40; i++) { if (!(await tiamatOf(guest)).holding) break; await sleep(60); }
  await sleep(350);
  await look('tiamat-4-car-thrown', 22);
  await sleep(2500);
  out.car = await host.evaluate(() => ({ stats: { ...window.__op2.ctx.progression.callInsManager.tiamatIfBuilt.carThrowStats }, heliAlive: window.__heliAlive() }));
  const afterCar = await tiamatOf(guest);
  out.car.guestHolding = afterCar.holding;
  check(out.car.stats.throws >= 1 && !afterCar.holding, 'he throws it, and the guest\'s copy leaves his claw', out.car);

  // ---- 5. A rocket caught and thrown back ----------------------------------------------------------------------------
  await host.evaluate(() => {
    const { ctx } = window.__op2; const t = ctx.progression.callInsManager.tiamatIfBuilt;
    const V = t.position.constructor;
    t.triggerRocketCatch(new V(t.position.x + 20, t.position.y + 1.5, t.position.z + 20), 'rocketeer', 220, true);
  });
  let caught = null;
  for (let i = 0; i < 20; i++) { await sleep(100); const g = await tiamatOf(guest); if (g.claw === 28 && (g.flags & (1 << 3))) { caught = g; break; } }
  await look('tiamat-5-rocket-catch', 11);
  check(!!caught, 'the guest sees the rocket caught in his claw (pose and held rocket)', caught && { claw: caught.claw, flags: caught.flags });
  await sleep(2500);

  // ---- 6. The guest shoots a weak spot and an armour plate -----------------------------------------------------------
  // His own shield logic is held still while the guest shoots (the wave's enemies would raise it): a host-side fixture.
  await host.evaluate(() => { const t = window.__op2.ctx.progression.callInsManager.tiamatIfBuilt; t.triggerShield(false); t.updateShieldState = () => {}; window.__tScan = t.scanIncomingRockets; t.scanIncomingRockets = () => {}; t.health = t.maxHealth; t.sinceHurt = 0; });
  await sleep(600);
  const guestId = await guest.evaluate(() => window.__op2.ctx.coop.lobby.me.id);
  const shootAt = (page, part, ms) => page.evaluate(async ([part, ms]) => {
    const { ctx, game } = window.__op2;
    const c = ctx.coop.world.tiamat.copy;
    const V = ctx.player.position.constructor;
    const at = c.position;
    // In front of him (his chest furnace faces his yaw), 9 m out.
    const from = new V(at.x + Math.sin(c.yaw) * 9, at.y, at.z + Math.cos(c.yaw) * 9);
    ctx.player.teleport(from, 0);
    ctx.weapons.give?.('smg'); ctx.weapons.switchTo?.('smg');
    const aim = () => {
      const target = part === 'weak' ? c.model.glowWeakspotWorldCenter(0, new V()) : new V(at.x, at.y + 1.1, at.z);
      const d = target.sub(ctx.player.eye);
      ctx.player.yaw = Math.atan2(-d.x, -d.z); ctx.player.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      ctx.weapons.refillMagazines?.();
      if (game.state !== 'playing') game.setState('playing');
    };
    aim();
    await new Promise(r => setTimeout(r, 400));
    ctx.input.simulate('fire', true);
    const until = performance.now() + ms;
    while (performance.now() < until) { aim(); await new Promise(r => setTimeout(r, 50)); }
    ctx.input.simulate('fire', false);
    return { ...c.shots };
  }, [part, ms]);
  const hp0 = (await tiamatOf(host)).hp;
  await face(host, 1.1, 12);
  const firingWeak = shootAt(guest, 'weak', 1400);
  await sleep(1000);
  out.screenshots.push(await pair(host, guest, `${outDir}/tiamat-6-weakspot`));
  out.weakLocal = await firingWeak;
  await sleep(1200);
  const afterWeak = await tiamatOf(host);
  out.weak = { hp0, hp1: afterWeak.hp, applied: afterWeak.books.shotsApplied, refused: afterWeak.books.shotsRefused, byGuest: afterWeak.books.damageBy[guestId] ?? 0, guestSaw: out.weakLocal };
  check(afterWeak.books.shotsApplied.weak > 0 && afterWeak.hp < hp0, 'the guest\'s shots on his chest furnace hurt him on the host', out.weak);
  check((afterWeak.books.damageBy[guestId] ?? 0) > 0, 'the damage is booked to the guest who did it', afterWeak.books.damageBy);
  const armour0 = afterWeak.books.shotsApplied.armour, hpA = afterWeak.hp;
  const firingArmour = shootAt(guest, 'armour', 1200);
  await sleep(900);
  out.screenshots.push(await pair(host, guest, `${outDir}/tiamat-6-armour`));
  out.armourLocal = await firingArmour;
  await sleep(1200);
  const afterArmour = await tiamatOf(host);
  out.armour = { applied: afterArmour.books.shotsApplied, hpBefore: hpA, hpAfter: afterArmour.hp, guestSaw: out.armourLocal };
  check(afterArmour.books.shotsApplied.armour > armour0 && afterArmour.hp >= hpA - 25 && afterArmour.books.shotsApplied.weak === afterWeak.books.shotsApplied.weak, 'shots on his armoured legs bounce off on the host: armour, no damage', out.armour);
  check(Object.keys(afterArmour.books.shotsRefused).length === 0, 'no honest shot of the guest is refused', afterArmour.books.shotsRefused);

  // ---- 6b. The guest fires its own rocket at him: one outcome on every screen (caught, or a hit), never both -------------
  // His rocket scan back on (an enemy's rocket raised his shield during the gun shots above, so it was paused for them).
  await host.evaluate(() => { const t = window.__op2.ctx.progression.callInsManager.tiamatIfBuilt; t.rocketCatchCooldown = 0; if (window.__tScan) t.scanIncomingRockets = window.__tScan; t.triggerShield(false); });
  const rk0 = await Promise.all([tiamatOf(host), tiamatOf(guest)]);
  const fireRocket = () => guest.evaluate(async () => {
    const { ctx, game } = window.__op2;
    const c = ctx.coop.world.tiamat.copy;
    const V = ctx.player.position.constructor;
    const at = c.position;
    ctx.player.teleport(new V(at.x + Math.sin(c.yaw) * 16, at.y, at.z + Math.cos(c.yaw) * 16), 0);
    ctx.weapons.give('rocket'); ctx.weapons.switchTo('rocket');
    await new Promise(r => setTimeout(r, 900));
    const target = new V(at.x, at.y + 2.2, at.z);
    const d = target.sub(ctx.player.eye);
    ctx.player.yaw = Math.atan2(-d.x, -d.z); ctx.player.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    if (game.state !== 'playing') game.setState('playing');
    ctx.weapons.refillMagazines?.();
    ctx.input.simulate('fire', true);
    await new Promise(r => setTimeout(r, 150));
    ctx.input.simulate('fire', false);
  });
  // A rocket that never left (a weapon still coming up) or flew past is fired again, up to three times.
  for (let attempt = 0; attempt < 3; attempt++) {
    await fireRocket();
    await sleep(1500);
    const [h, g] = await Promise.all([tiamatOf(host), tiamatOf(guest)]);
    if (h.books.rocketsCaught > rk0[0].books.rocketsCaught || g.books.rocketsSent > rk0[1].books.rocketsSent || (h.books.damageBy[guestId] ?? 0) > (rk0[0].books.damageBy[guestId] ?? 0)) break;
    out.rocketRetries = attempt + 1;
  }
  await look('tiamat-6-guest-rocket', 12);
  await sleep(1500);
  const [hr, gr] = await Promise.all([tiamatOf(host), tiamatOf(guest)]);
  out.guestRocket = {
    sent: gr.books.rocketsSent - rk0[1].books.rocketsSent, retiredOnGuest: gr.books.rocketsRetired - rk0[1].books.rocketsRetired,
    caught: hr.books.rocketsCaught - rk0[0].books.rocketsCaught, late: hr.books.rocketsLate - rk0[0].books.rocketsLate,
    hitDamage: (hr.books.damageBy[guestId] ?? 0) - (rk0[0].books.damageBy[guestId] ?? 0),
    hostApplied: Object.fromEntries(Object.entries(hr.books.shotsApplied).map(([k, v]) => [k, v - rk0[0].books.shotsApplied[k]])),
    guestSaw: Object.fromEntries(Object.entries(gr.shots).map(([k, v]) => [k, v - rk0[1].shots[k]])), guestShotsSent: gr.books.shotsSent - rk0[1].books.shotsSent, hostCopies: hr.books.rocketCopies - rk0[0].books.rocketCopies, playerCaught: await host.evaluate(() => window.__op2.ctx.progression.callInsManager.tiamatIfBuilt.rocketStats.playerCaught),
  };
  check(out.guestRocket.caught + (out.guestRocket.hitDamage > 0 ? 1 : 0) === 1 && out.guestRocket.sent + out.guestRocket.retiredOnGuest === 1, "the guest's rocket has exactly one outcome on the host (caught or a hit)", out.guestRocket);
  check(out.guestRocket.caught === 0 || out.guestRocket.hitDamage === 0, 'a caught rocket does no damage', out.guestRocket);
  check(out.guestRocket.sent === 1 || out.guestRocket.retiredOnGuest === 1, "the guest's own rocket is handed to the host or retired mid-air, never left to go off as well", out.guestRocket);

  // ---- 7. The guest presses [E] TALK ---------------------------------------------------------------------------------
  const said0 = (await tiamatOf(guest)).books.linesSaid;
  await face(host, 1.1, 11);
  out.talkPrompt = await guest.evaluate(async () => {
    const { ctx } = window.__op2;
    const c = ctx.coop.world.tiamat.copy;
    const V = ctx.player.position.constructor;
    const at = c.position;
    const from = new V(at.x + Math.sin(c.yaw) * 4.5, at.y, at.z + Math.cos(c.yaw) * 4.5);
    ctx.player.teleport(from, 0);
    const d = new V(at.x - from.x, at.y + 2.5 - ctx.player.eye.y, at.z - from.z);
    ctx.player.yaw = Math.atan2(-d.x, -d.z); ctx.player.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    await new Promise(r => setTimeout(r, 500));
    const prompted = c.radio.talk.prompted;
    ctx.input.simulate('interact', true);
    await new Promise(r => setTimeout(r, 120));
    ctx.input.simulate('interact', false);
    return prompted;
  });
  await sleep(1500);
  out.screenshots.push(await pair(host, guest, `${outDir}/tiamat-7-talk`));
  const [hT, gT] = await Promise.all([tiamatOf(host), tiamatOf(guest)]);
  out.talk = { prompt: out.talkPrompt, sent: gT.books.talkSent, hostIn: hT.books.talkIn, answered: hT.books.talkAnswered, refused: hT.books.talkRefused, guestLines: gT.books.linesSaid - said0, flags: gT.flags };
  check(out.talkPrompt === true, 'the [E] TALK prompt shows on the guest beside him', out.talkPrompt);
  check(hT.books.talkAnswered >= 1 && gT.books.linesSaid > said0, 'the host answers the guest, and the answer is said on the guest\'s screen', out.talk);

  // ---- 8. Recall and redeploy ----------------------------------------------------------------------------------------
  await hold(false);
  await host.evaluate(() => window.__op2.ctx.events.emit('badlands:dismiss_tiamat', {}));
  await sleep(1200);
  const gone = await tiamatOf(guest);
  check(!gone.shown, 'recalled: the guest\'s copy is gone', gone);
  await host.evaluate(() => window.__op2.ctx.events.emit('badlands:spawn_tiamat', {}));
  await sleep(2000);
  const [h2, g2] = await Promise.all([tiamatOf(host), tiamatOf(guest)]);
  check(g2.shown && g2.gen === h2.gen && g2.gen === g1.gen + 1, 'redeployed: a new generation on both screens', { host: h2.gen, guest: g2.gen });
  for (let i = 2; i < pages.length; i++) {
    const other = await tiamatOf(pages[i]);
    check(other.shown && other.gen === h2.gen, `guest ${i} draws him too`, other.gen);
  }

  // ---- Bytes ---------------------------------------------------------------------------------------------------------
  out.bytes = await host.evaluate(() => {
    const { ctx } = window.__op2; const m = window.__op2.net.snapshot?.();
    const b = ctx.coop.world.tiamat.books;
    return { seconds: m?.seconds, since: performance.now(), pose: { packets: b.posePackets, bytes: b.poseBytes }, events: m?.events ? Object.fromEntries(Object.entries(m.events).filter(([k]) => k.startsWith('t') && ['tlife', 'tfx', 'tloop', 'tcue', 'tsay', 'ttalk', 'tshot'].includes(k))) : null, books: b };
  });
  writeFileSync(`${outDir}/tiamat-evidence.json`, JSON.stringify(out, null, 2));
  return out;
}
