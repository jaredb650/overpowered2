/**
 * What a right click ends as: eleven warheads (the plain one too) by four helix charges by four pods, every one of them fired at
 * a crowd and a hull; and no two endings of one charge alike. Then the new motors, seekers, buses, triggers and vents.
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExplosionSpec, MissileTarget, ModId } from '../core/gameplay';
import { clearBomblets, updateBomblets } from '../frame/bomblets';
import { directDamage } from '../enemies/vehicles/armour';
import { TANK } from '../enemies/vehicles/data';
import { moddedDef } from './mods';
import { activeMegaBlastCount } from '../fx/recipes/megaBlast';
import { waveDelay } from './pressure';
import { burstWarhead, endBraid, endSky, jumboPlaces, type Burst } from './quiverEndings';
import { MAX_FIELDS } from './quiverFields';
import { QUIVER_MODS, WARHEAD } from './quiverMods';
import { resetBraids, resetFuseDeaths } from './quiverRounds';
import { spotterReset } from './quiverSpotter';
import { makeRange, type Range } from './testkit';

const WARHEADS = [null, 'quiverCluster', 'quiverTandem', 'quiverFuse', 'quiverFlechette', 'quiverThermo', 'quiverNapalm', 'quiverArc', 'quiverCryo',
  'quiverGravity', 'quiverAcid'] as const;
const CHARGES = ['quiverAirburst', 'quiverBraid', 'quiverRing', 'quiverLine'] as const;
const PODS = [null, 'quiverSix', 'quiverMicro', 'quiverSam'] as const;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const list = (...m: (ModId | null)[]) => m.filter((x): x is ModId => x !== null);

function equip(r: Range, mods: readonly ModId[]): void {
  r.weapons.setLoadout(['quiver'], { mods, exclusiveMods: true });
}
function step(r: Range, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    r.run(1 / 60);
    updateBomblets(1 / 60, r.ctx);
  }
}
function aimAt(r: Range, at: THREE.Vector3): void {
  r.player.forward.subVectors(at, r.player.eye).normalize();
}
function rightClick(r: Range): void {
  r.input.simulate('aim', true);
  r.run(1 / 60);
  r.input.simulate('aim', false);
  r.run(1 / 60);
}

beforeEach(() => {
  spotterReset();
  resetBraids();
  resetFuseDeaths();
  clearBomblets();
});

interface Shot {
  hurt: number;
  sources: Set<string>;
  /** What was drawn, by kind and colour, and what was heard: an ending's fingerprint. */
  marks: Set<string>;
}

/** Fires one right click of `mods` at five men in the open and tells what it did to them and how it looked. */
async function salvo(mods: readonly ModId[]): Promise<Shot> {
  const r = await makeRange();
  equip(r, mods);
  const marks = new Set<string>();
  const fx = r.ctx.fx as unknown as Record<string, (...a: unknown[]) => unknown>;
  const spy = (name: string, tag: (...a: unknown[]) => string) => {
    const was = fx[name];
    r.ctx.fx = new Proxy(r.ctx.fx, {
      get: (t, k) => (k === name
        ? (...a: unknown[]) => { marks.add(`${name}:${tag(...a)}`); return was?.(...a); }
        : Reflect.get(t, k)),
    });
  };
  spy('ring', (_p, _d, c) => String(c));
  spy('beam', (_a, _b, k) => String(k));
  spy('arc', (_a, _b, c) => String(c));
  spy('explosion', (_a, o) => (o as { kind: string }).kind);
  spy('frostShatter', () => '');
  spy('napalmSplash', () => '');
  spy('dragonBreath', () => '');
  const men = [r.enemies.add(0, -26, 4000), r.enemies.add(2, -27, 4000), r.enemies.add(-2, -27, 4000), r.enemies.add(1, -30, 4000), r.enemies.add(-1, -24, 4000)];
  aimAt(r, men[0]!.center);
  rightClick(r);
  expect(r.combat.projectiles.active.length, mods.join('+')).toBeGreaterThan(0);
  step(r, 6.5);
  for (const p of r.combat.projectiles.active) expect(Number.isFinite(p.position.x + p.position.y + p.position.z)).toBe(true);
  expect(r.combat.projectiles.active.length, `${mods.join('+')} left in the air`).toBe(0);
  expect(r.combat.projectiles.fields.active, `${mods.join('+')} still going`).toBe(0);
  const sources = new Set<string>();
  let hurt = 0;
  for (const m of men) {
    hurt += 4000 - m.health;
    for (const h of m.hits) sources.add(h.source);
  }
  for (const s of new Set(r.record.sounds)) marks.add(`snd:${s}`);
  return { hurt, sources, marks };
}

describe('every warhead by every helix charge', () => {
  for (const charge of CHARGES) {
    it(`${charge}: all eleven warheads hurt a crowd, end clean, and no two look alike`, async () => {
      const seen = new Map<string, string>();
      for (const w of WARHEADS) {
        const s = await salvo(list(w, charge));
        expect(s.hurt, `${charge}+${w}`).toBeGreaterThan(150);
        const print = [...s.marks].sort().join('|');
        expect(seen.get(print), `${charge}+${w} is ${seen.get(print)} again`).toBeUndefined();
        seen.set(print, String(w));
      }
    }, 60000);
  }

  it('every pod: a whole salvo of any warhead lands from a six-tube, a micro and the SAM', async () => {
    for (const pod of PODS.slice(1)) {
      for (const charge of CHARGES) {
        for (const w of WARHEADS) {
          const s = await salvo(list(pod, w, charge));
          expect(s.hurt, `${pod}+${w}+${charge}`).toBeGreaterThan(80);
        }
      }
    }
  }, 240000);

  it('an Air burst with Tandem heads fires its jets down through the roof of a tank and kills it', async () => {
    const r = await makeRange();
    equip(r, ['quiverTandem', 'quiverAirburst']);
    const hull = TANK.parts.find(p => p.id === 'hull')!;
    const col = r.physics.addStaticBox(v(0, 1.3, -26), v(2.2, 1.3, 3.2), null, 'metal');
    r.physics.flushQueries();
    let hp = TANK.health;
    const from: number[] = [];
    const tank = { uid: 1, kind: 'tank', center: v(0, 1.3, -26), paintRadius: 3.4, get alive() { return hp > 0; } } as MissileTarget;
    (r.ctx.enemies as { vehicles?: unknown }).vehicles = {
      paintable(out: MissileTarget[]) { if (hp > 0) out.push(tank); return hp > 0 ? 1 : 0; },
      shot: () => false,
      direct(c: unknown, at: THREE.Vector3, amount: number, _k: string, source: string) {
        if (c !== col || hp <= 0) return false;
        if (source === 'quiver_tandem') from.push(at.y);
        hp -= directDamage(TANK, hull, amount, 'rocket', source);
        return true;
      },
      blast(_at: THREE.Vector3, _spec: ExplosionSpec) {},
    };
    aimAt(r, v(0, 1.3, -26));
    rightClick(r);
    step(r, 3);
    expect(from.length).toBeGreaterThan(0);
    // Through the top of it, 2.6 m up, not the side it was aimed at.
    for (const y of from) expect(y).toBeCloseTo(2.6, 1);
    expect(hp).toBeLessThanOrEqual(0);
  });

  it('an Air burst with Flechette heads puts down three times the steel a plain one does, all of it downward', async () => {
    const count = async (mods: ModId[]) => {
      const r = await makeRange();
      equip(r, mods);
      r.enemies.add(0, -26, 9000);
      aimAt(r, v(0, 1, -26));
      rightClick(r);
      step(r, 3);
      const down = r.record.tracers.filter(t => (t.kind === 'mattockDart' || t.kind === 'heavy') && t.to.y < t.from.y);
      return down.length;
    };
    const plain = await count(['quiverAirburst']);
    const steel = await count(['quiverAirburst', 'quiverFlechette']);
    expect(steel).toBeGreaterThan(plain * 2.5);
  });
});

describe('the SAM is the jumbo of every warhead', () => {
  it('hurts and reaches further than a plain missile with the same warhead', async () => {
    const one = async (mods: ModId[], x: number) => {
      const r = await makeRange();
      equip(r, mods);
      const mark = r.enemies.add(0, -40, 9000);
      const side = r.enemies.add(x, -40, 9000);
      aimAt(r, mark.center);
      r.input.simulate('fire', true);
      r.run(0.3);
      r.input.simulate('fire', false);
      step(r, 5);
      return { mark: 9000 - mark.health, side: 9000 - side.health, frozen: side.frozen, burning: side.burning };
    };
    for (const w of ['quiverThermo', 'quiverNapalm', 'quiverArc', 'quiverCryo', 'quiverGravity', 'quiverAcid'] as const) {
      const big = await one(['quiverSam', w], 7.5);
      expect(big.side + big.frozen * 100 + big.burning * 100, w).toBeGreaterThan(0);
      expect(big.mark, w).toBeGreaterThan(900);
    }
    // The napalm field lies evenly: nobody inside it is missed by luck.
    for (let i = 0; i < 25; i++) {
      const fire = await one(['quiverSam', 'quiverNapalm'], 7.5);
      expect(fire.side + fire.burning, `napalm field ${i}`).toBeGreaterThan(0);
    }
  }, 30000);

  it('with Thermobaric heads the blast starts on the hit and travels through a wall to a target 18 m away', async () => {
    const r = await makeRange();
    equip(r, ['quiverSam', 'quiverThermo']);
    const mark = r.enemies.add(0, -60, 9000);
    const hidden = r.enemies.add(18, -60, 9000);
    r.physics.addStaticBox(v(12, 2, -60), v(0.5, 4, 6), null, 'concrete');
    r.physics.flushQueries();
    aimAt(r, mark.center);
    r.input.simulate('fire', true);
    r.run(0.3);
    r.input.simulate('fire', false);
    for (let i = 0; i < 300 && !mark.hits.length; i++) step(r, 1 / 60);
    expect(mark.hits.length).toBeGreaterThan(0);
    expect(r.record.explosions).toBe(1);
    expect(r.record.sounds).toContain('hellfire_rocket_blast');
    expect(r.record.sounds).not.toContain('steam_burst');
    expect(hidden.health).toBe(9000);
    step(r, waveDelay('thermoRocket', 18) + 1 / 60);
    expect(hidden.health).toBeLessThan(9000 - 400);
    expect(hidden.hits[0]?.source).toBe('quiver_thermo');
    expect(9000 - mark.health).toBeGreaterThan(QUIVER_MODS.sam.direct + 1200);
  });
});

describe('thermobaric timing', () => {
  function head(size: number): Burst {
    return {
      warhead: WARHEAD.thermo, at: v(0, 1, -40), dir: v(0, 0, -1), normal: undefined,
      power: 4, size, charge: 0, cosmetic: false, team: 'player', slot: 0, count: 4,
    };
  }

  function fillFields(r: Range, b: Burst): void {
    for (let i = 0; i < MAX_FIELDS; i++) r.combat.projectiles.fields.start(() => false, b.at, b.dir, true, b.team);
  }

  it.each([0.42, 0.6])('draws a pressure front with the small shell burst at size %s', async size => {
    const r = await makeRange();
    const pulse = vi.fn();
    r.ctx.fx = { ...r.ctx.fx, thermoPulse: pulse, explosion: vi.fn() };
    const explode = vi.spyOn(r.combat, 'explode');
    burstWarhead(r.ctx, r.combat, head(size));
    expect(pulse).toHaveBeenCalledExactlyOnceWith(expect.anything(), QUIVER_MODS.thermo.radius * size);
    expect(explode).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.objectContaining({ kind: 'shell', source: 'quiver_thermo' }));
    expect(r.record.puffs).toHaveLength(0);
    expect(r.combat.projectiles.fields.active).toBe(0);
    burstWarhead(r.ctx, r.combat, { ...head(size), cosmetic: true });
    expect(pulse).toHaveBeenCalledTimes(2);
    expect(explode).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['impact', 1, 6, 105], ['impact', 2.3, 25, 1700],
    ['air', 1, 10, 472], ['air', 1.5, 25, 1700],
    ['breach', 1, 13, 540], ['breach', 1.5, 25, 1955],
  ] as const)('%s at size %s fires once on the burst frame with a full field pool', async (ending, size, radius, damage) => {
    const r = await makeRange();
    const b = head(size);
    fillFields(r, b);
    const blasts: ExplosionSpec[] = [];
    vi.spyOn(r.combat, 'explode').mockImplementation((_at, spec) => { blasts.push({ ...spec }); });
    if (ending === 'air') {
      b.at.y = 7;
      endSky(r.ctx, r.combat, b, true, 4, false);
      endSky(r.ctx, r.combat, b, false, 4, false);
    } else if (ending === 'breach') {
      endBraid(r.ctx, r.combat, b);
    } else {
      b.power = size === 1 ? 1 : 4;
      burstWarhead(r.ctx, r.combat, b);
    }
    if (ending === 'breach') expect(blasts.shift()?.source).toBe('quiver_braid');
    expect(blasts).toHaveLength(1);
    expect(blasts[0]).toMatchObject({
      kind: 'thermoRocket', source: 'quiver_thermo', team: 'player', radius, ignoresCover: size > 1 || ending !== 'impact',
    });
    expect(blasts[0]!.damage).toBeCloseTo(damage);
    expect(r.record.puffs).toHaveLength(0);
    expect(r.record.sounds).not.toContain('steam_burst');
    expect(activeMegaBlastCount(r.ctx)).toBe(0);
    step(r, 1);
    expect(blasts).toHaveLength(1);
  });

  it.each([true, false])('keeps the SAM firing sequence and ends on time under pool pressure (ring %s)', async into => {
    const r = await makeRange();
    const b = head(1.5);
    const count = into ? 6 : 5;
    jumboPlaces(r.ctx, r.combat, b, into, count, 6, b.dir, 1, 1.45);
    fillFields(r, b);
    const fields = r.combat.projectiles.fields;
    fields.update(0.03);
    expect(r.record.explosions).toBe(into ? 0 : 1);
    fields.update((into ? 0.45 : 0.65) - 0.04);
    expect(r.record.explosions).toBe(count);
    fields.update(0.02);
    expect(r.record.explosions).toBe(count + 1);
    expect(r.record.sounds).toContain('hellfire_rocket_blast');
  });

  it.each([false, true])('keeps rain and backdraft after the SAM blast (cosmetic %s)', async cosmetic => {
    const r = await makeRange();
    const b = head(2.3);
    b.cosmetic = cosmetic;
    const target = r.enemies.add(0, -40, 9000);
    const impulse = vi.spyOn(r.physics, 'radialImpulse');
    burstWarhead(r.ctx, r.combat, b);
    expect(r.record.explosions).toBe(cosmetic ? 0 : 1);
    expect(r.record.sounds).toContain('hellfire_rocket_blast');
    const fields = r.combat.projectiles.fields;
    fields.update(0.24);
    expect(r.record.tracers).toHaveLength(0);
    fields.update(0.02);
    expect(r.record.tracers[0]?.kind).toBe('dragon');
    expect(impulse.mock.calls.some(c => c[2] < 0)).toBe(false);
    fields.update(0.3);
    expect(impulse.mock.calls.filter(c => c[2] === -120)).toHaveLength(1);
    fields.update(0.8);
    expect(fields.active).toBe(0);
    expect(r.record.tracers).toHaveLength(22);
    if (cosmetic) expect(target.hits).toHaveLength(0);
  });
});

describe('motors, seekers, buses, triggers and vents', () => {
  it('Ground runner: it runs under a metre and a half and comes up at its man', async () => {
    const r = await makeRange();
    equip(r, ['quiverSkim']);
    const e = r.enemies.add(0, -50, 5000);
    aimAt(r, e.center);
    r.input.simulate('fire', true);
    r.run(0.3);
    r.input.simulate('fire', false);
    const heights: number[] = [];
    for (let i = 0; i < 200; i++) {
      step(r, 1 / 60);
      for (const p of r.combat.projectiles.active) if (p.position.z < -20 && p.position.z > -42) heights.push(p.position.y);
    }
    expect(heights.length).toBeGreaterThan(5);
    expect(Math.max(...heights)).toBeLessThan(1.5);
    expect(e.health).toBeLessThan(5000);
  });

  it('Ram motor: through two men and still off at the mark', async () => {
    const r = await makeRange();
    equip(r, ['quiverRam', 'quiverSam']);
    const a = r.enemies.add(0, -20, 3000);
    const b = r.enemies.add(0, -26, 3000);
    const far = r.enemies.add(0, -60, 9000);
    r.player.forward.set(0, 0, -1);
    rightClick(r);
    step(r, 3);
    expect(a.hits.some(h => h.source === 'quiver_ram')).toBe(true);
    expect(b.hits.some(h => h.source === 'quiver_ram')).toBe(true);
    expect(a.hits.filter(h => h.source === 'quiver_ram')).toHaveLength(1);
    expect(far.health).toBeLessThan(9000);
  });

  it('Wire guidance: a missile fired one way follows the crosshair another', async () => {
    const r = await makeRange();
    equip(r, ['quiverWire']);
    const e = r.enemies.add(26, -26, 5000);
    r.player.forward.set(0, 0.05, -1).normalize();
    r.tap('fire');
    r.run(0.1);
    aimAt(r, e.center);
    step(r, 3);
    expect(e.health).toBeLessThan(5000);
  });

  it('Ground radar: marks a man behind a wall, and no further than its range', async () => {
    for (const [z, sees] of [[-30, true], [-70, false]] as const) {
      const r = await makeRange();
      equip(r, ['quiverRadar']);
      r.wall(-15, 1);
      const e = r.enemies.add(0, z, 500);
      aimAt(r, e.center);
      r.input.simulate('fire', true);
      r.run(0.4);
      expect((r.weapons.paint?.marks.length ?? 0) > 0, `${z}`).toBe(sees);
    }
  });

  it('Chain bus: what it leaves goes to the next man, and stops when its hops are spent', async () => {
    const r = await makeRange();
    equip(r, ['quiverChain', 'quiverSam']);
    r.enemies.add(0, -30, 9000);
    const men = [r.enemies.add(12, -34, 9000), r.enemies.add(18, -42, 9000)];
    aimAt(r, v(0, 1, -30));
    r.input.simulate('fire', true);
    r.run(0.3);
    r.input.simulate('fire', false);
    const spawn = vi.spyOn(r.combat, 'spawnProjectile');
    step(r, 9);
    expect(spawn.mock.calls.length).toBe(1 + QUIVER_MODS.chain.sam);
    for (const m of men) expect(m.health).toBeLessThan(9000);
    expect(r.combat.projectiles.active.length).toBe(0);
  });

  it('Salvo link: four leave on one frame, and a right click goes as two halves', async () => {
    const r = await makeRange();
    equip(r, ['quiverVolley', 'quiverBraid']);
    r.player.forward.set(0, 0.3, -1).normalize();
    r.input.simulate('fire', true);
    r.run(0.1);
    r.input.simulate('fire', false);
    r.run(1 / 60);
    expect(r.combat.projectiles.active.length).toBe(4);
    r.run(4);
    r.weapons.refillMagazines();
    r.run(0.5);
    rightClick(r);
    expect(r.weapons.ammo('quiver').mag).toBe(2);
    r.run(QUIVER_MODS.volley.gap + 0.05);
    expect(r.weapons.ammo('quiver').mag).toBe(0);
  });

  it('Overcharge holds a right click back and makes it bigger', async () => {
    const damage = async (held: number) => {
      const r = await makeRange();
      equip(r, ['quiverOvercharge', 'quiverBraid']);
      const e = r.enemies.add(0, -30, 90000);
      aimAt(r, e.center);
      r.input.simulate('aim', true);
      r.run(held);
      expect(r.combat.projectiles.active.length).toBe(0);
      r.input.simulate('aim', false);
      step(r, 3);
      return 90000 - e.health;
    };
    expect(await damage(1.3)).toBeGreaterThan((await damage(0.05)) * 1.3);
  });

  it('Loiter on a right click waits over its point until somebody walks under it', async () => {
    const r = await makeRange();
    equip(r, ['quiverLoiter', 'quiverAirburst']);
    aimAt(r, v(0, 0, -30));
    rightClick(r);
    step(r, 2.5);
    expect(r.combat.projectiles.active.length).toBe(4);
    const e = r.enemies.add(0, -30, 5000);
    step(r, 0.6);
    expect(e.health).toBeLessThan(5000);
  });

  it('Top attack on a right click ends coming straight down', async () => {
    const r = await makeRange();
    equip(r, ['quiverTop', 'quiverBraid']);
    const e = r.enemies.add(0, -30, 9000);
    aimAt(r, v(0, 0, -30));
    rightClick(r);
    let top = 0;
    let down = false;
    for (let i = 0; i < 240; i++) {
      step(r, 1 / 60);
      for (const p of r.combat.projectiles.active) {
        top = Math.max(top, p.position.y);
        if (p.velocity.y < -30 && Math.abs(p.velocity.x) + Math.abs(p.velocity.z) < 1) down = true;
      }
    }
    expect(top).toBeGreaterThan(10);
    expect(down).toBe(true);
    expect(e.health).toBeLessThan(9000);
  });

  it('Vents: Scorch burns the man behind and not the man in front; Kicker throws the player back', async () => {
    const r = await makeRange();
    equip(r, ['quiverScorch']);
    const behind = r.enemies.add(0, 4, 500);
    const front = r.enemies.add(3, -5, 500);
    r.player.forward.set(0, 0.2, -1).normalize();
    r.tap('fire');
    r.run(0.6);
    expect(behind.health).toBeLessThan(500);
    expect(behind.burning).toBeGreaterThan(0);
    expect(front.hits.some(h => h.source === 'quiver_vent')).toBe(false);

    const k = await makeRange();
    equip(k, ['quiverKicker']);
    k.player.grounded = false;
    k.player.forward.set(0, 0, -1);
    rightClick(k);
    expect(k.player.velocity.z).toBeGreaterThan(8);
  });

  it("Loader's assistant takes the same share off any pod's reload", () => {
    for (const pod of PODS) {
      const bare = moddedDef('quiver', new Set(list(pod)));
      const fed = moddedDef('quiver', new Set(list(pod, 'quiverFeed')));
      expect(fed.reloadTime / bare.reloadTime).toBeCloseTo(QUIVER_MODS.feed.reload);
    }
  });

  it("a watcher's copy of any ending hurts nobody", async () => {
    for (const w of WARHEADS) {
      for (const charge of CHARGES) {
        const r = await makeRange();
        equip(r, list(w, charge));
        const e = r.enemies.add(0, -26, 500);
        aimAt(r, e.center);
        const spawn = r.combat.spawnProjectile.bind(r.combat);
        vi.spyOn(r.combat, 'spawnProjectile').mockImplementation(s => { s.cosmetic = true; spawn(s); s.cosmetic = false; });
        rightClick(r);
        step(r, 4);
        expect(e.hits.length, `${w}+${charge}`).toBe(0);
        expect(e.frozen + e.burning, `${w}+${charge}`).toBe(0);
      }
    }
  }, 60000);
});

describe('a strand that falls short', () => {
  it('goes off as one missile where it is, and the storm still breaks over the point', async () => {
    const r = await makeRange();
    equip(r, ['quiverArc', 'quiverAirburst']);
    // A post in the way of the left of the braid only.
    r.physics.addStaticBox(v(-0.75, 2, -8), v(0.35, 6, 0.3), null, 'concrete');
    r.physics.flushQueries();
    const near = r.enemies.add(-1, -9.4, 5000);
    const men = [r.enemies.add(0, -30, 5000), r.enemies.add(3, -31, 5000)];
    aimAt(r, men[0]!.center);
    rightClick(r);
    step(r, 5);
    expect(men[1]!.hits.filter(h => h.source === 'quiver_arc').length).toBeGreaterThan(3);
    expect(near.hits.length).toBeLessThan(8);
  });
});
