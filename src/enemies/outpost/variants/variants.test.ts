/** The regular troops' subtypes, the medic's work and the Warden's choice, as plain rules (docs/notes/troop-variants.md). */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { rankLook, RANK_MODELS, VARIANT_IDS, VARIANTS } from '../../../characters/variants/looks';
import { packPatch, soakAt, stainOf, stumpBones, TIED, WRAPPABLE, wrapFor } from '../../../characters/bandages';
import { archetypeById, rigFor } from '../../../characters/archetypes';
import { HumanoidBone as B } from '../../../characters/rig';
import type { EnemyId } from '../../../core/gameplay';
import { ENEMIES } from '../../data';
import { suitShare, wallHit } from '../../damage';
import { Injuries } from '../../wounds/injuries';
import { composeOutpostWave, NEVER_LEADS, waveStrength } from '../doctrine';
import { buildSquad } from '../overtime/compose';
import { ailing, MEDIC, patchSeconds } from '../medic';
import { ladder, standing } from '../ward';
import type { Soldier } from '../soldier';
import { packIssue, platesFor, readIssue, swapBody, variantDef } from './index';
import { issuedPlates, KIND_FACT, SAME, seatShare, sheetFor, SPECIAL_IDS, squadMost, VARIANT_GUNS, VARIANT_SHEETS } from './plan';
import { WALL } from './plates';
import { arrange, cannonFits, wantsGunner } from './roster';
import { variantAttacks } from './weapons';

const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const count = (ids: readonly EnemyId[], id: EnemyId) => ids.filter(m => m === id).length;

describe('who is in a squad', () => {
  it('has a trooper to lead and a trooper to be the medic in every squad of three or more, and the wave keeps its numbers', () => {
    const roll = dice(7);
    for (let wave = 1; wave <= 20; wave++) for (let i = 0; i < 40; i++) {
      const squads = composeOutpostWave(wave, roll);
      expect(squads.flat().length).toBe(waveStrength(wave));
      for (const s of squads) if (s.length >= 3) expect(count(s, 'trooper'), s.join()).toBeGreaterThanOrEqual(2);
    }
    for (let size = 3; size <= 10; size++) for (let i = 0; i < 60; i++) {
      const s = buildSquad(size, 11 + i % 20, roll);
      expect(s).not.toContain('sniper');
      expect(s.length).toBe(size);
      expect(count(s, 'trooper'), s.join()).toBeGreaterThanOrEqual(2);
    }
  });

  it('brings a Machine Gunner in place of the Brute sometimes, from round 3', () => {
    const with0 = (round: number) => arrange(['trooper', 'trooper', 'brute', 'trooper'], round, 6, () => 0, true);
    expect(with0(2)).toContain('brute');
    expect(with0(3)).toEqual(['trooper', 'trooper', 'trooper', 'trooper']);
    expect(arrange(['trooper', 'trooper', 'brute', 'trooper'], 9, 6, () => 0.9, true)).toContain('brute');
    expect(wantsGunner({ troopers: 3, brute: false, size: 4 }, 3, () => 0)).toBe(true);
    expect(wantsGunner({ troopers: 3, brute: true, size: 4 }, 3, () => 0)).toBe(false);
    expect(wantsGunner({ troopers: 1, brute: false, size: 3 }, 3, () => 0)).toBe(false);
  });

  it('lets a Cannon Brute in only with a gunner beside him or a seat left for one after the medic has his', () => {
    expect(cannonFits({ troopers: 0, brute: true, size: 4 }, true, false)).toBe(true);
    expect(cannonFits({ troopers: 1, brute: true, size: 4 }, false, false)).toBe(false);
    expect(cannonFits({ troopers: 1, brute: true, size: 4 }, false, true)).toBe(true);
    expect(cannonFits({ troopers: 2, brute: true, size: 5 }, false, false)).toBe(true);
    // He is no gunner: losing him is not "Gun's down!".
    expect(VARIANT_SHEETS.cannonBrute.role).not.toBe('machinegun');
    expect(VARIANT_SHEETS.machineGunner.role).toBe('machinegun');
    expect(VARIANT_SHEETS.gunShieldBrute.role).toBe('machinegun');
  });

  it('never lets a Brute or a green trooper lead', () => {
    expect([...NEVER_LEADS].sort()).toEqual(['brute', 'rocketeer']);
    for (const id of SPECIAL_IDS) if (VARIANTS[id].family === 'rocketeer') expect(NEVER_LEADS.has(VARIANT_SHEETS[id].base)).toBe(true);
  });
});

describe('the sheets', () => {
  it('are whole: a look, a gun, a base man, a row of the talk, and a first round', () => {
    for (const id of SPECIAL_IDS) {
      const s = sheetFor(id)!;
      expect(s.id).toBe(id);
      expect(VARIANTS[id].family).toBe(s.base === 'gunner' ? 'gunner' : s.base);
      expect(variantAttacks(id)!.length).toBeGreaterThan(1);
      expect(KIND_FACT[id].own).toMatch(/^as[A-Z]/);
      expect(variantDef(s).id).toBe(s.base);
      expect(ENEMIES[s.base].name).not.toBe(s.name);
      expect(s.from).toBeGreaterThanOrEqual(1);
      // Everything must have been met by the break after wave 9 (CLAUDE.md).
      expect(s.from).toBeLessThanOrEqual(9);
      expect(s.does.length).toBeGreaterThan(10);
      expect(s.counter.length).toBeGreaterThan(10);
    }
    // The two bomb suits are one man in the draw and on the field.
    expect(SAME.ultraGrenadier).toBe('ultraCannon');
    expect(KIND_FACT.ultraCannon).toEqual(KIND_FACT.ultraGrenadier);
    // The medic is given, never drawn.
    expect(VARIANT_SHEETS.combatMedic.weight).toBe(0);
  });

  it('keeps the wire order: a guest is told a place in this list, so nothing is ever moved in it', () => {
    expect(VARIANT_IDS).toEqual(['rifleman', 'heavyRifleman', 'machineGunner', 'lightGrenadier', 'runner', 'pump', 'doubleBarrel', 'slugGunner', 'drumGunner',
      'minigunner', 'gunShieldBrute', 'cannonBrute', 'rocketMan', 'heavyGrenadier', 'smokeMan', 'flasher', 'combatMedic', 'ultraGrenadier', 'ultraCannon', 'sniperSpotter', 'deadeye', 'heavySniper']);
  });

  it('fields more of them as the rounds go on, and never fills a squad with them', () => {
    expect(seatShare(1)).toBeLessThan(seatShare(6));
    expect(seatShare(30)).toBeLessThan(0.7);
    expect([3, 4, 7, 8, 12].map(squadMost)).toEqual([1, 2, 2, 3, 3]);
  });

  it('gives no bullet gun a player-style spread: only the pellet guns have one', () => {
    for (const [name, g] of Object.entries(VARIANT_GUNS)) expect('spread' in g, name).toBe(name === 'double' || name === 'drum');
  });
});

describe('rank and issue', () => {
  it('shows a conscript in the field cap or bare headed and never in a beret, and a veteran in the beret only on a bare head', () => {
    for (let r = 0; r < 1; r += 0.05) {
      const c = rankLook('rifleman', 'conscript', false, r);
      expect([null, 'patrolCap']).toContain(c.head);
      expect(c.extra).toEqual([]);
      expect(rankLook('rifleman', 'veteran', true, r).head).not.toBe('vetBeret');
      expect(rankLook('rifleman', 'veteran', false, r).head).toBe('vetBeret');
      expect(issuedPlates('conscript', 2, r).carrier).toBe(false);
    }
    let armoured = 0;
    for (let i = 0; i < 100; i++) if (issuedPlates('veteran', 0, i / 100).carrier) armoured++;
    expect(armoured).toBeGreaterThan(85);
  });

  it('puts the team lead in the cap bare headed and the crested helmet when he is issued one', () => {
    for (const rank of ['regular', 'veteran'] as const) {
      expect(rankLook('rifleman', rank, false, 0.4, true).head).toBe('leadCap');
      expect(rankLook('rifleman', rank, true, 0.4, true).head).toBe('leadHelmet');
    }
    expect(RANK_MODELS).toEqual(expect.arrayContaining(['leadCap', 'leadHelmet']));
    const issue = { rank: 'veteran', helmet: true, carrier: true, lead: true } as const;
    expect(readIssue(packIssue(issue))).toEqual(issue);
    expect(readIssue(packIssue({ rank: 'conscript', helmet: false, carrier: false }))).toEqual({ rank: 'conscript', helmet: false, carrier: false, lead: false });
    // What is on his head is what stops the round.
    expect(platesFor('rifleman', issue, 5).at(-1)!.prop).toBe('leadHelmet');
  });
});

describe('armour of their own', () => {
  it('wears the Gun-Shield Brute\'s wall down with rifles, and lets a third of a heavy round through', () => {
    expect(WALL.tough).toBe(true);
    expect(wallHit('light', 20, 20)).toMatchObject({ through: 0 });
    expect(wallHit('medium', 30, 30)).toMatchObject({ wear: 30, through: 0 });
    const heavy = wallHit('heavy', 100, 100);
    expect(heavy.through).toBeCloseTo(35);
    expect(wallHit('light', 20, 20, 1, 'ap').through).toBeGreaterThan(0);
  });

  it('puts the ammunition of four of them where it can be shot, and nobody\'s bomb suit among the plates', () => {
    const cooks = SPECIAL_IDS.filter(id => platesFor(id, { rank: 'regular', helmet: true, carrier: true }, 1).some(p => p.cookOff));
    expect(cooks.sort()).toEqual(['cannonBrute', 'flasher', 'heavyGrenadier', 'lightGrenadier', 'smokeMan']);
    const suit = VARIANT_SHEETS.ultraGrenadier.suit!;
    expect(suit).toBe(VARIANT_SHEETS.ultraCannon.suit);
    expect(suitShare(suit, { type: 'explosive' })).toBeLessThan(0.4);
    expect(suitShare(suit, { type: 'bullet' })).toBeGreaterThan(0.6);
    expect(suitShare(suit, { type: 'bullet' })).toBeLessThan(0.9);
    expect(suitShare(suit, { type: 'slash' })).toBe(1);
    // It takes several to put him down.
    expect(suit.rocks).toBeGreaterThan(2);
    expect(platesFor('ultraGrenadier', { rank: 'regular', helmet: true, carrier: true }, 1).length).toBe(5);
  });
});

const shot = (b: Injuries, zone: 'thigh' | 'arm' | 'lung' | 'gut' | 'hand', side: 1 | -1 | 0, severity: number) =>
  b.add(zone, side, B.thighL, 0, -0.1, 0.05, severity, 'bullet', 20);

describe('the medic', () => {
  it('gets 80 to 90 men in a hundred back up, and hauls a man at more than twice what anyone else does', () => {
    expect(MEDIC.heal).toBeGreaterThanOrEqual(0.8);
    expect(MEDIC.heal).toBeLessThanOrEqual(0.9);
    expect(MEDIC.drag).toBeGreaterThan(1.7 * 2);
  });

  it('gives back an arm that is still there, a leg that was shot out, and nothing that is gone', () => {
    const b = new Injuries();
    shot(b, 'thigh', 1, 0.8);
    shot(b, 'arm', -1, 0.2);
    b.armR = true;
    b.legGone = true;
    b.goneArmL = b.armL = true;
    expect(b.canMendArm).toBe(true);
    expect(ailing(b, true)).toBeGreaterThan(0);
    b.mend();
    b.legGone = false;
    expect(b.armR).toBe(false);
    expect(b.armL).toBe(true);
    expect(b.bleed).toBe(0);
    // He limps on the leg that was ruined, and shoots straight again.
    expect(b.limp).toBe(1);
    expect(b.speed).toBeGreaterThan(0.7);
    expect(b.aim).toBe(1);
    expect(b.canStand).toBe(true);
    expect(ailing(b, true)).toBe(0);
  });

  it('leaves no limp from a leg that only stung, and starts again if he is hit where he was patched', () => {
    const b = new Injuries();
    shot(b, 'thigh', 1, 0.12);
    expect(b.limp).toBe(1);
    b.mend();
    expect(b.limp).toBe(0);
    const w = shot(b, 'thigh', 1, 0.12);
    expect(w.treated).toBe(false);
    expect(b.bleed).toBeGreaterThan(0);
    expect(b.limp).toBe(1);
  });

  it('takes longer over more wounds, up to a most', () => {
    const b = new Injuries();
    shot(b, 'arm', 1, 0.1);
    const one = patchSeconds(b);
    shot(b, 'thigh', 1, 0.1);
    shot(b, 'gut', 0, 0.1);
    expect(patchSeconds(b)).toBeGreaterThan(one);
    for (const z of ['lung', 'hand', 'arm', 'thigh'] as const) shot(b, z, -1, 0.1);
    expect(patchSeconds(b)).toBeLessThanOrEqual(MEDIC.patchMost);
  });

  it('stops every clock while his hands are on him', () => {
    const b = new Injuries();
    b.handsUntil = 5;
    expect(b.inHands(4.9)).toBe(true);
    expect(b.inHands(5.1)).toBe(false);
  });
});

describe('dressings', () => {
  it('wraps the right bone, never a neck, and marks how bad it was', () => {
    expect(wrapFor('thigh', 1)).toBe(1 << B.thighL);
    expect(wrapFor('shoulder', -1)).toBe(1 << B.upperArmR);
    expect(WRAPPABLE & (1 << B.neck)).toBe(0);
    expect(WRAPPABLE & TIED).toBe(0);
    const stains = [[0.05, 0.004], [0.2, 0.01], [0.4, 0.01], [0.9, 0.02]].map(([s, b]) => stainOf(s!, b!));
    expect(stains).toEqual([0, 1, 2, 3]);
    expect(stainOf(0.05, 0.3)).toBeGreaterThan(stainOf(0.05, 0.004));
    expect(soakAt(2 << (B.thighR * 2), B.thighR)).toBe(2);
  });

  it('packs a patch into 18 bits with its bone, its place and its stain', () => {
    const rig = rigFor(archetypeById('trooper'));
    const a = packPatch(rig, B.chest, 0.05, 0.04, 0.16, 2), b = packPatch(rig, B.chest, -0.05, 0.04, 0.16, 2);
    expect(a).not.toBe(b);
    expect(a & 15).toBe(B.chest);
    expect(a >> 16).toBe(2);
    expect(a).toBeLessThan(1 << 18);
    expect(packPatch(rig, B.neck, 0, 0.03, 0.05) & 15).toBe(B.neck);
  });

  it('ties off the highest cut on each limb', () => {
    expect(stumpBones(new Set(['armL', 'forearmL', 'handL', 'footR']))).toEqual([B.upperArmL, B.footR]);
  });
});

describe('the Warden', () => {
  const man = (over: Partial<Soldier>): Soldier => ({
    role: 'rifle', patient: null, rescuer: null, aidStage: 'none', evacuee: 0, hitAt: -99, task: 'hold', exposed: false, sees: false, isLeader: false,
    e: { pressure: 0, health: 100, maxHealth: 100 }, ...over,
  } as unknown as Soldier);

  it('looks after the gunner first, then the medic, then the lead, and on down', () => {
    const alive = { fighting: true, elite: null };
    const e = () => ({ pressure: 0, health: 100, maxHealth: 100, alive: true }) as unknown as Soldier['e'];
    const m = (over: Partial<Soldier>): Soldier => man({ ...alive, e: e(), ...over } as Partial<Soldier>);
    const warden = m({ role: 'ward' }), rifle = m({}), lead = m({ isLeader: true }), medic = m({ role: 'medic' }), gun = m({ role: 'machinegun' }), door = m({ role: 'shield' });
    const members = [warden, rifle, lead, door, medic, gun];
    const order = () => ladder({ members }, warden, 10);
    expect(order()).toEqual([gun, medic, lead, door, rifle]);
    // Being shot at never puts a rifleman over the gunner.
    Object.assign(rifle, { hitAt: 9.9, exposed: true, sees: true, e: { ...rifle.e, health: 5, pressure: 1 } });
    expect(order()[0]).toBe(gun);
    // Down is the medic's business: the next man is his.
    Object.assign(gun, { fighting: false });
    expect(order()[0]).toBe(medic);
    Object.assign(medic, { e: { ...medic.e, alive: false } });
    expect(order()[0]).toBe(lead);
    expect(standing(m({ role: 'machinegun', isLeader: true }))).toBe(standing(gun));
  });
});

describe('the body swap', () => {
  it('leaves him facing the way he is told to, whichever way he came in', () => {
    for (const came of [0, 1, 2.6, Math.PI, -2]) {
      const body = (archetype: string) => ({ archetype, root: new THREE.Group(), release: () => undefined });
      const was = body('trooper');
      was.root.rotation.y = came;
      const e = { uid: 3, char: was } as unknown as Parameters<typeof swapBody>[0];
      const ctx = { characters: { has: () => true, spawn: body }, render: { scene: new THREE.Scene() } } as unknown as Parameters<typeof swapBody>[1];
      expect(swapBody(e, ctx, 'light')).toBe(true);
      const facing = (yaw: number) => {
        // As EnemyManager.place does every frame.
        e.char.root.rotation.y = yaw;
        return new THREE.Vector3(0, 0, 1).applyQuaternion(e.char.root.quaternion);
      };
      for (const yaw of [came, 0.3, -1.2, 3]) {
        const f = facing(yaw);
        expect(f.x, `${came} then ${yaw}`).toBeCloseTo(Math.sin(yaw), 6);
        expect(f.z, `${came} then ${yaw}`).toBeCloseTo(Math.cos(yaw), 6);
      }
    }
  });
});
