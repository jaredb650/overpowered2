import type { EnemyId } from '../../../core/gameplay';
import type { Cue, Script, SquadOrders, Step, Trigger } from '../../types';

export const say = (line: string, opts: Omit<Extract<Step, { do: 'say' }>, 'do' | 'line'> = {}): Step =>
  ({ do: 'say', line, ...opts });

export const squad = (tag: string, at: string, men: readonly EnemyId[], orders: SquadOrders = 'hunt'): Step =>
  ({ do: 'squad', tag, at, men, orders, ensure: true });

/** They leave once nobody is looking. One the player watches stays until somebody kills him. */
export const sweep = (...tags: string[]): Script => tags.map(tag => ({ do: 'sweep', tag, unseen: true }));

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
    { do: 'until', when: { any: [{ cleared: tags }, { after: 12 }] } },
  ];
}

const nobodyLeft = (tag: string): Trigger => ({ cleared: tag });

/** What a line is about, when the men alone do not say it: they are up, and the rest holds as well. */
export const up = (tag: string, ...also: Trigger[]): Trigger => ({ all: [{ not: nobodyLeft(tag) }, ...also] });

/** True until a signal: a line that is over when the story moves on, whether it was waiting or half said. */
export const before = (...signals: string[]): Trigger => ({ not: { any: signals.map(signal => ({ signal })) } });

/** Hold for something staged in front of the player, and never for ever. */
export const awaits = (signal: string, seconds: number): Step => ({ do: 'until', when: { any: [{ signal }, { after: seconds }] } });
