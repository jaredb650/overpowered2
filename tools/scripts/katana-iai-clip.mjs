// Browser proof & review clip script for Katana Iaido (branch katana-iai) on the Test Range.
//
// Scenes (IAI_CLIP env var):
//   sheath        Equip katana -> sheathed at hip -> LMB in-place draw slash (clean) -> auto-sheath with katana_sheath
//   bloody        Equip katana -> LMB draw slash cuts Trooper (blade bloody) -> stays out past auto-sheath -> R blood flick + sheath
//   dashslash     Equip katana -> Shift+LMB Dash Slash past 3 Troopers -> turn back -> 0.3 s hold -> synchronized split -> bloody drawn blade
//   instinct      Drawn katana -> hold RMB (guard + Instinct: dim, 3D glowing brain & pulsing heart, 2D skulls, bottom-center [LMB] EXECUTE)
//                 -> LMB homing lunge shoves bystander aside (zero damage) -> short katana execution -> RMB held chains immediately into next
//   instinctShot  Same Instinct setup, holds RMB and pauses on the golden frame for tools/shot.mjs (instinct.png)
//
// Usage (clip.mjs, always with --no-click so the katana stays sheathed before recording):
//   IAI_CLIP=sheath node /home/jared/jared/overpowered2/tools/clip.mjs --port 5310 --no-click \
//     --url "/?map=range&dev=1" --script tools/scripts/katana-iai-clip.mjs --seconds 4.2 \
//     --w 1440 --h 900 --dpr 2 --out tools/out/review/katana-iai/sheath.mp4
//
// Usage (shot.mjs for instinct.png):
//   IAI_CLIP=instinctShot node tools/shot.mjs --port 5310 --url "/?map=range&dev=1" \
//     --script tools/scripts/katana-iai-clip.mjs --w 1440 --h 900 --dpr 2 \
//     --out tools/out/review/katana-iai/instinct.png

const SCENE = process.env.IAI_CLIP ?? 'sheath';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function waitPlaying(page, h) {
  const wait = h?.sleep ? (ms) => h.sleep(ms) : sleep;
  for (let i = 0; i < 240; i++) {
    const ok = await page.evaluate(() => {
      const g = window.__op2?.game;
      if (g?.state === 'paused') g.setState('playing');
      return g?.state === 'playing' && !!window.__op2?.ctx?.weapons;
    }).catch(() => false);
    if (ok) break;
    await wait(250);
  }
  // Unlock WebAudio on SMG BEFORE switching to katana (so katana switch stays cleanly sheathed).
  await page.mouse.click(400, 500);
  await wait(250);
}

export default async function setup(page, h) {
  const wait = h?.sleep ? (ms) => h.sleep(ms) : sleep;
  await waitPlaying(page, h);

  const info = await page.evaluate(scene => {
    const { ctx } = window.__op2;
    // Keep SFX loud, mute music & commander chatter for crisp proof clips.
    ctx.audio.setVolumes(0.85, 1, 0);
    if (window.__lab) {
      Object.assign(window.__lab.settings, { ai: 'off', overlay: false });
      window.__lab.changed();
    }

    const P = ctx.player;
    const V = P.eye.constructor;
    P.modifiers.invulnerable = true;
    P.velocity.set(0, 0, 0);
    P.teleport(new V(0, 0.1, 4), 0);
    P.yaw = 0;
    P.pitch = -0.04;

    // Clear any existing enemies / waves so the Test Range floor is spotless.
    ctx.waves?.reset?.();
    for (const e of [...ctx.enemies.alive]) ctx.enemies.despawn?.(e);

    const w = ctx.weapons;
    w.give('sword');
    // Ensure plain steel katana (not energy blade) so sheath & blood flick are visible.
    if (w.fitted.has('swordEnergy')) w.fitMod('swordEnergy', false);
    w.switchTo('sword');
    if (w.katanaSheath) {
      w.katanaSheath.bloody = false;
      ctx.viewmodel.clearWeaponBlood?.('sword');
    }

    const spawnDummy = (pos) => {
      if (window.__lab?.spawner) return window.__lab.spawner.place('trooper', pos, 'off');
      const e = ctx.enemies.spawn('trooper', pos);
      if (!e) return null;
      e.yaw = Math.atan2(P.position.x - pos.x, P.position.z - pos.z);
      e.attacks = [];
      e.barkAt = Infinity;
      e.mode = 'hold';
      e.face = 'lock';
      e.dummy = true;
      return e;
    };

    const o = ctx.enemies.outpost;
    window.__iai = { scene, events: [], bystander: null, targets: [] };

    for (const ev of ['execution:start', 'execution:kill', 'execution:end', 'enemy:killed']) {
      ctx.events.on(ev, e => {
        window.__iai.events.push({
          ev,
          t: +ctx.time.elapsed.toFixed(3),
          kind: e?.kind ?? e?.damage?.source ?? null,
        });
      });
    }

    if (scene === 'sheath') {
      // Shorten clean auto-sheath to 1.4 s for a crisp 4.2 s clip.
      window.__op2.katanaIai.setAutoSheathSeconds(1.4);
      // Place a Trooper off to the side so the arena has visual reference, keeping the draw slash clean.
      spawnDummy(new V(4.2, 0, -3.5));
    } else if (scene === 'bloody') {
      // Shorten auto-sheath to 0.7 s to prove a BLOODY blade never auto-sheathes.
      window.__op2.katanaIai.setAutoSheathSeconds(0.7);
      const t = spawnDummy(new V(0, 0, 2.2));
      if (t) window.__iai.targets.push(t);
    } else if (scene === 'dashslash') {
      window.__op2.katanaIai.setAutoSheathSeconds(30);
      // Line of 3 Troopers within 1.2 m of the 6.5 m dash path along -Z (from z = 4 toward z = -2.5).
      const coords = [
        [-0.35, 1.9],
        [0.35, 0.3],
        [-0.3, -1.2],
      ];
      for (const [x, z] of coords) {
        const t = spawnDummy(new V(x, 0, z));
        if (t) window.__iai.targets.push(t);
      }
      P.pitch = -0.02;
    } else if (scene === 'instinct' || scene === 'instinctShot') {
      window.__op2.katanaIai.setAutoSheathSeconds(30);
      // Start with katana already drawn so holding RMB activates guard + Instinct cleanly.
      if (w.katanaSheath) w.katanaSheath.state = 'drawn';
      P.teleport(new V(0, 0.1, 6.5), 0);
      P.yaw = 0;
      P.pitch = -0.08;

      // Healthy non-executable bystander standing between the player and the primary target (for lateral shove proof).
      const bys = spawnDummy(new V(-0.35, 0, 3.6));
      if (bys) {
        bys.dummy = false;
        bys.attacks = [];
        bys.behaviours = [];
        bys.mode = 'hold';
        const bs = o?.soldierOf(bys);
        if (bs) {
          bs.weapon = 'none';
          bs.sidearmLeft = false;
        }
        window.__iai.bystander = { e: bys, hp0: bys.health, x0: bys.position.x, z0: bys.position.z };
      }

      // Primary executable target at ~6.0 m straight ahead (mortally wounded standing so head/heart read clearly!).
      const t1 = spawnDummy(new V(0.05, 0, 0.5));
      // Secondary executable target 2.6 m to the right (inside 12 m -> triggers SHORT scene rule + chain target!).
      const t2 = spawnDummy(new V(2.4, 0, 0.8));
      // Third executable target 2.8 m to the left (surrendered/kneeling so both standing & kneeling vitals show!).
      const t3 = spawnDummy(new V(-2.4, 0, 1.0));

      const makeExec = (e, mode) => {
        if (!e || !o) return;
        e.dummy = false;
        e.attacks = [];
        e.behaviours = [];
        const s = o.soldierOf(e);
        if (!s) return;
        if (mode === 'surrender') {
          s.squad?.leave(s);
          s.fate = 'surrender';
          o.onSurrender(s);
        } else {
          s.mortal = true;
          s.weapon = 'none';
          s.sidearmLeft = false;
          e.health = Math.min(e.health, 20);
        }
        window.__iai.targets.push(e);
      };
      makeExec(t1, 'mortal');
      makeExec(t2, 'mortal');
      makeExec(t3, 'surrender');
    }

    return {
      scene,
      current: w.current,
      hasOutpost: !!o,
      sheath: w.katanaSheath?.state ?? null,
      targets: window.__iai.targets.length,
    };
  }, SCENE);

  // Let switch raise / surrender kneel settle cleanly.
  await wait(SCENE === 'instinct' || SCENE === 'instinctShot' ? 850 : 350);

  if (SCENE === 'instinctShot') {
    // Hold RMB and aim directly at primary target so instinct.png shows guard + dim + 3D brain/heart + 2D skulls + [LMB] EXECUTE.
    await page.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.viewmodel.clearWeaponBlood?.('sword');
      const t1 = window.__iai.targets[0];
      if (t1) {
        const d = t1.center.clone().sub(ctx.player.eye);
        ctx.player.yaw = Math.atan2(-d.x, -d.z);
        ctx.player.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      }
      ctx.input.simulate('aim', true);
    });
    await wait(550);
    const snap = await page.evaluate(() => ({
      sheath: window.__op2.ctx.weapons.katanaSheath?.state ?? null,
      instinct: {
        active: window.__op2.ctx.weapons.instinctExec?.active ?? false,
        hasTarget: window.__op2.ctx.weapons.instinctExec?.hasTarget ?? false,
      },
      promptText: document.querySelector('#instinct-prompt')?.textContent?.trim() ?? null,
      promptHidden: document.querySelector('#instinct-prompt')?.classList.contains('hidden') ?? null,
      visibleSkulls: [...document.querySelectorAll('.instinct-skull')].filter(el => el.style.display !== 'none').length,
    }));
    return { ...info, snap };
  }

  return info;
}

export async function during(page) {
  if (SCENE === 'instinctShot') return { skipped: true };
  return page.evaluate(scene => new Promise(done => {
    const { ctx } = window.__op2;
    const input = ctx.input;
    const P = ctx.player;
    const w = ctx.weapons;
    const t0 = performance.now();
    const log = [];
    const mark = (msg, extra) => log.push({ tMs: Math.round(performance.now() - t0), msg, ...extra });

    if (scene === 'sheath') {
      // 0..550 ms: show sheathed idle at hip
      // 550 ms: LMB click -> in-place draw slash -> drawn (clean)
      // ~2250 ms: auto-sheath kicks in (1.4 s clean idle) -> sheathing -> sheathed by ~2800 ms
      let step = 0;
      let sawSheathing = false;
      const tick = () => {
        const t = performance.now() - t0;
        const st = w.katanaSheath?.state;
        if (step === 0 && t >= 550) {
          input.simulate('fire', true);
          mark('lmb_down', { sheath: st });
          step = 1;
        } else if (step === 1 && t >= 610) {
          input.simulate('fire', false);
          mark('lmb_up', { sheath: st });
          step = 2;
        } else if (step === 2 && st === 'sheathing' && !sawSheathing) {
          sawSheathing = true;
          mark('auto_sheathing_started', { sheath: st });
        }
        if (t >= 3700) {
          mark('done', { sheath: w.katanaSheath?.state, bloody: w.katanaSheath?.bloody });
          done({ scene, log });
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      return;
    }

    if (scene === 'bloody') {
      // 0..450 ms: sheathed facing Trooper at 1.8 m
      // 450 ms: LMB -> draw slash kills Trooper -> drawn & bloody
      // 450..1850 ms: stays drawn & bloody (past 0.7 s auto-sheath!)
      // 1850 ms: press R -> blood flick -> cleans blade -> auto-chains into sheathing -> sheathed
      let step = 0;
      const tick = () => {
        const t = performance.now() - t0;
        const st = w.katanaSheath?.state;
        if (step === 0 && t >= 450) {
          input.simulate('fire', true);
          mark('draw_slash_click', { sheath: st });
          step = 1;
        } else if (step === 1 && t >= 510) {
          input.simulate('fire', false);
          step = 2;
        } else if (step === 2 && t >= 1500) {
          mark('bloody_still_drawn', { sheath: st, bloody: w.katanaSheath?.bloody, coat: +(ctx.viewmodel.weaponBlood?.('sword') ?? 0).toFixed(2) });
          step = 3;
        } else if (step === 3 && t >= 1850) {
          input.simulate('reload', true);
          mark('press_R', { sheath: st, bloody: w.katanaSheath?.bloody });
          step = 4;
        } else if (step === 4 && t >= 1920) {
          input.simulate('reload', false);
          step = 5;
        }
        if (t >= 3600) {
          mark('done', {
            sheath: w.katanaSheath?.state,
            bloody: w.katanaSheath?.bloody,
            coat: +(ctx.viewmodel.weaponBlood?.('sword') ?? 0).toFixed(2),
            kills: window.__iai.events.filter(e => e.ev === 'enemy:killed').length,
          });
          done({ scene, log });
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      return;
    }

    if (scene === 'dashslash') {
      // 0..450 ms: sheathed looking down the line of 3 Troopers
      // 450 ms: Shift + LMB -> Dash Slash (~6.5 m) past all 3
      // 660..880 ms: smoothly whip 180 deg back to watch all 3 hold still & split simultaneously!
      let step = 0;
      const yaw0 = P.yaw;
      const z0 = P.position.z;
      const tick = () => {
        const t = performance.now() - t0;
        if (step === 0 && t >= 450) {
          input.simulate('dash', true);
          mark('dash_down', { sheath: w.katanaSheath?.state });
          step = 1;
        } else if (step === 1 && t >= 475) {
          input.simulate('fire', true);
          mark('lmb_down', { sheath: w.katanaSheath?.state });
          step = 2;
        } else if (step === 2 && t >= 540) {
          input.simulate('dash', false);
          input.simulate('fire', false);
          mark('inputs_up', { sheath: w.katanaSheath?.state });
          step = 3;
        }
        if (t >= 670 && t <= 900) {
          const u = Math.min(1, Math.max(0, (t - 670) / 230));
          const ease = u * u * (3 - 2 * u);
          P.yaw = yaw0 + Math.PI * ease;
          P.pitch = -0.05;
        }
        if (t >= 2700) {
          mark('done', {
            travelM: +(Math.abs(P.position.z - z0)).toFixed(2),
            sheath: w.katanaSheath?.state,
            bloody: w.katanaSheath?.bloody,
            aliveCount: window.__iai.targets.filter(e => e.alive).length,
            kills: window.__iai.events.filter(e => e.ev === 'enemy:killed').length,
          });
          done({ scene, log });
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      return;
    }

    if (scene === 'instinct') {
      // Hold RMB immediately -> show Instinct (dim, glowing brains/hearts, skulls, [LMB] EXECUTE)
      // At 950 ms: click LMB -> homing lunge shoves bystander aside -> short execution #1
      // Keep RMB held through execution #1 -> resumes Instinct immediately -> aim at target #2 -> click LMB -> execution #2!
      const aimAt = (e) => {
        if (!e || !e.alive) return;
        const d = e.center.clone().sub(P.eye);
        P.yaw = Math.atan2(-d.x, -d.z);
        P.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      };
      let step = 0;
      let exec1DoneAt = -1;
      const tick = () => {
        const t = performance.now() - t0;
        const execStarts = window.__iai.events.filter(e => e.ev === 'execution:start');
        const execEnds = window.__iai.events.filter(e => e.ev === 'execution:end');

        if (step === 0) {
          input.simulate('aim', true);
          aimAt(window.__iai.targets[0]);
          mark('rmb_down_instinct');
          step = 1;
        } else if (step === 1 && t < 950) {
          aimAt(window.__iai.targets[0]);
        } else if (step === 1 && t >= 950) {
          aimAt(window.__iai.targets[0]);
          mark('lmb_execute_1', {
            active: w.instinctExec?.active,
            hasTarget: w.instinctExec?.hasTarget,
          });
          input.simulate('fire', true);
          step = 2;
        } else if (step === 2 && t >= 1030) {
          input.simulate('fire', false);
          step = 3;
        } else if (step === 3 && execEnds.length >= 1) {
          exec1DoneAt = t;
          mark('exec_1_ended_rmb_held', {
            sheath: w.katanaSheath?.state,
            instinctActive: w.instinctExec?.active,
            exec1Kind: execStarts[0]?.kind ?? null,
          });
          step = 4;
        } else if (step === 4) {
          aimAt(window.__iai.targets[1]);
          if (t - exec1DoneAt >= 450) {
            mark('lmb_execute_2', {
              active: w.instinctExec?.active,
              hasTarget: w.instinctExec?.hasTarget,
            });
            input.simulate('fire', true);
            step = 5;
          }
        } else if (step === 5 && t - exec1DoneAt >= 530) {
          input.simulate('fire', false);
          step = 6;
        }

        if (t >= 5400) {
          input.simulate('aim', false);
          const bys = window.__iai.bystander;
          const bysMoved = bys ? Math.hypot(bys.e.position.x - bys.x0, bys.e.position.z - bys.z0) : 0;
          mark('done', {
            execStarts: execStarts.map(e => e.kind),
            execEnds: execEnds.length,
            bystanderAlive: bys?.e.alive ?? null,
            bystanderHpDelta: bys ? bys.hp0 - bys.e.health : null,
            bystanderMovedM: +bysMoved.toFixed(2),
          });
          done({ scene, log });
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      return;
    }

    done({ scene, log });
  }), SCENE);
}
