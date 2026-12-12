import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { EventBus } from '../../../core/events';
import type { GameEvents } from '../../../core/contracts';
import { DevFlags } from '../../../core/devflags';
import { mulberry32 } from '../../../core/math';
import type { AiWorld } from '../../aiWorld';
import { BURN_CONCEPTS, burnSpeech, type BurnConcept } from '../../burnt';
import { Comms } from '../comms';
import type { CommsLine } from '../events';
import type { Outpost } from '../index';
import { enlist, Soldier } from '../soldier';
import { OutpostSquad } from '../squad';
import { RULES } from './lines';
import { rowsFor } from './rules';
import { pickBurnRow } from './burnRows';
import { VOICED, VOICES } from './voices';

/** The burn rows, in script order (docs/proposals/burn-lines-script.md). */
const BURN_ROWS = RULES.map((r, i) => ({ r, i })).filter(({ r }) => BURN_CONCEPTS.has(r.concept));
const RADIO_MIN_GAP = 3.2;
const SAME_SHOUT_TEXT_GAP = 15;

function world(hosting = true) {
  const events = new EventBus<GameEvents>();
  const heard: (CommsLine & { at: number })[] = [];
  const soldiers: Soldier[] = [];
  const w = {
    now: 0, player: { position: new THREE.Vector3(0, 0, -10), velocity: new THREE.Vector3(), speed: 0 },
    enemies: { outpost: { doctrine: { radioSilence: false }, soldiers } },
    ctx: { events, player: { health: 100, maxHealth: 100 }, audio: { play: () => {} }, ...(hosting ? {} : { coop: { world: {}, hosting: false } }) },
  } as unknown as AiWorld;
  events.on('comms:line', l => heard.push({ ...l, at: w.now }));
  return { w, events, heard, soldiers, comms: new Comms(w) };
}

let uid = 100;
function burning(squad: OutpostSquad, soldiers: Soldier[], voice: number, over: Record<string, unknown> = { burning: 5 }): Soldier {
  const s = new Soldier();
  squad.join(s);
  s.name = soldiers.length;
  s.desig = soldiers.length;
  s.voice = voice;
  s.state = 'steady';
  const center = new THREE.Vector3(0, 1, 0);
  s.e = {
    id: 'trooper', isBoss: false, machine: false, alive: true, burning: 0, uid: ++uid, maxHealth: 100, yaw: 0, center,
    position: new THREE.Vector3(), def: { voice: { attack: 'x' } }, ...over,
  } as unknown as Soldier['e'];
  enlist(s.e, s);
  soldiers.push(s);
  return s;
}

describe('a burnt man\'s words (the rows)', () => {
  it('has the 36 lines of the approved script, each in all four soldier voices, with a hold as long as the longest take', () => {
    expect(BURN_ROWS).toHaveLength(36);
    const manifest = new Set((JSON.parse(readFileSync('public/audio/chatter/manifest.json', 'utf8')) as { clips: string[] }).clips);
    const count: Record<string, number> = {};
    for (const { r } of BURN_ROWS) {
      count[r.concept] = (count[r.concept] ?? 0) + 1;
      expect(r.criteria.burnt, r.id).toBe(true);
      for (const v of ['t2', 't3', 't4', 't5']) expect(manifest.has(`${r.id}.${v}`), `${r.id}.${v}`).toBe(true);
      expect(r.hold, r.id).toBeGreaterThan(0.6);
      expect(r.hold, r.id).toBeLessThan(5);
    }
    expect(count).toEqual({ burnFire: 10, burnWP: 8, burnDown: 10, burnLast: 8 });
    // Only the radio calls go on the net: 9, 10, 18, 29 to 32 and 34.
    expect(BURN_ROWS.filter(({ r }) => r.radio).map(({ r }) => r.text)).toEqual([
      'Command, I\'m on fire!', 'Command, I\'m burning, I\'m burning!', 'Command, it\'s still burning!', 'Command... this is...',
      'Alpha... Alpha, I\'m...', 'Tell them I\'m sorry.', 'Log me. Log me as lost.', 'Is the line still open?',
    ]);
    expect(BURN_ROWS.find(({ r }) => r.text === 'Somebody shoot me!')).toBeTruthy();
  });

  it('picks a row not said yet first, never his last, never a radio call while the net is busy, and the Alpha row only for Alpha', () => {
    const rows = rowsFor('burnLast', 'garrison');
    const said = new Uint16Array(RULES.length);
    const lastAt = new Float64Array(RULES.length).fill(-Infinity);
    const random = mulberry32(3);
    let last = -1;
    for (let n = 0; n < 200; n++) {
      const radioOpen = n % 3 !== 0;
      const alpha = n % 2 === 0;
      const row = pickBurnRow({ rows, last, radioOpen, flags: { burnt: true, alpha }, fresh: () => true, said, lastAt, random });
      expect(row).toBeGreaterThanOrEqual(0);
      expect(row).not.toBe(last);
      if (!radioOpen) expect(RULES[row]!.radio).toBe(false);
      if (!alpha) expect(RULES[row]!.text.startsWith('Alpha')).toBe(false);
      said[row]!++;
      lastAt[row] = n;
      last = row;
    }
    // A fresh table: the first eight are all different.
    said.fill(0);
    const seen = new Set<number>();
    for (let n = 0; n < 8; n++) {
      const row = pickBurnRow({ rows, last: -1, radioOpen: true, flags: { burnt: true, alpha: true }, fresh: () => true, said, lastAt, random });
      seen.add(row);
      said[row]!++;
    }
    expect(seen.size).toBe(8);
  });
});

describe('a burnt man\'s words (Comms.burnLine)', () => {
  const clips = BURN_ROWS.flatMap(({ r }) => [`${r.id}.t2`, `${r.id}.t3`]);
  beforeEach(() => {
    for (const c of clips) VOICED.clips.add(c);
  });
  afterEach(() => {
    for (const c of clips) VOICED.clips.delete(c);
    DevFlags.burnAudio = true;
  });

  it('says the concept\'s rows in his own voice, never his last line twice, never a sentence again inside its window', () => {
    const { w, heard, soldiers, comms } = world();
    const a = burning(new OutpostSquad(1, 'Alpha', {} as Outpost), soldiers, 0);
    const b = burning(new OutpostSquad(2, 'Bravo', {} as Outpost), soldiers, 1, { burning: 5, burnKind: 'wp' });
    for (let n = 0; n < 300; n++) {
      w.now = n * 1.7;
      const s = n % 2 ? b : a;
      comms.burnLine(n % 2 ? 'burnWP' : 'burnFire', s.e);
    }
    expect(heard.length).toBeGreaterThan(150);
    const lastBy = new Map<unknown, string>();
    const textAt = new Map<string, number>();
    let lastRadio = -Infinity;
    for (const l of heard) {
      const r = RULES[l.row!]!;
      expect(r.concept).toBe(l.enemy === a.e ? 'burnFire' : 'burnWP');
      expect(l.voice).toBe(l.enemy === a.e ? 0 : 1);
      expect(l.clip).toBe(`${r.id}.${VOICES[l.voice!]}`);
      expect(lastBy.get(l.enemy), r.id).not.toBe(r.id);
      lastBy.set(l.enemy, r.id);
      const before = textAt.get(r.text);
      if (before !== undefined) expect(l.at - before, r.text).toBeGreaterThanOrEqual(r.radio ? 45 : SAME_SHOUT_TEXT_GAP);
      textAt.set(r.text, l.at);
      if (r.radio) {
        expect(l.at - lastRadio).toBeGreaterThanOrEqual(RADIO_MIN_GAP);
        lastRadio = l.at;
      }
    }
  });

  it('says them only for a burnt man\'s own words: say() hands a burn concept to burnLine, and the guest, ?burnaudio=0 and no take say nothing', () => {
    const { w, heard, soldiers, comms } = world();
    const s = burning(new OutpostSquad(1, 'Alpha', {} as Outpost), soldiers, 0);
    w.now = 1;
    comms.say('burnFire', s);
    expect(heard.map(l => l.kind)).toEqual(['burnFire']);
    DevFlags.burnAudio = false;
    w.now = 30;
    expect(comms.burnLine('burnFire', s.e)).toBe(0);
    DevFlags.burnAudio = true;
    for (const c of clips) VOICED.clips.delete(c);
    w.now = 60;
    expect(comms.burnLine('burnFire', s.e)).toBe(0);
    for (const c of clips) VOICED.clips.add(c);
    const guest = world(false);
    const g = burning(new OutpostSquad(1, 'Alpha', {} as Outpost), guest.soldiers, 0);
    guest.w.now = 1;
    expect(guest.comms.burnLine('burnFire', g.e)).toBe(0);
    expect(guest.heard).toHaveLength(0);
  });

  it('gives a burnt man killed his last words for a moment after, and cuts a line in the air when he dies', () => {
    const { w, events, heard, soldiers, comms } = world();
    const cuts: unknown[] = [];
    events.on('comms:cut', c => cuts.push(c.enemy));
    const squad = new OutpostSquad(2, 'Bravo', {} as Outpost);
    const s = burning(squad, soldiers, 1);
    w.now = 5;
    const hold = comms.burnLine('burnFire', s.e);
    expect(hold).toBeGreaterThan(0);
    // Late in the take, past the text's reading speed: still cut.
    w.now = 5 + hold - 0.1;
    events.emit('enemy:killed', { enemy: s.e } as never);
    (s.e as { alive: boolean }).alive = false;
    expect(cuts).toEqual([s.e]);
    // His soldier leaves the roster; the line is still his, in his voice, from his body.
    const said = comms.burnLine('burnLast', s.e);
    expect(said).toBeGreaterThan(0);
    const last = heard.at(-1)!;
    expect(last.kind).toBe('burnLast');
    expect(last.enemy).toBe(s.e);
    expect(last.voice).toBe(1);
    expect(last.text.startsWith('Alpha')).toBe(false);
    // Once only, and not for a man who died unburnt.
    expect(comms.burnLine('burnLast', s.e)).toBe(0);
    const plain = burning(squad, soldiers, 0, { burning: 0 });
    events.emit('enemy:killed', { enemy: plain.e } as never);
    (plain.e as { alive: boolean }).alive = false;
    expect(comms.burnLine('burnLast', plain.e)).toBe(0);
    // A living man has no last words.
    const alive = burning(squad, soldiers, 0);
    expect(comms.burnLine('burnLast', alive.e)).toBe(0);
  });

  it('is what the burn voices call (burnSpeech)', () => {
    const { soldiers, comms } = world();
    const s = burning(new OutpostSquad(1, 'Alpha', {} as Outpost), soldiers, 0);
    expect(burnSpeech.say).not.toBeNull();
    for (const concept of BURN_CONCEPTS) if (concept !== 'burnLast') expect(burnSpeech.say!(concept as BurnConcept, s.e) >= 0).toBe(true);
    expect(comms).toBeTruthy();
  });
});

describe('a burnt man\'s last words on a co-op guest', () => {
  it('come from his body although his copy left the drawn ones with the kill, and only burn rows look there', async () => {
    const { Chatter } = await import('../../../net/world/chatter');
    const events = new EventBus<GameEvents>();
    const handlers = new Map<string, (v: unknown) => void>();
    const body = { uid: 7, center: new THREE.Vector3(3, 1, 3), alive: false };
    new Chatter(
      { hosting: false, ctx: { events, player: { position: new THREE.Vector3(50, 0, 50) } }, listen: () => {}, send: () => {}, router: { guest: (t: string, fn: (v: unknown) => void) => handlers.set(t, fn) } } as never,
      { enemy: () => undefined, dead: new Set([7]), body: (uid: number) => (uid === 7 ? body : undefined) } as never,
    );
    const heard: CommsLine[] = [];
    events.on('comms:line', l => heard.push(l));
    const last = RULES.findIndex(r => r.id === 'ch.garrison.burnLast.5');
    const plain = RULES.findIndex(r => r.concept === 'contact' && !r.radio);
    handlers.get('chatter')!({ t: 'chatter', uid: 7, line: last, name: 0, dead: -1, rank: 0, squad: 'Bravo', voice: 1 });
    handlers.get('chatter')!({ t: 'chatter', uid: 7, line: plain, name: 0, dead: -1, rank: 0, squad: 'Bravo', voice: 1 });
    expect(heard).toHaveLength(1);
    expect(heard[0]!.enemy).toBe(body);
    expect(heard[0]!.kind).toBe('burnLast');
    expect(heard[0]!.voice).toBe(1);
  });

  it('keeps the last 16 bodies, and only while the body is still his', async () => {
    const { Replicas } = await import('../../../net/world/replicas');
    const r = Object.create(Replicas.prototype) as InstanceType<typeof Replicas>;
    Object.assign(r, { map: new Map(), bodies: new Map() });
    const bodies = Array.from({ length: 20 }, (_, i) => ({ uid: i + 1 }));
    for (const b of bodies) {
      r.map.set(b.uid, { enemy: b } as never);
      r.keepBody(b.uid);
      r.map.delete(b.uid);
    }
    expect(r.body(1)).toBeUndefined();
    expect(r.body(20)).toBe(bodies[19]);
    expect(r.body(5)).toBe(bodies[4]);
    bodies[19]!.uid = 99;
    expect(r.body(20)).toBeUndefined();
  });
});
