// Scramble proofs on the Test Range (docs/proposals/implants-v2.md, section 2). Run through shot.mjs or sheet.mjs:
//
//   node tools/sheet.mjs --port <yours> --url "/?map=range" --script tools/scripts/scramble-proof.mjs --frames 24 --every 400 --out <sheet.png>
//   SCRAMBLE_STEP=wall   a Scrambled man (berserk) runs round the range's wall run to his own squadmate on the far side
//   SCRAMBLE_STEP=panic  a panicking man runs about beside the wall
//   SCRAMBLE_STEP=tank   a tank Scramble turns allied turns its turret on enemy soldiers while the player stands in the open
//   SCRAMBLE_STEP=air    a gunship turned allied strafes enemy soldiers while the player stands in the open
//
// The script only sets the scene and fires the chip; every move after that is the game's own.
export default async function scrambleProof(page, h) {
  const step = process.env.SCRAMBLE_STEP ?? 'wall';
  await page.waitForFunction(() => window.__op2?.ctx?.enemies && window.__op2.game.state === 'playing', null, { timeout: 100000 });
  const look = (px, py, pz, tx, ty, tz) => page.evaluate(([px, py, pz, tx, ty, tz]) => {
    const { player } = window.__op2.ctx;
    player.teleport(player.position.clone().set(px, py, pz));
    const dx = tx - px, dy = ty - (py + 1.6), dz = tz - pz;
    player.yaw = Math.atan2(-dx, -dz);
    player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  }, [px, py, pz, tx, ty, tz]);
  // A man who stands where he is put and does not shoot until he is scrambled.
  const man = (x, z, dummy = true, still = true) => page.evaluate(([x, z, dummy, still]) => {
    const { ctx } = window.__op2;
    const e = ctx.enemies.spawn('trooper', ctx.player.position.clone().set(x, 0, z));
    // Stands where he is put (no AI, no walking) until the proof scrambles him.
    if (dummy) { e.dummy = true; if (still) { e.scriptedNpc = true; e.mode = 'hold'; } }
    return e.uid;
  }, [x, z, dummy, still]);
  await page.evaluate(() => { window.__op2.ctx.player.invulnerable = true; });
  // Count every round the machine fires, by side, and watch the men and the player, while it is scrambled and after.
  const fight = async (pick, outcome) => {
    await page.evaluate(([outcome]) => {
      const { ctx } = window.__op2;
      window.__fired = { projectile: {}, ray: {} };
      const count = (kind, spec) => { const k = `${spec.team}/${spec.source}`; window.__fired[kind][k] = (window.__fired[kind][k] ?? 0) + 1; };
      const sp = ctx.combat.spawnProjectile.bind(ctx.combat);
      ctx.combat.spawnProjectile = spec => { if (!String(spec.source).startsWith('trooper')) count('projectile', spec); return sp(spec); };
      const fr = ctx.combat.fireRay.bind(ctx.combat);
      ctx.combat.fireRay = (o, d, spec) => { if (spec.team === 'enemy' || String(spec.source).startsWith('scramble_')) count('ray', spec); return fr(o, d, spec); };
      ctx.contracts.scramble.scrambleVehicle(window.__veh, outcome);
    }, [outcome]);
    if (!process.env.SCRAMBLE_TRACE) return;
    for (let i = 0; i < 17; i++) {
      await h.sleep(1000);
      const r = await page.evaluate(() => {
        const { ctx } = window.__op2;
        const men = ctx.enemies.alive.filter(e => e.dummy).map(e => Math.round(e.health));
        return { allied: !!window.__veh.allied, men, playerHp: ctx.player.health, fired: window.__fired };
      });
      console.log(`${i + 1}s ${JSON.stringify(r)}`);
    }
  };


  if (step === 'wall' || step === 'panic') {
    await look(Number(process.env.SCRAMBLE_VX ?? -9), 0, Number(process.env.SCRAMBLE_VZ ?? 15), -12, 1.2, 0);
    const ids = step === 'wall' ? [await man(-16, 7, false), await man(-16, -5)] : [await man(-17, 7, false)];
    await h.sleep(300);
    await page.evaluate(([id, outcome]) => {
      const { ctx } = window.__op2;
      const e = ctx.enemies.alive.find(x => x.uid === id);
      ctx.contracts.scramble.scrambleInfantry(e, outcome);
      window.__scr = { id };
    }, [ids[0], step === 'wall' ? 'berserk_squad' : 'wild_panic']);
    if (process.env.SCRAMBLE_TRACE) {
      // Numbers instead of pictures: where he is every 250 ms, and whether the straight line from the last place to this one
      // crossed solid world (a wall) by the physics world's own ray.
      const trace = [];
      let last = null;
      let crossed = 0;
      for (let i = 0; i < 44; i++) {
        await h.sleep(250);
        const r = await page.evaluate(([id, last]) => {
          const { ctx } = window.__op2;
          const e = ctx.enemies.alive.find(x => x.uid === id);
          if (!e) return null;
          const at = [e.position.x, e.position.y, e.position.z];
          let hit = false;
          if (last) {
            const o = e.position.clone().set(last[0], last[1] + 1, last[2]);
            const d = e.position.clone().set(at[0], at[1] + 1, at[2]).sub(o);
            const len = d.length();
            if (len > 0.05) hit = ctx.physics.raycast(o, d.multiplyScalar(1 / len), len) !== null;
          }
          const b = ctx.enemies.alive.find(x => x.uid !== id);
          return { at, hit, mode: e.mode, scripted: e.scriptedNpc, buddy: b ? `${b.position.x.toFixed(1)},${b.position.z.toFixed(1)} hp ${Math.round(b.health)}` : 'dead' };
        }, [ids[0], last]);
        if (!r) break;
        if (r.hit) crossed++;
        last = r.at;
        trace.push(`${(i * 0.25 + 0.25).toFixed(2)}s (${r.at[0].toFixed(1)}, ${r.at[1].toFixed(2)}, ${r.at[2].toFixed(1)}) ${r.mode} | squadmate ${r.buddy}${r.hit ? ' CROSSED A WALL' : ''}`);
      }
      console.log(trace.join('\n'));
      console.log(JSON.stringify({ step, wallCrossings: crossed }));
    }
    return;
  }

  // Machines: the player stands in the open, soldiers stand off to the side and further out, the machine is scrambled at once.
  await look(0, 0, 14, 0, 1.2, 0);
  const placeMen = async () => { // Hostile men (a scripted man is never a Scramble target): `dummy` keeps them where they stand.
    for (const [x, z] of [[-14, -4], [-8, -14], [8, -12], [14, -4]]) await man(x, z, true, false); };
  if (step === 'tank') {
    await page.evaluate(() => {
      const { ctx } = window.__op2;
      const v = ctx.enemies.vehicles.spawnGround('tank', { x: 0, y: 0, z: 2, route: [], tag: null, crew: [], crewTag: null, holds: true, holdYaw: NaN, parked: false });
      v.drive.yaw = Math.PI;
      window.__tank = v;
      window.__veh = v;
    });
    await placeMen();
    await h.sleep(300);
    await fight(null, 'vehicle_allied');
    return;
  }
  if (step === 'air') {
    await placeMen();
    await page.evaluate(() => {
      const { ctx } = window.__op2;
      const p = ctx.player.position.clone().set(0, 14, 4);
      ctx.enemies.vehicles.spawnChopper(p, [p.clone().set(0, 14, -6)], null);
      window.__heli = ctx.enemies.vehicles.live.find(v => v.def.kind === 'chopper');
    });
    await h.sleep(300);
    await page.evaluate(() => { window.__veh = window.__heli; });
    await fight(null, 'aircraft_allied');
  }
}
