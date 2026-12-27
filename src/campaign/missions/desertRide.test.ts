/** Desert Raid's sections on wheels, played through the real runner: the ride in, the wall, the way out and the ending. */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { groundY } from '../../world/map/desert/land';
import { DESERT_Z } from '../../world/map/desert/plan';
import { DesertRaid } from '../desertRaid';
import type { QuistHooks } from '../desert/types';
import type { CampaignHud } from '../hud';
import { MissionRunner } from '../runner';
import { FakeHost } from '../testkit';
import { DESERT_RAID } from './desertRaid';

const FRAME = 1 / 30;
const line = (key: string): string => `mission.desert_raid.${key}`;

function play(beat: string, signals: Record<string, readonly string[]>, stop: (run: MissionRunner) => boolean, most = 200) {
  const host = new FakeHost();
  const run = new MissionRunner(DESERT_RAID, host);
  const sent = new Set<string>();
  run.start(beat);
  let t = 0;
  for (; t < most && run.state === 'running' && !stop(run); t += FRAME) {
    const film = host.cutsceneDone;
    host.cutsceneDone = null;
    film?.(false);
    // Each call the script makes is answered with what the real thing would signal, a second later.
    for (const [call, names] of Object.entries(signals)) if (host.calls.some(([n]) => n === call)) for (const name of names) if (!sent.has(name)) {
      sent.add(name);
      run.signal(name);
    }
    run.update(FRAME);
  }
  return { host, run, t };
}

describe('Desert Raid on wheels', () => {
  it('the ride in: the column is there for the film, the player gets on after it, and every line has its cue', () => {
    const { host, run } = play('approach', { 'dr.approachStart': ['dr:second_pack', 'dr:town_sighted'] }, () => false, 30);
    const order = host.calls.map(([n]) => n);
    expect(order.slice(0, 3)).toEqual(['dr.approachStage', 'dr.escortStart', 'dr.approachStart']);
    for (const key of ['tiamat.approach.start', 'radio.approach.lookouts', 'quist.approach.warn', 'radio.approach.bikes', 'tiamat.approach.horizon']) expect(host.said).toContain(line(key));
    expect(run.beat!.id).toBe('approach');
    run.signal('dr:approach_done');
    run.update(FRAME);
    expect(run.beat!.id).toBe('the_wall');
  });

  it('gets to the wall by itself if nothing ever says the road is done', () => {
    expect(play('approach', {}, r => r.beat!.id === 'the_wall', 70).run.beat!.id).toBe('the_wall');
  });

  it('the wall rises in stages, calls the Warthog after the gate has been boasted about, and cannot stall', () => {
    const { host, run, t } = play('the_wall', {}, r => r.beat!.id === 'the_warren', 150);
    expect(run.beat!.id).toBe('the_warren');
    expect(t).toBeLessThan(110);
    const order = host.calls.map(([n, arg]) => (arg === undefined ? n : `${n}:${arg}`));
    const at = (n: string) => order.indexOf(n);
    expect(at('dr.sideTruckWest')).toBeGreaterThan(at('dr.wallLoop'));
    expect(at('dr.sideTruckEast')).toBeGreaterThan(at('dr.sideTruckWest'));
    expect(at('dr.wallSurge:1')).toBeGreaterThan(at('dr.sideTruckEast'));
    expect(at('dr.wallSurge:2')).toBeGreaterThan(at('dr.wallSurge:1'));
    expect(at('dr.warthogGate')).toBeGreaterThan(at('dr.wallSurge:2'));
    expect(at('dr.dismount')).toBeGreaterThan(at('dr.warthogGate'));
    const said = (key: string) => host.said.indexOf(line(key));
    expect(said('quist.wall.gate')).toBeGreaterThanOrEqual(0);
    expect(said('tiamat.wall.warthog')).toBeGreaterThan(said('quist.wall.gate'));
    expect(said('radio.wall.warthog')).toBeGreaterThan(said('tiamat.wall.warthog'));
    expect(said('tiamat.wall.breached')).toBeGreaterThan(said('radio.wall.warthog'));
  });

  it('the way out: aboard, chased, the rig, the arch, the ending, won, with Quist and without him', () => {
    for (const quist of [true, false]) {
      const { host, run } = play('exfil', {
        'dr.exfilArrive': ['dr:exfil_boarded'],
        'dr.exfilChase': ['dr:hauler_out', 'dr:hauler_needle', 'dr:hauler_dead', 'dr:exfil_clear'],
        'dr.endingCutscene': quist ? ['dr:ending_quist_captured', 'dr:ending_done'] : ['dr:ending_done'],
      }, () => false);
      expect(run.state).toBe('won');
      expect(run.objectives).toHaveLength(0);
      expect(host.said).toContain(line('tiamat.exfil.airstrike'));
      expect(host.said.includes(line('quist.ending.3'))).toBe(quist);
      expect(host.said).toContain(line('council.exfil.scold'));
      expect(host.said).toContain(line('tiamat.exfil.defiant'));
    }
  });

  it('is won even if the chase and the film never say they are over', () => {
    expect(play('exfil', { 'dr.exfilArrive': ['dr:exfil_boarded'] }, () => false, 400).run.state).toBe('won');
  });

  it('starts the player on the sand and films it from above the sand', () => {
    expect(DESERT_RAID.marks.approachStart!.at[1]).toBeCloseTo(groundY(0, DESERT_Z.approachStart), 0);
    for (const shot of DESERT_RAID.cutscenes.opening!.shots) for (let k = 0; k <= 1; k += 0.05) {
      const [x, y, z] = [0, 1, 2].map(i => shot.from[i]! + (shot.to[i]! - shot.from[i]!) * k) as [number, number, number];
      expect(y - groundY(x, z)).toBeGreaterThan(1);
      // Never within the arch or the rock it stands in.
      expect(Math.abs(z - DESERT_Z.needle)).toBeGreaterThan(25);
    }
  });

  it('a death on the way out does not cost him the prisoner; a new run does', () => {
    const ctx = {
      render: { scene: new THREE.Scene(), materials: { patch: <T>(m: T) => m } }, campaign: { returning: false },
      player: { position: new THREE.Vector3() }, hud: {}, enemies: { alive: [] }, events: { on: () => () => {}, emit: () => {} },
    } as unknown as Ctx & { campaign: { returning: boolean } };
    const director = new DesertRaid(ctx, new MissionRunner(DESERT_RAID, new FakeHost()), { speak: vi.fn() } as unknown as CampaignHud);
    let hooks: QuistHooks | null = null;
    vi.spyOn(director.setpieces, 'startPlaneChase').mockImplementation(h => { hooks = h; });
    director.call('dr.planeStart');
    hooks!.onOutcome('captured');
    expect(director.quistCaptured).toBe(true);
    ctx.campaign.returning = true;
    director.reset();
    expect(director.quistCaptured).toBe(true);
    ctx.campaign.returning = false;
    director.reset();
    expect(director.quistCaptured).toBe(false);
  });
});
