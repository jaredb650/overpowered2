// The Elite survival behaviours on film. SV picks one: roll, foam, drag, execution, mercy. Works with tools/clip.mjs (sound,
// real time) and tools/sheet.mjs (frame by frame on a frozen clock).
//
//   SV_CLIP=1 SV=roll node tools/clip.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&autostart=1" --w 1440 --h 900 --dpr 2 \
//     --script tools/scripts/elite-survival-clip.mjs --seconds 5 --out <mp4>
//   SV=roll node tools/sheet.mjs --port <yours> --url "..." --script tools/scripts/elite-survival-clip.mjs --frames 24 --every 100 \
//     --out <png>
import { stage } from './elite-survival-stage.mjs';

const SCENES = {
  // One rifleman catches, drops, rolls it out and gets back up.
  roll: {
    setup() {
      window.__spare();
      const men = window.__deploy(['elite_trooper', 'elite_smg'], [[0, 7.5], [4.5, 11]]);
      for (const e of men) window.__soldier(e).sees = false;
      window.__men = men;
      window.__view([2.3, 5.2, 1.75], [-0.2, 7.5, 0.5]);
    },
    go() { window.__sys().fire.light(window.__soldier(window.__men[0]), 6); },
  },
  // A man on his third burn is held still while the Corpsman foams him.
  foam: {
    setup() {
      const { ctx } = window.__op2;
      window.__spare();
      ctx.enemies.outpost.elite.adapt('fire', true);
      const men = window.__deploy(['elite_trooper', 'elite_warden'], [[-0.6, 7.5], [3.6, 8.6]]);
      window.__men = men;
      const s = window.__soldier(men[0]);
      s.elite.survival.thermalIntegrity = 40;
      s.elite.survival.stage = 1;
      window.__view([1.0, 4.4, 1.65], [1.0, 8.2, 0.95]);
    },
    go() { window.__sys().fire.light(window.__soldier(window.__men[0]), 6); },
  },
  // A rifleman goes down: the shield plants in front, the Corpsman hauls him back and patches him up.
  drag: {
    setup() {
      window.__spare();
      const men = window.__deploy(['elite_riot', 'elite_warden', 'elite_trooper', 'elite_smg'], [[-3.4, 9], [1.6, 12.5], [0, 8.5], [-1.2, 12.5]]);
      window.__men = men;
      // From behind the shield, where the drag happens.
      // Following the casualty from his left, behind the shield's line: the way it was hauled from stays in view.
      window.__followMan(men[2], [-4.2, 1.4, 2.7], 0.45);
    },
    go() { window.__svlab.fell(window.__op2.ctx.enemies, window.__soldier(window.__men[2]), 30); },
  },
  // A garrison man gives up; an Elite puts a gun to his head, and he does not turn back. Far enough from the player that
  // the Elite is not in a close fight (otherwise he remembers and comes back later).
  execution: {
    setup() {
      const o = window.__op2.ctx.enemies.outpost;
      window.__spare();
      const men = window.__deploy(['elite_trooper'], [[-1.4, 12.6]]);
      window.__men = men;
      window.__sys().discipline.random = () => 0.99;
      const spot = window.__stage.at(2.2, 13.4);
      window.__man = o.enlistInto(o.muster(1, spot), 'trooper', spot);
      window.__view([2.4, 8.8, 1.55], [0.2, 13.2, 0.9]);
    },
    go() { window.__op2.ctx.enemies.outpost.collapse(window.__soldier(window.__man), 'surrender'); },
  },
  // The same, but he turns back.
  comply: {
    setup() {
      const o = window.__op2.ctx.enemies.outpost;
      window.__spare();
      const men = window.__deploy(['elite_trooper'], [[-1.4, 12.6]]);
      window.__men = men;
      window.__sys().discipline.random = () => 0.01;
      const spot = window.__stage.at(2.2, 13.4);
      window.__man = o.enlistInto(o.muster(1, spot), 'trooper', spot);
      window.__view([2.4, 8.8, 1.55], [0.2, 13.2, 0.9]);
    },
    go() { window.__op2.ctx.enemies.outpost.collapse(window.__soldier(window.__man), 'surrender'); },
  },
  // A man burnt past saving, and one of his own ends it.
  mercy: {
    setup() {
      window.__spare();
      const men = window.__deploy(['elite_trooper', 'elite_smg'], [[1.4, 8.5], [-2.6, 9.5]]);
      window.__men = men;
      window.__side(9, 0.4, 1.55, 0.95, -4.4);
    },
    go() { window.__sys().fire.doomNow(window.__soldier(window.__men[0])); },
  },
};

const scene = () => process.env.SV ?? 'roll';

export default async function (page, helpers = {}) {
  await stage(page, helpers);
  const sleep = helpers.sleep ?? (ms => new Promise(r => setTimeout(r, ms)));
  const name = scene();
  await page.evaluate(src => { window.__scene = (0, eval)(`(${src})`); }, sceneSource(name));
  await page.evaluate(() => window.__scene.setup());
  await sleep(1400);
  // Under tools/sheet.mjs the first frame follows this script, so the action starts here. For tools/clip.mjs set SV_CLIP=1: it
  // calls `during` once it is recording.
  if (process.env.SV_CLIP !== '1') await page.evaluate(() => window.__scene.go());
}

export async function during(page) {
  await page.evaluate(() => window.__scene.go());
}

/** The scene's two functions as one object literal the page can build. */
function sceneSource(name) {
  const s = SCENES[name] ?? SCENES.roll;
  const body = fn => fn.toString().replace(/^(setup|go)\s*\(/, 'function (');
  return `{ setup: ${body(s.setup)}, go: ${body(s.go)} }`;
}
