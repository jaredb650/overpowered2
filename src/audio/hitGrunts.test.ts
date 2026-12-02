import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import type { AudioSystem, GameEvents, PlayOptions } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { lookup } from './catalog';
import { CUT_GAP, GRUNT_CAP, GRUNT_GAP, GRUNT_RANGE, HIT_GRUNT_ID, HitGrunts, VOICE_PITCH, type GruntWho } from './hitGrunts';
import { painfulHit } from '../enemies/hitVoice';

type Hit = GameEvents['enemy:pained'];
let uids = 0;
function man(x = 5, over: Record<string, unknown> = {}): EnemyInstance {
  const p = new Vector3(x, 1, 0);
  return { uid: ++uids, id: 'trooper', isBoss: false, machine: false, alive: true, burning: 0, position: p, center: p, ...over } as unknown as EnemyInstance;
}
const bullet = (e: EnemyInstance, over: Record<string, unknown> = {}, result: Record<string, unknown> = {}): Hit => ({
  enemy: e,
  damage: { type: 'bullet', source: 'smg', amount: 10, ...over },
  result: { dealt: 10, killed: false, blocked: false, severed: [], ...result },
} as unknown as Hit);

function rig(who: Partial<GruntWho> = {}) {
  let now = 10;
  const played: { id: string; o: PlayOptions }[] = [];
  const audio = { play: (id: string, o: PlayOptions = {}) => { played.push({ id, o: { ...o } }); return null; } } as unknown as AudioSystem;
  const grunts = new HitGrunts(audio, () => now, () => new Vector3(0, 1, 0), { voice: () => -1, voiceless: () => false, pitch: () => 1, ...who });
  return { grunts, played, at: (t: number) => { now = t; }, get now() { return now; } };
}

describe('soldier pain grunts', () => {
  it('has the owner\'s seven takes in the catalogue, on the voice bus, with a near and far range', () => {
    const def = lookup(HIT_GRUNT_ID)!;
    expect(def.kind).toBe('sample');
    expect(def.files).toHaveLength(7);
    expect(def.files!.every(f => f.startsWith('gore2/vox_hit_human_'))).toBe(true);
    expect(def.near).toBeGreaterThan(0);
    expect(def.far).toBeGreaterThan(def.near);
    // Under the dying line, and not the synth bark's id.
    expect(def.volume!).toBeLessThan(lookup('vox_dying_human')!.volume!);
  });

  it('a man hit and hurt cries out once, from his body, on his kind\'s pitch and his voice\'s tilt', () => {
    const r = rig({ voice: () => 1, pitch: () => 0.7 });
    const e = man();
    r.grunts.hit(bullet(e));
    expect(r.played).toHaveLength(1);
    expect(r.played[0]!.id).toBe(HIT_GRUNT_ID);
    expect(r.played[0]!.o.position).toBe(e.center);
    expect(r.played[0]!.o.pitch).toBeCloseTo(0.7 * VOICE_PITCH[1]!, 5);
  });

  it('gives each of the four soldier voices its own tilt, a few percent off the kind\'s pitch', () => {
    expect(VOICE_PITCH).toHaveLength(4);
    expect(new Set(VOICE_PITCH).size).toBe(4);
    for (const p of VOICE_PITCH) expect(Math.abs(p - 1)).toBeLessThanOrEqual(0.07);
    for (let v = 0; v < 4; v++) {
      const r = rig({ voice: () => v, pitch: () => 1 });
      r.grunts.hit(bullet(man()));
      expect(r.played[0]!.o.pitch).toBeCloseTo(VOICE_PITCH[v]!, 5);
    }
  });

  it('is one grunt per man per GRUNT_GAP, however many rounds: a machine gun is not a grunt a round', () => {
    const r = rig();
    const e = man();
    for (let i = 0; i < 30; i++) { r.at(10 + i * 0.03); r.grunts.hit(bullet(e)); }
    expect(r.played).toHaveLength(1);
    r.at(10 + GRUNT_GAP + 0.01);
    r.grunts.hit(bullet(e));
    expect(r.played).toHaveLength(2);
  });

  it('has no grunt for a dead man, the hit that kills him, a guess that it will, or a plate that stopped it', () => {
    const r = rig();
    r.grunts.hit(bullet(man(5, { alive: false })));
    r.grunts.hit(bullet(man(), {}, { killed: true }));
    r.grunts.hit(bullet(man(), {}, { killSoon: true }));
    r.grunts.hit(bullet(man(), {}, { sure: 'kill' }));
    r.grunts.hit(bullet(man(), {}, { doomed: true }));
    r.grunts.hit(bullet(man(), {}, { blocked: true }));
    r.grunts.hit(bullet(man(), {}, { dealt: 0 }));
    expect(r.played).toHaveLength(0);
  });

  it('is silent for a man on fire or burnt (burn voices own him), and for a throat or lung wound', () => {
    const r = rig({ voiceless: e => e.uid === mute.uid });
    const mute = man();
    r.grunts.hit(bullet(man(5, { burning: 3 })));
    r.grunts.hit(bullet(man(5, { burnt: true })));
    r.grunts.hit(bullet(mute));
    expect(r.played).toHaveLength(0);
    r.grunts.hit(bullet(man()));
    expect(r.played).toHaveLength(1);
  });

  it('is for men, not zombies, machines or bosses', () => {
    const r = rig();
    r.grunts.hit(bullet(man(5, { id: 'husk' })));
    r.grunts.hit(bullet(man(5, { machine: true, id: 'drone' })));
    r.grunts.hit(bullet(man(5, { isBoss: true })));
    expect(r.played).toHaveLength(0);
  });

  it('counts bullets, pellets, blades, blows, blasts, and not fire, blood or the world', () => {
    const ok = { dealt: 5, blocked: false };
    for (const type of ['bullet', 'pellet', 'slash', 'melee', 'crush', 'explosive']) expect(painfulHit({ type, source: 'x' } as never, ok)).toBe(true);
    expect(painfulHit({ type: 'fire', source: 'kiln' } as never, ok)).toBe(false);
    expect(painfulHit({ type: 'true', source: 'bleed' } as never, ok)).toBe(false);
    expect(painfulHit({ type: 'bullet', source: 'burn' } as never, ok)).toBe(false);
    expect(painfulHit({ type: 'melee', source: 'trample' } as never, ok)).toBe(false);
    expect(painfulHit({ type: 'bullet', source: 'smg' } as never, { dealt: 5, blocked: true })).toBe(false);
  });

  it('holds GRUNT_CAP voices at once and none from beyond its range', () => {
    const r = rig();
    for (let i = 0; i < GRUNT_CAP + 3; i++) r.grunts.hit(bullet(man(4 + i)));
    expect(r.played).toHaveLength(GRUNT_CAP);
    r.at(20);
    r.grunts.hit(bullet(man(GRUNT_RANGE + 5)));
    expect(r.played).toHaveLength(GRUNT_CAP);
    r.grunts.hit(bullet(man(6)));
    expect(r.played).toHaveLength(GRUNT_CAP + 1);
  });

  it('a hit that cuts his line gets its grunt as the line stops, even a moment after his last, in either order', () => {
    for (const cutFirst of [false, true]) {
      const r = rig();
      const e = man();
      r.grunts.hit(bullet(e));
      r.at(10 + CUT_GAP + 0.05);
      expect(r.played).toHaveLength(1);
      if (cutFirst) r.grunts.cut(e);
      r.grunts.hit(bullet(e));
      if (!cutFirst) r.grunts.cut(e);
      expect(r.played).toHaveLength(2);
      // A cut with no hit of the same moment (a death's, a lost limb's) plays nothing.
      r.at(20);
      r.grunts.cut(e);
      expect(r.played).toHaveLength(2);
    }
  });
});
