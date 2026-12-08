/**
 * OWNER: the SURVIVAL builder. The Lab's "survival tests": one button a behaviour, so each can be seen on demand. Needs a map
 * with the Outpost's rules (Endless Humans), not the Test Range.
 */
import * as THREE from 'three';
import { HumanoidBone as B } from '../../../characters/rig';
import { CG, type Ctx } from '../../../core/contracts';
import type { Enemy } from '../../Enemy';
import type { EnemyManager } from '../../EnemyManager';
import { soldierOf, type Soldier } from '../soldier';
import type { EliteSoldier } from './module';
import type { EliteAdaptationId, EliteId } from './plan';
import { survivalOf } from './survival';

export type SurvivalTest =
  | 'casualties' | 'burn' | 'doom' | 'foam' | 'deserter' | 'coated' | 'shutters' | 'visor';

export const SURVIVAL_TESTS: readonly { id: SurvivalTest; label: string; tip: string }[] = [
  { id: 'casualties', label: 'Casualties', tip: 'A Phalanx at the crosshair with two men down: one savable, one bleeding out too fast to save.' },
  { id: 'burn', label: 'Burn him', tip: 'Sets the Elite nearest the crosshair alight (one burn). Press again after he is back up.' },
  { id: 'doom', label: 'Burn past saving', tip: 'The Elite nearest the crosshair burns past saving: he screams, and one of his own ends it.' },
  { id: 'foam', label: 'Extinguisher', tip: 'Turns the fire adaptation on and sets one Elite near the crosshair alight for a mate to foam.' },
  { id: 'deserter', label: 'Deserters', tip: 'Two garrison men and an Elite well down your view: one runs, one gives up. Close with him and he finishes with you first.' },
  { id: 'coated', label: 'Coated suits', tip: 'Fire adaptation on or off: coated suits and extinguishers.' },
  { id: 'shutters', label: 'Shutters', tip: 'Flash adaptation on or off: shuttered visors.' },
  { id: 'visor', label: 'Visor armour', tip: 'Headshot adaptation on or off: bolt-on visor plates.' },
];

const _at = new THREE.Vector3();
const _p = new THREE.Vector3();
/** The deserter test stands its Elite this far off: nearer than 12 m he is fighting you, not disciplining anyone. */
const FAR = 20;
const ADAPT: Partial<Record<SurvivalTest, EliteAdaptationId>> = { coated: 'fire', shutters: 'flash', visor: 'sniper' };

/** Where the player is looking, on the floor, at least 4 m off. */
function aim(ctx: Ctx, out: THREE.Vector3): THREE.Vector3 {
  const { player, physics, world } = ctx;
  const hit = physics.raycast(player.eye, player.forward, 60, CG.World);
  if (hit) out.copy(hit.point).addScaledVector(hit.normal, 0.5);
  else out.set(player.forward.x, 0, player.forward.z).setLength(14).add(player.position);
  const g = world.nav.groundHeight(out.x, out.y + 1.5, out.z);
  if (!Number.isNaN(g)) out.y = g;
  return out;
}

/** Floors a man as his wounds would, with `seconds` on his bleed clock. */
export function fell(manager: EnemyManager, s: Soldier, seconds: number): void {
  const o = manager.outpost!;
  (o.wounds as unknown as { floor(s: Soldier, b: Soldier['injuries']): void }).floor(s, s.injuries);
  manager.model.drop(s.e, 0.7, B.chest);
  s.injuries.bleedsOutAt = o.w.now + seconds;
}

function nearestElite(manager: EnemyManager, at: THREE.Vector3, pick: (s: EliteSoldier) => boolean = () => true): EliteSoldier | null {
  let best: EliteSoldier | null = null;
  let bestD = Infinity;
  for (const s of manager.outpost?.elite.soldiers ?? []) {
    const d = s.e.position.distanceToSquared(at);
    if (d < bestD && s.fighting && pick(s)) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

function bring(manager: EnemyManager, ids: readonly EliteId[], at: THREE.Vector3, facing: THREE.Vector3): Enemy[] {
  const right = new THREE.Vector3(-(facing.z), 0, facing.x).normalize();
  const places = ids.map((_, i) => at.clone().addScaledVector(right, (i % 3 - 1) * 2).addScaledVector(facing, Math.floor(i / 3) * 2.2));
  return manager.outpost!.elite.deploy('phalanx', places, ids);
}

/** Runs one test. Returns a line for the log (and for probes). */
export function runSurvivalTest(ctx: Ctx, id: SurvivalTest): string {
  const manager = ctx.enemies as unknown as EnemyManager;
  const o = manager.outpost;
  if (!o) return 'Needs a map with the Outpost rules (Endless Humans).';
  const survival = survivalOf(o.elite.modules);
  if (!survival) return 'No survival module.';
  const adapt = ADAPT[id];
  if (adapt) {
    const on = !o.elite.adaptations.has(adapt);
    o.elite.adapt(adapt, on);
    return `${adapt} ${on ? 'on' : 'off'}`;
  }
  aim(ctx, _at);
  const facing = _p.subVectors(_at, ctx.player.position).setY(0).normalize().clone();
  if (id === 'casualties') {
    const men = bring(manager, ['elite_riot', 'elite_warden', 'elite_trooper', 'elite_trooper', 'elite_smg', 'elite_lmg'], _at, facing);
    const savable = soldierOf(men[2]!);
    const lost = soldierOf(men[3]!);
    if (savable) fell(manager, savable, 30);
    // A throat wound: three seconds, and nobody can be there in time.
    if (lost) fell(manager, lost, 2.5);
    return `squad of ${men.length}, one savable and one hopeless`;
  }
  if (id === 'deserter') {
    const player = ctx.player.position;
    if (_at.distanceTo(player) < FAR) {
      _at.copy(player).addScaledVector(facing, FAR);
      ctx.world.nav.nearest(_at, 8, _at);
    }
    const away = (s: EliteSoldier): boolean => s.e.position.distanceTo(player) > FAR - 4;
    let elite = nearestElite(manager, _at, away);
    if (!elite) {
      bring(manager, ['elite_trooper', 'elite_smg'], _at, facing);
      elite = nearestElite(manager, _at, away) ?? nearestElite(manager, _at);
    }
    if (!elite) return 'No Elite.';
    const base = elite.e.position;
    const right = new THREE.Vector3(-(facing.z), 0, facing.x).normalize();
    const squad = o.muster(2, base);
    const out: Soldier[] = [];
    for (const side of [-1, 1]) {
      const at = base.clone().addScaledVector(right, side * 4);
      const g = ctx.world.nav.groundHeight(at.x, at.y + 1.5, at.z);
      if (!Number.isNaN(g)) at.y = g;
      const e = o.enlistInto(squad, 'trooper', at);
      const s = e ? soldierOf(e) : undefined;
      if (s) out.push(s);
    }
    if (out[0]) o.collapse(out[0], 'flee');
    if (out[1]) o.collapse(out[1], 'surrender');
    return `${out.length} deserters`;
  }
  let target = nearestElite(manager, _at);
  if (!target) {
    bring(manager, ['elite_trooper', 'elite_warden', 'elite_smg'], _at, facing);
    target = nearestElite(manager, _at);
  }
  if (!target) return 'No Elite.';
  if (id === 'burn') {
    survival.fire.light(target, 5);
    return `${target.e.id} alight (coating ${Math.round(target.elite.survival.thermalIntegrity)})`;
  }
  if (id === 'doom') {
    survival.fire.doomNow(target);
    return `${target.e.id} past saving`;
  }
  // Extinguisher: the adaptation on, then a man who is not carrying one catches.
  o.elite.adapt('fire', true);
  const burning = nearestElite(manager, _at, s => s.elite.survival.charges < 0) ?? target;
  survival.fire.light(burning, 5);
  return `${burning.e.id} alight; carriers: ${o.elite.soldiers.filter(s => s.elite.survival.charges > 0).length}`;
}
