/** What each side of an inside wall wears, by the room it looks into. The wall builder asks for every piece it draws. */
import type { Mat } from '../../kit/geo';
import { type Floor, LEVELS, LIFT, LIFT2, LV, ROOMS, type Rgb, TOWER } from './plan';

export interface Paint { mat: Mat; tint: Rgb }
/** One stretch of one face: the wall above, and the band below it. */
export interface FaceLook { from: number; to: number; wall: Paint; dado: Paint; bare?: boolean }

const paint = (...tint: [number, number, number]): Paint => ({ mat: 'wallPaint', tint });
const GREEN = paint(0.12, 0.23, 0.2);
const STONE = { wall: { mat: 'marble', tint: [1, 1, 1] }, dado: { mat: 'marble', tint: [0.11, 0.165, 0.14] } } as const;
const CREAM = { wall: paint(0.92, 0.86, 0.74), dado: GREEN };
const LOOKS: Record<string, { wall: Paint; dado: Paint }> = {
  lobby: STONE,
  corridor: { wall: paint(0.95, 0.94, 0.9), dado: GREEN },
  stair: { wall: { mat: 'glazed', tint: [1, 0.98, 0.93] }, dado: { mat: 'glazed', tint: [0.07, 0.26, 0.21] } },
  break: { wall: paint(0.84, 0.79, 0.69), dado: paint(0.12, 0.23, 0.2) },
  server: { wall: paint(0.92, 0.96, 0.96), dado: paint(0.3, 0.33, 0.34) },
  it: { wall: paint(0.74, 0.77, 0.77), dado: paint(0.3, 0.33, 0.34) },
  // Fabric acoustic squares, for a room with a screen in it.
  meeting: { wall: { mat: 'weave', tint: [0.56, 0.58, 0.6] }, dado: { mat: 'weave', tint: [0.4, 0.41, 0.43] } },
  // Stripped to the plaster, and never finished.
  refurb: { wall: { mat: 'plaster', tint: [0.62, 0.58, 0.52] }, dado: { mat: 'plaster', tint: [0.5, 0.47, 0.43] } },
  plant: { wall: paint(0.7, 0.72, 0.7), dado: paint(0.2, 0.24, 0.26) },
};
/** Inside a lift shaft: the blocks as they were laid. */
const SHAFT: Paint = { mat: 'concrete', tint: [0.5, 0.5, 0.52] };
const floorAt = (y: number): Floor => { let i = 0; while (i + 1 < LEVELS.length && LEVELS[i + 1]! <= y + 0.01) i++; return i === 0 ? 'g' : i === 1 ? 'f2' : `t${i - 1}`; };

/** `at` is the wall's line and `side` which way the face looks; `y` any height on it. Splits where the room behind it changes. */
export function faceLooks(axis: 'x' | 'z', at: number, side: number, from: number, to: number, y: number): FaceLook[] {
  const floor = floorAt(y), p = at + side * 0.5;
  // The headhouse on the tower's roof, both its sides.
  if (y >= TOWER.top - 0.01) return [{ from, to, wall: SHAFT, dado: SHAFT, bare: true }];
  const shafts = [{ ...LIFT, id: 'shaft' }, ...(y >= LV.f2 ? [{ ...LIFT2, id: 'shaft' }] : [])];
  const rooms = [...ROOMS.filter(r => r.floor === floor), ...shafts].filter(r => (axis === 'x' ? r.z0 < p && r.z1 > p : r.x0 < p && r.x1 > p));
  const lobby = ROOMS.find(r => r.id === 'refinery-lobby')!;
  const cuts = new Set([from, to]);
  for (const r of rooms) for (const u of axis === 'x' ? [r.x0, r.x1] : [r.z0, r.z1]) if (u > from && u < to) cuts.add(u);
  // The lobby's stone carries on along the corridor wall that faces its doors.
  const across = axis === 'x' && floor === 'g' && at === -6 && side > 0;
  if (across && lobby.x0 > from && lobby.x0 < to) cuts.add(lobby.x0);
  const us = [...cuts].sort((a, b) => a - b), out: FaceLook[] = [];
  for (let i = 0; i < us.length - 1; i++) {
    const m = (us[i]! + us[i + 1]!) / 2;
    const room = rooms.find(r => (axis === 'x' ? r.x0 < m && r.x1 > m : r.z0 < m && r.z1 > m));
    if (room?.id === 'shaft') { out.push({ from: us[i]!, to: us[i + 1]!, wall: SHAFT, dado: SHAFT, bare: true }); continue; }
    const key = across && m > lobby.x0 ? 'lobby' : Object.keys(LOOKS).find(k => room?.id.startsWith(`refinery-${k}`));
    // The stairs are tiled where the rail is and only plastered across from it.
    const plain = key === 'stair' && axis === 'z' && side < 0;
    out.push({ from: us[i]!, to: us[i + 1]!, ...(plain ? { wall: paint(0.74, 0.7, 0.62), dado: GREEN } : key ? LOOKS[key]! : CREAM) });
  }
  return out;
}
