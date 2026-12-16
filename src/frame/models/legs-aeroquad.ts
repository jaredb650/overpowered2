import * as THREE from 'three';
import type { FramePalette, LegsVisualBuilder } from './shared';
import { buildStruts } from './struts';

function makeLegPlume(palette?: FramePalette): THREE.Group {
  const root = new THREE.Group();
  const outerCol = palette?.thruster ?? '#38e8ff';
  const innerCol = palette?.thrusterCore ?? '#e8fbff';

  const outerGeo = new THREE.ConeGeometry(0.24, 1.55, 8, 1, true);
  outerGeo.rotateZ(Math.PI).translate(0, -0.775, 0);
  const outerMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(outerCol).multiplyScalar(3.8),
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  root.add(new THREE.Mesh(outerGeo, outerMat));

  const innerGeo = new THREE.ConeGeometry(0.12, 0.95, 8, 1, true);
  innerGeo.rotateZ(Math.PI).translate(0, -0.475, 0);
  const innerMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(innerCol).multiplyScalar(4.8),
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  root.add(new THREE.Mesh(innerGeo, innerMat));
  root.visible = false;
  return root;
}

export const buildAeroQuadLegs: LegsVisualBuilder = (m, y, p) => {
  const rig = buildStruts(m, y, p, 'aeroQuad');
  const plumes = rig.group.children.filter(g => g.name.startsWith('skid.')).map(foot => {
    const plume = makeLegPlume(p);
    plume.position.set(0, -0.25, 0.7);
    foot.add(plume);
    return plume;
  });
  let clock = 0;
  return {
    ...rig,
    pose(...args) {
      rig.pose(...args);
      const [, , , , , , parked, jetMode, extra] = args;
      clock += extra?.dt ?? 1 / 60;
      for (let i = 0; i < plumes.length; i++) {
        const plume = plumes[i];
        plume.visible = !parked && !!(extra?.hovering || extra?.flying || jetMode);
        plume.scale.y = 0.78 + Math.sin(clock * 42 + i * 1.9) * 0.12;
      }
    },
  };
};
