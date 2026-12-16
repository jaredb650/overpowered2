import { Vector3 } from 'three';
import { HEAD_REGION, regionOfBone } from '../characters/anatomy/volumeShape';
import type { Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import type { Rag } from './rag';
import { WetPairs, type ContactHost } from './wetPairs';

const point = new Vector3(), normal = new Vector3(), drag = new Vector3();

/** A measured stop is a cheap invitation to inspect the contact patch.
 * Never infer a surface from an impulse alone. Animation motors, a direct
 * shove and a joint snapping to its limit can all mimic a collision. */
export class TissueLandings {
  private readonly pairs = new WetPairs(true);
  private readonly next = new WeakMap<Rag, Float64Array>();
  private at = -1;
  private probes = 0;
  private remaining = 0;

  update(host: ContactHost, rag: Rag, ctx: Ctx, dry: number): void {
    const part = rag.thudPart;
    if (!Gore6.landing || !part || !host.pressTissue || !rag.active || rag.muscle?.standing ||
        !(rag.thudVector > rag.mass * 0.18 * rag.throwScale) || !(part.dv > 1.35 * rag.throwScale) ||
        !DevFlags.underSkin || DevFlags.cavitation <= 0 || DevFlags.insideCap <= 0 ||
        ctx.render?.qualityLevel === 0 || ctx.render?.dynamicResolution?.starved) return;
    const eye = ctx.render?.camera?.position ?? ctx.player?.eye;
    const now = ctx.time.elapsed;
    if (!eye || part.p.distanceToSquared(eye) > 8 ** 2) return;
    let next = this.next.get(rag);
    if (this.at !== now) {
      this.at = now;
      this.probes = 10;
      this.remaining = Math.min(3, DevFlags.insideCap);
    }
    if (!this.remaining || !this.probes) return;
    this.pairs.register(host, rag, rag.uid, now, true);
    const chain = this.pairs.pending[0];
    if (!chain) return;
    let bone = -1, best = 0;
    // A heel and a shin can share a rigid body. Ask the collider which
    // one landed. A nearby heavy part may have stopped via its joint.
    for (const area of chain.areas) {
      const p = rag.partFor(area.bone);
      if ((p !== part && p !== rag.thudPart2) || p.dv < 1.35 * rag.throwScale) continue;
      // Dampen chatter per region. A hand may catch a fall a few frames
      // before the chest or face reaches the floor.
      const region = regionOfBone(area.bone);
      if (region < 0 || (next && now < next[region])) continue;
      if (!this.probes) break;
      this.probes--;
      this.pairs.probe(area, false);
      const hit = this.pairs.world;
      if (!hit.other) continue;
      const along = p.dvDir.dot(hit.normal);
      const speed = Math.min(p.dv * along, hit.load / p.mass) / rag.throwScale;
      if (!(speed > Math.max(best, 1.05))) continue;
      best = speed;
      bone = area.bone;
      point.copy(hit.a);
      normal.copy(hit.normal);
      drag.copy(p.dvDir).addScaledVector(normal, -along);
    }
    this.pairs.end();
    if (bone < 0) return;
    const load = Math.min(1, (best - 0.8) / 5.5) * (1 - 0.55 * dry);
    if (host.pressTissue(bone, point, normal, drag, load)) {
      if (!next) this.next.set(rag, next = new Float64Array(HEAD_REGION + 1));
      next[regionOfBone(bone)] = now + 0.055;
      this.remaining--;
    }
  }
}
