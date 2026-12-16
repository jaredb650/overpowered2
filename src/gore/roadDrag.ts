import { Vector3 } from 'three';
import { CG, type CharacterInstance, type Ctx } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { HumanoidBone as H } from '../characters/rig';
import type { Rag } from './rag';
import { WetPairs } from './wetPairs';

const point = new Vector3(), normal = new Vector3(), slip = new Vector3();
const motion = new Vector3(), ground = new Vector3();

/** Read solver contacts only just after a vehicle strike. WetPairs maps
 * shared colliders (e.g. a heel on a shin) back to the original bone.
 * A separate cursor means we never borrow a wet probe or any liquid. */
export class RoadDrag {
  private readonly pairs = new WetPairs();
  private at = -1;
  private left = 0;

  update(char: CharacterInstance, rag: Rag, ctx: Ctx): void {
    const road = char.roadContact, { elapsed: now, dt } = ctx.time;
    if (!road || !Gore6.identity || now > road.until || !(dt > 0) || !rag.active || rag.speed < 0.48 ||
        rag.muscle?.standing || ctx.render?.qualityLevel === 0 || ctx.render?.dynamicResolution?.starved ||
        rag.center.distanceToSquared(ctx.player.eye) > 14 ** 2 ||
        char.rig.bones[H.upperArmL]?.name !== 'upperArmL' || char.rig.bones[H.footR]?.name !== 'footR') return;
    // An airborne arc can look horizontal at its crest. Use the existing
    // gravity-compensated external impulse to skip unloaded steps. Zero
    // also denotes a freshly pushed chain whose impulse is not known yet.
    if (road.bone < 0 && rag.age > 0.08 && rag.thudVector > 0 &&
        rag.thudVector * rag.thudDir.y < rag.mass * dt * 1.5) return;
    const d = road.data;
    if (d[4]! ** 2 + d[5]! ** 2 + d[6]! ** 2 >= 0.99998) return;
    if (now !== this.at) { this.at = now; this.left = 12; }
    if (!this.left) return;
    this.pairs.register(char, rag, rag.uid, now, true);
    const chain = this.pairs.pending[0];
    if (!chain) return;
    let work = 0, bone = -1;
    const areas = chain.areas;
    const budget = Math.min(areas.length, 8, this.left);
    for (let i = 0; i < budget; i++) {
      if (chain.cursor >= areas.length) chain.cursor = 0;
      const area = areas[chain.cursor++]!;
      if (area.bone > H.footR) continue;
      this.left--;
      this.pairs.probe(area, false);
      const press = this.pairs.world;
      if (!press.other || press.normal.y < 0.58 || !(press.other.collisionGroups() >>> 16 & CG.World)) continue;
      // Relative tangential speed at the actual solver point. A tumbling
      // body can roll without rubbing. Its centre can also move in midair.
      const part = rag.partFor(area.bone);
      part.body.velocityAtPoint(press.a, motion);
      const surface = press.other.parent();
      if (surface) {
        surface.velocityAtPoint(press.b, ground);
        motion.sub(ground);
      }
      motion.projectOnPlane(press.normal);
      const speed = motion.length();
      if (speed < 0.55) continue;
      const force = Math.min(1, press.load / Math.max(0.02, dt * part.mass * 6));
      const effort = Math.min(0.62, (speed - 0.45) * Math.min(0.05, dt) * 2.5 * force);
      if (effort <= work) continue;
      work = effort;
      bone = area.bone;
      point.copy(press.a);
      normal.copy(press.normal);
      slip.copy(motion).negate();
    }
    this.pairs.end();
    if (work >= 0.008) road.scrape(bone, char.bones[bone]!, point, normal, slip, work, now);
  }
}
