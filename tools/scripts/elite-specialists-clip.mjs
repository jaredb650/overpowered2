// One film for each Elite specialist (docs/notes/elite-specialists.md), with its sound. SPEC picks one: preacher,
// director, gun, panoptic, twins.
//
//   SPEC=preacher node tools/clip.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&autostart=1" \
//     --w 1440 --h 900 --dpr 2 --script tools/scripts/elite-specialists-clip.mjs --seconds 10 --out <mp4>
import { stage } from './elite-survival-stage.mjs';

const which = () => process.env.SPEC ?? 'preacher';

const SCENES = {
  // Two of the garrison turn and run; the sermon's ring goes out and they come back. Then the Preacher is shot.
  preacher: {
    setup: `() => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost;
      window.__spare();
      window.__holdTactics();
      const [p] = window.__lab.spawner.eliteSpecialist('preacher', 'on', window.__stage.at(0.4, 10));
      const mates = window.__deploy(['elite_riot', 'elite_smg'], [[-2.6, 11], [2.6, 11.6]]);
      const men = [[-1.5, 8.2], [1.7, 8.6]].map(([s, out]) => {
        const at = window.__stage.at(s, out);
        const e = o.enlistInto(o.muster(1, at), 'trooper', at);
        e.yaw = Math.atan2(ctx.player.position.x - at.x, ctx.player.position.z - at.z);
        return e;
      });
      for (const e of [p, ...mates, ...men]) {
        e.attacks = [];
        const s = o.soldierOf(e);
        if (s) s.grenades = s.flashes = 0;
        e.yaw = Math.atan2(ctx.player.position.x - e.position.x, ctx.player.position.z - e.position.z);
      }
      window.__p = p;
      window.__run = men;
      window.__view([2.0, 4.9, 2.2], [-0.2, 10.2, 1.05]);
      const rec = o.moraleOfficers.officers.get(o.soldierOf(p));
      rec.nextSpeakAt = ctx.time.elapsed + 1000;
    }`,
    go: `() => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost;
      for (const e of window.__run) { const s = o.soldierOf(e); s.morale = 4; s.fate = 'flee'; }
      const rec = o.moraleOfficers.officers.get(o.soldierOf(window.__p));
      rec.nextSpeakAt = ctx.time.elapsed + 1.6;
      setTimeout(() => ctx.enemies.applyDamage(window.__p, { amount: 99999, type: 'true', point: window.__p.center.clone(), dir: window.__p.center.clone().set(0.4, 0, 1), force: 6, source: 'harrow' }), 6200);
    }`,
  },
  // Seen from the player's own eyes: the lock ring, the beam, the warning, and the shells that follow. Then he is shot.
  director: {
    setup: `() => {
      const { ctx } = window.__op2;
      window.__spare();
      window.__holdTactics();
      const o = ctx.enemies.outpost;
      const [d] = window.__lab.spawner.eliteSpecialist('director', 'on', window.__stage.at(1.0, 10.5));
      const mate = o.enlistInto(o.soldierOf(d).squad, 'elite_trooper', window.__stage.at(-2.6, 11));
      for (const e of [d, mate]) {
        e.attacks = [];
        o.soldierOf(e).grenades = o.soldierOf(e).flashes = 0;
        e.yaw = Math.atan2(ctx.player.position.x - e.position.x, ctx.player.position.z - e.position.z);
        // Held where he stands for the camera.
        e.behaviours = [];
        e.behaviour = null;
        e.mode = 'hold';
        e.face = 'player';
      }
      window.__d = d;
      const strikes = ctx.enemies.outpost.waves.overtimeLoop.strikes;
      window.__strikes = strikes;
      // First on him: the mast, the eye and the beam.
      window.__view([-0.9, 7.2, 2.0], [0.7, 10.5, 1.7]);
    }`,
    go: `() => {
      const { ctx } = window.__op2;
      let last = ctx.time.elapsed;
      const tick = () => {
        const now = ctx.time.elapsed;
        window.__strikes.update(Math.min(0.05, now - last), false);
        last = now;
        if (!window.__stop) requestAnimationFrame(tick);
      };
      tick();
      // Then at the player's end: the lock ring round his feet, the beam, and the shells called onto it.
      setTimeout(() => window.__view([2.6, 4.4, 3.0], [-0.2, 0.2, 0.2]), 2400);
      setTimeout(() => window.__strikes.triggerStrike('shelling', { force: true }), 4200);
      setTimeout(() => window.__view([-0.9, 7.2, 2.0], [0.7, 10.5, 1.4]), 7200);
      setTimeout(() => ctx.enemies.applyDamage(window.__d, { amount: 99999, type: 'true', point: window.__d.center.clone(), dir: window.__d.center.clone().set(0, 0, 1), force: 6, source: 'harrow' }), 7900);
    }`,
  },
  // The crew walks in with the gun and the tripod, sets up in three seconds and opens fire; then both die and it is free.
  gun: {
    setup: `() => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost;
      window.__spare();
      window.__holdTactics();
      const men = window.__lab.spawner.eliteSpecialist('emplacement', 'on', window.__onFloor(0.3, 13.6));
      const team = o.weaponsTeam.teams.at(-1);
      const pos = window.__stage.at(0.4, 9.2);
      const dx = ctx.player.position.x - pos.x, dz = ctx.player.position.z - pos.z;
      const d = Math.hypot(dx, dz);
      team.spot = { pos, yaw: Math.atan2(-dx / d, -dz / d) };
      team.lastProgressPos.copy(men[0].position);
      for (const e of men) {
        e.thinkAt = Infinity;
        e.mode = 'hold';
        e.yaw = Math.atan2(ctx.player.position.x - e.position.x, ctx.player.position.z - e.position.z);
      }
      window.__men = men;
      window.__view([3.0, 5.0, 2.2], [-0.2, 10.4, 0.9]);
    }`,
    go: `() => {
      const { ctx } = window.__op2;
      for (const e of window.__men) e.thinkAt = 0;
      setTimeout(() => window.__view([2.2, 12.6, 2.4], [-0.1, 5, 0.8]), 6000);
      setTimeout(() => {
        for (const e of window.__men) if (e.alive) ctx.enemies.applyDamage(e, { amount: 99999, type: 'true', point: e.center.clone(), dir: e.center.clone().set(0.5, 0, 1), force: 6, source: 'harrow' });
      }, 8400);
    }`,
  },
  // From behind a wall: his three eyes show through it, he calls the grenade, a squadmate throws it.
  panoptic: {
    setup: `() => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost;
      window.__spare();
      window.__holdTactics();
      const [p] = window.__lab.spawner.eliteSpecialist('panoptic', 'on', window.__stage.at(0, 11));
      const eye = p.center;
      const V = eye.constructor;
      let stand = null;
      for (let d = 9; d <= 16 && !stand; d += 1) for (let k = 0; k < 64 && !stand; k++) {
        const a = (k / 64) * Math.PI * 2;
        const q = new V(eye.x + Math.sin(a) * d, 0, eye.z + Math.cos(a) * d);
        const g = ctx.world.nav.groundHeight(q.x, 2, q.z);
        if (Number.isNaN(g) || Math.abs(g) > 0.2 || ctx.world.nav.locate(q) < 0) continue;
        const from = new V(q.x, g + 1.65, q.z);
        const to = new V(eye.x, eye.y + 0.5, eye.z);
        const dir = to.clone().sub(from);
        const len = dir.length();
        dir.normalize();
        const first = ctx.physics.raycast(from, dir, len - 0.3, 1);
        if (!first || first.distance < 2.5 || first.distance > len - 2.5) continue;
        const back = ctx.physics.raycast(to, dir.clone().negate(), len - 0.3, 1);
        if (!back || len - first.distance - back.distance > 1) continue;
        stand = q.setY(g);
      }
      const q = stand ?? window.__stage.p.clone();
      ctx.player.teleport(q, Math.atan2(-(eye.x - q.x), -(eye.z - q.z)));
      p.attacks = [];
      const squad = o.soldierOf(p).squad;
      const mate = o.enlistInto(squad, 'elite_smg', window.__stage.at(1.6, 11.4));
      window.__mate = mate;
      mate.attacks = mate.attacks.filter(x => x.name === 'grenade');
      // Both held where they stand: the film is about what he sees and calls.
      for (const e of [p, mate]) {
        e.behaviours = [];
        e.behaviour = null;
        e.mode = 'hold';
        e.face = 'player';
      }
      const s = o.soldierOf(mate);
      s.grenades = 2;
      const rec = o.optic.units.at(-1);
      rec.flushAt = ctx.time.elapsed + 1000;
      rec.nextTalkAt = ctx.time.elapsed + 1000;
      window.__rec = rec;
      window.__stoodBehind = !!stand;
    }`,
    go: `() => {
      const { ctx } = window.__op2;
      window.__rec.nextTalkAt = ctx.time.elapsed + 0.6;
      window.__rec.flushAt = ctx.time.elapsed + 3.4;
    }`,
  },
  // The two stand together; one is shot, the other comes at the player in a frenzy and drops ten seconds later.
  twins: {
    setup: `() => {
      const { ctx } = window.__op2;
      window.__spare();
      window.__holdTactics();
      const men = window.__lab.spawner.eliteSpecialist('twins', 'on', window.__stage.at(0, 12));
      for (const e of men) {
        e.thinkAt = Infinity;
        e.mode = 'hold';
        e.yaw = Math.atan2(ctx.player.position.x - e.position.x, ctx.player.position.z - e.position.z);
        const s = ctx.enemies.outpost.soldierOf(e);
        s.grenades = s.flashes = 0;
      }
      window.__men = men;
      // The player's own eyes, turned to follow whichever of them matters.
      const eye = ctx.player.eye.clone();
      const look = men[0].center.clone().add(men[1].center).multiplyScalar(0.5);
      window.__cam = { pos: eye, at: look.clone() };
      const follow = () => {
        const [a, b] = window.__men;
        const want = a.alive ? a.center.clone().add(b.center).multiplyScalar(0.5) : b.center;
        if (b.alive) look.lerp(want, 0.09);
        window.__cam.at.copy(look);
        requestAnimationFrame(follow);
      };
      follow();
    }`,
    go: `() => {
      const { ctx } = window.__op2;
      const [a, b] = window.__men;
      setTimeout(() => {
        ctx.enemies.applyDamage(a, { amount: 20, type: 'bullet', point: a.center.clone(), dir: a.center.clone().set(0, 0, 1), force: 2, source: 'harrow', region: 'chest' });
      }, 700);
      setTimeout(() => {
        ctx.enemies.applyDamage(a, { amount: 99999, type: 'true', point: a.center.clone(), dir: a.center.clone().set(-0.4, 0, 1), force: 6, source: 'harrow' });
        b.thinkAt = 0;
      }, 1900);
    }`,
  },
};

export default async function (page, helpers = {}) {
  await stage(page, helpers);
  const scene = SCENES[which()] ?? SCENES.preacher;
  await page.evaluate(src => { window.__setup = (0, eval)(`(${src})`); }, scene.setup);
  await page.evaluate(src => { window.__go = (0, eval)(`(${src})`); }, scene.go);
  await page.evaluate(() => window.__setup());
  await (helpers.sleep ?? (ms => new Promise(r => setTimeout(r, ms))))(1500);
}

export async function during(page) {
  await page.evaluate(() => window.__go());
}
