/**
 * Bespoke close-up 3D 1P turret gun specs rendered through `src/vehicles/guns.ts` (`Gun`)
 * for Jackal Roof Gunner (futuristic combined .50-cal / 40mm Smart-AGL) and Bastion AA Vulcan.
 * Valkyrie Door Gunner directly reuses the iconic `M134` rotary cannon from `src/vehicles/guns.ts`.
 */
import * as THREE from 'three';
import type { ModelBuilder } from '../../progression/modelkit';
import type { VehicleBuilder } from './textures';
import type { GunSpec } from '../guns';
import { HMG } from '../emplacement';

const IRON = '#323942';
const GUNMETAL = '#48525e';
const TITANIUM = '#6d7885';
const GRIP = '#1d2126';
const BRASS = '#b08f4e';
const OLIVE = '#434b35';
const ALONG_Z: readonly [number, number, number] = [Math.PI / 2, 0, 0];

const COPPER = '#c9743c';
const NADE_GOLD = '#e8a82e';
const SAND_CASE = '#6b5c43';
const AMBER_STRIP = '#ff9828';
const CYAN_STRIP = '#38e8ff';

/**
 * M2-X50 / 40MM DUAL-FEED COMBO TURRET (Jackal Seat 2 & Desert Raid Technical):
 * Novel integrated side-by-side twin-barrel weapon system — NOT a standard .50-cal with a tube bolted on:
 *   - Left channel (`x = -0.082`): long heavy fluted .50-cal autocannon barrel + perforated cooling shroud
 *     + wedge muzzle brake, fed by an articulated brass/copper .50 BMG bullet belt from a left olive ammo box.
 *   - Right channel (`x = +0.088`): thick wide-bore 40mm Smart-AGL barrel with radiator rings & slotted blast
 *     diffuser, fed by an articulated chunky gold-ogive 40mm HEDP grenade belt from a right ordnance box.
 *   - Monolithic dual-breech chassis, twin-bore bridge clamps, armored spade grips, and live cyan/amber
 *     mode-selector telemetry bar (cyan = .50-cal HMG, amber = 40mm AGL).
 */
export const HYBRID_HMG_AGL: GunSpec = {
  name: 'hybrid_hmg_agl',
  build: (b: ModelBuilder) => {
    // Pintle pedestal yoke & damped twin-arm cradle
    b.cyl(0.056, 0.064, 0.34, 10, IRON, { at: [0, -0.31, 0.06] });
    b.box(0.32, 0.065, 0.34, IRON, { at: [0, -0.13, 0.06] });
    for (const s of [1, -1]) {
      b.box(0.036, 0.16, 0.24, IRON, { at: [s * 0.17, -0.03, 0.06] });
    }

    // Monolithic faceted twin-channel combo receiver (left .50-cal breech + right 40mm AGL breech)
    b.box(0.32, 0.15, 0.64, IRON, { at: [0, 0.02, 0.04] });
    // Left .50-cal upper breech cowl (chamfered gunmetal + cooling louver ribs)
    b.box(0.135, 0.13, 0.62, GUNMETAL, { at: [-0.082, 0.075, 0.02] });
    b.box(0.11, 0.032, 0.44, TITANIUM, { at: [-0.082, 0.152, 0.0] });
    // Right 40mm AGL raised heavy breech cowl (stepped armored titanium top + vent slots)
    b.box(0.145, 0.145, 0.56, GUNMETAL, { at: [0.088, 0.078, 0.0] });
    b.box(0.125, 0.036, 0.38, TITANIUM, { at: [0.088, 0.162, -0.02] });
    for (let i = 0; i < 4; i++) {
      b.box(0.09, 0.012, 0.036, IRON, { at: [0.088, 0.184, -0.15 + i * 0.085] });
    }
    // Center spine valley (keeps top sightline clean & unobstructed for zoomed crosshair aim)
    b.box(0.058, 0.05, 0.54, IRON, { at: [0, 0.108, 0.02] });
    b.box(0.16, 0.024, 0.04, TITANIUM, { at: [0, 0.122, -0.24] });

    // LEFT FLANK: Olive .50-cal ammo box + articulated curved brass .50 BMG BULLET BELT feeding left channel
    b.box(0.14, 0.21, 0.34, OLIVE, { at: [-0.295, -0.055, 0.04] });
    b.box(0.15, 0.032, 0.35, IRON, { at: [-0.295, 0.045, 0.04] });
    // 7 linked .50-cal cartridges arching cleanly up into the left feed tray (brass case + pointed copper tip!)
    for (let i = 0; i < 7; i++) {
      const t = i / 6;
      const bx = -0.265 + t * 0.135;
      const by = 0.062 + Math.sin(t * Math.PI * 0.65) * 0.055;
      const bz = -0.02;
      // Brass cartridge case (along Z)
      b.cyl(0.011, 0.012, 0.115, 8, BRASS, { at: [bx, by, bz + 0.01], rot: ALONG_Z });
      // Pointed copper .50-cal bullet tip projecting forward (-Z)
      b.cyl(0.002, 0.01, 0.048, 8, COPPER, { at: [bx, by, bz - 0.072], rot: ALONG_Z });
      // Dark steel disintegrating belt link
      b.box(0.024, 0.022, 0.026, IRON, { at: [bx, by, bz + 0.02] });
    }
    // Left feed-throat lip guard
    b.box(0.045, 0.055, 0.17, TITANIUM, { at: [-0.158, 0.105, -0.02] });

    // RIGHT FLANK: Armored 40mm ordnance box + articulated curved 40mm HEDP GRENADE BELT feeding right channel
    b.box(0.16, 0.23, 0.32, SAND_CASE, { at: [0.305, -0.055, 0.02] });
    b.box(0.166, 0.036, 0.33, IRON, { at: [0.305, 0.055, 0.02] });
    b.box(0.018, 0.048, 0.24, AMBER_STRIP, { at: [0.388, -0.03, 0.02] });
    // 5 chunky linked 40mm grenades arching cleanly up into the right feed tray (wide brass base + rounded gold warhead!)
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      const gx = 0.275 - t * 0.135;
      const gy = 0.068 + Math.sin(t * Math.PI * 0.65) * 0.058;
      const gz = -0.015;
      // Thick 40mm brass casing
      b.cyl(0.021, 0.021, 0.065, 10, BRASS, { at: [gx, gy, gz + 0.025], rot: ALONG_Z });
      // Rounded golden-amber 40mm HEDP grenade warhead nose (-Z)
      b.cyl(0.014, 0.021, 0.055, 10, NADE_GOLD, { at: [gx, gy, gz - 0.034], rot: ALONG_Z });
      b.cyl(0.005, 0.014, 0.018, 10, AMBER_STRIP, { at: [gx, gy, gz - 0.068], rot: ALONG_Z });
      // Heavy black 40mm belt link cuff
      b.box(0.034, 0.032, 0.028, IRON, { at: [gx, gy, gz + 0.015] });
    }
    // Right 40mm feed-throat chute hood
    b.box(0.052, 0.068, 0.18, TITANIUM, { at: [0.168, 0.11, -0.015] });

    // Ergonomic armored dual-spade grips, crossbar & twin trigger paddles
    b.box(0.34, 0.038, 0.06, IRON, { at: [0, 0.015, 0.4] });
    for (const s of [1, -1]) {
      b.cyl(0.023, 0.023, 0.18, 8, GRIP, { at: [s * 0.155, 0.075, 0.43] });
      b.box(0.034, 0.026, 0.042, TITANIUM, { at: [s * 0.155, 0.168, 0.42] });
      b.box(0.028, 0.026, 0.036, s < 0 ? CYAN_STRIP : AMBER_STRIP, { at: [s * 0.092, 0.105, 0.405] });
    }
    // Rear fire-control selector pod between grips
    b.box(0.11, 0.062, 0.055, IRON, { at: [0, 0.062, 0.39] });
  },
  moving: (b: ModelBuilder) => {
    // Twin-bore structural yoke clamps uniting both distinct barrels into one novel combo weapon
    for (const cz of [-0.46, -0.84]) {
      b.box(0.25, 0.088, 0.065, TITANIUM, { at: [0.003, 0.045, cz] });
      b.box(0.27, 0.036, 0.045, IRON, { at: [0.003, 0.045, cz] });
    }

    // BARREL 1 (LEFT, x = -0.082): Long heavy fluted .50-cal autocannon barrel + vented shroud + wedge muzzle brake
    b.cyl(0.054, 0.058, 0.48, 10, IRON, { at: [-0.082, 0.052, -0.52], rot: ALONG_Z });
    b.cyl(0.031, 0.033, 1.12, 10, TITANIUM, { at: [-0.082, 0.052, -0.96], rot: ALONG_Z });
    // Angular heat-fin rails flanking the .50-cal barrel with glowing cyan cooling strips
    for (const s of [-1, 1]) {
      b.box(0.012, 0.034, 0.62, GUNMETAL, { at: [-0.082 + s * 0.046, 0.052, -0.78] });
      b.glow(new THREE.BoxGeometry(0.006, 0.01, 0.52), CYAN_STRIP, 1.8, { at: [-0.082 + s * 0.053, 0.052, -0.78] });
    }
    // Bold twin-baffle .50-cal compensator wedge brake
    b.box(0.086, 0.062, 0.15, GUNMETAL, { at: [-0.082, 0.052, -1.56] });
    b.box(0.094, 0.022, 0.032, TITANIUM, { at: [-0.082, 0.052, -1.59] });

    // BARREL 2 (RIGHT, x = +0.088): Thick wide-bore 40mm Smart-AGL barrel + radiator collar rings + blast diffuser
    b.cyl(0.052, 0.056, 0.88, 12, GUNMETAL, { at: [0.088, 0.042, -0.72], rot: ALONG_Z });
    // Heavy ringed thermal cooling fins along the 40mm barrel
    for (const rz of [-0.56, -0.68, -0.8, -0.94, -1.04]) {
      b.cyl(0.066, 0.066, 0.026, 12, TITANIUM, { at: [0.088, 0.042, rz], rot: ALONG_Z });
    }
    // Glowing amber smart-fuze inductor rail along outer right flank of 40mm barrel
    b.box(0.014, 0.036, 0.56, IRON, { at: [0.146, 0.042, -0.76] });
    b.glow(new THREE.BoxGeometry(0.007, 0.014, 0.46), AMBER_STRIP, 2.0, { at: [0.155, 0.042, -0.76] });
    // Flared wide-bore 40mm grenade diffuser collar & dark bore crown
    b.cyl(0.068, 0.06, 0.13, 12, IRON, { at: [0.088, 0.042, -1.2], rot: ALONG_Z });
    b.cyl(0.042, 0.042, 0.02, 12, GRIP, { at: [0.088, 0.042, -1.268], rot: ALONG_Z });
  },
  extra: () => {
    // Live active-mode telemetry indicator bar on rear selector pod (cyan = .50-cal HMG, amber = 40mm AGL)
    const group = new THREE.Group();
    const hmgMat = new THREE.MeshBasicMaterial({ color: CYAN_STRIP });
    const aglMat = new THREE.MeshBasicMaterial({ color: AMBER_STRIP });
    const hmgBar = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.018, 0.014), hmgMat);
    hmgBar.position.set(0, 0.082, 0.418);
    const aglBar = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.018, 0.014), aglMat);
    aglBar.position.set(0, 0.082, 0.418);
    aglBar.visible = false;
    group.add(hmgBar, aglBar);
    return {
      group,
      setActive: (_amount: number, mode = 0) => {
        hmgBar.visible = mode === 0;
        aglBar.visible = mode === 1;
      },
    };
  },
  muzzle: [0, 0.048, -1.62],
  follow: 20,
  return: 26,
};

/**
 * TWIN 20MM AA RADAR VULCAN (Bastion Seat 2):
 * Dual side-by-side heavy autocannon barrels with armored radar shield & green lead-computing holo pane.
 */
export const VULCAN_AA: GunSpec = {
  name: 'vulcan_aa',
  build: (b: ModelBuilder) => {
    b.cyl(0.065, 0.08, 0.4, 10, IRON, { at: [0, -0.32, 0.05] });
    b.box(0.42, 0.18, 0.46, IRON, { at: [0, -0.02, 0.06] });
    // Twin side ammo drums
    for (const s of [1, -1]) {
      b.cyl(0.14, 0.14, 0.22, 12, OLIVE, { at: [s * 0.3, -0.04, 0.08], rot: [0, 0, Math.PI / 2] });
      b.box(0.14, 0.16, 0.52, GUNMETAL, { at: [s * 0.18, 0.04, -0.08] });
      b.cyl(0.022, 0.022, 0.16, 8, GRIP, { at: [s * 0.16, 0.02, 0.38] });
    }
    // Wide AA radar holo sight frame above center bridge
    b.box(0.24, 0.025, 0.04, IRON, { at: [0, 0.15, -0.1] });
    for (const s of [1, -1]) b.box(0.02, 0.16, 0.03, IRON, { at: [s * 0.11, 0.23, -0.1] });
    b.box(0.24, 0.02, 0.03, IRON, { at: [0, 0.31, -0.1] });
    b.glow(new THREE.RingGeometry(0.048, 0.056, 24), '#38ff8c', 2.4, { at: [0, 0.23, -0.1] });
  },
  moving: (b: ModelBuilder) => {
    for (const s of [1, -1]) {
      b.cyl(0.048, 0.054, 0.45, 10, IRON, { at: [s * 0.18, 0.04, -0.52], rot: ALONG_Z });
      b.cyl(0.028, 0.028, 1.15, 8, TITANIUM, { at: [s * 0.18, 0.04, -1.08], rot: ALONG_Z });
      b.cyl(0.04, 0.036, 0.12, 8, GUNMETAL, { at: [s * 0.18, 0.04, -1.66], rot: ALONG_Z });
    }
  },
  muzzle: [0, 0.04, -1.72],
  follow: 22,
  return: 28,
};

// The hood, collar and tube occupy different depths so recoil reads against the
// stationary armour. Keep the upper third of the silhouette below the sight.
const FIELD = '#344252';
const EDGE = '#c9cdc6';
const DARK = '#202731';
const SIGNAL = '#ff7123';

function collar(b: ModelBuilder, z: number, radius: number, width: number, color: string): void {
  b.cyl(radius, radius, width, 32, color, { at: [0, 0, z], rot: ALONG_Z });
}

function cheeks(b: ModelBuilder, wide: boolean): void {
  const x = wide ? 0.51 : 0.315;
  for (const s of [-1, 1]) {
    const angle = s * 0.26;
    b.box(0.32, 0.34, 0.71, FIELD, { at: [s * x, -0.09, -0.12], rot: [0, 0, angle] });
    b.box(0.33, 0.046, 0.74, EDGE, { at: [s * (x - 0.047), 0.083, -0.12], rot: [0, 0, angle] });
    b.box(0.31, 0.042, 0.71, FIELD, { at: [s * (x - 0.055), 0.1, -0.12], rot: [0, 0, angle] });
    for (let i = 0; i < 5; i++) {
      b.box(0.128, 0.02, 0.028, DARK, { at: [s * (x - 0.065), 0.12, -0.35 + i * 0.065], rot: [0, 0, angle] });
    }
    for (const dz of [-0.42, 0.16]) {
      b.cyl(0.025, 0.027, 0.022, 6, TITANIUM, { at: [s * (x + 0.042), 0.15, dz], rot: [0, 0, angle] });
    }
    b.box(0.055, 0.026, 0.24, SIGNAL, { at: [s * (x + 0.028), 0.149, -0.22], rot: [0, 0, angle] });
  }
}

export const HOWITZER_MUZZLE = 5.22;

// The exterior faces +Z and the first-person mount faces -Z. Keep the
// recoiling tube, recuperators and open-sided brake identical in both.
export function aegisHowitzer(b: ModelBuilder | VehicleBuilder, forward: 1 | -1) {
  const band = (z: number, radius: number, length: number, color: string) =>
    b.cyl(radius, radius, length, 16, color, { at: [0, 0, forward * z], rot: ALONG_Z });
  band(2.66, 0.165, 4.46, GRIP);
  band(1.04, 0.263, 1.22, '#c9cdc6');
  for (const z of [0.7, 1.52, 1.72]) band(z, 0.278, 0.11, IRON);
  band(1.89, 0.216, 0.25, TITANIUM);
  band(2.78, 0.188, 1.46, IRON);
  band(3.01, 0.226, 0.53, GUNMETAL);
  for (const z of [2.74, 3.28]) band(z, 0.237, 0.08, TITANIUM);
  band(4.23, 0.181, 0.22, '#ff7123');
  band(4.42, 0.19, 0.08, IRON);
  for (const side of [-1, 1]) {
    b.cyl(0.072, 0.072, 1.18, 10, GUNMETAL, { at: [side * 0.265, -0.09, forward * 1.06], rot: ALONG_Z });
    b.box(0.61, 0.075, 0.72, IRON, { at: [0, side * 0.193, forward * 4.83] });
  }
  for (const z of [4.53, 4.83, 5.13]) {
    b.box(0.57, 0.34, 0.12, GUNMETAL, { at: [0, 0, forward * z] });
  }
  band(5.04, 0.154, 0.32, GRIP);
  band(5.206, 0.119, 0.014, '#080b10');
}

export const AEGIS_MAIN: GunSpec = {
  name: 'aegis_main',
  build(b) {
    cheeks(b, true);
    collar(b, -0.08, 0.342, 0.62, DARK);
    for (let i = 0; i < 5; i++) collar(b, -0.27 - i * 0.082, 0.316 - i * 0.018, 0.055, i === 0 ? EDGE : GUNMETAL);
    collar(b, -0.64, 0.23, 0.04, TITANIUM);
    b.cyl(0.033, 0.043, 1.12, 12, GUNMETAL, { at: [-0.43, 0.045, -0.97], rot: ALONG_Z });
    b.cyl(0.05, 0.05, 0.14, 12, GRIP, { at: [-0.43, 0.045, -1.52], rot: ALONG_Z });
  },
  moving(b) {
    aegisHowitzer(b, -1);
  },
  muzzle: [0, 0, -HOWITZER_MUZZLE],
  follow: 32,
  return: 6.8,
};

// Fixed left/right pairs. Stagger the lower barrels outboard so the player
// can see all four tips from behind the sight. Flash order alternates sides.
export const CUPOLA_BARRELS = [
  [-0.18, 0.185, -2.04], [0.18, 0.185, -2.04],
  [-0.607, 0.09, -2.04], [0.607, 0.09, -2.04],
] as const;

export const AEGIS_CUPOLA: GunSpec = {
  name: 'aegis_cupola',
  build(b) {
    cheeks(b, false);
    for (const side of [-1, 1]) {
      b.box(0.16, 0.21, 0.46, IRON, { at: [side * 0.3, -0.064, 0.39] });
      b.box(0.116, 0.03, 0.42, FIELD, { at: [side * 0.3, 0.054, 0.39] });
      for (let i = 0; i < 6; i++) b.box(0.1, 0.019, 0.022, GRIP, { at: [side * 0.3, 0.072, 0.22 + i * 0.058] });
      b.cyl(0.034, 0.042, 0.44, 12, TITANIUM, { at: [side * 0.187, 0.05, 0.37], rot: ALONG_Z });
    }
    b.box(0.32, 0.25, 0.6, DARK, { at: [0, 0, 0.065] });
    b.box(0.275, 0.04, 0.5, GUNMETAL, { at: [0, 0.14, 0.06] });
    b.box(0.19, 0.012, 0.4, IRON, { at: [0, 0.162, 0.06] });
    for (let i = 0; i < 7; i++) b.box(0.14, 0.014, 0.019, TITANIUM, { at: [0, 0.175, -0.11 + i * 0.046] });
    for (const s of [-1, 1]) {
      b.box(0.058, 0.08, 0.15, GRIP, { at: [s * 0.116, 0.172, 0.218] });
      b.glow(new THREE.BoxGeometry(0.024, 0.012, 0.008), '#80f5c7', 1.6, { at: [s * 0.116, 0.19, 0.295] });
    }
    // Armoured side pods with separate sockets for the four slides.
    for (const side of [-1, 1]) {
      b.box(0.528, 0.255, 0.38, DARK, { at: [side * 0.396, 0.006, -0.36] });
      b.box(0.526, 0.042, 0.41, FIELD, { at: [side * 0.396, 0.135, -0.36], rot: [0, 0, -side * 0.18] });
      b.box(0.038, 0.266, 0.46, OLIVE, { at: [side * 0.665, 0.004, -0.31] });
      for (let i = 0; i < 5; i++) {
        b.box(0.098, 0.011, 0.024, GRIP, { at: [side * 0.422, 0.154, -0.24 - i * 0.057], rot: [0, 0, -side * 0.18] });
      }
    }
    for (const [x, y] of CUPOLA_BARRELS) {
      b.cyl(0.089, 0.096, 0.27, 16, IRON, { at: [x, y, -0.56], rot: ALONG_Z });
      b.cyl(0.093, 0.093, 0.036, 16, EDGE, { at: [x, y, -0.67], rot: ALONG_Z });
    }
    b.cyl(0.112, 0.112, 1.12, 18, FIELD, { at: [-0.692, -0.104, -0.58], rot: ALONG_Z });
    for (const z of [-1.08, -0.53, -0.09]) {
      b.cyl(0.121, 0.121, 0.063, 18, IRON, { at: [-0.692, -0.104, z], rot: ALONG_Z });
    }
  },
  moving(b) {
    for (const [x, y, tip] of CUPOLA_BARRELS) {
      const ring = (z: number, radius: number, length: number, color: string) =>
        b.cyl(radius, radius, length, 16, color, { at: [x, y, z], rot: ALONG_Z });
      ring(-1.28, 0.043, 1.41, TITANIUM);
      ring(-0.88, 0.066, 0.52, GUNMETAL);
      for (let i = 0; i < 6; i++) ring(-0.77 - i * 0.052, 0.071, 0.024, IRON);
      ring(-1.11, 0.071, 0.042, SIGNAL);
      ring(-1.33, 0.051, 0.068, IRON);
      ring(tip + 0.126, 0.062, 0.244, IRON);
      ring(tip + 0.213, 0.066, 0.035, EDGE);
      for (const dz of [0.063, 0.105, 0.147]) ring(tip + dz, 0.064, 0.019, GRIP);
      ring(tip + 0.018, 0.068, 0.036, GUNMETAL);
      ring(tip, 0.044, 0.006, '#0c1114');
    }
  },
  muzzle: CUPOLA_BARRELS[0],
  follow: 25,
  return: 19,
};

// Keep the same silhouette as the single-feed emplacement in close-up.
export const ROOF_HMG: GunSpec = {
  ...HMG,
  name: 'roof_hmg',
  build(b) {
    HMG.build(b);
    b.box(0.166, 0.018, 0.39, IRON, { at: [0, 0.154, 0.106] });
    for (const side of [-1, 1]) {
      b.box(0.019, 0.015, 0.5, TITANIUM, { at: [side * 0.083, 0.147, 0.075] });
      for (const z of [-0.12, 0.02, 0.24]) b.cyl(0.011, 0.011, 0.006, 6, GRIP, { at: [side * 0.066, 0.165, z] });
    }
    for (let i = 0; i < 9; i++) b.box(0.09, 0.01, 0.012, GRIP, { at: [0, 0.165, -0.043 + i * 0.027] });
    b.box(0.22, 0.21, 0.36, OLIVE, { at: [-0.316, -0.063, 0.024] });
    b.box(0.235, 0.022, 0.374, FIELD, { at: [-0.316, 0.049, 0.024] });
    for (let i = 0; i < 6; i++) {
      const y = 0.093 + 0.041 * Math.sin(i * 0.55);
      b.cyl(0.016, 0.017, 0.122, 10, BRASS, { at: [-0.135 - i * 0.038, y, 0.036], rot: ALONG_Z });
      b.cyl(0.019, 0.019, 0.043, 10, IRON, { at: [-0.135 - i * 0.038, y, 0.047], rot: ALONG_Z });
    }
  },
};
