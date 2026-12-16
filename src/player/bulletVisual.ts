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
