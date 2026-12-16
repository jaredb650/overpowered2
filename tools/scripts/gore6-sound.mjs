// Run against a private OP2 Vite server. Capture the live Chromium mixer, after
// its limiter and clipper. No desktop recording, no soundtrack and no gain edit.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const scene = process.env.SCENE ?? 'range';
assert.ok(['range', 'transit', 'scrapyard'].includes(scene));
const live = scene === 'range';
const prefix = scene + '-';
const port = Number(process.env.PORT ?? 58440);
if (port === 5173 || !Number.isInteger(port)) throw new Error('Use a private Vite port');
const out = process.env.OUT;
assert.ok(out,'Set OUT to a dedicated capture folder');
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
  const path = live ? '/?map=range&sound6=' : '/contact-audio.html?sound6=';
  await page.addInitScript(() => {
    // Hold the Range's automatic loop before its first step. newRun,
    // game.frame, audio and player input are otherwise the game's own.
    if (location.search.includes('map=range')) {
      Object.defineProperty(window,'__op2',{configurable:true,set(value) {
        Object.defineProperty(window,'__op2',{configurable:true,writable:true,value});
        value.game.run = () => {};
      }});
    }
    let s = 122;
    Math.random = () => ((s = Math.imul(s,1664525) + 1013904223 >>> 0) / 4294967296);
  });
  await page.goto('http://127.0.0.1:' + port + path + Number(enabled), {timeout:120000});
  if (live) await page.waitForFunction(() => window.__lab && window.__op2?.game.state==='playing',null,{timeout:120000});
  console.log('Page ready', enabled);
  return page.evaluate(async ({live, scene}) => {
    const [{ AudioEngine }, { makeCtx }, { Combat }, { WEAPONS }, { mulberry32 }, { startVariant }, { Vector3: V }] =
      await Promise.all(['/src/audio/AudioEngine.ts', '/src/sandbox/harness.ts', '/src/weapons/Combat.ts',
        '/src/weapons/data.ts', '/src/core/math.ts', '/src/audio/synth/render.ts',
        '/node_modules/three/build/three.module.js'].map(url => import(url)));
    let actor, ctx, engine, combat, step, impacts, chunks, deck;
    const hits = [], edits = [], landings = [];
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
      step = () => { ctx.time.tick(1/60); game.frame(false); };
      await Promise.race([engine.ready, new Promise((_,reject)=>setTimeout(()=>reject(Error('Audio bank timeout')),55000))]);
      console.log('Loaded range audio');
      const lab = window.__lab;
      lab.settings.overlay = lab.settings.progression = false;
      ctx.player.modifiers.invulnerable = true;
      ctx.enemies.reset();
      lab.spawner.clearBodies();
      ctx.player.teleport(new V(0,0.1,9),0);
      // Align the idle pose and the seed in the two new browser contexts.
      ctx.time.elapsed = ctx.time.playerElapsed = ctx.time.realElapsed = ctx.viewmodel.a.time = ctx.viewmodel.bloodClock = 1;
      ctx.time.frame = 60;
      Math.random = mulberry32(927);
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
          bone:damage.bone, surface:damage.surface?.point.toArray(), cells:actor.char.woundCells?.map(c=>[c.hits,c.skin,c.muscle,c.fracture]),
          opening:engine.reactions.contacts?.opening, hard:engine.reactions.contacts?.hard,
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
      const { SurfaceWoundBook } = await import('/src/characters/surfaceWounds.ts');
      const { newWoundSpec, MAX_WOUNDS, WOUND_TEXELS, WoundKind } = await import('/src/characters/anatomy/wounds.ts');
      const book = new SurfaceWoundBook(new Float32Array(MAX_WOUNDS*WOUND_TEXELS*4),0,()=>{});
      const w = {...newWoundSpec(), radius:.018, depth:.06, kind:WoundKind.crater, regions:1, nz:-1, cz:.10 };
      actor = { id: 'trooper', uid: 71, center: new V(), alive: true, machine: false, char:{get woundCells(){return book.cells;}} };
      ctx = makeCtx({
        game: { state: 'boot' }, hud: { hitMarker() {} }, player: { position: new V(), armor: 0 },
        enemies: { alive: [], applyDamage(enemy, damage) {
          const result = { dealt: damage.amount, headshot: false, killed: false, blocked: false, severed: [],
            armour: damage.surface.part === -1 ? undefined : damage.surface.part === 1 ? 'through' : 'broken' };
          if (!result.armour) {
            w.cx = damage.surface.point.x;
            book.add(w,true,damage.bone);
          }
          const cell = result.armour ? null : book.cells.find(c=>Math.abs(c.cx-w.cx)<.001);
          ctx.events.emit('enemy:hit', { enemy, damage, result });
          hits.push({ source:damage.source, region:damage.region, amount:result.dealt, armour:result.armour,
            cell:cell && { hits:cell.hits, skin:cell.skin, muscle:cell.muscle, fracture:cell.fracture } });
          return result;
        } },
      });
      const [{ Physics, groups }, { CG }, { ChunkField }, { BloodField }, { ImpactEvents }, { Scene }] =
        await Promise.all(['/src/physics/Physics.ts','/src/core/contracts.ts','/src/gore/chunks.ts',
          '/src/gore/blood.ts','/src/gore/impacts.ts','/node_modules/three/build/three.module.js'].map(url=>import(url)));
      // Same ground in the two fixtures, then add measured walls and a low roof.
      const physics = ctx.physics = await Physics.create();
      const box = (p, size, kind) => physics.addStaticBox(new V(...p), new V(...size), null, kind);
      box([0,-.1,-3], [12,.1,12], 'concrete');
      if (scene === 'transit') {
        box([0,3.7,-3], [9,.1,9], 'metal');
        box([0,1.8,-8], [9,2,.1], 'concrete');
        box([4.7,1.8,-3], [.1,2,8], 'metal');
        box([-4.7,1.8,-3], [.1,2,8], 'concrete');
      }
      const { world, R } = physics;
      deck = world.createRigidBody(R.RigidBodyDesc.kinematicVelocityBased().setTranslation(3.4,.22,-2.9));
      physics.register(world.createCollider(R.ColliderDesc.cuboid(1.8,.12,1.2).setCollisionGroups(groups(CG.World,65535)),deck),'metal');
      physics.flushQueries();
      ctx.render = {scene:new Scene(),decals:{add(){},splat(){},clear(){}}};
      ctx.player.velocity = new V();
      impacts = new ImpactEvents(ctx);
      const blood = new BloodField(ctx);
      blood.addWetSpot(-1.1,0,-2.9,.74);
      ctx.gore = { wetAt:(...args)=>blood.wetAt(...args) };
      chunks = new ChunkField(ctx,blood,impacts);
      chunks.ensure();
      ctx.events.on('gore:impact', e => landings.push({kind:e.kind, wet:e.wet, strength:e.strength,
        frame:ctx.time.frame, point:e.position.toArray()}));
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
        'wet_squelch','plate_destroyed','ragdoll_joint_crack','bone_snap','wet_slap','flesh_tear',
        'limb_thud_metal','ragdoll_rustle','skull_fragments','ragdoll_bump','gib_pat','gib_flop','gib_slosh',
        'body_fall_concrete','body_fall_metal','ragdoll_armor_thud','flesh_slosh','body_drag','impact_decal_drop_large'];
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
      mixer.buildRoom(scene);
      mixer.setRoom(scene,.04);
      engine.inRun = true;
      engine.zoneTimer = Infinity;
      engine.setListener(new V(0,1.45,0), new V(0,0,-1), new V(0,1,0));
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
    let check;
    let start = Infinity, lastEnd = null, gaps = 0, repeated = 0, stampDelta = 0; const discontinuities = [];
    sink.port.onmessage = ({ data:[frame,l,r,stamp] }) => {
      if (check) {
        for (let i=0;i<l.length;i++) {
          check.peak = Math.max(check.peak, Math.abs(l[i]), Math.abs(r[i]));
          check.energy += l[i]**2 + r[i]**2;
        }
        check.blocks++;
        return;
      }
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
    let draws = 0, voiceDraws = 0;
    const { ContactAcoustics } = await import('/src/audio/contactAcoustics.ts');
    const mixes = [], mix = ContactAcoustics.prototype.mix;
    ContactAcoustics.prototype.mix = function(...args) {
      const then = performance.now();
      const b = mix.apply(this, args);
      const took = performance.now() - then;
      const {kind,...detail} = args[2];
      mixes.push({ kind, ...detail, delay: this.space.delay.slice(), gain: this.space.gain.slice(),
        t: +(ac.currentTime - start / rate).toFixed(4), ms: +took.toFixed(3) });
      return b;
    };
    const frameDraws = [];
    Math.random = () => { draws++; return rand(); };
    const starts = [], frames = [], timings = {}, steals = {};
    const begin = engine.startVoice.bind(engine);
    engine.startVoice = (...args) => {
      const prior = engine.counts.stolen;
      const initialDraws = draws;
      const v = begin(...args);
      voiceDraws += draws - initialDraws;
      const name = args[0].def.id;
      if (engine.counts.stolen > prior) steals[name] = (steals[name] ?? 0) + 1;
      if (v) starts.push({ id: args[0].def.id, t: +(ac.currentTime-start/rate).toFixed(4),
        draws:draws-initialDraws, take:args[0].lastPick, send:v.sendLevel, gain:+v.gain.toFixed(4), pos:args[1].position?.toArray(), pitch:+v.pitch.toFixed(3),
        duration:+(v.endsAt-ac.currentTime).toFixed(4) });
      return v;
    };
    const strike = (source, part = -1) => {
      const w = WEAPONS[source];
      const o = combat.strikeOptions('bullet', source);
      o.force = w.force;
      const skin = { part, point:new V(source==='smg'?.1:0,0,.1), normal:new V(0,0,1), mask:1 };
      combat.strike(actor, actor.center.clone(), new V(0,0,1), new V(0,0,-1), 2, 'chest', w.damage, o, skin);
    };
    const wallStart = performance.now();
    const mark = name => { timings[name] = +(ac.currentTime - start/rate).toFixed(4); };
    start = Math.ceil((ac.currentTime + .08) * rate / 128) * 128;
    let reduction = 0, duck = 0;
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
        impacts.frame();
        if ([12,59,106].includes(i)) {
          mark(['fresh','open','hard'][(i-12)/47]);
          actor.center.set(2.2,1.35,-2.9);
          strike('judge');
          engine.play('impact_decal_drop_large', {position:new V(2.2,.4,-2.9)});
        }
        if (i===153) {
          mark('broken');
          actor.center.set(-2.6,1.42,-2.8);
          strike('judge',2);
        }
        if (i===210) mark('burst');
        if (i>=210 && i<=271) actor.center.set(-2.65+.058*(i-210),1.2,-2.8);
        if ([210,214,219,223,228,232,237,241].includes(i)) strike('smg');
        if (i===274) { mark('dry'); chunks.spawn('bone',-2.65,1.12,-2.9,0,-6,0,.11); }
        if (i===299) { mark('wet'); chunks.spawn('meat',-1.1,1.12,-2.9,0,-6,0,.11); }
        if (i===328) {
          mark('deck');
          deck.setLinvel({x:-3.85, y:0, z:0}, true);
          chunks.spawn('bone', 1.93,1.54,-2.9,0,-8,0,.11);
          chunks.spawn('meat', 2.75,2.34,-2.9,0,-5,0,.13);
        }
        if (i===352) {
          mark('body');
          impacts.land('body',7,8.1,new V(2.25,.57,-2.85),0,1,
            {material:'armored',massScale:1.6,wet:true,dir:new V(0,1,0)});
        }
        if (i===359) deck.setLinvel({x:0,y:0,z:0},true);
        if (i===389) ctx.time.pushScale('audio-fixture',0.48,0,0);
        if (i===398) { mark('slow'); actor.center.set(2.2,1.35,-2.9); strike('judge'); }
        if (i===469) ctx.time.popScale('audio-fixture');
        if (i===484) { mark('far'); actor.center.set(2.2,1.35,-32); strike('judge'); }
        ctx.physics.step(ctx.time.dt);
        chunks.update(ctx.time.dt);
        engine.update();
      }
      frameDraws.push([draws,voiceDraws]);
      const s = engine.stats();
      reduction = Math.min(reduction, mixer.filters.gainReduction);
      duck = Math.max(duck, mixer.duckValue);
      frames.push({ t:ac.currentTime-start/rate, v:s.voices3d+s.voices2d, spatial:s.voices3d,
        stolen:s.stolen, dropped:s.dropped, load:s.loadStep, budget:s.budget });
    }
    await wait(100);
    const stats = engine.stats();
    const db = value => +(20*Math.log10(Math.max(value,1e-7))).toFixed(2);
    const measuredDraws = draws, volumeChecks = {}, costs = {};
    ContactAcoustics.prototype.mix = mix;
    engine.startVoice = begin;
    if (!live && engine.accents) {
      // Outside the take. Use the same decoded material on the real output,
      // then time small batches to get below the browser's clock resolution.
      const detail = mixes[0], at = new V(2.2,1.35,-2.9);
      // Let the far control's room return die away before testing gain.
      await wait(2800);
      for (const [key,master,sfx] of [['sfxMute',.8,0],['masterMute',0,1],['full',.8,1],['half',.8,.5]]) {
        engine.setVolumes(master,sfx,0);
        await wait(300);
        ctx.time.tick(1/60);
        check = {peak:0,energy:0,blocks:0};
        const v = begin(engine.sounds.get('hit_punch'),{position:at,variant:1,pitchJitter:0,
          volume:.1,dry:true,duration:.14,delay:.04,contact:detail}, {id:''},0);
        const raw = new Float32Array(v.source.buffer.length);
        v.source.buffer.copyFromChannel(raw,0);
        const sourceEnergy = raw.reduce((a,x)=>a+x*x,0);
        await wait(250);
        volumeChecks[key] = {peakDb:db(check.peak), energyDb:db(Math.sqrt(check.energy / (rate * .5))), blocks:check.blocks,
          gain:v.gain, sourceEnergy, sfx:mixer.sfxLevel.gain.value, master:mixer.master.gain.value, hrtf:v.hrtf};
        check = null;
      }
      // Confirm the same take plays unprocessed if a priority voice is
      // speaking, the budget is tight or the load governor has stepped down.
      const samples = engine.buffersOf('hit_punch');
      for (const mode of ['priority','pressure','load']) {
        ctx.time.tick(1/60);
        const previous = engine.governor.step;
        engine.setVoicePriority(mode === 'priority');
        if (mode === 'load') engine.governor.step = 1;
        if (mode === 'pressure') engine.active = 35;
        const v = begin(engine.sounds.get('hit_punch'),{position:at,variant:1,pitchJitter:0,
          volume:.1,dry:true,duration:.14,contact:detail}, {id:''},0);
        if (!v || v.source.buffer !== samples[1]) throw Error('Expected original take for '+mode);
        v.stop(0);
        engine.active = 0;
        engine.setVoicePriority(false);
        engine.governor.step = previous;
      }
      const slot = {}, editor = engine.accents;
      for (const [key,refresh] of [['cached',false],['probe',true]]) {
        const times = [];
        for (let batch=0;batch<32;batch++) {
          const then = performance.now();
          for (let j=0;j<16;j++) {
            const k = j%samples.length;
            if (refresh) editor.reset();
            editor.mix(slot,samples[k],detail,k,at,engine.listener,1,.14,0);
          }
          times.push((performance.now()-then)/16);
        }
        times.sort((a,b)=>a-b);
        costs[key] = { batches:32, batchSize:16, medianMs:+times[15].toFixed(4), p95Ms:+times[30].toFixed(4) };
      }
      if (draws !== measuredDraws) throw new Error('Single-take tests consumed game RNG');
    }
    if (!live) await ac.close();
    function measure(begin,end) {
      let n=0,sumL=0,sumR=0,peak=0;
      for (let i=Math.floor(begin*rate);i<Math.min(left.length, Math.floor(end*rate));i++) {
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
      for (const name of ['fresh','open','hard','slow']) {
        for (const [band,from,to] of [['attack',0,.1],['mass',.1,.21],['rest',.262,.3],['release',.325,.57],['late',.545,.7]]) {
          windows[name+'_'+band] = measure(timings[name]+from,timings[name]+to);
        }
      }
      // The launch time differs from the actual collision. Measure from
      // the real voice start after Rapier bounced each piece.
      const debris = starts.filter(s=>s.id==='ragdoll_bump'||s.id==='gib_flop');
      for (const [i,item] of debris.entries()) {
        windows['debris'+i+'_attack']=measure(item.t,item.t+.04);
        windows['debris'+i+'_tail']=measure(item.t+.04,item.t+.1);
      }
      windows.burstRelease=measure(timings.burst+.82,timings.burst+1.02);
      windows.brokenRelease=measure(timings.broken+.46,timings.broken+.76);
    }
    const pcm = new DataView(new ArrayBuffer(left.length * 4));
    for (let i=0;i<left.length;i++) {
      pcm.setInt16(i*4,Math.round(Math.max(-1,Math.min(1,left[i]))*32767),true);
      pcm.setInt16(i*4+2,Math.round(Math.max(-1,Math.min(1,right[i]))*32767),true);
    }
    let binary = '';
    const data = new Uint8Array(pcm.buffer);
    for (let i=0;i<data.length;i+=8192) binary+=String.fromCharCode(...data.subarray(i,i+8192));
    return { rate, voiceDraws, frameDraws, duck, mixes, landings, room:mixer.currentRoom, hits, edits, steals, seconds, draws:measuredDraws, gaps, repeated, discontinuities, timings, windows, entire:measure(0,seconds), starts, volumeChecks, costs,
      minBudget:Math.min(...frames.map(f=>f.budget)), worstLoad:Math.max(...frames.map(f=>f.load)), reduction,
      counts:Object.fromEntries(['played','stolen','dropped','culled','collapsed','missed','invalid','thinnedQuiet','thinnedRepeat','notRunning'].map(k=>[k,stats[k]-baseline[k]])),
      pcm:btoa(binary) };
  },{live, scene});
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
    assert.equal(r.worstLoad,0,'Need two comparable runs without a governor step');
  }
  assert.equal(before.mixes.length,0);
  assert.ok(after.mixes.length>0);
  assert.equal(before.draws,after.draws);
  assert.equal(before.voiceDraws,after.voiceDraws);
  assert.deepEqual(before.frameDraws,after.frameDraws);
  assert.ok(Math.abs(before.duck-after.duck) < 1e-6);
  assert.deepEqual(before.starts.map(s=>[s.id,s.take]),after.starts.map(s=>[s.id,s.take]));
  assert.ok(after.mixes.some(m=>m.pulse>0) && after.mixes.some(m=>m.pulse<0));
  if (live) {
    const events = r=>r.hits.map(({source,region,amount,part,blocked,bone})=>({source,region,amount,part,blocked,bone}));
    assert.deepEqual(events(before),events(after));
    const contacts = r=>r.hits.map(({opening,hard,...data})=>data);
    assert.deepEqual(contacts(before),contacts(after));
    assert.ok(before.hits.length >= 3 && after.hits.length >= 3 && after.edits.length>0);
    return { hits: [before.hits.length,after.hits.length], edits:after.edits.length, before:before.entire, after:after.entire };
  }
  assert.deepEqual(before.hits,after.hits);
  assert.deepEqual(before.landings,after.landings);
  assert.equal(before.counts.played,after.counts.played);
  assert.ok(after.mixes.some(m=>m.speed>3 && m.surface==='metal' && m.kind==='body'));
  assert.ok(after.mixes.some(m=>m.speed>3 && m.surface==='metal' && m.kind==='fragment'));
  assert.ok(after.mixes.some(m=>m.pool && m.wet && m.kind==='fragment'));
  assert.ok(after.mixes.some(m=>!m.pool && !m.wet && m.kind==='fragment'));
  assert.equal(after.mixes[0].gain[0]>0, scene==='transit');
  const {full,half,sfxMute,masterMute} = after.volumeChecks;
  assert.ok(Object.values(after.volumeChecks).every(v=>v.blocks>10));
  assert.equal(full.sourceEnergy,half.sourceEnergy);
  assert.equal(full.sfx,1);
  assert.equal(half.sfx,.5);
  assert.ok(Math.abs(full.energyDb - half.energyDb - 6.02)<.15);
  assert.ok(sfxMute.peakDb < -80 && masterMute.peakDb < -80);
  assert.ok(Math.abs(after.windows.far.rmsDb - before.windows.far.rmsDb) < .35);
  return { before:before.entire, after:after.entire, draws:before.draws };
}

// A short listen after all three runs. Pair each event old then new. Apply
// 8 ms fades at the joins only. The individual comparisons are untouched.
export function reel() {
  const segments = [
    ['transit', .08, .8], ['transit', 1.67, .8], ['scrapyard', 2.45, .9],
    ['transit', 3.39, 1.2], ['transit', 4.58, 2], ['range', 2.33, 1.8],
  ];
  let hz;
  const parts = [];
  for (const [key, begin, span] of segments) {
    const wav = readFileSync(join(out, key+'-comparison.wav'));
    const rate = wav.readUInt32LE(24);
    hz ??= rate;
    assert.equal(rate,hz);
    const half = (wav.length-44)/2;
    const length = Math.round(span*rate);
    for (const skip of [0,half]) {
      const from = 44+skip+Math.round(begin*rate)*4;
      const samples = Buffer.from(wav.subarray(from,from+length*4));
      const fade = Math.round(.008*rate);
      for (let i=0;i<fade;i++) for (const j of [i,length-1-i]) {
        for (const k of [4*j,4*j+2]) samples.writeInt16LE(Math.round(samples.readInt16LE(k)*i/fade),k);
      }
      parts.push(samples);
    }
  }
  writeFileSync(join(out,'listen.wav'),wave(hz,Buffer.concat(parts)));
}
