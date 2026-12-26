// The Distraint Frame's arm guns, up close: each pair in the cab (with and without its consoles), the chase view, at the ends of
// its aim, and in the garage's own preview from four sides. For before and after pictures of a gun model.
//   MECH_ARMS   pairs to fit, left:right (default vulcan30L:vulcan30R,howitzerL:howitzerR)
//   MECH_VIEWS  of cab,bare,chase,aim,garage (default all), legs (hard down and up), cycle and
//               fire (a howitzer's shot and reload, 12 pictures each). MECH_PAINT a livery part id such as paintHazard; MECH_TAG goes in front of every name
//   node tools/shot.mjs --port 5292 --url "/?map=range&frame=1" --script tools/scripts/mech-guns.mjs --wait 0 --timeout 400 --dpr 2 --w 1440 --h 900 --out tools/out/mech-guns/x.png
import * as steady from './lib/steady.mjs';

const ARMS = (process.env.MECH_ARMS ?? 'vulcan30L:vulcan30R,howitzerL:howitzerR').split(',');
const VIEWS = (process.env.MECH_VIEWS ?? 'cab,bare,chase,aim,garage').split(',');
const TAG = process.env.MECH_TAG ? `${process.env.MECH_TAG}-` : '';
const PAINT = process.env.MECH_PAINT ?? 'paintBureau';
/** Turntable yaw, camera pitch, distance, target height and how far to its side the camera stands. */
const GARAGE = {
  front: [Math.PI - 0.5, 0.1, 12, 3.7], side: [Math.PI / 2, 0.05, 12, 3.6, -2.2],
  back: [0.6, 0.3, 11, 3.9], close: [Math.PI / 2 + 0.75, 0.3, 8, 3.5, -1.6],
};
/** Seconds into a howitzer's shot and reload. */
const CYCLE = [0.03, 0.06, 0.24, 0.4, 0.6, 0.72, 0.9, 1.1, 1.3, 1.42, 1.64, 1.94];
const CYCLE_VIEW = [Math.PI - 1.0, 0.42, 8.5, 3.6, -1.4];

export const before = page => steady.install(page, { seed: 1 });

export default async function mechGuns(page, h0) {
  const h = steady.helpers(page, h0);
  await steady.ready(page);
  for (let i = 0; i < 40; i++) {
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing' && window.__op2.ctx.progression.frame?.occupied)) break;
    await steady.frames(page, 30);
  }
  await steady.frames(page, 400);
  for (const pair of ARMS) {
    const [leftArm, rightArm] = pair.split(':');
    const name = `${TAG}${leftArm.replace(/L$/, '')}${leftArm.slice(0, -1) === rightArm.slice(0, -1) ? '' : `-${rightArm.replace(/R$/, '')}`}`;
    await page.evaluate(([leftArm, rightArm, paint]) => {
      const { ctx } = window.__op2, f = ctx.progression.frame;
      const loadout = { leftArm, rightArm, shoulders: ['pod6'], legs: 'legsStandard', cockpit: 'cockpitStandard', engine: 'engineStandard', paint };
      window.F = f;
      window.kit = loadout;
      f.board(f.walker.feet.clone(), 0, Infinity, false, loadout);
      window.look = (yaw, pitch, third) => {
        f.setThirdPerson(third);
        const s = ctx.progression.callInsManager.seats.seat;
        s.yaw = yaw; s.pitch = pitch;
      };
      window.consoles = on => {
        ctx.render.viewScene.getObjectByName('frame.instruments')?.traverse(o => o.layers.set(on ? 0 : 31));
      };
    }, [leftArm, rightArm, PAINT]);
    await steady.frames(page, 400);
    const take = async (label, yaw, pitch, third, consoles = true) => {
      await page.evaluate(a => { window.look(a[0], a[1], a[2]); window.consoles(a[3]); }, [yaw, pitch, third, consoles]);
      await steady.frames(page, 60);
      await h.shot(`${name}-${label}`);
    };
    if (VIEWS.includes('cab')) await take('cab', 0, 0, false);
    if (VIEWS.includes('bare')) await take('bare', 0, 0, false, false);
    if (VIEWS.includes('chase')) { await take('chase', 0, 0, true); await take('chase-over', 0.35, -0.62, true); }
    if (VIEWS.includes('aim')) {
      for (const [label, yaw, pitch] of [['down', 0, -1.2], ['up', 0, 1.0], ['across', 0.9, -0.3]]) {
        await take(`cab-${label}`, yaw, pitch, false, false);
        await take(`chase-${label}`, yaw, pitch, true);
      }
    }
    if (VIEWS.includes('garage')) {
      for (const [label, view] of Object.entries(GARAGE)) {
        await studio(page, view);
        await h.shot(`${name}-garage-${label}`);
        await studioGone(page);
      }
    }
    // Hard down and hard up over the legs, which no camera in the game can see.
    if (VIEWS.includes('legs')) {
      for (const [label, tilt] of [['down', -1.28], ['up', 1.12]]) {
        for (const [side, view] of [['front', [Math.PI - 0.6, 0.05, 13, 3]], ['side', [Math.PI / 2, 0.05, 13, 3]]]) {
          await studio(page, view, null, tilt);
          await h.shot(`${name}-legs-${label}-${side}`);
          await studioGone(page);
        }
      }
    }
    // A howitzer's whole reload in the studio light, from outside.
    if (VIEWS.includes('cycle')) {
      for (const t of CYCLE) {
        await studio(page, CYCLE_VIEW, t);
        await h.shot(`${name}-cycle-${t.toFixed(2)}`);
        await studioGone(page);
      }
    }
    // The same shot and reload live in the cab, from the trigger on.
    if (VIEWS.includes('fire')) {
      await page.evaluate(() => { window.look(0, -0.05, false); window.consoles(false); });
      await steady.frames(page, 60);
      await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
      await steady.frames(page, 2);
      await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
      let at = 0.03;
      for (const t of CYCLE) {
        const n = Math.round((t - at) / 0.016);
        if (n > 0) { await steady.frames(page, n); at += n * 0.016; }
        await h.shot(`${name}-fire-${t.toFixed(2)}`);
      }
    }
  }
}

/** The garage's own preview over the whole page, with the camera at `view`; `t` seconds into a howitzer's reload if given. */
function studio(page, view, t = null, tilt = null) {
  return page.evaluate(async ([[yaw, pitch, zoom, y, x = 0], t, tilt]) => {
    const { FramePreview } = await import('/src/ui/screens/framePreview.ts');
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#000';
    document.body.append(box);
    const p = window.preview = new FramePreview();
    p.mount(box, window.kit);
    p.updateCamera = () => {
      p.camera.position.set(x, y + Math.sin(pitch) * zoom, Math.cos(pitch) * zoom);
      p.camera.lookAt(x, y, 0);
    };
    if (t !== null) {
      const { howitzerRecoil } = await import('/src/frame/models/howitzer105.ts');
      p.animatePreviewArm = gun => { gun.setActive(t / 2.1); gun.recoil(howitzerRecoil(t)); };
    }
    if (tilt !== null) {
      const gunOf = p.rack.gun.bind(p.rack);
      p.rack.gun = (...a) => {
        const gun = gunOf(...a);
        if (!gun.tilted) {
          const { snap, point } = gun;
          Object.assign(gun, { tilted: true, snap: yaw => snap.call(gun, yaw, tilt), point: (at, yaw, _, dt) => point.call(gun, at, yaw, tilt, dt) });
        }
        return gun;
      };
    }
    p.yaw = yaw;
    p.update(0);
    p.renderer.render(p.scene, p.camera);
    const img = new Image();
    img.src = box.querySelector('canvas').toDataURL();
    img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    await img.decode();
    box.append(img);
  }, [view, t, tilt]);
}

const studioGone = page => page.evaluate(() => { window.preview.dispose(); document.body.lastElementChild.remove(); });
