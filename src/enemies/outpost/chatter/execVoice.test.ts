/**
 * Stage D execution voices (docs/proposals/executions-build.md, section 8.4):
 * victim cut-off lines by state, witness reactions within 14 m / 0.4-1.2 s / 20 s gap replacing manDown & deathSeen,
 * surrendered men keeping prisonerSeen without firing execWitness, kill cut emitting comms:cut within one frame,
 * and deathFlags mapping execute_grenade -> kicked / execute_headRip -> beheaded.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OutpostSquad } from '../squad';
import type { Soldier } from '../soldier';
import { cut, victimLine, witnessLine } from '../executions/voice';
import { deathFlags, type DeathFacts } from './kit';
import { RULES } from './lines';
import { EXEC_VICTIM, EXEC_WITNESS } from './rules';
import { EXEC_WITNESS_DELAY_MAX, EXEC_WITNESS_DELAY_MIN, EXEC_WITNESS_GAP, EXEC_WITNESS_RANGE } from './witness';
import { kinds, makeWorld, man } from './testKit';

vi.mock('../../attacks', async original => ({ ...(await original<object>()), say: vi.fn(), shout: vi.fn() }));

afterEach(() => vi.restoreAllMocks());

function field() {
  const world = makeWorld();
  (world.o as unknown as { comms: typeof world.comms }).comms = world.comms;
  const squad = new OutpostSquad(1, 'Alpha', world.o);
  world.squads.push(squad);
  const men: Soldier[] = [];
  for (let i = 0; i < 4; i++) men.push(man(squad, world.soldiers, i, i * 2));
  world.w.player.position.set(0, 0, 20);
  return { ...world, squad, men };
}

const rowOf = (l: { row?: number }) => RULES[l.row!]!;
const execKill = (source: string, enemy: object, extra: Record<string, unknown> = {}) =>
  ({ enemy, gibbed: false, headshot: false, severedCount: 0, damage: { source, type: 'melee', ...extra } }) as never;

describe('Stage D execution lines & manifest', () => {
  it('D1 & D2 & D3: exact row counts, short lengths, and direction on every execution row', () => {
    const raw = JSON.parse(readFileSync(join(process.cwd(), 'src/enemies/outpost/chatter/lines.json'), 'utf8')) as Array<Record<string, unknown>>;
    const victims = raw.filter(r => r.concept === 'execVictim');
    const witnesses = raw.filter(r => r.concept === 'execWitness');

    expect(victims).toHaveLength(6);
    expect(victims.filter(r => (r.criteria as Record<string, unknown>)?.execKneel === true)).toHaveLength(2);
    expect(victims.filter(r => (r.criteria as Record<string, unknown>)?.execDying === true)).toHaveLength(2);
    expect(victims.filter(r => (r.criteria as Record<string, unknown>)?.execPanic === true)).toHaveLength(2);
    for (const r of victims) {
      expect(typeof r.direction).toBe('string');
      expect((r.direction as string).trim().length).toBeGreaterThan(0);
      expect(r.personality).toBeNull();
      const wordCount = (r.text as string).trim().split(/\s+/).length;
      expect(wordCount).toBeLessThanOrEqual(5);
    }

    expect(witnesses).toHaveLength(10);
    expect(witnesses.filter(r => r.personality === null)).toHaveLength(6);
    const persSet = new Set(witnesses.filter(r => r.personality !== null).map(r => r.personality));
    expect(persSet).toEqual(new Set(['veteran', 'stickler', 'rookie', 'wiseguy']));
    for (const r of witnesses) {
      expect(typeof r.direction).toBe('string');
      expect((r.direction as string).trim().length).toBeGreaterThan(0);
      const wordCount = (r.text as string).trim().split(/\s+/).length;
      expect(wordCount).toBeGreaterThanOrEqual(2);
      expect(wordCount).toBeLessThanOrEqual(5);
    }
  });

  it('D1 & D2: all 52 generated execution clips are listed in public/audio/chatter/manifest.json', () => {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), 'public/audio/chatter/manifest.json'), 'utf8')) as { clips: string[] };
    const clipSet = new Set(manifest.clips);
    const voices = ['t2', 't3', 't4', 't5'];
    const victimIds = [
      'ch.garrison.execVictim.kneel.1', 'ch.garrison.execVictim.kneel.2',
      'ch.garrison.execVictim.dying.1', 'ch.garrison.execVictim.dying.2',
      'ch.garrison.execVictim.panic.1', 'ch.garrison.execVictim.panic.2',
    ];
    for (const id of victimIds) {
      for (const v of voices) expect(clipSet.has(`${id}.${v}`), `missing ${id}.${v}`).toBe(true);
    }
    const sharedWitnessIds = [1, 2, 3, 4, 5, 6].map(i => `ch.garrison.execWitness.g.${i}`);
    for (const id of sharedWitnessIds) {
      for (const v of voices) expect(clipSet.has(`${id}.${v}`), `missing ${id}.${v}`).toBe(true);
    }
    const persClips = [
      'ch.garrison.execWitness.vet.1.t2',
      'ch.garrison.execWitness.stick.1.t3',
      'ch.garrison.execWitness.rook.1.t4',
      'ch.garrison.execWitness.wise.1.t5',
    ];
    for (const c of persClips) expect(clipSet.has(c), `missing ${c}`).toBe(true);
  });
});

describe('Stage D victim lines & D6 kill cut', () => {
  it('picks the right victim line for each execution state and forces over active chatter', () => {
    const cases: Array<['surrendered' | 'cower' | 'floor' | 'mortal' | 'panic', string]> = [
      ['surrendered', 'execKneel'],
      ['cower', 'execKneel'],
      ['floor', 'execKneel'],
      ['mortal', 'execDying'],
      ['panic', 'execPanic'],
    ];
    for (const [state, flag] of cases) {
      const f = field();
      const s = f.men[0]!;
      if (state === 'surrendered') s.surrendered = true;
      if (state === 'mortal') s.injuries.condition = 'mortal';
      // Already speaking something else; victimLine must cut it and speak execVictim now.
      f.comms.say('contact', s);
      victimLine(f.o, s, state);
      const last = f.heard.at(-1)!;
      expect(last.kind, state).toBe(EXEC_VICTIM);
      expect(last.enemy, state).toBe(s.e);
      expect(rowOf(last).criteria[flag], state).toBe(true);
    }
  });

  it('D6: cut() silences a short victim line within one frame and emits comms:cut even after text typing elapsed', () => {
    const f = field();
    const s = f.men[0]!;
    const cuts: Array<{ enemy: unknown; at: number }> = [];
    f.events.on('comms:cut', c => cuts.push(c));

    victimLine(f.o, s, 'mortal');
    expect(f.heard.at(-1)!.kind).toBe(EXEC_VICTIM);

    // Advance 0.55 s: longer than short-text typing time (e.g. 6 chars * 0.05 s = 0.30 s), still before talk.until.
    f.w.now = 0.55;
    cut(f.o, s);

    expect(cuts.some(c => c.enemy === s.e)).toBe(true);
    // Calling cut() again is a no-op because the talk entry was cleared.
    cut(f.o, s);
    expect(cuts.filter(c => c.enemy === s.e)).toHaveLength(1);
  });
});

describe('Stage D witness rules & deathFlags', () => {
  it('maps execute_grenade as kicked and derives execute_headRip beheaded from actual headOff', () => {
    const g = {} as DeathFacts;
    expect(deathFlags(execKill('execute_grenade', {}), false, g)).toBe(true);
    expect(g.kicked).toBe(true);

    const h = {} as DeathFacts;
    expect(deathFlags(execKill('execute_headRip', {}), true, h)).toBe(true);
    expect(h.beheaded).toBe(true);

    // Interrupted before the rip cue (head still intact): must NOT announce a beheading.
    const intact = {} as DeathFacts;
    expect(deathFlags(execKill('execute_headRip', {}), false, intact)).toBe(false);
    expect(intact.beheaded).toBe(false);
  });

  it('fires one execWitness line 0.4-1.2 s after kill within 14 m and replaces manDown/deathSeen', () => {
    const f = field();
    const victim = f.men[0]!;
    const watcher = f.men[1]!;
    victim.e.position.set(0, 0, 0);
    watcher.e.position.set(8, 0, 0);
    f.men[2]!.e.position.set(10, 0, 0);
    f.men[3]!.e.position.set(12, 0, 0);
    victim.e.alive = false;

    const k = execKill('execute_pistol', victim.e, { type: 'bullet' });
    // grief() claims the execution kill so squad.onLoss does not say manDown or deathSeen.
    expect(f.comms.talk.witness.grief(k, victim, watcher)).toBe(true);
    // Subsequent execution:kill and scene witness cue must not double-schedule.
    f.events.emit('execution:kill', { enemy: victim.e, kind: 'pistol', health: 10, armour: 10 } as never);
    witnessLine(f.o, victim, 'pistol');

    // Before 0.4 s: witness has not spoken yet.
    f.run(EXEC_WITNESS_DELAY_MIN - 0.05);
    expect(kinds(f.heard)).not.toContain(EXEC_WITNESS);
    expect(kinds(f.heard)).not.toContain('deathSeen');
    expect(kinds(f.heard)).not.toContain('manDown');

    // By 1.25 s: exactly one witness has spoken execWitness.
    f.run(EXEC_WITNESS_DELAY_MAX + 0.1, f.w.now);
    const ws = f.heard.filter(l => l.kind === EXEC_WITNESS);
    expect(ws).toHaveLength(1);
    expect(ws[0]!.enemy).toBe(watcher.e);
    expect(kinds(f.heard)).not.toContain('deathSeen');
    expect(kinds(f.heard)).not.toContain('manDown');
  });

  it('does not fire execWitness when no witness is within 14 m', () => {
    const f = field();
    const victim = f.men[0]!;
    victim.e.position.set(0, 0, 0);
    for (let i = 1; i < f.men.length; i++) f.men[i]!.e.position.set(EXEC_WITNESS_RANGE + 5 + i, 0, 0);
    victim.e.alive = false;

    expect(witnessLine(f.o, victim, 'pistol')).toBe(false);
    f.run(2);
    expect(kinds(f.heard)).not.toContain(EXEC_WITNESS);
  });

  it('enforces the 20 s gap between execWitness lines and falls through to deathFlags during cooldown', () => {
    const f = field();
    const v1 = f.men[0]!;
    const v2 = f.men[1]!;
    const watcher = f.men[2]!;
    v1.e.position.set(0, 0, 0);
    v2.e.position.set(2, 0, 0);
    watcher.e.position.set(6, 0, 0);
    f.men[3]!.e.position.set(30, 0, 0);

    // First kill at t = 0 claims execWitness.
    v1.e.alive = false;
    expect(f.comms.talk.witness.grief(execKill('execute_pistol', v1.e), v1, watcher)).toBe(true);
    f.run(2);
    expect(f.heard.filter(l => l.kind === EXEC_WITNESS)).toHaveLength(1);

    // Second kill at t = 5 (< 20 s gap): execWitness is on cooldown, so execute_grenade falls through to deathSeen (kicked).
    f.w.now = 5;
    v2.e.alive = false;
    expect(f.comms.talk.witness.grief(execKill('execute_grenade', v2.e), v2, watcher)).toBe(true);
    f.run(2, f.w.now);
    expect(f.heard.filter(l => l.kind === EXEC_WITNESS)).toHaveLength(1);
    const ds = f.heard.filter(l => l.kind === 'deathSeen');
    expect(ds).toHaveLength(1);
    expect(rowOf(ds[0]!).criteria.kicked).toBe(true);

    // Third kill after 20 s gap can fire execWitness again.
    f.w.now = EXEC_WITNESS_GAP + 1;
    const v3 = f.men[3]!;
    v3.e.position.set(4, 0, 0);
    v3.e.alive = false;
    expect(witnessLine(f.o, v3, 'headRip')).toBe(true);
    f.run(2, f.w.now);
    expect(f.heard.filter(l => l.kind === EXEC_WITNESS)).toHaveLength(2);
  });

  it('surrendered execution keeps existing prisonerSeen conversation and does not fire execWitness', () => {
    const f = field();
    const captive = f.men[0]!;
    captive.surrendered = true;
    captive.e.position.set(0, 0, 0);
    f.men[1]!.e.position.set(6, 0, 0);
    captive.e.alive = false;

    f.events.emit('enemy:executed', { kill: execKill('execute_pistol', captive.e) } as never);
    f.events.emit('execution:kill', { enemy: captive.e, kind: 'pistol', health: 10, armour: 10 } as never);
    expect(witnessLine(f.o, captive, 'pistol')).toBe(false);

    f.run(6);
    expect(kinds(f.heard)).toContain('prisonerSeen');
    expect(kinds(f.heard)).not.toContain(EXEC_WITNESS);
  });

  it('grenade splash casualties do not claim execWitness, steal its 20 s cooldown, or block the victim line in either kill order', () => {
    for (const splashFirst of [true, false]) {
      const f = field();
      const victim = f.men[0]!;
      const splashDead = f.men[1]!;
      const watcher = f.men[2]!;
      victim.e.position.set(0, 0, 0);
      splashDead.e.position.set(1.5, 0, 0);
      watcher.e.position.set(6, 0, 0);
      // Outpost.executions knows only `victim` is the executed target and whether it is still pending.
      (f.o as unknown as { executions: { isVictim: (e: unknown) => boolean; hasPendingExecWitness: () => boolean } }).executions = {
        isVictim: e => e === victim.e,
        hasPendingExecWitness: () => victim.e.alive && !victim.surrendered,
      };

      if (splashFirst) {
        splashDead.e.alive = false;
        f.comms.talk.witness.grief(execKill('execute_grenade', splashDead.e, { type: 'explosive' }), splashDead, watcher);
        victim.e.alive = false;
        expect(f.comms.talk.witness.grief(execKill('execute_grenade', victim.e, { type: 'explosive' }), victim, watcher)).toBe(true);
      } else {
        victim.e.alive = false;
        expect(f.comms.talk.witness.grief(execKill('execute_grenade', victim.e, { type: 'explosive' }), victim, watcher)).toBe(true);
        splashDead.e.alive = false;
        f.comms.talk.witness.grief(execKill('execute_grenade', splashDead.e, { type: 'explosive' }), splashDead, watcher);
      }
      f.run(2);
      expect(f.heard.filter(l => l.kind === EXEC_WITNESS)).toHaveLength(1);
    }
  });

  it('grenade splash casualty does not fire execWitness when the executed victim was surrendered', () => {
    const f = field();
    const captive = f.men[0]!;
    const splashDead = f.men[1]!;
    const watcher = f.men[2]!;
    captive.surrendered = true;
    captive.e.position.set(0, 0, 0);
    splashDead.e.position.set(1.5, 0, 0);
    watcher.e.position.set(6, 0, 0);
    (f.o as unknown as { executions: { isVictim: (e: unknown) => boolean; hasPendingExecWitness: () => boolean } }).executions = {
      isVictim: e => e === captive.e,
      hasPendingExecWitness: () => captive.e.alive && !captive.surrendered,
    };

    splashDead.e.alive = false;
    captive.e.alive = false;
    f.comms.talk.witness.grief(execKill('execute_grenade', splashDead.e, { type: 'explosive' }), splashDead, watcher);
    f.comms.talk.witness.grief(execKill('execute_grenade', captive.e, { type: 'explosive' }), captive, watcher);
    f.events.emit('execution:kill', { enemy: captive.e, kind: 'grenade', health: 10, armour: 10 } as never);
    f.run(3);
    expect(kinds(f.heard)).not.toContain(EXEC_WITNESS);
  });
});
