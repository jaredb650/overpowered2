import { outQuad } from '../../../../weapons/viewmodels/curves';

// The wrist reaches the top in two frames. Return with zero initial speed
// instead of reversing sharply on the frame that samples the peak.
export function kick(s: number): number {
  if (s <= 0) return 0;
  if (s < 0.03) return outQuad(s / 0.03);
  const u = (s - 0.03) / 0.038;
  return (1 + u) * Math.exp(-u);
}
