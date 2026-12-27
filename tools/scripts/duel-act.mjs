// One move of a swordsman, seen by the player it is aimed at (docs/notes/duelists.md), as a tools/sheet.mjs --script:
//   WHO=retainer ACT=kesa,gyaku,yoko GAP=3 node tools/sheet.mjs --port <PORT> --url "/?map=range" --script tools/scripts/duel-act.mjs \
//     --frames 48 --every 32 --pick 24 --out tools/out/<job>/kesa.png --video tools/out/<job>/kesa.mp4
// PARRY=1 turns the first blow. GUARD=1 holds the guard up all through. DRAWN=1: the katana is out of its sheath from the start. SHOOT=1 fires a burst at him. SECOND=1: blade alight.
const env = (k, d) => process.env[k] ?? d;
const O = { who: env('WHO', 'retainer'), acts: env('ACT', 'kesa').split(','), gap: Number(env('GAP', '3')), parry: env('PARRY', '0') === '1', shoot: env('SHOOT', '0') === '1', second: env('SECOND', '0') === '1', blade: env('BLADE', 'sword'), guard: env('GUARD', '0') === '1', drawn: env('DRAWN', '0') === '1' };
export default async function act(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.evaluate(() => { window.__loaded = false; window.__op2.ctx.characters.load(['ot_retainer', 'ot_incumbent']).then(() => { window.__loaded = true; }); });
  for (let i = 0; i < 200 && !(await page.evaluate(() => window.__loaded)); i++) await h.sleep(100);
  await page.evaluate(O => {
    const lab = window.__lab, { ctx } = window.__op2, P = ctx.player, V = P.position.constructor;
    lab.settings.god = false;
    P.modifiers.invulnerable = false;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    P.teleport(new V(0, 0.1, 4), 0);
    P.yaw = 0; P.pitch = -0.04;
    lab.draw(O.shoot ? 'smg' : O.blade);
    const st = document.createElement('style');
    st.textContent = '.lab-hint, .lab-read, .lab-readout, [class*="lab-"] { visibility: hidden !important; }';
    document.head.append(st);
    if (O.drawn || O.guard) ctx.weapons.katanaSheath.state = 'drawn';
    if (O.guard) ctx.input.simulate('aim', true);
    const d = (window.__d = lab.spawner.duelist(O.who, 'on', new V(0, 0, 4 - O.gap)));
    d.fencer.state = 'stalk';
    d.fencer.rest = 1e9;
  }, O);
  await h.sleep(900);
  await page.evaluate(O => {
    const { ctx } = window.__op2, P = ctx.player, d = window.__d, f = d.fencer;
    if (O.second) { f.second = true; d.kindled(); }
    P.teleport(d.e.position.clone().set(0, 0.1, 4), 0);
    if (!O.shoot) { f.queue = O.acts.slice(1); f.begin(O.acts[0]); }
    else { f.rest = 1e9; ctx.input.simulate('fire', true); }
    const tick = () => {
      requestAnimationFrame(tick);
      if (P.health < 60) P.heal(100, false);
      const s = f.data?.strikes.find(k => k.at > f.t);
      if (O.parry && s && s.at - f.t < 0.1) { ctx.input.simulate('aim', true); O.parry = false; setTimeout(() => ctx.input.simulate('aim', false), 40); }
      const to = d.e.center.clone().sub(P.eye);
      P.yaw = Math.atan2(-to.x, -to.z); P.pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
    };
    requestAnimationFrame(tick);
  }, O);
}
