/** Shared by co-op and Arbitration. The Bailiff faces +Z in model space and yaw zero looks down -Z. */
import * as THREE from 'three';
import type { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import type { CharacterInstance } from '../core/contracts';
import { isLow, type Pose } from './pose';
import type { RemoteMotion } from './remoteMotion';

export const PLAYER_BODY = 'bailiff';

export function playerSkin(base: THREE.Material, color: THREE.Color, teamLights = false): THREE.Material {
  const tint = base.clone();
  tint.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    shader.uniforms.uCoopTint = { value: color };
    const lights = teamLights ? 'sAlb = mix(sAlb, uCoopTint, smoothstep(0.0, 0.25, sEmis));' : '';
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uCoopTint;')
      .replace('diffuseColor.rgb = sAlb;', `sAlb = mix(sAlb, sAlb * uCoopTint * 2.0 + uCoopTint * 0.035, 0.65);
      ${lights}
      diffuseColor.rgb = sAlb;`);
  };
  tint.customProgramCacheKey = () => base.customProgramCacheKey() + (teamLights ? ':team' : ':coop');
  return tint;
}

export function animatePlayer(c: CharacterInstance, motion: RemoteMotion | undefined, p: Pose, dt: number, down: boolean, draw = 0): void {
  const speed = Math.hypot(p.velocity[0], p.velocity[2]);
  const cos = Math.cos(c.root.rotation.y), sin = Math.sin(c.root.rotation.y);
  const anim = c.anim as HumanoidAnimator;
  anim.setPosture(down ? 'downed' : p.move === 'revive' ? 'revive' : p.move === 'slide' || isLow(p.move) || p.move === 'mantle' ? 'crouch'
    : p.move === 'wallrun' ? 'leanLeft' : p.move === 'wallrunR' ? 'leanRight' : 'stand');
  anim.setLocomotion({ speed, moveX: speed > 0.1 ? (p.velocity[0] * cos - p.velocity[2] * sin) / speed : 0,
    moveZ: speed > 0.1 ? (p.velocity[0] * sin + p.velocity[2] * cos) / speed : 0,
    aimYaw: 0, aimPitch: down ? 0 : p.pitch, grounded: !['airborne', 'wallrun', 'wallrunR', 'mantle', 'jet', 'hang', 'peek', 'pipe'].includes(p.move) });
  // Always start the procedural overlay from a freshly evaluated gait, including on a reduced animation tick rate.
  anim.update(dt, 0);
  motion?.update(p, dt, down, draw);
  c.root.updateMatrixWorld(true);
}
