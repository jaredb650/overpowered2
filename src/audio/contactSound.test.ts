import { Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioSystem, Ctx, DamageInfo, PlayOptions } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { Gore5 } from '../core/gore5';
import type { DamageResult, EnemyInstance } from '../core/gameplay';
import { makeCtx } from '../sandbox/harness';
import { DamageMemory } from '../characters/anatomy/damageMemory';
import { newWoundSpec } from '../characters/anatomy/wounds';
import { Reactions } from './reactions';

const initial = Gore4.sound;
const detail = Gore5.sound;
afterEach(() => { Gore4.sound = initial; Gore5.sound = detail; vi.restoreAllMocks(); });

function rig(enabled = true) {
  Gore4.sound = enabled;
  const player = { position: new Vector3(), armor: 0 } as Ctx['player'];
  const ctx = makeCtx({ player, enemies: { alive: [] } as unknown as Ctx['enemies'] });
  const actor = { id: 'trooper', center: new Vector3(2, 1, -3), uid: 77, alive: true } as unknown as EnemyInstance;
  const calls: (PlayOptions & { id: string})[] = [];
  const tails: (PlayOptions & { id: string})[] = [];
  const stop = vi.fn();
  const moves: Vector3[] = [];
  const gate = { open: true };
  const audio = {
    play(id: string, o: PlayOptions) { calls.push({ id, ...o, position: o.position?.clone() }); },
    playTracked(id: string, o: PlayOptions) {
      tails.push({ id, ...o, position: o.position?.clone() });
      return { startedAt: ctx.time.realElapsed, stop, setPosition(p: Vector3) { moves.push(p.clone()); } };
    },
  } as unknown as AudioSystem;
  const reactions = new Reactions(ctx, audio, () => gate.open);
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) { reactions.update(1 / 60, null); ctx.time.tick(1 / 60); }
  };
  const hit = (over: Partial<DamageInfo> = {}, options: Partial<DamageResult> = {}) => {
    const damage: DamageInfo = {
      type: 'bullet', source: 'judge', amount: 120, force: 40, point: actor.center.clone(),
      dir: new Vector3(0, 0, -1), region: 'chest', ...over,
    };
    const result = { dealt: damage.amount, headshot: false, killed: false, blocked: false, severed: [], ...options };
    ctx.events.emit('enemy:hit', { enemy: actor, damage, result });
    return damage;
  };
  const body = (distance = -3) => ctx.events.emit('gore:impact', {
    position: new Vector3(2, 0, distance), material: 'armored', strength: .65,
    surface: 'concrete', wet: true, kind: 'body', massScale: 1.55,
  });
  const scene = () => ctx.events.emit('execution:start', { enemy: actor, kind: 'takedown' });
  return { actor, ctx, gate, calls, tails, stop, moves, reactions, hit, step, body, scene };
}

/** Place an actual measured hit in the book before delivering its audio event. */
function site() {
  const r = rig();
  const book = new DamageMemory();
  const wound = { ...newWoundSpec(), radius: 0.0125, regions: 1, cz: 0.1 };
  const surface = { part: -1, normal: new Vector3(0, 0, -1), point: new Vector3(0, 0, 0.1), mask: 1 };
  Object.assign(r.actor, { char: { woundCells: book.cells } });
  function strike() {
    return book.strike(book.find(wound, true, 2), wound, true, 2, 0, wound.kind, wound.radius, wound.depth);
  }
  function listen(over: Partial<DamageInfo> = {}, options: Partial<DamageResult> = {}) {
    const d = r.hit({ surface, bone: 2, ...over }, options);
    const mix = r.reactions.contacts!;
    const cut = (id: string) => ({ ...mix.material(id, r.ctx.time.frame, d.point, 1, 7)! });
    return {
      wet: cut('flesh_bullet_impact'), hard: cut('flesh_bullet_hard'), body: cut('bullet_body'),
      punch: mix.thudPitch, gain: mix.thudGain, length: mix.thudLength, confirm: mix.confirmGain,
    };
  }
  return { ...r, book, surface, strike, listen };
}

describe('contact audio', () => {
  it('edits only selected local material samples in place and leaves a short gap before a single moving release', () => {
    const r = rig();
    const rand = vi.spyOn(Math, 'random');
    const hit = r.hit();
    const mix = r.reactions.contacts!;
    const cut = (id: string, n = 7) => mix.material(id, r.ctx.time.frame, hit.point, 3, n);
    expect(cut('flesh_bullet_impact')).toMatchObject({ offset: .148, duration: .18 });
    expect(cut('flesh_bullet_impact', 6)!.offset).toBe(0);
    expect(cut('corpse_body')).toBeNull();
    expect(mix.material('bullet_body', r.ctx.time.frame, new Vector3(), 0, 6)).toBeNull();
    expect(r.calls[0]).toMatchObject({ id: 'hit_marker', delay: 0 });
    r.step(16);
    expect(r.tails).toEqual([]);
    expect(r.calls.find(c => c.id === 'hit_punch')?.dry).toBe(true);
    expect(r.calls.find(c => c.id === 'hit_confirm')?.dry).toBeFalsy();
    expect(cut('flesh_bullet_impact')).toBeNull();
    hit.point.setScalar(60); // Game scratch is reused.
    r.actor.center.x += 1;
    r.step(5);
    expect(r.tails).toHaveLength(1);
    expect(r.tails[0]).toMatchObject({ id: 'blood_drip', position: new Vector3(3, 1, -3), pitchJitter: 0, dry: false });
    expect(r.tails[0]!.variant).toBeGreaterThanOrEqual(0);
    r.actor.center.x += 0.3;
    r.step();
    expect(r.moves.at(-1)?.x).toBeCloseTo(3.3);
    r.step(50);
    expect(r.tails).toHaveLength(1);
    expect(rand).not.toHaveBeenCalled();
  });

  it('exposes and then loses the hard knock at a single worn site, even across long pauses', () => {
    const r = site();
    const rand = vi.spyOn(Math, 'random');
    const sample = () => { r.strike(); const layers = r.listen(); r.step(65); return layers; };
    const fresh = sample();
    const open = sample();
    sample();
    const hard = sample();
    expect(r.book.cells[0]!.muscle).toBe(0);
    expect(open.body.gain).toBeLessThan(fresh.body.gain);
    expect(open.wet.pitch).toBeLessThan(fresh.wet.pitch);
    expect(open.confirm).toBeLessThan(fresh.confirm);
    expect(hard.punch).toBeGreaterThan(fresh.punch);
    expect(hard.length).toBeLessThan(open.length);
    expect(hard.hard.gain).toBeGreaterThan(open.hard.gain);
    for (let i = 0; i < 3; i++) r.strike();
    const spent = sample();
    expect(r.book.cells[0]!.fracture).toBe(1);
    expect(spent.gain).toBeLessThan(hard.gain);
    expect(spent.punch).toBeLessThan(fresh.punch);
    expect(r.tails.map(t => t.id)).toEqual(['blood_drip', ...Array(4).fill('wet_squelch')]);
    expect(r.tails.every(t => !t.dry && t.pitchJitter === 0 && t.variant != null)).toBe(true);
    const punches = r.calls.filter(t => t.id === 'hit_punch');
    expect(punches.at(-1)!.volume).toBeLessThan(punches[0]!.volume!);
    expect(rand).not.toHaveBeenCalled();
  });

  it('uses a measured surface, rejects other sheets and never holds live book or scratch references', () => {
    const r = site();
    for (let i = 0; i < 4; i++) r.strike();
    const old = r.book.save();
    const unmarked = site().listen();
    for (const over of [
      { bone: 3 }, { surface: undefined }, { surface: { ...r.surface, mask: 2 } },
      { surface: { ...r.surface, point: new Vector3(0, 0, 0.106) } },
      { surface: { ...r.surface, normal: new Vector3(0, 0, 1) } },
      { surface: { ...r.surface, point: new Vector3(0.05, 0, 0.1) } },
    ]) {
      expect(r.listen(over)).toEqual(unmarked);
      r.step(60);
    }
    expect(r.book.save()).toEqual(old);
    r.surface.point.x = 0.005;
    const worn = r.listen();
    expect(worn.punch).toBeGreaterThan(unmarked.punch);
    r.surface.point.setScalar(8);
    r.book.cells.length = 0;
    r.step(60);
    expect(r.tails.at(-1)).toMatchObject({ id: 'wet_squelch', dry: false });
    expect(r.listen()).toEqual(unmarked);
  });

  it('distinguishes an attached fitting from a broken one without a second release', () => {
    const r = site();
    const through = r.listen({}, { armour: 'through' });
    r.step(25);
    expect(r.tails).toHaveLength(1);
    r.step(40);
    const broken = r.listen({}, { armour: 'broken' });
    r.step(25);
    expect(r.tails).toHaveLength(1);
    r.step(40);
    expect(r.tails.map(t => t.id)).toEqual(['ragdoll_gear_rattle', 'ragdoll_gear_rattle']);
    expect(broken.punch).toBeLessThan(through.punch);
    expect(broken.wet.gain).toBeGreaterThan(through.wet.gain);
    expect(broken.wet.delay).toBeGreaterThan(through.wet.delay);
    expect(r.tails[1]!.pitch).toBeLessThan(r.tails[0]!.pitch!);
    expect(r.tails[1]!.duration).toBeGreaterThan(r.tails[0]!.duration!);
  });

  it('leaves one short dry tick at the end of a rapid run, then restores the room and material', () => {
    const r = site();
    const rapid = () => { r.strike(); return r.listen({ source: 'smg', amount: 25, force: 10 }); };
    const first = rapid();
    for (let i = 0; i < 6; i++) {
      r.step(5);
      const repeat = rapid().wet;
      expect(repeat.duration / repeat.pitch + repeat.delay).toBeLessThan(first.wet.duration);
    }
    r.step(5);
    const last = rapid();
    expect(last.wet.send).toBeLessThan(first.wet.send);
    expect(last.hard.duration).toBeLessThan(first.hard.duration);
    expect(r.tails).toHaveLength(0);
    r.step(60);
    expect(r.tails).toHaveLength(1);
    expect(r.tails[0]).toMatchObject({ id: 'blood_drip', dry: true });
    expect(r.tails[0]!.duration).toBeLessThan(0.2);
    expect(r.listen().wet.send).toBeGreaterThan(last.wet.send);
    r.step(60);
    expect(r.tails.at(-1)).toMatchObject({ id: 'wet_squelch', dry: false });
  });

  it('sound5=0 retains the old dry release, sample edits, armour timing and sends', () => {
    Gore5.sound = false;
    const r = site();
    const fresh = r.listen();
    r.step(60);
    for (let i = 0; i < 4; i++) r.strike();
    expect(r.listen()).toEqual(fresh);
    r.step(60);
    expect(r.tails[1]).toMatchObject({ id: 'blood_drip', dry: true, duration: 0.2 });
    expect(r.calls.find(t => t.id === 'hit_punch')?.dry).toBeFalsy();
    const gear = r.listen({}, { armour: 'broken' });
    expect(gear.wet).toMatchObject({ delay: 0.032, gain: 0.32, pitch: 1, send: 1 });
    r.step(25);
    expect(r.tails[2]).toMatchObject({ id: 'ragdoll_gear_rattle', dry: true, duration: 0.29 });
    r.listen(); r.step(4);
    expect(r.listen().hard).toMatchObject({ pitch: 1, send: 1, duration: 0.235 });
  });

  it('tightens a run, spends one tail after the last contact and opens up on a new body', () => {
    const r = rig();
    const rapid = { source: 'smg', amount: 25, force: 10 };
    for (let i = 0; i < 8; i++) { r.hit(rapid); r.step(i % 2 ? 5 : 4); }
    expect(r.calls.filter(c => c.id === 'hit_marker')).toHaveLength(8);
    expect(r.tails).toHaveLength(0);
    const punches = r.calls.filter(c => c.id === 'hit_punch');
    expect(punches).toHaveLength(8);
    expect(punches[6]!.duration).toBeLessThan(punches[0]!.duration!);
    r.step(21);
    expect(r.tails.map(c => c.id)).toEqual(['blood_drip']);
    r.hit(rapid);
    expect(r.stop).toHaveBeenCalledWith(.014);
    r.step(5);
    r.hit(rapid);
    r.step(5);
    Object.assign(r.actor, { uid: 78 });
    r.hit(rapid);
    r.step(30);
    expect(r.calls.filter(c => c.id === 'hit_punch').at(-1)!.duration).toEqual(punches[0]!.duration);
    expect(r.tails).toHaveLength(1);
  });

  it('folds pellets into one heavier sound and cancels the release on a later head pellet or kill', () => {
    for (const last of [{}, { headshot: true }, { killed: true }]) {
      const r = rig();
      const pellet = { type: 'pellet', source: 'shotgun', amount: 14, force: 16 } as const;
      for (let i = 0; i < 6; i++) r.hit(pellet);
      r.hit(pellet, last);
      r.step(40);
      expect(r.calls.filter(c => c.id === 'hit_punch')).toHaveLength('headshot' in last ? 0 : 1);
      expect(r.tails).toHaveLength(Object.keys(last).length ? 0 : 1);
    }
  });

  it('distinguishes kit through a plate, defers to nearby landing and keeps one rattle on a fall', () => {
    const r = rig();
    r.hit({}, { armour: 'through' });
    r.step(28);
    expect(r.tails.map(c => c.id)).toEqual(['ragdoll_gear_rattle']);
    r.body(-10);
    expect(r.stop).not.toHaveBeenCalled();
    r.body();
    expect(r.stop).toHaveBeenCalledOnce();
    const before = rig(false); before.body();
    const after = rig(); after.body();
    expect(after.calls.map(c => c.id)).toEqual(before.calls.map(c => c.id));
    const gear = after.calls.filter(c => c.id === 'ragdoll_gear_rattle');
    expect(gear).toHaveLength(1);
    expect(gear[0]!.delay).toBeGreaterThan(.12);
    expect(gear[0]!.duration).toBe(.39);
    expect(after.calls.find(c => c.id === 'flesh_slosh')!.duration).toBeUndefined();
  });

  it('uses no added starts for remote, blocked, machine, energy, blunt or distant hits', () => {
    for (const test of ['remote', 'blocked', 'machine', 'energy', 'rubber', 'mid', 'far', 'disabled']) {
      const r = rig(test !== 'disabled');
      if (test === 'remote') r.ctx.coop = { world: {notMine: () => true } } as unknown as Ctx['coop'];
      if (test === 'machine') Object.assign(r.actor, {machine: true, id: 'drone'});
      if (test === 'mid') r.actor.center.z = -15;
      if (test === 'far') r.actor.center.z = -32;
      r.hit({ vaporize:test === 'energy', load:test === 'rubber' ? 'rubber' : undefined }, { blocked:test === 'blocked' });
      expect(r.reactions.contacts?.current ?? false, test).toBe(test === 'mid');
      r.step(42);
      expect(r.tails, test).toHaveLength(0);
    }
  });

  it('drops stale details on pause, reset, execution, owner reuse, teleport, death, movement out of range or pressure', () => {
    for (const test of ['pause', 'reset', 'scene', 'reuse', 'teleport', 'dead', 'range', 'pressure', 'land']) {
      const r = rig();
      r.hit(); r.step(8);
      if (test === 'pause') r.ctx.events.emit('game:state', {from: 'playing', to: 'paused'});
      if (test === 'reset') r.reactions.reset();
      if (test === 'scene') r.scene();
      if (test === 'reuse') Object.assign(r.actor, {uid: 999});
      if (test === 'teleport') r.actor.center.x -= 7;
      if (test === 'dead') r.actor.alive = false;
      if (test === 'range') r.ctx.player.position.set(0, 0, 18);
      if (test === 'pressure') r.gate.open = false;
      if (test === 'land') r.body();
      r.step(30); r.gate.open = true; r.step(30);
      expect(r.tails, test).toHaveLength(0);
    }
  });

  it('leaves authored executions on the previous mix, including the landing', () => {
    const before = rig(false);
    const during = rig();
    vi.spyOn(Math, 'random').mockReturnValue(.55);
    for (const r of [before, during]) { r.scene(); r.hit(); r.step(35); r.body(); }
    expect(during.calls).toEqual(before.calls);
    expect(during.tails).toHaveLength(0);
    during.ctx.events.emit('execution:end', {enemy:during.actor, kind: 'takedown', aborted: true });
    during.hit(); during.step(30);
    expect(during.tails).toHaveLength(1);
  });

  it('keeps the first two sizes of drop, folds repeats locally and releases the floor to its own sounds', () => {
    const r = rig();
    const mix = r.reactions.contacts!;
    const near = new Vector3(2, 0, -3);
    const far = new Vector3(7, 0, -3);
    const fold = (size: string, point = near) => mix.foldDrop('impact_decal_drop_' + size, point);
    expect(fold('small')).toBe(false);
    r.hit();
    expect(fold('small')).toBe(false);
    expect(fold('medium')).toBe(true);
    expect(fold('large')).toBe(false);
    expect(fold('large')).toBe(true);
    expect(fold('small', far)).toBe(false);
    expect(mix.foldDrop('impact_decal_wet', near)).toBe(false);
    r.step(4);
    expect(fold('small')).toBe(false);
    expect(fold('large')).toBe(true);
    r.step(100);
    expect(fold('small')).toBe(false);
    expect(fold('small')).toBe(false);
    r.hit();
    expect(fold('large')).toBe(false);
    r.scene();
    expect(fold('large')).toBe(false);
  });

  it('bounds sustained pressure, never overlaps release voices, and can cut one when priority dialogue starts', () => {
    const r = rig();
    for (let i = 0; i < 10; i++) { r.hit(); r.step(20); }
    expect(r.tails).toHaveLength(5);
    expect(r.stop).toHaveBeenCalledTimes(5);
    r.hit();
    r.step(20);
    expect(r.tails).toHaveLength(6);
    r.gate.open = false;
    r.step();
    expect(r.stop).toHaveBeenCalledTimes(6);
  });
});
