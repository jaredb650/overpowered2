/**
 * Everything printed, painted or enamelled on the Office map, on one canvas: the sizes and places are fixed when this file loads, so a
 * sign's texture coordinates are final when it is written; the painting waits for the material. Every painter works in millimetres
 * from its own top left corner. docs/notes/world.md, "The Office's signs", is the standard they follow.
 */
import * as THREE from 'three';
import type { Ctx } from '../../../../core/contracts';
import { INNER, LIFT_WALLS, LV, OUTER, TOWER_CORE, type WallLine } from '../plan';
import {
  arrow, box, crest, disc, FIRE, FIRST, GREY, GROUND, INK, leaving, line, ORDER, PAPER, para, pictogram, PLANT, poly, SAFE, text, WARN, wear, WHITE,
  type C2D, type Pictogram,
} from './pictures';

export interface Art { /** Metres. */ w: number; h: number; /** Pixels a metre at full size. */ ppm: number; paint(c: C2D, w: number, h: number): void }

const all: Record<string, Art> = {};
/** `w` and `h` in millimetres. */
const art = (id: string, w: number, h: number, ppm: number, paint: Art['paint']): void => {
  if (all[id]) throw new Error(`two pictures called ${id}`);
  all[id] = { w: w / 1000, h: h / 1000, ppm, paint };
};
const screws = (w: number, h: number, m: number): [number, number][] => [[m, m], [w - m, m], [m, h - m], [w - m, h - m]];
const heads = (c: C2D, at: readonly (readonly [number, number])[], r: number): void => {
  for (const [x, y] of at) { disc(c, 'rgba(0,0,0,.35)', x, y + r * 0.25, r * 1.15); disc(c, '#a9adab', x, y, r); line(c, '#54595a', r * 0.32, x - r * 0.7, y - r * 0.4, x + r * 0.7, y + r * 0.4); }
};
const seedOf = (id: string): number => [...id].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);

const hazard = (c: C2D, picture: Pictogram, x: number, y: number, s: number): void => {
  c.lineJoin = 'round'; c.fillStyle = c.strokeStyle = INK; c.lineWidth = s * 0.09;
  const tri = (): void => { c.beginPath(); c.moveTo(x, y - s * 0.5); c.lineTo(x + s * 0.56, y + s * 0.45); c.lineTo(x - s * 0.56, y + s * 0.45); c.closePath(); };
  tri(); c.fill(); c.stroke();
  c.fillStyle = WARN; c.strokeStyle = WARN; c.lineWidth = s * 0.012; tri(); c.save(); c.translate(x, y + s * 0.1); c.scale(0.9, 0.9); c.translate(-x, -y - s * 0.1); tri(); c.fill(); c.restore();
  pictogram(c, picture, x, y + s * 0.15, s * 0.52, INK);
};

// -------------------------------------------------------------------------------------------------
// The Bureau's own: rooms, directions, safety
// -------------------------------------------------------------------------------------------------

/** Beside a door at eye height: an engraved plate, its floor's colour down the edge, and a card slid into the bottom. */
const room = (number: string, name: string, card: string, colour: string, o: { brass?: boolean; slider?: boolean } = {}): void => art(`room-${number}`, 340, 230, 860, (c, w, h) => {
  const ink = o.brass ? '#2a1c0a' : INK;
  box(c, o.brass ? '#b98f45' : '#ebe7da', 0, 0, w, h);
  if (o.brass) {
    for (let i = 0; i < 60; i++) box(c, `rgba(${i % 2 ? '255,232,170' : '70,44,10'},.05)`, 0, (i * 61) % h, w, 1.2);
    c.strokeStyle = ink; c.lineWidth = 1.6; c.strokeRect(9, 9, w - 18, h - 18);
  } else box(c, colour, 0, 0, 24, h);
  const x = o.brass ? 30 : 44;
  text(c, o.brass ? ink : colour, number, x, 74, 46, { weight: 0.15 });
  crest(c, w - 40, 48, 44, o.brass ? ink : '#8b9290', o.brass ? '#b98f45' : '#ebe7da');
  text(c, ink, name, x, 130, 34, { fit: w - x - 20 });
  if (o.slider) {
    box(c, '#c9c6bb', x, 156, 250, 44, 4);
    box(c, '#2c7a4a', x + 4, 160, 119, 36);
    box(c, '#a3302a', x + 127, 160, 119, 36);
    text(c, WHITE, 'Free', x + 63, 186, 16, { align: 'center' });
    text(c, WHITE, 'In use', x + 186, 186, 16, { align: 'center' });
  } else {
    box(c, o.brass ? '#8d6a2e' : '#c9c6bb', x - 4, 160, w - x - 14, 42);
    box(c, PAPER, x, 163, w - x - 22, 36);
    text(c, '#2b3a55', card, x + 8, 187, 14, { weight: 0.11, fit: w - x - 38 });
  }
});
room('G02', 'Waiting area', 'Please take a number', GROUND);
room('G03', 'Records', 'Knock. Then wait. Then file.', GROUND);
room('G04', 'Break room', 'Breaks: 1 per employee', GROUND);
room('G05', 'Server room', 'Authorised staff only', GROUND);
room('G06', 'Copy room', 'Originals will be retained', GROUND);
room('G07', 'Stairs', 'Up to first floor', GROUND);
room('G08', 'Cleaner’s store', 'Mops by appointment', GROUND);
room('G09', 'Supply', 'Key holder: vacant', GROUND);
room('G10', 'Cubicles', 'Desks 1 to 24', GROUND);
room('101', 'Tower lobby', 'Visitors: levels 1 to 11', FIRST, { brass: true });
room('102', 'Emergency stairs', 'Emergencies by appointment', FIRST);
room('103', 'IT', 'Have you filed a ticket?', FIRST);
room('104', 'Executive suite', 'In a meeting', FIRST);
room('106', 'Meeting A', '', FIRST, { slider: true });
room('107', 'Meeting B', '', FIRST, { slider: true });
room('100', 'Stairs', 'Down to ground floor', FIRST);
/** The slide of a meeting room's sign, over the half that is not so. */
art('slider', 119, 36, 700, (c, w, h) => { box(c, '#dedbd0', 0, 0, w, h); for (let i = 0; i < 5; i++) line(c, '#9d9b92', 2, 44 + i * 8, 9, 44 + i * 8, 27); });

/** Beside the lift on every floor of the tower: the number, and what is kept there. */
export const LEVELS: readonly string[] = ['Post room', 'Typing pool', 'Appeals', 'Archive', 'Meetings C and D', 'Personnel', 'Refurbishment', 'Computer operations', 'Canteen', 'Deputies', 'Director'];
for (const [i, words] of LEVELS.entries()) art(`tower-${i + 1}`, 260, 330, 300, (c, w, h) => {
  box(c, FIRST, 0, 0, w, h);
  box(c, '#ebe7da', 10, 10, w - 20, h - 86);
  text(c, FIRST, String(i + 1), w / 2, 196, 168, { align: 'center', weight: 0.17, fit: w - 50 });
  text(c, WHITE, words, w / 2, h - 28, 30, { align: 'center', fit: w - 26 });
});

type Way = readonly [dir: number, picture: Pictogram | 'out' | null, words: string];
/** Hangs across a corridor. White on the floor's colour, so it reads from the far end. */
const way = (id: string, colour: string, a: Way, b?: Way): void => art(id, 1700, b ? 400 : 220, 430, (c, w, h) => {
  box(c, colour, 0, 0, w, h);
  for (const [i, [dir, picture, words]] of (b ? [a, b] : [a]).entries()) {
    const y = 110 + i * 185;
    if (i) line(c, 'rgba(246,243,234,.35)', 4, 40, h / 2 + 4, w - 40, h / 2 + 4);
    arrow(c, 110, y, 112, WHITE, dir);
    if (picture === 'out') { box(c, SAFE, 210, y - 66, 132, 132); leaving(c, 276, y, 116, WHITE, SAFE); }
    else if (picture) pictogram(c, picture, 276, y, 112, WHITE);
    text(c, WHITE, words, picture ? 390 : 225, y + 39, 78, { fit: w - (picture ? 440 : 275) });
  }
});
way('way-lobby-in', GROUND, [0, 'stairs', 'Stairs to first floor'], [3, null, 'Records · Copy room · Break room']);
way('way-lobby-out', GROUND, [0, 'out', 'Way out'], [0, null, 'Reception · Public counter']);
way('way-lobby-east', GROUND, [0, 'car', 'Car park · Cubicles']);
way('way-west', GROUND, [0, null, 'Records · Copy room'], [0, null, 'Break room · Server room']);
way('way-east', GROUND, [0, 'stairs', 'Stairs'], [1, 'out', 'Reception · Way out']);
way('way-cubicles-north', GROUND, [1, 'car', 'Car park'], [3, null, 'Supply']);
way('way-cubicles-south', GROUND, [0, 'out', 'Way out'], [1, null, 'Reception']);
way('way-first-west', FIRST, [0, 'stairs', 'Tower · Meeting A'], [0, null, 'Executive suite']);
way('way-first-east', FIRST, [0, 'stairs', 'Stairs'], [0, 'out', 'Open office · Fire escape']);
way('way-open-north', FIRST, [0, 'stairs', 'Stairs · Way out'], [1, 'car', 'Skybridge to car park']);
way('way-open-south', FIRST, [1, null, 'Meeting A · Meeting B'], [0, null, 'Open office']);
way('way-escape', SAFE, [3, 'out', 'Fire escape and roof']);

/** Stands out from the wall beside a door, the same on both sides. */
const flag = (id: string, colour: string, picture: Pictogram, words: string): void => art(id, 420, 520, 640, (c, w, h) => {
  box(c, colour, 0, 0, w, h);
  pictogram(c, picture, w / 2, 205, 280, WHITE);
  text(c, WHITE, words, w / 2, 455, 64, { align: 'center', fit: w - 50 });
});
flag('flag-stairs-g', GROUND, 'stairs', 'Stairs');
flag('flag-stairs-1', FIRST, 'stairs', 'Stairs');
flag('flag-lift', PLANT, 'lift', 'Lift');
/** Over the doors to the skybridge and the car park. */
for (const [id, colour] of [['over-park-g', GROUND], ['over-park-1', FIRST]] as const) art(id, 1200, 260, 560, (c, w, h) => {
  box(c, colour, 0, 0, w, h);
  box(c, WHITE, 40, 40, 180, 180, 18);
  text(c, colour, 'P', 130, 188, 116, { align: 'center', weight: 0.2 });
  text(c, WHITE, 'Car park', 275, 168, 78);
  arrow(c, 1100, 130, 130, WHITE, 0);
});

/** The green ones. Lit from inside over a door; the same print glows by itself on a wall. */
const exit = (id: string, words: string, flip = false): void => art(id, 620, 220, 760, (c, w, h) => {
  box(c, SAFE, 0, 0, w, h);
  leaving(c, flip ? w - 105 : 105, h / 2, 176, WHITE, SAFE, flip);
  arrow(c, flip ? w - 275 : 275, h / 2, 128, WHITE, 2);
  text(c, WHITE, words, flip ? 34 : 368, h / 2 + 34, 68, { fit: 222 });
});
exit('exit', 'Exit');
exit('fire-exit', 'Fire exit');
exit('fire-escape', 'Fire escape');

const fire = (id: string, picture: Pictogram, words: string): void => art(id, 200, 260, 1000, (c, w, h) => {
  box(c, FIRE, 0, 0, w, h);
  pictogram(c, picture, w / 2, 96, 136, WHITE);
  para(c, WHITE, words, 14, 200, 17, w - 28, { align: 'center', lead: 1.6 });
});
fire('extinguisher', 'extinguisher', 'Fire extinguisher');
fire('call-point', 'press', 'Fire alarm call point');

const floorPlan = (floor: 0 | 1): void => art(`evacuation-${floor}`, 620, 520, 820, (c, w, h) => {
  const colour = floor ? FIRST : GROUND, y0 = floor ? LV.f2 : 0, X = (x: number): number => w / 2 + x * 10, Z = (z: number): number => 262 + z * 9.4;
  box(c, WHITE, 0, 0, w, h);
  box(c, SAFE, 0, 0, w, 58);
  leaving(c, 36, 29, 46, WHITE, SAFE);
  text(c, WHITE, `Evacuation plan: ${floor ? 'first' : 'ground'} floor`, 72, 39, 22);
  text(c, WHITE, 'EP/9', w - 20, 37, 15, { align: 'right' });
  box(c, floor ? '#f6ebe2' : '#e6efec', X(-28), Z(-18), 560, 338);
  const wall = (l: WallLine, outer: boolean): void => {
    if (l.y0 > y0 + 0.5 || l.y1 < y0 + 1) return;
    let u = l.from;
    const run = (a: number, b: number, glass = false): void => { if (b - a > 0.05) line(c, glass ? '#7d9aa5' : INK, glass ? 1.4 : outer ? 5 : 2.6, ...(l.axis === 'x' ? [X(a), Z(l.at), X(b), Z(l.at)] : [X(l.at), Z(a), X(l.at), Z(b)])); };
    for (const o of l.holes.filter(o => (o.y0 ?? l.y0) >= y0 - 0.1 && (o.y0 ?? l.y0) < y0 + 1.6).sort((a, b) => a.at - b.at)) {
      run(u, o.at - o.w / 2);
      if (o.kind === 'pane') run(o.at - o.w / 2, o.at + o.w / 2, true);
      u = o.at + o.w / 2;
    }
    run(u, l.to);
  };
  for (const l of [...INNER, ...(floor ? TOWER_CORE : [])]) wall(l, false);
  for (const l of [...OUTER, ...LIFT_WALLS]) wall(l, l.t !== undefined);
  // The lift, crossed out.
  line(c, FIRE, 3, X(2.3), Z(-17.5), X(5.7), Z(-14.4)); line(c, FIRE, 3, X(5.7), Z(-17.5), X(2.3), Z(-14.4));
  const route = (...p: number[]): void => {
    const q = p.map((v, i) => (i % 2 ? Z(v) : X(v)));
    c.setLineDash([9, 5]); line(c, SAFE, 4, ...q); c.setLineDash([]);
    const n = q.length, a = Math.atan2(q[n - 1]! - q[n - 3]!, q[n - 2]! - q[n - 4]!);
    c.save(); c.translate(q[n - 2]!, q[n - 1]!); c.rotate(a); poly(c, SAFE, 13, 0, -3, -9, -3, 9); c.restore();
  };
  if (floor) { route(-25, -4, 9.6, -4, 9.6, -12, 12, -12, 12, -17.6); route(13, 6, 13, -2.8, 21, -2.8, 21, -10, 27.4, -10); route(-9, -4.9, 0.6, -4.9, 0.6, -10); }
  else { route(-25, -4, 5, -4, 5, 2.6); route(8.6, 8, 5, 12, 5, 17.4); route(-16.5, 8, -27.4, 8); route(17, -8, 21, -10, 27.4, -10); route(21, 5, 21, 17.4); route(-9, -8, -9, -17.4); }
  disc(c, WHITE, X(7.3), Z(-5.2), 9); disc(c, FIRE, X(7.3), Z(-5.2), 6.5);
  disc(c, FIRE, 30, 456, 6); text(c, INK, 'You are here', 44, 461, 10);
  let y = 480;
  for (const s of ['1  Leave by the nearest exit. Do not use the lift.', '2  Assemble at the fountain. Do not enter the fountain.']) { text(c, INK, s, 24, y, 10); y += 17; }
  text(c, INK, '3  Form 88 (Leaving Early) may be', 340, 480, 10);
  text(c, INK, '    completed at the fountain.', 340, 497, 10);
  text(c, colour, 'Regional Office 9', w - 20, 461, 11, { align: 'right' });
});
floorPlan(0);
floorPlan(1);

/** By the stairs on both floors: strips in a rack. */
art('directory', 760, 1000, 700, (c, w, h) => {
  box(c, '#262f32', 0, 0, w, h);
  crest(c, 78, 84, 100, WHITE, '#262f32');
  text(c, WHITE, 'Regional Office 9', 150, 82, 42, { fit: 570 });
  text(c, '#aeb8b8', 'Office of Societal Compliance', 150, 124, 20);
  let y = 172;
  const floor = (letter: string, name: string, colour: string, rows: readonly (readonly [string, string])[]): void => {
    box(c, colour, 24, y, w - 48, 46);
    text(c, WHITE, letter, 46, y + 35, 25, { weight: 0.17 });
    text(c, WHITE, name, 112, y + 33, 20);
    y += 50;
    for (const [n, s] of rows) {
      box(c, '#eae6d8', 24, y, w - 48, 36);
      box(c, '#c9c5b7', 24, y + 34, w - 48, 2);
      if (n) text(c, colour, n, 46, y + 25, 15);
      text(c, INK, s, 112, y + 25, 15);
      y += 40;
    }
    y += 12;
  };
  floor('R', 'Roof', PLANT, [['T1', 'Tower, levels 1 to 11']]);
  floor('1', 'First floor', FIRST, [['101', 'Tower lobby, lift to levels 1 to 11'], ['102', 'Emergency stairs'], ['103', 'IT'], ['104', 'Executive suite'], ['106', 'Meeting A, Meeting B'], ['108', 'Open office, skybridge to car park']]);
  floor('G', 'Ground floor', GROUND, [['G01', 'Reception, public counter'], ['G02', 'Waiting area'], ['G03', 'Records'], ['G04', 'Break room (staff)'], ['G05', 'Server room (staff)'], ['G06', 'Copy room'], ['G09', 'Supply (staff)'], ['G10', 'Cubicles, car park']]);
  text(c, '#aeb8b8', 'The lift is under review. Please use the stairs.', 26, h - 18, 14, { fit: 560 });
  text(c, '#aeb8b8', 'ES/9-14', w - 26, h - 18, 14, { align: 'right' });
});
art('here', 190, 44, 860, (c, w, h) => { poly(c, FIRE, 0, h / 2, 24, 0, w, 0, w, h, 24, h); text(c, WHITE, 'You are here', 32, 29, 15); });

art('counter-back', 2700, 420, 340, (c, w, h) => {
  box(c, GROUND, 0, 0, w, h);
  text(c, WHITE, 'Staff side', w / 2, 178, 112, { align: 'center' });
  text(c, WHITE, 'The public counter is on the other side', w / 2, 320, 68, { align: 'center' });
});
for (const [id, ink, ground] of [['crest-brass', '#ffe9b8', '#4a3416'], ['crest-steel', '#dcdedb', '#273034']] as const) art(id, 900, 900, 420, (c, w) => crest(c, w / 2, w / 2, w, ink, ground));

/** Folded steel, in front of the lift doors for longer than anyone has worked here. */
art('stand-lift', 300, 560, 760, (c, w, h) => {
  box(c, WARN, 0, 0, w, h); hazard(c, 'lift', w / 2, 130, 170);
  for (const [i, s] of ['Lift', 'under', 'review'].entries()) text(c, INK, s, w / 2, 300 + i * 66, 46, { align: 'center', weight: 0.18 });
  text(c, INK, 'Do not remove this sign.', w / 2, 496, 13, { align: 'center' });
  text(c, INK, 'It is load-bearing.', w / 2, 520, 13, { align: 'center' });
  wear(c, w, h, 12, 1);
});
// The security gates: the lamps in the cabinets' noses, the readers, the glass and the floor.
const lampFace = (id: string, colour: string, paint: (c: C2D, m: number) => void): void => art(id, 92, 92, 900, (c, w, h) => {
  box(c, '#050706', 0, 0, w, h);
  paint(c, w / 2);
  // It is made of dots.
  for (let i = 0; i < 16; i++) { box(c, 'rgba(0,0,0,.45)', i * 5.75, 0, 1.3, h); box(c, 'rgba(0,0,0,.45)', 0, i * 5.75, w, 1.3); }
  c.strokeStyle = colour;
});
lampFace('gate-go', '#2dff7a', (c, m) => { line(c, '#2dff7a', 12, m, 78, m, 34); poly(c, '#2dff7a', m, 10, m - 27, 44, m + 27, 44); });
lampFace('gate-stop', '#ff3322', (c) => { line(c, '#ff3322', 13, 18, 18, 74, 74); line(c, '#ff3322', 13, 74, 18, 18, 74); });
art('gate-stripe', 60, 24, 500, (c, w, h) => { box(c, '#3f6f68', 0, 0, w, h); box(c, '#7fb5aa', 0, 7, w, 10); });
art('gate-card', 96, 146, 900, (c, w, h) => {
  box(c, '#14181a', 0, 0, w, h); box(c, SAFE, 0, 0, w, 30);
  text(c, WHITE, 'Pass', w / 2, 23, 15, { align: 'center' });
  c.save(); c.translate(w / 2, 74); c.rotate(-0.2); box(c, '#e9e5d8', -24, -16, 48, 32, 4); box(c, '#7c8587', -19, -10, 13, 17); box(c, '#7c8587', -2, -8, 20, 3); box(c, '#7c8587', -2, -1, 14, 3); c.restore();
  for (const r of [12, 19]) { c.strokeStyle = '#d9d4c4'; c.lineWidth = 3; c.beginPath(); c.arc(w / 2, 112, r, Math.PI * 1.2, Math.PI * 1.8); c.stroke(); }
  text(c, '#aeb8b8', 'Present, then hope', w / 2, 134, 7.5, { align: 'center' });
});
art('gate-rules', 200, 300, 1000, (c, w, h) => {
  box(c, '#ebe7da', 0, 0, w, h); box(c, GROUND, 0, 0, w, 48);
  text(c, WHITE, 'Staff passes only', w / 2, 32, 16, { align: 'center', fit: w - 24 });
  let y = 78;
  for (const s of ['Visitors who walk through will be recorded as an incident.', 'Visitors who run through will be recorded as two.', 'The gate is not to be reasoned with.']) y = para(c, INK, s, 16, y, 13, w - 32) + 12;
  text(c, '#6a7375', 'Regional Office 9', w / 2, h - 14, 9, { align: 'center' });
  wear(c, w, h, 31, 0.5);
});
art('gate-leaving', 200, 300, 1000, (c, w, h) => {
  box(c, '#ebe7da', 0, 0, w, h); box(c, ORDER, 0, 0, w, 48);
  text(c, WHITE, 'Leaving already?', w / 2, 32, 16, { align: 'center', fit: w - 24 });
  let y = 78;
  for (const s of ['You are now a member of the public.', 'Please adjust your expectations before reaching the doors.', 'Pens remain the property of the Bureau.']) y = para(c, INK, s, 16, y, 13, w - 32) + 12;
  wear(c, w, h, 32, 0.5);
});
art('gate-wide', 440, 230, 900, (c, w, h) => {
  box(c, ORDER, 0, 0, w, h);
  pictogram(c, 'wheelchair', 74, h / 2, 112, WHITE);
  text(c, WHITE, 'Wide gate', 146, 66, 34, { fit: w - 164 });
  let y = 104;
  for (const s of ['Wheelchairs and trolleys.', 'Exceptional circumstances', 'by appointment (Form 12).']) { text(c, WHITE, s, 146, y, 17, { fit: w - 164 }); y += 30; }
  heads(c, screws(w, h, 14), 5);
  wear(c, w, h, 33, 0.6);
});
/** Worn into the matting by people who had no choice either. */
art('gate-floor', 420, 420, 300, (c, w, h) => { box(c, '#2a2d2f', 0, 0, w, h); for (let i = 0; i < 21; i++) box(c, 'rgba(0,0,0,.35)', 0, i * 20, w, 8); arrow(c, w / 2, h / 2, 330, '#c9a13a', 0); wear(c, w, h, 34, 1); });

// The copy and print rooms' bins and boxes.
const binLabel = (id: string, colour: string, head: string, rows: readonly string[]): void => art(`bin-${id}`, 230, 250, 700, (c, w, h) => {
  box(c, '#ebe7da', 0, 0, w, h, 8); box(c, colour, 0, 0, w, 56, 8); box(c, colour, 0, 30, w, 26);
  text(c, WHITE, head, w / 2, 40, 24, { align: 'center', fit: w - 24, weight: 0.17 });
  // Three arrows, each after the next: the form goes round.
  for (let i = 0; i < 3; i++) { c.save(); c.translate(w / 2, 118); c.rotate((i * Math.PI * 2) / 3); c.strokeStyle = colour; c.lineWidth = 11; c.lineCap = 'butt'; c.beginPath(); c.arc(0, 0, 32, -1.35, 0.25); c.stroke(); poly(c, colour, 18, 5, 46, 11, 26, 28); c.restore(); }
  rows.forEach((s, i) => text(c, INK, s, w / 2, 190 + i * 24, 13.5, { align: 'center', fit: w - 20 }));
  wear(c, w, h, seedOf(id), 0.7);
});
binLabel('paper', ORDER, 'Paper', ['Forms, drafts, hopes', 'Remove staples first']);
binLabel('other', SAFE, 'Other paper', ['Paper that is not', 'paper as defined']);
binLabel('secret', FIRE, 'Secret waste', ['Contents do not exist', 'Do not look inside']);
art('carton', 210, 130, 800, (c, w, h) => {
  box(c, '#e9e4d3', 0, 0, w, h); box(c, GROUND, 0, 0, w, 34);
  text(c, WHITE, 'Copier paper', 10, 24, 16);
  text(c, INK, 'A4  80 gsm  White, ish', 10, 58, 12, { fit: w - 20 });
  text(c, INK, '2,500 sheets', 10, 80, 12);
  text(c, '#6a7375', 'Do not stack above regret', 10, 116, 10, { fit: w - 60 });
  for (let i = 0; i < 16; i++) box(c, INK, w - 56 + i * 3, 70, (i * 7) % 3 ? 1 : 2, 26);
});
art('ream', 120, 40, 900, (c, w, h) => { box(c, '#dfe3df', 0, 0, w, h); box(c, GROUND, 0, 0, 26, h); crest(c, 13, h / 2, 20, WHITE, GROUND); text(c, INK, '500 sheets', 34, 18, 9.5); text(c, '#6a7375', 'Regional Office 9', 34, 32, 6.5); });

/** By the public doors. */
art('hours', 520, 700, 780, (c, w, h) => {
  box(c, '#a8822f', 0, 0, w, h);
  for (let i = 0; i < 90; i++) box(c, `rgba(${i % 2 ? '255,232,170' : '70,44,10'},.05)`, 0, (i * 97) % h, w, 1.6);
  const ink = '#241806';
  crest(c, w / 2, 84, 110, ink, '#a8822f');
  text(c, ink, 'Regional Office 9', w / 2, 196, 36, { align: 'center', fit: 440 });
  text(c, ink, 'Office of Societal Compliance', w / 2, 234, 18, { align: 'center' });
  line(c, ink, 2, 50, 262, w - 50, 262);
  text(c, ink, 'Public counter', w / 2, 312, 24, { align: 'center' });
  for (const [i, [a, b]] of ([['Monday to Friday', '9.00–9.15'], ['Lunch', '9.15–4.45'], ['Late opening', '4.45–5.00'], ['Appeals', 'Closed']] as const).entries()) {
    text(c, ink, a, 56, 368 + i * 46, 19);
    text(c, ink, b, w - 56, 368 + i * 46, 19, { align: 'right' });
  }
  para(c, ink, 'Visitors are asked to arrive having already queued.', 50, 580, 17, w - 100, { align: 'center' });
  heads(c, screws(w, h, 22), 8);
  wear(c, w, h, 3, 0.5);
});
art('entrance', 420, 260, 800, (c, w, h) => {
  box(c, '#ebe7da', 0, 0, w, h); box(c, GROUND, 0, 0, w, 74);
  text(c, WHITE, 'Regional Office 9', 24, 49, 26, { fit: w - 48 });
  text(c, INK, 'Staff entrance', 24, 132, 30, { fit: w - 48 });
  text(c, INK, 'Visitors: main doors, plaza side', 24, 178, 16, { fit: w - 48 });
  text(c, INK, 'Deliveries: ring once', 24, 212, 16);
  heads(c, screws(w, h, 14), 5);
  wear(c, w, h, 8, 0.8, screws(w, h, 14));
});

// -------------------------------------------------------------------------------------------------
// Policy: posters, notices, stickers
// -------------------------------------------------------------------------------------------------

const poster = (id: string, number: string, ground: string, ink: string, paint: (c: C2D, w: number, h: number) => void): void => art(id, 594, 841, 680, (c, w, h) => {
  box(c, ground, 0, 0, w, h);
  paint(c, w, h);
  crest(c, 58, h - 58, 58, ink, ground);
  text(c, ink, 'Office of Societal Compliance', 100, h - 62, 15);
  text(c, ink, `Notice ${number}`, 100, h - 38, 12);
  // Four folds from the envelope it came in.
  for (const [x0, y0, x1, y1] of [[0, h / 2, w, h / 2], [w / 2, 0, w / 2, h]] as const) { line(c, 'rgba(255,255,255,.10)', 2.4, x0, y0, x1, y1); line(c, 'rgba(0,0,0,.10)', 1.4, x0 + 2, y0 + 2, x1 + 2, y1 + 2); }
});
poster('poster-compliance', 'P/17', '#d8472b', '#fbeedd', (c, w) => {
  // A row of sharpened pencils, all of one height, and the one that is not.
  for (let i = 0; i < 7; i++) {
    const x = 74 + i * 74, up = i === 4 ? 96 : 0, top = 128 - up * 0.4, body = i === 4 ? '#f0c23c' : '#fbeedd';
    poly(c, '#e9c9a0', x - 26, top + 76, x, top, x + 26, top + 76);
    poly(c, INK, x - 8, top + 24, x, top, x + 8, top + 24);
    box(c, body, x - 26, top + 76, 52, 372 - top - 76);
    box(c, 'rgba(60,20,8,.16)', x + 9, top + 76, 17, 372 - top - 76);
  }
  box(c, '#fbeedd', 0, 372, w, 12);
  text(c, '#fbeedd', 'Compliance', w / 2, 500, 74, { align: 'center', weight: 0.17, fit: 510 });
  text(c, '#fbeedd', 'is mandatory', w / 2, 602, 74, { align: 'center', weight: 0.17, fit: 510 });
  text(c, '#fbeedd', 'Thank you for choosing it.', w / 2, 672, 25, { align: 'center' });
});
poster('poster-morale', 'P/21', '#e9e0c6', '#24454a', (c, w) => {
  const x = w / 2, y = 352, r = 212, ink = '#24454a';
  for (const [a, b, colour] of [[180, 238, '#c14a2c'], [240, 300, '#2c7f6a'], [302, 360, '#c14a2c']] as const) {
    c.strokeStyle = colour; c.lineWidth = 54; c.lineCap = 'butt';
    c.beginPath(); c.arc(x, y, r - 27, (a * Math.PI) / 180, (b * Math.PI) / 180); c.stroke();
  }
  for (let i = 0; i <= 12; i++) { const a = Math.PI + (i * Math.PI) / 12; line(c, ink, i % 3 ? 3 : 6, x + Math.cos(a) * 146, y + Math.sin(a) * 146, x + Math.cos(a) * (i % 3 ? 130 : 118), y + Math.sin(a) * (i % 3 ? 130 : 118)); }
  poly(c, ink, x - 9, y, x + 9, y, x + 5, y - 168, x + 2, y - 176);
  disc(c, ink, x, y, 22); disc(c, '#e9e0c6', x, y, 7);
  text(c, ink, 'Low', x - 176, y + 38, 20, { align: 'center' });
  text(c, ink, 'Adequate', x, 118, 26, { align: 'center' });
  text(c, ink, 'High', x + 176, y + 38, 20, { align: 'center' });
  text(c, ink, 'Morale', w / 2, 508, 82, { align: 'center', weight: 0.17 });
  text(c, ink, 'is monitored', w / 2, 612, 74, { align: 'center', weight: 0.17, fit: 510 });
  text(c, ink, 'Readings are taken hourly. Please hold still.', w / 2, 676, 20, { align: 'center' });
});
poster('poster-triplicate', 'P/3', '#1f4f7a', '#f3ecd8', (c, w) => {
  for (const [i, [colour, who]] of ([['#e8a0a4', 'Pink: the file on you'], ['#f0d264', 'Yellow: them'], ['#fbf8ee', 'White: us']] as const).entries()) {
    const x = 270 - i * 92, y = 60 + i * 62;
    box(c, 'rgba(0,0,0,.22)', x + 8, y + 9, 236, 300); box(c, colour, x, y, 236, 300);
    text(c, INK, who, x + 14, y + 28, 14);
    for (let j = 0; j < 9; j++) { box(c, 'rgba(28,37,40,.32)', x + 14, y + 54 + j * 24, 70, 5); box(c, 'rgba(28,37,40,.16)', x + 94, y + 50 + j * 24, 124, 13); }
  }
  text(c, '#f3ecd8', 'File in', w / 2, 584, 74, { align: 'center', weight: 0.17 });
  text(c, '#f3ecd8', 'triplicate', w / 2, 688, 82, { align: 'center', weight: 0.17 });
  text(c, '#f3ecd8', 'Then file the triplicates.', w / 2, 742, 22, { align: 'center' });
});
poster('poster-breakages', 'P/44', '#f2ead4', '#7c2018', (c, w) => {
  const red = '#7c2018';
  text(c, red, 'Breakages', w / 2, 118, 72, { align: 'center', weight: 0.17, fit: 510 });
  text(c, red, 'are itemised', w / 2, 204, 60, { align: 'center', weight: 0.17, fit: 510 });
  line(c, red, 4, 46, 234, w - 46, 234);
  for (const [i, [a, b]] of ([['Mug', '4.00'], ['Chair', '62.00'], ['Monitor', '310.00'], ['Door, each side', '290.00'], ['Window, inside', '480.00'], ['Window, outside', '1,150.00'], ['Wall', 'By the metre'], ['Building', 'See Director'], ['Colleague', 'Form 12']] as const).entries()) {
    const y = 288 + i * 47;
    text(c, INK, a, 50, y, 22); text(c, INK, b, w - 50, y, 22, { align: 'right' });
    line(c, 'rgba(28,37,40,.3)', 1.5, 50, y + 14, w - 50, y + 14);
  }
  text(c, red, 'Charges are deducted at source.', w / 2, 726, 20, { align: 'center' });
});
poster('poster-thanks', 'P/9', '#1d6a63', '#f3ecd8', (c, w) => {
  c.strokeStyle = '#f3ecd8'; c.lineWidth = 20; c.strokeRect(182, 84, 230, 230);
  c.lineJoin = 'miter'; line(c, '#efb21a', 46, 214, 196, 284, 270, 432, 62);
  for (const [i, s] of ['Thank you', 'for your', 'compliance'].entries()) text(c, '#f3ecd8', s, w / 2, 444 + i * 104, 74, { align: 'center', weight: 0.17, fit: 510 });
  text(c, '#f3ecd8', 'Your visit has been recorded.', w / 2, 722, 24, { align: 'center' });
});
art('sticker-smile', 300, 200, 900, (c, w, h) => {
  c.beginPath(); c.roundRect(0, 0, w, h, 22); c.clip();
  box(c, '#efc62e', 0, 0, w, h);
  disc(c, INK, 72, 100, 50); disc(c, '#efc62e', 72, 100, 37); disc(c, INK, 72, 100, 25); disc(c, '#efc62e', 81, 91, 7);
  text(c, INK, 'Smile.', 140, 88, 40, { weight: 0.17 });
  text(c, INK, 'You are', 140, 128, 21);
  text(c, INK, 'being audited', 140, 160, 21, { fit: 146 });
});

/** Two pages of typing in a laminate pouch, taped up. */
const notice = (id: string, w: number, h: number, ppm: number, paint: (c: C2D, w: number, h: number) => void, tape = '#d9cf9f'): void => art(id, w, h, ppm, (c) => {
  box(c, '#c9d2d0', 6, 6, w - 12, h - 12, 8);
  box(c, WHITE, 14, 14, w - 28, h - 28);
  paint(c, w, h);
  poly(c, 'rgba(255,255,255,.22)', w * 0.62, 14, w * 0.86, 14, w * 0.5, h - 14, w * 0.3, h - 14);
  for (const [x, y, a] of [[24, 18, -0.7], [w - 24, 18, 0.7], [24, h - 18, 0.7], [w - 24, h - 18, -0.7]] as const) { c.save(); c.translate(x, y); c.rotate(a); box(c, tape, -30, -9, 60, 18); box(c, 'rgba(120,90,30,.18)', -30, 5, 60, 4); c.restore(); }
});
notice('notice-lift', 420, 594, 900, (c, w, h) => {
  crest(c, 64, 70, 58, INK, WHITE);
  text(c, INK, 'Estates Directorate', 106, 66, 15); text(c, INK, 'Form LR-9, sheet 1 of 1', 106, 90, 12);
  text(c, FIRE, 'The lift is', w / 2, 158, 40, { align: 'center', weight: 0.17 });
  text(c, FIRE, 'under review', w / 2, 214, 40, { align: 'center', weight: 0.17 });
  text(c, INK, 'Service will resume when the review ends.', w / 2, 248, 12, { align: 'center' });
  text(c, INK, 'The review will end when service resumes.', w / 2, 270, 12, { align: 'center' });
  box(c, '#d8dcd6', 34, 288, w - 68, 24);
  for (const [s, x] of [['Year', 44], ['Finding', 108], ['Initials', 308]] as const) text(c, INK, s, x, 305, 11);
  const hand = '#27408b';
  for (let i = 0; i < 11; i++) {
    const y = 330 + i * 19;
    line(c, 'rgba(28,37,40,.35)', 1, 34, y + 5, w - 34, y + 5);
    text(c, hand, String(i + 1), 48, y, 11, { slant: 0.2 });
    text(c, hand, ['Review', 'Continue', 'Continue', 'Continue', 'Lift found', 'Continue', 'Continue', 'Key requested', 'Key refused', 'Continue', 'Continue'][i]!, 108, y, 11, { slant: 0.25 });
    text(c, hand, ['H.P.', 'H.P.', 'H.P.', 'H.P.', 'H.P.', 'D.L.', 'D.L.', 'D.L.', 'D.L.', 'O.M.', 'O.M.'][i]!, 312, y, 11, { slant: 0.3 });
  }
  for (const x of [96, 296]) line(c, 'rgba(28,37,40,.35)', 1, x, 288, x, 526);
  text(c, INK, 'Please use the stairs. The stairs are fine.', w / 2, 556, 12, { align: 'center' });
});
notice('notice-number', 300, 380, 1050, (c, w) => {
  box(c, GROUND, 14, 14, w - 28, 62);
  text(c, WHITE, 'Please take a number', w / 2, 54, 19, { align: 'center', fit: w - 60 });
  let y = 118;
  for (const [n, s] of [['1', 'Take a number.'], ['2', 'Sit down.'], ['3', 'Wait until your number is shown.'], ['4', 'If your number is not shown, take a number.']] as const) { text(c, GROUND, n, 34, y, 22, { weight: 0.18 }); y = para(c, INK, s, 66, y, 16, w - 100, { lead: 1.6 }) + 18; }
});
/** The cleaner's store under the stairs, and what is behind its screen. */
notice('notice-schedule', 300, 400, 1050, (c, w, h) => {
  box(c, GROUND, 14, 14, w - 28, 50);
  text(c, WHITE, 'Cleaning schedule', w / 2, 47, 18, { align: 'center', fit: w - 60 });
  for (const [i, [d, a, r]] of ([['Mon', 'Stairs', 'Done'], ['Tue', 'Stairs, again', 'Done'], ['Wed', 'Server room', 'No key'], ['Thu', 'Lobby floor', 'Blood'], ['Fri', 'Lobby floor', 'See Thu'], ['Sat', 'Conscience', 'Not issued']] as const).entries()) {
    const y = 100 + i * 36;
    text(c, INK, d, 30, y, 14); text(c, INK, a, 78, y, 14, { fit: 120 }); text(c, '#27408b', r, 206, y, 13, { slant: 0.25, fit: 74 });
    line(c, 'rgba(28,37,40,.35)', 1, 28, y + 11, w - 28, y + 11);
  }
  text(c, INK, 'One mop is on order. Please share it.', w / 2, h - 44, 11, { align: 'center' });
});
notice('notice-screen', 300, 380, 1050, (c, w, h) => {
  box(c, FIRE, 14, 14, w - 28, 50);
  text(c, WHITE, 'Temporary screen', w / 2, 47, 18, { align: 'center', fit: w - 60 });
  let y = 104;
  for (const s of ['Fitted for one week, eleven years ago.', 'There is nothing behind it.', 'If you hear a kettle, it is the pipes.', 'Do not lean on, move, or ask about the screen.']) y = para(c, INK, s, 32, y, 14.5, w - 64) + 12;
  text(c, '#6a7375', 'Estates Directorate', w / 2, h - 34, 10, { align: 'center' });
});
art('den-suite', 620, 300, 760, (c, w, h) => {
  // The side of a carton, cut with a kitchen knife.
  poly(c, '#d9b07a', 6, 12, w * 0.4, 4, w - 8, 10, w - 3, h - 16, w * 0.6, h - 5, 9, h - 9);
  for (let i = 0; i < 26; i++) line(c, 'rgba(70,44,16,.10)', 2, 8, 14 + i * 11, w - 8, 12 + i * 11);
  text(c, '#221a12', 'Wellness suite', w / 2, 108, 62, { align: 'center', weight: 0.15, slant: 0.06, fit: w - 60 });
  text(c, '#221a12', 'Capacity: 1 (me)', w / 2, 176, 34, { align: 'center', slant: 0.1, fit: w - 80 });
  text(c, '#8d1f16', 'If you found it, take one. I was never here.', w / 2, 240, 22, { align: 'center', slant: 0.12, fit: w - 60 });
});
art('den-tally', 330, 420, 900, (c, w, h) => {
  box(c, '#e6dfc8', 0, 0, w, h);
  text(c, '#2b2620', 'Days nobody has', 20, 46, 24, { slant: 0.08, fit: w - 40 });
  text(c, '#2b2620', 'asked where I am', 20, 78, 24, { slant: 0.08, fit: w - 40 });
  for (let r = 0; r < 7; r++) for (let k = 0; k < 5; k++) {
    const x = 26 + k * 58, y = 108 + r * 36;
    for (let i = 0; i < 4; i++) line(c, '#2b2620', 2.4, x + i * 10 + ((r * 3 + i + k) % 3), y, x + i * 10 - 1, y + 25);
    line(c, '#2b2620', 2.4, x - 5, y + 19, x + 38, y + 5);
  }
  text(c, '#8d1f16', 'Stopped counting: 4,015', 20, h - 24, 18, { slant: 0.12, fit: w - 40 });
});
art('den-certificate', 420, 300, 900, (c, w, h) => {
  box(c, '#efe9d6', 0, 0, w, h);
  c.strokeStyle = '#8d6a2e'; c.lineWidth = 5; c.strokeRect(12, 12, w - 24, h - 24);
  crest(c, w / 2, 62, 58, '#8d6a2e', '#efe9d6');
  text(c, INK, 'Certificate of non-existence', w / 2, 124, 22, { align: 'center', fit: w - 60 });
  let y = 160;
  for (const s of ['This room is not on the plan.', 'If you are standing in it, neither are you.']) { text(c, INK, s, w / 2, y, 14, { align: 'center', fit: w - 60 }); y += 24; }
  text(c, '#27408b', 'O. Mott, Plans', w - 40, h - 34, 15, { align: 'right', slant: 0.3 });
});
art('stock-polish', 120, 130, 700, (c, w, h) => { box(c, '#ebe0bd', 0, 0, w, h); box(c, FIRE, 0, 0, w, 34); text(c, WHITE, 'Floor polish', w / 2, 23, 14, { align: 'center', fit: w - 12 }); text(c, INK, 'For floors that', w / 2, 66, 11, { align: 'center' }); text(c, INK, 'have earned it', w / 2, 84, 11, { align: 'center' }); text(c, INK, '10 litres', w / 2, 114, 10, { align: 'center' }); });
art('stock-bleach', 66, 90, 800, (c, w, h) => { box(c, '#1d3f86', 0, 0, w, h); text(c, WHITE, 'Bleach', w / 2, 32, 14, { align: 'center', fit: w - 10 }); text(c, WHITE, 'Not a', w / 2, 58, 10, { align: 'center' }); text(c, WHITE, 'drink', w / 2, 72, 10, { align: 'center' }); });

for (const [id, colour, title, lines] of [
  ['sheet-drill', '#f6f1df', 'Fire drill', ['Tuesday, 10.00.', 'If there is a fire', 'on Tuesday, please', 'treat it as the drill.']],
  ['sheet-mug', '#f3dc7a', 'Lost: one mug', ['White. Chipped.', 'Says "Best Auditor".', 'No questions asked.', 'One form.']],
  ['sheet-rota', '#dfe9ee', 'Kettle rota', ['Mon: Harrow', 'Tue: Harrow', 'Wed: Harrow', 'Thu: Appeal (Harrow)', 'Fri: Harrow']],
  ['sheet-leaving', '#f2cfd0', 'Leaving do', ['For Osric, 40 years.', 'Break room, 4 minutes.', 'Cake is by quota.']],
  ['sheet-suggest', '#d9e8cf', 'Your suggestions', ['We asked.', 'You suggested.', 'We have your names.']],
  ['sheet-toner', '#f6f1df', 'Toner', ['One per floor.', 'Per year.', 'It is not make-up.', 'We know who you are.']],
  ['sheet-copies', '#dfe9ee', 'How to copy', ['1. Copy the form.', '2. File the copy.', '3. Copy the filing.', '4. Go to 1.']],
  ['sheet-jam', '#f3dc7a', 'Paper jam', ['Do not pull.', 'Do not push.', 'Do not discuss it', 'near the machine.']],
  ['sheet-ticket', '#f6f1df', 'Open tickets', ['Yours: 4,112', 'Closed: 0', 'Average wait: yes']],
  ['sheet-password', '#f2cfd0', 'Passwords', ['Must be secret.', 'Must be filed with us.', 'Must be "Compliance1".']],
  ['sheet-off', '#d9e8cf', 'Off and on', ['Have you tried it?', 'We have not.', 'Please tell us', 'what happens.']],
] as const) art(id, 210, 270, 820, (c, w, h) => {
  box(c, colour, 0, 0, w, h);
  text(c, INK, title, 16, 52, 23, { weight: 0.17, fit: w - 32 });
  line(c, INK, 2, 16, 66, w - 16, 66);
  lines.forEach((s, i) => text(c, INK, s, 16, 104 + i * 27, 13.5, { fit: w - 32 }));
  crest(c, w - 30, h - 32, 32, 'rgba(28,37,40,.6)', colour);
  disc(c, FIRE, w / 2, 11, 6); disc(c, '#ee7768', w / 2 - 2, 9, 2);
});

art('sorter-card', 270, 56, 900, (c, w, h) => { box(c, '#1d2224', 0, 0, w, h); text(c, '#d8d4c6', 'Collator', 12, 26, 17); text(c, '#8fa09c', 'Out of order since order', 12, 45, 10, { fit: w - 24 }); });
/** Framed, in the rooms of those who matter. */
art('charter', 820, 1080, 440, (c, w, h) => {
  box(c, '#e8dfc4', 0, 0, w, h);
  c.strokeStyle = '#7c2018'; c.lineWidth = 7; c.strokeRect(38, 38, w - 76, h - 76);
  c.lineWidth = 2; c.strokeRect(50, 50, w - 100, h - 100);
  crest(c, w / 2, 170, 150, '#7c2018', '#e8dfc4');
  text(c, INK, 'Regional Charter', w / 2, 330, 62, { align: 'center', weight: 0.15, fit: w - 160 });
  let y = 410;
  for (const s of ['The Office shall serve the public, wherever the public is found.', 'The public shall be found.', 'All that is not forbidden is awaiting a form.', 'This charter may be read on request. Requests are not read.']) y = para(c, '#2f2a22', s, 110, y, 30, w - 220) + 26;
  line(c, INK, 2, 110, h - 170, 380, h - 170);
  text(c, '#27408b', 'A. Harrow', 130, h - 184, 38, { slant: 0.3 });
  text(c, '#5b5444', 'For the Galactic Council', 110, h - 134, 20);
  disc(c, '#8d1f16', w - 190, h - 170, 58); disc(c, '#a92c20', w - 190, h - 172, 46); crest(c, w - 190, h - 172, 56, '#7c1a12', '#a92c20');
});
art('picture-office', 1100, 700, 400, (c, w, h) => {
  // The building in a good year, by someone who was paid by the hour.
  for (let i = 0; i < 20; i++) box(c, `rgb(${92 + i * 6},${112 + i * 5},${128 + i * 2})`, 0, (i * h * 0.72) / 20, w, h * 0.04);
  for (const [x, y, r] of [[180, 140, 60], [250, 120, 80], [330, 145, 56], [860, 100, 50], [930, 92, 66]] as const) disc(c, '#c3c4bb', x, y, r);
  poly(c, '#4c5f63', 0, 400, 120, 330, 240, 372, 380, 300, 560, 380, 700, 322, 900, 380, 1100, 316, 1100, 520, 0, 520);
  box(c, '#5d6e48', 0, 500, w, h - 500);
  poly(c, '#b8a988', 470, 700, 525, 520, 585, 520, 690, 700);
  poly(c, '#c9b48e', 240, 270, 820, 270, 820, 524, 240, 524); poly(c, '#8f7d60', 820, 270, 930, 300, 930, 516, 820, 524);
  box(c, '#7a6a50', 232, 258, 596, 16);
  for (let r = 0; r < 2; r++) for (let i = 0; i < 9; i++) box(c, (r + i) % 4 ? '#3c4d57' : '#f0cf82', 262 + i * 62, 300 + r * 104, 42, 60);
  box(c, '#3c2c20', 524, 440, 62, 84);
  for (const [x, s] of [[110, 1], [180, 0.8], [990, 1.1], [1050, 0.8]] as const) { box(c, '#4a3524', x - 5 * s, 470, 10 * s, 70 * s); disc(c, '#3f5634', x, 450, 48 * s); disc(c, '#57713f', x - 12 * s, 436, 32 * s); }
  for (let i = 0; i < 240; i++) line(c, i % 2 ? 'rgba(255,244,214,.07)' : 'rgba(40,30,16,.07)', 3, (i * 173) % w, (i * 97) % h, ((i * 173) % w) + 46, ((i * 97) % h) + ((i % 5) - 2) * 5);
  text(c, '#e8dfc4', 'O. Mott', w - 130, h - 26, 22, { slant: 0.3 });
});
art('chart-staff', 1100, 700, 460, (c, w, h) => {
  box(c, '#e9e4d2', 0, 0, w, h);
  text(c, INK, 'Who to ask', w / 2, 74, 44, { align: 'center', weight: 0.15 });
  const card = (x: number, y: number, who: string, what: string, ink = GROUND): void => {
    box(c, ink, x - 122, y - 38, 244, 76); box(c, '#f7f3e6', x - 118, y - 34, 236, 68);
    text(c, INK, who, x, y - 4, 20, { align: 'center', fit: 220 }); text(c, '#6a7375', what, x, y + 22, 14, { align: 'center', fit: 220 });
  };
  const wire = (...p: number[]): void => { for (let i = 0; i + 3 < p.length; i += 2) line(c, '#56605f', 3, p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!); };
  for (const x of [160, 420, 680, 940]) wire(550, 180, 550, 250, x, 250, x, 340);
  for (const x of [160, 420, 680]) wire(x, 340, x, 500);
  // Everyone answers to someone, and in the end to a post that is vacant.
  wire(160, 500, 160, 600, 940, 600, 940, 340); wire(420, 500, 420, 600); wire(680, 500, 680, 600);
  card(550, 160, 'The Director', 'By appointment', '#8d6a2e');
  card(160, 340, 'Records', 'Ask Copying'); card(420, 340, 'Copying', 'Ask Supply'); card(680, 340, 'Supply', 'Ask Records'); card(940, 340, 'Vacant', 'Ask here', FIRE);
  card(160, 500, 'Under-records', 'Ask above'); card(420, 500, 'Under-copying', 'Ask above'); card(680, 500, 'Under-supply', 'Ask above');
  text(c, '#6a7375', 'Form 12. Correct at the time of going wrong.', w / 2, h - 32, 16, { align: 'center' });
});

// -------------------------------------------------------------------------------------------------
// Displays: the only things here that make their own light
// -------------------------------------------------------------------------------------------------

const seven = (c: C2D, on: string, off: string, digit: number, x: number, y: number, h: number): void => {
  const w = h * 0.52, t = h * 0.12, lit = [0x77, 0x24, 0x5d, 0x6d, 0x2e, 0x6b, 0x7b, 0x25, 0x7f, 0x6f][digit]!;
  const bar = (k: number, bx: number, by: number, flat: boolean): void => {
    c.save(); c.translate(x + bx + (h / 2 - by) * 0.09, y + by);
    const l = (flat ? w : h / 2) - t * 1.25, a = t / 2, colour = lit & k ? on : off;
    if (flat) poly(c, colour, -l / 2 - a, 0, -l / 2, -a, l / 2, -a, l / 2 + a, 0, l / 2, a, -l / 2, a); else poly(c, colour, 0, -l / 2 - a, a, -l / 2, a, l / 2, 0, l / 2 + a, -a, l / 2, -a, -l / 2);
    c.restore();
  };
  bar(1, w / 2, 0, true); bar(8, w / 2, h / 2, true); bar(64, w / 2, h, true);
  bar(2, 0, h * 0.25, false); bar(4, w, h * 0.25, false); bar(16, 0, h * 0.75, false); bar(32, w, h * 0.75, false);
};
art('led-serving', 1300, 420, 420, (c, w, h) => {
  box(c, '#0c0606', 0, 0, w, h);
  for (let i = 0; i < 4; i++) seven(c, '#ff3a1c', '#2a0d0a', 0, 610 + i * 162, 92, 236);
  text(c, '#ff3a1c', 'Now', 70, 184, 82, { weight: 0.12 }); text(c, '#ff3a1c', 'serving', 70, 318, 82, { weight: 0.12, fit: 470 });
});
/** What the meeting rooms' screens have been left on. */
art('slide', 2280, 1180, 270, (c, w, h) => {
  box(c, '#cfd6d4', 0, 0, w, h); box(c, GROUND, 0, 0, w, 190);
  crest(c, 110, 95, 120, '#cfd6d4', GROUND);
  text(c, '#e4e9e6', 'Decisions per meeting', 210, 128, 84);
  for (let i = 0; i < 6; i++) { const m = [310, 380, 450, 540, 610, 690][i]!; box(c, '#5f7f86', 190 + i * 330, 1010 - m, 150, m); text(c, INK, `Q${i % 4 + 1}`, 265 + i * 330, 1090, 50, { align: 'center' }); }
  line(c, '#b8431f', 14, 150, 1003, w - 110, 1003);
  text(c, INK, 'Meetings', 200, 300, 54); box(c, '#5f7f86', 540, 256, 60, 44);
  text(c, INK, 'Decisions', 690, 300, 54); box(c, '#b8431f', 1040, 272, 60, 14);
});
/** Card readers, chargers and ticket machines: a small tired panel. */
art('screen-pay', 300, 170, 800, (c, w, h) => {
  box(c, '#1b3a34', 0, 0, w, h);
  text(c, '#bfe0c0', 'Please pay', 20, 52, 26); text(c, '#bfe0c0', 'before you park.', 20, 88, 17);
  text(c, '#bfe0c0', 'Card, coin or statement', 20, 136, 12.5);
});
art('screen-charge', 300, 260, 640, (c, w, h) => {
  box(c, '#18222b', 0, 0, w, h);
  text(c, '#cbd8dc', 'Charger free', 24, 58, 25, { fit: w - 48 }); text(c, '#cbd8dc', 'Charging is not.', 24, 98, 20, { fit: w - 48 });
  c.strokeStyle = '#8fb8a0'; c.lineWidth = 6; c.strokeRect(70, 140, 140, 70); box(c, '#8fb8a0', 212, 160, 14, 30); box(c, '#8fb8a0', 80, 150, 34, 50);
});

// -------------------------------------------------------------------------------------------------
// Outside: enamel, pressed metal and paint
// -------------------------------------------------------------------------------------------------

/** A pressed plate with a rolled rim, screwed on at the corners and left out in the rain. */
const enamel = (id: string, w: number, h: number, ppm: number, rust: number, paint: (c: C2D, w: number, h: number) => void, ground = WHITE): void => art(id, w, h, ppm, c => {
  const at = screws(w, h, Math.min(w, h) * 0.065), r = Math.min(w, h) * 0.022;
  box(c, ground, 0, 0, w, h);
  paint(c, w, h);
  wear(c, w, h, seedOf(id), rust, at);
  heads(c, at, r);
});
enamel('volts', 700, 900, 520, 1, (c, w) => {
  hazard(c, 'flash', w / 2, 300, 440);
  text(c, INK, 'Danger', w / 2, 634, 84, { align: 'center', weight: 0.18 });
  text(c, INK, 'High voltage', w / 2, 730, 56, { align: 'center', fit: 580 });
  text(c, INK, 'Qualified persons only.', w / 2, 796, 27, { align: 'center' });
  text(c, INK, 'Bring your certificate.', w / 2, 838, 27, { align: 'center' });
}, WARN);
enamel('loading', 1000, 560, 480, 0.9, (c, w) => {
  text(c, ORDER, 'Loading only', w / 2, 190, 92, { align: 'center', weight: 0.17, fit: 860 });
  line(c, ORDER, 8, 60, 232, w - 60, 232);
  text(c, INK, 'Goods must be signed for before arrival.', w / 2, 312, 34, { align: 'center', fit: 880 });
  text(c, INK, 'No waiting. No unloading.', w / 2, 384, 34, { align: 'center' });
  text(c, INK, 'Estates Directorate, notice D/6', w / 2, 478, 24, { align: 'center' });
});
/** On the street's furniture and the plant: stuck or riveted on once and never looked at again. */
enamel('skip-waste', 620, 360, 640, 1, (c, w) => {
  text(c, '#1d5a34', 'General waste', 34, 92, 60, { weight: 0.17, fit: 552 });
  box(c, '#1d5a34', 34, 118, w - 68, 7);
  text(c, INK, 'No liquids. No ashes. No minutes of meetings.', 34, 178, 24, { fit: 552 });
  text(c, INK, 'If the lid will not close, waste less.', 34, 226, 24, { fit: 552 });
  text(c, GREY, 'Estates Directorate, notice D/7', 34, 310, 18);
  crest(c, w - 62, 296, 58, '#1d5a34', WHITE);
});
enamel('skip-paper', 620, 360, 640, 0.8, (c, w) => {
  text(c, WHITE, 'Paper only', 34, 92, 60, { weight: 0.17, fit: 420 });
  box(c, WHITE, 34, 118, w - 68, 7);
  text(c, WHITE, 'Rejected applications in the left slot.', 34, 178, 24, { fit: 552 });
  text(c, WHITE, 'Approved applications: slot not required.', 34, 226, 24, { fit: 552 });
  text(c, '#b9c9dd', 'Reused as new application forms.', 34, 310, 18);
  crest(c, w - 62, 296, 58, WHITE, ORDER);
}, ORDER);
art('crate', 420, 300, 900, (c, w, h) => {
  box(c, '#cfc4a4', 0, 0, w, h);
  box(c, INK, 10, 10, w - 20, 50);
  text(c, '#cfc4a4', 'Office of Societal Compliance', w / 2, 44, 21, { align: 'center', fit: 380 });
  text(c, INK, 'Contents: crates', 22, 116, 36, { weight: 0.15, fit: 376 });
  text(c, INK, 'Do not open until inspected.', 22, 160, 20);
  text(c, INK, 'Do not inspect unopened.', 22, 192, 20);
  text(c, '#8c1d18', 'Fragile', 22, 264, 48, { weight: 0.18 });
  text(c, GREY, 'Form 12-C', w - 22, 264, 18, { align: 'right' });
  wear(c, w, h, 7, 1);
});
art('case', 360, 200, 900, (c, w, h) => {
  box(c, '#c9c5ae', 0, 0, w, h);
  text(c, INK, 'Confiscated goods', 18, 46, 28, { weight: 0.16, fit: 324 });
  box(c, INK, 18, 60, w - 36, 4);
  text(c, INK, 'Return to sender:', 18, 98, 20); text(c, INK, 'sender detained.', 18, 126, 20);
  text(c, GREY, 'Evidence store, bay 4', 18, 176, 16);
  wear(c, w, h, 23, 1);
});
art('bin', 150, 190, 900, (c, w, h) => {
  box(c, '#d9d5c6', 0, 0, w, h);
  box(c, PLANT, 6, 6, w - 12, 62);
  text(c, WHITE, 'Litter', w / 2, 48, 32, { align: 'center', weight: 0.16 });
  text(c, INK, 'Not for', w / 2, 104, 19, { align: 'center' });
  text(c, INK, 'complaints.', w / 2, 134, 19, { align: 'center' });
  text(c, GREY, 'See Form 12.', w / 2, 168, 12, { align: 'center' });
  wear(c, w, h, 41, 0.9);
});
for (let n = 1; n <= 6; n++) art(`lamp-${n}`, 110, 170, 900, (c, w, h) => {
  box(c, '#e7e3d3', 0, 0, w, h);
  box(c, WARN, 0, 0, w, 30);
  text(c, INK, 'Lamp', w / 2, 60, 18, { align: 'center' });
  text(c, INK, `9/${n}`, w / 2, 108, 38, { align: 'center', weight: 0.17 });
  text(c, INK, 'Report', w / 2, 134, 11, { align: 'center' }); text(c, INK, 'darkness.', w / 2, 151, 11, { align: 'center' });
  wear(c, w, h, 50 + n, 0.8);
});
art('banner', 520, 1300, 380, (c, w, h) => {
  box(c, '#0c4d52', 0, 0, w, h);
  box(c, '#d9a441', 0, 0, w, 26); box(c, '#d9a441', 0, h - 26, w, 26);
  crest(c, w / 2, 300, 300, WHITE, '#0c4d52');
  text(c, WHITE, 'Compliance', w / 2, 640, 66, { align: 'center', weight: 0.16, fit: w - 60 });
  text(c, WHITE, 'Week', w / 2, 748, 92, { align: 'center', weight: 0.17 });
  line(c, '#d9a441', 6, 90, 810, w - 90, 810);
  text(c, '#f0dcae', 'All year.', w / 2, 910, 56, { align: 'center' });
  text(c, '#a9c6c4', 'Attendance is noted.', w / 2, 1180, 32, { align: 'center', fit: w - 70 });
  wear(c, w, h, 77, 0.5);
});
enamel('parcels', 900, 420, 520, 0.8, (c, w) => {
  text(c, WHITE, 'Parcels', 60, 160, 84, { weight: 0.17 });
  text(c, WHITE, 'Ring bell. Leave bell.', 60, 250, 40); text(c, WHITE, 'Unclaimed items are claimed by Friday.', 60, 324, 32, { fit: w - 120 });
}, '#26525a');
enamel('loitering', 640, 460, 700, 0.9, (c, w) => {
  text(c, '#8c1d18', 'No loitering', w / 2, 140, 62, { align: 'center', weight: 0.18, fit: 540 });
  text(c, INK, 'Waiting is permitted', w / 2, 220, 33, { align: 'center' }); text(c, INK, 'with a valid ticket.', w / 2, 272, 33, { align: 'center' });
  text(c, INK, 'Bye-law 9', w / 2, 366, 24, { align: 'center' });
});
enamel('queue', 1500, 520, 460, 0.6, (c, w) => {
  text(c, '#1f4a52', 'Please queue from this point', w / 2, 210, 88, { align: 'center', fit: 1340 });
  text(c, '#1f4a52', 'This point may move', w / 2, 356, 62, { align: 'center' });
});
enamel('ticket-office', 1700, 330, 420, 0.5, (c, w) => {
  text(c, WHITE, 'Car park tickets', 330, 218, 116, { fit: 1290 });
  box(c, WHITE, 70, 55, 220, 220, 24); text(c, ORDER, 'P', 180, 236, 142, { align: 'center', weight: 0.2 });
}, ORDER);
enamel('tariff', 1000, 1400, 360, 0.6, (c, w) => {
  box(c, ORDER, 0, 0, w, 270);
  box(c, WHITE, 64, 58, 154, 154, 16); text(c, ORDER, 'P', 141, 184, 98, { align: 'center', weight: 0.2 });
  text(c, WHITE, 'Tariff', 262, 142, 72, { weight: 0.17 }); text(c, WHITE, 'All days, all hours', 262, 208, 34);
  for (const [i, [a, b]] of ([['Up to 1 hour', '3.00'], ['Up to 2 hours', '9.00'], ['Up to 3 hours', '27.00'], ['Over 3 hours', 'Ask'], ['Staff', 'Double'], ['Lost ticket', 'Assessed'], ['Found ticket', 'Assessed']] as const).entries()) {
    text(c, INK, a, 70, 372 + i * 104, 50); text(c, INK, b, w - 70, 372 + i * 104, 50, { align: 'right' });
    line(c, 'rgba(28,37,40,.3)', 3, 70, 402 + i * 104, w - 70, 402 + i * 104);
  }
  text(c, INK, 'Pay before returning to your vehicle.', 70, 1140, 34, { fit: w - 140 });
  text(c, INK, 'Pay again if you cannot find it.', 70, 1198, 34); text(c, INK, 'Operated by Regional Office 9', 70, 1296, 26);
});
enamel('pay-here', 440, 300, 800, 0.6, (c, w) => {
  text(c, ORDER, 'Pay here', w / 2, 128, 60, { align: 'center', weight: 0.17, fit: 370 });
  text(c, ORDER, 'Then keep the ticket', w / 2, 190, 23, { align: 'center' }); text(c, ORDER, 'for as long as you live', w / 2, 226, 23, { align: 'center' });
});
enamel('height', 2600, 300, 400, 0.4, (c, w, h) => {
  for (const s of [0, 1]) for (let i = -1; i < 6; i++) { const x = s * (w - 520) + i * 104; c.save(); c.beginPath(); c.rect(s * (w - 520), 0, 520, h); c.clip(); poly(c, INK, x, h, x + 52, h, x + 152, 0, x + 100, 0); c.restore(); }
  text(c, INK, 'Max height 2.8 m', w / 2, 198, 104, { align: 'center', weight: 0.17, fit: 1420 });
}, WARN);
enamel('level-roof', 1500, 400, 440, 0.4, (c, w) => { arrow(c, 190, 200, 210, ORDER, 0); text(c, ORDER, 'Roof parking', 360, 246, 96, { fit: w - 440 }); });
enamel('level-1', 1500, 400, 440, 0.4, (c, w) => { arrow(c, 190, 200, 210, ORDER, 0); text(c, ORDER, 'Level 1 · Roof', 360, 246, 96, { fit: w - 440 }); });
/** On a post: the round one, the triangle and the blue square. */
art('road-5', 600, 600, 520, (c, w) => { disc(c, '#b7201c', w / 2, w / 2, w / 2); disc(c, WHITE, w / 2, w / 2, 222); text(c, INK, '5', w / 2, 422, 250, { align: 'center', weight: 0.17 }); wear(c, w, w, 5, 0.6, [[300, 60], [300, 540]]); });
art('road-no-entry', 600, 600, 520, (c, w) => { disc(c, WHITE, w / 2, w / 2, w / 2); disc(c, '#b7201c', w / 2, w / 2, 286); box(c, WHITE, 90, 245, 420, 110, 8); wear(c, w, w, 6, 0.7, [[300, 60], [300, 540]]); });
enamel('road-park', 600, 760, 480, 0.6, (c, w) => { text(c, WHITE, 'P', w / 2, 470, 340, { align: 'center', weight: 0.19 }); text(c, WHITE, 'Car park', w / 2, 612, 62, { align: 'center' }); arrow(c, w / 2, 682, 76, WHITE, 1); }, ORDER);
enamel('archive', 5200, 1150, 180, 0.7, (c, w) => {
  crest(c, 480, 575, 760, '#e8dfc4', '#4a2219');
  text(c, '#e8dfc4', 'Records archive', 980, 560, 340, { fit: 3900 }); text(c, '#e8dfc4', 'Documents enter by the north door', 990, 860, 160, { fit: 3880 });
}, '#4a2219');
/** The service gates along the edges of the site. */
export const GATES = ['Goods in', 'Goods out', 'Returned goods', 'Refused goods', 'Plant and machinery', 'Fleet vehicles', 'Confidential waste', 'Waste', 'Transit depot', 'Car park exit'] as const;
for (const [i, s] of GATES.entries()) art(`gate-${i}`, 5400, 900, 100, (c, w, h) => {
  box(c, '#e6e0cd', 0, 0, w, h); box(c, '#28343a', 0, 0, 900, h);
  text(c, '#e6e0cd', String(i + 1), 450, 660, 440, { align: 'center', weight: 0.18 }); text(c, '#28343a', s, 1100, 600, 330, { fit: w - 1300 });
  wear(c, w, h, 40 + i, 1, [[1000, 90], [w - 90, 90]]);
});

// -------------------------------------------------------------------------------------------------
// The street
// -------------------------------------------------------------------------------------------------

enamel('street-name', 1300, 300, 560, 0.6, (c, w) => { text(c, INK, 'Provisional Street', w / 2, 166, 92, { align: 'center', fit: 1160 }); text(c, '#8c1d18', 'District 9', w / 2, 246, 38, { align: 'center' }); });
art('stop-flag', 520, 700, 640, (c, w, h) => {
  box(c, '#e6b321', 0, 0, w, h); box(c, INK, 0, 470, w, h - 470);
  pictogram(c, 'bus', w / 2, 180, 260, INK); text(c, INK, 'Stop 9', w / 2, 430, 68, { align: 'center', weight: 0.17 });
  text(c, WHITE, '9', 60, 590, 72); text(c, WHITE, '9A', 200, 590, 72); text(c, WHITE, '99', 370, 590, 72); text(c, WHITE, 'On request', w / 2, 656, 26, { align: 'center' });
});
art('timetable', 620, 880, 620, (c, w, h) => {
  box(c, WHITE, 0, 0, w, h); box(c, '#e6b321', 0, 0, w, 110);
  text(c, INK, 'Stop 9: Regional Office 9', 30, 52, 27, { fit: 560 }); text(c, INK, 'District Transit. Times are approximate.', 30, 88, 15);
  for (const [r, [route, to]] of ([['9', 'Civic Terminus'], ['9A', 'Civic Terminus, avoiding the centre'], ['99', 'Not in service']] as const).entries()) {
    const y = 140 + r * 214;
    box(c, INK, 30, y, 74, 38); text(c, WHITE, route, 67, y + 28, 19, { align: 'center' }); text(c, INK, to, 120, y + 28, 18);
    for (let i = 0; i < 5; i++) {
      const hour = 6 + i * 3, yy = y + 70 + i * 25;
      if (i % 2) box(c, '#ecebe2', 30, yy - 17, w - 60, 25);
      text(c, INK, String(hour).padStart(2, '0'), 40, yy, 13, { weight: 0.18 });
      if (r === 2) text(c, INK, 'Not in service', 100, yy, 13);
      else for (let j = 0; j < 6; j++) text(c, INK, String((j * 10 + r * 4 + i * 3) % 60).padStart(2, '0'), 100 + j * 80, yy, 13);
    }
  }
  text(c, INK, 'If your bus has not come, it has been.', 30, 812, 17); text(c, INK, 'Complaints: board the 99.', 30, 846, 17);
});

/** A shop's own hand: what a signwriter or a printer would set it in, from faces every machine has. */
const type = (c: C2D, colour: string, font: string, s: string, x: number, y: number, fit = 0, align: CanvasTextAlign = 'center'): void => {
  c.font = font; c.fillStyle = colour; c.textAlign = align; c.textBaseline = 'alphabetic';
  if (fit) c.fillText(s, x, y, fit); else c.fillText(s, x, y);
};
const SERIF = 'Georgia, "Times New Roman", serif', ROMAN = 'Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif', HEAVY = '"Arial Black", Impact, "Helvetica Neue", sans-serif', PLAIN = '"Trebuchet MS", Verdana, sans-serif';
export interface Shop { /** How the name is made. */ kind: 'painted' | 'cut' | 'panel' | 'neon'; name: string; ground: readonly [number, number, number]; trim: readonly [number, number, number]; fascia?: string }
const SW = 8400, SH = 1300;
const fascia = (id: string, ground: string, paint: (c: C2D, w: number, h: number) => void, worn = 0.5): string => { art(id, SW, SH, 135, (c, w, h) => { box(c, ground, 0, 0, w, h); paint(c, w, h); wear(c, w, h, seedOf(id), worn); }); return id; };
const border = (c: C2D, colour: string, m: number, t: number): void => { c.strokeStyle = colour; c.lineWidth = t; c.strokeRect(m, m, SW - 2 * m, SH - 2 * m); };

export const SHOPS: readonly Shop[] = [
  { kind: 'painted', name: 'Pell & Daughter', ground: [0.05, 0.13, 0.09], trim: [0.62, 0.46, 0.18], fascia: fascia('shop-0', '#173a2a', (c, w) => {
    border(c, '#c9a24a', 70, 16); type(c, '#e0c072', `bold 640px ${SERIF}`, 'Pell & Daughter', w / 2 + 340, 740, 5900); type(c, '#e0c072', `italic 270px ${SERIF}`, 'Locks, safes and keys cut', w / 2 + 340, 1090, 5000); pictogram(c, 'key', 900, 650, 1050, '#e0c072'); }) },
  { kind: 'neon', name: 'Late Noodle', ground: [0.035, 0.03, 0.03], trim: [0.5, 0.06, 0.04] },
  { kind: 'cut', name: 'The Gallery', ground: [0.72, 0.71, 0.68], trim: [0.09, 0.09, 0.09] },
  { kind: 'painted', name: 'Ostrow & Co.', ground: [0.07, 0.1, 0.2], trim: [0.7, 0.66, 0.55], fascia: fascia('shop-3', '#1d2a4a', (c, w) => {
    type(c, '#efe6cf', `600px ${ROMAN}`, 'Ostrow & Co.', w / 2, 700, 6800); line(c, '#efe6cf', 12, 1500, 830, w - 1500, 830); type(c, '#efe6cf', `250px ${ROMAN}`, 'STATIONERS · FORMS BOUGHT AND SOLD', w / 2, 1100, 6900); }) },
  { kind: 'panel', name: 'District Transit', ground: [0.75, 0.5, 0.05], trim: [0.05, 0.06, 0.07], fascia: fascia('shop-4', '#e6b321', (c) => {
    box(c, INK, 0, 0, 1500, SH); pictogram(c, 'bus', 750, 650, 980, '#e6b321'); text(c, INK, 'Travel Centre', 1800, 740, 480, { fit: 6200 }); text(c, INK, 'District Transit. Tickets, passes, apologies', 1810, 1050, 170, { fit: 6200 }); }, 0.7) },
  { kind: 'painted', name: 'The Second Counter', ground: [0.3, 0.09, 0.06], trim: [0.75, 0.65, 0.46], fascia: fascia('shop-5', '#6e2a1c', (c, w) => {
    type(c, '#f4e6c6', `italic bold 620px ${SERIF}`, 'The Second Counter', w / 2 + 380, 730, 6100); type(c, '#f4e6c6', `240px ${SERIF}`, 'COFFEE · ROLLS · SOMEWHERE TO WAIT', w / 2 + 380, 1080, 5900); pictogram(c, 'cup', 880, 640, 880, '#f4e6c6'); }) },
  { kind: 'panel', name: 'Threefold Print', ground: [0.78, 0.76, 0.7], trim: [0.06, 0.26, 0.4], fascia: fascia('shop-6', '#f1ede0', (c) => {
    for (const [i, colour] of ['#e08a98', '#ecc93e', '#2f86a8'].entries()) box(c, colour, 260 + i * 190, 220 + i * 150, 640, 560); type(c, INK, `620px ${HEAVY}`, 'Threefold', 1620, 740, 3900, 'left'); type(c, '#2f6f8c', `620px ${HEAVY}`, 'Print', 1800 + Math.min(3900, c.measureText('Threefold').width), 740, 2300, 'left'); type(c, INK, `230px ${PLAIN}`, 'Copies. Copies of copies. While you wait.', 1640, 1070, 6200, 'left'); }, 0.8) },
  { kind: 'panel', name: 'Tidewell Dry Cleaners', ground: [0.1, 0.35, 0.4], trim: [0.8, 0.8, 0.78], fascia: fascia('shop-7', '#e9f0ec', (c, w) => {
    for (let i = 0; i < 9; i++) { c.strokeStyle = '#3d9aa8'; c.lineWidth = 44; c.beginPath(); c.arc(240 + i * 990, 1560, 520, Math.PI * 1.16, Math.PI * 1.84); c.stroke(); } type(c, '#17606d', `bold italic 600px ${PLAIN}`, 'Tidewell Dry Cleaners', w / 2, 610, 7700); type(c, '#c2412a', `bold 220px ${PLAIN}`, 'No questions. One form.', w / 2, 910, 5000); }, 0.9) },
  { kind: 'cut', name: 'Lund Opticians', ground: [0.05, 0.12, 0.15], trim: [0.8, 0.78, 0.72] },
  { kind: 'neon', name: 'The Adjourned', ground: [0.09, 0.03, 0.035], trim: [0.42, 0.3, 0.12] },
];
/** On each door: the hours, and what the shop would say for itself. */
const HOURS: readonly (readonly [string, string, string, string])[] = [
  ['Pell & Daughter', '8.00–5.30', 'Ring for Daughter.', '#173a2a'], ['Late Noodle', '18.00–04.00', 'Cash, or a good reason.', '#8e1a12'], ['The Gallery', 'By appointment', 'Please do not lean on the art or the staff.', '#222222'],
  ['Ostrow & Co.', '9.00–5.00', 'Form 12 is back in stock.', '#1d2a4a'], ['Travel Centre', '9.00–9.09', 'Position closed.', '#25282b'], ['The Second Counter', '7.00–6.00', 'Lobby numbers are not valid here.', '#6e2a1c'],
  ['Threefold Print', '8.30–6.00', 'We keep one.', '#2f6f8c'], ['Tidewell', '8.00–7.00', 'Stains are confidential.', '#17606d'], ['Lund Opticians', '9.00–5.30', 'Eyes tested. Results shared.', '#16303a'], ['The Adjourned', '16.00–late', 'Nothing said here is minuted.', '#4a1518'],
];
for (const [i, [name, hours, line2, colour]] of HOURS.entries()) art(`door-${i}`, 420, 540, 470, (c, w, h) => {
  box(c, colour, 0, 0, w, h); c.strokeStyle = PAPER; c.lineWidth = 5; c.strokeRect(16, 16, w - 32, h - 32);
  text(c, PAPER, name, w / 2, 96, 34, { align: 'center', fit: w - 76 }); text(c, PAPER, i === 9 || i === 1 ? 'Open nightly' : 'Open', w / 2, 176, 28, { align: 'center' });
  text(c, PAPER, hours, w / 2, 250, 38, { align: 'center', fit: w - 76, weight: 0.16 }); para(c, PAPER, line2, 44, 350, 25, w - 88, { align: 'center' });
});
/** Boards that stand out over the pavement. */
const hanging = (id: string, ground: string, ink: string, picture: Pictogram, words: string): void => art(id, 760, 900, 420, (c, w, h) => { box(c, ground, 0, 0, w, h); c.strokeStyle = ink; c.lineWidth = 14; c.strokeRect(30, 30, w - 60, h - 60); pictogram(c, picture, w / 2, 350, 440, ink); type(c, ink, `bold 104px ${SERIF}`, words, w / 2, 740, 620); wear(c, w, h, seedOf(id), 0.8); });
hanging('hang-0', '#173a2a', '#e0c072', 'key', 'Keys cut');
hanging('hang-5', '#6e2a1c', '#f4e6c6', 'cup', 'Coffee');
hanging('hang-8', '#e8e4d6', '#16303a', 'glasses', 'Opticians');
hanging('hang-9', '#4a1518', '#dcb865', 'gavel', 'The Adjourned');

/** On both sides of the van: ink straight onto the cream. */
art('van', 2150, 520, 400, (c, w) => {
  crest(c, 220, 260, 420, GROUND, '#dfd8c2');
  text(c, GROUND, 'Home Visits', 480, 262, 250, { fit: w - 500, weight: 0.17 });
  text(c, GROUND, 'You need not be in.', 486, 432, 118, { fit: w - 520 });
});

/** On the wall by every gas line. */
art('gas', 340, 460, 700, (c, w, h) => {
  box(c, '#f0b71c', 0, 0, w, h); box(c, INK, 16, 16, w - 32, h - 32); box(c, '#f0b71c', 22, 22, w - 44, h - 44);
  poly(c, INK, w / 2, 48, w / 2 + 92, 208, w / 2 - 92, 208); poly(c, '#f0b71c', w / 2, 76, w / 2 + 68, 194, w / 2 - 68, 194);
  poly(c, INK, w / 2 + 4, 98, w / 2 + 30, 152, w / 2 + 20, 184, w / 2 - 20, 184, w / 2 - 30, 156, w / 2 - 12, 138);
  text(c, INK, 'Gas', w / 2, 290, 84, { align: 'center', weight: 0.18 });
  text(c, INK, 'No ignition without', w / 2, 344, 32, { align: 'center', fit: w - 70 });
  text(c, INK, 'an appointment.', w / 2, 380, 32, { align: 'center', fit: w - 70 });
  text(c, INK, 'Form 40-G', w / 2, 424, 22, { align: 'center' });
});

/** What the hoarding carries until the printed pictures are in. */
art('contractor', 900, 260, 480, (c, w, h) => { box(c, '#d8d4c6', 0, 0, w, h); text(c, INK, 'Overlook Outdoor', 40, 104, 58, { fit: w - 80 }); text(c, INK, 'Site 0009. To advertise here, look up.', 40, 178, 32, { fit: w - 80 }); wear(c, w, h, 77, 0.9, screws(w, h, 20)); heads(c, screws(w, h, 20), 8); });

export const ART: Readonly<Record<string, Art>> = all;

// -------------------------------------------------------------------------------------------------
// The sheet
// -------------------------------------------------------------------------------------------------

export const SHEET_W = 4096;
/** Pixels round each picture that repeat its edge, so the smaller sizes of the sheet do not bleed. */
const PAD = 4;
export interface Place { x: number; y: number; w: number; h: number }

export const { places: PLACES, height: SHEET_H } = (() => {
  // Biggest first, each into the free rectangle where it ends highest up the sheet. `free` overlaps itself: every largest gap is in it.
  const places = new Map<string, Place>(), size = (a: Art): [number, number] => [Math.round(a.w * a.ppm), Math.round(a.h * a.ppm)];
  let free: [x0: number, y0: number, x1: number, y1: number][] = [[0, 0, SHEET_W, 1e6]], height = 0;
  for (const [id, a] of Object.entries(all).sort(([, p], [, q]) => Math.max(...size(q)) - Math.max(...size(p)))) {
    const [w, h] = size(a), W = w + 2 * PAD, H = h + 2 * PAD;
    const [x, y] = free.filter(f => f[2] - f[0] >= W && f[3] - f[1] >= H).reduce((m, f) => (f[1] < m[1] || (f[1] === m[1] && f[0] < m[0]) ? f : m));
    const X = x + W, Y = y + H;
    places.set(id, { x: x + PAD, y: y + PAD, w, h });
    height = Math.max(height, Y);
    const cut = free.flatMap((f): typeof free => (x >= f[2] || X <= f[0] || y >= f[3] || Y <= f[1] ? [f]
      : ([[f[0], f[1], x, f[3]], [X, f[1], f[2], f[3]], [f[0], f[1], f[2], y], [f[0], Y, f[2], f[3]]] as typeof free).filter(r => r[2] - r[0] > 40 && r[3] - r[1] > 40)));
    free = cut.filter((r, i) => !cut.some((o, j) => j !== i && o[0] <= r[0] && o[1] <= r[1] && o[2] >= r[2] && o[3] >= r[3] && (j < i || o[0] !== r[0] || o[1] !== r[1] || o[2] !== r[2] || o[3] !== r[3])));
  }
  return { places, height: Math.ceil(height / 4) * 4 };
})();

/** Texture coordinates of a picture: left, bottom, right, top. */
export function uvOf(id: string): [number, number, number, number] {
  const p = PLACES.get(id);
  if (!p) throw new Error(`no picture called ${id}`);
  return [p.x / SHEET_W, 1 - (p.y + p.h) / SHEET_H, (p.x + p.w) / SHEET_W, 1 - p.y / SHEET_H];
}

export function paintSheet(scale: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SHEET_W * scale;
  canvas.height = SHEET_H * scale;
  const c = canvas.getContext('2d')!;
  for (const [id, p] of PLACES) {
    const a = all[id]!;
    // Once a little larger underneath, for the edge, then true.
    for (const grow of [PAD, 0]) {
      c.save();
      c.scale(scale, scale);
      c.beginPath();
      c.rect(p.x - grow, p.y - grow, p.w + 2 * grow, p.h + 2 * grow);
      c.clip();
      c.translate(p.x - grow, p.y - grow);
      c.scale((p.w + 2 * grow) / (a.w * 1000), (p.h + 2 * grow) / (a.h * 1000));
      a.paint(c, a.w * 1000, a.h * 1000);
      c.restore();
    }
  }
  return canvas;
}

/** What every desk in the building is looking at. */
function paintDisplay(): HTMLCanvasElement {
  const canvas = document.createElement('canvas'), w = 1024, h = 576;
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d')!, row = (y: number, a: string, b: string, done: number): void => {
    box(c, '#c3c9c1', 214, y, 786, 50); text(c, INK, a, 230, y + 34, 20); text(c, INK, b, 470, y + 34, 20, { fit: 330 });
    box(c, '#98a39d', 830, y + 17, 150, 16); box(c, GROUND, 830, y + 17, 150 * done, 16);
  };
  box(c, '#a9b2ab', 0, 0, w, h); box(c, '#0d4a4e', 0, 0, w, 58); crest(c, 34, 29, 42, '#d5dbd2', '#0d4a4e');
  text(c, '#d5dbd2', 'Case queue', 72, 40, 24); text(c, '#d5dbd2', '4,118 waiting', w - 24, 40, 20, { align: 'right' });
  box(c, '#8a958f', 0, 58, 190, h - 58);
  for (const [i, s] of ['New', 'Open', 'Reopened', 'Lost', 'Found', 'Lost again'].entries()) { if (i === 2) box(c, '#c3c9c1', 0, 86 + i * 54, 190, 46); text(c, INK, s, 22, 117 + i * 54, 19); }
  for (const [i, [a, b, d]] of ([['27-B/0091', 'Request to make a request', 0.7], ['27-B/0092', 'Appeal against receipt', 0.2], ['27-B/0093', 'Chair, squeaking', 0.95], ['27-B/0094', 'Chair, silent', 0.1], ['27-B/0095', 'Change of tone', 0.45], ['27-B/0096', 'Lift (see 0001)', 0.02], ['27-B/0097', 'Thanks, unsolicited', 0.6]] as const).entries()) row(82 + i * 62, a, b, d);
  box(c, '#0d4a4e', 214, 524, 200, 36); text(c, '#d5dbd2', 'Defer', 314, 549, 18, { align: 'center' });
  return canvas;
}

/** One picture sheet, two materials: ink under the room's light, and the few that are lit from behind. And the desks' monitors. */
export function officePrint(ctx: Ctx): Record<'print' | 'printLit' | 'signPaint' | 'display', () => THREE.Material> {
  const texture = (canvas: HTMLCanvasElement): THREE.CanvasTexture => { const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  let sheet: THREE.CanvasTexture | null = null;
  // 2816 x 2486, 37 MB. At 1 it is 79 MB and no sign looks sharper from a metre off; at a half the small print breaks up.
  const map = (): THREE.CanvasTexture => (sheet ??= texture(paintSheet((ctx.render.textureScale ?? 1) < 1 ? 0.5 : 0.6875)));
  const make = (o: THREE.MeshStandardMaterialParameters): THREE.Material => {
    const m = new THREE.MeshStandardMaterial({ metalness: 0, vertexColors: true, ...o }), p = ctx.render.materials?.patch?.(m);
    return p instanceof THREE.Material ? p : m;
  };
  return {
    print: () => make({ map: map(), roughness: 0.62, alphaTest: 0.5 }),
    // Mostly its own light: the sun on a lit panel would bleach the words.
    printLit: () => make({ map: map(), color: 0x595959, emissiveMap: map(), emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.5, alphaTest: 0.5 }),
    // The lobby's cut letters. Lighter than any real paint, so they read from the doors by night; it only answers the room's light.
    signPaint: () => make({ color: new THREE.Color(1.9, 1.68, 1.24), roughness: 0.55 }),
    display: () => make({ color: 0x050607, emissiveMap: texture(paintDisplay()), emissive: 0xffffff, emissiveIntensity: 0.75, roughness: 0.25 }),
  };
}
