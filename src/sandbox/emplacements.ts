/**
 * Emplacements studio & firing test page (`/?sandbox=emplacements`).
 *
 * URL params:
 *   ?kind=mortar|aa|gl|all       which emplacement to focus (default 'mortar')
 *   ?view=front34|side|rear34|top|1p|hands|action  camera angle (default 'front34')
 *   ?hands=0|1                   force the arms on in exterior views (default: arms only in the 1p and hands views, which
 *                                use the game's own manned camera; the player never sees the arms from outside)
 *   ?range=<m>                   initial mortar range in metres (default 90)
 *
 * Exposes `window.__op2 = true` and `window.__emp` for `tools/shot.mjs` and `tools/sheet.mjs`.
 */
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import type { ExplosionSpec, VehicleRadarTarget } from '../core/gameplay';
import { ModelMaterials } from '../progression/modelkit';
import { Emplacement, Emplacements } from '../vehicles/emplacement';
import { EmplacementArms } from '../vehicles/emplacements/arms';
import {
  AA_SHELL_SPEED,
  EmplacementOrdnance,
  GL_BELT_SIZE,
  MORTAR_DROP_DELAY,
  MortarLandingRing,
  solveLeadPoint,
} from '../vehicles/emplacements/ballistics';
import { getEmplacementKit } from '../vehicles/emplacements/kit';
import { MOUNT_VIEW, type ExtendedEmplacementKind } from '../vehicles/emplacements/controller';
import type { SeatRig } from '../vehicles/seat';

interface Puff {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  active: boolean;
}

interface Tracer {
  line: THREE.Line;
  pos: Float32Array;
  age: number;
  maxAge: number;
  active: boolean;
}

interface Flash {
  mesh: THREE.Group;
  mats: THREE.MeshBasicMaterial[];
  age: number;
  maxAge: number;
  active: boolean;
}

/** Lightweight pooled studio VFX so muzzle flashes, tracers, smoke puffs, and blasts render vividly in headless proofs. */
class StudioVfx {
  private readonly puffs: Puff[] = [];
  private readonly tracers: Tracer[] = [];
  private readonly flashes: Flash[] = [];
  private readonly flashLight: THREE.PointLight;
  private lightAge = 9;
  private lightPeak = 0;

  constructor(scene: THREE.Scene) {
    const sphereGeo = new THREE.IcosahedronGeometry(0.5, 1);
    for (let i = 0; i < 64; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xd0d8e0,
        roughness: 0.92,
        metalness: 0,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(sphereGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.puffs.push({ mesh, vel: new THREE.Vector3(), age: 0, maxAge: 1, startScale: 0.3, endScale: 2, active: false });
    }

    // Shaped muzzle flash: an open cone of flame widening away from the muzzle, four star petals round it and a hot core.
    const coneGeo = new THREE.ConeGeometry(0.13, 0.62, 12, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 0.31);
    const petalGeo = new THREE.PlaneGeometry(0.06, 0.3).translate(0, 0.19, 0.02);
    const coreGeo = new THREE.SphereGeometry(0.07, 10, 8).scale(1, 1, 1.6);
    const flameMat = (c: number) =>
      new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    this.flashLight = new THREE.PointLight(0xff9a48, 0, 28, 1.6);
    scene.add(this.flashLight);
    for (let i = 0; i < 16; i++) {
      const g = new THREE.Group();
      const cone = flameMat(0xff9c3c);
      const petal = flameMat(0xffc46a);
      const core = flameMat(0xfff0c8);
      g.add(new THREE.Mesh(coneGeo, cone));
      for (let k = 0; k < 4; k++) {
        const pm = new THREE.Mesh(petalGeo, petal);
        pm.rotation.z = (k / 4) * Math.PI * 2 + Math.PI / 4;
        g.add(pm);
      }
      g.add(new THREE.Mesh(coreGeo, core));
      g.visible = false;
      scene.add(g);
      this.flashes.push({ mesh: g, mats: [cone, petal, core], age: 0, maxAge: 0.08, active: false });
    }

    for (let i = 0; i < 32; i++) {
      const pos = new Float32Array(6);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const mat = new THREE.LineBasicMaterial({ color: 0xffd86b, transparent: true, opacity: 0.95 });
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      line.frustumCulled = false;
      scene.add(line);
      this.tracers.push({ line, pos, age: 0, maxAge: 0.14, active: false });
    }
  }

  smoke(at: THREE.Vector3, color: number, scale = 1, life = 1.0): void {
    for (const p of this.puffs) {
      if (p.active) continue;
      p.active = true;
      p.age = 0;
      p.maxAge = life;
      p.startScale = scale * 0.45;
      p.endScale = scale * 1.65;
      p.vel.set((Math.random() - 0.5) * 0.9, 1.4 + Math.random() * 1.1, (Math.random() - 0.5) * 0.9);
      p.mesh.position.copy(at);
      p.mesh.scale.setScalar(p.startScale);
      const m = p.mesh.material as THREE.MeshStandardMaterial;
      m.color.setHex(color);
      m.emissive.setHex(0x000000);
      m.opacity = 0.72;
      p.mesh.visible = true;
      return;
    }
  }

  muzzleFlash(at: THREE.Vector3, dir: THREE.Vector3): void {
    for (const f of this.flashes) {
      if (f.active) continue;
      f.active = true;
      f.age = 0;
      f.maxAge = 0.09;
      f.mesh.position.copy(at);
      f.mesh.scale.setScalar(0.9 + Math.random() * 0.35);
      f.mesh.lookAt(at.x + dir.x, at.y + dir.y, at.z + dir.z);
      f.mesh.rotateZ(Math.random() * Math.PI);
      for (const m of f.mats) m.opacity = 0.95;
      f.mesh.visible = true;
      break;
    }
    this.flash(at, 18, 0.09);
    this.smoke(at, 0xd8e0e8, 0.65, 0.55);
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3): void {
    for (const t of this.tracers) {
      if (t.active) continue;
      t.active = true;
      t.age = 0;
      t.maxAge = 0.16;
      t.pos[0] = from.x; t.pos[1] = from.y; t.pos[2] = from.z;
      t.pos[3] = to.x;   t.pos[4] = to.y;   t.pos[5] = to.z;
      t.line.geometry.attributes.position!.needsUpdate = true;
      (t.line.material as THREE.LineBasicMaterial).opacity = 0.95;
      t.line.visible = true;
      return;
    }
  }

  /** Warm light burst at a muzzle or a blast. */
  private flash(at: THREE.Vector3, peak: number, life: number): void {
    this.flashLight.position.copy(at);
    this.flashLight.position.y += 0.6;
    this.lightPeak = peak;
    this.lightAge = 0;
    this.lightLife = life;
  }
  private lightLife = 0.1;

  explosion(at: THREE.Vector3, radius: number): void {
    this.flash(at, 260 * Math.min(2, radius / 4), 0.4);
    // Ground-hugging burst of hot fire balls round the centre, ahead of the core and the dust.
    for (let n = 0; n < 5; n++) {
      for (const p of this.puffs) {
        if (p.active) continue;
        p.active = true;
        p.age = 0;
        p.maxAge = 0.55 + Math.random() * 0.3;
        p.startScale = radius * 0.22;
        p.endScale = radius * (0.55 + Math.random() * 0.25);
        const a = Math.random() * Math.PI * 2;
        p.vel.set(Math.cos(a) * radius * 1.6, 1.2 + Math.random() * 2.4, Math.sin(a) * radius * 1.6);
        p.mesh.position.copy(at);
        p.mesh.position.y += 0.3;
        p.mesh.scale.setScalar(p.startScale);
        const m = p.mesh.material as THREE.MeshStandardMaterial;
        m.color.setHex(0xffb24a);
        m.emissive.setHex(0xff7a1e);
        m.emissiveIntensity = 3.2;
        m.opacity = 0.95;
        p.mesh.visible = true;
        break;
      }
    }
    // Bright fireball core + dark flak/dirt cloud.
    for (let k = 0; k < 2; k++) {
      for (const p of this.puffs) {
        if (p.active) continue;
        p.active = true;
        p.age = 0;
        p.maxAge = k === 0 ? 0.9 : 1.8;
        p.startScale = radius * (k === 0 ? 0.35 : 0.45);
        p.endScale = radius * (k === 0 ? 1.15 : 1.45);
        p.vel.set(0, k === 0 ? 1.6 : 2.6, 0);
        p.mesh.position.copy(at);
        p.mesh.position.y += k * 0.4;
        p.mesh.scale.setScalar(p.startScale);
        const m = p.mesh.material as THREE.MeshStandardMaterial;
        if (k === 0) {
          m.color.setHex(0xffa040);
          m.emissive.setHex(0xff6a14);
          m.emissiveIntensity = 3.0;
          m.opacity = 0.95;
        } else {
          // Brown-grey dirt and smoke column.
          m.color.setHex(0x3e3730);
          m.emissive.setHex(0x000000);
          m.emissiveIntensity = 0;
          m.opacity = 0.78;
        }
        p.mesh.visible = true;
        break;
      }
    }
  }

  update(dt: number): void {
    for (const p of this.puffs) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const u = p.age / p.maxAge;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.scale.setScalar(p.startScale + (p.endScale - p.startScale) * u);
      (p.mesh.material as THREE.MeshStandardMaterial).opacity = (1 - u) * 0.85;
    }
    for (const f of this.flashes) {
      if (!f.active) continue;
      f.age += dt;
      if (f.age >= f.maxAge) {
        f.active = false;
        f.mesh.visible = false;
        continue;
      }
      const u = f.age / f.maxAge;
      for (const m of f.mats) m.opacity = (1 - u) * 0.95;
      f.mesh.scale.multiplyScalar(1 + dt * 4);
    }
    this.lightAge += dt;
    this.flashLight.intensity = this.lightAge < this.lightLife ? this.lightPeak * (1 - this.lightAge / this.lightLife) : 0;
    for (const t of this.tracers) {
      if (!t.active) continue;
      t.age += dt;
      if (t.age >= t.maxAge) {
        t.active = false;
        t.line.visible = false;
        continue;
      }
      (t.line.material as THREE.LineBasicMaterial).opacity = 1 - t.age / t.maxAge;
    }
  }
  clear(): void {
    for (const p of this.puffs) { p.active = false; p.mesh.visible = false; }
    for (const f of this.flashes) { f.active = false; f.mesh.visible = false; }
    this.lightAge = 9;
    this.flashLight.intensity = 0;
    for (const t of this.tracers) { t.active = false; t.line.visible = false; }
  }
}

function buildTargetChopper(scene: THREE.Scene): THREE.Group {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(
    new THREE.BoxGeometry(2.2, 1.8, 7.6),
    new THREE.MeshStandardMaterial({ color: 0x3b444d, roughness: 0.55, metalness: 0.4 }),
  );
  const tail = new THREE.Mesh(
    new THREE.BoxGeometry(0.65, 0.75, 5.2),
    new THREE.MeshStandardMaterial({ color: 0x323a42, roughness: 0.58, metalness: 0.35 }),
  );
  tail.position.set(0, 0.35, 5.8);
  const rotor = new THREE.Mesh(
    new THREE.BoxGeometry(10.5, 0.08, 0.36),
    new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.4, metalness: 0.6 }),
  );
  rotor.position.set(0, 1.35, 0);
  rotor.name = 'rotor';
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xff5a36 }),
  );
  beacon.position.set(0, -1.0, 0);
  g.add(hull, tail, rotor, beacon);
  g.visible = false;
  scene.add(g);
  return g;
}

function makeFloorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#333b44';
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = 'rgba(130, 165, 195, 0.22)';
  g.lineWidth = 2;
  for (let i = 0; i <= 512; i += 64) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(512, i); g.stroke();
  }
  g.strokeStyle = 'rgba(180, 215, 240, 0.36)';
  g.lineWidth = 3;
  g.strokeRect(1.5, 1.5, 509, 509);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(90, 90);
  tex.anisotropy = 8;
  return tex;
}

export default async function run(params: URLSearchParams): Promise<void> {
  document.body.style.margin = '0';
  document.body.style.overflow = 'hidden';
  document.body.style.background = '#171e27';

  const canvas = (document.getElementById('game') as HTMLCanvasElement | null) ?? (() => {
    const c = document.createElement('canvas');
    c.style.cssText = 'position:fixed;inset:0;display:block;width:100%;height:100%;';
    document.body.appendChild(c);
    return c;
  })();

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  const applyCanvasSize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setDrawingBufferSize(Math.round(window.innerWidth * dpr), Math.round(window.innerHeight * dpr), 1);
  };
  applyCanvasSize();
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x233040);
  // Cold sky dome: pale at the horizon, deep blue overhead, so the manned views read as open sky, not a flat backdrop.
  {
    const skyGeo = new THREE.SphereGeometry(600, 32, 16);
    const pos = skyGeo.getAttribute('position');
    const col = new Float32Array(pos.count * 3);
    const lo = new THREE.Color(0x9fb8cf);
    const hi = new THREE.Color(0x2c4766);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const t = THREE.MathUtils.clamp(pos.getY(i) / 600, 0, 1);
      c.copy(lo).lerp(hi, Math.pow(t, 0.55));
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    skyGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    sky.renderOrder = -1;
    scene.add(sky);
  }
  scene.fog = new THREE.Fog(0x9fb8cf, 140, 460);

  // Studio PMREM lighting matching OP2's cold-blue proving ground palette.
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x526478);
  const addPanel = (c: number, i: number, x: number, y: number, z: number, w: number, h: number) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide }),
    );
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  addPanel(0xd4e8ff, 7, 0, 12, 4, 18, 6);
  addPanel(0x6ad8ff, 8, -11, 3, -6, 3, 12);
  addPanel(0xa2c4ff, 6, 11, 4, 6, 5, 10);
  addPanel(0xf0f6ff, 11, 4, 8, -10, 10, 2);
  addPanel(0x222a33, 1, 0, -10, 0, 40, 40);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(env, 0.02).texture;

  const key = new THREE.DirectionalLight(0xeef4ff, 3.0);
  key.position.set(6, 11, 7);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 45;
  key.shadow.camera.left = -12;
  key.shadow.camera.right = 12;
  key.shadow.camera.top = 12;
  key.shadow.camera.bottom = -12;
  scene.add(key);

  const rim = new THREE.DirectionalLight(0x8ec8ff, 1.5);
  rim.position.set(-7, 5, -8);
  scene.add(rim);
  scene.add(new THREE.HemisphereLight(0xb8d4f0, 0x262e36, 0.85));

  // Proving-ground concrete pad + subtle range markers down -Z.
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(460, 460),
    new THREE.MeshStandardMaterial({ map: makeFloorTexture(), roughness: 0.86, metalness: 0.06 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  for (const dist of [50, 100, 150, 200, 300]) {
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(42, 0.35),
      new THREE.MeshBasicMaterial({ color: 0x38e8ff, transparent: true, opacity: 0.35 }),
    );
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(0, 0.02, -dist);
    scene.add(strip);
  }

  // Near plane as the game camera (0.1), so anything that would clip into the manned view clips here too.
  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 800);
  const vfx = new StudioVfx(scene);
  const targetChopper = buildTargetChopper(scene);
  const aircraftTargets: VehicleRadarTarget[] = [];
  const explosionLog: { at: [number, number, number]; radius: number; source: string; time: number }[] = [];

  // Minimal HUD overlay for 1P & action shots (range / ammo / heat / lead pip).
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;pointer-events:none;font:600 14px/1.3 ui-monospace,Menlo,monospace;color:#dff6ff;text-shadow:0 1px 4px #000;';
  const hudTitle = document.createElement('div');
  hudTitle.style.cssText = 'position:absolute;top:24px;left:50%;transform:translateX(-50%);padding:6px 14px;background:rgba(8,14,22,0.72);border:1px solid rgba(110,220,255,0.45);letter-spacing:0.12em;';
  const hudStatus = document.createElement('div');
  hudStatus.style.cssText = 'position:absolute;bottom:28px;left:50%;transform:translateX(-50%);padding:6px 16px;background:rgba(8,14,22,0.72);border:1px solid rgba(110,220,255,0.45);font-size:16px;letter-spacing:0.1em;';
  const leadPipEl = document.createElement('div');
  leadPipEl.style.cssText = 'display:none;position:absolute;width:30px;height:30px;margin:-15px 0 0 -15px;border:2px solid #6ef29e;border-radius:50%;box-shadow:0 0 10px rgba(110,242,158,0.8);';
  // The aim point of the manned views (the game draws its own reticle there).
  const aimEl = document.createElement('div');
  aimEl.style.cssText = 'display:none;position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:#dff6ff;box-shadow:0 0 0 1px rgba(0,0,0,0.6);';
  overlay.append(hudTitle, hudStatus, leadPipEl, aimEl);
  document.body.appendChild(overlay);

  let elapsed = 0;
  let nextHandle = 1;
  const ctx = {
    time: { get elapsed() { return elapsed; }, dt: 0.016, paused: false },
    render: {
      scene,
      camera,
      materials: { patch: <T extends THREE.Material>(m: T): T => m },
      lights: { flash: () => {} },
    },
    physics: {
      addStaticBox: () => ({
        handle: nextHandle++,
        setTranslation: () => {},
        setRotation: () => {},
        setHalfExtents: () => {},
      }),
      raycast: (origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) => {
        if (dir.y < -1e-4) {
          const t = -origin.y / dir.y;
          if (t >= 0 && t <= maxDist) {
            return { distance: t, point: new THREE.Vector3(origin.x + dir.x * t, 0, origin.z + dir.z * t), normal: new THREE.Vector3(0, 1, 0) };
          }
        }
        return null;
      },
      raycastInto: (origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, _mask: number, out: { distance: number; point: THREE.Vector3; normal: THREE.Vector3 }) => {
        if (dir.y < -1e-4) {
          const t = -origin.y / dir.y;
          if (t >= 0 && t <= maxDist) {
            out.distance = t;
            out.point.set(origin.x + dir.x * t, 0, origin.z + dir.z * t);
            out.normal.set(0, 1, 0);
            return true;
          }
        }
        return false;
      },
      world: {},
    },
    world: { nav: { groundHeight: () => 0, nearest: () => false } },
    player: {
      position: new THREE.Vector3(0, 0, 2),
      eye: new THREE.Vector3(0, 1.6, 2),
      velocity: new THREE.Vector3(),
      sensitivity: 0.002,
      lookScale: 1,
      invertY: false,
      alive: true,
      parked: false,
      park: () => {},
      unpark: () => {},
      teleport: () => {},
    },
    input: {
      frameLook: { x: 0, y: 0 },
      pressed: () => false,
      isDown: () => false,
      labelFor: () => 'E',
    },
    audio: { play: () => {}, startLoop: () => ({ alive: false, setVolume: () => {}, setPitch: () => {}, setPosition: () => {}, stop: () => {} }) },
    fx: {
      explosion: (at: THREE.Vector3, opts?: { radius?: number }) => vfx.explosion(at, opts?.radius ?? 3),
      chips: () => {},
      embers: () => {},
      sparks: () => {},
      smoke: (at: THREE.Vector3, color = 0xc8d0d8, scale = 1, life = 1) => vfx.smoke(at, color, scale, life),
      muzzleFlash: (at: THREE.Vector3, dir: THREE.Vector3) => vfx.muzzleFlash(at, dir),
      tracer: (from: THREE.Vector3, to: THREE.Vector3) => vfx.tracer(from, to),
      shellCasing: () => {},
    },
    hud: { hitMarker: () => {}, feed: () => {}, follow: () => () => {}, seat: () => {} },
    camera: { addTrauma: () => {}, kick: () => {}, setSeat: () => {}, clearSeat: () => {}, syncSeat: () => {}, setZoom: () => {} },
    events: { on: () => () => {}, emit: () => {} },
    enemies: {
      alive: [],
      vehicles: {
        addExtra: () => {},
        removeExtra: () => {},
        listTargets: (out: VehicleRadarTarget[]) => {
          out.length = 0;
          for (const a of aircraftTargets) out.push(a);
          return out;
        },
      },
      applyDamage: () => {},
    },
    combat: {
      fireRay: () => {},
      explode: (at: THREE.Vector3, spec: ExplosionSpec) => {
        vfx.explosion(at, spec.radius);
        explosionLog.push({ at: [at.x, at.y, at.z], radius: spec.radius, source: spec.source, time: elapsed });
      },
    },
  } as unknown as Ctx;

  const rig = {
    occupied: false,
    seat: null,
    hud: { open: () => {} },
    shell: { show: () => {}, hide: () => {}, update: () => {} },
    holdGrade: () => {},
    releaseGrade: () => {},
  } as unknown as SeatRig;

  const materials = new ModelMaterials(ctx);
  const emplacements = new Emplacements(ctx, materials, rig, () => {});
  const kit = getEmplacementKit(ctx);
  // Pre-build landing ring & arms via placing all three mounts at studio positions or centered.
  const mounts: Record<ExtendedEmplacementKind, Emplacement> = {
    mortar: emplacements.place({ kind: 'mortar', pos: new THREE.Vector3(0, 0, 0), yaw: 0 }),
    aa: emplacements.place({ kind: 'aa', pos: new THREE.Vector3(0, 0, 0), yaw: 0 }),
    gl: emplacements.place({ kind: 'gl', pos: new THREE.Vector3(0, 0, 0), yaw: 0 }),
  };
  void kit;
  void EmplacementArms;
  void EmplacementOrdnance;
  void MortarLandingRing;

  // Enable shadow casting on all emplacement meshes.
  for (const k of ['mortar', 'aa', 'gl'] as const) {
    mounts[k].controller!.rig.root.traverse(o => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
  }

  let activeKind: ExtendedEmplacementKind | 'all' = (params.get('kind') as ExtendedEmplacementKind | 'all') || 'mortar';
  let activeView = params.get('view') || 'front34';
  let forceHands = params.get('hands') === '1';
  let activeAction: 'none' | 'mortar_arc' | 'aa_burst' | 'gl_reload' = 'none';
  let actionTime = 0;
  let mortarTrackOrigin = new THREE.Vector3();
  let mortarTrackVel = new THREE.Vector3();
  let mortarTrackTof = 5.0;
  let mortarLaunchedAt = -1;
  let allFiringPerf = false;

  const initRange = Number(params.get('range') || 85);
  mounts.mortar.controller!.setMortarRange(initRange, 0);

  function setKind(kind: ExtendedEmplacementKind | 'all'): void {
    activeKind = kind;
    if (kind === 'all') {
      mounts.mortar.controller!.rig.root.position.set(-4.0, 0, 0);
      mounts.aa.controller!.rig.root.position.set(0, 0, 0);
      mounts.gl.controller!.rig.root.position.set(4.0, 0, 0);
      for (const k of ['mortar', 'aa', 'gl'] as const) {
        mounts[k].controller!.rig.root.visible = true;
        mounts[k].controller!.inspectHands = false;
      }
    } else {
      for (const k of ['mortar', 'aa', 'gl'] as const) {
        const c = mounts[k].controller!;
        c.rig.root.position.set(0, 0, 0);
        c.rig.root.visible = k === kind;
        c.inspectHands = false;
      }
    }
    applyView(activeView);
  }

  /** The pitch the studio holds each mount at when it is not firing (see `step`). */
  function restPitch(k: ExtendedEmplacementKind): number {
    return k === 'mortar' ? mounts.mortar.controller!.mortarPitchForRange() : k === 'aa' ? 0.22 : 0.04;
  }

  const _eyeV = new THREE.Vector3();
  const _lookV = new THREE.Vector3();
  const _handV = new THREE.Vector3();
  /** The game's own manned camera (`GunnerSeat.placeEye`), or from the same eye a look down at the hands. */
  function mannedCamera(k: ExtendedEmplacementKind, hands: boolean): void {
    const ctrl = mounts[k].controller!;
    const pitch = restPitch(k);
    ctrl.eyeFor(0, pitch, _eyeV);
    camera.position.copy(_eyeV);
    if (hands) {
      ctrl.rig.root.updateMatrixWorld(true);
      ctrl.rig.sockets.handL!.getWorldPosition(_lookV);
      ctrl.rig.sockets.handR!.getWorldPosition(_handV);
      _lookV.add(_handV).multiplyScalar(0.5);
      // Aim a little above the wrists so the grips and fingers sit in the middle of the frame.
      _lookV.y += 0.05;
      camera.fov = 40;
      camera.lookAt(_lookV);
    } else {
      camera.fov = MOUNT_VIEW[k].fov;
      _lookV.set(0, Math.sin(pitch), -Math.cos(pitch)).add(_eyeV);
      camera.lookAt(_lookV);
    }
  }

  function applyView(view: string): void {
    activeView = view;
    const k: ExtendedEmplacementKind = activeKind === 'all' ? 'aa' : activeKind;
    const showHands = forceHands || view === '1p' || view === 'hands';
    if (!showHands) {
      mounts[k].controller!.hideHands();
    }
    for (const m of ['mortar', 'aa', 'gl'] as const) {
      mounts[m].controller!.inspectHands = showHands && m === k;
    }

    hudTitle.style.display = view === '1p' || view === 'action' ? 'block' : 'none';
    hudStatus.style.display = view === '1p' || view === 'action' ? 'block' : 'none';
    leadPipEl.style.display = 'none';
    aimEl.style.display = view === '1p' ? 'block' : 'none';

    if (activeKind === 'all') {
      camera.fov = 48;
      camera.updateProjectionMatrix();
      camera.position.set(0, 3.6, 8.2);
      camera.lookAt(0, 1.0, -0.5);
      return;
    }

    // Per-kind framing tuned so every silhouette fills the frame cleanly at 1440x900!
    if (k === 'mortar') {
      if (view === 'front34') {
        camera.fov = 42; camera.position.set(1.65, 1.25, -1.75); camera.lookAt(0, 0.56, -0.15);
      } else if (view === 'side') {
        camera.fov = 40; camera.position.set(2.2, 0.92, -0.18); camera.lookAt(0, 0.58, -0.18);
      } else if (view === 'rear34') {
        camera.fov = 42; camera.position.set(-1.55, 1.28, 1.75); camera.lookAt(0, 0.58, -0.15);
      } else if (view === 'top') {
        camera.fov = 42; camera.position.set(0.05, 2.55, 0.45); camera.lookAt(0, 0.35, -0.2);
      } else if (view === '1p' || view === 'hands') {
        mannedCamera(k, view === 'hands');
      } else if (view === 'action') {
        camera.fov = 52; camera.position.set(1.85, 1.65, 2.25); camera.lookAt(0, 0.95, -0.8);
      }
    } else if (k === 'aa') {
      if (view === 'front34') {
        camera.fov = 44; camera.position.set(2.4, 1.85, -2.5); camera.lookAt(0, 1.02, -0.22);
      } else if (view === 'side') {
        camera.fov = 42; camera.position.set(3.25, 1.25, -0.15); camera.lookAt(0, 1.02, -0.15);
      } else if (view === 'rear34') {
        camera.fov = 44; camera.position.set(-2.35, 1.85, 2.55); camera.lookAt(0, 1.0, -0.1);
      } else if (view === 'top') {
        camera.fov = 48; camera.position.set(0.05, 4.75, 0.65); camera.lookAt(0, 0.65, -0.55);
      } else if (view === '1p' || view === 'hands') {
        mannedCamera(k, view === 'hands');
      } else if (view === 'action') {
        camera.fov = 56; camera.position.set(3.4, 1.5, 3.6); camera.lookAt(-0.5, 2.9, -6);
      }
    } else {
      // GL mount
      if (view === 'front34') {
        camera.fov = 42; camera.position.set(1.75, 1.25, -1.85); camera.lookAt(0, 0.78, -0.15);
      } else if (view === 'side') {
        camera.fov = 40; camera.position.set(2.25, 0.98, -0.05); camera.lookAt(0, 0.78, -0.05);
      } else if (view === 'rear34') {
        camera.fov = 42; camera.position.set(-1.68, 1.25, 1.85); camera.lookAt(0, 0.82, 0.0);
      } else if (view === 'top') {
        camera.fov = 44; camera.position.set(0.05, 2.95, 0.55); camera.lookAt(0, 0.65, -0.15);
      } else if (view === '1p' || view === 'hands') {
        mannedCamera(k, view === 'hands');
      } else if (view === 'action') {
        camera.fov = 44; camera.position.set(-1.45, 1.38, 1.35); camera.lookAt(-0.1, 0.96, 0.02);
      }
    }
    camera.updateProjectionMatrix();
  }

  function trigger(action: 'mortar_arc' | 'aa_burst' | 'gl_reload'): void {
    activeAction = action;
    actionTime = 0;
    mortarLaunchedAt = -1;
    explosionLog.length = 0;
    aircraftTargets.length = 0;
    targetChopper.visible = false;

    if (action === 'mortar_arc') {
      setKind('mortar');
      const ctrl = mounts.mortar.controller!;
      ctrl.reset(0);
      ctrl.setMortarRange(65, 0);
      ctrl.inspectRing = true;
      applyView('action');
      hudTitle.textContent = '81MM MORTAR // BALLISTIC ARC & LANDING RING';
    } else if (action === 'aa_burst') {
      setKind('aa');
      const ctrl = mounts.aa.controller!;
      ctrl.reset(0);
      mounts.aa.heat.value = 0;
      mounts.aa.heat.overheated = false;
      targetChopper.visible = true;
      targetChopper.position.set(-22, 18, -58);
      aircraftTargets.push({
        id: 1,
        kind: 'chopper',
        label: 'CHOPPER',
        position: targetChopper.position,
        velocity: new THREE.Vector3(16, 0, 0),
        airborne: true,
      });
      applyView('action');
      hudTitle.textContent = 'TWIN 30MM AA // 6 RPS ALTERNATING + PROXIMITY FLAK';
    } else if (action === 'gl_reload') {
      setKind('gl');
      const ctrl = mounts.gl.controller!;
      ctrl.reset(0);
      // Set belt to 4 rounds so we see rapid 5 rps burst AND the full 4.0 s ammo can swap!
      ctrl.glAmmo = 4;
      applyView('action');
      hudTitle.textContent = '40MM AUTO GL // 5 RPS BURST + 4 S CAN SWAP RELOAD';
    }
  }

  function step(dt: number): void {
    elapsed += dt;
    if (allFiringPerf) {
      mounts.mortar.controller!.update(dt, 0, mounts.mortar.controller!.mortarPitchForRange(), true, null, null, mounts.mortar.heat);
      mounts.aa.controller!.update(dt, 0, 0.35, true, null, null, mounts.aa.heat);
      mounts.gl.controller!.update(dt, 0, 0.08, true, null, null, mounts.gl.heat);
      emplacements.ordnance?.update(dt);
      // Clear studio-only dummy VFX during emplacement perf benchmark so only real emplacement + ordnance calls are measured.
      vfx.clear();
      return;
    }

    if (activeAction === 'mortar_arc') {
      actionTime += dt;
      const ctrl = mounts.mortar.controller!;
      const fireNow = actionTime < 0.12;
      ctrl.update(dt, 0, ctrl.mortarPitchForRange(), fireNow, null, null, mounts.mortar.heat);
      if (mortarLaunchedAt < 0 && actionTime >= MORTAR_DROP_DELAY) {
        mortarLaunchedAt = actionTime;
        ctrl.rig.sockets.muzzle!.getWorldPosition(mortarTrackOrigin);
        mortarTrackTof = ctrl.mortarTofS;
        // Reconstruct velocity from solveMortarLaunch via landing target
        mortarTrackVel.set(
          (ctrl.mortarTarget.x - mortarTrackOrigin.x) / mortarTrackTof,
          (ctrl.mortarTarget.y - mortarTrackOrigin.y + 0.5 * 15 * mortarTrackTof * mortarTrackTof) / mortarTrackTof,
          (ctrl.mortarTarget.z - mortarTrackOrigin.z) / mortarTrackTof,
        );
      }
      // Show glowing landing ring throughout!
      const muzzlePos = new THREE.Vector3();
      ctrl.rig.sockets.muzzle!.getWorldPosition(muzzlePos);
      if (mortarLaunchedAt >= 0) {
        const flightAge = actionTime - mortarLaunchedAt;
        // Two fixed shots, one cut and no pan: the drop and launch from behind the mortar, then from beside the landing
        // ring for the descent and the blast.
        if (flightAge > 0.9) {
          const tx = ctrl.mortarTarget.x;
          const tz = ctrl.mortarTarget.z;
          camera.fov = 55;
          camera.position.set(tx + 17, 4.5, tz + 14);
          camera.lookAt(tx, 7, tz);
          camera.updateProjectionMatrix();
        }
        hudStatus.textContent = flightAge < mortarTrackTof
          ? `RANGE ${Math.round(ctrl.mortarRangeM)} M // FLIGHT ${flightAge.toFixed(1)} / ${mortarTrackTof.toFixed(1)} S`
          : `IMPACT // 8 M BLAST ON LANDING RING`;
      } else {
        hudStatus.textContent = `RANGE ${Math.round(ctrl.mortarRangeM)} M // DROPPING SHELL`;
      }
    } else if (activeAction === 'aa_burst') {
      actionTime += dt;
      const ctrl = mounts.aa.controller!;
      // Move target chopper across sky at 16 m/s.
      targetChopper.position.set(-22 + actionTime * 16, 18, -58);
      const rotor = targetChopper.getObjectByName('rotor');
      if (rotor) rotor.rotation.y += dt * 22;
      const lead = new THREE.Vector3();
      solveLeadPoint(new THREE.Vector3(0, 1.32, 0), targetChopper.position, aircraftTargets[0]!.velocity, AA_SHELL_SPEED, lead);
      const toLead = lead.clone().sub(new THREE.Vector3(0, 1.32, 0));
      const yaw = Math.atan2(-toLead.x, -toLead.z);
      const pitch = Math.atan2(toLead.y, Math.hypot(toLead.x, toLead.z));
      ctrl.update(dt, yaw, pitch, true, lead, null, mounts.aa.heat);

      // Project green lead marker onto studio overlay.
      const proj = lead.clone().project(camera);
      if (proj.z <= 1) {
        leadPipEl.style.display = 'block';
        leadPipEl.style.left = `${(proj.x * 0.5 + 0.5) * window.innerWidth}px`;
        leadPipEl.style.top = `${(0.5 - proj.y * 0.5) * window.innerHeight}px`;
      }
      hudStatus.textContent = `HEAT ${Math.round(mounts.aa.heat.value * 100)}% // ${mounts.aa.heat.overheated ? 'OVERHEAT COOLING' : 'FIRING 6 RPS'}`;
    } else if (activeAction === 'gl_reload') {
      actionTime += dt;
      const ctrl = mounts.gl.controller!;
      const firing = ctrl.glAmmo > 0 && !ctrl.glReloading;
      ctrl.update(dt, 0, 0.08, firing, null, null, mounts.gl.heat);
      hudStatus.textContent = ctrl.glReloading
        ? `RELOADING CAN SWAP // ${(ctrl.glReloadTime).toFixed(1)} / 4.0 S`
        : `BELT ${ctrl.glAmmo} / ${GL_BELT_SIZE} // 5 RPS`;
    } else if (activeKind !== 'all') {
      const ctrl = mounts[activeKind].controller!;
      const pitch = activeKind === 'mortar' ? ctrl.mortarPitchForRange() : activeKind === 'aa' ? 0.22 : 0.04;
      ctrl.update(dt, 0, pitch, false, null, null, mounts[activeKind].heat);
      if (activeView === '1p') {
        hudTitle.textContent = ctrl.meta.label;
        hudStatus.textContent = activeKind === 'mortar'
          ? `RANGE ${Math.round(ctrl.mortarRangeM)} M // TOF ${ctrl.mortarTofS.toFixed(1)} S`
          : activeKind === 'aa'
            ? `TWIN 30MM // 6 RPS // HEAT 0%`
            : `40MM BELT ${ctrl.glAmmo} / ${GL_BELT_SIZE}`;
      }
    }

    emplacements.ordnance?.update(dt);
    vfx.update(dt);
  }

  function resetAll(): void {
    activeAction = 'none';
    allFiringPerf = false;
    emplacements.ordnance?.clear();
    vfx.clear();
    for (const k of ['mortar', 'aa', 'gl'] as const) {
      mounts[k].controller!.reset(0);
      mounts[k].heat.value = 0;
      mounts[k].heat.overheated = false;
    }
    mounts.mortar.controller!.setMortarRange(initRange, 0);
    mounts.mortar.controller!.inspectRing = false;
    mounts.mortar.controller!.onLeave(null);
    mounts.mortar.controller!.hideHands();
  }

  function renderNow(): void {
    step(0.016);
    renderer.render(scene, camera);
    renderer.getContext().finish();
    // Draw the same frame again: a still taken straight after one frame has, rarely, missed its last draws (an arm).
    renderer.render(scene, camera);
    renderer.getContext().finish();
  }

  function measurePerf(): {
    baselineMs: number;
    baselineCalls: number;
    all3Ms: number;
    all3Calls: number;
    deltaMs: number;
    deltaCalls: number;
    shadowedDeltaCalls: number;
  } {
    const prevKind = activeKind;
    const prevAction = activeAction;
    const prevShadow = renderer.shadowMap.enabled;
    activeAction = 'none';

    // Match in-game emplacement rendering (emplacements do not cast directional shadows in main Renderer).
    renderer.shadowMap.enabled = false;
    emplacements.ordnance?.clear();
    vfx.clear();

    // 1. Baseline: hide all 3 emplacements, render 40 frames.
    for (const k of ['mortar', 'aa', 'gl'] as const) mounts[k].controller!.rig.root.visible = false;
    mounts.mortar.controller!.hideHands();
    allFiringPerf = false;
    for (let i = 0; i < 8; i++) renderer.render(scene, camera);
    const t0 = performance.now();
    for (let i = 0; i < 40; i++) renderer.render(scene, camera);
    const baselineMs = (performance.now() - t0) / 40;
    const baselineCalls = renderer.info.render.calls;

    // 2. All 3 placed side-by-side & actively firing.
    setKind('all');
    allFiringPerf = true;
    for (let i = 0; i < 12; i++) {
      step(0.016);
      renderer.render(scene, camera);
    }
    const t1 = performance.now();
    for (let i = 0; i < 40; i++) {
      step(0.016);
      renderer.render(scene, camera);
    }
    const all3Ms = (performance.now() - t1) / 40;
    const all3Calls = renderer.info.render.calls;

    // Also report shadowed call count for transparency.
    renderer.shadowMap.enabled = prevShadow;
    renderer.render(scene, camera);
    const shadowedAll3 = renderer.info.render.calls;

    allFiringPerf = false;
    activeAction = prevAction;
    resetAll();
    setKind(prevKind);
    return {
      baselineMs: Number(baselineMs.toFixed(3)),
      baselineCalls,
      all3Ms: Number(all3Ms.toFixed(3)),
      all3Calls,
      deltaMs: Number((all3Ms - baselineMs).toFixed(3)),
      deltaCalls: all3Calls - baselineCalls,
      shadowedDeltaCalls: shadowedAll3 - baselineCalls,
    };
  }

  function bounds(): Record<ExtendedEmplacementKind, { size: [number, number, number]; minY: number; maxY: number }> {
    const out = {} as Record<ExtendedEmplacementKind, { size: [number, number, number]; minY: number; maxY: number }>;
    const box = new THREE.Box3();
    const size = new THREE.Vector3();
    for (const k of ['mortar', 'aa', 'gl'] as const) {
      const root = mounts[k].controller!.rig.root;
      const wasVis = root.visible;
      root.visible = true;
      root.position.set(0, 0, 0);
      root.updateMatrixWorld(true);
      box.makeEmpty();
      root.traverse(o => {
        if (!(o as THREE.Mesh).isMesh) return;
        let p: THREE.Object3D | null = o;
        while (p) {
          if (!p.visible) return;
          p = p.parent;
        }
        box.expandByObject(o);
      });
      box.getSize(size);
      out[k] = {
        size: [Number(size.x.toFixed(3)), Number(size.y.toFixed(3)), Number(size.z.toFixed(3))],
        minY: Number(box.min.y.toFixed(3)),
        maxY: Number(box.max.y.toFixed(3)),
      };
      root.visible = wasVis;
    }
    return out;
  }

  setKind(activeKind);

  let paused = false;
  let last = performance.now();
  function frame(now: number): void {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    if (!paused) {
      step(dt);
      renderer.render(scene, camera);
      // Headless Chromium on Linux (ANGLE over EGL) can hand a screenshot a frame the GPU has not finished: the farthest
      // draws (floor, then tripod and gun) go missing on random frames. Waiting for the GPU here keeps every capture whole;
      // the game itself presents through the compositor and never showed it.
      renderer.getContext().finish();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  window.addEventListener('resize', () => {
    applyCanvasSize();
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  (window as unknown as Record<string, unknown>).__op2 = true;
  (window as unknown as Record<string, unknown>).__emp = {
    setKind,
    setView: applyView,
    setForceHands: (v: boolean) => { forceHands = v; applyView(activeView); },
    setPaused: (v: boolean) => { paused = v; },
    trigger,
    measurePerf,
    resetAll,
    renderNow,
    bounds,
    explosions: explosionLog,
    mounts,
  };
}
