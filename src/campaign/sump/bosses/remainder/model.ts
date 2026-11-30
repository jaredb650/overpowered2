/**
 * The Remainder (`SUMP_NEW_BOSSES.remainder`): the model, and the hands that move it.
 *
 * The old render column of the Kettle, 25 m of works steel, buried in everything it was fed
 * (`docs/notes/sump-models.md` 5.2; heights from `sumpKettle/plan.ts`). This file is the look only: it has no health,
 * no hit tests and no timers of its own. The boss's controller (`controller.ts`) decides what happens and calls a
 * move by name; this plays it. `createRemainderModel()` returns a `RemainderAnimSink`, so it plugs straight in:
 *
 *   const model = createRemainderModel();          // after `bindTallowKit(ctx)`, so its paint takes the engine's light
 *   scene.add(model.group);                        // the group's origin is `remainder_column`, in the Kettle's frame
 *   const boss = new RemainderBossController({ animSink: model });
 *   each frame: boss.update(...); model.update(ctx.time.dt, playerPosition);
 *
 * What is in it, bottom to top:
 *   - the steel: skirt, shaft with four flanges, ladder, risers, the crown's lantern, roof and flue. One mesh, never
 *     touched: when the mass lets go it is what is left standing for `seraphim_hack`;
 *   - the mass: three sheets (crown, shaft, skirt) with bodies sunk in them and limbs standing out, which breathe,
 *     stir, and in `death_slough` slide off from the top down into a heap round the foot;
 *   - three Intakes (`intake_1..3`) on bearings 0, 120 and 240: hopper, two lips, two grinder drums, a throat that
 *     lights amber while it gapes, a side that blows out on a choke, and a broken look;
 *   - twelve scab plates (`plate_0..11`);
 *   - two Corpse-Rope Arms (`armL` on bearing 270, `armR` on 90) on davits 14 m up: twelve bundles and a clamshell
 *     grab each, posed by a curve of four points;
 *   - eight crown flaps that peel back, and the Core at 21 m: the Seraphim's gold, seen through slits and a cage.
 *
 * Sockets (`socket(name)`, `socketWorld(name, out)`): `maw1..3`, `plate_0..11`, `armRootL/R`, `armL_00..11`,
 * `armR_00..11`, `grabL/R`, `core`, `flue`, `voice`.
 *
 * Clocks: `update(dt)` is the only one. Give it the world's `dt`.
 */
import * as THREE from 'three';
import { tallowMaterials } from '../../../../world/kit/tallowKit/core';
import {
  REMAINDER_TIMING,
  type ArmSide, type ArmVisualState, type CoreState, type CrownState, type IntakeIndex, type IntakeState, type LidMove,
  type RemainderAnimSink, type RemainderModelPhase, type RemainderModelState, type RemainderMove, type RemainderMovePayload,
} from './controller';
import { RopeArm, buildArmShapes, type ArmMoveName } from './parts/arm';
import { ARM_BEARING, buildColumn } from './parts/column';
import { Core, buildFlaps } from './parts/crown';
import { Intake, buildIntakeShapes, type IntakeMoveName } from './parts/intake';
import { buildPlates } from './parts/plates';
import { Clip, DIM, RAD, TAU, Trash, biomassMaterial, ease, polar, ramp, sat } from './parts/shared';

export type RemainderMarkListener = (move: RemainderMove, mark: string, at: number, who?: { side?: ArmSide; intakeIndex?: IntakeIndex; plateIndex?: number }) => void;

export interface RemainderModel extends RemainderAnimSink {
  /** Add this to the scene at `remainder_column`. Its frame is the Kettle's: floor at y 0, north -Z. */
  readonly group: THREE.Group;
  /** Every triangle built, damage pieces and all. */
  readonly triangles: number;
  /** Triangles drawn as it stands now. */
  trianglesShown(): number;

  /** Steps every move and every idle. `focus` is where the player is: a sweep with no target centres on it. */
  update(dt: number, focus?: THREE.Vector3): void;

  // ---- The sink the controller drives ----
  play(move: RemainderMove, opts?: Omit<RemainderMovePayload, 'move'>): number;
  playLid(move: LidMove): number;
  syncState(state: RemainderModelState): void;
  /** Called as each mark of a move passes, at the frame the picture shows it. */
  onMark(fn: RemainderMarkListener): () => void;
  /** Is this move playing on any part? */
  is(move: RemainderMove): boolean;

  // ---- The same looks, set by hand (cutscenes, tests, a restored fight) ----
  setPhase(phase: RemainderModelPhase): void;
  setPlateCount(n: number): void;
  growPlate(i: number): void;
  shedPlate(i: number): void;
  setIntakeState(i: IntakeIndex, state: IntakeState): void;
  setArmState(side: ArmSide, state: ArmVisualState): void;
  setCrown(state: CrownState, at?: 'now'): void;
  setCore(state: CoreState): void;
  setCoreLit(lit: boolean): void;
  /** True: the mass is off and in a heap, the arms are bare cable. The steel stands. */
  setSloughed(sloughed: boolean): void;
  /** As built: dormant, shut, whole. */
  reset(): void;

  // ---- What others read off it ----
  socket(name: string): THREE.Object3D | undefined;
  socketWorld(name: string, out: THREE.Vector3): THREE.Vector3 | null;
  readonly socketNames: readonly string[];
  /** Model-space position of an arm's joint (0 the root knot, 12 the grab). */
  armJoint(side: ArmSide, joint: number, out: THREE.Vector3): THREE.Vector3;
  /** How bright the core and each throat stand, for whoever owns the room's lights: 0 dark, about 1 lit. */
  readonly coreLight: number;
  readonly coreHeat: number;
  intakeGlow(i: IntakeIndex): number;

  dispose(): void;
}

type BaseMove = 'idle_breathe' | 'wake' | 'death_slough';
type OverMove = 'roar_chorus' | 'core_flinch' | 'airstrike_hit';

const INTAKE_BEARINGS = [0, 120 * RAD, 240 * RAD] as const;
const INTAKE_MOVES: ReadonlySet<string> = new Set(['intake_gape', 'intake_draw', 'intake_swallow', 'intake_choke', 'intake_break']);
const ARM_MOVES: ReadonlySet<string> = new Set([
  'arm_emerge', 'arm_idle', 'arm_sweep_low', 'arm_slam', 'arm_rake', 'arm_grab_corpse', 'arm_feed', 'arm_fling', 'arm_flinch',
  'arm_sever', 'arm_die', 'arm_brace_lid', 'arm_brace_hold', 'lid_lost',
]);
/** How much of the steel each phase lets show, 0 to 1. */
const THIN: Readonly<Record<RemainderModelPhase, number>> = { receiving: 0, arrears: 0.45, open_lid: 1, dead: 1 };

function shown(root: THREE.Object3D): number {
  let n = 0;
  const walk = (o: THREE.Object3D): void => {
    if (!o.visible) return;
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      const g = m.geometry;
      const per = g.index ? g.index.count / 3 : g.getAttribute('position').count / 3;
      n += per * ((m as unknown as THREE.InstancedMesh).isInstancedMesh ? (m as unknown as THREE.InstancedMesh).count : 1);
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
  return n;
}

export function createRemainderModel(): RemainderModel {
  const trash = new Trash();
  const biomass = trash.add(biomassMaterial());
  // Asked for once here, so a kit that was never bound still makes its stand-in materials before the first mesh.
  tallowMaterials();

  const group = new THREE.Group();
  group.name = 'remainder';
  /** Everything hangs off this, so a jolt moves the whole column and never the group the map placed. */
  const rig = new THREE.Group();
  rig.name = 'remainder:rig';
  group.add(rig);

  const column = buildColumn(biomass.material);
  trash.add(column);
  rig.add(column.group);
  const flaps = buildFlaps(biomass.material, trash);
  column.sheets[0].add(flaps.group);
  const core = new Core(trash);
  rig.add(core.group);

  const intakeShapes = buildIntakeShapes(trash);
  const intakes = INTAKE_BEARINGS.map((b, i) => {
    const intake = new Intake(i, b, intakeShapes, biomass.material, trash);
    rig.add(intake.group);
    return intake;
  });
  const plates = buildPlates(trash);
  rig.add(plates.group);
  const plateClips = Array.from({ length: 12 }, () => new Clip<'plate_grow' | 'plate_shed'>());

  const armShapes = buildArmShapes(trash);
  const arms: Record<ArmSide, RopeArm> = {
    L: new RopeArm('L', ARM_BEARING.L, armShapes, biomass.material),
    R: new RopeArm('R', ARM_BEARING.R, armShapes, biomass.material),
  };
  rig.add(arms.L.group, arms.R.group);

  // ---- Sockets ----
  const sockets = new Map<string, THREE.Object3D>();
  const add = (o: THREE.Object3D): void => { sockets.set(o.name, o); };
  for (const i of intakes) add(i.maw);
  for (const p of plates.sockets) add(p);
  for (const side of ['L', 'R'] as const) {
    add(arms[side].rootSocket);
    add(arms[side].grabSocket);
    for (const s of arms[side].segSockets) add(s);
  }
  add(core.socket);
  const flue = new THREE.Object3D();
  flue.name = 'flue';
  flue.position.set(0, DIM.top, 0);
  const voice = new THREE.Object3D();
  voice.name = 'voice';
  polar(voice.position, Math.PI, 4.3, 12);
  rig.add(flue, voice);
  add(flue);
  add(voice);

  // ---- State ----
  let time = 0;
  let phase: RemainderModelPhase = 'receiving';
  let breatheRate = 0.35;
  let breathAt = 0;
  let awake = false;
  let wakeAmp = 0;
  let crownOpen = 0;
  let crownWant: CrownState = 'closed';
  let sloughed = false;
  let platesDropped = false;
  const focus = new THREE.Vector3(0, 0, 26);
  const base = new Clip<BaseMove>();
  const over = new Clip<OverMove>();
  const crown = new Clip<'core_expose'>();
  const listeners = new Set<RemainderMarkListener>();
  const tearAt: Record<ArmSide, number> = { L: 0, R: 0 };
  const armLook: Record<ArmSide, ArmVisualState> = { L: 'folded', R: 'folded' };
  let strike = 0;

  const fire: RemainderMarkListener = (move, mark, at, who) => {
    for (const fn of listeners) fn(move, mark, at, who);
  };

  const setSloughed = (on: boolean): void => {
    sloughed = on;
    if (base.move === 'death_slough') base.stop();
    column.setSlough(on ? 1 : 0, on ? 1 : 0, on ? 1 : 0);
    column.setLimbs(on ? 0 : awake ? 1 : 0.12, on ? 1 : 0);
    arms.L.setBare(on);
    arms.R.setBare(on);
    if (on) plates.setCount(0);
    platesDropped = on;
  };

  const model: RemainderModel = {
    group,
    triangles: 0,
    trianglesShown: () => shown(group),

    update(dt, at) {
      if (at) focus.copy(at);
      time += dt;

      // ---- The mass: breath, limbs, and letting go ----
      let breath = 0, stir = awake ? 1 : 0.12, slack = sloughed ? 1 : 0;
      let jolt = 0, crownDip = 0, chorus = 0, limp = sloughed ? 1 : 0;
      const bm = base.move, bt = base.t;
      if (bm === 'wake') {
        // What looked like a wall of the dead breathes in.
        wakeAmp = ramp(0, 3.2, bt);
        breath = 2.2 * Math.sin(Math.PI * ramp(0.3, 3.3, bt));
        stir = 0.12 + 1.3 * ramp(0.6, 3.0, bt);
        breathAt = 0;
      } else if (bm === 'death_slough') {
        // A spasm; the light goes; then every limb drops at once and the sheets follow, top first.
        stir = 2.6 * (1 - ramp(1.2, 1.5, bt));
        slack = ramp(1.5, 1.85, bt);
        jolt = 0.05 * (1 - ramp(0, 1.5, bt));
        column.setSlough((bt - 1.5) / 1.7, (bt - 2.5) / 1.8, (bt - 3.5) / 1.9);
        limp = ramp(1.5, 2.3, bt);
        if (bt >= 1.5 && !platesDropped) {
          platesDropped = true;
          for (let i = 0; i < 12; i++) plates.shed(i);
        }
        if (bt >= 2.6) { arms.L.setBare(true); arms.R.setBare(true); }
      } else if (!sloughed && awake) {
        wakeAmp = Math.min(1, wakeAmp + dt * 0.5);
        breathAt += dt * TAU * (0.12 + breatheRate * 0.5);
        breath = Math.sin(breathAt) * wakeAmp;
      }
      if (base.step(dt, (m, mark, t) => fire(m, mark, t)) && bm === 'death_slough') {
        sloughed = true;
        column.setSlough(1, 1, 1);
      }

      const om = over.move, ot = over.t;
      if (om === 'roar_chorus') {
        const env = Math.sin(Math.PI * sat(ot / 2.5));
        chorus = env;
        stir += 2.6 * env;
        breath += 0.9 * env * Math.sin(time * 9);
        jolt = Math.max(jolt, 0.015 * env);
      } else if (om === 'core_flinch') {
        jolt = Math.max(jolt, 0.07 * (1 - sat(ot / 0.4)));
      } else if (om === 'airstrike_hit') {
        // Down the Bore onto the crown: driven down, and it comes back up slowly.
        const tau = ot - 0.2;
        if (tau >= 0) {
          crownDip = 0.55 * Math.exp(-2.6 * tau) * Math.cos(tau * 7);
          jolt = Math.max(jolt, 0.16 * Math.exp(-4 * tau));
          if (strike !== 1) { strike = 1; core.flinch(1); }
        }
      }
      over.step(dt, (m, mark, t) => fire(m, mark, t));

      rig.position.set(jolt * Math.sin(time * 71), jolt * 0.4 * Math.sin(time * 53), jolt * Math.cos(time * 67));
      column.setBreath(breath, THIN[phase]);
      if (!sloughed || bm === 'death_slough') column.setLimbs(stir, slack);
      column.setShudder(0, 0, 0);
      column.sheets[0].position.y = -Math.max(0, crownDip);
      column.update(time);

      // ---- Crown and core ----
      if (crown.move === 'core_expose') crownOpen = Math.max(crownOpen, ease(crown.t / 2.0));
      else {
        const want = crownWant === 'open' ? 1 : 0;
        crownOpen += (want - crownOpen) * (1 - Math.exp(-4 * dt));
      }
      crown.step(dt, (m, mark, t) => fire(m, mark, t));
      flaps.setOpen(crownOpen + (crownOpen < 0.02 ? 0.012 * Math.max(0, breath) + 0.05 * chorus : 0), limp);
      core.group.position.y = DIM.coreY - Math.max(0, crownDip) * 0.35;
      core.update(dt, time);

      // ---- Intakes, plates, arms ----
      for (const intake of intakes) {
        const i = intake.index as IntakeIndex;
        intake.update(dt, time, (m, mark, t) => fire(m, mark, t, { intakeIndex: i }));
      }
      for (let i = 0; i < 12; i++) plateClips[i]!.step(dt, (m, mark, t) => fire(m, mark, t, { plateIndex: i }));
      plates.update(dt);
      for (const side of ['L', 'R'] as const) {
        const arm = arms[side];
        // The drape over the davit tears as the davit swings, and stays torn.
        const emerging = arm.playing === 'arm_emerge';
        const want = emerging ? ramp(0.1, 0.9, arm.clip.t) : armLook[side] === 'folded' && arm.playing === null ? 0 : 1;
        tearAt[side] = emerging ? Math.max(tearAt[side], want) : want;
        column.setTear(side, tearAt[side]);
        arm.update(dt, time, (m, mark, t) => fire(m, mark, t, { side }));
      }
    },

    play(move, opts) {
      const spec = REMAINDER_TIMING[move];
      awake = true;
      if (move === 'idle_breathe' || move === 'wake' || move === 'death_slough') {
        if (move === 'death_slough') { sloughed = false; platesDropped = false; }
        base.start(move, spec);
      } else if (move === 'roar_chorus' || move === 'core_flinch' || move === 'airstrike_hit') {
        over.start(move, spec);
        strike = 0;
        if (move === 'core_flinch') core.flinch(0.7);
      } else if (move === 'core_expose') {
        crown.start(move, spec);
        crownWant = 'open';
      } else if (move === 'plate_grow' || move === 'plate_shed') {
        const i = opts?.plateIndex ?? (move === 'plate_grow' ? plates.count : plates.count - 1);
        if (i >= 0 && i < 12) {
          plateClips[i]!.start(move, spec);
          if (move === 'plate_grow') plates.grow(i);
          else plates.shed(i);
        }
      } else if (INTAKE_MOVES.has(move)) {
        intakes[opts?.intakeIndex ?? 0]!.play(move as IntakeMoveName, spec);
      } else if (ARM_MOVES.has(move)) {
        // A move with no side named goes to the arm it can only mean: the one out, or the one bracing.
        const side: ArmSide = opts?.side
          ?? (move === 'lid_lost' && arms.R.playing?.startsWith('arm_brace') ? 'R' : armLook.L !== 'folded' && armLook.L !== 'dead' ? 'L' : 'R');
        arms[side].play(move as ArmMoveName, spec, {
          target: opts?.target,
          focus,
          segment: opts?.segment,
          intakeBearing: opts?.intakeIndex !== undefined ? INTAKE_BEARINGS[opts.intakeIndex] : undefined,
        });
      }
      return spec.duration;
    },

    /** The Lid and its brakes are the map kit's (`createBoreLid`, `createLidBrake`); nothing of them is drawn here. */
    playLid() {
      return 0;
    },

    syncState(state) {
      phase = state.phase;
      breatheRate = state.breatheRate;
      plates.setMask(state.plateMask);
      for (let i = 0; i < 3; i++) intakes[i]!.setLook(state.intakes[i]!);
      for (const side of ['L', 'R'] as const) {
        if (armLook[side] !== state.arms[side]) {
          armLook[side] = state.arms[side];
          arms[side].setLook(state.arms[side]);
        }
      }
      crownWant = state.crown;
      core.setLook(state.core);
      core.setLit(state.coreLit);
      if (state.biomassSloughed && !sloughed && base.move !== 'death_slough') setSloughed(true);
    },

    onMark(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },

    is(move) {
      return base.move === move || over.move === move || crown.move === move
        || intakes.some(i => i.playing === move) || arms.L.playing === move || arms.R.playing === move
        || plateClips.some(c => c.move === move);
    },

    setPhase(p) { phase = p; awake = true; },
    setPlateCount(n) { plates.setCount(Math.max(0, Math.min(12, Math.round(n)))); },
    growPlate(i) { plates.grow(i); },
    shedPlate(i) { plates.shed(i); },
    setIntakeState(i, s) { intakes[i]!.setLook(s); },
    setArmState(side, s) {
      armLook[side] = s;
      arms[side].setLook(s);
    },
    setCrown(s, at) {
      crownWant = s;
      if (at === 'now') crownOpen = s === 'open' ? 1 : 0;
    },
    setCore(s) { core.setLook(s); },
    setCoreLit(lit) { core.setLit(lit); },
    setSloughed,
    reset() {
      base.stop(); over.stop(); crown.stop();
      awake = false; wakeAmp = 0; phase = 'receiving'; crownOpen = 0; crownWant = 'closed';
      setSloughed(false);
      plates.setCount(0);
      for (const i of intakes) i.reset();
      for (const side of ['L', 'R'] as const) { armLook[side] = 'folded'; arms[side].setLook('folded'); tearAt[side] = 0; }
      core.setLook('caged');
      core.setLit(true);
    },

    socket: name => sockets.get(name),
    socketWorld(name, out) {
      const s = sockets.get(name);
      return s ? s.getWorldPosition(out) : null;
    },
    socketNames: [...sockets.keys()],
    armJoint: (side, joint, out) => arms[side].joint(joint, out),
    get coreLight() { return core.light; },
    get coreHeat() { return core.heat; },
    intakeGlow: i => intakes[i]!.glow,

    dispose() {
      trash.dispose();
      listeners.clear();
    },
  };

  (model as { triangles: number }).triangles = (() => {
    let n = 0;
    group.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const g = m.geometry;
      n += (g.index ? g.index.count / 3 : g.getAttribute('position').count / 3) * ((m as unknown as THREE.InstancedMesh).isInstancedMesh ? (m as unknown as THREE.InstancedMesh).count : 1);
    });
    return n;
  })();
  model.update(0);
  return model;
}
