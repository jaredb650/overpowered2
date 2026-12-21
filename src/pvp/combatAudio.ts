import { Vector3 } from 'three';
import type { AudioSystem } from '../core/contracts';
import { WEAPONS, type SoundLayer } from '../weapons/data';
import { isMelee, MELEE } from '../weapons/melee/data';
import type { RemotePvpPlayer, RemotePlayerManager } from './hitboxes';
import { PVP_PLAYER_FLAG as F, type PvpMeleeAttack } from './types';

type Audio = Pick<AudioSystem, 'play' | 'has'>;
const special: Partial<Record<keyof typeof WEAPONS, SoundLayer>> = {
  buzzsaw: { id: 'trommel_shot' },
  kiln: { id: 'flame_ignite' },
  autoclave: { id: 'launcher_thump', pitch: 0.72 },
};
const swings: Record<PvpMeleeAttack, string> = {
  light: 'katana_swing_light_air', heavy: 'katana_swing_heavy_air', lunge: 'katana_stab_air', kick: 'kick_swing',
};
const AIR = F.airborne | F.jet | F.wallrunL | F.wallrunR;

class LastPose {
  at = new Vector3();
  flags = 0;
  variant = 0;
  foot = 0;
  quiet = 0;
  time = -Infinity;
}

/** The renderer owns shot cadence and swing starts. Never run another firing timer from the held firing bit. */
export class CombatAudio {
  private readonly poses = new WeakMap<RemotePvpPlayer, LastPose>();
  private readonly hand = new Vector3();
  private readonly reportedSnapshot = new WeakMap<RemotePvpPlayer, number>();
  private readonly nextReport = new WeakMap<RemotePvpPlayer, number>();

  shot(audio: Audio, p: RemotePvpPlayer, at: Vector3, nowMs: number): void {
    const id = p.weaponId;
    if (!id || !p.visible || nowMs - p.lastSeenMs > 250 || WEAPONS[id].mode === 'melee' || p.motion.action === 'kick' || p.flags & (F.blocking | F.reloading)) return;
    // A frozen firing pose can outlive a fast gun's interval. Do not replay it while the next packet is missing.
    if (this.reportedSnapshot.get(p) === p.lastSeenMs) return;
    this.reportedSnapshot.set(p, p.lastSeenMs);
    const prev = this.poses.get(p);
    if (prev && prev.at.distanceToSquared(p.position) > 16) return;
    const layer = WEAPONS[id].sounds[0] ?? special[id];
    if (!layer || !audio.has(layer.id)) return;
    // Stream ticks share one long report. Never leave a loop behind on disconnect.
    if (id === 'kiln' || id === 'autoclave') {
      if (nowMs < (this.nextReport.get(p) ?? -Infinity)) return;
      this.nextReport.set(p, nowMs + 400);
    }
    audio.play(layer.id, { position: at, volume: 0.76 * (layer.volume ?? 1), pitch: layer.pitch, pitchJitter: layer.pitchJitter });
  }

  update(audio: Audio, manager: RemotePlayerManager, eye: Vector3, dt: number): void {
    const now = manager.serverTimeMs;
    let budget = 8;
    for (const p of manager.players.values()) {
      if (!p.visible || now - p.lastSeenMs > 250 || eye.distanceToSquared(p.position) > 30 * 30) {
        this.poses.delete(p);
        continue;
      }
      let prev = this.poses.get(p);
      if (!prev) this.poses.set(p, prev = new LastPose());
      const { flags, motion, position, weaponId } = p;
      const foot = Math.floor(motion.phase / Math.PI);
      const travel = Math.hypot(position.x - prev.at.x, position.z - prev.at.z);
      prev.quiet -= dt;
      // Seed silently on first sight, a respawn, a hitch or a discontinuity in the interpolated track.
      if (budget > 0 && now - prev.time <= 250 && now >= prev.time && prev.at.distanceToSquared(position) <= 16 &&
          travel <= 0.45 + dt * 32) {
        const raised = flags & ~prev.flags;
        const action = motion.action;
        let cue: string | undefined;
        if (action && motion.variant !== prev.variant) {
          cue = swings[action];
          if (action !== 'kick' && weaponId && weaponId !== 'sword' && isMelee(weaponId)) {
            const def = MELEE[weaponId];
            cue = (action === 'heavy' ? def.heavy?.sound : undefined) ?? def.chain[0].sound;
          }
        } else if (raised & F.blocking) cue = 'katana_guard_raise';
        else if (raised & F.reloading && weaponId && WEAPONS[weaponId].mode !== 'melee') {
          cue = WEAPONS[weaponId].reloadFoley[0]?.[1] ?? 'reload_mag_out';
        }
        if (cue && audio.has(cue)) {
          this.hand.copy(position).y += 1.2;
          audio.play(cue, { position: this.hand, volume: 1.1 });
          budget--;
        }
        const landed = !!(prev.flags & AIR) && !(flags & AIR);
        const step = !(flags & (AIR | F.slide)) && foot !== prev.foot && travel > dt * 0.6 && prev.quiet <= 0;
        if (budget && (landed || step)) {
          audio.play(landed ? 'player_land' : 'player_footstep', {
            position, volume: landed ? 1.45 : flags & F.crouch ? 0.85 : 1.85,
          });
          prev.quiet = 0.14;
          budget--;
        }
      }
      prev.at.copy(position);
      prev.time = now;
      prev.flags = flags;
      prev.variant = motion.variant;
      prev.foot = foot;
    }
  }
}
