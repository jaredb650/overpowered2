import type { AudioPlayHandle, Ctx, LoopHandle, PlayOptions } from '../core/contracts';
import { mulberry32 } from '../core/math';
import type { ImpactSurface } from '../core/contracts';
import { FINISH, SURFACE_SOUND } from '../weapons/data';
import type { BulletCam } from './bulletCam';
import type { BulletImpact } from './bulletImpact';

type Strike = Pick<BulletImpact, 'material' | 'outcome' | 'exitAge' | 'headshot' | 'severed'>;
const flightPitches = [1, 0.92, 1.06, 0.96, 1.03, 0.89];

/** Each recording contains the whole strike. Keep the next take if the mixer drops a voice. */
class ImpactBank {
  private random?: () => number;
  private remaining: number[] = [];
  private last = -1;
  private pending?: { variant: number; pitch: number };

  constructor(readonly id: 'cam_wound' | 'cam_fracture') {}

  peek() {
    if (this.pending) return this.pending;
    const random = this.random ??= mulberry32(crypto.getRandomValues(new Uint32Array(1))[0]);
    if (!this.remaining.length) this.remaining = [0, 1, 2, 3, 4, 5];
    // Only a fresh bag contains the last take. Skip its slot on the first draw.
    const skip = this.remaining.indexOf(this.last);
    const choices = this.remaining.length - (skip >= 0 ? 1 : 0);
    let index = Math.floor(random() * choices);
    if (skip >= 0 && index >= skip) index++;
    this.pending = { variant: this.remaining[index], pitch: 0.96 + random() * 0.08 };
    return this.pending;
  }

  played(): void {
    this.last = this.pending!.variant;
    this.remaining.splice(this.remaining.indexOf(this.last), 1);
    this.pending = undefined;
  }
}

/** Camera-relative foley. The world can be frozen, and firing can jump straight to the cut.
 * Only start a sound when the replay reaches it so cancelling never leaves a queued hit. */
export class BulletSound {
  private last = Infinity;
  private readonly wound = new ImpactBank('cam_wound');
  private readonly fracture = new ImpactBank('cam_fracture');
  private flight = -1;
  private airPitch = 1;
  private air?: LoopHandle;
  private readonly shots: AudioPlayHandle[] = [];

  constructor(private readonly audio: Ctx['audio']) {}

  private play(id: string, volume: number, pitch: number, edit?: PlayOptions): boolean {
    const handle = this.audio.playTracked?.(id, {
      unaffectedByTime: true, localVariation: true, dry: true, pitchJitter: 0, volume, pitch, ...edit,
    });
    if (!handle) return false;
    this.shots.push(handle);
    return true;
  }

  private fadeShots(): void {
    for (const shot of this.shots) shot.stop(0.018);
    this.shots.length = 0;
  }

  start(): void {
    this.cancel();
    this.last = 0;
    // The approach can be cut short or end on plate. Keep it independent of both bags.
    this.flight = (this.flight + 1) % flightPitches.length;
    this.airPitch = flightPitches[this.flight];
    this.air = this.audio.startLoop?.('speed_wind_loop', {
      unaffectedByTime: true, localVariation: true, volume: 0.13, pitch: 0.62 * this.airPitch, fadeIn: 0.09,
    });
    this.play('bullet_whizz', 0.32, 0.54 * this.airPitch, { duration: 0.48 });
  }

  /** Riding a seeking dart: thin fast air under it the whole way, and each head as it goes. */
  ride(): void {
    this.start();
    this.last = Infinity;
    this.air?.setPitch(1.25, 0.1);
    this.air?.setVolume(0.24, 0.1);
  }

  pop(n: number): void {
    const { variant, pitch } = this.fracture.peek();
    if (this.play('cam_fracture', 1, pitch, { variant })) this.fracture.played();
    this.play('bullet_flyby', 0.3, 1.1 + 0.08 * n, { variant: n % 3 });
  }

  advance(seconds: number, cut: number, contact: number, hit?: Strike, mixedPlate = false,
    wall?: Pick<BulletCam, 'enter' | 'through' | 'burst'>, surface: ImpactSurface = 'concrete', blast = 0): void {
    const prev = this.last;
    if (!(seconds > prev)) return;
    this.last = seconds;
    if (seconds < contact) {
      const left = contact - seconds;
      if (prev < cut && seconds >= cut) {
        this.fadeShots();
        if (left > 0.2) this.play('bullet_flyby', 0.22, 0.65 * this.airPitch, { variant: this.flight % 3 });
      }
      // The low air displacement peaks 70–97 ms into the recording. Leave a breath before impact.
      if (prev < contact - 0.21 && seconds >= contact - 0.21 && left > 0.07) {
        this.play('katana_whoosh_low', 0.29, 0.73 * this.airPitch, { variant: this.flight % 3 });
      }
      if (wall && this.passWall(prev, seconds, wall, surface, blast)) return;
      const rush = Math.min(seconds / cut, 1);
      this.air?.setPitch((0.62 + 0.25 * rush) * this.airPitch, 0.055);
      this.air?.setVolume((0.13 + 0.17 * rush) * Math.min(1, left / 0.32), 0.045);
      return;
    }

    const material = hit?.material ?? 'flesh';
    const outcome = hit?.outcome ?? 'embed';
    if (prev < contact) {
      this.fadeShots();
      this.air?.setVolume(0, 0.018);
      // A pellet fan gets one secondary ring regardless of how many hit the plate.
      if (mixedPlate && material === 'flesh') this.play('impact_metal', 0.47, 1.19, { duration: 0.26 });
      if (material === 'plate') {
        this.play('impact_metal', 0.87, 1.05, { variant: this.flight % 4, duration: 0.46 });
        this.play('veh_hit_light', 0.55, 0.76, { variant: 1, duration: 0.34 });
      } else if (material === 'armoured') {
        this.play('impact_metal', 0.63, 1.05, { duration: 0.18 });
        this.play('armour_through', 0.53, 0.85, { duration: 0.24 });
      }
    }

    // The ring leads the wet attack on a breach, even with a very short path through the body.
    const exit = outcome === 'embed' ? Infinity : contact + Math.max(0, hit?.exitAge ?? 0);
    const tissue = material === 'armoured' ? Math.min(contact + 0.045, (contact + exit) / 2) : contact;
    if (material !== 'plate' && prev < tissue && seconds >= tissue && this.audio.playTracked) {
      const bank = hit?.headshot || hit?.severed ? this.fracture : this.wound;
      const { variant, pitch } = bank.peek();
      if (this.play(bank.id, 1, pitch, { variant })) bank.played();
    }
    if (outcome === 'embed') {
      this.stopAir();
      return;
    }
    if (seconds < exit) return;
    if (prev < exit) {
      if (material === 'plate') {
        this.play('impact_decal_ping', 0.28, 0.81 * this.airPitch, { variant: this.flight % 4 });
      } else if (outcome === 'rebound') {
        // Filtered pink noise, with no tonal ricochet or second wet attack.
        this.play('slide_stop', 0.12, 0.79 * this.airPitch, { duration: 0.14 });
      } else {
        this.play('bullet_flyby', 0.13, 0.71 * this.airPitch, { variant: (this.flight + 1) % 3, offset: 0.06, duration: 0.17 });
      }
    }
    // Let the wind fall away smoothly under the recorded release.
    const u = (seconds - exit) / 0.86;
    if (u >= 1) return this.stopAir();
    const wind = outcome === 'through' ? 0.1 : 0.05;
    this.air?.setVolume(wind * (1 - u) ** 2, 0.024);
    this.air?.setPitch((0.72 - 0.2 * u) * this.airPitch, 0.035);
  }

  /** Into the wall, a held breath, and out of it. True while the round is buried and there is no air to hear. */
  private passWall(prev: number, seconds: number, { enter, through, burst }: Pick<BulletCam, 'enter' | 'through' | 'burst'>, surface: ImpactSurface, blast: number): boolean {
    const f = FINISH[surface as keyof typeof FINISH];
    const id = f ? f.pack === 'wood' ? 'impact_heavy_wood' : SURFACE_SOUND[f.as] : SURFACE_SOUND[surface as keyof typeof SURFACE_SOUND];
    const pitch = (f?.pitch ?? 1) * this.airPitch;
    // A press that jumps to the last cut has gone past both.
    if (prev < enter && seconds >= enter && seconds < through) {
      this.fadeShots();
      this.play(id, 0.66, 0.82 * pitch);
    }
    // The cut shuts the near room out. What is left of its hit would run into the bigger one.
    if (prev < through && seconds >= through && seconds < burst) this.fadeShots();
    if (prev < burst && seconds >= burst && seconds < burst + 0.12) {
      this.play(id, 1, 0.58 * pitch);
      if (surface !== 'glass') this.play('impact_heavy_concrete', 0.62, 0.6 * this.airPitch, { duration: 0.6 });
      if (blast) this.play('auger_impact_concrete', 0.9, 0.82 * this.airPitch);
      if (surface !== 'glass') this.play('concrete_crumble', 0.42, 1.25 * this.airPitch, { duration: 0.55 });
      this.play('bullet_flyby', 0.3, 0.6 * this.airPitch, { variant: (this.flight + 2) % 3 });
    }
    if (seconds < enter || seconds >= burst) return false;
    this.air?.setVolume(0.012, 0.03);
    this.air?.setPitch(0.42 * this.airPitch, 0.05);
    return true;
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
