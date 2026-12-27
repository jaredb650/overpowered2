import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { AiWorld } from '../aiWorld';
import { Suppression } from './suppression';
import { VARIANT_GUNS } from './variants/plan';
import { SMG_PRESS } from './variants/weapons';

const DT = 1 / 60;
const GUN = new THREE.Vector3(0, 1.4, -20);
const AT_PLAYER = new THREE.Vector3(0, 0, 1);

/** A standing player 20 m from a machine gun. `covers(gun)` says whether a wall hides his eyes from it. */
function scene() {
  const setSuppression = vi.fn();
  const own = { parked: false };
  const state = { covers: (_gun: THREE.Vector3) => false };
  const w = {
    now: 0,
    player: { alive: true, decoy: false, mount: 'foot', chest: new THREE.Vector3(0, 1.2, 0), eye: new THREE.Vector3(0, 1.6, 0), forward: new THREE.Vector3(0, 0, -1) },
    director: { clearLine: (a: THREE.Vector3) => !state.covers(a) },
    ctx: {
      player: own, hud: { dazzle: vi.fn() },
      render: { post: { setSuppression, chromatic: vi.fn(), flash: vi.fn() } },
      camera: { addTrauma: vi.fn(), kick: vi.fn() }, audio: { duck: vi.fn(), play: vi.fn() },
    },
  };
  const sup = new Suppression(w as unknown as AiWorld);
  let nextShot = 0;
  /** Runs the clock, with the machine gun (a round each 0.085 s) firing or silent. */
  const run = (seconds: number, firing = false, gun = GUN): void => {
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      w.now += DT;
      if (firing && w.now >= nextShot) {
        nextShot = w.now + 0.085;
        sup.round(gun, AT_PLAYER);
      }
      sup.update(DT);
    }
  };
  const blur = (): number => setSuppression.mock.lastCall![0] as number;
  return { w, own, state, sup, run, blur };
}

describe('Suppression: gunfire', () => {
  it('a machine gun in the open suppresses, and it is gone within a second of the last round', () => {
    const { sup, run, blur } = scene();
    run(3, true);
    expect(sup.level).toBeGreaterThan(0.9);
    run(0.5);
    expect(blur()).toBeLessThan(0.35);
    run(0.4);
    expect(blur()).toBe(0);
  });

  it('a machine gun frightens at once: half blurred in 0.8 s, full in 1.1', () => {
    const { run, blur } = scene();
    run(0.8, true);
    expect(blur()).toBeGreaterThan(0.5);
    run(0.3, true);
    expect(blur()).toBe(1);
  });

  /** Riflemen on the game's rifle: three rounds 0.1 s apart, then 0.76 to 1.31 s. Returns the most blur in ten seconds. */
  function riflemen(men: number, miss: number): number {
    const { w, sup, blur } = scene();
    const gun = GUN.clone().setX(miss);
    const next = Array.from({ length: men }, () => Math.random());
    const shot = next.map(() => 0);
    let peak = 0;
    for (let t = 0; t < 10; t += DT) {
      w.now += DT;
      for (let i = 0; i < men; i++) {
        if (w.now < next[i]!) continue;
        sup.round(gun, AT_PLAYER);
        next[i] = w.now + (++shot[i]! % 3 ? 0.1 : 0.76 + Math.random() * 0.55);
      }
      sup.update(DT);
      peak = Math.max(peak, blur());
    }
    return peak;
  }

  it('one rifleman never builds it, however close; several at once do, if they are accurate', () => {
    const mean = (men: number, miss: number) => Array.from({ length: 20 }, () => riflemen(men, miss)).reduce((a, b) => a + b) / 20;
    for (let i = 0; i < 20; i++) expect(riflemen(1, 0)).toBe(0);
    expect(mean(4, 0.6)).toBeGreaterThan(0.5);
    expect(mean(4, 2.6)).toBeLessThan(0.05);
  });

  /** The most blur in ten seconds from so many of one of the new troops, every round dead on and no rest but the gun's own. */
  function troops(men: number, gun: { shots: number; gap: number; windup: number; cooldown: readonly [number, number] }, press = 1): number {
    const { w, sup, blur } = scene();
    const next = Array.from({ length: men }, () => Math.random());
    const shot = next.map(() => 0);
    let peak = 0;
    for (let t = 0; t < 10; t += DT) {
      w.now += DT;
      for (let i = 0; i < men; i++) {
        if (w.now < next[i]!) continue;
        sup.round(GUN, AT_PLAYER, press);
        next[i] = w.now + (++shot[i]! % gun.shots ? gun.gap : gun.windup + gun.cooldown[0]);
      }
      sup.update(DT);
      peak = Math.max(peak, blur());
    }
    return peak;
  }

  it('one of the new troops never builds it alone, submachine gun or not; three Runners do, and the Machine Gunner does by himself', () => {
    const { runner, medic, flasher, heavyRifle, double, drum, slug, belt } = VARIANT_GUNS;
    for (const gun of [runner, medic, flasher]) expect(troops(1, gun, SMG_PRESS)).toBe(0);
    for (const gun of [heavyRifle, double, drum, { ...slug, shots: 1, gap: 0.1 }]) expect(troops(1, gun)).toBe(0);
    expect(troops(3, runner, SMG_PRESS)).toBeGreaterThan(0.5);
    expect(troops(1, belt)).toBeGreaterThan(0.9);
  });

  it('dropping behind cover clears it within half a second, with the gun still firing over the top', () => {
    const { state, sup, run, blur } = scene();
    run(3, true);
    state.covers = () => true;
    const cracks = sup.cracks;
    run(0.4, true);
    expect(sup.cracks).toBeGreaterThan(cracks);
    expect(blur()).toBe(0);
    run(2, true);
    expect(sup.level).toBe(0);
  });

  it('cover from one gun is no cover from another that can see him', () => {
    const { state, sup, run } = scene();
    const flank = new THREE.Vector3(0, 1.4, -8);
    run(1, true);
    state.covers = gun => gun.z < -10;
    run(3, true, flank);
    expect(sup.level).toBeGreaterThan(0.9);
  });

  it('standing back up into the fire builds it again', () => {
    const { state, sup, run } = scene();
    state.covers = () => true;
    run(1, true);
    expect(sup.level).toBe(0);
    state.covers = () => false;
    run(1, true);
    expect(sup.level).toBeGreaterThan(0.3);
  });

  it('is for a player on foot: none in the Frame, a vehicle, a seat or at an emplacement, and mounting clears it', () => {
    for (const mount of ['frame', 'armor', 'jet', 'chopper', 'parked']) {
      const { w, own, sup, run, blur } = scene();
      run(2, true);
      expect(sup.level, mount).toBeGreaterThan(0.5);
      if (mount === 'parked') own.parked = true;
      else w.player.mount = mount;
      run(DT, true);
      expect(blur(), mount).toBe(0);
      run(3, true);
      expect(sup.level, mount).toBe(0);
    }
  });

  it("leaves a flashbang's blur its own length, behind cover or not", () => {
    const { state, sup, run, blur } = scene();
    expect(sup.flash(new THREE.Vector3(0, 1.6, -2))).toBe(true);
    state.covers = () => true;
    run(2.5);
    expect(blur()).toBeGreaterThan(0.9);
    run(4);
    expect(blur()).toBe(0);
  });
});
