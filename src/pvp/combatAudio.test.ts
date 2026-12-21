import { Scene, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { lookup } from '../audio/catalog';
import type { PlayOptions } from '../core/contracts';
import { S2C_SNAPSHOT } from '../net/pvpWire';
import { PvpSession } from './client';
import { CombatAudio } from './combatAudio';
import { RemotePlayerManager } from './hitboxes';
import { PVP_PLAYER_FLAG as F } from './types';

function fixture() {
  const manager = new RemotePlayerManager(new Scene());
  manager.setName(2, 'remote');
  const p = manager.get(2)!;
  p.visible = p.alive = p.present = true;
  p.weaponId = 'smg';
  p.lastSeenMs = 0;
  const combat = new CombatAudio();
  const audio = { has: (id: string) => !!lookup(id), play: vi.fn((_id: string, _options?: PlayOptions) => {}) };
  const frame = () => {
    manager.serverTimeMs += 50;
    p.lastSeenMs = manager.serverTimeMs;
    combat.update(audio, manager, new Vector3(), 0.05);
  };
  const ids = () => audio.play.mock.calls.map(([id]) => id);
  return { combat, manager, p, audio, frame, ids };
}

describe('remote combat audio', () => {
  it('uses the actual report at the muzzle and skips kicks, blades and stale bodies', () => {
    const { combat, p, audio, ids } = fixture();
    const muzzle = new Vector3(1, 2, 3);
    for (const id of ['smg', 'shotgun', 'buzzsaw', 'kiln', 'kiln', 'sword'] as const) {
      p.weaponId = id;
      combat.shot(audio, p, muzzle, ++p.lastSeenMs);
    }
    p.weaponId = 'smg';
    p.motion.action = 'kick';
    combat.shot(audio, p, muzzle, 0);
    p.motion.action = null;
    combat.shot(audio, p, muzzle, 500);
    expect(ids()).toEqual(['smg_shot', 'pump_shotgun_shot', 'trommel_shot', 'flame_ignite']);
    expect(audio.play.mock.calls[0][1]?.position).toEqual(muzzle);
  });

  it('does not repeat a frozen firing packet or carry the report across a teleport', () => {
    const { combat, audio, ids } = fixture();
    const manager = new RemotePlayerManager(new Scene(), {
      onShot: (p, muzzle) => combat.shot(audio, p, muzzle, manager.serverTimeMs),
    });
    const frame = (tick: number, x: number, now: number) => {
      if (tick) manager.applySnapshot({
        op: S2C_SNAPSHOT, tick, timeMs: tick * 100, ackSeq: 0, vehicles: [],
        players: [{ slot: 2, team: 1, pos: [x, 0, 0], vel: [0, 0, 0], yaw: 0, pitch: 0, hp: 150, armor: 0,
          flags: F.alive | F.firing, weaponId: 'smg', vehicleSlot: -1, vehicleSeat: 0 }],
      });
      manager.update(0.08, new Vector3(), now);
      combat.update(audio, manager, new Vector3(), 0.08);
    };
    frame(1, 0, 180);
    frame(0, 0, 260);
    frame(2, 16, 300);
    frame(0, 16, 370);
    expect(ids()).toEqual(['smg_shot']);
    manager.dispose();
  });

  it('plays each strike, guard raise and reload once', () => {
    const { p, frame, ids } = fixture();
    frame();
    p.weaponId = 'sword';
    for (const action of ['light', 'heavy', 'lunge', 'kick'] as const) {
      p.motion.action = action;
      p.motion.variant++;
      frame(); frame();
    }
    p.motion.action = null;
    p.flags = F.blocking;
    frame(); frame();
    p.weaponId = 'smg';
    p.flags = F.reloading;
    frame(); frame();
    expect(ids()).toEqual(['katana_swing_light_air', 'katana_swing_heavy_air', 'katana_stab_air', 'kick_swing', 'katana_guard_raise', 'smg_reload']);
  });

  it('requires nearby grounded travel and ignores jumps in position, slides and re-entry', () => {
    const { p, frame, ids } = fixture();
    frame();
    const move = (x: number, flags = 0) => {
      p.position.x = x;
      p.flags = flags;
      p.motion.phase = p.motion.phase ? 0 : Math.PI;
      frame();
    };
    move(0); move(0.3); move(1, F.airborne); move(1.5); move(2, F.slide);
    move(3, F.airborne); move(20); move(40); move(40.4); move(1);
    p.visible = false;
    move(1.5, F.airborne);
    p.visible = true;
    move(2);
    expect(ids()).toEqual(['player_footstep', 'player_land']);
  });

  it('still sends a blocked shot without predicting blood or a hitmarker', () => {
    const send = vi.fn(() => true);
    const spawnImpactFx = vi.fn();
    const session = new PvpSession({
      link: { ready: true, slot: 1, welcome: null, rttMs: 0, serverNow: () => 0, connect() {}, close() {}, send, onMessage: () => () => {} },
      scene: new Scene(), hud: null, bridge: { spawnImpactFx, shotBlocked: (_o, _d, dist) => dist > 2 },
    });
    session.alive = true;
    vi.spyOn(session.players!, 'raycastRemotePlayers').mockReturnValue({ slot: 2, zone: 'head', point: new Vector3(0, 0, -5), dist: 5 });
    expect(session.fire({ origin: [0, 0, 0], dir: [0, 0, -1], weaponId: 'smg' })).toBeNull();
    expect(send).toHaveBeenCalledOnce();
    expect(spawnImpactFx).not.toHaveBeenCalled();
    expect(session.stats.predictedHits).toBe(0);
    session.dispose();
  });
});
