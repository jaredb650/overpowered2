import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mulberry32 } from '../../core/math';
import type { AiWorld } from '../aiWorld';
import type { Enemy } from '../Enemy';
import { SOLDIER_BEHAVIOURS } from './behaviours';
import { SELF_DRAW_AT, SELF_LINE_AT, SELF_SHOT_AT } from '../../characters/animation/selfShot';
import { bestRuns, corner, cornerFacts, cornerWeights, FAKE_COOLDOWN, FLEE_LIMIT, pickReaction, REACTIONS, SELF_AFTER, SELF_CAP, SELF_SHARE, selfFrame, selfShare, type CornerFacts, type FleeCandidate, type Reaction } from './flight';
import type { Outpost } from './index';
import { enlist, Soldier } from './soldier';

const v = (x: number, z: number) => new THREE.Vector3(x, 0, z);

const facts = (over: Partial<CornerFacts> = {}): CornerFacts => ({
  morale: 8, rank: 'regular', gives: 0.5, canSurrender: true, armed: true, grenade: true, pistol: true, wounded: 0, bravado: false,
  executed: 0, freed: 0, timeout: false, selfMissed: 0, selves: 0, ...over,
});

/** Share of each reaction over many rolls. */
function shares(f: CornerFacts, n = 20000): Record<Reaction, number> {
  const rnd = mulberry32(7);
  const out = Object.fromEntries(REACTIONS.map(r => [r, 0])) as Record<Reaction, number>;
  const w = cornerWeights(f);
  for (let i = 0; i < n; i++) out[pickReaction(w, rnd())]++;
  for (const r of REACTIONS) out[r] /= n;
  return out;
}

afterEach(() => vi.restoreAllMocks());

describe('where a broken man runs', () => {
  it('away from the player, never past him, never a step or a marathon', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const me = v(10, 0);
    const places = [v(40, 0), v(-10, 0), v(12, 0), v(10, 200), v(10, 30)];
    const runs = bestRuns(me, places, [v(0, 0)], [] as FleeCandidate[]);
    expect(runs[0]!.at).toBe(places[0]);
    const picked = runs.map(r => r.at);
    // Behind the player, two metres away, and the other side of the map are no escape.
    expect(picked).not.toContain(places[1]);
    expect(picked).not.toContain(places[2]);
    expect(picked).not.toContain(places[3]);
  });

  it('in co-op, away from every player', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const me = v(0, 0);
    const places = [v(30, 0), v(-30, 0), v(0, 30)];
    // One player east, one west: north is the only way out.
    const runs = bestRuns(me, places, [v(25, 0), v(-25, 0)], []);
    expect(runs.map(r => r.at)).toEqual([places[2]]);
  });
});

describe('cornered', () => {
  it('puts the pistol to his head as a share of the roll: a pistol in his right hand and a player on him, any rank, any nerve', () => {
    const share = (f: CornerFacts) => {
      const w = cornerWeights(f);
      return w.self / REACTIONS.reduce((n, r) => n + w[r], 0);
    };
    expect(share(facts())).toBeCloseTo(SELF_SHARE, 6);
    expect(share(facts({ morale: 40, rank: 'elite', canSurrender: false }))).toBeCloseTo(SELF_SHARE, 6);
    expect(shares(facts()).self).toBeCloseTo(SELF_SHARE, 1);
    expect(cornerWeights(facts({ pistol: false })).self).toBe(0);
    // Out of time he is far off and nobody is watching: never then.
    expect(cornerWeights(facts({ timeout: true })).self).toBe(0);
  });

  it('is likelier for a player who shoots prisoners and with every chance that passed, far less likely once one has done it', () => {
    expect(selfShare(facts({ executed: 2 }))).toBeCloseTo(SELF_SHARE * 2);
    expect(selfShare(facts({ executed: 40 }))).toBeCloseTo(SELF_SHARE * 3);
    expect(selfShare(facts({ selfMissed: 3 }))).toBeCloseTo(SELF_SHARE * 2.2);
    expect(selfShare(facts({ selves: 1 }))).toBeCloseTo(SELF_SHARE * SELF_AFTER);
    // After one, the chances that pass no longer add up.
    expect(selfShare(facts({ selves: 1, selfMissed: 6 }))).toBeCloseTo(SELF_SHARE * SELF_AFTER);
    expect(selfShare(facts({ executed: 4, selfMissed: 40 }))).toBe(SELF_CAP);
    // No execution is needed.
    expect(selfShare(facts({ executed: 0 }))).toBeGreaterThan(0);
  });

  it('comes to about one a run for a player who corners men, and seldom two', () => {
    // Exactly, over a run of n cornered men who each could: the chance of each number of selves so far, by passed chances.
    const run = (n: number, executed = 0) => {
      let at = new Map<string, number>([['0,0', 1]]);
      for (let i = 0; i < n; i++) {
        const next = new Map<string, number>();
        for (const [key, p] of at) {
          const [missed, selves] = key.split(',').map(Number) as [number, number];
          const q = selfShare(facts({ executed, selfMissed: missed, selves }));
          const add = (k: string, v: number) => next.set(k, (next.get(k) ?? 0) + v);
          add(`0,${selves + 1}`, p * q);
          add(`${missed + 1},${selves}`, p * (1 - q));
        }
        at = next;
      }
      let mean = 0, some = 0, two = 0;
      for (const [key, p] of at) {
        const selves = Number(key.split(',')[1]);
        mean += selves * p;
        if (selves >= 1) some += p;
        if (selves >= 2) two += p;
      }
      return { mean, some, two };
    };
    // The bot that hunts runners gave 2 and 9 such men in six rounds (docs/notes/outpost.md): about 4 to 18 in a run of ten.
    for (const n of [6, 7, 8, 9]) {
      expect(run(n).mean).toBeGreaterThan(0.8);
      expect(run(n).mean).toBeLessThan(1.25);
    }
    expect(run(8).some).toBeGreaterThan(0.9);
    expect(run(18).mean).toBeLessThan(1.9);
    expect(run(18).two).toBeLessThan(0.4);
    // Shooting prisoners brings it sooner.
    expect(run(4, 2).mean).toBeGreaterThan(run(4).mean * 1.4);
  });

  it('fakes a surrender rarely, and only with a grenade and a surrender to fake', () => {
    expect(shares(facts()).fake).toBeLessThan(0.015);
    expect(shares(facts()).fake).toBeGreaterThan(0);
    expect(cornerWeights(facts({ grenade: false })).fake).toBe(0);
    expect(cornerWeights(facts({ canSurrender: false })).fake).toBe(0);
  });

  it('weighs rank, wounds and the player\'s record', () => {
    expect(shares(facts({ rank: 'elite' })).fight).toBeGreaterThan(shares(facts({ rank: 'conscript' })).fight);
    expect(shares(facts({ rank: 'conscript' })).cower).toBeGreaterThan(shares(facts({ rank: 'elite' })).cower);
    expect(cornerWeights(facts({ wounded: 0.2 })).taunt).toBe(0);
    expect(cornerWeights(facts({ wounded: 0.8 })).taunt).toBeGreaterThan(0);
    // Shot prisoners make kneeling look worse and fighting look better.
    expect(shares(facts({ executed: 3 })).surrender).toBeLessThan(shares(facts()).surrender);
    expect(shares(facts({ executed: 3 })).fight).toBeGreaterThan(shares(facts()).fight);
    expect(cornerWeights(facts({ canSurrender: false })).surrender).toBe(0);
    // Every reaction comes up.
    const all = shares(facts({ morale: 2, executed: 2, wounded: 0.9 }));
    for (const r of REACTIONS) expect(all[r]).toBeGreaterThan(0);
  });

  it('out of time, he gives up or fights, even with nothing to fight with and no surrender allowed', () => {
    const late = shares(facts({ timeout: true, wounded: 1, morale: 0, executed: 5 }));
    expect(late.surrender + late.fight).toBe(1);
    const w = cornerWeights(facts({ timeout: true, canSurrender: false, armed: false }));
    expect(w.fight).toBeGreaterThan(0);
  });
});

/** A fleeing man on a mock map: flee planning always finds somewhere, and nothing can take him off the map. */
function runner() {
  const s = new Soldier();
  const e = {
    uid: 1, id: 'trooper', alive: true, position: v(0, 0), moveTarget: new THREE.Vector3(), center: new THREE.Vector3(), dist: 30, hasLos: false,
    def: { speed: 5 }, health: 100, maxHealth: 100, attacks: [], thinkAt: 0, behaviourUntil: 0, mode: 'hold', face: 'move', pace: 1, yaw: 0,
    attack: null, stagger: 0, char: { anim: { setPosture: vi.fn(), play: vi.fn() } },
  } as unknown as Enemy;
  s.e = e;
  s.fate = 'flee';
  enlist(e, s);
  const o = {
    fleeTo: vi.fn(() => true), escape: vi.fn(() => true), routeToGate: vi.fn(() => true), rejoin: vi.fn(), reclaimWeapon: vi.fn(),
    comms: { say: vi.fn() }, doctrine: { surrender: true }, captives: { executed: 0, freed: 0 },
    wounds: { drawSidearm: vi.fn() }, w: null as unknown as AiWorld,
  };
  const w = { now: 0, enemies: { outpost: o }, ctx: { audio: { play: vi.fn() } }, telegraphs: { glint: vi.fn() } } as unknown as AiWorld;
  o.w = w;
  return { s, e, o, w };
}

describe('running', () => {
  const flee = SOLDIER_BEHAVIOURS.find(b => b.name === 'flee')!;

  it('never leaves the map, keeps finding somewhere new to run, and stops running before the wave can stall', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { s, e, o, w } = runner();
    flee.enter!(e, w);
    for (let t = 0; t < FLEE_LIMIT - 1; t += 0.1) {
      w.now = t;
      // Every run ends at once: he is always at his destination, the moment a gate used to swallow him.
      s.route.clear();
      flee.frame!(e, w, 0.1);
      flee.think!(e, w);
    }
    expect(o.escape).not.toHaveBeenCalled();
    expect(o.routeToGate).not.toHaveBeenCalled();
    expect(e.alive).toBe(true);
    expect(o.fleeTo.mock.calls.length).toBeGreaterThan(10);
    expect(s.fate).toBe('flee');
    w.now = FLEE_LIMIT + 1;
    flee.think!(e, w);
    // Out of time: on his knees or back in the fight, either of which ends the wave.
    expect(s.fate === 'surrender' || s.fate === 'none').toBe(true);
  });

  it('is caught with a player on top of him and in sight, and does one thing about it', () => {
    const { s, e, w } = runner();
    flee.enter!(e, w);
    e.hasLos = true;
    e.dist = 3;
    w.now = 1;
    flee.think!(e, w);
    expect(s.fate !== 'flee' || s.corner !== 'none').toBe(true);
  });

  it('a player watching him from close for a few seconds is as good as caught', () => {
    const { s, e, w } = runner();
    flee.enter!(e, w);
    e.hasLos = true;
    e.dist = 10;
    w.now = 1;
    flee.think!(e, w);
    expect(s.fate === 'flee' && s.corner === 'none').toBe(true);
    w.now = 6;
    flee.think!(e, w);
    expect(s.fate !== 'flee' || s.corner !== 'none').toBe(true);
  });

  it('a cornered fake surrender kneels with the plot already laid', () => {
    const { s, o } = runner();
    const r = corner(o as unknown as Outpost, s, false, 0);
    // A roll of 0 is the first reaction on the table: surrender. A roll that lands on fake lays the plot.
    expect(r).toBe('surrender');
    const w = cornerWeights(facts());
    let before = 0;
    for (const x of REACTIONS) {
      if (x === 'fake') break;
      before += w[x];
    }
    const total = REACTIONS.reduce((n, x) => n + w[x], 0);
    const t = runner();
    t.s.grenades = 1;
    t.s.morale = 8;
    expect(corner(t.o as unknown as Outpost, t.s, false, (before + w.fake / 2) / total)).toBe('fake');
    expect(t.s.fate).toBe('surrender');
    expect(t.s.fake).toBe('waiting');
    // Inside the cooldown another cornered soldier cannot plot a fake surrender; after it elapses he can.
    t.w.now = FAKE_COOLDOWN - 1;
    expect(cornerFacts(t.o as unknown as Outpost, t.s, false).grenade).toBe(false);
    t.w.now = FAKE_COOLDOWN;
    expect(cornerFacts(t.o as unknown as Outpost, t.s, false).grenade).toBe(true);
  });

  it('a cornered man\'s end: the hand to the holster, the pistol in it, his own words said over anything, and the shot', () => {
    const { s, e, o, w } = runner();
    const killOutright = vi.fn();
    const silence = vi.fn();
    const wound = vi.fn();
    Object.assign(o, { killOutright, selfMissed: 0, selves: 0 });
    Object.assign(o.comms, { silence });
    Object.assign(w.ctx, { gore: { wound }, fx: { muzzleFlash: vi.fn() } });
    Object.assign(e.char, { root: new THREE.Object3D(), bones: [] });
    const facts0 = cornerFacts(o as unknown as Outpost, s, false);
    const wts = cornerWeights(facts0);
    let before = 0, total = 0;
    for (const x of REACTIONS) total += wts[x];
    for (const x of REACTIONS) {
      if (x === 'self') break;
      before += wts[x];
    }
    expect(corner(o as unknown as Outpost, s, false, (before + wts.self / 2) / total)).toBe('self');
    expect((o as unknown as Outpost).selves).toBe(1);
    const posture = (e.char.anim as unknown as { setPosture: ReturnType<typeof vi.fn> }).setPosture;
    const at = (t: number) => {
      w.now = t;
      selfFrame(o as unknown as Outpost, s, t);
    };
    at(0);
    expect(posture).toHaveBeenLastCalledWith('selfShot');
    expect(o.wounds.drawSidearm).not.toHaveBeenCalled();
    at(SELF_DRAW_AT - 0.01);
    expect(o.wounds.drawSidearm).not.toHaveBeenCalled();
    at(SELF_DRAW_AT);
    // In his hand at the holster, and his posture left alone.
    expect(o.wounds.drawSidearm).toHaveBeenCalledWith(s, s.injuries, true);
    at(SELF_LINE_AT);
    expect(silence).toHaveBeenCalledWith(e);
    expect(o.comms.say).toHaveBeenCalledWith('selfEnd', s, null, { force: true });
    expect(o.comms.say).not.toHaveBeenCalledWith('dying', s);
    at(SELF_SHOT_AT - 0.01);
    expect(killOutright).not.toHaveBeenCalled();
    at(SELF_SHOT_AT);
    expect(killOutright).toHaveBeenCalledOnce();
    const shot = killOutright.mock.calls[0]![1] as { region: string; amount: number; type: string; force: number };
    // A head shot that leaves a hole, not a burst head (damage.ts HEAD_BURST_DAMAGE 40), and throws him.
    expect(shot).toMatchObject({ region: 'head', trick: 'selfPistol' });
    expect(shot.type).toBe('bullet');
    expect(shot.amount).toBeLessThan(40);
    expect(shot.force).toBeGreaterThanOrEqual(100);
    expect(wound).toHaveBeenCalledOnce();
    at(SELF_SHOT_AT + 1);
    expect(killOutright).toHaveBeenCalledOnce();
  });
});
