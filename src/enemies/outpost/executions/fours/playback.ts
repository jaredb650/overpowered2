import { Bone, Euler, Group, MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { HumanoidBone as H } from '../../../../characters/rig';
import type { Ctx, DamageInfo } from '../../../../core/contracts';
import { wrapAngle } from '../../../../core/math';
import type { ExecHands } from '../../../../weapons/viewmodels/execution';
import type { SceneApi } from '../scene';
import { poseActor, type Take } from './actor';
import type { Clip } from './clip';
import { clips } from './scenes';

const up = new Vector3(0, 1, 0);
const ease = MathUtils.smoothstep;

interface Layer {
  local: Group;
  view: Group;
  sample: ReturnType<Clip['build']>;
  appearance: string;
}

// Keep rigs for the lifetime of the player's hands. Only the active pair is attached
// to the renderer. A different set of attachments replaces a gun's previous copy.
const layers = new WeakMap<ExecHands, Map<string, Layer>>();
function layerFor(ctx: Ctx, take: Take, energy: boolean) {
  const hands = ctx.viewmodel.execHands!;
  let cache = layers.get(hands);
  if (!cache) layers.set(hands, cache = new Map());
  const gun = take === 'stock' || take === 'pistol' || take === 'furrow' ? hands.equipped?.() ?? undefined : undefined;
  const mods = ctx.weapons.fitted;
  const key = gun ? take + '/' + gun.id : take + (energy ? '/energy' : '');
  const appearance = (gun || take === 'furrow') && mods ? Array.from(mods).sort().join(' ') : '';
  let layer = cache.get(key);
  if (!layer || layer.appearance !== appearance) {
    const local = new Group(), view = new Group();
    local.matrixAutoUpdate = false;
    const sample = clips[take].build(hands.kit, local, view, { gun, mods, energy });
    layer = { local, view, sample, appearance };
    cache.set(key, layer);
  }
  return layer;
}

/** The review and gameplay use the same actor, camera and prop tracks. Solve IK in
 * a local skeleton so camera and limb targets are invariant under map position/yaw.
 * The live skeleton retains its own skin, armour, existing wounds and missing limbs. */
export class FoursPlayback {
  private readonly layer: Layer;
  private readonly camera = new PerspectiveCamera(66, 16 / 9, .015, 32);
  private readonly angles = new Euler(0, 0, 0, 'YXZ');
  private readonly frame = new Quaternion();
  private readonly eye = new Vector3();
  private readonly origin = new Vector3();
  private readonly sourceHips: Vector3;
  private readonly source: Quaternion[];
  private readonly bones: Bone[];
  private readonly pose: ReturnType<typeof poseActor>;
  private readonly clip: Clip;
  private readonly draw: number;
  readonly yaw: number;

  constructor(private readonly api: SceneApi, private readonly take: Take, spotYaw: number, private readonly energy: boolean) {
    const { ctx, char } = api;
    this.clip = clips[take];
    this.draw = this.clip.duration - .15;
    this.yaw = spotYaw - Math.atan2(this.clip.exit.x, this.clip.exit.z);
    this.frame.setFromAxisAngle(up, this.yaw);
    this.sourceHips = char.bones[H.hips].position.clone();
    this.source = char.bones.map(b => b.quaternion.clone());
    this.bones = char.bones.map(b => {
      const bone = new Bone();
      bone.position.copy(b.position);
      return bone;
    });
    char.rig.bones.forEach(({parent}, i) => { if (parent >= 0) this.bones[parent].add(this.bones[i]); });
    this.pose = poseActor(this.bones);
    this.layer = layerFor(ctx, take, energy);
    this.layer.view.visible = this.layer.local.visible = false;
    ctx.render.viewScene.add(this.layer.view, this.layer.local);
    ctx.viewmodel.execHands!.solve();
  }

  /** Called after carrying the player's capsule, before cues and the eventual ragdoll handoff. */
  step(t: number, blend: number, yaw0: number, pitch0: number, alive: boolean) {
    const { char, ctx, enemy } = this.api;
    const { local, view, sample } = this.layer;
    const { camera } = this;
    const marks = this.pose(this.take, t, this.clip.impact);
    if (alive) {
      this.origin.copy(enemy.position);
      char.root.position.copy(this.origin);
      char.root.rotation.set(0, enemy.yaw, 0);
      const mix = ease(t, 0, .18);
      char.bones[H.hips].position.lerpVectors(this.sourceHips, this.bones[H.hips].position, mix);
      for (let i = 0; i <= H.footR; i++) {
        char.bones[i].quaternion.slerpQuaternions(this.source[i], this.bones[i].quaternion, mix);
      }
      char.root.updateMatrixWorld(true);
    }
    sample({ t, camera, ...marks });
    // Move the leg from clip space to the view pass. Arms already live in camera space.
    local.matrix.copy(camera.matrixWorldInverse);
    local.matrixWorldNeedsUpdate = true;
    local.visible = view.visible = t >= .075 && t < this.draw;
    view.position.y = -.65 * (1 - ease(t, .075, .225) + ease(t, this.draw - .13, this.draw));
    const p = ctx.player;
    const weight = blend * (1 - ease(t, this.draw, this.clip.duration));
    this.eye.copy(camera.position).applyQuaternion(this.frame).add(this.origin);
    p.eye.lerp(this.eye, weight);
    this.angles.setFromQuaternion(camera.quaternion, 'YXZ');
    p.yaw = yaw0 + wrapAngle(this.yaw + this.angles.y - yaw0) * blend;
    p.pitch = MathUtils.lerp(pitch0, this.angles.x, blend);
    const cp = Math.cos(p.pitch);
    p.forward.set(-Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp);
  }

  beforeDraw(t: number) {
    const { render } = this.api.ctx;
    const weight = ease(t, 0, .2) * (1 - ease(t, this.draw, this.clip.duration));
    render.camera.rotateZ(this.angles.z * weight);
    render.camera.updateMatrixWorld(true);
  }

  // Re-read the struck point on the moving bone at withdrawal and at handoff.
  locate(d: DamageInfo) {
    const { take } = this;
    const head = d.region === 'head';
    d.bone = head ? H.head : H.chest;
    if (head) d.point.set(0, .113, .018);
    else if (take === 'ribs') d.point.set(.18, .013, 0);
    else d.point.set(0, .12, -.217);
    this.api.char.bones[d.bone].localToWorld(d.point);
  }

  impact(d: DamageInfo) {
    const { ctx, char } = this.api;
    this.locate(d);
    const { point, dir } = d;
    if (!this.energy) ctx.viewmodel.spatter?.(point, .52, !!this.clip.clear);
    if (d.region === 'head') {
      // Keep the foreground silhouette clear. Send loose kit across the far side of the frame.
      const away = point.clone().sub(ctx.player.eye).setY(0).normalize();
      away.y = .25;
      this.api.burstPlatesAlong?.(point.clone().addScaledVector(dir, -.25), point.clone().addScaledVector(dir, .15), away);
      ctx.gore.shedShotGear?.(char, away);
      ctx.gore.kneeBurstHead?.(char, away);
      return;
    }
    const blade = this.take !== 'ribs';
    if (blade) {
      this.api.burstStabPlates?.(point, dir);
      d.stab = { blade: this.take === 'sword' ? 'katana' : this.take === 'furrow' ? 'knife' : 'claymore', through: true, edge: new Vector3(0, 0, 1).applyQuaternion(this.frame) };
      if (this.energy) d.vaporize = true;
    }
    ctx.gore.wound(char, d, 1);
    if (this.energy) return;
    const out = dir.clone().negate();
    char.addWound(H.chest, point, blade ? .145 : .12);
    ctx.fx.bloodHit(point, out, blade ? 1.45 : .85);
    ctx.gore.bleedWound?.(char, H.chest, point, blade ? 3 : 2, { normal: out, duration: 1.6, spurtPower: blade ? 1.3 : .65 });
  }

  withdraw(prev: number, t: number) {
    const { clear } = this.clip;
    if (this.energy || clear === undefined || prev >= clear || t < clear) return;
    const { ctx, char } = this.api;
    const at = char.bones[H.chest].localToWorld(new Vector3(0, .12, -.217));
    ctx.fx.bloodSpray?.(at, up, 1.3, true);
    ctx.gore.bleedWound?.(char, H.chest, at, 3, { normal: up, duration: 1.25, spurtPower: 1.4 });
  }

  end() {
    this.layer.local.removeFromParent();
    this.layer.view.removeFromParent();
  }
}
