/** The difference between seeing a player and having somewhere worth looking.
 * All points are snapshots. A sound, glimpse or a shout never follows its source. */
import * as THREE from 'three';
import { clamp, damp, wrapAngle } from '../../core/math';
import { FEAR_POSTURES } from '../../characters/animation/postures';
import { personalityOf } from './chatter/personality';
import type { Soldier } from './soldier';

type Cue = 'none' | 'voice' | 'sound' | 'glimpse' | 'rear';

export class Attention {
  readonly point = new THREE.Vector3();
  cue: Cue = 'none';
  until = 0;
  startledAt = -99;
  speakingAt = -99;
  speakingUntil = 0;
  /** The head leads the shoulders. Only the deliberate search turn contributes to sight. */
  yaw = 0;
  pitch = 0;
  tilt = 0;
  brace = 0;
  /** 0..1 how close the player is to a man too frightened to fight: he shrinks from him. Looks only. */
  near = 0;
  scan = 0;
  coverUntil = 0;

  clear(): void {
    this.cue = 'none';
    this.point.set(0, 0, 0);
    this.until = this.speakingUntil = this.coverUntil = 0;
    this.startledAt = this.speakingAt = -99;
    this.yaw = this.pitch = this.tilt = this.brace = this.near = this.scan = 0;
  }

  attend(cue: Exclude<Cue, 'none'>, at: THREE.Vector3, now: number): void {
    if (now < this.until && (cue === 'voice' || this.cue === 'rear' || (cue === 'sound' && this.cue === 'glimpse'))) return;
    this.point.copy(at);
    if (cue === 'sound') this.point.y += 0.8;
    this.cue = cue;
    this.until = now + (cue === 'voice' ? 0.72 : cue === 'glimpse' ? 0.48 : cue === 'rear' ? 1.4 : 0.95);
  }

  /** Called during a hold. A voice is only a glance. Never turn a post, an ambush or covering fire away. */
  turnTo(s: Soldier, now: number): boolean {
    return now < this.until && this.cue !== 'voice' && !s.sees && !s.foe?.alive && !s.silent && !s.squad.directed
      && !s.e.attack && !s.suppressing && !s.blind && !s.throwKind;
  }

  /** Radians relative to the body's authored pose. Small, held looks with quick transitions between them. */
  step(s: Soldier, now: number, dt: number, replica = false): void {
    const e = s.e;
    const active = s.fighting && !s.elite && !s.patient && !s.scramble && !s.injuries.floored && !e.downed
      && e.stagger <= 0 && e.rising <= 0 && e.burning <= 0 && (replica || e.behaviour?.name === 'hold' || e.behaviour?.name === 'move');
    let yaw = 0, pitch = 0, tilt = 0, brace = 0;
    let searching = false;
    if (active) {
      const who = personalityOf(s.voice);
      const nervous = who === 'rookie' || s.state === 'shaken' || s.state === 'panicked';
      const side = s.seat % 2 ? 1 : -1;
      const age = now - this.startledAt;
      const duck = clamp(1 - age / 0.55);
      brace = Math.max(duck * duck, clamp(e.pressure) * 0.7) * (nervous ? 1 : 0.7);
      if (!e.attack && !s.throwKind && !s.blind && !s.foe?.alive) {
        if (s.reloadUntil > now) {
          const phase = 1 - (s.reloadUntil - now) / s.def.reload;
          pitch = Math.sin(clamp(phase * 1.45) * Math.PI) * 0.42;
          yaw = -pitch * 0.38;
        } else if (!replica && !s.sees && now < this.until && (!s.silent || this.cue === 'voice')) {
          searching = this.cue === 'glimpse';
          const dx = this.point.x - e.position.x, dz = this.point.z - e.position.z;
          yaw = clamp(wrapAngle(Math.atan2(dx, dz) - e.yaw), -0.92, 0.92);
          pitch = clamp(Math.atan2(e.position.y + e.def.eyeHeight - this.point.y, Math.hypot(dx, dz)), -0.32, 0.32);
          tilt = this.cue === 'voice' ? 0.09 * side : -0.06 * yaw;
        } else if (!replica && now >= this.speakingUntil && !s.sees && !s.silent && !s.suppressing && !s.squad.directed) {
          // One checks left while his partner checks right. A veteran holds a look longer.
          const t = now / (nervous ? 0.83 : who === 'veteran' ? 1.68 : 1.22) + e.uid * 0.37;
          const beat = Math.floor(t) % 4;
          const wide = now - s.squad.knownAt > 1.3 && s.task === 'hold';
          yaw = side * (beat === 1 ? 1 : beat === 3 ? -0.6 : 0) * (wide ? 0.78 : 0.38);
          pitch = beat === 3 ? -0.09 : 0.02;
          searching = true;
        }
      }
      if (now < this.speakingUntil && !e.attack) {
        const t = now - this.speakingAt;
        const w = clamp((this.speakingUntil - now) * 5);
        pitch += w * (0.11 * Math.sin(Math.min(t * 10, Math.PI)) + 0.035 * Math.sin(t * 14));
        tilt += w * side * (who === 'wiseguy' ? 0.13 : 0.055);
      }
    } else if (s.fate === 'flee' && !s.released && !e.downed) {
      // Broken, he only flinches at each shot near him.
      const duck = clamp(1 - (now - this.startledAt) / 0.55);
      brace = Math.max(duck * duck, clamp(e.pressure) * 0.7);
    }
    this.yaw = damp(this.yaw, yaw, 12, dt);
    this.pitch = damp(this.pitch, pitch, 13, dt);
    this.tilt = damp(this.tilt, tilt, 10, dt);
    this.brace = damp(this.brace, brace, brace > this.brace ? 24 : 6, dt);
    this.near = damp(this.near, FEAR_POSTURES.has(s.posture) ? clamp((8 - e.dist) / 4.5) : 0, 4, dt);
    this.scan = searching ? this.yaw : 0;
  }
}
