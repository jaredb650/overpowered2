// The Pound of Flesh choke's test (owner, 2026-12-04: "a pound of flesh" into one man). On the Test Range, one body (AI off)
// stands at each distance in BEAM_D and one Mattock pull is fired at its middle, BEAM_REPS times per build. Two numbers a
// distance: `dmg`, the damage one pull's pellets deliver to a body made too tough to die (its health set to 100,000, so
// nothing is cut off by a kill; summed at EnemyManager.applyDamage, before armour), and `killed`, how many of the pulls killed the body at its own health. The body is a Trooper, or a boss
// (the Juggernaut) with BEAM_BOSS=1: for him `pulls` is how many pulls his own health takes at that damage.
//
//   BEAM_BUILDS="round:,choke:mattockPound,fantasy:mattockLong+mattockPound+mattockFlechette" \
//     node tools/shot.mjs --port 5293 --url "/?map=range" --script tools/scripts/mattock-beam.mjs --out tools/out/mattock-wall/beam.png
const DISTS = (process.env.BEAM_D ?? '10,20,30').split(',').map(Number);
const REPS = Number(process.env.BEAM_REPS ?? 5);
const BOSS = process.env.BEAM_BOSS === '1';
// The lane: the range's middle has a wall at 20 m; x 35 to 40 is open past 45 m.
const X = Number(process.env.BEAM_X ?? 37);
const BUILDS = (process.env.BEAM_BUILDS ?? 'round:,choke:mattockPound,fantasy:mattockLong+mattockPound+mattockFlechette')
  .split(',').map(s => { const [name, list] = s.split(':'); return [name, list ? list.split('+') : []]; });

export default async function beam(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  // Every hit's damage on the target as the pellets deliver it (before armour and the boss's own per-hit cap).
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.player.modifiers.invulnerable = true;
    const apply = ctx.enemies.applyDamage;
    window.__dealt = 0;
    ctx.enemies.applyDamage = function (e, d) {
      if (e === window.__target) window.__dealt += d.amount;
      return apply.call(this, e, d);
    };
  });
  const setup = (mods, D, tough) => page.evaluate(({ mods, D, tough, BOSS, X }) => {
    const lab = window.__lab;
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const P = ctx.player;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    P.teleport(new V(X, 0.1, 0), 0);
    const w = ctx.weapons;
    w.give('mattock');
    w.switchTo('mattock');
    for (const id of [...w.fitted]) if (id.startsWith('mattock')) w.fitMod(id, false);
    for (const id of mods) { w.grantMod(id); w.fitMod(id, true); }
    // A full magazine every pull: two pulls a rep would empty it, and the reload would eat the next pull.
    w.refillMagazines();
    const e = lab.spawner.place(BOSS ? 'juggernaut' : 'trooper', new V(X, 0, -D), 'off');
    if (!e) return null;
    window.__target = e;
    window.__dealt = 0;
    window.__own = e.maxHealth;
    if (tough) { e.maxHealth = 100000; e.health = 100000; }
    // The chest by height (the body's own centre, read the frame it is placed, can still be a pooled body's last one).
    const aimY = BOSS ? 2.1 : 1.25;
    window.__aim = () => {
      // The last kill's body can still be flying through the lane: clear it again just before the pull.
      lab.spawner.clearBodies();
      P.teleport(new V(X, 0.1, 0), 0);
      P.velocity.set(0, 0, 0);
      P.yaw = 0;
      P.pitch = Math.atan2(aimY - P.eye.y, D);
    };
    window.__aim();
    return e.health;
  }, { mods, D, tough, BOSS, X });
  // A pooled body can come back where the last pull threw it (sunk in the floor, a metre aside): place it again until it
  // stands on its mark.
  const ready = async (mods, D, tough) => {
    for (let k = 0; k < 4; k++) {
      await setup(mods, D, tough);
      await h.sleep(1100);
      const ok = await page.evaluate(({ X, D }) => {
        const p = window.__target.position;
        return Math.abs(p.y) < 0.25 && Math.hypot(p.x - X, p.z + D) < 0.3;
      }, { X, D });
      if (ok) return;
    }
  };
  const pull = async () => {
    await page.evaluate(() => window.__aim());
    await h.sleep(40);
    await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
    await h.sleep(40);
    await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
    await h.sleep(600);
    return page.evaluate(() => ({ alive: window.__target.alive, dealt: window.__dealt, health: window.__target.health, own: window.__own }));
  };

  const rows = [];
  for (const [name, mods] of BUILDS) {
    // One pull first that is not counted: shaders, pools.
    await setup(mods, 10, true);
    await h.sleep(300);
    await pull();
    for (const D of DISTS) {
      const dmg = [];
      let killed = 0, own = 0;
      for (let r = 0; r < REPS; r++) {
        // Past the pump of the last pull (0.95 s) before this one.
        await ready(mods, D, true);
        if (r === 0) await h.shot(`${name}-${D}m`);
        const res = await pull();
        dmg.push(res.dealt);
        own = res.own;
        if (!BOSS) {
          await ready(mods, D, false);
          if (!(await pull()).alive) killed++;
        }
      }
      const mean = dmg.reduce((a, b) => a + b, 0) / dmg.length;
      const row = { build: name, D, body: BOSS ? 'juggernaut' : 'trooper', health: Math.round(own), dmg: Math.round(mean), each: dmg.map(Math.round).join(' ') };
      if (BOSS) row.pulls = mean > 0 ? Math.ceil(own / mean) : 'never';
      else row.killed = `${killed}/${REPS}`;
      rows.push(row);
      console.log(JSON.stringify(row));
    }
  }
  return rows;
}
