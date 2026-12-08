// The five Elite specialists in the real game (docs/notes/elite-specialists.md): each spawned with its AI on, inside a
// small Elite group, and watched doing its trick. Prints what each did; any console error is in shot.mjs's report.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&autostart=1" --wait 2000 --timeout 400 \
//     --script tools/scripts/elite-specialists.mjs --out tools/out/<you>/smoke.png
//
// SPEC_ONLY=preacher,twins picks some.
import { stage } from './elite-survival-stage.mjs';

export default async function (page, helpers) {
  const { sleep, shot } = helpers;
  await stage(page, helpers);
  await page.evaluate(async () => {
    const { specialistStats } = await import('/src/enemies/outpost/elite/specialists.ts');
    window.__specStats = specialistStats;
    const { ctx } = window.__op2;
    const log = window.__spec = { said: [], feed: [] };
    ctx.events.on('comms:line', l => { if (l.enemy?.id?.startsWith('elite_')) log.said.push({ key: l.kind, text: l.text, clip: !!l.clip, who: l.enemy.uid }); });
    ctx.events.on('overtime:disconnect', e => log.feed.push(e.clean ? 'CLEAN DISCONNECT' : 'disconnect'));
  });
  const only = process.env.SPEC_ONLY?.split(',') ?? ['preacher', 'director', 'emplacement', 'panoptic', 'twins'];
  const out = {};
  const reset = () => page.evaluate(() => {
    const { ctx } = window.__op2;
    const o = ctx.enemies.outpost;
    ctx.enemies.killAll('lab');
    window.__spec.said.length = 0;
    window.__follow = null;
    window.__cam = null;
    ctx.player.modifiers.invulnerable = true;
    if (ctx.waves) { ctx.waves.running = false; ctx.waves.phase = 'intermission'; ctx.waves.nextWaveIn = 600; }
    window.__spare();
    return !!o;
  });
  for (const kind of only) {
    await reset();
    await sleep(600);
    const made = await page.evaluate(kind => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost;
      const at = window.__stage.at(0, 12);
      const right = window.__stage.r.clone();
      const men = window.__lab.spawner.eliteSpecialist(kind, 'on', at);
      // Two ordinary Elites in the same squad to act with (a thrower, a mourner), and a Garrison man to rally.
      const squad = men[0] ? o.soldierOf(men[0]).squad : null;
      const mates = squad ? [-3, 3].map(s => o.enlistInto(squad, 'elite_smg', window.__stage.at(s, 11))) : [];
      for (const e of [...men, ...mates]) {
        const s = o.soldierOf(e);
        s?.squad.adopt(ctx.player.position, ctx.time.elapsed);
        if (s) s.alertUntil = ctx.time.elapsed + 60;
      }
      window.__men = men;
      window.__mates = mates;
      return {
        men: men.map(e => ({ id: e.id, hp: e.maxHealth, plates: e.plates.length, special: o.soldierOf(e)?.elite?.special ?? null, voice: o.soldierOf(e)?.voice, kit: e.char.props.map(p => p.object.name).filter(n => /preacher|director|crew|panoptic|twin/.test(n)) })),
        mates: mates.length, right: right.toArray().map(v => +v.toFixed(1)),
      };
    }, kind);
    const r = out[kind] = { made };
    if (!made.men.length) continue;
    if (kind === 'preacher') {
      await page.evaluate(() => {
        const { ctx } = window.__op2;
        const o = ctx.enemies.outpost;
        const spot = window.__stage.at(4, 13);
        window.__runner = o.enlistInto(o.muster(1, spot), 'trooper', spot);
        // Made to run by hand: inside the aura nothing would break him in the first place.
        const s = o.soldierOf(window.__runner);
        s.morale = 5;
        s.fate = 'flee';
        window.__ranFate = s.fate;
      });
      await sleep(3200);
      await shot('preacher');
      r.after = await page.evaluate(() => {
        const o = window.__op2.ctx.enemies.outpost;
        const s = o.soldierOf(window.__runner);
        return { before: window.__ranFate, now: s?.fate, state: s?.state, stats: window.__specStats(o.elite), preacherUp: o.moraleOfficers.activeCount };
      });
      await page.evaluate(() => {
        const { ctx } = window.__op2;
        const e = window.__men[0];
        ctx.enemies.applyDamage(e, { amount: 99999, type: 'true', point: e.center.clone(), dir: e.center.clone().set(0, 0, 1), force: 1, source: 'harrow' });
      });
      await sleep(600);
      r.dead = await page.evaluate(() => ({ officers: window.__op2.ctx.enemies.outpost.moraleOfficers.activeCount }));
    } else if (kind === 'director') {
      await sleep(2500);
      await shot('director');
      r.after = await page.evaluate(async () => {
        const { directorHasLock } = await import('/src/enemies/outpost/overtime/troops/airLiaison.ts');
        const { ctx } = window.__op2;
        const ring = ctx.render.scene.getObjectByName('directorLock');
        return { lock: directorHasLock(), ring: !!ring?.visible, stats: window.__specStats(ctx.enemies.outpost.elite) };
      });
    } else if (kind === 'emplacement') {
      // Wait for the walk and the 3 s of setting up.
      let seen = null;
      for (let i = 0; i < 100; i++) {
        seen = await page.evaluate(() => {
          const { ctx } = window.__op2;
          const o = ctx.enemies.outpost;
          const gun = o.weaponsTeam.allDeployedGuns.at(-1)?.gun;
          return { guns: o.weaponsTeam.allDeployedGuns.length, mount: gun?.level.name ?? null, manned: !!gun?.occupant, hostile: gun?.hostile ?? false, shooting: gun?.shooting ?? false, men: window.__men.map(e => ({ at: e.position.toArray().map(v => +v.toFixed(1)), alive: e.alive })) };
        });
        if (seen.shooting) break;
        await sleep(200);
      }
      r.after = seen;
      await page.evaluate(() => {
        const o = window.__op2.ctx.enemies.outpost;
        const g = o.weaponsTeam.allDeployedGuns.at(-1)?.gun;
        if (!g) return;
        const fwd = g.pivot.clone().set(-Math.sin(g.spec.yaw), 0, -Math.cos(g.spec.yaw));
        const from = g.pivot.clone().addScaledVector(fwd, 3.2).add(g.pivot.clone().set(fwd.z * 1.8, 0.5, -fwd.x * 1.8));
        window.__cam = { pos: from, at: g.pivot.clone() };
      });
      await sleep(700);
      await shot('emplacement');
      r.dead = await page.evaluate(async () => {
        const { ctx } = window.__op2;
        for (const e of window.__men) if (e.alive) ctx.enemies.applyDamage(e, { amount: 99999, type: 'true', point: e.center.clone(), dir: e.center.clone().set(0, 0, 1), force: 1, source: 'harrow' });
        await new Promise(res => setTimeout(res, 800));
        const g = ctx.enemies.outpost.weaponsTeam.allDeployedGuns.at(-1)?.gun;
        return { gun: !!g && !g.destroyed, occupant: g?.occupant ? 'taken' : 'free' };
      });
      await page.evaluate(() => { window.__cam = null; });
    } else if (kind === 'panoptic') {
      // Behind cover: the player steps where a wall stands between him and the eye.
      r.after = await page.evaluate(() => {
        const { ctx } = window.__op2;
        const o = ctx.enemies.outpost;
        return { eye: o.optic.isPanoptic(o.soldierOf(window.__men[0])), headPlates: window.__men[0].plates.filter(p => p.spec.regions.includes('head')).length };
      });
      await sleep(3000);
      await shot('panoptic');
      // The eye seen from behind a wall: found by looking for a spot near him with something in the way.
      r.wall = await page.evaluate(() => {
        const { ctx } = window.__op2;
        const eye = window.__men[0].center;
        const V = eye.constructor;
        for (let d = 8; d <= 26; d += 1.5) for (let k = 0; k < 48; k++) {
          const a = (k / 48) * Math.PI * 2;
          const q = new V(eye.x + Math.sin(a) * d, 0, eye.z + Math.cos(a) * d);
          const g = ctx.world.nav.groundHeight(q.x, 2, q.z);
          if (Number.isNaN(g) || Math.abs(g) > 0.2) continue;
          const from = new V(q.x, g + 1.6, q.z);
          const dir = eye.clone().sub(from);
          const len = dir.length();
          dir.normalize();
          const first = ctx.physics.raycast(from, dir, len - 0.3, 1);
          if (!first) continue;
          const back = ctx.physics.raycast(eye, dir.clone().negate(), len - 0.3, 1);
          if (!back || len - first.distance - back.distance > 1.2) continue;
          const mate = window.__mates[0];
          ctx.player.teleport(new V(q.x, g, q.z), Math.atan2(-(eye.x - q.x), -(eye.z - q.z)));
          if (mate) window.__op2.ctx.enemies.outpost.soldierOf(mate).grenades = 2;
          return { d: Math.round(len), wallAt: +first.distance.toFixed(1) };
        }
        return null;
      });
      await sleep(7000);
      await shot('panoptic-wall');
      r.flush = await page.evaluate(() => ({ stats: window.__specStats(window.__op2.ctx.enemies.outpost.elite), keys: [...new Set(window.__spec.said.map(s => s.key))] }));
      await page.evaluate(() => window.__op2.ctx.player.teleport(window.__stage.p.clone(), Math.atan2(-window.__stage.f.x, -window.__stage.f.z)));
    } else if (kind === 'twins') {
      await sleep(1500);
      await shot('twins');
      r.after = await page.evaluate(() => {
        const { ctx } = window.__op2;
        const pairs = ctx.enemies.linkedPairs;
        const [a, b] = window.__men;
        const linked = !!pairs.pairOf(a) && pairs.pairOf(a) === pairs.pairOf(b);
        const speed = b.speedMul;
        ctx.enemies.applyDamage(a, { amount: 99999, type: 'true', point: a.center.clone(), dir: a.center.clone().set(0, 0, 1), force: 1, source: 'harrow' });
        window.__dist = b.position.distanceTo(ctx.player.position);
        return { linked, speedBefore: +speed.toFixed(2), speedAfter: +b.speedMul.toFixed(2), start: +window.__dist.toFixed(1) };
      });
      await sleep(2500);
      await shot('twins-frenzy');
      r.frenzy = await page.evaluate(() => {
        const { ctx } = window.__op2;
        const b = window.__men[1];
        return { alive: b.alive, behaviour: b.behaviour?.name, now: +b.position.distanceTo(ctx.player.position).toFixed(1), attack: b.attack?.name ?? null };
      });
      await sleep(8500);
      r.end = await page.evaluate(() => ({ survivorAlive: window.__men[1].alive, stats: window.__specStats(window.__op2.ctx.enemies.outpost.elite) }));
    }
    r.said = await page.evaluate(() => window.__spec.said.map(s => `${s.key}${s.clip ? '' : ' (NO CLIP)'}: ${s.text}`).slice(0, 14));
  }
  return out;
}
