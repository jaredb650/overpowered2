import * as THREE from 'three';

/**
 * A neon strip far away is thinner than a pixel, so without MSAA it misses pixel centres along its length and
 * breaks into dashes. GL lines rasterise as one unbroken pixel-wide run however thin the shape, so each emissive mesh
 * gets its own edges drawn over it in its own colour. Up close the lines sit on a surface of the same colour and
 * vanish, and at range they are the strip.
 */
export class EmissiveLines {
  private readonly lines: THREE.Mesh[] = [];
  private readonly materials = new Map<THREE.Material, THREE.MeshBasicMaterial>();

  private materialFor(source: THREE.MeshStandardMaterial): THREE.MeshBasicMaterial {
    let m = this.materials.get(source);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ wireframe: true, toneMapped: false });
      m.color.copy(source.emissive).multiplyScalar(source.emissiveIntensity);
      this.materials.set(source, m);
    }
    return m;
  }

  /** Call once the map is built. Static emissives merge into one draw call; moving meshes keep child wireframes. */
  attach(scene: THREE.Scene, visible: boolean): void {
    const found: THREE.Mesh[] = [];
    const worldStatic = scene.getObjectByName('world-static') ?? null;
    scene.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && (mesh.material as THREE.Material).name?.startsWith('world:emissive')) found.push(mesh);
    });
    const staticMeshes: THREE.Mesh[] = [];
    for (const mesh of found) {
      // A plain child would draw the untransformed prototype at the batch origin,
      // even after its individual lights were destroyed. Leave instanced props to their own material.
      // Furniture's moved twin (world/furniture.ts) shares its plain mesh's geometry, and would leave lines where a broken lamp was.
      if ((mesh as THREE.InstancedMesh).isInstancedMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) continue;
      let underStatic = false;
      for (let p = mesh.parent; p; p = p.parent) {
        // What a strike can take away keeps its own lines, so they go with it.
        if (p.name === 'fragile-dressing') break;
        if (p === worldStatic) { underStatic = true; break; }
      }
      if (underStatic && worldStatic) {
        staticMeshes.push(mesh);
        continue;
      }
      const line = new THREE.Mesh(mesh.geometry, this.materialFor(mesh.material as THREE.MeshStandardMaterial));
      line.matrixAutoUpdate = false;
      line.updateMatrix();
      line.visible = visible;
      mesh.add(line);
      this.lines.push(line);
    }
    if (staticMeshes.length > 0 && worldStatic) {
      let totalVerts = 0;
      let totalIdx = 0;
      for (const m of staticMeshes) {
        const pos = m.geometry.getAttribute('position');
        if (!pos) continue;
        totalVerts += pos.count;
        totalIdx += m.geometry.index ? m.geometry.index.count : pos.count;
      }
      if (totalVerts > 0 && totalIdx > 0) {
        const positions = new Float32Array(totalVerts * 3);
        const colors = new Float32Array(totalVerts * 3);
        const indices = totalVerts <= 65535 ? new Uint16Array(totalIdx) : new Uint32Array(totalIdx);
        const col = new THREE.Color();
        let vOff = 0;
        let iOff = 0;
        const index = new THREE.BufferAttribute(indices, 1);
        for (const m of staticMeshes) {
          const pos = m.geometry.getAttribute('position');
          if (!pos) continue;
          // A building that comes apart switches its triangles off here too (structuralSkin.ts).
          m.userData.lines = { index, start: iOff, base: vOff };
          const src = m.material as THREE.MeshStandardMaterial;
          col.copy(src.emissive).multiplyScalar(src.emissiveIntensity);
          const count = pos.count;
          positions.set(pos.array as Float32Array, vOff * 3);
          for (let i = 0; i < count; i++) {
            const k = (vOff + i) * 3;
            colors[k] = col.r;
            colors[k + 1] = col.g;
            colors[k + 2] = col.b;
          }
          const idx = m.geometry.index;
          if (idx) {
            const arr = idx.array;
            for (let i = 0; i < arr.length; i++) indices[iOff + i] = arr[i]! + vOff;
            iOff += arr.length;
          } else {
            for (let i = 0; i < count; i++) indices[iOff + i] = vOff + i;
            iOff += count;
          }
          vOff += count;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        geo.setIndex(index);
        geo.computeBoundingSphere();
        const mat = new THREE.MeshBasicMaterial({ wireframe: true, vertexColors: true, toneMapped: false });
        const merged = new THREE.Mesh(geo, mat);
        merged.name = 'emissive-lines:static';
        merged.matrixAutoUpdate = false;
        merged.updateMatrix();
        merged.visible = visible;
        worldStatic.add(merged);
        this.lines.push(merged);
      }
    }
  }

  setVisible(visible: boolean): void {
    for (const line of this.lines) line.visible = visible;
  }
}
