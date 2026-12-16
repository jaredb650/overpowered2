// Local loopback Office. The guest brings the only fitted light. The host
// observes it through the player camera before and after one game fire press.
// SYNC_OFF=1 repeats the check with the feature disabled. SYNC_SAVE=1 saves frames.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startParty, inMatch, calm, dummy, give, teleport } from './coop-kit.mjs';
import { before as local } from './gore6-cooperative.mjs';

export async function before(page) {
  await local(page);
  // The kit reloads the game when it creates the lobby.
  if (process.env.SYNC_OFF) await page.context().addInitScript(() => {
    const url = new URL(location.href);
    if (url.protocol !== 'http:') return;
    url.searchParams.set('sync6', '0');
    history.replaceState(history.state, '', url);
  });
}

function observe(uid) {
  const { ctx } = window.__op2, { render, camera, weapons, player, enemies, coop } = ctx;
  render.dynamicResolution.enabled = false;
  render.setQuality(3);
  camera.setBaseFov(40);
  player.modifiers.invulnerable = true;
  weapons.grantMod('smgLight');
  weapons.fitMod('smgLight', !coop.hosting);
  const c = enemies.alive.find(e => e.uid === uid).char;
  const centre = () => c.bones[2].localToWorld(player.eye.clone().set(0.01, 0.03, 0.05));
  const aim = (offset = 0) => {
    const d = centre().sub(player.eye);
    player.yaw = Math.atan2(-d.x, -d.z) + offset;
    player.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
  };
  const probe = window.teamLight = { centre, aim, hits: 0, frame: null };
  const add = c.book.add.bind(c.book);
  c.book.add = (w, surface, bone, ...args) => {
    add(w, surface, bone, ...args);
    if (probe.mark || bone < 0 || !surface) return;
    probe.mark = { bone, kind: w.kind, local: player.eye.clone().set(w.cx, w.cy, w.cz).sub(c.a.bindPositions[bone]).toArray() };
  };
  ctx.events.on('weapon:fired', () => ctx.input.simulate('fire', false));
  ctx.events.on('enemy:hit', ({ enemy }) => {
    if (enemy.uid === uid) { probe.hits++; probe.frame = ctx.time.frame; }
  });
}

// Hide one idle, zero-intensity slot to compile the five-spot control on the
// exact same pose. Repeat the six-spot draw afterwards to check render drift.
function compare({ uid, name, save }) {
  const { ctx } = window.__op2, { render: r, enemies, player, time } = ctx;
  const e = enemies.alive.find(e => e.uid === uid), { mark, frame, centre, hits } = window.teamLight;
  const spots = r.scene.children.filter(l => l.isSpotLight && l.visible);
  const lamp = spots.find(l => l.name.startsWith('coop-torch') && l.intensity > 0);
  const spare = spots.find(l => l.name.startsWith('coop-torch') && l.intensity === 0);
  if (!lamp || !spare || spots.length !== 6 || r.scene.children.filter(l => l.isSpotLight && l.intensity > 0).length !== 1)
    throw Error('Expected a single teammate lamp and five idle spots');
  const point = mark ? player.eye.clone().fromArray(mark.local).applyMatrix4(e.char.bones[mark.bone].matrixWorld) : centre();
  const { width, height } = r.renderer.domElement, gl = r.renderer.getContext();
  const projected = point.clone().project(r.camera);
  const x = Math.round((1 + projected.x) * width / 2), y = Math.round((1 - projected.y) * height / 2);
  const radius = Math.round(height / 15), size = 2 * radius;
  const pixels = new Uint8Array(4 * size * size);
  const measure = capture => {
    r.render();
    gl.readPixels(x - radius, height - y - radius, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let count = 0, white = 0, red = 0;
    for (let i = 0; i < size * size; i++) {
      if (Math.hypot(i % size - radius + 0.5, Math.floor(i / size) - radius + 0.5) > radius) continue;
      const R = pixels[4 * i], G = pixels[4 * i + 1], B = pixels[4 * i + 2];
      count++;
      if (Math.min(R, G, B) >= 230) white++;
      if (R >= 45 && R > 1.45 * G && R > 1.25 * B) red++;
    }
    return { white, red, count, calls: r.drawCalls(), triangles: r.lastTriangles, gl: gl.getError(),
      png: capture ? r.renderer.domElement.toDataURL('image/png').split(',')[1] : undefined };
  };
  const { dt, realDt } = time;
  try {
    time.dt = time.realDt = 0;
    const current = measure(save);
    spare.visible = false;
    const control = measure(save);
    spare.visible = true;
    const repeated = measure(false);
    return { name, current, control, repeated, width, height, x, y, radius, mark, hits, frame: time.frame, hitFrame: frame, hp: e.health,
      intensity: lamp.intensity, range: point.distanceTo(lamp.position), eye: player.eye.distanceTo(lamp.position),
      angle: lamp.target.position.clone().sub(lamp.position).angleTo(point.clone().sub(lamp.position)), cone: lamp.angle };
  } finally {
    spare.visible = true;
    time.dt = dt;
    time.realDt = realDt;
  }
}

export default async function run(host, { outDir, sleep }) {
  const out = { errors: [], samples: [], pass: false };
  let party;
  try {
    await host.waitForFunction(() => !!window.__op2?.ctx.render, null, { timeout: 120000 });
    await host.waitForLoadState('networkidle', { timeout: 30000 });
    party = await startParty(host, { transport: 'loop', players: 2, look: true, out, sleep, progress: console.error, mode: 'crucible', map: 'office' });
    await inMatch(party.pages, party.mode.contract);
    await host.evaluate(() => { window.__op2.ctx.waves.update = () => {}; });
    await calm(host);
    const { guest, pages } = party;
    await teleport(host, [3.9, 0.1, 12]);
    await teleport(guest, [5.0, 0.1, 10.2]);
    await Promise.all(pages.map(page => give(page, 'smg')));
    const uid = await dummy(host, [4.5, 0, 7.5], 'trooper');
    await guest.waitForFunction(uid => window.__op2.ctx.enemies.alive.some(e => e.uid === uid), uid);
    await Promise.all(pages.map(page => page.evaluate(observe, uid)));
    out.sync = await host.evaluate(async () => (await import('/src/core/gore6.ts')).Gore6.sync);
    assert.equal(out.sync, !process.env.SYNC_OFF);
    const sample = async name => {
      const s = await host.evaluate(compare, { uid, name, save: !!process.env.SYNC_SAVE });
      for (const view of ['current', 'control']) {
        if (s[view].png) writeFileSync(join(outDir, name + '-' + view + '.png'), Buffer.from(s[view].png, 'base64'));
        delete s[view].png;
      }
      out.samples.push(s);
      console.error(name, JSON.stringify({ eye: s.eye, range: s.range, angle: s.angle, control: s.control, current: s.current, repeated: s.repeated }));
    };
    await sleep(1100);
    await Promise.all(pages.map(page => page.evaluate(() => window.teamLight.aim())));
    await sleep(500);
    await sample('before');
    await host.evaluate(() => { window.teamLight.aim(); window.__op2.ctx.input.simulate('fire', true); });
    await host.waitForFunction(() => window.teamLight.hits > 0 && window.teamLight.mark, null, { timeout: 4000 });
    await sleep(220);
    await sample('hit');
    for (const [name, x, z, offset] of [['left', 3.7, 10.5], ['right', 5.35, 10.3], ['away', 5.35, 10.3, -1.35],
      ['distant', 8.0, 13.2], ['beside', 4.7, 12.15]]) {
      await teleport(guest, [x, 0.1, z]);
      await sleep(300);
      await guest.evaluate(offset => window.teamLight.aim(offset), offset);
      await sleep(400);
      await sample(name);
    }
    out.players = await Promise.all(pages.map(page => page.evaluate(uid => {
      const { ctx } = window.__op2;
      return { host: ctx.coop.hosting, hp: ctx.enemies.alive.find(e => e.uid === uid).health, mark: window.teamLight.mark,
        gl: ctx.render.renderer.getContext().getError() };
    }, uid)));
    const [before, hit, left, right, away, distant, beside] = out.samples;
    assert.ok(before.eye > 2 && before.range < 3 && before.control.white > before.control.count * 0.1);
    assert.ok(away.angle > away.cone && distant.range > 5 && beside.eye < 1.5);
    assert.ok(out.players.every(p => p.hp === hit.hp && p.gl === 0 && p.mark?.bone === hit.mark.bone));
    for (const s of out.samples) {
      const { current, control, repeated } = s;
      assert.equal(s.hits, s === before ? 0 : 1);
      assert.ok([current, control, repeated].every(r => r.gl === 0 && r.calls === current.calls && r.triangles === current.triangles));
      // A few pixels cross 230 even when the same shader draws twice.
      const tolerance = current.count * 0.002;
      assert.ok(Math.abs(current.white - repeated.white) <= tolerance, 'Redraw drift at ' + s.name);
      if (!out.sync || [away, distant, beside].includes(s))
        assert.ok(Math.abs(current.white - control.white) <= tolerance, 'Control drift at ' + s.name);
    }
    const close = [before, hit, left, right], white = view => close.reduce((n, s) => n + s[view].white, 0);
    if (out.sync) assert.ok(white('current') < 0.5 * white('control'));
    assert.deepEqual(out.errors, []);
    out.pass = true;
    return { pass: true, sync: out.sync, control: white('control'), current: white('current') };
  } finally {
    const { console: logs, ...facts } = out;
    writeFileSync(join(outDir, 'sync.json'), JSON.stringify(facts, null, 2));
    for (const page of party?.guests ?? []) await page.close().catch(() => {});
  }
}
