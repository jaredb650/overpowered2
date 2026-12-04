// Do the troopers talk to each other? What a player actually hears, line by line, in a real fight.
//
// Endless Humans (TALK_MODE=endless, the default): a bot that plays like a player. It walks at the nearest squad until it is
// 10 to 18 m off, strafes, dashes and jumps now and then, shoots whoever it can see, throws a grenade at a man in view every
// ~25 s, kicks a man at its feet, and swaps between its first two guns every 40 s. Stuck for 5 s, it steps to the nearest of a
// few known open spots beside the squad. It cannot be hurt and never runs dry (a player would; the men's talk is the same).
// The Outpost (TALK_MODE=mission): mission-play.mjs plays the campaign mission and this logs over it (it got through the opening
// sections only on 2026-12-03). TALK_MODE=beat: the same fight bot from a mission section (`&beat=<id>` on the URL), with no
// stepping to open spots.
//
//   node tools/shot.mjs --port <yours> --url "/?map=killhouse&autostart=1" --script tools/scripts/chatter-talk.mjs \
//     --wait 500 --timeout 700 --w 1280 --h 720 --out tools/out/chatter-talk/before-s1.png
//   TALK_MODE=mission PLAY=full node tools/shot.mjs --port <yours> --url "/?contract=campaign&autostart=1" \
//     --script tools/scripts/chatter-talk.mjs --wait 500 --timeout 1000 --w 1280 --h 720 --out tools/out/chatter-talk/m-before.png
//
// TALK_SECONDS (default 400) of play, TALK_SEED (default 1) seeds Math.random, TALK_TAG names the output files
// (talk-<tag>.json and talk-<tag>.txt next to --out). Needs the comms trace hook (`Comms.trace`).
//
// Every line said is logged with: time, speaker uid, voice and personality, row and concept, which system said it (old bark,
// fixed answer `chain`, conversation, notice, witness, quiet, arrival, stage 1 states), the conversation it belongs to, whether
// it answers an earlier line and how many seconds after that line ended, distance to the player, shouted or radio, whether the
// HUD's voices played it (a clip, in earshot, a free voice) and its level at the listener. Every conversation opened, refused,
// finished, cut or dropped is logged with the exact reason.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import play from './mission-play.mjs';

const MODE = process.env.TALK_MODE ?? 'endless';
const seconds = Number(process.env.TALK_SECONDS ?? 400);
const seed = Number(process.env.TALK_SEED ?? 1);
const tag = process.env.TALK_TAG ?? `${MODE}-s${seed}`;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function before(page) {
  await page.addInitScript(`Math.random = (${mulberry32})(${seed});`);
}

/**
 * Which earlier line (index below `end`) a fixed answer of `kind` said at `t` by squad `squad` answers, or -1. A CHAIN entry is one
 * answer or a list of them; an answer's `then` is the caller's reply to that answer (the third turn).
 */
export function link(lines, end, t, kind, squad, CHAIN, NET_CHAIN) {
  const alts = k => { const a = CHAIN[k]; return !a ? [] : Array.isArray(a) ? a : typeof a === 'object' ? [a] : [{ kind: a }]; };
  const thenOf = k => Object.values(CHAIN).some(v => (Array.isArray(v) ? v : [v]).some(a => a && a.kind === k && a.then === kind));
  let best = -1, bestScore = Infinity;
  for (let i = end - 1; i >= 0; i--) {
    const l = lines[i];
    if (l.t < t - 8) break;
    const brings = alts(l.kind).some(a => a.kind === kind) || NET_CHAIN[l.kind] === kind || (l.kind === 'fix' && (kind === 'obey' || kind === 'fixAck'))
      || (l.sys === 'chain' && thenOf(l.kind));
    if (!brings) continue;
    const score = Math.abs(t - (l.t + l.air + 0.1)) + (l.squad === squad || l.squad === 'Command' ? 0 : 3);
    if (score < bestScore) { bestScore = score; best = i; }
  }
  return best;
}

/** In the page: the ear. Wraps Comms.say and the HUD's voices, listens to every line and every trace. */
async function installEar(linkSrc) {
  const link = new Function(`return (${linkSrc})`)();
  const { ctx } = window.__op2;
  const o = ctx.enemies.outpost;
  const { RULES } = await import('/src/enemies/outpost/chatter/lines.ts');
  const { VOICES } = await import('/src/enemies/outpost/chatter/voices.ts');
  const { personalityOf } = await import('/src/enemies/outpost/chatter/personality.ts');
  const { airtime } = await import('/src/enemies/outpost/chatter/rules.ts');
  const { CHAIN, NET_CHAIN } = await import('/src/enemies/outpost/comms.ts');
  const { shoutFalloff, EARSHOT } = await import('/src/ui/hud/voices.ts');
  const comms = o.comms;
  const ear = { lines: [], events: [], engaged: [], t0: ctx.time.elapsed, stop: false };
  window.__ear = ear;
  const now = () => +(ctx.time.elapsed - ear.t0).toFixed(2);
  // Once a second: is a squad of two or more steady men (not broken, not fleeing, not lying silent) within 40 m of the player?
  // A normal fight.
  let sampleAt = 0;
  const sample = () => {
    if (ear.stop) return;
    requestAnimationFrame(sample);
    const t = now();
    if (t < sampleAt) return;
    sampleAt = Math.floor(t) + 1;
    const by = new Map();
    for (const s of o.soldiers) {
      // Men keeping silent (an ambush lying in wait, stealth guards) are not a fight that talks.
      if (!s.fighting || !s.e.alive || s.silent || s.state === 'broken' || s.state === 'panicked' || s.e.position.distanceTo(ctx.player.position) > 40) continue;
      by.set(s.squad, (by.get(s.squad) ?? 0) + 1);
    }
    let engaged = false;
    for (const n of by.values()) if (n >= 2) engaged = true;
    if (engaged) ear.engaged.push(Math.floor(t));
  };
  requestAnimationFrame(sample);
  // What the next say() is for: a conversation's step, or a fixed answer coming off the queue.
  let next = null;
  const stack = [];
  comms.trace = (what, id, why, serial) => {
    const t = now();
    if (what === 'say') next = { sys: 'convo', convo: id, serial };
    else if (what === 'answer') next = { sys: 'chain', kind: id };
    else if (what === 'waited') next = { sys: 'waited', kind: id };
    // Opened while a line was being said (its `said` hook, or straight after it in the same frame): that line is the call.
    let trigger = -1;
    if (what === 'open') {
      const top = stack[stack.length - 1];
      if (top && top.line >= 0) trigger = top.line;
      else {
        const last = ear.lines[ear.lines.length - 1];
        if (last && last.t === t) trigger = ear.lines.length - 1;
      }
    }
    ear.events.push({ t, what, id, why, serial, trigger });
  };
  const say = comms.say;
  comms.say = function (...args) {
    const tagged = next ?? { sys: null };
    next = null;
    const frame = { ...tagged, reply: !!args[5], line: -1 };
    stack.push(frame);
    try {
      return say.apply(this, args);
    } finally {
      stack.pop();
    }
  };
  // The HUD plays the line before this listener hears it (it subscribed first): keep what its voices did with it.
  const voices = ctx.hud?.voices;
  let played = null;
  if (voices) {
    const vsay = voices.say.bind(voices);
    voices.say = line => {
      const ok = vsay(line);
      played = { text: line.text, ok };
      return ok;
    };
  }
  const STAGE1 = new Set(['dazed', 'cleared', 'recruitJoin', 'recruitSorry', 'helmetHeld', 'helmetGone', 'cuffed', 'lifted']);
  const NOTICE = new Set(['notice', 'noticeRadio', 'gearBack', 'gearCount', 'coopCount', 'coopSame', 'holdStill']);
  const WITNESS = new Set(['death', 'callin', 'callinRadio', 'hazardJoke', 'stuck', 'prisoner', 'moment', 'deathSeen', 'callinSeen', 'bodiesSeen', 'hazardWarn', 'momentSeen']);
  const QUIET = new Set(['smallTalk', 'ladder', 'smallTalkCut', 'allClear', 'bodyFound', 'heardThat']);
  const ARRIVAL = new Set(['brief', 'office']);
  const system = (frame, kind) => {
    if (!frame) return 'relay';
    if (frame.sys === 'convo') {
      const id = frame.convo;
      return NOTICE.has(id) ? 'notice' : WITNESS.has(id) ? 'witness' : QUIET.has(id) ? 'quiet' : ARRIVAL.has(id) ? 'arrival' : 'convo';
    }
    if (frame.sys === 'chain') return 'chain';
    if (STAGE1.has(kind)) return 'stage1';
    if (NOTICE.has(kind)) return 'notice';
    if (WITNESS.has(kind)) return 'witness';
    if (QUIET.has(kind)) return 'quiet';
    return 'bark';
  };
  // The call a fixed answer answers: of the calls in the last 8 s that bring it, the one whose end (plus the 0.1 s the answer
  // waits) is nearest the answer's start, his own squad first.
  const answers = (kind, squad) => link(ear.lines, ear.lines.length, now(), kind, squad, CHAIN, NET_CHAIN);
  const eye = ctx.player.eye;
  ctx.events.on('comms:line', l => {
    const r = l.row >= 0 ? RULES[l.row] : null;
    const frame = stack[stack.length - 1] ?? null;
    const t = now();
    const radio = !!(r?.radio || l.radio);
    const dist = l.enemy ? +l.enemy.center.distanceTo(eye).toFixed(1) : null;
    const ok = played && played.text === l.text ? played.ok : false;
    played = null;
    const sys = system(frame, l.kind);
    const rec = {
      t, uid: l.enemy?.uid ?? -1, squad: l.squad, voice: VOICES[l.voice] ?? null, pers: l.voice >= 0 ? personalityOf(l.voice) : null,
      row: r?.id ?? null, kind: l.kind, text: l.text, priority: r?.priority ?? 'relay', sys,
      convo: frame?.sys === 'convo' ? frame.convo : null, serial: frame?.sys === 'convo' ? frame.serial : 0,
      replyTo: -1, dist, radio, played: ok,
      level: !ok ? 0 : radio ? 0.85 : dist === null ? 0 : dist > EARSHOT ? 0 : +shoutFalloff(dist).toFixed(2),
      air: +airtime(l.text).toFixed(2),
    };
    if (sys === 'chain') rec.replyTo = answers(l.kind, l.squad);
    ear.lines.push(rec);
    if (frame) frame.line = ear.lines.length - 1;
  });
  return true;
}

/** In the page: the bot. `spots`: the Kill House's open spots to step to when stuck (Endless Humans only). */
function startBot(opt) {
  const spots0 = typeof opt === 'object' ? opt.spots : opt;
  const NEAR = typeof opt === 'object' ? opt.near : 8;
  const FAR = typeof opt === 'object' ? opt.far : 18;
  const { ctx } = window.__op2;
  const p = ctx.player;
  p.modifiers.invulnerable = true;
  p.maxHealth = p.health = 1e6;
  ctx.weapons.modifiers.bottomlessMag = true;
  const at = (x, y, z) => p.position.clone().set(x, y, z);
  const spots = spots0 ? [at(-6.6, 0.1, 2.6), at(14.5, 4.6, 14.5), at(19, 0.1, 8), at(-20, 0.1, 31), at(-17, 0.1, 17), at(-23, 0.1, -17.6), at(8, 0.1, -19), at(11.7, 0.1, -11.7)] : [];
  const eye = p.eye.clone(), dir = p.eye.clone();
  const clear = target => {
    eye.copy(p.eye);
    dir.subVectors(target, eye);
    const d = dir.length();
    dir.divideScalar(d);
    return ctx.physics.raycast(eye, dir, d) === null;
  };
  const hold = (k, on) => ctx.input.simulate(k, on);
  const keys = ['forward', 'back', 'left', 'right', 'jump', 'dash', 'fire', 'grenade', 'melee', 'weapon1', 'weapon2'];
  const bot = { stop: false, teleports: 0, kills: 0, grenades: 0, swaps: 0 };
  window.__bot = bot;
  ctx.events.on('enemy:killed', () => bot.kills++);
  let last = performance.now(), t = 0, strafeT = 0, strafe = 'left', moveT = 0, lastPos = p.position.clone(), stuckT = 0;
  let gunT = 0, gun = 1, nadeT = 10, dashT = 3, jumpT = 5, tapT = 0, taps = [];
  const tap = k => { hold(k, true); taps.push(k); tapT = 0.08; };
  const tick = nowMs => {
    if (bot.stop) { for (const k of keys) hold(k, false); return; }
    requestAnimationFrame(tick);
    const dt = Math.min(0.1, (nowMs - last) / 1000);
    last = nowMs;
    if (ctx.time.dt === 0) return;
    t += dt;
    if (taps.length && (tapT -= dt) <= 0) { for (const k of taps) hold(k, false); taps = []; }
    // The nearest man in sight to shoot; the nearest man at all to walk at.
    let seen = null, seenD = Infinity, near = null, nearD = Infinity;
    for (const e of ctx.enemies.alive) {
      if (e.dying) continue;
      const d = e.position.distanceTo(p.position);
      if (d < nearD) { nearD = d; near = e; }
      if (d < seenD && d < 70 && clear(e.center)) { seenD = d; seen = e; }
    }
    const look = seen ?? near;
    if (look) {
      const dx = look.center.x - p.eye.x, dy = look.center.y - p.eye.y, dz = look.center.z - p.eye.z;
      p.yaw = Math.atan2(-dx, -dz);
      p.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    }
    hold('fire', !!seen);
    // Close in to FAR (18 m), back off inside NEAR (8 m), strafe all the while.
    const want = near ? (nearD > FAR ? 'forward' : nearD < NEAR ? 'back' : null) : null;
    hold('forward', want === 'forward');
    hold('back', want === 'back');
    if ((strafeT -= dt) <= 0) { strafeT = 1.2 + Math.random() * 1.8; strafe = Math.random() < 0.5 ? 'left' : 'right'; }
    hold('left', strafe === 'left' && !!near);
    hold('right', strafe === 'right' && !!near);
    if ((dashT -= dt) <= 0) { dashT = 4 + Math.random() * 5; if (near) tap('dash'); }
    if ((jumpT -= dt) <= 0) { jumpT = 5 + Math.random() * 6; if (near) tap('jump'); }
    if ((nadeT -= dt) <= 0 && seen && seenD < 30) { nadeT = 22 + Math.random() * 8; tap('grenade'); bot.grenades++; }
    if (seen && seenD < 2.6) tap('melee');
    if ((gunT += dt) > 40) { gunT = 0; gun = gun === 1 ? 2 : 1; tap(`weapon${gun}`); bot.swaps++; }
    // Stuck against a wall: the open spot nearest the squad.
    if ((moveT += dt) > 5) {
      const moved = p.position.distanceTo(lastPos);
      lastPos.copy(p.position);
      moveT = 0;
      if (want === 'forward' && moved < 2 && near) {
        let best = null, bd = Infinity;
        for (const s of spots) {
          const d = s.distanceTo(near.position);
          if (d > 9 && d < bd) { bd = d; best = s; }
        }
        if (best) { p.position.copy(best); bot.teleports++; }
      }
    }
  };
  requestAnimationFrame(tick);
}

async function collect(page) {
  return page.evaluate(() => {
    const ear = window.__ear;
    const o = window.__op2.ctx.enemies.outpost;
    return {
      lines: ear.lines, events: ear.events, engaged: ear.engaged, wave: window.__op2.ctx.waves?.wave ?? 0, bot: window.__bot ?? null,
      convo: { ...o.comms.talk.stats }, comms: { ...o.comms.stats },
    };
  });
}

/** The numbers. */
export function analyse(data) {
  const { lines, events } = data;
  const heard = lines.filter(l => l.played);
  // Groups: a conversation (with the line that set it off) or a fixed call and its answer.
  const group = new Array(lines.length).fill(-1);
  let g = 0;
  const bySerial = new Map();
  const triggerOf = new Map();
  for (const e of events) if (e.what === 'open' && e.trigger >= 0) triggerOf.set(e.serial, e.trigger);
  lines.forEach((l, i) => {
    if (l.serial > 0) {
      if (!bySerial.has(l.serial)) {
        const tr = triggerOf.get(l.serial);
        const id = tr !== undefined && group[tr] >= 0 ? group[tr] : g++;
        if (tr !== undefined) group[tr] = id;
        bySerial.set(l.serial, id);
      }
      group[i] = bySerial.get(l.serial);
    } else if (l.replyTo >= 0) {
      if (group[l.replyTo] < 0) group[l.replyTo] = g++;
      group[i] = group[l.replyTo];
    }
  });
  // Seconds after the line before it in its group ended, for every line that answers.
  const prevIn = new Map();
  lines.forEach((l, i) => {
    if (group[i] < 0) return;
    const p = prevIn.get(group[i]);
    if (p !== undefined) {
      l.reply = true;
      l.after = +(l.t - (lines[p].t + lines[p].air)).toFixed(2);
      l.afterStart = +(l.t - lines[p].t).toFixed(2);
    }
    prevIn.set(group[i], i);
  });
  const groups = new Map();
  lines.forEach((l, i) => { if (group[i] >= 0) (groups.get(group[i]) ?? groups.set(group[i], []).get(group[i])).push(i); });
  // An answer in the voice of the line it answers (the line before it in its group): one voice talking to itself.
  const sameVoice = [];
  {
    const last = new Map();
    lines.forEach((l, i) => {
      if (group[i] < 0) return;
      const p = last.get(group[i]);
      if (p !== undefined && l.voice && lines[p].voice === l.voice) sameVoice.push({ t: l.t, heard: l.played && lines[p].played, call: lines[p].text, answer: l.text, voice: l.voice, sameMan: lines[p].uid === l.uid, what: l.convo ?? `${lines[p].kind}>${l.kind}` });
      last.set(group[i], i);
    });
  }
  // A real exchange: at least two of its lines heard, by two men in two different voices.
  const exchanges = [];
  for (const [id, idx] of groups) {
    const h = idx.filter(i => lines[i].played);
    const men = new Set(h.map(i => lines[i].uid));
    const vs = new Set(h.map(i => lines[i].voice));
    if (h.length >= 2 && men.size >= 2 && vs.size >= 2) {
      const near = h.every(i => lines[i].radio || (lines[i].dist ?? 99) <= 40);
      exchanges.push({ id, t: lines[h[1]].t, lines: h, near, what: lines[h[0]].convo ?? `${lines[h[0]].kind}>${lines[h[1]].kind}` });
    }
  }
  const inExchange = new Set(exchanges.flatMap(x => x.lines));
  const span = Math.max(1, lines.length ? lines[lines.length - 1].t : 1);
  const firstT = Math.min(...lines.filter(l => l.uid >= 0).map(l => l.t), span);
  const gaps = (list) => {
    let longest = 0, from = firstT;
    const ts = list.map(x => x.t).sort((a, b) => a - b);
    let prev = firstT;
    for (const t of ts) { if (t - prev > longest) { longest = t - prev; from = prev; } prev = t; }
    if (span - prev > longest) { longest = span - prev; from = prev; }
    return { longest: +longest.toFixed(1), from: +from.toFixed(1) };
  };
  const count = (arr, f) => { const m = {}; for (const x of arr) { const k = f(x); m[k] = (m[k] ?? 0) + 1; } return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  const replies = lines.filter(l => l.reply && l.played);
  const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const opened = events.filter(e => e.what === 'open');
  // The engaged seconds (a squad of 2+ steady men within 40 m): exchanges in them, and the most engaged seconds in a row of
  // exchanges (engaged time between two exchanges, not counting the quiet in between).
  const engaged = data.engaged ?? [];
  const exT = exchanges.map(x => x.t).sort((a, b) => a - b);
  let run = 0, worst = 0, k = 0, worstEnd = 0;
  for (const sec of engaged) {
    while (k < exT.length && exT[k] < sec) { run = 0; k++; }
    run++;
    if (run > worst) { worst = run; worstEnd = sec; }
  }
  const engagedSet = new Set(engaged);
  const exEngaged = exchanges.filter(x => engagedSet.has(Math.floor(x.t)) || engagedSet.has(Math.floor(x.t) - 1)).length;
  const minutes = (span - firstT) / 60;
  const summary = {
    seconds: +(span - firstT).toFixed(0), wave: data.wave, bot: data.bot,
    linesSaid: lines.length, linesHeard: heard.length, heardPerMinute: +(heard.length / minutes).toFixed(1),
    heardShareInExchange: +(heard.filter((l, i) => inExchange.has(lines.indexOf(l))).length / Math.max(1, heard.length)).toFixed(3),
    exchanges: exchanges.length, exchangesPerMinute: +(exchanges.length / minutes).toFixed(2),
    nearExchanges: exchanges.filter(x => x.near).length,
    longestNoExchange: gaps(exchanges), longestNoNearExchange: gaps(exchanges.filter(x => x.near)),
    engagedSeconds: engaged.length, exchangesPerEngagedMinute: +(exEngaged / Math.max(1 / 60, engaged.length / 60)).toFixed(2),
    longestEngagedNoExchange: { seconds: worst, endingAt: worstEnd },
    engagedSecondsPerExchange: +(engaged.length / Math.max(1, exEngaged)).toFixed(1),
    sameVoiceAnswersHeard: sameVoice.filter(x => x.heard).length, sameVoiceAnswersSaid: sameVoice.length,
    sameVoiceExamples: sameVoice.slice(0, 6),
    threeTurnExchanges: exchanges.filter(x => x.lines.length >= 3).length,
    exchangesByWhat: count(exchanges, x => x.what),
    heardBySystem: count(heard, l => l.sys), saidBySystem: count(lines, l => l.sys),
    heardRadio: heard.filter(l => l.radio).length, heardShout: heard.filter(l => !l.radio).length,
    notHeard: count(lines.filter(l => !l.played), l => l.radio ? 'radio(not played)' : l.dist === null ? 'no body' : l.dist > 65 ? 'beyond 65 m' : 'in earshot, not played'),
    replyGapMedian: median(replies.map(l => l.after)), replyGapMax: replies.length ? Math.max(...replies.map(l => l.after)) : null,
    replyDistMedian: median(replies.filter(l => !l.radio).map(l => l.dist)),
    convo: data.convo,
    opened: count(opened, e => e.id),
    refused: count(events.filter(e => e.what === 'refused'), e => `${e.id} ${e.why.split(':')[0]}`).slice(0, 25),
    dropped: count(events.filter(e => e.what === 'drop'), e => `${e.id} ${e.why}`).slice(0, 25),
    skipped: count(events.filter(e => e.what === 'skip'), e => `${e.id} ${e.why}`).slice(0, 25),
    cut: count(events.filter(e => e.what === 'cut'), e => `${e.id} by ${e.why}`).slice(0, 15),
    finished: count(events.filter(e => e.what === 'finish'), e => e.id),
    answers: { queued: 0, said: lines.filter(l => l.sys === 'chain').length, dropped: count(events.filter(e => e.what === 'answerDrop'), e => `${e.id} ${e.why}`) },
    topHeardKinds: count(heard, l => l.kind).slice(0, 20),
  };
  return { summary, exchanges };
}

/** One minute as a player hears it: the busiest minute with at least one exchange, or the minute from 2:00. */
export function transcript(lines, from) {
  const out = [];
  for (const l of lines) {
    if (l.t < from || l.t >= from + 60 || !l.played) continue;
    const m = Math.floor(l.t / 60), s = (l.t % 60).toFixed(1).padStart(4, '0');
    const who = `${l.voice ?? '--'} ${String(l.pers ?? '').padEnd(8)} #${l.uid}`;
    const how = l.radio ? 'radio' : `${l.dist} m`;
    const rep = l.reply ? `  <- answers ${l.after}s after` : '';
    out.push(`${m}:${s}  ${who.padEnd(22)} ${how.padEnd(8)} [${l.sys}${l.convo ? ` ${l.convo}` : ''}] ${l.text}${rep}`);
  }
  return out.join('\n');
}

export default async function talk(page, h) {
  const started = Date.now();
  const ready = () => page.evaluate(() => window.__op2?.game?.state === 'playing' && !!window.__op2?.ctx?.enemies?.outpost?.comms);
  let playing = null;
  if (MODE === 'mission') playing = play(page, h).then(r => ({ ok: true, r }), e => ({ ok: false, error: String(e) }));
  let ok = false;
  while (!ok && Date.now() - started < 120000) {
    if (MODE !== 'mission') await page.evaluate(() => { const g = window.__op2?.game; if (g?.state === 'paused') g.setState('playing'); });
    ok = await ready().catch(() => false);
    if (!ok) await h.sleep(300);
  }
  if (!ok) return { booted: false };
  await page.evaluate(installEar, link.toString());
  // TALK_NEAR / TALK_FAR: the range the bot keeps (8 to 18 m; the flamethrower probe closes to its reach, chatter-fire.mjs).
  if (MODE !== 'mission') await page.evaluate(startBot, { spots: MODE === 'endless', near: Number(process.env.TALK_NEAR ?? 8), far: Number(process.env.TALK_FAR ?? 18) });
  const until = Date.now() + seconds * 1000;
  let mission = null;
  // Beat mode: the mission's fights one after another. A section is left when nobody has been alive for 12 s or after 100 s.
  const beats = (process.env.TALK_BEATS ?? 'softskins,heavy,turn,breach,barracks,mess,armoury,stack').split(',');
  let beatAt = Date.now(), emptyFor = 0, bi = 0;
  const visited = MODE === 'beat' ? [await page.evaluate(() => window.__op2.campaign?.runner?.describe?.()?.beat ?? null)] : [];
  while (Date.now() < until) {
    await h.sleep(2000);
    if (MODE === 'beat') {
      const men = await page.evaluate(() => window.__op2.ctx.enemies.alive.filter(e => !e.dying).length).catch(() => 0);
      emptyFor = men > 0 ? 0 : emptyFor + 2;
      if ((emptyFor >= 12 || Date.now() - beatAt > 100000) && bi < beats.length) {
        const next = beats[bi++];
        if (next === visited[0]) continue;
        await page.evaluate(b => window.__op2.campaign.runner.start(b), next).catch(() => {});
        visited.push(next);
        beatAt = Date.now();
        emptyFor = 0;
      }
    }
    if (MODE !== 'mission') await page.evaluate(() => { const g = window.__op2?.game; if (g?.state === 'paused' || g?.state === 'shop') g.setState('playing'); }).catch(() => {});
    if (playing && !mission) {
      const done = await Promise.race([playing, h.sleep(10).then(() => null)]);
      if (done) { mission = done; break; }
    }
  }
  const data = await collect(page);
  await page.evaluate(() => { if (window.__bot) window.__bot.stop = true; }).catch(() => {});
  const { summary, exchanges } = analyse(data);
  if (mission) summary.mission = mission.ok ? 'played to its end' : mission.error.slice(0, 300);
  if (visited.length) summary.beats = visited;
  // The minute shown: from the first minute mark after 1:00 with the most heard lines.
  let best = 60, bestN = -1;
  for (let f = 60; f + 60 <= summary.seconds + 1; f += 10) {
    const n = data.lines.filter(l => l.played && l.t >= f && l.t < f + 60).length;
    if (n > bestN) { bestN = n; best = f; }
  }
  const text = transcript(data.lines, best);
  writeFileSync(join(h.outDir, `talk-${tag}.json`), JSON.stringify({ summary, exchanges, lines: data.lines, events: data.events, engaged: data.engaged }, null, 1));
  writeFileSync(join(h.outDir, `talk-${tag}.txt`), `${JSON.stringify(summary, null, 1)}\n\nOne minute from ${best} s:\n${text}\n`);
  return summary;
}
