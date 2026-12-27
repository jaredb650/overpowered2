// What the squads do in a real round, caught as it happens (docs/notes/soldier-ai.md): a scripted player fights a real wave, and as soon
// as the thing asked for begins the camera goes to it. Frozen clock, for tools/sheet.mjs:
//
//   MOMENT=slap WAVE=8 node tools/sheet.mjs --port <yours> --url "/?contract=outpost&map=killhouse&autostart=1&dev=1" \
//     --script tools/scripts/soldier-ai-film.mjs --frames 16 --every 120 --out tools/out/<you>/slap.png
//
// MOMENT: slap, haul, knees, table, pair, wall, stack, barge, cap, refuse, tap, mourn, prop, stand, charge, last, radio, beckon.
// WAVE the round (8), SEED (1), FORCE=1 pushes it along (frightens a man beside a steady one, empties the wave to its last men...),
// BOT=0 leaves the player standing, DIST the camera's distance (3.4), MOST the seconds it waits for (150).
import * as steady from './lib/steady.mjs';

const what = process.env.MOMENT ?? 'slap';
const seed = Number(process.env.SEED ?? 1);

export async function before(page) {
  await page.addInitScript(() => localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 2, autoQuality: false, music: 0, master: 0 })));
}

const FIND = {
  slap: s => ['slap', 'shake'].includes(s.posture),
  haul: s => s.posture === 'haul',
  knees: s => s.posture === 'haulUp',
  table: s => s.posture === 'flipTable',
  pair: s => s.corner2 && s.cornerBack && s.stage === 'peek' && s.task === 'hold' && s.corner2.stage === 'peek' && /^wall/.test(s.posture),
  wall: s => /^wall(Left|Right)$/.test(s.posture) && s.stage === 'hide' && s.task === 'hold' && s.squad.inContact,
  lean: s => /^wallLean|^wallLow/.test(s.posture) && s.e.hasLos,
  stack: s => s.posture === 'stackUp',
  barge: s => s.posture === 'barge',
  cap: s => s.posture === 'capUp',
  refuse: s => s.posture === 'refuse' && s.fighting,
  shove: s => s.posture === 'shove',
  tap: s => s.posture === 'tapOut',
  mourn: s => s.posture === 'kneelBy',
  prop: s => s.posture === 'propped',
  stand: s => s.lastMan && !s.charging && s.task === 'hold',
  charge: s => s.charging,
  radio: s => s.lastWords,
  beckon: s => s.posture === 'beckon' && s.fighting,
  vault: s => s.vaulting,
  fetch: s => s.errand?.kind === 'radio' && s.errand.stage === 'do',
  dive: s => window.__dived === s,
};

export default async function film(page) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' || true, null, { timeout: 240000 });
  const until = async (js, most) => {
    for (let i = 0; i < most; i += 6) {
      if (await page.evaluate(js)) return i;
      await steady.frames(page, 6);
    }
    return -1;
  };
  const out = { what, ready: await until('window.__op2?.game?.state === "playing"', 4000) };
  await page.evaluate(({ find, wave, bot, force, what, seedAt }) => {
    const { ctx } = window.__op2, o = ctx.enemies.outpost, p = ctx.player;
    p.modifiers.invulnerable = true;
    // Nothing is drawn while it waits: minutes of a fight go by in a fraction of the time.
    window.__draw = ctx.render.render; let n = 0;
    ctx.render.render = function (...a) { if (window.__shotOn || ++n % 120 === 0) window.__draw.apply(this, a); };
    document.querySelectorAll('.lab-hint, .lab-aim').forEach(e => e.remove());
    if (wave > 1) ctx.waves.jumpTo(wave);
    window.__find = new Function('s', `return (${find})(s)`);
    const V = p.position.constructor;
    const st = window.__bot = { target: null, at: 0, moveAt: 0, shots: 0 };
    const upd = o.update.bind(o);
    const nav = ctx.world.nav;
    o.update = (...a) => {
      upd(...a);
      const now = ctx.time.elapsed;
      if (!window.__shotOn && bot) {
        // He looks at the nearest man he can see, shoots in bursts, and now and then is somewhere else.
        const eye = p.eye;
        if (!st.target?.alive || now > st.at) {
          st.at = now + 1.4;
          st.target = null;
          let least = 45;
          for (const s of o.soldiers) if (s.e.alive && !s.surrendered && s.e.hasLos && s.e.dist < least) { least = s.e.dist; st.target = s.e; }
        }
        if (st.target) {
          const t = st.target.center;
          p.yaw = Math.atan2(p.position.x - t.x, p.position.z - t.z);
          p.pitch = Math.atan2(t.y - eye.y, Math.hypot(t.x - eye.x, t.z - eye.z));
          if (now % 2.6 < 0.8 && now - st.shots > 0.13) {
            st.shots = now;
            const dir = t.clone().sub(eye).normalize(); dir.x += Math.sin(now * 91) * 0.02; dir.y += Math.sin(now * 57) * 0.02;
            ctx.events.emit('weapon:fired', { weapon: 'smg', origin: eye.clone(), direction: dir });
            ctx.combat.fireRay(eye.clone(), dir, { damage: 13, source: 'smg', team: 'player' });
          }
        }
        if (now > st.moveAt) {
          st.moveAt = now + 11;
          const near = o.soldiers.filter(s => s.fighting && s.e.alive);
          const g = near[Math.floor(Math.abs(Math.sin(now * 13 + seedAt)) * near.length)];
          if (g) {
            const a = now * 2.4, to = new V(g.e.position.x + Math.sin(a) * 15, g.e.position.y, g.e.position.z + Math.cos(a) * 15);
            if (nav.nearest(to, 5, to) && !o.soldiers.some(s => s.e.position.distanceTo(to) < 9)) p.teleport(to.setY(to.y + 0.05), p.yaw);
          }
        }
      }
      if (force && !window.__shotOn) window.__force?.(o, ctx, now);
    };
    window.__force = (o, ctx, now) => {
      if (now < (window.__forceAt ?? 0)) return;
      window.__forceAt = now + 1.5;
      const men = o.soldiers.filter(s => s.fighting && s.e.alive && !s.elite && !s.squad.directed);
      const steadyNear = s => men.some(m => m !== s && m.state === 'steady' && m.e.position.distanceTo(s.e.position) < 10);
      if (what === 'slap' || what === 'haul' || what === 'knees' || what === 'beckon') {
        const s = men.find(m => m.state === 'steady' && !m.isLeader && steadyNear(m) && m.e.dist > 8 && m.e.dist < 24 && !o.nerve.busy(m));
        if (!s) return;
        if (what === 'slap') { s.morale = -20; s.steadyAt = 0; s.steadyTries = 0; } else { o.collapse(s, 'surrender'); s.steadyAt = 0; }
      } else if (what === 'charge' || what === 'radio') {
        const s = men.find(m => m.e.dist > 10 && m.e.dist < 26 && m.e.hasLos && m.def.sidearm); if (s && !window.__done) { window.__done = true; o.lastMen.end(what, s); }
      } else if (what === 'stand') {
        const s = men.find(m => m.e.dist > 10 && m.e.dist < 26);
        const three = s ? men.filter(m => m.e.position.distanceTo(s.e.position) < 14).slice(0, 3) : [];
        if (three.length === 3 && !window.__done) { window.__done = true; o.lastMen.make('stand', three); }
      } else if (what === 'pair') {
        for (const q of o.squads) q.pairAt = 0;
      } else if (what === 'refuse' || what === 'shove') {
        for (const q of o.squads) if (q.leader?.fighting && q.members.length > 2 && q.leader.e.dist < 28) { for (const m of q.members) if (m !== q.leader) { m.morale = 45; m.state = 'shaken'; } o.moments.refuse(q, now); }
      } else if (what === 'stack' || what === 'barge') {
        for (const q of o.squads) if (!q.directed && q.members.length > 2 && !q.inContact && q.drill !== 'breach') { q.ordered = 'breach'; q.orderedUntil = now + 9; q.stackReadyAt = 0; q.thinkAt = 0; q.planLength = 0; }
      } else if (what === 'fetch') {
        const q = o.squads.find(k => k.radioman?.fighting && k.members.length > 2 && k.radioman.e.dist < 28);
        if (q && !window.__done) { window.__done = true; const r = q.radioman; q.radioman = null; o.moments.fetchRadio(q, r.e.position.clone(), m => { q.radioman = m; o.comms.say('radioGrab', m); }); ctx.enemies.withdraw(r.e); }
      } else if (what === 'cap') {
        o.scenes.capAt = 0;
      } else if (what === 'prop') {
        const s = men.find(m => steadyNear(m)); if (s) o.setDowned?.(s, true);
      }
    };
  }, { find: String(FIND[what]), wave: Number(process.env.WAVE ?? 8), bot: process.env.BOT !== '0', force: process.env.FORCE === '1', what, seedAt: seed });
  out.found = await until('!!(window.__man = window.__op2.ctx.enemies.outpost.soldiers.find(s => s.e.alive && s.e.dist < 28 && window.__find(s)))', Number(process.env.MOST ?? 150) * 62);
  out.stats = await page.evaluate(() => { const o = window.__op2.ctx.enemies.outpost; return { wave: o.waves.wave, nerve: o.nerve.stats, scenes: o.scenes.stats, moments: o.moments.stats, last: o.lastMen.stats, at: +window.__op2.ctx.time.elapsed.toFixed(1) }; });
  await page.evaluate(({ dist }) => {
    document.querySelectorAll('[class*=flash], [class*=grain]').forEach(e => { e.style.opacity = 0; });
    const { ctx } = window.__op2, o = ctx.enemies.outpost, s = window.__man, cam = ctx.render.camera, V = ctx.player.position.constructor;
    window.__shotOn = true;
    // The game stops moving men the player cannot see. This camera is not the player.
    ctx.enemies.localView = e => ({ dist: Math.min(e.dist, 8), inView: true, lod: 0 });
    ctx.viewmodel.update = () => {}; ctx.viewmodel.root.visible = false;
    document.querySelectorAll('#hud, .hud').forEach(h => { h.style.visibility = 'hidden'; });
    if (!s) return;
    const mate = s.corner2 ?? o.nerve.active?.find(j => j.by === s || j.to === s);
    const other = s.corner2 ?? (mate ? (mate.by === s ? mate.to : mate.by) : null);
    const mid = () => { const m = s.e.position.clone(); if (other?.e.alive && other.e.position.distanceTo(m) < 4) m.lerp(other.e.position, 0.5); return m; };
    let eye = null;
    const pick = () => {
      const m = mid(); const from = m.clone().setY(m.y + 1.3); let best = null, far = 0;
      const base = other ? Math.atan2(other.e.position.x - s.e.position.x, other.e.position.z - s.e.position.z) + Math.PI / 2 : s.e.yaw + 0.7;
      for (const k of [0, Math.PI, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.2, -2.2]) {
        const dir = new V(Math.sin(base + k), 0.16, Math.cos(base + k)).normalize();
        const hit = ctx.physics.raycast(from, dir, dist + 0.3, 1);
        const d = hit ? hit.distance - 0.3 : dist;
        if (d > far + 0.4) { far = d; best = from.clone().addScaledVector(dir, d); }
      }
      return best ?? from.clone().setY(from.y + 1.5);
    };
    const look = new V(); let first = true;
    ctx.camera.update = () => {
      const m = mid();
      eye ??= pick();
      // Stay with him if he goes somewhere.
      if (eye.distanceTo(m) > dist + 2.6 || ctx.physics.raycast(eye, m.clone().setY(m.y + 1.2).sub(eye).normalize(), Math.max(0.1, eye.distanceTo(m) - 0.6), 1)) eye = pick();
      look.lerp(m.setY(m.y + 0.95), first ? 1 : 0.2); first = false;
      cam.position.copy(eye); cam.lookAt(look); cam.fov = 52; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    };
  }, { dist: Number(process.env.DIST ?? 3.4) });
  out.man = await page.evaluate(() => { const s = window.__man; return s && { id: s.e.id, posture: s.posture, dist: +s.e.dist.toFixed(1), state: s.state }; });
  // TRACE=1: what the two of them do over the next seconds, in words.
  if (process.env.TRACE) {
    out.trace = [];
    for (let i = 0; i < Number(process.env.TRACE) * 7; i++) {
      out.trace.push(await page.evaluate(() => {
        const o = window.__op2.ctx.enemies.outpost, s = window.__man, j = window.__pairOf ??= o.nerve.active.find(j => j.by === s || j.to === s) ?? null;
        const say = m => m && `${m.e.uid}/${m.posture}/${m.e.char.anim.posture?.name}/${m.e.behaviour?.name}/${m.state}/${m.fate}/d${m.e.dist.toFixed(0)}/v${m.e.velocity.length().toFixed(1)}`;
        return `${window.__op2.ctx.time.elapsed.toFixed(2)} ${j ? j.stage : '-'} ${o.nerve.active.includes(j) ? 'on' : 'off'} | ${say(j ? j.by : s)} | ${say(j ? j.to : s.corner2)}`;
      }));
      await steady.frames(page, 9);
    }
  }
  return out;
}
