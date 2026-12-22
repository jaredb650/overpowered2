import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CG, type Ctx, type WorldObjects } from '../../../core/contracts';
import { groups } from '../../../physics/Physics';
import type { LidBrake, MisprintWinch } from '../../../world/kit/tallowKit';
import { MISPRINT_WINCHES, type MisprintWinchKind } from '../ids';
import type { MisprintBossController } from './misprint/controller';
import type { RemainderBossController, RemainderHitTarget } from './remainder/controller';
import type { RemainderModel } from './remainder/model';
import './targets.css';

interface Target {
  collider: RAPIER.Collider;
  point: THREE.Vector3;
  radius: number;
  group: string;
  seen: boolean;
  hit: (amount: number) => boolean;
  marker?: HTMLDivElement;
}

/** Same Rapier queries as cover and breakable props, including occlusion, falloff and pellet placement. */
export class SumpTargets {
  private readonly targets = new Map<string, Target>();
  private readonly byHandle = new Map<number, Target>();
  private readonly objects: WorldObjects;
  private readonly previousHit: WorldObjects['colliderHitHandler'];
  private readonly previousBlast: WorldObjects['blastHandler'];
  private readonly ndc = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private column?: RAPIER.Collider;

  constructor(private readonly ctx: Ctx, kettle: boolean, private readonly read = (label: string): string => label) {
    this.objects = ctx.world.objects!;
    this.previousHit = this.objects.colliderHitHandler;
    this.previousBlast = this.objects.blastHandler;
    this.objects.colliderHitHandler = this.onHit;
    this.objects.blastHandler = this.onBlast;
    if (kettle) {
      // Keep the central spindle solid. Stop below the crown so the exposed core can be hit from the floor.
      const { R, world } = ctx.physics;
      this.column = world.createCollider(R.ColliderDesc.cylinder(7.8, 3.1)
        .setTranslation(0, 7.8, 0).setCollisionGroups(groups(CG.World, 0xffff)));
    }
  }

  private readonly onHit = (c: RAPIER.Collider, amount: number, source: string): boolean => {
    const target = this.byHandle.get(c.handle);
    if (!target) return this.previousHit?.(c, amount, source) ?? false;
    this.damage(target, amount);
    return true;
  };

  private damage(target: Target, amount: number): void {
    if (!(amount > 0) || !Number.isFinite(amount) || !target.hit(amount)) return;
    this.ctx.render.lights?.flash(target.point, 0xffb34c, 14, 3.5, 0.08);
    if (target.marker) target.marker.classList.add('hit');
  }

  private readonly onBlast = (p: THREE.Vector3, radius: number, amount: number, source: string): void => {
    this.previousBlast?.(p, radius, amount, source);
    if (!(radius > 0)) return;
    // A rocket may touch six links of one rope. Each arm takes the strongest hit just once.
    const hits = new Map<string, { target: Target; falloff: number }>();
    for (const target of this.targets.values()) {
      const dist = Math.max(0, p.distanceTo(target.point) - target.radius);
      const falloff = 1 - dist / radius;
      if (falloff <= (hits.get(target.group)?.falloff ?? 0)) continue;
      if (dist > 0.15 && this.ctx.physics.raycast(p, this.tmp.subVectors(target.point, p).normalize(),
        dist - 0.1, CG.World, c => !this.byHandle.has(c.handle))) continue;
      hits.set(target.group, { target, falloff });
    }
    for (const { target, falloff } of hits.values()) this.damage(target, amount * falloff);
  };

  syncWinches(boss: MisprintBossController, props: Partial<Record<MisprintWinchKind, MisprintWinch>>): void {
    for (const kind of MISPRINT_WINCHES) {
      const prop = props[kind];
      const w = boss.getWinch(kind);
      if (!prop || w.state === 'destroyed') continue;
      this.track(kind, kind, prop.weakspot.getWorldPosition(this.tmp), 0.91,
        amount => boss.damageWinch(kind, amount).applied > 0,
        w.state === 'open' ? kind.toUpperCase() : '', w.hp / w.maxHp);
    }
    this.prune();
  }

  syncKettle(boss: RemainderBossController, model: RemainderModel, brakes: readonly LidBrake[]): void {
    const hud = boss.getHudState();
    for (const t of hud.active ? boss.getWeakspotTargets() : []) {
      let label = '', fraction = 1;
      const p = t.position;
      // The arm simulation estimates reach. Only the animated mesh knows where its knots are this frame.
      if (t.kind === 'brake') brakes[t.brakeIndex!]?.weakspot.getWorldPosition(p);
      else model.socketWorld(t.id, p);
      if (t.kind === 'maw' && t.vulnerable) {
        const maw = boss.getIntakeView(t.intakeIndex!);
        label = 'INTAKE ' + (maw.index + 1);
        fraction = maw.health / maw.maxHealth;
      } else if (t.kind === 'armSegment') {
        if (hud.phase !== 'arrears') continue;
        const arm = hud.arms[t.side!];
        if (t.vulnerable && t.segmentIndex === Math.min(4, arm.activeSegments - 1) && arm.state === 'whole') {
          label = 'CUT';
          fraction = arm.cutHealth / boss.config.armSeverDamageThreshold;
        }
      } else if (t.kind === 'brake' && t.vulnerable) {
        const b = boss.getBrakeView(t.brakeIndex!);
        label = 'BRAKE ' + (b.index + 1);
        fraction = b.health / b.maxHealth;
      } else if (t.kind === 'core' && hud.lid === 'open') {
        label = 'CORE';
        fraction = hud.coreHealth / hud.coreMaxHealth;
      }
      this.track(t.id, t.side ?? t.id, p, Math.max(t.radius, t.kind === 'brake' ? 1 : 0.8),
        amount => t.vulnerable && hitRemainder(boss, t, amount), label, fraction);
    }
    this.prune();
  }

  private track(id: string, group: string, p: THREE.Vector3, radius: number, hit: Target['hit'], label: string, fraction: number): void {
    let t = this.targets.get(id);
    if (!t) {
      const { R, world } = this.ctx.physics;
      const collider = world.createCollider(R.ColliderDesc.ball(radius)
        .setTranslation(p.x, p.y, p.z).setCollisionGroups(groups(CG.World, CG.Projectile | CG.Air)));
      t = { collider, radius, point: p.clone(), seen: true, group, hit };
      this.targets.set(id, t);
      this.byHandle.set(collider.handle, t);
    }
    t.seen = true;
    t.hit = hit;
    if (p.distanceToSquared(t.point) > 0.0001) {
      t.point.copy(p);
      t.collider.setTranslation(p);
    }
    if (typeof document === 'undefined') return;
    if (!label) {
      if (t.marker) t.marker.hidden = true;
      return;
    }
    if (!t.marker) {
      t.marker = document.createElement('div');
      t.marker.className = 'sump-target';
      document.querySelector('.hud')?.append(t.marker);
    }
    const marker = t.marker;
    marker.hidden = false;
    marker.classList.remove('hit');
    const v = this.ndc.copy(p).project(this.ctx.render.camera);
    const behind = v.z > 1;
    if (behind) v.set(-v.x || 1, -v.y, v.z);
    const scale = Math.max(behind ? 0.001 : 1, Math.abs(v.x) / 0.84, Math.abs(v.y) / 0.73);
    const edge = behind || scale > 1;
    marker.classList.toggle('edge', edge);
    marker.style.left = (50 + 50 * v.x / scale) + '%';
    marker.style.top = (50 - 50 * v.y / scale) + '%';
    marker.style.setProperty('--aim', Math.atan2(-v.y, v.x) + 'rad');
    marker.style.setProperty('--hp', Math.max(0, fraction * 100) + '%');
    // The visor may be made to show something else for a moment (the Remainder's signal bleed).
    const shown = this.read(label);
    if (marker.textContent !== shown) marker.textContent = shown;
  }

  private prune(): void {
    for (const [key, t] of this.targets) {
      if (t.seen) { t.seen = false; continue; }
      this.byHandle.delete(t.collider.handle);
      this.ctx.physics.world.removeCollider(t.collider, false);
      t.marker?.remove();
      this.targets.delete(key);
    }
  }

  dispose(): void {
    if (this.objects.colliderHitHandler === this.onHit) this.objects.colliderHitHandler = this.previousHit;
    if (this.objects.blastHandler === this.onBlast) this.objects.blastHandler = this.previousBlast;
    this.prune();
    if (this.column) this.ctx.physics.world.removeCollider(this.column, false);
  }
}

function hitRemainder(boss: RemainderBossController, target: RemainderHitTarget, amount: number): boolean {
  switch (target.kind) {
    case 'maw': return boss.damageIntake(target.intakeIndex!, amount).appliedDamage > 0;
    case 'plate': return boss.damageScabPlate(target.plateIndex!, amount).hit;
    case 'armSegment': return boss.damageArmSegment(target.side!, target.segmentIndex!, amount).appliedDamage > 0;
    case 'brake': return boss.damageLidBrake(target.brakeIndex!, amount).appliedDamage > 0;
    case 'core': return boss.damageCore(amount).appliedDamage > 0;
  }
}
