// The Elite survival finish line, measured in the real game: burns to breach (plain and coated), the extinguisher saving a
// man, a rescue with one savable and one hopeless casualty, deserters (never forgotten), and the two kills' accounting
// (mercy shot pays the player, an execution pays nobody and penalises nobody), and the Lab's buttons. Prints PASS or FAIL.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&autostart=1" --timeout 400 \
//     --script tools/scripts/elite-survival.mjs --out <png>
import { stage } from './elite-survival-stage.mjs';

export default async function (page, helpers) {
  const { sleep } = helpers;
  await stage(page, helpers);
  const checks = [];
  const check = (ok, what, detail) => checks.push({ ok: !!ok, what, ...(detail === undefined ? {} : { detail }) });
  const clear = () => page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.enemies.killAll('lab');
    for (const id of ['fire', 'flash', 'sniper']) ctx.enemies.outpost.elite.adapt(id, false);
    window.__sys().adapt.armed.clear();
    window.__spare();
    window.__sv.length = 0;
  });
  const until = async (fn, arg, seconds = 8) => {
    for (let i = 0; i < seconds * 10; i++) {
      if (await page.evaluate(fn, arg)) return true;
      await sleep(100);
    }
    return false;
  };

  // 1. Burns to breach, one at a time, with him back up between them.
  const burns = async coated => {
    await clear();
    await page.evaluate(coated => {
      if (coated) window.__op2.ctx.enemies.outpost.elite.adapt('fire', true);
      const [e] = window.__deploy(['elite_smg'], [[0, 15]]);
      window.__e = e;
      const s = window.__soldier(e);
      // Coated, he would carry nothing to foam himself with, and nobody else is there to.
      s.elite.survival.charges = -1;
    }, coated);
    await sleep(800);
    const history = [];
    for (let n = 1; n <= 7; n++) {
      await page.evaluate(() => window.__sys().fire.light(window.__soldier(window.__e), 4));
      await until(() => window.__soldier(window.__e).elite.survival.alight, null, 2);
      await until(() => { const s = window.__soldier(window.__e); return !window.__e.alive || (!s.elite.survival.alight && s.elite.survival.job !== 'roll'); }, null, 8);
      await sleep(900);
      const r = await page.evaluate(() => {
        const e = window.__e, s = window.__soldier(e), st = s.elite.survival;
        return { alive: e.alive, thermal: Math.round(st.thermalIntegrity), stage: st.stage, survivor: e.burnSurvivor, fighting: e.alive && s.fighting && !e.burnSurvivor, armed: s.weapon !== 'none', hp: Math.round(e.health) };
      });
      history.push(r);
      if (!r.alive || r.survivor) break;
    }
    return history;
  };
  const plain = await burns(false);
  check(plain.length === 3 && plain[0].fighting && plain[1].fighting && plain[2].survivor, 'third ordinary burn breaches; the first two return to fighting', plain);
  const coated = await burns(true);
  check(coated.length === 5 && coated.slice(0, 4).every(r => r.fighting) && coated[4].survivor, 'coated suits: the fifth burn breaches', coated.map(r => r.thermal));

  // 2. The extinguisher saves a mate on his third burn.
  await clear();
  await page.evaluate(() => {
    window.__op2.ctx.enemies.outpost.elite.adapt('fire', true);
    const men = window.__deploy(['elite_trooper', 'elite_warden'], [[-1, 14], [2.6, 14]]);
    window.__men = men;
    const st = window.__soldier(men[0]).elite.survival;
    // Plain suit for the sum: 40 left, and a third burn would take 30.
    window.__op2.ctx.enemies.outpost.elite.adaptations.delete('fire');
    st.thermalIntegrity = 40;
    st.stage = 1;
  });
  await sleep(800);
  await page.evaluate(() => window.__sys().fire.light(window.__soldier(window.__men[0]), 6));
  await until(() => !window.__soldier(window.__men[0]).elite.survival.alight && window.__sv.some(e => e.ev === 'foam' && e.what === 'out'), null, 8);
  await sleep(1200);
  const saved = await page.evaluate(() => {
    const e = window.__men[0], s = window.__soldier(e);
    return { thermal: Math.round(s.elite.survival.thermalIntegrity), survivor: e.burnSurvivor, fighting: s.fighting && !e.burnSurvivor, foam: window.__sv.filter(x => x.ev === 'foam').map(x => x.what), rolled: window.__sv.some(x => x.ev === 'roll'), charges: window.__soldier(window.__men[1]).elite.survival.charges };
  });
  check(saved.fighting && !saved.survivor && saved.thermal === 25 && saved.foam.includes('out') && !saved.rolled, 'the extinguisher saves a mate on his third burn (no roll)', saved);

  // 3. Casualties: the savable one is screened before the dragger moves; the hopeless one is never approached.
  await clear();
  await page.evaluate(() => {
    const men = window.__deploy(['elite_riot', 'elite_warden', 'elite_trooper', 'elite_smg', 'elite_trooper'], [[-3, 11], [2.2, 14], [0, 10], [-1.4, 14], [2.6, 10]]);
    window.__men = men;
  });
  await sleep(800);
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const [riot, medic, savable, , lost] = window.__men;
    window.__svlab.fell(ctx.enemies, window.__soldier(savable), 30);
    window.__svlab.fell(ctx.enemies, window.__soldier(lost), 2.4);
    const trace = window.__trace = { medicStart: medic.position.clone(), movedBeforeFetch: 0, screenAtFetch: null, onLost: [] };
    const off = ctx.events.on('elite:rescue', r => {
      if (r.what !== 'fetch' || trace.screenAtFetch !== null) return;
      const sys = window.__sys().rescue.active[0];
      const post = sys.casualty.e.position.clone().addScaledVector(sys.toward, 1.5);
      trace.screenAtFetch = +riot.position.distanceTo(post).toFixed(2);
      off?.();
    });
    window.__tick = setInterval(() => {
      if (trace.screenAtFetch === null) trace.movedBeforeFetch = Math.max(trace.movedBeforeFetch, +medic.position.distanceTo(trace.medicStart).toFixed(2));
      for (const s of ctx.enemies.outpost.elite.soldiers) {
        const st = s.elite.survival;
        if (s.e !== lost && st.other?.e === lost && (st.job === 'drag' || st.job === 'screen')) trace.onLost.push(s.e.id);
      }
    }, 50);
  });
  const up = await until(() => window.__sv.some(e => e.ev === 'rescue' && e.what === 'up'), null, 30);
  const rescue = await page.evaluate(() => {
    clearInterval(window.__tick);
    const [, , savable, , lost] = window.__men;
    return {
      ...window.__trace, medicStart: undefined,
      savableUp: savable.alive && !window.__soldier(savable).downed,
      hopeless: window.__sv.some(e => e.ev === 'rescue' && e.what === 'hopeless' && e.who === lost.uid),
      steps: window.__sv.filter(e => e.ev === 'rescue').map(e => `${e.what}:${e.who}`),
    };
  });
  check(up && rescue.savableUp, 'the savable casualty is hauled back and revived', rescue.steps);
  check(rescue.screenAtFetch !== null && rescue.screenAtFetch <= 1.25 && rescue.movedBeforeFetch < 0.4, 'the shield is in place before the dragger moves', { screenOffPost: rescue.screenAtFetch, draggerMovedBefore: rescue.movedBeforeFetch });
  check(rescue.hopeless && rescue.onLost.length === 0, 'the hopeless casualty is called hopeless and nobody goes to him', rescue.onLost);

  // 4. Deserters: every one is remembered and dealt with, never more than two chases, one Elite each.
  await clear();
  await page.evaluate(() => {
    const o = window.__op2.ctx.enemies.outpost;
    const men = window.__deploy(['elite_trooper', 'elite_smg', 'elite_gunner'], [[-1.6, 14.5], [0.4, 15], [2.4, 14.5]]);
    window.__men = men;
    const squad = o.muster(5, window.__onFloor(0, 19));
    window.__runners = [[-1.8, 18], [-0.6, 20], [0.6, 18], [1.8, 20], [3, 18]].map(([s, f]) => o.enlistInto(squad, 'trooper', window.__onFloor(s, f)));
    window.__where = window.__runners.map(e => { const d = e.position.clone().sub(window.__stage.p); return `${d.dot(window.__stage.r).toFixed(1)},${d.dot(window.__stage.f).toFixed(1)},${e.position.y.toFixed(1)}`; });
    // Turn and turn about, so the run holds both outcomes (the real odds are 6 in 10, tested in the unit tests).
    let roll = 0;
    window.__sys().discipline.random = () => (roll++ % 2 ? 0.01 : 0.99);
    window.__stats = { maxChases: 0, doubled: 0, score: window.__op2.ctx.progression.score, executed: 0, listed: new Set() };
    window.__op2.ctx.events.on('enemy:executed', () => window.__stats.executed++);
  });
  await sleep(800);
  await page.evaluate(() => {
    const o = window.__op2.ctx.enemies.outpost;
    window.__runners.forEach((e, i) => o.collapse(window.__soldier(e), i % 2 ? 'flee' : 'surrender'));
    window.__went = window.__runners.map(e => window.__soldier(e).fate);
    window.__how = window.__runners.map(() => '');
    window.__op2.ctx.events.on('prisoner:rearmed', p => { const i = window.__runners.indexOf(p.enemy); if (i >= 0) window.__how[i] += 'rearmed;'; });
    window.__tick = setInterval(() => {
      const d = window.__sys().discipline;
      const by = [...d.list.values()].map(r => r.by).filter(Boolean);
      window.__stats.maxChases = Math.max(window.__stats.maxChases, by.length);
      if (new Set(by).size !== by.length) window.__stats.doubled++;
      for (const s of d.list.keys()) window.__stats.listed.add(s.e.uid);
    }, 60);
  });
  const done = await until(() => window.__runners.every(e => {
    const s = window.__soldier(e);
    return !e.alive || !s || s.fighting;
  }), null, 70);
  const deserters = await page.evaluate(() => {
    clearInterval(window.__tick);
    const events = window.__sv.filter(e => e.ev === 'deserter');
    const outcome = window.__runners.map(e => (events.find(x => x.other === e.uid && (x.what === 'shot' || x.what === 'comply'))?.what ?? (e.alive ? 'ALIVE-UNDEALT' : 'died-other')));
    const ends = window.__runners.map(e => { const s = window.__soldier(e); return e.alive && s ? `${s.fate}/${s.fighting}/${s.corner}` : 'dead'; });
    const listedEach = window.__runners.map(e => window.__stats.listed.has(e.uid));
    return { where: window.__where, outcome, went: window.__went, ends, how: window.__how, listedEach, listed: window.__stats.listed.size, left: window.__sys().discipline.list.size, maxChases: window.__stats.maxChases, doubled: window.__stats.doubled, executed: window.__stats.executed, scoreMoved: window.__op2.ctx.progression.score - window.__stats.score };
  });
  check(done && deserters.listed === 5 && deserters.left === 0 && deserters.outcome.every(o => o === 'shot' || o === 'comply'), 'all five deserters are remembered and dealt with', deserters);
  check(deserters.maxChases <= 2 && deserters.doubled === 0, 'at most two chases at once, one Elite each', { max: deserters.maxChases });
  const shot = deserters.outcome.filter(o => o === 'shot').length;
  check(shot > 0 && deserters.executed === 0 && deserters.scoreMoved === 0, 'an execution scores nothing and is no war crime of the player\'s', { shot, executed: deserters.executed, score: deserters.scoreMoved });

  // 5. The mercy shot keeps the player's credit for the fire.
  await clear();
  await page.evaluate(() => {
    const men = window.__deploy(['elite_trooper', 'elite_smg'], [[1, 14], [-2.4, 14.5]]);
    window.__men = men;
    window.__kills = [];
    window.__op2.ctx.events.on('enemy:killed', k => window.__kills.push({ uid: k.enemy.uid, source: k.damage.source, type: k.damage.type, headshot: k.headshot }));
    window.__score = window.__op2.ctx.progression.score;
  });
  await sleep(800);
  await page.evaluate(() => window.__sys().fire.doomNow(window.__soldier(window.__men[0])));
  await until(() => !window.__men[0].alive, null, 10);
  await sleep(300);
  const mercy = await page.evaluate(() => {
    const uid = window.__men[0].uid;
    return { kill: window.__kills.find(k => k.uid === uid), shot: window.__sv.some(e => e.ev === 'mercy'), scored: window.__op2.ctx.progression.score - window.__score };
  });
  check(mercy.shot && mercy.kill?.source === 'burn' && mercy.scored > 0, 'a mate\'s mercy shot, and the player is still credited for the burn kill', mercy);

  // 6. The Lab's buttons, pressed as the owner would from the open end of the yard, the formation brain live.
  const lab = [
    ['casualties', e => e.ev === 'rescue' && e.what === 'up', 30],
    ['burn', e => e.ev === 'roll' || (e.ev === 'foam' && e.what === 'out'), 8],
    ['doom', e => e.ev === 'mercy', 10],
    ['foam', e => e.ev === 'foam' && e.what === 'out', 10],
    ['deserter', e => e.ev === 'deserter' && e.what === 'warn', 20],
  ];
  for (const [id, wanted, seconds] of lab) {
    await clear();
    await sleep(500);
    const said = await page.evaluate(id => window.__svlab.runSurvivalTest(window.__op2.ctx, id), id);
    const ok = await until(src => window.__sv.some((0, eval)(`(${src})`)), wanted.toString(), seconds);
    const seen = await page.evaluate(() => [...new Set(window.__sv.filter(e => e.ev !== 'say').map(e => `${e.ev}:${e.what}`))]);
    check(ok, `Lab button "${id}" plays out`, { said, seen });
  }

  const errors = await page.evaluate(() => window.__op2.ctx.errors?.count ?? 0);
  return { pass: checks.filter(c => c.ok).length, fail: checks.filter(c => !c.ok).length, checks, errors };
}
