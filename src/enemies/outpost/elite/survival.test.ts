/**
 * The Elite survival behaviours (docs/notes/elite-survival.md): the rules on their own, then the real module running on a
 * stand-in Outpost, with a tiny mover in place of the enemy manager so the men really walk.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { paysFor } from '../../../contracts/defense/data';
import type { GameEvents } from '../../../core/contracts';
import { EventBus } from '../../../core/events';
import { creditRule } from '../../../net/world/credit';
import { finishAttack, tickAttack } from '../../brain';
import { ENEMIES } from '../../data';
import { Enemy } from '../../Enemy';
import { Outpost } from '../index';
import { Dread } from '../morale';
import { RANKS } from '../rank';
import { enlist, Soldier } from '../soldier';
import { OutpostSquad } from '../squad';
import { eliteBody } from './body';
import { EliteSystem } from './index';
import type { EliteId } from './plan';
import { survivalOf } from './survival';
import { earned, type RoundCount } from './survivalAdapt';
import { complyOdds, deserting } from './survivalDiscipline';
import { afterBurn, stageOf } from './survivalFire';
import { DISCIPLINE, ELITE_DISCIPLINE, FIRE_ELITE, RESCUE } from './survivalPlan';
import { triage, type TriageFacts } from './survivalRescue';
import { rollAngle } from './survivalStunts';

vi.mock('../../attacks', async original => ({ ...(await original<object>()), say: vi.fn(), shout: vi.fn() }));
vi.mock('./survivalKit', () => ({
  wear: vi.fn(() => true), visorMesh: vi.fn(() => null), hideVisor: vi.fn(), wearPack: vi.fn(), holdNozzle: vi.fn(), stowNozzle: vi.fn(), strip: vi.fn(),
}));

// ---------------------------------------------------------------------------------------------------------------------------
// The rules
// ---------------------------------------------------------------------------------------------------------------------------

describe('triage', () => {
  const fine: TriageFacts = {
    left: 20, needed: 6, burnt: false, tries: 0, lockedFor: 0, eased: true, seen: true, distance: 20, screen: true, smoke: false,
    paralysed: false, lane: false, dragger: true,
  };
  it('goes for a man a shield can cover', () => expect(triage(fine)).toBe('go'));
  it('writes off a man who will bleed out first, one burnt for good, and one twice tried', () => {
    expect(triage({ ...fine, left: 3 })).toBe('hopeless');
    expect(triage({ ...fine, burnt: true })).toBe('hopeless');
    expect(triage({ ...fine, tries: RESCUE.tries })).toBe('hopeless');
  });
  it('never walks into an unscreened kill box, nor onto the player, nor into a fresh kill lane', () => {
    expect(triage({ ...fine, screen: false })).toBe('wait');
    expect(triage({ ...fine, screen: false, smoke: true })).toBe('go');
    expect(triage({ ...fine, screen: false, seen: false })).toBe('go');
    expect(triage({ ...fine, distance: 4 })).toBe('wait');
    expect(triage({ ...fine, paralysed: true, distance: 14 })).toBe('wait');
    expect(triage({ ...fine, screen: false, smoke: true, lane: true })).toBe('wait');
    expect(triage({ ...fine, dragger: false })).toBe('wait');
  });
  it('after one failed try waits out the lock and for things to ease', () => {
    expect(triage({ ...fine, tries: 1, lockedFor: 5 })).toBe('wait');
    expect(triage({ ...fine, tries: 1, eased: false })).toBe('wait');
    expect(triage({ ...fine, tries: 1 })).toBe('go');
  });
});

describe('the fire coating', () => {
  const burns = (coated: boolean, foamedOn: number[] = []): number => {
    let t = FIRE_ELITE.full as number;
    for (let n = 1; n <= 12; n++) {
      t = afterBurn(t, foamedOn.includes(n), coated);
      if (t < FIRE_ELITE.breach) return n;
    }
    return -1;
  };
  it('gives on the third ordinary burn, and on the fifth with coated suits', () => {
    expect(burns(false)).toBe(3);
    expect(burns(true)).toBe(5);
  });
  it('is saved on the third burn by a mate with an extinguisher', () => {
    expect(burns(false, [3])).toBe(4);
    expect(afterBurn(40, true, false)).toBe(25);
  });
  it('knows its stages: calm while it holds, past saving when it is gone, nearly burnt through or under phosphorus', () => {
    expect(stageOf(100, 0, false, false, false)).toBe(0);
    expect(stageOf(40, 0, false, false, false)).toBe(1);
    expect(stageOf(10, 0, false, false, false)).toBe(2);
    expect(stageOf(0, 0, false, false, false)).toBe(3);
    expect(stageOf(80, 0.8, false, false, false)).toBe(3);
    expect(stageOf(45, 0, false, true, false)).toBe(3);
    expect(stageOf(90, 0, false, true, false)).toBe(0);
  });
});

describe('the roll', () => {
  it('turns him onto his back, back past his front, and settles', () => {
    expect(rollAngle(0.2)).toBe(0);
    expect(rollAngle(0.86)).toBeCloseTo(Math.PI);
    expect(rollAngle(1.34)).toBeLessThan(0);
    expect(rollAngle(2)).toBeCloseTo(0);
  });
});

describe('discipline sums', () => {
  it('turns a man back six times in ten, more with a Morale Officer, less under heavy Dread', () => {
    expect(complyOdds(false, 0)).toBe(0.6);
    expect(complyOdds(true, 0)).toBe(0.75);
    expect(complyOdds(false, DISCIPLINE.heavyDread)).toBe(0.35);
    expect(complyOdds(true, 90)).toBe(0.35);
  });
  it('counts a runner or a man with his hands up, never a captive, a shield or an Elite', () => {
    const man = (over: Partial<Soldier> = {}): Soldier => {
      const s = new Soldier();
      s.e = new Enemy();
      s.e.alive = true;
      s.fate = 'flee';
      return Object.assign(s, over);
    };
    expect(deserting(man())).toBe(true);
    expect(deserting(man({ fate: 'surrender' }))).toBe(true);
    expect(deserting(man({ fate: 'none' }))).toBe(false);
    expect(deserting(man({ cuffed: true }))).toBe(false);
    expect(deserting(man({ collared: true }))).toBe(false);
    expect(deserting(man({ elite: {} as Soldier['elite'] }))).toBe(false);
  });
  it('pays nobody and scores nothing for an execution, and keeps a burn kill the player\'s', () => {
    expect(paysFor(ELITE_DISCIPLINE)).toBe(false);
    expect(creditRule(ELITE_DISCIPLINE)).toBe('ally');
    expect(paysFor('burn')).toBe(true);
    expect(creditRule('burn')).toBe('linger');
  });
});

describe('what a round teaches them', () => {
  const none: RoundCount = { ignitions: 0, fireKills: 0, flashed: 0, hits: 0, headHits: 0, headKills: 0 };
  it('takes fire, flashes and headshots from what the player leaned on', () => {
    expect(earned(none)).toEqual([]);
    expect(earned({ ...none, ignitions: 3 })).toEqual(['fire']);
    expect(earned({ ...none, fireKills: 4 })).toEqual(['fire']);
    expect(earned({ ...none, flashed: 2 })).toEqual(['flash']);
    expect(earned({ ...none, hits: 10, headHits: 6 })).toEqual(['sniper']);
    expect(earned({ ...none, hits: 40, headHits: 6 })).toEqual([]);
    expect(earned({ ...none, headKills: 3 })).toEqual(['sniper']);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// The module on a stand-in Outpost
// ---------------------------------------------------------------------------------------------------------------------------

const DT = 0.05;

function character() {
  const bones = Array.from({ length: 24 }, () => new THREE.Bone());
  const root = new THREE.Group();
  for (const b of bones) root.add(b);
  return {
    bones, root, rig: { height: 1.85, bones: [] }, muzzle: null, severed: new Set(),
    anim: { setPosture: vi.fn(), scriptPosture: vi.fn(), play: vi.fn(), daze: vi.fn() },
    attachProp: vi.fn(),
  };
}

let uid = 500;
function body(id: Enemy['id'], x: number, z: number): Enemy {
  const e = new Enemy();
  e.uid = ++uid;
  e.id = id;
  e.def = ENEMIES[id];
  e.alive = true;
  e.health = e.maxHealth = e.def.hp;
  e.position.set(x, 0, z);
  e.center.set(x, 1, z);
  e.char = character() as unknown as Enemy['char'];
  return e;
}

/** A stand-in Outpost: the real prototype and the real Elite system; the player at the origin, looking down +Z. */
function world() {
  const events = new EventBus<GameEvents>();
  const player = { position: new THREE.Vector3(), eye: new THREE.Vector3(0, 1.6, 0), mount: 'foot', alive: true, chest: new THREE.Vector3(0, 1.2, 0), velocity: new THREE.Vector3() };
  /** Whether the player can see a point. */
  let sight = (_at: THREE.Vector3): boolean => true;
  const time = { elapsed: 0, dt: DT };
  const w = {
    now: 0, player,
    director: { clearLine: (a: THREE.Vector3, b: THREE.Vector3) => (b === player.eye ? sight(a) : true), release: vi.fn(), offscreenWindup: 1 },
    telegraphs: { acquireLaser: () => 1, aimLaser: vi.fn(), releaseLaser: vi.fn(), glint: vi.fn() },
    enemies: { queued: 0 },
    ctx: {
      events, time, audio: { play: vi.fn(), startLoop: () => null }, coop: undefined, player,
      fx: { smoke: vi.fn(), bloodHit: vi.fn(), bloodSpray: vi.fn(), foam: vi.fn(), tracer: vi.fn() },
      combat: { enemyMuzzle: vi.fn() },
      world: { nav: { nearest: () => true, groundHeight: () => 0 } },
      gore: { giveBack: vi.fn(), stopBleed: vi.fn() },
      render: { lights: { flash: vi.fn() } },
      progression: { award: vi.fn(), score: 0 },
      enemies: {
        afflict: vi.fn((e: Enemy, _kind: string, seconds: number) => { e.burning = Math.max(e.burning, seconds); }),
        applyDamage: vi.fn((e: Enemy, d: { source: string }) => { e.alive = false; deaths.push([e, d.source]); }),
      },
    },
  };
  const deaths: [Enemy, string][] = [];
  const soldiers: Soldier[] = [];
  const o = Object.create(Outpost.prototype) as Outpost & Record<string, unknown>;
  const said: [string, number][] = [];
  const smoke = vi.fn();
  const survivor = vi.fn();
  Object.assign(o, {
    w, soldiers, squads: [], prisoners: 0, dread: new Dread(), // Plenty of others about, so nobody counts as the abandoned last man.
    manager: { alive: new Array(40) }, crowd: null, singleEye: [], emptyEyes: [],
    waves: { overtime: false },
    comms: { sayElite: vi.fn((key: string, s: Soldier) => { said.push([key, s.e.uid]); return -1; }) },
    wounds: {
      revive: vi.fn((s: Soldier) => { s.downed = false; s.injuries.floored = false; s.injuries.bleedsOutAt = Infinity; }),
      burnSurvived: survivor,
    },
    routes: { find: () => false },
    cover: { spots: [] },
    commander: { smoke: { pop: smoke } },
    moraleOfficers: { isOfficer: () => false, isProtected: () => false },
    killOutright: vi.fn((e: Enemy, d: { source: string }) => { e.alive = false; deaths.push([e, d.source]); }),
    reclaimWeapon: vi.fn((s: Soldier) => { s.weapon = 'primary'; }),
    rejoin: vi.fn(),
  });
  const system = new EliteSystem(o);
  Object.assign(o, { elite: system });
  system.init();
  const survival = survivalOf(system.modules)!;
  const squad = new OutpostSquad(1, 'Alpha', o);

  const elite = (id: EliteId, x: number, z: number): Soldier => {
    const s = new Soldier();
    s.e = body(id, x, z);
    system.prepare(s, id);
    enlist(s.e, s);
    squad.join(s);
    s.e.squad = squad;
    s.e.eliteBody = eliteBody(id, { spinner: null, wings: null });
    s.e.shield = id === 'elite_riot';
    soldiers.push(s);
    system.enlist(s, squad);
    return s;
  };
  const garrison = (x: number, z: number, fate: 'none' | 'flee' | 'surrender' = 'none'): Soldier => {
    const s = new Soldier();
    s.e = body('trooper', x, z);
    s.rank = 'regular';
    s.rankDef = RANKS.regular;
    s.morale = s.baseMorale = 80;
    s.squad = squad;
    enlist(s.e, s);
    s.fate = fate;
    s.surrendered = fate === 'surrender';
    soldiers.push(s);
    return s;
  };
  /** Down on the floor with `seconds` to live. */
  const floor = (s: Soldier, seconds = 30): void => {
    s.downed = true;
    s.injuries.floored = true;
    s.injuries.bleedsOutAt = w.now + seconds;
  };
  /** Runs the module and walks whoever was told to walk, firing any attack's timeline. */
  const run = (seconds: number, each?: () => void): void => {
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      w.now += DT;
      time.elapsed = w.now;
      system.update(DT, w.now);
      for (const s of soldiers) {
        const e = s.e;
        if (!e.alive) continue;
        if (e.mode === 'point') {
          const dx = e.moveTarget.x - e.position.x, dz = e.moveTarget.z - e.position.z;
          const d = Math.hypot(dx, dz);
          const step = Math.min(d, e.def.speed * e.pace * DT);
          if (d > 1e-4) {
            e.position.x += (dx / d) * step;
            e.position.z += (dz / d) * step;
          }
        }
        e.center.set(e.position.x, 1, e.position.z);
        if (e.attack) tickAttack(e, w as never, DT);
      }
      each?.();
    }
  };
  return {
    o, w, events, system, survival, elite, garrison, floor, run, said, smoke, survivor, deaths,
    sight: (fn: (at: THREE.Vector3) => boolean) => { sight = fn; },
  };
}

const jobOf = (s: Soldier) => s.elite!.survival.job;

describe('the wounded', () => {
  it('never approaches a hopeless casualty, and says so', () => {
    const t = world();
    t.elite('elite_riot', -4, 14);
    const medic = t.elite('elite_warden', 3, 18);
    const lost = t.elite('elite_trooper', 0, 14);
    t.floor(lost, 2);
    const events: string[] = [];
    t.events.on('elite:rescue', r => events.push(r.what));
    const from = medic.e.position.clone();
    t.run(6, () => {
      for (const s of t.system.soldiers) if (s !== lost) expect(s.elite.survival.other).not.toBe(lost);
    });
    expect(events).toContain('hopeless');
    expect(events).not.toContain('go');
    expect(medic.e.position.distanceTo(from)).toBeLessThan(0.1);
    expect(t.said.some(([k]) => k === 'rescueHopeless')).toBe(true);
  });

  it('plants the shield before the dragger moves, hauls him back and gets him up', () => {
    const t = world();
    const riot = t.elite('elite_riot', -6, 13);
    const medic = t.elite('elite_warden', 3, 19);
    const hurt = t.elite('elite_trooper', 0, 14);
    t.floor(hurt, 40);
    const from = medic.e.position.clone();
    const steps: string[] = [];
    let screenOff = -1;
    let movedBefore = 0;
    t.events.on('elite:rescue', r => {
      steps.push(r.what);
      if (r.what === 'fetch') {
        const post = hurt.e.position.clone().add(new THREE.Vector3(0, 0, -RESCUE.screenAhead));
        screenOff = riot.e.position.distanceTo(post);
      }
    });
    t.run(20, () => {
      if (screenOff < 0) movedBefore = Math.max(movedBefore, medic.e.position.distanceTo(from));
    });
    expect(steps).toEqual(['go', 'fetch', 'drag', 'treat', 'up']);
    expect(screenOff).toBeLessThanOrEqual(RESCUE.screenReady + 0.05);
    expect(movedBefore).toBeLessThan(0.05);
    // Hauled away from the player, and everyone free again.
    expect(hurt.e.position.z).toBeGreaterThan(17);
    expect(hurt.downed).toBe(false);
    expect(jobOf(medic)).toBe('none');
    expect(jobOf(riot)).toBe('none');
  });

  it('with no shield throws smoke and waits for it; with no cover at all stays put', () => {
    const smoked = world();
    const medic = smoked.elite('elite_warden', 3, 18);
    const hurt = smoked.elite('elite_trooper', 0, 14);
    smoked.floor(hurt, 40);
    const from = medic.e.position.clone();
    smoked.run(1);
    expect(smoked.smoke).toHaveBeenCalledTimes(1);
    expect(medic.e.position.distanceTo(from)).toBeLessThan(0.05);
    smoked.run(3);
    expect(medic.e.position.distanceTo(from)).toBeGreaterThan(1);

    const bare = world();
    const rifle = bare.elite('elite_smg', 3, 18);
    const down = bare.elite('elite_trooper', 0, 14);
    bare.floor(down, 40);
    const at = rifle.e.position.clone();
    bare.run(5);
    expect(bare.smoke).not.toHaveBeenCalled();
    expect(rifle.e.position.distanceTo(at)).toBeLessThan(0.05);
  });

  it('calls it off when the player closes, sends nobody back for a while, and gives up after the second time', () => {
    const t = world();
    t.elite('elite_riot', -3, 13);
    const medic = t.elite('elite_warden', 2, 17);
    const hurt = t.elite('elite_trooper', 0, 14);
    t.floor(hurt, 200);
    const steps: string[] = [];
    t.events.on('elite:rescue', r => steps.push(r.what));
    t.run(0.5);
    expect(steps).toContain('go');
    t.w.player.position.set(0, 0, 10);
    t.run(0.2);
    expect(steps).toContain('abort');
    expect(hurt.elite!.survival.tries).toBe(1);
    t.w.player.position.set(0, 0, 0);
    t.run(RESCUE.lockout - 1);
    expect(jobOf(medic)).toBe('none');
    t.sight(() => false);
    t.run(7);
    expect(steps.filter(s => s === 'go').length).toBe(2);
    t.sight(() => true);
    t.w.player.position.copy(hurt.e.position).add(new THREE.Vector3(0, 0, -3));
    t.run(0.3);
    expect(hurt.elite!.survival.hopeless).toBe(true);
  });

  it('does not count it against him when only the dragger is in sight, or starts close to the player', () => {
    const t = world();
    const medic = t.elite('elite_warden', 0, 4);
    const hurt = t.elite('elite_trooper', 0, 22);
    // The player sees the medic, not the man on the floor, and stands 3 m from the medic.
    t.sight(at => at.z < 10);
    t.w.player.position.set(0, 0, 1);
    t.floor(hurt, 30);
    t.run(1);
    expect(jobOf(medic)).toBe('drag');
    expect(hurt.elite!.survival.tries).toBe(0);
  });

  it('never sends a man too hurt to drag, so the casualty is not written off by a try that could not start', () => {
    const t = world();
    t.elite('elite_riot', -3, 13);
    const medic = t.elite('elite_warden', 2, 17);
    medic.e.health = medic.e.maxHealth * (RESCUE.breakHealth - 0.1);
    const hurt = t.elite('elite_trooper', 0, 14);
    t.floor(hurt, 40);
    const steps: string[] = [];
    t.events.on('elite:rescue', r => steps.push(r.what));
    t.run(3);
    expect(steps).not.toContain('abort');
    expect(hurt.elite!.survival.tries).toBe(0);
    expect(hurt.elite!.survival.hopeless).toBe(false);
    expect(jobOf(medic)).toBe('none');
    // A whole man arrives: he takes the drag.
    const rifle = t.elite('elite_smg', 4, 18);
    t.run(1);
    expect(jobOf(rifle)).toBe('drag');
  });

  it('lets a squadmate take the dead Corpsman\'s kit', () => {
    const t = world();
    const medic = t.elite('elite_warden', 0, 22);
    const rifle = t.elite('elite_trooper', 4, 23);
    medic.e.alive = false;
    t.events.emit('enemy:killed', { enemy: medic.e, damage: { source: 'harrow', type: 'bullet' }, headshot: false } as never);
    t.system.detach(medic);
    expect(rifle.elite!.survival.medic).toBe(false);
    t.run(8);
    expect(rifle.elite!.survival.medic).toBe(true);
  });
});

describe('burning', () => {
  const light = (s: Soldier): void => void (s.e.burning = 4);
  /** One burn from catching to the fire out, standing in for the enemy manager's burn clock. */
  const burn = (t: ReturnType<typeof world>, s: Soldier, seconds = 4): void => {
    light(s);
    t.run(seconds, () => { if (s.e.burning > 0 && s.e.burning <= 0.002) s.e.burning = 0; });
  };

  it('drops and rolls calmly and fights on, until the third burn breaches the coating', () => {
    const t = world();
    const man = t.elite('elite_smg', 0, 20);
    const rolls: number[] = [];
    t.events.on('elite:roll', () => rolls.push(t.w.now));
    burn(t, man);
    expect(rolls).toHaveLength(1);
    expect(man.elite!.survival.thermalIntegrity).toBe(70);
    expect(jobOf(man)).toBe('none');
    expect(man.e.burnSurvivor).toBe(false);
    burn(t, man);
    expect(man.elite!.survival.thermalIntegrity).toBe(40);
    expect(man.e.burnSurvivor).toBe(false);
    expect(t.said.filter(([k]) => k === 'burnBreach')).toHaveLength(0);
    burn(t, man);
    expect(man.elite!.survival.thermalIntegrity).toBe(10);
    expect(man.e.burnSurvivor).toBe(true);
    expect(t.survivor).toHaveBeenCalledWith(man.e, expect.any(Number));
    // A flat report each time he catches, the breach said once as the coating gives, and no screamed words: he will live.
    expect(t.said.filter(([k]) => k === 'burnSelf')).toHaveLength(3);
    expect(t.said.filter(([k]) => k === 'burnBreach')).toHaveLength(1);
    expect(t.said.filter(([k]) => k === 'burnScream')).toHaveLength(0);
  });

  it('with coated suits takes five', () => {
    const t = world();
    t.system.adapt('fire', true);
    const man = t.elite('elite_smg', 0, 20);
    man.elite!.survival.charges = -1;
    for (let n = 0; n < 4; n++) burn(t, man);
    expect(man.e.burnSurvivor).toBe(false);
    burn(t, man);
    expect(man.e.burnSurvivor).toBe(true);
  });

  it('is foamed by a mate who carries an extinguisher, which saves him on his third burn', () => {
    const t = world();
    const man = t.elite('elite_trooper', 0, 20);
    const medic = t.elite('elite_warden', 4, 20);
    medic.elite!.survival.charges = 3;
    man.elite!.survival.thermalIntegrity = 40;
    man.elite!.survival.stage = 1;
    const foam: string[] = [];
    let rolled = false;
    t.events.on('elite:foam', f => foam.push(f.what));
    t.events.on('elite:roll', () => { rolled = true; });
    burn(t, man, 6);
    expect(foam).toEqual(['go', 'jet', 'out', 'end']);
    expect(rolled).toBe(false);
    expect(man.elite!.survival.thermalIntegrity).toBe(25);
    expect(man.e.burnSurvivor).toBe(false);
    expect(medic.elite!.survival.charges).toBe(2);
    expect(jobOf(man)).toBe('none');
    expect(t.said.some(([k]) => k === 'extinguish')).toBe(true);
  });

  it('screams only when past saving, and one of his own ends it with the player still credited', () => {
    const t = world();
    const doomed = t.elite('elite_trooper', 0, 20);
    t.elite('elite_smg', 4, 20);
    t.survival.fire.doomNow(doomed as never);
    t.run(0.3);
    expect(jobOf(doomed)).toBe('doomed');
    expect(t.said.some(([k]) => k === 'burnScream')).toBe(true);
    // His screaming is heard first.
    t.run(0.6);
    expect(t.said.some(([k]) => k === 'mercyShot')).toBe(false);
    t.run(1.6);
    expect(t.deaths).toContainEqual([doomed.e, 'burn']);
    expect(t.said.some(([k]) => k === 'mercyShot')).toBe(true);
    expect(paysFor('burn')).toBe(true);
  });

  it('ends a garrison man the fire is finishing too, but never one who may yet live', () => {
    const t = world();
    t.elite('elite_smg', 4, 20);
    const burning = t.garrison(0, 20);
    burning.e.burning = 5;
    burning.e.burnCooked = 0.3;
    t.run(1.5);
    expect(t.deaths).toHaveLength(0);
    burning.e.burnCooked = 0.9;
    t.run(1.5);
    expect(t.deaths).toContainEqual([burning.e, 'burn']);
  });
});

describe('the garrison', () => {
  it('stands steadier near an Elite, and goes back to itself once he is gone', () => {
    const t = world();
    const guard = t.elite('elite_trooper', 0, 20);
    const man = t.garrison(3, 22);
    const base = man.rankDef;
    man.scaredAt = -99;
    t.run(0.4);
    expect(man.rankDef.fear).toBeCloseTo(base.fear * 0.65);
    expect(man.morale).toBeGreaterThan(80);
    guard.e.position.set(50, 0, 50);
    t.run(0.4);
    expect(man.rankDef).toBe(base);
  });

  it('forgets no deserter: remembers them while the fight is close, and takes them one Elite each, two at a time', () => {
    const t = world();
    // In a close fight with the player, 8 m away.
    const a = t.elite('elite_trooper', -2, 8);
    const b = t.elite('elite_smg', 2, 8);
    const c = t.elite('elite_gunner', 0, 9);
    const runners = [t.garrison(-6, 12, 'flee'), t.garrison(-3, 13, 'surrender'), t.garrison(0, 12, 'flee'), t.garrison(3, 13, 'surrender'), t.garrison(6, 12, 'surrender')];
    const done: number[] = [];
    let most = 0;
    t.events.on('elite:deserter', d => { if (d.what === 'shot' || d.what === 'comply') done.push(d.target.uid); });
    let roll = 0;
    t.survival.discipline.random = () => (roll++ % 2 ? 0.1 : 0.9);
    t.run(3);
    expect(t.survival.discipline.list.size).toBe(5);
    expect([a, b, c].every(s => jobOf(s) === 'none')).toBe(true);
    expect(done).toHaveLength(0);
    // Contact breaks: now they go back for them.
    t.sight(() => false);
    t.run(40, () => {
      const by = [...t.survival.discipline.list.values()].map(r => r.by).filter(Boolean);
      most = Math.max(most, by.length);
      expect(new Set(by).size).toBe(by.length);
    });
    expect(most).toBeLessThanOrEqual(DISCIPLINE.chases);
    expect(new Set(done).size).toBe(5);
    expect(t.survival.discipline.list.size).toBe(0);
    for (const r of runners) expect(r.e.alive ? r.fate : 'dead').toMatch(/none|dead/);
    expect(t.deaths.every(([, source]) => source === ELITE_DISCIPLINE)).toBe(true);
    expect(t.deaths.length).toBeGreaterThan(0);
    expect(t.said.some(([k]) => k === 'deserterWarn')).toBe(true);
    expect(t.said.some(([k]) => k === 'deserterShot')).toBe(true);
    expect(t.said.some(([k]) => k === 'deserterComply')).toBe(true);
  });

  it('can be stopped by the player, who saves the man; they still come back for him', () => {
    const t = world();
    const cop = t.elite('elite_trooper', 0, 20);
    const man = t.garrison(0, 25, 'flee');
    const seen: string[] = [];
    t.events.on('elite:deserter', d => seen.push(d.what));
    t.run(1);
    expect(seen).toContain('warn');
    t.events.emit('enemy:hit', { enemy: cop.e, damage: { source: 'harrow', type: 'bullet', amount: 10 }, result: { killed: false } } as never);
    expect(seen).toContain('saved');
    expect(man.fate).toBe('surrender');
    expect(t.w.ctx.progression.award).toHaveBeenCalledWith(DISCIPLINE.intervened, 'INTERVENED', expect.anything());
    t.run(1);
    expect(man.judgeAt).toBe(Infinity);
    expect(man.e.alive).toBe(true);
    t.run(DISCIPLINE.retry + 1);
    expect(seen.filter(w => w === 'warn').length).toBeGreaterThanOrEqual(2);
  });

  it('is saved when the player kills the Elite mid-warning, and not when something else puts him off', () => {
    const t = world();
    const cop = t.elite('elite_trooper', 0, 20);
    const man = t.garrison(0, 25, 'flee');
    const seen: string[] = [];
    t.events.on('elite:deserter', d => seen.push(d.what));
    t.run(1);
    // A stagger from nobody in particular (one of their own frags): the warning is off, and nobody is paid.
    cop.e.stagger = 0.4;
    t.run(0.1);
    expect(jobOf(cop)).toBe('none');
    expect(t.w.ctx.progression.award).not.toHaveBeenCalled();
    cop.e.stagger = 0;
    t.run(DISCIPLINE.retry + 1);
    expect(seen.filter(w => w === 'warn')).toHaveLength(2);
    // Now the player shoots him dead: gone first, then the kill is told.
    cop.e.alive = false;
    t.system.detach(cop);
    t.events.emit('enemy:killed', { enemy: cop.e, damage: { source: 'harrow', type: 'bullet' }, headshot: false } as never);
    expect(seen).toContain('saved');
    expect(man.fate).toBe('surrender');
    expect(t.w.ctx.progression.award).toHaveBeenCalledWith(DISCIPLINE.intervened, 'INTERVENED', expect.anything());
  });

  it('is left alone by Advisors', () => {
    const t = world();
    t.elite('elite_advisor', 0, 20);
    const man = t.garrison(2, 22, 'flee');
    t.run(3);
    expect(t.survival.discipline.list.has(man)).toBe(false);
  });
});

describe('adapting', () => {
  it('answers in the round after, announced as the first of them arrives, and keeps it', () => {
    const t = world();
    const first = t.elite('elite_trooper', 0, 20);
    const announced: string[] = [];
    t.events.on('elite:adapt', a => announced.push(a.what));
    for (let i = 0; i < 6; i++) {
      t.events.emit('enemy:hit', { enemy: first.e, damage: { source: 'harrow', type: 'bullet', region: 'head', amount: 1 }, result: { killed: false, headshot: true } } as never);
    }
    t.events.emit('weapon:flash', { position: first.e.position, radius: 6 });
    t.events.emit('weapon:flash', { position: first.e.position, radius: 6 });
    t.events.emit('overtime:cleared', { round: 11 } as never);
    expect(announced).toEqual([]);
    t.events.emit('overtime:round', { round: 12 } as never);
    expect(announced).toEqual([]);
    const next = t.elite('elite_smg', 2, 20);
    expect(announced.sort()).toEqual(['flash', 'sniper']);
    expect(next.e.flashScale).toBeLessThan(0.3);
    expect(t.system.adaptations.has('fire')).toBe(false);
  });

  it('gives the Corpsman and one more of each team an extinguisher', () => {
    const t = world();
    t.system.adapt('fire', true);
    const men = [t.elite('elite_riot', 0, 20), t.elite('elite_gunner', 1, 20), t.elite('elite_smg', 2, 20), t.elite('elite_warden', 3, 20)];
    expect(men.map(s => s.elite!.survival.charges > 0)).toEqual([false, true, false, true]);
  });
});

// A finished attack leaves nothing behind (the stand-in's own sanity).
describe('stand-in', () => {
  it('can finish an attack', () => {
    const t = world();
    const s = t.elite('elite_trooper', 0, 20);
    finishAttack(s.e, t.w as never, true);
    expect(s.e.attack).toBeNull();
  });
});
