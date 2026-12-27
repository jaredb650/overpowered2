/** Who leads a squad, who is called the gunner, and the Commander's refit leaving the medic his seat (docs/notes/troop-variants.md). */
import { describe, expect, it } from 'vitest';
import type { EnemyId, KillEvent } from '../../../core/gameplay';
import { makeWorld } from '../chatter/testKit';
import type { Role } from '../doctrine';
import { RANKS, type Rank } from '../rank';
import { Soldier, enlist } from '../soldier';
import { OutpostSquad } from '../squad';
import { VARIANT_SHEETS, type SpecialId } from './plan';

function squadOf(men: readonly [EnemyId, Role, Rank, SpecialId?][]) {
  const world = makeWorld();
  const squad = new OutpostSquad(1, 'Alpha', world.o);
  world.squads.push(squad);
  const list = men.map(([id, role, rank, variant], i) => {
    const s = new Soldier();
    s.e = { id, uid: 900 + i, alive: true, position: { distanceToSquared: () => 0 }, center: {}, def: { voice: {} } } as unknown as Soldier['e'];
    s.role = role;
    s.rank = rank;
    s.rankDef = RANKS[rank];
    if (variant) s.variant = VARIANT_SHEETS[variant];
    enlist(s.e, s);
    squad.join(s);
    world.soldiers.push(s);
    return s;
  });
  return { ...world, squad, list };
}

describe('the team lead', () => {
  it('is the first trooper to come, whoever stood there before him, and never a Brute or a green trooper', () => {
    const { squad, list } = squadOf([['brute', 'machinegun', 'veteran'], ['rocketeer', 'rocket', 'veteran'], ['riot', 'shield', 'regular'], ['trooper', 'rifle', 'regular']]);
    expect(squad.leader).toBe(list[3]);
    const only = squadOf([['brute', 'machinegun', 'veteran'], ['rocketeer', 'rifle', 'veteran', 'flasher']]);
    expect(only.squad.leader).toBeNull();
  });

  it('is never a conscript: the man who takes a squad over is made up on the spot', () => {
    const { squad, list } = squadOf([['trooper', 'rifle', 'regular'], ['trooper', 'rifle', 'conscript'], ['trooper', 'rifle', 'conscript']]);
    squad.leave(list[0]!);
    expect(squad.leader).toBe(list[1]);
    expect(list[1]!.rank).toBe('regular');
    expect(list[1]!.rankDef).toBe(RANKS.regular);
    expect(list[2]!.rank).toBe('conscript');
  });

  it('leaves a squad of a Brute and a green trooper with nobody, and goes to the medic before that', () => {
    const { squad, list } = squadOf([['trooper', 'rifle', 'regular'], ['brute', 'machinegun', 'regular'], ['rocketeer', 'rocket', 'regular'], ['trooper', 'medic', 'regular', 'combatMedic']]);
    squad.leave(list[0]!);
    expect(squad.leader).toBe(list[3]);
    squad.leave(list[3]!);
    expect(squad.leader).toBeNull();
  });
});

describe('"Gun\'s down!"', () => {
  /** What is said a moment after this man dies in front of his squad. */
  const saidOf = (dead: [EnemyId, Role, Rank, SpecialId?]): string[] => {
    const world = squadOf([['trooper', 'rifle', 'regular'], dead, ['trooper', 'rifle', 'regular']]);
    const { squad, list, o, w } = world;
    const said: string[] = [];
    const later: (() => void)[] = [];
    Object.assign(o, {
      w, scare() {}, squadShattered() {},
      comms: { say: (k: string) => (said.push(k), 0), after: (_: number, f: () => void) => void later.push(f), talk: { quiet: { cutShort: () => false }, witness: { grief: () => false } }, radio: {} },
    });
    const gone = list[1]!;
    gone.e.alive = false;
    squad.leave(gone);
    for (const m of [list[0]!, list[2]!]) m.buddy = null;
    squad.radioman = list[2]!;
    squad.onLoss({ enemy: gone.e, gibbed: false, headshot: false, severedCount: 0 } as unknown as KillEvent, false);
    for (const f of later) f();
    return said;
  };

  it('is for whoever had the machine gun, a Brute or a trooper, and not for a Cannon Brute', () => {
    expect(saidOf(['brute', 'machinegun', 'regular'])).toContain('gunDown');
    expect(saidOf(['trooper', 'machinegun', 'regular', 'machineGunner'])).toContain('gunDown');
    expect(saidOf(['brute', 'machinegun', 'regular', 'gunShieldBrute'])).toContain('gunDown');
    const cannon = saidOf(['brute', VARIANT_SHEETS.cannonBrute.role, 'regular', 'cannonBrute']);
    expect(cannon).not.toContain('gunDown');
    expect(cannon).toContain('kindDown');
    expect(saidOf(['trooper', 'medic', 'regular', 'combatMedic'])).toContain('kindDown');
    expect(saidOf(['trooper', 'rifle', 'regular'])).not.toContain('gunDown');
  });
});
