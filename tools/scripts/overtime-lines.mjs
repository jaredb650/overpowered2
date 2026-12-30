// Endless Humans Overtime, piece 1D, in real Chrome: General Whitcombe's handover lines play with their clips, and a synthetic
// commitment (`overtime:commit`, the Flame Trooper) reads his authorisation, with its clips and stamp, then his between-round line.
//
//   node tools/shot.mjs --port 5306 --url "/?contract=outpost&map=killhouse&autostart=1&dev=1&cmdwave=10" --dpr 2 --w 1440 --h 900 \
//     --script tools/scripts/overtime-lines.mjs --out tools/out/ot-1d/lines.png --wait 500 --timeout 300
//
// Writes <out>-handover.png (Whitcombe's page up) and <out>-commit.png (the authorisation with its stamp), and prints every Overtime
// clip the page started and finished. Troops are not built yet, so the probe registers a stand-in Flame Trooper builder (the desk
// reads an authorisation only for a troop that will really come) and raises the break and the commitment itself.
import { bringHimToHisKnees } from './lib/commander-exo.mjs';

export default async function overtimeLines(page, h) {
  const out = {};
  const shot = name => h.shot(name).catch(e => console.error(`shot ${name} failed: ${e.message.split('\n')[0]}`));
  const until = async (fn, ms, arg) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await page.evaluate(fn, arg)) return true;
      await h.sleep(200);
    }
    return false;
  };
  out.booted = await until(() => window.__op2?.game?.state === 'playing', 90000);
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    window.__ctx = ctx;
    window.__c = ctx.enemies.outpost.commander;
    ctx.player.takeDamage = () => {};
    // Every clip the page starts, and whether it played to its end.
    window.__clips = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      const src = decodeURIComponent(this.currentSrc || this.src || '');
      if (/audio\/(voice|chatter)\/ot\./.test(src)) {
        const rec = { clip: src.replace(/^.*audio\//, ''), t: Math.round(performance.now()), playing: false, ended: false };
        window.__clips.push(rec);
        this.addEventListener('playing', () => { rec.playing = true; }, { once: true });
        this.addEventListener('ended', () => { rec.ended = true; rec.dur = Math.round(this.duration * 10) / 10; }, { once: true });
      }
      return play.call(this);
    };
    // Each page of the box as it comes up: who, its words, its stamp.
    window.__pages = [];
    const box = document.querySelector('.cmd-box');
    new MutationObserver(() => {
      if (!box.classList.contains('on')) return;
      const name = box.querySelector('.cmd-name')?.textContent ?? '';
      const stamp = box.querySelector('.cmd-stamp')?.textContent ?? '';
      const last = window.__pages[window.__pages.length - 1];
      const key = `${name}|${box.className}|${stamp}`;
      if (!last || last.key !== key) window.__pages.push({ key, name, stamp, t: Math.round(performance.now()) });
    }).observe(box, { attributes: true, attributeFilter: ['class'], subtree: true, childList: true, characterData: true });
  });
  // Round 10: clear the field and kill the Commander (as overtime-handover.mjs does).
  await until(() => window.__ctx.waves.wave === 10, 20000);
  await h.sleep(1500);
  await page.evaluate(() => {
    const ctx = window.__ctx;
    const w = ctx.waves;
    w.cursor = w.queue.length;
    w.seat = 0;
    ctx.enemies.queued = 0;
    ctx.enemies.killAll('test');
  });
  await bringHimToHisKnees(page, h.sleep);
  const t0 = Date.now();
  while (Date.now() - t0 < 20000 && !(await page.evaluate(() => window.__c.person.dead))) {
    await page.evaluate(() => {
      const e = window.__c.person.body;
      if (!e || !e.alive) return;
      e.armor = 0;
      if (e.plates) e.plates.length = 0;
      e.health = Math.min(e.health, 5);
      window.__ctx.enemies.applyDamage(e, { amount: 9999, type: 'bullet', point: e.center.clone(), dir: e.center.clone().setY(0).normalize(), force: 0, source: 'smg', region: 'chest' });
    });
    await h.sleep(250);
  }
  // The handover: wait for Theatre's first page, let him speak, take the picture.
  out.theatreUp = await until(() => window.__pages.some(p => p.name === 'Gen. Whitcombe'), 60000);
  await h.sleep(2500);
  await shot('handover');
  out.formUp = await until(() => !!document.querySelector('.scr-overtime') && document.querySelector('.scr-overtime').style.display !== 'none', 90000);
  out.handoverClips = await page.evaluate(() => window.__clips.map(c => ({ ...c })));
  // Accept, as the form's button does (the restyled form's buttons answer through the menu's own input, not a plain click).
  await page.evaluate(() => window.__ctx.hud.answerOvertime(true));
  out.accepted = await until(() => window.__op2.game.state === 'playing', 10000);
  await until(() => window.__clips.some(c => c.clip.includes('ot.theatre.answer.accepted') && c.ended), 20000);
  await h.sleep(1500);
  // A synthetic break and commitment: the Flame Trooper, with a stand-in builder so the desk knows he will come.
  out.commit = await page.evaluate(async () => {
    const troops = await import('/src/enemies/outpost/overtime/troops.ts');
    troops.registerTroop({ id: 'flameTrooper', enlist() {} });
    const ev = window.__ctx.events;
    const n = window.__clips.length;
    ev.emit('overtime:cleared', { round: 11, special: false, score: 0, credits: 0 });
    ev.emit('overtime:commit', { round: 12, what: { kind: 'troop', troop: 'flameTrooper' } });
    return n;
  });
  out.stampUp = await until(() => (document.querySelector('.cmd-stamp')?.textContent ?? '').includes('OT-13'), 20000);
  await h.sleep(4000);
  await shot('commit');
  // Let the authorisation and his line play out.
  await until(() => window.__clips.filter(c => /ot\.theatre\.(auth|break)/.test(c.clip)).length >= 3 && window.__clips.every(c => c.ended), 60000);
  await h.sleep(1500);
  out.clips = await page.evaluate(() => window.__clips.map(c => ({ ...c })));
  out.pages = await page.evaluate(() => window.__pages.map(p => `${p.name}${p.stamp ? ` [${p.stamp}]` : ''}`));
  console.log(JSON.stringify(out, null, 1));
}
