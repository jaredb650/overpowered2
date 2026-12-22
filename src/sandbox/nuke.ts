import * as THREE from 'three';
import type { CharacterInstance, Ctx, DamageInfo } from '../core/contracts';
import { frontAt, fateAt, throwSpeed, type Fate } from '../progression/callins/nukeBands';
import { sheltered } from '../gore/nukeRemains';
import type { Physics } from '../physics/Physics';
import type { Gore } from '../gore';

export const cast = ['trooper', 'elite_trooper', 'brute', 'riot', 'husk', 'trooper', 'drone'];
const distances = [9, 27, 51, 106, 158, 9, 24];
const labels = ['A', 'B', 'C', 'D', 'E', 'shelter', 'machine'];
const wind = new THREE.Vector3(1, 0, -0.24).normalize();

/** Single-band close-ups or the whole cast, with a separate, parallel light ray per lane. */
export function nukeStage(params: URLSearchParams, ctx: Ctx, gore: Gore, row: CharacterInstance[]) {
  // Corpse detail and baking follow the observer, as they do in a match.
  const camera = ctx.render.camera;
  (ctx as { player: unknown }).player = { position: camera.position, eye: camera.position };
  const focus = labels.indexOf(params.get('band') ?? '');
  const jobs: {
    c: CharacterInstance;
    d: DamageInfo;
    range: number;
    uid: number;
    machine: boolean;
    done: boolean;
    band: Fate;
  }[] = [];
  for (let i = 0; i < cast.length; i++) {
    if (focus >= 0 && focus !== i) continue;
    const arch = params.get('arch') ?? (focus < 0 ? cast[i]! : i === 6 ? 'drone' : 'trooper');
    const c = ctx.characters.spawn(arch);
    const range = distances[i]!;
    const x = focus < 0 ? (i - 3) * 1.75 : 0;
    c.root.position.set(x, arch === 'drone' ? 1.1 : 0, 0);
    c.root.rotation.y = -0.21;
    ctx.render.scene.add(c.root);
    row.push(c);
    c.root.updateMatrixWorld(true);
    const at = new THREE.Vector3(x, 1, 0);
    const zero = at.clone().addScaledVector(wind, -range).setY(0);
    if (i === 5 || (focus === 0 && params.has('wall'))) {
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(0.25, 3.2, 2.3),
        new THREE.MeshStandardMaterial({ color: 0x555862 }),
      );
      wall.position
        .copy(at)
        .addScaledVector(wind, i === 5 ? -1.08 : 1.76)
        .setY(1.6);
      ctx.render.scene.add(wall);
      (ctx.physics as Physics).addStaticBox(wall.position, new THREE.Vector3(0.125, 1.6, 1.15), null, 'concrete');
      (ctx.physics as Physics).flushQueries();
    }
    const band = fateAt(range, 1, i === 5 && sheltered(ctx, at, zero));
    const d: DamageInfo = {
      nukeBand: band,
      nukeSpeed: throwSpeed(range),
      nukeStand: i === 1 && !params.has('flight'),
      point: at,
      dir: wind.clone().setY(0.55).normalize(),
      amount: 999999,
      force: 90,
      type: 'true',
      source: 'nuke',
    };
    jobs.push({ c, d, range, uid: Number(params.get('uid') ?? 41 + i), machine: arch === 'drone', done: false, band });
  }
  const track = new THREE.Vector3(),
    eye = new THREE.Vector3();
  return (frame: number) => {
    const age = (frame - 10) / 60;
    if (age < 0) return;
    for (const job of jobs) {
      const { c, d, band, range, uid, machine } = job;
      if ((job.done || band === 'D') && ((focus >= 2 && focus <= 4) || params.has('flight')) && !params.has('cam')) {
        track.setFromMatrixPosition(c.bones[0]!.matrixWorld);
        const k = Math.min(1, Math.max(0, track.x * 0.4));
        eye.copy(track).addScaledVector(wind, -0.35 * k);
        eye.y = Math.max(0.8, track.y + 0.25 + k * 0.96);
        eye.z += 1.62 + 0.32 * k;
        ctx.render.camera.position.copy(eye);
        ctx.render.camera.lookAt(track);
      }
      if (job.done) continue;
      if (age === 0 && !(range === distances[5] && band === 'B'))
        gore.nuclear?.light(c, uid, band, wind, true, machine);
      if (frontAt(age) < range && band !== 'A') continue;
      job.done = true;
      if (!gore.nuclearDeath(c, uid, d, machine)) {
        gore.ragdoll(c, { velocity: d.dir.clone().multiplyScalar(d.nukeSpeed!), limp: true });
      }
    }
  };
}
