import * as THREE from 'three';
import { runTacticsSim } from './runner';
/** Scratch probe: men who mean to be somewhere else and do not get there. */
export async function census(argv: string[]): Promise<void> {
  const arg = (k: string, d: string) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]!; };
  let S: any; const at = new Map<any, { p: THREE.Vector3; t: number }>(); let shown = 0;
  (globalThis as any).__census = { continuous: true, lastRound: 9, attach(s: any) { S = s; }, tick(_: number, t: number) {
    const o = S.outpost;
    for (const s of o.soldiers) {
      const want = s.fighting && (s.task === 'move' || s.charging);
      const a = at.get(s);
      if (!want || !a || a.p.distanceTo(s.e.position) > 1.2) { at.set(s, { p: s.e.position.clone(), t }); continue; }
      if (t - a.t < 12 || shown > 14) continue;
      shown++; at.set(s, { p: s.e.position.clone(), t });
      const e = s.e, m = e.moveTarget; const from = e.position.clone(); from.y += 0.9; const d = m.clone().sub(e.position).setY(0); const len = d.length(); d.normalize();
      const hit = S.ctx.physics.raycast(from, d, Math.min(len + 1, 4), 0xffffffff);
      console.log('STUCK', t.toFixed(0), s.role, s.e.behaviour?.name, 'mode', e.mode, 'pos', e.position.toArray().map((v: number) => v.toFixed(2)).join(','), 'target', m.toArray().map((v: number) => v.toFixed(2)).join(','), 'len', len.toFixed(2), 'route', s.route.next, '/', s.route.count, 'dest', s.dest.toArray().map((v: number) => v.toFixed(1)).join(','), 'stalls', s.stalls, 'attack', e.attack?.name ?? '-', 'drill', s.squad.drill, 'pace', e.pace, 'hit', hit ? hit.distance.toFixed(2) + ' ' + hit.surface : '-');
    }
  } };
  await runTacticsSim({ map: arg('map', 'office') as any, round: Number(arg('from', '6')), bot: arg('bot', 'snipe') as any, seed: Number(arg('seed', '1')), duration: Number(arg('duration', '400')) });
}
