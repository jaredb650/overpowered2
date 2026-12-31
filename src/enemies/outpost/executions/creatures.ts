/**
 * Executions on the swarm's creatures (docs/notes/executions.md, "Creatures (The Sump)"): the same scene system, owned by
 * the EnemyManager where there is no Outpost. A creature is no soldier: it gets a blank stand-in record that only the scenes
 * read. It is never enlisted (`soldierOf` stays undefined), so its brain, wounds and morale know nothing of it.
 */
import { ACTIVE } from '../../../contracts/select';
import type { EnemyId } from '../../../core/gameplay';
import type { AiWorld } from '../../aiWorld';
import type { Enemy } from '../../Enemy';
import type { EnemyManager } from '../../EnemyManager';
import type { Outpost } from '../index';
import { Soldier, soldierOf } from '../soldier';
import type { ExecId, ExecScene } from './scene';

/** What the scenes ask of whoever owns their victims. The Outpost is one; `CreatureHost` the other. */
export type ExecHost = Pick<Outpost, 'soldiers' | 'dropWeapon' | 'killOutright' | 'burstPlatesAlong' | 'burstStabPlates'>
  & Partial<Pick<Outpost, 'comms' | 'captives'>>
  & {
    /** The scenes this body may be given. Unset: every registered scene. */
    scenesFor?(id: EnemyId, all: readonly ExecScene[]): readonly ExecScene[];
  };

/** The head stomp goes on anything with a head, in every swarm mode. */
const EVERYWHERE: readonly ExecId[] = ['stomp'];

// Groups written out by name, not taken from scene.ts: a scene added there must not reach a creature unwatched.
const FOURS = ['foursFace', 'foursStock', 'foursPistol', 'katanaFours', 'claymoreFours', 'furrowFours'] as const;
const KATANA = ['katanaDraw', 'katanaBehead', 'katanaSkewer', 'katanaCuts', 'katanaRise', 'katanaSpin', 'katanaFace', 'katanaBisect'] as const;
const CLAYMORE = ['claymoreCrownfall', 'claymoreUndertow', 'claymoreReaper', 'claymoreSaltire', 'claymoreBreaker', 'claymoreMillwheel'] as const;
const FURROW = ['furrowRam', 'furrowSwitchback', 'furrowLift', 'furrowCrosscut', 'furrowTriple', 'furrowTwist'] as const;
const DOWNED = ['katanaStab', 'katanaReversal', 'claymoreStake', 'claymoreAnvil', 'furrowPin', 'furrowChop'] as const;

/**
 * The Sump's scenes per body, over the stomp. An allowlist: a new scene never reaches a creature until someone has watched
 * it on that body. Why each missing one is missing: docs/notes/executions.md, "Creatures (The Sump)".
 */
export const CREATURE_SCENES: Readonly<Partial<Record<EnemyId, readonly ExecId[]>>> = {
  husk: ['pistol', 'knife', 'headRip', 'boneSpear', 'spearHand', 'faceDent', 'headChop', 'backhand', 'grenade', 'floorPistol', 'floorKnife',
    'takedownStab', 'takedownBack', 'takedownSlit', ...FOURS, ...KATANA, 'katanaBash', 'katanaYSplit', ...CLAYMORE, ...FURROW, 'furrowReap', ...DOWNED],
  spitter: ['pistol', 'knife', 'headRip', 'boneSpear', 'faceDent', 'headChop', 'backhand', 'floorPistol', 'floorKnife',
    'foursFace', 'katanaFours', 'claymoreFours', 'furrowFours', ...KATANA, 'katanaBash', 'katanaYSplit', ...CLAYMORE, ...FURROW, 'furrowReap', ...DOWNED],
  butcher: ['pistol', 'knife', 'headRip', 'faceDent', 'headChop', 'backhand', 'floorPistol', 'floorKnife',
    ...FOURS, ...KATANA, ...CLAYMORE, ...FURROW, 'furrowReap', 'katanaStab', 'katanaReversal', 'claymoreAnvil', 'furrowPin', 'furrowChop'],
  bloater: ['headRip', 'faceDent', 'headChop', 'backhand', 'floorKnife', 'foursFace', 'katanaFours', 'claymoreFours', 'katanaDraw', 'katanaSkewer', 'katanaCuts', 'katanaRise',
    'katanaSpin', 'katanaFace', 'katanaBash', 'katanaBisect', 'katanaYSplit', ...CLAYMORE, ...FURROW, 'furrowReap', 'claymoreAnvil', 'furrowChop'],
  howler: ['pistol', 'knife', 'headRip', 'boneSpear', 'headChop', 'takedownStab', 'takedownBack', 'takedownSlit',
    ...FOURS, ...KATANA, 'katanaYSplit', ...CLAYMORE, ...FURROW, ...DOWNED],
  lurker: ['pistol', 'headRip', 'boneSpear', 'faceDent', 'headChop', 'grenade', 'floorPistol', 'floorKnife',
    ...FOURS, ...KATANA, 'katanaYSplit', ...CLAYMORE, ...FURROW, ...DOWNED],
  clone_haywire: ['pistol', 'knife', 'headRip', 'boneSpear', 'faceDent', 'headChop', 'backhand', 'grenade', 'floorPistol', 'floorKnife',
    'takedownBack', ...FOURS, ...KATANA, 'katanaBash', 'katanaYSplit', ...CLAYMORE, ...FURROW, 'furrowReap', ...DOWNED],
  turned_bailiff: ['pistol', 'knife', 'headRip', 'boneSpear', 'faceDent', 'headChop', 'backhand', 'grenade', 'floorPistol', 'floorKnife',
    'takedownStab', 'takedownBack', 'takedownSlit', ...FOURS, ...KATANA, 'katanaBash', 'katanaYSplit', ...CLAYMORE, ...FURROW, 'furrowReap', ...DOWNED],
  // A cut through the body makes the bomber's cylinder vanish in plain sight: thrusts and head blows only.
  bomber: ['pistol', 'knife', 'boneSpear', 'faceDent', 'headChop', 'backhand', 'floorPistol', 'floorKnife', 'foursFace', 'foursPistol',
    'katanaFace', 'katanaYSplit', 'claymoreReaper', 'furrowRam', 'furrowSwitchback', 'furrowReap', 'furrowLift', 'furrowTriple', 'furrowTwist', ...DOWNED],
  burner: ['pistol', 'knife', 'headRip', 'faceDent', 'headChop', 'backhand', 'floorPistol', 'floorKnife', 'foursFace', 'foursStock', 'foursPistol',
    'katanaBehead', 'katanaSkewer', 'katanaCuts', 'katanaRise', 'katanaSpin', 'katanaFace', 'katanaBash', 'katanaBisect', 'katanaYSplit',
    ...CLAYMORE, ...FURROW, 'furrowReap', ...DOWNED],
  leaper: ['pistol', 'knife', 'headRip', 'boneSpear', 'spearHand', 'faceDent', 'headChop', 'grenade', 'floorPistol', 'floorKnife',
    'takedownStab', 'takedownBack', ...FOURS, ...KATANA, 'katanaYSplit', ...CLAYMORE, ...FURROW, 'furrowReap', ...DOWNED],
  stalker: ['pistol', 'knife', 'headRip', 'boneSpear', 'faceDent', 'headChop', 'backhand', 'grenade', 'takedownBack', ...FOURS,
    ...KATANA, 'katanaBash', 'katanaYSplit', ...CLAYMORE, ...FURROW, 'furrowReap', ...DOWNED],
};

/**
 * Where a creature on its feet carries its head, measured against a trooper's: metres further `ahead` of its own feet and
 * further `up`. The player stands that much further off (nearer, from behind) and the eye goes up or down with it, so the
 * scenes made for a man find the head and neck where they expect them.
 */
export const CREATURE_FIT: Readonly<Partial<Record<EnemyId, { ahead: number; up: number }>>> = {
  husk: { ahead: 0.2, up: -0.12 },
  spitter: { ahead: 0.22, up: -0.22 },
  // His head is 0.1 forward; the rest is his chest.
  butcher: { ahead: 0.2, up: 0.25 },
  bloater: { ahead: 0.1, up: 0.09 },
  howler: { ahead: 0.12, up: -0.02 },
  lurker: { ahead: 0.38, up: 0 },
  turned_bailiff: { ahead: 0.03, up: 0.05 },
  bomber: { ahead: 0.08, up: -0.05 },
  burner: { ahead: 0, up: 0.06 },
  leaper: { ahead: 0.18, up: -0.26 },
  stalker: { ahead: 0.08, up: 0 },
};

/** The man-shaped ones the Gaff's hook reels in to its own scenes (scenes/gaff.ts), in every swarm mode. */
export const HAULED: ReadonlySet<EnemyId> = new Set<EnemyId>([
  'husk', 'trooper', 'gunner', 'brute', 'stalker', 'rocketeer', 'sniper', 'riot', 'leaper', 'bomber', 'burner', 'warden',
  'spitter', 'butcher', 'bloater', 'howler', 'lurker', 'clone_haywire', 'turned_bailiff',
]);

/** Creatures looked for this far from the player, metres (past every reach in index.ts, `LOOK_RANGE`). */
const NEAR = 5;

const STAND_INS = new WeakMap<object, Soldier>();

/** The record a scene reads for this creature, made once per pooled body. */
export function standIn(e: Enemy): Soldier {
  let s = STAND_INS.get(e);
  if (!s) {
    s = new Soldier();
    s.e = e;
    // No gun to drop or knock away: what it holds is part of the body.
    s.weapon = 'none';
    STAND_INS.set(e, s);
  }
  return s;
}

/** An execution is playing on this body, soldier or creature. */
export const executingOn = (e: object): boolean => ((soldierOf(e) ?? STAND_INS.get(e))?.executing ?? null) !== null;

/** Bosses and machines have their own ends; the hound its own system. The rest is `execState`'s to judge. */
const mayBe = (e: Enemy): boolean => e.alive && !e.isBoss && !e.machine && e.id !== 'hound' && e.entrance === 'none';

export class CreatureHost implements ExecHost {
  private readonly near: Soldier[] = [];
  private readonly lists = new Map<EnemyId, readonly ExecScene[]>();

  constructor(private readonly w: AiWorld, private readonly manager: EnemyManager) {}

  get soldiers(): Soldier[] {
    const p = this.w.ctx.player.position;
    this.near.length = 0;
    for (const e of this.manager.alive) if (mayBe(e) && e.position.distanceToSquared(p) < NEAR * NEAR) this.near.push(standIn(e));
    return this.near;
  }

  scenesFor(id: EnemyId, all: readonly ExecScene[]): readonly ExecScene[] {
    let list = this.lists.get(id);
    if (!list) {
      const sump = ACTIVE.def.id.startsWith('sump');
      const own = sump ? CREATURE_SCENES[id] : undefined;
      list = all.filter(s => EVERYWHERE.includes(s.id) || own?.includes(s.id) || (s.haul === true && HAULED.has(id)));
      this.lists.set(id, list);
    }
    return list;
  }

  dropWeapon(): void {}
  killOutright(...a: Parameters<Outpost['killOutright']>): void {
    this.manager.model.kill(a[0], a[1], a[1].region ?? 'chest', null);
  }
  burstPlatesAlong(...a: Parameters<Outpost['burstPlatesAlong']>): number {
    return this.manager.model.burstPlatesAlong(...a);
  }
  burstStabPlates(...a: Parameters<Outpost['burstStabPlates']>): number {
    return this.manager.model.stabArmour(...a);
  }
}
