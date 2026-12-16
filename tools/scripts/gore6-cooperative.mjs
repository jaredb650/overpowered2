// Run through tools/shot.mjs at a private loopback port with --url '/?net=loop'.
// COOP6_CASE=motion|credit|door. COOP6_FILM=1 also saves the guest canvas in outDir.
// Use a scratch output directory. This observes full-speed games, not a stepped replay.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startParty, inMatch, calm, dummy, aimAt, give, teleport, lateGuest, setNet } from './coop-kit.mjs';

export async function before(host) {
  const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
  assert.ok(port > 0 && port !== 5173, 'Choose a private --port');
  const base = 'http://127.0.0.1:' + port + '/';
  await host.context().route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
  await host.context().addInitScript(() => localStorage.setItem('op2.settings.v1', JSON.stringify({ music: 0, quality: 3, autoQuality: false })));
}

const both = (party, fn, arg) => Promise.all([party.host, party.guest].map(page => page.evaluate(fn, arg)));
const waitFor = (page, uid) => page.waitForFunction(uid => window.__op2.ctx.enemies.alive.some(e => e.uid === uid), uid);
const save = (dir, name, data) => writeFileSync(join(dir, name + '.json'), JSON.stringify(data, null, 2));

async function observe() {
  const { ctx } = window.__op2, { player, render, enemies, coop, gore } = ctx;
  const { skinImpactWorld } = await import('/src/gore/surface.ts');
  player.modifiers.invulnerable = true;
  render.dynamicResolution.enabled = false;
  render.setQuality(3);
  const events = [];
  const log = (kind, data) => events.push({ kind, frame: ctx.time.frame, t: ctx.time.elapsed, ...data });
  for (const kind of ['enemy:hit', 'enemy:killed', 'enemy:severed', 'weapon:fired', 'coop:kill']) {
    ctx.events.on(kind, ({ enemy, damage, result, weapon, by }) => log(kind, {
      uid: enemy?.uid, hp: enemy?.health, by, source: damage?.source ?? weapon, region: damage?.region, claim: damage?.claim,
      dealt: result?.dealt, killed: result?.killed, killSoon: result?.killSoon,
    }));
  }
  for (const kind of ['wound', 'sever', 'blowOut', 'knockdown', 'ragdoll', 'collapse', 'rouse', 'dropStanding']) {
    const original = gore[kind];
    gore[kind] = function (c, ...args) {
      const d = kind === 'sever' ? args[1] : args[0], p = d?.surface, target = player.eye.clone();
      const anchored = p?.part === -1 && skinImpactWorld(c.mesh, c.bones[d.bone], d.bone, p.point, target);
      log(kind, { uid: enemies.alive.find(e => e.char === c)?.uid, region: d?.region, cut: kind === 'sever' ? args[0] : undefined, roll: d?.roll, source: d?.source,
        sites: c.book?.cells.map(cell => cell.hits), missing: [...c.severed], spot: p?.point.toArray(),
        poseMm: anchored ? 1000 * target.distanceTo(d.point) : undefined });
      return original.call(this, c, ...args);
    };
  }
  const state = () => ({
    host: coop.hosting, slot: coop.lobby.me.slot, seats: coop.lobby.players.length, events, hits: { ...coop.world.hitsSeen },
    accepted: coop.world.claimBooks.accepted, refused: coop.world.claimBooks.refusedTotal, glError: render.renderer.getContext().getError(),
  });
  window.coop6 = { log, events, state };
}

// Only the guest's actual rendered canvas, so no test UI, desktop, HUD or second camera.
async function film(guest, dir) {
  if (process.env.COOP6_FILM !== '1') return async () => undefined;
  const path = join(dir, 'frames');
  mkdirSync(path);
  await guest.evaluate(() => {
    const { game, ctx } = window.__op2, canvas = ctx.render.renderer.domElement;
    const frame = game.frame.bind(game), frames = [], stamps = [];
    let next = 0;
    game.frame = draw => {
      frame(draw);
      const t = performance.now();
      if (!draw || t + 5 < next) return;
      next = Math.max(next + 1000 / 30, t + 25);
      stamps.push({ t, frame: ctx.time.frame });
      frames.push(new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.96)));
    };
    window.coop6.stop = () => { game.frame = frame; return stamps; };
    window.coop6.frame = i => frames[i].then(blob => new Promise(resolve => {
      const r = new FileReader();
      r.onload = () => resolve(r.result.split(',')[1]);
      r.readAsDataURL(blob);
    }));
  });
  return async () => {
    const stamps = await guest.evaluate(() => window.coop6.stop());
    save(dir, 'stamps', stamps);
    for (let i = 0; i < stamps.length; i++) {
      const data = await guest.evaluate(n => window.coop6.frame(n), i);
      writeFileSync(join(path, i + '.jpg'), Buffer.from(data, 'base64'));
    }
    return { pictures: stamps.length, seconds: (stamps.at(-1).t - stamps[0].t) / 1000 };
  };
}

function trace(uid) {
  const { game, ctx } = window.__op2, { player, enemies, gore, render } = ctx;
  const e = enemies.alive.find(e => e.uid === uid), c = e.char, V = player.eye.constructor;
  const rows = [], frame = game.frame.bind(game), pose = new V(), q = c.root.quaternion.clone();
  const slim = n => Math.round(n * 10000) / 10000;
  ctx.camera.setBaseFov(40);
  game.frame = draw => {
    frame(draw);
    const rag = gore.owned.get(c)?.rag, reflex = rag?.muscle?.reflex, wet = gore.blood.contacts;
    const pos = c.bones[2].getWorldPosition(pose).toArray().map(slim), rot = c.bones[2].getWorldQuaternion(q).toArray().map(slim);
    const bulk = c.book?.bulk?.active.map(({ region, u }) => {
      let mm = 0;
      for (let i = 0; i < u.length; i += 4) mm = Math.max(mm, 1000 * Math.hypot(u[i], u[i + 1], u[i + 2]));
      return [region, slim(mm)];
    });
    rows.push({ frame: ctx.time.frame, t: slim(ctx.time.elapsed), pos, rot, hp: e.health, down: e.downed, led: gore.downed(c)?.led,
      active: rag?.active, phase: reflex?.phase, roll: reflex?.rollLeft, turn: reflex?.rollIn, drop: c.anim.footing?.drop,
      sites: c.book?.cells.map(cell => cell.hits) ?? [], bulk: bulk ?? [], pickups: wet?.pickups, deposits: wet?.deposits, exchanges: wet?.exchanges,
      slides: wet?.slides, marks: render.decals.live('blood') });
    // Follow from the player's eye. The camera and viewmodel keep their ordinary gameplay transforms.
    const d = pose.sub(player.eye), k = 1 - Math.exp(-ctx.time.realDt * 12);
    d.y -= 0.04;
    const yaw = Math.atan2(-d.x, -d.z) - player.yaw;
    player.yaw += Math.atan2(Math.sin(yaw), Math.cos(yaw)) * k;
    player.pitch += (Math.atan2(d.y, Math.hypot(d.x, d.z)) - player.pitch) * k;
  };
  const walk = (x = 0) => { e.mode = 'point'; e.pace = 1.2 / e.def.speed; e.moveTarget.copy(e.position).add(new V(x, 0, 5)); };
  const fall = () => {
    // Exercise a full down move and its first DOWNED snapshot in the same tick.
    const previous = game.frame;
    game.frame = draw => {
      if (performance.now() >= ctx.coop.world.enemies.ticks.next) {
        game.frame = previous;
        e.mode = 'hold';
        enemies.model.drop(e, 0.86, 2, 1.3);
      }
      previous(draw);
    };
  };
  const strike = (region, damage, force) => {
    const b = c.rig.bones.findIndex(b => b.region === region), target = c.bones[b].getWorldPosition(new V());
    if (region === 'legL') target.lerp(c.bones[b + 1].getWorldPosition(new V()), 0.5);
    const origin = player.eye.clone(), dir = target.sub(origin).normalize();
    const hit = enemies.raycast(origin, dir, 35, true);
    if (hit?.enemy?.uid !== uid) throw Error('Missed the test actor');
    window.coop6.log('ray', { uid, region: hit.region, part: hit.surface?.part });
    ctx.combat.fireRay(origin, dir, { source: 'rivet', type: 'bullet', damage, force, maxDistance: 35 });
  };
  Object.assign(window.coop6, { walk, fall, strike, rows, read: () => ({ ...window.coop6.state(), rows }) });
}

async function motion(party, out, dir) {
  const { host, guest, sleep } = party;
  await teleport(host, [1.3, 0.1, 12]);
  await teleport(guest, [7.05, 0.1, 12]);
  await Promise.all(party.pages.map(page => give(page, 'rivet')));
  const uid = await dummy(host, [4.5, 0, 7.5], 'trooper');
  await host.evaluate(uid => {
    const e = window.__op2.ctx.enemies.alive.find(e => e.uid === uid);
    e.health = e.maxHealth = 110;
  }, uid);
  await waitFor(guest, uid);
  await Promise.all(party.pages.map(page => aimAt(page, uid)));
  await both(party, trace, uid);
  await sleep(850);
  const stop = await film(guest, dir);
  await host.evaluate(() => window.coop6.walk());
  await sleep(460);
  await host.evaluate(() => window.coop6.strike('legL', 15, 7));
  await sleep(385);
  await guest.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
  await sleep(80);
  await guest.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
  await sleep(610);
  await host.evaluate(() => window.coop6.fall());
  await host.waitForFunction(() => window.coop6.rows.at(-1).phase === 'lying', null, { timeout: 6000 });
  await sleep(240);
  await host.evaluate(() => window.coop6.strike('chest', 7, 4));
  await Promise.all(party.pages.map(page => page.waitForFunction(() => {
    const r = window.coop6.rows.at(-1);
    return !r.down && r.pos[1] > 1.08;
  }, null, { timeout: 9000 })));
  await host.waitForFunction(uid => {
    const e = window.__op2.ctx.enemies.alive.find(e => e.uid === uid);
    return !e.downed && e.rising <= 0 && e.stagger <= 0;
  }, uid, { timeout: 7000 });
  await host.evaluate(() => window.coop6.walk(1.3));
  await sleep(990);
  await host.evaluate(() => window.coop6.strike('chest', 180, 17));
  await Promise.all(party.pages.map(page => page.waitForFunction(() => {
    const r = window.coop6.rows.at(-1);
    return r.hp <= 0 && r.active === false;
  }, null, { timeout: 12000 })));
  await sleep(350);
  out.players = await both(party, () => window.coop6.read());
  out.film = await stop();
  for (const p of out.players) {
    const { rows, events } = p, peak = field => Math.max(...rows.map(r => r[field] ?? 0));
    const wounds = events.filter(e => e.kind === 'wound');
    const rolling = rows.filter(r => r.down && r.turn > 0 && r.phase === 'lying');
    const recovering = rows.find(r => r.frame > rolling.at(-1)?.frame && r.led && r.pos[1] > 1.08 && r.hp > 0);
    const settled = rows.at(-1);
    const before = rows.findLast(r => r.hp > 0);
    const travel = recovering ? Math.hypot(before.pos[0] - recovering.pos[0], before.pos[2] - recovering.pos[2]) : 0;
    p.summary = { host: p.host, hp: before.hp, frames: rows.length, maxRoll: peak('roll'), rolling: rolling.length,
      getUp: recovering?.frame, travel, peakDrop: peak('drop'), peaks: Object.fromEntries([...new Set(rows.flatMap(r => r.bulk.map(([key]) => key)))]
        .map(key => [key, Math.max(...rows.map(r => r.bulk.find(([k]) => k === key)?.[1] ?? 0))])),
      deposits: settled.deposits, wetExchanges: settled.exchanges, sites: settled.sites, finalMove: Math.hypot(...settled.pos.map((x, i) => x - rows.at(-6).pos[i])) };
    console.error(JSON.stringify(p.summary));
    assert.equal(wounds.length, 4);
    for (const cut of events.filter(e => e.kind === 'sever')) {
      assert.ok(events.slice(0, events.indexOf(cut)).some(e => e.kind === 'wound' && e.frame === cut.frame));
    }
    assert.ok(rolling.length > 3 && travel > 0.12 && peak('drop') > 0 && settled.deposits > 0);
    assert.ok(rolling.every(r => r.sites.length >= 2) && settled.sites.length >= 3 && !settled.active);
    assert.equal(events.filter(e => e.kind === 'enemy:hit').length, p.host ? 4 : 1);
    assert.equal(events.filter(e => e.kind === 'enemy:killed').length, p.host ? 1 : 0);
    assert.deepEqual(events.filter(e => e.kind === 'coop:kill').map(e => e.by), [0]);
    assert.equal(p.refused, 0);
    if (!p.host) {
      assert.equal(events.filter(e => e.kind === 'weapon:fired').length, 1);
      assert.ok(wounds.at(-1).poseMm < 0.01);
      assert.deepEqual([p.hits.predicted, p.hits.acks, p.hits.kills, p.hits.wrongTold], [1, 1, 1, 0]);
    }
  }
}

export default async function run(host, { outDir, sleep }) {
  const scene = process.env.COOP6_CASE ?? 'motion';
  const out = { scene, transport: 'loop', errors: [], pass: false };
  let party;
  try {
    await host.waitForFunction(() => !!window.__op2?.ctx.render, null, { timeout: 120000 });
    await host.waitForLoadState('networkidle', { timeout: 30000 });
    party = await startParty(host, {
      transport: 'loop', players: 2, look: true, out, progress: message => console.error(message), sleep,
      mode: scene === 'door' ? 'outpost' : 'crucible', map: scene === 'credit' ? undefined : 'office',
    });
    await inMatch(party.pages, party.mode.contract);
    await host.evaluate(() => { window.__op2.ctx.waves.update = () => {}; });
    await calm(host);
    await both(party, observe);
    if (scene === 'motion') await motion(party, out, outDir);
    else if (scene === 'credit') await credit(party, out, outDir);
    else if (scene === 'door') await door(party, out, outDir);
    else throw Error('Unknown scene');
    assert.deepEqual(out.players.map(p => [p.host, p.slot, p.glError]), [[true, 0, 0], [false, 1, 0]]);
    assert.deepEqual(out.errors, []);
    out.pass = true;
    return { scene, pass: true, film: out.film, summaries: out.players.map(p => p.summary) };
  } catch (error) {
    out.failure = String(error);
    console.error(error.stack);
    if (party && !out.players) out.players = await both(party, () => window.coop6?.read?.() ?? window.coop6?.state());
    throw error;
  } finally {
    const { console: _console, ...facts } = out;
    save(outDir, scene, facts);
    for (const page of party?.guests ?? []) await page.close().catch(() => {});
  }
}

// Two equal local reservoirs, one host-operated door. The guest receives only
// the normal door state. The crossing, pickups and trails are its own.
async function door(party, out, dir) {
  const { host, guest, sleep } = party;
  out.gates = await both(party, async () => {
    const { ctx, game } = window.__op2, { player, gore, render, enemies, world } = ctx;
    const { DevFlags } = await import('/src/core/devflags.ts');
    const doors = world.objects.doors, d = doors.doors[0], c = d.center.clone();
    c.y -= 1.25;
    const to = (x, y, z) => {
      const p = c.clone().addScaledVector(d.across, x).addScaledVector(d.normal, z);
      p.y += y;
      return p;
    };
    const at = ctx.coop.hosting ? to(-0.1, 0.05, -1.6) : to(-d.width * 0.11, 0.05, 2.1);
    const dir = to(-d.width * 0.23, 0.25, 0.42).sub(at);
    player.teleport(at, Math.atan2(-dir.x, -dir.z));
    player.pitch = Math.atan2(dir.y - 1.6, Math.hypot(dir.x, dir.z));
    ctx.camera.setBaseFov(55);
    const place = () => {
      gore.blood.pool(to(-0.34 * d.width, 0.02, 0.24), 0.66, 0.22);
      gore.blood.pool(to(0.18 * d.width, 0.02, 0.3), 0.65, 0.22);
    };
    const open = () => doors.hostRequest(d.id, 0, d.center, to(0, 0.1, -1.3), 1, 'use');
    const rows = [], frame = game.frame.bind(game);
    game.frame = draw => {
      frame(draw);
      rows.push({ frame: ctx.time.frame, t: ctx.time.elapsed, swing: d.swing, target: d.target, marks: render.decals.live('mark'),
        blood: render.decals.live('blood'), ...gore.blood.contacts?.motion?.stats });
    };
    Object.assign(window.coop6, { place, open, read: () => ({ ...window.coop6.state(), rows, summary: rows.at(-1) }) });
    return { feature: DevFlags.executions, hands: !!ctx.viewmodel.execHands, allowed: enemies.outpost?.executions.allowed() };
  });
  await sleep(600);
  await both(party, () => window.coop6.place());
  await sleep(450);
  const stop = await film(guest, dir);
  await sleep(450);
  await host.evaluate(() => window.coop6.open());
  await sleep(1300);
  out.players = await both(party, () => window.coop6.read());
  out.film = await stop();
  for (const gates of out.gates) assert.deepEqual(gates, { feature: true, hands: true, allowed: false });
  for (const { rows, summary } of out.players) {
    assert.ok(rows.some(r => !r.target && r.blood >= 2 && !r.presses));
    assert.ok(rows.some(r => r.swing > 0 && r.swing < 1));
    assert.ok(summary.swing === 1 && summary.lifts === 2 && summary.presses > 0 && summary.panels > 0);
  }
}

// The host and guest fire before either can see the other's round. Then a cut
// on a separate, stable-health actor must survive sparse snapshots and late join.
async function credit(party, out, dir) {
  const { host, guest, sleep } = party;
  await teleport(host, [0, 0.1, 55]);
  await teleport(guest, [1.75, 0.1, 54]);
  await Promise.all(party.pages.map(page => give(page, 'gimlet')));
  const uid = await dummy(host, [0.5, 0, 50.5], 'trooper');
  await host.evaluate(uid => { window.__op2.ctx.enemies.alive.find(e => e.uid === uid).health = 27; }, uid);
  await guest.waitForFunction(uid => window.__op2.ctx.enemies.alive.some(e => e.uid === uid && e.health === 27), uid);
  await Promise.all(party.pages.map(page => aimAt(page, uid)));
  await Promise.all(party.pages.map(page => setNet(page, { lag: 115 })));
  await sleep(1000);
  await both(party, uid => {
    const { ctx } = window.__op2, e = ctx.enemies.alive.find(e => e.uid === uid);
    const origin = ctx.player.eye.clone(), dir = e.char.bones[2].localToWorld(origin.clone().set(0.02, 0.05, 0.06)).sub(origin).normalize();
    const hit = ctx.enemies.raycast(origin, dir, 15, true);
    window.coop6.log('ray', { uid: hit?.enemy?.uid, region: hit?.region, part: hit?.surface?.part });
    ctx.combat.fireRay(origin, dir, { source: 'gimlet', type: 'bullet', damage: 24, force: 8, maxDistance: 15 });
  }, uid);
  await guest.waitForFunction(() => window.__op2.ctx.coop.world.hitsSeen.acks > 0, null, { timeout: 5000 });
  out.overlap = await both(party, () => window.coop6.state());
  for (const p of out.overlap) {
    const by = p.events.filter(e => e.kind === 'coop:kill').map(e => e.by);
    assert.deepEqual(by, [1]);
    assert.equal(p.events.filter(e => e.kind === 'enemy:killed').length, 1);
    assert.equal(p.events.filter(e => e.kind === 'enemy:hit').length, p.host ? 2 : 1);
    assert.equal(p.events.filter(e => e.kind === 'wound').length, 2);
    assert.equal(p.refused, 0);
    if (!p.host) assert.deepEqual([p.hits.predicted, p.hits.acks, p.hits.lateKills, p.hits.wrongTold], [1, 1, 1, 0]);
  }
  await Promise.all(party.pages.map(page => setNet(page, 'off')));
  const hand = await dummy(host, [-1.5, 0, 50.5], 'trooper');
  await host.evaluate(uid => {
    const e = window.__op2.ctx.enemies.alive.find(e => e.uid === uid);
    e.health = e.maxHealth = 400;
    e.limbHp.set('handR', 1);
  }, hand);
  await waitFor(guest, hand);
  await Promise.all(party.pages.map(page => aimAt(page, hand)));
  await sleep(600);
  await host.evaluate(cutHand, hand);
  await sleep(1600);
  const read = uid => {
    const { ctx } = window.__op2, e = ctx.enemies.alive.find(e => e.uid === uid);
    return { hp: e?.health, missing: e ? [...e.char.severed] : [], uid, t: ctx.time.elapsed, slot: ctx.coop.lobby.me.slot };
  };
  out.prior = await both(party, read, hand);
  const late = await lateGuest(party, 'FRESH');
  await inMatch([late], party.mode.contract);
  await waitFor(late, hand);
  await teleport(late, [-1.5, 0.1, 53.5]);
  await aimAt(late, hand);
  out.late = [];
  for (let i = 0; i < 30; i++) {
    out.late.push(await late.evaluate(read, hand));
    await sleep(100);
  }
  await late.screenshot({ path: join(dir, 'fresh.png') });
  out.players = await both(party, () => window.coop6.state());
  for (const p of out.players) {
    const contact = p.events.filter(e => e.uid === hand && ['wound', 'sever'].includes(e.kind));
    assert.deepEqual(contact.map(e => e.kind), ['wound', 'sever']);
    assert.ok(contact[1].sites.length > 0 && contact[1].frame === contact[0].frame);
    assert.equal(p.events.filter(e => e.kind === 'enemy:severed').length, p.host ? 1 : 0);
    assert.equal(p.seats, 3);
    p.summary = { host: p.host, seats: p.seats, sitesAtSeparation: contact[1].sites.length, ackMs: p.hits.ackMs };
  }
  assert.ok(out.late.every(s => s.hp === out.prior[0].hp && s.slot === 2));
  for (const sample of [...out.prior, ...out.late.slice(-5)]) {
    assert.deepEqual(sample.missing, ['handR']);
    assert.equal(sample.hp, 319);
  }
}

async function cutHand(uid) {
  const { ctx } = window.__op2, e = ctx.enemies.alive.find(e => e.uid === uid), c = e.char;
  const { raySkin } = await import('/src/gore/surface.ts');
  const { nextCapsuleHit } = await import('/src/gore/raycast.ts');
  const V = ctx.player.eye.constructor, b = c.rig.bones.findIndex(b => b.region === 'handR');
  const target = c.bones[b].localToWorld(new V(...c.rig.bones[b].hit.to).multiplyScalar(0.6)), hit = nextCapsuleHit();
  for (const xyz of [[-1,0,0], [0,1,0], [0,-1,0], [0,0,-1], [0,0,1], [1,0,0]]) {
    const dir = new V(...xyz), start = target.clone().addScaledVector(dir, -0.09);
    if (!raySkin(c.mesh, c.rig, null, start, dir, 0.25, hit) || hit.bone !== b || hit.surface?.part !== -1) continue;
    ctx.enemies.applyDamage(e, { source: 'ultramag', type: 'bullet', amount: 135, force: 40, bone: b,
      region: 'handR', point: hit.point.clone(), dir, severMult: 2, surface: hit.surface });
    e.bleed = 0; // Keep HP unchanged so only periodic full records follow the initial burst.
    return;
  }
  throw Error('No precise surface on the hand');
}
