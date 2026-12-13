// Run against a private OP2 Vite server. Capture the live Chromium mixer, after
// its limiter and clipper. No desktop recording, no soundtrack and no gain edit.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const live = process.env.RANGE === '1';
const prefix = live ? 'range-' : '';
const port = Number(process.env.PORT ?? 57641);
if (port === 5173 || !Number.isInteger(port)) throw new Error('Use a private Vite port');
const out = process.env.OUT ?? 'tools/out/gore4-1213/sound';
mkdirSync(out, { recursive: true });

export function wave(rate, pcm) {
  const buf = Buffer.alloc(44);
  buf.write('RIFF'); buf.writeUInt32LE(36 + pcm.length, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(4 * rate, 28);
  buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([buf, pcm]);
}

async function capture(page, enabled) {
  await page.route('**/contact-audio.html*', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  console.log('Loading',live ? 'range' : 'fixture',enabled);
  const path = live ? '/?map=range&sound4=' : '/contact-audio.html?sound4=';
  await page.addInitScript(() => {
    let s = 122;
    Math.random = () => ((s = Math.imul(s,1664525) + 1013904223 >>> 0) / 4294967296);
  });
  await page.goto('http://127.0.0.1:' + port + path + Number(enabled), {timeout:120000});
  if (live) await page.waitForFunction(() => window.__lab && window.__op2?.game.state==='playing',null,{timeout:120000});
  console.log('Page ready', enabled);
  return page.evaluate(async live => {
    const [{ AudioEngine }, { makeCtx }, { Combat }, { WEAPONS }, { mulberry32 }, { startVariant }, { Vector3: V }] =
      await Promise.all(['/src/audio/AudioEngine.ts', '/src/sandbox/harness.ts', '/src/weapons/Combat.ts',
        '/src/weapons/data.ts', '/src/core/math.ts', '/src/audio/synth/render.ts',
        '/node_modules/three/build/three.module.js'].map(url => import(url)));
    let actor, ctx, engine, combat, step;
    const hits = [], edits = [];
    const look = () => {
      const delta = actor.center.clone().sub(ctx.player.eye);
      ctx.player.yaw = Math.atan2(-delta.x,-delta.z);
      ctx.player.pitch = Math.atan2(delta.y-.095,Math.hypot(delta.x,delta.z));
    };
    if (live) {
      const { game, ctx: gameCtx } = window.__op2;
      ctx = gameCtx;
      engine = ctx.audio;
      engine.unlock();
      const tick = ctx.time.tick.bind(ctx.time), frame = game.frame.bind(game);
      game.frame = ctx.time.tick = () => {};
      step = () => { tick(1/60); frame(false); };
      await Promise.race([engine.ready, new Promise((_,reject)=>setTimeout(()=>reject(Error('Audio bank timeout')),55000))]);
      console.log('Loaded range audio');
      const lab = window.__lab;
      lab.settings.overlay = lab.settings.progression = false;
      ctx.player.modifiers.invulnerable = true;
      ctx.enemies.reset();
      lab.spawner.clearBodies();
      ctx.player.teleport(new V(0,0.1,9),0);
      ctx.weapons.give('smg');
      ctx.weapons.give('judge');
      ctx.weapons.switchTo('smg');
      ctx.weapons.refillMagazines();
      for (let i=0;i<45;i++) step();
      Math.random = mulberry32(73);
      actor = lab.spawner.place('trooper',new V(0,0,6.3),'off');
      actor.health = actor.maxHealth = 3000;
      for (const key of actor.limbHp.keys()) actor.limbHp.set(key, 1e6);
      actor.yaw = 0;
      for (let i=0;i<45;i++) { look(); step(); }
      ctx.events.on('enemy:hit', ({enemy,damage,result}) => {
        if (actor === enemy) hits.push({ source:damage.source,region:damage.region,amount:result.dealt,
          point:damage.point.toArray(), part:damage.surface?.part, blocked:result.blocked,
          active:engine.reactions.contacts?.current ?? false });
      });
      const contacts = engine.reactions.contacts;
      if (contacts) {
        const material = contacts.material.bind(contacts);
        contacts.material = (...args) => {
          const edit = material(...args);
          if (edit) edits.push({ id:args[0],...edit });
          return edit;
        };
      }
    } else {
      actor = { id: 'trooper', uid: 71, center: new V(), alive: true, machine: false };
      ctx = makeCtx({
        game: { state: 'boot' }, hud: { hitMarker() {} }, player: { position: new V(), armor: 0 },
        enemies: { alive: [], applyDamage(enemy, damage) {
          const result = { dealt: damage.amount, headshot: false, killed: false, blocked: false, severed: [],
            armour: damage.surface ? 'through' : undefined };
          ctx.events.emit('enemy:hit', { enemy, damage, result });
          return result;
        } },
      });
      engine = ctx.audio = new AudioEngine(ctx);
      combat = ctx.combat = new Combat(ctx);
      engine.init();
      await engine.opened;
      engine.unlock();
    }
    const ac = engine.context, mixer = engine.mixerForTests;
    await ac.resume();
    if (!live) {
      // Boot gate held. Decode just this fixture's actual bank, using its own
      // silence trimming, loudness match, multivariant setup and recipe renders.
      const ids = ['hit_marker','armour_through','bullet_body','flesh_bullet_hard','flesh_bullet_impact',
        'blood_spritz','hit_punch','hit_confirm','blood_drip','ragdoll_gear_rattle',
        'body_fall_concrete','ragdoll_armor_thud','flesh_slosh','smg_shot','revolver_shot'];
      for (const id of ids) {
        const sound = engine.sounds.get(id), def = sound.def;
        if (def.kind === 'sample') {
          const buffers = await Promise.all((def.files ?? [def.file]).map(async f => {
            const res = await fetch('/audio/sfx/' + f);
            if (!res.ok) throw new Error('Missing ' + f);
            return ac.decodeAudioData(await res.arrayBuffer());
          }));
          engine.bank.storeSample(def, buffers);
        } else if (def.kind === 'synth') {
          for (let i = 0; i < def.recipe.n; i++) engine.bank.store(sound, await startVariant(def.recipe, i, ac.sampleRate));
        } else throw new Error('Unexpected fixture ' + id);
      }
      engine.inRun = true;
      engine.zoneTimer = Infinity;
      engine.setListener(new V(), new V(0,0,-1), new V(0,1,0));
    }
    engine.setVolumes(0.8, 1, 0);
    const baseline = engine.stats();
    mixer.enableMeters();

    const capture = `class Output extends AudioWorkletProcessor {
      process(inputs) {
        const left = inputs[0][0] || new Float32Array(128);
        // Use FIFO order. Chromium's reported currentFrame sometimes repeats for
        // one block and catches up on the next while PCM delivery continues.
        this.frame ??= currentFrame;
        this.port.postMessage([this.frame,left,inputs[0][1] || left,currentFrame]);
        this.frame += left.length;
        return true;
      }
    }
    registerProcessor('output',Output)`;
    await ac.audioWorklet.addModule(URL.createObjectURL(new Blob([capture], { type: 'text/javascript' })));
    const sink = new AudioWorkletNode(ac,'output',{ channelCount: 2,channelCountMode:'explicit' });
    const rate = ac.sampleRate;
    const seconds = live ? 5 : 9;
    const left = new Float32Array(seconds * rate), right = new Float32Array(seconds * rate);
    let start = Infinity, lastEnd = null, gaps = 0, repeated = 0, stampDelta = 0; const discontinuities = [];
    sink.port.onmessage = ({ data:[frame,l,r,stamp] }) => {
      if (stamp < start && lastEnd === null) return;
      if (lastEnd === null) stampDelta = stamp - frame;
      frame += stampDelta;
      if (frame < start || frame + l.length > start + left.length) return;
      if (lastEnd !== null && lastEnd !== frame) gaps++;
      if (stamp !== frame && discontinuities.length<8) discontinuities.push({ t:(frame - start)/rate, frames:stamp-frame });
      if (lastEnd && l.some(v=>Math.abs(v)>1e-4) && l.every((v,i)=>left[frame-start-l.length+i]===v)) repeated++;
      left.set(l, frame - start);
      right.set(r, frame - start);
      lastEnd = frame + l.length;
    };
    mixer.clipper.connect(sink);
    sink.connect(ac.destination);
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    await wait(120);
    let rand = mulberry32(40123);
    let draws = 0;
    Math.random = () => { draws++; return rand(); };
    const starts = [], frames = [], timings = {}, steals = {};
    const begin = engine.startVoice.bind(engine);
    engine.startVoice = (...args) => {
      const prior = engine.counts.stolen;
      const v = begin(...args);
      const name = args[0].def.id;
      if (engine.counts.stolen > prior) steals[name] = (steals[name] ?? 0) + 1;
      if (v) starts.push({ id: args[0].def.id, t: +(ac.currentTime-start/rate).toFixed(4),
        take:args[0].lastPick, pos:args[1].position?.toArray(), pitch:+v.pitch.toFixed(3),
        duration:+(v.endsAt-ac.currentTime).toFixed(4) });
      return v;
    };
    const strike = (source, kit = false, report = false) => {
      const w = WEAPONS[source];
      if (report) for (const s of w.sounds) engine.play(s.id, s);
      const o = combat.strikeOptions('bullet', source);
      o.force = w.force;
      const skin = kit ? { part:1, point:new V(), normal:new V(0,0,1), mask:1 } : undefined;
      combat.strike(actor, actor.center.clone(), new V(0,0,1), new V(0,0,-1), 2, 'chest', w.damage, o, skin);
    };
    const wallStart = performance.now();
    const mark = name => { timings[name] = +(ac.currentTime - start/rate).toFixed(4); };
    start = Math.ceil((ac.currentTime + .08) * rate / 128) * 128;
    let reduction = 0;
    for (let i = 0; i < seconds * 60; i++) {
      const t = start/rate + i/60;
      while (ac.currentTime < t) {
        if (performance.now()-wallStart > 1000*(seconds+10)) throw Error('Audio clock stalled at ' + ac.currentTime);
        await wait(Math.max(1, 1000*(t-ac.currentTime)-4));
      }
      if (live) {
        // Matched input test. A browser-dependent ambient roll must not alter
        // the next frame's spread, pain take or particle pattern.
        rand = mulberry32(40123 + i * 257);
        if (i === 18 || i === 148 || i === 206) {
          mark(i === 18 ? 'burst' : i === 148 ? 'heavy' : 'second');
          look();
          ctx.input.simulate('fire',true);
        }
        if (i === 37 || i === 149 || i === 207) ctx.input.simulate('fire',false);
        if (i === 89) ctx.weapons.switchTo('judge');
        step();
      } else {
        ctx.time.tick(1/60);
        if (i === 12) {
          mark('heavy'); actor.center.set(2.2,0,-2.9); strike('judge');
        }
        if (i > 12 && i <= 40) actor.center.x += 0.032;
        if (i === 96) mark('burst');
        if (i >= 96 && i <= 145) actor.center.set(-2.65+0.035*(i-96),0,-2.8);
        if ([96,100,105,109,114,118,123,127].includes(i)) strike('smg');
        if (i === 187) {
          mark('kit'); actor.center.set(-2.6,0,-2.8); strike('judge',true);
        }
        if (i === 253) {
          mark('landing'); ctx.events.emit('gore:impact',{position:new V(-2.6,-1,-2.8),
            material:'armored',kind:'body',wet:true,massScale:1.45,strength:0.68,surface:'concrete'});
        }
        if (i === 330) {
          mark('inMix'); actor.center.set(2.2,0,-2.9); strike('judge',false,true);
        }
        if (i === 372) mark('inMixBurst');
        if ([372,376,381,385,390,394,399,403].includes(i)) strike('smg',false,true);
        if (i === 462) {
          mark('far'); actor.center.set(2.2,0,-32); strike('judge');
        }
        engine.update();
      }
      const s = engine.stats();
      reduction = Math.min(reduction, mixer.filters.gainReduction);
      frames.push({ t:ac.currentTime-start/rate, v:s.voices3d+s.voices2d, spatial:s.voices3d,
        stolen:s.stolen, dropped:s.dropped, load:s.loadStep, budget:s.budget });
    }
    await wait(100);
    const stats = engine.stats();
    if (!live) await ac.close();
    const db = value => +(20*Math.log10(Math.max(value,1e-7))).toFixed(2);
    function measure(begin,end) {
      let n=0,sumL=0,sumR=0,peak=0;
      for (let i=Math.floor(begin*rate);i<Math.floor(end*rate);i++) {
        const l=left[i], r=right[i];
        peak=Math.max(peak,Math.abs(l),Math.abs(r)); sumL+=l*l; sumR+=r*r; n++;
      }
      const moments=frames.filter(f=>f.t>=begin && f.t<end);
      return { rmsDb:db(Math.sqrt((sumL+sumR)/(2*n))), peakDb:db(peak),
        leftDb:db(Math.sqrt(sumL/n)), rightDb:db(Math.sqrt(sumR/n)),
        maxVoices:Math.max(...moments.map(f=>f.v)), maxSpatial:Math.max(...moments.map(f=>f.spatial)) };
    }
    const windows = {};
    for (const [name,t] of Object.entries(timings)) windows[name]=measure(t,t+(name.toLowerCase().includes('burst')?0.96:0.82));
    if (!live) {
      for (const [name,start,end] of [['attack',0,.085],['weight',.085,.185],['rest',.245,.299],['release',.305,.48]]) {
        windows[name]=measure(timings.heavy+start,timings.heavy+end);
      }
      windows.gear=measure(timings.kit+.388,timings.kit+.59);
      windows.burstRelease=measure(timings.burst+.82,timings.burst+.99);
    }
    const pcm = new DataView(new ArrayBuffer(left.length * 4));
    for (let i=0;i<left.length;i++) {
      pcm.setInt16(i*4,Math.round(Math.max(-1,Math.min(1,left[i]))*32767),true);
      pcm.setInt16(i*4+2,Math.round(Math.max(-1,Math.min(1,right[i]))*32767),true);
    }
    let binary = '';
    const data = new Uint8Array(pcm.buffer);
    for (let i=0;i<data.length;i+=8192) binary+=String.fromCharCode(...data.subarray(i,i+8192));
    return { rate, hits, edits, steals, seconds, draws, gaps, repeated, discontinuities, timings, windows, entire:measure(0,seconds), starts,
      minBudget:Math.min(...frames.map(f=>f.budget)), worstLoad:Math.max(...frames.map(f=>f.load)), reduction,
      counts:Object.fromEntries(['played','stolen','dropped','culled','collapsed','missed','invalid','thinnedQuiet','thinnedRepeat','notRunning'].map(k=>[k,stats[k]-baseline[k]])),
      pcm:btoa(binary) };
  },live);
}

export async function before(page) {
  await page.route('**/contact-audio.html*', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
}

export default async function compare(tab) {
  const results = {}, both = [];
  for (const name of ['before','after']) {
    const context = await tab.context().browser().newContext({viewport:{width:640,height:400}});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console', m=>{ if (m.text().startsWith('Loaded range')) console.log(m.text()); });
    const { pcm, ...result } = await capture(page,name==='after');
    await context.close();
    assert.deepEqual(errors, []);
    const bytes = Buffer.from(pcm,'base64');
    both.push(bytes);
    results[name]=result;
    console.log(name, result.entire,result.counts,result.draws);
    writeFileSync(join(out,prefix+name+'.wav'),wave(result.rate,bytes));
  }
  writeFileSync(join(out,prefix+'measures.json'), JSON.stringify(results,null,2)+'\n');
  const {before,after} = results;
  assert.equal(before.rate,after.rate);
  writeFileSync(join(out,prefix+'comparison.wav'),wave(before.rate,Buffer.concat(both)));
  for (const r of [before,after]) {
    assert.equal(r.gaps+r.repeated+r.counts.invalid+r.counts.missed+r.counts.notRunning,0);
    assert.ok(r.entire.peakDb<0 && r.entire.peakDb>-20);
  }
  if (live) {
    assert.ok(before.hits.length >= 3 && after.hits.length >= 3 && after.edits.length>0);
    return { hits: [before.hits.length,after.hits.length], edits:after.edits.length, before:before.entire, after:after.entire };
  }
  assert.ok(after.windows.rest.rmsDb < after.windows.release.rmsDb - 12);
  assert.ok(after.windows.attack.rmsDb > after.windows.release.rmsDb + 9);
  assert.ok(after.counts.stolen < before.counts.stolen);
  assert.equal(before.draws,after.draws);
  assert.ok(after.windows.burst.maxVoices < before.windows.burst.maxVoices);
  assert.equal(after.starts.filter(s=>s.id==='blood_drip').length,4);
  assert.equal(after.starts.filter(s=>s.id==='ragdoll_gear_rattle').length,2);
  assert.ok(after.windows.release.rightDb > after.windows.release.leftDb + 6);
  assert.ok(after.windows.gear.leftDb > after.windows.gear.rightDb + 6);
  assert.ok(Math.abs(after.windows.far.rmsDb-before.windows.far.rmsDb)<0.35);
  return { before: before.entire, after: after.entire, draws: before.draws };
}
