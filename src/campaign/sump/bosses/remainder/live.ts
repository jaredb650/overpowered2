import * as THREE from 'three';
import type { Ctx } from '../../../../core/contracts';
import type { KillEvent } from '../../../../core/gameplay';
import type { CampaignHud } from '../../../hud';
import type { SumpSfx } from '../../sfx';
import type { RemainderBossController, RemainderCallbacks } from './controller';

const UP = new THREE.Vector3(0, 1, 0);
const ORIGIN = new THREE.Vector3();
const SKY = new THREE.Vector3(0, 84, 0);
const CORE = new THREE.Vector3(0, 21, 0);

/** Player consequences of the animation marks. No attack follows the player after its warning. */
export class KettleFight {
  private readonly velocity = new THREE.Vector3();
  private readonly ring = new THREE.RingGeometry(0.92, 1, 64);
  private readonly paint = new THREE.MeshBasicMaterial({
    color: 0xff4514, transparent: true, opacity: 0.89, side: THREE.DoubleSide,
    depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
  });
  private readonly warnings: { mesh: THREE.Mesh; radius: number; left: number; damage: number }[] = [];
  private strikeIn = 4;
  private ventIn = 7;
  private biteIn = 0;
  private supplyIn = 22;
  private warningIn = 0;

  constructor(private readonly ctx: Ctx, private readonly sfx: SumpSfx, private readonly ui?: CampaignHud) {}

  private floor(p: THREE.Vector3): THREE.Vector3 {
    const y = this.ctx.world.nav.groundHeight(p.x, p.y, p.z);
    return Number.isFinite(y) ? p.clone().setY(y) : p;
  }

  private warn(p: THREE.Vector3, radius: number, seconds: number, damage = 0): void {
    const mesh = new THREE.Mesh(this.ring, this.paint);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.copy(p);
    mesh.position.y += 0.09;
    mesh.scale.setScalar(radius);
    this.ctx.render.scene.add(mesh);
    this.warnings.push({ mesh, radius, left: seconds, damage });
  }

  private hint(text: string): void {
    if (this.warningIn > 0) return;
    this.ui?.hint(text, 1.45);
    this.warningIn = 1.5;
  }

  private hit(p: THREE.Vector3, damage: number): void {
    const player = this.ctx.player;
    if (!player.alive || player.dashing) return;
    player.takeDamage({ amount: damage, from: p, type: 'crush', source: 'remainder' });
    player.push(this.velocity.subVectors(player.position, p).setY(0).normalize().multiplyScalar(9).setY(5));
  }

  sweep(): void {
    this.hit(ORIGIN, 26);
  }

  private impact(p: THREE.Vector3, radius: number, damage: number): void {
    const { fx, render, player, camera } = this.ctx;
    fx.ring(p, UP, 0xff7435, radius);
    fx.sparks(p, UP, 34, 0xffb04b);
    fx.smoke(p, 0x63291d, radius * 0.6, 1.1);
    render.lights.flash(p, 0xff541a, 78, radius * 2, 0.26);
    const distance = p.distanceTo(player.position);
    camera.addTrauma(Math.max(0, 0.45 - distance / 46));
    if (damage && distance <= radius && Math.abs(player.position.y - p.y) < 2.2) this.hit(p, damage);
  }

  readonly callbacks: RemainderCallbacks = {
    onMove: ({ move, target }) => {
      if (move === 'arm_sweep_low') this.hint('Low sweep  /  Jump or get behind a vat');
      if (target && (move === 'arm_slam' || move === 'arm_rake')) {
        this.warn(this.floor(target), move === 'arm_slam' ? 5 : 4, move === 'arm_slam' ? 1.3 : 0.9);
        this.hint('Dash out of the red circle');
      }
      if (move === 'death_slough') {
        this.ctx.render.post.flash(0xffd57b, 0.6, 0.55);
        this.impact(CORE, 20, 0);
        this.ctx.camera.addTrauma(0.8);
      }
    },
    onArmSlamImpact: (_, p) => { this.sfx.remainderArmSlam(); this.impact(this.floor(p), 5, 34); },
    onArmRakeHit: (_, p) => { this.sfx.remainderArmSlam(); this.impact(this.floor(p), 4, 24); },
    onCorpseFlung: (_, from, p) => {
      this.ctx.fx.tracer(from, p, 'enemy');
      this.ctx.fx.bloodMist(from, 1.3);
      this.warn(this.floor(p), 3.8, 0.85, 21);
    },
    onBomberChokeBlow: (_, p) => this.impact(p, 6, 0),
    onBoreAirstrikeImpact: (_, p) => {
      this.sfx.boreAirstrikeImpact();
      this.ctx.fx.tracer(SKY, p, 'rail');
      this.ctx.render.post.flash(0xffdf99, 0.3, 0.25);
      this.ctx.camera.addTrauma(0.58);
      this.impact(p, 14, 0);
      this.impact(ORIGIN, 12, 28);
    },
  };

  feed(boss: RemainderBossController, kill: KillEvent): void {
    if (boss.getPhase() !== 'receiving' && boss.getPhase() !== 'arrears') return;
    const e = kill.enemy;
    if (kill.gibbed || kill.damage.type === 'fire' || kill.damage.source === 'burn') return;
    boss.registerCorpse({ id: String(e.uid), position: e.position, isBomber: e.id === 'bomber' });
  }

  update(dt: number, boss: RemainderBossController): void {
    const phase = boss.getPhase();
    if (phase === 'dead') { this.removeWarnings(); return; }
    const { player, fx, progression } = this.ctx;
    this.warningIn -= dt;
    this.biteIn -= dt;
    this.supplyIn -= dt;
    if (this.supplyIn <= 0) {
      this.supplyIn = 25;
      const p = player.position.clone().setY(0.35).normalize().multiplyScalar(21).setY(0.35);
      if (!progression.pickups.some(box => box.active && box.kind === 'ammo' && box.position.distanceTo(p) < 12)) {
        progression.placePickup('ammo', p);
      }
    }
    for (let i = this.warnings.length - 1; i >= 0; i--) {
      const w = this.warnings[i]!;
      w.left -= dt;
      w.mesh.scale.setScalar(w.radius * (1 + 0.06 * Math.sin(w.left * 24)));
      if (w.left > 0) continue;
      if (w.damage) {
        this.sfx.remainderArmSlam();
        this.impact(w.mesh.position, w.radius, w.damage);
        this.ctx.fx.flame(w.mesh.position, UP, 3);
      }
      w.mesh.removeFromParent();
      this.warnings.splice(i, 1);
    }
    if (phase === 'receiving') {
      for (const i of [0, 1, 2] as const) {
        const maw = boss.getIntakeView(i);
        if (maw.state !== 'gaping' || player.dashing) continue;
        const delta = this.velocity.subVectors(maw.mawPosition, player.position);
        const dist = delta.length();
        if (dist > 12 || player.position.y > 4 || boss.isShelteredByPot(player.position)) continue;
        if (delta.dot(maw.mawPosition) > 0) continue;
        player.push(delta.setY(0).normalize().multiplyScalar((12 - dist) * dt * 1.9));
        if (dist < 3.6 && this.biteIn <= 0) { this.hit(maw.mawPosition, 16); this.biteIn = 1.3; }
      }
    }
    if (phase === 'open_lid' && boss.isBoreAirstrikeUnlocked()) {
      if (this.strikeIn === 4) this.warn(ORIGIN, 12, 4);
      if (this.strikeIn > 2 && this.strikeIn - dt <= 2) {
        this.hint('Bore strike  /  Get clear of the column');
        fx.tracer(SKY, CORE, 'snipe');
      }
      this.strikeIn -= dt;
      if (this.strikeIn <= 0 && boss.triggerBoreAirstrike().accepted) this.strikeIn = 4;
    } else if (phase !== 'arrears') {
      // The floor spits hot tallow under stationary marksmen. Lock the vent before the eruption.
      this.ventIn -= dt;
      if (this.ventIn <= 0 && player.grounded) {
        this.ventIn = phase === 'receiving' ? 6 : 3.8;
        this.warn(player.position, 4, 1.55, 21);
        this.ctx.render.lights.flash(player.position, 0xff3e15, 38, 7, 1.55);
        this.hint('Pressure vent  /  Move');
      }
    }
  }

  private removeWarnings(): void {
    for (const w of this.warnings) w.mesh.removeFromParent();
    this.warnings.length = 0;
  }

  dispose(): void {
    this.removeWarnings();
    this.ring.dispose();
    this.paint.dispose();
  }
}
