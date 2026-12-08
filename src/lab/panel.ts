/** The dev panel: plain DOM on top of the game, in the HUD's colours. It holds no state of its own. */
import { DevFlags } from '../core/devflags';
import { EXEC_LAB } from '../enemies/outpost/executions';
import { EXEC_IDS, type ExecId } from '../enemies/outpost/executions/scene';
import { MISSIONS } from '../campaign/missions';
import type { VehicleKind } from '../campaign/types';
import { CONTRACTS, type ContractId } from '../contracts/data';
import { ON_RANGE, type ReactSwitch } from '../core/devflags';
import type { CallInId, EnemyId, ModId, PerkId, PowerupId, WeaponId } from '../core/gameplay';
import { ENEMIES } from '../enemies/data';
import { ADAPTATIONS, ELITE_ADAPTATIONS, ELITE_IDS, ELITE_TEAM_IDS, ELITE_TEAMS, ELITES, type EliteAdaptationId, type EliteTeamId } from '../enemies/outpost/elite/plan';
import { SURVIVAL_TESTS, type SurvivalTest } from '../enemies/outpost/elite/survivalLab';
import { ELITE_SPECIALISTS, ELITE_SPECIALTY_IDS, type EliteSpecialtyId } from '../enemies/outpost/elite/specialistPlan';
import { ADVISOR_TESTS, type AdvisorTest } from '../enemies/outpost/elite/adv/lab';
import { CALLIN_ORDER, CALLINS, EFFECTS, POWERUPS, implantLabel } from '../progression/data';
import { WEAPONS, WEAPON_ORDER } from '../weapons/data';
import { inPlay } from '../weapons/families';
import { MODS, MOD_ORDER } from '../weapons/mods';
import type { ModCheat } from './mods';
import { HARDWARE_ORDER, IMPLANTS, STREAK_ORDER, type ImplantId, type StreakTier } from '../progression/implants';
import type { ImplantCheat } from './implants';
import { CHIPS, CHIP_ORDER, CHIP_SLOTS, type ChipId } from '../contracts/chips';
import { byLabel } from './order';
import { AlwaysOnTuning, PHYSICAL_BODY_COUNTS } from '../enemies/alwaysOn';
import { FLURRY_SPEED_MAX, FLURRY_SPEED_MIN, KNEE_FLURRY_BLINK_DIST_MAX, KNEE_FLURRY_BLINK_DIST_MIN } from '../weapons/melee/kneeFlurry';
import type { AiMode, LabSettings } from './settings';
import { setNextEmplacementKind } from './spawn';
import { LabTip, TIP_CSS } from './tip';
import { CHIP_FIT_TIP, COMBO_TIP, FIT_TIP, IMPLANT_FIT_TIP, MK_TIP, PHYSICAL_TIP, SPEED_TIP, callInTip, chipTip, vehicleTip, enemyTip, fixedTip, implantTip, missionBeatTip, modTip, perkTip, weaponTip } from './tips';

/** Body animation for moves, its camera part, first-person legs, and vaulting cover with no key. */
export type MoveSwitch = 'anim' | 'camera' | 'legs' | 'autoVault';
const MOVE_SWITCHES: readonly (readonly [MoveSwitch, string])[] = [
  ['anim', 'Move animations'], ['camera', 'Camera roll and settle on moves'], ['legs', 'Legs in a slide and a vault'], ['autoVault', 'Vault cover without a key, from a run'],
];

const VEHICLE_ORDER: readonly VehicleKind[] = ['humvee', 'truck', 'tank', 'chopper'];

const ENEMY_LIST: readonly EnemyId[] = [
  'husk', 'trooper', 'gunner', 'brute', 'stalker', 'rocketeer', 'sniper', 'riot',
  'leaper', 'bomber', 'burner', 'warden', 'skitter', 'drone', 'juggernaut', 'titan',
  // Tallow zombies (the Crucible's since 2026-12-04). Never the Sump's bosses.
  'turned_bailiff', 'hound', 'spitter', 'bloater', 'lurker', 'howler', 'butcher',
];
const AI_MODES: readonly (readonly [AiMode, string])[] = [['off', 'AI off'], ['patrol', 'Walking'], ['on', 'AI on']];
const SPEEDS = [1, 0.5, 0.25, 0.1, 0.05] as const;
const PERKS = (Object.keys(EFFECTS) as (PerkId | PowerupId)[]).filter(id => !POWERUPS.includes(id as PowerupId));
/** Where the ladder pays out, so a tester can stand on any rung. */
const COMBOS = [5, 15, 20, 30, 50] as const;

// Every list of named things in alphabetical order of its buttons (order.ts). A weapon's button starts with its key, so they
// stay in key order with a family side by side; a mod sorts by gun and then by name, so one gun's mods sit together.
const ORDER = byLabel(ENEMY_LIST, id => ENEMIES[id].name);
const WEAPON_LIST = (): WeaponId[] => byLabel(WEAPON_ORDER.filter(inPlay), id => [String(WEAPONS[id].slot), WEAPONS[id].name]);
const MOD_LIST = byLabel(MOD_ORDER, id => [WEAPONS[MODS[id].weapon].name, MODS[id].name]);
const CALLIN_LIST = byLabel(CALLIN_ORDER, id => CALLINS[id].name);
const STREAK_LIST = byLabel(STREAK_ORDER, id => implantLabel(id));
const HARDWARE_LIST = byLabel(HARDWARE_ORDER, id => [IMPLANTS[id].offLabel ? '1' : '0', implantLabel(id)]);
const CHIP_LIST = byLabel(CHIP_ORDER, id => CHIPS[id].name);
const PERK_LIST = byLabel(PERKS, id => EFFECTS[id].label);
const POWERUP_LIST = byLabel(POWERUPS, id => EFFECTS[id].label);

const CSS = `
.lab-panel { position: fixed; top: 12px; right: 12px; bottom: 12px; width: 344px; box-sizing: border-box; overflow-y: auto;
  padding: 14px; background: var(--plate-solid, #0b1118); color: var(--ink, #eef4f7); border: 1px solid #24303a;
  font: 12px/1.4 var(--mono, ui-monospace, Menlo, monospace); pointer-events: auto; z-index: 9000; display: none; }
.lab-panel.open { display: block; }
.lab-panel h1 { margin: 0 0 2px; font: 400 18px/1.1 var(--display, Impact, sans-serif); letter-spacing: 0.02em; }
.lab-panel h2 { margin: 16px 0 6px; font-size: 11px; font-weight: 600; color: var(--steel, #9db0bd); }
.lab-status { color: var(--steel, #9db0bd); min-height: 2.8em; white-space: pre-wrap; }
.lab-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3px; }
.lab-grid button { font-size: 10px; } /* JUGGERNAUT fits a quarter of the panel at 10px, not at 11 */
.lab-grid.wide { grid-template-columns: repeat(2, 1fr); }
.lab-row { display: flex; gap: 3px; margin-top: 3px; }
.lab-row > * { flex: 1; }
.lab-panel button { padding: 5px 2px; background: #161f27; color: inherit; border: 1px solid #2b3945; font: inherit; cursor: pointer;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lab-panel button:hover { background: #20303b; }
.lab-panel button:focus-visible, .lab-panel input:focus-visible { outline: 1px solid var(--cold, #39e0ff); }
.lab-panel button.on { background: var(--cold, #39e0ff); border-color: var(--cold, #39e0ff); color: #06222b; }
.lab-check { display: flex; align-items: center; gap: 7px; padding: 2px 0; cursor: pointer; }
.lab-check input { margin: 0; accent-color: var(--cold, #39e0ff); }
.lab-slider { display: grid; grid-template-columns: 1fr auto; column-gap: 8px; margin-top: 6px; }
.lab-slider input { grid-column: 1 / -1; width: 100%; margin: 2px 0 0; accent-color: var(--cold, #39e0ff); }
.lab-keys { margin-top: 16px; color: var(--dim, #5b6b77); white-space: pre-wrap; }
.lab-aim { position: fixed; right: calc(50% + 44px); top: calc(50% + 44px); margin: 0; padding: 6px 8px; max-width: 42vw;
  background: rgba(7, 10, 14, 0.74); color: var(--ink, #eef4f7); font: 11px/1.4 var(--mono, ui-monospace, Menlo, monospace);
  white-space: pre-wrap; pointer-events: none; z-index: 8000; display: none; }
.lab-aim:empty { visibility: hidden; }
.lab-hint { position: fixed; left: 50%; bottom: 22%; transform: translateX(-50%); padding: 6px 12px; background: rgba(7, 10, 14, 0.74);
  color: var(--ink, #eef4f7); font: 12px/1.4 var(--mono, ui-monospace, Menlo, monospace); pointer-events: none; z-index: 8000; }
${TIP_CSS}`;

export interface PanelActions {
  changed(): void;
  spawn(count: number): void;
  /** Spawns a Linked Pair (two paired troopers sharing one nerve link) at the crosshair. */
  linkedPair(): void;
  vehicle(kind: VehicleKind): void;
  /** Drops a main battle tank by parachute (Stage 7A) onto the map's tank pad (or crosshair on Test Range). */
  tankDrop(): void;
  driveable(id: import('../vehicles/drive').DriveVehicleId): void;
  /** Deploys (or redeploys) the autonomous TIAMAT boss ally at the crosshair on any map. */
  tiamat(): void;
  /** Places an Overtime Optic spotter at the crosshair (with visuals, eye glow, and Outpost enlistment when active). */
  optic(): void;
  /** Spawns a whole Elite team at the crosshair. */
  eliteTeam(type: EliteTeamId): void;
  /** Spawns one Elite specialist (or both men of a crew or pair) at the crosshair. */
  eliteSpecialist(kind: EliteSpecialtyId): void;
  /** Switches one of the Elites' learned habits on or off; returns whether it is now on. */
  eliteAdapt(id: EliteAdaptationId): boolean;
  /** One Elite survival behaviour set up on demand (enemies/outpost/elite/survivalLab.ts). */
  eliteSurvival(test: SurvivalTest): void;
  /** Spawns an Overtime Flame Trooper at the crosshair. */
  flameTrooper(): void;
  /** Spawns an Overtime Morale Officer at the crosshair. */
  moraleOfficer(): void;
  /** Places an Overtime two-man Weapons Team (Gunner + Loader) at the crosshair. */
  weaponsTeam(): void;
  /** Spawns an Overtime Air Liaison observer at the crosshair. */
  airLiaison(): void;
  /** Spawns Item 9, the Overtime cyborg (Stage 3F), at the crosshair. */
  item9(): void;
  /** Spawns an Overtime Captured Frame boss (Warrant Officer Rook) at the crosshair. */
  capturedFrame(): void;
  /** Spawns Overtime Boss 2: The Provost Marshal (+ MP shield detail) at the crosshair. */
  provostMarshal(): void;
  /** One Advisor move, or a hunting team, set up on demand (enemies/outpost/elite/adv/lab.ts). */
  advisorTest(test: AdvisorTest): void;
  /** A mounted gun at the crosshair, or the next level for the one already there. */
  emplacement(): void;
  /** A destructible wall segment across the crosshair. */
  wall(): void;
  killAll(): void;
  /** Endless Humans: every man's morale to nothing, so they break on the next morale tick and run (outpost/flight.ts). */
  breakNerve(): void;
  clearBodies(): void;
  grant(id: PerkId | PowerupId): void;
  grantCallIn(id: CallInId): void;
  setCombo(combo: number): void;
  togglePause(): void;
  step(frames: number): void;
  setSpeed(speed: number): void;
  /** Hands the player this weapon and draws it. */
  weapon(id: WeaponId): void;
  /** Every weapon in play, as the arsenal box hands out, with no bottomless mag. */
  giveAll(): void;
  /** Every reserve to its max. Magazines are left as they are. */
  refillReserves(): void;
  /** Grenades to the carry limit: the arsenal box's floor is the only other way in. */
  maxGrenades(): void;
  /** Adds credits to the active shop/defense wallet for testing purchases. */
  addCredits(amount: number): void;
  /** Lifts every wave lock in the shop (weapons, mods, implants, brain chips, slots, upgrades). */
  unlockShopWaves(): void;
  /** A weapon mod: hand it over, or fit it (granting it first) or take it off. */
  mod(id: ModId, act: ModCheat): void;
  /** An implant: hand it over, or fit it (granting it, opening every slot, and replacing its class) or take it off. */
  implant(id: ImplantId, act: ImplantCheat): void;
  /** A brain chip: hand it over, or fit it (into a free slot, else in place of the last) or take it out; or open chip slot 2. */
  chip(id: ChipId | 'slot', act: ImplantCheat): void;
  /** Draws the Quiver and stands five of the selected enemy in a loose arc ahead, to paint. */
  swarm(): void;
  /** Stands the selected enemy at 1.5, 2.5, 3.5, 5 and 8 m ahead, for a melee weapon's reach; `backs` turns them away. */
  melee(backs: boolean): void;
  /** Draws the Lance with a full cell and stands `count` of the selected enemy in a column down the crosshair. */
  lance(count: number): void;
  /** Stands the selected enemy in every bay of the range's piercing gallery, and the player at its near end. */
  gallery(): void;
  /** Draws a gun of key 8 with a full belt and stands nine of the selected enemy in three ranks ahead of it. */
  heavy(id: 'buzzsaw' | 'piledriver'): void;
  /** Straight into the Packmule's door, at its gun. */
  doorGun(): void;
  /** Stands the player at the start of the range's parkour strip. */
  parkour(): void;
  /** Reads and writes one of the movement switches, which live with the player and not in the lab's settings. */
  move(key: MoveSwitch, on?: boolean): boolean;
  /** Loads the page again on this contract's mission, from this beat. */
  jump(contract: ContractId, beat: string): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export class LabPanel {
  readonly el = el('aside', 'lab-panel');
  private readonly status = el('div', 'lab-status');
  private readonly pauseButton = el('button', '', 'Pause');
  private readonly speedLabel = el('span');
  private readonly speedSlider = el('input');
  private readonly flurrySpeedLabel = el('span');
  private readonly flurrySpeedSlider = el('input');
  private readonly flurryBlinkLabel = el('span');
  private readonly flurryBlinkSlider = el('input');
  private readonly speedButtons: HTMLButtonElement[] = [];
  private readonly typeButtons = new Map<EnemyId, HTMLButtonElement>();
  private readonly aiButtons = new Map<AiMode, HTMLButtonElement>();
  private readonly modButtons = new Map<ModId, { grant: HTMLButtonElement; fit: HTMLButtonElement }>();
  private readonly implantButtons = new Map<ImplantId, { grant: HTMLButtonElement; fit: HTMLButtonElement; mk?: HTMLButtonElement }>();
  private readonly chipButtons = new Map<ChipId, { grant: HTMLButtonElement; fit: HTMLButtonElement }>();
  private chipSlotButton: HTMLButtonElement | null = null;
  private shopWavesButton: HTMLButtonElement | null = null;
  private tip: LabTip | null = null;

  /** `vehicles`: this map runs them. The Crucible does not, and a row of buttons that do nothing is a trap. */
  constructor(private readonly s: LabSettings, private readonly on: PanelActions, private readonly vehicles = true) {
    const style = el('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.el.setAttribute('aria-label', 'Dev panel');
    this.el.append(el('h1', '', ON_RANGE ? 'TEST RANGE' : 'DEV PANEL'), this.status);
    this.spawnSection();
    this.playerSection();
    this.moveSection();
    this.grantSection();
    this.timeSection();
    this.bodySection();
    this.missionSection();
    this.el.append(el('div', 'lab-keys', 'F1 or ` panel   P pause   . step\n[ ] slower, faster   O spawn\nK kill all   L clear bodies'));
    // The game listens on window. What happens on the panel stays on the panel, or a click would also fire the gun.
    for (const type of ['mousedown', 'wheel', 'keydown'] as const) this.el.addEventListener(type, e => e.stopPropagation());
    document.body.appendChild(this.el);
    this.tip = new LabTip(this.el);
    this.syncSpawn();
  }

  /** `tip`: what the button does, for the hover box. Without one, a fixed control's written line is looked up by its label. */
  private button(parent: HTMLElement, label: string, onClick: () => void, tip?: string): HTMLButtonElement {
    const b = el('button', '', label);
    b.type = 'button';
    const text = tip ?? fixedTip(label);
    if (text) b.dataset.tip = text;
    b.addEventListener('click', onClick);
    parent.appendChild(b);
    return b;
  }

  /** Executions (enemies/outpost/executions): off, picked as in play, or every one forced to one kind. */
  private executionsRow(parent: HTMLElement): void {
    const row = el('label', 'lab-check');
    row.dataset.label = 'Executions';
    const pick = el('select');
    for (const [value, text] of [['on', 'on'], ['off', 'off'], ...EXEC_IDS.map(id => [id, id] as const)] as const) {
      const o = el('option', '', text);
      o.value = value;
      pick.appendChild(o);
    }
    pick.value = !DevFlags.executions ? 'off' : EXEC_LAB.force ?? 'on';
    pick.addEventListener('change', () => {
      DevFlags.executions = pick.value !== 'off';
      EXEC_LAB.force = pick.value === 'on' || pick.value === 'off' ? null : (pick.value as ExecId);
    });
    row.append('Executions ', pick);
    parent.appendChild(row);
  }

  private check(parent: HTMLElement, label: string, key: 'god' | 'arsenal' | 'reserves' | 'overlay' | 'gibbing' | 'explosiveDeaths' | 'progression' | 'muscles' | 'messPush' | 'messRest' | 'messFar' | 'gibThrow' | 'vmBlood' | 'fire' | 'wear' | 'dryFlesh' | 'oneStep' | 'bigBlood' | 'hitBlood' | 'bloodMap' | ReactSwitch): void {
    const row = el('label', 'lab-check');
    row.dataset.label = label;
    const tip = fixedTip(label);
    if (tip) row.dataset.tip = tip;
    const box = el('input');
    box.type = 'checkbox';
    box.checked = this.s[key];
    box.addEventListener('change', () => {
      this.s[key] = box.checked;
      this.on.changed();
    });
    row.append(box, label);
    parent.appendChild(row);
  }

  private slider(parent: HTMLElement, label: string, input: HTMLInputElement, value: HTMLElement, min: number, max: number, step: number): void {
    const row = el('label', 'lab-slider');
    row.dataset.label = label;
    const tip = fixedTip(label);
    if (tip) row.dataset.tip = tip;
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    row.append(label, value, input);
    parent.appendChild(row);
  }

  private spawnSection(): void {
    this.el.append(el('h2', '', 'SPAWN AT CROSSHAIR'));
    const grid = el('div', 'lab-grid');
    for (const id of ORDER) {
      this.typeButtons.set(id, this.button(grid, ENEMIES[id].name, () => {
        this.s.spawn = id;
        this.syncSpawn();
        this.on.changed();
      }, enemyTip(ENEMIES[id].name)));
    }
    const modes = el('div', 'lab-row');
    for (const [mode, label] of AI_MODES) {
      this.aiButtons.set(mode, this.button(modes, label, () => {
        this.s.ai = mode;
        this.syncSpawn();
        this.on.changed();
      }));
    }
    const go = el('div', 'lab-row');
    this.button(go, 'Spawn one', () => this.on.spawn(1));
    const rowButton = this.button(go, '', () => this.on.spawn(this.s.row));
    const count = el('input');
    const countLabel = el('span');
    const sync = () => {
      rowButton.textContent = `Spawn row of ${this.s.row}`;
      rowButton.dataset.tip = fixedTip(rowButton.textContent);
      countLabel.textContent = String(this.s.row);
      count.value = String(this.s.row);
    };
    const size = el('div');
    this.slider(size, 'Row size', count, countLabel, 2, 12, 1);
    count.addEventListener('input', () => {
      this.s.row = Number(count.value);
      sync();
      this.on.changed();
    });
    sync();
    if (this.vehicles) {
      const vehicles = el('div', 'lab-row');
      for (const kind of VEHICLE_ORDER) this.button(vehicles, kind.toUpperCase(), () => this.on.vehicle(kind));
      this.button(vehicles, 'TANK DROP', () => this.on.tankDrop(), 'Drops a main battle tank by parachute under three shootable canopies.');
      this.el.appendChild(vehicles);
    }
    const driveRow1 = el('div', 'lab-row');
    for (const id of ['jackal', 'quad', 'moto', 'viper', 'aegis'] as const) {
      this.button(driveRow1, id.toUpperCase(), () => this.on.driveable(id), vehicleTip(id));
    }
    const driveRow2 = el('div', 'lab-row');
    for (const id of ['bastion', 'kestrel', 'valkyrie', 'harrier', 'warthog'] as const) {
      this.button(driveRow2, id.toUpperCase(), () => this.on.driveable(id), vehicleTip(id));
    }
    const allyRow = el('div', 'lab-row');
    this.button(allyRow, 'Spawn TIAMAT', () => this.on.tiamat());
    this.button(allyRow, 'Flame Trooper', () => this.on.flameTrooper());
    this.button(allyRow, 'Morale Officer', () => this.on.moraleOfficer());
    this.button(allyRow, 'Air Liaison', () => this.on.airLiaison());
    this.button(allyRow, 'Spawn Optic', () => this.on.optic());
    this.button(allyRow, 'Linked Pair', () => this.on.linkedPair());
    this.button(allyRow, 'Spawn Weapons Team', () => this.on.weaponsTeam());
    this.button(allyRow, 'Item 9', () => this.on.item9());
    const bossRow = el('div', 'lab-row');
    this.button(bossRow, 'Captured Frame', () => this.on.capturedFrame());
    this.button(bossRow, 'Provost Marshal', () => this.on.provostMarshal());
    this.el.append(driveRow1, driveRow2, allyRow, bossRow);
    const empRow = el('div', 'lab-row');
    this.button(empRow, 'Mounted gun', () => {
      setNextEmplacementKind('mg');
      this.on.emplacement();
    });
    this.button(empRow, 'Mortar', () => {
      setNextEmplacementKind('mortar');
      this.on.emplacement();
    }, 'Place an 81 mm mortar (40–350 m ballistic arc, landing ring, 8 m blast). Press E to man.');
    this.button(empRow, 'AA gun', () => {
      setNextEmplacementKind('aa');
      this.on.emplacement();
    }, 'Place a twin 30 mm anti-aircraft cannon (6 rps, proximity airburst, lead markers). Press E to man.');
    this.button(empRow, 'GL mount', () => {
      setNextEmplacementKind('gl');
      this.on.emplacement();
    }, 'Place a belt-fed 40 mm automatic grenade launcher (5 rps, 48-rd belt, 4 s can swap). Press E to man.');
    const clear = el('div', 'lab-row');
    this.button(clear, 'Wall segment', () => this.on.wall());
    this.button(clear, 'Kill all', () => this.on.killAll());
    this.button(clear, 'Break nerve', () => this.on.breakNerve());
    this.button(clear, 'Clear bodies', () => this.on.clearBodies());
    this.el.append(grid, modes, go, size, empRow, clear);
    this.eliteSection();
    this.advisorSection();
  }

  /** The Advisors' moves, one button each. */
  private advisorSection(): void {
    const grid = el('div', 'lab-grid wide');
    for (const t of ADVISOR_TESTS) this.button(grid, t.label, () => this.on.advisorTest(t.id), t.tip);
    this.el.append(el('h2', '', 'ADVISOR MOVES'), grid);
  }

  /** Elite Troops: a unit button picks him for the spawn buttons above; a team button brings the whole team. */
  private eliteSection(): void {
    this.el.append(el('h2', '', 'ELITE TROOPS'));
    const units = el('div', 'lab-grid');
    for (const id of ELITE_IDS) {
      this.typeButtons.set(id, this.button(units, ELITES[id].lab, () => {
        this.s.spawn = id;
        this.syncSpawn();
        this.on.changed();
      }, enemyTip(ELITES[id].name)));
    }
    const teams = el('div', 'lab-grid wide');
    for (const id of ELITE_TEAM_IDS) this.button(teams, ELITE_TEAMS[id].lab, () => this.on.eliteTeam(id), `${ELITE_TEAMS[id].name}: ${ELITE_TEAMS[id].does}.`);
    const special = el('div', 'lab-grid wide');
    for (const id of ELITE_SPECIALTY_IDS) {
      const sheet = ELITE_SPECIALISTS[id];
      this.button(special, sheet.lab, () => this.on.eliteSpecialist(id), `${sheet.name}: ${sheet.does}. ${sheet.counter}.`);
    }
    // What they would have learnt from the way you fought, switched on by hand. Say it with an Elite on the field.
    const learnt = el('div', 'lab-grid wide');
    for (const id of ELITE_ADAPTATIONS) {
      const b: HTMLButtonElement = this.button(learnt, `Learnt: ${id}`, () => b.classList.toggle('on', this.on.eliteAdapt(id) === true), `${ADAPTATIONS[id].answer}.`);
    }
    const survival = el('div', 'lab-grid wide');
    for (const t of SURVIVAL_TESTS) this.button(survival, t.label, () => this.on.eliteSurvival(t.id), t.tip);
    this.el.append(units, teams, el('h2', '', 'ELITE SPECIALISTS'), special, learnt, el('h2', '', 'ELITE SURVIVAL TESTS'), survival);
  }

  private playerSection(): void {
    this.el.append(el('h2', '', 'PLAYER'));
    this.check(this.el, 'Every weapon, infinite ammo', 'arsenal');
    this.check(this.el, 'Infinite reserves, mags still reload', 'reserves');
    const kit = el('div', 'lab-grid wide');
    this.button(kit, 'Give all weapons', () => this.on.giveAll());
    this.button(kit, 'Refill reserves', () => this.on.refillReserves());
    this.button(kit, 'Max grenades', () => this.on.maxGrenades());
    this.button(kit, '+1000 credits', () => this.on.addCredits(1000));
    this.el.append(kit);
    const shop = el('div', 'lab-row');
    this.shopWavesButton = this.button(shop, 'Unlock shop wave locks', () => this.on.unlockShopWaves());
    this.el.append(shop);
    this.check(this.el, 'God mode', 'god');
    // Every weapon by name, in key order: a family's members sit side by side.
    this.el.append(el('h2', '', 'DRAW A WEAPON'));
    const guns = el('div', 'lab-grid');
    for (const id of WEAPON_LIST()) this.button(guns, `${WEAPONS[id].slot} ${WEAPONS[id].name}`, () => this.on.weapon(id), weaponTip(id));
    this.el.append(guns);
    const swarm = el('div', 'lab-row');
    this.button(swarm, 'Quiver: draw it, five targets ahead to paint', () => this.on.swarm());
    this.el.append(swarm);
    const melee = el('div', 'lab-row');
    this.button(melee, 'Melee reach: five at 1.5 to 8 m', () => this.on.melee(false));
    this.button(melee, 'Backs turned', () => this.on.melee(true));
    this.el.append(melee);
    const lance = el('div', 'lab-row');
    this.button(lance, 'Lance: draw it, a column of 8 to shoot through', () => this.on.lance(8));
    this.button(lance, 'Column of 20', () => this.on.lance(20));
    this.el.append(lance);
    // Key 8: the rotary cannon and the heavy machine gun against three ranks, and the helicopter's door gun.
    const heavy = el('div', 'lab-row');
    this.button(heavy, `${WEAPONS.buzzsaw.name}: draw it, nine in three ranks ahead`, () => this.on.heavy('buzzsaw'));
    this.button(heavy, `${WEAPONS.piledriver.name}: the same`, () => this.on.heavy('piledriver'));
    this.button(heavy, 'Door gun: board it now', () => this.on.doorGun());
    this.el.append(heavy);
    // A row a mod: grant it, and fit or take it off, anywhere, so a mod is tried without the Crucible's shop.
    this.el.append(el('h2', '', 'WEAPON MODS'));
    for (const id of MOD_LIST) {
      const row = el('div', 'lab-row');
      const grant = this.button(row, `${WEAPONS[MODS[id].weapon].name}: ${MODS[id].name}`, () => this.on.mod(id, 'grant'), modTip(id));
      const fit = this.button(row, 'Fit', () => this.on.mod(id, 'fit'), FIT_TIP);
      fit.dataset.label = `${WEAPONS[MODS[id].weapon].name}: ${MODS[id].name}, fit or remove`;
      this.modButtons.set(id, { grant, fit });
      this.el.append(row);
    }
    if (ON_RANGE) {
      const row = el('div', 'lab-row');
      this.button(row, 'Piercing gallery: stand me there, fill the bays', () => this.on.gallery());
      this.el.append(row);
    }
  }

  private moveSection(): void {
    this.el.append(el('h2', '', 'MOVEMENT'));
    for (const [key, label] of MOVE_SWITCHES) {
      const row = el('label', 'lab-check');
      row.dataset.label = label;
      row.dataset.tip = fixedTip(label);
      const box = el('input');
      box.type = 'checkbox';
      box.checked = this.on.move(key);
      box.addEventListener('change', () => { this.on.move(key, box.checked); });
      row.append(box, label);
      this.el.appendChild(row);
    }
    if (ON_RANGE) {
      const row = el('div', 'lab-row');
      this.button(row, 'Parkour strip: stand me at the start', () => this.on.parkour());
      this.el.append(row);
    }
  }

  private grantSection(): void {
    this.el.append(el('h2', '', 'CALL-INS TO INVENTORY'));
    const calls = el('div', 'lab-grid wide');
    for (const id of CALLIN_LIST) this.button(calls, CALLINS[id].name, () => this.on.grantCallIn(id), callInTip(CALLINS[id].name, CALLINS[id].combo, CALLINS[id].key));
    // A row an implant, split by v2 family: Streak Implants (with Mk+ upgrade) and Hardware / Off-Label.
    this.el.append(calls, el('h2', '', 'STREAK IMPLANTS'));
    for (const id of STREAK_LIST) {
      const row = el('div', 'lab-row');
      const grant = this.button(row, implantLabel(id), () => this.on.implant(id, 'grant'), implantTip(id, false));
      const fit = this.button(row, 'Fit', () => this.on.implant(id, 'fit'), IMPLANT_FIT_TIP);
      const mk = this.button(row, 'Mk I', () => this.on.implant(id, 'upgrade'), MK_TIP);
      fit.dataset.label = `${implantLabel(id)}, fit or remove`;
      mk.dataset.label = `${implantLabel(id)}, upgrade step`;
      this.implantButtons.set(id, { grant, fit, mk });
      this.el.append(row);
    }
    this.el.append(el('h2', '', 'HARDWARE & OFF-LABEL'));
    for (const id of HARDWARE_LIST) {
      const row = el('div', 'lab-row');
      const prefix = IMPLANTS[id].offLabel ? '[OFF] ' : '';
      const grant = this.button(row, `${prefix}${implantLabel(id)}`, () => this.on.implant(id, 'grant'), implantTip(id, !!IMPLANTS[id].offLabel));
      const fit = this.button(row, 'Fit', () => this.on.implant(id, 'fit'), IMPLANT_FIT_TIP);
      fit.dataset.label = `${implantLabel(id)}, fit or remove`;
      this.implantButtons.set(id, { grant, fit });
      this.el.append(row);
    }
    this.el.append(el('h2', '', 'BRAIN CHIPS (T)'));
    for (const id of CHIP_LIST) {
      const row = el('div', 'lab-row');
      const grant = this.button(row, CHIPS[id].name, () => this.on.chip(id, 'grant'), chipTip(id));
      const fit = this.button(row, 'Fit', () => this.on.chip(id, 'fit'), CHIP_FIT_TIP);
      fit.dataset.label = `${CHIPS[id].name}, fit or remove`;
      this.chipButtons.set(id, { grant, fit });
      this.el.append(row);
    }
    const slotRow = el('div', 'lab-row');
    this.chipSlotButton = this.button(slotRow, `Open chip slot (2/${CHIP_SLOTS})`, () => this.on.chip('slot', 'fit'));
    this.el.append(slotRow, el('h2', '', 'PERKS'));
    const perks = el('div', 'lab-grid wide');
    for (const id of PERK_LIST) this.button(perks, EFFECTS[id].label, () => this.on.grant(id), perkTip(id));
    this.el.append(perks, el('h2', '', 'POWERUPS'));
    const powerups = el('div', 'lab-grid wide');
    for (const id of POWERUP_LIST) this.button(powerups, EFFECTS[id].label, () => this.on.grant(id), perkTip(id));
    this.el.append(powerups, el('h2', '', 'COMBO'));
    const combo = el('div', 'lab-row');
    for (const value of COMBOS) this.button(combo, String(value), () => this.on.setCombo(value), COMBO_TIP);
    this.button(combo, 'Clear', () => this.on.setCombo(0), 'Sets your kill combo back to zero.');
    this.el.append(combo);
  }

  private timeSection(): void {
    this.el.append(el('h2', '', 'TIME'));
    const speeds = el('div', 'lab-row');
    for (const speed of SPEEDS) this.speedButtons.push(this.button(speeds, `${speed}x`, () => this.on.setSpeed(speed), SPEED_TIP));
    const box = el('div');
    this.slider(box, 'World speed', this.speedSlider, this.speedLabel, 0.05, 1, 0.01);
    this.speedSlider.addEventListener('input', () => this.on.setSpeed(Number(this.speedSlider.value)));
    const flurryBox = el('div');
    this.slider(flurryBox, 'Flurry speed', this.flurrySpeedSlider, this.flurrySpeedLabel, FLURRY_SPEED_MIN, FLURRY_SPEED_MAX, 0.1);
    this.flurrySpeedSlider.addEventListener('input', () => {
      this.s.flurrySpeed = Number(this.flurrySpeedSlider.value);
      this.flurrySpeedLabel.textContent = `${this.s.flurrySpeed.toFixed(1)}x`;
      this.on.changed();
    });
    const flurryBlinkBox = el('div');
    this.slider(flurryBlinkBox, 'Flurry blink', this.flurryBlinkSlider, this.flurryBlinkLabel, KNEE_FLURRY_BLINK_DIST_MIN, KNEE_FLURRY_BLINK_DIST_MAX, 0.1);
    this.flurryBlinkSlider.addEventListener('input', () => {
      this.s.flurryBlinkDist = Number(this.flurryBlinkSlider.value);
      this.flurryBlinkLabel.textContent = `${this.s.flurryBlinkDist.toFixed(1)}m`;
      this.on.changed();
    });
    const stepping = el('div', 'lab-row');
    this.pauseButton.type = 'button';
    this.pauseButton.dataset.tip = fixedTip('Pause');
    this.pauseButton.addEventListener('click', () => this.on.togglePause());
    stepping.appendChild(this.pauseButton);
    this.button(stepping, 'Step 1', () => this.on.step(1));
    this.button(stepping, 'Step 10', () => this.on.step(10));
    this.el.append(speeds, box, flurryBox, flurryBlinkBox, stepping);
    this.syncTime(false);
  }

  private bodySection(): void {
    this.el.append(el('h2', '', 'BODIES'));
    this.executionsRow(this.el);
    this.check(this.el, 'Gibbing', 'gibbing');
    this.check(this.el, 'Explosive deaths', 'explosiveDeaths');
    this.check(this.el, 'Combos and perks', 'progression');
    this.check(this.el, 'Muscles', 'muscles');
    // The gore update's hit reactions, one row each, for playing with and without (`?flinch=0` and the rest set them at load).
    this.check(this.el, 'Hits: every hit shows', 'flinch');
    this.check(this.el, 'Hits: hand to the wound', 'clutch');
    this.check(this.el, 'Hits: struck part physical', 'sway');
    this.check(this.el, 'Hits: spoil his aim', 'aimspoil');
    this.check(this.el, 'Hits: dying carries shots', 'carry');
    // And its gibs: off, a burst body's pieces leave it as they did before (`?gibthrow=0` too).
    this.check(this.el, 'Gibs thrown out of the blast', 'gibThrow');
    this.check(this.el, 'Blood on the weapon', 'vmBlood');
    this.check(this.el, 'Wear on limbs', 'wear');
    this.check(this.el, 'Flesh dries', 'dryFlesh');
    this.check(this.el, 'Physics: one step a 60 Hz frame', 'oneStep');
    this.check(this.el, 'Blood: big stains on a kill', 'bigBlood');
    this.check(this.el, 'Blood: a mark from every round', 'hitBlood');
    // And its fire: off, fire as it was (a timer, one emitter on the chest, out at death). `?fire=0` too.
    this.check(this.el, 'New fire', 'fire');
    this.check(this.el, 'Corpses heap', 'messRest');
    this.check(this.el, 'Corpses are pushed aside', 'messPush');
    this.check(this.el, 'Blood: old stains kept on floors', 'bloodMap');
    this.check(this.el, 'Far corpses baked', 'messFar');
    this.check(this.el, 'Aim readout', 'overlay');
    // Gore overhaul 2, stage 4b: how many of the nearest enemies are always on their physical body (the settings'
    // "Physical bodies"), set here for this session.
    const physical = el('div', 'lab-row');
    physical.append(el('span', '', 'Physical bodies'));
    const counts = new Map<number, HTMLButtonElement>();
    const mark = () => { for (const [n, b] of counts) b.classList.toggle('on', n === AlwaysOnTuning.count); };
    for (const n of PHYSICAL_BODY_COUNTS) counts.set(n, this.button(physical, n === 0 ? 'Off' : String(n), () => { AlwaysOnTuning.count = n; mark(); }, PHYSICAL_TIP));
    mark();
    this.el.append(physical);
    const force = el('input');
    const value = el('span');
    const box = el('div');
    this.slider(box, 'Ragdoll force', force, value, 0, 3, 0.05);
    const sync = () => {
      value.textContent = `${this.s.force.toFixed(2)}x`;
      force.value = String(this.s.force);
    };
    force.addEventListener('input', () => {
      this.s.force = Number(force.value);
      sync();
      this.on.changed();
    });
    sync();
    const reset = el('div', 'lab-row');
    this.button(reset, 'Force back to 1x', () => {
      this.s.force = 1;
      sync();
      this.on.changed();
    });
    this.el.append(box, reset);
  }

  /** Every beat of every mission a contract plays, as `?beat=` would start it. */
  private missionSection(): void {
    for (const c of CONTRACTS) {
      const mission = c.mission ? MISSIONS[c.mission] : undefined;
      if (!mission) continue;
      this.el.append(el('h2', '', `MISSION: ${mission.title.toUpperCase()}, FROM A BEAT`));
      const beats = el('div', 'lab-grid wide');
      mission.beats.forEach((b, i) => this.button(beats, `${i + 1} ${b.title}`, () => this.on.jump(c.id, b.id), missionBeatTip(mission.title, b.title)));
      this.el.append(beats);
    }
  }

  private syncSpawn(): void {
    for (const [id, b] of this.typeButtons) b.classList.toggle('on', id === this.s.spawn);
    for (const [mode, b] of this.aiButtons) b.classList.toggle('on', mode === this.s.ai);
  }

  syncTime(paused: boolean): void {
    this.speedLabel.textContent = `${this.s.speed.toFixed(2)}x`;
    this.speedSlider.value = String(this.s.speed);
    this.flurrySpeedLabel.textContent = `${this.s.flurrySpeed.toFixed(1)}x`;
    this.flurrySpeedSlider.value = String(this.s.flurrySpeed);
    this.flurryBlinkLabel.textContent = `${this.s.flurryBlinkDist.toFixed(1)}m`;
    this.flurryBlinkSlider.value = String(this.s.flurryBlinkDist);
    this.pauseButton.textContent = paused ? 'Resume' : 'Pause';
    this.pauseButton.classList.toggle('on', paused);
    this.speedButtons.forEach((b, i) => b.classList.toggle('on', SPEEDS[i] === this.s.speed));
  }

  /** Lit while held; the second button says what a press does now. */
  syncMods(held: ReadonlySet<ModId>, fitted: ReadonlySet<ModId>): void {
    for (const [id, b] of this.modButtons) {
      b.grant.classList.toggle('on', held.has(id));
      const label = fitted.has(id) ? 'Remove' : 'Fit';
      if (b.fit.textContent !== label) b.fit.textContent = label;
      b.fit.classList.toggle('on', fitted.has(id));
    }
  }

  /** Lit while owned; the second button says what a press does now. */
  syncImplants(owned: ReadonlySet<ImplantId>, fitted: ReadonlySet<ImplantId>, tiers?: ReadonlyMap<ImplantId, StreakTier>): void {
    for (const [id, b] of this.implantButtons) {
      b.grant.classList.toggle('on', owned.has(id));
      const label = fitted.has(id) ? 'Remove' : 'Fit';
      if (b.fit.textContent !== label) b.fit.textContent = label;
      b.fit.classList.toggle('on', fitted.has(id));
      if (b.mk) {
        const tier = tiers?.get(id) ?? 1;
        const tLabel = tier === 3 ? 'Mk III' : tier === 2 ? 'Mk II' : 'Mk I';
        if (b.mk.textContent !== tLabel) b.mk.textContent = tLabel;
        b.mk.classList.toggle('on', tier > 1);
      }
    }
  }

  /** Lit while owned; the second button says what a press does now. */
  syncChips(owned: ReadonlySet<ChipId>, fitted: readonly ChipId[], slots: number): void {
    for (const [id, b] of this.chipButtons) {
      b.grant.classList.toggle('on', owned.has(id));
      const label = fitted.includes(id) ? 'Remove' : 'Fit';
      if (b.fit.textContent !== label) b.fit.textContent = label;
      b.fit.classList.toggle('on', fitted.includes(id));
    }
    if (this.chipSlotButton) {
      this.chipSlotButton.textContent = slots >= CHIP_SLOTS ? `Chip slots (${slots}/${CHIP_SLOTS})` : `Open chip slot (${slots}/${CHIP_SLOTS})`;
      this.chipSlotButton.classList.toggle('on', slots >= CHIP_SLOTS);
    }
  }

  /** Lit while every shop wave lock is lifted. */
  syncShop(wavesUnlocked: boolean): void {
    this.shopWavesButton?.classList.toggle('on', wavesUnlocked);
  }

  /** The panel closed with the mouse on a control: no leave event comes, so the hover box goes here. */
  hideTip(): void {
    this.tip?.hide();
  }

  setStatus(text: string): void {
    if (this.status.textContent !== text) this.status.textContent = text;
  }
}
