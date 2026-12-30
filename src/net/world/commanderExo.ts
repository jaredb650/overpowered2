/**
 * The Commander's exosuit on every screen (round 10 of Endless Humans, enemies/commander/person.ts). It is no enemy of the usual kind, so
 * nothing else sends it. The host runs him and says ten times a second where he stands and what he is at; each guest moves its own copy of
 * the suit by that, draws his fire itself, and sends its hits to the host, who does the sums. What he does to a guest is the host's
 * doing (`takeDamage` on that player), as with every enemy.
 */
import * as THREE from 'three';
import type { CommanderBoss, CommanderExoState, CommanderHitZoneId } from '../../campaign/outpost/commanderBoss';
import { swapEnemyArchetype } from '../../enemies/outpost/overtime/models';
import { isGuest } from '../../core/coop';
import type { WorldContext, WorldModule } from './context';
import type { Replicas } from './replicas';
import { validVec, type Vec } from './wire';

export type CommanderExoEvent =
  /** Host: him, ten times a second. `pilot`: the man thrown clear of it, by uid, or 0. */
  | { t: 'exo'; s: CommanderExoState; pilot: number }
  /** Host: he is gone: dead, or the run is over. */
  | { t: 'exogone' }
  /** Host: a shell of his comes down at `at` in `in` seconds. `mark`: the red smoke is up that long (the first of a salvo), or 0. */
  | { t: 'exoshell'; at: Vec; in: number; mark: number }
  /** Guest to host: my round found this part of him. */
  | { t: 'exohit'; zone: CommanderHitZoneId; dmg: number; p: Vec; heavy: boolean; blast: boolean };

const SEND_MS = 100;
const HITS_PER_SECOND = 40;
/** The most one hit may say it did: a direct rocket's worth. The suit caps it again. */
const MOST = 400;
const ZONES: readonly CommanderHitZoneId[] = ['shield', 'cockpit', 'reactor', 'torso', 'legs'];
const ATTACKS: ReadonlySet<string> = new Set(['none', 'minigun_burst', 'mortar_strike', 'shield_brace', 'shield_bash', 'walking_barrage', 'danger_close_mortars', 'shockwave_stomp']);

interface Him {
  exo: CommanderBoss | null;
  dead: boolean;
  readonly pilot: number;
  prepare(): void;
}

const numbers = (...n: unknown[]): boolean => n.every(x => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) < 1e6);

/** The host's word on him, or null for anything that is not one. */
export function cleanExo(value: unknown): CommanderExoState | null {
  const s = value as CommanderExoState | null;
  if (!s || typeof s !== 'object' || !validVec(s.p) || !validVec(s.aim)) return null;
  if (!numbers(s.leg, s.torso, s.hp, s.max, s.shield, s.clock, s.stagger, s.recovery, s.heat, s.move, s.strafe) || s.max <= 0) return null;
  if (s.phase !== 1 && s.phase !== 2 && s.phase !== 3) return null;
  if (!ATTACKS.has(s.attack) || !['intact', 'cracked', 'sheared'].includes(s.shieldState) || typeof s.dying !== 'boolean') return null;
  return s;
}

export class CommanderExoNet implements WorldModule {
  private sendAt = 0;
  private told = false;
  private hooked: CommanderBoss | null = null;
  private dressed = 0;
  private pilot = 0;
  private readonly rate = new Map<string, { second: number; n: number }>();

  constructor(private readonly w: WorldContext, private readonly replicas: Pick<Replicas, 'enemy'>) {
    if (w.hosting) w.router.host('exohit', (value, from, now) => this.hitIn(value, from, now));
    else {
      w.router.guest('exo', value => this.stateIn(value.s, value.pilot));
      w.router.guest('exogone', () => {
        // The wreck of the suit stays where it fell until the next one.
        const exo = this.him()?.exo;
        if (exo?.alive) exo.hide();
        this.pilot = 0;
      });
      w.router.guest('exoshell', value => {
        if (validVec(value.at) && numbers(value.in, value.mark) && value.in > 0 && value.in < 20) this.him()?.exo?.shellComing(new THREE.Vector3(...value.at), value.in, Math.min(20, Math.max(0, value.mark)));
      });
    }
  }

  private him(): Him | null {
    return (this.w.manager as unknown as { outpost?: { commander?: { person?: Him } } } | undefined)?.outpost?.commander?.person ?? null;
  }

  update(now: number): void {
    const him = this.him();
    if (!him) return;
    if (!this.w.hosting) {
      if (him.exo && him.exo.stage !== 'hidden') him.exo.update(this.w.ctx.time.dt);
      this.dress();
      return;
    }
    const { exo } = him;
    const here = !!exo && exo.stage !== 'hidden' && !him.dead;
    if (!here) {
      if (this.told && this.w.ready) {
        this.told = false;
        this.w.send({ t: 'exogone' });
      }
      return;
    }
    if (this.hooked !== exo) {
      this.hooked = exo;
      exo.onShell = (at, inSeconds, first) => { if (this.w.ready) this.w.send({ t: 'exoshell', at: at.toArray() as Vec, in: inSeconds, mark: first }); };
    }
    if (!this.w.ready || now < this.sendAt) return;
    this.sendAt = now + SEND_MS;
    this.told = true;
    this.w.send({ t: 'exo', s: exo.snapshot(), pilot: Math.max(0, him.pilot) });
  }

  /** Host: a player has just arrived. */
  catchUp(): void {
    this.sendAt = 0;
  }

  forgetPeer(id: string): void {
    this.rate.delete(id);
  }

  private stateIn(state: unknown, pilot: unknown): void {
    const him = this.him();
    if (!him || !isGuest(this.w.ctx)) return;
    const s = cleanExo(state);
    if (!s) return;
    him.prepare();
    const { exo } = him;
    if (!exo) return;
    // A new run's suit after an old one's wreck.
    if (exo.stage === 'dead' && !s.dying) exo.hide();
    exo.forward ??= hit => {
      if (this.w.ready) this.w.send({ t: 'exohit', zone: hit.zone, dmg: hit.amount, p: hit.point.toArray() as Vec, heavy: hit.heavy, blast: hit.explosive });
    };
    // Already down when this player came: there is nothing to see but the man.
    if (exo.stage !== 'hidden' || !s.dying) exo.mirror(s);
    this.pilot = typeof pilot === 'number' && Number.isInteger(pilot) ? pilot : 0;
  }

  /** Guest: the man on his knees is one of the host's troopers, and wears the Commander's coat. */
  private dress(): void {
    if (this.pilot <= 0 || this.pilot === this.dressed) return;
    const e = this.replicas.enemy(this.pilot);
    if (!e) return;
    const { characters } = this.w.ctx;
    const model = characters.has?.('outpost_commander' as never) ? 'outpost_commander' : 'ot_officer';
    if (swapEnemyArchetype(e as never, this.w.ctx, model as never, { clearPlates: true })) this.dressed = this.pilot;
  }

  private hitIn(value: Extract<CommanderExoEvent, { t: 'exohit' }>, from: string, now: number): void {
    const exo = this.him()?.exo;
    if (!exo?.alive || !this.w.sender(from, now) || this.w.life(from).down) return;
    if (!ZONES.includes(value.zone) || !validVec(value.p) || !numbers(value.dmg) || value.dmg <= 0) return;
    let r = this.rate.get(from);
    if (!r) this.rate.set(from, r = { second: 0, n: 0 });
    const second = Math.floor(now / 1000);
    if (second !== r.second) { r.second = second; r.n = 0; }
    if (++r.n > HITS_PER_SECOND) return;
    exo.hitFrom({ zone: value.zone, amount: Math.min(MOST, value.dmg), point: new THREE.Vector3(...value.p), heavy: value.heavy === true, explosive: value.blast === true });
  }
}

/** For a peer that is behind: which of this module's events may be left out (net/pressure.ts). Another state is a tenth of a second away. */
export const COMMANDER_EXO_WIRE: import('../pressure').WireClasses<CommanderExoEvent> = { exo: 'latest', exogone: 'fact', exoshell: 'fact', exohit: 'fact' };
