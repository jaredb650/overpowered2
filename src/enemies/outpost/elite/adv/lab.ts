/**
 * The Lab's Advisor buttons: set the scene for one move and have a man make it, rules or no rules. Endless Humans (or the
 * Sandbox) only: an Advisor's mind lives with the Outpost's.
 */
import * as THREE from 'three';
import type { Ctx } from '../../../../core/contracts';
import type { Enemy } from '../../../Enemy';
import type { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import { soldierOf, type Soldier } from '../../soldier';
import { advisorsOf } from '../advisors';
import { pathWorld } from './moves';
import { findLeap, findVault, newVault } from './path';
import type { MoveKind } from './state';

export type AdvisorTest = MoveKind | 'swagger' | 'team' | 'wipe';

export const ADVISOR_TESTS: readonly { id: AdvisorTest; label: string; tip: string }[] = [
  { id: 'team', label: 'Hunt team (4)', tip: 'A team of four Advisors out of sight, hunting.' },
  { id: 'kick', label: 'Flying kick', tip: 'An Advisor 5 m off winds up and throws the roundhouse. Dash sideways.' },
  { id: 'dive', label: 'Dive-shoot', tip: 'He dives sideways firing both guns, rolls and comes up.' },
  { id: 'vault', label: 'Vault', tip: 'Puts him behind waist cover near you and has him come over it.' },
  { id: 'leap', label: 'Gap leap', tip: 'Puts him above a gap or ledge near you and has him jump it.' },
  { id: 'smoke', label: 'Smoke', tip: 'He drops smoke and comes through it.' },
  { id: 'roll', label: 'Combat roll', tip: 'What he does when you hold your crosshair on him far off.' },
  { id: 'slip', label: 'Slip step', tip: 'The same, close in.' },
  { id: 'patch', label: 'Patch', tip: 'One hurt Advisor and the one with the injector.' },
  { id: 'swagger', label: 'Swagger', tip: 'He strolls in with the carbine on his shoulder until you threaten him.' },
  { id: 'wipe', label: 'Wipe radio', tip: 'The three beats of a whole team dying.' },
];

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

interface Spot {
  at: THREE.Vector3;
}

/** Open floor `range` metres from the player, in view, searched round from where he looks. */
function floorAt(ctx: Ctx, range: number, out: THREE.Vector3, spread = 0): boolean {
  const { player, world, physics } = ctx;
  const facing = Math.atan2(player.forward.x, player.forward.z) + spread;
  for (let i = 0; i < 40; i++) {
    const a = facing + (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * 0.16;
    for (const share of [1, 0.85, 0.7]) {
      _a.set(player.position.x + Math.sin(a) * range * share, player.position.y, player.position.z + Math.cos(a) * range * share);
      const f = world.nav.groundHeight(_a.x, player.position.y + 1, _a.z);
      if (Number.isNaN(f) || Math.abs(f - player.position.y) > 0.4) continue;
      _a.y = f;
      _b.set(_a.x, f + 1.3, _a.z).sub(player.eye);
      const len = _b.length();
      if (physics.raycast(player.eye, _b.divideScalar(len), len - 0.4, 1)) continue;
      out.copy(_a);
      return true;
    }
  }
  return false;
}

/** A place near the player with waist cover (`kind` vault) or a gap (leap) between it and him. */
function findPlace(ctx: Ctx, kind: 'vault' | 'leap'): Spot | null {
  const path = pathWorld(ctx);
  const p = ctx.player.position;
  const nav = ctx.world.nav;
  const vault = newVault();
  const at = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const land = new THREE.Vector3();
  const facing = Math.atan2(ctx.player.forward.x, ctx.player.forward.z);
  for (let r = 3.5; r <= 16; r += 0.5) {
    for (let i = 0; i < 48; i++) {
      const a = facing + (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 24);
      at.set(p.x + Math.sin(a) * r, p.y, p.z + Math.cos(a) * r);
      const heights = kind === 'leap' ? [p.y + 3, p.y + 0.5] : [p.y + 0.5];
      for (const h of heights) {
        const f = nav.groundHeight(at.x, h, at.z);
        if (Number.isNaN(f)) continue;
        at.y = f;
        dir.set(p.x - at.x, 0, p.z - at.z).normalize();
        if (kind === 'vault' ? findVault(path, at, dir, vault) : findLeap(path, at, p, land)) return { at: at.clone() };
      }
    }
  }
  return null;
}

/** Sets the scene and gives the order. Returns what was done, for the console. */
export function runAdvisorTest(ctx: Ctx, test: AdvisorTest): string {
  const outpost = (ctx.enemies as unknown as EnemyManager).outpost as Outpost | null;
  const debug = outpost ? advisorsOf(outpost.elite) : undefined;
  if (!outpost || !debug) return 'Advisors need Endless Humans (or the Sandbox map): the Outpost runs their minds';
  if (test === 'wipe') {
    debug.wipe.start(outpost.w.now, ctx.player.position.x, ctx.player.position.z);
    return 'wipe beats';
  }
  const places: THREE.Vector3[] = [];
  const add = (range: number, spread = 0): boolean => {
    const v = new THREE.Vector3();
    if (!floorAt(ctx, range, v, spread)) return false;
    places.push(v);
    return true;
  };
  if (test === 'team') {
    // Behind him, out of sight where there is somewhere to be.
    for (let i = 0; i < 4; i++) add(18 + i * 2, Math.PI + (i - 1.5) * 0.5);
  } else if (test === 'vault' || test === 'leap') {
    const spot = findPlace(ctx, test);
    if (!spot) return `no ${test === 'vault' ? 'waist cover' : 'gap'} found near you`;
    places.push(spot.at);
  } else if (test === 'patch') {
    add(8, -0.08);
    add(8, 0.12);
  } else add(test === 'kick' ? 5 : test === 'dive' || test === 'smoke' ? 11 : test === 'roll' ? 14 : test === 'slip' ? 8 : 22);
  if (places.length === 0) return 'no open floor in front of you';
  const ids = places.map(() => 'elite_advisor' as const);
  const men = outpost.elite.deploy('advisors', places, ids) as Enemy[];
  const soldiers = men.map(e => soldierOf(e)).filter((s): s is Soldier => !!s);
  for (const e of men) e.yaw = Math.atan2(ctx.player.position.x - e.position.x, ctx.player.position.z - e.position.z);
  const first = soldiers[0];
  if (!first) return 'no room for him';
  if (test === 'team') return `${soldiers.length} Advisors hunting`;
  if (test === 'patch') {
    const other = soldiers[1];
    if (!other) return 'no room for two';
    other.e.health = other.e.maxHealth * 0.4;
    // Close enough to reach.
    _a.subVectors(other.e.position, first.e.position).setY(0).normalize();
    other.e.position.copy(first.e.position).addScaledVector(_a, 0.95);
    other.e.groundSampleAt.set(other.e.position.x, other.e.position.z);
  }
  debug.order(first, test);
  return `${test}: ordered`;
}
