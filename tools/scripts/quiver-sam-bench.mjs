// Badlands SAM vs Plain Quiver jet hit-rate benchmark!
// Loads real Badlands mode (`/?map=badlands&autostart=1`), spawns real Badlands AI combat jets
// (hornet, harrier, warthog, raptor), and runs 10 plain Quiver salvos vs 10 SAM shots against
// evading jets, recording exact locks, hits, kills, and saving an intercept screenshot.
//
// Usage:
//   node tools/shot.mjs --port 5281 --dpr 2 --w 1440 --h 900 --wait 4000 --timeout 420 \
//     --url "/?map=badlands&autostart=1" --script tools/scripts/quiver-sam-bench.mjs \
//     --out tools/out/quiver-fx/sam-intercept.png
export default async function quiverSamBench(page, h) {
  await page.waitForFunction(() => !!window.__op2?.ctx?.waves && window.__op2.game.state === 'playing', null, { timeout: 120000 });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const now = () => ev(() => window.__op2.ctx.time.elapsed);
  const after = async s => {
    const target = (await now()) + s;
    while (await now() < target) await h.sleep(25);
  };

  // Make player invulnerable & pause wave churn so only our benchmarked jets fly.
  await ev(() => {
    const { ctx } = window.__op2;
    ctx.player.modifiers.invulnerable = true;
    ctx.weapons.give('quiver');
    ctx.weapons.switchTo('quiver');
    ctx.weapons.modifiers.bottomlessMag = false;
    // Place player on open high ground with clean 360-degree sky sightlines.
    ctx.player.teleport(ctx.player.position.clone().set(0, 2, 0), 0);
  });
  await after(1.0);

  const KINDS = ['hornet', 'harrier', 'warthog', 'hornet', 'raptor', 'hornet', 'harrier', 'warthog', 'hornet', 'raptor'];
  const TRIALS = Number(process.env.SAM_TRIALS ?? 10);

  const runSuite = async (label, mods) => {
    const trials = [];
    let shotSaved = false;

    for (let i = 0; i < TRIALS; i++) {
      const kind = KINDS[i % KINDS.length];
      // Clear any leftover jets/projectiles, fit weapon, spawn one fresh Badlands AI jet!
      const spawned = await ev(([modList, jetKind, idx]) => {
        const { ctx } = window.__op2;
        const jets = ctx.waves.jets;
        // Clear previous jets
        for (const j of [...jets.enemies]) {
          ctx.enemies.vehicles?.removeExtra?.(j);
          j.dispose();
        }
        jets.enemies.length = 0;
        ctx.combat.projectiles.reset?.();
        ctx.input.simulate('fire', false);
        ctx.input.simulate('aim', false);

        const w = ctx.weapons;
        w.give('quiver');
        w.switchTo('quiver');
        for (const id of [...w.fitted]) w.fitMod(id, false);
        for (const id of modList) { w.grantMod(id); w.fitMod(id, true); }
        w.refillMagazines();

        const jet = jets.spawnJet(jetKind, 8);
        // Position jet on an active crossing/attack pass 170–260 m away so both plain and SAM can lock it.
        const ang = (idx * 0.72) % (Math.PI * 2);
        const dist = 175 + (idx % 3) * 32;
        const alt = 58 + (idx % 3) * 18;
        jet.position.set(Math.cos(ang) * dist, alt, Math.sin(ang) * dist);
        jet.center.copy(jet.position);
        // Cross perpendicular-ish to the player at cruising speed (evasive real Badlands flight)
        const tx = -Math.sin(ang);
        const tz = Math.cos(ang);
        jet.yaw = Math.atan2(-tx, -tz);
        jet.pitch = 0;
        jet.velocity.set(tx * jet.speed, 0, tz * jet.speed);
        window.__benchJet = jet;
        return { kind: jet.kind, maxHealth: jet.maxHealth, speed: Math.round(jet.speed), dist: Math.round(dist) };
      }, [mods, kind, i]);

      await after(0.25);

      // Continuously aim at the flying jet while painting a lock!
      let locked = false;
      await ev(() => window.__op2.ctx.input.simulate('fire', true));
      for (let t = 0; t < 24; t++) {
        const st = await ev(() => {
          const { ctx } = window.__op2;
          const j = window.__benchJet;
          if (!j || !j.alive) return { alive: false, marks: 0 };
          const p = ctx.player;
          const dx = j.center.x - p.eye.x;
          const dy = j.center.y - p.eye.y;
          const dz = j.center.z - p.eye.z;
          p.yaw = Math.atan2(-dx, -dz);
          p.pitch = Math.atan2(dy, Math.hypot(dx, dz));
          const paint = ctx.weapons.paint;
          return { alive: true, marks: paint?.marks?.length ?? 0, max: paint?.max ?? 0, dist: Math.hypot(dx, dy, dz) };
        });
        if (!st.alive) break;
        if (st.marks > 0 && (st.marks >= st.max || t >= 10)) { locked = true; break; }
        await after(0.06);
      }

      const hpBefore = await ev(() => window.__benchJet?.health ?? 0);
      await ev(() => window.__op2.ctx.input.simulate('fire', false));

      // Follow the jet & missiles for up to 5.5 s
      let hit = false;
      let killed = false;
      let minDist = Infinity;
      for (let step = 0; step < 55; step++) {
        await after(0.1);
        const st = await ev(() => {
          const { ctx } = window.__op2;
          const j = window.__benchJet;
          const p = ctx.player;
          if (j) {
            const dx = j.center.x - p.eye.x;
            const dy = j.center.y - p.eye.y;
            const dz = j.center.z - p.eye.z;
            p.yaw = Math.atan2(-dx, -dz);
            p.pitch = Math.atan2(dy, Math.hypot(dx, dz));
          }
          let nearest = Infinity;
          for (const pr of ctx.combat.projectiles.active) {
            if (pr.team === 'player' && j) {
              const d = pr.position.distanceTo(j.center);
              if (d < nearest) nearest = d;
            }
          }
          return {
            alive: !!j?.alive,
            hp: j?.health ?? 0,
            active: ctx.combat.projectiles.active.filter(pr => pr.team === 'player').length,
            nearest,
          };
        });
        if (st.nearest < minDist) minDist = st.nearest;
        if (st.hp < hpBefore) hit = true;
        if (!st.alive) {
          killed = true;
          hit = true;
          if (label === 'sam' && !shotSaved) {
            shotSaved = true;
            await h.shot('sam-intercept');
          }
          break;
        }
        if (st.active === 0 && step > 8) break;
      }

      trials.push({ trial: i + 1, ...spawned, locked, hit, killed, minDist: +minDist.toFixed(1) });
    }

    const locks = trials.filter(t => t.locked).length;
    const hits = trials.filter(t => t.hit).length;
    const kills = trials.filter(t => t.killed).length;
    return { label, total: trials.length, locks, hits, kills, hitRate: `${hits}/${trials.length}`, killRate: `${kills}/${trials.length}`, trials };
  };

  const plain = await runSuite('plain', []);
  const sam = await runSuite('sam', ['quiverSam']);
  return { plain, sam };
}
