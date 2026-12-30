/**
 * The Crucible's snipers and their Spotters (docs/notes/troop-variants.md, "Sniper teams"; owner, 2026-12-27: snipers are always in
 * pairs). The swarm has no soldiers, squads or routes, so this is the small version of outpost/sniperTeam.ts: who is with whom, how the
 * two look and shoot, and a Spotter who keeps to his sniper's shoulder. The bodies, guns and plates are the same.
 *
 * While the Spotter lives the sniper stays with him and his beam is dark until just before the shot. Alone he is the old jump-pack
 * sniper, with his beam up the whole time he aims; and a Spotter alone is a trooper in heavy plate.
 */
import * as THREE from 'three';
import { VARIANT_IDS, type VariantId } from '../characters/variants/looks';
import type { AiWorld } from './aiWorld';
import { gun, sniperShot } from './attacks';
import type { AttackDef, Behaviour } from './brain';
import { ENEMIES } from './data';
import type { Enemy } from './Enemy';
import type { EnemyManager } from './EnemyManager';
import { TEAM } from './outpost/sniperTeam';
import { packIssue, preloadPairs, putTogether, readIssue, variantReady } from './outpost/variants';
import { HEAVY_SNIPER, sheetFor } from './outpost/variants/plan';

export type PairKind = 'deadeye' | 'heavySniper' | 'sniperSpotter';

/** Before the wave's own scaling. The old sniper is 38 damage after 1.9 s. */
export const PAIR_GUNS = {
  deadeye: { damage: 26, windup: 1.2, lock: 0.26, cooldown: [1.5, 2.2] },
  heavySniper: { damage: 56, windup: 2.2, lock: 0.34, cooldown: [3.4, 4.4] },
  sniperSpotter: { shots: 3, gap: 0.22, damage: 6, speed: 70, windup: 0.5, cooldown: [1.8, 2.7] },
} as const;

/** A Spotter near enough to cover this sniper: the same answer on every screen, from what each can see. */
export function spotterNear(e: Enemy, w: AiWorld): boolean {
  const code = VARIANT_IDS.indexOf('sniperSpotter') + 1;
  for (const m of w.enemies.alive as readonly Enemy[]) {
    if (m.variantCode === code && m.alive && !m.downed && m.position.distanceToSquared(e.position) < TEAM.covers * TEAM.covers) return true;
  }
  return false;
}

/** The names stay the type's own: a guest finds an attack by its name. */
const swap = (list: readonly AttackDef[], mine: AttackDef): AttackDef[] => list.map(a => (a.name === mine.name ? mine : a));
const _attacks = new Map<PairKind, AttackDef[]>();
function attacksOf(kind: PairKind): AttackDef[] {
  let out = _attacks.get(kind);
  if (!out) {
    out = kind === 'sniperSpotter'
      ? swap(ENEMIES.trooper.attacks, gun({
        name: 'burst', range: [1.5, 60], ...PAIR_GUNS.sniperSpotter, lead: 0.5, missStill: 0.3, missFast: 4, sound: 'enemy_heavy_rifle', muzzle: 'rifle', moveMul: 0.4,
      }))
      : swap(ENEMIES.sniper.attacks, sniperShot({ name: 'snipe', range: [16, 130], ...PAIR_GUNS[kind], hidden: { until: TEAM.beam, by: spotterNear } }));
    _attacks.set(kind, out);
  }
  return out;
}

const _side = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _to = new THREE.Vector3();

/** Steps beside his sniper; between him and a player who is close. */
export const escort: Behaviour = {
  name: 'escort',
  score(e, w) {
    const his = w.enemies.pairs.chargeOf(e);
    if (!his || e.maim.legs < 2) return 0;
    const moving = Math.hypot(his.velocity.x, his.velocity.z) > 0.6;
    return moving || his.position.distanceTo(e.position) > TEAM.beside + (e.behaviour?.name === 'escort' ? 0.5 : 1.3) ? 1.6 : 1.5;
  },
  enter(e) {
    e.face = 'player';
    e.timerA = 0;
  },
  think(e, w) {
    const his = w.enemies.pairs.chargeOf(e);
    if (!his) return;
    const at = his.position, p = w.player.position;
    const tx = p.x - at.x, tz = p.z - at.z, d = Math.hypot(tx, tz) || 1;
    const far = at.distanceTo(e.position);
    e.pace = far > 4 ? 2 : far > 2.4 ? 1.3 : 1;
    e.face = far > 6 ? 'move' : 'player';
    const nav = w.ctx.world.nav;
    // Still on the way in: they walk the same road, and he does not stop on it with his sniper behind him.
    const ahead = nav.pathDistance(at) - nav.pathDistance(e.position);
    if (his.mode === 'flow') {
      e.mode = 'flow';
      e.face = 'move';
      e.pace = ahead > 1.5 ? 0.7 : ahead < -2 ? 1.6 : 1;
      return;
    }
    for (let i = 0; i < 3; i++) {
      // In front only against somebody who is nearly there: he does not stand in the line of fire.
      const front = d < 17 ? (i === 0 ? 1 : 0.7) : i === 2 ? -1 : 0;
      const across = i === 2 && d >= 17 ? 0 : d < 17 && i === 0 ? 0 : (i === 1 ? -1 : 1) * e.side * (d < 17 ? 0.7 : 1);
      _side.set(at.x + ((tx / d) * front - (tz / d) * across) * TEAM.beside, at.y, at.z + ((tz / d) * front + (tx / d) * across) * TEAM.beside);
      if (!nav.nearest(_side, 1, _to) || Math.abs(_to.y - at.y) > 0.8) continue;
      if (_to.distanceToSquared(e.position) < 0.35 * 0.35) {
        e.mode = 'hold';
        return;
      }
      _side.copy(_to).y += 0.6;
      _eye.copy(e.position).y += 0.6;
      if (Math.abs(_to.y - e.position.y) > 0.8 || !w.director.clearLine(_eye, _side)) continue;
      e.moveTarget.copy(_to);
      e.mode = 'point';
      return;
    }
    // Something between them. The swarm knows one road, to the player and back from him: along it to where his sniper is.
    e.mode = far < 2.2 ? 'hold' : ahead > 0 ? 'flee' : 'flow';
  },
};

const SPOTTER_LEGS: readonly Behaviour[] = [escort, ...ENEMIES.trooper.behaviours];
/** With his Spotter by him he does not leap off and leave him. */
const SNIPER_LEGS: readonly Behaviour[] = ENEMIES.sniper.behaviours.map(b => (b.name === 'relocate' ? { ...b, score: (e: Enemy, w: AiWorld) => (w.enemies.pairs.guarded(e) ? 0 : b.score(e, w)) } : b));

interface Bond { e: Enemy; uid: number }

export class SwarmPairs {
  /** Each to the other, while both live. Bodies are pooled, so a man is his uid as well. */
  private readonly bonds = new WeakMap<Enemy, { own: number; with: Bond }>();

  constructor(private readonly m: EnemyManager) {}

  partnerOf(e: Enemy): Enemy | null {
    const b = this.bonds.get(e);
    return b && b.own === e.uid && b.with.e.uid === b.with.uid && b.with.e.alive && !b.with.e.downed ? b.with.e : null;
  }

  chargeOf(spotter: Enemy): Enemy | null {
    const e = this.partnerOf(spotter);
    return e?.id === 'sniper' ? e : null;
  }

  guarded(sniper: Enemy): boolean {
    return this.partnerOf(sniper) !== null;
  }

  /** A sniper and the trooper who came in behind him are a team from now on. */
  join(sniper: Enemy, spotter: Enemy, roll: () => number = Math.random): void {
    this.bonds.set(sniper, { own: sniper.uid, with: { e: spotter, uid: spotter.uid } });
    this.bonds.set(spotter, { own: spotter.uid, with: { e: sniper, uid: sniper.uid } });
    const look = packIssue({ rank: 'regular', helmet: true, carrier: true });
    this.dress(sniper, roll() < HEAVY_SNIPER ? 'heavySniper' : 'deadeye', look, true);
    this.dress(spotter, 'sniperSpotter', look, true);
    // Whatever he could be dressed in, he guards him.
    sniper.behaviours = SNIPER_LEGS as Behaviour[];
    spotter.behaviours = SPOTTER_LEGS as Behaviour[];
  }

  /** Co-op guest: the host's word on who this copy is. */
  adopt(e: Enemy, code: number, look: number): void {
    const id: VariantId | undefined = VARIANT_IDS[code - 1];
    if ((id === 'deadeye' || id === 'heavySniper' || id === 'sniperSpotter') && (e.variantCode !== code || e.variantLook !== look)) this.dress(e, id, look, false);
  }

  /** His body, gun and plates are the soldiers'; his guns' rules are the swarm's. An ordinary man while the models are not in. */
  private dress(e: Enemy, id: PairKind, look: number, host: boolean): void {
    const { ctx } = this.m.aiWorld;
    if (!variantReady(ctx, id)) return void preloadPairs(ctx);
    if (!putTogether(e, id, readIssue(look), ctx, this.m)) return;
    e.attacks = attacksOf(id);
    if (host) this.m.toughen(e, sheetFor(id)!.health);
  }
}
