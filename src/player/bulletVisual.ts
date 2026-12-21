import * as THREE from 'three';

export function makeRound() {
  const group = new THREE.Group();
  const profile = [[0, -0.037], [0.011, -0.037], [0.013, -0.034], [0.013, -0.031],
    [0.011, -0.03], [0.011, -0.027], [0.013, -0.026], [0.013, -0.004],
    [0.012, 0.009], [0.009, 0.021], [0.003, 0.035], [0, 0.037]];
  const shell = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 32);
  const body = new THREE.Mesh(shell, new THREE.MeshStandardMaterial({ color: 0xff9942, metalness: 0.36, roughness: 0.29 }));
  body.rotation.x = Math.PI / 2;
  group.add(body);
  const hot = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.25, 0.15) });
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.0008, 6, 32), hot);
  band.position.z = -0.023;
  group.add(band);
  const core = new THREE.Mesh(new THREE.CircleGeometry(0.006, 24), hot);
  core.rotation.y = Math.PI;
  core.position.z = -0.0372;
  group.add(core);
  const tail = new THREE.ConeGeometry(0.004, 0.27, 12, 6, true);
  const colors = [];
  const vertices = tail.getAttribute('position');
  for (let i = 0; i < vertices.count; i++) {
    const heat = Math.max(0, 0.5 - vertices.getY(i) / 0.27);
    colors.push(heat, heat * heat, heat * heat * heat);
  }
  tail.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const wake = new THREE.Mesh(tail, new THREE.MeshBasicMaterial({
    color: 0xffac40, vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.68, depthWrite: false,
  }));
  wake.rotation.x = -Math.PI / 2;
  wake.position.z = -0.172;
  group.add(wake);
  return group;
}

/** Rolled copper jacket, six uneven folded petals and an exposed lead core.
 * One vertex-coloured mesh for the entire spent pellet batch. Local +Z is the nose. */
export function mushroom(radius: number, half: number, capacity: number) {
  const profile = [
    [0, -1, 0x754128], [0.85, -1, 0xd77c39], [1, -0.85, 0xffb25e],
    [0.94, -0.67, 0x7a3922], [1, -0.52, 0xf09a49], [1, 0.18, 0xc56126],
    [1.32, 0.12, 0x94401e], [1.68, -0.12, 0xc26e38], [1.87, 0, 0xffb454],
    [1.8, 0.41, 0xffcd89], [1.39, 0.72, 0xd16a32], [1.03, 0.78, 0x713119],
    [0.98, 0.76, 0x504841], [0.88, 0.89, 0xbdb4a2], [0.59, 1, 0xddd6c6], [0, 0.93, 0x887d74],
  ];
  const geometry = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r * radius, z * half)), 48);
  const pos = geometry.getAttribute('position');
  const colors = [];
  for (let i = 0; i < pos.count; i++) {
    const j = i % profile.length;
    const a = Math.floor(i / profile.length) * Math.PI / 24;
    const fold = Math.pow(0.5 + 0.5 * Math.cos(6 * a + 0.35 * Math.sin(3 * a)), 3);
    const skirt = Math.max(0, 1 - Math.abs(j - 8) / 4);
    const r = 1 - skirt * (0.32 * fold + 0.065 * Math.sin(3 * a));
    pos.setXYZ(i, pos.getX(i) * r, pos.getY(i) + half * skirt * (0.28 * fold + 0.12 * Math.cos(5 * a)), pos.getZ(i) * r);
    const c = new THREE.Color(profile[j][2]).multiplyScalar(1 - skirt * fold * 0.53);
    colors.push(c.r, c.g, c.b);
  }
  geometry.rotateX(Math.PI / 2);
  geometry.computeVertexNormals();
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({
    vertexColors: true, metalness: 0.52, roughness: 0.31, emissive: 0x421908,
  }), capacity);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return mesh;
}
