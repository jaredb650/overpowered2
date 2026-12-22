// Desert Raid on foot: dies at every checkpoint with the section's set pieces already spent, and writes down what comes back. One line a
// section, `wrong` listing anything that is not as the section should open. Start the URL at any beat of the mission.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=desert_raid&autostart=1&beat=the_warren" --script tools/scripts/desert-deaths.mjs --out tools/out/you/deaths.png --w 1200 --h 750 --wait 500 --timeout 300 --quiet
export default async function desertDeaths(page, h) {
  for (let i = 0; i < 240 && !(await page.evaluate(() => window.__op2?.campaign?.runner?.describe?.()?.beat ?? null)); i++) await h.sleep(250);
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
  await page.evaluate(() => {
    const { ctx } = window.__op2, play = ctx.audio.play.bind(ctx.audio);
    window.__loud = [];
    ctx.audio.play = (id, o) => { if (/explosion|crusher_slam|metal_groan|concrete_destroyed|metal_plate_destroyed/.test(id)) window.__loud.push(id); return play(id, o); };
  });
  const out = [];
  for (const beat of ['the_warren', 'pump_yard', 'high_terraces', 'salt_cave', 'the_plane']) {
    // There as the mission would get there, by its own `goto`.
    await page.evaluate(b => { const r = window.__op2.campaign.runner; r.pending = r.mission.beats.findIndex(x => x.id === b); r.flush(); const m = r.mission.marks[r.beat.checkpoint.at].at; const V = window.__op2.ctx.player.position.constructor; window.__op2.ctx.player.teleport(new V(m[0], m[1] + 0.05, m[2]), 0); }, beat);
    await h.sleep(4000);
    // Spend everything the section has, then die in it.
    await page.evaluate(b => {
      const { ctx, desertRaid: d } = window.__op2, foot = d.foot, set = d.setpieces;
      if (b === 'the_warren') { foot.guns.street?.damage(9999, 'grenade'); foot.guns.roof?.widen(3); }
      if (b === 'pump_yard') { set.triggerWaterTowerDrop(); }
      if (b === 'high_terraces') for (const c of ctx.world.objects.destruction.allClusters()) if (/terraces\.tower\.[01]/.test(c.id)) ctx.world.objects.damageExplosivesInRadius(c.center, 4, 4000, 'satchel');
      if (b === 'salt_cave') for (let i = 0; i < 6; i++) foot.lamps.break(i, true);
      if (b === 'the_plane') { window.__op2.campaign.runner.signal('dr:door1_slam'); set.triggerBulkhead1Retreat?.(); }
    }, beat);
    await h.sleep(5000);
    await page.evaluate(() => { const p = window.__op2.ctx.player; if (p.parked) p.unpark?.(0); p.takeDamage({ amount: 1e6, type: 'true', source: 'test' }); });
    for (let i = 0; i < 40 && (await page.evaluate(() => window.__op2.campaign.runner.state)) !== 'down'; i++) { await h.sleep(250); await page.evaluate(() => { const p = window.__op2.ctx.player; if (p.alive) p.takeDamage({ amount: 1e6, type: 'true', source: 'test' }); }); }
    await h.sleep(600);
    await page.evaluate(() => { window.__loud.length = 0; window.__op2.campaign.redeploy(); });
    await h.sleep(5500);
    await h.shot(beat);
    out.push(await page.evaluate(b => {
      const { ctx, desertRaid: d, campaign } = window.__op2, set = d.setpieces, foot = d.foot, r = campaign.runner, desc = r.describe();
      const wrong = [], want = (what, ok) => { if (!ok) wrong.push(what); };
      const later = b !== 'the_warren' && b !== 'pump_yard';
      want('beat', desc.beat === b); want('state', desc.state === 'running'); want('player alive', ctx.player.alive);
      want('gate gone', set.gateBreached && !set.mainGateCollider);
      want('tower', set.towerDropped === later);
      want('street wreck solid', (set.rubbleColliderCount >= 3) === later);
      want('tower stands up straight', later || Math.abs(set.towerPivot.rotation.x) < 0.01);
      want('charges back on', later || set.towerCharges.visible);
      want('sewer dry', set.sewer.fill === 0);
      want('hooks in', !!ctx.world.objects.colliderHitHandler);
      want('lamps lit', foot.lamps.lampsOut === 0); want('cave light', foot.lamps.level === 1);
      want('towers stand', b !== 'high_terraces' || ctx.world.objects.destruction.allClusters().filter(c => /terraces\.tower\.[01]/.test(c.id)).every(c => !c.collapsed));
      want('two guns, whole', b !== 'the_warren' || (foot.guns.roof && !foot.guns.roof.destroyed && foot.guns.street && !foot.guns.street.destroyed && foot.guns.street.occupant));
      want('doors open', desc.doors['plane.door1'] === 1 && desc.doors['plane.door2'] === 1);
      want('Quist', b !== 'the_plane' || (set.quistState === 'wait_ramp' && set.quistNpc?.alive));
      want('one Quist at most', ctx.enemies.alive.filter(e => e.char.root.userData.desertQuist).length <= 1);
      // They hold the gorge outside the cave, and the plane is past it.
      want('fireteam', b === 'the_plane' || d.airAndSquads.aliveFriendlies >= 3);
      // (Jumping from section to section here leaves the ones before unticked; played through, each is ticked as it is left.)
      want('an objective', desc.objectives.length >= 1);
      want('men', ctx.enemies.alive.filter(e => !e.scriptedNpc).length >= 4);
      want(`quiet (${window.__loud})`, window.__loud.filter(s => /slam|groan/.test(s)).length === 0);
      const p = ctx.player.position;
      return { beat: b, wrong, at: [p.x, p.y, p.z].map(n => +n.toFixed(1)), men: ctx.enemies.alive.length, friends: d.airAndSquads.aliveFriendlies, objectives: desc.objectives, loud: [...window.__loud] };
    }, beat));
  }
  return { out, errors };
}
