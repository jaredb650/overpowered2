import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';

/** On the viewmodel clock only. All beats are fractions of one flip. */
export const CLAYMORE_FLIP = { seconds: 0.98, release: 0.21, clean: 0.39, catch: 0.72 } as const;

const spray = new THREE.Vector3();
const dir = new THREE.Vector3();

/** Cross each cue once, even on a long frame. Replacing the clip cancels the remaining cues. */
export function claymoreFlipCues(c: Ctx, was: number, now: number): void {
  const f = CLAYMORE_FLIP;
  if (was < f.release && now >= f.release) {
    c.audio.play('claymore_swing_light', { pitch: 1.2, volume: 0.52, pitchJitter: 0.02 });
  }
  if (was < f.clean && now >= f.clean) {
    const wet = c.viewmodel.weaponBlood?.('greatsword') ?? 0;
    c.viewmodel.clearWeaponBlood?.('greatsword');
    if (wet > 0) {
      const p = c.player;
      dir.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
      spray.copy(p.eye).addScaledVector(p.forward, 0.9).addScaledVector(dir, 0.56);
      spray.y -= 0.1;
      dir.y = -0.75;
      c.fx.bloodHit(spray, dir.addScaledVector(p.forward, 0.38).normalize(), 0.26 + wet * 0.36);
      c.audio.play('blood_drip', { pitch: 1.12, pitchJitter: 0.05 });
    }
  }
  if (was < f.catch && now >= f.catch) c.audio.play('katana_tap', { pitch: 0.72, volume: 0.9 });
}
