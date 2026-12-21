import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WeaponId } from '../../core/gameplay';
import { C2S_FIRE, C2S_MELEE, S2C_HIT_CONFIRM, S2C_KILL_FEED, S2C_SNAPSHOT, type C2SMelee, type S2CMessage } from '../../net/pvpWire';
import { makeRange } from '../../weapons/testkit';
import { PVP_WEAPON_STATS } from '../balance';
import { installPvp } from '../bridge';
import { PvpSession, type PvpLocalState } from '../client';
import { PVP_MELEE } from '../loadout';
import { acceptMelee, blocksBullet, defending, meleeState, meleeTarget, stepGuard } from '../melee';
import { PVP_KILL_FLAG, PVP_PLAYER_FLAG } from '../types';

const fighter = (weaponId: WeaponId, z = 0, yaw = 0) => ({ ...meleeState(), weaponId, yaw, pitch: 0, pos: [0, 0, z], crouch: false });
const message = (weaponId: WeaponId, kind: C2SMelee['kind'], seq = 1): C2SMelee => ({
  op: C2S_MELEE, seq, tick: 0, weaponId, kind, origin: [0, 0, -40], dir: [0, 0, -1],
});
const front = [0, 0, -1] as const;
const eye: [number, number, number] = [0, 1.62, 0];

describe('PvP contact rules', () => {
  it.each(PVP_MELEE)('%s has a distinct light and heavy, with a shared recovery even across weapon switches', id => {
    const player = fighter(id);
    const light = acceptMelee(player, message(id, 'light'), 0)!;
    expect(light.source).toBe(id);
    expect(light.damage).toBe(PVP_WEAPON_STATS[id].damage);
    player.weaponId = 'sword';
    expect(acceptMelee(player, message('sword', 'heavy', 2), 65)).toBeNull();
    expect(acceptMelee(player, message('sword', 'heavy', 2), 950)).toBeNull();
    player.weaponId = id;
    const heavy = acceptMelee(player, message(id, 'heavy', 3), 1000)!;
    expect(heavy.damage).toBeGreaterThan(light.damage);
    expect(heavy.reach).toBeGreaterThanOrEqual(light.reach);
    expect(player.meleeSeq).toBe(2);
    if (id !== 'sword') expect(acceptMelee(player, message(id, 'lunge', 4), 1800)).toBeNull();
  });

  it('repeats a strike for packet loss but retires it before later arrivals, retaining the sequence', () => {
    const p = fighter('knife');
    acceptMelee(p, message('knife', 'light'), 100);
    stepGuard(p, 350, 0.05, false);
    expect(p.meleeKind).toBe('light');
    stepGuard(p, 600, 0.05, false);
    expect(p.meleeKind).toBeUndefined();
    acceptMelee(p, message('knife', 'kick', 2), 850);
    expect(p.meleeSeq).toBe(2);
    stepGuard(p, 900, 0.05, true);
    expect(p.meleeKind).toBeUndefined();
  });

  it('checks pitch and reach even at point blank and chooses one closest visible target, independent of slot order', () => {
    const p = fighter('sword');
    expect(acceptMelee(p, { ...message('sword', 'heavy'), dir: [0, 0, 1] }, 0)).toBeNull();
    const h = acceptMelee(p, message('sword', 'heavy', 2), 0)!;
    const a = fighter('fists', -3), b = fighter('fists', -1), rear = fighter('fists', 0.2);
    const target = (players: typeof p[], cover = false) => meleeTarget(p, h, eye, 0, players, v => v, at => !cover || at[2] < -2);
    expect(target([a, b, rear])?.victim).toBe(b);
    expect(target([b, a, rear], true)?.victim).toBe(a);
    expect(target([rear, fighter('knife', -3.11)])).toBeNull();
    expect(target([{ ...b, pos: [0, 4, -1] }])).toBeNull();
    p.pitch = -Math.PI / 4;
    const d = Math.SQRT1_2;
    const down = acceptMelee(p, { ...message('sword', 'light', 3), dir: [0, -d, -d] }, 800)!;
    b.crouch = true;
    expect(meleeTarget(p, down, eye, 800, [b], v => v, () => true)?.victim).toBe(b);
  });

  it('distinguishes a quick parry, held guard and a guard-breaking kick, with no rear protection or bullet-proof fists', () => {
    const p = fighter('baton'), v = fighter('fists', -1, Math.PI);
    const hit = (kind: 'light' | 'kick', seq: number, now: number) => {
      const strike = acceptMelee(p, message('baton', kind, seq), now)!;
      return meleeTarget(p, strike, eye, now, [v], q => q, () => true);
    };
    acceptMelee(v, message('fists', 'block_on'), 0);
    acceptMelee(v, message('fists', 'parry', 2), 0);
    acceptMelee(v, message('fists', 'block_off', 3), 45);
    expect(v.blocking).toBe(false);
    expect(blocksBullet(v, 50, front)).toBe(false);
    expect(hit('light', 1, 100)).toBeNull();
    expect(acceptMelee(p, message('baton', 'light', 2), 400)).toBeNull();
    acceptMelee(v, message('fists', 'parry', 4), 300);
    expect(defending(v, 315)).toBe(false);
    acceptMelee(v, message('fists', 'block_on', 5), 640);
    expect(hit('light', 3, 720)?.damage).toBe(PVP_WEAPON_STATS.baton.damage / 2);
    v.yaw = 0;
    expect(hit('light', 4, 980)?.damage).toBe(PVP_WEAPON_STATS.baton.damage);
    v.yaw = Math.PI;
    expect(hit('kick', 5, 1240)?.damage).toBe(45);
    expect(v.guard).toBe(0);
    acceptMelee(v, message('fists', 'block_on', 6), 1300);
    expect(defending(v, 1300)).toBe(false);
    stepGuard(v, 5000, 0.5, false);
    v.weaponId = 'greatsword';
    acceptMelee(v, message('greatsword', 'block_on', 7), 5001);
    expect(blocksBullet(v, 5002, front)).toBe(true);
    stepGuard(v, 5300, 0.3, false);
    expect(defending(v, 5300)).toBe(false);
  });
});

it.each(PVP_MELEE)('emits one contact for real %s light and heavy attacks, plus a single katana dash slash', async weapon => {
  const r = await makeRange();
  try {
    r.ctx.pvp = { active: true } as NonNullable<typeof r.ctx.pvp>;
    r.weapons.give(weapon);
    r.weapons.switchTo(weapon);
    if (weapon === 'sword') r.weapons.katanaSheath.state = 'drawn';
    r.run(0.6);
    const contacts: string[] = [];
    r.ctx.events.on('melee:contact', e => contacts.push(e.weapon + '/' + e.kind));
    r.tap('fire');
    r.run(0.7);
    if (weapon === 'fists' || weapon === 'sword' || weapon === 'greatsword') {
      r.input.simulate('fire', true);
      r.run(0.32);
      r.input.simulate('fire', false);
    } else r.tap('aim');
    r.run(1);
    expect(contacts).toEqual([weapon + '/light', weapon + '/heavy']);
    if (weapon === 'sword') {
      r.weapons.katanaSheath.onEquip();
      r.input.simulate('dash', true);
      r.tap('fire');
      r.run(0.4);
      expect(contacts.slice(2)).toEqual(['sword/lunge']);
    }
  } finally { r.physics.world.free(); }
});

it.each(['sword', 'greatsword'] as const)('accepts a real buffered %s combo at 30 Hz without allowing a second contact in the same tick', async weapon => {
  const r = await makeRange();
  try {
    r.ctx.pvp = { active: true } as NonNullable<typeof r.ctx.pvp>;
    r.weapons.give(weapon);
    r.weapons.switchTo(weapon);
    if (weapon === 'sword') r.weapons.katanaSheath.state = 'drawn';
    r.run(0.6);
    const p = fighter(weapon);
    let frame = 0, seq = 0;
    const times: number[] = [], accepted: number[] = [];
    r.ctx.events.on('melee:contact', e => {
      const now = Math.floor(frame / 2) * 1000 / 30;
      times.push(now);
      if (acceptMelee(p, message(weapon, e.kind, ++seq), now)) accepted.push(now);
      expect(acceptMelee(p, message(weapon, e.kind, ++seq), now)).toBeNull();
    });
    for (; frame < 60; frame++) {
      r.input.simulate('fire', frame % 5 === 0);
      r.run(1 / 60);
    }
    expect(times.length).toBeGreaterThanOrEqual(3);
    expect(accepted).toEqual(times);
  } finally { r.physics.world.free(); }
});

afterEach(() => vi.unstubAllGlobals());

it('runs real fists and kicks through the bridge and both Quick Host clients once, including misses and guard edges', async () => {
  const r = await makeRange();
  const messages: S2CMessage[] = [];
  let covered = false;
  const { host, session: a } = PvpSession.quickHost({
    mapId: 'sandglass', mode: 'tdm', warmupSec: 0, world: { raycast: () => covered ? 0.5 : null },
  }, { name: 'Alpha' }, { hud: null, pingIntervalMs: 0, start: false });
  const b = new PvpSession({ link: host.connectLocal({ name: 'Bravo' }, { pingIntervalMs: 0 }), hud: null, onMessage: m => messages.push(m) });
  try {
    a.connect();
    b.connect();
    host.tick(500);
    host.tick(2400);
    host.authority.place(a.slot, [0, 0, 0]);
    host.authority.place(b.slot, [0, 0, -1.25]);
    const sent = vi.spyOn(a.link, 'send');
    const strikes = () => sent.mock.calls.flatMap(([m]) => m.op === C2S_MELEE ? [m.kind] : []);
    vi.stubGlobal('document', { body: { classList: { add() {} } } });
    vi.stubGlobal('addEventListener', () => {});
    vi.stubGlobal('__OP2_PVP__', undefined);
    const bridge = installPvp(r.ctx, { state: 'playing', setState() {}, newRun() {} });
    bridge['begin'](a, host);
    r.ctx.render = { camera: new THREE.PerspectiveCamera() } as typeof r.ctx.render;
    r.weapons.setLoadout(['fists', 'sword']);
    const advance = (n: number) => {
      for (let i = 0; i < n; i++) {
        r.run(1 / 60);
        bridge.update();
        if (i % 2) host.tick();
      }
    };
    advance(30);
    r.input.simulate('fire', true);
    advance(1);
    r.input.simulate('fire', false);
    advance(1);
    expect(strikes()).toEqual([]);
    advance(16);
    expect(strikes()).toEqual(['light']);
    expect(b.hp).toBe(110);
    expect(sent.mock.calls.some(([m]) => m.op === C2S_FIRE)).toBe(false);
    covered = true;
    r.input.simulate('fire', true);
    advance(15);
    r.input.simulate('fire', false);
    advance(32);
    expect(strikes()).toEqual(['light', 'heavy']);
    expect(b.hp).toBe(110);
    const snap = messages.filter(m => m.op === S2C_SNAPSHOT).at(-1)!;
    expect(snap.players.find(p => p.slot === a.slot)).toMatchObject({ meleeSeq: 2, meleeKind: 'heavy', weaponId: 'fists' });
    covered = false;
    r.input.simulate('aim', true);
    advance(15);
    expect(host.authority.view(a.slot)?.blocking).toBe(true);
    r.input.simulate('aim', false);
    advance(3);
    expect(host.authority.view(a.slot)?.blocking).toBe(false);
    r.input.simulate('melee', true);
    advance(1);
    r.input.simulate('melee', false);
    advance(1);
    expect(strikes()).toEqual(['light', 'heavy', 'block_on', 'parry', 'block_off']);
    r.input.simulate('melee', true);
    advance(1);
    r.input.simulate('melee', false);
    advance(40);
    expect(strikes().filter(k => k === 'kick')).toHaveLength(1);
    expect(b.hp).toBe(65);
    const pose: PvpLocalState = { ...bridge['read'](true, 0)!, weaponId: 'crowbar', flags: PVP_PLAYER_FLAG.blocking };
    expect(a.melee('light', eye, front, 'crowbar', pose)).toBe(true);
    expect(host.authority.view(a.slot)?.blocking).toBe(false);
    const kill = messages.filter(m => m.op === S2C_KILL_FEED).at(-1)!.kill;
    expect(kill.source).toBe('crowbar');
    expect(kill.flags & PVP_KILL_FLAG.melee).toBeTruthy();
    expect(kill.flags & PVP_KILL_FLAG.sever).toBe(0);
    expect(a.stats.confirmedHits).toBe(3);
    expect(messages.some(m => m.op === S2C_HIT_CONFIRM)).toBe(false);
  } finally {
    a.dispose();
    b.dispose();
    host.close();
    r.physics.world.free();
  }
});
