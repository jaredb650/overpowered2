// Trigger for tools/sheet.mjs: the wall kick (off a wall run, a climb or a cling), the crouched leg sweep and the slide tackle
// on the Test Range, seen in first person, with a trooper (AI off) where each move should find him. Frames start right after
// F. Runs on the frozen clock: every wait is a Node-side step (h.sleep), never a page-side rAF loop.
//
//   KICK=climb node tools/sheet.mjs --port <yours> --url "/?map=range" --script tools/scripts/wall-kicks.mjs \
//     --frames 150 --every 16 --pick 12 --w 1440 --h 900 --dpr 2 --out tools/out/<you>/climb.png --video tools/out/<you>/climb.mp4
//
// KICK = wallrun (trooper out in the open off the wall), climb (trooper behind you), cling (nobody: the spring off the wall),
// sweep (crouched + D, trooper ahead-right), tackle (slide into a trooper ahead), roundhouse (standing + D, trooper
// ahead-right). KICK_NOBODY=1 leaves the trooper out. KICK_AT=<ahead>,<side> moves the trooper (metres along the look and to
// the right) for the sweep, the tackle and the roundhouse. Each gore call on him logs the kick's clock (`kt`).
// KICK_MEASURE=1 waits 1.6 s and returns the hit, the kill and where the trooper's chest and the player went.
// The wall spots are the parkour strip's (tools/scripts/parkour-live.mjs); the climb and the cling use the room's open east wall.
const MOVES = {
  wallrun: { place: [-30.6, 0.1, 4.7, 0, 0], look: 0.32, until: 'wallrun', after: 0.12, victim: { abs: [-29.2, -6.5] } },
  climb: { place: [30.4, 0.1, 0, -Math.PI / 2, 0.15], until: 'climb', after: 0.1, victim: { out: 5, ahead: 0, side: 1.6 } },
  cling: { place: [30.4, 0.1, 0, -Math.PI / 2, 0], until: 'cling', after: 0.15, victim: null },
  // The sweep and the roundhouse: he goes in first and settles (a fresh spawn stumbles as he lands), and the strafe key goes
  // down with F, so neither the player's drift nor a landing stumble is in the picture before the boot reaches him.
  sweep: { place: null, until: 'crouch', early: true, victim: { ahead: 2.0, side: 1.0 } },
  tackle: { place: null, until: 'slide', victim: { ahead: 5.5, side: 0 } },
  roundhouse: { place: null, until: null, early: true, victim: { ahead: 1.6, side: 0.7 } },
};

export default async function wallKicks(page, h) {
  const name = process.env.KICK ?? 'climb';
  const move = MOVES[name];
  if (!move) throw new Error(`KICK must be one of ${Object.keys(MOVES).join(', ')}`);
  if (process.env.KICK_AT && move.victim && !move.victim.abs) {
    const [ahead, side] = process.env.KICK_AT.split(',').map(Number);
    move.victim = { ...move.victim, ahead, side };
  }
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  const state = () => page.evaluate(() => window.__op2.ctx.player.state);
  const sim = (action, on) => page.evaluate(([a, o]) => window.__op2.ctx.input.simulate(a, o), [action, on]);
  const until = async (want, seconds) => {
    for (let t = 0; t < seconds * 1000; t += 16) {
      if ((await state()) === want) return true;
      await h.sleep(16);
    }
    return false;
  };
  await page.evaluate(place => {
    const { ctx } = window.__op2;
    const lab = window.__lab;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    const P = ctx.player;
    const V = P.position.constructor;
    if (place) {
      P.teleport(new V(place[0], place[1], place[2]), place[3]);
      P.pitch = place[4];
    } else {
      P.teleport(P.position.clone(), P.yaw);
      P.pitch = -0.1;
    }
    P.dashCharges = 2;
    window.kickProbe = { log: [], hit: null, killed: null, victim: null, gore: [] };
    // What the damage model asks gore for on the victim (a knockdown's launch, a death's throw).
    for (const fn of ['knockdown', 'ragdoll', 'collapse']) {
      const orig = ctx.gore[fn].bind(ctx.gore);
      ctx.gore[fn] = (char, o) => {
        if (window.kickProbe.victim?.char === char) {
          const r = v => v ? v.toArray().map(n => +n.toFixed(1)) : null;
          window.kickProbe.gore.push({ fn, t: +ctx.time.elapsed.toFixed(3), kt: +(ctx.weapons.kicker?.timer ?? -1).toFixed(3), velocity: r(o?.velocity), throw: r(o?.throw), maxThrow: o?.maxThrow, stumble: !!o?.stumble });
        }
        return orig(char, o);
      };
    }
    ctx.events.on('enemy:killed', k => { if (k.enemy === window.kickProbe.victim) window.kickProbe.killed = k.damage.source; });
    ctx.events.on('enemy:hit', e => {
      if (window.kickProbe.hit) return;
      window.kickProbe.hit = { kt: +(ctx.weapons.kicker?.timer ?? -1).toFixed(3), downedBefore: e.enemy.downed, blocked: e.result?.blocked, source: e.damage.source, dir: e.damage.dir.toArray().map(n => +n.toFixed(2)), at: +ctx.time.elapsed.toFixed(3) };
    });
    // A trooper at a fixed spot goes in now, well before the kick: one spawned a frame before it stumbles as he lands.
  }, move.place);
  if (move.victim?.abs && !process.env.KICK_NOBODY) {
    await page.evaluate(abs => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      const hit = ctx.physics.raycast(new V(abs[0], 6, abs[1]), new V(0, -1, 0), 20, 1);
      window.kickProbe.victim = window.__lab.spawner.place('trooper', new V(abs[0], hit ? hit.point.y + 0.05 : 0.1, abs[1]), 'off');
    }, move.victim.abs);
    // A fresh spawn here stumbles as he settles: give him time to be up again before the run.
    await h.sleep(3500);
    await page.evaluate(() => window.kickProbe.gore.length = 0);
  }
  if (move.early && move.victim && !process.env.KICK_NOBODY) {
    await page.evaluate(victim => {
      const { ctx } = window.__op2;
      const P = ctx.player;
      const V = P.position.constructor;
      const fwd = P.forward.clone().setY(0).normalize();
      const right = new V(-fwd.z, 0, fwd.x);
      const at = new V(P.position.x, 0.1, P.position.z).addScaledVector(fwd, victim.ahead).addScaledVector(right, victim.side);
      const hit = ctx.physics.raycast(new V(at.x, P.position.y + 3, at.z), new V(0, -1, 0), 20, 1);
      at.y = hit ? hit.point.y + 0.05 : 0.1;
      window.kickProbe.victim = window.__lab.spawner.place('trooper', at, 'off');
    }, move.victim);
    await h.sleep(3500);
    await page.evaluate(() => window.kickProbe.gore.length = 0);
  }
  await h.sleep(250);

  // Into the state the move needs.
  if (name === 'wallrun') {
    await sim('forward', true);
    await h.sleep(200);
    await page.evaluate(yaw => { const P = window.__op2.ctx.player; P.yaw += yaw; }, move.look);
    await h.sleep(50);
    await sim('jump', true); await h.sleep(32); await sim('jump', false);
  } else if (name === 'climb' || name === 'cling') {
    await sim('forward', true);
    await h.sleep(100);
    await sim('jump', true); await h.sleep(32); await sim('jump', false);
  } else if (name === 'sweep') {
    await sim('slide', true);
    await h.sleep(300);
  } else if (name === 'tackle') {
    await sim('forward', true);
    await h.sleep(700);
    await sim('slide', true);
  }
  const reached = move.until ? await until(move.until, 2.5) : true;
  await h.sleep((move.after ?? 0.05) * 1000);

  // The trooper, placed from where the player is now: out from the wall, ahead along the look, to the side.
  const placed = await page.evaluate(({ victim, nobody }) => {
    const { ctx } = window.__op2;
    const P = ctx.player;
    const V = P.position.constructor;
    const n = new V();
    const onWall = P.wallOut?.(n) ?? false;
    const fwd = P.forward.clone().setY(0).normalize();
    const right = new V(-fwd.z, 0, fwd.x);
    if (!victim || nobody || victim.abs || victim.early) return { onWall, state: P.state };
    const at = new V(P.position.x, 0.1, P.position.z);
    if (onWall) at.addScaledVector(n, victim.out ?? 0);
    at.addScaledVector(fwd, victim.ahead ?? 0).addScaledVector(right, victim.side ?? 0);
    // Stand him on the floor under that spot (the parkour strip's floor is not all at one height).
    const hit = ctx.physics.raycast(new V(at.x, P.position.y + 3, at.z), new V(0, -1, 0), 20, 1);
    at.y = hit ? hit.point.y + 0.05 : 0.1;
    const e = window.__lab.spawner.place('trooper', at, 'off');
    window.kickProbe.victim = e;
    return { onWall, state: P.state, at: at.toArray().map(x => +x.toFixed(2)), entrance: e.entrance, frozen: e.frozen, y: +e.position.y.toFixed(2) };
  }, { victim: move.early ? { early: true } : move.victim, nobody: !!process.env.KICK_NOBODY });

  if (name === 'sweep' || name === 'roundhouse') await sim('right', true);
  await sim('melee', true);
  await h.sleep(16);
  const atPress = await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.input.simulate('melee', false);
    const P = ctx.player;
    return { mode: ctx.weapons.kicker?.mode, state: P.state, yaw: +P.yaw.toFixed(2), vel: P.velocity.toArray().map(n => +n.toFixed(2)) };
  });
  // Let go of the wall keys once off it, so the run does not grab the next wall; the sweep and tackle keep theirs a moment.
  if (name === 'wallrun' || name === 'climb' || name === 'cling') await sim('forward', false);
  if (name === 'sweep' || name === 'roundhouse') await sim('right', false);

  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const v = window.kickProbe.victim;
    const P = ctx.player;
    const p0 = P.position.clone();
    const chestOf = out => out.setFromMatrixPosition(v.char.bones[2].matrixWorld);
    const c0 = v ? chestOf(v.center.clone()) : null;
    const chest = c0?.clone();
    const t0 = ctx.time.elapsed;
    const track = () => {
      const t = ctx.time.elapsed - t0;
      if (t > 1.5) return;
      if (v) chestOf(chest);
      window.kickProbe.log.push({
        t: +t.toFixed(2), yaw: +P.yaw.toFixed(2), state: P.state,
        moved: +Math.hypot(P.position.x - p0.x, P.position.z - p0.z).toFixed(2), rise: +(P.position.y - p0.y).toFixed(2),
        ...(v ? { vRise: +(chest.y - c0.y).toFixed(2), vAway: +Math.hypot(chest.x - c0.x, chest.z - c0.z).toFixed(2),
          dist: +Math.hypot(v.center.x - P.eye.x, v.center.z - P.eye.z).toFixed(2), dy: +(P.eye.y - v.center.y).toFixed(2) } : {}),
        kick: ctx.weapons.kicker?.mode ?? null, kt: +(ctx.weapons.kicker?.timer ?? 0).toFixed(2), at: +ctx.time.elapsed.toFixed(3),
      });
      requestAnimationFrame(track);
    };
    requestAnimationFrame(track);
  });
  if (process.env.KICK_MEASURE) {
    await h.sleep(1600);
    const after = await page.evaluate(() => ({ gore: window.kickProbe.gore, hit: window.kickProbe.hit, killed: window.kickProbe.killed, log: window.kickProbe.log.filter((_, i) => i < 30 || i % 8 === 0) }));
    for (const k of ['forward', 'right', 'slide']) await sim(k, false);
    return { name, reached, placed, atPress, ...after };
  }
  return { name, reached, placed, atPress };
}
