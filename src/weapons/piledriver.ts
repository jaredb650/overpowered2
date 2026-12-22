/** Port centres measured back from the crown. Shared by the machined brake and its six flame jets. */
export const PILEDRIVER_BRAKE = { half: 0.029, back: [0.016, 0.037, 0.058] } as const;

/** Contacts on the three-second reload clock, shared by the hands and recorded foley. */
export const PILEDRIVER_RELOAD = {
  seconds: 3, latch: 0.058, detach: 0.192, seat: 0.48, lay: 0.604, slam: 0.704, rear: 0.836, home: 0.894,
} as const;
