/** Whom a medic goes to, and what he does when there is no way to a man (docs/notes/troop-variants.md, "The Combat Medic"). */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { AiWorld } from '../aiWorld';
import type { Enemy } from '../Enemy';
import type { Outpost } from './index';
import { medicBehaviours, Medics } from './medic';
import { enlist, Soldier } from './soldier';

/** A floor with a medic and his squad on it. `way(x, z)`: whether there is a route from the medic to that spot. */
function field(way: (x: number, z: number) => boolean) {
  const squad = { leave: () => {}, outpost: null as unknown };
  const w = { now: 0, player: { position: new THREE.Vector3(0, 0, 40) }, enemies: {}, ctx: { audio: { play: () => {} } } };
  const soldiers: Soldier[] = [];
  let routed = false;
  const o = {
    w, soldiers, isStealthMode: false, overtimeActive: false, waves: { phase: 'clearing' }, manager: { putOut: () => {} },
    playerDistance: () => 30, comms: { say: () => {}, talk: { rescue: () => true } },
    routeTo: (_m: Soldier, to: THREE.Vector3) => (routed = way(to.x, to.z)), routeToShelter: () => false,
  } as unknown as Outpost;
  const medics = new Medics(o);
  Object.assign(o, { medics });
  squad.outpost = o;
  Object.assign(w.enemies, { outpost: o });
  const man = (x: number, over: Partial<Soldier> = {}): Soldier => {
    const s = new Soldier();
    s.e = {
      uid: soldiers.length + 1, alive: true, position: new THREE.Vector3(x, 0, 0), center: new THREE.Vector3(x, 1, 0), def: { speed: 3.4 }, char: { severed: new Set(), anim: { setPosture: () => {}, setMoveScale: () => {} } },
      maim: { arms: 2, legs: 2 }, burning: 0, burnCollapseAt: 0, downed: false, fallIn: 0, stagger: 0, attack: null, moveTarget: new THREE.Vector3(),
    } as unknown as Enemy;
    Object.assign(s, { squad }, over);
    enlist(s.e, s);
    soldiers.push(s);
    return s;
  };
  // Every route is walked in a straight line, 7 m a second.
  const dt = 0.05;
  const goal = new THREE.Vector3();
  const [mend] = medicBehaviours({
    walkRoute: (e, s) => { goal.copy(s.patient!.e.position); return !routed || e.position.distanceTo(goal) < 0.4; },
    haul: () => {}, lookAt: () => {},
  });
  const medic = man(0, { role: 'medic' } as Partial<Soldier>);
  let on = false;
  const step = (seconds: number, walks = true): void => {
    for (let t = 0; t < seconds; t += dt) {
      w.now += dt;
      medics.update(w.now);
      if (!medic.patient) { on = false; continue; }
      if (!on) { mend!.enter!(medic.e, w as unknown as AiWorld); on = true; }
      const p = medic.patient.e.position, d = medic.e.position.distanceTo(p);
      if (walks && routed && d > 0.4) medic.e.position.lerp(p, Math.min(1, (7 * dt) / d));
      mend!.frame!(medic.e, w as unknown as AiWorld, dt);
    }
  };
  return { medic, medics, man, step };
}

const down = (s: Soldier): Soldier => {
  s.downed = true;
  s.injuries.condition = 'downed';
  s.injuries.floored = true;
  s.injuries.bleedsOutAt = 60;
  return s;
};

describe('a medic with no way to a man', () => {
  it('leaves him to somebody else for a while and goes to the next one', () => {
    const f = field(x => x > 0);
    const beyond = down(f.man(-6)), other = down(f.man(12));
    f.step(0.3);
    expect(beyond.rescuer).toBeNull();
    f.step(0.6);
    expect(f.medic.patient).toBe(other);
    // Not one start a third of a second at a man he cannot get to.
    expect(f.medics.tally.started).toBe(2);
    expect(f.medics.willCome(beyond, 1)).toBe(false);
  });

  it('tries again later, when the player may have left the room in between', () => {
    let open = false;
    const f = field(() => open);
    const s = down(f.man(-6));
    f.step(3);
    expect(f.medic.patient).toBeNull();
    expect(f.medics.tally.started).toBe(1);
    open = true;
    f.step(3.5);
    expect(f.medic.patient).toBe(s);
  });

  it('works at arm\'s length on a man lying just off the floor a route can end on', () => {
    const f = field(() => false);
    down(f.man(2));
    f.step(2.2, false);
    expect(f.medic.aidStage).toBe('treat');
  });
});
