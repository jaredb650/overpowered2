// The regular troops' subtypes with a friend (docs/notes/troop-variants.md, "Co-op"): two pages in Endless Humans. The host puts one
// of every subtype, a team lead and a Warden in front of both players; the guest must have the same men in the same bodies, plates,
// hats and guns. Then a medic's patches, wraps, stains and tied stump, a Warden's bubble and an ammunition belt going up, each done
// on the host and read off the guest's screen.
//
//   node tools/shot.mjs --port <yours> --w 1280 --h 800 --wait 500 --timeout 600 --script tools/scripts/coop-troops.mjs \
//     --out tools/out/<you>/coop-troops.png
import { calm, fresh, kit, live, startParty, teleport } from './coop-kit.mjs';

/** What this screen has of each man, by uid. */
const men = page => page.evaluate(() => Object.fromEntries(window.__op2.ctx.enemies.alive.map(e => [e.uid, {
  id: e.id, name: e.displayName ?? e.def.name, code: e.variantCode, look: e.variantLook, body: e.char.archetype,
  worn: e.char.props.filter(p => p.object.visible && p.object.parent === e.char.bones[p.bone] && !/^bandage/.test(p.object.name)).map(p => p.object.name).filter(Boolean).sort(),
  plates: e.plates.map(p => `${p.mesh.name || p.spec.shape || 'slab'}${p.hp > 0 ? '' : ' off'}`), attacks: e.attacks.map(a => a.name),
  bandages: e.bandages, soaks: e.soaks, patches: [...e.patches], wraps: e.char.props.filter(p => /^bandage/.test(p.object.name) && p.object.visible).map(p => p.object.name).sort(),
  ward: e.ward > 0, bubble: e.wardVisual >= 0, severed: [...e.char.severed].sort(), alive: e.alive,
}])));

export default async function (host, { outDir, sleep }) {
  const out = { checks: [], errors: [], screenshots: [], facts: {} };
  const { check, progress, shot } = kit(outDir, 'coop-troops', out, sleep);
  const party = await startParty(host, { transport: 'loop', players: 2, mode: 'outpost', progress, sleep, out });
  try {
    await live(party, { enemies: 2 });
    const { guest, pages } = party;
    await calm(host);
    await Promise.all(pages.map(p => p.evaluate(async () => {
      const { ctx } = window.__op2;
      ctx.player.modifiers.invulnerable = true;
      const v = await import('/src/enemies/outpost/variants/index.ts');
      await v.preloadVariants(ctx);
      window.__ids = (await import('/src/enemies/outpost/variants/plan.ts')).SPECIAL_IDS;
      const r = ctx.render, draw = r.render.bind(r);
      r.render = (...a) => { const c = window.__cam; if (c) { r.camera.position.set(...c.from); r.camera.lookAt(...c.to); r.camera.updateMatrixWorld(true); r.viewScene.visible = false; } draw(...a); if (c) r.viewScene.visible = true; };
      const style = document.createElement('style');
      style.textContent = 'body.proof-cam .hud, body.proof-cam .cmd, body.proof-cam .cmd-box { visibility: hidden !important; }';
      document.head.append(style);
    })));
    const pair = async (name, view) => {
      await Promise.all(pages.map(p => p.evaluate(v => { window.__cam = v; document.body.classList.toggle('proof-cam', !!v); }, view)));
      await Promise.all([fresh(host, 4), fresh(guest, 4)]);
      await shot(host, `${name}-host`);
      await shot(guest, `${name}-guest`);
      await Promise.all(pages.map(p => p.evaluate(() => { window.__cam = null; document.body.classList.remove('proof-cam'); })));
    };

    progress('one of everybody');
    const line = await host.evaluate(async () => {
      const { ctx } = window.__op2, o = ctx.enemies.outpost, nav = ctx.world.nav, p = ctx.player, V = p.position.constructor;
      ctx.waves.update = () => {};
      // The longest straight stretch of open floor near the player, for all of them in two rows.
      const men = [];
      const put = (id, at, force) => {
        const spot = new V();
        if (!nav.nearest(at, 4, spot)) spot.copy(at);
        const squad = o.muster(1, spot);
        o.variants.force(force ?? null);
        const e = force ? o.enlistInto(squad, id, spot) : o.variants.asIssued(() => o.enlistInto(squad, id, spot));
        if (!e) return null;
        e.behaviours = []; e.attackReadyAt = Infinity; e.mode = 'hold'; e.face = 'lock'; e.yaw = 0;
        men.push(e.uid);
        return e;
      };
      const base = p.position.clone();
      const plan = await import('/src/enemies/outpost/variants/plan.ts');
      window.__uids = {};
      window.__ids.forEach((id, i) => { const e = put(plan.VARIANT_SHEETS[id].base, base.clone().add(new V((i % 8 - 3.5) * 1.5, 0, -5 - Math.floor(i / 8) * 1.8)), id); if (e) window.__uids[id] = e.uid; });
      const lead = put('trooper', base.clone().add(new V(0, 0, -9)), 'rifleman');
      if (lead) window.__uids.lead = lead.uid;
      const w = put('warden', base.clone().add(new V(1.6, 0, -9)));
      if (w) window.__uids.warden = w.uid;
      return { uids: window.__uids, at: base.toArray() };
    });
    await sleep(3500);
    let [h, g] = [await men(host), await men(guest)];
    out.facts.first = { h, g };
    const same = (a, b, keys) => keys.every(k => JSON.stringify(a?.[k]) === JSON.stringify(b?.[k]));
    for (const [id, uid] of Object.entries(line.uids)) {
      check(!!g[uid] && same(h[uid], g[uid], ['id', 'code', 'look', 'body', 'worn', 'plates', 'attacks']), `The guest has the same ${id}: body, gun, hat, gear, plates and attacks`, { host: h[uid], guest: g[uid] });
    }
    const [x, y, z] = line.at;
    await pair('line', { from: [x, y + 2.6, z + 1.5], to: [x, y + 0.9, z - 7] });

    progress('patched, wrapped, and a stump tied off');
    await host.evaluate(async () => {
      const { ctx } = window.__op2, o = ctx.enemies.outpost, m = ctx.enemies.model, V = ctx.player.position.constructor;
      const man = id => ctx.enemies.alive.find(e => e.uid === window.__uids[id]);
      const S = e => o.soldiers.find(s => s.e === e);
      const hit = (e, bone, region, amount, off = 0) => ctx.enemies.applyDamage(e, { amount, type: 'bullet', point: e.char.bones[bone].getWorldPosition(new V()).add(new V(0, off, 0.05)), dir: new V(0, 0, -1), force: 5, source: 'smg', region, bone, severMult: 0 });
      const runner = man('runner'), double = man('doubleBarrel'), slug = man('machineGunner');
      // One hole: a patch. Three in the same thigh: a wrap, and a bigger stain. A hand gone: tied off.
      // (Well over a graze, which leaves no hole.)
      hit(runner, 11, 'legL', runner.maxHealth * 0.17, -0.15);
      for (let i = 0; i < 3; i++) hit(double, 14, 'legR', double.maxHealth * 0.16, -0.12 - i * 0.05);
      m.sever(slug, 'forearmL', { amount: 60, type: 'slash', point: slug.char.bones[6].getWorldPosition(new V()), dir: new V(0.4, 0.3, -0.2).normalize(), force: 20, source: 'sword' }, null);
      await new Promise(r => setTimeout(r, 900));
      window.__before = [runner, double, slug].map(e => { const b = S(e)?.injuries; return b && { alive: e.alive, health: e.health / e.maxHealth, condition: b.condition, count: b.count, wounds: b.wounds.slice(0, b.count).map(w => [w.zone, w.bone, w.bleed, w.dressed, w.treated]) }; });
      for (const e of [runner, double, slug]) { const s = S(e); if (s && e.alive) o.wounds.mend(s, 0.7); }
    });
    await sleep(2600);
    [h, g] = [await men(host), await men(guest)];
    const { runner, doubleBarrel, machineGunner } = line.uids;
    check(h[runner]?.patches.length === 1 && h[runner].bandages === 0 && same(h[runner], g[runner], ['patches', 'wraps']), 'One hole is a patch, in the same place on both screens', { host: h[runner], guest: g[runner], before: await host.evaluate(() => window.__before) });
    check(h[doubleBarrel]?.bandages > 0 && h[doubleBarrel].soaks !== 0 && same(h[doubleBarrel], g[doubleBarrel], ['bandages', 'soaks', 'wraps']), 'Three holes are a wrap, as bloody on both screens', { host: h[doubleBarrel], guest: g[doubleBarrel] });
    check(h[machineGunner]?.wraps.some(w => /stump/.test(w)) && same(h[machineGunner], g[machineGunner], ['severed', 'wraps']), 'A tied-off stump is tied off on both screens', { host: h[machineGunner], guest: g[machineGunner] });
    await pair('dressed', { from: [x - 1, y + 1.7, z - 1.2], to: [x - 1.5, y + 0.9, z - 5.5] });

    progress('a bubble');
    await host.evaluate(() => {
      const { ctx } = window.__op2;
      const man = id => ctx.enemies.alive.find(e => e.uid === window.__uids[id]);
      ctx.enemies.wardOne(man('combatMedic'), man('warden'), 70);
    });
    await sleep(900);
    [h, g] = [await men(host), await men(guest)];
    const medic = line.uids.combatMedic;
    check(h[medic]?.ward && g[medic]?.ward && g[medic].bubble, 'The guest sees the Warden\'s bubble', { host: h[medic], guest: g[medic] });
    await pair('bubble', { from: [x, y + 2, z - 2], to: [x + 0.5, y + 1, z - 8] });
    await host.evaluate(() => {
      const { ctx } = window.__op2;
      const w = ctx.enemies.alive.find(e => e.uid === window.__uids.warden);
      ctx.enemies.applyDamage(w, { amount: 5000, type: 'bullet', point: w.center.clone(), dir: ctx.player.forward.clone(), force: 5, source: 'harrow', region: 'head', bone: 4 });
    });
    await sleep(1200);
    g = await men(guest);
    check(!g[medic]?.ward && !g[medic]?.bubble, 'It goes with him, on the guest\'s screen too', g[medic]);

    progress('a belt of shells');
    const belt = line.uids.lightGrenadier;
    await host.evaluate(() => {
      const { ctx } = window.__op2, V = ctx.player.position.constructor;
      const e = ctx.enemies.alive.find(e => e.uid === window.__uids.lightGrenadier);
      const i = e.plates.findIndex(p => p.spec.cookOff);
      const at = e.plates[i].mesh.getWorldPosition(new V());
      for (let k = 0; k < 6 && e.alive; k++) ctx.enemies.applyDamage(e, { amount: 40, type: 'bullet', point: at, dir: new V(0, 0, -1), force: 5, source: 'smg', region: 'chest', bone: 2 });
    });
    await sleep(1500);
    [h, g] = [await men(host), await men(guest)];
    check(!h[belt] && !g[belt], 'A grenadier whose shells were hit is dead on both screens', { host: h[belt], guest: g[belt] });

    progress('a sniper and his Spotter');
    // Each screen times the beam of every aim it sees, and says when it had the glint of a scope on it.
    await Promise.all(pages.map(p => p.evaluate(() => {
      const { ctx } = window.__op2, log = window.__aims = [], live = new Map();
      window.__glints = 0;
      setInterval(() => {
        if (ctx.enemies.telegraphs.scopes.shown > 0) window.__glints++;
        for (const e of ctx.enemies.alive) if (e.id === 'sniper') {
          const aim = e.attack?.name === 'snipe' && e.attackPhase === 'windup', was = live.get(e.uid), now = performance.now();
          if (aim && !was) live.set(e.uid, { at: now, beam: 0 });
          else if (aim && !was.beam && e.laser >= 0) was.beam = now;
          else if (!aim && was) { live.delete(e.uid); log.push({ aim: Math.round(now - was.at), beam: was.beam ? Math.round(now - was.beam) : 0 }); }
        }
      }, 16);
    })));
    const team = await host.evaluate(() => {
      const { ctx } = window.__op2, o = ctx.enemies.outpost;
      for (const e of [...ctx.enemies.alive]) if (e.behaviours.length === 0) ctx.enemies.applyDamage(e, { amount: 9000, type: 'bullet', point: e.center.clone(), dir: ctx.player.forward.clone(), force: 5, source: 'harrow', region: 'head', bone: 4 });
      o.snipers.standDown = () => {};
      o.formSquad(2, undefined, ['sniper', 'trooper']);
      const q = window.__pair = o.squads.at(-1);
      o.sendIn('sniper'); o.sendIn('trooper');
      return q.members.map(m => m.variant?.id);
    });
    check(team[1] === 'sniperSpotter' && (team[0] === 'deadeye' || team[0] === 'heavySniper'), 'A sniper comes in with his Spotter', team);
    const face = () => Promise.all(pages.map(p => p.evaluate(() => {
      const { ctx } = window.__op2, e = ctx.enemies.alive.find(m => m.id === 'sniper'), p2 = ctx.player;
      if (!e) return;
      const to = e.center.clone().sub(p2.eye);
      p2.yaw = Math.atan2(-to.x, -to.z); p2.pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
    })));
    for (let i = 0; i < 90; i++) {
      await face();
      await sleep(700);
      if (await guest.evaluate(() => window.__aims.filter(a => a.aim > 700).length) >= 2) break;
    }
    const aims = await Promise.all(pages.map(p => p.evaluate(() => ({ aims: window.__aims.filter(a => a.aim > 700), glints: window.__glints }))));
    out.facts.aims = aims;
    check(aims.every(a => a.aims.length > 0 && a.aims.every(x => x.beam > 250 && x.beam < 750 && x.beam < x.aim * 0.75)), 'With his Spotter there, his beam shows only just before the shot on both screens', aims);
    check(aims.some(a => a.glints > 5), 'The glint of his scope is seen', aims);
    await teleport(host, line.at);
  } finally {
    await party.close?.();
  }
  // A check that fails throws, so a run that gets here passed them all.
  out.ok = out.errors.length === 0;
  return out;
}
