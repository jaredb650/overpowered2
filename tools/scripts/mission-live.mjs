// Plays the real Outpost mission in real Chrome, in stretches, and reads it back. MISSION_STEP picks the stretch. Bot only: what it
// proves is that every beat runs on the real map, not that any of it is any good.
//
//   MISSION_STEP=film node tools/shot.mjs --url "/?contract=campaign&autostart=1" --script tools/scripts/mission-live.mjs --out tools/out/ms.png --wait 500 --timeout 170
//   add --dpr 2 --w 1440 --h 900 for the owner's screen, and &beat=<id> for anywhere
//   the unlock and menu steps need &unlock=0, because the dev server opens Endless Humans without a win
const STEP = process.env.MISSION_STEP ?? 'film';

export default async function missionLive(page, h) {
  const log = [];
  const read = () => page.evaluate(() => window.__op2?.campaign?.runner?.describe() ?? null);
  const note = async label => {
    const d = await read();
    log.push({ label, beat: d?.beat, state: d?.state, deaths: d?.deaths, objectives: d?.objectives, tags: d?.tags });
    return d;
  };
  const until = async (test, seconds, label) => {
    for (let t = 0; t < seconds * 4; t++) {
      const d = await read();
      if (d && test(d)) return d;
      await h.sleep(250);
    }
    throw new Error(`timed out waiting for ${label}: ${JSON.stringify(await read())}`);
  };
  const press = action => page.evaluate(async a => {
    const { input } = window.__op2.ctx;
    input.simulate(a, true);
    await new Promise(r => setTimeout(r, 120));
    input.simulate(a, false);
  }, action);
  /** Moves the film on, so a stretch does not have to sit through it. */
  const seek = (index, clock) => page.evaluate(([i, c]) => {
    const film = window.__op2.campaign.host.film;
    film.index = i;
    film.clock = c;
    film.cut();
  }, [index, clock]);
  const hud = () => page.evaluate(() => ({
    radio: document.querySelector('.ms-radio.on')?.textContent ?? null,
    hint: document.querySelector('.ms-hint.on')?.textContent ?? null,
    objectives: [...document.querySelectorAll('.ms-obj')].map(e => e.textContent),
    beat: document.querySelector('.ms-beat')?.textContent ?? null,
  }));
  /** Every run rebuilds the player, so this has to go on being true. */
  const god = () => page.evaluate(() => { setInterval(() => { const p = window.__op2?.ctx?.player; if (p?.modifiers) p.modifiers.invulnerable = true; }, 100); });
  const tp = (x, y, z, yaw) => page.evaluate(([x, y, z, yaw]) => {
    const { player } = window.__op2.ctx;
    player.teleport(player.position.clone().set(x, y, z), yaw);
  }, [x, y, z, yaw]);
  const face = (x, y, z) => page.evaluate(([x, y, z]) => {
    const p = window.__op2.ctx.player;
    const dx = x - p.eye.x, dy = y - p.eye.y, dz = z - p.eye.z;
    p.yaw = Math.atan2(-dx, -dz);
    p.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  }, [x, y, z]);
  /** Every man and machine under these tags, or everything on the map with none named. */
  const kill = (...tags) => page.evaluate(names => {
    const { ctx, campaign } = window.__op2;
    const host = campaign.host;
    const point = ctx.player.position.clone();
    for (const e of [...ctx.enemies.alive]) {
      if (names.length && !names.includes(host.tagOf.get(e.uid))) continue;
      ctx.enemies.applyDamage(e, { amount: 1e6, type: 'true', point: e.center.clone(), dir: point.clone().set(0, 0, 1), force: 0, source: 'smg' });
    }
    for (const v of [...(ctx.enemies.vehicles?.live ?? [])]) if (!names.length || names.includes(v.tag)) v.take(1e6, null, 'rocket', v.position);
  }, tags);
  /** Crew get out of a dying truck after the shot that killed it, so one sweep is never enough. */
  const clear = async (beat, seconds, ...tags) => {
    for (let t = 0; t < seconds; t++) {
      const d = await read();
      if (d.beat === beat) return d;
      await kill(...tags);
      await h.sleep(1000);
    }
    throw new Error(`never reached ${beat}: ${JSON.stringify(await read())}`);
  };
  const seat = (on) => page.evaluate(on => window.__op2.ctx.input.simulate('fire', on), on);
  /** Points the door gun at the nearest man it can reach, the way a player would sweep it. */
  const aimGun = () => page.evaluate(() => {
    const { ctx } = window.__op2;
    const rig = ctx.progression.callInsManager.seats;
    const s = rig.seat;
    if (!s || s.guide) return null;
    const eye = s.view.position;
    let best = null;
    let near = 400;
    for (const e of ctx.enemies.alive) {
      const d = e.center.distanceTo(eye);
      if (d < near) { near = d; best = e; }
    }
    if (best) {
      const dx = best.center.x - eye.x, dy = best.center.y - eye.y, dz = best.center.z - eye.z;
      // Feed the new point to the stabilizer too. Otherwise it corrects
      // most of the test input back to the previous ground point every frame.
      s.point.copy(best.center);
      s.yaw = Math.atan2(-dx, -dz);
      s.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    }
    return { men: ctx.enemies.alive.length, range: Math.round(near), belt: s.left };
  });
  /** Clicks down the menu tree, as in menuPath('Singleplayer', 'Campaign'). */
  const menuPath = async (...labels) => {
    for (const label of labels) {
      await page.locator('.scr-menu .mm-list .mi').filter({ has: page.getByText(label, { exact: true }) }).click();
      await h.sleep(300);
    }
  };
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  // A low-priority browser on a busy machine can miss a screenshot. That is not the mission failing, so the run goes on without it.
  const shot = h.shot;
  h.shot = name => Promise.race([shot(name), h.sleep(9000)]).catch(() => log.push({ noShot: name }));
  const steps = {
    /** The whole ride with a real gun, the crash, the climb out, and the gate in the face. */
    async ride() {
      await until(d => d.beat === 'insertion', 60, 'insertion');
      await h.sleep(4000);
      await seat(true);
      const shots = [6, 15, 25, 36, 48, 54];
      const start = Date.now();
      let next = 0;
      for (;;) {
        const d = await read();
        if (d.beat !== 'insertion') break;
        const a = await aimGun();
        const t = (Date.now() - start) / 1000;
        if (next < shots.length && t >= shots[next]) {
          await h.shot(`ride-${shots[next]}`);
          log.push({ t: Math.round(t), a, hud: await hud(), tags: d.tags });
          next++;
        }
        if (t > 175) throw new Error('ride never ended');
        await h.sleep(110);
      }
      await seat(false);
      log.push({ rideSeconds: Math.round((Date.now() - start) / 1000) + 4 });
      await h.sleep(300);
      await h.shot('crash-0');
      await h.sleep(2600);
      await h.shot('crash-1');
      log.push({ hud: await hud(), at: await page.evaluate(() => window.__op2.ctx.player.position.toArray().map(Math.round)) });
      await note('landed');
    },
    /** From the pit to the gate. */
    async lockout() {
      await until(d => d.beat === 'lockout', 60, 'lockout');
      await h.sleep(3500);
      await h.shot('lock-0');
      log.push({ hud: await hud() });
      await tp(-20, 0, 66, 0);
      await h.sleep(2500);
      await kill('lz.rim');
      await tp(0, 0, 40, 0);
      await face(0, 3, 12);
      await h.sleep(400);
      await h.shot('lock-1');
      await tp(0, 0, 30, 0);
      await until(d => d.beat === 'softskins', 30, 'gate shut');
      await h.shot('lock-2');
      await note('gate shut');
      log.push({ hud: await hud() });
    },
    /** Both waves of trucks, and the breath after them. */
    async soft() {
      await until(d => d.beat === 'softskins', 60, 'softskins');
      await tp(14, 0, 40, 0);
      await face(50, 1.5, 34);
      // The first truck waits for "Send the trucks", about 8 s, and is then on the road for about 9.
      await h.sleep(17000);
      await h.shot('soft-0');
      log.push({ hud: await hud(), v: await page.evaluate(() => window.__op2.ctx.enemies.vehicles.describe()) });
      await tp(24, 0, 25.5, 0);
      await h.sleep(500);
      await h.shot('soft-1');
      await note('at the guardhouse');
      await until(d => d.tags['soft.first']?.endsWith('/8') && !d.tags['soft.first'].startsWith('0'), 25, 'crew booked');
      await h.sleep(8000);
      // Destroyed transports can still unload their crew over the next few frames.
      for (let n = 0; n < 16 && !(await read()).tags['soft.truck3']; n++) {
        await kill('soft.first', 'soft.truck1', 'soft.truck2', 'lz.rim');
        await h.sleep(750);
      }
      await until(d => d.tags['soft.truck3'], 4, 'west road');
      await h.shot('soft-2');
      await h.sleep(14000);
      await note('second wave');
      await h.shot('soft-3');
      await clear('breather', 30, 'soft.first', 'soft.second', 'soft.truck1', 'soft.truck2', 'soft.truck3', 'soft.truck4', 'lz.rim');
      await h.sleep(1500);
      await h.shot('soft-4');
      log.push({ hud: await hud() });
    },
    async heavy() {
      await until(d => d.beat === 'heavy', 40, 'heavy');
      await tp(10, 0, 50, 0);
      await face(50, 1.5, 34);
      await h.sleep(9000);
      await h.shot('heavy-0');
      log.push({ hud: await hud() });
      await until(d => d.objectives.some(o => o.includes('wreck')), 30, 'told of the wreck');
      await h.shot('heavy-1');
      log.push({ hud: await hud() });
      await tp(70, 0, 76, Math.PI / 2);
      await until(d => d.beat === 'wreck', 10, 'wreck');
      await h.sleep(1500);
      await h.shot('wreck-0');
      log.push({ hud: await hud() });
      await tp(84, 4.3, 83, Math.PI);
      await h.sleep(1500);
      await h.shot('wreck-1');
      await until(d => d.beat === 'turn', 12, 'turn');
      await h.sleep(1500);
      await h.shot('turn-0');
      log.push({ hud: await hud(), owned: await page.evaluate(() => [...window.__op2.ctx.weapons.owned]) });
    },
    async turn() {
      await until(d => d.beat === 'turn', 40, 'turn');
      await h.sleep(4000);
      await kill('heavy.tank1');
      await h.sleep(9000);
      await note('one tank down');
      await h.shot('turn-1');
      await kill('heavy.tank2');
      await h.sleep(3000);
      const air = await page.evaluate(() => window.__op2.ctx.enemies.vehicles.describe().live.find(v => v.kind === 'chopper'));
      if (air) { await face(air.x, air.y, air.z); await h.sleep(300); await h.shot('turn-2'); }
      await kill('turn.chopper');
      await until(d => d.tags['turn.bulwark'], 20, 'Bulwark ordered');
      await tp(4, 0, 34, 0);
      await face(0, 2, 12);
      await h.sleep(16000);
      await h.shot('turn-3');
      await note('Bulwark in');
      await kill('turn.bulwark');
      await until(d => d.beat === 'breach', 15, 'breach');
      await h.sleep(1000);
      await h.shot('breach-0');
      log.push({ hud: await hud() });
    },
    /** The Gate Yard: the men wait, the door drops, a miss brings it up to a crawl again and again. */
    async breach() {
      await until(d => d.beat === 'breach', 40, 'breach');
      await h.sleep(1500);
      // Read before the teleport: the whole yard is past the trigger line, and on a slow frame the door has gone by the first read.
      await until(d => d.doors.blastDoor === 1, 3, 'door open');
      await tp(0, 0, 4, 0);
      await h.sleep(1200);
      await tp(0, 0, 2, 0);
      await h.sleep(800);
      await h.shot('breach-1');
      await until(d => d.doors.blastDoor === 0, 8, 'door shutting');
      log.push({ hud: await hud() });
      await kill('breach.west', 'breach.east');
      await until(d => d.doors.blastDoor === 0.4, 14, 'door up, once');
      await h.sleep(1400);
      await h.shot('breach-2');
      await until(d => d.doors.blastDoor === 0, 8, 'door down');
      await until(d => d.doors.blastDoor === 0.4, 16, 'door up, twice');
      log.push({ twice: true });
      await tp(0, 0, -18, Math.PI);
      await until(d => d.beat === 'barracks', 8, 'barracks');
    },
    async barracks() {
      await until(d => d.beat === 'barracks', 40, 'barracks');
      await h.sleep(2500);
      await h.shot('bar-0');
      log.push({ hud: await hud() });
      await until(d => d.doors.sallyWest === 1, 40, 'the door west');
      await h.sleep(2500);
      await tp(-12, 0, -17.5, Math.PI / 2);
      await h.sleep(1800);
      await h.shot('bar-1');
      log.push({ hud: await hud() });
      await h.sleep(7000);
      await h.shot('bar-2');
      await note('in the corridor');
      await tp(-28, 0, -30, 0);
      await h.sleep(3000);
      await h.shot('bar-3');
      await tp(-30, 0, -42.5, Math.PI / 2);
      await clear('coolant', 25, 'bar.pin', 'bar.flank', 'bar.bunks');
      log.push({ hud: await hud() });
    },
    async coolant() {
      await until(d => d.beat === 'coolant', 40, 'coolant');
      await tp(-34, 0, -48, 0);
      await h.sleep(1500);
      await h.shot('cool-0');
      await h.sleep(9000);
      await h.shot('cool-1');
      log.push({ hud: await hud() });
      await tp(-34, 0, -72, Math.PI);
      await until(d => d.beat === 'gallery', 6, 'gallery');
    },
    async gallery() {
      await until(d => d.beat === 'gallery', 40, 'gallery');
      await tp(-20, -5, -74.5, -Math.PI / 2);
      await h.sleep(1500);
      await h.shot('gal-0');
      await h.sleep(9000);
      await h.shot('gal-1');
      log.push({ hud: await hud() });
      await tp(18, -5, -74.5, -Math.PI / 2);
      await until(d => d.beat === 'mess', 6, 'mess');
    },
    async mess() {
      await until(d => d.beat === 'mess', 40, 'mess');
      await h.sleep(4500);
      await note('waiting');
      const quiet = () => page.evaluate(() => {
        const o = window.__op2.ctx.enemies.outpost;
        return { silent: o.soldiers.filter(s => s.silent).length, men: o.soldiers.length };
      });
      await tp(46, 0, -74, Math.PI);
      await h.sleep(1000);
      await h.shot('mess-0');
      await tp(34, 0, -67, Math.PI);
      await h.sleep(2500);
      await h.shot('mess-1');
      log.push({ hud: await hud(), holding: await quiet() });
      await page.waitForFunction(() => document.querySelector('.ms-radio.on')?.textContent.includes('Now.'), null, { timeout: 16000 });
      log.push({ word: await quiet() });
      await h.sleep(1200);
      await h.shot('mess-2');
      log.push({ hud: await hud(), after: await quiet() });
      await clear('armoury', 25, 'mess.floor', 'mess.west', 'mess.east');
    },
    async armoury() {
      await until(d => d.beat === 'armoury', 40, 'armoury');
      await tp(40, 0, -37, -Math.PI / 2);
      await h.sleep(1500);
      await h.shot('arm-0');
      log.push({ hud: await hud() });
      await tp(44, 0, -37, Math.PI);
      await until(d => d.beat === 'plates', 40, 'plates');
      await h.sleep(800);
      await h.shot('arm-1');
      log.push({ hud: await hud(), owned: await page.evaluate(() => [...window.__op2.ctx.weapons.owned]) });
    },
    /** A real rocket on the floor by the line, and a real one on a plated chest, so the lesson is measured and not read off a table. */
    async plates() {
      await until(d => d.beat === 'plates', 40, 'plates');
      await tp(44, 0, -24, Math.PI / 2);
      await until(d => d.tags['plate.back'] && d.tags['plate.back'] !== '4/4' || d.tags['plate.back'] === '4/4', 10, 'second platoon');
      await h.sleep(7000);
      const men = () => page.evaluate(() => {
        const { ctx, campaign } = window.__op2;
        return ctx.enemies.alive.map(e => ({ tag: campaign.host.tagOf.get(e.uid), id: e.id, armor: Math.round(e.armor), plates: e.plates.length, hp: Math.round(e.health), max: Math.round(e.maxHealth), at: e.position.toArray().map(Math.round) }));
      });
      const before = await men();
      log.push({ before });
      await h.shot('plate-0');
      const front = before.find(m => m.tag === 'plate.front');
      if (front) {
        await page.evaluate(() => { window.__op2.ctx.weapons.switchTo('rocket'); });
        await h.sleep(600);
        await face(front.at[0], 0, front.at[2] + 2.5);
        await seat(true);
        await h.sleep(120);
        await seat(false);
        await h.sleep(2200);
        log.push({ afterFloorShot: await men() });
        await h.shot('plate-1');
      }
      await clear('stack', 30, 'plate.front', 'plate.back', 'plate.round');
    },
    async stack() {
      await until(d => d.beat === 'stack', 40, 'stack');
      await h.sleep(2500);
      await h.shot('stack-0');
      log.push({ hud: await hud() });
      await tp(-2, 5, -30, 0);
      await h.sleep(5000);
      await h.shot('stack-1');
      await note('landing');
      await kill('stack.base', 'stack.lower');
      await h.sleep(2500);
      await kill('stack.base', 'stack.lower', 'stack.upper');
      await tp(0, 10, -60, 0);
      await until(d => d.beat === 'commander', 6, 'top');
    },
    /** Into the War Room, a chunk off his health, up to the roof after him, and the shells that come down there. */
    async boss() {
      await until(d => d.beat === 'commander', 40, 'commander');
      await tp(0, 10, -63, 0);
      await h.sleep(3000);
      await h.shot('boss-0');
      const at = () => page.evaluate(() => {
        const b = window.__op2.campaign.director.commanderBoss;
        const fill = document.querySelector('.op-boss .fc-fill');
        return { at: b.position.toArray().map(Math.round), ...b.hudState, bar: fill?.getBoundingClientRect().width };
      });
      log.push({ boss: await at(), hud: await hud() });
      await until(d => d.doors.warRoomStairs === 1, 22, 'he runs');
      await h.shot('boss-1');
      await tp(-13.7, 14, -65, -1.38);
      await until(d => d.beat === 'rooftop', 15, 'roof checkpoint');
      await h.sleep(2500);
      await h.shot('boss-2');
      log.push({ boss: await at(), hud: await hud() });
      await page.waitForFunction(() => window.__op2.campaign.director.commanderBoss.hudState.mortarActive, null, { timeout: 24000 });
      await h.sleep(900);
      await h.shot('boss-3');
      const damageTo = fraction => page.evaluate(async stop => {
        const boss = window.__op2.campaign.director.commanderBoss;
        const zone = boss.zones.find(z => z.id === 'reactor');
        for (let i = 0; i < 60 && boss.health > boss.maxHealth * stop; i++) {
          boss.direct(zone.collider, zone.center, 900, 'rocket', 'autocannon');
          await new Promise(r => setTimeout(r, 100));
        }
      }, fraction);
      for (const threshold of [0.62, 0.31, 0]) {
        await damageTo(threshold);
        await h.sleep(threshold ? 2400 : 600);
        log.push({ boss: await at(), hud: await hud() });
        await h.shot('boss-hp-' + Math.round(threshold * 100));
      }
      await page.waitForFunction(() => window.__op2.campaign.runner.heardSignal('op:landed'));
      await h.shot('boss-cower');
      await kill('commander');
      await until(d => d.beat === 'ending', 12, 'ending');
    },
    /** His last words, the receipt, the film, the screen with the bill on it, and back round to the top. */
    async ending() {
      await until(d => d.beat === 'ending', 40, 'ending');
      await h.sleep(2000);
      await h.shot('end-0');
      log.push({ hud: await hud(), box: await page.evaluate(() => document.querySelector('.cmd-box.on:not(.ms-radio)')?.textContent ?? null) });
      await page.waitForFunction(() => window.__op2.campaign.host.film.playing, null, { timeout: 43000 });
      await h.sleep(5000);
      await h.shot('end-1');
      log.push({ hud: await hud() });
      // Seeking the camera leaves the radio on its first line. Let the film and the final reply finish together.
      await page.waitForFunction(() => window.__op2.campaign.result !== null, null, { timeout: 55000 });
      await page.waitForFunction(() => document.querySelector('.scr-complete')?.style.display === '', null, { timeout: 20000 });
      await h.sleep(1600);
      await h.shot('end-2');
      log.push({ result: await page.evaluate(() => window.__op2.campaign.result), screen: await page.evaluate(() => document.querySelector('.scr-complete')?.innerText.replace(/\n\d(?=\n)/g, '')) });
      await page.locator('.scr-complete').getByText('Play again', { exact: true }).click();
      // Play again honours the same development checkpoint as the first run.
      const opening = new URL(page.url()).searchParams.get('beat') ?? 'briefing';
      await until(d => d.state === 'running' && d.beat === opening, 8, 'the top');
      await h.sleep(800);
      log.push({ again: await read(), curtain: await page.evaluate(() => getComputedStyle(document.querySelector('.ms-curtain')).opacity) });
      await h.shot('end-3');
    },
    /** A line with a take: the box waits for the clip, stops with a pause, and the next line follows it. A real recording is not needed for that. */
    async voice() {
      await until(d => d.beat === 'briefing', 60, 'briefing');
      await page.mouse.click(640, 400);
      const seconds = 3, rate = 8000, n = seconds * rate;
      const wav = Buffer.alloc(44 + n, 128);
      wav.write('RIFF', 0); wav.writeUInt32LE(36 + n, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
      wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36); wav.writeUInt32LE(n, 40);
      await page.route('**/audio/voice/*.mp3', r => r.fulfill({ contentType: 'audio/wav', body: wav }));
      const probe = () => page.evaluate(() => {
        const { ui } = window.__op2.campaign;
        return { speaking: ui.voice.speaking, audioPaused: ui.voice.current?.audio.paused ?? null, waiting: ui.talking, doneYet: window.__said === true, box: document.querySelector('.ms-radio.on')?.textContent ?? null };
      });
      log.push({ media: await page.evaluate(() => new Promise(done => {
        const a = new Audio('audio/voice/mission.test.mp3');
        a.addEventListener('error', () => done(`error ${a.error?.code} ${a.error?.message}`), { once: true });
        a.play().then(() => done(`playing ${a.duration}`), e => done(`refused ${e.name}`));
      })) });
      await page.evaluate(() => {
        const { ui } = window.__op2.campaign;
        ui.voice.known = new Set(['mission.test']);
        ui.speak({ id: 'mission.test', speaker: 'council', emotion: 'deadpan', text: 'Short.' }, () => { window.__said = true; });
      });
      await h.sleep(2600);
      log.push({ past2sOfText: await probe() });
      await press('pause');
      await h.sleep(400);
      log.push({ paused: await probe() });
      await page.locator('.scr-pause button.mi').filter({ hasText: 'Resume' }).first().click();
      await page.waitForFunction(() => window.__op2.game.state === 'playing', null, { timeout: 6000 });
      await h.sleep(3200);
      log.push({ after: await probe() });
    },
    /** Pause in the film and in the seat, Restart from checkpoint out of both, with real clicks on the real buttons. */
    async pause() {
      const button = text => page.locator('.scr-pause button.mi').filter({ hasText: text }).first();
      const state = () => page.evaluate(() => ({
        game: window.__op2.game.state, film: window.__op2.campaign.host.film.total, playing: window.__op2.campaign.host.film.playing,
        seat: window.__op2.ctx.progression.callInsManager.seats?.occupied ?? null, parked: window.__op2.ctx.player.parked, beat: window.__op2.campaign.runner.beat?.id, deaths: window.__op2.campaign.runner.deaths,
      }));
      const hit = async () => {
        await press('pause');
        await page.waitForFunction(() => window.__op2.game.state === 'paused', null, { timeout: 5000 });
      };
      await until(d => d.beat === 'briefing', 60, 'briefing');
      await h.sleep(3000);
      await hit();
      const a = await state();
      await h.sleep(1500);
      await h.shot('pause-film');
      const b = await state();
      log.push({ paused: a, later: b, frozen: a.film === b.film });
      await button('Resume').click();
      await page.waitForFunction(() => window.__op2.game.state === 'playing', null, { timeout: 6000 });
      await h.sleep(1500);
      log.push({ resumed: await state() });
      await hit();
      await button('Restart from checkpoint').click();
      await page.waitForFunction(() => window.__op2.game.state === 'playing', null, { timeout: 6000 });
      await h.sleep(800);
      log.push({ restartedFilm: await state(), hud: await hud() });
      await h.shot('pause-restart');
      await press('interact');
      await until(d => d.beat === 'insertion', 10, 'insertion');
      await h.sleep(6000);
      await hit();
      await h.shot('pause-seat');
      log.push({ inSeat: await state() });
      await button('Restart from checkpoint').click();
      await page.waitForFunction(() => window.__op2.game.state === 'playing', null, { timeout: 6000 });
      await h.sleep(5000);
      log.push({ restartedSeat: await state(), desc: await read() });
    },
    /** A clean profile: Endless is shut, the win opens it and says so, the menu remembers, and it plays. */
    async unlock() {
      await until(d => d.beat === 'briefing', 60, 'briefing');
      const stored = () => page.evaluate(() => localStorage.getItem('op2_campaign_beaten'));
      log.push({ before: await stored() });
      await page.evaluate(() => {
        window.__op2.campaign.host.film.reset();
        window.__op2.campaign.runner.start('ending');
      });
      await page.waitForFunction(() => window.__op2.campaign.host.film.playing, null, { timeout: 43000 });
      await seek(3, 10);
      await page.waitForFunction(() => document.querySelector('.scr-complete')?.style.display === '', null, { timeout: 30000 });
      await h.sleep(2500);
      await h.shot('unlock-0');
      log.push({ after: await stored(), result: await page.evaluate(() => window.__op2.campaign.result), screen: await page.evaluate(() => document.querySelector('.scr-complete').innerText) });
      await page.locator('.scr-complete').getByText('Menu', { exact: true }).click();
      await h.sleep(1200);
      await h.shot('unlock-1');
      await menuPath('Singleplayer', 'Campaign');
      log.push({ campaign: await page.evaluate(() => [...document.querySelectorAll('.scr-menu .mm-list .mi')].map(t => `${t.textContent}${t.classList.contains('off') ? ' [locked]' : ''}`)) });
      await menuPath('Back', 'Survival');
      log.push({ killHouse: await page.evaluate(() => [...document.querySelectorAll('.scr-menu .mm-list .mi')].map(t => `${t.textContent}${t.classList.contains('off') ? ' [locked]' : ''}`)) });
      await h.shot('unlock-2');
      await menuPath('Kill House', 'Deploy');
      await page.waitForURL(/contract=outpost/, { timeout: 15000 });
      await page.waitForFunction(() => document.querySelector('.sp-go')?.textContent.includes('Endless') && document.querySelector('.scr-splash')?.style.display === '', null, { timeout: 60000 });
      await h.shot('unlock-3');
      await page.mouse.click(600, 400);
      await page.waitForFunction(() => window.__op2?.game?.state === 'playing', null, { timeout: 8000 });
      await h.sleep(1500);
      log.push({ endless: await page.evaluate(() => ({ url: location.search, mission: !!window.__op2.campaign, waves: window.__op2.ctx.waves.constructor.name, men: window.__op2.ctx.enemies.alive.length })) });
    },
    /** What someone new sees: the swarm page's menu, the lock, and the walk from Play into the briefing. */
    async menu() {
      await page.waitForFunction(() => document.querySelector('.scr-splash')?.style.display === '', null, { timeout: 60000 });
      await page.mouse.click(600, 400);
      await page.waitForFunction(() => document.querySelector('.scr-menu')?.style.display === '', null, { timeout: 8000 });
      await h.sleep(800);
      await h.shot('menu-0');
      await menuPath('Singleplayer', 'Survival');
      log.push({ killHouse: await page.evaluate(() => [...document.querySelectorAll('.scr-menu .mm-list .mi')].map(t => `${t.textContent}${t.classList.contains('off') ? ' [locked]' : ''}`)) });
      await h.shot('menu-1');
      await menuPath('Kill House');
      await h.sleep(600);
      log.push({ stayed: await page.evaluate(() => location.search) });
      await page.keyboard.press('Escape');
      await menuPath('Campaign');
      log.push({ campaign: await page.evaluate(() => [...document.querySelectorAll('.scr-menu .mm-list .mi')].map(t => `${t.textContent}${t.classList.contains('off') ? ' [locked]' : ''}`)) });
      await menuPath('1 The Outpost', 'Deploy');
      await page.waitForURL(/contract=campaign/, { timeout: 15000 });
      await page.waitForFunction(() => document.querySelector('.sp-go')?.textContent.includes('The Outpost') && document.querySelector('.scr-splash')?.style.display === '', null, { timeout: 90000 });
      await h.shot('menu-2');
      await page.mouse.click(600, 400);
      await until(d => d.beat === 'briefing', 10, 'briefing');
      await h.sleep(2500);
      await h.shot('menu-3');
      log.push({ hud: await hud(), url: await page.evaluate(() => location.search) });
    },
    async film() {
      await until(d => d.beat === 'briefing', 60, 'briefing');
      await h.sleep(700);
      await h.shot('film-0');
      for (const [i, c, name] of [[0, 5, 'film-1'], [1, 6, 'film-2'], [2, 4, 'film-3'], [3, 8, 'film-4'], [4, 7, 'film-5'], [5, 4, 'film-6']]) {
        await seek(i, c);
        await h.sleep(500);
        await h.shot(name);
        log.push({ name, hud: await hud() });
      }
      await press('interact');
      await until(d => d.beat === 'insertion', 8, 'insertion');
      await h.sleep(400);
      await h.shot('film-after');
      await h.sleep(5000);
      await h.shot('ride-0');
      await note('in the seat');
    },
  };
  await god();
  // What was seen before a failure is the point of a run, so it comes back with the failure.
  try {
    for (const step of STEP.split(',')) await steps[step]();
  } catch (e) {
    errors.push(String(e));
  }
  return { step: STEP, log, errors };
}
