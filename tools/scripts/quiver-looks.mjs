// The Quiver's mods in the viewmodel sandbox: first person at the hip, the reload, close cameras round the launcher, and the
// shop studio, for the bare launcher, each mod alone and the combinations.
//   node tools/shot.mjs --port <yours> --dpr 2 --w 1440 --h 900 --wait 4000 \
//     --url "/?sandbox=viewmodels&manual=1&engine=1&weapon=quiver" --script tools/scripts/quiver-looks.mjs --out tools/out/quiver-looks/x.png
// QL_FITS=bare,six,sam picks the fits (default: all); QL_VIEWS=fp,studio,close,reload picks the pictures;
// QL_CAMS=left,front picks the close cameras; QL_ADHOC="name=quiverSix+quiverWide" adds a fit of your own.
// The six-tube pod's arrangement is the page's `&six=twin|comb|ring` (src/weapons/viewmodels/models/quiver.ts).
export const FITS = {
  bare: [],
  cluster: ['quiverCluster'],
  tandem: ['quiverTandem'],
  fuse: ['quiverFuse'],
  flechette: ['quiverFlechette'],
  six: ['quiverSix'],
  micro: ['quiverMicro'],
  sam: ['quiverSam'],
  mirv: ['quiverMirv'],
  wide: ['quiverWide'],
  spotter: ['quiverSpotter'],
  sprint: ['quiverSprint'],
  loiter: ['quiverLoiter'],
  top: ['quiverTop'],
  overcharge: ['quiverOvercharge'],
  braid: ['quiverBraid'],
  airburst: ['quiverAirburst'],
  thermo: ['quiverThermo'],
  napalm: ['quiverNapalm'],
  arc: ['quiverArc'],
  cryo: ['quiverCryo'],
  gravity: ['quiverGravity'],
  acid: ['quiverAcid'],
  ring: ['quiverRing'],
  line: ['quiverLine'],
  skim: ['quiverSkim'],
  ram: ['quiverRam'],
  wire: ['quiverWire'],
  radar: ['quiverRadar'],
  chain: ['quiverChain'],
  volley: ['quiverVolley'],
  feed: ['quiverFeed'],
  scorch: ['quiverScorch'],
  kicker: ['quiverKicker'],
  // Fully fitted: one mod a part.
  'combo-hunter': ['quiverSix', 'quiverWide', 'quiverSprint', 'quiverOvercharge', 'quiverMirv', 'quiverBraid', 'quiverTandem'],
  'combo-siege': ['quiverSpotter', 'quiverTop', 'quiverOvercharge', 'quiverMirv', 'quiverAirburst', 'quiverCluster'],
  'combo-swarm': ['quiverMicro', 'quiverWide', 'quiverLoiter', 'quiverOvercharge', 'quiverAirburst', 'quiverFlechette'],
  'combo-storm': ['quiverSix', 'quiverArc', 'quiverRing', 'quiverRam', 'quiverRadar', 'quiverChain', 'quiverVolley', 'quiverFeed', 'quiverScorch'],
  'combo-well': ['quiverGravity', 'quiverLine', 'quiverSkim', 'quiverWire', 'quiverChain', 'quiverVolley', 'quiverFeed', 'quiverKicker'],
  'combo-pest': ['quiverMicro', 'quiverAcid', 'quiverRing', 'quiverRam', 'quiverWire', 'quiverChain', 'quiverVolley', 'quiverFeed', 'quiverScorch'],
  'combo-absurd': ['quiverSam', 'quiverThermo', 'quiverLine', 'quiverRam', 'quiverRadar', 'quiverChain', 'quiverVolley', 'quiverFeed', 'quiverKicker'],
  'combo-sam': ['quiverSam', 'quiverSpotter', 'quiverSprint', 'quiverOvercharge', 'quiverFuse'],
};

/** Rounds in the launcher for a fit: what the game's row will say (the sandbox has no weapon rows). */
export function magOf(mods) {
  if (mods.includes('quiverSam')) return 1;
  if (mods.includes('quiverMicro')) return 24;
  if (mods.includes('quiverSix')) return 6;
  return 4;
}

// Cameras in the gun's frame (eye, target, both model-space metres). The block's middle is 0.098 over the grip.
const CAMS = {
  left: [[-0.95, 0.16, -0.14], [0, 0.07, -0.14]],
  right: [[0.95, 0.16, -0.14], [0, 0.07, -0.14]],
  front: [[-0.2, 0.2, -0.95], [0, 0.09, -0.4]],
  face: [[-0.05, 0.12, -0.92], [0, 0.098, -0.5]],
  'front-left': [[-0.5, 0.26, -0.86], [0, 0.08, -0.3]],
  'front-right': [[0.5, 0.26, -0.86], [0, 0.08, -0.3]],
  'rear-left': [[-0.5, 0.3, 0.6], [0, 0.08, -0.05]],
  'rear-right': [[0.5, 0.3, 0.6], [0, 0.08, -0.05]],
  top: [[-0.05, 0.9, -0.1], [0, 0.1, -0.14]],
  under: [[-0.3, -0.5, -0.5], [0, 0.06, -0.2]],
  // Close on the left flank, where the seeker sits, and on the tail.
  flank: [[-0.4, 0.2, -0.36], [-0.06, 0.1, -0.12]],
  tail: [[-0.22, 0.22, 0.52], [0, 0.09, 0.14]],
  nose: [[-0.2, 0.17, -0.8], [0, 0.098, -0.48]],
};

export default async function quiverLooks(page, helpers) {
  await page.waitForFunction(() => !!window.__vm, { timeout: 60000 });
  const step = seconds => page.evaluate(value => window.__vm.step(value), seconds);
  const shot = async name => { await helpers.sleep(80); await helpers.shot(name); };
  const fits = { ...FITS };
  for (const pair of (process.env.QL_ADHOC ?? '').split(';').filter(Boolean)) {
    const [name, list] = pair.split('=');
    fits[name] = (list ?? '').split('+').filter(Boolean);
  }
  const sets = process.env.QL_FITS ? process.env.QL_FITS.split(',') : Object.keys(fits);
  const only = (process.env.QL_VIEWS ?? 'fp,studio').split(',');
  const tag = process.env.QL_TAG ? `-${process.env.QL_TAG}` : '';
  const charge = Number(process.env.QL_CHARGE ?? 0);
  const marks = Number(process.env.QL_MARKS ?? 0);
  const fit = ids => page.evaluate(([list, mag, level, lk]) => {
    const view = window.__vm;
    const w = view.fakeWeapons;
    w.fitted = new Set(list);
    w.fittedVersion = (w.fittedVersion ?? 0) + 1;
    view.ammo.magSize = mag;
    view.ammo.mag = mag;
    view.rig.setCharge(lk / mag);
    window.__quiverCharge?.(level);
  }, [ids, magOf(ids), charge, marks]);
  await page.evaluate(async () => {
    const view = window.__vm;
    view.ctx.render.renderer.setPixelRatio(2);
    const hook = await import('/src/weapons/viewmodels/models/quiverSpec.ts').catch(() => null);
    window.__quiverCharge = hook?.setQuiverOvercharge;
  });
  const equip = async () => {
    await page.evaluate(() => window.__vm.rig.equip('quiver', 0.01));
    await step(0.8);
  };
  const out = {};

  if (only.includes('fp')) {
    for (const label of sets) {
      await fit(fits[label]);
      await equip();
      await shot(`${label}-fp${tag}`);
    }
  }

  if (only.includes('reload')) {
    // Stills through the reload, the clock stepped to each.
    const at = (process.env.QL_RELOAD ?? '0.2,0.34,0.5,0.66,0.84,0.93').split(',').map(Number);
    for (const label of sets) {
      await fit(fits[label]);
      await equip();
      const seconds = 2.4;
      await page.evaluate(s => { window.__vm.ammo.mag = 0; window.__vm.rig.reload(s); }, seconds);
      let t = 0;
      for (const p of at) {
        await step(p * seconds - t);
        t = p * seconds;
        await shot(`${label}-reload-${String(Math.round(p * 100)).padStart(2, '0')}${tag}`);
      }
      await step(seconds - t + 0.4);
    }
  }

  if (only.includes('close')) {
    const cams = process.env.QL_CAMS ? process.env.QL_CAMS.split(',') : ['left', 'front-left', 'rear-left', 'face'];
    for (const label of sets) {
      await fit(fits[label]);
      await equip();
      for (const name of cams) {
        const [eye, target] = CAMS[name];
        await page.evaluate(([e, t]) => {
          const view = window.__vm;
          const root = view.rig.allDefs.quiver.model.root;
          root.updateMatrixWorld(true);
          const cam = view.ctx.render.viewCamera;
          window.__camSaved ??= { p: cam.position.clone(), q: cam.quaternion.clone(), update: view.rig.update.bind(view.rig) };
          const eyeW = root.localToWorld(root.position.clone().set(...e));
          const targetW = root.localToWorld(root.position.clone().set(...t));
          view.rig.update = () => { window.__camSaved.update(); cam.position.copy(eyeW); cam.lookAt(targetW); cam.updateMatrixWorld(); };
        }, [eye, target]);
        await step(0.05);
        await shot(`${label}-close-${name}${tag}`);
      }
      await page.evaluate(() => {
        const view = window.__vm;
        const s = window.__camSaved;
        if (!s) return;
        view.rig.update = s.update;
        const cam = view.ctx.render.viewCamera;
        cam.position.copy(s.p);
        cam.quaternion.copy(s.q);
        cam.updateMatrixWorld();
        delete window.__camSaved;
      });
    }
  }

  if (only.some(v => v.startsWith('studio'))) {
    await page.evaluate(async () => {
      const view = window.__vm;
      const { GunStage } = await import('/src/ui/backdrop/gunstage.ts');
      const stage = new GunStage({ ...view.ctx, viewmodel: view.rig });
      stage.active = true;
      stage.update(0);
      window.__stage = stage;
    });
    // The turntable at a yaw and a tilt, the camera zoomed so the launcher fills the picture (the shop frames it small, beside
    // its panel). `shop` leaves the shop's own framing alone.
    const turn = (yaw, pitch = 0.12, zoom = 2.1) => page.evaluate(([y, p, z]) => {
      const stage = window.__stage;
      stage.turntable.rotation.set(p, y, 0);
      stage.turntable.updateMatrixWorld(true);
      const c = stage.camera;
      c.setViewOffset(innerWidth, innerHeight, 0, 0, innerWidth, innerHeight);
      c.zoom = z;
      c.updateProjectionMatrix();
      window.__vm.ctx.render.render();
    }, [yaw, pitch, zoom]);
    const views = {
      // Side on from the left, the side the shooter's seeker and screens are on; the right; a front quarter; from behind and above.
      left: [Math.PI / 2, 0.12],
      right: [-Math.PI / 2, 0.12],
      quarter: [Math.PI / 2 - 0.85, 0.3],
      'quarter-right': [-Math.PI / 2 + 0.85, 0.3],
      rear: [Math.PI / 2 + 0.9, 0.34],
      behind: [0.3, 0.5],
    };
    const want = process.env.QL_STUDIO ? process.env.QL_STUDIO.split(',') : ['left', 'quarter'];
    const zoom = Number(process.env.QL_ZOOM ?? 2.1);
    for (const label of sets) {
      await page.evaluate(list => window.__stage.show('quiver', new Set(list)), fits[label]);
      if (only.includes('studio-shop')) {
        // As the shop frames it: side on, right of the list.
        await page.evaluate(() => {
          const stage = window.__stage;
          stage.turntable.rotation.set(0.12, -Math.PI / 2, 0);
          const c = stage.camera;
          c.clearViewOffset();
          c.zoom = 1;
          c.updateProjectionMatrix();
          stage.update(0);
          window.__vm.ctx.render.render();
        });
        await shot(`${label}-studio-shop${tag}`);
      }
      if (!only.includes('studio')) continue;
      for (const name of want) {
        await turn(views[name][0], views[name][1], zoom);
        await shot(`${label}-studio-${name}${tag}`);
      }
    }
  }
  out.cost = await page.evaluate(() => {
    const model = window.__vm.rig.allDefs.quiver.model;
    return { triangles: model.triangles, draws: model.draws };
  });
  return out;
}
