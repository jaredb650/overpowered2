// The Elite specialists on a co-op guest's screen (loopback): the host brings all five into Endless Humans, and the guest
// must dress them as itself, see each one's trick (sermon ring, beam and lock ring, the armoured gun, red eyes, the
// twins' frenzy), hear their lines, and log no errors.
//
//   node tools/shot.mjs --port <yours> --w 960 --h 600 --wait 500 --timeout 400 \
//     --script tools/scripts/coop-elite-specialists.mjs --out tools/out/<you>/coop-spec.png
import { calm, inMatch, live, startParty } from './coop-kit.mjs';

export default async function (host, { sleep, outDir }) {
  const party = await startParty(host, { transport: 'loop', players: 2, mode: 'outpost', sleep, out: { errors: [], checks: [], screenshots: [] } });
  const guest = party.guest;
  const errors = [];
  for (const [name, page] of [['host', host], ['guest', guest]]) {
    page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error') errors.push(`${name} console: ${m.text()}`); });
  }
  await inMatch(party.pages, party.mode.contract);
  await live(party, { enemies: 4 });
  await calm(host);
  for (const page of party.pages) {
    await page.evaluate(() => window.__op2.ctx.enemies.preloadElite());
    await page.evaluate(() => { window.__op2.ctx.player.modifiers.invulnerable = true; });
  }
  await sleep(2000);
  await guest.evaluate(async () => {
    const { ctx } = window.__op2;
    // The wire carries the row and the voice; each screen finds the recording itself (ui/hud/voices.ts).
    const { clipFor, VOICED } = await import('/src/enemies/outpost/chatter/voices.ts');
    const manifest = new Set((await (await fetch('/audio/chatter/manifest.json')).json()).clips);
    for (const clip of manifest) VOICED.clips.add(clip);
    const seen = window.__seen = { lines: {}, noClip: [], ring: false, beam: false, lockRing: false, gun: null, feed: [] };
    ctx.events.on('comms:line', l => {
      if (!/^el(Preach|PreacherDown|Director|Gun|Eye|Twin)/.test(l.kind ?? '')) return;
      seen.lines[l.kind] = (seen.lines[l.kind] ?? 0) + 1;
      const clip = clipFor(l.row, {}, l.voice);
      if (!clip || !manifest.has(clip)) seen.noClip.push(l.kind);
    });
    const feed = ctx.hud.feed.bind(ctx.hud);
    ctx.hud.feed = (text, ...rest) => { seen.feed.push(text); return feed(text, ...rest); };
    const look = () => {
      const scene = ctx.render.scene;
      scene.traverse(o => {
        if (o.name === 'sermonRing' && o.visible) seen.ring = true;
        if (o.name === 'directorBeam' && o.visible) seen.beam = true;
        if (o.name === 'directorLock' && o.visible) seen.lockRing = true;
      });
      const gun = ctx.progression.callInsManager?.emplacements?.all.find(g => g.level.elite);
      if (gun) seen.gun = { name: gun.level.name, shield: gun.level.shield.width };
      requestAnimationFrame(look);
    };
    look();
  });

  const made = await host.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.waves.running = false;
    const o = ctx.enemies.outpost;
    const V = ctx.player.position.constructor;
    const p = ctx.player.position, f = ctx.player.forward;
    const right = new V(-f.z, 0, f.x).normalize();
    const spot = (side, out) => {
      const at = new V(p.x + f.x * out + right.x * side, p.y, p.z + f.z * out + right.z * side);
      ctx.world.nav.nearest(at, 8, at);
      return at;
    };
    const out = {};
    let side = -5;
    for (const kind of ['preacher', 'director', 'emplacement', 'panoptic', 'twins']) {
      const men = [o.elite.bring(kind, spot(side, 11))];
      if (kind === 'emplacement' || kind === 'twins') men.push(o.elite.bring(kind, spot(side + 1.2, 12), o.soldierOf(men[0])?.squad ?? null));
      for (const e of men) if (e) { const s = o.soldierOf(e); s.grenades = s.flashes = 0; e.attacks = e.attacks.filter(a => a.name.startsWith('elite_never')); }
      out[kind] = men.filter(Boolean).map(e => e.uid);
      side += 2.6;
    }
    window.__uids = out;
    return out;
  });

  await sleep(12000);
  const dressed = await guest.evaluate(uids => {
    const { ctx } = window.__op2;
    const out = {};
    for (const [kind, list] of Object.entries(uids)) {
      out[kind] = list.map(uid => {
        const e = ctx.enemies.alive.find(x => x.uid === uid) ?? ctx.coop?.world?.replicas?.enemy?.(uid);
        if (!e) return 'missing';
        const parts = e.char.props.map(p => p.object.name).filter(n => /^(preacher|director|crew|panoptic|twin)/.test(n));
        return `${e.id}: ${parts.join('+') || 'NO KIT'}`;
      });
    }
    return out;
  }, made);
  await guest.screenshot({ path: `${outDir}/specialists-guest.png` });

  // One twin dies on the host: the guest's survivor must go into the frenzy.
  await host.evaluate(() => {
    const { ctx } = window.__op2;
    const e = ctx.enemies.alive.find(x => x.uid === window.__uids.twins[0]);
    if (e) ctx.enemies.applyDamage(e, { amount: 99999, type: 'true', point: e.center.clone(), dir: e.center.clone().set(0, 0, 1), force: 2, source: 'harrow' });
  });
  await sleep(2500);
  // The Preacher dies: his lights go out on the guest and a line mourns him.
  await host.evaluate(() => {
    const { ctx } = window.__op2;
    const e = ctx.enemies.alive.find(x => x.uid === window.__uids.preacher[0]);
    if (e) ctx.enemies.applyDamage(e, { amount: 99999, type: 'true', point: e.center.clone(), dir: e.center.clone().set(0, 0, 1), force: 2, source: 'harrow' });
  });
  await sleep(2500);
  const seen = await guest.evaluate(() => window.__seen);
  const hostGun = await host.evaluate(() => window.__op2.ctx.enemies.outpost.weaponsTeam.guns.filter(g => g.gun.level.elite).length);
  const checks = {
    dressed: Object.values(dressed).flat().every(v => /: \w/.test(v) && !v.includes('NO KIT')),
    sermonRing: seen.ring,
    beamAndLockRing: seen.beam && seen.lockRing,
    eliteGunOnGuest: !!seen.gun && hostGun > 0,
    frenzy: seen.feed.includes('NEURAL TWIN IN FRENZY'),
    lines: Object.keys(seen.lines).length > 0 && seen.noClip.length === 0,
  };
  // The shape tools/scripts/coop-all.mjs reads: the checks that passed, the ones that did not.
  const passed = Object.keys(checks).filter(k => checks[k]);
  const failed = [...Object.keys(checks).filter(k => !checks[k]), ...errors];
  return { checks: passed, failed, ok: failed.length === 0, made, dressed, seen, hostGun, errors };
}
