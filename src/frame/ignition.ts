/** Time in the pilot's startup cycle. The switch detents also trigger the audible contacts. */
export const IGNITION_SECONDS = 2.4;
export const CIRCUITS = [
  { name: 'PWR', at: 0.12, status: 'MAIN BUS' },
  { name: 'HYD', at: 0.26, status: 'HYDRAULIC PRESSURE' },
  { name: 'DRV', at: 0.41, status: 'DRIVE COUPLING' },
  { name: 'WPN', at: 0.55, status: 'WEAPON LINK' },
  { name: 'OPT', at: 0.68, status: 'SIGHT ALIGNMENT' },
] as const;
export const ONLINE = 0.81;
