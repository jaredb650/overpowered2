import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import type { AudioSystem, GameEvents, PlayOptions } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { lookup, PAIN_KINDS, PAIN_TAKES, PAIN_VOICES } from './catalog';
import { CUT_GAP, GRUNT_CAP, GRUNT_GAP, GRUNT_RANGE, HitGrunts, KIND_PITCH_SHARE, gruntVoice, painId, painKind, type GruntWho } from './hitGrunts';
import { painfulHit } from '../enemies/hitVoice';
import { VOICES } from '../enemies/outpost/chatter/voices';

type Hit = GameEvents['enemy:pained'];
let uids = 0;
function man(x = 5, over: Record<string, unknown> = {}): EnemyInstance {
  const p = new Vector3(x, 1, 0);
  return { uid: ++uids, id: 'trooper', isBoss: false, machine: false, alive: true, burning: 0, maxHealth: 100, position: p, center: p, ...over } as unknown as EnemyInstance;
}
const bullet = (e: EnemyInstance, over: Record<string, unknown> = {}, result: Record<string, unknown> = {}): Hit => ({
  enemy: e,
  damage: { type: 'bullet', source: 'smg', amount: 10, ...over },
  result: { dealt: 10, killed: false, blocked: false, severed: [], ...result },
} as unknown as Hit);

function rig(who: Partial<GruntWho> = {}, random = () => 0.9) {
  let now = 10;
  const played: { id: string; o: PlayOptions }[] = [];
  const audio = { play: (id: string, o: PlayOptions = {}) => { played.push({ id, o: { ...o } }); return null; } } as unknown as AudioSystem;
  const grunts = new HitGrunts(audio, () => now, () => new Vector3(0, 1, 0), { voice: () => -1, voiceless: () => false, pitch: () => 1, ...who }, random);
  // A hit lands and the frame ends (reactions.ts `update` flushes).
  const shoot = (h: Hit) => { grunts.hit(h); grunts.flush(); };
  return { grunts, played, shoot, at: (t: number) => { now = t; }, get now() { return now; } };
}

describe('soldier pain grunts', () => {
  it('has a pack of every kind for each of the four soldier voices, on disk, on the voice bus, under the dying line', () => {
    expect(PAIN_VOICES).toEqual(VOICES.slice(0, 4));
    for (const kind of PAIN_KINDS) for (let v = 0; v < PAIN_VOICES.length; v++) {
      const def = lookup(painId(kind, v))!;
      expect(def, painId(kind, v)).toBeTruthy();
      expect(def.kind).toBe('sample');
      expect(def.files).toHaveLength(PAIN_TAKES);
      expect(def.files!.every(f => f.startsWith(`pain/pain_${kind}_${PAIN_VOICES[v]}_`))).toBe(true);
      expect(def.family).toBe(lookup('vox_hit_human')!.family);
      expect(def.near).toBeGreaterThan(0);
      expect(def.far).toBeGreaterThan(def.near!);
      expect(def.volume!).toBeLessThanOrEqual(lookup('vox_dying_human')!.volume!);
    }
    expect(PAIN_TAKES).toBeGreaterThanOrEqual(4);
  });

  it('a man hit and hurt cries out once, from his body, in his own voice, on half his kind\'s pitch', () => {
    const r = rig({ voice: () => 1, pitch: () => 0.7 });
    const e = man();
    r.shoot(bullet(e));
    expect(r.played).toHaveLength(1);
    expect(r.played[0]!.id).toBe('pain_grunt_t3');
    expect(r.played[0]!.o.position).toBe(e.center);
    expect(r.played[0]!.o.pitch).toBeCloseTo(1 - 0.3 * KIND_PITCH_SHARE, 5);
  });

  it('each of the four soldier voices grunts in its own pack; a man with no chatter voice gets one by his uid', () => {
    for (let v = 0; v < 4; v++) {
      const r = rig({ voice: () => v });
      r.shoot(bullet(man()));
      expect(r.played[0]!.id).toBe(`pain_grunt_${PAIN_VOICES[v]}`);
    }
    for (const uid of [0, 1, 2, 3, 4, 7, 4093]) expect(gruntVoice(-1, uid)).toBe(uid % 4);
    expect(gruntVoice(9, 6)).toBe(2); // a pilot's or a crewman's voice index has no grunts: by uid
    const r = rig();
    const e = man();
    r.shoot(bullet(e));
    expect(r.played[0]!.id).toBe(`pain_grunt_${PAIN_VOICES[e.uid % 4]}`);
  });

  it('picks the kind by the hit: light rounds grunt (some oof), blasts and blows oof, a big hit or a lost limb yelps', () => {
    const e = man();
    const hi = () => 0.9, lo = () => 0.1;
    expect(painKind(e, { type: 'bullet' }, { dealt: 10, severed: [] }, hi)).toBe('grunt');
    expect(painKind(e, { type: 'bullet' }, { dealt: 10, severed: [] }, lo)).toBe('oof');
    for (const type of ['explosive', 'melee', 'crush']) expect(painKind(e, { type } as never, { dealt: 10, severed: [] }, hi)).toBe('oof');
    expect(painKind(e, { type: 'bullet' }, { dealt: 30, severed: [] }, hi)).toBe('yelp');
    expect(painKind(e, { type: 'slash' }, { dealt: 5, severed: ['armL'] } as never, hi)).toBe('yelp');
    const r = rig({ voice: () => 2 });
    r.shoot(bullet(man(), { type: 'explosive' }, { dealt: 40 }));
    expect(r.played[0]!.id).toBe('pain_yelp_t4');
  });

  it('a hit that cuts his line gets the cut-off kind instead of its own, never both, whichever event came first', () => {
    for (const cutFirst of [false, true]) {
      const r = rig({ voice: () => 0 });
      const e = man();
      if (cutFirst) r.grunts.cut(e);
      r.grunts.hit(bullet(e, {}, { dealt: 40 }));
      if (!cutFirst) r.grunts.cut(e);
      r.grunts.flush();
      expect(r.played.map(p => p.id)).toEqual(['pain_cut_t2']);
    }
  });

  it('a shotgun\'s pellets in one frame are one grunt, of the biggest kind', () => {
    const r = rig();
    const e = man();
    r.grunts.hit(bullet(e, { type: 'pellet' }, { dealt: 4 }));
    r.grunts.hit(bullet(e, { type: 'pellet' }, { dealt: 35 }));
    r.grunts.hit(bullet(e, { type: 'pellet' }, { dealt: 4 }));
    r.grunts.flush();
    expect(r.played).toHaveLength(1);
    expect(r.played[0]!.id.startsWith('pain_yelp_')).toBe(true);
  });

  it('has no grunt for a man whose dying line is due (gone mortal or down)', () => {
    const r = rig({ dying: e => e.uid === down.uid });
    const down = man();
    r.shoot(bullet(down));
    expect(r.played).toHaveLength(0);
    r.shoot(bullet(man()));
    expect(r.played).toHaveLength(1);
  });

  it('is one grunt per man per GRUNT_GAP, however many rounds: a machine gun is not a grunt a round', () => {
    const r = rig();
    const e = man();
    for (let i = 0; i < 30; i++) { r.at(10 + i * 0.03); r.shoot(bullet(e)); }
    expect(r.played).toHaveLength(1);
    r.at(10 + GRUNT_GAP + 0.01);
    r.shoot(bullet(e));
    expect(r.played).toHaveLength(2);
  });

  it('has no grunt for a dead man, the hit that kills him, a guess that it will, or a plate that stopped it', () => {
    const r = rig();
    r.shoot(bullet(man(5, { alive: false })));
    r.shoot(bullet(man(), {}, { killed: true }));
    r.shoot(bullet(man(), {}, { killSoon: true }));
    r.shoot(bullet(man(), {}, { sure: 'kill' }));
    r.shoot(bullet(man(), {}, { doomed: true }));
    r.shoot(bullet(man(), {}, { blocked: true }));
    r.shoot(bullet(man(), {}, { dealt: 0 }));
    expect(r.played).toHaveLength(0);
  });

  it('is silent for a man on fire or burnt (burn voices own him), and for a throat or lung wound', () => {
    const r = rig({ voiceless: e => e.uid === mute.uid });
    const mute = man();
    r.shoot(bullet(man(5, { burning: 3 })));
    r.shoot(bullet(man(5, { burnt: true })));
    r.shoot(bullet(mute));
    expect(r.played).toHaveLength(0);
    r.shoot(bullet(man()));
    expect(r.played).toHaveLength(1);
  });

  it('is for men, not zombies, machines or bosses', () => {
    const r = rig();
    r.shoot(bullet(man(5, { id: 'husk' })));
    r.shoot(bullet(man(5, { machine: true, id: 'drone' })));
    r.shoot(bullet(man(5, { isBoss: true })));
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
    for (let i = 0; i < GRUNT_CAP + 3; i++) r.shoot(bullet(man(4 + i)));
    expect(r.played).toHaveLength(GRUNT_CAP);
    r.at(20);
    r.shoot(bullet(man(GRUNT_RANGE + 5)));
    expect(r.played).toHaveLength(GRUNT_CAP);
    r.shoot(bullet(man(6)));
    expect(r.played).toHaveLength(GRUNT_CAP + 1);
  });

  it('a nearer man takes the farthest one\'s slot when all are going: the nearest are heard', () => {
    const r = rig();
    for (const x of [20, 30, 40]) r.shoot(bullet(man(x)));
    expect(r.played).toHaveLength(GRUNT_CAP);
    r.shoot(bullet(man(50)));
    expect(r.played).toHaveLength(GRUNT_CAP);
    r.shoot(bullet(man(3)));
    expect(r.played).toHaveLength(GRUNT_CAP + 1);
    expect(r.played.at(-1)!.o.position!.x).toBe(3);
  });

  it('a hit that cuts his line gets its cry as the line stops, even a moment after his last grunt; a cut alone plays nothing', () => {
    const r = rig();
    const e = man();
    r.shoot(bullet(e));
    r.at(10 + CUT_GAP + 0.05);
    expect(r.played).toHaveLength(1);
    r.grunts.hit(bullet(e));
    r.grunts.cut(e);
    r.grunts.flush();
    expect(r.played).toHaveLength(2);
    expect(r.played[1]!.id.startsWith('pain_cut_')).toBe(true);
    // A cut with no hit of the same moment (a death's, a lost limb's) plays nothing.
    r.at(20);
    r.grunts.cut(e);
    r.grunts.flush();
    expect(r.played).toHaveLength(2);
  });
});
