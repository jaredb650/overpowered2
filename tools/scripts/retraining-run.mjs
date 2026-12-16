// In-game verification for Meridian. Run with tools/shot.mjs on a private port with
// --url '/?contract=retraining&autostart=1&dev=1' --script tools/scripts/retraining-run.mjs --timeout 600.
// Use ROWS=custody,fleet to select groups. Direct entries use the index's same new-run path.
// Positioning and deliberate sabotage are scripted. The player, AI, interactions and drill checks run live.
export default async function run(page, h) {
  await page.waitForFunction(() => window.__op2?.campaign?.runner?.beat, null, { timeout: 45000 });
  const groups = (process.env.ROWS || 'movement,combat,custody,fleet,finale').split(',');
  return page.evaluate(async groups => {
    const { ctx, campaign, game } = window.__op2;
    const p = ctx.player, w = ctx.weapons, V = p.position.constructor;
    const dir = campaign.director;
    const beat = () => campaign.runner.beat?.id;
    const output = [];
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const until = async (test, seconds = 3) => {
      let remaining = seconds;
      do {
        await frame();
        if (test()) return true;
        remaining -= Math.max(.005, ctx.time.realDt);
      } while (remaining > 0);
      return false;
    };
    const sleep = t => until(() => false, t);
    const keys = (ks, on) => ks.split(' ').forEach(k => ctx.input.simulate(k, on));
    const hold = async (ks, t = .09) => { keys(ks, true); await sleep(t); keys(ks, false); await frame(); };
    const tp = (x,y,z,pitch=0,yaw=0) => { p.teleport(new V(x,y,z),yaw); p.pitch=pitch; };
    const state = () => ({
      beat:beat(), position:p.position.toArray().map(n=>+n.toFixed(1)), state:p.state, seat:p.parked, weapon:w.current,
      subject:dir.subjects.target?.uid, progress:dir.passed,
    });
    const go = async id => {
      if (beat() !== id) { campaign.training.next = id; game.newRun(); }
      await sleep(.4);
    };
    const check = async (id, seconds = 3) => {
      const ok = await until(() => beat() === id, seconds);
      output.push(ok ? id : { expected:id, ...state() });
      return ok;
    };
    const near = async () => {
      const s = dir.subjects.target;
      if (!s) throw new Error('Missing subject at ' + beat());
      tp(s.position.x,0,s.position.z+1.6,-.35);
      await sleep(.45);
    };
    const remove = e => ctx.enemies.applyDamage(e,{amount:9999,type:'bullet',point:e.center.clone(),dir:new V(0,0,-1),force:0,source:'smg',team:'player'});
    const kill = async () => {
      const e = dir.subjects.target, uid = e.uid;
      remove(e);
      await until(() => dir.subjects.target?.uid !== uid && dir.subjects.target, 2);
    };
    const witness = () => ctx.enemies.outpost.soldiers.find(s => s.e === dir.subjects.target);
    const sabotage = async (id, action) => {
      await go(id);
      const old = dir.subjects.target.uid;
      await action();
      const recovered = await until(() => beat() === id && dir.subjects.target?.uid !== old &&
        witness()?.surrendered && witness().questioned === (id === 'release'), 4);
      output.push(recovered ? 'restored ' + id : { failedRecovery:id, ...state() });
    };
    if (groups.includes('movement')) {
      const run = async z => { keys('forward',true); await until(()=>p.position.z<z,2); };
      const end = async (next,t=2) => { await check(next,t); keys('forward slide jump dash',false); await frame(); };
      await go('intake'); await run(-.5); await end('crouch');
      await go('crouch'); keys('slide',true); await sleep(.3); await run(-9); await end('vault');
      await go('vault'); await run(-15.8); await hold('jump'); await end('slide');
      await go('slide'); await run(-26); keys('slide',true); await end('mantle');
      await go('mantle'); await run(-40.1); await hold('jump'); await end('dash');
      await go('dash'); await run(-51); await hold('jump'); await sleep(.2); await hold('jump'); await sleep(.14); await hold('dash'); await end('wallrun');
      await go('wallrun'); tp(-1.85,2.8,-73,0,.35); await sleep(.25); await run(-76); await hold('jump'); await until(()=>p.wallRunning,1); p.yaw=0; await sleep(.86);
      await hold('jump'); p.yaw=-.19; await hold('dash'); await end('chimney');
      await go('chimney'); tp(0,2.8,-100); await sleep(.25); await run(-107); await hold('jump'); await until(()=>p.clinging||p.climbing,1.5); await hold('jump'); await end('slam');
      await go('slam'); await run(-117); await hold('slide'); await end('rocket');
      await go('rocket'); p.pitch=-1.54; await hold('jump fire'); keys('forward',true); await sleep(.33); await hold('jump'); await end('jet');
      await go('jet'); await run(-141); keys('jump',true); await end('hang',4);
      await go('hang'); keys('slide',true); await sleep(.25); await run(-68.25); await hold('jump'); await end('pipe',3);
      await go('pipe'); await run(-91); await hold('jump'); await end('grapple',3);
      await go('grapple'); await hold('aim',1); await check('spring');
      await go('spring'); await run(-159.75); await hold('jump'); await end('plunge');
      await go('plunge'); await run(-116.25); keys('forward',false); p.pitch=-1.45; await hold('slide'); await end('kick',5);
    }
    if (groups.includes('combat')) {
      const aim = (h=1.22) => {
        const e = dir.subjects.target.position;
        const dx=e.x-p.eye.x, dz=e.z-p.eye.z;
        p.yaw = Math.atan2(-dx,-dz); p.pitch=Math.atan2(e.y+h-p.eye.y,Math.hypot(dx,dz));
      };
      const plateTest = async (id, next) => {
        await go(id);
        for (let i = 0; i < 3 && beat() === id; i++) {
          if (dir.subjects.target) { aim(1.37); await hold('fire',.32); }
          await until(() => beat() === next, 1.7);
        }
        await check(next);
      };
      const close = async (z=-179.5) => { tp(0,0,z); await sleep(.3); };
      const events = [];
      const offHit = ctx.events.on('enemy:hit',e => events.push([beat(),e.damage.source,e.result.armour]));
      const offShot = ctx.events.on('weapon:fired',e => { if (e.weapon !== 'smg') events.push([beat(),e.weapon]); });
      await go('kick'); await close(); await hold('melee'); await check('roundhouse');
      await go('roundhouse'); await hold('left melee'); await check('sweep');
      await go('sweep'); keys('slide',true); await sleep(.4); await hold('right melee'); keys('slide',false); await check('knee');
      await go('knee'); await hold('back melee'); await check('tackle');
      await go('tackle'); keys('forward',true); await sleep(.33); keys('slide',true); await sleep(.1); await hold('melee'); await sleep(.35); keys('forward slide',false); await check('airkick');
      await go('airkick'); await close(-178.8); await hold('jump'); await hold('melee'); await check('dashkick');
      await go('dashkick'); await close(-175); await hold('forward dash melee',.3); await check('blade');
      await go('blade'); await hold('weapon5'); await sleep(.4); await hold('fire'); await check('guard');
      await go('guard'); await hold('aim',1.3); await check('parry');
      await go('parry'); await hold('aim'); await check('iaido');
      await go('iaido'); await hold('dash fire'); await check('claymore');
      await go('claymore'); await hold('weapon5'); await sleep(.45); await hold('fire',.75); await check('energy');
      await go('energy'); await close(); await hold('fire'); await check('lane');
      await go('lane'); keys('aim',true); await sleep(.42); await hold('dash',.4); keys('aim',false); await check('fire');
      await go('fire'); aim(); await hold('fire',.2); await check('reload');
      await go('reload'); await hold('reload'); await check('switch');
      await go('switch'); await hold('weapon2'); await sleep(.45); aim(); await hold('fire'); await check('armour');
      await plateTest('armour','shop');
      await go('shop'); output.push(ctx.contracts.shop.buy({kind:'mod',id:'smgAp'})); await check('ap');
      await plateTest('ap','grenade');
      await go('grenade'); await hold('grenade',.4); await check('stim',4);
      await go('stim'); await hold('stim'); await check('pickup',4);
      await go('pickup'); tp(-5,0,-214); await check('sonar');
      await go('sonar'); await hold('sonar'); await check('thermal');
      await go('thermal'); await hold('sonar',.8); await sleep(.2); await hold('sonar'); await check('blink');
      await go('blink'); await hold('sonar'); await check('focus');
      await go('focus'); await hold('sonar'); aim(); await hold('fire',.5); await check('kata');
      await go('kata'); await hold('sonar',1.8); await check('surrender',4);
      offHit(); offShot(); output.push(events);
    }
    if (groups.includes('custody')) {
      await go('surrender'); await kill(); await check('question');
      await sabotage('question', kill);
      await sabotage('question', async () => { await near(); await hold('interact',1.2); });
      await near(); await hold('interact'); await check('release');
      await sabotage('release', kill);
      await near(); await hold('interact'); await check('capture');
      await sabotage('capture', kill);
      await near(); await hold('interact',1.3); await check('execution',16);
      await go('execution'); await near(); await hold('melee',1); await check('field',8);
      await go('field');
      for (const e of [...dir.subjects.actors.values()]) if (e.alive) remove(e);
      await check('mount');
    }
    if (groups.includes('fleet')) {
      await go('mount'); tp(0,0,-314.5); await sleep(.3); await hold('interact'); await hold('fire',1);
      await check('unmount'); await hold('interact'); await check('jackal');
      await go('jackal'); tp(88,0,-21.5); await sleep(.3); await hold('interact'); await check('drive');
      await go('drive'); keys('forward',true); await check('gunner',6); keys('forward',false);
      await go('gunner'); await hold('melee'); await hold('fire',1); await check('bail');
      await go('bail'); await hold('interact'); await check('quad');
      for (const [id,action,next] of [['quad','fire','moto'], ['moto','stim','bastion'], ['bastion','stim','aegis'], ['aegis','fire','viper'],['viper','jump','rotor'],['rotor','jump','valkyrie'], ['valkyrie','fire','flight'],['flight','jump forward','egress']]) {
        await go(id);
        dir.fleet.vehicle.board(0);
        await sleep(.35);
        if (id === 'valkyrie') await hold('melee');
        keys(action,true); await check(next,5); keys(action,false);
      }
      await go('egress'); await hold('interact'); await check('warthog');
      for (const [id,next] of [['warthog','hornet'], ['hornet','raptor'], ['raptor','lancer'], ['lancer','frame']]) {
        await go(id); dir.fleet.vehicle.board(0); await sleep(.35); await hold('stim'); await check(next,4);
      }
      await go('frame'); tp(88,0,-197.8); await sleep(.4); await hold('interact'); await check('boost');
      await go('boost'); await hold('forward dash',.5); await check('stomp');
      await go('stomp'); await hold('jump',.85); await hold('slide'); await check('fists');
      await go('fists'); await hold('melee',.5); await check('arms');
      await go('arms'); await hold('fire aim',1); await check('pod');
      await go('pod'); await hold('grenade',1.2); await check('smoke',4);
      await go('smoke'); await hold('stim'); await check('park');
      await go('park'); await hold('interact'); await check('airstrike');
    }
    if (groups.includes('finale')) {
      for (const [id,key,next] of [['airstrike','streak','nuke'],['nuke','callinNuke','after']]) {
        await go(id); p.pitch=id==='airstrike'?-.04:-.2;
        await hold(key); await sleep(.5); await hold('fire'); await check(next,25);
      }
      await go('after'); await hold('forward',1.8); await sleep(4.2);
      output.push({state:game.state,record:JSON.parse(localStorage.getItem('op2.meridian.v1'))});
    }
    return output;
  }, groups);
}
