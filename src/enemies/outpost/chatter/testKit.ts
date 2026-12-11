/**
 * A small stand-in world for the chatter tests (squad chatter 2): an event bus, a fake Outpost with a roster and squads, and
 * soldiers whose bodies are plain objects with real vectors. Test code only; nothing in the game imports it.
 */
import * as THREE from 'three';
import { EventBus } from '../../../core/events';
import type { GameEvents } from '../../../core/contracts';
import type { AiWorld } from '../../aiWorld';
import { Comms } from '../comms';
import type { CommsKind, CommsLine } from '../events';
import type { Outpost } from '../index';
import type { MoraleState } from '../morale';
import { Soldier, enlist } from '../soldier';
import { OutpostSquad } from '../squad';
import { PlayerMemory } from './memory';

// ---------------------------------------------------------------------------------------------

export const kinds = (lines: CommsLine[]): CommsKind[] => lines.map(l => l.kind);

let uid = 1;
function body(x: number, z: number): Soldier['e'] {
  return {
    alive: true, health: 100, maxHealth: 100, uid: uid++, id: 'trooper', isBoss: false, machine: false, burning: 0, yaw: 0, rising: 0, downed: false, stagger: 0,
    dist: 20, maim: { legs: 2, arms: 2, gunArm: true, offArm: true, head: true }, plates: [],
    center: new THREE.Vector3(x, 1, z), position: new THREE.Vector3(x, 0, z), def: { voice: { attack: 'x' } },
  } as unknown as Soldier['e'];
}

export function makeWorld() {
  const events = new EventBus<GameEvents>();
  const heard: CommsLine[] = [];
  events.on('comms:line', l => heard.push({ ...l, position: l.position.clone() }));
  const soldiers: Soldier[] = [];
  const squads: OutpostSquad[] = [];
  const o = { doctrine: { radioSilence: false }, soldiers, squads, memory: new PlayerMemory() } as unknown as Outpost;
  const w = {
    now: 0,
    player: { position: new THREE.Vector3(0, 0, -60), velocity: new THREE.Vector3(), speed: 0, mount: 'foot', airborne: false, heavyArmor: false },
    enemies: { outpost: o },
    ctx: { events, player: { health: 100, maxHealth: 100 } },
  } as unknown as AiWorld;
  const comms = new Comms(w);
  const run = (seconds: number, from = w.now) => {
    for (let t = from; t <= from + seconds; t += 0.05) {
      w.now = t;
      comms.update();
    }
  };
  return { w, events, heard, soldiers, squads, o, comms, run };
}

export function man(squad: OutpostSquad, soldiers: Soldier[], name: number, x: number, state: MoraleState = 'steady'): Soldier {
  const s = new Soldier();
  s.e = body(x, 0);
  s.mag = s.def.mag;
  enlist(s.e, s);
  squad.join(s);
  s.name = name;
  s.known = true;
  s.state = state;
  soldiers.push(s);
  return s;
}

/** One man alone, for the condition reads. */
export function lone() {
  const world = makeWorld();
  const squad = new OutpostSquad(1, 'Alpha', world.o);
  world.squads.push(squad);
  const s = man(squad, world.soldiers, 0, 0);
  return { ...world, s };
}

/** A squad of five within shouting distance: a rescuer, a wounded man (down), an escort and two more. */
export function squadOf() {
  const world = makeWorld();
  const squad = new OutpostSquad(1, 'Alpha', world.o);
  world.squads.push(squad);
  const rescuer = man(squad, world.soldiers, 0, 0);
  const patient = man(squad, world.soldiers, 1, 4);
  const escort = man(squad, world.soldiers, 2, 2);
  const extra = [man(squad, world.soldiers, 3, 6), man(squad, world.soldiers, 4, 8)];
  patient.downed = true;
  return { ...world, rescuer, patient, escort, extra };
}
