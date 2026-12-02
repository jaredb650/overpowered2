// TIAMAT Upgrade Visual Proof Harness (rockets, rage, jet swat, head/eye tracking, idle antics, Roman scutum).
// Supports both high-res dpr 2 close-ups (tools/shot.mjs) and motion contact sheets (tools/sheet.mjs).
//
// Modes via TIAMAT_AI2_MODE:
//   closeups       High-res dpr 2 close-ups: scutum (stowed/front/3q), rage (calm/hot), talk-look, rocket-held
//   rocket-block   Contact sheet: enemy rocket in flight -> raised curved scutum blocks it in sparks
//   rocket-catch   Contact sheet: enemy rocket in flight -> snatched in siege claw -> held -> thrown back
//   rage-entry     Contact sheet: heavy hit below 30% HP -> vents & eyes blaze crimson -> aggressive surge
//   jet-swat       Contact sheet: low-passing enemy jet -> TIAMAT leaps high -> claws jet out of the sky
//   talk-look      Contact sheet: talking player moves left -> right, TIAMAT head & eyes track smoothly
//   idle-sit       Contact sheet: between waves -> walks to wrecked vehicle and sits on it
//   idle-kick      Contact sheet: between waves -> walks to fallen corpse and punts it across the range
//   idle-clean     Contact sheet: between waves -> inspects and scrapes siege claw blades with sparks
import * as steady from './lib/steady.mjs';

const SHEET = !!process.env.OP2_SHEET;
const MODE = process.env.TIAMAT_AI2_MODE ?? 'closeups';
const READY = "window.__op2?.game?.state === 'playing' && !!window.__lab";

export const before = async page => {
  if (!SHEET) await steady.install(page, { seed: 11 });
};

function setupBase([mode]) {
  const { ctx } = window.__op2;
  const lab = window.__lab;
  const V = ctx.player.position.constructor;
  const cam3 = ctx.render.camera;

  lab.settings.god = true;
  lab.settings.overlay = false;
  lab.settings.ai = 'off';
  lab.changed?.();

  const hide = document.createElement('style');
  hide.textContent = '#ui, .lab-aim, .lab-panel, .lab-hint { display: none !important; }';
  document.head.appendChild(hide);

  ctx.camera.update = () => {};
  ctx.viewmodel.update = () => {};
  ctx.viewmodel.root.visible = false;
  ctx.player.teleport(new V(-36, 0.1, -24));
  ctx.player.velocity?.set(0, 0, 0);
  ctx.enemies.killAll?.('lab');

  const Z0 = 14;
  const start = mode === 'jet-swat'
    ? new V(-10, 0, Z0)
    : mode === 'rocket-block' || mode === 'rocket-catch'
      ? new V(-14, 0, Z0)
      : new V(-10, 0, Z0);
  const yaw0 = Math.PI / 2; // facing +X; left arm/shield is -Z, right arm/vulcan is +Z

  const t = ctx.progression.callInsManager.tiamat;
  t.deploy(start, yaw0);
  t.setSectorConstraint(null);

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
    start: start.clone(),
    barks,
    camAt: new V(),
    camTo: new V(),
    camFn: null,
    jet: null,
    jetMesh: null,
    rocketeer: null,
    wreckCar: null,
    corpseTarget: null,
    talkPt: null,
  };
  window.__tai2 = tai;

  const setCam = (at, to, fov = 44) => {
    cam3.position.copy(at);
    cam3.lookAt(to);
    if (cam3.fov !== fov) {
      cam3.fov = fov;
      cam3.updateProjectionMatrix();
    }
    cam3.updateMatrixWorld();
  };
  tai.setCam = setCam;

  // Hook t.update to keep camera locked and advance jet proxy if present
  const origUpdate = t.update.bind(t);
  t.update = dt => {
    if (tai.jet && tai.jet.alive) {
      tai.jet.position.addScaledVector(tai.jet.velocity, dt);
      if (tai.jetMesh) tai.jetMesh.position.copy(tai.jet.position);
    }
    origUpdate(dt);
    if (tai.camFn) tai.camFn(dt);
  };

  // Prevent unscripted random combat interruptions on deterministic visual proofs
  if (mode !== 'rage-entry') {
    t.choosePrimaryAction = () => {};
    t.tryMobilePalmShot = () => {};
  }

  if (mode === 'rocket-block' || mode === 'rocket-catch') {
    const rocketeer = lab.spawner.place('rocketeer', new V(start.x + 22, 0, Z0), 'off');
    if (rocketeer) rocketeer.yaw = -Math.PI / 2;
    tai.rocketeer = rocketeer;
    t.rocketCatchChance = mode === 'rocket-catch' ? 1.0 : 0.0;
    tai.camFn = () => {
      const p = t.position;
      if (mode === 'rocket-block') {
        // Track TIAMAT from front-left 3/4 so the raised curved scutum & incoming rocket impact fill center frame
        tai.camAt.set(p.x + 5.6, 3.0, Z0 - 7.4);
        tai.camTo.set(p.x + 2.0, 2.2, Z0);
        setCam(tai.camAt, tai.camTo, 46);
      } else {
        // Clear open-lane diagonal view (fixed X near start so cover walls never occlude)
        tai.camAt.set(start.x + 7.2, 3.2, Z0 + 9.2);
        tai.camTo.set(start.x + 5.8, 2.2, Z0 - 0.2);
        setCam(tai.camAt, tai.camTo, 48);
      }
    };
  } else if (mode === 'rage-entry') {
    // Spawn a couple targets ahead so enraged TIAMAT surges aggressively once rage triggers
    for (let i = 0; i < 3; i++) {
      const g = lab.spawner.place('trooper', new V(start.x + 17 + i * 2.5, 0, Z0 + (i - 1) * 2.2), 'off');
      if (g) g.yaw = -Math.PI / 2;
    }
    tai.camFn = () => {
      const p = t.position;
      tai.camAt.set(p.x + 6.4, p.y + 3.1, p.z - 5.2);
      tai.camTo.set(p.x + 0.5, p.y + 2.3, p.z);
      setCam(tai.camAt, tai.camTo, 46);
    };
  } else if (mode === 'jet-swat') {
    // Build a high-contrast visible fighter jet passing low & fast overhead
    let sampleMesh = null;
    ctx.render.scene.traverse(o => { if (o.isMesh && !sampleMesh) sampleMesh = o; });
    const Mesh = sampleMesh.constructor;
    const MatCtor = sampleMesh.material.constructor;
    const Group = ctx.render.scene.children.find(o => o.isGroup)?.constructor ?? t.model.root.constructor;

    const jetGroup = new Group();
    const darkMat = new MatCtor();
    darkMat.color?.setHex?.(0x283440);
    if ('metalness' in darkMat) { darkMat.metalness = 0.65; darkMat.roughness = 0.3; }
    const stripeMat = new MatCtor();
    stripeMat.color?.setHex?.(0xd94426);
    const glowMat = new MatCtor();
    glowMat.color?.setHex?.(0xff6622);
    if ('emissive' in glowMat) { glowMat.emissive.setHex(0xff5511); glowMat.emissiveIntensity = 4.5; }

    let boxGeo = null;
    t.model.root.traverse(o => { if (!boxGeo && o.isMesh && o.geometry?.type === 'BoxGeometry') boxGeo = o.geometry; });
    if (!boxGeo) boxGeo = t.model.palmOrbGeo;

    const fuse = new Mesh(boxGeo, darkMat);
    fuse.scale.set(1.5, 0.85, 8.8);
    jetGroup.add(fuse);
    const wing = new Mesh(boxGeo, darkMat);
    wing.scale.set(9.2, 0.24, 3.0);
    wing.position.set(0, -0.05, 0.4);
    jetGroup.add(wing);
    const stripe = new Mesh(boxGeo, stripeMat);
    stripe.scale.set(9.3, 0.28, 0.6);
    stripe.position.set(0, 0.02, 0.8);
    jetGroup.add(stripe);
    const tail = new Mesh(boxGeo, darkMat);
    tail.scale.set(0.24, 2.4, 2.0);
    tail.position.set(0, 1.2, 3.3);
    jetGroup.add(tail);
    const burner = new Mesh(t.model.palmOrbGeo, glowMat);
    burner.scale.set(0.75, 0.75, 2.2);
    burner.position.set(0, 0, 4.8);
    jetGroup.add(burner);

    // Jet sweeps from -X to +X right across TIAMAT at 11.5 m altitude!
    jetGroup.position.set(start.x - 36, 11.5, Z0 - 3.5);
    jetGroup.rotation.y = -Math.PI / 2; // nose pointing +X
    ctx.render.scene.add(jetGroup);
    tai.jetMesh = jetGroup;

    const jet = {
      team: 'enemy',
      alive: true,
      disposed: false,
      health: 500,
      maxHealth: 500,
      position: jetGroup.position.clone(),
      velocity: new V(36, 0, 0),
      hits: [],
      applyDamage(amount, point, source) {
        this.hits.push({ amount, source, t: +ctx.time.elapsed.toFixed(2) });
        this.health -= amount;
        if (this.health <= 0 && this.alive) {
          this.alive = false;
          ctx.fx.explosion?.(this.position, 2.8, 0xff6a24);
          ctx.fx.ring?.(this.position, 14, 0xffaa44);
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
      // Wide low-angle heroic camera inside south wall framing ground + 12 m sky intercept
      tai.camAt.set(start.x + 2.5, 4.0, 24.0);
      tai.camTo.set(p.x + 2.0, Math.max(4.6, p.y + 4.0), Z0 - 2.0);
      setCam(tai.camAt, tai.camTo, 60);
    };
  } else if (mode === 'talk-look') {
    // Keep player close so TIAMAT stands calm and turns head & eyes to follow talkLookPoint()
    ctx.player.teleport(new V(start.x + 4.5, 0.1, Z0 - 4.0));
    tai.talkPt = new V(start.x + 4.5, 2.2, Z0 - 5.5);
    t.radio.talkLookPoint = () => tai.talkPt;
    tai.camFn = () => {
      const p = t.position;
      tai.camAt.set(p.x + 4.8, p.y + 3.05, p.z + 0.6);
      tai.camTo.set(p.x + 0.2, p.y + 2.95, p.z);
      setCam(tai.camAt, tai.camTo, 34);
    };
  } else if (mode === 'idle-sit') {
    ctx.player.teleport(new V(start.x - 4.0, 0.1, Z0 - 4.0));
    // Spawn and immediately wreck a humvee right next to TIAMAT so he walks over & sits on the wreck!
    const car = ctx.enemies.vehicles.spawnGround('humvee', {
      x: start.x + 4.6,
      y: 0,
      z: Z0 - 0.6,
      route: [],
      tag: null,
      crew: [],
      crewTag: null,
      holds: false,
      holdYaw: Math.PI * 0.35,
      parked: true,
    });
    if (car) {
      const hit = { part: null, distance: 0, point: new V() };
      car.nearest(car.position, hit);
      if (hit.part) car.take(99999, hit.part, 'lab', car.position);
      tai.wreckCar = car;
    }
    tai.camFn = () => {
      const p = t.position;
      // Front-3/4 unobstructed view showing TIAMAT perched directly against the wrecked humvee
      tai.camAt.set(start.x - 3.6, 2.3, Z0 + 5.8);
      tai.camTo.set(p.x + 0.9, 1.4, Z0 - 0.3);
      setCam(tai.camAt, tai.camTo, 44);
    };
  } else if (mode === 'idle-kick') {
    ctx.player.teleport(new V(start.x - 4.0, 0.1, Z0 - 4.0));
    // Place an enemy right ahead and drop it into a real ragdoll corpse so TIAMAT walks up and punts it
    const victim = lab.spawner.place('trooper', new V(start.x + 3.6, 0, Z0), 'off');
    if (victim) {
      ctx.enemies.applyDamage(victim, {
        amount: 9999,
        point: victim.position.clone().add(new V(0, 1.2, 0)),
        dir: new V(1, 0.1, 0),
        source: 'rifle',
        hit: 'chest',
      });
    }
    tai.camFn = () => {
      const p = t.position;
      tai.camAt.set(start.x + 5.8, 2.5, Z0 + 7.8);
      tai.camTo.set(p.x + 2.8, 1.4, Z0);
      setCam(tai.camAt, tai.camTo, 48);
    };
  } else if (mode === 'idle-clean') {
    ctx.player.teleport(new V(start.x - 4.0, 0.1, Z0 - 4.0));
    tai.camFn = () => {
      const p = t.position;
      tai.camAt.set(p.x + 4.4, p.y + 2.5, p.z - 3.6);
      tai.camTo.set(p.x + 0.3, p.y + 2.35, p.z - 0.3);
      setCam(tai.camAt, tai.camTo, 40);
    };
  } else {
    // closeups mode
    ctx.player.teleport(new V(start.x - 5.0, 0.1, Z0 - 4.0));
    tai.camFn = () => {
      const p = t.position;
      setCam(new V(p.x + 5.2, p.y + 2.4, p.z - 3.6), new V(p.x + 0.2, p.y + 2.2, p.z - 0.5), 40);
    };
  }

  return { mode, hasChar: !!t.model.char, hasShieldRig: !!t.model.shieldRig };
}

export default async (page, h0) => {
  const h = SHEET ? h0 : steady.helpers(page, h0);
  await steady.ready(page, { until: READY });

  const info = await page.evaluate(setupBase, [MODE]);

  if (MODE === 'closeups') {
    await steady.frames(page, 40);

    // 1. Stowed curved scutum close-up on his LEFT forearm (computed directly from t.yaw so it's always claw-side!)
    await page.evaluate(() => {
      const { t, setCam, V } = window.__tai2;
      t.triggerShield(false);
      window.__tai2.camFn = () => {
        const p = t.position;
        const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw);
        const lx = Math.cos(t.yaw), lz = -Math.sin(t.yaw); // +X local = left arm!
        setCam(
          new V(p.x + fx * 3.0 + lx * 3.1, p.y + 2.35, p.z + fz * 3.0 + lz * 3.1),
          new V(p.x + fx * 0.2 + lx * 0.75, p.y + 2.0, p.z + fz * 0.2 + lz * 0.75),
          36,
        );
      };
    });
    await steady.frames(page, 12);
    await h.shot('scutum-stowed');

    // 2. Deployed curved scutum — front view (crimson field, umbo, bevelled rim, thin inset glow lines)
    await page.evaluate(() => {
      const { t, setCam, V } = window.__tai2;
      t.triggerShield(true, new V(t.position.x + 14, 1.8, t.position.z));
      window.__tai2.camFn = () => {
        const p = t.position;
        setCam(new V(p.x + 5.2, p.y + 2.35, p.z - 0.6), new V(p.x + 0.55, p.y + 2.15, p.z - 0.15), 36);
      };
    });
    await steady.frames(page, 34);
    await page.evaluate(() => {
      const { t, V } = window.__tai2;
      const from = new V(t.position.x + 14, 2.1, t.position.z);
      for (let i = 0; i < 6; i++) t.takeDamage(30, from, 'rifle');
    });
    await steady.frames(page, 4);
    await h.shot('scutum-front');

    // 3. Deployed curved scutum — dramatic 3/4 view emphasizing cylindrical Roman wrap curvature
    await page.evaluate(() => {
      const { t, setCam, V } = window.__tai2;
      window.__tai2.camFn = () => {
        const p = t.position;
        setCam(new V(p.x + 4.1, p.y + 2.6, p.z - 4.5), new V(p.x + 0.35, p.y + 2.15, p.z - 0.2), 38);
      };
    });
    await steady.frames(page, 4);
    await h.shot('scutum-3q');

    // 4. Calm vs Rage close-ups (front-3/4 showing eyes + chest/shoulder weak spots)
    await page.evaluate(() => {
      const { t, setCam, V } = window.__tai2;
      t.triggerShield(false);
      t.setRageForced(false);
      window.__tai2.camFn = () => {
        const p = t.position;
        t.yaw = Math.PI / 2;
        setCam(new V(p.x + 4.6, p.y + 2.95, p.z + 1.8), new V(p.x + 0.1, p.y + 2.55, p.z), 38);
      };
    });
    await steady.frames(page, 28);
    await h.shot('rage-calm');

    await page.evaluate(() => {
      const { t } = window.__tai2;
      t.setRageForced(true);
    });
    await steady.frames(page, 36); // let rage intensity ramp to 1.0
    const rageStatus = await page.evaluate(() => window.__tai2.t.rageStatus);
    await h.shot('rage-hot');

    // 5. Talk-look close-up (head & eyes turned to talking player on his left, weapons relaxed)
    await page.evaluate(() => {
      const { t, setCam, V } = window.__tai2;
      t.setRageForced(false);
      const talkPt = new V(t.position.x + 2.8, 2.0, t.position.z - 6.0);
      t.radio.talkLookPoint = () => talkPt;
      window.__tai2.camFn = () => {
        const p = t.position;
        t.yaw = Math.PI / 2;
        setCam(new V(p.x + 4.8, p.y + 3.05, p.z - 0.8), new V(p.x + 0.1, p.y + 2.9, p.z - 0.1), 34);
      };
    });
    await steady.frames(page, 36);
    const headLook = await page.evaluate(() => ({
      yawDeg: +(window.__tai2.t.model.headLookYaw * 180 / Math.PI).toFixed(1),
      pitchDeg: +(window.__tai2.t.model.headLookPitch * 180 / Math.PI).toFixed(1),
    }));
    await h.shot('talk-look');

    // 6. Held rocket close-up computed from t.yaw front-left so the siege claw & rocket are dead-center foreground!
    await page.evaluate(() => {
      const { t, setCam, V } = window.__tai2;
      t.radio.talkLookPoint = () => null;
      t.triggerRocketCatch(new V(t.position.x + 18, 2.2, t.position.z), 'rocketeer', 150, true);
      window.__tai2.camFn = () => {
        const p = t.position;
        const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw);
        const lx = Math.cos(t.yaw), lz = -Math.sin(t.yaw);
        setCam(
          new V(p.x + fx * 3.8 + lx * 3.1, p.y + 2.7, p.z + fz * 3.8 + lz * 3.1),
          new V(p.x + fx * 1.1 + lx * 0.45, p.y + 2.4, p.z + fz * 1.1 + lz * 0.45),
          38,
        );
      };
    });
    await steady.frames(page, 20); // mid-hold beat of rocket_catch
    const rocketHeld = await page.evaluate(() => ({
      action: window.__tai2.t.action,
      heldVisible: !!window.__tai2.t.model.root.getObjectByName('tiamat_held_rocket')?.visible,
    }));
    await h.shot('rocket-held');

    return { ...info, rageStatus, headLook, rocketHeld };
  }

  if (MODE === 'rocket-block') {
    await steady.frames(page, 36);
    await page.evaluate(() => {
      const { t, V, Z0 } = window.__tai2;
      const from = new V(t.position.x + 17, 2.15, Z0);
      // Fire a real visible enemy rocket right at TIAMAT
      window.__op2.ctx.combat.spawnProjectile({
        origin: from,
        velocity: new V(-20, 0, 0),
        kind: 'rocket',
        team: 'enemy',
        source: 'rocketeer_rpg',
        damage: 140,
        lifetime: 4,
        homing: 0,
        size: 1.35,
        explosion: { radius: 7, damage: 140, kind: 'rocket', selfDamage: 0, playerPush: 0 },
      });
    });
    return { ...info, action: 'rocket-block' };
  }

  if (MODE === 'rocket-catch') {
    await steady.frames(page, 36);
    await page.evaluate(() => {
      const { t, V, Z0 } = window.__tai2;
      const from = new V(t.position.x + 16, 2.2, Z0);
      window.__op2.ctx.combat.spawnProjectile({
        origin: from,
        velocity: new V(-26, 0, 0),
        kind: 'rocket',
        team: 'enemy',
        source: 'rocketeer_rpg',
        damage: 160,
        lifetime: 4,
        homing: 0,
        size: 1.35,
        explosion: { radius: 7.5, damage: 160, kind: 'rocket', selfDamage: 0, playerPush: 0 },
      });
    });
    return { ...info, action: 'rocket-catch' };
  }

  if (MODE === 'rage-entry') {
    await steady.frames(page, 32);
    await page.evaluate(() => {
      const { t, V } = window.__tai2;
      // Drop TIAMAT past 30% HP to trigger organic rage entry!
      t.takeDamage(t.maxHealth * 1.15, new V(t.position.x + 16, 2.0, t.position.z), 'tank_gun');
    });
    return { ...info, action: 'rage-entry' };
  }

  if (MODE === 'jet-swat') {
    await steady.frames(page, 28);
    await page.evaluate(() => {
      const { t, jet } = window.__tai2;
      t.triggerJetSwat(jet, true);
    });
    return { ...info, action: 'jet-swat' };
  }

  if (MODE === 'talk-look') {
    await steady.frames(page, 32);
    // Sweep talkLookPoint from TIAMAT's left (-Z) across to his right (+Z) so sheet shows smooth head/eye tracking
    await page.evaluate(() => {
      const { t, V, Z0 } = window.__tai2;
      const tStart = window.__op2.ctx.time.elapsed;
      const prevUpd = t.update.bind(t);
      t.update = dt => {
        const tau = window.__op2.ctx.time.elapsed - tStart;
        const u = Math.min(1, Math.max(0, tau / 1.4));
        const zOff = -6.0 + u * 12.0; // -6 -> +6 across TIAMAT's face
        window.__tai2.talkPt.set(t.position.x + 3.6, 1.9 + Math.sin(u * Math.PI) * 0.8, Z0 + zOff);
        prevUpd(dt);
      };
    });
    return { ...info, action: 'talk-look' };
  }

  if (MODE === 'idle-sit') {
    // Let wrecked humvee finish secondary cook-off before TIAMAT walks over and sits on it
    await steady.frames(page, 180);
    await page.evaluate(() => {
      window.__tai2.t.triggerIdleAntic('sit', true);
    });
    return { ...info, action: 'idle-sit' };
  }

  if (MODE === 'idle-kick') {
    // Let corpse settle on the ground before triggering kick
    await steady.frames(page, 54);
    await page.evaluate(() => {
      window.__tai2.t.triggerIdleAntic('kick', true);
    });
    return { ...info, action: 'idle-kick' };
  }

  if (MODE === 'idle-clean') {
    await steady.frames(page, 36);
    await page.evaluate(() => {
      window.__tai2.t.triggerIdleAntic('clean', true);
    });
    return { ...info, action: 'idle-clean' };
  }

  return info;
};
