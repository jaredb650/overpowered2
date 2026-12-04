// One man point blank: a Trooper SOLO_D m ahead (default 3), shot in the chest with the Mattock SOLO_REPS times (default 5), and
// how far and how fast his body was thrown (the lab overlay's `lastThrow`). SOLO_PATCH='{"pellets":13,...}' patches the row first
// (to compare against old numbers on the same build).
//   node tools/shot.mjs --port 5281 --url "/?map=range" --script tools/scripts/mattock-solo-throw.mjs --out tools/out/mattock-wall/solo.png
const D = Number(process.env.SOLO_D ?? 3);
const REPS = Number(process.env.SOLO_REPS ?? 5);
// The lane: SOLO_X=37 is the range's open one (its middle has a wall at 20 m that stops a long throw).
const X = Number(process.env.SOLO_X ?? 0);
const PATCH = process.env.SOLO_PATCH ? JSON.parse(process.env.SOLO_PATCH) : null;
// SOLO_MODS=mattockSlug fits mods first.
const MODS = (process.env.SOLO_MODS ?? '').split(',').filter(Boolean);
// SOLO_MODPATCH='{"mattockSlug":{"pierce":0}}' patches mods' rows in the page first.
const MODPATCH = process.env.SOLO_MODPATCH ? JSON.parse(process.env.SOLO_MODPATCH) : null;

export default async function soloThrow(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.evaluate(async PATCH => {
    if (!PATCH) return;
    const { WEAPONS } = await import('/src/weapons/data.ts');
    Object.assign(WEAPONS.mattock, PATCH);
  }, PATCH);
  if (MODPATCH) {
    await page.evaluate(async MODPATCH => {
      const { MODS } = await import('/src/weapons/mods.ts');
      for (const [id, p] of Object.entries(MODPATCH)) Object.assign(MODS[id].patch, p);
    }, MODPATCH);
  }
  const out = [];
  for (let r = 0; r < REPS; r++) {
    await page.evaluate(({ D, MODS, X }) => {
      const lab = window.__lab;
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      const P = ctx.player;
      P.modifiers.invulnerable = true;
      ctx.enemies.reset();
      lab.spawner.clearBodies();
      P.teleport(new V(X, 0.1, 0), 0);
      const w = ctx.weapons;
      w.give('mattock');
      w.switchTo('mattock');
      for (const id of [...w.fitted]) if (id.startsWith('mattock')) w.fitMod(id, false);
      for (const id of MODS) { w.grantMod(id); w.fitMod(id, true); }
      w.refillMagazines();
      window.__man = lab.spawner.place('trooper', new V(X, 0, -D), 'off');
      window.__aim = () => { P.teleport(new V(X, 0.1, 0), 0); P.velocity.set(0, 0, 0); P.yaw = 0; P.pitch = Math.atan2(1.25 - P.eye.y, D); };
      window.__aim();
    }, { D, MODS, X });
    await h.sleep(1100);
    await page.evaluate(() => { window.__aim(); window.__op2.ctx.input.simulate('fire', true); });
    await h.sleep(40);
    await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
    await h.sleep(2200);
    out.push(await page.evaluate(() => {
      const t = window.__lab.overlay.lastThrow;
      return { dead: !window.__man.alive, metres: +(t?.distance ?? 0).toFixed(1), peak: +(t?.peakSpeed ?? 0).toFixed(1), up: +(t?.peakHeight ?? 0).toFixed(1), gibbed: !!t?.gibbed };
    }));
  }
  const avg = k => +(out.reduce((a, o) => a + o[k], 0) / out.length).toFixed(1);
  const res = { D, killed: out.filter(o => o.dead).length + '/' + out.length, metres: avg('metres'), peak: avg('peak'), each: out.map(o => `${o.metres}m@${o.peak}${o.gibbed ? 'g' : ''}`).join(' ') };
  console.log(JSON.stringify(res));
  return res;
}
