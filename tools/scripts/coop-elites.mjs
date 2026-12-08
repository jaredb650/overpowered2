// Elite Troops with a friend (docs/notes/elite-coop.md): two pages in Endless Humans Overtime. The host's round 11 team
// arrives, then each Elite behaviour is staged on the host and checked on the guest's screen, and the guest's own actions
// are checked to count on the host. Screenshot pairs (host and guest) are written beside the evidence.
//
//   node tools/shot.mjs --port <yours> --w 1440 --h 900 --wait 500 --timeout 600 --script tools/scripts/coop-elites.mjs \
//     --out tools/out/<you>/coop-elites.png
//
// ELITES_ONLY=arrival,shield,minigun,foam,roll,rescue,mercy,deserter,gear,frag,targets,advisor runs some parts (arrival
// always first when named). ELITES_SHOTS=<dir> also copies the pictures there. `advisor` is the Advisors' moves and the team wipe.
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { calm, fireAt, fresh, give, kit, live, resetNet, startParty, teleport } from './coop-kit.mjs';

const ONLY = (process.env.ELITES_ONLY ?? '').split(',').map(s => s.trim()).filter(Boolean);
const wants = part => ONLY.length === 0 || ONLY.includes(part);
const prefix = 'coop-elites';

/** Both players' state for the proof: hooks that record what this screen shows. */
async function watch(page) {
  await page.evaluate(async () => {
    const { ctx } = window.__op2;
    ctx.player.modifiers.invulnerable = true;
    ctx.player.maxHealth = ctx.player.health = 1e6;
    await ctx.enemies.preloadElite();
    window.__kit = await import('/src/characters/elite/kit.ts');
    window.__soldiers = await import('/src/enemies/outpost/soldier.ts');
    const seen = window.__seen = { lines: [], minigun: [], sounds: {}, executionRounds: 0, banners: [], awards: [], kills: [], hits: [] };
    ctx.events.on('enemy:hit', h => { if (h.enemy.id.startsWith('elite_')) seen.hits.push({ uid: h.enemy.uid, armour: h.result.armour ?? '', blocked: !!h.result.blocked, source: h.damage.source }); });
    ctx.events.on('comms:line', l => { if (l.enemy?.id?.startsWith('elite_')) seen.lines.push({ voice: l.voice, speaker: l.speaker, text: l.text, uid: l.enemy.uid, row: l.row }); });
    ctx.events.on('elite:minigun', m => seen.minigun.push(m.phase));
    ctx.events.on('coop:kill', k => seen.kills.push(k));
    seen.deaths = [];
    ctx.events.on('enemy:killed', k => seen.deaths.push({ uid: k.enemy.uid, id: k.enemy.id, source: k.damage.source }));
    const play = ctx.audio.play.bind(ctx.audio);
    ctx.audio.play = (id, o) => {
      seen.sounds[id] = (seen.sounds[id] ?? 0) + 1;
      // The execution's own shot (survivalShots.ts).
      if (id === 'enemy_smg' && o?.pitch === 0.72) seen.executionRounds++;
      return play(id, o);
    };
    const banner = ctx.hud.banner?.bind(ctx.hud);
    if (banner) ctx.hud.banner = (...a) => { seen.banners.push(String(a[0])); return banner(...a); };
    const award = ctx.progression.award.bind(ctx.progression);
    ctx.progression.award = (points, reason, at) => { seen.awards.push({ points, reason }); return award(points, reason, at); };
    ctx.hud.commander?.skip?.();
    // For the pictures: the same free camera on both pages (set `window.__cam`), with the HUD's clutter put away.
    const render = ctx.render;
    const draw = render.render.bind(render);
    render.render = () => {
      const c = window.__cam;
      if (c) {
        render.camera.position.set(...c.from);
        render.camera.lookAt(...c.to);
        render.camera.updateMatrixWorld(true);
        render.viewScene.visible = false;
      }
      draw();
      if (c) render.viewScene.visible = true;
    };
    const style = document.createElement('style');
    style.textContent = `body.proof-cam :is(.cmd,.cmd-box,.hud .xh,.hud .col-right,.hud .compass,.hud .tach,.hud .banners,.hud .wl,.hud .lowframe,.hud .boss,
      .hud .callout,.hud .targeting,.hud .tag-layer,.bb-warn,.cmd-chip,.co-hud,.co-strip) { display: none !important; }
      body.proof-cam .hud .col-left > *:not(.comms) { visibility: hidden; }`;
    document.head.append(style);
  });
}

/** This screen's Elites, by uid: what is drawn. */
const elites = page => page.evaluate(() => {
  const { ctx } = window.__op2;
  const out = {};
  for (const e of ctx.enemies.alive) {
    if (!e.id.startsWith('elite_')) continue;
    const look = window.__kit.eliteLook(e.char);
    out[e.uid] = {
      id: e.id, archetype: e.char.archetype, shield: e.shield, plates: e.plates.length, visiblePlates: e.plates.filter(p => p.mesh.visible && p.hp > 0).length,
      worn: look ? [...look.on].sort() : null, burning: e.burning > 0, flashScale: e.flashScale, hp: Math.round(e.health),
      yaw: e.yaw, x: e.position.x, z: e.position.z, spin: e.eliteBody?.spin ?? 0,
      pose: ctx.coop.world.elite.puppets.current(e.uid), stunt: !!e.eliteBody?.stunt, wings: !!e.eliteBody?.rig.wings,
      fold: +(e.eliteBody?.fold ?? 0).toFixed(2),
    };
  }
  return out;
});

export default async function (host, { outDir, sleep }) {
  const out = { checks: [], errors: [], screenshots: [], facts: {} };
  const { check, progress, shot } = kit(outDir, prefix, out, sleep);
  const keep = process.env.ELITES_SHOTS;
  let party;
  // Both worlds are held still while the two pictures are taken, so a motion half a second long is in both.
  const hold = on => Promise.all(party.pages.map(p => p.evaluate(on => { window.__op2.ctx.time.paused = on; }, on)));
  const camera = view => Promise.all(party.pages.map(p => p.evaluate(view => {
    window.__cam = view;
    document.body.classList.toggle('proof-cam', !!view);
  }, view)));
  /** The same picture from both screens: `view` { from, to } in the world, or none for each player's own eyes. */
  const pair = async (name, view = null) => {
    await camera(view);
    await hold(true);
    await Promise.all([fresh(host, 4), fresh(party.guest, 4)]);
    for (const [side, page] of [['host', host], ['guest', party.guest]]) {
      await shot(page, `${name}-${side}`);
      if (keep) {
        mkdirSync(keep, { recursive: true });
        copyFileSync(join(outDir, `${prefix}-${name}-${side}.png`), join(keep, `${name}-${side}.png`));
      }
    }
    await hold(false);
    await camera(null);
  };
  const until = async (page, fn, arg, seconds, what) => {
    try {
      await page.waitForFunction(fn, arg, { timeout: seconds * 1000, polling: 100 });
      return true;
    } catch {
      if (what) progress(`timed out: ${what}`);
      return false;
    }
  };
  try {
    party = await startParty(host, { transport: 'loop', players: 2, mode: 'outpost', progress, sleep, out });
    await live(party, { enemies: 2 });
    const { guest, pages } = party;
    await Promise.all(pages.map(watch));

    // -------------------------------------------------------------------------------------------------------------------
    // 1. Round 11: the first Elite team arrives the Overtime way.
    // -------------------------------------------------------------------------------------------------------------------
    await calm(host);
    if (wants('arrival')) {
      // The garrison have learnt heavy helmets (it stays learnt in Overtime): a dozen of them stand and leave first, so the
      // Elites are handed their pooled bodies and must not be taken for helmeted garrison men.
      await host.evaluate(() => {
        const { ctx } = window.__op2;
        const o = ctx.enemies.outpost;
        o.commander.have.add('helmets');
        const at = ctx.world.playerSpawns[0].position.clone();
        const men = [];
        for (let i = 0; i < 14; i++) men.push(ctx.enemies.spawn('trooper', at.clone().add(new at.constructor((i % 5) * 1.2, 0, -6 - Math.floor(i / 5) * 1.4))));
        for (const e of men) if (e) ctx.enemies.withdraw(e);
      });
      progress('round 11: the first Elite team');
      await host.evaluate(() => {
        const { ctx } = window.__op2;
        let seed = 11;
        ctx.waves.overtimeLoop.roll = () => {
          seed = (seed * 16807) % 2147483647;
          return seed / 2147483647;
        };
        ctx.waves.enterOvertime();
        ctx.waves.jumpTo(11);
      });
      const formed = await until(host, () => {
        const o = window.__op2.ctx.enemies.outpost;
        return o.elite.teams.some(t => t.joined >= t.size);
      }, null, 120, 'no Elite team formed');
      check(formed, 'A whole Elite team arrived on the host in round 11');
      const hostMen = await elites(host);
      const ids = Object.keys(hostMen);
      await until(guest, n => window.__op2.ctx.enemies.alive.filter(e => e.id.startsWith('elite_')).length >= n, ids.length, 15);
      await sleep(2500);
      const [h, g] = [await elites(host), await elites(guest)];
      const live = Object.keys(h);
      check(live.length >= 5 && live.every(u => g[u]?.id === h[u].id && g[u].archetype === h[u].archetype && g[u].shield === h[u].shield),
        'The guest has the same Elites, in their own bodies, the shield bearer with his shield', { host: h, guest: g });
      check(Object.values(g).some(m => m.id === 'elite_riot' && m.shield && m.wings), 'The guest\'s Bulwark carries the wide shield with its wings', g);
      // A guest guesses its own hits against these numbers, so a copy's must be the host's man's (the host's word on his rank
      // came after the copy was made, and once cut every copy's plates and limbs to 74 %).
      const bodies = page => page.evaluate(() => Object.fromEntries(window.__op2.ctx.enemies.alive.filter(e => e.id.startsWith('elite_')).map(e => [e.uid, {
        id: e.id, max: Math.round(e.maxHealth), armor: Math.round(e.armor), plates: e.plates.map(p => Math.round(p.hp)),
        limbs: [...e.limbHp].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}:${Math.round(v)}`),
      }])));
      const [hb, gb] = [await bodies(host), await bodies(guest)];
      const off = Object.keys(hb).filter(u => gb[u] && JSON.stringify(hb[u]) !== JSON.stringify(gb[u]));
      check(Object.keys(hb).length > 0 && off.length === 0, `Every guest copy has the host man's plates, armour and limb strength (${Object.keys(hb).length - off.length} of ${Object.keys(hb).length})`,
        off.slice(0, 3).map(u => ({ host: hb[u], guest: gb[u] })));
      // A camera that sees the most of the team as it stands now: walls everywhere, so it is searched for.
      await Promise.all(pages.map(p => p.evaluate(() => window.__op2.ctx.hud.commander?.skip?.())));
      await sleep(900);
      const view = await host.evaluate(() => {
        const { ctx } = window.__op2;
        const o = ctx.enemies.outpost;
        const team = o.elite.teams[0];
        const V = ctx.player.position.constructor;
        const men = team.members.filter(s => s.e.alive).map(s => s.e.center.clone());
        let best = null;
        for (const man of men) for (const d of [4.5, 6, 8]) for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          const eye = new V(man.x + Math.sin(a) * d, man.y + 1.1, man.z + Math.cos(a) * d);
          const look = man.clone();
          const forward = look.clone().sub(eye).normalize();
          let seen = 0;
          for (const other of men) {
            const to = other.clone().sub(eye);
            const far = to.length();
            to.divideScalar(far);
            // In the picture (about 35 degrees either side) and not behind a wall.
            if (far < 18 && to.dot(forward) > 0.82 && !ctx.physics.raycast(eye, to, far - 0.3, 1)) seen++;
          }
          const score = seen * 10 - d;
          if (!best || score > best.score) best = { score, seen, from: eye.toArray(), to: look.toArray() };
        }
        return best;
      });
      await pair('arrival', view ? { from: view.from, to: view.to } : null);
      out.facts.arrivalInView = view?.seen ?? 0;
      const heard = await guest.evaluate(() => window.__seen.lines);
      const hostHeard = await host.evaluate(() => window.__seen.lines);
      out.facts.radio = { host: hostHeard.slice(0, 6), guest: heard.slice(0, 6) };
      const same = heard.filter(l => hostHeard.some(h2 => h2.uid === l.uid && h2.text === l.text && h2.voice === l.voice));
      check(heard.length > 0 && same.length === heard.length && heard.every(l => l.voice >= 16 && l.voice <= 19 && /^Elite /.test(l.speaker ?? '')),
        'The guest hears the Elites\' lines from the same man, in the same Elite voice, tagged Elite', out.facts.radio);
    }

    // -------------------------------------------------------------------------------------------------------------------
    // The stage: the most open stretch of yard, the host at one end, the guest beside them.
    // -------------------------------------------------------------------------------------------------------------------
    await calm(host);
    const stage = await host.evaluate(async () => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      ctx.waves.update = () => {};
      ctx.enemies.queued = 0;
      const nav = ctx.world.nav;
      const clear = (a, b) => {
        const d = b.clone().sub(a);
        const len = d.length();
        return !ctx.physics.raycast(a, d.normalize(), len, 1);
      };
      const flat = (p, f, r, side, far) => {
        const q = p.clone().addScaledVector(f, far).addScaledVector(r, side);
        const gy = nav.groundHeight(q.x, 2, q.z);
        return !Number.isNaN(gy) && Math.abs(gy) < 0.15 && nav.locate(q) >= 0 && clear(new V(p.x, 1.4, p.z), new V(q.x, 0.45, q.z));
      };
      let best = null;
      for (let x = -32; x <= 32; x += 2) for (let z = -34; z <= 34; z += 2) {
        const p = new V(x, 0, z);
        const g = nav.groundHeight(x, 2, z);
        if (Number.isNaN(g) || Math.abs(g) > 0.15 || nav.locate(p) < 0) continue;
        for (let k = 0; k < 4; k++) {
          const yaw = (k / 4) * Math.PI * 2;
          const f = new V(Math.round(Math.sin(yaw)), 0, Math.round(Math.cos(yaw))), r = new V(-f.z, 0, f.x);
          let score = 0;
          for (const far of [4, 8, 12, 16, 20, 23]) for (const side of [-3, 0, 3]) if (flat(p, f, r, side, far)) score++;
          // Room for a second player beside the first.
          if (nav.locate(p.clone().addScaledVector(r, 2)) >= 0) score++;
          if (!best || score > best.score) best = { p, f, r, score };
        }
      }
      const { p, f, r } = best;
      const survival = ctx.enemies.outpost.elite.modules.find(m => 'discipline' in m);
      window.__stage = {
        p, f, r, survival,
        at: (side, far) => {
          const q = p.clone().addScaledVector(f, far).addScaledVector(r, side);
          const g = nav.groundHeight(q.x, 2, q.z);
          if (!Number.isNaN(g)) q.y = g;
          return q;
        },
      };
      // A spare man out of the way, doing nothing: an Elite who is the last enemy alive gives up.
      window.__spare = () => {
        const at = window.__stage.at(-3, -5);
        const e = ctx.enemies.outpost.enlistInto(ctx.enemies.outpost.muster(1, at), 'trooper', at);
        if (e) { e.behaviours = []; e.attacks = []; e.dummy = true; }
      };
      window.__deploy = (ids, spots) => {
        const o = ctx.enemies.outpost;
        const men = o.elite.deploy('phalanx', spots.map(([s, far]) => window.__stage.at(s, far)), ids);
        for (const e of men) e.yaw = Math.atan2(p.x - e.position.x, p.z - e.position.z);
        // Squads plan nothing of their own: these are actors.
        for (const q of o.squads) q.directed = true;
        return men.map(e => e.uid);
      };
      window.__hold = on => {
        for (const m of ctx.enemies.outpost.elite.modules) {
          if (!m.composeTeam || !m.squadThink) continue;
          m.__update ??= m.update;
          m.update = on ? () => {} : m.__update;
        }
      };
      window.__man = uid => window.__soldiers.soldierOf(ctx.enemies.alive.find(e => e.uid === uid));
      window.__clear = () => {
        for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw(e);
        window.__spare();
      };
      return { p: p.toArray(), f: f.toArray(), r: r.toArray(), score: best.score, yaw: Math.atan2(-f.x, -f.z) };
    });
    out.facts.stage = stage;
    const at = (side, far, up = 0) => [stage.p[0] + stage.f[0] * far + stage.r[0] * side, stage.p[1] + up, stage.p[2] + stage.f[2] * far + stage.r[2] * side];
    /** Both players at the near end, looking down the stage (`pitch` radians down for close work). */
    const home = async (pitch = -0.05, back = 0) => {
      await teleport(host, at(0, -back), stage.yaw);
      await teleport(guest, at(1.4, -back - 0.2), stage.yaw);
      for (const page of pages) await page.evaluate(pitch => { window.__op2.ctx.player.pitch = pitch; }, pitch);
    };
    const reset = async () => {
      await host.evaluate(() => { window.__hold(false); window.__clear(); });
      await sleep(900);
      // No bodies or blood of the last part in the next one's pictures.
      await Promise.all(pages.map(p => p.evaluate(() => { window.__op2.ctx.gore.clear?.(); })));
    };
    /** A camera on the stage: from and to as [side, far, up]. */
    const cam = (from, to) => ({ from: at(...from), to: at(...to) });
    /** The first of these spots that sees `to` (a camera inside a wall shows only the wall). */
    const clearCam = async (spots, to) => {
      const views = spots.map(from => cam(from, to));
      const pick = await host.evaluate(views => {
        const { ctx } = window.__op2;
        const V = ctx.player.position.constructor;
        return views.findIndex(v => {
          const a = new V(...v.to), d = new V(...v.from).sub(a);
          const far = d.length();
          return !ctx.physics.raycast(a, d.normalize(), far + 0.4, 1);
        });
      }, views);
      return views[Math.max(0, pick)];
    };
    await home();
    await resetNet(pages);
    const began = Date.now();

    // -------------------------------------------------------------------------------------------------------------------
    // 2. The shield team: open wings, the guest's own rounds stopped by it, the guest's rocket shattering it.
    // -------------------------------------------------------------------------------------------------------------------
    if (wants('shield')) {
      progress('shield team');
      await reset();
      await home();
      const men = await host.evaluate(() => { window.__hold(true); return window.__deploy(['elite_riot', 'elite_gunner', 'elite_warden'], [[0, 9], [-0.9, 10.6], [0.9, 10.6]]); });
      const bearer = men[0];
      await until(guest, u => window.__op2.ctx.enemies.alive.some(e => e.uid === u), bearer, 8);
      await sleep(1200);
      await pair('shield', cam([2.6, 4.2, 1.9], [0, 10, 1.1]));
      const health = () => host.evaluate(us => us.map(u => Math.round(window.__man(u)?.e.health ?? 0)), men);
      const before = await health();
      await host.evaluate(() => { window.__seen.hits.length = 0; });
      await give(guest, 'harrow');
      await fireAt(guest, bearer, 450, sleep);
      await sleep(700);
      const after = await health();
      const met = await host.evaluate(u => window.__seen.hits.filter(h => h.uid === u), bearer);
      out.facts.shield = { before, after, hits: met.length, stopped: met.filter(h => h.blocked).length };
      check(met.length >= 3 && met.every(h => h.blocked) && after.every((hp, i) => hp === before[i]), 'The guest\'s rounds meet the wide shield on the host and hurt nobody', out.facts.shield);
      await give(guest, 'rocket');
      // The launcher has to be up before it will fire.
      await sleep(1200);
      await host.evaluate(() => { window.__seen.hits.length = 0; });
      await fireAt(guest, bearer, 700, sleep);
      const broke = await until(host, u => { const s = window.__man(u); return !s || !s.e.shield; }, bearer, 8);
      await sleep(900);
      const both = [await elites(host), await elites(guest)];
      const rockets = await host.evaluate(u => window.__seen.hits.filter(h => h.uid === u), bearer);
      check(broke && (!both[1][bearer] || both[1][bearer].shield === false), 'The guest\'s direct rocket shatters the shield on both screens', { host: both[0][bearer], guest: both[1][bearer], rockets });
      await pair('shield-shattered', cam([2.6, 4.2, 1.9], [0, 10, 1.0]));

      progress('wings folded in a narrow way');
      const narrow = await host.evaluate(async () => {
        const { ctx } = window.__op2;
        const V = ctx.player.position.constructor;
        const { wayWidth } = await import('/src/enemies/outpost/elite/shield.ts');
        const cast = (x, y, z, dx, dz, reach) => ctx.physics.raycast(new V(x, y, z), new V(dx, 0, dz), reach, 1)?.distance ?? reach;
        const nav = ctx.world.nav;
        for (let x = -32; x <= 32; x += 0.5) for (let z = -34; z <= 34; z += 0.5) {
          const g = nav.groundHeight(x, 2, z);
          if (Number.isNaN(g) || Math.abs(g) > 0.15) continue;
          const p = new V(x, 0, z);
          if (nav.locate(p) < 0) continue;
          for (let k = 0; k < 4; k++) {
            const yaw = (k / 4) * Math.PI * 2;
            const width = wayWidth(p, yaw, cast);
            // A doorway or alley a man fits in but the spread shield does not.
            if (width > 1.7 && width < 2.3) return { at: p.toArray(), yaw, width };
          }
        }
        return null;
      });
      if (narrow) {
        const [uid] = await host.evaluate(({ at: spot, yaw }) => {
          window.__hold(true);
          const { ctx } = window.__op2;
          const V = ctx.player.position.constructor;
          const o = ctx.enemies.outpost;
          const men = o.elite.deploy('phalanx', [new V(...spot)], ['elite_riot']);
          for (const q of o.squads) q.directed = true;
          for (const e of men) { e.yaw = yaw; e.behaviours = []; e.attacks = []; e.mode = 'hold'; e.face = 'lock'; }
          return men.map(e => e.uid);
        }, narrow);
        await until(guest, u => (window.__op2.ctx.enemies.alive.find(e => e.uid === u)?.eliteBody?.fold ?? 0) > 0.8, uid, 8);
        const folded = [await elites(host), await elites(guest)];
        out.facts.fold = { narrow, host: folded[0][uid]?.fold, guest: folded[1][uid]?.fold };
        check(folded[0][uid]?.fold > 0.8 && folded[1][uid]?.fold > 0.8, 'The wings fold in a narrow way on both screens', out.facts.fold);
      }
    }

    // -------------------------------------------------------------------------------------------------------------------
    // 3. The Heavy Gunner's minigun.
    // -------------------------------------------------------------------------------------------------------------------
    if (wants('minigun')) {
      progress('minigun');
      await reset();
      await home();
      const [brute] = await host.evaluate(() => { window.__hold(true); return window.__deploy(['elite_brute'], [[0.5, 11]]); });
      await guest.evaluate(() => { window.__seen.minigun.length = 0; });
      const spun = await until(guest, () => window.__seen.minigun.includes('fire'), null, 20, 'no minigun fire on the guest');
      await sleep(600);
      const [h, g] = [await elites(host), await elites(guest)];
      const aim = page => page.evaluate(u => { const e = window.__op2.ctx.enemies.alive.find(x => x.uid === u); return e ? e.aimDir.toArray() : null; }, brute);
      const [ha, ga] = [await aim(host), await aim(guest)];
      const dot = ha && ga ? ha[0] * ga[0] + ha[1] * ga[1] + ha[2] * ga[2] : 0;
      out.facts.minigun = { host: h[brute], guest: g[brute], dot, phases: await guest.evaluate(() => window.__seen.minigun) };
      check(spun && g[brute]?.spin > 0.5, 'The guest hears the minigun spin up and sees its barrels turn and fire', out.facts.minigun);
      check(dot > 0.97, 'The guest\'s copy holds the minigun on the same line as the host\'s', { dot, ha, ga });
      await pair('minigun', cam([3.2, 6.5, 1.8], [0, 10.4, 1.2]));
    }

    // -------------------------------------------------------------------------------------------------------------------
    // 4. Fire: the extinguisher, a roll, a reload.
    // -------------------------------------------------------------------------------------------------------------------
    if (wants('foam')) {
      progress('extinguisher');
      await reset();
      await home(-0.12);
      await host.evaluate(() => window.__op2.ctx.enemies.outpost.elite.adapt('fire', true));
      const [burner, carrier] = await host.evaluate(() => { window.__hold(true); return window.__deploy(['elite_trooper', 'elite_warden'], [[-0.8, 6.5], [1.8, 6.8]]); });
      await until(guest, ([a, b]) => [a, b].every(u => window.__op2.ctx.enemies.alive.some(e => e.uid === u)), [burner, carrier], 8);
      await sleep(900);
      const dressed = await elites(guest);
      check(dressed[burner]?.worn?.includes('coating') && dressed[carrier]?.worn?.includes('extinguisher'),
        'The fire adaptation\'s coated suits and hip extinguisher show on the guest', { burner: dressed[burner], carrier: dressed[carrier] });
      await guest.evaluate(() => { window.__seen.sounds = {}; });
      await host.evaluate(u => { const s = window.__man(u); s.elite.survival.charges = -1; window.__stage.survival.fire.light(s, 8); }, burner);
      const spraying = await until(guest, u => window.__op2.ctx.coop.world.elite.puppets.current(u) === 'spray', carrier, 10, 'no spray on the guest');
      await sleep(450);
      const mid = await elites(guest);
      await pair('extinguisher', cam([0.4, 2.6, 1.7], [0.4, 6.6, 1.0]));
      check(spraying && mid[carrier]?.pose === 'spray', 'The guest sees the carrier raise the nozzle and spray', mid[carrier]);
      await until(host, u => !window.__man(u).elite.survival.alight, burner, 8);
      await sleep(1200);
      const done = { guest: await elites(guest), sounds: await guest.evaluate(() => window.__seen.sounds), counts: await guest.evaluate(() => window.__op2.ctx.coop.world.elite.puppets.seen) };
      out.facts.foam = { seen: done.counts, hiss: done.sounds.elite_extinguisher, burner: done.guest[burner] };
      check(done.sounds.elite_extinguisher >= 1 && done.counts.still >= 1 && done.guest[burner] && !done.guest[burner].burning,
        'The guest hears the hiss, sees the man hold still for it, and the fire go out', out.facts.foam);
    }

    if (wants('roll')) {
      progress('stop, drop and roll; reload');
      await reset();
      await home(-0.16);
      await host.evaluate(() => window.__op2.ctx.enemies.outpost.elite.adapt('fire', false));
      const [man] = await host.evaluate(() => { window.__hold(true); return window.__deploy(['elite_smg'], [[0, 6]]); });
      await until(guest, u => window.__op2.ctx.enemies.alive.some(e => e.uid === u), man, 8);
      await sleep(800);
      await host.evaluate(u => window.__stage.survival.fire.light(window.__man(u), 5), man);
      const rolling = await until(guest, u => window.__op2.ctx.coop.world.elite.puppets.current(u) === 'roll', man, 8, 'no roll on the guest');
      await sleep(750);
      const during = await elites(guest);
      await pair('roll', cam([1.6, 2.8, 1.6], [0, 6, 0.4]));
      check(rolling && during[man]?.stunt, 'The guest sees him drop and roll over on the floor', during[man]);
      await until(guest, u => window.__op2.ctx.coop.world.elite.puppets.current(u) === 'none', man, 8);
      await guest.evaluate(() => { window.__seen.sounds = {}; });
      await host.evaluate(u => { const s = window.__man(u); s.mag = 0; }, man);
      const reloaded = await until(guest, () => (window.__op2.ctx.coop.world.elite.counts.erel ?? 0) > 0 && (window.__seen.sounds.smg_reload ?? 0) > 0, null, 12, 'no reload on the guest');
      check(reloaded, 'The guest sees and hears him reload', await guest.evaluate(() => window.__op2.ctx.coop.world.elite.counts));
    }

    // -------------------------------------------------------------------------------------------------------------------
    // 4b. A casualty screened by the shield and dragged out; a man burnt past saving ended by his own.
    // -------------------------------------------------------------------------------------------------------------------
    if (wants('rescue')) {
      progress('a shield-covered drag');
      await reset();
      await home(-0.08);
      const men = await host.evaluate(async () => {
        const lab = await import('/src/enemies/outpost/elite/survivalLab.ts');
        const men = window.__deploy(['elite_riot', 'elite_warden', 'elite_trooper'], [[-1.2, 15], [1.2, 17], [0.3, 14]]);
        window.__hold(true);
        window.__stage.survival.rescue.reset();
        window.__casualty = men[2];
        window.__fell = () => lab.fell(window.__op2.ctx.enemies, window.__man(window.__casualty), 40);
        return men;
      });
      await until(guest, us => us.every(u => window.__op2.ctx.enemies.alive.some(e => e.uid === u)), men, 8);
      await sleep(900);
      await guest.evaluate(() => { const s = window.__op2.ctx.coop.world.elite.puppets.seen; for (const k of Object.keys(s)) delete s[k]; });
      await host.evaluate(() => window.__fell());
      const [bearer, medic, hurt] = men;
      const dragging = await until(guest, u => window.__op2.ctx.coop.world.elite.puppets.current(u) === 'drag', medic, 25, 'no drag on the guest');
      await sleep(600);
      const [h, g] = [await elites(host), await elites(guest)];
      const apart = h[hurt] && g[hurt] ? Math.hypot(h[hurt].x - g[hurt].x, h[hurt].z - g[hurt].z) : 99;
      await pair('drag', await clearCam([[3, 9, 2.2], [-3, 9, 2.2], [2, 10, 2.4], [-2, 10, 2.4]], [0, 15, 0.8]));
      const up = await until(host, u => { const s = window.__man(u); return !!s && !s.downed; }, hurt, 25);
      await sleep(900);
      const seen = await guest.evaluate(() => ({ ...window.__op2.ctx.coop.world.elite.puppets.seen }));
      out.facts.drag = { dragging, apart: +apart.toFixed(2), bearer: g[bearer]?.pose, up, seen };
      check(dragging && seen.screen >= 1 && seen.drag >= 1 && apart < 1.2, 'The guest sees the shield plant and the casualty dragged, where the host has him', out.facts.drag);
      check(up && seen.treat >= 1, 'The guest sees him treated and back up', out.facts.drag);
    }

    if (wants('mercy')) {
      progress('the mercy shot');
      await reset();
      await home(-0.1);
      const men = await host.evaluate(() => { window.__hold(true); return window.__deploy(['elite_smg', 'elite_trooper'], [[-0.7, 9], [2.2, 10]]); });
      await until(guest, us => us.every(u => window.__op2.ctx.enemies.alive.some(e => e.uid === u)), men, 8);
      await sleep(800);
      await guest.evaluate(() => { const s = window.__op2.ctx.coop.world.elite.puppets.seen; for (const k of Object.keys(s)) delete s[k]; });
      await host.evaluate(u => window.__stage.survival.fire.doomNow(window.__man(u)), men[0]);
      const aiming = await until(guest, u => window.__op2.ctx.coop.world.elite.puppets.current(u) === 'mercy', men[1], 20, 'no mercy pose on the guest');
      await sleep(350);
      await pair('mercy', await clearCam([[2, 4, 2.0], [-2, 4, 2.0], [1, 5, 2.1]], [0, 9.5, 1.0]));
      const gone = await until(guest, u => !window.__op2.ctx.enemies.alive.some(e => e.uid === u), men[0], 12);
      const got = await guest.evaluate(() => ({ mercy: window.__op2.ctx.coop.world.elite.counts.emercy ?? 0 }));
      out.facts.mercy = { aiming, gone, ...got };
      check(aiming && gone && got.mercy >= 1, 'The guest sees one of his own raise the gun and end him', out.facts.mercy);
    }

    // -------------------------------------------------------------------------------------------------------------------
    // 5. Deserters: the warning, the execution; one who turns back; one the guest saves.
    // -------------------------------------------------------------------------------------------------------------------
    if (wants('deserter')) {
      progress('deserter warning and execution');
      const warnOne = async comply => {
        await reset();
        await home(-0.04);
        await host.evaluate(() => window.__hold(true));
        const men = await host.evaluate(comply => {
          const { ctx } = window.__op2;
          const o = ctx.enemies.outpost;
          const sys = window.__stage.survival;
          sys.discipline.reset();
          sys.discipline.random = () => (comply ? 0 : 0.999);
          const [elite] = window.__deploy(['elite_trooper'], [[-2, 20]]);
          const at = window.__stage.at(2, 19);
          const e = o.enlistInto(o.muster(1, at), 'trooper', at);
          for (const q of o.squads) q.directed = true;
          o.collapse(window.__soldiers.soldierOf(e), 'surrender');
          return { elite, man: e.uid };
        }, comply);
        await until(guest, u => window.__op2.ctx.enemies.alive.some(e => e.uid === u), men.man, 8);
        return men;
      };
      let men = await warnOne(false);
      const money = () => Promise.all(pages.map(p => p.evaluate(() => ({ credits: window.__op2.ctx.contracts.wallet.credits, score: window.__op2.ctx.progression.score }))));
      const before = await money();
      await guest.evaluate(() => { window.__seen.executionRounds = 0; });
      const warned = await until(guest, u => window.__op2.ctx.coop.world.elite.puppets.current(u) === 'warn', men.elite, 25, 'no warning on the guest');
      // Look at the two of them for the picture.
      await sleep(500);
      // How the warned man stands on the guest: hands up on his feet, or cringing on his knees.
      const posture = u => window.__op2.ctx.enemies.alive.find(e => e.uid === u)?.char.anim.posture?.name ?? null;
      const cringe = { host: await host.evaluate(posture, men.man), guest: await guest.evaluate(posture, men.man), pose: await guest.evaluate(u => window.__op2.ctx.coop.world.elite.puppets.current(u), men.man) };
      await pair('deserter-warning', cam([0.2, 12.5, 2.0], [0, 19.5, 1.0]));
      const shot1 = await until(guest, u => !window.__op2.ctx.enemies.alive.some(e => e.uid === u), men.man, 10, 'the deserter did not die');
      await sleep(900);
      await pair('deserter-executed', cam([0.2, 12.5, 2.0], [0, 19.5, 0.6]));
      const after = await money();
      const rounds = await guest.evaluate(() => window.__seen.executionRounds);
      out.facts.execution = { warned, cringe, rounds, before, after };
      check(warned && cringe.guest === cringe.host && ['handsUp', 'scripted', 'kneel', 'cower'].includes(cringe.guest) && shot1 && rounds >= 1,
        'The guest sees the warning, the warned man as the host has him, and hears him shot', out.facts.execution);
      check(after[0].credits === before[0].credits && after[1].credits === before[1].credits, 'The execution pays neither player', out.facts.execution);

      progress('a deserter who turns back');
      men = await warnOne(true);
      await guest.evaluate(() => { window.__seen.executionRounds = 0; });
      await until(guest, u => window.__op2.ctx.coop.world.elite.puppets.current(u) === 'warn', men.elite, 25, 'no warning on the guest');
      const turned = await until(host, u => { const s = window.__man(u); return s && s.fate === 'none' && s.e.alive; }, men.man, 10);
      await sleep(1200);
      const complied = { rounds: await guest.evaluate(() => window.__seen.executionRounds), alive: await guest.evaluate(u => window.__op2.ctx.enemies.alive.some(e => e.uid === u), men.man) };
      check(turned && complied.rounds === 0 && complied.alive, 'A man who turns back is not shot on the guest\'s screen either', complied);

      progress('the guest stops an execution');
      // The rifle in hand before it begins: the warning is 1.8 s.
      await give(guest, 'harrow');
      await sleep(900);
      men = await warnOne(false);
      await until(guest, u => window.__op2.ctx.coop.world.elite.puppets.current(u) === 'warn', men.elite, 25, 'no warning on the guest');
      for (const page of pages) await page.evaluate(() => { window.__seen.awards.length = 0; });
      await fireAt(guest, men.elite, 350, sleep);
      await until(guest, () => window.__seen.awards.some(a => a.reason === 'INTERVENED'), null, 6, 'no INTERVENED for the guest');
      const awards = await Promise.all(pages.map(p => p.evaluate(() => window.__seen.awards.filter(a => a.reason === 'INTERVENED'))));
      const saved = await host.evaluate(u => { const s = window.__man(u); return s ? { alive: s.e.alive, surrendered: s.surrendered } : null; }, men.man);
      out.facts.intervened = { host: awards[0], guest: awards[1], saved };
      check(awards[1].length === 1 && awards[0].length === 0 && saved?.alive, 'The guest stops it: the man lives and only the guest is paid INTERVENED', out.facts.intervened);
    }

    // -------------------------------------------------------------------------------------------------------------------
    // 6. What they learn to bring, on the guest; the guest's flash shell against shutters; a guest's kill paid to them.
    // -------------------------------------------------------------------------------------------------------------------
    if (wants('gear')) {
      progress('adaptation gear');
      await reset();
      await home(-0.1);
      await host.evaluate(() => { for (const id of ['fire', 'flash', 'sniper']) window.__op2.ctx.enemies.outpost.elite.adapt(id, true); });
      const men = await host.evaluate(() => { window.__hold(true); return window.__deploy(['elite_trooper', 'elite_warden', 'elite_smg'], [[-1.1, 4.2], [0.2, 4.4], [1.5, 4.2]]); });
      await until(guest, us => us.every(u => window.__op2.ctx.enemies.alive.some(e => e.uid === u)), men, 8);
      await sleep(1800);
      const [h, g] = [await elites(host), await elites(guest)];
      out.facts.gear = { host: men.map(u => h[u]), guest: men.map(u => g[u]) };
      check(men.every(u => g[u] && h[u] && JSON.stringify(g[u].worn) === JSON.stringify(h[u].worn) && g[u].visiblePlates === h[u].visiblePlates && g[u].flashScale === h[u].flashScale),
        'Coated suits, extinguishers, shutters and bolt-on visors are the same on the guest', out.facts.gear);
      await pair('adaptation-gear', cam([0.6, 1.5, 1.75], [0.2, 4.4, 1.25]));

      progress('the guest\'s flash shell against shutters');
      await host.evaluate(() => {
        const a = window.__stage.survival.adapt;
        a.count.flashed = 0;
        // What the host applies of the guest's daze, as it applies it.
        const enemies = window.__op2.ctx.enemies;
        window.__dazes = [];
        enemies.__afflict ??= enemies.afflict.bind(enemies);
        enemies.afflict = (e, kind, seconds, mode) => {
          if (kind === 'daze') window.__dazes.push({ uid: e.uid, seconds: +seconds.toFixed(2) });
          return enemies.__afflict(e, kind, seconds, mode);
        };
      });
      await guest.evaluate(() => {
        const { ctx } = window.__op2;
        const w = ctx.weapons;
        w.give('mattock'); w.switchTo('mattock'); w.grantMod('mattockFlash'); w.fitMod('mattockFlash', true); w.refillMagazines();
      });
      await sleep(700);
      await fireAt(guest, men[1], 300, sleep);
      await until(host, () => window.__dazes.length >= 2, null, 6, 'no daze from the guest\'s shell');
      await sleep(300);
      const dazed = await host.evaluate(() => ({ dazes: window.__dazes, counted: window.__stage.survival.adapt.count.flashed }));
      out.facts.flash = dazed;
      check(dazed.counted >= 2 && dazed.dazes.length >= 2 && dazed.dazes.every(d => d.seconds <= 0.5),
        'The guest\'s flash counts toward the shutters and barely dazes a shuttered man', dazed);

      progress('a guest kills an Elite');
      const pay = () => Promise.all(pages.map(p => p.evaluate(() => window.__op2.ctx.contracts.wallet.credits)));
      await give(guest, 'harrow');
      await sleep(900);
      const wallets = await pay();
      await host.evaluate(u => { const e = window.__man(u).e; e.health = 40; e.armor = 0; for (const p of e.plates) { p.hp = 0; p.mesh.visible = false; } }, men[0]);
      await sleep(300);
      await fireAt(guest, men[0], 600, sleep);
      await until(guest, u => !window.__op2.ctx.enemies.alive.some(e => e.uid === u), men[0], 6);
      await sleep(600);
      const paid = await pay();
      const feed = await guest.evaluate(() => window.__seen.kills.at(-1));
      const mine = await guest.evaluate(() => window.__op2.ctx.coop.lobby.me.slot);
      const died = await host.evaluate(u => window.__seen.deaths.filter(d => d.uid === u), men[0]);
      // What this kill is worth in this mode and wave: the ordinary pay and the Elite's bonus on it.
      const worth = await guest.evaluate(async head => {
        const shop = await import('/src/contracts/shop/data.ts');
        const plan = await import('/src/enemies/outpost/elite/plan.ts');
        return shop.killPayIn('outpost', head, window.__op2.ctx.waves.wave) + plan.ELITE_KILL_BONUS;
      }, !!feed?.head);
      out.facts.kill = { before: wallets, after: paid, worth, feed, mine, died };
      check(paid[1] - wallets[1] === worth && paid[0] === wallets[0] && feed?.by === mine, 'The guest\'s Elite kill pays the guest (with the bonus), not the host', out.facts.kill);
    }

    // -------------------------------------------------------------------------------------------------------------------
    // 7. A guest's frag is picked up and thrown back.
    // -------------------------------------------------------------------------------------------------------------------
    if (wants('frag')) {
      progress('a guest\'s frag thrown back');
      await reset();
      await home(-0.1);
      await host.evaluate(() => {
        const o = window.__op2.ctx.enemies.outpost;
        for (const id of ['fire', 'flash', 'sniper']) o.elite.adapt(id, false);
        o.elite.adapt('explosive', true);
      });
      const men = await host.evaluate(() => window.__deploy(['elite_riot', 'elite_trooper', 'elite_warden', 'elite_smg'], [[0, 11], [1.2, 12.5], [-1.2, 12.5], [0, 13.5]]));
      await sleep(1500);
      const threw = await host.evaluate(async () => (await import('/src/enemies/outpost/elite/tactics.ts')).tacticsOf(window.__op2.ctx.enemies.outpost.elite).tac.stats.throwBacks);
      let taken = null;
      for (let tries = 0; tries < 4 && !taken; tries++) {
        // The guest's own frag, set down at the feet of one of the men behind the shield.
        const spot = await host.evaluate(us => {
          for (const u of us.slice(1)) { const s = window.__man(u); if (s?.fighting) return s.e.position.toArray(); }
          return null;
        }, men);
        if (!spot) break;
        await guest.evaluate(spot => {
          const { ctx } = window.__op2;
          const V = ctx.player.position.constructor;
          ctx.combat.spawnProjectile({
            origin: new V(spot[0] + 0.2, spot[1] + 0.15, spot[2]), velocity: new V(0, 0, 0), kind: 'grenade', team: 'player', damage: 0, source: 'grenade',
            gravity: -22, fuse: 3.2, lifetime: 6, explosion: { radius: 5, damage: 1, kind: 'grenade' },
          });
        }, spot);
        const ok = await until(guest, () => (window.__op2.ctx.coop.world.elite.counts.efrag ?? 0) > 0, null, 3);
        if (ok) taken = await host.evaluate(async () => (await import('/src/enemies/outpost/elite/tactics.ts')).tacticsOf(window.__op2.ctx.enemies.outpost.elite).tac.stats.throwBacks);
        else await sleep(5000);
      }
      const left = await guest.evaluate(() => window.__op2.ctx.combat.listPlayerGrenades([0, 0].map(() => ({ position: window.__op2.ctx.player.position.clone(), fuse: 0, speed: 0 }))));
      out.facts.frag = { before: threw, after: taken, left };
      check(taken !== null && taken > threw && left === 0, 'An Elite picks up the guest\'s frag and throws it back; it is gone from the guest\'s screen', out.facts.frag);
      await host.evaluate(() => window.__op2.ctx.enemies.outpost.elite.adapt('explosive', false));
    }

    // -------------------------------------------------------------------------------------------------------------------
    // 8. Two teams, two players: each team works on its own man.
    // -------------------------------------------------------------------------------------------------------------------
    if (wants('targets')) {
      progress('two teams, two players');
      await reset();
      await teleport(host, at(0, 0), stage.yaw);
      await teleport(guest, at(0, 22), stage.yaw + Math.PI);
      // The host must have the guest where they went before anyone picks between the two.
      await until(host, far => {
        const body = [...window.__op2.ctx.coop.remotes.values()][0]?.char.root.position;
        return !!body && Math.hypot(body.x - far[0], body.z - far[2]) < 2.5;
      }, at(0, 22), 8, 'the guest did not reach the far end');
      const teams = await host.evaluate(() => {
        const a = window.__deploy(['elite_riot', 'elite_trooper', 'elite_warden'], [[0, 5], [1, 6], [-1, 6]]);
        const b = window.__deploy(['elite_riot', 'elite_trooper', 'elite_warden'], [[0, 17], [-1, 16], [1, 16]]);
        return [a, b];
      });
      await sleep(3000);
      out.facts.guestStands = await guest.evaluate(() => { const p = window.__op2.ctx.player; return { alive: p.alive, downed: p.downed, at: p.position.toArray().map(v => +v.toFixed(1)) }; });
      const quarry = await host.evaluate(teams => {
        const { ctx } = window.__op2;
        const o = ctx.enemies.outpost;
        const guestAt = [...ctx.coop.remotes.values()][0].char.root.position;
        const who = q => (q === ctx.player ? 'host' : q ? 'guest' : 'none');
        return teams.map(us => {
          const s = window.__man(us[0]);
          const q = o.quarryOf(s.squad);
          return {
            squad: who(q), men: us.map(u => who(window.__man(u)?.e.quarry ?? null)),
            hostAt: +s.e.position.distanceTo(ctx.player.position).toFixed(1), guestAt: +s.e.position.distanceTo(guestAt).toFixed(1),
            yawTo: +Math.cos(s.e.yaw - Math.atan2(ctx.player.position.x - s.e.position.x, ctx.player.position.z - s.e.position.z)).toFixed(2),
          };
        });
      }, teams);
      out.facts.targets = quarry;
      check(quarry[0].squad === 'host' && quarry[1].squad === 'guest' && quarry[0].yawTo > 0.5 && quarry[1].yawTo < -0.5,
        'The team by the host faces the host; the team by the guest faces the guest', quarry);
    }

    // -------------------------------------------------------------------------------------------------------------------
    // 9. The Advisors: a flying kick into the guest, a dive, smoke, and the whole team dead.
    // -------------------------------------------------------------------------------------------------------------------
    if (wants('advisor')) {
      progress('advisor kick on the guest');
      /** One Advisor team 5 m in front of the guest, the host well back. */
      const advisors = async spots => {
        await reset();
        await host.evaluate(async () => {
          window.__hold(true);
          // Their own brain waits: every move here is called by the proof.
          const { advisorsOf } = await import('/src/enemies/outpost/elite/advisors.ts');
          const sys = advisorsOf(window.__op2.ctx.enemies.outpost.elite);
          sys.hunt.update = () => {};
          window.__move = (uid, what, ...args) => {
            const o = window.__op2.ctx.enemies.outpost;
            const s = window.__man(uid);
            if (!s) return false;
            o.focus(s.e.quarry);
            const done = sys.moves[what](s, ...args);
            o.focus(null);
            return done;
          };
        });
        await teleport(host, at(-1.6, -3), stage.yaw);
        await teleport(guest, at(0, 1), stage.yaw);
        for (const page of pages) await page.evaluate(() => { window.__op2.ctx.player.pitch = -0.02; });
        await until(host, near => {
          const body = [...window.__op2.ctx.coop.remotes.values()][0]?.char.root.position;
          return !!body && Math.hypot(body.x - near[0], body.z - near[2]) < 1.5;
        }, at(0, 1), 8);
        const men = await host.evaluate(spots => {
          const o = window.__op2.ctx.enemies.outpost;
          const men = o.elite.deploy('advisors', spots.map(([s, far]) => window.__stage.at(s, far)), spots.map(() => 'elite_advisor'));
          for (const q of o.squads) q.directed = true;
          return men.map(e => e.uid);
        }, spots);
        await until(guest, us => us.every(u => window.__op2.ctx.enemies.alive.some(e => e.uid === u)), men, 8);
        return men;
      };
      /** One move, now (`what` a method of adv/moves.ts): true once he has begun it. */
      const order = async (uid, what, ...args) => {
        for (let i = 0; i < 20; i++) {
          if (await host.evaluate(([uid, what, args]) => window.__move(uid, what, ...args), [uid, what, args])) return true;
          await sleep(150);
        }
        progress(`he would not ${what}`);
        return false;
      };
      const into = (uid, kind, seconds) => until(guest, ([u, k, s]) => {
        const moves = window.__op2.ctx.coop.world.elite.moves;
        return moves.current(u) === k && moves.time(u) >= s;
      }, [uid, kind, seconds], 12, `no ${kind} on the guest`);

      let [man] = await advisors([[0, 6.2]]);
      // The guest feels this one: mortal for the length of it.
      await guest.evaluate(() => {
        const { ctx } = window.__op2;
        const p = ctx.player;
        p.modifiers.invulnerable = false;
        p.maxHealth = p.health = 5000;
        // Counted as it lands: health grows back.
        window.__hurt = [];
        ctx.events.on('player:damaged', d => window.__hurt.push({ amount: d.amount, source: d.source ?? '' }));
      });
      const stood = await guest.evaluate(() => window.__op2.ctx.player.position.toArray());
      // From beside and above the guest, so the host's picture shows who is being kicked.
      const kickView = await clearCam([[2.2, 0.6, 2.0], [-2.2, 0.6, 2.0], [1.4, 1.2, 1.9], [-1.4, 1.2, 1.9], [0.7, 0.2, 2.3]], [0, 2.8, 1.2]);
      await order(man, 'kick');
      const kicked = await into(man, 'kick', 0.82);
      
      await pair('advisor-kick', kickView);
      await sleep(1300);
      const hit = await guest.evaluate(from => {
        const p = window.__op2.ctx.player;
        const moves = window.__op2.ctx.coop.world.elite.moves;
        const kick = window.__hurt.filter(h => !h.source || h.source === 'elite_advisor');
        return { lost: +kick.reduce((a, h) => a + h.amount, 0).toFixed(1), hits: window.__hurt, moved: +Math.hypot(p.position.x - from[0], p.position.z - from[2]).toFixed(2), seen: { ...moves.seen } };
      }, stood);
      await guest.evaluate(() => { const p = window.__op2.ctx.player; p.modifiers.invulnerable = true; p.maxHealth = p.health = 1e6; });
      out.facts.kick = hit;
      check(kicked && hit.seen.kick >= 1 && hit.seen.kickHit >= 1, 'The guest sees the flying kick wind up, fly and land', hit);
      check(hit.hits.some(h => h.amount >= 30) && hit.moved >= 2, 'The kick hurts the guest and throws them back', hit);

      progress('advisor dive');
      [man] = await advisors([[0, 11]]);
      await sleep(600);
      await order(man, 'dive');
      const dove = await into(man, 'dive', 0.5);
      await pair('advisor-dive', cam([1.1, 7.2, 1.5], [-0.6, 11, 0.9]));
      check(dove, 'The guest sees the Advisor dive and shoot', await guest.evaluate(() => ({ ...window.__op2.ctx.coop.world.elite.moves.seen })));

      progress('advisor smoke');
      [man] = await advisors([[0, 9]]);
      await sleep(600);
      const clouds = () => (window.__op2.ctx.enemies.outpost.commander.smoke.standing ?? []).length;
      const before = await guest.evaluate(clouds);
      await order(man, 'smoke');
      const threw = await into(man, 'smoke', 0.3);
      await until(guest, n => (window.__op2.ctx.enemies.outpost.commander.smoke.standing ?? []).length > n, before, 6);
      // The cloud fills slowly.
      await sleep(3200);
      const after = await guest.evaluate(clouds);
      const onHost = await host.evaluate(u => {
        const s = window.__man(u);
        return { clouds: (window.__op2.ctx.enemies.outpost.commander.smoke.standing ?? []).length, move: s?.elite.advisor.move.kind ?? null, downed: s?.e.downed ?? null, left: s?.elite.advisor.smokes ?? null };
      }, man);
      await pair('advisor-smoke', cam([0.9, 0.5, 2.1], [0, 7.5, 0.9]));
      check(threw && after > before, 'The guest sees the canister thrown and the smoke bloom', { before, after, host: onHost });

      progress('advisor roll, slip step and injector');
      [man] = await advisors([[0, 11]]);
      await sleep(600);
      const rolled = (await order(man, 'dodge', true)) && (await into(man, 'roll', 0.15));
      await sleep(900);
      const slipped = (await order(man, 'dodge', false)) && (await into(man, 'slip', 0.05));
      const pair2 = await advisors([[-0.6, 9], [0.5, 9]]);
      await sleep(600);
      const patched = await host.evaluate(async us => {
        const { advisorsOf } = await import('/src/enemies/outpost/elite/advisors.ts');
        const moves = advisorsOf(window.__op2.ctx.enemies.outpost.elite).moves;
        const [a, b] = us.map(u => window.__man(u));
        b.e.health = b.e.maxHealth * 0.35;
        for (let i = 0; i < 40 && !moves.able(a); i++) await new Promise(r => setTimeout(r, 100));
        return moves.patch(a, b);
      }, pair2);
      const injecting = patched && (await into(pair2[0], 'patch', 0.35));
      const kneels = await until(guest, u => window.__op2.ctx.coop.world.elite.puppets.current(u) === 'patient', pair2[1], 5);
      const moveSeen = await guest.evaluate(() => ({ ...window.__op2.ctx.coop.world.elite.moves.seen }));
      check(rolled && slipped && injecting && kneels, 'The guest sees the combat roll, the slip step, the injector and the man kneeling for it', moveSeen);

      progress('advisor vault');
      // Waist cover with floor both sides: him on one, the players on the other.
      const cover = await host.evaluate(async () => {
        const { ctx } = window.__op2;
        const V = ctx.player.position.constructor;
        const { pathWorld } = await import('/src/enemies/outpost/elite/adv/moves.ts');
        const path = await import('/src/enemies/outpost/elite/adv/path.ts');
        const pw = pathWorld(ctx);
        const v = path.newVault();
        const nav = ctx.world.nav;
        for (let x = -19; x <= 19; x += 0.5) for (let z = -34; z <= 34; z += 0.5) {
          const g = nav.groundHeight(x, 1.5, z);
          if (Number.isNaN(g) || Math.abs(g) > 0.2) continue;
          for (let k = 0; k < 4; k++) {
            const yaw = (k / 4) * Math.PI * 2;
            const d = new V(Math.sin(yaw), 0, Math.cos(yaw));
            const a = new V(x, g, z);
            if (!path.findVault(pw, a, d, v) || v.height < 0.8) continue;
            const viewer = v.land.clone().addScaledVector(d, 4);
            const vg = nav.groundHeight(viewer.x, 1.5, viewer.z);
            if (Number.isNaN(vg) || Math.abs(vg) > 0.2) continue;
            const eye = new V(viewer.x, vg + 1.6, viewer.z), chest = new V(a.x, g + 1.6, a.z);
            const to = chest.clone().sub(eye);
            const far = to.length();
            if (ctx.physics.raycast(eye, to.normalize(), far, 1)) continue;
            return { from: a.toArray(), dir: d.toArray(), viewer: [viewer.x, vg, viewer.z], hand: v.hand.toArray() };
          }
        }
        return null;
      });
      if (!cover) check(false, 'No waist cover on this map to vault');
      await reset();
      const yawBack = Math.atan2(cover.dir[0], cover.dir[2]);
      await teleport(host, cover.viewer, yawBack);
      await teleport(guest, [cover.viewer[0] + cover.dir[2] * 0.9, cover.viewer[1], cover.viewer[2] - cover.dir[0] * 0.9], yawBack);
      const vaulter = await host.evaluate(({ from, dir }) => {
        window.__hold(true);
        const { ctx } = window.__op2;
        const V = ctx.player.position.constructor;
        const o = ctx.enemies.outpost;
        const [e] = o.elite.deploy('advisors', [new V(...from)], ['elite_advisor']);
        for (const q of o.squads) q.directed = true;
        e.yaw = Math.atan2(dir[0], dir[2]);
        return e.uid;
      }, cover);
      await until(guest, u => window.__op2.ctx.enemies.alive.some(e => e.uid === u), vaulter, 8);
      await sleep(400);
      const over = await host.evaluate(async ([uid, from, dir]) => {
        const { advisorsOf } = await import('/src/enemies/outpost/elite/advisors.ts');
        const sys = advisorsOf(window.__op2.ctx.enemies.outpost.elite);
        sys.hunt.update = () => {};
        const V = window.__op2.ctx.player.position.constructor;
        for (let i = 0; i < 40; i++) {
          // Back to the spot each try: his walk takes him off it.
          const s = window.__man(uid);
          s.e.position.set(...from);
          s.e.velocity.set(0, 0, 0);
          if (sys.moves.vaultOver(s, new V(...dir))) return true;
          await new Promise(r => setTimeout(r, 150));
        }
        return false;
      }, [vaulter, cover.from, cover.dir]);
      const vaulting = over && (await into(vaulter, 'vault', 0.28));
      const side = [-cover.dir[2], 0, cover.dir[0]];
      const mid = [cover.hand[0], cover.hand[1] + 0.2, cover.hand[2]];
      const shots = [3.5, -3.5].map(k => ({ from: [mid[0] + side[0] * k + cover.dir[0] * 1.2, mid[1] + 0.9, mid[2] + side[2] * k + cover.dir[2] * 1.2], to: mid }));
      const open = await host.evaluate(views => {
        const { ctx } = window.__op2;
        const V = ctx.player.position.constructor;
        return views.findIndex(v => { const a = new V(...v.to), d = new V(...v.from).sub(a); const far = d.length(); return !ctx.physics.raycast(a.addScaledVector(d.normalize(), 0.5), d, far - 0.2, 1); });
      }, shots);
      await pair('advisor-vault', shots[Math.max(0, open)]);
      check(vaulting, 'The guest sees the Advisor vault the cover', { over, cover: { hand: cover.hand } });

      progress('the whole Advisor team dead');
      const team = await advisors([[-1.5, 8], [0, 9], [1.5, 8]]);
      // A man of another unit stands by: it is the others who speak of them.
      await host.evaluate(() => window.__deploy(['elite_trooper'], [[3, 14]]));
      await sleep(900);
      await Promise.all(pages.map(p => p.evaluate(() => { window.__seen.banners.length = 0; window.__seen.lines.length = 0; })));
      await host.evaluate(us => {
        const { ctx } = window.__op2;
        const V = ctx.player.position.constructor;
        for (const u of us) {
          const e = ctx.enemies.alive.find(x => x.uid === u);
          if (e) ctx.enemies.applyDamage(e, { amount: 99999, type: 'explosive', point: e.center.clone(), dir: new V(0, 0, 1), force: 2, source: 'rocket', region: 'chest' });
        }
      }, team);
      await until(guest, () => window.__seen.banners.includes('ADVISOR TEAM ELIMINATED'), null, 8, 'no banner on the guest');
      await sleep(4500);
      const wiped = await guest.evaluate(() => ({ banners: window.__seen.banners, lines: window.__seen.lines.map(l => l.text) }));
      out.facts.wipe = wiped;
      check(wiped.banners.includes('ADVISOR TEAM ELIMINATED') && wiped.lines.length > 0, 'The guest gets the banner and hears the Elites react', wiped);
    }

    // -------------------------------------------------------------------------------------------------------------------
    // The wire.
    // -------------------------------------------------------------------------------------------------------------------
    const seconds = (Date.now() - began) / 1000;
    out.facts.wire = await host.evaluate(() => {
      const stats = window.__op2.net.snapshot();
      const mine = ['egear', 'epose', 'erel', 'edes', 'emercy', 'efrag', 'emove', 'ewipe'];
      const events = Object.fromEntries(Object.entries(stats.events).filter(([k]) => mine.includes(k)).map(([k, v]) => [k, v.out.bytes]));
      return { seconds: stats.seconds, events, perGuest: Object.values(events).reduce((a, b) => a + b, 0) / stats.seconds };
    });
    // (Nothing to measure when only the arrival was asked for: the counters are reset after it.)
    if (out.facts.wire.seconds > 2) check(out.facts.wire.perGuest < 300, 'The Elites\' own events add under 300 bytes a second for a guest', { ...out.facts.wire, played: seconds });
    const failed = await guest.evaluate(() => window.__op2.ctx.coop.world.attacks.seen.failed);
    check(failed === 0, 'No Elite attack failed to play on the guest\'s copy', failed);
    check(out.errors.length === 0, 'No page errors', out.errors);
    out.passed = true;
  } catch (error) {
    out.passed = false;
    out.failure = String(error?.stack ?? error);
    progress(`FAILED: ${error?.message ?? error}`);
    if (party?.guest) {
      await shot(host, 'failure-host').catch(() => {});
      await shot(party.guest, 'failure-guest').catch(() => {});
    }
  }
  writeFileSync(join(outDir, `${prefix}.json`), JSON.stringify(out, null, 2));
  return { passed: out.passed, failure: out.failure, checks: out.checks, errors: out.errors.slice(0, 8), facts: out.facts };
}
