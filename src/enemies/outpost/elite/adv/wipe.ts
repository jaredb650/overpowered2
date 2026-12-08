/**
 * A whole Advisor team dead is the biggest thing that can happen on their side (the plan's section 5). Three beats: the HUD
 * says it, the garrison loses heart and one of them says so, and an Elite answers over the radio with the recorded
 * `advisorTeamWiped` line (Advisors have no such line: it is the others who speak of them).
 */
import type { EliteHost } from '../module';
import type { Soldier } from '../../soldier';

/** What every screen is told (a co-op guest's too: net/world/elite.ts). */
export const WIPE_BANNER = ['ADVISOR TEAM ELIMINATED', 'EVERY TRANSPONDER IS DARK', '#ff2a2a'] as const;

export const WIPE = {
  banner: 0.35,
  garrison: 1.1,
  /** The Elite's answer comes after the garrison man has had his say, or by this long after the wipe. */
  rally: 3.4,
  /** Morale the garrison loses: near the last man, and everywhere else. */
  near: 16,
  far: 8,
  radius: 25,
} as const;

export class Wipe {
  /** When it happened; -1 when nothing is playing. */
  at = -1;
  private stage = 0;
  private rallyAt = 0;
  private x = 0;
  private z = 0;

  constructor(private readonly host: EliteHost) {}

  reset(): void {
    this.at = -1;
    this.stage = 0;
  }

  start(now: number, x: number, z: number): void {
    this.at = now;
    this.stage = 0;
    this.x = x;
    this.z = z;
  }

  update(now: number): void {
    if (this.at < 0) return;
    const t = now - this.at;
    const o = this.host.outpost;
    const w = this.host.w;
    if (this.stage === 0 && t >= WIPE.banner) {
      this.stage = 1;
      w.ctx.hud.banner?.(...WIPE_BANNER);
    } else if (this.stage === 1 && t >= WIPE.garrison) {
      this.stage = 2;
      let speaker: Soldier | null = null;
      let best = Infinity;
      const p = w.player.position;
      for (const s of o.soldiers) {
        if (!s.fighting || s.elite) continue;
        const near = Math.hypot(s.e.position.x - this.x, s.e.position.z - this.z) < WIPE.radius;
        o.scare(s, near ? WIPE.near : WIPE.far);
        const d = s.e.position.distanceToSquared(p);
        if (d < best) {
          best = d;
          speaker = s;
        }
      }
      const end = speaker ? o.comms.say('fear', speaker, null, { force: true }) : -1;
      this.rallyAt = Math.min(this.at + WIPE.rally, end > now ? end + 0.25 : now + 0.2);
    } else if (this.stage === 2 && now >= this.rallyAt) {
      this.stage = 3;
      this.host.say(null, 'advisorTeamWiped', true);
      this.at = -1;
    }
  }
}
