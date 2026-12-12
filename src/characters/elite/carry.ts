/**
 * How each Elite carries and reloads what he is holding (`HumanoidAnimator.setCarry`). Weapon places are unit-body metres
 * from the chest; reload points are in the weapon's own space (tools/bake/eliteProps.ts).
 */
import type { CarryPose } from '../animation/index';
import { ELITE_SHIELD_WORLD as SHIELD } from './dims';
import type { EliteId } from './ids';

export const ELITE_CARRY: Record<EliteId, CarryPose> = {
  elite_trooper: {
    weapon: [-0.14, 0.13, 0.35],
    reload: { kind: 'mag', at: [0, -0.05, -0.11], charge: [0.04, 0.11, 0.02] },
  },
  elite_warden: {
    weapon: [-0.14, 0.12, 0.35],
    reload: { kind: 'mag', at: [0, -0.05, -0.11], charge: [0.04, 0.11, 0.02] },
  },
  elite_gunner: {
    // Turn the thick vest away from the rear elbow and lead with the support shoulder.
    weapon: [-0.035, 0.1, 0.39], runDrop: 0.06, turn: 0.57, poleL: [1, 0.04, 0.41], poleR: [-1, -0.39, 0.48],
    reload: { kind: 'mag', at: [0.05, -0.07, 0.1], charge: [0.05, 0.08, 0.1] },
  },
  elite_smg: {
    // Tucked in high and tight; at a run it comes right up under the chin, muzzle dipped.
    weapon: [-0.11, 0.15, 0.33], runDrop: 0.04, runPitch: 0.36, bend: 0.03,
    reload: { kind: 'mag', at: [0, -0.14, 0.085], charge: [0.035, 0.09, -0.02] },
  },
  elite_lmg: {
    // Carried at the ribs under its own weight, elbow out.
    weapon: [-0.06, 0.03, 0.37], pitchShare: 0.85, runDrop: 0.05, runPitch: 0.14, bend: -0.04, steady: 0.7,
    poleR: [-1, -0.38, 0.08],
    reload: { kind: 'belt', at: [0.07, -0.09, 0.07], charge: [0.02, 0.17, 0.08] },
  },
  elite_brute: {
    // Both hands, just above the belt: right on the rear grip, left over the top on the carry bar, leaning back against it.
    weapon: [-0.062, -0.012, 0.443], pitchShare: 0.7, runDrop: 0.01, runPitch: 0.08, bend: -0.1, steady: 0.7,
    poleR: [-1, -0.14, 0.32], poleL: [1, -0.1, 0.19],
    reload: { kind: 'vent', at: [0, 0.15, -0.07], charge: [0.0, 0.19, 0.16] },
  },
  elite_rocketeer: {
    weapon: [-0.3, 0.15, 0.1], pitchShare: 1, runDrop: 0.02, runPitch: 0.06,
    reload: { kind: 'rocket', at: [0, 0.11, 0.68] },
  },
  elite_sniper: {
    weapon: [-0.13, 0.15, 0.3], runDrop: 0.1, runPitch: 0.4,
    reload: { kind: 'mag', at: [0, -0.07, 0.042], charge: [0.045, 0.08, -0.04] },
  },
  elite_riot: {
    // The pistol rides in the shield's firing window; the shield stands square and barely swings. On a knee it comes
    // down until its foot is 4 cm off the floor.
    weapon: [-0.345, -0.062, 0.27], pitchShare: 0.55, runDrop: 0.01, runPitch: 0.03, bend: 0.03, steady: 0.25,
    poleR: [-1, -0.45, -0.25], poleL: [1, -0.2, 1.2],
    // The wrist's place: the hand socket carries the handle 2 cm further in and 10 cm further out than the wrist, and the
    // slab must stand where the game's hit surface is.
    shield: { left: SHIELD.grip.left + 0.024, y: SHIELD.grip.y, ahead: SHIELD.grip.ahead - 0.099, over: 0.1, minY: SHIELD.grip.y - SHIELD.bottom + 0.04 },
    reload: { kind: 'pistol', at: [0, -0.08, 0.0] },
  },
  elite_flamer: {
    weapon: [-0.055, 0.01, 0.37], pitchShare: 0.8, runDrop: 0.03, runPitch: 0.1, steady: 0.75, poleR: [-1, -0.3, 0.26], poleL: [1, -0.41, 0.38],
    reload: { kind: 'mag', at: [0, -0.08, 0.13], charge: [0.04, 0.11, 0.0] },
  },
  elite_advisor: {
    // Held in close and level, even running: he does not wave it about.
    weapon: [-0.12, 0.17, 0.33], runDrop: 0.03, runPitch: 0.1, steady: 0.6,
    reload: { kind: 'mag', at: [0, -0.09, 0.075], charge: [0.035, 0.085, -0.02] },
  },
};
