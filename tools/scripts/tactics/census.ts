import { writeFileSync } from 'node:fs';
import { runTacticsSim } from './runner';

/**
 * Counts what the human AI does in a run: drills, cover, rescues, retreats, orders and every line spoken
 * (docs/proposals/soldier-ai-2.md). Started by tools/scripts/census.ts.
 */
export async function census(argv: string[]): Promise<void> {
  const arg = (k: string, d: string) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]!; };
  const map = arg('map', 'killhouse') as any, bot = arg('bot', 'strafe') as any, seed = Number(arg('seed', '1'));
  const from = Number(arg('from', '1')), to = Number(arg('to', '10')), duration = Number(arg('duration', '900')), out = arg('out', '');
  const cont = arg('cont', '1') === '1';
  const floorDread = Number(arg('dread', '0'));
  const inc = (o: Record<string, number>, k: string, n = 1) => { o[k] = (o[k] ?? 0) + n; };
  const r: any = {
    map, bot, seed, from, to, events: {}, drills: {}, drillStarts: {}, goalTime: {}, modeTime: {}, squadTime: 0,
    manTime: 0, behaviour: {}, state: {}, posture: {}, cover: { inCover: 0, spotFar: 0, noSpotHold: 0, moving: 0 }, near: { n: 0, inCover: 0, openHold: 0, moving: 0 },
    orders: { issued: 0, obeyed: 0 }, aid: { starts: 0, sameSquad: 0, medic: 0, revived: 0, dropped: 0, downs: 0, downedDied: 0, sameSquadCloser: 0 },
    comms: {}, texts: {}, rows: {}, lines: [], squads: [], leaderDeaths: 0, leaderSwaps: 0, radioDeaths: 0, fielded: [], waves: [], stats: {}, exposedTogether: 0,
    said: {}, contexts: {}, spotLow: 0, spotHigh: 0, buddyGap: { sum: 0, n: 0 }, squadSpread: { sum: 0, n: 0 }, kills: 0, plans: {},
  };
  let S: any, now = 0, f = 0;
  /** Which function gave each man the order he is on. */
  const why = new Map<any, string>();
  const sq = new Map<number, any>();
  const patient = new Map<any, any>();
  const wasDown = new Set<any>();
  const said: { kind: string; t: number; squad: string; uid: number; settled: boolean }[] = [];
  const lastDrill = new Map<number, string | null>();
  const behaviourSeen = new Map<number, string>();
  (globalThis as any).__census = {
    continuous: cont, lastRound: to,
    attach(s: any) {
      S = s;
      const emit = s.ctx.events.emit.bind(s.ctx.events);
      s.ctx.events.emit = (type: string, p: any) => {
        inc(r.events, type);
        if (type === 'comms:line') {
          inc(r.comms, p.kind);
          inc(r.texts, p.text);
          const m = p.enemy ? s.soldierOf(p.enemy) : null;
          const d = p.position && s.player ? Math.hypot(p.position.x - s.player.position.x, p.position.z - s.player.position.z) : -1;
          r.lines.push({ t: +now.toFixed(1), w: s.waves.wave, k: p.kind, x: p.text, s: p.squad, u: p.enemy?.uid ?? -1, v: p.voice, row: p.row, d: +d.toFixed(0), sees: m?.sees ?? null, st: m?.state ?? null, n: m ? m.squad.fighters() : -1, dr: m?.squad.drill ?? null, r: p.radio ? 1 : 0 });
        } else if (type === 'squad:drill') {
          const k = (r.drills[p.drill] ??= { done: 0, failed: 0, seconds: 0 });
          if (p.done) k.done++; else k.failed++;
          k.seconds += p.seconds;
        } else if (type === 'enemy:killed') {
          r.kills++;
          const m = s.soldierOf(p.enemy);
          if (m?.downed) r.aid.downedDied++;
          if (m?.wasLeader) r.leaderDeaths++;
          if (m && m.squad.radioman === m) r.radioDeaths++;
        } else if (type === 'wave:start') r.waves.push({ w: p.wave, t: +now.toFixed(1), n: p.total });
        else if (type === 'wave:clear') { const w = r.waves[r.waves.length - 1]; if (w) w.clear = +now.toFixed(1); }
        return emit(type, p);
      };
    },
    tick(_dt: number, t: number) {
      now = t; f++;
      const o = S.outpost;
      for (const q of o.squads) {
        if (q.drill && q.drill !== lastDrill.get(q.id)) inc(r.drillStarts, q.drill);
        lastDrill.set(q.id, q.drill);
      }
      for (const s of o.soldiers) {
        // aid
        if (s.patient && patient.get(s) !== s.patient) {
          patient.set(s, s.patient); r.aid.starts++;
          if (s.patient.squad === s.squad) r.aid.sameSquad++;
          else if (o.soldiers.some((m: any) => m !== s && m.squad === s.patient.squad && m.fighting && !m.patient)) r.aid.sameSquadCloser++;
          if (s.role === 'medic') r.aid.medic++;
        } else if (!s.patient && patient.has(s)) {
          const p = patient.get(s); patient.delete(s);
          if (p.e?.alive && !p.downed) r.aid.revived++; else if (p.e?.alive && p.injuries.stabilised) inc(r.aid, 'stabilised'); else r.aid.dropped++;
        }
        if (s.downed && !wasDown.has(s)) { wasDown.add(s); r.aid.downs++; } else if (!s.downed) wasDown.delete(s);
        const b = s.e.behaviour?.name ?? 'none';
        if (behaviourSeen.get(s.e.uid) !== b) { behaviourSeen.set(s.e.uid, b); inc(r.stats, 'enter:' + b); }
      }
      if (f % 6) return;
      for (const q of o.squads) {
        let z = sq.get(q.id);
        if (!z) sq.set(q.id, z = { id: q.id, w: S.waves.wave, t0: now, size: 0, grade: q.grade, directed: false, drills: [], survive: 0, goal: '', max: 0, end: 0, lead: 0 });
        z.max = Math.max(z.max, q.members.length); z.end = now; z.directed ||= q.directed;
        const n = q.fighters();
        if (n > 0) { inc(r.goalTime, q.directed ? 'directed' : q.goal); inc(r.modeTime, q.directed ? 'directed' : (q.drill ?? 'thinking')); r.squadTime++; }
        if (z.goal !== q.goal) { if (q.goal === 'survive') { z.survive++; z.surviveAt = n; } z.goal = q.goal; }
        const dn = z.drills.length;
        if (q.drill && (dn === 0 || z.drills[dn - 1][0] !== q.drill)) z.drills.push([q.drill, +(now - z.t0).toFixed(0), n]);
        if (n >= 2) {
          let cx = 0, cz = 0, k = 0; for (const m of q.members) if (m.fighting) { cx += m.e.position.x; cz += m.e.position.z; k++; }
          cx /= k; cz /= k; let sp = 0; for (const m of q.members) if (m.fighting) sp += Math.hypot(m.e.position.x - cx, m.e.position.z - cz);
          r.squadSpread.sum += sp / k; r.squadSpread.n++;
        }
      }
      for (const s of o.soldiers) {
        r.manTime++;
        inc(r.behaviour, s.e.behaviour?.name ?? 'none'); inc(r.state, s.state); inc(r.posture, s.posture);
        if (!s.fighting || s.squad.directed) continue;
        const at = s.spot && Math.hypot(s.e.position.x - s.spot.position.x, s.e.position.z - s.spot.position.z) < 2.1;
        const mv = s.task === 'move';
        if (at && !mv) { r.cover.inCover++; } else if (mv) r.cover.moving++; else r.cover.noSpotHold++;
        if (s.squad.inContact && s.e.dist < 40 && !(mv && why.get(s) === 'Offers.step')) { r.near.n++; const how = at && !mv ? 'cover' : mv ? 'move' : 'open'; const d = s.squad.drill ?? 'none'; inc(r.how ??= {}, how + ':' + d); if (how === 'open') inc(r.openWho ??= {}, s.role + (s.spot ? ':spotFar' : ':noSpot') + (s.errand ? ':errand' : s.patient ? ':aid' : '')); if (how === 'move') inc(r.moveWhy ??= {}, d + ':' + (s.spot ? 'toSpot' : 'open') + ':' + (s.squadOrder ? 'q' : 'o')); if (at && !mv) { r.near.inCover++; inc(r.contexts, 'cover:' + s.stage); } else if (mv) r.near.moving++; else r.near.openHold++; }
      }
    },
  };
  // Why retreats, cut-offs and platoon orders end the way they do.
  const x2: any = r.x2 = { retreats: [], cut: {}, flank: {}, orders: [], said: {}, cover: null, breach: {} };
  const attach0 = (globalThis as any).__census.attach, tick0 = (globalThis as any).__census.tick;
  const cen = (q: any) => { let x = 0, z = 0, n = 0; for (const m of q.members) if (m.fighting) { x += m.e.position.x; z += m.e.position.z; n++; } return n ? [x / n, z / n, n] : null; };
  const lastOrder = new Map<string, any>();
  const ANN: Record<string, string> = { pinning: 'baseOfFire', flanking: 'flank', cutoff: 'cutOff', rushing: 'rush', fallback: 'retreat', regroup: 'regroup', breach: 'breach', flushing: 'throw' };
  (globalThis as any).__census.attach = (s: any) => {
    attach0(s);
    const inner = s.ctx.events.emit;
    s.ctx.events.emit = (type: string, p: any) => {
      if (type === 'overtime:order') { const l = lastOrder.get(p.squad); if (l) x2.orders.push([p.task, l.task, +(now - l.t).toFixed(1)]); lastOrder.set(p.squad, { task: p.task, t: now }); }
      if (type === 'comms:line' && ANN[p.kind] && p.enemy) { const m = s.soldierOf(p.enemy); const k = (x2.said[p.kind] ??= { n: 0, alone: 0, firing: 0, unseen: 0 }); k.n++; if (m.squad.fighters() < 2) k.alone++; if (m.squad.members.some((q: any) => q.fighting && now - q.firedAt < 1.5)) k.firing++; if (now - m.squad.seenAt > 4) k.unseen++; }
      return inner(type, p);
    };
  };
  // Who gives the orders, by the function that gave them, and how long the walks they start take.
  let wrapped = false;
  const spyOrders = () => {
    if (wrapped) return; wrapped = true;
    const o = S.outpost, orig = o.order.bind(o);
    o.order = (s: any, ...a: any[]) => {
      const st = (new Error().stack ?? '').split('\n').slice(2, 5).map(l => /at (?:new )?([\w.<>]+)/.exec(l)?.[1]?.replace('OutpostSquad.', '') ?? '?');
      const k = st[0] === 'send' ? st[1]! : st[0]!;
      const had = s.orderAt; orig(s, ...a);
      if (s.orderAt !== had || s.hasOrder) { why.set(s, k); inc(r.orderBy ??= {}, k); }
    };
  };
  const hooked = new Set<any>();
  (globalThis as any).__census.tick = (dt: number, t: number) => {
    tick0(dt, t);
    spyOrders();
    if (f % 6 === 0) for (const s of S.outpost.soldiers) if (s.fighting && s.task === 'move' && s.squad.inContact && s.e.dist < 40 && !s.squad.directed) inc(r.moveBy ??= {}, why.get(s) ?? '?');
    for (const q of S.outpost.squads) {
      if (hooked.has(q)) continue; hooked.add(q);
      const wrap = (name: string, f: (orig: any, a: any[]) => any) => { const orig = q[name].bind(q); q[name] = (...a: any[]) => f(orig, a); };
      wrap('enterRetreat', (o, a) => { q.__w = 0; const c = cen(q); q.__r = c && { t: now, x: c[0], z: c[1], n: c[2], away: Math.hypot(c[0] - q.threat.x, c[1] - q.threat.z), strength: q.strength }; return o(...a); });
      wrap('stepRetreat', (o, a) => { const v = o(...a); if (v === 2) inc(x2, 'nowhereToGo'); if (v === 2) q.__r = null; if (v !== 0 && q.__r) { const c = cen(q); if (c) x2.retreats.push({ n: q.__r.n, str: q.__r.strength, secs: +(now - q.__r.t).toFixed(1), away: +q.__r.away.toFixed(1), end: +Math.hypot(c[0] - q.threat.x, c[1] - q.threat.z).toFixed(1), moved: +Math.hypot(c[0] - q.__r.x, c[1] - q.__r.z).toFixed(1), bounds: q.bounds }); q.__r = null; } return v; });
      wrap('stepCutOff', (o, a) => { const st = q.stage, contact = q.inContact, late = now >= q.stepUntil; const v = o(...a); if (v !== 0) inc(x2.cut, v === 1 ? 'done' : st === 0 ? 'nobody could go' : !contact ? 'lost sight' : late ? 'too late' : 'turned or arrived without him'); return v; });
      wrap('stepFlank', (o, a) => { const st = q.stage; const v = o(...a); if (v !== 0) inc(x2.flank, v === 1 ? 'done' : st === 0 ? 'nobody could go' : 'did not get round'); return v; });
      wrap('stepBreach', (o, a) => { const st = q.stage; const v = o(...a); if (v !== 0) inc(x2.breach, (v === 1 ? 'done at stage ' : 'failed at stage ') + st); return v; });
    }
  };
  // How long the last three of a wave take, the Dread, and how a fresh squad feels on its feet.
  const tails: { w: number; s: number }[] = [];
  // What the soldiers' whole think costs a frame, milliseconds.
  const cost: number[] = [];
  const perfOf = (): void => {
    const o = S.outpost as { update: (...a: unknown[]) => unknown; __timed?: boolean };
    if (o.__timed) return;
    o.__timed = true;
    const upd = o.update.bind(o);
    o.update = (...a: unknown[]) => { const t = performance.now(); const v = upd(...a); cost.push(performance.now() - t); return v; };
  };
  const dreadSum = { n: 0, sum: 0, freshShaken: 0, fresh: 0, dealt: 0 };
  let tailAt = -1, tailWave = -1;
  const late = new Set<string>();
  const hitOf = (s: any): string => {
    const V = s.e.position.constructor, w = S.ctx.world, out: string[] = [];
    const d = new V(s.e.moveTarget.x - s.e.position.x, 0, s.e.moveTarget.z - s.e.position.z).normalize();
    for (const side of [-0.3, 0, 0.3]) for (const h of [0.15, 0.5, 1, 1.6]) { const f = new V(s.e.position.x - d.z * side, s.e.position.y + h, s.e.position.z + d.x * side); const r = S.ctx.physics.raycast(f, d, 3, 1); if (r) out.push(`${side}/${h}:${r.distance.toFixed(2)}${r.collider ? (w.objects.doors?.owns(r.collider) ? 'DOOR' : w.objects.tables && w.objects.tables.list.some((t: any) => t.position.distanceTo(r.point) < 1.4) ? 'TABLE' : 'x') : ''}`); }
    const near = w.objects.doors?.doors.filter((k: any) => Math.hypot(k.center.x - s.e.position.x, k.center.z - s.e.position.z) < 4).map((k: any) => `${k.id}:${k.make}:t${k.target}:${k.leaves.map((l: any) => l.count + '@' + l.angle.toFixed(2)).join('/')}:c${k.center.x.toFixed(1)},${k.center.z.toFixed(1)}`);
    return out.join(' ') + ' doors ' + near?.join(' ');
  };
  const born = new Map<any, number>();
  const minutes: any[] = [];
  let minuteAt = 60;
  const tick1 = (globalThis as any).__census.tick;
  (globalThis as any).__census.tick = (dt: number, t: number) => {
    tick1(dt, t);
    const { waves, outpost: o } = S;
    perfOf();
    if (waves.wave !== tailWave) { tailWave = waves.wave; tailAt = -1; }
    if (waves.phase === 'clearing' && o.hostile <= 3 && o.hostile > 0 && tailAt < 0) tailAt = now;
    // Who is still about when a wave will not end: once at 60, 100, 160 and 240 seconds.
    if (tailAt >= 0 && waves.phase === 'clearing') for (const at of [60, 100, 160, 240]) if (now - tailAt >= at && !late.has(`${tailWave}:${at}`)) {
      late.add(`${tailWave}:${at}`);
      (r.late ??= []).push({ w: tailWave, at, hostile: o.hostile, group: o.lastMen?.group, lone: o.lastMen?.lone, men: o.soldiers.filter((s: any) => s.e.alive && !s.surrendered).map((s: any) => `${s.e.id} ${s.e.behaviour?.name} ${s.state} ${s.fate} ${s.task} ${s.squad.drill}/${s.squad.directed ? 'posted' : ''} d${s.e.dist.toFixed(0)} y${(s.e.position.y - S.player.position.y).toFixed(1)} los${+s.e.hasLos} last${+s.lastMan} down${+s.downed} cor:${s.corner} known${(now - s.squad.knownAt).toFixed(0)} at${s.e.position.x.toFixed(1)},${s.e.position.y.toFixed(1)},${s.e.position.z.toFixed(1)} v${Math.hypot(s.e.velocity.x, s.e.velocity.z).toFixed(1)} ${s.e.mode} pin${+s.e.pinned} rt${s.route.next}/${s.route.count}${s.route.done ? "done" : ""} to${s.dest.x.toFixed(1)},${s.dest.z.toFixed(1)} mt${s.e.moveTarget.x.toFixed(1)},${s.e.moveTarget.z.toFixed(1)} me${S.player.position.x.toFixed(1)},${S.player.position.y.toFixed(1)},${S.player.position.z.toFixed(1)} arms${s.e.maim.arms} legs${s.e.maim.legs} mag${s.mag} hp${s.e.health.toFixed(0)} stag${s.e.stagger.toFixed(1)} pace${s.e.pace.toFixed(1)} ${hitOf(s)}`) });
    }
    if (waves.phase === 'intermission' && tailAt >= 0) { tails.push({ w: tailWave, s: +(now - tailAt).toFixed(1) }); tailAt = -1; }
    if (now >= minuteAt) {
      minuteAt += 60;
      minutes.push({ t: Math.round(now), w: waves.wave, ph: waves.phase, hostile: o.hostile, plan: o.company?.plan?.kind ?? null, seen: +(now - o.intel.seenAt).toFixed(0), p: [S.player.position.x, S.player.position.y, S.player.position.z].map((v: number) => +v.toFixed(0)),
        squads: o.squads.map((q: any) => `${q.name}${q.directed ? '*' : ''} n${q.fighters()}/${q.members.length} ${q.goal}/${q.drill ?? '-'} part:${q.part?.role ?? '-'} known${(now - q.knownAt).toFixed(0)} seen${(now - q.seenAt).toFixed(0)}`),
        men: o.soldiers.map((s: any) => `${s.squad.name}${s.seat} ${s.role} ${s.e.behaviour?.name} ${s.task}${s.hasOrder ? '+o' : ''} ${s.fate !== 'none' ? s.fate + ':' + s.corner : s.downed ? 'DOWN' : s.state} d${s.e.dist.toFixed(0)}${s.spot ? ' spot' : ''}${s.silent ? ' silent' : ''}${s.lastMan ? ' last' : ''} @${s.e.position.x.toFixed(0)},${s.e.position.y.toFixed(0)},${s.e.position.z.toFixed(0)}`) });
    }
    // --dread 60: a player on a rampage, which the scripted ones never are.
    if (floorDread > 0 && waves.phase !== 'intermission') o.dread.value = Math.max(o.dread.value, floorDread);
    if (f % 30) return;
    dreadSum.n++; dreadSum.sum += o.dread.value;
    for (const s of o.soldiers) {
      if (!born.has(s.e.uid)) born.set(s.e.uid, now);
      if (!s.fighting || s.elite || now - born.get(s.e.uid)! > 25) continue;
      dreadSum.fresh++; if (s.state !== 'steady') dreadSum.freshShaken++;
    }
  };
  const t0 = Date.now();
  const res = await runTacticsSim({ map, round: from, bot, seed, duration });
  const o = S.outpost;
  r.orders = { issued: o.commander.orders.issued, obeyed: o.commander.orders.obeyed };
  r.fielded = [...o.commander.fielded];
  r.selves = o.selves; r.squads = [...sq.values()]; r.elapsed = +now.toFixed(0); r.lastWave = S.waves.wave; r.wall = Date.now() - t0;
  r.metrics = res.metrics;
  r.coverSpots = o.cover.spots.length;
  // Soldier AI 2 (absent on an older build): what men did for each other, how waves ended, what a man did on his own account.
  r.ai2 = { nerve: o.nerve && { ...o.nerve.stats }, last: o.lastMen && { ...o.lastMen.stats }, moments: o.moments && { ...o.moments.stats }, company: o.company && { ...o.company.stats }, scenes: o.scenes && { ...o.scenes.stats }, vaults: o.vaults && { ...o.vaults.stats }, frags: (o as unknown as { grenadeResponse?: { stats?: object } }).grenadeResponse?.stats };
  // Who was left standing about, and at what, every minute: a fight that has stopped shows here first.
  r.minutes = minutes;
  r.tails = tails;
  cost.sort((a, b) => a - b);
  r.cost = { mean: +(cost.reduce((a, b) => a + b, 0) / Math.max(1, cost.length)).toFixed(3), p99: +(cost[Math.floor(cost.length * 0.99)] ?? 0).toFixed(2), p999: +(cost[Math.floor(cost.length * 0.999)] ?? 0).toFixed(2), worst: cost.slice(-5).map(v => +v.toFixed(1)) };
  r.dread = dreadSum;
  { let low = 0, tall = 0, over = 0, thin = 0; const bits = (m: number) => { let n = 0; for (; m; m &= m - 1) n++; return n; };
    for (const c of o.cover.spots) { const l = bits(c.low), t = bits(c.low & ~c.tall); if (t > 0) low++; else tall++; over += t / l; thin += bits(c.thin) / l; }
    x2.cover = { spots: o.cover.spots.length, someLow: low, allTall: tall, lowShare: over / o.cover.spots.length, thinShare: thin / o.cover.spots.length }; }
  const spot0 = o.cover.spots[0]; r.spotKeys = spot0 ? Object.keys(spot0) : [];
  if (out) writeFileSync(out, JSON.stringify(r));
  const { lines, texts, squads, metrics, ...brief } = r;
  console.log(JSON.stringify(brief));
}
