/**
 * OWNER: the SURVIVAL builder. What the Elites bring after the player leans on something (the plan's section 0). Counted in
 * a round, worn from the next, announced on the radio as the first of them arrives (`host.adapt`), and visible:
 *
 *   fire    coated suits (a fifth burn breaches, not the third) and extinguishers on the Corpsman and one more of each team
 *   flash   shuttered visors: a flash barely dazes them
 *   sniper  bolt-on visor armour over the face: one more heavy round, or a few light ones, before the head
 *
 * Once learnt they are kept for the rest of the run.
 */
import type * as THREE from 'three';
import { HumanoidBone as B } from '../../../characters/rig';
import type { Ctx, DamageInfo } from '../../../core/contracts';
import type { DamageResult, KillEvent } from '../../../core/gameplay';
import { registerImpactPlate } from '../../../gore/surface';
import { ALLY_SOURCE } from '../../../allies/data';
import { resetPlateDeform, type Plate, type PlateSpec } from '../../armor';
import type { Enemy } from '../../Enemy';
import { ROLE_OF } from '../doctrine';
import type { EliteSoldier, EliteTeam } from './module';
import type { EliteAdaptationId } from './plan';
import type { Core } from './survivalCore';
import { hideVisor, visorMesh, wear } from './survivalKit';
import { ADAPT, FOAM, SURVIVAL_ADAPTATIONS } from './survivalPlan';

export interface RoundCount {
  ignitions: number;
  fireKills: number;
  flashed: number;
  hits: number;
  headHits: number;
  headKills: number;
}

const blank = (): RoundCount => ({ ignitions: 0, fireKills: 0, flashed: 0, hits: 0, headHits: 0, headKills: 0 });

/** Which adaptations this round's play has earned. */
export function earned(c: RoundCount): EliteAdaptationId[] {
  const out: EliteAdaptationId[] = [];
  if (c.ignitions >= ADAPT.ignitions || c.fireKills >= ADAPT.fireKills) out.push('fire');
  if (c.flashed >= ADAPT.flashed) out.push('flash');
  if (c.headKills >= ADAPT.headKills || (c.headHits >= ADAPT.headHits && c.headHits >= c.hits * ADAPT.headShare)) out.push('sniper');
  return out;
}

/** Hits and kills that are the player's own. */
const players = (source: string): boolean => !(source in ROLE_OF) && !ALLY_SOURCE.test(source) && !source.startsWith('elite_');

const VISOR_PAINT = { body: 0x141820, rib: 0x222732, edge: 0x3a424e, bolt: 0x8c96a4, stripe: 0xd0180c };

export class Adaptations {
  readonly count: RoundCount = blank();
  /** Earned and waiting for the next round. */
  readonly pending = new Set<EliteAdaptationId>();
  /** In force for whoever arrives from here, but not yet announced. */
  readonly armed = new Set<EliteAdaptationId>();

  constructor(private readonly core: Core, private readonly ignitions: () => number) {}

  init(): void {
    const { events } = this.core.w.ctx;
    events.on('elite:adapt', a => {
      if (!SURVIVAL_ADAPTATIONS.includes(a.what)) return;
      if (a.on) this.armed.add(a.what);
      else this.armed.delete(a.what);
      for (const s of this.core.host.soldiers) this.dress(s);
    });
    events.on('enemy:killed', k => this.anyKill(k));
    // A returned or shot-down flashbang is the player's flash; the Mattock's flash shell says so itself.
    events.on('flashbang:bang', b => { if (b.returned) this.flash(b.position, 12); });
    events.on('weapon:flash', f => this.flash(f.position, f.radius));
  }

  reset(): void {
    Object.assign(this.count, blank());
    this.pending.clear();
    this.armed.clear();
  }

  private anyKill(k: KillEvent): void {
    const source = k.damage.source;
    if (ALLY_SOURCE.test(source)) return;
    if (k.damage.type === 'fire' || source === 'burn' || k.enemy.burning > 0) this.count.fireKills++;
  }

  /** Elites caught inside a flash of the player's. */
  private flash(at: THREE.Vector3, radius: number): void {
    for (const s of this.core.host.soldiers) if (s.e.position.distanceToSquared(at) < radius * radius) this.count.flashed++;
  }

  hit(d: DamageInfo, res: DamageResult): void {
    if (!players(d.source) || (d.type !== 'bullet' && d.type !== 'pellet')) return;
    this.count.hits++;
    if (res.headshot || res.helmet || d.region === 'head') this.count.headHits++;
  }

  killed(k: KillEvent): void {
    if (k.headshot && players(k.damage.source)) this.count.headKills++;
  }

  /** Reads the round's count: what has been earned waits for the next round. */
  tally(): void {
    this.count.ignitions = this.ignitions();
    for (const id of earned(this.count)) if (!this.core.host.adaptations.has(id)) this.pending.add(id);
  }

  /** The next round: what was earned is now carried. */
  roundStart(): void {
    this.tally();
    for (const id of this.pending) this.armed.add(id);
    this.pending.clear();
    Object.assign(this.count, blank());
  }

  /** A man arrives: the first of the round to carry something new says so, and everyone carrying it is dressed. */
  spawned(s: EliteSoldier): void {
    for (const id of this.armed) if (!this.core.host.adaptations.has(id)) this.core.host.adapt(id, true);
    this.dress(s);
  }

  /** The Corpsman and one more of each team carry the canisters. */
  private carries(s: EliteSoldier): boolean {
    const id = s.elite.id;
    if (id === 'elite_warden' || s.elite.survival.medic) return true;
    if (id !== 'elite_trooper' && id !== 'elite_smg' && id !== 'elite_lmg' && id !== 'elite_gunner' && id !== 'elite_sniper' && id !== 'elite_rocketeer') return false;
    const team: EliteTeam | null = s.elite.team;
    // One besides the Corpsman a team.
    return !this.core.host.soldiers.some(m => m !== s && m.elite.team === team && m.elite.id !== 'elite_warden' && !m.elite.survival.medic && m.elite.survival.charges >= 0);
  }

  /** Puts on (or takes off) everything the adaptations in force give this man. */
  dress(s: EliteSoldier): void {
    const e = s.e;
    const st = s.elite.survival;
    const has = this.core.host.adaptations;
    if (!e.char) return;
    const fire = has.has('fire');
    wear(e.char, 'coating', fire);
    if (fire && st.charges < 0 && this.carries(s)) st.charges = FOAM.charges;
    if (!fire) st.charges = -1;
    wear(e.char, 'extinguisher', fire && st.charges >= 0);
    const flash = has.has('flash');
    wear(e.char, 'flashVisor', flash);
    e.flashScale = flash ? ADAPT.shutter : 1;
    this.visor(s, has.has('sniper'));
  }

  /** The bolt-on visor is a real plate: it is shot off like any other. */
  private visor(s: EliteSoldier, on: boolean): void {
    const e = s.e;
    const i = e.plates.findIndex(p => p.spec.over);
    if (!on) {
      if (i >= 0) {
        e.armor = Math.max(0, e.armor - e.plates[i]!.hp);
        e.plates.splice(i, 1);
        this.core.w.ctx.enemies?.attachCorpsePlates?.(e);
      }
      hideVisor(e.char);
      return;
    }
    fitVisor(this.core.w.ctx, e);
  }
}

const SPECS = new Map<number, PlateSpec>();

/**
 * Puts the bolt-on visor plate on his face, as the last of his plates (a co-op guest's copy gets it the same way, so the
 * plate has the same number on every screen). Nothing for a body that has one, or has had it shot off, or has no head.
 */
export function fitVisor(ctx: Ctx, e: Enemy): void {
  if (e.plates.some(p => p.spec.over) || !e.maim.head) return;
  const mesh = visorMesh(ctx, e.char);
  if (!mesh) return;
  resetPlateDeform(mesh);
  const key = Math.round(e.maxHealth);
  let spec = SPECS.get(key);
  if (!spec) {
    SPECS.set(key, spec = {
      regions: ['head'], bone: B.head, hp: ADAPT.visor / e.maxHealth, size: [0.19, 0.14, 0.035], offset: [0, 0.076, 0.147],
      facing: 'front', shape: 'slab', paint: VISOR_PAINT, over: true,
    });
  }
  const plate: Plate = { spec, hp: ADAPT.visor, mesh, worn: false };
  e.plates.push(plate);
  e.armor += plate.hp;
  registerImpactPlate(mesh, e.plates.length - 1);
  ctx.enemies?.attachCorpsePlates?.(e);
}

declare module '../../../core/contracts' {
  interface GameEvents {
    /** The player's flash went off (the Mattock's flash shell). */
    'weapon:flash': { position: THREE.Vector3; radius: number };
  }
}
