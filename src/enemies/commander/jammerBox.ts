/**
 * The man with the sonar jammer (owner, 2026-12-27: he "has to carry this box around", hiding from you and working it in the background).
 * He walks it to a back room, sets it down and works it: only then is the sonar jammed. After a while, or when you come near, he packs it
 * up and moves, and leaves a decoy where he was. Run into him and he drops it and shoots. Kill him, or break the box, and it is over for
 * the round.
 */
import * as THREE from 'three';
import { rand } from '../../core/math';
import { pose } from '../outpost/soldier';
import type { Device } from './devices';
import type { Commander } from './index';
import type { Unit } from './units';

/** Seconds he works in one place. */
const STAY: readonly [number, number] = [20, 30];
/** A player this near and he moves on; this near and in sight, and he fights. */
const TOO_NEAR = 16;
export const FIGHT_AT = 11;
/** Seconds on his knees to set it going or to pack it up. */
const HANDS_ON = 1.3;
/** Metres from every player he likes to work at, best first. */
const FAR: readonly number[] = [32, 24, 17];
/** Decoys he leaves behind in a round. */
const DECOYS = 3;

const _a = new THREE.Vector3();

/** 0 on his way, 1 setting it up, 2 working it, 3 packing up, 4 fighting. */
type Step = 0 | 1 | 2 | 3 | 4;

export class JammerBox {
  box: Device | null = null;
  private man: Unit | null = null;
  /** The box is broken: nothing more this round. */
  broken = false;
  private decoys = 0;

  constructor(private readonly c: Commander) {}

  reset(): void {
    this.box = this.man = null;
    this.broken = false;
    this.decoys = 0;
  }

  /** Is the sonar jammed now? */
  get working(): boolean {
    return !!this.box?.live && !!this.man && this.man.s.fighting && this.man.s.e.alive;
  }

  /** He is on the field with it, working or not: the ping finds him either way. */
  get operator(): Unit | null {
    return this.man;
  }

  tick(u: Unit, now: number): void {
    const { c } = this;
    const e = u.s.e;
    this.man = u;
    const step = u.step as Step;
    const seen = e.dist < FIGHT_AT && e.hasLos;
    if (step === 4) {
      // The fight has gone somewhere else: back to work, somewhere else.
      if (e.dist > TOO_NEAR * 1.4 && !e.hasLos && now > u.until) {
        u.step = this.box?.live ? 3 : 0;
        u.placed = false;
        u.until = now + HANDS_ON;
        if (u.step === 0) c.props.fit(e.char, 'jamBox');
      }
      return;
    }
    if (seen || e.health < e.maxHealth * 0.7) {
      // He puts it down where he stands and goes for his gun. It runs where it lies.
      if (step === 0 || step === 1) this.setDown(u);
      this.free(u);
      u.step = 4;
      u.until = now + 5;
      return;
    }
    if (step === 0) {
      if (!u.placed) {
        c.props.fit(e.char, 'jamBox');
        if (!FAR.some(d => c.posts.farRoom(d, _a))) return;
        u.post.copy(_a);
        u.placed = true;
      }
      c.units.goTo(u, 1);
      if (u.arrived) this.hands(u, 1, now);
    } else if (step === 1) {
      if (now < u.until) return;
      this.setDown(u);
      u.step = 2;
      u.until = now + rand(STAY[0], STAY[1]);
    } else if (step === 2) {
      if (now >= u.until || e.dist < TOO_NEAR) this.hands(u, 3, now);
    } else if (now >= u.until) {
      this.pickUp();
      if (this.decoys < DECOYS && c.jammerRounds > 1) {
        this.decoys++;
        c.devices.beacon(e.position);
      }
      c.props.fit(e.char, 'jamBox');
      this.free(u);
      u.step = 0;
      u.placed = u.arrived = false;
    }
  }

  private hands(u: Unit, step: Step, now: number): void {
    u.step = step;
    u.until = now + HANDS_ON;
    u.pose = 'kneelBy';
    u.s.e.thinkAt = 0;
    u.s.e.behaviourUntil = 0;
    this.c.w.ctx.audio.play('gear_rustle', { position: u.s.e.center, volume: 0.8 });
  }

  private free(u: Unit): void {
    if (!u.pose) return;
    u.pose = null;
    pose(u.s.e, 'stand');
    u.s.e.thinkAt = 0;
    u.s.e.behaviourUntil = 0;
  }

  private setDown(u: Unit): void {
    const { c } = this;
    const e = u.s.e;
    c.props.remove(e.char, 'jamBox');
    if (this.broken || this.box?.live) return;
    _a.set(e.position.x + Math.sin(e.yaw) * 0.7, e.position.y, e.position.z + Math.cos(e.yaw) * 0.7);
    if (!c.w.ctx.world.nav.nearest(_a, 1.2, _a)) _a.copy(e.position);
    this.box = c.devices.jammer(_a, e.yaw);
    c.w.ctx.audio.play('metal_clang', { position: _a, volume: 0.5, pitch: 0.8 });
  }

  private pickUp(): void {
    if (this.box?.live) this.c.devices.disarm(this.box);
    this.box = null;
  }

  /** Shot or blown apart. He is a rifleman now. */
  boxLost(d: Device): void {
    if (d !== this.box) return;
    this.box = null;
    this.broken = true;
    const u = this.man;
    this.man = null;
    this.c.noted('jammersBroken');
    this.c.radio('radio.jammer.lost', u?.s ?? null);
    if (u) this.c.units.stand(u);
  }

  /** He is dead, or gone from his job: the box dies with him. */
  left(u: Unit): void {
    if (u !== this.man) return;
    this.man = null;
    this.c.props.remove(u.s.e.char, 'jamBox');
    if (this.box?.live) this.c.devices.disarm(this.box, true);
    this.box = null;
  }
}
