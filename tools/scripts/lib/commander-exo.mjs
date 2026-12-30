// Round 10's Commander for a proof: down he comes in the exosuit, the suit is broken, and the man thrown clear of it is left on his knees.
// `person.body` is that man; until the suit is broken there is only `person.exo`.
const him = () => (window.__op2?.ctx ?? window.__ctx).enemies.outpost.commander.person;

async function until(page, fn, sleep, ms, what) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await page.evaluate(fn)) return; await sleep(200); }
  throw new Error(`the Commander: ${what} (${JSON.stringify(await page.evaluate(`(${him})()`).then(() => page.evaluate(`(() => { const p = (${him})(); return { stage: p.exo?.stage, health: p.exo?.health, dead: p.dead, body: !!p.body }; })()`)))})`);
}

/** Calls him and waits until he is on the floor and can be hurt. */
export async function callHim(page, sleep) {
  await page.evaluate(`(${him})().summon()`);
  await until(page, `(${him})().exo?.targetable === true`, sleep, 40000, 'never came down');
}

/** Breaks the suit by a hit on the cockpit, and waits for the man. */
export async function breakSuit(page, sleep) {
  await page.evaluate(`(() => { const x = (${him})().exo; x.health = 1; x.shieldState = 'sheared'; x.hitFrom({ zone: 'cockpit', amount: 60, point: x.position.clone().setY(x.position.y + 2), heavy: true, explosive: false }); })()`);
  await until(page, `(${him})().body?.alive === true`, sleep, 30000, 'was never thrown clear of the suit');
}

export async function bringHimToHisKnees(page, sleep) {
  await callHim(page, sleep);
  await breakSuit(page, sleep);
}

/** A burst from this page's own gun at the man on the floor. He is curled up: the kit's `fireAt` aims at a standing man's chest and goes over him. */
export async function shootHim(page, uid, ms, sleep) {
  const aim = () => page.evaluate(uid => {
    const { ctx, game } = window.__op2; const e = ctx.enemies.alive.find(x => x.uid === uid);
    if (!e) return;
    const dx = e.position.x - ctx.player.eye.x, dy = e.position.y + 0.4 - ctx.player.eye.y, dz = e.position.z - ctx.player.eye.z;
    ctx.player.yaw = Math.atan2(-dx, -dz); ctx.player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    game.setState('playing');
  }, uid);
  await aim();
  await page.evaluate(() => { const { ctx } = window.__op2; ctx.weapons.refillMagazines(); ctx.input.simulate('fire', true); });
  for (const end = Date.now() + ms; Date.now() < end;) { await sleep(80); await aim(); }
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
}
