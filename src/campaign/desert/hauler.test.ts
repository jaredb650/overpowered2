import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { lookup } from '../../audio/catalog';
import type { Ctx } from '../../core/contracts';
import { ModelMaterials } from '../../progression/modelkit';
import { groundY } from '../../world/map/desert/land';
import { NEEDLE_ARCH } from '../../world/map/desert/plan';
import { SplinePath } from './convoy';
import { BrineHauler, HAULER, type HaulerDeath, type HaulerPart } from './hauler';
import { CHASE_ROUTE } from './route';

const DT = 1 / 60;
const path = new SplinePath(CHASE_ROUTE, false);
const P = new THREE.Vector3(), T = new THREE.Vector3();
const where = (test: (z: number) => boolean, back = false): number => {
  for (let i = 0; i <= path.length; i++) {
    const s = back ? path.length - i : i;
    path.sample(s, P, T);
    if (test(P.z)) return s;
  }
  throw new Error('not on the road');
};
const GATE = where(z => z >= 62);
const ARCH = where(z => z <= NEEDLE_ARCH.z, true);

/** The rig against a convoy that drives the real road at a steady speed. `arch` is whether the map has one to drop. */
function duel(opts: { arch?: boolean; from?: number; speed?: number } = {}) {
  const sounds: string[] = [], said: string[] = [], lost: HaulerPart[] = [], hurt: [number, string][] = [], blasts: THREE.Vector3[] = [];
  const scene = new THREE.Scene();
  const arch = { up: opts.arch === true };
  let dead: HaulerDeath | null = null, patched = 0;
  const ctx = {
    render: { scene, materials: { patch: <M>(m: M): M => m }, lights: { flash: vi.fn() }, post: { flash: vi.fn() } },
    audio: {
      play: (id: string) => { sounds.push(id); },
      startLoop: (id: string) => { sounds.push(id); return { alive: true, setPosition: vi.fn(), setPitch: vi.fn(), setVolume: vi.fn(), stop: vi.fn() }; },
    },
    camera: { addTrauma: vi.fn() },
    hud: { hitMarker: vi.fn(), follow: () => () => {} },
    fx: new Proxy({}, { get: () => vi.fn() }),
    events: { emit: vi.fn() },
    world: {
      objects: {
        destruction: {
          isClusterAlive: (tag: string) => tag === 'needle.arch' && arch.up,
          getCluster: (tag: string) => (tag === 'needle.arch' && opts.arch !== undefined ? { nodes: [] } : undefined),
          blast: (at: THREE.Vector3, _r: number, amount: number) => {
            blasts.push(at.clone());
            if (Math.abs(at.z - NEEDLE_ARCH.z) < 4 && amount > 5000) arch.up = false;
          },
        },
      },
    },
  } as unknown as Ctx;
  const quarry = {
    position: new THREE.Vector3(), s: opts.from ?? GATE + 12, speed: opts.speed ?? 13,
    road(s: number, at: THREE.Vector3, tangent: THREE.Vector3) {
      path.sample(s, at, tangent);
      if (s < 0) at.addScaledVector(tangent, s);
      else if (s > path.length) at.addScaledVector(tangent, s - path.length);
    },
    hurt: (amount: number, _from: THREE.Vector3, source: string) => { hurt.push([amount, source]); },
    shove: vi.fn(),
    patch: (n: number) => { patched += n; },
  };
  const rig = new BrineHauler(ctx, new ModelMaterials(ctx), quarry, {
    say: t => { said.push(t); }, part: p => { lost.push(p); }, dead: c => { dead = c; },
  });
  rig.archS = ARCH;
  const step = (seconds: number, each?: () => void): void => {
    for (let t = 0; t < seconds; t += DT) {
      quarry.s = Math.min(path.length, quarry.s + quarry.speed * DT);
      path.sample(quarry.s, quarry.position, T);
      quarry.position.y = groundY(quarry.position.x, quarry.position.z);
      rig.update(DT);
      each?.();
    }
  };
  const until = (test: () => boolean, most = 60, each?: () => void): void => {
    for (let t = 0; t < most && !test(); t += DT) step(DT / 2, each);
    expect(test()).toBe(true);
  };
  const start = (): void => {
    rig.start(quarry.s - 45);
    until(() => rig.state === 'hunt');
  };
  const at = new THREE.Vector3();
  const hit = (part: HaulerPart, amount: number): boolean => rig.damage(part, amount, rig.partAt(part, at));
  return { ctx, rig, quarry, scene, step, until, start, hit, sounds, said, lost, hurt, blasts, arch, get dead() { return dead; }, get patched() { return patched; } };
}

describe('the Brine Hauler', () => {
  beforeAll(() => { expect(ARCH).toBeGreaterThan(GATE + 500); });

  it('comes out through the gate, takes it with it, and hunts: always behind or beside, never far, wheels on the sand', () => {
    const d = duel();
    d.start();
    d.step(1.5);
    expect(d.blasts.some(b => Math.abs(b.z - 62) < 1)).toBe(true);
    let far = 0, low = Infinity;
    const wheel = new THREE.Vector3();
    d.step(38, () => {
      const [tractor, trailer] = d.rig.roots!;
      far = Math.max(far, d.rig.gap);
      const apart = Math.hypot(d.rig.position.x - d.quarry.position.x, d.rig.position.z - d.quarry.position.z);
      low = Math.min(low, apart);
      // Its middle is its axles' middle, on a dune that bends between them.
      expect(Math.abs(d.rig.position.y - groundY(d.rig.position.x, d.rig.position.z))).toBeLessThan(0.9);
      expect(Math.abs(trailer.position.y - groundY(trailer.position.x, trailer.position.z))).toBeLessThan(0.45);
      // The trailer is on its kingpin.
      wheel.set(0, 0, 2.7).applyQuaternion(tractor.quaternion).add(tractor.position);
      expect(Math.hypot(wheel.x - trailer.position.x, wheel.z - trailer.position.z)).toBeCloseTo(7.8, 1);
    });
    expect(far).toBeLessThan(45);
    // It never drives over the truck it is hunting.
    expect(low).toBeGreaterThan(6.5);
    expect(d.rig.fighting).toBe(true);
    d.rig.clear();
    expect(d.scene.children).toHaveLength(0);
  });

  it('warns before every attack, and does all of them', () => {
    const d = duel();
    d.start();
    const told = new Set<string>();
    let fair = true;
    d.step(48, () => {
      if (d.rig.move === 'none') return;
      if (d.rig.tell) told.add(d.rig.move);
      else if (!told.has(d.rig.move)) fair = false;
    });
    expect([...told].sort()).toEqual(['broadside', 'charge', 'plough']);
    expect(fair).toBe(true);
    const by = (id: string) => d.hurt.filter(h => h[1] === id).reduce((n, h) => n + h[0], 0);
    expect(by('brine_hauler_ram')).toBeGreaterThan(50);
    expect(by('brine_hauler_gun')).toBeGreaterThan(10);
    expect(by('brine_hauler_shell') + by('brine_hauler_rock')).toBeGreaterThan(10);
    // A gunner who does nothing at all is in real trouble by the end of it, and is not dead in the first ten seconds.
    const all = d.hurt.reduce((n, h) => n + h[0], 0);
    expect(all).toBeGreaterThan(200);
    expect(all).toBeLessThan(900);
  });

  it('a charge is broken by its tyres or its grille, and rams if it is not', () => {
    for (const part of ['grille', 'tyreFL', null] as const) {
      const d = duel();
      d.start();
      d.until(() => d.rig.move === 'charge');
      if (part) {
        for (let i = 0; i < 40 && d.rig.move === 'charge'; i++) {
          d.hit(part === 'tyreFL' && i % 2 ? 'tyreFR' : part, 46);
          d.step(0.05);
        }
        expect(d.rig.state).toBe('stagger');
        expect(d.hurt.some(h => h[1] === 'brine_hauler_ram')).toBe(false);
        // Open to more while it wallows, and back on the hunt after.
        const before = d.rig.frame;
        d.hit('tank', 100);
        expect(before - d.rig.frame).toBeCloseTo(100 * HAULER.staggerBonus, 3);
        d.until(() => d.rig.state === 'hunt', 6);
      } else {
        d.until(() => d.hurt.some(h => h[1] === 'brine_hauler_ram'), 9);
        expect(d.rig.state).toBe('hunt');
      }
    }
  });

  it('every tyre slows it, and with none left it goes over', () => {
    const d = duel();
    d.start();
    const tyres = ['tyreFL', 'tyreBR', 'tyreDL', 'tyreFR', 'tyreBL', 'tyreDR'] as const;
    for (let i = 0; i < 5; i++) {
      d.hit(tyres[i]!, 9999);
      expect(d.rig.tyresLeft).toBe(5 - i);
      expect(d.dead).toBeNull();
      d.step(0.2);
    }
    // It hangs further back than it did.
    d.until(() => d.rig.state === 'hunt' && d.rig.move === 'none', 12);
    d.step(0.9);
    expect(d.rig.gap).toBeGreaterThan(HAULER.huntGap + 3);
    d.hit(tyres[5]!, 9999);
    expect(d.dead).toBe('tyres');
  });

  it('the plate covers the driver; behind it he can be killed, and that is the end of the rig', () => {
    const d = duel();
    d.start();
    const from = new THREE.Vector3(), dir = new THREE.Vector3(), at = new THREE.Vector3();
    const aim = (): string | undefined => {
      d.rig.partAt('driver', at);
      from.copy(d.quarry.position).y += 2.9;
      return d.rig.raycast(from, dir.subVectors(at, from).normalize(), 200)?.part;
    };
    expect(aim()).toBe('plate');
    // Shot at through it, he feels nothing.
    d.hit('driver', 500);
    expect(d.rig.hp.driver).toBe(HAULER.hp.driver);
    d.hit('plate', 9999);
    expect(d.lost).toContain('plate');
    expect(aim()).toBe('driver');
    d.hit('driver', 9999);
    expect(d.dead).toBe('driver');
  });

  it('the roof gun, the tank and both racks come off, and what they did stops', () => {
    const d = duel();
    d.start();
    d.hit('gun', 9999);
    d.hit('tubesL', 9999);
    d.hit('tubesR', 9999);
    d.step(30);
    expect(d.hurt.some(h => h[1] === 'brine_hauler_gun' || h[1] === 'brine_hauler_shell')).toBe(false);
    // With the tank gone its engine cooks: the grille takes more.
    const plain = (() => { const f = d.rig.frame; d.hit('grille', 100); return f - d.rig.frame; })();
    d.hit('tank', 99999);
    d.until(() => d.rig.state === 'hunt', 8);
    const f = d.rig.frame;
    d.hit('grille', 100);
    expect(f - d.rig.frame).toBeGreaterThan(plain * 1.3);
    expect(d.patched).toBe(HAULER.patch * 4);
  });

  it('tubes shot while they are lit go off in the rack; a blade shot while it is down digs in', () => {
    const d = duel();
    d.start();
    d.rig.begin('broadside');
    d.step(0.4);
    const side = d.rig.hud()!.pips;
    expect(side.length).toBeGreaterThan(5);
    const before = d.rig.frame;
    const lit = (['tubesL', 'tubesR'] as const).find(p => {
      const r = duel();
      r.start();
      r.rig.begin('broadside');
      r.hit(p, 9999);
      return r.said.includes('ITS OWN SHELLS WENT OFF IN THE RACK');
    })!;
    d.hit(lit, 9999);
    expect(before - d.rig.frame).toBeGreaterThan(HAULER.hp[lit] + 500);
    expect(d.rig.state).toBe('stagger');
    d.until(() => d.rig.state === 'hunt', 8);
    d.rig.begin('plough');
    d.step(0.5);
    d.hit('plough', 9999);
    expect(d.rig.state).toBe('stagger');
    expect(d.said).toContain('THE BLADE CAUGHT — ITS NOSE IS IN THE SAND');
  });

  it('dies every way it can, in a wreck that comes to rest on the ground and stays there', () => {
    const kill: Record<string, (d: ReturnType<typeof duel>) => void> = {
      engine: d => { d.hit('grille', 99999); },
      frame: d => { while (d.rig.fighting) d.hit('hull', 2000); },
      driver: d => { d.hit('plate', 9999); d.hit('driver', 9999); },
    };
    for (const [cause, how] of Object.entries(kill)) {
      const d = duel();
      d.start();
      how(d);
      expect(d.dead).toBe(cause);
      expect(d.rig.fighting).toBe(false);
      expect(d.rig.hud()).toBeNull();
      const n = d.hurt.length;
      d.step(9);
      expect(d.hurt.length).toBe(n);
      expect(d.rig.state).toBe('wreck');
      for (const root of d.rig.roots!) {
        const box = new THREE.Box3().setFromObject(root);
        const mid = box.getCenter(new THREE.Vector3());
        expect(box.min.y - groundY(mid.x, mid.z), cause).toBeLessThan(0.8);
        expect(box.min.y - groundY(mid.x, mid.z), cause).toBeGreaterThan(-1.3);
      }
      // It cannot be killed twice.
      expect(d.hit('hull', 500)).toBe(false);
    }
  });

  describe("at the Needle's Eye", () => {
    const run = (opts: Parameters<typeof duel>[0], shoot: boolean) => {
      const d = duel({ from: ARCH - 60, ...opts });
      d.start();
      d.until(() => d.quarry.s >= ARCH + 9);
      d.rig.needle();
      expect(d.rig.state).toBe('needle');
      d.quarry.speed = 3;
      if (shoot) {
        d.step(1.5);
        for (let i = 0; i < 30 && d.arch.up; i++) d.rig.shootArch(P.set(NEEDLE_ARCH.x, 12, NEEDLE_ARCH.z), 32);
        expect(d.arch.up).toBe(false);
      }
      d.until(() => d.dead !== null, 14);
      return d;
    };

    it('the arch comes down on it when the player shoots the arch, however strong the arch is', () => {
      const d = run({ arch: true }, true);
      expect(d.dead).toBe('arch');
      expect(d.hurt.some(h => h[1] === 'brine_hauler_arch')).toBe(false);
    });

    it('it brings the arch down on itself when he does not, and that hurts', () => {
      const d = run({ arch: true }, false);
      expect(d.dead).toBe('arch');
      expect(d.arch.up).toBe(false);
      expect(d.hurt.some(h => h[1] === 'brine_hauler_arch')).toBe(true);
    });

    it('it dies there anyway with the arch already down, or on a map with none', () => {
      expect(run({ arch: false }, false).dead).toBe('arch');
      expect(run({}, false).dead).toBe('boiler');
    });

    it('a round anywhere else, or before then, does nothing to the arch', () => {
      const d = duel({ arch: true });
      d.start();
      for (let i = 0; i < 50; i++) d.rig.shootArch(P.set(NEEDLE_ARCH.x, 12, NEEDLE_ARCH.z), 95);
      expect(d.arch.up).toBe(true);
    });
  });

  it('makes only sounds the game has', () => {
    const d = duel({ arch: true, from: ARCH - 330 });
    d.start();
    for (const p of ['tyreFL', 'gun', 'tubesL', 'tank'] as const) d.hit(p, 9999);
    d.until(() => d.quarry.s >= ARCH + 9);
    d.rig.needle();
    d.until(() => d.rig.state === 'wreck', 20);
    for (const id of new Set(d.sounds)) expect(lookup(id), id).toBeDefined();
  });
});
