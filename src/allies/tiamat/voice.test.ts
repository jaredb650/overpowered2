import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { EventBus } from '../../core/events';
import { BANTER_AFTER_DEPLOY, SCAN_EVERY } from './banter';
import {
  TIAMAT_BANTER_KINDS,
  TIAMAT_COMBAT_KINDS,
  TIAMAT_LINES,
  TIAMAT_SUBJECTS,
  TIAMAT_TEXT_ONLY_LINES,
  TIAMAT_TALK_KINDS,
  TIAMAT_TALK_LINES,
  TiamatLinePicker,
  tiamatHasTargeted,
  tiamatPool,
  tiamatSpoken,
  type TiamatLineKind,
  type TiamatSubject,
} from './lines';
import { TIAMAT_CHAT_EARSHOT, TIAMAT_GAP, TALK_LOOK_AFTER, TIAMAT_KIND_COOLDOWN, TIAMAT_PRIORITY, TiamatRadio, tiamatAttenuation, tiamatLineSeconds } from './radio';
import { tiamatSubjectOfDrive, tiamatSubjectOfEnemy, tiamatSubjectOfVehicleKind } from './subjects';
import { ORDER_HOLD, otherInteractPrompt, TALK_RANGE, tiamatInTalkReach, tiamatTalkKind } from './talk';

const ALL_KINDS: readonly TiamatLineKind[] = [...TIAMAT_COMBAT_KINDS, ...TIAMAT_BANTER_KINDS, ...TIAMAT_TALK_KINDS];

describe('TIAMAT line bank', () => {
  it('has unique, well-formed ids', () => {
    const ids = TIAMAT_LINES.map(l => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const l of TIAMAT_LINES) {
      const kindId = l.kind.startsWith('talk_') ? l.kind.slice(5) : l.kind;
      const re = new RegExp(`^tiamat\\.(combat|banter|talk)\\.${kindId}${l.subject ? `\\.${l.subject}` : ''}\\.\\d+$`);
      expect(l.id, l.id).toMatch(re);
      expect(l.text.length).toBeGreaterThan(2);
      expect(l.cue.length).toBeGreaterThan(5);
      expect(tiamatSpoken(l.text)).not.toMatch(/TIAMAT/);
    }
  });

  it('is big: 200+ lines, 50+ talk answers', () => {
    expect(TIAMAT_LINES.length).toBeGreaterThanOrEqual(200);
    expect(TIAMAT_TALK_LINES.length).toBeGreaterThanOrEqual(50);
  });

  it('has lines for every kind, and a pool for every kind and subject', () => {
    for (const kind of ALL_KINDS) {
      expect(tiamatPool(kind).length, kind).toBeGreaterThan(0);
      for (const s of TIAMAT_SUBJECTS) expect(tiamatPool(kind, s).length, `${kind}/${s}`).toBeGreaterThan(0);
      expect(TIAMAT_PRIORITY[kind], kind).toBeGreaterThan(0);
      expect(TIAMAT_KIND_COOLDOWN[kind], kind).toBeGreaterThanOrEqual(0);
    }
  });

  it('has targeted lines where the behaviour side passes a subject', () => {
    const want: [TiamatLineKind, readonly TiamatSubject[]][] = [
      ['grudge', TIAMAT_SUBJECTS],
      ['revenge', TIAMAT_SUBJECTS.filter(s => s !== 'player')],
      ['aircraft_spotted', ['heli', 'jet']],
      ['car_hit_air', ['heli', 'jet']],
      ['car_throw', ['heli', 'jet', 'tank', 'truck', 'car']],
      ['hurt', ['rifleman', 'gunner', 'sniper', 'rocketeer', 'shotgunner', 'juggernaut', 'drone', 'tank', 'car', 'truck', 'heli', 'jet', 'player']],
      ['spot', TIAMAT_SUBJECTS.filter(s => s !== 'player')],
      ['throw', ['rifleman', 'gunner', 'sniper', 'rocketeer', 'shotgunner', 'juggernaut']],
      ['vehicle', ['car', 'truck', 'tank']],
      ['player_vehicle', ['car', 'truck', 'tank', 'heli', 'jet']],
    ];
    for (const [kind, subjects] of want) {
      for (const s of subjects) expect(tiamatHasTargeted(kind, s), `${kind}.${s}`).toBe(true);
    }
    // A subject with no lines of its own falls back to the kind's generic ones.
    expect(tiamatPool('revenge', 'player').every(l => !l.subject)).toBe(true);
    expect(tiamatPool('grudge', 'sniper').every(l => l.subject === 'sniper')).toBe(true);
  });

  it('has a voiced clip in the manifest for every line, except the listed text-only ones', () => {
    const dir = path.resolve(__dirname, '../../../public/audio/voice');
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as { clips: string[] };
    const clips = new Set(manifest.clips);
    const pending = new Set(TIAMAT_TEXT_ONLY_LINES.map(l => l.id));
    for (const l of TIAMAT_LINES) {
      if (pending.has(l.id)) continue;
      expect(clips.has(l.id), `manifest: ${l.id}`).toBe(true);
      expect(fs.existsSync(path.join(dir, `${l.id}.mp3`)), `file: ${l.id}`).toBe(true);
    }
    // A flagged line must really lack a clip: once voiced, drop the flag.
    for (const id of pending) expect(clips.has(id), `voiced but still textOnly: ${id}`).toBe(false);
  });

  it('lists exactly the text-only lines in docs/notes/tiamat-pending-voice.md', () => {
    const doc = fs.readFileSync(path.resolve(__dirname, '../../../docs/notes/tiamat-pending-voice.md'), 'utf8');
    const listed = [...doc.matchAll(/`(tiamat\.[a-z_.0-9]+)`/g)].map(m => m[1]!);
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual(TIAMAT_TEXT_ONLY_LINES.map(l => l.id).sort());
  });

  it('has 8 to 12 lines for each new kind, with the rocket subjects', () => {
    const newKinds: TiamatLineKind[] = [
      'rocket_block', 'rocket_catch', 'rocket_return', 'rage', 'jet_swat', 'jet_swat_miss', 'idle_sit', 'idle_kick', 'idle_clean',
    ];
    for (const k of newKinds) {
      const n = TIAMAT_LINES.filter(l => l.kind === k).length;
      expect(n, k).toBeGreaterThanOrEqual(8);
      expect(n, k).toBeLessThanOrEqual(12);
    }
    for (const k of ['rocket_block', 'rocket_catch', 'rocket_return'] as const) {
      for (const s of ['rocketeer', 'tank', 'heli', 'jet', 'player'] as const) expect(tiamatHasTargeted(k, s), `${k}.${s}`).toBe(true);
    }
    expect(TIAMAT_PRIORITY.rage).toBe(3);
    expect(TIAMAT_PRIORITY.jet_swat).toBe(3);
    for (const k of ['idle_sit', 'idle_kick', 'idle_clean'] as const) expect(TIAMAT_PRIORITY[k]).toBe(1);
  });

  it('never repeats a line back to back, and deals a whole pool before repeating', () => {
    const picker = new TiamatLinePicker();
    for (const kind of ALL_KINDS) {
      const pool = tiamatPool(kind);
      let prev = '';
      const seen = new Set<string>();
      for (let i = 0; i < pool.length * 6; i++) {
        const line = picker.pick(kind);
        if (pool.length > 1) expect(line.id, kind).not.toBe(prev);
        if (i < pool.length) seen.add(line.id);
        prev = line.id;
      }
      expect(seen.size, kind).toBe(pool.length);
    }
  });
});

describe('TIAMAT subjects', () => {
  it('maps enemies by role first, then by id', () => {
    expect(tiamatSubjectOfEnemy({ id: 'sniper' })).toBe('sniper');
    expect(tiamatSubjectOfEnemy({ id: 'brute' })).toBe('gunner');
    expect(tiamatSubjectOfEnemy({ id: 'gunner' })).toBe('shotgunner');
    expect(tiamatSubjectOfEnemy({ id: 'husk' })).toBeNull();
    const e = { id: 'trooper' };
    const ctx = { enemies: { outpost: { soldierOf: (x: object) => (x === e ? { role: 'rocket' } : undefined) } } } as unknown as Ctx;
    expect(tiamatSubjectOfEnemy(e, ctx)).toBe('rocketeer');
    expect(tiamatSubjectOfVehicleKind('doorGunner')).toBe('heli');
    expect(tiamatSubjectOfVehicleKind('humvee')).toBe('car');
    expect(tiamatSubjectOfDrive('kestrel')).toBe('heli');
    expect(tiamatSubjectOfDrive('raptor')).toBe('jet');
    expect(tiamatSubjectOfDrive('aegis')).toBe('tank');
  });
});

// ---- A small world for the radio, banter and talk ----------------------------------------------------------------------

interface FakeMarker { live: boolean; labelText: string; target: THREE.Vector3 | null }

function makeWorld() {
  const events = new EventBus<Record<string, unknown>>();
  const comms: string[] = [];
  events.on('comms:line', (p: unknown) => comms.push((p as { text: string }).text));
  const markers: FakeMarker[] = [];
  const keys = { pressed: false, down: false };
  const alive: { id: string; position: THREE.Vector3; alive: boolean }[] = [];
  const ctx = {
    time: { realDt: 0 },
    events,
    player: {
      alive: true,
      parked: false,
      position: new THREE.Vector3(0, 0, -20),
      eye: new THREE.Vector3(0, 1.7, -20),
      forward: new THREE.Vector3(0, 0, 1),
    },
    hud: {
      worldLayer: { markers },
      follow: vi.fn((target: THREE.Vector3, label: string) => {
        const m: FakeMarker = { live: true, labelText: label, target };
        markers.push(m);
        return () => {
          m.live = false;
        };
      }),
    },
    input: {
      pressed: (a: string) => a === 'interact' && keys.pressed,
      isDown: (a: string) => a === 'interact' && keys.down,
      released: () => false,
      labelFor: () => 'E',
    },
    enemies: { alive },
  } as unknown as Ctx;
  const radio = new TiamatRadio(ctx);
  const at = new THREE.Vector3(0, 0, 0);
  const step = (seconds: number, dt = 0.05) => {
    for (let t = 0; t < seconds - 1e-6; t += dt) {
      (ctx.time as unknown as { realDt: number }).realDt = dt;
      radio.update(dt, at);
      keys.pressed = false;
    }
  };
  /** Deploys him (radio box) and waits out his entrance. */
  const deploy = () => {
    radio.bark('deploy', at, true);
    step(BANTER_AFTER_DEPLOY + 0.5);
    comms.length = 0;
  };
  return { ctx, events, radio, comms, markers, keys, alive, at, step, deploy };
}

describe('TIAMAT radio: one voice, priorities, gap, cooldowns', () => {
  it('never talks over himself, and waits the gap between ordinary barks', () => {
    const w = makeWorld();
    w.deploy();
    expect(w.radio.bark('kill', w.at)).not.toBeNull();
    expect(w.radio.bark('eyebeam', w.at)).toBeNull(); // still talking
    w.step(8); // line over (estimate) ...
    expect(w.radio.talking).toBe(false);
    expect(w.radio.bark('eyebeam', w.at)).not.toBeNull(); // ... gap passed
    w.step(10);
    const line = w.radio.bark('minigun', w.at);
    expect(line).not.toBeNull();
    let t = 0;
    while (w.radio.talking && t < 10) {
      w.step(0.05);
      t += 0.05;
    }
    // Right after a line ends, inside the gap: nothing ordinary.
    w.step(TIAMAT_GAP * 0.5);
    expect(w.radio.bark('howitzer', w.at)).toBeNull();
    w.step(TIAMAT_GAP);
    expect(w.radio.bark('howitzer', w.at)).not.toBeNull();
  });

  it('keeps each kind on its own cooldown', () => {
    const w = makeWorld();
    w.deploy();
    expect(w.radio.bark('kill', w.at)).not.toBeNull();
    w.step(7);
    expect(w.radio.kindCooldown('kill')).toBeGreaterThan(0);
    expect(w.radio.bark('kill', w.at)).toBeNull();
    w.step(TIAMAT_KIND_COOLDOWN.kill);
    expect(w.radio.bark('kill', w.at)).not.toBeNull();
  });

  it('lets combat barks cut banter short, never the other way round', () => {
    const w = makeWorld();
    w.deploy();
    expect(w.radio.bark('idle', w.at)).not.toBeNull();
    expect(w.radio.bark('melee', w.at)).not.toBeNull(); // behaviour beats banter
    expect(w.radio.bark('lull', w.at)).toBeNull(); // banter never cuts in
    expect(w.comms.length).toBe(2);
  });

  it('holds an urgent line while he finishes, then says it', () => {
    const w = makeWorld();
    w.deploy();
    expect(w.radio.bark('throw', w.at)).not.toBeNull();
    expect(w.radio.bark('hurt', w.at, false, 'sniper')).toBeNull(); // waits
    w.step(6);
    expect(w.comms.length).toBe(2);
    expect(tiamatPool('hurt', 'sniper').map(l => l.text)).toContain(w.comms[1]);
  });

  it('picks the subject’s own lines', () => {
    const w = makeWorld();
    w.deploy();
    const line = w.radio.bark('grudge', w.at, false, 'heli');
    expect(line?.subject).toBe('heli');
  });

  it('carries to 150 m and stops there, loud and slow to fade', () => {
    const w = makeWorld();
    w.deploy();
    w.ctx.player.position.set(0, 0, -(TIAMAT_CHAT_EARSHOT + 10));
    expect(w.radio.bark('kill', w.at)).toBeNull();
    w.ctx.player.position.set(0, 0, -(TIAMAT_CHAT_EARSHOT - 10));
    expect(w.radio.bark('kill', w.at)).not.toBeNull();
    expect(TIAMAT_CHAT_EARSHOT).toBe(150);
    expect(tiamatAttenuation(10)).toBe(1);
    expect(tiamatAttenuation(90)).toBeGreaterThan(0.5);
    expect(tiamatAttenuation(130)).toBeGreaterThan(0.2);
    expect(tiamatAttenuation(151)).toBe(0);
  });

  it('never lets an idle antic cut in on anything, and rage jumps the queue', () => {
    const w = makeWorld();
    w.deploy();
    expect(w.radio.bark('minigun', w.at)).not.toBeNull();
    expect(w.radio.bark('idle_kick', w.at)).toBeNull();
    expect(w.radio.bark('idle_sit', w.at)).toBeNull();
    w.step(3);
    // A text-only idle line still shows as a subtitle (comms feed) once he is quiet.
    w.step(6);
    const n = w.comms.length;
    expect(w.radio.bark('idle_clean', w.at)).not.toBeNull();
    expect(w.comms.length).toBe(n + 1);
    // Banter-level: an ordinary combat bark cuts it short, it cuts nothing.
    expect(w.radio.bark('rocket_block', w.at, false, 'tank')).not.toBeNull();
    expect(w.radio.bark('idle_kick', w.at)).toBeNull();
  });

  it('is silent after his death line until he deploys again', () => {
    const w = makeWorld();
    w.deploy();
    w.radio.bark('death', w.at, true);
    w.step(10);
    expect(w.radio.bark('kill', w.at)).toBeNull();
    w.deploy();
    expect(w.radio.bark('kill', w.at)).not.toBeNull();
  });
});

describe('TIAMAT banter', () => {
  it('waits for his entrance, then comments on enemies giving up near him', () => {
    const w = makeWorld();
    w.radio.bark('deploy', w.at, true);
    w.step(1);
    w.events.emit('enemy:surrendered', { enemy: { position: new THREE.Vector3(5, 0, 5) } });
    w.step(1);
    expect(w.comms.length).toBe(0);
    w.step(BANTER_AFTER_DEPLOY);
    w.comms.length = 0;
    w.events.emit('enemy:surrendered', { enemy: { position: new THREE.Vector3(5, 0, 5) } });
    expect(w.comms.length).toBe(1);
    expect(tiamatPool('surrender').map(l => l.text)).toContain(w.comms[0]);
    // Far from him: nothing.
    w.step(30);
    w.comms.length = 0;
    w.events.emit('enemy:surrendered', { enemy: { position: new THREE.Vector3(200, 0, 5) } });
    expect(w.comms.length).toBe(0);
  });

  it('names a unit type he sees, aircraft and big things first, once in a while', () => {
    const w = makeWorld();
    w.deploy();
    w.alive.push({ id: 'trooper', position: new THREE.Vector3(10, 0, 0), alive: true });
    w.alive.push({ id: 'sniper', position: new THREE.Vector3(60, 0, 0), alive: true });
    w.step(SCAN_EVERY + 0.1);
    expect(w.comms.length).toBe(1);
    expect(tiamatPool('spot', 'sniper').map(l => l.text)).toContain(w.comms[0]);
    w.step(20);
    // The sniper is remembered: next comes the rifleman.
    expect(w.comms.length).toBe(2);
    expect(tiamatPool('spot', 'rifleman').map(l => l.text)).toContain(w.comms[1]);
  });

  it('is jealous of the player’s air support and furious when it lands on him', () => {
    const w = makeWorld();
    w.deploy();
    w.events.emit('callin:used', { id: 'warthog', position: new THREE.Vector3(80, 0, 0) });
    expect(tiamatPool('warthog').map(l => l.text)).toContain(w.comms[0]);
    w.step(20);
    w.events.emit('callin:used', { id: 'airstrike', position: new THREE.Vector3(8, 0, 0) });
    expect(tiamatPool('callin_close').map(l => l.text)).toContain(w.comms[1]);
  });

  it('cheers a player multi-kill near him', () => {
    const w = makeWorld();
    w.deploy();
    const kill = { enemy: { position: new THREE.Vector3(10, 0, 0) }, damage: { source: 'smg' } };
    w.events.emit('enemy:killed', kill);
    w.events.emit('enemy:killed', kill);
    expect(w.comms.length).toBe(0);
    w.events.emit('enemy:killed', kill);
    expect(tiamatPool('player_multikill').map(l => l.text)).toContain(w.comms[0]);
  });
});

describe('TIAMAT talk look-at', () => {
  it('looks at the player who talked to him while he answers and for 1.5 s after, else null', () => {
    const w = makeWorld();
    w.deploy();
    expect(w.radio.talkLookPoint()).toBeNull();
    w.ctx.player.position.set(0, 0, -5);
    (w.ctx.player.eye as THREE.Vector3).set(0, 1.7, -5);
    w.keys.pressed = true;
    w.keys.down = true;
    w.step(0.05);
    w.keys.down = false;
    w.step(0.05);
    const first = w.radio.talkLookPoint();
    expect(first).not.toBeNull();
    expect(first!.y).toBeCloseTo(1.7);
    expect(w.radio.talkLookPoint()).toBe(first); // one reused vector
    const said = tiamatLineSeconds(w.comms[0]!);
    w.step(said + TALK_LOOK_AFTER - 0.5);
    expect(w.radio.talkLookPoint()).not.toBeNull();
    w.step(0.7);
    expect(w.radio.talkLookPoint()).toBeNull();
    // Barks that are not talk answers do not turn his head.
    w.step(5);
    w.radio.bark('kill', w.at);
    expect(w.radio.talkLookPoint()).toBeNull();
  });
});

describe('TIAMAT talk', () => {
  it('needs the player close and looking at him', () => {
    const at = new THREE.Vector3(0, 0, 0);
    const fwd = new THREE.Vector3(0, 0, 1);
    expect(tiamatInTalkReach(new THREE.Vector3(0, 1.7, -5), fwd, at)).toBe(true);
    expect(tiamatInTalkReach(new THREE.Vector3(0, 1.7, -(TALK_RANGE + 1)), fwd, at)).toBe(false);
    expect(tiamatInTalkReach(new THREE.Vector3(0, 1.7, -5), new THREE.Vector3(0, 0, -1), at)).toBe(false);
    expect(tiamatInTalkReach(new THREE.Vector3(0, 1.7, -5), new THREE.Vector3(1, 0, 0), at)).toBe(false);
  });

  it('gives E away to any other prompt', () => {
    const mine = new THREE.Vector3();
    const other = new THREE.Vector3(1, 0, 0);
    expect(otherInteractPrompt([{ live: true, labelText: '[E] TALK', target: mine }], mine, 'E')).toBe(false);
    expect(otherInteractPrompt([{ live: true, labelText: '[E] BOARD', target: other }], mine, 'E')).toBe(true);
    expect(otherInteractPrompt([{ live: true, labelText: 'E MAN GUN', target: other }], mine, 'E')).toBe(true);
    expect(otherInteractPrompt([{ live: true, labelText: 'Hold [E] to revive KESTREL', target: other }], mine, 'E')).toBe(true);
    expect(otherInteractPrompt([{ live: false, labelText: '[E] BOARD', target: other }], mine, 'E')).toBe(false);
    expect(otherInteractPrompt([{ live: true, labelText: 'OBJECTIVE', target: other }], mine, 'E')).toBe(false);
  });

  it('answers by the moment: order, annoyed, shot, hurt, fight, glory, calm', () => {
    const base = { order: false, presses: 1, shotAgo: 99, hurt: false, fighting: false, recentKills: 0 };
    expect(tiamatTalkKind(base)).toBe('talk_calm');
    expect(tiamatTalkKind({ ...base, recentKills: 5 })).toBe('talk_wrecked');
    expect(tiamatTalkKind({ ...base, fighting: true, recentKills: 5 })).toBe('talk_fight');
    expect(tiamatTalkKind({ ...base, hurt: true, fighting: true })).toBe('talk_hurt');
    expect(tiamatTalkKind({ ...base, shotAgo: 3, hurt: true })).toBe('talk_shot');
    expect(tiamatTalkKind({ ...base, presses: 3, shotAgo: 3 })).toBe('talk_annoyed');
    expect(tiamatTalkKind({ ...base, order: true, presses: 5 })).toBe('talk_order');
  });

  it('shows [E] TALK up close, answers a tap, refuses a held order, and hides for other prompts', () => {
    const w = makeWorld();
    w.deploy();
    w.ctx.player.position.set(0, 0, -5);
    (w.ctx.player.eye as THREE.Vector3).set(0, 1.7, -5);
    w.step(0.1);
    const mine = w.markers.find(m => m.live && m.labelText.includes('TALK'));
    expect(mine?.labelText).toBe('[E] TALK'); // never advertises orders

    // Tap: a calm answer.
    w.keys.pressed = true;
    w.keys.down = true;
    w.step(0.05);
    w.keys.down = false;
    w.step(0.05);
    expect(w.comms.length).toBe(1);
    expect(tiamatPool('talk_calm').map(l => l.text)).toContain(w.comms[0]);

    // Hold: an order, refused.
    w.step(6);
    w.keys.pressed = true;
    w.keys.down = true;
    w.step(ORDER_HOLD + 0.1);
    w.keys.down = false;
    w.step(0.05);
    expect(w.comms.length).toBe(2);
    expect(tiamatPool('talk_order').map(l => l.text)).toContain(w.comms[1]);

    // Another [E] prompt nearby: his hides and E is not his.
    w.markers.push({ live: true, labelText: '[E] BOARD', target: new THREE.Vector3(3, 0, -5) });
    w.step(0.1);
    expect(w.markers.some(m => m.live && m.labelText.includes('TALK'))).toBe(false);
    w.keys.pressed = true;
    w.keys.down = true;
    w.step(0.05);
    w.keys.down = false;
    w.step(0.05);
    expect(w.comms.length).toBe(2);
  });

  it('gets annoyed when poked again and again', () => {
    const w = makeWorld();
    w.deploy();
    w.ctx.player.position.set(0, 0, -5);
    (w.ctx.player.eye as THREE.Vector3).set(0, 1.7, -5);
    const tap = () => {
      w.keys.pressed = true;
      w.keys.down = true;
      w.step(0.05);
      w.keys.down = false;
      w.step(0.05);
    };
    tap();
    w.step(4.5);
    tap();
    w.step(4.5);
    tap();
    const last = w.comms[w.comms.length - 1]!;
    expect(tiamatPool('talk_annoyed').map(l => l.text)).toContain(last);
  });
});
