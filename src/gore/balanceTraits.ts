import { mulberry32 } from '../core/math';

export interface BalanceTraits {
  readonly latency: number;
  readonly skill: number;
  readonly pain: number;
  readonly defense: number;
  readonly side: -1 | 1;
}

const profiles = new WeakMap<object, BalanceTraits>();
const neutral: BalanceTraits = { latency: 1, skill: 1, pain: 1, defense: 1, side: 1 };

/** Sample once per spawn. A pooled root gets a new profile, a new rag for the same actor keeps it. */
export function assignBalanceTraits(root: object, uid: number): void {
  const next = mulberry32(uid ^ 0x34ac75b1);
  profiles.set(root, {
    latency: 0.82 + 0.36 * next(),
    skill: 0.89 + 0.22 * next(),
    pain: 0.86 + 0.28 * next(),
    defense: 0.85 + 0.30 * next(),
    side: next() < 0.5 ? -1 : 1,
  });
}

/** Unowned rigs (previews and test fixtures) use the calibrated response. */
export function balanceTraits(root: object): BalanceTraits {
  return profiles.get(root) ?? neutral;
}
