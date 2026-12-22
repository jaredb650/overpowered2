/**
 * The player's own men never get left behind. A man following them who has no floor left to walk to them on (a door shut between
 * them), or who is hopelessly far back, comes up on them out of everybody's sight.
 *
 * Only men told to follow, on their feet, with nothing else to do. Posted, detached, scripted, carried, treating and downed men are
 * left where they are, and so is every battle's staged squad: those are not in the list this reads.
 */
import * as THREE from 'three';
import type { Ally } from '../allies/ally';
import { CG, type Ctx } from '../core/contracts';

/** One man is looked at each time, in turn. */
const LOOK_EVERY = 0.1;
/** Seconds without a way through, and seconds too far back, before he is brought up. */
const CUT_OFF = 0.9;
const LEFT_BEHIND = 5;
const TOO_FAR = 55;
/** Nobody this close turns up or vanishes unnoticed, whichever way the player faces. */
const NEAR = 2.5;
/** Wider than half of any field of view the settings allow. */
const EDGE_OF_SIGHT = Math.cos(THREE.MathUtils.degToRad(68));

const _to = new THREE.Vector3();
const _eye = new THREE.Vector3();

export function followsPlayer(a: Ally): boolean {
  return a.state === 'up' && a.order === 'follow' && !a.detached && !a.inTransit && !a.scriptedGoal && !a.mount && !a.patient
    && !a.body.downed && !a.body.carried;
}

/** Whether any player could see a body standing at `feet`. A friend's facing is not known here, so a friend sees all round. `edge`: cosine of how far off centre still counts. */
export function watched(ctx: Ctx, feet: THREE.Vector3, crowd?: readonly { x: number; y: number; z: number }[], edge = EDGE_OF_SIGHT): boolean {
  const { player } = ctx;
  const sees = (eye: THREE.Vector3, forward: THREE.Vector3 | null): boolean => {
    for (const up of [1.6, 0.5]) {
      const d = _to.copy(feet).setY(feet.y + up).sub(eye).length();
      if (d < NEAR) return true;
      _to.divideScalar(d);
      if (forward && _to.dot(forward) < edge) continue;
      if (!ctx.physics.raycast(eye, _to, d - 0.3, CG.World)) return true;
    }
    return false;
  };
  if (sees(player.eye, player.forward)) return true;
  for (const p of crowd ?? []) {
    if (Math.hypot(p.x - player.position.x, p.z - player.position.z) < 0.5) continue;
    if (sees(_eye.set(p.x, p.y + 1.6, p.z), null)) return true;
  }
  return false;
}

export class KeepUp {
  private readonly since = new WeakMap<Ally, { cut: number; far: number }>();
  private clock = 0;
  private next = 0;

  constructor(
    private readonly ctx: Ctx,
    private readonly men: readonly Ally[],
    private readonly crowd: () => readonly { x: number; y: number; z: number }[] | undefined,
  ) {}

  update(dt: number): void {
    const { allies, player, time } = this.ctx;
    if (!allies || this.men.length === 0 || !player.alive || player.parked) return;
    this.clock += dt;
    if (this.clock < LOOK_EVERY) return;
    this.clock = 0;
    const a = this.men[this.next++ % this.men.length]!;
    let waits = this.since.get(a);
    if (!waits) this.since.set(a, waits = { cut: Infinity, far: Infinity });
    if (!followsPlayer(a)) {
      waits.cut = waits.far = Infinity;
      return;
    }
    const now = time.elapsed;
    const far = a.body.position.distanceTo((a.leader?.alive ? a.leader : player).position) > TOO_FAR;
    waits.far = far ? Math.min(waits.far, now) : Infinity;
    // The search is the dear part, and a man that far back is coming up either way.
    waits.cut = !far && !allies.joined(a) ? Math.min(waits.cut, now) : Infinity;
    const due = now - waits.cut >= CUT_OFF || now - waits.far >= LEFT_BEHIND;
    if (due && allies.bringUp(a, feet => watched(this.ctx, feet, this.crowd()))) waits.cut = waits.far = Infinity;
  }
}
