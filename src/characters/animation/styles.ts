/** Per-archetype movement character. Pure tuning data. */
export interface MoveStyle {
  /** Forward curl of the spine at rest, radians. */
  hunch: number;
  /** Head compensation so the eyes stay level under the hunch. 1 keeps the gaze flat. */
  gazeLift: number;
  /** Hip height as a fraction of standing height. */
  crouch: number;
  /** Stance half-width multiplier. */
  stance: number;
  /** Arm spread at rest, 0 tight, 1 wide. The Bloater needs extra room for its belly. */
  armsOut: number;
  /** Multiplies step frequency. */
  cadence: number;
  /** Multiplies pelvis bob and sway. */
  bounce: number;
  /** Twitch amplitude layered on idle. */
  twitch: number;
  /** Fraction of arm length the hands ride above a dead hang, for heavy fists that would drag. */
  armLift: number;
}

const base: MoveStyle = { hunch: 0.06, gazeLift: 0.8, crouch: 0.97, stance: 1, armsOut: 0.2, cadence: 1, bounce: 1, twitch: 0, armLift: 0 };

export const STYLES: Record<string, MoveStyle> = {
  husk: { ...base, hunch: 0.66, gazeLift: 0.95, crouch: 0.88, armsOut: 0.1, cadence: 1.1, bounce: 1.25, twitch: 0.2 },
  trooper: { ...base, hunch: 0.14, crouch: 0.93 },
  gunner: { ...base, hunch: 0.16, crouch: 0.93, stance: 1.1, cadence: 0.95, armsOut: 0.3 },
  brute: { ...base, hunch: 0.26, crouch: 0.92, stance: 1.3, armsOut: 0.7, cadence: 0.86, bounce: 1.2 },
  stalker: { ...base, hunch: 0.3, crouch: 0.86, stance: 0.9, cadence: 1.12, bounce: 0.7, armsOut: 0.35 },
  rocketeer: { ...base, hunch: 0.14, crouch: 0.94, stance: 1.1, cadence: 0.95 },
  sniper: { ...base, hunch: 0.16, crouch: 0.92, stance: 0.9 },
  riot: { ...base, hunch: 0.16, crouch: 0.92, stance: 1.2, cadence: 0.9 },
  leaper: { ...base, hunch: 0.62, gazeLift: 1, crouch: 0.78, stance: 1.2, armsOut: 0.4, cadence: 1.2, bounce: 1.4, twitch: 0.3 },
  bomber: { ...base, hunch: 0.32, crouch: 0.92, cadence: 1.1, bounce: 1.3, twitch: 0.1 },
  burner: { ...base, hunch: 0.16, crouch: 0.93, stance: 1.2, cadence: 0.88, armsOut: 0.4 },
  bombSuit: { ...base, hunch: 0.14, crouch: 0.95, stance: 1.35, armsOut: 0.6, cadence: 0.84, bounce: 1.1 },
  warden: { ...base, hunch: 0.13, crouch: 0.94, stance: 1.05, cadence: 0.94, bounce: 0.8 },
  juggernaut: { ...base, hunch: 0.3, crouch: 0.94, stance: 1.5, armsOut: 0.8, cadence: 0.96, bounce: 1.1, armLift: 0.14 },
  contractor: { ...base, hunch: 0.08, crouch: 0.95 },
  bailiff: { ...base, hunch: 0.1, crouch: 0.93, cadence: 1.04, bounce: 0.85 },
  bailiffHeavy: { ...base, hunch: 0.15, crouch: 0.93, stance: 1.2, cadence: 0.92, armsOut: 0.35 },
  titan: { ...base, hunch: 0.24, crouch: 0.96, stance: 1.5, armsOut: 0.75, cadence: 0.98, bounce: 1.05, armLift: 0.3 },
  tiamat: { ...base, hunch: 0.26, crouch: 0.94, stance: 1.48, armsOut: 0.84, cadence: 0.98, bounce: 1.08, armLift: 0.16 },
  // Campaign Mission 8 — The Sump (Form 7743-R) new enemy & boss styles
  spitter: { ...base, hunch: 0.75, gazeLift: 1.0, crouch: 0.84, stance: 1.15, armsOut: 0.15, cadence: 0.85, bounce: 0.7, twitch: 0.1 },
  butcher: { ...base, hunch: 0.3, crouch: 0.92, stance: 1.35, armsOut: 0.6, cadence: 0.85, bounce: 1.15, armLift: 0.1 },
  bloater: { ...base, hunch: 0.12, crouch: 0.95, stance: 1.7, armsOut: 1.67, cadence: 0.6, bounce: 1.5, twitch: 0.25, armLift: 0.44 },
  clone_haywire: { ...base, hunch: 0.2, crouch: 0.9, stance: 0.85, armsOut: 0.25, cadence: 1.35, bounce: 1.3, twitch: 0.6 },
  howler: { ...base, hunch: 0.4, gazeLift: 1.1, crouch: 0.86, stance: 0.8, armsOut: 0.15, cadence: 1.25, bounce: 1.1, twitch: 0.45 },
  lurker: { ...base, hunch: 0.85, gazeLift: 1.2, crouch: 0.72, stance: 1.1, armsOut: 0.45, cadence: 1.3, bounce: 0.6, twitch: 0.25 },
  turned_bailiff: { ...base, hunch: 0.18, crouch: 0.93, stance: 1.02, armsOut: 0.2, cadence: 0.95, bounce: 0.85, twitch: 0.35 },
  misprint: { ...base, hunch: 0.34, crouch: 0.94, stance: 1.45, armsOut: 0.65, cadence: 0.8, bounce: 1.1, twitch: 0.25, armLift: 0.15 },
  // Endless Humans: Overtime movement character.
  outpost_commander: { ...base, hunch: 0.03, crouch: 0.985, stance: 0.96, armsOut: 0.16 },
  ot_officer: { ...base, hunch: 0.03, gazeLift: 0.7, crouch: 0.985, stance: 0.96, armsOut: 0.16, cadence: 0.98, bounce: 0.65 },
  ot_item9: { ...base, hunch: 0.14, gazeLift: 1.05, crouch: 0.94, stance: 1.28, armsOut: 0.38, cadence: 0.76, bounce: 0.62 },
  ot_linked: { ...base, hunch: 0.10, crouch: 0.94, stance: 0.98, armsOut: 0.20, cadence: 1.06, bounce: 0.82 },
  ot_rook: { ...base, hunch: 0.10, crouch: 0.95, stance: 0.92, armsOut: 0.18, cadence: 1.08, bounce: 0.88 },
  ot_provost_coat: { ...base, hunch: 0.02, gazeLift: 0.6, crouch: 0.99, stance: 1.06, armsOut: 0.5, cadence: 0.88, bounce: 0.52 },
  ot_provost_tunic: { ...base, hunch: 0.04, gazeLift: 0.7, crouch: 0.98, stance: 1.08, armsOut: 0.24, cadence: 0.96, bounce: 0.62 },
  ot_mp: { ...base, hunch: 0.14, crouch: 0.93, stance: 1.20, armsOut: 0.28, cadence: 0.90, bounce: 0.85 },
  // The swordsmen: one glides low on quick feet and hardly bobs, the other puts his whole weight through each step.
  ot_retainer: { ...base, hunch: 0.05, gazeLift: 0.9, crouch: 0.9, stance: 1.3, cadence: 1.2, bounce: 0.24, armsOut: 0.3 },
  ot_incumbent: { ...base, hunch: 0.08, gazeLift: 0.9, crouch: 0.95, stance: 1.34, cadence: 0.8, bounce: 1.05, armsOut: 0.7 },
  // The Elite Troops: a lower, more deliberate gait than the militia's, each by its weight. The Advisor is the lightest on
  // his feet; the Heavy Gunner lumbers wide.
  elite_trooper: { ...base, hunch: 0.15, crouch: 0.925, stance: 1.06, cadence: 1.0, bounce: 0.82, armsOut: 0.26 },
  elite_gunner: { ...base, hunch: 0.28, crouch: 0.86, stance: 1.44, cadence: 0.94, bounce: 0.95, armsOut: 0.45 },
  elite_smg: { ...base, hunch: 0.34, crouch: 0.84, stance: 0.94, cadence: 1.14, bounce: 0.8, armsOut: 0.2, twitch: 0.08 },
  elite_lmg: { ...base, hunch: 0.13, crouch: 0.94, stance: 1.26, cadence: 0.95, bounce: 0.9, armsOut: 0.36 },
  elite_brute: { ...base, hunch: 0.18, crouch: 0.955, stance: 1.42, armsOut: 0.75, cadence: 0.86, bounce: 1.0 },
  elite_rocketeer: { ...base, hunch: 0.15, crouch: 0.93, stance: 1.12, cadence: 0.93, bounce: 0.9, armsOut: 0.3 },
  elite_sniper: { ...base, hunch: 0.18, crouch: 0.91, stance: 0.94, cadence: 0.96, bounce: 0.7, armsOut: 0.18 },
  elite_riot: { ...base, hunch: 0.18, crouch: 0.91, stance: 1.3, cadence: 0.86, bounce: 0.8, armsOut: 0.4 },
  elite_warden: { ...base, hunch: 0.12, crouch: 0.93, stance: 1.0, cadence: 1.02, bounce: 0.75, armsOut: 0.22 },
  elite_flamer: { ...base, hunch: 0.17, crouch: 0.92, stance: 1.2, cadence: 0.9, bounce: 0.95, armsOut: 0.42 },
  elite_advisor: { ...base, hunch: 0.12, gazeLift: 0.9, crouch: 0.915, stance: 0.96, cadence: 1.12, bounce: 0.62, armsOut: 0.24 },
};
