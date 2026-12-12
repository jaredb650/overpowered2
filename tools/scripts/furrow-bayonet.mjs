// The Furrow's bayonet on the Test Range (docs/proposals/furrow-rifle.md, views M7 to M10 and finish line "Piece 3"): the real
// stab and the real charge on a real Trooper, with the game's own player, physics and gore. One script, two uses:
//
// - **A sheet's trigger.** It selects the stance, winds up, and releases fire as it returns, so the sheet's frames are the blow:
//     node tools/sheet.mjs --port <yours> --url "/?map=range" --script tools/scripts/furrow-bayonet.mjs --frames 150 \
//       --every 16 --pick 12 --dpr 2 --w 1440 --h 900 --video tools/out/furrow/bayonet/m8-charge.mp4 \
//       --out tools/out/furrow/bayonet/m8-charge.png          (FB_DO=charge)
// - **The probe.** With FB_PROBE=1 it then watches every frame for 2.6 s and returns the numbers of the finish line:
//     FB_DO=charge FB_PROBE=1 node tools/shot.mjs --port <yours> --url "/?map=range" --script tools/scripts/furrow-bayonet.mjs \
//       --wait 500 --timeout 200 --out tools/out/furrow/bayonet/probe-charge.png
//
// FB_DO: `stab` (M7, a Trooper 1 m off the blade, a tap), `charge` (M8, a 6 m run-up then the lunge at a Trooper 6 m off,
// carried and thrown off), `pin` (M9, the same with a wall 1 m behind him), `miss` (M10, the lunge into open ground: the free
// distance), `brute` (the charge into a Brute: 600 taken, not carried). FB_LONG=1 fits the long barrel too.
//
// FB_DO=guest is the co-op proof (two pages, loopback, Endless Humans): a **guest's** charge kills a Trooper on the host, and
// takes a plated Warden's health down on the host by what the host's own charge takes off the same Warden (within 5 %):
//     FB_DO=guest node tools/shot.mjs --port <yours> --script tools/scripts/furrow-bayonet.mjs --wait 500 --timeout 400 \
//       --out tools/out/furrow/bayonet/coop-guest.png

import { ahead, calm, dummy, live, startParty } from './coop-kit.mjs';

const DO = process.env.FB_DO ?? 'charge';
const PROBE = process.env.FB_PROBE === '1';
const LONG = process.env.FB_LONG === '1';

/** Where each scene stands: the player's feet, facing -Z (yaw 0), and the man's distance ahead (centre). */
const SCENES = {
  // Where the stab's point reaches with the crosshair on his chest (the real rifle's point is 1.6 to 1.7 m ahead of the eye).
  stab: { at: [0, 0, 14], man: 1.6, id: 'trooper' },
  charge: { at: [0, 0, 18], man: 12.4, id: 'trooper' },
  // The range's wall run lies along X at z = 0 from x = -14 to -6: the man stands with his back 1 m off its face.
  pin: { at: [-10, 0, 13.6], man: null, id: 'trooper' },
  miss: { at: [2.5, 0, 18], man: null, id: null },
  brute: { at: [0, 0, 18], man: 12.4, id: 'brute' },
};

export async function setup(page, h, kind = DO) {
  for (let i = 0; i < 400; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing').catch(() => false)) break;
    await h.sleep(250);
  }
  const scene = SCENES[kind];
  if (!scene) throw new Error(`FB_DO=${kind}: not one of ${Object.keys(SCENES).join(', ')}`);
  return page.evaluate(({ scene, kind, long }) => {
    const { ctx } = window.__op2;
    const lab = window.__lab;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    Object.assign(lab.settings, { spawn: 'trooper', ai: 'off', arsenal: false, overlay: false });
    lab.changed();
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    const V = p.position.constructor;
    p.teleport(new V(scene.at[0], scene.at[1] + 0.1, scene.at[2]), 0);
    p.yaw = 0;
    p.pitch = -0.04;
    let manAt = null;
    let wallZ = null;
    if (kind === 'pin') {
      // The wall's face toward the player, found by a ray down the lane at chest height.
      const hit = ctx.physics.raycast(new V(scene.at[0], 1.2, scene.at[2]), new V(0, 0, -1), 30, 1);
      wallZ = hit ? hit.point.z : 0.3;
      manAt = [scene.at[0], 0, wallZ + 1.0];
    } else if (scene.man !== null) manAt = [scene.at[0], 0, scene.at[2] - scene.man];
    let man = null;
    if (manAt) {
      man = lab.spawner.place(scene.id, new V(manAt[0], 0, manAt[2]), 'off');
      if (man) man.yaw = 0;
    }
    ctx.weapons.give('furrow');
    for (const m of ['furrowBayonet', ...(long ? ['furrowLong'] : [])]) {
      ctx.weapons.grantMod(m);
      ctx.weapons.fitMod(m, true);
    }
    ctx.weapons.switchTo('furrow');
    window.__fb = { man, manAt, wallZ, samples: [], radius: man?.def?.radius ?? 0.4, health: man?.health ?? 0 };
    // The crosshair on his chest, as a player aims a blade: kept there through the run-up (`aimAtMan`).
    window.__fbAim = () => {
      const m = window.__fb.man;
      if (!m || !m.alive) return;
      const d = m.center.clone().sub(p.eye);
      p.yaw = Math.atan2(-d.x, -d.z);
      p.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    };
    window.__fbAim();
    // Every frame, right after the arsenal's: what the bayonet, the player and the body are doing.
    const w = ctx.weapons;
    if (!w.__fbWrapped) {
      const update = w.update.bind(w);
      w.__fbWrapped = true;
      w.update = () => {
        update();
        const fb = window.__fb;
        if (!fb || !fb.recording) return;
        const b = w.bayonet;
        // The run-up's W comes up once the charge's lockout is over, so the run does not carry the player into the far wall.
        // At a wall (the pin) it comes up as the lunge ends: a player who has nailed a man to a wall stops there.
        if (b.state === 'lunge') fb.lunged = true;
        else if (fb.lunged && (b.state === 'idle' || fb.wallZ !== null) && !fb.stopped) {
          fb.stopped = true;
          ctx.input.simulate('forward', false);
        }
        if (fb.samples.length > 900) return;
        const m = fb.man;
        const muzzle = w.muzzle(false);
        let chest = null;
        let hips = null;
        if (m) {
          const bone = m.char.bones[2];
          if (bone) {
            bone.updateMatrixWorld(true);
            chest = [bone.matrixWorld.elements[12], bone.matrixWorld.elements[13], bone.matrixWorld.elements[14]];
          }
          const c = new V();
          if (!m.alive && ctx.gore.centerOf?.(m.char, c)) hips = [c.x, c.y, c.z];
        }
        fb.samples.push({
          t: ctx.time.playerElapsed, state: b.state, pos: p.position.toArray(), vel: p.velocity.toArray(), muzzle: muzzle.toArray(),
          hit: b.last.hit, meet: !!b.meet, lp: b.point.toArray(), carry: b.last.carry, carryAt: b.carryAt.toArray(), left: +b.lungeLeft.toFixed(4), lockAt: b.lockAt.toArray(), dt: ctx.time.playerDt, alive: m ? m.alive : null, health: m ? m.health : null, chest, hips,
        });
      };
    }
    // After the viewmodel has posed the rifle this frame: where the bayonet's point is in the world, how the rifle is turned (no
    // roll, no twist), and how near the struck man's body comes to the eye (it must never pass through the camera).
    const vm = ctx.viewmodel;
    if (!vm.__fbWrapped) {
      const vmUpdate = vm.update.bind(vm);
      vm.__fbWrapped = true;
      const tip = new V(), bone = new V();
      vm.update = (...args) => {
        vmUpdate(...args);
        const fb = window.__fb;
        const x = fb?.recording ? fb.samples.at(-1) : null;
        if (!x || x.tip) return;
        const sock = vm.def?.model?.sockets?.muzzle;
        if (sock && w.fitted.has('furrowBayonet')) {
          sock.updateWorldMatrix(true, false);
          // The blade's point: 0.393 m past the muzzle socket and 0.028 m under the bore (models/furrow.ts bayonetPart),
          // 0.16 m further with the long barrel (which moves the bayonet).
          tip.set(0, -0.028, -0.393 - (w.fitted.has('furrowLong') ? 0.16 : 0));
          sock.localToWorld(tip);
          vm.toWorld(tip, tip);
          x.tip = tip.toArray();
        }
        x.eye = p.eye.toArray();
        // On the screen: the point and his chest projected through the world camera (pixels at the page's size).
        const m0 = fb.man;
        if (x.tip && m0) {
          const cam = ctx.render.camera;
          const W = innerWidth, H = innerHeight;
          const px = v => [(v.x + 1) * W / 2, (1 - v.y) * H / 2];
          const chestBone = m0.char.bones[2];
          chestBone.updateWorldMatrix(true, false);
          const c = new V().setFromMatrixPosition(chestBone.matrixWorld).project(cam);
          const t = tip.clone().project(cam);
          const [a1, b1] = px(t), [a2, b2] = px(c);
          x.screen = +Math.hypot(a1 - a2, b1 - b2).toFixed(1);
          x.screenH = H;
        }
        x.rotY = +vm.gunRot.y.toFixed(4);
        x.rotZ = +vm.gunRot.z.toFixed(4);
        const m = fb.man;
        if (m) {
          let near = Infinity;
          for (const b of m.char.bones) {
            b.updateWorldMatrix(true, false);
            bone.setFromMatrixPosition(b.matrixWorld);
            near = Math.min(near, bone.distanceTo(p.eye));
          }
          x.nearEye = +near.toFixed(3);
        }
      };
    }
    return { manAt, wallZ, radius: window.__fb.radius, health: window.__fb.health, id: man?.id ?? null };
  }, { scene, kind, long: LONG });
}

const sim = (page, action, down) => page.evaluate(([a, d]) => window.__op2.ctx.input.simulate(a, d), [action, down]);

async function selectBlade(page, sleep) {
  if (await page.evaluate(() => window.__op2.ctx.weapons.bayonetUp)) return;
  await sim(page, 'reload', true);
  await sleep(500);
  await sim(page, 'reload', false);
  await sleep(250);
  if (!await page.evaluate(() => window.__op2.ctx.weapons.bayonetUp)) throw new Error('Bayonet stance did not engage');
}

export default async function furrowBayonet(page, h) {
  if (DO === 'guest') return guestCharge(page, h);
  const placed = await setup(page, h);
  await h.sleep(900);
  await selectBlade(page, h.sleep);
  await page.evaluate(([t, t2]) => { window.__fb.recording = true; window.__fbTrace = t; window.__fbTrace2 = t2; }, [process.env.FB_TRACE === '1', process.env.FB_TRACE2 === '1']);
  if (DO === 'stab') {
    await sim(page, 'fire', true);
    await h.sleep(60);
    await sim(page, 'fire', false);
  } else if (DO === 'miss') {
    // Running, as the charge is meant: Fire held a run-up's worth, let go into open ground.
    await sim(page, 'forward', true);
    await sim(page, 'fire', true);
    await h.sleep(600);
    await sim(page, 'fire', false);
  } else {
    // The run-up: Fire held while running at him, let go when he is 6 m off (eye to his middle, flat).
    await sim(page, 'forward', true);
    await sim(page, 'fire', true);
    for (let i = 0; i < 200; i++) {
      const d = await page.evaluate(() => {
        const { ctx } = window.__op2;
        const m = window.__fb.man;
        window.__fbAim();
        return m ? Math.hypot(m.center.x - ctx.player.eye.x, m.center.z - ctx.player.eye.z) : 0;
      });
      if (d <= 6 + (placed.radius ?? 0.4)) break;
      await h.sleep(16);
    }
    await sim(page, 'fire', false);
  }
  if (!PROBE) return { do: DO, placed };
  await h.sleep(2600);
  await sim(page, 'forward', false);
  return { do: DO, placed, ...(await page.evaluate(measure)) };
}

/** In the page: the finish line's numbers from the recorded frames. */
function measure() {
  const { ctx } = window.__op2;
  const fb = window.__fb;
  const b = ctx.weapons.bayonet;
  const last = b.last;
  const s = fb.samples;
  const flat = (a, c) => Math.hypot(a[0] - c[0], a[2] - c[2]);
  const out = {
    frames: s.length,
    states: [...new Set(s.map(x => x.state))],
    ended: last.ended, locked: last.locked, hit: last.hit, killed: last.killed, damage: last.damage, carry: last.carry,
    carriedFor: +last.carriedFor.toFixed(3),
    lunge: +last.from.distanceTo(last.to).toFixed(3),
    manAlive: fb.man ? fb.man.alive : null,
    manHealthLost: fb.man ? +(fb.health - Math.max(0, fb.man.health)).toFixed(1) : null,
  };
  // The lockout: from the end of the lunge to idle, in the player's seconds.
  const lungeEnd = s.findIndex((x, i) => i > 0 && s[i - 1].state === 'lunge' && x.state !== 'lunge');
  if (lungeEnd >= 0) {
    // The frame the lunge ended on: the lockout runs from there.
    const tEnd = s[lungeEnd].t;
    const idle = s.findIndex((x, i) => i >= lungeEnd && x.state === 'idle');
    if (idle >= 0) out.lockout = +(s[idle].t - tEnd).toFixed(3);
    const later = s.find(x => x.t >= tEnd + 0.1);
    if (later) out.speedAfter = +Math.hypot(later.vel[0], later.vel[2]).toFixed(2);
    // From the frame the lunge began (the release) to the frame it ended.
    const begin = s.findIndex(x => x.state === 'lunge');
    out.lungeSeconds = +(tEnd - (begin > 0 ? s[begin - 1].t : tEnd)).toFixed(3);
    if (fb.manAt) out.endFromFront = +(flat(last.to.toArray(), fb.manAt) - fb.radius).toFixed(3);
  }
  // On the blade: frames the body's chest was within 0.8 m of the muzzle.
  let near = 0;
  let lastT = null;
  for (const x of s) {
    if (x.carry === 'carried' && x.chest) {
      const d = Math.hypot(x.chest[0] - x.muzzle[0], x.chest[1] - x.muzzle[1], x.chest[2] - x.muzzle[2]);
      if (d <= 0.8 && lastT !== null) near += x.t - lastT;
      out.maxChestFromMuzzle = Math.max(out.maxChestFromMuzzle ?? 0, +d.toFixed(3));
    }
    lastT = x.t;
  }
  out.onBladeSeconds = +near.toFixed(3);
  // Piece 4: the point at his chest at the blow (and the closest it came in the 0.1 s after), the rifle's roll and twist over
  // the whole move, and the nearest any bone of his came to the eye.
  const blow = s.findIndex(x => x.hit);
  if (blow >= 0) {
    const d = x => (x.tip && x.chest ? Math.hypot(x.tip[0] - x.chest[0], x.tip[1] - x.chest[1], x.tip[2] - x.chest[2]) : null);
    out.tipToChestAtBlow = d(s[blow]) === null ? null : +d(s[blow]).toFixed(3);
    // On the screen at the blow: the point's distance from his chest in pixels, and as metres at his distance.
    const sb = s[blow];
    if (typeof sb.screen === 'number' && sb.chest && sb.eye) {
      const dist = Math.hypot(sb.chest[0] - sb.eye[0], sb.chest[1] - sb.eye[1], sb.chest[2] - sb.eye[2]);
      const fov = ctx.render.camera.fov * Math.PI / 180;
      out.screenAtBlowPx = sb.screen;
      out.screenAtBlowM = +(sb.screen / sb.screenH * 2 * Math.tan(fov / 2) * dist).toFixed(3);
    }
    const after = s.slice(blow, s.length).filter(x => x.t - s[blow].t <= 0.1).map(d).filter(v => v !== null);
    if (after.length) out.tipToChestBest = +Math.min(...after).toFixed(3);
  } else if (fb.man) {
    // A stab with no lunge: the blow is the stab's, read off the man's health.
    const i = s.findIndex(x => x.health !== null && x.health < fb.health);
    const x = s[i];
    if (x?.tip && x.chest) out.tipToChestAtBlow = +Math.hypot(x.tip[0] - x.chest[0], x.tip[1] - x.chest[1], x.tip[2] - x.chest[2]).toFixed(3);
    if (x && typeof x.screen === 'number' && x.chest && x.eye) {
      const dist = Math.hypot(x.chest[0] - x.eye[0], x.chest[1] - x.eye[1], x.chest[2] - x.eye[2]);
      const fov = ctx.render.camera.fov * Math.PI / 180;
      out.screenAtBlowPx = x.screen;
      out.screenAtBlowM = +(x.screen / x.screenH * 2 * Math.tan(fov / 2) * dist).toFixed(3);
    }
    const after = i >= 0 ? s.slice(i).filter(y => y.t - x.t <= 0.1 && y.tip && y.chest).map(y => Math.hypot(y.tip[0] - y.chest[0], y.tip[1] - y.chest[1], y.tip[2] - y.chest[2])) : [];
    if (after.length) out.tipToChestBest = +Math.min(...after).toFixed(3);
  }
  out.rollByState = {};
  for (const x of s) {
    const r = out.rollByState[x.state] ??= { roll: 0, twist: 0 };
    r.roll = Math.max(r.roll, +Math.abs(x.rotZ ?? 0).toFixed(4));
    r.twist = Math.max(r.twist, +Math.abs(x.rotY ?? 0).toFixed(4));
  }
  out.maxRoll = +Math.max(0, ...s.map(x => Math.abs(x.rotZ ?? 0))).toFixed(4);
  out.maxTwist = +Math.max(0, ...s.map(x => Math.abs(x.rotY ?? 0))).toFixed(4);
  const nears = s.map(x => x.nearEye).filter(v => typeof v === 'number');
  if (nears.length) out.bodyNearestEye = Math.min(...nears);
  out.tipSamples = s.filter(x => x.tip).length;
  // How far ahead of the eye the point gets (along the look, flat), at rest and at the furthest.
  const ahead = s.filter(x => x.tip && x.eye).map(x => Math.hypot(x.tip[0] - x.eye[0], x.tip[2] - x.eye[2]));
  if (ahead.length) { out.tipAheadFirst = +ahead[0].toFixed(3); out.tipAheadMax = +Math.max(...ahead).toFixed(3); }
  const rest = s.find(x => x.tip && x.eye);
  if (rest) out.tipBelowEye = +(rest.eye[1] - rest.tip[1]).toFixed(3);
  // The point across the view at rest: metres right of the line of the look (the rifle is held on the right).
  if (rest) { const yaw = ctx.player.yaw; out.tipRight = +((rest.tip[0] - rest.eye[0]) * Math.cos(yaw) - (rest.tip[2] - rest.eye[2]) * Math.sin(yaw)).toFixed(3); }
  // At the blow, the point against his chest, in the view's axes: ahead, right, up (metres).
  const at = blow >= 0 ? s[blow] : null;
  if (at?.tip && at.chest) {
    const yaw = ctx.player.yaw, dx = at.tip[0] - at.chest[0], dz = at.tip[2] - at.chest[2];
    out.tipVsChestAtBlow = { ahead: +(-dx * Math.sin(yaw) - dz * Math.cos(yaw)).toFixed(3), right: +(dx * Math.cos(yaw) - dz * Math.sin(yaw)).toFixed(3), up: +(at.tip[1] - at.chest[1]).toFixed(3) };
  }
  // After the carry: pinned (the chest against the wall for the rest of the recording) or thrown (how far on).
  const off = s.findIndex(x => x.carry === 'pinned' || x.carry === 'thrown');
  if (off >= 0) {
    const from = s[off - 1]?.carryAt ?? s[off].carryAt;
    const tail = s.slice(off);
    if (last.carry === 'pinned' && fb.wallZ !== null) {
      const twoS = tail.filter(x => x.t - s[off].t <= 2 && x.chest);
      out.pinChestMaxFromWall = +Math.max(...twoS.map(x => Math.abs(x.chest[2] - fb.wallZ))).toFixed(3);
      out.pinWatched = +(twoS.at(-1).t - s[off].t).toFixed(2);
    }
    // The body's speed just after the throw, from its hips over the next 0.1 s.
    const a = tail.find(x => x.hips);
    const b2 = a && tail.find(x => x.hips && x.t >= a.t + 0.1);
    if (a && b2) out.throwSpeed = +(Math.hypot(b2.hips[0] - a.hips[0], b2.hips[1] - a.hips[1], b2.hips[2] - a.hips[2]) / (b2.t - a.t)).toFixed(2);
    const end = tail.at(-1);
    if (end?.hips) out.thrownOn = +flat(end.hips, from).toFixed(3);
  }
  if (window.__fbTrace2) {
    const i = s.findIndex(x => x.hit);
    out.trace2 = s.slice(Math.max(0, i - 6), i + 3).map(x => [x.state[0], x.meet ? 'M' : '-', x.hit ? 'H' : '-', x.tip && x.eye ? +Math.hypot(x.tip[0] - x.eye[0], x.tip[2] - x.eye[2]).toFixed(2) : null, x.lp && x.eye ? +Math.hypot(x.lp[0] - x.eye[0], x.lp[2] - x.eye[2]).toFixed(2) : null, x.chest && x.eye ? +Math.hypot(x.chest[0] - x.eye[0], x.chest[2] - x.eye[2]).toFixed(2) : null]);
  }
  if (window.__fbTrace) out.trace = s.filter(x => x.state === 'lunge' || x.state === 'recover').slice(0, 24).map(x => [x.state[0], +x.t.toFixed(3), +x.dt.toFixed(4), x.left, +Math.hypot(x.vel[0], x.vel[2]).toFixed(2), +(x.pos[2]).toFixed(3), +x.lockAt[2].toFixed(3)]);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Co-op: a guest's charge, as the host has it
// ---------------------------------------------------------------------------------------------

/** The Furrow with its bayonet in hand on a page. */
const arm = page => page.evaluate(() => {
  const w = window.__op2.ctx.weapons;
  w.give('furrow');
  w.grantMod('furrowBayonet');
  w.fitMod('furrowBayonet', true);
  w.switchTo('furrow');
  window.__op2.ctx.player.modifiers.invulnerable = true;
});

/** Stands a page's player `metres` short of the enemy `uid` (as that page has him), facing him, still. */
const faceFrom = (page, uid, metres) => page.evaluate(([uid, metres]) => {
  const { ctx, game } = window.__op2;
  const e = ctx.enemies.alive.find(x => x.uid === uid);
  if (!e) return false;
  const V = ctx.player.position.constructor;
  const at = new V(e.position.x, e.position.y + 0.05, e.position.z + metres);
  ctx.player.teleport(at, 0);
  ctx.player.velocity.set(0, 0, 0);
  const d = e.center.clone().sub(ctx.player.eye);
  ctx.player.yaw = Math.atan2(-d.x, -d.z);
  ctx.player.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
  if (game.state !== 'playing') game.setState('playing');
  return true;
}, [uid, metres]);

/** A charge on a page: Fire held 0.55 s and let go. */
async function charge(page, sleep) {
  await selectBlade(page, sleep);
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
  await sleep(550);
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
  await sleep(1300);
}

async function guestCharge(host, h) {
  const out = { errors: [], checks: [], failed: [], screenshots: [] };
  const ok = (cond, line, detail) => { if (cond) out.checks.push(line); else out.failed.push({ line, detail }); };
  const party = await startParty(host, { mode: 'outpost', players: 2, out, sleep: h.sleep, progress: m => console.log(`[furrow-guest] ${m}`) });
  const guest = party.guest;
  await live(party, { enemies: 1 });
  await calm(host);
  await h.sleep(400);
  for (const page of party.pages) await arm(page);
  const spot = await ahead(host, 16);
  // The host hears every kill and every hit, with what made it.
  await host.evaluate(() => {
    const { ctx } = window.__op2;
    window.__fbHost = { kills: [], hits: [] };
    ctx.events.on('enemy:killed', e => window.__fbHost.kills.push({ uid: e.enemy.uid, source: e.damage.source, type: e.damage.type }));
    ctx.events.on('enemy:hit', e => window.__fbHost.hits.push({ uid: e.enemy.uid, source: e.damage.source, type: e.damage.type, amount: e.damage.amount,
      dealt: e.result?.dealt ?? null, armour: e.result?.armour ?? null, killed: !!e.result?.killed, pierces: !!e.damage.pierces, mine: !ctx.coop.world.notMine() }));
  });
  const seen = (page, uid) => page.waitForFunction(uid => window.__op2.ctx.enemies.alive.some(e => e.uid === uid), uid, { timeout: 20000 }).then(() => true, () => false);

  // 1. A guest's charge kills a Trooper on the host.
  const trooper = await dummy(host, spot.at, 'trooper');
  ok(await seen(guest, trooper), 'the guest has the Trooper', trooper);
  // Out of the host's way: the host stands well off to the side.
  await host.evaluate(at => { const { ctx } = window.__op2; const V = ctx.player.position.constructor; ctx.player.teleport(new V(at[0] + 8, at[1] + 0.05, at[2] + 4), 0); }, spot.at);
  await faceFrom(guest, trooper, 6.4);
  await h.sleep(400);
  await charge(guest, h.sleep);
  const t = await host.evaluate(uid => ({ alive: window.__op2.ctx.enemies.alive.some(e => e.uid === uid), kills: window.__fbHost.kills.filter(k => k.uid === uid) }), trooper);
  const g = await guest.evaluate(() => { const b = window.__op2.ctx.weapons.bayonet.last; return { ended: b.ended, hit: b.hit, killed: b.killed, damage: b.damage, carry: b.carry }; });
  out.trooper = { host: t, guest: g };
  ok(!t.alive && t.kills.length === 1 && t.kills[0].source === 'furrow' && t.kills[0].type === 'slash', 'a guest\'s charge kills a Trooper on the host, as the rifle\'s blade', t);

  // 2. A plated Warden. The wound model, not his health, decides a death, so a 600 blade kills him whatever his health is
  //    made: the two charges go into two fresh Wardens on the same spot, and what each did is read off the host's own hit.
  const wardenHit = async (who, page) => {
    const uid = await dummy(host, spot.at, 'warden');
    ok(await seen(guest, uid), `the guest has the Warden (${who})`, uid);
    // He faces the charge (+Z, where `faceFrom` puts the attacker: yaw 0), held there until the blow, so the blade meets his
    // chest plate from the front.
    const before = await host.evaluate(uid => {
      const e = window.__op2.ctx.enemies.alive.find(x => x.uid === uid);
      (window.__fbWardens ??= {})[uid] = e;
      e.yaw = 0;
      clearInterval(window.__fbFace);
      window.__fbFace = setInterval(() => { if (e.alive) e.yaw = 0; }, 16);
      const plates = (e.plates ?? []).map(p => ({ hp: p.hp, regions: p.spec.regions, facing: p.spec.facing ?? null }));
      return { health: e.health, armor: e.armor, plates };
    }, uid);
    // The other player well out of the way.
    const other = page === guest ? host : guest;
    await other.evaluate(at => { const { ctx } = window.__op2; const V = ctx.player.position.constructor; ctx.player.teleport(new V(at[0] + 9, at[1] + 0.05, at[2] + 5), 0); }, spot.at);
    await faceFrom(page, uid, 6.4);
    await h.sleep(400);
    await charge(page, h.sleep);
    const after = await host.evaluate(uid => {
      clearInterval(window.__fbFace);
      const e = window.__fbWardens[uid];
      const hits = window.__fbHost.hits.filter(x => x.uid === uid);
      const plates = (e?.plates ?? []).map(p => ({ hp: p.hp, regions: p.spec.regions, facing: p.spec.facing ?? null }));
      return { alive: window.__op2.ctx.enemies.alive.some(x => x.uid === uid), health: e ? e.health : null, armor: e ? e.armor : null, hits, plates };
    }, uid);
    const lost = before.health - Math.max(0, after.health ?? 0);
    return { uid, before, after, lost, amount: after.hits.reduce((t, x) => t + x.amount, 0), dealt: after.hits.reduce((t, x) => t + (x.dealt ?? 0), 0) };
  };
  const byGuest = await wardenHit('guest', guest);
  const byHost = await wardenHit('host', host);
  out.warden = { byGuest, byHost };
  ok(byGuest.after.hits.length === 1 && byHost.after.hits.length === 1, 'one blow each, on the host', out.warden);
  ok(byGuest.after.hits[0]?.mine === false && byHost.after.hits[0]?.mine === true, 'the first is the guest\'s claim, the second the host\'s own', out.warden);
  // The blade met his chest plate and went through it (a pierce tears the plate it passes: `armour` 'broken'), on both.
  for (const [who, w] of [['guest', byGuest], ['host', byHost]]) {
    ok(w.before.armor > 0 && w.after.hits[0]?.armour === 'broken' && w.after.armor < w.before.armor,
      `the ${who}'s charge met the Warden's chest plate and went through it (armour ${w.before.armor} to ${w.after.armor}, ${w.after.hits[0]?.armour})`,
      { before: w.before, after: w.after });
  }
  const near = (a, b) => b > 0 && Math.abs(a - b) / b <= 0.05;
  ok(near(byGuest.amount, byHost.amount) && near(byGuest.lost, byHost.lost) && near(byGuest.dealt, byHost.dealt)
    && byGuest.after.hits[0]?.armour === byHost.after.hits[0]?.armour && byGuest.after.alive === byHost.after.alive,
  `a guest's charge does to a plated Warden on the host what the host's own does (${byGuest.amount} and ${byHost.amount} in, ${byGuest.dealt} and ${byHost.dealt} dealt, ${byGuest.lost} and ${byHost.lost} health, armour ${byGuest.after.hits[0]?.armour} and ${byHost.after.hits[0]?.armour})`, out.warden);
  return { ok: out.failed.length === 0, checks: out.checks, failed: out.failed, trooper: out.trooper, warden: out.warden, errors: out.errors };
}
