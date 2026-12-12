import { Vector3 } from 'three';
import { CG, type RayHit } from '../../core/contracts';
import { DevFlags } from '../../core/devflags';
import { HumanoidBone as B } from '../../characters/rig';
import type { AiWorld } from '../aiWorld';
import { finishAttack } from '../brain';
import type { Enemy } from '../Enemy';
import { floorUnder, playerBlocked } from '../outpost/executions/place';
import { reward } from '../outpost/executions/reward';
import { JuggernautScene, type Kind } from './scene';

/** A foot, a fracture and a script can all affect locomotion. Only real leg cuts count here. */
export function crawlingJuggernaut(e: Enemy): boolean {
  if (e.id !== 'juggernaut' || !e.isBoss || !e.alive || e.scriptedNpc || e.nonHostile || e.damageFilter ||
      e.carried || e.pinned || e.airborne || e.downed || e.physical || e.rising > 0 || e.entrance !== 'none' ||
      e.frozen > 0 || e.burning > 0 || e.attackPhase === 'windup' || e.attackPhase === 'active' ||
      e.maim.legs !== 0 || !e.maim.arms || e.behaviour?.name !== 'crawl' || !e.char.anim.crawling) return false;
  const gone = e.char.severed;
  return !gone.has('head') && (gone.has('legL') || gone.has('shinL')) && (gone.has('legR') || gone.has('shinR'));
}

const ray: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0, surface: 'concrete', collider: null };
const dir = new Vector3(), contact = new Vector3(), spot = new Vector3();
const color = '#ffb14a';

/** Juggernauts are swarm bosses, never Outpost Soldiers. Share the F binding in either contract. */
export class JuggernautExecutions {
  private run: JuggernautScene | null = null;
  private focus: Enemy | null = null;
  private unprompt?: () => void;
  private enabled = false;
  constructor(private readonly w: AiWorld) {}

  get victim(): Enemy | undefined { return this.run?.e; }

  init(): void {
    if (this.enabled || !this.w.ctx.weapons) return;
    this.enabled = true;
    const { ctx } = this.w;
    const regular = ctx.weapons.meleeHold;
    ctx.weapons.meleeHold = {
      offer: () => !!regular?.offer() || !!this.find(),
      press: () => regular?.press?.(),
      locked: () => !!this.run || !!regular?.locked?.(),
      begin: () => regular?.offer() ? regular.begin() : this.begin(),
    };
    ctx.render.beforeDraw?.add(() => this.run?.draw());
    const stop = () => this.reset();
    ctx.events.on('execution:abort', stop);
    ctx.events.on('player:died', stop);
    ctx.events.on('shop:open', stop);
    ctx.events.on('defense:open', stop);
    ctx.events.on('game:state', ({ to }) => { if (to === 'menu' || to === 'gameover') stop(); });
  }

  private find(): Enemy | null {
    const { ctx, enemies } = this.w;
    const p = ctx.player;
    if (this.run || !DevFlags.executions || ctx.coop?.world || ctx.pvp?.active || !ctx.viewmodel?.execHands ||
        !p.alive || p.parked || p.state !== 'ground' || ctx.weapons.grenadeCooking) return null;
    let best = 0.57, target: Enemy | null = null;
    for (const e of enemies.alive) {
      if (!crawlingJuggernaut(e) || enemies.outpost?.commander.person.body === e ||
          Math.abs(e.position.y - p.position.y) > 0.55 || e.position.distanceToSquared(p.position) > 3.25 ** 2) continue;
      for (const bone of [B.head, B.chest]) {
        e.char.bones[bone]!.getWorldPosition(contact);
        dir.subVectors(contact, p.eye);
        const d = dir.length();
        const dot = dir.normalize().dot(p.forward);
        if (d > 3.25 || dot <= best || ctx.physics.raycastInto(p.eye, dir, d - 0.1, CG.World, ray)) continue;
        if (e === target) { best = dot; continue; }
        if (!this.room(e)) continue;
        best = dot;
        target = e;
      }
    }
    return target;
  }

  private angle(e: Enemy): number {
    const d = dir.subVectors(this.w.ctx.player.position, e.position);
    return Math.atan2(d.x, d.z) - e.yaw;
  }

  private kind(e: Enemy): Kind {
    return Math.cos(this.angle(e)) > 0.55 ? 'backBreaker' : 'deadWeight';
  }

  /** Check the approach and the landing on the same side as the actual shot. */
  private room(e: Enemy): boolean {
    const { physics, player } = this.w.ctx;
    const front = this.kind(e) === 'backBreaker';
    const side = Math.sign(Math.sin(this.angle(e))) || 1;
    const x = front ? -0.05 : side * 0.94, z = front ? 2.1 : 2.31;
    const c = Math.cos(e.yaw), s = Math.sin(e.yaw);
    const local = (dx: number, dz: number) => new Vector3(
      e.position.x + dx * c + dz * s, e.position.y, e.position.z - dx * s + dz * c,
    );
    const clear = (a: Vector3, b: Vector3) => {
      const steps = Math.ceil(a.distanceTo(b) / 0.32);
      for (let i = 1; i <= steps; i++) {
        spot.lerpVectors(a, b, i / steps);
        spot.y = floorUnder(physics, spot.x, e.position.y, spot.z);
        if (!Number.isFinite(spot.y) || Math.abs(spot.y - e.position.y) > 0.25 || playerBlocked(physics, spot)) return false;
      }
      return true;
    };
    const grip = front ? local(0.07, 0.94) : local(side * 0.42, 1.08);
    const onBody = front ? local(-0.05, 0.38) : local(side * 0.26, 1.65);
    return clear(player.position, grip) && clear(grip, onBody) && clear(onBody, local(x, z))
      && (front || clear(e.position, local(0, 1.23)));
  }

  private begin(): boolean {
    const e = this.find();
    if (!e) return false;
    const { ctx } = this.w;
    if (this.focus !== e) ctx.render.warmViewOccluder?.(e.char.root);
    const run = new JuggernautScene(this.w, e, this.kind(e), Math.sign(Math.sin(this.angle(e))) || 1);
    this.prompt(null);
    if (e.attack) finishAttack(e, this.w, true);
    this.run = run;
    e.scriptedNpc = e.carried = e.pinned = true;
    e.damageFilter = () => false;
    e.velocity.setScalar(0);
    e.push.setScalar(0);
    e.reel.setScalar(0);
    ctx.player.park(ctx.player.position);
    ctx.weapons.setHolstered(true);
    ctx.viewmodel.execHands!.own(true);
    ctx.events.emit('execution:start', { enemy: e, kind: run.kind });
    return true;
  }

  private prompt(e: Enemy | null): void {
    if (this.focus === e) return;
    this.unprompt?.();
    this.focus = e;
    const { hud, input, render } = this.w.ctx;
    // The first view-depth pass otherwise links the skinned programs
    // during the lunge, just as the hands rise into frame.
    if (e) render.warmViewOccluder?.(e.char.root);
    this.unprompt = e ? hud.follow(e.center, `[${input.labelFor('melee')}] Execute Juggernaut`, color) : undefined;
  }

  update(): void {
    if (!this.enabled) return;
    const { ctx, enemies } = this.w;
    const run = this.run;
    if (!run) {
      this.prompt(enemies.outpost?.executions.focused ? null : this.find());
      return;
    }
    const { e, kind } = run;
    const p = ctx.player;
    if (!p.parked || !p.alive || run.moved() || (!run.killed && !e.alive)) return this.reset();
    run.step(ctx.time.playerDt);
    if (!run.killed && run.t >= run.killAt) {
      run.killed = true;
      const lock = ctx.time.scaleLock;
      ctx.time.scaleLock = true;
      try {
        const hit = run.fatal();
        enemies.model.kill(e, hit, hit.region!, null);
        const r = reward(p.health, p.maxHealth, p.armor);
        if (r.health) p.heal(r.health);
        p.addArmor(r.armour);
        ctx.hud.feed(`EXECUTED  +${r.health} HEALTH  +${r.armour} ARMOUR`, color);
        ctx.events.emit('execution:kill', { enemy: e, kind, ...r });
      } finally {
        ctx.time.scaleLock = lock;
      }
    }
    if (this.run === run && run.t >= run.end) this.finish(false);
  }

  reset(): void {
    this.prompt(null);
    if (this.run) this.finish(true);
  }

  private finish(aborted: boolean): void {
    const { ctx } = this.w;
    const run = this.run!;
    this.run = null;
    const { e, kind } = run;
    run.dispose();
    if (e.alive) {
      e.pinned = e.carried = e.scriptedNpc = false;
      e.damageFilter = null;
      e.thinkAt = 0;
      e.char.anim.blendFrom?.(0.2);
    }
    ctx.viewmodel.clearExecLeg?.();
    ctx.viewmodel.execHands!.own(false);
    ctx.render.setViewOccluder?.(null);
    ctx.weapons.setHolstered(false);
    if (ctx.player.parked) ctx.player.unpark(aborted ? 0 : 0.5);
    ctx.events.emit('execution:end', { enemy: e, kind, aborted });
  }
}
