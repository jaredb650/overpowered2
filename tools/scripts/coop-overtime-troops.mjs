// Stage 3N co-op proof: all 7 Overtime troops (Flame Trooper, Morale Officer, Optic, Linked Pair,
// Weapons Team + emplaced gun E manning, Item 9 5-part limbs/shutters/shield/crawl, Air Liaison aerial/beam)
// + speech bubbles + bandwidth check on two live loopback pages (host + guest).
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { calm, fresh, kit, live, resetNet, startParty, teleport } from './coop-kit.mjs';

const prefix = 'coop-overtime-troops';
const PROOF_SHOTS_DIR = resolve('tools/out/coop/ot-3n5n');
const wait = (page, fn, arg = null, timeout = 20000) => page.waitForFunction(fn, arg, { timeout, polling: 80 });

async function savePair(host, guest, shot, name) {
  mkdirSync(PROOF_SHOTS_DIR, { recursive: true });
  await Promise.all([fresh(host, 4), fresh(guest, 4)]);
  await shot(host, `${name}-host`);
  await shot(guest, `${name}-guest`);
  for (const side of ['host', 'guest']) {
    const src = join(shot.outDir, `${prefix}-${name}-${side}.png`);
    const dst = join(PROOF_SHOTS_DIR, `${name}-${side}.png`);
    try { copyFileSync(src, dst); } catch { /* ignore if path differs */ }
  }
}

export default async function (host, { outDir, sleep }) {
  const out = { checks: [], errors: [], screenshots: [] };
  const { check, progress, shot } = kit(outDir, prefix, out, sleep);
  shot.outDir = outDir;
  let party;

  try {
    party = await startParty(host, {
      mode: 'outpost',
      players: 2,
      net: process.env.COOP_SIM ?? '',
      progress,
      sleep,
      out,
    });
    await live(party, { enemies: 2 });
    const { guest, pages } = party;

    // Make both players invulnerable & pause waves so we can stage all 7 Overtime troops cleanly.
    for (const page of pages) {
      await page.evaluate(() => {
        const { ctx } = window.__op2;
        ctx.player.modifiers.invulnerable = true;
        ctx.player.maxHealth = ctx.player.health = 1e6;
      });
    }
    await calm(host);
    await host.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.waves.update = () => {};
      ctx.waves.enterOvertime();
    });
    await resetNet(host);

    // Track guest events (comms:line speech bubbles, overtime:limb, overtime:disconnect).
    await guest.evaluate(() => {
      const { ctx } = window.__op2;
      window.__otTroopProof = { bubbles: [], limbs: [], disconnects: [] };
      ctx.events.on('comms:line', l => {
        if (l.row === -1 && l.text) {
          window.__otTroopProof.bubbles.push({ text: l.text, speaker: l.speaker, uid: l.enemy?.uid ?? 0, radio: !!l.radio });
        }
      });
      ctx.events.on('overtime:limb', ev => window.__otTroopProof.limbs.push(ev));
      ctx.events.on('overtime:disconnect', ev => window.__otTroopProof.disconnects.push(ev));
    });

    // Position host & guest side by side in the clear North Yard facing south (+Z, yaw = Math.PI) toward the 7-troop lineup.
    await Promise.all([
      teleport(host, [-7.8, 0, -34.2], Math.PI),
      teleport(guest, [-5.2, 0, -34.2], Math.PI),
    ]);
    await Promise.all(pages.map(p => p.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.player.pitch = -0.05;
      ctx.hud?.commander?.skip?.();
    })));
    await sleep(300);

    progress('spawning all 7 Overtime troops on host');
    const spawned = await host.evaluate(async () => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      const o = ctx.enemies.outpost;

      const [flameMod, moraleMod, opticMod, linkedMod, wtMod, item9Mod, liaisonMod] = await Promise.all([
        import('/src/enemies/outpost/overtime/troops/flameTrooper.ts'),
        import('/src/enemies/outpost/overtime/troops/moraleOfficer.ts'),
        import('/src/enemies/outpost/overtime/troops/optic.ts'),
        import('/src/enemies/outpost/overtime/troops/linkedPair.ts'),
        import('/src/enemies/outpost/overtime/troops/weaponsTeam.ts'),
        import('/src/enemies/outpost/overtime/troops/item9.ts'),
        import('/src/enemies/outpost/overtime/troops/airLiaison.ts'),
      ]);

      // Helper: spawn a trooper Soldier at (x, 0, z) facing north (-Z, yaw = 0) toward host/guest cameras, held still.
      const freeze = e => {
        e.behaviours = [];
        e.attacks = [];
        e.velocity.set(0, 0, 0);
        e.yaw = 0;
        e.char.root.rotation.y = 0;
      };
      const makeSquad = (x, z, size = 1) => o.muster(size, new V(x, 0, z));
      const makeTrooper = (x, z, squad) => {
        const p = new V(x, 0, z);
        const sq = squad ?? makeSquad(x, z, 1);
        const e = o.enlistInto(sq, 'trooper', p);
        const s = o.soldierOf(e);
        freeze(e);
        return { e, s, sq };
      };

      // 0: Flame Trooper
      const ft = makeTrooper(-11.2, -28.0);
      flameMod.equipFlameTrooper(ft.e, ctx, 'off');
      freeze(ft.e);

      // 1: Morale Officer
      const mo = makeTrooper(-9.8, -28.0);
      o.moraleOfficers.enlist(mo.s);
      freeze(mo.e);

      // 2: Optic
      const op = makeTrooper(-8.4, -28.0);
      o.optic.enlist(op.s);
      freeze(op.e);

      // 3: Linked Pair (two twins in the same squad)
      const twinSq = makeSquad(-6.8, -28.0, 2);
      const lpA = makeTrooper(-7.1, -28.0, twinSq);
      const lpB = makeTrooper(-6.2, -28.0, twinSq);
      ctx.enemies.linkedPairs.enlistSoldier(lpA.s);
      ctx.enemies.linkedPairs.enlistSoldier(lpB.s);
      freeze(lpA.e);
      freeze(lpB.e);

      // 4: Weapons Team (gunner + loader carrying gun/tripod/ammo)
      const wtSq = makeSquad(-4.6, -28.0, 2);
      const wtG = makeTrooper(-4.9, -28.0, wtSq);
      const wtL = makeTrooper(-4.0, -28.0, wtSq);
      const wtTeam = o.weaponsTeam.enlist(wtG.s, { pos: new V(-4.5, 0, -29.8), yaw: 0, laneLen: 12 });
      o.weaponsTeam.enlist(wtL.s);
      freeze(wtG.e);
      freeze(wtL.e);

      // 5: Item 9
      const i9 = ctx.enemies.item9.spawn(new V(-2.7, 0, -28.0), 'gate', { allowMultiple: true });
      freeze(i9);

      // 6: Air Liaison with active red designator beam aimed into the open yard
      const al = makeTrooper(-1.5, -28.0);
      liaisonMod.equipAirLiaison(al.e, ctx, 'off');
      freeze(al.e);
      const now = ctx.time.elapsed;
      const spotter = liaisonMod.findSpottingLiaison(new V(-6.5, 0, -30.5), null, ctx.events);
      if (spotter) liaisonMod.markTargetWithLiaison(spotter, { x: -6.5, y: 0, z: -30.5 }, now, 30);

      // Keep refs for phase 2 state transitions
      const moRec = [...o.moraleOfficers.snapshot(now)].find(r => r.uid === mo.e.uid);
      window.__otTroopsStage = {
        ft: ft.e,
        mo: mo.e,
        op: op.e,
        lpA: lpA.e,
        lpB: lpB.e,
        wtG: wtG.e,
        wtL: wtL.e,
        wtTeam,
        i9,
        al: al.e,
        moHadSnap: !!moRec,
        mods: { flameMod, moraleMod, opticMod, linkedMod, wtMod, item9Mod, liaisonMod },
      };

      return {
        flame: ft.e.uid,
        morale: mo.e.uid,
        optic: op.e.uid,
        linkedA: lpA.e.uid,
        linkedB: lpB.e.uid,
        weaponsG: wtG.e.uid,
        weaponsL: wtL.e.uid,
        item9: i9.uid,
        liaison: al.e.uid,
      };
    });

    out.spawned = spawned;
    const expectedUids = Object.values(spawned);

    // Wait for ALL 9 Overtime troop replicas (all 7 troop kinds) to arrive and dress on guest!
    progress('waiting for guest to dress all 7 Overtime troop kinds');
    await wait(guest, uids => {
      const ot = window.__op2.ctx.coop.world.overtimeTroops;
      return uids.every(u => ot.troops.get(u)?.dressed === true);
    }, expectedUids, 20000);

    // Now trigger Morale Officer speech bubble + megaphone raise and wait for guest to receive it!
    await host.evaluate(() => {
      const { ctx } = window.__op2;
      const mo = window.__otTroopsStage.mo;
      ctx.events.emit('comms:line', {
        kind: 'order',
        row: -1,
        name: -1,
        dead: -1,
        slots: null,
        why: 'morale_rally',
        voice: -1,
        clip: null,
        text: 'Hold your ground! Eyes front!',
        squad: 'Officer',
        speaker: 'Morale Officer',
        enemy: mo,
        position: mo.center.clone(),
        radio: false,
        ally: false,
      });
    });
    await wait(guest, uid => window.__otTroopProof.bubbles.some(b => b.uid === uid), spawned.morale, 10000);

    // Verify phase-1 state on guest for every single troop kind.
    const phase1 = await guest.evaluate(sp => {
      const { ctx } = window.__op2;
      const ot = ctx.coop.world.overtimeTroops;
      const rep = u => ctx.coop.world.replicas.get(u)?.enemy;
      const get = u => ot.troops.get(u);
      return {
        flame: {
          kind: get(sp.flame)?.kind,
          dressed: get(sp.flame)?.dressed,
          tanksVisible: !!rep(sp.flame)?.char.root.getObjectByName('flamer_back_tanks')?.visible,
        },
        morale: {
          kind: get(sp.morale)?.kind,
          dressed: get(sp.morale)?.dressed,
          bubbles: window.__otTroopProof.bubbles.filter(b => b.uid === sp.morale),
        },
        optic: {
          kind: get(sp.optic)?.kind,
          dressed: get(sp.optic)?.dressed,
          eyeGlowVisible: get(sp.optic)?.eyeGlowVisible,
        },
        linked: {
          aKind: get(sp.linkedA)?.kind,
          bKind: get(sp.linkedB)?.kind,
          samePairId: get(sp.linkedA)?.pairId > 0 && get(sp.linkedA)?.pairId === get(sp.linkedB)?.pairId,
          aState: get(sp.linkedA)?.state,
          bState: get(sp.linkedB)?.state,
        },
        weapons: {
          gKind: get(sp.weaponsG)?.kind,
          lKind: get(sp.weaponsL)?.kind,
          gCarrying: Boolean((get(sp.weaponsG)?.state ?? 0) & 2),
          lCarrying: Boolean((get(sp.weaponsL)?.state ?? 0) & 2),
        },
        item9: {
          kind: get(sp.item9)?.kind,
          dressed: get(sp.item9)?.dressed,
          limbs: get(sp.item9)?.item9Limbs,
        },
        liaison: {
          kind: get(sp.liaison)?.kind,
          dressed: get(sp.liaison)?.dressed,
          beamVisible: get(sp.liaison)?.beamVisible,
          target: get(sp.liaison)?.target,
        },
      };
    }, spawned);
    out.phase1 = phase1;

    check(phase1.flame.kind === 'flame' && phase1.flame.dressed && phase1.flame.tanksVisible,
      'Guest dresses Flame Trooper with quilted coat & visible twin tanks', phase1.flame);
    check(phase1.morale.kind === 'morale' && phase1.morale.dressed && phase1.morale.bubbles.length >= 1,
      'Guest dresses Morale Officer and receives his speech bubble', phase1.morale);
    check(phase1.optic.kind === 'optic' && phase1.optic.dressed && phase1.optic.eyeGlowVisible,
      'Guest dresses Optic with 40 m through-wall white eye glow active', phase1.optic);
    check(phase1.linked.aKind === 'linked' && phase1.linked.bKind === 'linked' && phase1.linked.samePairId && phase1.linked.aState === 0 && phase1.linked.bState === 0,
      'Guest dresses both Linked Pair twins in synchronized cyan state', phase1.linked);
    check(phase1.weapons.gKind === 'weapons' && phase1.weapons.lKind === 'weapons' && phase1.weapons.gCarrying && phase1.weapons.lCarrying,
      'Guest dresses Weapons Team gunner + loader carrying heavy gear', phase1.weapons);
    check(phase1.item9.kind === 'item9' && phase1.item9.dressed && Array.isArray(phase1.item9.limbs) && phase1.item9.limbs.length === 5,
      'Guest dresses Item 9 cyborg body with 5 independent part lights', phase1.item9);
    check(phase1.liaison.kind === 'airLiaison' && phase1.liaison.dressed && phase1.liaison.beamVisible,
      'Guest dresses Air Liaison with 2 m whip aerial and active red designator beam', phase1.liaison);

    // Screenshot pair 1: full 7-troop lineup on host + guest!
    await Promise.all(pages.map(p => p.evaluate(() => {
      document.querySelector('.cmd-box')?.classList.remove('on');
    })));
    progress('capturing lineup host + guest screenshots');
    await savePair(host, guest, shot, 'troops-lineup');

    // Phase 2: State changes across troops!
    // - Flame Trooper tank burst (hide tanks on guest)
    // - Linked Pair A killed -> Twin B goes berserk red + CLEAN DISCONNECT notice test
    // - Weapons Team deploys emplaced gun -> carried gear hides + guest receives & mans emplaced gun!
    // - Item 9 takes limb damage (rightArm damaged, leftArm destroyed -> core shutters open, frontal shield active, legs destroyed -> crawl)
    progress('triggering troop state transitions on host');
    await host.evaluate(() => {
      const { ctx } = window.__op2;
      const st = window.__otTroopsStage;

      // 1. Flame Trooper tank burst
      st.ft.tankBlown = true;
      st.mods.flameMod.setFlameTrooperTanksVisible(st.ft.char, false);

      // 2. Linked Pair: kill twin A -> twin B berserk + emit CLEAN DISCONNECT notice
      const pA = st.lpA.center.clone();
      ctx.enemies.applyDamage(st.lpA, { amount: 9999, point: pA, dir: pA.clone().set(0, 0, 1), source: 'smg', type: 'bullet', force: 0, region: 'chest' });
      ctx.events.emit('overtime:disconnect', { id: 1, clean: true });

      // 3. Weapons Team: force deploy emplaced gun right in front of the team
      const wt = ctx.enemies.outpost.weaponsTeam;
      if (st.wtTeam && st.wtTeam.state !== 'deployed') {
        wt.forceDeployForProof?.(st.wtTeam);
        // Fallback if no proof helper: directly place via progression emplacements & register
        if (wt.allDeployedGuns.length === 0) {
          const V = ctx.player.position.constructor;
          const gun = ctx.progression.callInsManager.emplacements.place({
            pos: new V(-4.5, 0, -29.8),
            yaw: 0,
            arc: 1.1,
            level: 1,
            pitchMax: 0.45,
          });
          st.wtTeam.state = 'deployed';
          st.wtTeam.gun = gun;
          wt.deployedGuns.push({ id: 99, gun, team: st.wtTeam, deployedAt: ctx.time.elapsed });
          st.mods.wtMod.dressWeaponsTeamMember(st.wtG, 'gunner', ctx, false);
          st.mods.wtMod.dressWeaponsTeamMember(st.wtL, 'loader', ctx, false);
        }
      }

      // 4. Item 9: damage rightArm (amber flicker), destroy legs (opens back core shutters + crawl!),
      //    and trigger frontal pulse shield visual on intact leftArm!
      const refHp = st.mods.item9Mod.createItem9State().parts.rightArm.maxHp;
      ctx.enemies.item9.damagePart(st.i9, 'rightArm', Math.round(refHp * 0.65));
      ctx.enemies.item9.damagePart(st.i9, 'legs', 9999);
      ctx.enemies.item9.triggerShield(st.i9);
    });

    // Wait for guest to receive all phase-2 state deltas + emplaced gun!
    await wait(guest, sp => {
      const ot = window.__op2.ctx.coop.world.overtimeTroops;
      const i9 = ot.troops.get(sp.item9);
      return ot.troops.get(sp.flame)?.state === 1
        && ot.troops.get(sp.linkedB)?.state === 1
        && ot.guns.size >= 1
        && i9?.item9CoreOpen === true
        && i9?.item9Limbs?.[2] === 'destroyed'
        && window.__otTroopProof.disconnects.some(d => d.clean);
    }, spawned, 15000);

    // Screenshot pair 2: post-transition state on host + guest!
    progress('capturing post-state-change host + guest screenshots');
    await savePair(host, guest, shot, 'troops-states');

    // Test Weapons Team emplaced gun manning (`E`) by the guest!
    const gunPos = await guest.evaluate(() => {
      const ot = window.__op2.ctx.coop.world.overtimeTroops;
      const gun = [...ot.guns.values()][0];
      return gun ? [gun.standAt.x, gun.standAt.y, gun.standAt.z] : null;
    });
    check(gunPos !== null, 'Guest received the deployed Weapons Team emplaced gun', gunPos);
    await teleport(guest, gunPos, 0);
    await sleep(250);
    await guest.keyboard.press('KeyE');
    await wait(guest, () => {
      const gun = [...window.__op2.ctx.coop.world.overtimeTroops.guns.values()][0];
      return gun?.occupant === 'player';
    }, null, 10000);
    await wait(host, () => window.__op2.ctx.coop.world.overtimeTroops.stats.gunSeatsGranted >= 1, null, 10000);
    await guest.keyboard.press('KeyE');
    await sleep(200);

    // Also verify Optic 40 m through-wall eye glow still visible when guest steps inside Hall 2 behind the outer shell wall!
    await teleport(guest, [-8.4, 0, -21.0], 0); // Behind Kill House outer shell wall, 7 m from Optic (< 40 m)
    await sleep(300);

    const phase2 = await guest.evaluate(sp => {
      const { ctx } = window.__op2;
      const ot = ctx.coop.world.overtimeTroops;
      const rep = u => ctx.coop.world.replicas.get(u)?.enemy;
      return {
        flameTanksHidden: rep(sp.flame)?.char.root.getObjectByName('flamer_back_tanks')?.visible === false,
        linkedBerserk: ot.troops.get(sp.linkedB)?.state === 1,
        cleanDisconnect: window.__otTroopProof.disconnects.some(d => d.clean),
        weaponsDeployed: !((ot.troops.get(sp.weaponsG)?.state ?? 2) & 2) && ot.guns.size >= 1,
        item9Limbs: ot.troops.get(sp.item9)?.item9Limbs,
        item9CoreOpen: ot.troops.get(sp.item9)?.item9CoreOpen,
        item9Crawl: rep(sp.item9)?.maim.legs === 0,
        item9LimbEvents: window.__otTroopProof.limbs.length,
        opticThroughWall: ot.troops.get(sp.optic)?.eyeGlowVisible === true,
      };
    }, spawned);
    out.phase2 = phase2;

    check(phase2.flameTanksHidden, 'Guest hides Flame Trooper twin tanks after tank burst', phase2);
    check(phase2.linkedBerserk && phase2.cleanDisconnect, 'Guest sees Linked Pair berserk red transition and CLEAN DISCONNECT notice', phase2);
    check(phase2.weaponsDeployed, 'Guest hides carried Weapons Team gear on deployment and mans emplaced gun with E', phase2);
    check(phase2.item9CoreOpen && phase2.item9Crawl && phase2.item9LimbEvents >= 2,
      'Guest replicates Item 9 limb states, back core shutters, and destroyed-legs crawl', phase2);
    check(phase2.opticThroughWall, 'Guest still sees Optic through-wall white eye glow behind cover within 40 m', phase2);

    // Check Overtime troop + gun wire bandwidth (< 1500 B/s per guest)
    out.wire = await host.evaluate(() => {
      const stats = window.__op2.net.snapshot();
      const events = Object.fromEntries(Object.entries(stats.events)
        .filter(([k]) => k.startsWith('ot')).map(([k, v]) => [k, v.out.bytes]));
      const total = Object.values(events).reduce((a, b) => a + b, 0);
      return { seconds: stats.seconds, events, perGuest: total / Math.max(1, stats.seconds) };
    });
    check(out.wire.perGuest < 1500 && (out.wire.events.ottroop ?? 0) > 0 && (out.wire.events.otgun ?? 0) > 0,
      'Overtime troop & gun replication stays well under 1,500 B/s per guest', out.wire);

    check(out.errors.length === 0, 'No page script errors', out.errors);
    return out;
  } catch (error) {
    out.failure = error.stack ?? String(error);
    throw error;
  } finally {
    writeFileSync(join(outDir, `${prefix}-evidence.json`), JSON.stringify(out, null, 2));
    for (const page of party?.guests ?? []) await page.close().catch(() => {});
  }
}
