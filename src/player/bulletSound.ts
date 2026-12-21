import type { AudioPlayHandle, Ctx, LoopHandle, PlayOptions } from '../core/contracts';
import type { BulletImpact } from './bulletImpact';

type Strike = Pick<BulletImpact, 'material' | 'outcome' | 'exitAge' | 'headshot' | 'severed'>;

/** Camera-relative foley. The world can be frozen, and firing can jump straight to the cut.
 * Only start a sound when the replay reaches it so cancelling never leaves a queued hit. */
export class BulletSound {
  private last = Infinity;
  private take = -1;
  private air?: LoopHandle;
  private readonly shots: AudioPlayHandle[] = [];

  constructor(private readonly audio: Ctx['audio']) {}

  private play(id: string, volume: number, pitch: number, edit?: PlayOptions): void {
    const handle = this.audio.playTracked?.(id, {
      unaffectedByTime: true, localVariation: true, dry: true, pitchJitter: 0, volume, pitch, ...edit,
    });
    if (handle) this.shots.push(handle);
  }

  private fadeShots(): void {
    for (const shot of this.shots) shot.stop(0.018);
    this.shots.length = 0;
  }

  start(): void {
    this.cancel();
    this.last = 0;
    // Cycle three bright snaps against two double squelches without drawing game randomness.
    this.take = (this.take + 1) % 6;
    this.air = this.audio.startLoop?.('speed_wind_loop', {
      unaffectedByTime: true, localVariation: true, volume: 0.22, pitch: 0.62, fadeIn: 0.09,
    });
    this.play('bullet_whizz', 1.1, 0.64);
  }

  advance(seconds: number, cut: number, contact: number, hit?: Strike, mixedPlate = false): void {
    const prev = this.last;
    if (!(seconds > prev)) return;
    this.last = seconds;
    if (seconds < contact) {
      const left = contact - seconds;
      if (prev < cut && seconds >= cut) {
        this.fadeShots();
        if (left > 0.2) this.play('bullet_flyby', 0.57, 0.73);
      }
      // The low air displacement peaks 70–97 ms into the recording. Leave a breath before impact.
      if (prev < contact - 0.21 && seconds >= contact - 0.21 && left > 0.07) this.play('katana_whoosh_low', 0.84, 0.67);
      const rush = Math.min(seconds / cut, 1);
      this.air?.setPitch(0.62 + 0.54 * rush, 0.055);
      this.air?.setVolume((0.22 + 0.31 * rush) * Math.min(1, left / 0.32), 0.045);
      return;
    }

    const material = hit?.material ?? 'flesh';
    const outcome = hit?.outcome ?? 'embed';
    // A short breach can put both surfaces and the exit on one frame. Leave headroom for the overlap.
    const level = material === 'armoured' ? 0.73 : material === 'flesh' ? 0.86 : 1;
    if (prev < contact) {
      this.fadeShots();
      this.air?.setVolume(0, 0.018);
      this.play('stomp_sub', material === 'plate' ? 0.46 : 0.32 * level, 1.12, { duration: 0.38 });
      // A pellet fan gets one secondary ring regardless of how many hit the plate.
      if (mixedPlate && material === 'flesh') this.play('impact_metal', 0.47, 1.19, { duration: 0.26 });
      if (material !== 'flesh') {
        this.play('impact_metal', 0.87 * level, 1.05, { duration: material === 'plate' ? 0.46 : 0.18 });
        if (material === 'plate') this.play('veh_hit_light', 0.55, 0.76, { variant: 1, duration: 0.34 });
        else this.play('armour_through', 0.72 * level, 0.85, { duration: 0.24 });
      }
    }

    // The ring leads the wet attack on a breach, even with a very short path through the body.
    const exit = outcome === 'embed' ? Infinity : contact + Math.max(0, hit?.exitAge ?? 0);
    const tissue = material === 'armoured' ? Math.min(contact + 0.045, (contact + exit) / 2) : contact;
    if (material !== 'plate' && seconds >= tissue) {
      this.wound(prev - tissue, seconds - tissue, hit);
    }
    if (outcome === 'embed') {
      this.stopAir();
      return;
    }
    if (seconds < exit) return;
    if (prev < exit) {
      if (outcome === 'rebound' && material === 'plate') this.play('ricochet', 0.88, 0.76);
      else if (outcome === 'rebound') {
        this.play('blood_spritz', 0.48 * level, 0.66, { offset: 0.04, duration: 0.27 });
        this.play('bullet_whizz', 0.23 * level, 0.53, { duration: 0.32 });
      } else {
        if (material !== 'plate') this.play('blood_spritz', 0.55 * level, 0.76, { offset: 0.039, duration: 0.34 });
        this.play('bullet_flyby', 0.27 * level, 0.54);
      }
    }
    // A spent round presents its broad side less and less often as it tumbles away.
    const u = (seconds - exit) / 0.86;
    if (u >= 1) return this.stopAir();
    const flutter = Math.sin(Math.PI * u * (8 - 3 * u)) ** 2;
    const wind = material === 'plate' ? 1 : 0.34;
    this.air?.setVolume(wind * (0.1 + 0.38 * flutter) * (1 - u), 0.024);
    this.air?.setPitch(0.85 - 0.48 * u + 0.19 * flutter, 0.035);
  }

  /** One sequence per featured strike. The spent round can leave or stop during any of these beats. */
  private wound(prev: number, age: number, hit?: Strike): void {
    if (prev < 0) {
      // The bank already trims 109 ms. Keep the remaining swell so it peaks just after the first snap.
      this.play('flesh_bullet_impact', 0.51, 0.78, { variant: 4, duration: 0.17 });
      this.play('blood_squish', 1.36, 0.55, { offset: 0.026, duration: 0.37 });
    }
    if (prev < 0.095 && age >= 0.095) {
      this.play('bone_snap', hit?.headshot || hit?.severed ? 1.66 : 1.32, 0.78, { variant: this.take % 3 });
    }
    if (hit?.headshot && prev < 0.17 && age >= 0.17) {
      this.play('exec_skull_puncture', 0.56, 0.61, { variant: 1, duration: 0.32 });
    }
    if (prev < 0.25 && age >= 0.25) {
      this.play('stomp_snap', hit?.severed ? 1.5 : 1.14, 0.5, { variant: 1 });
    }
    // Durations are in source seconds. Both wet takes have a second pull near one replay second.
    if (prev < 0.35 && age >= 0.35) {
      this.play('gib_slosh', 1.31, 0.5, { duration: 0.44 });
    }
    if (prev < 0.59 && age >= 0.59) {
      this.play('wet_squelch', 2.05, 0.52, { variant: this.take % 2 ? 3 : 1, duration: 0.32 });
    }
  }

  private stopAir(): void {
    this.air?.stop(0.032);
    this.air = undefined;
  }

  cancel(): void {
    this.last = Infinity;
    this.stopAir();
    this.fadeShots();
  }
}
