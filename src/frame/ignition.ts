import { clamp } from '../core/math';

/** Time in the pilot's startup cycle. The switch detents also trigger the audible contacts. */
export const BLACK_SECONDS = 0.15;
export const DISPLAY_SECONDS = 0.7;
export const EQUIPMENT_SECONDS = 2.4;
export const IGNITION_SECONDS = DISPLAY_SECONDS + EQUIPMENT_SECONDS;

/** The rack stays unpowered until the window has a stable picture. */
export function equipment(elapsed: number): number {
  return elapsed >= IGNITION_SECONDS ? 1 : Math.max(0, elapsed - DISPLAY_SECONDS) / EQUIPMENT_SECONDS;
}

export const CIRCUITS = [
  { name: 'PWR', at: 0.12, status: 'MAIN BUS' },
  { name: 'HYD', at: 0.26, status: 'HYDRAULIC PRESSURE' },
  { name: 'DRV', at: 0.41, status: 'DRIVE COUPLING' },
  { name: 'WPN', at: 0.55, status: 'WEAPON LINK' },
  { name: 'OPT', at: 0.68, status: 'SIGHT ALIGNMENT' },
] as const;
export const ONLINE = 0.81;

// The same moments on the clock of the whole startup, in seconds.
const seconds = (share: number) => DISPLAY_SECONDS + share * EQUIPMENT_SECONDS;
export const RELAYS = CIRCUITS.map(c => seconds(c.at));
export const ONLINE_SECONDS = seconds(ONLINE);
/** Two heartbeats of standby power in the dark. */
export const BEATS = [0.12, 0.36] as const;
/** The reactor winds up from the drive relay and drops onto its mounts just before the end. */
export const SPOOL = { from: RELAYS[2]!, to: seconds(0.75) } as const;

/** Every sound of the startup. `cab` ones belong to the windscreen. */
export const CUES: readonly { at: number; id: string; pitch?: number; volume?: number; cab?: true }[] = [
  { at: BEATS[0], id: 'frame_land', pitch: 0.5, volume: 0.4 },
  { at: BLACK_SECONDS, id: 'frame_monitor', cab: true },
  { at: BEATS[1], id: 'frame_land', pitch: 0.44, volume: 0.3 },
  { at: RELAYS[0]!, id: 'frame_spool' },
  ...CIRCUITS.flatMap((c, i) => [
    { at: RELAYS[i]!, id: 'frame_lock', pitch: 0.8 + c.at * 0.64, volume: 0.49 },
    { at: RELAYS[i]!, id: 'frame_latch', pitch: 0.62 + i * 0.06, volume: 0.42 },
  ]),
  { at: RELAYS[1]! + 0.1, id: 'frame_vent', pitch: 1.3, volume: 0.3, cab: true },
  { at: SPOOL.to, id: 'frame_land', pitch: 0.58, volume: 0.5 },
  { at: ONLINE_SECONDS, id: 'frame_ready', volume: 0.72 },
  { at: ONLINE_SECONDS, id: 'frame_link' },
];

/** Metres the cage shakes on its dampers: a knock per relay, the reactor's rising tremor, and the thump as it settles. */
export function shudder(elapsed: number): number {
  let y = 0;
  for (const at of RELAYS) {
    const age = elapsed - at;
    if (age > 0 && age < 0.4) y += 0.0042 * Math.exp(-age * 15) * Math.sin(age * 88);
  }
  const wind = clamp((elapsed - SPOOL.from) / (SPOOL.to - SPOOL.from));
  if (wind > 0 && wind < 1) y += 0.0018 * wind * Math.sin((elapsed - SPOOL.from) * (70 + 45 * wind));
  const settled = elapsed - SPOOL.to;
  if (settled > 0) y -= 0.011 * Math.exp(-settled * 8) * Math.sin(settled * 34);
  return y;
}

/** Seconds the machine takes to stand up from its parked crouch, and into them the moment its eye opens. */
export const STAND_SECONDS = 1.1, WAKE_SECONDS = 0.45;

/** 1 crouched, 0 standing: it heaves itself up, overshoots a little and settles on its struts. */
export function crouch(age: number): number {
  const k = clamp(age / STAND_SECONDS);
  return (1 - k) ** 2.4 * Math.cos(k * 5.2);
}

/** 0 glare shields down, 1 stowed. They unlatch with a drop, then the rams throw them up against their stops. */
export function shieldLift(elapsed: number): number {
  const age = elapsed - RELAYS[1]!;
  if (age <= 0) return 0;
  const k = clamp((age - 0.1) / 0.5);
  return 1 - (1 - k) ** 3 * Math.cos(k * 7) - 0.1 * Math.sin(Math.PI * clamp(age / 0.13));
}
