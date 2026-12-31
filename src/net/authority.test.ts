import { describe, expect, it } from 'vitest';
import { BLADE, ClaimValidator, DAMAGE_ROOM, INSTAKILL, NUKE, bladeKind, claimClass, claimKind, limitsOf, selectTarget, type ClaimScene } from './authority';
import { BLEED_MS, TeamLife, cleanCard, wiped } from './team';
import { claimedDamage } from './world/claims';
import type { HitClaim, Vec } from './worldProtocol';
import { WEAPONS } from '../weapons/data';
import { KATA } from '../weapons/kata';

const eye: Vec = [0, 1.6, 0], target: Vec = [0, 1, -10];
const claim = (shot = 1, at = 100): HitClaim => ({ t: 'hit', shot, at, target: 42, weapon: 'smg', origin: eye,
  damage: { amount: 12, type: 'bullet', source: 'smg', force: 12, region: 'chest', point: target, dir: [0, 0, -1] } });
const scene = (over: Partial<ClaimScene> = {}): ClaimScene => ({ eye, target, visible: () => true, ...over });
const wall = scene({ visible: () => false });

describe('friends-only hit sanity checks', () => {
  it('allows normal AP, HP and Raufoss plate inputs without bypassing the damage model', () => {
    const validator = new ClaimValidator();
    for (const load of ['ap', 'hp'] as const) {
      const value = claim(); value.damage.load = load;
      expect(validator.check('guest', value, 120, scene()).ok).toBe(true);
    }
    const inside = claim(); inside.damage.type = 'pellet'; inside.damage.pierces = true; inside.damage.headshotMult = 1.5;
    expect(validator.check('guest', inside, 140, scene()).ok).toBe(true);
  });
  it('needs no fire event: a claim carries its own shot', () => {
    const validator = new ClaimValidator();
    expect(validator.check('guest', claim(), 100, scene())).toEqual({ ok: true, kind: 'gun' });
  });
  it('rejects a shot from where the shooter is not, out of range, off the enemy, and non-finite inputs', () => {
    const validator = new ClaimValidator();
    const why = (value: unknown, where = scene()) => { const verdict = validator.check('guest', value, 120, where); return verdict.ok ? 'ok' : verdict.why; };
    expect(why(claim(), scene({ eye: [100, 1, 0] }))).toBe('eye');
    expect(why(claim(), scene({ target: [0, 0, -900] }))).toBe('range');
    expect(why(claim(), scene({ target: [0, 0, -400] }))).toBe('point');
    for (const bad of [NaN, Infinity, -1, 0]) {
      const value = claim(); value.damage.amount = bad;
      expect(why(value)).toBe('shape');
    }
    const forged = claim(); forged.damage.headshotMult = Infinity;
    expect(why(forged)).toBe('shape');
    expect(why(null)).toBe('shape');
    expect(why({ t: 'hit', target: 'all' })).toBe('shape');
    const typed = claim(); typed.damage.type = 'magic' as never;
    expect(why(typed)).toBe('shape');
    expect(validator.refused.shape).toBe(8);
  });
  it('cuts a claim over its cap to the cap instead of throwing it away', () => {
    const validator = new ClaimValidator();
    const big = claim(); big.damage.amount = 1e9;
    expect(validator.check('guest', big, 120, scene()).ok).toBe(true);
    expect(big.damage.amount).toBe(Math.max(2000, limitsOf('smg')!.damage * DAMAGE_ROOM));
    expect(validator.clamped).toBe(1);
    // A blade's claim of 9999 is a blade's hit, not a refusal.
    const blade = claim(2); blade.damage.source = 'sword'; blade.damage.type = 'slash'; blade.damage.amount = 99999;
    expect(validator.check('guest', blade, 130, scene()).ok).toBe(true);
    expect(blade.damage.amount).toBe(20000);
    // Under the cap nothing changes, with every perk at once (6x) on the heaviest round.
    const sabot = claim(3); sabot.damage.source = 'sabot'; sabot.damage.amount = WEAPONS.sabot.damage * 6;
    expect(validator.check('guest', sabot, 140, scene()).ok).toBe(true);
    expect(sabot.damage.amount).toBe(WEAPONS.sabot.damage * 6);
  });
  it('lets every hit of a shot in once the shot is in, up to far more than a shot can land', () => {
    const validator = new ClaimValidator();
    for (let index = 0; index < 256; index++) expect(validator.check('guest', claim(), 120, scene()).ok).toBe(true);
    expect(validator.check('guest', claim(), 120, scene())).toEqual({ ok: false, why: 'hits' });
    expect(validator.check('guest', claim(2), 120, scene()).ok).toBe(true);
  });
  it('counts shots on the shooter\'s clock: a burst that arrives together passes, a flood does not', () => {
    const validator = new ClaimValidator();
    // Two seconds of an SMG under Berserk and Haste (37.5 ms a shot), every shot arriving in the same host frame.
    for (let shot = 1; shot <= 53; shot++) expect(validator.check('guest', claim(shot, shot * 37.5), 5000, scene()).ok).toBe(true);
    // The same gun claiming a shot a millisecond for two seconds: the bucket runs dry.
    const flood = new ClaimValidator();
    let accepted = 0;
    for (let shot = 1; shot <= 2000; shot++) if (flood.check('guest', claim(shot, shot), shot, scene()).ok) accepted++;
    expect(accepted).toBeLessThan(1000);
    expect(flood.refused.rate).toBeGreaterThan(1000);
    // A clock that runs ahead of the host's buys nothing past the first few seconds.
    const fast = new ClaimValidator();
    let ahead = 0;
    for (let shot = 1; shot <= 2000; shot++) if (fast.check('guest', claim(shot, shot * 1000), shot, scene()).ok) ahead++;
    expect(ahead).toBeLessThan(1900);
  });
  it("takes a guest's mortar barrages whole: two racks of cluster into a crowd, and full HE damage", () => {
    const validator = new ClaimValidator();
    const hit = (n: number, at: number, amount: number, source: string): HitClaim => {
      const value = claim(n, at);
      Object.assign(value.damage, { source, type: 'explosive', amount, claim: n });
      return value;
    };
    let n = 0;
    // 288 bomblets inside 1.15 s, each on five men; then six HE shells on forty.
    for (let i = 0; i < 288 * 5; i++) {
      const at = 1000 + i / (288 * 5) * 1150;
      expect(validator.check('guest', hit(++n, at, 70, 'frame_mortar_cluster'), at, scene())).toEqual({ ok: true, kind: 'callin' });
    }
    for (let i = 0; i < 240; i++) {
      const at = 3000 + Math.floor(i / 40) * 90;
      const value = hit(++n, at, 260, 'frame_mortar_he');
      expect(validator.check('guest', value, at, scene()).ok).toBe(true);
      expect(value.damage.amount).toBe(260);
    }
    expect(validator.clamped).toBe(0);
  });
  it('follows a shooter whose clock starts again (a reloaded page)', () => {
    const validator = new ClaimValidator();
    for (let shot = 1; shot <= 200; shot++) validator.check('guest', claim(shot, 600_000 + shot * 75), 1000 + shot * 75, scene());
    for (let shot = 1; shot <= 200; shot++) expect(validator.check('guest', claim(1000 + shot, shot * 75), 20_000 + shot * 75, scene()).ok).toBe(true);
  });
  it('tests sight only for a straight shot from a gun that cannot pass walls, and gives odd cases the benefit of the doubt', () => {
    const validator = new ClaimValidator();
    const far = (shot: number, source = 'shotgun'): HitClaim => {
      const value = claim(shot, shot * 600); value.damage.source = source; value.damage.type = source === 'shotgun' ? 'pellet' : 'bullet'; return value;
    };
    // Eight odd cases pass, then a wall is a wall.
    for (let shot = 1; shot <= 8; shot++) expect(validator.check('guest', far(shot), 100, wall).ok).toBe(true);
    expect(validator.check('guest', far(9), 100, wall)).toEqual({ ok: false, why: 'sight' });
    expect(validator.doubted).toBe(8);
    // Guns that go through walls, AP and API loads, a hop, a flame, and anything at arm's length are never tested.
    for (const source of ['lance', 'sabot', 'piledriver', 'awl', 'harrow']) expect(validator.check('guest', far(10, source), 100, wall).ok).toBe(true);
    const ap = far(11, 'smg'); ap.damage.load = 'ap';
    expect(validator.check('guest', ap, 100, wall).ok).toBe(true);
    const hop = far(12); hop.hop = 1;
    expect(validator.check('guest', hop, 100, wall).ok).toBe(true);
    const near = far(13); near.damage.point = [0, 1, -4];
    expect(validator.check('guest', near, 100, scene({ target: [0, 1, -4], visible: () => false })).ok).toBe(true);
    // The allowance comes back at one a second.
    expect(validator.check('guest', far(14), 100, wall).ok).toBe(false);
    expect(validator.check('guest', far(15), 1200, wall).ok).toBe(true);
    // Seen from the host's own copy of the eye, or to the enemy as the host has it: a second look saves the hit.
    const second = new ClaimValidator();
    const peek = (from: Vec, to: Vec) => from === eye && to === target;
    const moved = far(1); moved.origin = [1.5, 1.6, 0];
    expect(second.check('guest', moved, 100, scene({ visible: peek })).ok).toBe(true);
    expect(second.doubted).toBe(0);
  });
  it('lets a dash on a slow link through, and a Titan\'s size', () => {
    const validator = new ClaimValidator();
    // 26 m/s for half a second of pose age and ping.
    const dashed = claim(); dashed.origin = [13, 1.6, 0];
    expect(validator.check('guest', dashed, 100, scene({ ping: 200 })).ok).toBe(true);
    const titan = claim(2); titan.damage.point = [0, 9, -10];
    expect(validator.check('guest', titan, 100, scene({ size: 6 })).ok).toBe(true);
    // A man the last shot threw across the room: on the shooter's screen he is still where he stood, and the hit on him there counts.
    const thrown = claim(4);
    expect(validator.check('guest', thrown, 100, scene({ target: [0, 1, -40] }))).toEqual({ ok: false, why: 'point' });
    expect(validator.check('guest', thrown, 100, scene({ target: [0, 1, -40], near: point => Math.hypot(point[0], point[1] - 1, point[2] + 10.5) })).ok).toBe(true);
    // The Lance's beam names its far end: the enemy is somewhere along it, up to 400 m out.
    const beam = claim(3); beam.damage.source = 'lance'; beam.damage.type = 'fire'; beam.damage.point = [0, 1.6, -400];
    expect(validator.check('guest', beam, 100, scene({ target: [0.5, 1, -380] })).ok).toBe(true);
  });
  it('passes the SPRIG\'s Auto Sear: 1,200 a minute, 2,400 akimbo, and rounds that land off the crosshair inside its cone', () => {
    expect(limitsOf('sprig')!.fastest).toBeLessThanOrEqual(0.025);
    const sprig = (shot: number, at: number, point: Vec = target): HitClaim => {
      const value = claim(shot, at); value.weapon = 'sprig'; value.damage.source = 'sprig'; value.damage.amount = WEAPONS.sprig.damage;
      value.damage.point = point; return value;
    };
    const one = new ClaimValidator();
    for (let shot = 1; shot <= 33; shot++) expect(one.check('guest', sprig(shot, shot * 50), 2000, scene()).ok, `round ${shot}`).toBe(true);
    const two = new ClaimValidator();
    for (let shot = 1; shot <= 66; shot++) expect(two.check('guest', sprig(shot, shot * 25), 2000, scene()).ok, `akimbo round ${shot}`).toBe(true);
    // The host never tests the shooter's aim: a round the cone threw 0.6 m off the aim line at 10 m, into a man standing
    // there, passes like any other. Do not add an aim test without reading docs/proposals/sprig.md, section 4.
    const off = new ClaimValidator();
    const wide: Vec = [0.6, 1, -10];
    const value = sprig(1, 100, wide); value.damage.dir = [0, 0, -1];
    expect(off.check('guest', value, 100, scene({ target: wide })).ok).toBe(true);
  });
  it('knows each gun\'s fastest from the weapon table', () => {
    expect(limitsOf('smg')!.fastest).toBeCloseTo(Math.min(60 / (60 / WEAPONS.smg.interval + 100) / 2, KATA.step));
    expect(limitsOf('judge')!.fastest).toBeCloseTo(WEAPONS.judge.altFan!.gap / 2);
    expect(limitsOf('rivet')!.fastest).toBeCloseTo(Math.min(WEAPONS.rivet.interval / 1.25 / 1.15 / 2, KATA.step));
    expect(limitsOf('shotgun')!.fastest).toBeCloseTo(WEAPONS.shotgun.interval * 0.75);
    expect(limitsOf('ultramag')!.fastest).toBeCloseTo(Math.min(WEAPONS.ultramag.interval / 1.25 / 1.15 / 2, KATA.step));
    expect(limitsOf('autocannon')!.instakill).toBe(true);
    expect(limitsOf('lance')!.pierces).toBe(true);
    expect(limitsOf('shotgun')!.pierces).toBe(false);
    expect(limitsOf('smg')!.pierces).toBe(false);
    expect(limitsOf('deuce')!.pellets).toBeGreaterThanOrEqual(WEAPONS.deuce.pellets * 4 * 3.5);
    expect(limitsOf('__proto__')).toBeNull();
    // Rate-selected weapons (Metal Storm) use their fastest rateSelect RPM and volley count, not only the base interval.
    const storm = WEAPONS.metalstorm;
    const maxRpm = Math.max(...storm.rateSelect!.modes.map(m => m.rpm));
    const maxVolley = Math.max(...storm.rateSelect!.modes.map(m => m.volley ?? 1));
    expect(limitsOf('metalstorm')!.fastest).toBeCloseTo(Math.max(0.004, 60 / maxRpm));
    expect(limitsOf('metalstorm')!.pellets).toBeGreaterThanOrEqual(maxVolley);
  });
  it('takes the AUGER: 30 fragment claims on one shot, its fastest rate (motor, brake, bipod), its round through walls, and refuses a flood', () => {
    const auger = limitsOf('auger')!;
    expect(auger.fastest).toBeCloseTo(0.5 * 0.8 * 0.62 * 1.15);
    expect(auger.pierces).toBe(true);
    expect(auger.damage).toBeGreaterThanOrEqual(WEAPONS.auger.damage);
    const hit = (shot: number, at: number, type: 'bullet' | 'pellet' = 'bullet'): HitClaim => {
      const c = claim(shot, at);
      c.weapon = 'auger';
      c.damage.source = 'auger';
      c.damage.type = type;
      c.damage.amount = type === 'pellet' ? 30 : 450;
      return c;
    };
    const validator = new ClaimValidator();
    // One shot: its round on three men and every fragment of three cones, behind a wall.
    for (let i = 0; i < 3; i++) expect(validator.check('guest', hit(1, 100), 120, wall).ok).toBe(true);
    for (let i = 0; i < 30; i++) expect(validator.check('guest', hit(1, 100, 'pellet'), 120, wall).ok).toBe(true);
    // Braced: a shot every 0.5 s for a minute, all in.
    for (let shot = 2; shot <= 120; shot++) expect(validator.check('guest', hit(shot, 100 + shot * 500), 200 + shot * 500, scene()).ok).toBe(true);
    // A shot every 10 ms for ten seconds: the bucket runs dry.
    const flood = new ClaimValidator();
    let accepted = 0;
    for (let shot = 1; shot <= 1000; shot++) if (flood.check('guest', hit(shot, shot * 10), shot * 10, scene()).ok) accepted++;
    expect(accepted).toBeLessThan(500);
  });
  it('takes the Bellows\' two hits as a gun\'s: its shockwave, and its draw, which is cut to the gun\'s cap and never a kill', () => {
    const validator = new ClaimValidator();
    const punt: HitClaim = {
      ...claim(1, 200),
      weapon: 'autoclave',
      damage: { amount: WEAPONS.autoclave.damage, type: 'melee', source: 'autoclave', force: WEAPONS.autoclave.force, region: 'chest', point: target, dir: [0, 0.3, -1] },
    };
    expect(validator.check('guest', punt, 220, scene()).ok).toBe(true);
    expect(punt.damage.amount).toBe(WEAPONS.autoclave.damage);
    const seize: HitClaim = {
      ...claim(2, 900),
      weapon: 'autoclave',
      damage: { amount: 1e6, type: 'shock', source: 'autoclave', force: 0, region: 'chest', point: target, dir: [0, 0, 1] },
    };
    expect(validator.check('guest', seize, 920, scene()).ok).toBe(true);
    expect(seize.damage.amount).toBeLessThan(INSTAKILL);
  });
});

describe('the same hit twice', () => {
  /** A hit as the game sends it: with the shooter's own number for it (`DamageInfo.claim`) and their clock. */
  const numbered = (n: number, at: number, shot = n): HitClaim => { const value = claim(shot, at); (value.damage as { claim?: number }).claim = n; return value; };
  const why = (validator: ClaimValidator, value: HitClaim, now: number) => { const verdict = validator.check('guest', value, now, scene()); return verdict.ok ? 'ok' : verdict.why; };

  it('is applied once: an exact repeat is refused as a replay, and counted', () => {
    const validator = new ClaimValidator();
    expect(why(validator, numbered(7, 5000), 100)).toBe('ok');
    expect(why(validator, numbered(7, 5000), 110)).toBe('replay');
    expect(why(validator, numbered(7, 5000), 9000)).toBe('replay');
    expect(validator.refused.replay).toBe(2);
    // Another guest's hit with the same number and clock is their own.
    expect(validator.check('other', numbered(7, 5000), 120, scene()).ok).toBe(true);
  });

  it('never refuses an honest shot: six pellets of one pull, a held trigger for a minute, the count going round, a reloaded page', () => {
    const validator = new ClaimValidator();
    // One pull, six pellets: one shot id, six hit numbers, one millisecond.
    for (let pellet = 1; pellet <= 6; pellet++) expect(why(validator, numbered(pellet, 1000, 1), 100)).toBe('ok');
    // A minute of the fastest gun in the table, one hit a round, each numbered on.
    const gap = Math.ceil(limitsOf('smg')!.fastest * 1000) + 5;
    let n = 6, at = 2000, refused = 0;
    for (let i = 0; i < 60000 / gap; i++) { n++; at += gap; if (why(validator, numbered(n, at), 100 + at) !== 'ok') refused++; }
    expect(refused).toBe(0);
    // The hit number goes round at 65535: the same numbers again, at another time.
    for (const again of [1, 2, 3, 4, 5, 6]) { at += gap; expect(why(validator, numbered(again, at, 70000 + again), 100 + at)).toBe('ok'); }
    // A reloaded page counts from 1 and its clock starts again.
    for (let fresh = 1; fresh <= 6; fresh++) expect(why(validator, numbered(fresh, 40 + fresh * gap, 80000 + fresh), 200000 + fresh * gap)).toBe('ok');
    expect(validator.refused.replay).toBeUndefined();
  });

  it('forgets only what is far behind: a repeat of any of the last thousand hits is still caught', () => {
    const validator = new ClaimValidator();
    const gap = 60;
    for (let n = 1; n <= 1500; n++) validator.check('guest', numbered(n, n * gap), n * gap, scene());
    expect(why(validator, numbered(1500, 1500 * gap), 1500 * gap + 5)).toBe('replay');
    expect(why(validator, numbered(600, 600 * gap), 1500 * gap + 10)).toBe('replay');
    // Past the thousand remembered it is a hit like any other: the rate and the caps are what bound it.
    expect(why(validator, numbered(100, 100 * gap), 1500 * gap + 20)).not.toBe('replay');
  });

  it('a claim that does not say which hit it is, is not guessed at', () => {
    const validator = new ClaimValidator();
    expect(why(validator, claim(1, 100), 100)).toBe('ok');
    expect(why(validator, claim(1, 100), 100)).toBe('ok');
  });
});

describe('all-player enemy target selection', () => {
  const players = [{ id: 'host', alive: true, position: [10, 0, 0] }, { id: 'guest', alive: true, position: [3, 0, 0] }];
  it('chooses a nearer guest, retains close calls, switches and excludes dead players', () => {
    expect(selectTarget([0, 0, 0], players)?.id).toBe('guest');
    expect(selectTarget([0, 0, 0], [{ ...players[0]!, position: [3.2, 0, 0] }, players[1]!], 'host')?.id).toBe('host');
    expect(selectTarget([0, 0, 0], players, 'host')?.id).toBe('guest');
    expect(selectTarget([0, 0, 0], [players[0]!, { ...players[1]!, alive: false }])?.id).toBe('host');
    expect(selectTarget([0, 0, 0], [])).toBeUndefined();
  });
});

describe('blast, call-in, perk and body claims', () => {
  const blast = (source: string): HitClaim => ({ ...claim(), damage: { ...claim().damage, type: 'explosive', source, amount: 300 } });
  it('sorts claims by what made them', () => {
    expect(claimClass('smg', 'bullet')).toBe('gun');
    expect(claimClass('rocket', 'explosive')).toBe('blast');
    expect(claimClass('grenade', 'explosive')).toBe('blast');
    expect(claimClass('airstrike', 'explosive')).toBe('callin');
    expect(claimClass('ac130_105', 'explosive')).toBe('callin');
    expect(claimClass('frame_rotary', 'bullet')).toBe('callin');
    expect(claimClass('sword', 'slash')).toBe('melee');
    expect(claimClass('sword_flurry', 'slash')).toBe('melee');
    expect(claimClass('knife', 'melee')).toBe('melee');
    expect(claimClass('sword_wave', 'explosive')).toBe('blast');
    // Not a gun's shot, and not a call-in: each passes on its own count.
    expect(claimClass('chain_storm', 'shock')).toBe('perk');
    expect(claimClass('chain_reaction', 'explosive')).toBe('perk');
    expect(claimClass('skyfall', 'explosive')).toBe('perk');
    expect(claimClass('emplacement', 'bullet')).toBe('mounted');
    expect(claimClass('slam', 'crush')).toBe('body');
    expect(claimClass('sword_deflect', 'bullet')).toBe('body');
    expect(claimClass('gib', 'bullet')).toBe('body');
    expect(claimClass('mortar', 'explosive')).toBe('world');
    expect(claimClass('something_new', 'bullet')).toBe('other');
    expect(claimKind('smg', 'bullet')).toBe('shot');
    expect(claimKind('rocket', 'explosive')).toBe('blast');
    expect(claimKind('airstrike', 'explosive')).toBe('assist');
  });
  it('checks greatsword specials as swings, including the downed, range and shot checks', () => {
    const validator = new ClaimValidator();
    for (const special of ['heavy', 'stab', 'cleave', 'tornado', 'flurry', 'wave']) {
      expect(claimClass('greatsword_' + special, 'slash')).toBe('melee');
    }
    expect(claimClass('greatsword_wave', 'explosive')).toBe('blast');
    const cut = (shot: number) => {
      const c = claim(shot);
      c.damage.type = 'slash';
      c.damage.source = 'greatsword_heavy';
      return c;
    };
    expect(validator.check('guest', cut(1), 100, wall)).toEqual({ ok: true, kind: 'melee' });
    expect(validator.check('guest', cut(2), 150, scene({ down: true }))).toMatchObject({ why: 'down' });
    expect(validator.check('guest', cut(3), 200, scene({ target: [0, 0, -90] }))).toMatchObject({ why: 'range' });
  });
  it('reads every weapon in the table as a gun or a blade, and its blast as a blast', () => {
    for (const id of Object.keys(WEAPONS)) {
      expect(['gun', 'melee'], id).toContain(claimClass(id, 'bullet'));
      expect(claimClass(id, 'explosive'), id).toBe('blast');
      expect(limitsOf(id), id).not.toBeNull();
    }
  });
  it('takes a grenade round a corner without a shot, but not a flood', () => {
    const validator = new ClaimValidator();
    expect(validator.check('guest', blast('grenade'), 1000, wall).ok).toBe(true);
    let accepted = 0;
    for (let i = 0; i < 4000; i++) if (validator.check('guest', blast('grenade'), 1500, scene()).ok) accepted++;
    expect(accepted).toBeLessThan(1000);
    expect(validator.refused.flood).toBeGreaterThan(3000);
    const later = blast('grenade'); later.at = 5000;
    expect(validator.check('guest', later, 5500, scene()).ok).toBe(true);
  });
  it('takes a perk, a slam, a parry and a mounted gun with no shot and no call-in', () => {
    const validator = new ClaimValidator();
    for (const [source, type] of [['chain_storm', 'shock'], ['chain_reaction', 'explosive'], ['skyfall', 'explosive'], ['slam', 'crush'],
      ['sword_deflect', 'bullet'], ['emplacement', 'bullet'], ['gib', 'bullet'], ['rigged', 'explosive'], ['drop_pod', 'explosive'], ['frame_rotary', 'bullet']] as const) {
      const value = claim(); value.damage.source = source; value.damage.type = type;
      expect(validator.check('guest', value, 500_000, scene()).ok, source).toBe(true);
    }
  });
  it('takes a call-in from anywhere on the map, long after it was called', () => {
    const validator = new ClaimValidator();
    const far = blast('ac130_105'); far.damage.point = [0, 1, -1200];
    expect(validator.check('guest', far, 2000, scene({ target: [0, 1, -1200], visible: () => false })).ok).toBe(true);
    // A sentry still standing ten minutes on, a mech still walking.
    expect(validator.check('guest', blast('sentry'), 700_000, wall).ok).toBe(true);
    expect(validator.check('guest', blast('frame_pod'), 700_000, wall).ok).toBe(true);
  });
  it('keeps a downed shooter\'s gun quiet, but not what was already in the air or stands by itself', () => {
    const validator = new ClaimValidator();
    const down = scene({ down: true });
    expect(validator.check('guest', claim(), 100, down)).toEqual({ ok: false, why: 'down' });
    expect(validator.check('guest', blast('grenade'), 100, down).ok).toBe(true);
    expect(validator.check('guest', blast('sentry'), 100, down).ok).toBe(true);
  });
  it('takes the instakills a guest really has, at the host\'s number, and cuts a forged one to the cap', () => {
    const kill = (source: string, blastKind: string, amount = 99999): HitClaim => {
      const value = blast(source); value.damage.amount = amount; value.damage.blastKind = blastKind as never; return value;
    };
    const amount = (validator: ClaimValidator, value: HitClaim, now: number): number => {
      expect(validator.check('guest', value, now, wall).ok).toBe(true);
      return value.damage.amount;
    };
    const validator = new ClaimValidator();
    // The autocannon's HE shell: a direct hit is a bullet at 99999, its 5 m splash an instakill blast.
    const direct = claim(); direct.weapon = 'autocannon'; direct.damage.source = 'autocannon'; direct.damage.amount = 99999 * 6;
    expect(amount(validator, direct, 1100)).toBe(INSTAKILL);
    expect(amount(validator, kill('autocannon', 'shell', 123456), 1200)).toBe(INSTAKILL);
    // Not from a gun that makes them: a grenade, or the wrong blast kind. Cut to the cap, never thrown away.
    expect(amount(validator, kill('grenade', 'grenade'), 1300)).toBe(20000);
    expect(amount(validator, kill('autocannon', 'hellfire'), 1300)).toBe(20000);
    expect(amount(validator, kill('smg', 'shell'), 1300)).toBe(20000);
    // Hellfire rockets off a launcher.
    expect(amount(validator, kill('rocket', 'hellfire'), 10_100)).toBe(INSTAKILL);
    expect(amount(validator, kill('rocket', 'rocket'), 10_100)).toBe(20000);
    // Call-ins: the airstrike's finale, the Black Sun, the AC-130's bomb and the nuke, once one was called in.
    expect(amount(validator, kill('airstrike', 'hellfire'), 12_000)).toBe(20000);
    validator.callIn('guest', 12_000);
    expect(amount(validator, kill('airstrike', 'hellfire'), 12_100)).toBe(INSTAKILL);
    expect(amount(validator, kill('black_sun', 'finisher'), 12_100)).toBe(INSTAKILL);
    expect(amount(validator, kill('ac130_bomb', 'finisher'), 12_100)).toBe(INSTAKILL);
    expect(amount(validator, kill('mech', 'hellfire'), 12_100)).toBe(20000);
    const nuke = kill('nuke', 'x', 999999); nuke.damage.type = 'true'; delete nuke.damage.blastKind;
    expect(amount(validator, nuke, 12_200)).toBe(NUKE);
    // Under the cap nothing changes: an armoured man's shaped-charge share of the shell is the guest's number.
    expect(amount(validator, kill('autocannon', 'shell', 400), 13_100)).toBe(400);
  });
  it('takes fire, frost and a live bolt, each cut to the longest the game gives', () => {
    const validator = new ClaimValidator();
    expect(validator.status('guest', { t: 'status', uid: 4, kind: 'burn', s: 6, at: 100 }, 100)).toBe(6);
    expect(validator.status('guest', { t: 'status', uid: 4, kind: 'freeze', s: 9999, at: 100 }, 100)).toBe(20);
    expect(validator.status('guest', { t: 'status', uid: 4, kind: 'bolt', s: 1.5, at: 100 }, 100)).toBe(1.5);
    for (const bad of [{ t: 'status', uid: 4, kind: 'melt', s: 1 }, { t: 'status', uid: -1, kind: 'burn', s: 1 }, { t: 'status', uid: 4, kind: 'burn', s: NaN },
      { t: 'status', uid: 4, kind: '__proto__', s: 1 }, null]) expect(validator.status('guest', bad, 100)).toBeNull();
  });
  it('takes a round and a blast on a vehicle', () => {
    const validator = new ClaimValidator();
    const round = { t: 'vhit', id: 3, part: 'engine', point: [0, 1, 0], amount: 60, source: 'harrow', at: 100 };
    expect(validator.vehicle('guest', round, 100)).toBe(true);
    const tandem = { t: 'vhit', id: 2, part: 'hull', point: [0, 1, 0], amount: 135, source: 'rocket_tandem', kind: 'rocket', at: 100 };
    expect(validator.vehicle('guest', tandem, 100)).toBe(true);
    const thermiteGlob = { t: 'vhit', id: 2, part: 'hull', point: [0, 1, 0], amount: 6.75, source: 'kiln_thermite', at: 100 };
    expect(validator.vehicle('guest', thermiteGlob, 100)).toBe(true);
    const thermitePool = { t: 'vhit', id: 2, point: [0, 0, 0], amount: 35, source: 'kiln_thermite', kind: 'barrel', radius: 2.6, inst: 2, at: 100 };
    expect(validator.vehicle('guest', thermitePool, 100)).toBe(true);
    const shell = { t: 'vhit', id: 1, point: [0, 1, 0], amount: 1e9, source: 'autocannon', at: 100, kind: 'shell', radius: 5, inst: 1 };
    expect(validator.vehicle('guest', shell, 100)).toBe(true);
    expect(shell.amount).toBe(INSTAKILL);
    for (const bad of [{ ...round, id: 0 }, { ...round, amount: -1 }, { ...round, point: [0, NaN, 0] }, { ...round, radius: 1e6 }, null]) expect(validator.vehicle('guest', bad, 100)).toBe(false);
  });
});

describe('down, revive, bleed-out and respawn', () => {
  it('goes down once, revives only from down, bleeds out on time and respawns the dead', () => {
    const life = new TeamLife();
    expect(life.accepts(0)).toBe(true);
    expect(life.fall(100)).toBe(true); expect(life.fall(150)).toBe(false);
    expect(life.accepts(0)).toBe(false);
    expect(life.revive()).toBe(true); expect(life.life).toBe(1); expect(life.revive()).toBe(false);
    expect(life.accepts(0)).toBe(false); expect(life.accepts(1)).toBe(true);
    expect(life.fall(1000)).toBe(true);
    expect(life.bleed(1000 + BLEED_MS - 1)).toBe(false);
    expect(life.bleed(1000 + BLEED_MS)).toBe(true); expect(life.state).toBe('dead');
    expect(life.revive()).toBe(false);
    expect(life.respawn()).toBe(true); expect(life.state).toBe('up'); expect(life.life).toBe(2);
    expect(life.respawn()).toBe(false);
  });
  it('wipes only when nobody at all is up', () => {
    const a = new TeamLife(), b = new TeamLife();
    expect(wiped([])).toBe(false);
    a.fall(0);
    expect(wiped([a, b])).toBe(false);
    b.fall(0); b.bleed(BLEED_MS);
    expect(wiped([a, b])).toBe(true);
  });
  it('clamps a card from another browser and refuses a bad slot', () => {
    expect(cleanCard({ slot: 9 })).toBeNull();
    expect(cleanCard('x')).toBeNull();
    const card = cleanCard({ slot: 1, state: 'zombie', hp: -5, credits: 1e12, kills: NaN, max: 0, bleed: 99 })!;
    expect(card).toMatchObject({ slot: 1, state: 'up', hp: 0, credits: 1e9, kills: 0, max: 100, bleed: 60 });
  });
});

describe('a guest\'s shot on a big ally (TIAMAT)', () => {
  const claim = (n: number, extra: Record<string, unknown> = {}) => ({ t: 'tshot', g: 1, n, at: 1000, o: [0, 1.6, 10], d: [0, 0, -1], m: 100, a: 25, s: 'smg', ...extra });
  it('lets an honest shot through once, cuts an instakill to its cap, and refuses a malformed one', () => {
    const v = new ClaimValidator();
    expect(v.ally('g', claim(1), 0)).toBe(true);
    expect(v.ally('g', claim(1), 0)).toBe(false);
    expect(v.last).toBe('replay');
    const kill = claim(2, { a: 99999 });
    expect(v.ally('g', kill, 0)).toBe(true);
    expect(kill.a).toBe(2000);
    for (const bad of [claim(3, { a: -1 }), claim(4, { o: [0, NaN, 0] }), claim(5, { s: 'x'.repeat(65) }), claim(0), claim(6, { r: 900 }), null]) {
      expect(v.ally('g', bad, 0)).toBe(false);
      expect(v.last).toBe('shape');
    }
  });
  it('refuses a flood beyond any gun\'s rate', () => {
    const v = new ClaimValidator();
    let ok = 0;
    for (let n = 1; n <= 600; n++) if (v.ally('g', claim(n), 0)) ok++;
    expect(ok).toBe(240);
    expect(v.last).toBe('flood');
  });
});

describe('the Furrow\'s bayonet: a blade on a gun, checked as a blade', () => {
  const near: Vec = [0, 1.2, -2.2];
  /** A bayonet claim from the eye at the origin into a man whose middle is `at`. */
  const blow = (shot: number, kind: 'stab' | 'lunge' | 'floor', at: Vec = near, amount?: number): HitClaim => {
    const pierce = kind !== 'stab';
    const value: HitClaim = { t: 'hit', shot, at: 100 + shot * 900, target: 42, weapon: 'furrow', origin: eye,
      damage: { amount: amount ?? BLADE[kind].damage, type: 'slash', source: 'furrow', force: 120, region: kind === 'floor' ? 'head' : 'chest', point: at, dir: [0, 0, -1] } };
    if (pierce) value.damage.pierces = value.damage.armorPiercing = true;
    return value;
  };
  const here = (at: Vec = near) => scene({ target: at, size: 1.85 });

  it('knows its blows by what each sends, and never takes the rifle\'s round for one', () => {
    expect(bladeKind({ source: 'furrow', type: 'slash', region: 'chest' })).toBe('stab');
    expect(bladeKind({ source: 'furrow', type: 'slash', region: 'chest', pierces: true })).toBe('lunge');
    expect(bladeKind({ source: 'furrow', type: 'slash', region: 'head', pierces: true })).toBe('floor');
    expect(bladeKind({ source: 'furrow', type: 'bullet', region: 'chest' })).toBeNull();
    expect(bladeKind({ source: 'sword', type: 'slash', region: 'chest' })).toBeNull();
  });

  it('accepts three distinct hook targets, then a separate piercing drive', () => {
    const v = new ClaimValidator();
    const hook = blow(1, 'stab');
    hook.damage.trick = 'bayonetHook';
    hook.damage.amount = 130;
    expect(claimedDamage(hook.damage)?.trick).toBe('bayonetHook');
    for (const target of [42, 43, 44]) {
      expect(v.check('guest', { ...hook, target }, 1000, here()).ok).toBe(true);
      expect(v.check('guest', { ...hook, target }, 1000, here())).toEqual({ ok: false, why: 'hits' });
    }
    expect(v.check('guest', { ...hook, target: 45 }, 1000, here())).toEqual({ ok: false, why: 'hits' });
    const drive = blow(2, 'lunge', near, 340);
    drive.damage.trick = 'bayonetDrive';
    expect(claimedDamage(drive.damage)?.trick).toBe('bayonetDrive');
    expect(bladeKind(drive.damage)).toBe('drive');
    expect(v.check('guest', drive, 1300, here()).ok).toBe(true);
    expect(drive.damage.pierces).toBe(true);
    expect(v.check('guest', { ...hook, shot: 2, target: 46 }, 1300, here()).ok).toBe(false);
  });

  it('keeps a heavy side cut on its own arc, with no pierce or extra targets', () => {
    const v = new ClaimValidator();
    const cut = blow(1, 'lunge', near, 1e6);
    cut.damage.trick = 'bayonetHeavyHook';
    expect(claimedDamage(cut.damage)?.trick).toBe('bayonetHeavyHook');
    expect(claimedDamage({ ...cut.damage, source: 'sword' })?.trick).toBeUndefined();
    expect(bladeKind(cut.damage)).toBe('heavyHook');
    expect(v.check('guest', cut, 1000, here()).ok).toBe(true);
    expect(cut.damage.amount).toBe(BLADE.heavyHook.damage * 6);
    expect(cut.damage.pierces).toBeUndefined();
    const light = blow(1, 'stab');
    light.damage.trick = 'bayonetHook';
    expect(v.check('guest', { ...light, target: 43 }, 1000, here()).ok).toBe(false);
    for (const target of [44, 45]) expect(v.check('guest', { ...cut, target }, 1000, here()).ok).toBe(true);
    expect(v.check('guest', { ...cut, target: 46 }, 1000, here()).ok).toBe(false);
  });

  it('lets an honest stab, lunge and downward stab through as blows', () => {
    const validator = new ClaimValidator();
    expect(validator.check('guest', blow(1, 'stab'), 1000, here())).toEqual({ ok: true, kind: 'melee' });
    expect(validator.check('guest', blow(2, 'lunge'), 2000, here())).toEqual({ ok: true, kind: 'melee' });
    expect(validator.check('guest', blow(3, 'floor', [0, 0.3, -2.5]), 3000, here([0, 0.3, -2.5]))).toEqual({ ok: true, kind: 'melee' });
  });

  it('refuses a blow on a man out of its reach, where a rifle round would have passed', () => {
    const validator = new ClaimValidator();
    // His middle 6 m off: past the lunge's 2.46 m with half his height and the slack, which is 4.4 m.
    const far: Vec = [0, 1.2, -6];
    const verdict = validator.check('guest', blow(1, 'lunge', far), 1000, here(far));
    expect(verdict).toEqual({ ok: false, why: 'range' });
    // The edge of it: 4.3 m passes, as a man moving at 4 m/s over a 250 ms round trip moves 2.4 m more.
    expect(validator.check('guest', blow(2, 'lunge', [0, 1.2, -4.3]), 2000, here([0, 1.2, -4.3])).ok).toBe(true);
    expect(validator.check('guest', blow(3, 'lunge', [0, 1.2, -6.5]), 3000, scene({ target: [0, 1.2, -6.5], size: 1.85, speed: 4 })).ok).toBe(true);
    // A stab is shorter than a lunge.
    expect(validator.check('guest', blow(4, 'stab', [0, 1.2, -4.3]), 4000, here([0, 1.2, -4.3]))).toEqual({ ok: false, why: 'range' });
  });

  it('takes one man a swing: a second target on the same shot is refused', () => {
    const validator = new ClaimValidator();
    expect(validator.check('guest', blow(7, 'lunge'), 1000, here()).ok).toBe(true);
    const second = blow(7, 'lunge'); second.at = 1050; second.target = 43;
    expect(validator.check('guest', second, 1050, here())).toEqual({ ok: false, why: 'hits' });
  });

  it('sets damage and pierce from the blow, not from the claim', () => {
    const validator = new ClaimValidator();
    const greedy = blow(1, 'stab', near, 1e6);
    expect(validator.check('guest', greedy, 1000, here()).ok).toBe(true);
    expect(greedy.damage.amount).toBe(BLADE.stab.damage * 6);
    expect(greedy.damage.pierces).toBeUndefined();
    expect(greedy.damage.armorPiercing).toBeUndefined();
    // A stab dressed as a lunge is a lunge: it is held to the lunge's pace, and a second at once is refused.
    const dressed = blow(2, 'lunge');
    expect(validator.check('guest', dressed, 2000, here()).ok).toBe(true);
    expect(dressed.damage.pierces).toBe(true);
    const flood = [3, 4, 5, 6].map(n => { const v = blow(n, 'lunge'); v.at = 2000 + n; return validator.check('guest', v, 2000, here()); });
    expect(flood.some(v => !v.ok && v.why === 'rate')).toBe(true);
  });

  it('a man who is down is checked against his body on the host and a ragdoll\'s allowance, never "anywhere"', () => {
    const validator = new ClaimValidator();
    // `near` is 0 for a downed man (claims.ts): a gun's allowance, which the blade does not use.
    const far: Vec = [0, 0.3, -20];
    const down = (at: Vec) => scene({ target: at, size: 1.85, downed: true, near: () => 0 });
    expect(validator.check('guest', blow(1, 'floor', [0, 0.3, -2.5]), 1000, down(far))).toEqual({ ok: false, why: 'range' });
    // At the stab's reach on the guest's screen, his ragdoll there lying 2 m from the host's: passes.
    expect(validator.check('guest', blow(2, 'floor', [0, 0.3, -2.5]), 2000, down([0, 0.3, -4.5])).ok).toBe(true);
    // The point must be on the host's body (with the allowance), not anywhere.
    expect(validator.check('guest', blow(3, 'floor', [0, 0.3, -12]), 3000, down([0, 0.3, -4.5]))).toEqual({ ok: false, why: 'point' });
  });

  it('no head multiplier rides on a blade\'s capped amount', () => {
    const validator = new ClaimValidator();
    const value = blow(1, 'floor', [0, 0.3, -2.5], 1e6);
    value.damage.headshotMult = 2;
    expect(validator.check('guest', value, 1000, here([0, 0.3, -2.5])).ok).toBe(true);
    expect(value.damage.amount).toBe(BLADE.floor.damage * 6);
    expect(value.damage.headshotMult).toBe(1);
  });

  it('keeps the rifle\'s own rounds on the gun\'s rules', () => {
    const validator = new ClaimValidator();
    const round = claim(1); round.weapon = 'furrow'; round.damage.source = 'furrow'; round.damage.amount = 260;
    expect(validator.check('guest', round, 100, scene())).toEqual({ ok: true, kind: 'gun' });
  });
});
