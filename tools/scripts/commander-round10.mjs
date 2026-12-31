// Round 10 of Endless Humans as a player gets it: nobody calls the Commander, he comes when the round says so. Checks that he is the green
// exosuit and never a Juggernaut, that the suit breaks, that he is thrown clear and marked, and that he can be executed with the melee key.
//
//   node tools/shot.mjs --port <yours> --w 1440 --h 900 --dpr 1 --wait 500 --timeout 300 \
//     --url "/?contract=outpost&map=killhouse&autostart=1&dev=1&cmdwave=10" --script tools/scripts/commander-round10.mjs --out tools/out/<you>/r10.png
import { breakSuit } from './lib/commander-exo.mjs';

export default async function round10(page, h) {
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await page.evaluate(fn)) return true; await h.sleep(150); } throw new Error(what); };
  await until(() => window.__op2?.game?.state === 'playing', 120000, 'never started');
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    window.__r = { jugs: 0, attacks: {}, barks: [], executed: 0 };
    ctx.events.on('commander:bark', b => window.__r.barks.push(b.id));
    const take = ctx.player.takeDamage.bind(ctx.player);
    window.__r.hurt = 0; window.__r.sources = {};
    ctx.player.takeDamage = d => { window.__r.sources[d.source] = (window.__r.sources[d.source] ?? 0) + d.amount; if (/command|exo|bastion/i.test(d.source ?? '')) window.__r.hurt += d.amount; return take(d); };
    ctx.events.on('execution:start', () => window.__r.executed++);
    setInterval(() => {
      if (!window.__mortal) ctx.player.maxHealth = ctx.player.health = 1e6;
      if (ctx.enemies.alive.some(e => e.id === 'juggernaut')) window.__r.jugs++;
      const a = ctx.enemies.outpost.commander.person.exo?.attack; if (a) window.__r.attacks[a] = (window.__r.attacks[a] ?? 0) + 1;
    }, 100);
  });
  await until(() => window.__op2.ctx.enemies.outpost.commander.person.exo?.targetable === true, 120000, 'he never came down');
  const face = d => page.evaluate(d => { const { ctx } = window.__op2, x = ctx.enemies.outpost.commander.person, at = (x.body ?? x.exo).position, p = ctx.player.position; const v = p.clone().sub(at).setY(0).normalize(); if (d) { const s = p.clone(); if (ctx.world.nav.nearest(at.clone().addScaledVector(v, d), 6, s)) ctx.player.teleport(s.setY(s.y + 0.05), 0); } const e = ctx.player.eye; const y = at.y + (x.body ? 0.4 : 1.8) - e.y, dx = at.x - ctx.player.position.x, dz = at.z - ctx.player.position.z; ctx.player.yaw = Math.atan2(-dx, -dz); ctx.player.pitch = Math.atan2(y, Math.hypot(dx, dz)); }, d);
  await h.sleep(1500); await face(14); await h.sleep(400); await h.shot('suit');
  // Each phase of him for a while, with the player standing in the open: what he does, how much it hurts and how far off he keeps.
  const phases = [];
  for (const [phase, share] of [[1, 1], [2, 0.6], [3, 0.3]]) {
    await page.evaluate(share => { const x = window.__op2.ctx.enemies.outpost.commander.person.exo; x.health = x.maxHealth * share; window.__r.attacks = {}; window.__r.hurt = 0; }, share);
    for (let i = 0; i < 18; i++) { await h.sleep(1000); await face(i === 8 ? 7 : 0); if (i === 6) await h.shot(`phase${phase}`); }
    phases.push(await page.evaluate(() => { const { ctx } = window.__op2, x = ctx.enemies.outpost.commander.person.exo; return { phase: x.phase, attacks: { ...window.__r.attacks }, hurtByHim: Math.round(window.__r.hurt), metres: +x.position.distanceTo(ctx.player.position).toFixed(1) }; }));
  }
  const did = new Set(phases.flatMap(p => Object.keys(p.attacks)));
  const missing = ['minigun_burst', 'shield_brace', 'shield_bash', 'shockwave_stomp'].filter(a => !did.has(a));
  if (![...did].some(a => /mortar|barrage/.test(a))) missing.push('mortars');
  await breakSuit(page, h.sleep);
  await h.sleep(500); await face(5); await h.sleep(400); await h.shot('thrown');
  const pilot = await page.evaluate(() => { const b = window.__op2.ctx.enemies.outpost.commander.person.body; return { id: b.id, health: b.health }; });
  // Nobody else near, so the key is his.
  await page.evaluate(() => { const m = window.__op2.ctx.enemies, b = m.outpost.commander.person.body; m.outpost.waves.phase = 'clearing'; for (const e of [...m.alive]) if (e !== b) m.withdraw(e); });
  await h.sleep(600); await face(1.5); await h.sleep(500); await h.shot('prompt');
  const prompt = await page.evaluate(() => document.body.innerText.match(/\[[^\]]+\] Execute/)?.[0] ?? null);
  await page.evaluate(() => window.__op2.ctx.input.simulate('melee', true)); await h.sleep(90);
  await page.evaluate(() => window.__op2.ctx.input.simulate('melee', false));
  await h.sleep(900); await h.shot('execute');
  await until(() => window.__op2.ctx.enemies.outpost.commander.person.dead, 20000, 'he did not die');
  await h.sleep(1500); await h.shot('after');
  const words = await page.evaluate(() => document.querySelector('.cmd-text')?.innerText);
  return { ok: missing.length === 0 && errors.length === 0, missing, phases, pilot, prompt, words, ...(await page.evaluate(() => window.__r)), errors };
}
