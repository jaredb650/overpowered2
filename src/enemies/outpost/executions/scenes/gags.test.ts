import { Matrix4, MeshBasicMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { fitFor } from '../../../../gore/stumps';
import { buildSideCrush, CRUSH_SOCKET } from '../../../../gore/stumps/sideCrush';
import { armCheck } from '../armCheck';
import fingerGun from './fingerGun';
import handshake, { DROP, SLAP, TURNS, WHIRL, whirl } from './handshake';
import pullStart, { Cord } from './pullStart';

describe('the three gags', () => {
  for (const scene of [fingerGun, handshake, pullStart]) for (const body of scene.bodies) {
    it(`${scene.id} keeps the arms within reach on ${body}`, () => {
      for (const type of ['trooper', 'sniper', 'warden'] as const) {
        const report = armCheck(scene, body, { posed: true, type });
        expect(report.notes).toEqual([]);
        expect(report.over, type).toEqual([]);
        expect(report.rows.some(row => row.sleeve), type).toBe(false);
      }
    });
  }

  it('the slapped head goes round whole times and is facing forward before he is a ragdoll', () => {
    expect(whirl(0)).toBeCloseTo(0);
    expect(whirl(WHIRL)).toBeCloseTo(-TURNS * 2 * Math.PI);
    expect(Number.isInteger(TURNS)).toBe(true);
    expect(SLAP + WHIRL).toBeLessThan(DROP);
  });

  it('the eye out of the crushed side is thrown outward by the spin and hangs from its stalk after it', () => {
    const { head, eye } = buildSideCrush(fitFor('trooper', 1));
    expect([...head.geometry.getAttribute('position').array].every(Number.isFinite)).toBe(true);
    const at = new Vector3(), socket = new Vector3(), turn = new Matrix4(), up = new Vector3(0, 1.6, 0);
    const out = () => { eye.tip(at); return Math.hypot(at.x, at.z); };
    eye.stretch = 1.7;
    let angle = 0, furthest = 0;
    for (let i = 0; i < 90; i++) {
      eye.update(turn.makeRotationY(angle -= 0.2).setPosition(up), 1 / 240, 0);
      furthest = Math.max(furthest, out());
    }
    const seat = Math.hypot(CRUSH_SOCKET.x, CRUSH_SOCKET.z);
    expect(furthest).toBeGreaterThan(seat + 0.03);
    eye.stretch = 1.1;
    for (let i = 0; i < 480; i++) eye.update(turn, 1 / 240, 0);
    eye.tip(at);
    socket.copy(CRUSH_SOCKET).applyMatrix4(turn);
    expect(at.y).toBeLessThan(socket.y);
    expect(at.distanceTo(socket)).toBeLessThan(0.16);
    // Not in his skull.
    expect(out()).toBeGreaterThan(0.06);
  });

  it('the cord is fast in the belly and the fist however far it is pulled, and hangs from the fist once it snaps', () => {
    const cord = new Cord(new MeshBasicMaterial());
    const hole = new Vector3(0, 1, 0), hand = new Vector3(0, 1, 0.1);
    cord.lay(hole, hand);
    const longest = () => Math.max(...cord.at.slice(1).map((p, i) => p.distanceTo(cord.at[i]!)));
    for (let i = 0; i < 60; i++) {
      hand.set(0.3 * Math.sin(i), 1.2, 0.1 + 0.5 * Math.abs(Math.sin(i / 5)));
      cord.update(hole, hand, 1 / 60);
      expect(cord.at[0]!.distanceTo(hole)).toBeLessThan(1e-6);
      expect(cord.at[11]!.distanceTo(hand)).toBeLessThan(1e-6);
    }
    cord.tied = false;
    hand.set(0, 1.4, 0.4);
    for (let i = 0; i < 90; i++) cord.update(hole, hand, 1 / 60);
    expect(cord.at[0]!.y).toBeLessThan(hand.y - 0.25);
    expect(longest()).toBeLessThan(0.05);
    expect([...cord.mesh.geometry.getAttribute('position').array].every(Number.isFinite)).toBe(true);
  });
});
