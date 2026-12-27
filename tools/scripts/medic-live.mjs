// The Combat Medic at work in the real game (docs/notes/troop-variants.md): a squad of five comes in with its lead and its medic, one
// man is hurt in a named way, and what happens to him is written down second by second, with pictures.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&autostart=1" --timeout 900 \
//     --script tools/scripts/medic-live.mjs --out tools/out/<you>/med.png
//
// MED_CASES (all: down,leg,shotleg,arm,hand,bleeder,spine,dying), MED_SECONDS (26), MED_PICS (1), MED_DIST (4.6: metres off the camera stands), MED_OUT (a JSON file).
import { writeFileSync } from 'node:fs';

const CASES = ['down', 'leg', 'shotleg', 'arm', 'hand', 'bleeder', 'spine', 'dying'];

export default async function (page, { sleep, shot }) {
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 260)); });
  page.on('pageerror', e => errors.push(String(e.stack ?? e.message).slice(0, 900)));
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__op2.ctx.enemies?.outpost && window.__lab, null, { timeout: 240000 });
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const v = await import('/src/enemies/outpost/variants/index.ts');
    await v.preloadVariants(ctx);
    await ctx.characters.load(['warden']);
    ctx.waves.update = () => {};
    ctx.enemies.reset();
    window.__lab.settings.god = true;
    window.__lab.changed();
    Object.defineProperty(ctx.viewmodel.root, 'visible', { get: () => false, set() {} });
    window.__med = { said: [] };
    ctx.events.on('comms:line', l => { if (l.enemy) window.__med.said.push(`${ctx.time.elapsed.toFixed(1)} ${l.kind}: ${l.text}`); });
    // The picture is taken from a stand of its own near the two of them, never from the player, who stays where he is.
    const r = ctx.render, draw = r.render.bind(r);
    r.render = (...a) => {
      const m = window.__med, c = r.camera;
      if (m.eye) { c.fov = 42; c.position.copy(m.eye); c.lookAt(m.look); c.updateMatrixWorld(true); c.updateProjectionMatrix(); }
      return draw(...a);
    };
  });
  const out = { cases: {}, errors };
  const pics = process.env.MED_PICS !== '0';
  const seconds = Number(process.env.MED_SECONDS ?? 26);
  for (const name of process.env.MED_CASES ? process.env.MED_CASES.split(',') : CASES) {
    const made = await page.evaluate(async name => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost, V = ctx.player.position.constructor;
      ctx.enemies.reset();
      o.reset();
      ctx.gore?.reset?.();
      const nav = ctx.world.nav, p = ctx.player;
      window.__med.home ??= p.position.clone();
      p.teleport(window.__med.home.clone(), 0);
      // An open spot 14 m or so from the player, in his sight.
      let best = null;
      for (let i = 0; i < 64; i++) {
        const a = i / 64 * Math.PI * 2, r = 12 + (i % 4) * 2;
        const at = new V(window.__med.home.x + Math.sin(a) * r, window.__med.home.y, window.__med.home.z + Math.cos(a) * r), spot = new V();
        if (!nav.nearest(at, 2, spot) || Math.abs(spot.y - window.__med.home.y) > 1) continue;
        const eye = p.eye.clone(), d = spot.clone().setY(spot.y + 1.2).sub(eye), len = d.length();
        const hit = ctx.physics.raycast(eye, d.normalize(), len);
        const score = hit ? hit.distance - 40 : -Math.abs(len - 14);
        if (!best || score > best.score) best = { score, spot };
      }
      const roster = ['trooper', 'trooper', 'trooper', 'trooper', 'trooper'];
      const squad = o.muster(5, best.spot, roster);
      const men = roster.map((id, i) => {
        const at = new V();
        nav.nearest(best.spot.clone().add(new V((i % 3 - 1) * 1.6, 0, Math.floor(i / 3) * 1.6)), 3, at);
        const e = o.enlistInto(squad, id, at);
        e.yaw = Math.PI;
        return e;
      });
      o.fix?.(true);
      const S = e => o.soldiers.find(s => s.e === e);
      const medic = men.find(e => S(e)?.role === 'medic');
      const hurt = men.find(e => S(e) && S(e).role === 'rifle' && !S(e).isLeader);
      Object.assign(window.__med, { medic, hurt, men, S, said: [], t0: ctx.time.elapsed, log: [], last: '', cam: undefined });
      return { squad: men.map(e => `${e.displayName ?? e.def.name}${S(e)?.isLeader ? ' (lead)' : ''} ${S(e)?.rank}`), medic: !!medic, hurt: !!hurt };
    }, name);
    out.cases[name] = { made };
    if (!made.medic || !made.hurt) { console.error(`[med] ${name} no medic or no man: ${JSON.stringify(made)}`); continue; }
    await sleep(1500);
    await page.evaluate(name => {
      const { ctx } = window.__op2;
      const { hurt: e, S } = window.__med;
      const o = ctx.enemies.outpost, V = e.position.constructor, B = { spine: 1, foreArmR: 9, thighL: 11 };
      const hit = (bone, region, amount, off = 0) => {
        const point = e.char.bones[bone].getWorldPosition(new V()); point.y += off;
        const dir = point.clone().sub(ctx.player.eye).normalize();
        ctx.enemies.applyDamage(e, { amount, type: 'bullet', point, dir, force: 12, source: 'smg', region, bone, severMult: 0 });
      };
      const cut = (region, bone) => ctx.enemies.model.sever(e, region, {
        amount: 60, type: 'slash', point: e.char.bones[bone].getWorldPosition(new V()), dir: new V(0.4, 0.3, -0.2).normalize(), force: 30, source: 'sword',
      }, null);
      const hp = e.maxHealth, s = S(e);
      // Whatever plate he drew comes off first: this is about what is under it.
      for (const q of e.plates) { q.hp = 0; q.mesh.visible = false; }
      e.armor = 0;
      if (name === 'down') { hit(B.spine, 'abdomen', hp * 0.3); if (!s.downed) { o.wounds.floor(s, s.injuries); ctx.enemies.model.drop(e, 0.8, 1); } }
      else if (name === 'shotleg') { for (let i = 0; i < 6 && !s.downed; i++) hit(B.thighL, 'legL', hp * 0.2, -0.15); }
      else if (name === 'leg') cut('shinL', 12);
      else if (name === 'hand') cut('handL', 7);
      else if (name === 'arm') hit(B.foreArmR, 'forearmR', hp * 0.26, -0.08);
      else if (name === 'bleeder') hit(B.thighL, 'legL', hp * 0.16, -0.12);
      else if (name === 'spine') { s.injuries.nonAmbulant = s.injuries.paralysed = true; o.wounds.floor(s, s.injuries); ctx.enemies.model.drop(e, 0.8, 1); }
      else if (name === 'dying') o.wounds.goMortal(s, s.injuries);
      window.__med.uid = e.uid;
      window.__med.t0 = ctx.time.elapsed;
    }, name);
    let n = 0, stage = '';
    const start = Date.now();
    for (;;) {
      await sleep(120);
      const at = await page.evaluate(far => {
        const { ctx } = window.__op2;
        const m = window.__med, o = ctx.enemies.outpost;
        const s = m.hurt.uid === m.uid ? m.S(m.hurt) : null, d = m.S(m.medic);
        const t = ctx.time.elapsed - m.t0;
        const b = s?.injuries;
        const line = [
          `medic ${d ? `${d.aidStage}${d.patient ? '' : ' free'} ${m.medic.behaviour?.name}` : 'gone'}`,
          s ? `man ${m.hurt.alive ? (s.downed ? 'down' : 'up') : 'dead'} ${b.condition} ev${s.evacuee} ${s.weapon} legs${m.hurt.maim.legs} arms${m.hurt.maim.arms} limp${b.limp} bandage ${m.hurt.bandages.toString(2)}` : 'man gone',
        ].join(' | ');
        if (line !== m.last) {
          m.log.push(`${t.toFixed(1)}s ${line}${s ? ` hp${Math.round(m.hurt.health / m.hurt.maxHealth * 100)} bleed${m.hurt.bleed.toFixed(1)} apart${m.hurt.position.distanceTo(m.medic.position).toFixed(1)}` : ''}`);
          m.last = line;
        }
        // The camera stands 4.6 m off the two of them, on whichever side has the clearest look at them.
        const near = m.medic.alive && m.medic.position.distanceTo(m.hurt.position) < 5;
        const mid = m.hurt.position.clone().lerp(near ? m.medic.position : m.hurt.position, 0.5), V = mid.constructor;
        let best = null;
        for (let i = 0; i < 16; i++) {
          const a = i / 16 * Math.PI * 2, from = mid.clone().setY(mid.y + 0.9);
          const to = new V(Math.sin(a) * far, 0.9, Math.cos(a) * far), len = to.length(), h = ctx.physics.raycast(from, to.normalize(), len);
          const eye = from.addScaledVector(to, Math.max(0.6, (h ? h.distance : len) - 0.25));
          const score = (h ? h.distance : len) - (m.cam !== undefined ? Math.abs(Math.atan2(Math.sin(a - m.cam), Math.cos(a - m.cam))) * 0.6 : 0);
          if (!best || score > best.score) best = { score, a, eye };
        }
        m.cam = best.a; m.eye = best.eye; m.look = mid.setY(mid.y + 0.65);
        return { t, stage: d?.aidStage ?? 'none', down: s?.downed ?? null, ev: s?.evacuee ?? null, alive: m.hurt.alive && m.hurt.uid === m.uid, free: !d?.patient, band: m.hurt.bandages };
      }, Number(process.env.MED_DIST ?? 4.6));
      if (pics && at.stage !== stage && n < 9) {
        stage = at.stage;
        await sleep(at.stage === 'none' ? 900 : at.stage === 'reach' ? 250 : 700);
        await shot(`${name}-${n++}-${at.stage}`);
      }
      if (at.t > seconds || (!at.alive && at.t > 4) || Date.now() - start > 90000) break;
      if (at.free && at.t > 12 && (at.ev === 2 || (at.down === false && at.band))) break;
    }
    if (pics) await shot(`${name}-${n++}-end`);
    out.cases[name].log = await page.evaluate(() => ({ log: window.__med.log, said: window.__med.said, tally: { ...window.__op2.ctx.enemies.outpost.medics.tally }, hostile: window.__op2.ctx.enemies.outpost.hostile, alive: window.__op2.ctx.enemies.alive.length }));
    const l = out.cases[name].log;
    console.error(`[med] ${name} ${JSON.stringify(made.squad)}\n   ${l.log.join('\n   ')}\n   said: ${l.said.slice(0, 14).join(' / ')}\n   ${JSON.stringify(l.tally)} hostile ${l.hostile} of ${l.alive}`);
    if (process.env.MED_OUT) writeFileSync(process.env.MED_OUT, JSON.stringify(out, null, 1));
  }
  return out;
}
