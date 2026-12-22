/**
 * The Bailiffs the Sump takes, each in front of the player and with a real body: two to a snapped cable on the west rail, Miller off
 * the drop stair, two behind the fire, and the last three in the blackout. Nothing else kills them: in combat they go down and get up
 * (`Ally.spared`), so the count the radio says is the count standing.
 *
 * A scene waits a moment for the player to look its way, then plays whether they did or not. The script hears of each death by signal
 * and speaks after it. A scene whose man is missing signals at once, so nothing can wait on it for ever.
 */
import * as THREE from 'three';
import type { Ally } from '../../allies/ally';
import type { AllyType } from '../../allies/data';
import { HumanoidBone as B } from '../../characters/rig';
import type { CharacterInstance, Ctx } from '../../core/contracts';
import { SUMP_DEEP_ANCHORS } from '../../world/map/sumpDeep/plan';
import { LV as WORKS_LV, STAIR_TOWER } from '../../world/map/sumpWorks/plan';
import { watched } from '../keepUp';
import { SUMP_ANCHORS, SUMP_SIGNALS as SIG } from './ids';
import type { SumpSfx } from './sfx';

interface Scene {
  /** Seconds left to wait for the player to look. */
  patience: number;
  age: number;
  spot(): THREE.Vector3;
  /** True once it is over. */
  step(t: number, dt: number): boolean;
}

/** Half the width of what counts as looking at it. */
const LOOKING = Math.cos(THREE.MathUtils.degToRad(40));
const LINKS = 12;
const BEACON = 0x58cfff;
/** The two the cable takes stand here, on the hall's west side, clear of the lanes the boss is slung down. */
const WEST_RAIL = [[-25, 0, 1], [-25.6, 0, 6.5]] as const;
/** What a ragdoll falls at, near enough for a light to keep up with it. */
const GRAVITY = 18;
/** Where Miller waits. The squad's routes do not run down the flights, so not a step further. */
export const STAIR_HEAD = [-54, 0, -34] as const;
const MILLER_HOLDS = 3.1;
const FIRE_HOLDS = 6;
/** Past this the lamp does not reach: a man lost there in the blackout is lost unseen. */
const OUT_OF_THE_DARK = 20;
/** A player this far up the gallery has left them. */
const FIRE_LEFT = 38;
/** Longest they are let run. */
const FIRE_BURNS = 3;

const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();

/** A flash on the side of a body the player sees. One inside or behind him leaves a black shape in a dark room. */
export function lightUp(ctx: Ctx, at: THREE.Vector3, color: number, intensity: number, radius: number, seconds: number): void {
  _s.subVectors(ctx.player.eye, at);
  ctx.render.lights.flash(_s.setLength(Math.min(1.7, 0.5 * _s.length())).add(at), color, intensity, radius, seconds);
}

/** A steel cable lashing across the floor from where it broke, through each man in turn, and dropping. */
class Lash {
  private readonly links = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 6),
    new THREE.MeshStandardMaterial({ color: 0x9aa4ac, metalness: 0.7, roughness: 0.3 }), LINKS);
  private readonly tip = new THREE.Vector3();
  private readonly belly = new THREE.Vector3();

  constructor(private readonly ctx: Ctx, private readonly from: THREE.Vector3, private readonly through: readonly THREE.Vector3[]) {
    this.links.frustumCulled = false;
    this.tip.copy(from).setY(0.5);
    this.belly.copy(this.tip);
    ctx.render.scene.add(this.links);
  }

  /** `k` 0 at the first man, 1 at the last, on past him after that. */
  update(k: number, dt: number): void {
    const { from, through, tip, belly } = this;
    const first = through[0]!, last = through[through.length - 1]!;
    if (k < 1.4) tip.lerpVectors(first, last, k).setY(1.1 + 0.5 * Math.sin(k * 5));
    else tip.y = Math.max(0.06, tip.y - 7 * dt);
    _a.addVectors(from, tip).multiplyScalar(0.5);
    _a.y -= from.y * 0.32;
    belly.lerp(_a, Math.min(1, dt * 9));
    _b.copy(from);
    for (let i = 1; i <= LINKS; i++) {
      const t = i / LINKS, u = 1 - t;
      _a.copy(from).multiplyScalar(u * u).addScaledVector(belly, 2 * u * t).addScaledVector(tip, t * t);
      const len = _a.distanceTo(_b);
      _q.setFromUnitVectors(UP, _s.subVectors(_a, _b).normalize());
      _m.compose(_b.clone().add(_a).multiplyScalar(0.5), _q, _s.set(1, len, 1));
      this.links.setMatrixAt(i - 1, _m);
      _b.copy(_a);
    }
    this.links.instanceMatrix.needsUpdate = true;
    if (k < 1.4) this.ctx.fx.sparks(tip, UP, 5, 0xffc060);
  }

  dispose(): void {
    this.links.removeFromParent();
    this.links.geometry.dispose();
    this.links.material.dispose();
    this.links.dispose();
  }
}

export class Losses {
  private readonly scenes: Scene[] = [];
  /** Men sent somewhere for a scene to come. */
  private readonly posted: Ally[] = [];
  private lash: Lash | null = null;
  private actors: CharacterInstance[] = [];
  private lastMan: Ally | null = null;
  private pulse = 0;
  /** The lamps are out: nobody sees what goes on past their own. */
  private pitch = false;

  constructor(
    private readonly ctx: Ctx,
    private readonly squad: readonly Ally[],
    private readonly signal: (name: string) => void,
    private readonly sfx: SumpSfx,
  ) {}

  /** The lit places a beacon shows: the men the blackout is coming for. */
  private readonly beacons: Ally[] = [];

  update(dt: number): void {
    for (const a of this.squad) a.spared = true;
    if ((this.pulse += dt) > 0.8) {
      this.pulse = 0;
      for (const a of this.beacons) if (this.squad.includes(a)) {
        this.bringClose(a);
        this.ctx.render.lights.flash(a.body.center, BEACON, 16, 5, 0.6);
      }
    }
    for (let i = this.scenes.length - 1; i >= 0; i--) {
      const s = this.scenes[i]!;
      if (s.age < 0) {
        if ((s.patience -= dt) > 0 && !watched(this.ctx, s.spot(), undefined, LOOKING)) continue;
        s.age = 0;
      }
      if (s.step(s.age, dt)) this.scenes.splice(i, 1);
      s.age += dt;
    }
  }

  /** A new section: anyone still standing where a scene wanted him goes back to following. */
  stand(): void {
    for (const a of this.posted) {
      if (!this.squad.includes(a)) continue;
      a.detached = false;
      if (a.order === 'post') this.ctx.allies?.setOrder(a, 'follow');
    }
    this.posted.length = this.beacons.length = 0;
    this.pitch = false;
  }

  clear(): void {
    this.stand();
    this.scenes.length = 0;
    this.lash?.dispose();
    this.lash = null;
    for (const a of this.actors) a.release();
    this.actors.length = 0;
    this.lastMan = null;
  }

  // ---- Who, and where they stand ------------------------------------------------------------------------------

  private man(type: AllyType): Ally | undefined {
    return this.squad.find(a => a.type === type && !this.posted.includes(a)) ?? this.squad.find(a => !this.posted.includes(a));
  }

  /** His own fight from there on: the player's orders pass him by, and he is not brought up with the rest. */
  private post(man: Ally | undefined, x: number, y: number, z: number): void {
    if (!man) return;
    man.order = 'post';
    man.leader = null;
    man.detached = true;
    man.post.set(x, y, z);
    man.postRadius = 1;
    man.thinkAt = 0;
    this.posted.push(man);
  }

  private play(spot: () => THREE.Vector3, patience: number, step: Scene['step']): void {
    this.scenes.push({ patience, age: -1, spot, step });
  }

  private kill(man: Ally, velocity: THREE.Vector3): void {
    this.ctx.fx.bloodJet(man.body.center, _s.copy(velocity).normalize(), 1.1);
    this.ctx.allies!.kill(man, velocity);
  }

  /** Line One: they hold the trench until the player gets there, and do not walk up to the pad to meet them. */
  holdTrench(): void {
    for (const a of this.squad) if (!this.posted.includes(a)) this.post(a, a.post.x, a.post.y, a.post.z);
  }

  // ---- The Misprint's hall: two on the west rail --------------------------------------------------------------

  sendToRail(): void {
    if (this.posted.length) return;
    this.post(this.man('rifleman'), ...WEST_RAIL[0]);
    this.post(this.man('gunner'), ...WEST_RAIL[1]);
  }

  /** The cable of whichever winch broke comes down across them. */
  cable(from: THREE.Vector3, patience: number): void {
    const pair = this.posted.filter(a => this.squad.includes(a)).slice(0, 2);
    this.posted.length = 0;
    if (pair.length < 2) return this.signal(SIG.westRailLost);
    const at = pair.map(a => a.body.position.clone());
    const origin = from.clone();
    this.play(() => at[0]!, patience, (t, dt) => {
      this.lash ??= new Lash(this.ctx, origin, at);
      this.lash.update((t - 0.16) / 0.26, dt);
      if (pair.length && t >= 0.16 + 0.26 * (2 - pair.length)) {
        const man = pair.shift()!;
        const away = man.body.position.clone().sub(origin).setY(0).normalize().multiplyScalar(6.5).setY(2.6);
        this.ctx.audio.play('metal_clang', { position: man.body.center, pitch: 1.4 });
        this.ctx.render.lights.flash(man.body.center, 0xffc070, 120, 12, 0.3);
        this.kill(man, away);
        if (!pair.length) {
          this.sfx.misprintCableSnap();
          this.signal(SIG.westRailLost);
        }
      }
      if (t < 5) return false;
      this.lash.dispose();
      this.lash = null;
      return true;
    });
  }

  // ---- The drop: Miller -----------------------------------------------------------------------------------------

  sendToStair(): void {
    this.post(this.man('rocketeer'), ...STAIR_HEAD);
  }

  stair(): void {
    const { ctx } = this;
    const man = this.posted.find(a => this.squad.includes(a)) ?? this.man('rocketeer');
    if (!man || !ctx.allies) {
      this.signal(SIG.millerCaught);
      return this.signal(SIG.millerLost);
    }
    const T = STAIR_TOWER;
    const at = new THREE.Vector3(-55, 0, T.z0 - 0.45);
    const from = new THREE.Vector3();
    let miller: CharacterInstance | null = null, leaper: CharacterInstance | null = null;
    // Outside the cage, over the drop, just above whoever is watching, who may be falling. At the top the mesh is left open for him.
    const level = () => at.setY(THREE.MathUtils.clamp(ctx.player.position.y + 1.5, WORKS_LV.shaftFloor + 5, T.topY - 1.4));
    this.play(level, 3, (t) => {
      if (!miller || !leaper) {
        level();
        miller = ctx.allies!.body(man.type);
        leaper = ctx.characters.spawn('leaper');
        this.actors.push(miller, leaper);
        ctx.render.scene.add(miller.root, leaper.root);
        // Snatched from where he stands if that is by the rail. Otherwise the two of them come down onto it out of the dark.
        from.copy(man.body.position);
        if (from.distanceTo(at) > 14) from.set(at.x, at.y + 4, at.z - 1.5);
        ctx.allies!.lose(man);
        ctx.audio.play('vox_leaper_shriek', { position: at });
        this.signal(SIG.millerCaught);
      }
      if (t < MILLER_HOLDS) {
        const slip = 0.5 * Math.max(0, t - 2) ** 2;
        const kick = Math.sin(t * 11);
        const pull = Math.min(1, t / 0.45);
        miller.root.position.lerpVectors(from, at, pull * pull);
        miller.root.position.y += 1.1 * Math.sin(Math.PI * pull) - slip;
        miller.root.rotation.set(0, 0, 0.07 * kick);
        const bend = (c: CharacterInstance, bone: number, x: number, z = 0) => c.bones[bone]!.rotation.set(x, 0, z);
        bend(miller, B.upperArmL, -2.75, 0.25);
        bend(miller, B.upperArmR, t > 2 ? -1.2 - kick : -2.75, -0.25);
        bend(miller, B.foreArmL, -0.2);
        bend(miller, B.foreArmR, -0.2);
        bend(miller, B.thighL, -0.4 + 0.6 * kick);
        bend(miller, B.thighR, -0.4 - 0.6 * kick);
        bend(miller, B.shinL, 0.7 - 0.3 * kick);
        bend(miller, B.shinR, 0.7 + 0.3 * kick);
        bend(miller, B.head, 0.35);
        // On his back, arms round him, wrenching.
        leaper.root.position.copy(miller.root.position).add(_a.set(0.05 * kick, 0.25, -0.42));
        leaper.root.rotation.set(0.25, 0, -0.12 * kick);
        bend(leaper, B.upperArmL, -1.5, -0.3);
        bend(leaper, B.upperArmR, -1.5, 0.3);
        bend(leaper, B.foreArmL, -0.9);
        bend(leaper, B.foreArmR, -0.9);
        bend(leaper, B.thighL, -1.5);
        bend(leaper, B.thighR, -1.5);
        bend(leaper, B.shinL, 1.7);
        bend(leaper, B.shinR, 1.7);
        bend(leaper, B.head, 0.4 + 0.3 * kick);
        this.glow(_a.copy(miller.root.position).setY(miller.root.position.y + 1.3), t);
        return false;
      }
      if (this.actors.length) {
        // Physics has them from here, all the way to the floor by the lift.
        this.actors.length = 0;
        ctx.gore.ragdoll(miller, { velocity: new THREE.Vector3(0.4, 0.8, -3) });
        ctx.gore.ragdoll(leaper, { velocity: new THREE.Vector3(-0.5, 1.2, -3.4) });
        ctx.audio.play('vox_dying_human', { position: at });
        this.signal(SIG.millerLost);
      }
      const fall = t - MILLER_HOLDS;
      _a.set(at.x, Math.max(WORKS_LV.shaftFloor + 1, at.y - 0.5 * GRAVITY * fall * fall), at.z - 3 * fall);
      this.glow(_a, t);
      return fall > 2.4;
    });
  }

  /** A light on Miller as he moves, on the watcher's side of him: short flashes, one on the heels of the last. */
  private glowAt = 0;
  private glow(at: THREE.Vector3, t: number): void {
    if (t < this.glowAt && this.glowAt - t < 0.2) return;
    this.glowAt = t + 0.1;
    // From in the cage it is between the mesh and him, and the mesh stays dark. From out in the shaft it is off his front.
    const caged = this.ctx.player.position.z > STAIR_TOWER.z0;
    this.ctx.render.lights.flash(_s.copy(at).add(_b.set(0.7, 0, caged ? 0.35 : -1.5)), 0xc8ecff, caged ? 45 : 170, 14, 0.3);
  }

  // ---- The flare line: two behind the fire ----------------------------------------------------------------------

  /** They bring up the rear, west of the main. */
  sendToRear(): void {
    const z = SUMP_DEEP_ANCHORS[SUMP_ANCHORS.deep.flareFireSpill].at[2];
    this.post(this.man('medic'), -36, 0, z - 1.4);
    this.post(this.squad.filter(a => a.type === 'rifleman').pop(), -38, 0, z + 1.4);
  }

  /** They shoot through the flames at what is on the player's side until the fire has them, then run for it and fall this side of it. */
  fire(at: THREE.Vector3): void {
    const { ctx } = this;
    const pair = this.posted.filter(a => this.squad.includes(a)).slice(0, 2);
    this.posted.length = 0;
    if (!pair.length) return this.signal(SIG.fireLost);
    let shotAt = 0, lit = 0;
    this.play(() => at, 0, (t) => {
      const seen = pair.some(a => watched(ctx, a.body.position, undefined, LOOKING));
      // Nobody who has run on up the line is kept waiting for it.
      const gone = t > 2 && ctx.player.position.distanceTo(at) > FIRE_LEFT;
      if (!lit && (t > 14 || gone || (t > FIRE_HOLDS && seen))) {
        lit = t;
        for (const a of pair) {
          ctx.audio.play('burn_scream', { position: a.body.center });
          // The routes are shut at the flames, so he goes straight at them.
          a.scriptedGoal = a.post.clone().setX(at.x + (a === pair[0] ? 4.5 : 3.2));
          a.body.speedMul = 1.5;
          a.thinkAt = 0;
        }
      }
      if (!lit && t > shotAt) {
        shotAt = t + (Math.random() < 0.25 ? 0.7 : 0.13);
        const a = pair[Math.floor(Math.random() * pair.length)]!;
        if (a.state === 'up') ctx.allies!.shootAt(a, _b.set(at.x + 14, 1.8 + Math.random(), at.z + (Math.random() - 0.5) * 6));
      }
      if (lit) {
        for (const a of pair) {
          a.body.char.setBurn?.(Math.min(1, 1.5 * (t - lit)));
          ctx.fx.flame(_a.copy(a.body.position).setY(a.body.position.y + 0.3 + Math.random()), UP, 1.5);
        }
      }
      if (!lit) return false;
      for (let i = pair.length - 1; i >= 0; i--) {
        const a = pair[i]!;
        if (t - lit < FIRE_BURNS && a.body.position.x < a.scriptedGoal!.x - 0.8) continue;
        this.kill(a, _b.set(2.6, 0.8, 0));
        pair.splice(i, 1);
      }
      if (pair.length) return false;
      this.signal(SIG.fireLost);
      return true;
    });
  }

  // ---- The blackout: the last three -----------------------------------------------------------------------------

  /** Ahead of the player along the rail, close enough for the lamp to find them. */
  sendDownLine(): void {
    const x = Math.max(this.ctx.player.position.x, -34);
    this.post(this.man('rifleman'), x - 6, 0, -35);
    this.post(this.man('shotgunner'), x - 8, 0, -30.5);
    this.post(this.man('gunner'), x - 11, 0, -34);
    this.beacons.push(...this.posted);
  }

  /** A player who ran on down the line has them a room behind. They are lost beside the player, not back there. */
  private bringClose(man: Ally): void {
    const { player, allies } = this.ctx;
    const far = (feet: THREE.Vector3) => feet.distanceTo(player.position) > OUT_OF_THE_DARK;
    if (far(man.body.position) && allies?.bringUp(man, feet => !(this.pitch && far(feet)) && watched(this.ctx, feet))) man.post.copy(man.body.position);
  }

  private take(type: AllyType): Ally | undefined {
    const man = this.posted.find(a => a.type === type && this.squad.includes(a)) ?? this.squad[0];
    for (const list of [this.posted, this.beacons]) if (man && list.includes(man)) list.splice(list.indexOf(man), 1);
    if (man) this.bringClose(man);
    return man;
  }

  /** The first: his beacon goes out, and he goes with it. */
  snuff(): void {
    this.pitch = true;
    const man = this.take('rifleman');
    if (!man) return this.signal(SIG.beaconOneLost);
    this.play(() => man.body.position, 2.5, () => {
      lightUp(this.ctx, man.body.center, 0xff4a30, 150, 9, 0.35);
      this.sfx.lurkerTendrilSnap();
      const away = man.body.position.clone().sub(this.ctx.player.position).setY(0).normalize().multiplyScalar(7).setY(1.6);
      this.kill(man, away);
      this.signal(SIG.beaconOneLost);
      return true;
    });
  }

  /** The second, for the hook to take (`catchBailiff`), which has its own body for him. */
  hooked(): Ally | undefined {
    return this.take('shotgunner');
  }

  /** The third fires at everything until `takeLast`. */
  lastStand(): void {
    const man = this.lastMan = this.take('gunner') ?? null;
    if (!man) return;
    let next = 0, sweep = 0;
    this.play(() => man.body.position, 0, (t, dt) => {
      if (this.lastMan !== man || man.state === 'dead') return true;
      if (man.state !== 'up' || t < next) return false;
      next = t + (Math.random() < 0.12 ? 0.45 : 0.085);
      sweep += 0.5 * dt + 0.35 * (Math.random() - 0.4);
      const { position } = man.body;
      this.ctx.allies!.shootAt(man, _b.set(position.x + 9 * Math.sin(sweep), 1.2 + Math.random(), position.z + 9 * Math.cos(sweep)));
      lightUp(this.ctx, man.body.center, 0xffc070, 55, 10, 0.07);
      return false;
    });
  }

  takeLast(): void {
    const man = this.lastMan;
    this.lastMan = null;
    if (man && this.squad.includes(man)) {
      this.sfx.lurkerTendrilSnap();
      lightUp(this.ctx, man.body.center, 0xff4a30, 150, 9, 0.35);
      this.kill(man, man.body.position.clone().sub(this.ctx.player.position).setY(0).normalize().multiplyScalar(7).setY(2));
    }
    this.signal(SIG.lastBeaconLost);
  }
}
