/**
 * Executions' props (execution.ts): the Ultramag in a scene's hand is the bare gun. `own()` puts every part back at rest
 * between scenes (`Model.resetParts`, which shows every part), and its mod parts (suppressor, magwell, light...) are hidden
 * again there, so no scene has to hide them itself.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Arm } from './arms';
import { ExecHands } from './execution';
import { Kit } from './kit/kit';
import type { VmMaterials } from './kit/materials';
import { ultramagDef } from './models/ultramag';

let kit: Kit;

beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
    }),
  });
  const material = new THREE.MeshStandardMaterial();
  kit = new Kit({
    hard: material, glass: material, decal: material,
    decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow(color: number, intensity: number) {
      const glow = new THREE.MeshBasicMaterial({ color });
      glow.color.multiplyScalar(intensity);
      glow.userData.base = glow.color.clone();
      return glow;
    },
  } as unknown as VmMaterials);
});

afterAll(() => vi.unstubAllGlobals());

const arm = () => ({ mesh: { visible: false } }) as unknown as Arm;
const v = () => new THREE.Vector3();

describe('the prop Ultramag', () => {
  it('stays bare: its mod parts hidden at load and again every time the arms are taken or given back', () => {
    const hands = new ExecHands(kit, arm(), arm(), v(), v(), v(), v());
    const model = hands.prop('pistol');
    // The gun's own mod table names the parts that must never show on the prop.
    const mods = ultramagDef(kit).mods!;
    const names = new Set<string>();
    for (const look of Object.values(mods)) {
      if (!look) continue;
      names.add(look.part);
      if (typeof look.also === 'string') names.add(look.also);
      else for (const a of look.also ?? []) names.add(a);
    }
    const modParts = [...names].map(n => model.parts[n]).filter((p): p is THREE.Group => p !== undefined);
    expect(modParts.length).toBeGreaterThan(3);
    const bareNow = () => modParts.every(p => !p.visible);
    expect(bareNow()).toBe(true);
    // A scene moves parts and leaves some shown; taking the arms puts them back and keeps the gun bare.
    for (const p of modParts) p.visible = true;
    hands.own(true);
    expect(bareNow()).toBe(true);
    for (const p of modParts) p.visible = true;
    hands.own(false);
    expect(bareNow()).toBe(true);
    // The gun's own parts are untouched: every part that is not a mod part shows.
    const own = Object.entries(model.parts).filter(([n]) => !names.has(n) && ![...names].some(m => model.parts[m]?.getObjectById(model.parts[n]!.id)));
    expect(own.length).toBeGreaterThan(0);
    for (const [, p] of own) expect(p.visible).toBe(true);
  });
});

describe('the prop katana and its sheath', () => {
  it('hang from any of their sockets; placeProp and gripTarget agree, and own() puts them back as at load', () => {
    const hands = new ExecHands(kit, arm(), arm(), v(), v(), v(), v());
    expect(hands.propSocket('katana')).toBe('gripR');
    expect(hands.propSocket('sheath')).toBe('mouth');
    for (const socket of ['gripR', 'gripRrev']) {
      hands.setProp('katana', 'R', true, socket);
      const p = new THREE.Vector3(0.05, -0.1, -0.45);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, -0.7, 1.1));
      hands.placeProp('katana', 'guard', p, q);
      const op = new THREE.Vector3();
      const oq = new THREE.Quaternion();
      hands.gripTarget('katana', 'guard', op, oq);
      expect(op.distanceTo(p)).toBeLessThan(1e-9);
      expect(oq.angleTo(q)).toBeLessThan(1e-6);
      // The hand itself sits on the socket it hangs from.
      hands.gripTarget('katana', socket, op, oq);
      expect(op.distanceTo(hands.R.position)).toBeLessThan(1e-9);
    }
    expect(() => hands.setProp('katana', 'R', true, 'nope')).toThrow();
    hands.own(true);
    expect(hands.propSocket('katana')).toBe('gripR');
    expect(hands.propShown('katana')).toBe(false);
    // Every socket the scenes use is on the models.
    for (const s of ['gripR', 'gripL', 'gripRrev', 'pommelL', 'guard', 'tip', 'mono']) expect(hands.prop('katana').sockets[s]).toBeDefined();
    for (const s of ['mouth', 'line']) expect(hands.prop('sheath').sockets[s]).toBeDefined();
  });
});
