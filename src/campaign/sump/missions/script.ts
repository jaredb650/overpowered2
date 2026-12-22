import type { EnemyId } from '../../../core/gameplay';
import type { Cue, Script, SquadOrders, Step, Trigger } from '../../types';

export const say = (line: string, opts: Omit<Extract<Step, { do: 'say' }>, 'do' | 'line'> = {}): Step =>
  ({ do: 'say', line, ...opts });

export const squad = (tag: string, at: string, men: readonly EnemyId[], orders: SquadOrders = 'hunt'): Step =>
  ({ do: 'squad', tag, at, men, orders, ensure: true });

export const sweep = (...tags: string[]): Script => tags.map(tag => ({ do: 'sweep', tag }));

/** A zone tests the current frame only. Accept the rest of the approach if a dash crossed its first box. */
export const reached = (...zones: string[]): Trigger => ({ any: zones.map(zone => ({ zone })) });

/** React once to an intermediate milestone. A single blast can push through several in one frame. */
export function during(signal: string, until: readonly string[], run: Script): Cue {
  return { when: { all: [{ signal }, { not: { any: until.map(signal => ({ signal })) } }] }, run };
}

/** Let the escort cover isolated stragglers after a real fight. Never include the required boss in these tags. */
export function breakWave(tags: string[], seconds = 24): Script {
  return [
    { do: 'until', when: { any: [
      { cleared: tags },
      { all: [{ after: seconds }, ...tags.map(tag => ({ tag, left: 1 }))] },
    ] } },
    ...sweep(...tags),
  ];
}
