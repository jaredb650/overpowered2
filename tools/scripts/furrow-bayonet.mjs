// The Furrow's bayonet on the Test Range (docs/proposals/furrow-rifle.md, views M7 to M10 and finish line "Piece 3"): the real
// stab and the real charge on a real Trooper, with the game's own player, physics and gore. One script, two uses:
//
// - **A sheet's trigger.** It sets the scene, winds up, and lets go of F as it returns, so the sheet's frames are the blow:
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

const DO = process.env.FB_DO ?? 'charge';
const PROBE = process.env.FB_PROBE === '1';
const LONG = process.env.FB_LONG === '1';

/** Where each scene stands: the player's feet, facing -Z (yaw 0), and the man's distance ahead (centre). */
const SCENES = {
  stab: { at: [0, 0, 14], man: 1.4, id: 'trooper' },
  charge: { at: [0, 0, 18], man: 12.4, id: 'trooper' },
  // The range's wall run lies along X at z = 0 from x = -14 to -6: the man stands with his back 1 m off its face.
  pin: { at: [-10, 0, 13.6], man: null, id: 'trooper' },
  miss: { at: [2.5, 0, 18], man: null, id: null },
  brute: { at: [0, 0, 18], man: 12.4, id: 'brute' },
};

export async function setup(page, h) {
  for (let i = 0; i < 400; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing').catch(() => false)) break;
    await h.sleep(250);
  }
  const scene = SCENES[DO];
  if (!scene) throw new Error(`FB_DO=${DO}: not one of ${Object.keys(SCENES).join(', ')}`);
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
    // Every frame, right after the arsenal's: what the bayonet, the player and the body are doing.
    const w = ctx.weapons;
    if (!w.__fbWrapped) {
      const update = w.update.bind(w);
      w.__fbWrapped = true;
      w.update = () => {
        update();
        const fb = window.__fb;
        if (!fb || !fb.recording || fb.samples.length > 900) return;
        const b = w.bayonet;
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
          carry: b.last.carry, carryAt: b.carryAt.toArray(), left: +b.lungeLeft.toFixed(4), lockAt: b.lockAt.toArray(), dt: ctx.time.playerDt, alive: m ? m.alive : null, health: m ? m.health : null, chest, hips,
        });
      };
    }
    return { manAt, wallZ, radius: window.__fb.radius, health: window.__fb.health, id: man?.id ?? null };
  }, { scene, kind: DO, long: LONG });
}

const sim = (page, action, down) => page.evaluate(([a, d]) => window.__op2.ctx.input.simulate(a, d), [action, down]);

export default async function furrowBayonet(page, h) {
  const placed = await setup(page, h);
  await h.sleep(900);
  await page.evaluate(t => { window.__fb.recording = true; window.__fbTrace = t; }, process.env.FB_TRACE === '1');
  if (DO === 'stab') {
    await sim(page, 'melee', true);
    await h.sleep(60);
    await sim(page, 'melee', false);
  } else if (DO === 'miss') {
    // Running, as the charge is meant: F held a run-up's worth, let go into open ground.
    await sim(page, 'forward', true);
    await sim(page, 'melee', true);
    await h.sleep(600);
    await sim(page, 'melee', false);
  } else {
    // The run-up: F held while running at him, let go when he is 6 m off (eye to his middle, flat).
    await sim(page, 'forward', true);
    await sim(page, 'melee', true);
    for (let i = 0; i < 200; i++) {
      const d = await page.evaluate(() => {
        const { ctx } = window.__op2;
        const m = window.__fb.man;
        return m ? Math.hypot(m.center.x - ctx.player.eye.x, m.center.z - ctx.player.eye.z) : 0;
      });
      if (d <= 6 + (placed.radius ?? 0.4)) break;
      await h.sleep(16);
    }
    await sim(page, 'melee', false);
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
  if (window.__fbTrace) out.trace = s.filter(x => x.state === 'lunge' || x.state === 'recover').slice(0, 24).map(x => [x.state[0], +x.t.toFixed(3), +x.dt.toFixed(4), x.left, +Math.hypot(x.vel[0], x.vel[2]).toFixed(2), +(x.pos[2]).toFixed(3), +x.lockAt[2].toFixed(3)]);
  return out;
}
