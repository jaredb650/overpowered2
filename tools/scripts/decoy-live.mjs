// Decoy and Bulwark against real enemy fire, in the real game (Implants v2). One scene per DL_MODE:
//   decoy          a hologram 16 m ahead, Endless-Humans soldiers 12 m to its right: they shoot IT, the player takes nothing
//   control        the same soldiers, no hologram: they shoot the player
//   bulwark        a wall 3.2 m ahead, enemy rockets and bullets fly at the player from 28 m: they stop on the wall
//   bulwark-control the same, no wall: the rockets reach the player
//
//   DL_MODE=decoy node tools/sheet.mjs --port 5281 --url "/?contract=outpost&map=range&autostart=1&dev=1" \
//     --script tools/scripts/decoy-live.mjs --frames 24 --every 160 --cols 4 --tile 640 --w 1280 --h 720 --out tools/out/<you>/decoy.png
//
// Prints (and leaves on window.dl) what happened: damage the player took, the hologram's and the wall's hit points.
const MODE = process.env.DL_MODE ?? 'decoy';

function prelude() {
  const frame = () => new Promise(r => requestAnimationFrame(r));
  window.dl = { frame, log: { playerHits: 0, playerDamage: 0, blasts: 0 } };
}

export default async function proof(page, h) {
  await page.evaluate(prelude);
  for (let i = 0; i < 160; i++) {
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing' && window.__op2.ctx.contracts?.chips != null)) break;
    await h.sleep(250);
  }
  // The sheet's clock is frozen: waiting is h.sleep (it steps the page), never requestAnimationFrame.
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.waves.update = () => {};
    for (const e of [...ctx.enemies.alive]) e.health = 0;
    const P = ctx.player;
    P.teleport(ctx.world.playerSpawns[0].position.clone(), 0);
    P.pitch = -0.04;
  });
  await h.sleep(400);
  return page.evaluate(mode => {
    const { ctx } = window.__op2;
    const P = ctx.player;
    const V = P.eye.constructor;
    const F = P.forward.clone(); F.y = 0; F.normalize();
    const R = new V(-F.z, 0, F.x);
    const ground = (x, y, z) => {
      const hit = { point: new V(), normal: new V(), distance: 0, surface: 'concrete', collider: null };
      return ctx.physics.raycastInto(new V(x, y + 1.5, z), new V(0, -1, 0), 40, 1, hit) ? hit.point.clone() : new V(x, y, z);
    };
    const at = (d, side) => ground(P.position.x + F.x * d + R.x * side, P.position.y, P.position.z + F.z * d + R.z * side);
    // What the player takes: count the calls, whatever armour does with them.
    const take = P.takeDamage.bind(P);
    P.takeDamage = d => { window.dl.log.playerHits++; window.dl.log.playerDamage += d.amount; return take(d); };
    P.health = P.maxHealth;
    // An unfitted chip drops its effects every frame, so fit the one under test as a player would.
    const rack = ctx.contracts.chips.rack;
    const chip = mode.startsWith('bulwark') ? 'bulwark' : 'decoy';
    rack.openSlot?.();
    rack.grant(chip);
    rack.fit(chip, true);
    const out = { mode };
    if (mode === 'decoy' || mode === 'control') {
      if (mode === 'decoy') {
        const c = ctx.contracts.decoy.spawnAt(at(10, 0), Math.atan2(-F.x, -F.z), false, { hp: 4000, duration: 30 });
        window.dl.clone = c;
        out.decoyHp = c.hp;
      }
      const men = [];
      for (let i = 0; i < 4; i++) men.push(ctx.enemies.spawn('trooper', at(10 + (i - 1.5) * 1.6, 8 + (i % 2) * 1.5)));
      window.dl.men = men;
      out.men = men.length;
    } else {
      if (mode === 'bulwark') {
        const q = ctx.contracts.bulwark;
        q.placeAt(P.position.clone().addScaledVector(F, 3.2), Math.atan2(F.x, F.z), 600, 30);
        window.dl.wall = q.walls[0];
        out.wallHp = q.walls[0].hp;
      }
      const from = at(28, 0);
      from.y += 1.3;
      for (let i = 0; i < 3; i++) {
        const o = from.clone().addScaledVector(R, (i - 1) * 1.4);
        const target = P.position.clone().addScaledVector(R, (i - 1) * 0.8); target.y += 1.1;
        const vel = target.sub(o).normalize().multiplyScalar(30);
        ctx.combat.spawnProjectile({ origin: o, velocity: vel, kind: 'rocket', team: 'enemy', damage: 44, source: 'rocketeer', explosion: { radius: 5, damage: 44, kind: 'enemy', selfDamage: 1 }, lifetime: 5 });
      }
    }
    return out;
  }, MODE);
}
