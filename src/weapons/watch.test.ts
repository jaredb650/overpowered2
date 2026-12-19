/**
 * A friend's weapons on this screen (co-op): the remote FX table, and the Watcher that draws a shot from it with the shooter's
 * own code. On the test range the player fires a gun and a Watcher is handed the same shot: it must draw the same thing, and
 * hurt nothing.
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FireNote, ModId, ProjectileSpec, WeaponId } from '../core/gameplay';
import { TUNING, WEAPONS, WEAPON_ORDER } from './data';
import { MODS, MOD_ORDER, moddedDef } from './mods';
import { makeRange, type Dummy, type Range } from './testkit';
import { REMOTE_FX, REMOTE_MODS, WATCHED, Watcher, plainNote, type Shooter } from './watch';
import { KICK_RULES } from './melee/kickData';
import { FLURRY_SINK } from './melee/stabSink';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const BEAM = TUNING.lance.beam;
const GIANT = TUNING.lance.giant;

describe('the remote FX table', () => {
  it('has a row for every weapon, of the kind that weapon\'s own row fires', () => {
    for (const id of WEAPON_ORDER) {
      const def = WEAPONS[id];
      const want = def.bellows ? 'bellows' : def.mode === 'melee' ? 'melee' : def.mode === 'stream' ? 'hose' : def.mode === 'charge' ? 'lance'
        : def.round || def.mode === 'paint' ? 'projectile' : def.pellets > 1 ? 'pellets' : 'rounds';
      expect(REMOTE_FX[id], id).toBeDefined();
      expect(REMOTE_FX[id].kind, id).toBe(want);
      expect(REMOTE_FX[id].sees.length, id).toBeGreaterThan(10);
    }
    expect(Object.keys(REMOTE_FX).sort()).toEqual([...Object.keys(WEAPONS)].sort());
  });

  it('says what a watcher sees of every mod', () => {
    expect(Object.keys(REMOTE_MODS).sort()).toEqual([...MOD_ORDER].sort());
    for (const id of MOD_ORDER) {
      const row = REMOTE_MODS[id];
      const patch = MODS[id].patch;
      expect(row.sees.length, id).toBeGreaterThan(5);
      // A mod that changes the flash, the report, the tracer or the load is one a watcher sees or hears.
      if (patch.muzzle || patch.tracer || patch.load || patch.raufoss || patch.flak || patch.akimbo) expect(row.look, id).not.toBe('none');
    }
  });
});

/** A friend standing where the range's player stands, their gun a little ahead and to the right. */
function friend(at = v(0, 1, 0)): Shooter & { gestures: string[] } {
  const gestures: string[] = [];
  return {
    eye: at.clone(), forward: v(0, 0, -1), velocity: v(0, 0, 0), gestures, seat: 1,
    muzzle: (out: THREE.Vector3) => out.copy(at).add(v(0.2, -0.2, -0.5)),
    gesture: kind => { gestures.push(kind); },
  };
}

/** One plain round down the aim, as a friend's `fire` hands it to the watcher. */
const plain = (): FireNote => ({ kind: 'gun', left: false, barrel: 0, rays: 1, cone: 0, seed: 0, alt: false, aimed: false, to: v(0, 0, 0) });

/** Counts every fx call by name on top of the range's own recorder. */
function count(r: Range): Record<string, number> {
  const calls: Record<string, number> = {};
  const fx = r.ctx.fx;
  r.ctx.fx = new Proxy(fx, {
    get: (t, k) => {
      const value = Reflect.get(t, k);
      if (typeof k !== 'string' || typeof value !== 'function') return value;
      return (...args: unknown[]) => { calls[k] = (calls[k] ?? 0) + 1; return (value as (...a: unknown[]) => unknown)(...args); };
    },
  });
  return calls;
}

describe('a friend\'s shots, drawn here', () => {
  let r: Range;
  let notes: { weapon: WeaponId; origin: THREE.Vector3; dir: THREE.Vector3; note: FireNote }[];
  let off: () => void;

  beforeEach(async () => {
    r = await makeRange();
    notes = [];
    off = r.ctx.events.on('weapon:fired', e => notes.push({
      weapon: e.weapon, origin: e.origin.clone(), dir: e.dir.clone(), note: { ...e.note!, to: e.note!.to.clone() },
    }));
    return () => off();
  });

  const draw = (weapon: WeaponId, give = true): void => {
    if (give) r.weapons.give(weapon);
    r.weapons.switchTo(weapon);
    r.run(1);
    notes.length = 0;
  };
  const pull = (seconds = 0.05): void => {
    r.input.simulate('fire', true);
    r.run(seconds);
    r.input.simulate('fire', false);
    r.run(0.05);
  };
  const ends = (): string[] => r.record.tracers.map(t => t.to.toArray().map(n => n.toFixed(3)).join(',')).sort();

  it('a single player\'s spread is not seeded: nothing changes off the wire', () => {
    r.wall(-10, 1);
    draw('shotgun');
    pull();
    expect(notes).toHaveLength(1);
    expect(notes[0]!.note.rays).toBe(WEAPONS.shotgun.pellets);
    expect(notes[0]!.note.seed).toBe(0);
  });

  it('shotgun pellets land where the shooter\'s did, from the seed, and strike nobody', () => {
    (r.ctx as unknown as { coop?: unknown }).coop = {};
    r.wall(-10, 1);
    const man = r.enemies.add(3, -6) as Dummy;
    draw('shotgun');
    pull();
    const shot = notes[0]!;
    expect(shot.note.seed).not.toBe(0);
    expect(shot.note.cone).toBeCloseTo(WEAPONS.shotgun.spread, 6);
    const mine = ends();
    const impacts = r.record.impacts.length;
    expect(mine).toHaveLength(WEAPONS.shotgun.pellets);

    r.record.tracers.length = r.record.impacts.length = 0;
    const body = friend();
    const watcher = new Watcher(r.ctx, body);
    // The man now stands in the pattern: a watcher's pellets stop on him, and he takes nothing.
    man.position.set(0, 0, -6);
    man.center.set(0, 1.2, -6);
    const before = WATCHED.rays;
    watcher.fire('shotgun', shot.origin, shot.dir, shot.note);
    expect(WATCHED.rays - before).toBe(WEAPONS.shotgun.pellets);
    expect(man.hits).toHaveLength(0);
    expect(man.health).toBe(man.maxHealth);
    expect(body.gestures).toEqual(['shoot']);
    // Every tracer leaves their muzzle, not their eye.
    for (const t of r.record.tracers) expect(t.from.distanceTo(v(0.2, 0.8, -0.5))).toBeLessThan(1e-6);

    // With nobody in the way the same pellets land on the same spots of the wall.
    man.position.set(30, 0, -6);
    man.center.set(30, 1.2, -6);
    r.record.tracers.length = r.record.impacts.length = 0;
    watcher.fire('shotgun', shot.origin, shot.dir, shot.note);
    expect(ends()).toEqual(mine);
    expect(r.record.impacts).toHaveLength(impacts);
    expect(r.record.decals.length).toBeGreaterThanOrEqual(0);
  });

  it('flechettes: more darts from the same seed, the needle tracer, needles in the wall', () => {
    (r.ctx as unknown as { coop?: unknown }).coop = {};
    r.wall(-10, 1);
    draw('shotgun');
    r.weapons.grantMod('shotgunFlechette');
    r.weapons.fitMod('shotgunFlechette', true);
    pull();
    const shot = notes[0]!;
    const darts = Math.round(WEAPONS.shotgun.pellets * 3.5);
    expect(shot.note.rays).toBe(darts);
    const mine = ends();
    r.record.tracers.length = 0;
    const watcher = new Watcher(r.ctx, friend());
    watcher.hold('shotgun', ['shotgunFlechette']);
    expect(watcher.has('shotgunFlechette')).toBe(true);
    const stick = vi.spyOn(r.combat.needles, 'stick');
    watcher.fire('shotgun', shot.origin, shot.dir, shot.note);
    expect(ends()).toEqual(mine);
    expect(r.record.tracers.every(t => t.kind === 'flechette')).toBe(true);
    expect(stick).toHaveBeenCalledTimes(darts);
  });

  it('an AUGER round: the same fragment cones from the shooter\'s seed, nobody struck, and the host gives the crack', () => {
    (r.ctx as unknown as { coop?: unknown }).coop = {};
    const man = r.enemies.add(0, -10) as Dummy;
    draw('auger');
    pull();
    const shot = notes[0]!;
    expect(shot.note.seed).not.toBe(0);
    const frags = () => r.record.tracers.filter(t => t.kind === 'augerSpall').map(t => t.to.toArray().map(n => n.toFixed(3)).join(',')).sort();
    const mine = frags();
    expect(mine).toHaveLength(8);
    const hitsBefore = man.hits.length;

    r.record.tracers.length = 0;
    r.record.sounds.length = 0;
    const watcher = new Watcher(r.ctx, friend());
    const cones = WATCHED.spall, waves = WATCHED.augerWaves;
    watcher.fire('auger', shot.origin, shot.dir, shot.note);
    expect(frags()).toEqual(mine);
    expect(r.record.sounds).toContain('auger_shot');
    expect(r.record.sounds).toContain('auger_action');
    expect(r.record.sounds).toContain('auger_shell_eject');
    expect(WATCHED.spall - cones).toBe(1);
    expect(man.hits.length).toBe(hitsBefore);
    // A guest's screen gives no crack.
    expect(WATCHED.augerWaves).toBe(waves);

    // The host's screen, watching a guest's round: the crack beside its path is given there.
    (r.ctx as unknown as { coop?: unknown }).coop = { hosting: true };
    const dazed: unknown[] = [];
    r.enemies.afflict = ((e: unknown, kind: string) => { if (kind === 'daze') dazed.push(e); }) as typeof r.enemies.afflict;
    const beside = r.enemies.add(0.8, -6);
    watcher.fire('auger', shot.origin, shot.dir, shot.note);
    expect(WATCHED.augerWaves).toBe(waves + 1);
    expect(dazed).toContain(beside);
  });

  it('a kit names a suppressor: the flash and the report are the suppressed ones', () => {
    const watcher = new Watcher(r.ctx, friend());
    const flash = vi.fn();
    const fx = r.ctx.fx;
    r.ctx.fx = new Proxy(fx, { get: (t, k) => (k === 'muzzleFlash' ? flash : Reflect.get(t, k)) });
    r.record.sounds.length = 0;
    watcher.fire('smg', v(0, 1, 0), v(0, 0, -1), { ...plainNote({ to: v(0, 0, 0) } as FireNote), rays: 1 });
    expect(flash.mock.calls.at(-1)![2]).toBe(WEAPONS.smg.muzzle);
    expect(r.record.sounds).toContain(WEAPONS.smg.sounds[0]!.id);
    watcher.hold('smg', ['suppressor', 'notAMod', 'gimletCan']);
    expect(watcher.has('suppressor')).toBe(true);
    expect(watcher.has('gimletCan' as ModId)).toBe(false);
    r.record.sounds.length = 0;
    watcher.fire('smg', v(0, 1, 0), v(0, 0, -1), { ...plainNote({ to: v(0, 0, 0) } as FireNote), rays: 1 });
    expect(flash.mock.calls.at(-1)![2]).toBe('suppressed');
    expect(r.record.sounds).toContain('smg_suppressed_shot');
  });

  it('a friend\'s Hyper Mag: its fire ring, and with the compensator the fire out of the ports, as on their own screen', () => {
    const watcher = new Watcher(r.ctx, friend());
    const flash = vi.fn();
    const fx = r.ctx.fx;
    r.ctx.fx = new Proxy(fx, { get: (t, k) => (k === 'muzzleFlash' ? flash : Reflect.get(t, k)) });
    const shoot = () => {
      r.record.sounds.length = 0;
      watcher.fire('ultramag', v(0, 1, 0), v(0, 0, -1), { ...plainNote({ to: v(0, 0, 0) } as FireNote), rays: 1 });
      return flash.mock.calls.at(-1)![2];
    };
    watcher.hold('ultramag', ['ultramagHyper']);
    expect(shoot()).toBe('hypermag');
    expect(r.record.sounds).toContain('ultramag_hyper_shot');
    watcher.hold('ultramag', ['ultramagHyper', 'ultramagComp']);
    expect(shoot()).toBe('hypercomp');
    expect(r.record.sounds).toContain('ultramag_hyper_shot');
    // The can wins over both, and the compensator alone leaves the stock flash.
    watcher.hold('ultramag', ['ultramagHyper', 'ultramagCan']);
    expect(shoot()).toBe('suppressed');
    watcher.hold('ultramag', ['ultramagComp']);
    expect(shoot()).toBe(WEAPONS.ultramag.muzzle);
  });

  it('the SPRIG\'s Auto Sear: full auto\'s rounds land where the shooter\'s did from the seed, with its star and report', () => {
    (r.ctx as unknown as { coop?: unknown }).coop = {};
    r.wall(-10, 1);
    draw('sprig');
    r.weapons.grantMod('sprigSear');
    r.weapons.fitMod('sprigSear', true);
    r.weapons.modifiers.bottomlessMag = true;
    pull(0.7);
    const auto = notes.slice(-5);
    expect(auto.every(n => n.note.cone > 0 && n.note.seed !== 0)).toBe(true);
    const mine = r.record.tracers.slice(-5).map(t => t.to.toArray().map(n => n.toFixed(3)).join(','));
    r.record.tracers.length = 0;
    const flash = vi.fn();
    const fx = r.ctx.fx;
    r.ctx.fx = new Proxy(fx, { get: (t, k) => (k === 'muzzleFlash' ? flash : Reflect.get(t, k)) });
    const watcher = new Watcher(r.ctx, friend());
    watcher.hold('sprig', ['sprigSear']);
    r.record.sounds.length = 0;
    for (const n of auto) watcher.fire('sprig', n.origin, n.dir, n.note);
    expect(r.record.tracers.map(t => t.to.toArray().map(n => n.toFixed(3)).join(','))).toEqual(mine);
    // Fanned, not down one line.
    expect(new Set(mine).size).toBe(5);
    expect(flash.mock.calls.slice(-5).every(c => c[2] === 'sprigAuto')).toBe(true);
    expect(r.record.sounds.filter(id => id === 'sprig_shot_auto')).toHaveLength(5);
    // Off the wire a full-auto round comes already drawn: its cone and no seed. It goes where it was told, with the star.
    r.record.tracers.length = 0;
    const drawnDir = v(0.03, 0, -1).normalize();
    watcher.fire('sprig', v(0, 1, 0), drawnDir, { ...plainNote({ to: v(0, 0, 0) } as FireNote), rays: 1, cone: 0.04, seed: 0 });
    expect(flash.mock.calls.at(-1)![2]).toBe('sprigAuto');
    expect(r.record.tracers[0]!.to.x / -r.record.tracers[0]!.to.z).toBeCloseTo(0.03, 2);
    // A semi round (cone 0): straight down the aim, the pistol's pop and the whole shot.
    r.record.tracers.length = 0;
    r.record.sounds.length = 0;
    watcher.fire('sprig', v(0, 1, 0), v(0, 0, -1), { ...plainNote({ to: v(0, 0, 0) } as FireNote), rays: 1 });
    expect(flash.mock.calls.at(-1)![2]).toBe('pistol');
    expect(r.record.sounds).toContain('sprig_shot');
    expect(r.record.tracers[0]!.to.x).toBeCloseTo(0, 6);
    // Through the can, full auto stays the small suppressed flash and the suppressed report.
    watcher.hold('sprig', ['sprigSear', 'sprigCan']);
    r.record.sounds.length = 0;
    watcher.fire('sprig', auto[0]!.origin, auto[0]!.dir, auto[0]!.note);
    expect(flash.mock.calls.at(-1)![2]).toBe('suppressed');
    expect(r.record.sounds).toContain('sprig_suppressed_shot');
  });

  it('a round that goes through cover goes through it for the watcher: entry, exit crater and the tracer beyond', () => {
    r.wall(-10, 0.3);
    r.wall(-20, 4);
    const watcher = new Watcher(r.ctx, friend());
    watcher.fire('harrow', v(0, 1, 0), v(0, 0, -1), { ...plainNote({ to: v(0, 0, 0) } as FireNote), rays: 1 });
    expect(r.record.tracers.length).toBe(2);
    expect(r.record.decals.some(d => d.kind === 'exit')).toBe(true);
    expect(r.record.tracers[1]!.to.z).toBeCloseTo(-20, 2);
  });

  it('Raufoss bursts and throws its pellets for the watcher, and nothing is blown up', () => {
    r.wall(-10, 0.3);
    const man = r.enemies.add(0, -14) as Dummy;
    const calls = count(r);
    const watcher = new Watcher(r.ctx, friend());
    watcher.hold('sabot', ['raufoss']);
    watcher.fire('sabot', v(0, 1, 0), v(0, 0, -1), { ...plainNote({ to: v(0, 0, 0) } as FireNote), rays: 1 });
    expect(r.record.tracers[0]!.kind).toBe('raufoss');
    expect(r.record.tracers.length).toBe(1 + TUNING.raufoss.pellets);
    expect(calls.burst).toBeGreaterThan(0);
    expect(calls.ring).toBeGreaterThan(0);
    expect(r.record.sounds).toContain('cannon_burst');
    expect(r.record.explosions).toBe(0);
    expect(man.hits).toHaveLength(0);
  });

  it('the Lance\'s rail: the line, a burst at each body, and not a scratch on them', () => {
    const men = [r.enemies.add(0, -8), r.enemies.add(0, -12), r.enemies.add(0, -16)] as Dummy[];
    const calls = count(r);
    const body = friend();
    const watcher = new Watcher(r.ctx, body);
    const blast = vi.spyOn(r.combat, 'explode');
    watcher.fire('lance', v(0, 1, 0), v(0, 0, -1), plainNote({ to: v(0, 0, 0) } as FireNote, 'rail'));
    expect(calls.beam).toBeGreaterThanOrEqual(2);
    expect(r.record.sounds).toContain('lance_thunder');
    expect(r.record.sounds).toContain('railgun_fire');
    for (let i = 0; i < 60; i++) { r.ctx.time.tick(1 / 60); watcher.update(1 / 60); r.combat.update(); }
    // A burst booked at each body the line crossed: its bolt and its ring. The blast itself is the shooter's to send.
    expect(calls.arc).toBeGreaterThanOrEqual(1 + men.length);
    expect(calls.ring).toBeGreaterThanOrEqual(men.length);
    expect(blast).toHaveBeenCalledTimes(men.length);
    expect(r.record.explosions).toBe(0);
    for (const man of men) {
      expect(man.hits).toHaveLength(0);
      expect(man.health).toBe(man.maxHealth);
    }
    expect(r.combat.watching).toBe(0);
    // Nothing of the one who pulled the trigger: no shove, and the player's own cell is untouched.
    expect(r.player.velocity.length()).toBe(0);
    watcher.dispose();
  });

  it('the Lance\'s beam pours down their aim for its second, follows it, burns nobody, and stops when told', () => {
    r.wall(-30, 1);
    const man = r.enemies.add(0, -10) as Dummy;
    const calls = count(r);
    const body = friend();
    const watcher = new Watcher(r.ctx, body);
    const loops: string[] = [];
    (r.ctx.audio as unknown as { startLoop: (id: string, o?: { position?: THREE.Vector3 }) => unknown }).startLoop = (id, o) => {
      loops.push(`${id}:${o?.position ? 'placed' : 'flat'}`);
      return { alive: true, setVolume() {}, setPitch() {}, setPosition() {}, stop() {} };
    };
    const flash = vi.fn();
    (r.ctx.render as unknown as { post: unknown }).post = { flash, chromatic: flash, radialBlur: flash };
    watcher.fire('lance', v(0, 1, 0), v(0, 0, -1), plainNote({ to: v(0, 0, 0) } as FireNote, 'beam'));
    expect(watcher.beaming).toBe(true);
    // Heard from their gun, not in this player's head.
    expect(loops).toEqual(['lance_beam_loop:placed', 'orbital_beam_loop:placed']);
    const step = (seconds: number): void => {
      for (let i = 0; i < Math.round(seconds * 60); i++) { r.ctx.time.tick(1 / 60); watcher.update(1 / 60); r.combat.update(); }
    };
    step(0.3);
    expect(watcher.beaming).toBe(true);
    expect(calls.sparks).toBeGreaterThan(0);
    expect(r.record.decals.some(d => d.kind === 'scorch' && Math.abs(d.at.z + 30) < 0.01)).toBe(true);
    // They swing it: the end of it goes where they now look.
    body.forward.set(Math.sin(0.3), 0, -Math.cos(0.3));
    r.record.decals.length = 0;
    step(0.3);
    expect(r.record.decals.some(d => d.kind === 'scorch' && d.at.x > 3)).toBe(true);
    // No screen effects, no hit on the man in it, and he is not set alight here.
    expect(flash).not.toHaveBeenCalled();
    expect(man.hits).toHaveLength(0);
    expect(man.burning).toBe(0);
    step(BEAM.seconds);
    expect(watcher.beaming).toBe(false);

    watcher.fire('lance', v(0, 1, 0), v(0, 0, -1), plainNote({ to: v(0, 0, 0) } as FireNote, 'beam'));
    step(0.2);
    expect(watcher.beaming).toBe(true);
    watcher.loop('beam', null, null);
    expect(watcher.beaming).toBe(false);
    expect(r.combat.watching).toBe(0);
    watcher.dispose();
  });

  it('the giant ball flies their line and goes off where their game says, harming nothing', () => {
    r.wall(-40, 1);
    const man = r.enemies.add(0, -6) as Dummy;
    const watcher = new Watcher(r.ctx, friend());
    watcher.fire('lance', v(0, 1, 0), v(0, 0, -1), plainNote({ to: v(0, 0, 0) } as FireNote, 'giant'));
    const step = (seconds: number): void => {
      for (let i = 0; i < Math.round(seconds * 60); i++) { r.ctx.time.tick(1 / 60); watcher.update(1 / 60); r.combat.update(); }
    };
    step(0.5);
    // It passes the man it would have gone off on: whom it touches is the shooter's game's to say.
    expect(watcher.giantAt).not.toBeNull();
    expect(watcher.giantAt!.z).toBeLessThan(-6);
    step(0.2);
    watcher.loop('giant', v(0, 1, -6), null);
    expect(watcher.giantAt).toBeNull();
    expect(r.record.sounds).toContain('lance_nova');
    expect(r.record.blasts.length).toBeGreaterThan(0);
    for (const at of r.record.blasts) expect(at.distanceTo(v(0, 1, -6))).toBeLessThan(GIANT.blast);
    expect(man.hits).toHaveLength(0);

    // With no word from their game it waits at the wall a moment, then goes off there.
    r.record.blasts.length = 0;
    watcher.fire('lance', v(0, 1, 0), v(0, 0, -1), plainNote({ to: v(0, 0, 0) } as FireNote, 'giant'));
    step(40 / GIANT.speed + 1);
    expect(watcher.giantAt).toBeNull();
    expect(r.record.blasts.some(at => at.z < -30)).toBe(true);
    expect(man.hits).toHaveLength(0);
    watcher.dispose();
  });

  it('a friend\'s rocket flies and ends on the wall with no blast of its own; a stake stands in the wall', () => {
    r.wall(-20, 1);
    const man = r.enemies.add(4, -10) as Dummy;
    const watcher = new Watcher(r.ctx, friend());
    const spec: ProjectileSpec = {
      origin: v(0, 1, -0.25), velocity: v(0, 0, -TUNING.rocket.speed), kind: 'rocket', team: 'player', damage: 1, source: 'rocket',
      trail: 'smoke', explosion: { radius: 1, damage: 0, kind: 'rocket' },
    };
    watcher.launch(spec);
    expect(r.combat.projectiles.count).toBe(1);
    expect(r.combat.projectiles.active[0]!.cosmetic).toBe(true);
    r.run(0.1);
    expect(r.record.puffs.length).toBeGreaterThan(0);
    r.run(2);
    expect(r.combat.projectiles.count).toBe(0);
    expect(r.record.explosions).toBe(0);
    expect(man.hits).toHaveLength(0);

    // A copy that is still flying when the shooter's own goes off ends there, by its number.
    watcher.launch({ ...spec, origin: v(0, 1, -0.25), velocity: v(0, 0, -TUNING.rocket.speed), tag: 5 });
    r.run(0.05);
    expect(r.combat.projectiles.count).toBe(1);
    watcher.landed(4, v(0, 1, -9));
    expect(r.combat.projectiles.count).toBe(1);
    watcher.landed(5, v(0, 1, -9));
    expect(r.combat.projectiles.count).toBe(0);
    expect(r.record.explosions).toBe(0);

    const stick = vi.spyOn(r.combat.projectiles.visuals, 'stick');
    watcher.launch({ origin: v(0, 1, -0.25), velocity: v(0, 0, -TUNING.stake.speed), kind: 'stake', team: 'player', damage: 1, source: 'stakegun', trail: 'none' });
    r.run(1);
    expect(stick).toHaveBeenCalledOnce();
    expect(r.record.sounds).toContain('stake_hit_wall');
    // Aimed at the man, a friend's stake stops on him and he takes nothing.
    watcher.launch({ origin: v(0, 1, -0.25), velocity: v(4, 0.2, -9.75).normalize().multiplyScalar(TUNING.stake.speed), kind: 'stake', team: 'player', damage: 1, source: 'stakegun', trail: 'none' });
    r.run(1);
    expect(man.hits).toHaveLength(0);
    expect(r.combat.projectiles.count).toBe(0);
    expect(r.combat.watching).toBe(0);
  });

  it('a friend\'s stake flies on through a body and ends where the shooter says theirs stopped', () => {
    r.wall(-30, 1);
    const man = r.enemies.add(0, -10) as Dummy;
    const watcher = new Watcher(r.ctx, friend());
    const stake = (): ProjectileSpec => ({ origin: v(0, 1.2, -0.25), velocity: v(0, 0, -TUNING.stake.speed), kind: 'stake', team: 'player', damage: 1, source: 'stakegun', trail: 'none', tag: 9 });
    // Nobody has said it stopped: it goes through the man (who may stand elsewhere on the shooter's screen) to the wall.
    const stick = vi.spyOn(r.combat.projectiles.visuals, 'stick');
    watcher.launch(stake());
    r.run(1.5);
    expect(man.hits).toHaveLength(0);
    expect(stick).toHaveBeenCalledOnce();
    // The shooter's stopped in a body 10 m out: the copy ends there, wherever it had got to.
    watcher.launch(stake());
    r.run(0.02);
    expect(r.combat.projectiles.active.some(p => p.kind === 'stake' && p.cosmetic && !p.resting)).toBe(true);
    watcher.landed(9, v(0, 1.2, -10));
    expect(r.combat.projectiles.active.some(p => p.kind === 'stake' && p.cosmetic && !p.resting)).toBe(false);
    expect(man.hits).toHaveLength(0);
    expect(r.combat.watching).toBe(0);
  });

  it('a friend\'s rounds mark the corpses on this screen, and decide nothing', () => {
    r.wall(-20, 1);
    const corpse = { distance: 6, point: v(0, 1, -6), normal: v(0, 0, 1), handle: 1, bone: 0, region: 'chest' };
    const struck = vi.fn();
    const gore = r.ctx.gore;
    r.ctx.gore = new Proxy(gore, { get: (t, k) => k === 'raycastCorpses' ? () => corpse : k === 'damageCorpse' ? struck : Reflect.get(t, k) });
    const watcher = new Watcher(r.ctx, friend());
    watcher.hold('smg', []);
    watcher.fire('smg', v(0, 1, 0), v(0, 0, -1), plain());
    expect(struck).toHaveBeenCalledOnce();
    expect(r.combat.watching).toBe(0);
  });

  it('a perk\'s tracer, told by the shooter, colours the round; the barrels\' whine is heard from their gun', () => {
    r.wall(-20, 1);
    const watcher = new Watcher(r.ctx, friend());
    watcher.hold('smg', []);
    r.record.tracers.length = 0;
    watcher.fire('smg', v(0, 1, 0), v(0, 0, -1), { ...plain(), tracer: 'hellfire' });
    watcher.fire('smg', v(0, 1, 0), v(0, 0, -1), plain());
    expect(r.record.tracers.map(t => t.kind)).toEqual(['hellfire', WEAPONS.smg.tracer]);
    r.record.sounds.length = 0;
    watcher.loop('whine', null, null, true);
    watcher.loop('whine', null, null, false);
    expect(r.record.sounds).toEqual(['minigun_spinup', 'minigun_spindown']);
  });

  it('the Kiln: their napalm pours from their nozzle down their aim, pools and scorches, and burns nobody', () => {
    r.wall(-8, 1);
    const man = r.enemies.add(0, -4) as Dummy;
    const calls = count(r);
    const body = friend();
    const watcher = new Watcher(r.ctx, body);
    const afflict = vi.fn();
    (r.ctx.enemies as unknown as { afflict: unknown }).afflict = afflict;
    const step = (seconds: number): void => {
      for (let i = 0; i < Math.round(seconds * 60); i++) { r.ctx.time.tick(1 / 60); watcher.update(1 / 60); r.combat.update(); }
    };
    watcher.fire('kiln', v(0, 1, 0), v(0, 0, -1), plainNote({ to: v(0, 0, 0) } as FireNote, 'hose'));
    expect(watcher.pouring).toBe(true);
    expect(r.record.sounds).toContain('flame_ignite');
    step(0.3);
    expect(r.combat.flames.watched).toBeGreaterThan(2);
    expect(calls.hose).toBeGreaterThan(0);
    // Kept on by their word a few times a second; it lands, splashes and leaves a burning patch.
    for (let i = 0; i < 8; i++) {
      watcher.fire('kiln', v(0, 1, 0), v(0, 0, -1), plainNote({ to: v(0, 0, 0) } as FireNote, 'hose'));
      step(0.12);
    }
    expect(calls.napalmSplash).toBeGreaterThan(0);
    expect(r.combat.flames.burning).toBeGreaterThan(0);
    expect(r.combat.flames.patches.filter(p => p.live).every(p => p.cosmetic)).toBe(true);
    expect(r.record.decals.some(d => d.kind === 'scorch')).toBe(true);
    step(1);
    // The man stood in the stream and in the pool: not a hit on him, and nothing set him alight here.
    expect(man.hits).toHaveLength(0);
    expect(afflict).not.toHaveBeenCalled();
    watcher.fire('kiln', v(0, 1, 0), v(0, 0, -1), plainNote({ to: v(0, 0, 0) } as FireNote, 'hose'));
    watcher.loop('hose', null, null);
    expect(watcher.pouring).toBe(false);
    expect(r.record.sounds).toContain('flame_stop');
    // With no word at all it stops by itself.
    watcher.fire('kiln', v(0, 1, 0), v(0, 0, -1), plainNote({ to: v(0, 0, 0) } as FireNote, 'hose'));
    step(0.9);
    expect(watcher.pouring).toBe(false);
    watcher.dispose();
  });

  it('the Bellows: their shockwave is seen and heard and hurts nobody; their beam is up while they say they carry, and no longer', () => {
    r.wall(-20, 1);
    const man = r.enemies.add(0, -4) as Dummy;
    const body = friend();
    const watcher = new Watcher(r.ctx, body);
    const step = (seconds: number): void => {
      for (let i = 0; i < Math.round(seconds * 60); i++) { r.ctx.time.tick(1 / 60); watcher.update(1 / 60); r.combat.update(); }
    };
    watcher.fire('autoclave', v(0, 1, 0), v(0, 0, -1), plainNote({ to: v(0, 0, 0) } as FireNote, 'punt'));
    step(0.3);
    expect(WATCHED.last).toBe('autoclave:punt');
    for (const id of ['slam_impact', 'launcher_thump', 'jump_pad']) expect(r.record.sounds).toContain(id);
    // The man stood in the cone: the hit is the shooter's own game's to make, not this screen's.
    expect(man.hits).toHaveLength(0);
    const grab = { ...plainNote({ to: v(0, 0, 0) } as FireNote, 'grab'), uid: 0, dist: 4 };
    watcher.fire('autoclave', v(0, 1, 0), v(0, 0, -1), grab);
    step(0.1);
    expect(watcher.drawing).toBe(true);
    // Nothing dead on their aim here, and no enemy named: the beam is drawn, and nothing is carried.
    expect(watcher.carrying).toBe(false);
    watcher.loop('hose', null, null);
    expect(watcher.drawing).toBe(false);
    // With no word at all it ends by itself.
    watcher.fire('autoclave', v(0, 1, 0), v(0, 0, -1), grab);
    step(0.9);
    expect(watcher.drawing).toBe(false);
    expect(man.hits).toHaveLength(0);
    watcher.dispose();
  });

  it('a swing: the clip on their body, its sound from them, and the slash their game drew where it drew it', () => {
    const calls = count(r);
    const body = friend();
    const watcher = new Watcher(r.ctx, body);
    const note = { ...plainNote({ to: v(0, 0, 0) } as FireNote, 'swing'), swing: { sound: 'sword_swing', pitch: 1.1, heavy: false, energy: true } };
    watcher.fire('sword', v(0, 1, 0), v(0, 0, -1), note);
    expect(body.gestures).toEqual(['swing']);
    // The energy blade's own swing, the steel's cut of the air low under it.
    expect(r.record.sounds).toEqual(['katana_energy_swing', 'sword_swing']);
    watcher.fire('sword', v(0, 1, 0), v(0, 0, -1), { ...note, swing: { sound: 'not_a_sound', pitch: 1, heavy: true, energy: false } });
    expect(body.gestures).toEqual(['swing', 'heavy']);
    expect(r.record.sounds).toHaveLength(2);
    const fx = { kind: 'slash' as const, a: v(0, 1, -1), b: v(0, 1, 0), c: v(1, 0, 0), x: 2, y: 2.5, look: 'heavy' };
    watcher.meleeFx(fx);
    watcher.meleeFx({ ...fx, look: 'nonsense' });
    expect(calls.slash).toBe(1);
    watcher.meleeFx({ ...fx, kind: 'ring', x: 0x88ccff, y: 3 });
    watcher.meleeFx({ ...fx, kind: 'streaks' });
    watcher.meleeFx({ ...fx, kind: 'slam', x: 0.65 });
    expect(calls.ring).toBe(1);
    expect(calls.dashStreaks).toBe(1);
    expect(calls.slam).toBe(1);
    expect(r.record.sounds).toContain('katana_cleave_land');
    // The player's own swings are told to the others only in co-op.
    const told = vi.fn();
    r.ctx.events.on('melee:fx', told);
    draw('sword', false);
    pull();
    r.run(0.5);
    expect(told).not.toHaveBeenCalled();
    (r.ctx as unknown as { coop?: unknown }).coop = {};
    pull();
    r.run(0.5);
    expect(told).toHaveBeenCalled();
    expect(notes.at(-1)!.note.kind).toBe('swing');
  });

  it('their stab\'s kill: the dead body on their blade\'s line held on this screen, then the pull-out\'s blood and tear and the body thrown off', () => {
    const calls = count(r);
    const body = friend();
    const watcher = new Watcher(r.ctx, body);
    const chest = v(0, 1.3, -2.2);
    const carried: { target: unknown; share: number; v: THREE.Vector3 }[] = [];
    const gore = r.ctx.gore;
    r.ctx.gore = new Proxy(gore, {
      get: (t, k) => (k === 'raycastCorpses'
        ? () => ({ distance: 1, point: chest.clone(), normal: v(0, 0, 1), handle: 'body', bone: 2, region: 'chest' })
        : k === 'carry'
          ? (target: unknown, pull: (p: THREE.Vector3, vel: THREE.Vector3) => void, share = 0) => {
            const vel = new THREE.Vector3();
            pull(chest, vel);
            carried.push({ target, share, v: vel });
            return chest;
          }
          : Reflect.get(t, k)),
    }) as typeof gore;
    try {
      const holds = WATCHED.stabHolds, pulls = WATCHED.pulls, held = WATCHED.stabHeld;
      watcher.meleeFx({ kind: 'hold', a: chest.clone(), b: v(0, 0, -1), c: v(0, 0, 0), x: 0, y: 0, look: '' });
      watcher.update(1 / 60);
      watcher.update(1 / 60);
      expect(WATCHED.stabHolds - holds).toBe(1);
      expect(WATCHED.stabHeld - held).toBe(2);
      expect((carried[0]!.target as { handle: unknown }).handle).toBe('body');
      watcher.meleeFx({ kind: 'pull', a: chest.clone(), b: v(0, 0, 1), c: v(0, 0, 0), x: 0, y: 1, look: '' });
      expect(WATCHED.pulls - pulls).toBe(1);
      // The jet back along the blade, and on a kill the gush out of the hole it leaves (stabHole.ts STAB_HOLE.gush).
      expect(calls.bloodJet).toBe(2);
      // The tear was heard with the swinger's chop at the contact (melee `sound`: `katana_stab_in_out`), not again here.
      expect(r.record.sounds).not.toContain('katana_stab_rip');
      expect(carried.at(-1)!.share).toBe(1);
      expect(carried.at(-1)!.v.z).toBeGreaterThan(0);
      const n = carried.length;
      watcher.update(1 / 60);
      expect(carried.length).toBe(n);
    } finally {
      r.ctx.gore = gore;
      watcher.dispose();
    }
  });

  it('their flurry\'s kill: held for the seconds they say (`x`), past the stab\'s 0.5 s, to their last stab\'s pull-out', () => {
    const body = friend();
    const watcher = new Watcher(r.ctx, body);
    const chest = v(0, 1.3, -1.8);
    const carried: number[] = [];
    const gore = r.ctx.gore;
    r.ctx.gore = new Proxy(gore, {
      get: (t, k) => (k === 'raycastCorpses'
        ? () => ({ distance: 1, point: chest.clone(), normal: v(0, 0, 1), handle: 'body', bone: 2, region: 'chest' })
        : k === 'carry'
          ? (_target: unknown, pull: (p: THREE.Vector3, vel: THREE.Vector3) => void, share = 0) => {
            pull(chest, new THREE.Vector3());
            carried.push(share);
            return chest;
          }
          : Reflect.get(t, k)),
    }) as typeof gore;
    // The hold runs on the world clock's step (watch.ts), which a watcher's update alone does not move.
    const time = r.ctx.time as { dt: number };
    const dt = time.dt;
    time.dt = 1 / 60;
    try {
      watcher.meleeFx({ kind: 'hold', a: chest.clone(), b: v(0, 0, -1), c: v(0, 0, 0), x: 0.68, y: 0, look: '' });
      for (let i = 0; i < 36; i++) watcher.update(1 / 60);
      // 0.6 s in: still held (the stab's own hold would have let go at 0.5).
      const held = carried.length;
      expect(held).toBe(36);
      // Their next stab into it (`stab`): the body this screen holds takes it, on their trunk bone, where they put it.
      const stabbed: { handle: unknown; bone: number; point: THREE.Vector3; source: string }[] = [];
      const holding = r.ctx.gore;
      r.ctx.gore = new Proxy(holding, {
        get: (t, k) => (k === 'damageCorpse'
          ? (hit: { handle: unknown; bone: number }, d: { point: THREE.Vector3; source: string }) => {
            stabbed.push({ handle: hit.handle, bone: hit.bone, point: d.point.clone(), source: d.source });
          }
          : Reflect.get(t, k)),
      }) as typeof holding;
      const was = WATCHED.corpseStabs;
      try {
        watcher.meleeFx({ kind: 'stab', a: v(0.05, 1.2, -1.75), b: v(0, -0.2, -1).normalize(), c: v(0, 0, 0), x: 41, y: 1, look: '' });
      } finally {
        r.ctx.gore = holding;
      }
      expect(WATCHED.corpseStabs - was).toBe(1);
      expect(stabbed).toHaveLength(1);
      expect(stabbed[0]!.handle).toBe('body');
      expect(stabbed[0]!.bone).toBe(1);
      expect(stabbed[0]!.source).toBe('sword_flurry');
      expect(stabbed[0]!.point.distanceTo(v(0.05, 1.2, -1.75))).toBeLessThan(1e-6);
      // An arm crossing stab on the held body goes onto the arm bone (not dropped by a trunk-only check).
      r.ctx.gore = new Proxy(holding, {
        get: (t, k) => (k === 'damageCorpse'
          ? (hit: { handle: unknown; bone: number }, d: { point: THREE.Vector3; source: string }) => {
            stabbed.push({ handle: hit.handle, bone: hit.bone, point: d.point.clone(), source: d.source });
          }
          : Reflect.get(t, k)),
      }) as typeof holding;
      try {
        watcher.meleeFx({ kind: 'stab', a: v(0.05, 1.2, -1.6), b: v(0, -0.2, -1).normalize(), c: v(0, 0, 0), x: 41, y: 6, look: '' });
      } finally {
        r.ctx.gore = holding;
      }
      expect(stabbed).toHaveLength(2);
      expect(stabbed[1]!.handle).toBe('body');
      expect(stabbed[1]!.bone).toBe(6);
      // A secondary arm/torso crossing hole on a living enemy (`uid` set) bores into that living body via `gore.wound`.
      const living = r.enemies.add(0, -1.8);
      const livingWounds: { bone?: number; source: string }[] = [];
      r.ctx.gore = new Proxy(holding, {
        get: (t, k) => (k === 'wound'
          ? (_c: unknown, d: { bone?: number; source: string }) => { livingWounds.push({ bone: d.bone, source: d.source }); return false; }
          : Reflect.get(t, k)),
      }) as typeof holding;
      try {
        watcher.meleeFx({ kind: 'stab', a: v(0.05, 1.2, -1.6), b: v(0, -0.2, -1).normalize(), c: v(0, 0, 0), x: 41, y: 6, look: '', uid: living.uid });
      } finally {
        r.ctx.gore = holding;
      }
      expect(livingWounds).toHaveLength(1);
      expect(livingWounds[0]!.bone).toBe(6);
      expect(livingWounds[0]!.source).toBe('sword_flurry');
      watcher.meleeFx({ kind: 'pull', a: chest.clone(), b: v(0, 0, 1), c: v(0, 0, 0), x: 0, y: 1, look: '' });
      expect(carried.at(-1)).toBe(1);
      // A teammate's word can never hold a body longer than the flurry's most.
      watcher.meleeFx({ kind: 'hold', a: chest.clone(), b: v(0, 0, -1), c: v(0, 0, 0), x: 60, y: 0, look: '' });
      const from = carried.length;
      for (let i = 0; i < 120; i++) watcher.update(1 / 60);
      expect(carried.length - from).toBeLessThanOrEqual(Math.ceil(FLURRY_SINK.cap * 60));
    } finally {
      time.dt = dt;
      r.ctx.gore = gore;
      watcher.dispose();
    }
  });

  it('their flurry\'s stab that comes before this screen has the held body waits, then goes into that body', () => {
    const watcher = new Watcher(r.ctx, friend());
    const chest = v(0, 1.3, -1.8);
    let found = false;
    const stabbed: unknown[] = [];
    const gore = r.ctx.gore;
    r.ctx.gore = new Proxy(gore, {
      get: (t, k) => (k === 'raycastCorpses'
        ? () => (found ? { distance: 1, point: chest.clone(), normal: v(0, 0, 1), handle: 'body', bone: 2, region: 'chest' } : null)
        : k === 'carry'
          ? (_t: unknown, pull: (p: THREE.Vector3, vel: THREE.Vector3) => void) => { pull(chest, new THREE.Vector3()); return chest; }
          : k === 'damageCorpse' ? (hit: { handle: unknown }) => { stabbed.push(hit.handle); } : Reflect.get(t, k)),
    }) as typeof gore;
    const time = r.ctx.time as { dt: number };
    const dt = time.dt;
    time.dt = 1 / 60;
    try {
      watcher.meleeFx({ kind: 'hold', a: chest.clone(), b: v(0, 0, -1), c: v(0, 0, 0), x: 0.68, y: 0, look: '' });
      watcher.update(1 / 60);
      // The stab comes before the body is here: nothing yet.
      watcher.meleeFx({ kind: 'stab', a: v(0.05, 1.2, -1.75), b: v(0, 0, -1), c: v(0, 0, 0), x: 41, y: 1, look: '' });
      expect(stabbed).toHaveLength(0);
      // The body arrives (the kill's word): the hold finds it and the waiting stab goes into it.
      found = true;
      watcher.update(1 / 60);
      expect(stabbed).toEqual(['body']);
    } finally {
      time.dt = dt;
      r.ctx.gore = gore;
      watcher.dispose();
    }
  });

  it('a katana guard: the blade held up while it is up, its raise heard once, and each shot it cuts drawn and heard at the cut', () => {
    const calls = count(r);
    const guards: number[] = [];
    const body = { ...friend(), guard: (seconds: number) => { guards.push(seconds); } };
    const watcher = new Watcher(r.ctx, body);
    watcher.hold('sword', []);
    const was = WATCHED.guards;
    const up = { stim: false, laser: false, charge: false, ball: false, guard: true };
    watcher.doing(up, 1 / 20);
    watcher.doing(up, 1 / 20);
    expect(guards.length).toBe(2);
    expect(WATCHED.guards - was).toBe(1);
    expect(r.record.sounds.filter(id => id === 'katana_guard_raise')).toHaveLength(1);
    watcher.doing({ ...up, guard: false }, 1 / 20);
    expect(guards.length).toBe(2);
    const deflects = WATCHED.deflects;
    const cut = { kind: 'deflect' as const, a: v(0.1, 1.5, -0.6), b: v(0, 0, 1), c: v(0, 0, 0), x: 1, y: 0, look: 'katana_deflect_parry' };
    watcher.meleeFx(cut);
    expect(WATCHED.deflects - deflects).toBe(1);
    expect(calls.sparks).toBe(1);
    expect(calls.bulletHalves).toBe(1);
    expect(r.record.sounds).toContain('katana_deflect_parry');
  });

  it.each([
    { weapon: 'harrow', mods: [], fromEmpty: true, boost: 1 },
    { weapon: 'harrow', mods: [], fromEmpty: false, boost: 1 },
    { weapon: 'harrow', mods: ['harrowMagwell'], fromEmpty: false, boost: 1.25 },
    { weapon: 'gimlet', mods: [], fromEmpty: true, boost: 1 },
    { weapon: 'gimlet', mods: ['gimletMagwell'], fromEmpty: false, boost: 1 },
    { weapon: 'flail', mods: [], fromEmpty: true, boost: 1 },
    { weapon: 'flail', mods: ['flailBox'], fromEmpty: false, boost: 1.25 },
  ] as const)('replays $weapon reload cues at the shooter’s times (empty: $fromEmpty, rate: $boost)', ({ weapon, mods, fromEmpty, boost }) => {
    for (const mod of mods) { r.weapons.grantMod(mod); r.weapons.fitMod(mod); }
    draw(weapon);
    const ammo = r.weapons.ammo();
    ammo.mag = fromEmpty ? 0 : Math.floor(ammo.magSize / 2);
    r.weapons.modifiers.fireRate = boost;
    const def = moddedDef(weapon, new Set(mods));
    const tactical = !fromEmpty ? def.tacticalReload : undefined;
    const duration = def.reloadTime * (tactical?.scale ?? 1) / boost;
    const cues = tactical?.foley ?? def.reloadFoley;
    const watcher = new Watcher(r.ctx, friend());
    watcher.hold(weapon, mods);
    const calls: { id: string; delay: number | undefined }[] = [];
    vi.spyOn(r.ctx.audio, 'play').mockImplementation((id, opts) => { calls.push({ id, delay: opts?.delay }); return null; });
    const off = r.ctx.events.on('weapon:reload', e => {
      if (e.phase !== 'start') return;
      expect(e.fromEmpty).toBe(fromEmpty);
      expect(e.duration).toBeCloseTo(duration);
      watcher.reload(e.weapon, e.duration, e.fromEmpty, e.shells, e.launcher);
    });
    r.tap('reload');
    off();
    expect(r.weapons.reloading).toBe(true);
    expect(calls.map(c => c.id)).toEqual(cues.map(c => c[1]));
    for (let i = 0; i < cues.length; i++) expect(calls[i]!.delay).toBeCloseTo(cues[i]![0] * duration, 6);
  });

  it('what their pose says they are doing: a stim, the laser a wired rocket steers for, the weapon light', () => {
    r.wall(-30, 1);
    const calls = count(r);
    const body = friend();
    const watcher = new Watcher(r.ctx, body);
    const torch = new THREE.SpotLight(0xffffff, 0);
    watcher.torch = torch;
    const idle = { stim: false, laser: false, charge: false, ball: false };
    watcher.doing({ ...idle, stim: true }, 1 / 60);
    expect(body.gestures).toEqual(['stim']);
    expect(r.record.sounds).toContain('stim_click');
    expect(watcher.lit).toBe(false);
    // The light is the gun's mod: on while it is in hand, down their aim.
    watcher.hold('smg', ['smgLight']);
    watcher.doing(idle, 1 / 60);
    expect(watcher.lit).toBe(true);
    expect(torch.target.position.z).toBeLessThan(-10);
    watcher.hold('rocket', []);
    watcher.doing(idle, 1 / 60);
    expect(watcher.lit).toBe(false);
    // The rocket's sight: the line is drawn to the dot, and a wired rocket of theirs turns for it.
    expect(calls.beam ?? 0).toBe(0);
    body.forward.set(Math.sin(0.5), 0, -Math.cos(0.5));
    watcher.doing({ ...idle, laser: true }, 1 / 60);
    expect(calls.beam).toBe(1);
    expect(watcher.laser.on).toBe(true);
    expect(watcher.laser.at.x).toBeGreaterThan(5);
    watcher.launch({ origin: v(0, 1, -0.25), velocity: v(0, 0, -TUNING.rocket.speed), kind: 'rocket', team: 'player', damage: 1, source: 'rocket', wired: true, explosion: { radius: 1, damage: 0, kind: 'rocket' } });
    const rocket = r.combat.projectiles.active[0]!;
    r.run(0.25);
    expect(rocket.velocity.x).toBeGreaterThan(1);
    // A Lance charge pulls its slivers into their muzzle.
    watcher.hold('lance', []);
    for (let i = 0; i < 30; i++) watcher.doing({ ...idle, charge: true }, 1 / 60);
    expect(calls.inhale).toBeGreaterThan(0);
    watcher.doing(idle, 1 / 60);
    watcher.dispose();
    expect(torch.intensity).toBe(0);
  });

  it('the player\'s own shots are not softened by a watcher having drawn', () => {
    const man = r.enemies.add(0, -8, 500) as Dummy;
    const watcher = new Watcher(r.ctx, friend());
    watcher.fire('smg', v(0, 1, 0), v(0, 0, -1), { ...plainNote({ to: v(0, 0, 0) } as FireNote), rays: 1 });
    expect(man.hits).toHaveLength(0);
    draw('smg');
    pull();
    expect(man.hits.length).toBeGreaterThan(0);
    expect(r.combat.watching).toBe(0);
  });
});

describe('a friend\'s kick, drawn here (kicks-and-parkour 3.10, melee:fx kind kick)', () => {
  it('punts this screen\'s dead with the kicker\'s numbers, is heard from their body, and touches nobody alive', async () => {
    const r = await makeRange();
    const man = r.enemies.add(0, -1.5) as Dummy;
    const punts: unknown[][] = [];
    let thrown = 1;
    // The range's gore is a stub that takes no writes: a gore of one punt, recorded.
    (r.ctx as unknown as { gore: unknown }).gore = { punt: (...a: unknown[]) => { punts.push(a); return thrown; } };
    r.record.sounds.length = 0;
    const watcher = new Watcher(r.ctx, friend());
    const kicks = WATCHED.kicks, bodies = WATCHED.kickPunts;
    const R = KICK_RULES.corpse;
    const impulse = R.impulsePer * R.throws.flyingSideKick![0] * 1.4;
    watcher.meleeFx({ kind: 'kick', a: v(0, 0.9, 0), b: v(0, 0, -1), c: v(0, 0, 0), x: impulse, y: 3.5, look: 'flyingSideKick' });
    expect(punts).toHaveLength(1);
    const [origin, dir, range, cos, imp, near, edge, lift] = punts[0]!;
    expect((origin as THREE.Vector3).toArray()).toEqual([0, 0.9, 0]);
    expect((dir as THREE.Vector3).z).toBe(-1);
    expect([range, cos, imp, near, edge, lift]).toEqual([3.5, R.cosHalf, impulse, R.near, R.edge, R.throws.flyingSideKick![1]]);
    expect(r.record.sounds).toContain('kick_swing');
    expect(r.record.sounds).toContain('kick_hit');
    expect(WATCHED.kicks - kicks).toBe(1);
    expect(WATCHED.kickPunts - bodies).toBe(1);
    expect(man.hits).toHaveLength(0);

    // Nothing here was thrown: the swing alone. A move that kicks no dead (the stomp, the hop): nothing at all.
    r.record.sounds.length = 0;
    thrown = 0;
    watcher.meleeFx({ kind: 'kick', a: v(0, 0.9, 0), b: v(0, 0, -1), c: v(0, 0, 0), x: 900, y: 2.6, look: 'kick' });
    expect(r.record.sounds).toContain('kick_swing');
    expect(r.record.sounds).not.toContain('kick_hit');
    watcher.meleeFx({ kind: 'kick', a: v(0, 0.9, 0), b: v(0, 0, -1), c: v(0, 0, 0), x: 900, y: 2.6, look: 'stomp' });
    watcher.meleeFx({ kind: 'kick', a: v(0, 0.9, 0), b: v(0, 0, -1), c: v(0, 0, 0), x: 900, y: 2.6, look: 'hopOver' });
    expect(punts).toHaveLength(2);
    expect(man.hits).toHaveLength(0);
  });

  it('draws a friend\'s hard kick burst with their numbers, and touches nobody', async () => {
    const r = await makeRange();
    const man = r.enemies.add(0, -1.5) as Dummy;
    const bursts: unknown[][] = [];
    const realFx = r.ctx.fx;
    r.ctx.fx = new Proxy(realFx, { get: (t, k) => (k === 'kickBurst' ? (...a: unknown[]) => { bursts.push(a); return true; } : Reflect.get(t, k)) });
    const before = WATCHED.kickBursts;
    new Watcher(r.ctx, friend()).meleeFx({ kind: 'kickBurst', a: v(0, 1.2, -1.4), b: v(0, 0, -1), c: v(0, 0, 0), x: 23.8, y: 0, look: 'light' });
    r.ctx.fx = realFx;
    expect(bursts).toHaveLength(1);
    expect((bursts[0]![0] as THREE.Vector3).toArray()).toEqual([0, 1.2, -1.4]);
    expect((bursts[0]![1] as THREE.Vector3).z).toBe(-1);
    expect(bursts[0]![2]).toBe(23.8);
    expect(WATCHED.kickBursts - before).toBe(1);
    expect(man.hits).toHaveLength(0);
  });

  it('draws a friend\'s flying-knee shockwave and plays positional knee_land when y = 1, without flashing the local screen', async () => {
    const r = await makeRange();
    const bursts: unknown[][] = [];
    const booms: THREE.Vector3[] = [];
    const sounds: { id: string; position?: THREE.Vector3 }[] = [];
    const flashes: unknown[][] = [];
    const realFx = r.ctx.fx;
    const realAudio = r.ctx.audio;
    const realRender = r.ctx.render;
    const postProxy = new Proxy(realRender.post, {
      get: (t, k) => ((k === 'exposurePulse' || k === 'flash') ? (...a: unknown[]) => { flashes.push([k, ...a]); } : Reflect.get(t, k)),
    });
    r.ctx.fx = new Proxy(realFx, {
      get: (t, k) => (
        k === 'kickBurst' ? (...a: unknown[]) => { bursts.push(a); return true; }
          : k === 'kneeBoom' ? (p: THREE.Vector3) => { booms.push(p.clone()); }
            : Reflect.get(t, k)
      ),
    });
    r.ctx.audio = new Proxy(realAudio, {
      get: (t, k) => (k === 'play' ? (id: string, o?: { position?: THREE.Vector3 }) => { sounds.push({ id, position: o?.position?.clone() }); } : Reflect.get(t, k)),
    });
    r.ctx.render = new Proxy(realRender, {
      get: (t, k) => (k === 'post' ? postProxy : Reflect.get(t, k)),
    });
    new Watcher(r.ctx, friend()).meleeFx({ kind: 'kickBurst', a: v(1, 1.15, -2.5), b: v(0, 0.12, -0.99), c: v(0, 0, 0), x: 60.3, y: 1, look: 'light' });
    r.ctx.fx = realFx;
    r.ctx.audio = realAudio;
    r.ctx.render = realRender;
    expect(bursts).toHaveLength(1);
    expect(booms).toHaveLength(1);
    expect(booms[0]!.toArray()).toEqual([1, 1.15, -2.5]);
    const kneeSfx = sounds.filter(s => s.id === 'knee_land');
    expect(kneeSfx).toHaveLength(1);
    expect(kneeSfx[0]!.position?.toArray()).toEqual([1, 1.15, -2.5]);
    expect(flashes).toHaveLength(0);
  });

  it('keeps a teammate’s spinning back kick clear of both dust layers', async () => {
    const r = await makeRange();
    const burst = vi.fn();
    const boom = vi.fn();
    const fx = r.ctx.fx;
    r.ctx.fx = new Proxy(fx, { get: (t, k) => k === 'kneeBoom' ? boom : k === 'kickBurst' ? burst : Reflect.get(t, k) });
    const a = v(0, 0.7, -1.4);
    const b = v(0, 0, -1);
    new Watcher(r.ctx, friend()).meleeFx({ kind: 'kickBurst', a, b, c: v(0, 0, 0), x: 19, y: 2, look: 'light' });
    r.ctx.fx = fx;
    expect(burst).toHaveBeenCalledWith(a, b, 19, false);
    expect(boom).toHaveBeenCalledWith(a, false);
  });

  it('on the host, spares the bodies its own kick tracker follows; a guest spares nothing', async () => {
    const r = await makeRange();
    const punts: unknown[][] = [];
    (r.ctx as unknown as { gore: unknown }).gore = { punt: (...a: unknown[]) => { punts.push(a); return 0; } };
    const tracked = {};
    const asked: unknown[] = [];
    const weapons = (r.ctx as unknown as { weapons: Record<string, unknown> }).weapons;
    weapons.kickWatches = (_char: unknown, handle: unknown) => { asked.push(handle); return handle === tracked; };
    const fx = { kind: 'kick' as const, a: v(0, 0.9, 0), b: v(0, 0, -1), c: v(0, 0, 0), x: 900, y: 2.6, look: 'kick' };
    // A guest: its own screen's punt replays the kicker's in full.
    (r.ctx as unknown as { coop: unknown }).coop = { hosting: false };
    new Watcher(r.ctx, friend()).meleeFx(fx);
    expect(punts[0]![9]).toBeUndefined();
    // The host: the spare asks the host's own tracker.
    (r.ctx as unknown as { coop: unknown }).coop = { hosting: true };
    new Watcher(r.ctx, friend()).meleeFx(fx);
    const spare = punts[1]![9] as (c: unknown, h: unknown) => boolean;
    expect(typeof spare).toBe('function');
    expect(spare({}, tracked)).toBe(true);
    expect(spare({}, {})).toBe(false);
    expect(asked).toContain(tracked);
  });
});
