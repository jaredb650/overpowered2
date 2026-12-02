// TIAMAT AI, Siege Shield, Anti-Air Car Throw & Anti-Jet visual proof harness.
// Supports both high-res single shots (tools/shot.mjs) and motion contact sheets (tools/sheet.mjs).
//
// Modes via TIAMAT_AI_MODE:
//   closeups       High-res dpr 2 close-ups of stowed / mid-deploy / deployed shield + car overhead grip
//   shield-expand  Contact sheet: shield telescoping deploy -> guard under fire -> retract
//   shield-charge  Contact sheet: shield charge wind-up -> bull-rush -> shield bash flattening gunners
//   car-throw      Contact sheet: fetch scout car -> lift overhead -> throw -> mid-air explosion into helicopter
//   anti-jet       Contact sheet: 105 mm flak airburst + swept eye-beams against fast enemy jet
//   live-gunners   Live Test Range combat check: TIAMAT vs 4 active minigunners (brute) shooting his back/flank
import * as steady from './lib/steady.mjs';

const SHEET = !!process.env.OP2_SHEET;
const MODE = process.env.TIAMAT_AI_MODE ?? 'closeups';
const READY = "window.__op2?.game?.state === 'playing' && !!window.__lab";

export const before = async page => {
  if (!SHEET && MODE !== 'live-gunners') await steady.install(page, { seed: 7 });
};

/** Sets up TIAMAT cleanly on the Test Range open floor and returns helpers on `window.__tai`. */
function setupBase([mode]) {
  const { ctx } = window.__op2;
  const lab = window.__lab;
  const V = ctx.player.position.constructor;
  const cam3 = ctx.render.camera;

  lab.settings.god = true;
  lab.settings.overlay = false;
  lab.settings.ai = mode === 'live-gunners' ? 'on' : 'off';
  lab.changed?.();

  const hide = document.createElement('style');
  hide.textContent = '#ui, .lab-aim, .lab-panel, .lab-hint { display: none !important; }';
  document.head.appendChild(hide);

  ctx.camera.update = () => {};
  ctx.viewmodel.update = () => {};
  ctx.viewmodel.root.visible = false;
  ctx.player.teleport(new V(-36, 0.1, -24));
  ctx.player.velocity?.set(0, 0, 0);

  // Clear stray enemies / vehicles
  ctx.enemies.killAll?.('lab');

  const Z0 = (mode === 'closeups' || mode === 'shield-expand') ? 18 : 14;
  const start = mode === 'car-throw'
    ? new V(-18, 0, Z0)
    : mode === 'shield-charge'
      ? new V(-24, 0, Z0)
      : mode === 'live-gunners'
        ? new V(-4, 0, Z0)
        : mode === 'anti-jet'
          ? new V(-12, 0, Z0)
          : new V(-10, 0, Z0);
  const yaw0 = Math.PI / 2; // facing +X; left arm (shield) is -Z, right arm (vulcan) is +Z

  const t = ctx.progression.callInsManager.tiamat;
  t.deploy(start, yaw0);
  t.setSectorConstraint(null);

  // Capture barks for telemetry without blocking anything
  const barks = [];
  const origBark = t.radio.bark.bind(t.radio);
  t.radio.bark = (kind, origin, force, subject) => {
    barks.push({ t: +ctx.time.elapsed.toFixed(2), kind, subject: subject ?? null });
    return origBark(kind, origin, force, subject);
  };

  const tai = {
    t,
    V,
    mode,
    Z0,
    barks,
    camAt: new V(),
    camTo: new V(),
    camFn: null,
    heli: null,
    car: null,
    jet: null,
    jetMesh: null,
    gunners: [],
    telemetry: [],
    t0: ctx.time.elapsed,
  };
  window.__tai = tai;

  const setCam = (at, to, fov = 46) => {
    cam3.position.copy(at);
    cam3.lookAt(to);
    if (cam3.fov !== fov) {
      cam3.fov = fov;
      cam3.updateProjectionMatrix();
    }
    cam3.updateMatrixWorld();
  };
  tai.setCam = setCam;

  // Hook t.update to keep camera tracking smoothly and tick mock jet if present
  const origUpdate = t.update.bind(t);
  t.update = dt => {
    // Advance mock jet mesh along its flight path
    if (tai.jet && tai.jet.alive) {
      tai.jet.position.addScaledVector(tai.jet.velocity, dt);
      if (tai.jetMesh) {
        tai.jetMesh.position.copy(tai.jet.position);
      }
    }
    origUpdate(dt);
    if (tai.camFn) {
      tai.camFn(dt);
    }
  };

  // Mode-specific camera defaults
  const up = new V(0, 1, 0);
  if (mode === 'shield-expand') {
    // Lock AI choices so we script exact deploy -> fire sparks -> retract
    t.choosePrimaryAction = () => {};
    t.tryMobilePalmShot = () => {};
    tai.camFn = () => {
      const p = t.position;
      tai.camAt.set(p.x + 5.6, p.y + 2.55, p.z - 4.4);
      tai.camTo.set(p.x + 0.4, p.y + 2.25, p.z - 0.5);
      setCam(tai.camAt, tai.camTo, 42);
    };
  } else if (mode === 'shield-charge') {
    t.choosePrimaryAction = () => {};
    t.tryMobilePalmShot = () => {};
    // Spawn 4 minigunners clustered 15.5 m ahead of TIAMAT
    for (let i = 0; i < 4; i++) {
      const ox = (i % 2) * 1.6;
      const oz = (i < 2 ? -1.4 : 1.4) + (i % 2 ? 0.5 : -0.5);
      const g = lab.spawner.place('brute', new V(start.x + 15.5 + ox, 0, Z0 + oz), 'off');
      if (g) {
        g.yaw = -Math.PI / 2;
        tai.gunners.push(g);
      }
    }
    tai.camFn = () => {
      const p = t.position;
      const midX = Math.min(start.x + 11.5, p.x + 5.0);
      // Stay cleanly inside the Test Range south wall (z <= 24.2)
      tai.camAt.set(midX - 1.0, p.y + 4.4, 24.2);
      tai.camTo.set(p.x + 3.4, p.y + 1.9, Z0);
      setCam(tai.camAt, tai.camTo, 52);
    };
  } else if (mode === 'car-throw') {
    t.choosePrimaryAction = () => {};
    t.tryMobilePalmShot = () => {};
    const vehicles = ctx.enemies.vehicles;
    // Parked scout car (humvee) 6.5 m ahead-left of TIAMAT
    const car = vehicles.spawnGround('humvee', {
      x: start.x + 6.5,
      y: 0,
      z: Z0 - 1.5,
      route: [],
      tag: null,
      crew: [],
      crewTag: null,
      holds: false,
      holdYaw: Math.PI * 0.25,
      parked: true,
    });
    tai.car = car;
    // Attack helicopter hovering / cruising 32 m ahead at 14.5 m altitude
    const heliPos = new V(start.x + 32, 14.5, Z0 - 4.0);
    const heli = vehicles.spawnChopper(heliPos, [
      new V(start.x + 32, 14.5, Z0 - 4.0),
      new V(start.x + 32, 14.5, Z0 + 4.0),
    ], null);
    tai.heli = heli;

    tai.camFn = () => {
      // Dramatic diagonal 3/4 view inside the south wall: TIAMAT left-foreground, car arc center, heli upper-right
      tai.camAt.set(start.x - 8.0, 4.8, 23.8);
      tai.camTo.set(start.x + 17.0, 6.8, Z0 - 2.2);
      setCam(tai.camAt, tai.camTo, 56);
    };
  } else if (mode === 'anti-jet') {
    t.choosePrimaryAction = () => {};
    t.tryMobilePalmShot = () => {};
    // Build a visible high-contrast jet mesh (swept delta fighter) moving across the sky
    let sampleMesh = null;
    ctx.render.scene.traverse(o => { if (o.isMesh && !sampleMesh) sampleMesh = o; });
    const Mesh = sampleMesh.constructor;
    const MatCtor = sampleMesh.material.constructor;
    const Group = ctx.render.scene.children.find(o => o.isGroup)?.constructor ?? t.model.root.constructor;

    // Create a clean visible fighter jet proxy mesh
    const jetGroup = new Group();
    const darkMat = new MatCtor();
    darkMat.color?.setHex?.(0x28323e);
    if ('metalness' in darkMat) { darkMat.metalness = 0.6; darkMat.roughness = 0.35; }
    const glowMat = new MatCtor();
    glowMat.color?.setHex?.(0xff6622);
    if ('emissive' in glowMat) { glowMat.emissive.setHex(0xff5511); glowMat.emissiveIntensity = 4.0; }

    // Reuse existing geometries scaled nicely so we don't need THREE import in browser eval
    let boxGeo = null;
    t.model.root.traverse(o => { if (!boxGeo && o.isMesh && o.geometry?.type === 'BoxGeometry') boxGeo = o.geometry; });
    if (!boxGeo) boxGeo = t.model.palmOrbGeo;

    const fuse = new Mesh(boxGeo, darkMat);
    fuse.scale.set(1.6, 0.9, 9.5);
    jetGroup.add(fuse);
    const wing = new Mesh(boxGeo, darkMat);
    wing.scale.set(9.8, 0.25, 3.2);
    wing.position.set(0, -0.1, 0.4);
    jetGroup.add(wing);
    const tail = new Mesh(boxGeo, darkMat);
    tail.scale.set(0.25, 2.6, 2.2);
    tail.position.set(0, 1.3, 3.6);
    jetGroup.add(tail);
    const burner = new Mesh(t.model.palmOrbGeo, glowMat);
    burner.scale.set(0.75, 0.75, 2.4);
    burner.position.set(0, 0, 5.2);
    jetGroup.add(burner);
    jetGroup.position.set(start.x + 54, 24, Z0 - 38);
    // Point jet toward +Z (flying across TIAMAT's field of fire!)
    jetGroup.rotation.y = Math.PI;
    ctx.render.scene.add(jetGroup);
    tai.jetMesh = jetGroup;

    const jet = {
      team: 'enemy',
      alive: true,
      disposed: false,
      health: 340,
      maxHealth: 340,
      position: jetGroup.position.clone(),
      velocity: new V(-6, -0.8, 34),
      hits: [],
      applyDamage(amount, point, source) {
        this.hits.push({ amount, source, t: +ctx.time.elapsed.toFixed(2) });
        this.health -= amount;
        if (this.health <= 0 && this.alive) {
          this.alive = false;
          ctx.fx.explosion?.(this.position, 2.2, 0xff6a24);
          ctx.fx.ring?.(this.position, 14, 0xff9944);
          jetGroup.visible = false;
        }
      },
      shot() { return false; },
      direct() { return false; },
      blast() { return 0; },
    };
    ctx.enemies.vehicles.addExtra(jet);
    tai.jet = jet;

    tai.camFn = () => {
      const p = t.position;
      // Behind-and-beside TIAMAT inside the south wall, looking up across the sky at the jet, flak burst & eye-beams
      tai.camAt.set(p.x - 10.5, p.y + 4.0, 24.0);
      tai.camTo.set(p.x + 24, p.y + 13.5, Z0 - 4);
      setCam(tai.camAt, tai.camTo, 58);
    };
  } else if (mode === 'live-gunners') {
    // Real autonomous AI! TIAMAT faces +X, while 4 live minigunners (brute) spawn BEHIND & LEFT of him (-X)
    // and immediately open fire on his back weak-spots!
    // Also spawn a harmless decoy trooper far ahead (+X) so old nearest-target AI would have ignored the gunners behind him!
    const decoy = lab.spawner.place('trooper', new V(start.x + 24, 0, Z0), 'off');
    if (decoy) decoy.health = 500;
    for (let i = 0; i < 4; i++) {
      const gx = start.x - 13 - (i % 2) * 3.0;
      const gz = Z0 - 4.5 + i * 3.0;
      const g = lab.spawner.place('brute', new V(gx, 0, gz), 'on');
      if (g) {
        g.yaw = Math.PI / 2;
        tai.gunners.push(g);
      }
    }
    tai.camFn = () => {
      const p = t.position;
      tai.camAt.set(p.x - 5.5, p.y + 6.0, 24.2);
      tai.camTo.set(p.x - 5.0, p.y + 2.0, Z0);
      setCam(tai.camAt, tai.camTo, 56);
    };
  } else {
    // closeups mode: static camera updated per shot
    t.choosePrimaryAction = () => {};
    t.tryMobilePalmShot = () => {};
    tai.camFn = () => {
      const p = t.position;
      tai.camAt.set(p.x + 5.2, p.y + 2.4, p.z - 3.6);
      tai.camTo.set(p.x + 0.2, p.y + 2.2, p.z - 0.5);
      setCam(tai.camAt, tai.camTo, 40);
    };
  }
  void up;
  return { mode, hasChar: !!t.model.char, hasShieldRig: !!t.model.shieldRig };
}

export default async (page, h0) => {
  const h = SHEET ? h0 : (MODE === 'live-gunners' ? h0 : steady.helpers(page, h0));
  if (SHEET) {
    await steady.ready(page, { until: READY });
  } else if (MODE === 'live-gunners') {
    await page.waitForFunction(READY, null, { timeout: 90000 });
    await h.sleep(1000);
  } else {
    await steady.ready(page, { until: READY });
  }

  const info = await page.evaluate(setupBase, [MODE]);

  if (MODE === 'closeups') {
    // Let landing settle cleanly
    await steady.frames(page, 45);

    // 1. Stowed close-up on left forearm (shield retracted flush)
    await page.evaluate(() => {
      const { t, setCam, V } = window.__tai;
      t.triggerShield(false);
      window.__tai.camFn = () => {
        const p = t.position;
        setCam(new V(p.x + 2.8, p.y + 2.5, p.z - 4.4), new V(p.x + 0.1, p.y + 2.1, p.z - 0.8), 36);
      };
    });
    await steady.frames(page, 12);
    await h.shot('shield-stowed');

    // 2. Mid-deploy (~50% telescoped out)
    await page.evaluate(() => {
      const { t, setCam, V } = window.__tai;
      t.triggerShield(true, new V(t.position.x + 14, 1.5, t.position.z));
      window.__tai.camFn = () => {
        const p = t.position;
        setCam(new V(p.x + 4.4, p.y + 2.55, p.z - 3.6), new V(p.x + 0.7, p.y + 2.25, p.z - 0.35), 38);
      };
    });
    await steady.frames(page, 9); // ~0.144 s into 0.30 s deploy
    const midStatus = await page.evaluate(() => window.__tai.t.shieldStatus);
    await h.shot('shield-mid');

    // 3. Fully deployed — crisp front close-up
    await steady.frames(page, 28);
    await page.evaluate(() => {
      const { t, setCam, V } = window.__tai;
      // Add subtle heat glow by simulating blocked rounds so inset heat slits glow gently!
      const from = new V(t.position.x + 14, 2.2, t.position.z);
      for (let i = 0; i < 6; i++) t.takeDamage(28, from, 'rifle');
      window.__tai.camFn = () => {
        const p = t.position;
        setCam(new V(p.x + 5.6, p.y + 2.45, p.z - 0.5), new V(p.x + 0.6, p.y + 2.15, p.z - 0.15), 38);
      };
    });
    await steady.frames(page, 4);
    const fullStatus = await page.evaluate(() => window.__tai.t.shieldStatus);
    await h.shot('shield-front');

    // 4. Fully deployed — 3/4 side view showing forearm mount & coverage over chest weak spots
    await page.evaluate(() => {
      const { t, setCam, V } = window.__tai;
      window.__tai.camFn = () => {
        const p = t.position;
        setCam(new V(p.x + 4.5, p.y + 2.7, p.z - 4.8), new V(p.x + 0.3, p.y + 2.2, p.z - 0.2), 40);
      };
    });
    await steady.frames(page, 4);
    await h.shot('shield-3q');

    // 5. Overhead scout-car carry close-up (inspect exact grip points!)
    await page.evaluate(() => {
      const { t, setCam, V, Z0 } = window.__tai;
      t.triggerShield(false);
      const vehicles = window.__op2.ctx.enemies.vehicles;
      const car = vehicles.spawnGround('humvee', {
        x: t.position.x + 3.4,
        y: 0,
        z: Z0,
        route: [],
        tag: null,
        crew: [],
        crewTag: null,
        holds: false,
        holdYaw: 0,
        parked: true,
      });
      const heli = vehicles.spawnChopper(new V(t.position.x + 40, 18, Z0), [new V(t.position.x + 40, 18, Z0)], null);
      t.triggerCarThrow(heli, car, true);
      window.__tai.camFn = () => {
        const p = t.position;
        setCam(new V(p.x + 4.8, p.y + 4.1, p.z + 6.4), new V(p.x + 0.4, p.y + 3.6, p.z), 44);
      };
    });
    // Wait until he enters car_hold and hoists the car overhead
    let carryAct = '';
    for (let i = 0; i < 95; i++) {
      await steady.frames(page, 1);
      carryAct = await page.evaluate(() => window.__tai.t.action);
      if (carryAct === 'car_hold') {
        await steady.frames(page, 16); // ~0.25s into car_hold (full overhead lift!)
        break;
      }
    }
    await h.shot('car-carry-closeup');

    return { ...info, midStatus, fullStatus, carryAct };
  }

  if (MODE === 'shield-expand') {
    await steady.frames(page, 40);
    // Start raising shield right at frame 0, fire incoming rounds during middle, then drop shield at ~1.9s
    await page.evaluate(() => {
      const { t, V } = window.__tai;
      const from = new V(t.position.x + 15, 2.0, t.position.z);
      t.triggerShield(true, from);
      const tStart = window.__op2.ctx.time.elapsed;
      const prevUpd = t.update.bind(t);
      let dropped = false;
      let lastShot = 0;
      t.update = dt => {
        const tau = window.__op2.ctx.time.elapsed - tStart;
        if (tau > 0.55 && tau < 1.55 && tau - lastShot > 0.14) {
          lastShot = tau;
          t.takeDamage(35, from, 'rifle');
        }
        if (tau > 1.85 && !dropped) {
          dropped = true;
          t.triggerShield(false);
        }
        prevUpd(dt);
      };
    });
    return { ...info, action: 'shield-expand' };
  }

  if (MODE === 'shield-charge') {
    await steady.frames(page, 40);
    await page.evaluate(() => {
      const { t, V, Z0 } = window.__tai;
      const target = new V(t.position.x + 15.5, 0, Z0);
      t.triggerShield(true, target);
      t.triggerShieldCharge(target, true);
    });
    return { ...info, action: 'shield-charge' };
  }

  if (MODE === 'car-throw') {
    await steady.frames(page, 40);
    await page.evaluate(() => {
      const { t, heli, car } = window.__tai;
      t.triggerCarThrow(heli, car, true);
    });
    return { ...info, action: 'car-throw' };
  }

  if (MODE === 'anti-jet') {
    await steady.frames(page, 40);
    await page.evaluate(() => {
      const { t, jet } = window.__tai;
      t.triggerAntiJetFlak(jet, true);
      // Queue swept lead eye-beam right after flak if jet is still alive
      const prevUpd = t.update.bind(t);
      let firedBeam = false;
      t.update = dt => {
        prevUpd(dt);
        if (!firedBeam && jet.alive && t.action === 'none' && t.antiJetStats.flakFired > 0) {
          firedBeam = true;
          t.acquireTarget();
          t.eyebeamCooldown = 0;
          t.startEyeBeamCharge();
        }
      };
    });
    return { ...info, action: 'anti-jet' };
  }

  if (MODE === 'live-gunners') {
    // Live real-clock combat check!
    // Also inject a couple initial weak-spot shots from the gunners so the fight begins immediately
    await h.sleep(600);
    const startSnap = await page.evaluate(() => {
      const { t, gunners, V } = window.__tai;
      const g0 = gunners[0];
      if (g0) {
        // Seed initial incoming burst from the gunners behind TIAMAT (live outpost gunners keep firing organically after)
        const from = new V(g0.position.x, g0.position.y + 1.5, g0.position.z);
        for (let i = 0; i < 4; i++) t.onEnemyInfantryShot(from, 45, 0.2, 'minigun');
      }
      return {
        hp: Math.round(t.health),
        yawDeg: +(t.yaw * 180 / Math.PI).toFixed(1),
        gunnersAlive: gunners.filter(g => g.alive).length,
      };
    });
    await h.shot('live-0-start');

    const snaps = [];
    for (let step = 1; step <= 8; step++) {
      await h.sleep(1000);
      const s = await page.evaluate(() => {
        const { t, gunners, barks } = window.__tai;
        return {
          t: +window.__op2.ctx.time.elapsed.toFixed(1),
          hp: Math.round(t.health),
          act: t.action,
          yawDeg: +(t.yaw * 180 / Math.PI).toFixed(1),
          shield: t.shieldStatus,
          gunnersAlive: gunners.filter(g => g.alive).length,
          grudge: t.threat.getCurrentGrudge()?.subject ?? null,
          barks: barks.slice(-4),
        };
      });
      snaps.push(s);
      if (step === 2) await h.shot('live-1-react');
      if (step === 4) await h.shot('live-2-charge');
      if (step === 7) await h.shot('live-3-after');
    }
    const allBarks = await page.evaluate(() => window.__tai.barks);
    return { ...info, startSnap, snaps, barks: allBarks };
  }

  return info;
};
