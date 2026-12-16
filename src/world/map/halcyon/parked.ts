/** Destructible motor pool. Each node has a fresh, deformable skin centred on its
 * existing physical pivot. Model space is +Z forward, the revetments face +X. */
import * as THREE from 'three';
import { GUNSHIP_AIRFRAME, gunshipTail, parkedArmor } from '../../../enemies/vehicles/models';
import { ModelBuilder } from '../../../progression/modelkit';
import { jetSkin } from '../../../vehicles/jetSkins';
import type { StructuralNodeSpec } from '../../destruction';

function finish(g: THREE.BufferGeometry) {
  // Spatial batches read normalized RGBA bytes and metre-based UVs.
  const pos = g.getAttribute('position'),
    n = g.getAttribute('normal'),
    c = g.getAttribute('color');
  const rgba = new THREE.Uint8BufferAttribute(new Uint8Array(pos.count * 4), 4, true);
  const uv = new THREE.Float32BufferAttribute(new Float32Array(pos.count * 2), 2);
  for (let i = 0; i < pos.count; i++) {
    rgba.setXYZW(i, c.getX(i), c.getY(i), c.getZ(i), 1);
    const x = Math.abs(n.getX(i)),
      y = Math.abs(n.getY(i)),
      z = Math.abs(n.getZ(i));
    uv.setXY(i, (x > y && x > z ? pos.getZ(i) : pos.getX(i)) * 0.35, (y > x && y > z ? pos.getZ(i) : pos.getY(i)) * 0.35);
  }
  g.setAttribute('color', rgba);
  g.setAttribute('uv', uv);
  return g;
}

function fuel(half: StructuralNodeSpec['half']) {
  const b = new ModelBuilder();
  const [x, y, z] = half;
  for (const s of [-1, 1]) {
    const at = [0, 0, s * z * 0.5] as const;
    const rot = [0, 0, Math.PI / 2] as const;
    b.cyl(z * 0.47, z * 0.47, x * 1.96, 18, '#a13829', { at, rot });
    for (const end of [-1, 1]) b.cyl(z * 0.5, z * 0.5, x * 0.13, 18, '#4e3838', { at: [end * x * 0.69, 0, at[2]], rot });
    b.cyl(0.12, 0.15, 0.15, 10, '#d09851', { at: [0, y * 0.79, at[2]] });
  }
  return b.solidGeometry()!;
}

function aircraft(fighter: boolean) {
  const body = new ModelBuilder(),
    wings = new ModelBuilder(),
    tail = new ModelBuilder();
  if (fighter) {
    jetSkin('raptor', { core: body, port: wings, starboard: wings, tail });
    for (const x of [-1.1, 0, 1.1]) {
      const z = x === 0 ? 3.08 : -1.23;
      body.cyl(0.076, 0.08, 0.89, 10, '#54616b', { at: [x, -0.78, z] });
      body.cyl(0.26, 0.26, 0.21, 16, '#222831', { at: [x, -1.09, z], rot: [0, 0, Math.PI / 2] });
    }
  } else {
    GUNSHIP_AIRFRAME.build(body);
    GUNSHIP_AIRFRAME.rotors[0].build(wings);
    gunshipTail(tail);
  }
  return { fuselage: body, wings, tail };
}

export function dressParked(nodes: StructuralNodeSpec[], variant: string) {
  const fighter = variant === 'fighter';
  let skin: ReturnType<typeof aircraft> | undefined;
  for (const node of nodes) {
    // A wing or rotor comes off as one assembly. The generic wall grid would replace it with slabs.
    node.fractureGrid = [1, 1];
    node.geometry = () => {
      if (node.kind === 'hazard') return finish(fuel(node.half));
      if (node.id === 'hull' || node.id === 'turret') {
        return finish(parkedArmor(variant === 'tank', node.id === 'turret').rotateY(Math.PI / 2));
      }
      skin ??= aircraft(fighter);
      const g = skin[node.id as keyof typeof skin].solidGeometry()!;
      if (fighter) {
        if (node.id === 'wings') g.translate(0, 0.05, 0.6);
        if (node.id === 'tail') g.translate(0, -1.4, 4.8);
      } else {
        g.scale(0.78, 0.76, 0.77);
        if (node.id === 'fuselage') g.translate(0, 0, 0.45);
        if (node.id === 'tail') g.translate(0, -1.4, 4.85);
        if (node.id === 'wings') g.translate(0, 0.33, 0.28);
      }
      return finish(g.rotateY(Math.PI / 2));
    };
  }
}
