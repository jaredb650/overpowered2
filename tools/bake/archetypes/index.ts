import type { ArchetypeDef } from '../../../src/characters/archetypes';
import type { Socket } from '../../../src/characters/format';
import type { Model } from '../model';
import type { Sk } from '../parts/skeleton';
import { bailiff, bailiffHeavy } from './bailiffs';
import { civilian, press } from './civilians';
import { contractor } from './contractor';
import { bomber, drone, husk, juggernaut, leaper, skitter, stalker, titan } from './creatures';
import { brute, burner, gunner, riot, rocketeer, sniper, trooper } from './soldiers';
import { bloater, butcher, hound, spitter } from './sumpCreaturesA';
import { clone_haywire, howler, lurker, turned_bailiff } from './sumpCreaturesB';
import { misprint } from './sumpMisprint';
import { tiamat } from './tiamat';
import { otItem9, otLinked, otMp, otOfficer, otProvostCoat, otProvostTunic, otRook } from './overtime';
import { ELITE_BUILDERS } from './elites';
import { incumbent, retainer } from './blades';
import { bombSuit, deadeyeBody, fieldWarden, heavySniperBody, shotLight, spotterBody, troopLight } from './variants';

export type Builder = (m: Model, sk: Sk, def: ArchetypeDef) => Record<string, Socket>;

export const BUILDERS: Record<string, Builder> = {
  husk, trooper, gunner, brute, stalker, rocketeer, sniper, riot, leaper, bomber, burner, juggernaut, titan, skitter, drone, contractor, bailiff, bailiffHeavy, tiamat, civilian, press,
  // The Sump (Form 7743-R), docs/notes/sump-models.md.
  spitter, hound, butcher, bloater, clone_haywire, howler, lurker, turned_bailiff, misprint,
  outpost_commander: otOfficer,
  // Endless Humans: Overtime custom SDF units.
  ot_officer: otOfficer, ot_item9: otItem9, ot_linked: otLinked, ot_rook: otRook,
  ot_provost_coat: otProvostCoat, ot_provost_tunic: otProvostTunic, ot_mp: otMp,
  // The two swordsmen, docs/notes/duelists.md.
  ot_retainer: retainer, ot_incumbent: incumbent,
  // The shield technician. `creatures.ts` keeps the priest the militia's copy (`militia/warden.bin`) was baked from.
  warden: fieldWarden,
  // The regular troops' light bodies, docs/notes/troop-variants.md.
  trooperLight: troopLight, gunnerLight: shotLight, bombSuit, spotterBody, deadeyeBody, heavySniperBody,
  // The Elite Troops, docs/notes/elite-looks.md.
  ...ELITE_BUILDERS,
};
