/** Item 9's own voice and his exchanges with the General (item9Talk.ts), driven by synthetic events: he is not built yet. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EventBus } from '../../../core/events';
import type { Ctx, GameEvents } from '../../../core/contracts';
import type { EnemyInstance } from '../../../core/gameplay';
import type { CommsLine } from '../events';
import { VOICE_INDEX } from '../chatter/voices';
import { Item9Talk, STATUS_AFTER } from './item9Talk';

const setup = () => {
  const events = new EventBus<GameEvents>();
  const ctx = { events, player: { position: new THREE.Vector3(0, 0, 0) } } as unknown as Ctx;
  const body = { position: new THREE.Vector3(5, 0, 5), alive: true } as unknown as EnemyInstance;
  let alive = true;
  const talk = new Item9Talk(ctx, { body: () => (alive ? body : null), roll: () => 0 });
  const heard: (Pick<CommsLine, 'text' | 'clip' | 'voice' | 'radio' | 'speaker'>)[] = [];
  const cuts: number[] = [];
  events.on('comms:line', l => heard.push({ text: l.text, clip: l.clip, voice: l.voice, radio: l.radio, speaker: l.speaker }));
  events.on('comms:cut', c => cuts.push(c.at));
  const run = (s: number) => { for (let t = 0; t < s; t += 0.1) talk.update(0.1); };
  return { events, talk, heard, cuts, run, kill: () => { alive = false; } };
};

describe('Item 9 talks', () => {
  it('is cleared by the General on the net when he arrives, answers, then greets the player', () => {
    const { events, heard, run } = setup();
    events.emit('overtime:troop', { troop: 'item9', id: 1, state: 'arrived' });
    run(20);
    expect(heard.map(h => h.clip)).toEqual(['ot.net.item9.cleared.1', 'ot.net.item9.cleared.2', 'ot.net.item9.cleared.3', 'ot.item9.arrive.1']);
    expect(heard.map(h => h.voice)).toEqual([VOICE_INDEX.gwhit, VOICE_INDEX.i9, VOICE_INDEX.gwhit, VOICE_INDEX.i9]);
    expect(heard.slice(0, 3).every(h => h.radio)).toBe(true);
    expect(heard[3]!.radio).toBe(false);
  });

  it('says each limb as it goes, announces the first opening immediately, mends when left alone, and dies with the General logging it', () => {
    const { events, heard, run, talk } = setup();
    events.emit('overtime:troop', { troop: 'item9', id: 1, state: 'arrived' });
    run(20);
    heard.length = 0;
    events.emit('overtime:limb', { id: 1, part: 'leftArm', state: 'damaged' });
    events.emit('overtime:limb', { id: 1, part: 'leftArm', state: 'destroyed' });
    run(8);
    events.emit('overtime:limb', { id: 1, part: 'head', state: 'destroyed' });
    run(16);
    expect(talk.say(1, 'hunt')).toBe(true);
    run(7);
    events.emit('overtime:limb', { id: 1, part: 'leftArm', state: 'working' });
    run(4);
    events.emit('overtime:troop', { troop: 'item9', id: 1, state: 'dead' });
    run(10);
    // (The General's status check may fall in here once the arm is mended: it has its own test.)
    expect(heard.map(h => h.clip).filter(c => !c?.startsWith('ot.net.item9.status.'))).toEqual([
      'ot.item9.limbHurt.1', 'ot.item9.leftArm.1', 'ot.item9.coreOpen.1', 'ot.item9.head.1', 'ot.item9.bySound.1', 'ot.item9.mending.1',
      'ot.item9.dying.1', 'ot.net.item9.lost.1',
    ]);
    expect(talk.say(1, 'hunt')).toBe(false);
  });

  it('asks his status once, mid-fight, while he still has both arms', () => {
    const { events, heard, run } = setup();
    events.emit('overtime:troop', { troop: 'item9', id: 2, state: 'arrived' });
    run(STATUS_AFTER + 10);
    expect(heard.filter(h => h.clip?.startsWith('ot.net.item9.status.')).map(h => h.text)).toEqual(['Item 9, status.', 'Two arms, sir. For now.', 'Sufficient. Continue.']);
    run(STATUS_AFTER);
    expect(heard.filter(h => h.clip === 'ot.net.item9.status.1').length).toBe(1);
  });

  it('keeps his chosen lines apart and deals a pool before repeating it', () => {
    const { events, heard, run, talk } = setup();
    events.emit('overtime:troop', { troop: 'item9', id: 3, state: 'arrived' });
    run(20);
    heard.length = 0;
    expect(talk.say(3, 'hunt')).toBe(true);
    expect(talk.say(3, 'hunt'), 'too soon').toBe(false);
    for (let i = 0; i < 3; i++) { run(15); talk.say(3, 'hunt'); }
    expect(new Set(heard.filter(h => h.clip?.startsWith('ot.item9.hunt.')).map(h => h.clip)).size).toBe(4);
  });

  it('is cut off mid-word when hit', () => {
    const { events, cuts, run, talk } = setup();
    events.emit('overtime:troop', { troop: 'item9', id: 4, state: 'arrived' });
    run(20);
    talk.say(4, 'past');
    run(0.8);
    talk.cut(4);
    expect(cuts.length).toBe(1);
    expect(cuts[0]).toBeGreaterThan(0);
  });
});
