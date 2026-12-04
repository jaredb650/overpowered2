// The Tallow zombies die on the Crucible map: each type, one body each killed by a head shot, a leg taken off then a body shot,
// and a rocket blast. Prints page errors, the gore counts and any body that will not die; takes a still of what is left.
//   node tools/shot.mjs --port <yours> --url "/?contract=crucible&autostart=1" --script tools/scripts/tallow-deaths.mjs \
//     --out tools/out/<you>/deaths.png --dpr 2 --w 1440 --h 900 --wait 500
const TYPES = (process.env.TALLOW_TYPES ?? 'turned_bailiff,hound,spitter,bloater,lurker,howler,butcher').split(',');
export default async function run(page, h) {
  const errors = [];
  page.on('pageerror', err => errors.push(String(err.stack ?? err).slice(0, 600)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 600)); });
  await page.waitForFunction(() => globalThis.__op2?.game?.state === 'playing' && globalThis.__op2.ctx.waves, null, { timeout: 120000 });
  const res = await page.evaluate(async TYPES => {
    const { ctx } = window.__op2;
    const frame = () => new Promise(r => requestAnimationFrame(r));
    const world = async s => { const end = ctx.time.elapsed + s; while (ctx.time.elapsed < end) await frame(); };
    ctx.waves.nextWaveIn = 1e9;
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    const V = p.position.constructor;
    const f = new V(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const r = new V(f.z, 0, -f.x);
    const out = [];
    const hit = (e, region, amount, type = 'bullet', source = 'smg') => {
      const bone = e.char.rig.regionBone?.[region] ?? e.char.rig.bones.findIndex(b => b.region === region);
      const at = bone >= 0 ? e.char.bones[bone].getWorldPosition(new V()) : e.center.clone();
      ctx.enemies.applyDamage(e, { amount, type, point: at, dir: f.clone(), force: 5, source, bone: Math.max(0, bone), region });
    };
    for (let t = 0; t < TYPES.length; t++) {
      const id = TYPES[t];
      const put = (k) => {
        const at = p.position.clone().addScaledVector(f, 10 + k * 4).addScaledVector(r, (t - (TYPES.length - 1) / 2) * 3.2);
        at.y = ctx.world.nav.groundHeight(at.x, at.y + 3, at.z);
        const e = ctx.enemies.spawn(id, at);
        e.attacks = [];
        return e;
      };
      const a = put(0), b = put(1), c = put(2);
      await world(0.4);
      const row = { id, models: [a, b, c].map(e => e?.char.archetype) };
      try { hit(a, 'head', 5000); } catch (err) { row.headThrew = String(err).slice(0, 200); }
      try { hit(b, 'legL', 400); await world(0.6); row.legsAfterLegShot = b.maim?.legs; row.severed = [...b.char.severed]; hit(b, 'chest', 5000); } catch (err) { row.legThrew = String(err).slice(0, 200); }
      try { ctx.combat.explode(c.center.clone(), { radius: 3, damage: 3000, kind: 'rocket', source: 'rocket', team: 'player' }); } catch (err) { row.blastThrew = String(err).slice(0, 200); }
      await world(0.3);
      row.dead = [a, b, c].map(e => !e.alive);
      out.push(row);
    }
    await world(2.5);
    return { rows: out, alive: ctx.enemies.alive.map(e => e.id), dying: ctx.enemies.dying?.length, gore: ctx.gore.stats?.() };
  }, TYPES);
  await h.shot('after');
  console.error('[deaths]', JSON.stringify({ ...res, errors: errors.slice(0, 8) }));
  return res;
}
