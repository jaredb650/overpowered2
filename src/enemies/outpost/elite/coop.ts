/**
 * OWNER: the CO-OP builder. What a co-op guest must be told of an Elite beyond what already crosses the wire
 * (docs/notes/elite-coop.md), read off the host's men here and put on a guest's copy. net/world/elite.ts carries it;
 * coopPuppet.ts plays the motions.
 *
 * Already crossing without us: every Elite id (so a guest builds the same body, plates and shield), every attack by name
 * with the host's aim, projectiles, smoke clouds, the shield shattering, postures that have a name, radio lines, deaths.
 *
 * Ours: the gear the adaptations hang on a man, the posed motions (roll, extinguisher, drag, screen, mercy shot, warning,
 * kit, tourniquet, the warned man's cringe), reloads, the deserter's verdict, the mercy shot's blood.
 */
import { eliteLook, setEliteAdaptation, type EliteAdaptation } from '../../../characters/elite/kit';
import type { Ctx } from '../../../core/contracts';
import type { Enemy } from '../../Enemy';
import type { Soldier } from '../soldier';
import type { EliteHost, EliteModule, EliteModuleFactory, EliteSoldier } from './module';
import { survivalOf, type SurvivalSystem } from './survival';
import { fitVisor } from './survivalAdapt';
import { wearPack } from './survivalKit';
import { ADAPT } from './survivalPlan';

// ---------------------------------------------------------------------------------------------------------------------------
// Gear
// ---------------------------------------------------------------------------------------------------------------------------

/** Bits of what he wears beyond his unit's own body. */
export const GEAR = { coating: 1, extinguisher: 2, flashVisor: 4, visor: 8, pack: 16 } as const;
const WORN: readonly (readonly [number, Exclude<EliteAdaptation, 'visorArmour'>])[] = [
  [GEAR.coating, 'coating'], [GEAR.extinguisher, 'extinguisher'], [GEAR.flashVisor, 'flashVisor'],
];

/** Host: what this man wears now, as bits. */
export function readGear(s: EliteSoldier): number {
  const e = s.e;
  let bits = 0;
  const look = e.char ? eliteLook(e.char) : null;
  if (look) for (const [bit, kind] of WORN) if (look.on.has(kind)) bits |= bit;
  for (let i = 0; i < e.plates.length; i++) {
    const p = e.plates[i]!;
    if (p.spec.over && p.hp > 0) bits |= GEAR.visor;
  }
  // The Corpsman's own kit is part of his body: only one taken off a dead one is a pack to be told of.
  if (s.elite.survival.medic && s.elite.id !== 'elite_warden') bits |= GEAR.pack;
  return bits;
}

/** Guest: puts the host's word on this copy. Nothing taken away that has been shot off: the snapshot's plate bits say that. */
export function applyGear(ctx: Ctx, e: Enemy, bits: number): void {
  if (!e.eliteBody || !e.char) return;
  for (const [bit, kind] of WORN) setEliteAdaptation(e.char, kind, (bits & bit) !== 0);
  // The shutters: this player's own flash shell dazes him as little as the host's would.
  e.flashScale = (bits & GEAR.flashVisor) !== 0 ? ADAPT.shutter : 1;
  if ((bits & GEAR.visor) !== 0) fitVisor(ctx, e);
  wearPack(ctx, e.char, (bits & GEAR.pack) !== 0);
}

// ---------------------------------------------------------------------------------------------------------------------------
// Poses
// ---------------------------------------------------------------------------------------------------------------------------

/**
 * The motions a guest is told of, by number on the wire. Add at the end only. `none` ends whatever he was in. The names
 * a snapshot's posture carries (crouch, cover, kneel, revive, burning) are not here: they cross already.
 */
export const POSES = ['none', 'roll', 'still', 'spray', 'screen', 'drag', 'treat', 'mercy', 'warn', 'point', 'kit', 'tourniquet', 'cringe'] as const;
export type PoseName = typeof POSES[number];

/** What one man is in now: the motion, seconds into it, and the other man it is about. */
export interface PoseView {
  p: PoseName;
  t: number;
  other: number;
}

export const NO_POSE: Readonly<PoseView> = { p: 'none', t: 0, other: 0 };

/**
 * Host: the survival side's part of what `s` is doing now, into `out`. False when he is in none of our motions (his
 * snapshot posture says it all).
 */
export function readPose(s: Soldier, survival: SurvivalSystem | null, now: number, out: PoseView): boolean {
  const st = s.elite?.survival;
  const e = s.e;
  out.p = 'none';
  out.t = 0;
  out.other = 0;
  if (!st || !e.alive) return false;
  const job = st.job;
  const t = Math.max(0, now - st.jobAt);
  const other = st.other?.e.uid ?? 0;
  const set = (p: PoseName, at = t, who = other): true => {
    out.p = p;
    out.t = at;
    out.other = who;
    return true;
  };
  switch (job) {
    case 'roll': return set('roll');
    case 'still': return set('still');
    // He walks up first (his gait says that); the nozzle is out from his second step.
    case 'spray': return st.phase >= 1 && set('spray');
    case 'screen': return set('screen');
    case 'drag': {
      const r = survival?.rescue.phaseOf(s);
      if (r?.phase === 'drag') return set('drag', Math.max(0, now - r.since), r.casualty.e.uid);
      if (r?.phase === 'treat') return set('treat', Math.max(0, now - r.since), r.casualty.e.uid);
      return false;
    }
    case 'mercy': return set('mercy');
    case 'warn': {
      if (st.phase < 1) return false;
      const rec = st.other ? survival?.discipline.list.get(st.other) : undefined;
      // Struck off the list: he has already turned back, and the arm is pointing him to his post.
      return set(rec && rec.verdict !== 'comply' ? 'warn' : 'point');
    }
    case 'kit': return st.phase >= 1 && set('kit');
    case 'tourniquet': return set('tourniquet');
    default: return false;
  }
}

/**
 * Host: every man in one of our motions, Elites first and then the garrison men they are warning, handed to `take`. The
 * view is reused: copy what you keep.
 */
const _view: PoseView = { p: 'none', t: 0, other: 0 };

export function eachPose(host: EliteHost & { readonly modules: readonly EliteModule[] }, take: (s: Soldier, view: PoseView) => void): void {
  const survival = survivalOf(host.modules);
  const now = host.w.now;
  const list = host.soldiers;
  for (let i = 0; i < list.length; i++) {
    const s = list[i]!;
    if (readPose(s, survival, now, _view)) take(s, _view);
  }
  if (!survival) return;
  for (const rec of survival.discipline.list.values()) {
    // Warned on his knees he cringes (a standing man's hands go up, which his snapshot posture says).
    if (!rec.frozen || !rec.s.surrendered || !rec.s.e.alive) continue;
    _view.p = 'cringe';
    _view.t = 0;
    _view.other = rec.by?.e.uid ?? 0;
    take(rec.s, _view);
  }
}

/** The co-op module itself decides nothing: the host's side of our work is read from outside (net/world/elite.ts). */
export const coop: EliteModuleFactory = () => ({});
