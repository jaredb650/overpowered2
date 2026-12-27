/**
 * What Surplus sounds like when nobody is shooting. The room the listener stands in picks the air, one working sound near it, and the odd
 * small event: a loose sheet of tin, a shell chime over a door, a drip in the drain, the plane ticking in the sun. Same shape as the
 * Sump's (sumpAmbience.ts), with its own recipes (synth/recipes/desertAir.ts).
 */
import { Vector3 } from 'three';
import type { AudioPlayHandle, AudioSystem } from '../core/contracts';
import { mulberry32 } from '../core/math';
import type { RoomId } from './reverb';
import { Layer } from './sumpAmbience';

type Scene = { room: RoomId; air: 'open' | 'town' | 'hollow' | 'hull'; works: 'cloth' | 'windpump' | 'drain' | null; level: number; details: readonly ('gust' | 'tin' | 'creak' | 'chime' | 'sandfall' | 'drip' | 'hullgroan')[] };

export const desertZones: Record<string, Scene> = {
  'desert-approach': { room: 'ring', air: 'open', works: null, level: 1, details: ['gust', 'creak', 'sandfall'] },
  'desert-wall': { room: 'ring', air: 'open', works: 'cloth', level: 0.9, details: ['tin', 'gust', 'creak'] },
  'desert-warren': { room: 'scrapyard', air: 'town', works: 'cloth', level: 0.8, details: ['chime', 'tin', 'creak', 'gust'] },
  'desert-pumpyard': { room: 'scrapyard', air: 'town', works: 'windpump', level: 0.85, details: ['creak', 'tin', 'gust'] },
  'desert-sewer': { room: 'transit', air: 'hollow', works: 'drain', level: 0.8, details: ['drip', 'sandfall'] },
  'desert-terraces': { room: 'ring', air: 'town', works: 'cloth', level: 0.85, details: ['chime', 'gust', 'creak'] },
  'desert-cave': { room: 'foundry', air: 'hollow', works: null, level: 0.95, details: ['drip', 'sandfall', 'creak'] },
  'desert-forecourt': { room: 'ring', air: 'open', works: 'cloth', level: 0.8, details: ['hullgroan', 'gust', 'tin'] },
  'desert-plane': { room: 'transit', air: 'hull', works: null, level: 0.85, details: ['hullgroan', 'sandfall', 'tin'] },
  'desert-surplus': { room: 'ring', air: 'open', works: null, level: 0.9, details: ['gust', 'sandfall'] },
};

export class DesertAmbience {
  private readonly air = new Layer('dune_');
  private readonly works = new Layer('dune_');
  private readonly random = mulberry32(0x5a17);
  private current?: Scene;
  private detail?: AudioPlayHandle;
  private next = 0;
  private index = 0;
  private side = 1;

  reset(seconds: number): void {
    this.air.stop(seconds);
    this.works.stop(seconds);
    this.detail?.stop(seconds);
    this.detail = undefined;
    this.current = undefined;
    this.next = 0;
  }

  update(audio: AudioSystem, _story: unknown, zone: string | null, feet: Vector3, now: number, talking = false): RoomId {
    const scene = desertZones[zone ?? ''] ?? this.current ?? desertZones['desert-surplus']!;
    if (scene !== this.current) {
      this.current = scene;
      this.index = 0;
      this.next = Math.max(this.next, now + 2 + this.random() * 2);
    }
    const level = scene.level * (talking ? 0.65 : 1);
    this.air.mix(audio, scene.air, level, 1, 1.6);
    this.works.mix(audio, scene.works, level, 1, 1.6);
    if (!talking && now >= this.next) {
      const sound = scene.details[this.index]!;
      this.index = (this.index + 1 + Math.floor(this.random() * (scene.details.length - 1))) % scene.details.length;
      this.next = now + 7 + this.random() * 9;
      this.side *= -1;
      // Fixed in the world once it starts: walking past leaves it behind.
      const at = new Vector3(feet.x + this.side * (7 + this.random() * 8), feet.y + (sound === 'drip' ? 3.5 : 1.8), feet.z + this.random() * 18 - 9);
      this.detail = audio.playTracked?.('dune_' + sound, { position: at, volume: scene.level, localVariation: true }) ?? undefined;
    }
    return scene.room;
  }
}
