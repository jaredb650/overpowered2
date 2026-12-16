/** Meridian, a Bureau qualification port above the lower city. +X is the runway, north is -Z. */
import { Vector3 } from 'three';
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { barrier, cable, container, machine, pipe, portalCrane, vent } from '../../kit/props';
import type { SignName } from '../../kit/signs';
import { floorStencil, stencil } from '../../kit/stencil';
import type { MapSpec } from '../spec';
import { endWall, hoop, landing, seal, skyline } from './architecture';
import { bulkheadWall, clonePod, consoleDesk, dressHullWall, floorGuide, lightGantry, obsBooth, ribArch, sign } from './kit';
import { BOUNDS, RUNWAY, STAND, TOWN, YARD } from './plan';
import { buildAnnexTown } from './town';

const SIDES = [-1, 1] as const;
const WHITE = [1, .96, .86] as const;

function intake(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  spec.reactor = null;
  k.floor('tile', -11, 0, 11, 23, 0);
  bulkheadWall(k, -11, 11, 15, 16, 0, 9, 0, 4, 3.1, 'emissiveWhite');
  sign(k, 0, 4.1, 14.85, Math.PI, 'EXIT · VOLUNTARY', 4);
  g.use('emissiveWhite').box(0, 2, 22, 2.2, 2, .05);
  for (const s of SIDES) {
    k.mass('steelDark', s * 2 - .1, 0, 16, s * 2 + .1, 4, 22);
    for (let z = 16; z < 22; z += 1.35) g.use('emissiveWhite').box(s * 1.88, 1.6, z, .04, 1.6, .06);
    k.mass('panel', s * 10 - .3, 0, 0, s * 10 + .3, 10, 15);
    dressHullWall(k, s * 9.7, s === 1 ? -1 : 1, 0, 15, 0, 9, { stripY: [1, 5.6, 8], pipes: true });
    // Suspended clone galleries behind the lower bank of printers.
    for (let i = 0; i < 4; i++) {
      const z = 2.6 + i * 3.2;
      clonePod(k, s * 6.4, z, 0, 6.7, s === 1 ? Math.PI : 0, false);
      g.use('steelDark').bevel(s * 6.4, 6.8, z, 1.8, .26, 1.42, .12);
      cable(k, s * 6.4, 5, z, s * 8, 8, z, .95, .08);
    }
    g.use('steelDark').box(s * 7, 8.8, 7.5, 3, .25, 7.5);
    pipe(k, [s * 4, 8.4, 15, s * 4, 8.4, 0], .18);
    g.use('grate').box(s * 3.45, .006, 7.5, .46, .003, 7.4, FACE.py);
    g.use('paintYellow').box(s * 2.95, .012, 7.5, .065, .004, 7.4, FACE.py);
    consoleDesk(k, s * 3.9, 0, 2, -s * .3);
    spec.breakable('plant', s * 5.14, 0, 1.3);
    k.lampBar(s * 5.2, 5, 6.6, Math.PI / 2, 8, 'cyan', 112, 12);
    k.light(s * 3, 3, 13, 'orange', 58, 9);
  }
  for (const z of [1.1, 7.5, 14]) ribArch(k, -9.6, 9.6, z, 0, 9.1, { cant: 3.8, thick: .68 });
  // The slit in the roof gives a first glimpse of the great ring through the arch.
  bulkheadWall(k, -11, 11, -.8, 0, 0, 8.7, 0, 7, 4.6);
  sign(k, 0, 5.79, .15, 0, 'MERIDIAN', 6.1);
  for (const s of SIDES) {
    stencil(k, s === -1 ? '0' : '1', s * 5.6, 3.25, .14, 3.8, WHITE);
    for (let i = 0; i < 6; i++) g.use('paintYellow').box(s * (4.2 + i * .46), 5.7, .08, .1, .36, .02);
  }
  seal(k, 0, 7.65, .2, .82);
  floorStencil(k, 'INSIGNIA', 0, 10.4, 0, 4.4, [.12, .24, .31]);
  floorGuide(k, 0, 0, 8, -1, { width: 1.92, step: 2.3 });
  k.lampBar(0, 8.55, 7.5, 0, 5.7, 'white', 126, 15);
}

function mobility(k: Kit): void {
  const g = k.geo;
  const deck = (z0: number, z1: number, y: number, w: number) => {
    k.floor('concrete', -w, z0, w, z1, y, 1);
    for (const s of SIDES) {
      g.use('paintWhite').box(s * (w - .35), y + .008, (z0 + z1) / 2, .12, .003, (z1 - z0) / 2);
      g.use('emissiveCyan').box(s * (w - .08), y - .13, (z0 + z1) / 2, .11, .06, (z1 - z0) / 2);
    }
    floorGuide(k, 0, y, z1 - 1, z0 + 1, { step: 3.6 });
  };
  deck(-43, 0, 0, 6);
  for (const s of SIDES) {
    k.rail([s * 5.85, 0, -.8, s * 5.85, 0, -42]);
    for (const z of [-8, -24, -36]) {
      g.use('steelDark').bevel(s * 8, 0, z, 1.3, 6.7, 1.25, .18);
      g.use('paintYellow').bevel(s * 8, 6.3, z, 1.4, .64, 1.36, .1);
      g.use('emissiveWhite').box(s * 6.56, 6.4, z, .04, .24, 1.1);
      k.beam(s * 7, 4, z, s * 10, -5, z, .34, .56);
    }
    cable(k, s * 8, 6, -8, s * 8, 6, -24, 2, .08);
  }
  const gate = (z: number, depth: number, text: SignName) => {
    k.noClimb(() => k.mass('steelDark', -6, 1.22, z - depth, 6, 4.9, z));
    g.use('hazard').box(0, 1.6, z + .018, 6, .33, .02);
    g.use('emissiveOrange').box(0, 1.24, z + .04, 6, .035, .035);
    for (const s of SIDES) vent(k, s * 4.25, 3.4, z + .06, 0, 2.4, 1.6);
    sign(k, 0, 3.06, z + .12, 0, text, 4.3);
    k.light(0, .74, z - depth / 2, 'cyan', 14, 4);
  };
  gate(-5, 4, 'CROUCH');
  gate(-30, 4, 'SLIDE');
  for (let i = 0; i < 4; i++) g.use('paintYellow').box(0, .014, -26 - i * .65, 4.5, .004, .12);
  k.mass('paintYellow', -6, 0, -17.7, 6, 1, -17);
  sign(k, 0, .47, -16.92, 0, 'VAULT', 2.1);
  k.mass('steelDark', -6, 0, -52, 6, 2.8, -43);
  g.use('emissiveCyan').box(0, 2.72, -42.976, 6, .056, .02);
  sign(k, 0, 1.4, -42.9, 0, 'MANTLE', 3.5);
  floorGuide(k, 0, 2.8, -43.6, -51.5);
  deck(-78, -67, 2.8, 5);
  deck(-111, -96, 2.8, 5);
  for (const [x, y, z, width] of [[0, 0, -15.8, 2.4], [0, 0, -40, 2.4], [0, 2.8, -50, 2.4], [-2.65, 2.8, -76, 1.1]] as const) {
    for (let i = 0; i < 3; i++) g.use('paintYellow').box(x, y + .019, z + i * .38, width, .004, .1 - i * .025);
  }
  for (const [z, name] of [[-67, 'DASH'], [-96, 'WALL RUN']] as const) {
    g.use('hazard').box(0, 2.18, z + .02, 5, .35, .02);
    sign(k, 0, 2.19, z + .15, 0, name, 3.8);
    for (const s of SIDES) g.use('emissiveCyan').box(s * 3.75, 2.84, z, 1.15, .05, .04);
  }
  for (const s of SIDES) {
    k.mass('panel', s * 4.5 - .5, -4, -100, s * 4.5 + .5, 9, -71);
    dressHullWall(k, s * 4, s === 1 ? -1 : 1, -100, -71, -3, 9, { flush: true, stripY: [3, 4.6, 6] });
    for (let i = 0; i < 10; i++) k.beam(s * 3.965, 3.1, -72 - i * 2.8, s * 3.965, 4.5, -73.4 - i * 2.8, .018, .15, 'paintYellow');
    k.mass('panel', s * 3.2 - 1.8, 2.8, -110, s * 3.2 + 1.8, 9, -106);
    for (let n = 0; n < 5; n++) g.use('emissiveCyan').box(s * 1.38, 3.4 + n * 1.2, -108, .025, .042, 1.98);
  }
  k.mass('steelDark', -5, 2.8, -115, 5, 9, -110);
  sign(k, 0, 6, -109.88, 0, 'CHIMNEY', 2.3);
  floorGuide(k, 0, 9, -110, -114.9);
  k.floor('steel', -9, -134, 9, -115, 0);
  landing(k, 0, -122, 5.8);
  for (const [z, y, name] of [[-134, 6, 'ROCKET JUMP'], [-144, 12, 'JUMP JET']] as const) {
    k.noClimb(() => k.mass('panel', -9, y - 6, z - 10, 9, y, z));
    g.use('hazard').box(0, y - 1, z + .016, 9, .36, .02);
    g.use('emissiveCyan').box(0, y - .06, z + .035, 9, .055, .038);
    sign(k, 0, y - 3, z + .12, 0, name, 5);
    landing(k, 0, z - 5, 3, y);
  }
  // Side platforms give the narrow climbing probes a single face, with open air behind the mast.
  k.floor('tile', -38, -123, -22, -60, 0);
  k.mass('panel', -37, 0, -78, -23, 2.9, -70);
  g.use('emissiveOrange').box(-30, 2.84, -69.98, 7, .06, .04);
  sign(k, -30, 1.3, -69.9, 0, 'HANG', 3.5);
  k.mass('paintYellow', -30.32, 0, -94.32, -29.68, 8, -93.68);
  for (const y of [1, 3, 5, 7]) g.use(y === 3 ? 'emissiveCyan' : 'steelDark').box(-30, y, -94, .34, .065, .34);
  for (const s of SIDES) cable(k, -30, 8, -94, -30 + s * 7, .15, -99, .7, .035);
  endWall(k, -30, -103, 8, 'PIPE CLIMB');
  hoop(k, -26, 6, -102.68, 1.02, .115, 'steelDark');
  hoop(k, -26, 6, -102.54, .95, .068, 'emissiveOrange');
  hoop(k, -26, 6, -102.54, .46, .028, 'paintWhite');
  k.mass('panel', -37, 0, -115, -23, 6, -105);
  landing(k, -30, -117, 1.9);
}

function courts(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  k.floor('tile', -15, -274, 15, -154, 0);
  for (const s of SIDES) {
    k.mass('steelDark', s * 15 - .5, 0, -274, s * 15 + .5, 6, -154);
    dressHullWall(k, s * 14.5, s === 1 ? -1 : 1, -274, -154, 0, 6, { stripY: [.4, 5.6] });
    for (const z of [-178, -216, -251]) obsBooth(k, s * 14.3, s === 1 ? -1 : 1, 3, z, 12, 4);
    for (const z of [-170, -193, -212, -228]) {
      machine(k, s * 12.4, 0, z, 0);
      spec.breakable('fieldCase', s * 10, 0, z);
    }
    for (const x of [4, 8]) {
      g.use('paintYellow').box(s * x, .007, -218, .055, .004, 14);
      for (let n = 0; n < 8; n++) g.use('paintWhite').box(s * x, .009, -205 - n * 3.5, .43, .004, .073);
    }
  }
  endWall(k, 0, -200, 15, 'IMPACT');
  landing(k, 0, -161, 3.4);
  landing(k, 0, -181, 8.8);
  for (const z of [-160, -174, -192, -205, -222]) ribArch(k, -14, 14, z, 0, 10, { cant: 4, thick: .8 });
  for (const s of SIDES) {
    for (let i = 0; i < 5; i++) {
      const x = s * (2.4 + i * 2.35);
      k.beam(x, 9.8, -194, x, 9.8, -169, .48, .24, 'panel');
    }
  }
  seal(k, 0, 10, -199, 2);
  endWall(k, 0, -235, 15, 'THE GALLERY');
  landing(k, 6, -213, 2.5);
  barrier(k, 0, 0, -226, 0, 13);
  // A deep violet sensor lab beyond the open-air courts.
  k.mass('steelDark', -15, 9, -274, 15, 10, -235);
  k.mass('concreteDark', -5, 0, -246, 5, 3, -245);
  g.use('emissiveMagenta').box(0, 2.9, -244.97, 5, .05, .04);
  sign(k, 0, 1.8, -244.92, 0, 'NEURAL LINK', 3.4);
  for (const z of [-240, -250, -260, -270]) lightGantry(k, -14, 14, 8.65, z, 'magenta', 170, 17);
  landing(k, 0, -261, 8);
  endWall(k, 0, -274, 15, 'STANDARD ISSUE');

  k.floor('concrete', YARD.x0, YARD.z0, YARD.x1, YARD.z1, 0);
  for (const s of SIDES) {
    k.mass('steelDark', s * 23 - 1, 0, -334, s * 23 + 1, 7, -275);
    for (const z of [-288, -307, -324]) {
      container(k, s * 17, 0, z, s * .08, s === 1 ? [.18, .48, .53] : [.85, .28, .1]);
      barrier(k, s * 10, 0, z + 3, s * .3);
    }
    sign(k, s * 9.8, 3.8, -299, 0, 'CUSTODY', 3.5);
    g.use('steelDark').box(s * 9.8, 2.3, -299.25, 2.4, 2.3, .23);
    k.collide(s * 9.8, 2.3, -299.25, 2.4, 2.3, .23);
    for (const edge of [-2.2, 2.2]) g.use('emissiveCyan').box(s * 9.8 + edge, 2.35, -299, .025, 1.94, .03);
    seal(k, s * 9.8, 1.86, -298.94, 1.12);
    spec.breakable('carton', s * 6.6, 0, -300);
  }
  for (const x of [-3, 3]) landing(k, x, -291, 1.8);
  landing(k, 0, -316, 2.6);
  spec.emplacement(0, 0, -316, 0, 1.25, 2);
  endWall(k, 0, -334, 22, 'CHECKPOINT', 6);
  k.floor('steel', STAND.x0, STAND.z0, STAND.x1, STAND.z1, 6);
  for (const x of [-6, -2, 2, 6]) spec.breakable('pane', x, 6.58, -341.85, 0, 3.98, 1.15);
  for (const s of SIDES) {
    consoleDesk(k, s * 6, 6, -340, -s * .32);
    k.rail([s * 9.8, 6, -334, s * 9.8, 6, -342]);
  }
}

function port(k: Kit): void {
  const g = k.geo;
  const { x0, z0, x1, z1 } = RUNWAY;
  k.floor('asphalt', x0, z0, x1, z1, 0, 1, 6);
  for (let z = 5; z > z0 + 5; z -= 10) {
    g.use('paintWhite').box(88, .009, z, .18, .004, 2.8);
    for (const s of SIDES) {
      g.use('paintYellow').box(88 + s * 12, .008, z, .15, .004, 4.99);
      g.use('emissiveCyan').box(88 + s * 12.8, .018, z, .12, .025, .62);
      g.use('paintWhite').box(88 + s * 19, .009, z, .09, .004, 4.97);
      g.use('emissiveOrange').box(88 + s * 37, .04, z, .22, .05, .34);
    }
  }
  for (const s of SIDES) {
    const x = 88 + s * 31;
    for (const z of [-48, -112, -224, -298]) {
      k.mass('panel', x - 6, 0, z - 11, x + 6, 9, z + 11);
      g.use('steelDark').bevel(x, 10, z, 6.6, 1.16, 11.6, .6);
      obsBooth(k, x - s * 6, s === 1 ? -1 : 1, 4, z, 14, 4);
      for (let i = 0; i < 5; i++) g.use('emissiveWhite').box(x - s * 6.65, 10, z - 8 + 4 * i, .04, .14, 1.55);
      const digit = z === -48 ? '1' : z === -112 ? '2' : z === -224 ? '3' : '4';
      stencil(k, digit, x, 4.6, z + 11.04, 6, WHITE);
      sign(k, x, 8.8, z + 11.25, 0, z === -224 ? 'DISTRAINT IV' : 'FLIGHT DECK', 5);
      container(k, x, 0, z + 17, Math.PI / 2);
    }
    for (const z of [-65, -145, -265]) {
      const px = 88 + s * 15;
      k.mass('paintYellow', px - .54, 0, z - .54, px + .54, 11, z + .54);
      k.beam(px, 11, z, px - s * 4, 13, z, .56, .52, 'paintYellow');
      g.use('emissiveOrange').box(px, 5.6, z + .58, .28, 4.7, .05);
      g.use('emissiveWhite').box(px - s * 4, 13, z, .55, .55, .55);
    }
  }
  // The crane spans local Z. Keep both feet outside the runway and the Frame boarding circle.
  portalCrane(k, 88, 0, -178, Math.PI / 2, 42, 20, false);
  sign(k, 88, 19, -177, 0, 'MOTOR POOL', 9);
  for (const z of [-24, -200]) landing(k, 88, z, 9.8);
  for (const z of [-65, -145, -265]) {
    for (let j = -5; j <= 5; j++) g.use('paintYellow').box(88 + j * 2, .014, z, .5, .004, 1.7);
  }
  endWall(k, 88, -331, 36, 'ARMOUR TRIALS', 11);
}

export const ANNEX_STAGES = [
  { label: 'Printing the contractor', run: intake },
  { label: 'Aligning Meridian', run: (k: Kit) => { skyline(k); mobility(k); } },
  { label: 'Opening the courts', run: courts },
  { label: 'Clearing the flight deck', run: port },
  { label: 'Preparing the final examination', run: buildAnnexTown },
] as const;

export function authorAnnex(k: Kit, spec: MapSpec): void {
  const { x0, x1, z0, z1 } = BOUNDS;
  for (const x of [x0, x1]) k.containment(x, 61, (z0 + z1) / 2, 1, 69, (z1 - z0) / 2);
  for (const z of [z0, z1]) k.containment((x0 + x1) / 2, 61, z, (x1 - x0) / 2, 69, 1);
  spec.plan = { fills: [], walls: [], gates: [], blocks: [], decks: [], doors: [] };
  const zone = (label: string, r: typeof RUNWAY | { x0: number; x1: number; z0: number; z1: number }, warm = false) => {
    spec.zone('annex-' + label.toLowerCase(), label, r.x0, -5, r.z0, r.x1, 140, r.z1);
    spec.plan!.fills.push({ ...r, label, rgb: warm ? [83, 55, 42] : [32, 59, 75] });
  };
  zone('Intake', { x0: -11, x1: 11, z0: 0, z1: 23 });
  zone('Skywalk', { x0: -10, x1: 10, z0: -154, z1: 0 });
  zone('Masts', { x0: -38, x1: -22, z0: -123, z1: -60 }, true);
  zone('Impact', { x0: -15, x1: 15, z0: -200, z1: -154 }, true);
  zone('Gallery', { x0: -15, x1: 15, z0: -235, z1: -200 });
  zone('Link', { x0: -15, x1: 15, z0: -274, z1: -235 });
  zone('Yard', YARD, true);
  zone('Town', TOWN, true);
  zone('Flight', RUNWAY);
  spec.playerSpawns.push({ position: new Vector3(0, .03, 11), yaw: 0 });
  spec.spawns = [[-20, -279], [20, -279], [-20, -330], [20, -330]].map(([x, z]) => ({
    position: new Vector3(x!, .1, z!), zone: 'annex-yard', kind: 'ground' as const,
  }));
  spec.view('overview', -40, 60, 10, 20, 0, -160);
  spec.view('intake', 0, 1.7, 12, 0, 2, 0);
  spec.view('hall', 0, 14, 4, 0, 2, -80);
  spec.view('yard', -20, 10, -276, 10, 0, -310);
  spec.view('town', 0, 7.7, -336, 0, 2, -392);
  spec.view('runway', 88, 8, 10, 88, 2, -100);
}

export const ANNEX_BOUNDS = BOUNDS;
export const ANNEX_HUB = new Vector3(0, 0, -300);
