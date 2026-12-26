/** What the sight is told of the weapons: whose reload the pilot is waiting for, and which shoulder has the sight. */
import { describe, expect, it } from 'vitest';
import type { GunnerWeapon } from '../vehicles/hud';
import type { ShoulderKind } from './loadout';
import { PilotSight, READY_SECONDS, stepWait, type Wait } from './pilotSight';
import { SHOULDER_REGISTRY } from './shoulders/registry';
import type { ShoulderCue } from './shoulders/types';

const DT = 1 / 60;
const wait = (): Wait => new PilotSight().waits[0]!;
/** Runs a reload of `seconds` on `w` until `until` seconds are done. */
function reload(w: Wait, seconds: number, until = seconds, pressedAt = -1): void {
  const row: GunnerWeapon = { name: '', ammo: 0, max: 10, reload: 0 };
  for (let i = 1; i <= Math.round(until / DT); i++) {
    row.reload = Math.min(1, i * DT / seconds);
    stepWait(w, DT, row, 'cannon40', 'RMB', i === pressedAt);
  }
}

describe('what is not ready', () => {
  it('says nothing of a weapon that can fire, a half-full magazine being topped up among them', () => {
    const w = wait();
    stepWait(w, DT, { name: '', ammo: 10, max: 10, reload: -1 }, 'cannon40', 'RMB', true);
    expect(w.state).toBe(0);
    stepWait(w, DT, { name: '', ammo: 3, max: 6, reload: 0.4 }, 'shotgun', 'RMB', true);
    expect(w.state).toBe(0);
  });

  it('counts down the real seconds, then shows READY for a moment and goes', () => {
    const w = wait();
    reload(w, 3.1, 1.1);
    expect(w).toMatchObject({ state: 1, key: 'RMB', name: '40MM', word: 'RELOAD' });
    expect(w.progress).toBeCloseTo(1.1 / 3.1, 2);
    expect(w.left).toBeCloseTo(2, 1);
    const full: GunnerWeapon = { name: '', ammo: 10, max: 10, reload: -1 };
    stepWait(w, DT, full, 'cannon40', 'RMB', false);
    expect(w).toMatchObject({ state: 2, word: 'READY' });
    for (let t = 0; t < READY_SECONDS; t += DT) stepWait(w, DT, full, 'cannon40', 'RMB', false);
    expect(w.state).toBe(0);
  });

  it('waits for a heat gun only while it is locked out', () => {
    const w = wait();
    stepWait(w, DT, { name: '', ammo: 20, max: 100, reload: -1 }, 'rotary', 'LMB', true);
    expect(w.state).toBe(0);
    stepWait(w, DT, { name: '', ammo: 20, max: 100, reload: 0.2 }, 'rotary', 'LMB', false);
    expect(w).toMatchObject({ state: 1, word: 'VENT' });
  });

  it('jumps when the trigger is pulled too soon, and only then', () => {
    const w = wait();
    // The pull that fired the last round is no such thing.
    reload(w, 3, DT, 1);
    expect(w).toMatchObject({ state: 1, kick: 0 });
    reload(w, 3, 0.5, Math.round(0.5 / DT));
    expect(w.kick).toBe(1);
  });

  it('does not flash READY after the Stake Blaster\'s jab', () => {
    const w = wait();
    reload(w, 0.5);
    stepWait(w, DT, { name: '', ammo: 1, max: 1, reload: -1 }, 'bunker', 'LMB', false);
    expect(w.state).toBe(0);
  });

  it('names a mount that is shot off when its key is pressed, with no made-up time', () => {
    const w = wait(), row: GunnerWeapon = { name: '', ammo: 0, max: 6, reload: 0.5 };
    stepWait(w, DT, row, 'pod6', 'G', false, false);
    expect(w.state).toBe(0);
    stepWait(w, DT, row, 'pod6', 'G', true, false);
    expect(w).toMatchObject({ state: 1, word: 'OFFLINE', progress: -1, left: -1 });
  });
});

describe('the shoulder that has the sight', () => {
  const shoulder = (kind: ShoulderKind, live = false) => ({ kind, live, fillCue(c: ShoulderCue) { c.live = this.live; c.word = kind; } });

  it('takes the held weapon\'s shape, keeps it a moment, then lets it go', () => {
    const g = new PilotSight(), worn = [shoulder('pod6'), shoulder('mortar')];
    g.shoulder(DT, worn, i => i === 1);
    expect(g).toMatchObject({ slot: 1, kind: 'mortar', held: true });
    expect(g.cue.word).toBe('mortar');
    g.shoulder(0.3, worn, () => false);
    expect(g).toMatchObject({ kind: 'mortar', held: false });
    g.shoulder(0.3, worn, () => false);
    expect(g).toMatchObject({ slot: -1, kind: null });
  });

  it('stays with a missile still being steered, until another key is held', () => {
    const g = new PilotSight(), worn = [shoulder('wire', true), shoulder('pod6')];
    for (let i = 0; i < 5; i++) g.shoulder(1, worn, () => false);
    expect(g.kind).toBe('wire');
    g.shoulder(DT, worn, i => i === 1);
    expect(g.kind).toBe('pod6');
  });

  it('is told only what is so by every shoulder weapon there is, fresh from the rack', () => {
    for (const plugin of Object.values(SHOULDER_REGISTRY)) {
      const ctx = { audio: {}, render: {}, enemies: { alive: [] }, combat: {} } as never;
      const g = new PilotSight(), w = plugin.create(ctx);
      g.shoulder(DT, [w], () => true);
      expect(g.kind).toBe(w.kind);
      expect(g.cue.live, w.kind).toBe(false);
      expect(g.cue.count, w.kind).toBeLessThanOrEqual(Math.max(g.cue.max, 0));
      for (const n of [g.cue.level, g.cue.range, g.cue.seconds]) expect(Number.isFinite(n), w.kind).toBe(true);
    }
  });
});
