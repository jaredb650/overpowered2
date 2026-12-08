/**
 * Every adaptation and idea of the Elite tactics triggered on the real maps, headless, and measured for what a player would
 * see (tools/scripts/elite-tactics/sim.ts). OP2_ELITE_SIM=full prints the numbers.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { line, runEliteSim, type SimHandle, type SimOptions } from './elite-tactics/sim';

const say = process.env.OP2_ELITE_SIM === 'full';
const run = async (o: SimOptions) => {
  const r = await runEliteSim(o);
  if (say) console.log(line(r), JSON.stringify(r.stats));
  return r;
};

const team = (h: SimHandle, type: string) => h.outpost.elite.teams.find((t: any) => t.type === type);
const brain = (h: SimHandle, type: string) => h.tac.brains.get(team(h, type)?.serial);
const bearing = (a: THREE.Vector3, b: THREE.Vector3) => Math.atan2(b.x - a.x, b.z - a.z);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

describe('Elite adaptations, headless', () => {
  it('explosives: the shield screens a frag, men get away from it and one throws it back', async () => {
    let dropped = 0;
    const r = await run({
      map: 'killhouse', scenario: 'open', seed: 1, seconds: 20, teams: ['phalanx'], adapt: ['explosive'],
      each: (h, now) => {
        const b = brain(h, 'phalanx');
        if (!b?.anchor || now < 4 + dropped * 5 || dropped >= 3) return;
        // A frag at a sheltered man's feet.
        const man = b.team.members.find((s: any) => s.elite.tactics.kind === 'shelter' && s.fighting);
        if (!man) return;
        (h.ctx.combat as any).playerFrags.push({ position: man.e.position.clone().add(new THREE.Vector3(0.8, 0.1, 0.4)), fuse: 2, speed: 0 });
        dropped++;
      },
    });
    expect(r.stats.screens).toBeGreaterThan(0);
    expect(r.stats.throwBacks).toBeGreaterThan(0);
  }, 60000);

  it('long shots: smoke goes over the lane, and the runners zig-zag', async () => {
    // How much the riflemen's and gunners' headings swing from side to side on the way in, in degrees a second.
    const go = async (adapt: string[]) => {
      const last = new Map<number, number>();
      let turned = 0, time = 0, at = 0;
      const r = await run({
        map: 'killhouse', scenario: 'open', seed: 1, seconds: 9, teams: ['hammer'], adapt,
        each: (h, now) => {
          const dt = now - at;
          at = now;
          for (const s of h.outpost.elite.soldiers) {
            const v = s.e.velocity;
            if (Math.hypot(v.x, v.z) < 1.5) { last.delete(s.e.uid); continue; }
            const a = Math.atan2(v.x, v.z);
            const before = last.get(s.e.uid);
            if (before !== undefined && dt > 0) { turned += Math.abs(wrap(a - before)); time += dt; }
            last.set(s.e.uid, a);
          }
        },
      });
      return { r, swing: (turned / Math.max(0.001, time)) * 180 / Math.PI };
    };
    const plain = await go([]);
    const taught = await go(['sniper']);
    if (say) console.log(`heading swing ${plain.swing.toFixed(0)} deg/s, against a marksman ${taught.swing.toFixed(0)} deg/s`);
    expect(plain.r.stats.smokes).toBe(0);
    expect(taught.r.stats.smokes).toBeGreaterThan(0);
    expect(taught.swing).toBeGreaterThan(plain.swing * 1.5);
  }, 60000);

  it('melee: they stay behind the shield until much closer', async () => {
    const fanAt = async (adapt: string[]) => {
      let at = -1;
      await run({
        map: 'killhouse', scenario: 'open', seed: 1, seconds: 22, teams: ['phalanx'], adapt,
        each: h => {
          const b = brain(h, 'phalanx');
          if (at < 0 && b?.phase === 'fan' && b.anchor) at = b.anchor.e.position.distanceTo(h.player.position);
        },
      });
      return at;
    };
    const plain = await fanAt([]);
    const taught = await fanAt(['melee']);
    if (say) console.log(`fan out at ${plain.toFixed(1)} m, against a blade ${taught.toFixed(1)} m`);
    expect(plain).toBeGreaterThan(7.5);
    expect(taught).toBeLessThan(7.2);
  }, 60000);

  it('height: a man keeps his eyes and gun up on him', async () => {
    let deck: THREE.Vector3 | null = null;
    let samples = 0, watching = 0;
    await run({
      map: 'killhouse', scenario: 'open', seed: 2, seconds: 14, teams: ['phalanx'], adapt: ['vertical'],
      each: (h, now) => {
        const nav = h.ctx.world.nav;
        if (!deck) {
          for (let i = 0; i < nav.nodeCount && !deck; i++) {
            if (nav.py[i] > 3.5 && nav.py[i] < 4.6 && nav.clearance[i] >= 1) deck = new THREE.Vector3(nav.px[i], nav.py[i] + 0.05, nav.pz[i]);
          }
        }
        if (!deck) return;
        if (now < 1) return;
        h.player.teleport(deck, 0);
        const b = brain(h, 'phalanx');
        if (!b?.anchor || now < 3) return;
        samples++;
        if (b.team.members.some((s: any) => s.elite.tactics.face === 'watch' && s.elite.tactics.watch.y > b.anchor.e.position.y + 3)) watching++;
      },
    });
    expect(samples).toBeGreaterThan(0);
    expect(watching / samples).toBeGreaterThan(0.8);
  }, 60000);

  it('camping: frags to flush him, and the room is entered', async () => {
    let frags = 0;
    const r = await run({
      map: 'killhouse', scenario: 'room', seed: 1, seconds: 30, teams: ['phalanx', 'blitz'], adapt: ['camp'],
      each: h => {
        for (const s of h.outpost.elite.soldiers) if (s.throwKind === 'frag') frags++;
      },
    });
    expect(r.stats.entries).toBeGreaterThan(0);
    expect(r.stats.twoDoor).toBeGreaterThan(0);
    expect(frags).toBeGreaterThan(0);
  }, 60000);

  it('air support: they get indoors and apart when he calls it', async () => {
    let called = false;
    let indoors = 0, men = 0;
    const r = await run({
      map: 'office', scenario: 'open', seed: 2, seconds: 22, teams: ['phalanx'], adapt: ['air'],
      each: (h, now) => {
        if (!called && now > 3) {
          called = true;
          h.ctx.events.emit('callin:used', { id: 'airstrike', position: h.player.position });
        }
        if (now > 18 && men === 0) {
          for (const s of h.outpost.elite.soldiers) {
            men++;
            if (h.outpost.platoon.graph.roomAt(s.e.position)?.isIndoorRoom) indoors++;
          }
        }
      },
    });
    if (say) console.log(`indoors after the call: ${indoors}/${men}`);
    expect(r.stats.hides).toBeGreaterThan(0);
    expect(indoors).toBeGreaterThanOrEqual(1);
  }, 60000);

  it('rounds through shields: the bearer stands off square', async () => {
    const offs = async (adapt: string[]) => {
      let sum = 0, n = 0;
      await run({
        map: 'killhouse', scenario: 'open', seed: 1, seconds: 12, teams: ['phalanx'], adapt,
        each: (h, now) => {
          const b = brain(h, 'phalanx');
          if (!b?.anchor || now < 3 || b.phase !== 'form' || !b.seeing || b.anchor.e.attack) return;
          sum += Math.abs(wrap(b.anchor.e.yaw - bearing(b.anchor.e.position, h.player.position)));
          n++;
        },
      });
      return (sum / Math.max(1, n)) * 180 / Math.PI;
    };
    const plain = await offs([]);
    const taught = await offs(['shield']);
    if (say) console.log(`shield off square: ${plain.toFixed(0)} deg, taught ${taught.toFixed(0)} deg`);
    expect(taught).toBeGreaterThan(plain + 10);
  }, 60000);

  it('a reload close by sends them forward (an idea of this builder)', async () => {
    let sent = false;
    const r = await run({
      map: 'killhouse', scenario: 'open', seed: 1, seconds: 14, teams: ['phalanx'],
      each: h => {
        const b = brain(h, 'phalanx');
        if (!sent && b?.anchor && b.seeing && b.anchor.e.position.distanceTo(h.player.position) < 16) {
          sent = true;
          h.ctx.events.emit('weapon:reload', { weapon: 'harrow', phase: 'start', duration: 2.2, fromEmpty: true, shells: 0, launcher: false });
        }
      },
    });
    expect(sent).toBe(true);
    expect(r.stats.rushes).toBeGreaterThan(0);
  }, 60000);

  it('a death lane is remembered, and a way across it goes round (an idea of this builder)', async () => {
    let killed = false;
    let spot: THREE.Vector3 | null = null;
    let tried = false;
    let straight = -1, round = -1;
    const { Route } = await import('../../src/enemies/outpost/routes');
    await run({
      map: 'killhouse', scenario: 'open', seed: 1, seconds: 8, teams: ['phalanx'],
      each: (h, now) => {
        if (!killed && now > 5) {
          const s = h.outpost.elite.soldiers.find((m: any) => m.elite.id === 'elite_trooper');
          if (!s) return;
          spot = s.e.position.clone();
          h.manager.applyDamage(s.e, { amount: 9999, type: 'true', source: 'lab', point: s.e.center, dir: new THREE.Vector3(0, 0, 1), force: 0, gib: false });
          killed = true;
        }
        if (!spot || now < 6 || tried) return;
        tried = true;
        expect(h.tac.deaths.near(spot.x, spot.y, spot.z, h.ctx.time.elapsed)).toBe(true);
        // A walk across open yard through a spot someone fell on, with and without the memory of it.
        const nav = h.ctx.world.nav;
        const route = new Route();
        let mid: THREE.Vector3 | null = null, from: THREE.Vector3 | null = null, to: THREE.Vector3 | null = null;
        for (let x = -20; x <= 20 && !mid; x += 2) {
          for (let z = 27; z <= 34 && !mid; z += 1) {
            const y = nav.groundHeight(x, 1.5, z);
            if (Number.isNaN(y) || Math.abs(y) > 0.2) continue;
            const c = new THREE.Vector3(x, y, z), a = new THREE.Vector3(x - 7, y, z), b = new THREE.Vector3(x + 7, y, z);
            if (h.tac.clearWalk(a, c) && h.tac.clearWalk(c, b)) { mid = c; from = a; to = b; }
          }
        }
        if (!mid) return;
        h.tac.deaths.mark(mid.x, mid.y, mid.z, h.ctx.time.elapsed + 40);
        const closest = (avoid: boolean): number => {
          const exposure = avoid ? { exposed: (x: number, z: number) => h.tac.deaths.near(x, mid!.y, z, h.ctx.time.elapsed) } : null;
          if (!h.outpost.routes.find(from!, to!, route, exposure)) return -1;
          let best = Infinity;
          for (let d = 0; d <= route.length; d += 0.25) {
            const p = route.pointAt(d, new THREE.Vector3());
            best = Math.min(best, Math.hypot(p.x - mid!.x, p.z - mid!.z));
          }
          return best;
        };
        straight = closest(false);
        round = closest(true);
      },
    });
    if (say) console.log(`closest approach to the spot: ${straight.toFixed(1)} m, remembering it ${round.toFixed(1)} m`);
    expect(killed).toBe(true);
    expect(straight).toBeGreaterThanOrEqual(0);
    expect(straight).toBeLessThan(1);
    expect(round).toBeGreaterThan(1.6);
  }, 60000);

  it('somebody watches the door he used last (an idea of this builder)', async () => {
    const r = await run({
      map: 'killhouse', scenario: 'room', seed: 1, seconds: 30, teams: ['phalanx', 'blitz'],
      each: (h, now) => {
        if (now < 0.2) {
          // As if he had come in by the second door of this room.
          const room = h.outpost.platoon.graph.roomAt(h.player.position);
          if (room) h.tac.lastDoor = room.exits[room.exits.length - 1].index;
        }
      },
    });
    expect(r.stats.doorWatches).toBeGreaterThan(0);
  }, 60000);

  it('a VIP Escort walls up on a Morale Officer, between him and the player', async () => {
    let officer: any = null;
    let samples = 0, between = 0;
    const r = await run({
      map: 'killhouse', scenario: 'open', seed: 1, seconds: 18, teams: ['escort'],
      each: (h, now) => {
        const b = brain(h, 'escort');
        if (!officer && now > 0.5 && b?.anchor) {
          const at = b.anchor.e.position.clone();
          const e = h.manager.spawn('trooper', at);
          officer = h.outpost.soldierOf(e);
          h.outpost.moraleOfficers.enlist(officer);
        }
        if (!officer || !b?.anchor || !officer.fighting || now < 8) return;
        const v = officer.e.position;
        const p = h.player.position;
        samples++;
        const ax = b.anchor.e.position.x - v.x, az = b.anchor.e.position.z - v.z;
        const px = p.x - v.x, pz = p.z - v.z;
        const ahead = (ax * px + az * pz) / (Math.hypot(px, pz) || 1);
        if (ahead > 0.5 && Math.hypot(ax, az) < 5) between++;
      },
    });
    if (say) console.log(`escort between officer and player: ${between}/${samples}`);
    expect(r.stats.escorts).toBeGreaterThan(0);
    expect(samples).toBeGreaterThan(0);
    expect(between / samples).toBeGreaterThan(0.6);
  }, 60000);
});
