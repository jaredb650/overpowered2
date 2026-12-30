// Endless Humans Overtime, piece 1A, in real Chrome: the Commander dies on round 10, the handover plays, the Council's form
// comes up over the paused run, and then one of the answers. Run through tools/shot.mjs on your own port:
//
//   node tools/shot.mjs --port 5301 --url "/?contract=outpost&map=killhouse&autostart=1&dev=1&cmdwave=10" --dpr 2 --w 1440 --h 900 \
//     --script tools/scripts/overtime-handover.mjs --out tools/out/ot-1a/ot.png --wait 500 --timeout 240
//
// OT_ANSWER=accept (default): accept, the 60 s break with the pod, the round 11 banner, then a death in round 12.
// OT_ANSWER=clockout: clock out, and today's end screen. OT_SKIP=1 presses E through the handover instead of reading it.
// Writes <out>-form.png, <out>-round11.png, <out>-died.png (or <out>-clockout.png) and prints the numbers.
import { bringHimToHisKnees } from './lib/commander-exo.mjs';

const answer = process.env.OT_ANSWER ?? 'accept';
const skip = process.env.OT_SKIP === '1';

export default async function overtime(page, h) {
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
    const P = ctx.player;
    window.__hurt = P.takeDamage.bind(P);
    P.takeDamage = () => {};
    window.__log = [];
    // The band is a fixed width with its words centred: true when the words are inside it.
    window.__fits = () => {
      const band = document.querySelector('.band');
      const words = band?.querySelector('.band-in');
      return !!band && !!words && words.scrollWidth <= band.clientWidth + 1;
    };
    // Every change of game state, with where it came from: the form must hold the run paused until it is answered.
    window.__states = [];
    ctx.events.on('game:state', e => window.__states.push([Math.round(performance.now()), e.from, e.to, String(new Error().stack).split('\n').slice(2, 8).join(' | ')]));
    const at = () => Math.round(performance.now());
    // Who is on the alive list as round 11 starts, and a second later: the corner's "left" must match the banner's men.
    const census = () => {
      const m = ctx.enemies;
      const o = ctx.enemies.outpost;
      return {
        alive: m.alive.map(e => `${e.id}#${e.uid}${e.isBoss ? ' boss' : ''}${e.alive ? '' : ' dead'}`),
        queued: m.queued, prisoners: o?.prisoners ?? 0, remaining: m.remaining, hostile: o?.hostile,
      };
    };
    window.__census = census;
    ctx.events.on('wave:start', e => { if (e.wave === 11) window.__at11 = { total: e.total, ...census() }; });
    // Each page of the box as it comes up: who, and its first words.
    window.__pages = [];
    const box = document.querySelector('.cmd-box');
    if (box) new MutationObserver(() => {
      const name = box.querySelector('.cmd-name')?.textContent ?? '';
      const on = box.classList.contains('on');
      const last = window.__pages[window.__pages.length - 1];
      const key = `${on ? name : '(closed)'}|${box.className}`;
      if (!last || last.key !== key) window.__pages.push({ key, t: at() });
    }).observe(box, { attributes: true, attributeFilter: ['class'] });
    for (const ev of ['commander:fulfilled', 'commander:done', 'overtime:offered', 'overtime:choice', 'overtime:ended', 'wave:start', 'wave:clear', 'run:end']) {
      ctx.events.on(ev, p => window.__log.push({ ev, t: at(), p: JSON.parse(JSON.stringify(p ?? {})) }));
    }
  });
  // Round 10 is up (cmdwave=10). Bring him down now, clear the field, and kill him.
  await until(() => window.__ctx.waves.wave === 10, 20000);
  await h.sleep(1500);
  await page.evaluate(() => {
    const ctx = window.__ctx;
    // The rest of round 10 is still queued outside the wire: send nobody else, kill who is here, so the round clears once he is down.
    const w = ctx.waves;
    w.cursor = w.queue.length;
    w.seat = 0;
    ctx.enemies.queued = 0;
    ctx.enemies.killAll('test');
  });
  await bringHimToHisKnees(page, h.sleep);
  // His suit takes a hit at a time through its armour stages: hit him until he is down.
  const t0 = Date.now();
  out.hits = 0;
  while (Date.now() - t0 < 20000 && !(await page.evaluate(() => window.__c.person.dead))) {
    await page.evaluate(() => {
      const e = window.__c.person.body;
      if (!e || !e.alive) return;
      e.armor = 0;
      if (e.plates) e.plates.length = 0;
      e.health = Math.min(e.health, 5);
      window.__ctx.enemies.applyDamage(e, { amount: 9999, type: 'bullet', point: e.center.clone(), dir: e.center.clone().setY(0).normalize(), force: 0, source: 'smg', region: 'chest' });
    });
    out.hits++;
    await h.sleep(250);
  }
  out.dead = await page.evaluate(() => window.__c.person.dead);
  if (!out.dead) throw new Error(`the Commander would not die: ${JSON.stringify(out)}`);
  out.cleared10 = await until(() => window.__log.some(l => l.ev === 'wave:clear' && l.p.wave === 10), 15000);
  const tDead = Date.now();
  // The handover: his last words, the Council's receipt, Theatre Command, the objection. Read, or pressed through.
  let formUp = false;
  while (Date.now() - tDead < 90000) {
    if (skip) {
      await page.evaluate(() => window.__ctx.input.simulate('interact', true));
      await h.sleep(60);
      await page.evaluate(() => window.__ctx.input.simulate('interact', false));
    }
    if (await page.evaluate(() => !!document.querySelector('.scr-overtime') && document.querySelector('.scr-overtime').style.display !== 'none')) {
      formUp = true;
      break;
    }
    await h.sleep(skip ? 400 : 250);
  }
  out.formUp = formUp;
  out.handoverSeconds = Math.round((Date.now() - tDead) / 100) / 10;
  out.formState = await page.evaluate(() => {
    const log = window.__log;
    const done = log.filter(l => l.ev === 'commander:done').pop();
    const offered = log.find(l => l.ev === 'overtime:offered');
    return {
      state: window.__op2.game.state,
      lastPageToFormMs: done && offered ? offered.t - done.t : null,
      offered: offered?.p ?? null,
      wave: window.__ctx.waves.wave,
      phase: window.__ctx.waves.phase,
    };
  });
  // Paused under it: the break's clock and the world's clock stand still.
  const before = await page.evaluate(() => [window.__ctx.waves.nextWaveIn, window.__ctx.time.elapsed]);
  await h.sleep(1500);
  const after = await page.evaluate(() => [window.__ctx.waves.nextWaveIn, window.__ctx.time.elapsed]);
  out.pausedUnderForm = before[0] === after[0] && before[1] === after[1];
  out.scoreAtForm = await page.evaluate(() => window.__ctx.progression.score);
  await shot('form');

  if (!formUp) throw new Error(`no form within 90 s of his death: ${JSON.stringify(out)}`);
  // It waits for an answer: still up, the run still paused, five seconds on.
  await h.sleep(5000);
  out.stillUpAfter5s = await page.evaluate(() => ({
    state: window.__op2.game.state,
    form: document.querySelector('.scr-overtime')?.style.display !== 'none',
    stateChanges: window.__states.length,
  }));
  out.states = await page.evaluate(() => window.__states.slice(-4).map(x => x.slice(0, 3)));
  // Seconds from his death to each step of the handover.
  out.timeline = await page.evaluate(() => {
    const t0 = window.__log.find(l => l.ev === 'commander:fulfilled')?.t ?? 0;
    return window.__log.filter(l => l.ev !== 'run:end').map(l => `${l.ev} ${((l.t - t0) / 1000).toFixed(1)}`)
      .concat(window.__pages.filter(p => p.t >= t0 - 100).map(p => `page ${p.key.split('|')[0]} ${p.key.split('|')[1].replace('cmd-box', '').trim()} ${((p.t - t0) / 1000).toFixed(1)}`));
  });
  if (!out.stillUpAfter5s.form || out.stillUpAfter5s.state !== 'paused') throw new Error(`the form went before it was answered: ${JSON.stringify(out)}`);
  const buttons = await page.$$('.scr-overtime .mi');
  out.buttons = await Promise.all(buttons.map(b => b.textContent()));
  if (answer === 'none') {
    await h.sleep(3000);
    out.later = await page.evaluate(() => ({ state: window.__op2.game.state, states: window.__states.slice(-4), form: document.querySelector('.scr-overtime')?.style.display }));
    return out;
  }
  await h.sleep(700);
  if (answer === 'clockout') {
    await buttons[1].click();
    await until(() => window.__op2.game.state === 'gameover', 15000);
    await h.sleep(900);
    out.end = await page.evaluate(() => ({
      state: window.__op2.game.state,
      by: document.querySelector('.go-by')?.textContent,
      score: window.__ctx.progression.score,
      log: window.__log.filter(l => l.ev.startsWith('overtime') || l.ev === 'run:end').map(l => [l.ev, l.p]),
    }));
    await shot('clockout');
    return out;
  }

  await buttons[0].click();
  await until(() => window.__op2.game.state === 'playing', 8000);
  await h.sleep(500);
  out.accepted = await page.evaluate(() => {
    const ctx = window.__ctx;
    const pods = ctx.progression.pods?.pods ?? [];
    return {
      state: window.__op2.game.state,
      phase: ctx.waves.phase,
      nextWaveIn: Math.round(ctx.waves.nextWaveIn * 10) / 10,
      podsUp: pods.filter(p => p.phase !== 'spent').length,
      choice: window.__log.find(l => l.ev === 'overtime:choice')?.p ?? null,
      box: document.querySelector('.cmd-box.on .cmd-text')?.textContent ?? '',
      boxName: document.querySelector('.cmd-box.on .cmd-name')?.textContent ?? '',
    };
  });
  // Through the break to round 11 (the break runs out on its own; shortened here to keep the run short).
  await page.evaluate(() => { window.__ctx.waves.nextWaveIn = 2; });
  await until(() => window.__ctx.waves.wave === 11, 10000);
  await h.sleep(900);
  out.round11 = await page.evaluate(() => ({
    wave: window.__ctx.waves.wave,
    band: document.querySelector('.band .band-t, .band-title, .band b')?.textContent ?? document.querySelector('.band')?.textContent ?? '',
    chip: document.querySelector('.cmd-chip.overtime.on')?.textContent ?? '',
    fits: window.__fits(),
    sub: document.querySelector('.band .band-s')?.textContent ?? '',
    corner: document.querySelector('.tl-left')?.textContent ?? '',
    atStart: window.__at11 ?? null,
    now: window.__census(),
  }));
  await shot('round11');
  if (process.env.OT_PROBE === '1') return out;

  // Round 12, and the contractor dies in it.
  await page.evaluate(() => {
    const ctx = window.__ctx;
    for (const e of [...ctx.enemies.alive]) e.health = 0;
    ctx.waves.jumpTo(12);
  });
  await until(() => window.__ctx.waves.wave === 12, 10000);
  await h.sleep(1500);
  out.scoreBeforeDeath = await page.evaluate(() => window.__ctx.progression.score);
  await page.evaluate(() => window.__hurt({ amount: 1e6, type: 'true', source: 'rifle' }));
  await h.sleep(500);
  out.deathBand = await page.evaluate(() => ({ text: document.querySelector('.band')?.textContent ?? '', fits: window.__fits() }));
  await shot('deathband');
  await until(() => window.__op2.game.state === 'gameover', 10000);
  await h.sleep(900);
  out.died = await page.evaluate(() => ({
    state: window.__op2.game.state,
    by: document.querySelector('.go-by')?.textContent,
    score: window.__ctx.progression.score,
    stored: Object.entries(localStorage).filter(([k]) => /score/i.test(k)).map(([k, v]) => `${k}=${v}`.slice(0, 80)),
    log: window.__log.filter(l => l.ev.startsWith('overtime') || l.ev === 'run:end').map(l => [l.ev, l.p]),
  }));
  await shot('died');
  return out;
}
