// Does a wound lie where the round went? One man at a time on the Test Range is killed or hit with a real gun from real positions, and
// what his body was given is read back: for a head, how far the break's middle is from the round's own line and which of the ways a head
// goes was picked; for a chest, whether it was blown open, by how many rounds, and how far the opening is from the line.
//
//   AUDIT_N=40 node tools/shot.mjs --port <yours> --url "/?map=range&contract=outpost&autostart=1&dev=1" --wait 0 --timeout 600 \
//     --script tools/scripts/gore-audit.mjs --out tools/out/<you>/audit.png
//
// AUDIT_GUNS (comma list), AUDIT_N (men a gun and part), AUDIT_ARCH, AUDIT_PARTS (head,chest), AUDIT_DIST (metres).
import { mulberry32 } from './lib/steady.mjs';
const env = process.env;
export async function before(page) {
  await page.addInitScript(`Math.random = (${mulberry32})(7);`);
  await page.addInitScript(() => localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 2, autoQuality: false, music: 0 })));
}
export default async function (page) {
  await page.waitForFunction(() => window.__op2?.game.state === 'playing' && !!window.__lab, null, { timeout: 125000 });
  return page.evaluate(async o => {
    const { ctx, game } = window.__op2, lab = window.__lab, p = ctx.player, V = p.eye.constructor, g = ctx.gore, B = { chest: 2, head: 4 };
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time); game.frame = ctx.time.tick = () => {};
    lab.settings.overlay = lab.settings.progression = false; p.modifiers.invulnerable = true;
    let n = 0; const step = () => { tick(1 / 60); frame(n++ % 12 === 0); };
    const rows = [], errors = [];
    // What the round did, as it was dealt.
    let shot = null; const wrap = (obj, name, f) => { const old = obj[name]; if (typeof old !== 'function') return; obj[name] = function (...a) { f(a); return old.apply(this, a); }; };
    wrap(g, 'headshot', ([c, d, , out]) => { if (shot && c === shot.char && !shot.head) { shot.head = out ?? 'default'; shot.line ??= { p: d.point.clone(), d: d.dir.clone().normalize() }; c.bones[4].updateWorldMatrix(true, false); const inv = c.bones[4].matrixWorld.clone().invert(); shot.at = d.point.clone().applyMatrix4(inv); } });
    wrap(g, 'blowOut', ([c, d]) => { if (shot && c === shot.char && !shot.blown && !c.torsoTrauma?.opened) { shot.blown = shot.hits; shot.line = { p: d.point.clone(), d: d.dir.clone().normalize() }; } });
    wrap(g, 'wound', ([c, d]) => { if (shot && c === shot.char) { shot.hits++; shot.last = { p: d.point.clone(), d: d.dir.clone().normalize(), bone: d.bone, amount: d.amount }; } });
    wrap(g, 'gib', ([c]) => { if (shot && c === shot.char) shot.gib = true; });
    const off = (line, pt) => { const v = pt.clone().sub(line.p); return v.sub(line.d.clone().multiplyScalar(v.dot(line.d))).length(); };
    for (const part of o.parts) for (const gun of o.guns) {
      try { ctx.weapons.give(gun); ctx.weapons.switchTo(gun); } catch (e) { errors.push(String(e)); continue; }
      const tally = { part, gun, men: 0, killed: 0, outcomes: {}, stump: 0, fitted: 0, off: [], blown: 0, blownShots: [], hits: [], gibs: 0 };
      for (let k = 0; k < o.n; k++) {
        ctx.enemies.reset(); lab.spawner.clearBodies(); ctx.weapons.refillMagazines();
        const a = (k * 0.618 % 1 - 0.5) * 2.4, dist = o.dist;
        p.teleport(new V(0, 0.1, 9), 0);
        const e = lab.spawner.place(o.arch, new V(0, 0, 9 - dist), 'off'); if (!e) { errors.push('no man'); break; }
        e.yaw = a; e.char.root.rotation?.set?.(0, a, 0);
        for (let i = 0; i < 40; i++) step();
        shot = { char: e.char, hits: 0 };
        const bone = e.char.bones[B[part]], jx = (k * 0.7548 % 1 - 0.5) * (part === 'head' ? 0.11 : 0.2), jy = (k * 0.5698 % 1) * (part === 'head' ? 0.12 : 0.18) + 0.02;
        for (let i = 0; i < 200 && e.alive; i++) {
          const t = new V(jx, jy, 0).applyMatrix4(bone.matrixWorld).sub(p.eye); p.yaw = Math.atan2(-t.x, -t.z); p.pitch = Math.atan2(t.y, Math.hypot(t.x, t.z));
          ctx.input.simulate('fire', i % 6 < 3); step(); if (i % 60 === 59) await new Promise(f => setTimeout(f));
        }
        ctx.input.simulate('fire', false); for (let i = 0; i < 8; i++) step();
        tally.men++; if (!e.alive) tally.killed++; tally.hits.push(shot.hits); if (shot.gib) tally.gibs++;
        if (part === 'head' && shot.head) {
          tally.outcomes[shot.head] = (tally.outcomes[shot.head] ?? 0) + 1;
          const head = e.char.bones[4], face = g.faces?.faces?.get?.(e.char), cuts = face?.cuts?.filter(c => c.section) ?? [];
          if (e.char.hasStandIn?.(4)) tally.stump++;
          else if (cuts.length && shot.line) { tally.fitted++; const c = cuts[cuts.length - 1], axis = c.half.clone().normalize(), v = shot.at.clone().sub(c.centre), along = v.dot(axis);
            // From where the round went in to the middle of the opening, on the skin: the axis of the break against the contact.
            const miss = v.sub(axis.clone().multiplyScalar(along)).length() / (e.char.faceFit?.scale ?? 1); tally.off.push([+(100 * miss).toFixed(1), +(100 * miss).toFixed(1), c.classic ? 'classic' : 'new']); }
        }
        if (part === 'chest' && shot.blown) { tally.blown++; tally.blownShots.push(shot.blown); }
        shot = null;
      }
      const med = l => l.length ? [...l].sort((x, y) => x - y)[l.length >> 1] : null;
      rows.push({ ...tally, off: undefined, blownShots: undefined, hits: med(tally.hits), openedAtHit: med(tally.blownShots), offMiddleCm: med(tally.off.map(x => x[0])), offMouthCm: med(tally.off.map(x => x[1])), offMouthWorst: Math.max(0, ...tally.off.map(x => x[1])), sample: tally.off.slice(0, 6) });
    }
    return { rows, errors: errors.slice(0, 5) };
  }, { n: Number(env.AUDIT_N ?? 24), arch: env.AUDIT_ARCH ?? 'trooper', dist: Number(env.AUDIT_DIST ?? 5), parts: (env.AUDIT_PARTS ?? 'head,chest').split(','), guns: (env.AUDIT_GUNS ?? 'harrow,smg,shotgun,ultramag,gimlet,sprig').split(',') });
}
