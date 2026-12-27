import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type Ctx } from '../../../core/contracts';
import { GRAVITY, groups } from '../../../physics/Physics';
import { type Cells, noise } from './cells';

const V = THREE.Vector3;
const scale = new V(), spin = new THREE.Quaternion(), matrix = new THREE.Matrix4();
const colour = new THREE.Color(), axis = new V();
/** What flies off a leaf, by what it is made of: splinters, flakes of enamel and bright metal, dice of glass. */
export type Bits = 'wood' | 'steel' | 'glass';
const CHIPS: Record<Bits, { colors: readonly number[]; count: number; puffs: number; long: number; wide: number; life: number; speed: number }> = {
  wood: { colors: [0xd79d5d, 0x95552d, 0xffda91, 0x754122, 0xf8bc75], count: 26, puffs: 6, long: 1, wide: 1, life: 1, speed: 1 },
  steel: { colors: [0x5d6d70, 0xc6ccd2, 0x8d949b, 0x3a4246, 0xe4e8ec], count: 15, puffs: 0, long: 0.42, wide: 1.5, life: 1.3, speed: 1.15 },
  glass: { colors: [0xd8f2ec, 0xa9d3cc, 0xf4fffc, 0x86b8b2, 0xe6f7f4], count: 44, puffs: 0, long: 0.16, wide: 1.5, life: 3.4, speed: 0.55 },
};

interface Offcut {
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  age: number;
  speed: number;
  weight: number;
  of: 'wood' | 'steel';
}

function shard(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  // Two offset points and an irregular triangular cross section. Each face catches a different glint.
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.22, -0.5, 0.18, -0.5, -0.13, -0.36, 0.45, -0.2, -0.34, 0.13, -0.08, 0.48, 0.36, 0.5, -0.25,
  ], 3));
  g.setIndex([0, 2, 1, 0, 3, 2, 0, 1, 3, 4, 1, 2, 4, 2, 3, 4, 3, 1]);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/** Billboarded puffs. A soft ragged outline expands and thins while heavier chips fall out of the cloud. */
function dustMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: `
      varying vec2 p;
      varying float fade;
      void main() {
        vec4 center = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.);
        p = uv * 2. - 1.;
        fade = instanceMatrix[1].y;
        center.xy += position.xy * instanceMatrix[0].x;
        gl_Position = projectionMatrix * center;
      }`,
    fragmentShader: `
      varying vec2 p;
      varying float fade;
      void main() {
        float turbulence = sin(p.x * 12. + sin(p.y*11.)) * cos(p.y * 14. + p.x*7.);
        float a = max(0., 1.-dot(p,p)) * (0.82 + 0.18 * turbulence);
        gl_FragColor = vec4(0.76,0.45,0.215, a*a * fade * 0.42);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

const MAX_CHIPS = 1100, MAX_DUST = 96, MAX_BOARDS = 32;

/** Big pieces keep the actual broken outline and finish on a Rapier body. Finer debris uses two bounded draws. */
export class DoorFx {
  private readonly chips = new THREE.InstancedMesh(shard(), new THREE.MeshStandardMaterial({
    roughness: 0.76, emissive: 0x281204, side: THREE.DoubleSide,
  }), MAX_CHIPS);
  private readonly dust = new THREE.InstancedMesh(new THREE.PlaneGeometry(), dustMaterial(), MAX_DUST);
  private readonly particles = Array.from({ length: MAX_CHIPS + MAX_DUST }, () => ({
    p: new V(), v: new V(), q: new THREE.Quaternion(), axis: new V(), speed: 0, length: 0, width: 0,
    floor: 0, age: 0, life: 0, tint: 0,
  }));
  private chip = 0;
  private puff = 0;
  private live = false;
  private boards: Offcut[] = [];
  private landingCooldown = 0;
  private seed = 731;

  constructor(private ctx: Ctx, private root: THREE.Group, private wood: THREE.Material, private steel: THREE.Material) {
    this.chips.name = 'Door • splinters';
    (this.chips.material as THREE.Material).defines!.OP_WORLD = ''; // scenery: the walls' least light, not the people's
    this.dust.name = 'Door • sawdust';
    // Allocate instanceColor before shader warmup so the first hit uses the same program.
    this.chips.setColorAt(0, colour.setHex(CHIPS.wood.colors[0]!));
    this.chips.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    // Loose boards only exist after a breach. Compile their material on the
    // shared shard geometry, which already has position and normal attributes.
    for (const m of [wood, steel]) {
      const board = new THREE.Mesh(this.chips.geometry, m);
      board.visible = false;
      root.add(board);
    }
    for (const m of [this.chips, this.dust]) {
      m.count = 0;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      root.add(m);
    }
  }

  private rand(): number { return noise(++this.seed); }

  burst(at: THREE.Vector3, normal: THREE.Vector3, floor: number, force: number, blast: boolean, of: Bits = 'wood'): void {
    this.live = true;
    const bits = CHIPS[of], n = Math.round((blast ? 2.85 : 1) * bits.count * force), puffs = Math.round(bits.puffs * (blast ? 2.5 : 1));
    for (let i = 0; i < n + puffs; i++) {
      const dust = i >= n, fleck = this.particles[dust ? MAX_CHIPS + this.puff++ % MAX_DUST : this.chip++ % MAX_CHIPS]!;
      const sign = this.rand() < 0.42 ? -1 : 1, spread = blast ? 0.68 : of === 'glass' ? 0.7 * Math.min(1, force) : 0.085;
      const size = this.rand() ** 2;
      fleck.p.copy(at).addScaledVector(normal, sign * 0.064);
      fleck.p.x += (this.rand() - 0.5) * spread;
      fleck.p.y += (this.rand() - 0.5) * spread * 2;
      fleck.p.z += (this.rand() - 0.5) * spread;
      fleck.v.set(this.rand() - 0.5, this.rand() - 0.24, this.rand() - 0.5)
        .addScaledVector(normal, sign * (0.28 + this.rand() * 0.64))
        .multiplyScalar(dust ? 2.4 : (3.2 + this.rand() * 6.2) * (blast ? 1.32 : 1) * bits.speed);
      fleck.age = 0;
      fleck.life = ((dust ? 0.32 : 0.74) + this.rand() * (dust ? 0.39 : 1.25)) * (dust ? 1 : bits.life);
      fleck.floor = floor + 0.012;
      fleck.length = dust ? (0.5 + this.rand() * 0.5) * (blast ? 1.9 : 1) : of === 'glass' ? 0.009 + size * 0.016 : (0.025 + size * 0.17) * (blast ? 1.62 : 1) * bits.long;
      fleck.width = of === 'glass' ? 0.009 + this.rand() * 0.01 : (0.006 + size * 0.022) * bits.wide;
      fleck.axis.set(this.rand() - 0.5, this.rand() - 0.5, this.rand() - 0.5).normalize();
      fleck.speed = 8 + this.rand() * 27;
      fleck.q.setFromAxisAngle(fleck.axis, this.rand() * 0.88);
      fleck.tint = bits.colors[Math.floor(this.rand() * bits.colors.length)]!;
    }
  }

  fall(timber: Cells, pieces: Uint8Array, shape: (piece: Uint8Array) => THREE.BufferGeometry, pivot: THREE.Vector3, q: THREE.Quaternion,
       impulse: THREE.Vector3, impact: THREE.Vector3, blast: boolean, of: 'wood' | 'steel'): void {
    // Start a separate rigid piece at every disconnected island. Blasts also rend long strips along the grain.
    const bins = new Map<number, Uint8Array>();
    const seeds = blast ? Array.from({ length: of === 'steel' ? 1 + Math.round(timber.w * timber.h / 1.1) : Math.min(18, Math.ceil(timber.w * timber.h / 0.18)) },
      () => ({ x: this.rand() * timber.w, y: this.rand() * timber.h })) : [];
    for (let i = 0; i < pieces.length; i++) if (pieces[i]) {
      const f = timber.fibres[i]!;
      let nearest = Infinity, bin = 0;
      for (let k = 0; k < seeds.length; k++) {
        const s = seeds[k]!, r2 = ((s.x - f.x) * (of === 'steel' ? 1.2 : 3.4)) ** 2 + (s.y - f.y) ** 2;
        if (r2 < nearest) { nearest = r2; bin = k; }
      }
      if (!bins.has(bin)) bins.set(bin, new Uint8Array(pieces.length));
      bins.get(bin)![i] = 1;
    }
    let made = 0;
    for (const bin of bins.values()) {
      for (let i = 0; i < bin.length; i++) if (bin[i]) {
        const piece = timber.connected(bin, [i]);
        let count = 0;
        for (let j = 0; j < piece.length; j++) if (piece[j]) { bin[j] = 0; count++; }
        if (count < (of === 'steel' ? 1 : 3)) continue;
        const geometry = shape(piece);
        geometry.computeBoundingBox();
        const bounds = geometry.boundingBox!;
        const p = bounds.getCenter(new V()), half = bounds.getSize(new V()).multiplyScalar(0.5);
        // Centre the unuploaded vertices once. A translation leaves normals
        // unchanged, so avoid a second normal pass and a second bounds scan.
        const points = geometry.getAttribute('position').array as Float32Array;
        for (let k = 0; k < points.length; k += 3) {
          points[k] = points[k]! - p.x;
          points[k + 1] = points[k + 1]! - p.y;
          points[k + 2] = points[k + 2]! - p.z;
        }
        bounds.min.sub(p);
        bounds.max.sub(p);
        // Clear the remaining skin so a tumbling piece cannot catch inside its own newly cut hole.
        p.applyQuaternion(q).add(pivot).addScaledVector(impulse, 0.108);
        const v = new V().subVectors(p, impact).normalize().multiplyScalar(blast ? 4 : 0.85)
          .addScaledVector(impulse, (blast ? 6 : 2.4) * (0.72 + this.rand() * 0.56));
        v.y = Math.max(v.y, 0) + this.rand() * (blast ? 4 : 1.6);
        const { R, world } = this.ctx.physics;
        const speed = count > 100 ? 3.4 : 12;
        const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(q)
          .setLinvel(v.x, v.y, v.z).setCcdEnabled(true).setAngularDamping(0.7)
          .setAngvel({ x: (this.rand() - 0.5) * speed, y: (this.rand() - 0.5) * speed, z: (this.rand() - 0.5) * speed }));
        const hull = R.ColliderDesc.convexHull(points)
          ?? R.ColliderDesc.cuboid(half.x * 0.86, half.y * 0.94, 0.04);
        world.createCollider(hull
          .setDensity(of === 'steel' ? 900 : 460).setRestitution(0.23).setFriction(0.8).setCollisionGroups(groups(CG.Debris, CG.World | CG.Debris)), body);
        const mesh = new THREE.Mesh(geometry, of === 'steel' ? this.steel : this.wood);
        mesh.name = of === 'steel' ? 'Door • torn plate' : 'Door • broken timber';
        mesh.position.copy(p);
        mesh.quaternion.copy(q);
        mesh.castShadow = mesh.receiveShadow = mesh.userData.dynamicShadow = true;
        this.root.add(mesh);
        if (this.boards.length >= MAX_BOARDS) this.retire(0);
        const weight = of === 'steel' ? Math.min(1, 0.35 + count / 60) : count < 5 ? 0 : Math.min(1, Math.sqrt(count / 45));
        this.boards.push({ mesh, body, speed: v.length(), age: 0, weight, of });
        if (++made >= 18) return;
      }
    }
  }

  private retire(i: number): void {
    const board = this.boards.splice(i, 1)[0]!;
    board.mesh.removeFromParent();
    board.mesh.geometry.dispose();
    this.ctx.physics.world.removeRigidBody(board.body);
  }

  update(dt: number): void {
    this.landingCooldown -= dt;
    let landing: Offcut | undefined, loudest = 0;
    for (let i = this.boards.length - 1; i >= 0; i--) {
      const board = this.boards[i]!, { body, mesh } = board;
      board.age += dt;
      if (board.age > 12 || mesh.position.y < -15) { this.retire(i); continue; }
      body.translation(mesh.position);
      body.rotation(mesh.quaternion);
      body.linvel(axis);
      const speed = axis.length();
      const loss = board.speed - speed;
      if (board.weight && loss > 3.5 && board.age > 0.12) {
        const level = board.weight * Math.min(1, loss / 7);
        if (level > loudest) { landing = board; loudest = level; }
        // Count only the first hard contact, even if another board masks it.
        board.weight = 0;
      }
      board.speed = speed;
      if (board.age > 11) mesh.scale.setScalar(12 - board.age);
    }
    if (landing && this.landingCooldown <= 0) {
      this.ctx.audio?.play?.(landing.of === 'steel' ? 'steel_door_land' : 'door_land', { position: landing.mesh.position, volume: loudest, pitch: 1.17 - 0.34 * loudest });
      this.landingCooldown = 0.11;
    }
    if (!this.live) return;
    let nc = 0, nd = 0;
    for (let i = 0; i < this.particles.length; i++) {
      const f = this.particles[i]!;
      if (f.age >= f.life) continue;
      f.age += dt;
      const t = Math.min(1, f.age / f.life);
      f.p.addScaledVector(f.v, dt);
      if (i >= MAX_CHIPS) {
        f.v.multiplyScalar(Math.exp(-5 * dt));
        matrix.makeScale(f.length * (0.23 + t), (1 - t) ** 2, 1).setPosition(f.p);
        this.dust.setMatrixAt(nd++, matrix);
        continue;
      }
      f.v.y += GRAVITY * dt;
      f.v.multiplyScalar(Math.exp(-1.4 * dt));
      if (f.p.y < f.floor) {
        f.p.y = f.floor;
        f.v.multiplyScalar(0.48);
        f.v.y *= -0.53;
        f.speed *= 0.5;
        f.q.setFromAxisAngle(axis.set(1, 0, 0), Math.PI / 2).premultiply(spin.setFromAxisAngle(axis.set(0, 1, 0), f.tint));
      } else f.q.multiply(spin.setFromAxisAngle(f.axis, dt * f.speed));
      scale.set(f.width, f.length, f.width * 0.58).multiplyScalar(Math.min(1, (1 - t) * 4));
      this.chips.setMatrixAt(nc, matrix.compose(f.p, f.q, scale));
      this.chips.setColorAt(nc++, colour.setHex(f.tint));
    }
    this.chips.count = nc;
    this.dust.count = nd;
    this.live = nc + nd > 0;
    this.chips.instanceMatrix.needsUpdate = this.dust.instanceMatrix.needsUpdate = true;
    if (this.chips.instanceColor) this.chips.instanceColor.needsUpdate = true;
  }

  reset(): void {
    this.landingCooldown = 0;
    while (this.boards.length) this.retire(this.boards.length - 1);
    for (const f of this.particles) f.life = 0;
    this.live = false;
    this.chips.count = this.dust.count = 0;
  }

  dispose(): void {
    this.reset();
    for (const m of [this.chips, this.dust]) { m.dispose(); m.geometry.dispose(); m.material.dispose(); }
  }
}
